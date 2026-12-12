import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { llmGateway } from '@api/core/llm';
import { recordDomainEvent, recordErrorEvent } from '@api/core/metrics';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import { findActiveConcludedDealForSession } from '@api/modules/deals';
import {
  applyExpertConclusionToDiagnosticSession,
  type DiagnosticProjectExpertContext,
  getDiagnosticProjectContextForExpert,
  isSnapshotStillFresh,
  syncExpertRequestStatusToDiagnosticSession,
} from '@api/modules/diagnostic';
import {
  type AddExpertRequestMaterialsInput,
  ALL_EXPERT_SHARED_MATERIAL_KEYS,
  type AnswerExpertQuestionInput,
  type AssignExpertRequestInput,
  type AuthUser,
  type CancelExpertRequestInput,
  type CreateExpertQuestionsInput,
  type CreateOrOpenExpertRequestResponse,
  type CreateOrUpdateExpertRequestInput,
  type CustomerConclusionDecisionInput,
  type CustomerConclusionDecisionResponse,
  DEFAULT_FLOW09_EXPERT_SERVICE_TERMS,
  DESIRED_TIMELINE_LABELS,
  EXPERT_SHARED_MATERIAL_LABELS,
  type ExpertAllowedProjectMaterials,
  type ExpertConclusion,
  type ExpertConclusionFreshness,
  type ExpertInspectionSubject,
  type ExpertMessagesFeedResponse,
  type ExpertProfile,
  type ExpertProjectSnapshotVersion,
  type ExpertPublicCard,
  type ExpertQuestion,
  type ExpertRequest,
  type ExpertRequestMessage,
  type ExpertRequestQueueItem,
  type ExpertReturnFlowStage,
  type ExpertSharedMaterialKey,
  type ExpertWorkCardResponse,
  isExpertRequestActive,
  type ListExpertQueueQuery,
  type ListExpertQueueResponse,
  type ListProjectExpertRequestsResponse,
  type ManageExpertAdmissionRequest,
  type MarkExpertUnavailableInput,
  type PublishExpertConclusionInput,
  type ReturnExpertRequestToQueueInput,
  type SaveExpertWorkDraftInput,
  type SendExpertMessageInput,
  SOLUTION_APPROACH_LABELS,
  type UpdateContractorConclusionSharingInput,
  type UpdateMyExpertProfileRequest,
  type WithdrawExpertConclusionInput,
} from '@app/shared';
import { getExpertRepository } from './expert.repository';
import type { ExpertRequestDetails } from './expert.schema';

const DEFAULT_UNAVAILABLE_NOTICE =
  'В настоящий момент нет свободного профильного специалиста Ассоциации по выбранной тематике. Проект сохранён — вы можете продолжить основной флоу самостоятельно или обратиться позже.';
const UNKNOWN_ANSWER_DISPLAY = 'Не знаю ответа (неизвестно)';

function nowIso(): string {
  return new Date().toISOString();
}

function inHours(hours: number): string {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}

function isStaff(user: AuthUser): boolean {
  return user.role === 'manager' || user.role === 'curator';
}

function ensureCustomerOwner(request: ExpertRequestDetails, user: AuthUser): void {
  if (user.role !== 'customer' || request.customerUserId !== user.id) {
    throw new AppError('FORBIDDEN', 'Заявка принадлежит другому заказчику', 403);
  }
}

function ensureAssignedExpert(request: ExpertRequestDetails, user: AuthUser): void {
  if (user.role !== 'expert' || request.assignedExpertUserId !== user.id) {
    throw new AppError('FORBIDDEN', 'Заявка назначена другому эксперту', 403);
  }
}

function ensureStaff(user: AuthUser): void {
  if (!isStaff(user)) {
    throw new AppError('FORBIDDEN', 'Действие доступно только сотруднику Ассоциации', 403);
  }
}

function ensureExpertRole(user: AuthUser): void {
  if (user.role !== 'expert') {
    throw new AppError('FORBIDDEN', 'Действие доступно только эксперту', 403);
  }
}

async function requireRequest(requestId: string): Promise<ExpertRequestDetails> {
  const request = await getExpertRepository().findRequestById(requestId);
  if (!request) {
    throw new AppError('EXPERT_REQUEST_NOT_FOUND', 'Экспертная заявка не найдена', 404);
  }
  return request;
}

async function requireProjectContext(sessionId: string): Promise<DiagnosticProjectExpertContext> {
  const context = await getDiagnosticProjectContextForExpert(sessionId);
  if (!context) {
    throw new AppError('DIAGNOSTIC_SESSION_NOT_FOUND', 'Проект диагностики не найден', 404);
  }
  return context;
}

function latestConclusionOf(conclusions: ExpertConclusion[]): ExpertConclusion | null {
  return conclusions[0] ?? null;
}

function derivedFreshness(
  latest: ExpertConclusion | null,
  currentSnapshot: ExpertProjectSnapshotVersion,
): ExpertConclusionFreshness {
  if (!latest) {
    return 'not_published';
  }
  if (latest.publicationStatus === 'superseded') {
    return 'superseded';
  }
  if (latest.publicationStatus === 'withdrawn') {
    return 'withdrawn';
  }
  if (latest.appliedAt) {
    return 'actual';
  }
  return isSnapshotStillFresh(latest.reviewedSnapshotVersion, currentSnapshot)
    ? 'actual'
    : 'outdated_project_changed';
}

function deriveReturnStage(snapshot: ExpertProjectSnapshotVersion): ExpertReturnFlowStage {
  if (snapshot.sessionStatus === 'completed') {
    if (snapshot.tzVersion === null) {
      return 'technical_spec_review';
    }
    return snapshot.tzApprovedAt ? 'contractor_matching' : 'technical_spec_review';
  }
  if (snapshot.sessionStatus === 'awaiting_confirmation') {
    return 'diagnostic_confirmation';
  }
  return 'diagnostic_questioning';
}

async function resolveCurrentReturnStage(
  request: ExpertRequestDetails,
): Promise<ExpertReturnFlowStage> {
  const context = await getDiagnosticProjectContextForExpert(request.sessionId);
  return deriveReturnStage(context?.snapshotVersion ?? request.submittedSnapshotVersion);
}

function toPublicExpertCard(profile: ExpertProfile): ExpertPublicCard {
  return {
    userId: profile.userId,
    fullName: profile.fullName,
    headline: profile.headline,
    experienceDescription: profile.experienceDescription,
    competencies: profile.competencies,
    industryExperience: profile.industryExperience,
    technologyExperience: profile.technologyExperience,
    availability: profile.availability,
    admissionStatus: profile.admissionStatus,
    activeRequestsCount: profile.activeRequestsCount,
  };
}

function buildSystemMessage(
  requestId: string,
  body: string,
  createdAt: string,
): ExpertRequestMessage {
  return {
    id: randomUUID(),
    requestId,
    senderUserId: 'system',
    senderRole: 'system',
    senderName: 'Ассоциация',
    body,
    attachments: [],
    createdAt,
  };
}

function senderRoleFor(user: AuthUser): ExpertRequestMessage['senderRole'] {
  if (user.role === 'expert') {
    return 'expert';
  }
  if (isStaff(user)) {
    return 'association';
  }
  return 'customer';
}

function assertParticipant(request: ExpertRequestDetails, user: AuthUser): void {
  const isOwner = user.role === 'customer' && request.customerUserId === user.id;
  const isAssignedExpert = user.role === 'expert' && request.assignedExpertUserId === user.id;
  if (!isOwner && !isAssignedExpert && !isStaff(user)) {
    throw new AppError('FORBIDDEN', 'Вы не являетесь участником экспертной заявки', 403);
  }
}

async function hydrateRequest(details: ExpertRequestDetails): Promise<ExpertRequest> {
  const repository = getExpertRepository();
  const [context, questions, conclusions, deal, assignedProfile] = await Promise.all([
    getDiagnosticProjectContextForExpert(details.sessionId),
    repository.listQuestionsByRequestId(details.id),
    repository.listConclusionsByRequestId(details.id),
    findActiveConcludedDealForSession(details.sessionId),
    details.assignedExpertUserId
      ? repository.findProfileByUserId(details.assignedExpertUserId)
      : Promise.resolve(null),
  ]);

  const currentSnapshot = context?.snapshotVersion ?? details.submittedSnapshotVersion;
  const latestConclusion = latestConclusionOf(conclusions);
  const {
    previousExpertUserIds: _previousExpertUserIds,
    sectionReviewsDraft: _sectionReviewsDraft,
    aiMaterialsSummary: _aiMaterialsSummary,
    aiMaterialsSummaryKey: _aiMaterialsSummaryKey,
    lastViewedByUserId: _lastViewedByUserId,
    ...publicFields
  } = details;

  return {
    ...publicFields,
    assignedExpert: assignedProfile ? toPublicExpertCard(assignedProfile) : null,
    currentProjectSnapshotVersion: currentSnapshot,
    conclusionFreshness: derivedFreshness(latestConclusion, currentSnapshot),
    questions,
    conclusions,
    latestConclusion,
    recommendedReturnStage: deriveReturnStage(currentSnapshot),
    hasActiveConcludedDeal: deal.hasActiveDeal,
  };
}

async function touchViewed(details: ExpertRequestDetails, userId: string): Promise<void> {
  const next: ExpertRequestDetails = {
    ...details,
    lastViewedByUserId: { ...details.lastViewedByUserId, [userId]: nowIso() },
  };
  await getExpertRepository().saveRequest(next);
}

async function generateRequestNumber(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const prefix = `EXP-${year}-`;
  const requests = await getExpertRepository().listRequests();
  const max = requests.reduce((acc, request) => {
    if (!request.requestNumber.startsWith(prefix)) {
      return acc;
    }
    const numeric = Number.parseInt(request.requestNumber.slice(prefix.length), 10);
    return Number.isFinite(numeric) ? Math.max(acc, numeric) : acc;
  }, 0);
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

async function hasAvailableExpert(): Promise<boolean> {
  const profiles = await getExpertRepository().listProfiles();
  return profiles.some(
    (profile) => profile.admissionStatus === 'admitted' && profile.availability !== 'unavailable',
  );
}

function suggestionReasonFor(
  triggerReason: ExpertRequest['aiTriggerReason'],
  companyName: string,
): string {
  switch (triggerReason) {
    case 'out_of_rag':
      return `Автоматическая диагностика не нашла типовой прецедент для задачи компании «${companyName}». Профильный эксперт проверит проблему, причины и реализуемость решения до формирования ТЗ.`;
    case 'high_complexity':
      return `Задача компании «${companyName}» имеет высокую техническую или организационную сложность. Эксперт оценит техническую и экономическую осуществимость, а также риски внедрения.`;
    case 'multiple_corrections':
      return `Формулировка проблемы для компании «${companyName}» уточнялась несколько раз. Эксперт поможет зафиксировать корректную проблему и причины до перехода к ТЗ.`;
    default:
      return `Проверьте материалы проекта компании «${companyName}» с профильным экспертом Ассоциации либо запросите независимую проверку готового ТЗ.`;
  }
}

function suggestionSubjectsFor(context: DiagnosticProjectExpertContext): ExpertInspectionSubject[] {
  const subjects = new Set<ExpertInspectionSubject>();
  switch (context.aiTriggerReason) {
    case 'out_of_rag':
      subjects.add('problem_and_causes');
      subjects.add('solution');
      subjects.add('technical_feasibility');
      break;
    case 'high_complexity':
      subjects.add('technical_feasibility');
      subjects.add('economic_feasibility');
      subjects.add('technical_spec');
      break;
    case 'multiple_corrections':
      subjects.add('problem_and_causes');
      subjects.add('technical_spec');
      break;
    default:
      subjects.add('problem_and_causes');
      subjects.add('solution');
      break;
  }
  if (context.session.result?.technicalSpec) {
    subjects.add('technical_spec');
  }
  return Array.from(subjects);
}

export async function listProjectExpertRequests(
  authHeader: string | undefined,
  sessionId: string,
): Promise<ListProjectExpertRequestsResponse> {
  const user = await getCurrentUserFromHeader(authHeader);
  if (user.role !== 'customer') {
    throw new AppError('FORBIDDEN', 'Экспертное сопровождение доступно заказчику', 403);
  }
  const context = await requireProjectContext(sessionId);
  if (context.session.createdByUserId !== user.id) {
    throw new AppError('FORBIDDEN', 'Проект принадлежит другому заказчику', 403);
  }

  const detailsList = await getExpertRepository().listRequestsBySessionId(sessionId);
  const hydrated = await Promise.all(detailsList.map((details) => hydrateRequest(details)));
  const activeRequest =
    hydrated
      .filter((request) => isExpertRequestActive(request.status))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ?? null;
  const history = hydrated
    .filter((request) => !isExpertRequestActive(request.status))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const deal = await findActiveConcludedDealForSession(sessionId);
  const aiTriggerReason = context.aiTriggerReason;

  recordDomainEvent('expert', 'list_project_requests', 'ok');
  return {
    activeRequest,
    history,
    prefillSuggestion: {
      recommendedBySystem: aiTriggerReason !== null,
      aiTriggerReason,
      suggestedReason: suggestionReasonFor(aiTriggerReason, context.workspace.profile.companyName),
      suggestedSubjects: suggestionSubjectsFor(context),
      serviceTerms: DEFAULT_FLOW09_EXPERT_SERVICE_TERMS,
      hasActiveConcludedDeal: deal.hasActiveDeal,
    },
  };
}

export async function createOrUpdateProjectExpertRequest(
  authHeader: string | undefined,
  input: CreateOrUpdateExpertRequestInput,
): Promise<CreateOrOpenExpertRequestResponse> {
  const user = await getCurrentUserFromHeader(authHeader);
  if (user.role !== 'customer') {
    throw new AppError('FORBIDDEN', 'Заявку может создать только заказчик проекта', 403);
  }
  const context = await requireProjectContext(input.sessionId);
  if (context.session.createdByUserId !== user.id) {
    throw new AppError('FORBIDDEN', 'Проект принадлежит другому заказчику', 403);
  }

  const repository = getExpertRepository();
  const existing = (await repository.listRequestsBySessionId(input.sessionId)).filter((request) =>
    isExpertRequestActive(request.status),
  );
  const activeNonDraft = existing
    .filter((request) => request.status !== 'DRAFT')
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
  if (activeNonDraft) {
    recordDomainEvent('expert', 'create_request', 'reused_active');
    return {
      request: await hydrateRequest(activeNonDraft),
      reusedExistingActiveRequest: true,
    };
  }

  const draft = existing.find((request) => request.status === 'DRAFT') ?? null;
  if (input.submitImmediately && (!input.dataTransferConsent || !input.acceptServiceTerms)) {
    recordDomainEvent('expert', 'create_request', 'consent_missing');
    throw new AppError(
      'VALIDATION_ERROR',
      'Для отправки заявки необходимо согласие на передачу материалов и принятие условий услуги',
      400,
    );
  }

  const now = nowIso();
  const availableExpert = input.submitImmediately ? await hasAvailableExpert() : true;
  const serviceTerms = {
    ...DEFAULT_FLOW09_EXPERT_SERVICE_TERMS,
    termsAccepted: input.acceptServiceTerms,
  };
  const common: Partial<ExpertRequestDetails> = {
    sessionId: input.sessionId,
    originStage: input.originStage,
    aiTriggerReason: input.aiTriggerReason ?? context.aiTriggerReason,
    inspectionSubjects: input.inspectionSubjects,
    reason: input.reason,
    additionalQuestion: input.additionalQuestion ?? null,
    additionalMaterials: input.additionalMaterials,
    sharedMaterialsChecklist: input.sharedMaterialsChecklist,
    dataTransferConsent: input.dataTransferConsent,
    customerCompanyName: context.workspace.profile.companyName,
    projectTitle: context.projectTitle,
    industry: context.industry,
    businessRequestId: context.session.businessRequestId,
    businessProfileId: context.session.businessProfileId,
    customerUserId: user.id,
    serviceTerms,
    updatedAt: now,
  };

  const details: ExpertRequestDetails = draft
    ? {
        ...draft,
        ...common,
        status: input.submitImmediately ? 'SUBMITTED' : 'DRAFT',
        paymentStatus: input.submitImmediately ? 'deposit_reserved' : 'not_required_in_draft',
        customerDecision: input.submitImmediately ? 'not_applicable' : draft.customerDecision,
        conclusionFreshness: input.submitImmediately ? 'not_published' : draft.conclusionFreshness,
        unavailableNotice: input.submitImmediately
          ? availableExpert
            ? null
            : DEFAULT_UNAVAILABLE_NOTICE
          : draft.unavailableNotice,
        submittedSnapshotVersion: input.submitImmediately
          ? context.snapshotVersion
          : draft.submittedSnapshotVersion,
        submittedAt: input.submitImmediately ? now : draft.submittedAt,
        updatedAt: now,
      }
    : {
        id: randomUUID(),
        requestNumber: await generateRequestNumber(),
        sessionId: input.sessionId,
        businessProfileId: context.session.businessProfileId,
        businessRequestId: context.session.businessRequestId,
        customerUserId: user.id,
        customerCompanyName: context.workspace.profile.companyName,
        projectTitle: context.projectTitle,
        industry: context.industry,
        originStage: input.originStage,
        aiTriggerReason: input.aiTriggerReason ?? context.aiTriggerReason,
        inspectionSubjects: input.inspectionSubjects,
        reason: input.reason,
        additionalQuestion: input.additionalQuestion ?? null,
        additionalMaterials: input.additionalMaterials,
        sharedMaterialsChecklist: input.sharedMaterialsChecklist,
        dataTransferConsent: input.dataTransferConsent,
        serviceTerms,
        status: input.submitImmediately ? 'SUBMITTED' : 'DRAFT',
        customerDecision: 'not_applicable',
        conclusionFreshness: 'not_published',
        paymentStatus: input.submitImmediately ? 'deposit_reserved' : 'not_required_in_draft',
        assignedExpertUserId: null,
        dueDate: null,
        conflictOfInterestConfirmed: false,
        revisionsUsed: 0,
        unavailableNotice:
          input.submitImmediately && !availableExpert ? DEFAULT_UNAVAILABLE_NOTICE : null,
        reassignmentReason: null,
        shareConclusionWithContractors: false,
        submittedSnapshotVersion: context.snapshotVersion,
        messages: [],
        submittedAt: input.submitImmediately ? now : null,
        assignedAt: null,
        completedAt: null,
        cancelledAt: null,
        createdAt: now,
        updatedAt: now,
        previousExpertUserIds: [],
        sectionReviewsDraft: [],
        aiMaterialsSummary: null,
        aiMaterialsSummaryKey: null,
        lastViewedByUserId: {},
      };

  const saved = await repository.saveRequest(details);
  if (input.submitImmediately) {
    await syncExpertRequestStatusToDiagnosticSession({
      sessionId: saved.sessionId,
      status: 'pending',
      triggerReason: saved.aiTriggerReason ?? 'manual',
      customerComment: input.reason,
    });
  }
  recordDomainEvent(
    'expert',
    'create_request',
    input.submitImmediately ? 'submitted' : 'draft_saved',
  );
  return {
    request: await hydrateRequest(saved),
    reusedExistingActiveRequest: false,
  };
}

function redactForContractor(request: ExpertRequest): ExpertRequest {
  const visibleConclusions = request.conclusions.filter(
    (conclusion) => conclusion.publicationStatus === 'published',
  );
  return {
    ...request,
    additionalQuestion: null,
    additionalMaterials: [],
    questions: [],
    messages: [],
    conclusions: visibleConclusions,
    latestConclusion: visibleConclusions[0] ?? null,
  };
}

export async function getExpertRequestById(
  authHeader: string | undefined,
  requestId: string,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  const request = await requireRequest(requestId);

  if (user.role === 'customer') {
    ensureCustomerOwner(request, user);
  } else if (user.role === 'expert') {
    ensureAssignedExpert(request, user);
  } else if (isStaff(user)) {
    // Association staff can inspect any request.
  } else if (user.role === 'executor') {
    if (!request.shareConclusionWithContractors) {
      throw new AppError('FORBIDDEN', 'Заключение не открыто подрядчикам', 403);
    }
  } else {
    throw new AppError('FORBIDDEN', 'Недостаточно прав для просмотра заявки', 403);
  }

  if (user.role !== 'executor') {
    await touchViewed(request, user.id);
  }
  const hydrated = await hydrateRequest(request);
  recordDomainEvent('expert', 'get_request', 'ok');
  return user.role === 'executor' ? redactForContractor(hydrated) : hydrated;
}

export async function addExpertRequestMaterials(
  authHeader: string | undefined,
  requestId: string,
  input: AddExpertRequestMaterialsInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  const request = await requireRequest(requestId);
  ensureCustomerOwner(request, user);
  if (!isExpertRequestActive(request.status)) {
    throw new AppError('INVALID_REQUEST_STATE', 'Заявка уже завершена или отменена', 409);
  }

  const now = nowIso();
  const deduped = new Map(request.additionalMaterials.map((material) => [material.id, material]));
  for (const material of input.materials) {
    deduped.set(material.id, material);
  }
  const next: ExpertRequestDetails = {
    ...request,
    additionalMaterials: Array.from(deduped.values()),
    updatedAt: now,
  };
  if (input.comment) {
    next.messages = [
      ...next.messages,
      {
        id: randomUUID(),
        requestId: request.id,
        senderUserId: user.id,
        senderRole: 'customer',
        senderName: user.fullName,
        body: input.comment,
        attachments: input.materials,
        createdAt: now,
      },
    ];
  }
  if (next.status === 'WAITING_FOR_CUSTOMER') {
    const questions = await getExpertRepository().listQuestionsByRequestId(request.id);
    if (!questions.some((question) => question.status === 'open')) {
      next.status = 'IN_PROGRESS';
    }
  }

  const saved = await getExpertRepository().saveRequest(next);
  recordDomainEvent('expert', 'add_materials', 'ok');
  return hydrateRequest(saved);
}

function resolveQuestionAnswerDisplay(
  question: ExpertQuestion,
  input: AnswerExpertQuestionInput,
): string {
  if (input.isUnknownAnswer) {
    return UNKNOWN_ANSWER_DISPLAY;
  }
  const labels = new Map(question.options.map((option) => [option.id, option.label]));
  switch (question.answerFormat) {
    case 'single_choice': {
      const selectedId = input.selectedOptionIds?.[0];
      return (selectedId ? labels.get(selectedId) : null) ?? input.answerText ?? 'Ответ не указан';
    }
    case 'multi_choice': {
      const selected = (input.selectedOptionIds ?? [])
        .map((id) => labels.get(id))
        .filter((label): label is string => Boolean(label));
      return selected.length > 0 ? selected.join(', ') : (input.answerText ?? 'Ответ не указан');
    }
    case 'number_or_range': {
      if (typeof input.numberValue === 'number') {
        return String(input.numberValue);
      }
      if (typeof input.rangeMin === 'number' || typeof input.rangeMax === 'number') {
        return `${input.rangeMin ?? '—'}–${input.rangeMax ?? '—'}`;
      }
      return input.answerText ?? 'Значение не указано';
    }
    case 'yes_no_unknown': {
      if (input.yesNoValue === 'yes') {
        return 'Да';
      }
      if (input.yesNoValue === 'no') {
        return 'Нет';
      }
      if (input.yesNoValue === 'unknown') {
        return UNKNOWN_ANSWER_DISPLAY;
      }
      return input.answerText ?? 'Не указано';
    }
    case 'file_upload': {
      const files = input.attachments.map((attachment) => attachment.label);
      return files.length > 0 ? files.join(', ') : (input.answerText ?? 'Файлы не приложены');
    }
    default:
      return input.answerText?.trim() || 'Ответ не указан';
  }
}

export async function answerExpertQuestion(
  authHeader: string | undefined,
  requestId: string,
  questionId: string,
  input: AnswerExpertQuestionInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  const request = await requireRequest(requestId);
  ensureCustomerOwner(request, user);
  const repository = getExpertRepository();
  const question = await repository.findQuestionById(questionId);
  if (!question || question.requestId !== requestId) {
    throw new AppError('EXPERT_QUESTION_NOT_FOUND', 'Вопрос эксперта не найден', 404);
  }
  if (question.status !== 'open') {
    throw new AppError('INVALID_REQUEST_STATE', 'Вопрос уже закрыт', 409);
  }

  const now = nowIso();
  const answered: ExpertQuestion = {
    ...question,
    answerDisplay: resolveQuestionAnswerDisplay(question, input),
    answerText: input.answerText ?? null,
    selectedOptionIds: input.selectedOptionIds ?? [],
    numberValue: input.numberValue ?? null,
    rangeMin: input.rangeMin ?? null,
    rangeMax: input.rangeMax ?? null,
    yesNoValue: input.yesNoValue ?? null,
    isUnknownAnswer: input.isUnknownAnswer,
    attachments: input.attachments,
    status: 'answered',
    answeredAt: now,
  };
  await repository.saveQuestion(answered);

  const questions = await repository.listQuestionsByRequestId(requestId);
  const next: ExpertRequestDetails = { ...request, updatedAt: now };
  if (
    request.status === 'WAITING_FOR_CUSTOMER' &&
    !questions.some((item) => item.status === 'open')
  ) {
    next.status = 'IN_PROGRESS';
  }
  const saved = await repository.saveRequest(next);
  recordDomainEvent('expert', 'answer_question', input.isUnknownAnswer ? 'unknown' : 'ok');
  return hydrateRequest(saved);
}

export async function cancelExpertRequest(
  authHeader: string | undefined,
  requestId: string,
  input: CancelExpertRequestInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  const request = await requireRequest(requestId);
  ensureCustomerOwner(request, user);
  const cancellable = ['DRAFT', 'SUBMITTED', 'ASSIGNED', 'WAITING_FOR_CUSTOMER'];
  if (!cancellable.includes(request.status)) {
    throw new AppError(
      'INVALID_REQUEST_STATE',
      'Отмена недоступна после начала публикации заключения',
      409,
    );
  }

  const now = nowIso();
  const next: ExpertRequestDetails = {
    ...request,
    status: 'CANCELLED',
    paymentStatus:
      request.paymentStatus === 'deposit_reserved' ? 'refunded' : request.paymentStatus,
    cancelledAt: now,
    updatedAt: now,
  };
  if (input.reason) {
    next.messages = [
      ...next.messages,
      {
        id: randomUUID(),
        requestId: request.id,
        senderUserId: user.id,
        senderRole: 'customer',
        senderName: user.fullName,
        body: `Заявка отменена: ${input.reason}`,
        attachments: [],
        createdAt: now,
      },
    ];
  }
  const saved = await getExpertRepository().saveRequest(next);
  await syncExpertRequestStatusToDiagnosticSession({ sessionId: request.sessionId, status: null });
  recordDomainEvent('expert', 'cancel_request', 'ok');
  return hydrateRequest(saved);
}

export async function updateContractorConclusionSharing(
  authHeader: string | undefined,
  requestId: string,
  input: UpdateContractorConclusionSharingInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  const request = await requireRequest(requestId);
  ensureCustomerOwner(request, user);
  const saved = await getExpertRepository().saveRequest({
    ...request,
    shareConclusionWithContractors: input.shareConclusionWithContractors,
    updatedAt: nowIso(),
  });
  recordDomainEvent(
    'expert',
    'update_contractor_sharing',
    input.shareConclusionWithContractors ? 'enabled' : 'disabled',
  );
  return hydrateRequest(saved);
}

export async function decideOnExpertConclusion(
  authHeader: string | undefined,
  requestId: string,
  input: CustomerConclusionDecisionInput,
): Promise<CustomerConclusionDecisionResponse> {
  const user = await getCurrentUserFromHeader(authHeader);
  const request = await requireRequest(requestId);
  ensureCustomerOwner(request, user);
  const repository = getExpertRepository();
  const conclusions = await repository.listConclusionsByRequestId(requestId);
  const latest = latestConclusionOf(conclusions);
  if (!latest) {
    throw new AppError('INVALID_REQUEST_STATE', 'Заключение ещё не опубликовано', 409);
  }

  const now = nowIso();
  if (input.decision === 'request_revision') {
    if (request.status !== 'CONCLUSION_READY') {
      throw new AppError(
        'INVALID_REQUEST_STATE',
        'Уточнение доступно только по готовому заключению',
        409,
      );
    }
    if (request.revisionsUsed >= request.serviceTerms.maxRevisions) {
      throw new AppError(
        'REVISION_LIMIT_REACHED',
        `Лимит уточнений (${request.serviceTerms.maxRevisions}) исчерпан`,
        409,
      );
    }
    const next: ExpertRequestDetails = {
      ...request,
      status: 'REVISION_REQUESTED',
      customerDecision: 'clarification_requested',
      revisionsUsed: request.revisionsUsed + 1,
      updatedAt: now,
    };
    await repository.saveConclusion({
      ...latest,
      customerDecision: 'clarification_requested',
      customerDecisionNote: input.note ?? null,
    });
    const saved = await repository.saveRequest(next);
    recordDomainEvent('expert', 'conclusion_decision', 'request_revision');
    return {
      request: await hydrateRequest(saved),
      recalculatedDomains: [],
      returnStage: await resolveCurrentReturnStage(saved),
      updatedTzVersion: null,
    };
  }

  if (input.decision === 'reject' || input.decision === 'complete') {
    const next: ExpertRequestDetails = {
      ...request,
      status: 'COMPLETED',
      customerDecision:
        input.decision === 'reject'
          ? 'rejected'
          : request.customerDecision === 'pending'
            ? 'not_applicable'
            : request.customerDecision,
      completedAt: now,
      updatedAt: now,
    };
    await repository.saveConclusion({
      ...latest,
      customerDecision: next.customerDecision,
      customerDecisionNote: input.note ?? null,
    });
    const saved = await repository.saveRequest(next);
    recordDomainEvent(
      'expert',
      'conclusion_decision',
      input.decision === 'reject' ? 'rejected' : 'completed_without_apply',
    );
    return {
      request: await hydrateRequest(saved),
      recalculatedDomains: [],
      returnStage: await resolveCurrentReturnStage(saved),
      updatedTzVersion: null,
    };
  }

  // accept
  if (latest.appliedAt !== null) {
    throw new AppError('CONCLUSION_ALREADY_APPLIED', 'Заключение уже применено к проекту', 409);
  }
  if (latest.publicationStatus !== 'published' || request.status !== 'CONCLUSION_READY') {
    throw new AppError('INVALID_REQUEST_STATE', 'Заключение недоступно для применения', 409);
  }
  const deal = await findActiveConcludedDealForSession(request.sessionId);
  if (deal.hasActiveDeal) {
    throw new AppError(
      'DEAL_ALREADY_CONCLUDED',
      'По проекту уже заключена сделка — изменения вносятся через согласование изменений FLOW 02–04',
      409,
    );
  }
  const context = await requireProjectContext(request.sessionId);
  if (!isSnapshotStillFresh(latest.reviewedSnapshotVersion, context.snapshotVersion)) {
    throw new AppError(
      'CONCLUSION_OUTDATED',
      'Проект изменился во время проверки экспертом — запросите актуализацию заключения',
      409,
    );
  }

  const markTzAsExpertVerified =
    latest.overallResult === 'materials_correct' || latest.overallResult === 'changes_required';
  const applyResult = await applyExpertConclusionToDiagnosticSession({
    sessionId: request.sessionId,
    conclusionId: latest.id,
    expertName: latest.expertName,
    overallResult: latest.overallResult,
    shortSummary: latest.shortSummary,
    proposedChanges: latest.proposedChanges,
    markTzAsExpertVerified,
  });

  const savedConclusion = await repository.saveConclusion({
    ...latest,
    freshness: 'actual',
    customerDecision: 'accepted',
    customerDecisionNote: input.note ?? null,
    appliedAt: now,
    appliedResultTzVersion: applyResult.updatedTzVersion,
    recalculatedDomains: applyResult.recalculatedDomains,
    addedToRagCaseId: applyResult.addedToRagCaseId,
  });
  const saved = await repository.saveRequest({
    ...request,
    status: 'COMPLETED',
    customerDecision: 'accepted',
    paymentStatus: 'paid',
    conclusionFreshness: 'actual',
    completedAt: now,
    updatedAt: now,
  });
  recordDomainEvent('expert', 'conclusion_decision', 'accepted');
  return {
    request: await hydrateRequest(saved),
    recalculatedDomains: savedConclusion.recalculatedDomains,
    returnStage: applyResult.returnStage,
    updatedTzVersion: applyResult.updatedTzVersion,
  };
}

function dueMatches(dueDate: string | null, filter: ListExpertQueueQuery['dueFilter']): boolean {
  if (!filter || filter === 'all') {
    return true;
  }
  if (filter === 'no_due_date') {
    return !dueDate;
  }
  if (!dueDate) {
    return false;
  }
  const due = new Date(dueDate).getTime();
  const now = Date.now();
  if (filter === 'overdue') {
    return due < now;
  }
  return due >= now && due <= now + 48 * 3_600_000;
}

async function toQueueItem(
  details: ExpertRequestDetails,
  viewerId: string,
): Promise<ExpertRequestQueueItem> {
  const repository = getExpertRepository();
  const [context, questions, conclusions, expert] = await Promise.all([
    getDiagnosticProjectContextForExpert(details.sessionId),
    repository.listQuestionsByRequestId(details.id),
    repository.listConclusionsByRequestId(details.id),
    details.assignedExpertUserId
      ? repository.findProfileByUserId(details.assignedExpertUserId)
      : Promise.resolve(null),
  ]);
  const currentSnapshot = context?.snapshotVersion ?? details.submittedSnapshotVersion;
  const lastViewed = details.lastViewedByUserId[viewerId] ?? '';
  return {
    id: details.id,
    requestNumber: details.requestNumber,
    sessionId: details.sessionId,
    projectTitle: details.projectTitle,
    customerCompanyName: details.customerCompanyName,
    industry: details.industry,
    inspectionSubjects: details.inspectionSubjects,
    reason: details.reason,
    status: details.status,
    conclusionFreshness: derivedFreshness(latestConclusionOf(conclusions), currentSnapshot),
    assignedExpertUserId: details.assignedExpertUserId,
    assignedExpertName: expert?.fullName ?? null,
    openQuestionsCount: questions.filter((question) => question.status === 'open').length,
    unreadMessagesCount: details.messages.filter(
      (message) =>
        message.senderUserId !== viewerId &&
        message.senderRole !== 'system' &&
        message.createdAt > lastViewed,
    ).length,
    submittedAt: details.submittedAt,
    dueDate: details.dueDate,
    updatedAt: details.updatedAt,
  };
}

export async function listExpertQueue(
  authHeader: string | undefined,
  query: ListExpertQueueQuery,
): Promise<ListExpertQueueResponse> {
  const user = await getCurrentUserFromHeader(authHeader);
  if (user.role !== 'expert' && !isStaff(user)) {
    throw new AppError('FORBIDDEN', 'Очередь доступна эксперту или сотруднику Ассоциации', 403);
  }
  const repository = getExpertRepository();
  const allRequests = await repository.listRequests();
  let requests = allRequests;
  if (user.role === 'expert') {
    requests = requests.filter((request) => request.assignedExpertUserId === user.id);
    if (query.expertUserId && query.expertUserId !== user.id) {
      requests = [];
    }
  } else {
    requests = requests.filter((request) => request.status !== 'DRAFT');
    if (query.expertUserId === 'unassigned') {
      requests = requests.filter((request) => request.assignedExpertUserId === null);
    } else if (query.expertUserId) {
      requests = requests.filter((request) => request.assignedExpertUserId === query.expertUserId);
    }
  }
  if (query.status) {
    requests = requests.filter((request) => request.status === query.status);
  }
  if (query.subject) {
    requests = requests.filter((request) =>
      request.inspectionSubjects.includes(query.subject as ExpertInspectionSubject),
    );
  }
  if (query.dueFilter) {
    requests = requests.filter((request) => dueMatches(request.dueDate, query.dueFilter));
  }

  const items = await Promise.all(requests.map((request) => toQueueItem(request, user.id)));
  const profiles = await repository.listProfiles();
  const experts = user.role === 'expert' ? profiles.filter((p) => p.userId === user.id) : profiles;
  recordDomainEvent('expert', 'list_queue', user.role);
  return {
    items: items.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
    experts,
  };
}

export async function assignExpertToRequest(
  authHeader: string | undefined,
  requestId: string,
  input: AssignExpertRequestInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureStaff(user);
  const request = await requireRequest(requestId);
  const assignable: string[] = [
    'SUBMITTED',
    'ASSIGNED',
    'IN_PROGRESS',
    'WAITING_FOR_CUSTOMER',
    'REVISION_REQUESTED',
  ];
  if (!assignable.includes(request.status)) {
    throw new AppError('INVALID_REQUEST_STATE', 'Заявка недоступна для назначения эксперта', 409);
  }
  const repository = getExpertRepository();
  const profile = await repository.findProfileByUserId(input.expertUserId);
  if (!profile) {
    throw new AppError('EXPERT_PROFILE_NOT_FOUND', 'Профиль эксперта не найден', 404);
  }
  if (profile.admissionStatus !== 'admitted') {
    throw new AppError('EXPERT_NOT_ADMITTED', 'Эксперт не допущен Ассоциацией', 409);
  }
  if (profile.availability === 'unavailable') {
    throw new AppError('EXPERT_UNAVAILABLE', 'Эксперт временно недоступен', 409);
  }

  const now = nowIso();
  const previousExpertUserId = request.assignedExpertUserId;
  const reassigned = previousExpertUserId !== null && previousExpertUserId !== input.expertUserId;
  const previousExpertUserIds = reassigned
    ? Array.from(new Set([...request.previousExpertUserIds, previousExpertUserId]))
    : request.previousExpertUserIds;
  const next: ExpertRequestDetails = {
    ...request,
    assignedExpertUserId: input.expertUserId,
    previousExpertUserIds,
    status: 'ASSIGNED',
    dueDate: input.dueDate ?? inHours(48),
    conflictOfInterestConfirmed: false,
    unavailableNotice: null,
    assignedAt: now,
    reassignmentReason: reassigned
      ? (input.note ?? request.reassignmentReason)
      : request.reassignmentReason,
    messages: [
      ...request.messages,
      buildSystemMessage(request.id, `Заявка назначена эксперту ${profile.fullName}.`, now),
    ],
    updatedAt: now,
  };
  const saved = await repository.saveRequest(next);
  recordDomainEvent('expert', 'assign_request', reassigned ? 'reassigned' : 'assigned');
  return hydrateRequest(saved);
}

export async function markExpertServiceUnavailable(
  authHeader: string | undefined,
  requestId: string,
  input: MarkExpertUnavailableInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureStaff(user);
  const request = await requireRequest(requestId);
  const now = nowIso();
  const saved = await getExpertRepository().saveRequest({
    ...request,
    unavailableNotice: input.notice,
    messages: [...request.messages, buildSystemMessage(request.id, input.notice, now)],
    updatedAt: now,
  });
  recordDomainEvent('expert', 'mark_unavailable', 'ok');
  return hydrateRequest(saved);
}

export async function listAllExpertProfiles(
  authHeader: string | undefined,
): Promise<ExpertProfile[]> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureStaff(user);
  recordDomainEvent('expert', 'list_profiles', 'ok');
  return getExpertRepository().listProfiles();
}

export async function manageExpertAdmission(
  authHeader: string | undefined,
  expertUserId: string,
  input: ManageExpertAdmissionRequest,
): Promise<ExpertProfile> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureStaff(user);
  const repository = getExpertRepository();
  const profile = await repository.findProfileByUserId(expertUserId);
  if (!profile) {
    throw new AppError('EXPERT_PROFILE_NOT_FOUND', 'Профиль эксперта не найден', 404);
  }
  const saved = await repository.saveProfile({
    ...profile,
    admissionStatus: input.admissionStatus,
    availability: input.availability ?? profile.availability,
    updatedAt: nowIso(),
  });
  recordDomainEvent('expert', 'manage_admission', input.admissionStatus);
  return saved;
}

function materialsCacheKey(
  request: ExpertRequestDetails,
  context: DiagnosticProjectExpertContext,
): string {
  const documentKey = context.workspace.documents.map((document) => document.id).join(',');
  return [
    request.sessionId,
    context.session.updatedAt,
    context.workspace.profile.updatedAt,
    documentKey,
    request.sharedMaterialsChecklist.join(','),
  ].join('|');
}

function buildAllowedMaterials(
  request: ExpertRequestDetails,
  context: DiagnosticProjectExpertContext,
): ExpertAllowedProjectMaterials {
  const permitted = new Set<ExpertSharedMaterialKey>(request.sharedMaterialsChecklist);
  const redactedKeys = ALL_EXPERT_SHARED_MATERIAL_KEYS.filter((key) => !permitted.has(key));
  const { session, workspace } = context;
  const result = session.result;
  return {
    permittedKeys: [...request.sharedMaterialsChecklist],
    redactedKeys: [...redactedKeys],
    aiMaterialsSummary: '',
    businessProfile: permitted.has('business_profile')
      ? { profile: workspace.profile, systems: workspace.systems }
      : null,
    diagnosticAnswers: permitted.has('diagnostic_answers')
      ? { rawQuery: session.rawQuery, turns: session.turns }
      : null,
    factsAndHypotheses: permitted.has('facts_and_hypotheses')
      ? {
          facts: session.facts,
          hypotheses: session.hypotheses,
          problemProposal: session.problemProposal,
          taskCard: result?.taskCard ?? null,
        }
      : null,
    solutionAndEconomics: permitted.has('solution_and_economics')
      ? {
          aiAssessment: result?.aiAssessment ?? null,
          proposedSolution:
            result?.aiAssessment.recommendedApproach ??
            session.problemProposal?.proposedSolution ??
            null,
          desiredTimeline:
            result?.technicalSpec?.desiredTimeline ??
            session.problemProposal?.desiredTimeline ??
            null,
          definedBudgetRub:
            result?.technicalSpec?.definedBudgetRub ??
            session.problemProposal?.definedBudgetRub ??
            null,
          estimatedBudgetFormatted:
            result?.technicalSpec?.estimatedBudgetRange.formattedLabel ??
            session.problemProposal?.estimatedBudgetRange?.formattedLabel ??
            null,
        }
      : null,
    technicalSpec: permitted.has('technical_spec') ? (result?.technicalSpec ?? null) : null,
    projectDocuments: permitted.has('project_documents') ? workspace.documents : null,
  };
}

function buildFallbackMaterialsSummary(materials: ExpertAllowedProjectMaterials): string {
  const parts: string[] = [];
  if (materials.businessProfile) {
    const { profile, systems } = materials.businessProfile;
    parts.push(
      `Профиль бизнеса: компания «${profile.companyName}», отрасль — ${profile.industry.value ?? 'не уточнена'}, используемых систем — ${systems.length}.`,
    );
  }
  if (materials.diagnosticAnswers) {
    parts.push(
      `Ответов автоматизированной диагностики: ${materials.diagnosticAnswers.turns.length}.`,
    );
  }
  if (materials.factsAndHypotheses) {
    parts.push(
      `Установленных фактов: ${materials.factsAndHypotheses.facts.length}, гипотез причин: ${materials.factsAndHypotheses.hypotheses.length}.`,
    );
  }
  if (materials.solutionAndEconomics) {
    const economics = materials.solutionAndEconomics;
    const approach = economics.proposedSolution
      ? SOLUTION_APPROACH_LABELS[economics.proposedSolution]
      : 'не определён';
    const timeline = economics.desiredTimeline
      ? DESIRED_TIMELINE_LABELS[economics.desiredTimeline]
      : 'не определён';
    parts.push(
      `Рекомендованный подход: ${approach}. Срок: ${timeline}. Оценка бюджета: ${economics.estimatedBudgetFormatted ?? 'не рассчитана'}.`,
    );
  }
  if (materials.technicalSpec) {
    parts.push(
      `Техническое задание: версия ${materials.technicalSpec.version}, разделов — ${materials.technicalSpec.sections.length}.`,
    );
  }
  if (materials.projectDocuments) {
    parts.push(`Загруженных документов проекта: ${materials.projectDocuments.length}.`);
  }
  if (materials.permittedKeys.length === 0) {
    return 'Заказчик не передал материалы для экспертной проверки.';
  }
  if (parts.length === 0) {
    return `Переданы материалы: ${materials.permittedKeys
      .map((key) => EXPERT_SHARED_MATERIAL_LABELS[key])
      .join(', ')}.`;
  }
  return `Сводка по разрешённым материалам. ${parts.join(' ')}`;
}

async function ensureAiMaterialsSummary(
  request: ExpertRequestDetails,
  context: DiagnosticProjectExpertContext,
  materials: ExpertAllowedProjectMaterials,
): Promise<string> {
  const cacheKey = materialsCacheKey(request, context);
  if (request.aiMaterialsSummary && request.aiMaterialsSummaryKey === cacheKey) {
    return request.aiMaterialsSummary;
  }

  const fallback = buildFallbackMaterialsSummary(materials);
  let summary = fallback;
  try {
    const payload = JSON.stringify({
      permittedKeys: materials.permittedKeys,
      businessProfile: materials.businessProfile,
      diagnosticAnswers: materials.diagnosticAnswers,
      factsAndHypotheses: materials.factsAndHypotheses,
      solutionAndEconomics: materials.solutionAndEconomics,
      technicalSpec: materials.technicalSpec,
      projectDocuments: materials.projectDocuments,
    }).slice(0, 8000);
    const completion = await llmGateway.complete({
      operation: 'expert_materials_summary',
      messages: [
        {
          role: 'system',
          content:
            'Ты — ассистент профильного эксперта Ассоциации. Сделай краткое структурированное русскоязычное резюме только переданных материалов проекта: факты, проблема, решение, экономика, ТЗ и открытые вопросы. Не придумывай данные, которых нет в материалах.',
        },
        { role: 'user', content: payload },
      ],
    });
    const content = completion.content.trim();
    const isMock =
      completion.provider === 'mock' ||
      llmGateway.mode === 'mock' ||
      content.startsWith('[mock-llm]');
    summary = !isMock && content.length > 0 ? content.slice(0, 6000) : fallback;
  } catch (error) {
    recordErrorEvent({
      method: 'INTERNAL',
      route: 'expert/materials-summary',
      status: 502,
      code: 'EXPERT_MATERIALS_SUMMARY_FALLBACK',
      message: error instanceof Error ? error.message : 'LLM materials summary failed',
      stack: null,
    });
  }

  await getExpertRepository().saveRequest({
    ...request,
    aiMaterialsSummary: summary,
    aiMaterialsSummaryKey: cacheKey,
  });
  return summary;
}

async function getWorkCardFor(
  request: ExpertRequestDetails,
  context: DiagnosticProjectExpertContext,
): Promise<ExpertWorkCardResponse> {
  const materials = buildAllowedMaterials(request, context);
  materials.aiMaterialsSummary = await ensureAiMaterialsSummary(request, context, materials);
  return {
    request: await hydrateRequest(request),
    allowedMaterials: materials,
    sectionReviewsDraft: request.sectionReviewsDraft,
  };
}

export async function getExpertWorkCard(
  authHeader: string | undefined,
  requestId: string,
): Promise<ExpertWorkCardResponse> {
  const user = await getCurrentUserFromHeader(authHeader);
  const request = await requireRequest(requestId);
  if (user.role === 'expert') {
    ensureAssignedExpert(request, user);
  } else if (!isStaff(user)) {
    throw new AppError(
      'FORBIDDEN',
      'Рабочая карточка доступна эксперту или сотруднику Ассоциации',
      403,
    );
  }
  const context = await requireProjectContext(request.sessionId);
  await touchViewed(request, user.id);
  recordDomainEvent('expert', 'get_work_card', user.role);
  return getWorkCardFor(request, context);
}

export async function saveExpertWorkDraft(
  authHeader: string | undefined,
  requestId: string,
  input: SaveExpertWorkDraftInput,
): Promise<ExpertWorkCardResponse> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureExpertRole(user);
  const request = await requireRequest(requestId);
  ensureAssignedExpert(request, user);
  if (!isExpertRequestActive(request.status)) {
    throw new AppError('INVALID_REQUEST_STATE', 'Заявка уже завершена или отменена', 409);
  }
  const conflictConfirmed =
    input.conflictOfInterestConfirmed ?? request.conflictOfInterestConfirmed;
  const next: ExpertRequestDetails = {
    ...request,
    conflictOfInterestConfirmed: conflictConfirmed,
    sectionReviewsDraft: input.sectionReviewsDraft,
    status: conflictConfirmed && request.status === 'ASSIGNED' ? 'IN_PROGRESS' : request.status,
    updatedAt: nowIso(),
  };
  const saved = await getExpertRepository().saveRequest(next);
  const context = await requireProjectContext(saved.sessionId);
  recordDomainEvent('expert', 'save_work_draft', 'ok');
  return getWorkCardFor(saved, context);
}

export async function createExpertQuestions(
  authHeader: string | undefined,
  requestId: string,
  input: CreateExpertQuestionsInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureExpertRole(user);
  const request = await requireRequest(requestId);
  ensureAssignedExpert(request, user);
  if (!request.conflictOfInterestConfirmed) {
    throw new AppError(
      'CONFLICT_NOT_CONFIRMED',
      'Сначала подтвердите отсутствие конфликта интересов',
      409,
    );
  }
  if (!isExpertRequestActive(request.status)) {
    throw new AppError('INVALID_REQUEST_STATE', 'Заявка уже завершена или отменена', 409);
  }

  const repository = getExpertRepository();
  const now = nowIso();
  const created: ExpertQuestion[] = [];
  for (const question of input.questions) {
    const item: ExpertQuestion = {
      id: randomUUID(),
      requestId: request.id,
      expertUserId: user.id,
      expertName: user.fullName,
      targetSection: question.targetSection,
      questionText: question.questionText,
      answerFormat: question.answerFormat,
      options: question.options,
      answerDisplay: null,
      answerText: null,
      selectedOptionIds: [],
      numberValue: null,
      rangeMin: null,
      rangeMax: null,
      yesNoValue: null,
      isUnknownAnswer: false,
      attachments: [],
      status: 'open',
      createdAt: now,
      answeredAt: null,
    };
    await repository.saveQuestion(item);
    created.push(item);
  }

  const saved = await repository.saveRequest({
    ...request,
    status: 'WAITING_FOR_CUSTOMER',
    messages: [
      ...request.messages,
      buildSystemMessage(
        request.id,
        `Эксперт запросил дополнительные сведения: ${created.length} вопрос(ов).`,
        now,
      ),
    ],
    updatedAt: now,
  });
  recordDomainEvent('expert', 'create_questions', 'ok');
  return hydrateRequest(saved);
}

export async function returnExpertRequestToQueue(
  authHeader: string | undefined,
  requestId: string,
  input: ReturnExpertRequestToQueueInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureExpertRole(user);
  const request = await requireRequest(requestId);
  ensureAssignedExpert(request, user);
  if (!isExpertRequestActive(request.status)) {
    throw new AppError('INVALID_REQUEST_STATE', 'Заявка уже завершена или отменена', 409);
  }

  const now = nowIso();
  const previousExpertUserIds = request.assignedExpertUserId
    ? Array.from(new Set([...request.previousExpertUserIds, request.assignedExpertUserId]))
    : request.previousExpertUserIds;
  const saved = await getExpertRepository().saveRequest({
    ...request,
    assignedExpertUserId: null,
    previousExpertUserIds,
    conflictOfInterestConfirmed: false,
    reassignmentReason: input.comment,
    status: 'SUBMITTED',
    assignedAt: null,
    dueDate: null,
    messages: [
      ...request.messages,
      buildSystemMessage(
        request.id,
        `Эксперт вернул заявку в очередь (${input.reasonType}): ${input.comment}`,
        now,
      ),
    ],
    updatedAt: now,
  });
  recordDomainEvent('expert', 'return_to_queue', input.reasonType);
  return hydrateRequest(saved);
}

export async function publishExpertConclusion(
  authHeader: string | undefined,
  requestId: string,
  input: PublishExpertConclusionInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureExpertRole(user);
  const request = await requireRequest(requestId);
  ensureAssignedExpert(request, user);
  if (!request.conflictOfInterestConfirmed) {
    throw new AppError(
      'CONFLICT_NOT_CONFIRMED',
      'Сначала подтвердите отсутствие конфликта интересов',
      409,
    );
  }
  if (!isExpertRequestActive(request.status)) {
    throw new AppError('INVALID_REQUEST_STATE', 'Заявка уже завершена или отменена', 409);
  }

  const context = await requireProjectContext(request.sessionId);
  const repository = getExpertRepository();
  const conclusions = await repository.listConclusionsByRequestId(requestId);
  const maxVersion = conclusions.reduce((max, conclusion) => Math.max(max, conclusion.version), 0);
  for (const conclusion of conclusions) {
    if (conclusion.publicationStatus === 'published') {
      await repository.saveConclusion({ ...conclusion, publicationStatus: 'superseded' });
    }
  }

  const now = nowIso();
  const conclusion: ExpertConclusion = {
    id: randomUUID(),
    requestId,
    expertUserId: user.id,
    expertName: user.fullName,
    version: maxVersion + 1,
    publicationStatus: 'published',
    overallResult: input.overallResult,
    shortSummary: input.shortSummary,
    reviewedSections: input.reviewedSections,
    identifiedProblems: input.identifiedProblems,
    proposedChanges: input.proposedChanges,
    alternativeSolutions: input.alternativeSolutions,
    risksAndConstraints: input.risksAndConstraints,
    missingData: input.missingData,
    nextActions: input.nextActions,
    additionalMaterials: input.additionalMaterials,
    reviewedSnapshotVersion: context.snapshotVersion,
    freshness: 'actual',
    customerDecision: 'pending',
    customerDecisionNote: null,
    appliedAt: null,
    appliedResultTzVersion: null,
    recalculatedDomains: [],
    addedToRagCaseId: null,
    publishedAt: now,
    withdrawnAt: null,
  };
  await repository.saveConclusion(conclusion);

  const saved = await repository.saveRequest({
    ...request,
    status: 'CONCLUSION_READY',
    customerDecision: 'pending',
    conclusionFreshness: 'actual',
    messages: [
      ...request.messages,
      buildSystemMessage(
        request.id,
        `Опубликовано заключение эксперта (версия ${conclusion.version}).`,
        now,
      ),
    ],
    updatedAt: now,
  });
  recordDomainEvent('expert', 'publish_conclusion', input.overallResult);
  return hydrateRequest(saved);
}

export async function withdrawExpertConclusion(
  authHeader: string | undefined,
  requestId: string,
  conclusionId: string,
  input: WithdrawExpertConclusionInput,
): Promise<ExpertRequest> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureExpertRole(user);
  const request = await requireRequest(requestId);
  ensureAssignedExpert(request, user);
  const repository = getExpertRepository();
  const conclusion = await repository.findConclusionById(conclusionId);
  if (!conclusion || conclusion.requestId !== requestId) {
    throw new AppError('EXPERT_CONCLUSION_NOT_FOUND', 'Заключение эксперта не найдено', 404);
  }
  if (conclusion.publicationStatus !== 'published') {
    throw new AppError(
      'INVALID_REQUEST_STATE',
      'Отозвать можно только опубликованное заключение',
      409,
    );
  }
  if (conclusion.appliedAt !== null) {
    throw new AppError('CONCLUSION_ALREADY_APPLIED', 'Применённое заключение нельзя отозвать', 409);
  }

  const now = nowIso();
  await repository.saveConclusion({
    ...conclusion,
    publicationStatus: 'withdrawn',
    withdrawnAt: now,
  });
  const remaining = (await repository.listConclusionsByRequestId(requestId)).filter(
    (item) => item.id !== conclusionId && item.publicationStatus === 'published',
  );
  const saved = await repository.saveRequest({
    ...request,
    status: 'IN_PROGRESS',
    customerDecision: remaining.length > 0 ? 'pending' : 'not_applicable',
    conclusionFreshness: remaining.length > 0 ? 'actual' : 'withdrawn',
    messages: [
      ...request.messages,
      buildSystemMessage(request.id, `Эксперт отозвал заключение: ${input.reason}`, now),
    ],
    updatedAt: now,
  });
  recordDomainEvent('expert', 'withdraw_conclusion', 'ok');
  return hydrateRequest(saved);
}

export async function sendExpertRequestMessage(
  authHeader: string | undefined,
  requestId: string,
  input: SendExpertMessageInput,
): Promise<ExpertRequestMessage> {
  const user = await getCurrentUserFromHeader(authHeader);
  const request = await requireRequest(requestId);
  assertParticipant(request, user);
  const now = nowIso();
  const message: ExpertRequestMessage = {
    id: randomUUID(),
    requestId,
    senderUserId: user.id,
    senderRole: senderRoleFor(user),
    senderName: user.fullName,
    body: input.body,
    attachments: input.attachments,
    createdAt: now,
  };
  await getExpertRepository().saveRequest({
    ...request,
    messages: [...request.messages, message],
    updatedAt: now,
  });
  recordDomainEvent('expert', 'send_message', message.senderRole);
  return message;
}

export async function listMyExpertMessagesFeed(
  authHeader: string | undefined,
): Promise<ExpertMessagesFeedResponse> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureExpertRole(user);
  const repository = getExpertRepository();
  const requests = (await repository.listRequests()).filter(
    (request) => request.assignedExpertUserId === user.id,
  );
  const threads = await Promise.all(
    requests.map(async (request) => {
      const questions = await repository.listQuestionsByRequestId(request.id);
      return {
        requestId: request.id,
        requestNumber: request.requestNumber,
        projectTitle: request.projectTitle,
        customerCompanyName: request.customerCompanyName,
        status: request.status,
        lastMessage: request.messages[request.messages.length - 1] ?? null,
        messagesCount: request.messages.length,
        openQuestionsCount: questions.filter((question) => question.status === 'open').length,
        updatedAt: request.updatedAt,
      };
    }),
  );
  recordDomainEvent('expert', 'list_messages', 'ok');
  return {
    threads: threads.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
  };
}

export async function getMyExpertProfile(authHeader: string | undefined): Promise<ExpertProfile> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureExpertRole(user);
  const profile = await getExpertRepository().findProfileByUserId(user.id);
  if (!profile) {
    throw new AppError('EXPERT_PROFILE_NOT_FOUND', 'Профиль эксперта не найден', 404);
  }
  recordDomainEvent('expert', 'get_my_profile', 'ok');
  return profile;
}

export async function updateMyExpertProfile(
  authHeader: string | undefined,
  input: UpdateMyExpertProfileRequest,
): Promise<ExpertProfile> {
  const user = await getCurrentUserFromHeader(authHeader);
  ensureExpertRole(user);
  const repository = getExpertRepository();
  const profile = await repository.findProfileByUserId(user.id);
  if (!profile) {
    throw new AppError('EXPERT_PROFILE_NOT_FOUND', 'Профиль эксперта не найден', 404);
  }
  const saved = await repository.saveProfile({
    ...profile,
    headline: input.headline ?? profile.headline,
    experienceDescription: input.experienceDescription,
    competencies: input.competencies,
    industryExperience: input.industryExperience,
    technologyExperience: input.technologyExperience,
    supportingMaterials: input.supportingMaterials,
    availability: input.availability,
    updatedAt: nowIso(),
  });
  recordDomainEvent('expert', 'update_my_profile', 'ok');
  return saved;
}

export interface SharedExpertConclusionForContractor {
  requestId: string;
  requestNumber: string;
  conclusion: ExpertConclusion;
}

/**
 * Public read facade for FLOW 02–04: a contractor may see the latest published
 * conclusion of a project only when the customer explicitly shares it.
 */
export async function getSharedExpertConclusionForContractor(
  authHeader: string | undefined,
  sessionId: string,
): Promise<SharedExpertConclusionForContractor | null> {
  const user = await getCurrentUserFromHeader(authHeader);
  if (user.role !== 'executor') {
    throw new AppError('FORBIDDEN', 'Фасад доступен только подрядчику', 403);
  }
  const repository = getExpertRepository();
  const requests = await repository.listRequestsBySessionId(sessionId);
  for (const request of requests) {
    if (!request.shareConclusionWithContractors) {
      continue;
    }
    const conclusions = await repository.listConclusionsByRequestId(request.id);
    const published = conclusions.find(
      (conclusion) => conclusion.publicationStatus === 'published',
    );
    if (published) {
      recordDomainEvent('expert', 'contractor_read_conclusion', 'ok');
      return {
        requestId: request.id,
        requestNumber: request.requestNumber,
        conclusion: published,
      };
    }
  }
  recordDomainEvent('expert', 'contractor_read_conclusion', 'not_available');
  return null;
}

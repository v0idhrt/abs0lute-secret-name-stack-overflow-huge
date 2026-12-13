import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { emitMatchingInvalidation } from '@api/core/matching-invalidation';
import { recordDomainEvent } from '@api/core/metrics';
import {
  applyStage6ProfileDraftEdits,
  createDeferredDiagnosticRequest,
  type DiagnosticProfileDocument,
  ensureDiagnosticBusinessRequest,
  getCustomerWorkspaceForDiagnostic,
  listProfileDocumentsForDiagnostic,
  syncDiagnosticOutcomeToBusinessProfile,
  toCustomerCompanyScale,
  updateMyCustomerCompany,
  validateSafePublicUrl,
} from '@api/modules/business-profile';
import { findContractorFullProfileById } from '@api/modules/contractor';
import { getCustomerProjectActivity } from '@api/modules/matching';
import { assertNoCounterpartySelfDealing } from '@api/modules/organizations';
import type {
  ApproveTechnicalSpecRequest,
  ConfirmDiagnosticProblemRequest,
  CreateFastTrackProjectRequest,
  CreateFastTrackProjectResponse,
  CustomerCompanyContext,
  CustomerDiagnosticBrief,
  CustomerTzDocument,
  DesiredTimeline,
  DiagnosticQuestion,
  DiagnosticSession,
  FocusMixedPainRequest,
  InheritedProjectContextSummary,
  ListDiagnosticSessionsResponse,
  RefineCustomerDiagnosis,
  RequestExpertReviewInput,
  ResolveExpertReviewInput,
  StartDiagnosticSessionRequest,
  SubmitDiagnosticAnswerRequest,
  SubmitFastTrackClarificationRequest,
  TechnicalSpecification,
  UpdateCustomerDiagnosticReview,
  UpdateDiagnosticConfirmationDraftRequest,
  UpdateDiagnosticCustomerNoteRequest,
} from '@app/shared';
import {
  DIAGNOSTIC_FUNCTION_L0_LABELS,
  EXTERNAL_DEAL_STATUS_LABELS,
  SAFE_DEAL_STATUS_LABELS,
  SOLUTION_APPROACH_LABELS,
} from '@app/shared';
import {
  type CustomerDiagnosticState,
  describeRefinement,
  estimateCustomerDiagnosis,
  invalidateCustomerTz,
  issueRefinementPreview,
  proposeCustomerRefinement,
  readRefinementPreview,
  renderCustomerTz,
  synthesizeCustomerDiagnosis,
} from './customer-diagnostic';
import {
  buildDiagnosticRequestSyncSummary,
  buildVersionedSpecification,
  type DiagnosticEngineInternalState,
  initializeDiagnosticSession,
  processDiagnosticAnswer,
  processDiagnosticConfirmation,
  recalculateDiagnosticConfirmationDraft,
} from './diagnostic.engine';
import {
  getDiagnosticRepository,
  type StoredDiagnosticSession,
  toPublicDiagnosticSession,
} from './diagnostic.repository';
import { approachNeedsAi, approvedRagCase, describeRetrieval } from './knowledge-base/rag-cases';
import { approveTechnicalSpecification } from './technical-spec';

function focusedQuery(session: StoredDiagnosticSession): string {
  const state = session.engineState;
  return (
    state.detectedPains?.find((pain) => pain.id === state.focusedPainId)?.fragment ??
    session.rawQuery
  );
}

async function retrieveCases(query: string, state?: DiagnosticEngineInternalState) {
  const slots = state?.slotValues;
  // Use diagnostic evidence, never generated question labels or customer notes.
  const format = slots?.document_format_type;
  const hints = [
    format === 'unstructured_scans_pdf' ? 'сканы PDF' : '',
    format === 'structured_xml_excel' ? 'XML ЭДО' : '',
    slots?.qa_checklist_exists === 'no' ? 'без регламента и чек-листа' : '',
    slots?.growth_bottleneck_description,
  ].filter(Boolean);
  return describeRetrieval(
    await getDiagnosticRepository().searchRagCases([query, ...hints].join(' ')),
  );
}

function sessionNotFoundError(): AppError {
  return new AppError('DIAGNOSTIC_SESSION_NOT_FOUND', 'Сессия диагностики не найдена', 404);
}

async function resolveSelectedProfileDocuments(
  userId: string,
  requestedIds: string[] | undefined,
): Promise<DiagnosticProfileDocument[]> {
  if (!requestedIds || requestedIds.length === 0) {
    return [];
  }

  const uniqueIds = Array.from(new Set(requestedIds));
  const allDocs = await listProfileDocumentsForDiagnostic(userId);
  const byId = new Map(allDocs.map((doc) => [doc.id, doc]));

  const resolved: DiagnosticProfileDocument[] = [];
  for (const docId of uniqueIds) {
    const doc = byId.get(docId);
    if (!doc) {
      throw new AppError(
        'DOCUMENT_NOT_FOUND',
        'Указанный документ не найден в профиле вашей компании',
        404,
      );
    }
    resolved.push(doc);
  }

  return resolved;
}

async function getOwnedSessionOrThrow(
  profileId: string,
  sessionId: string,
): Promise<StoredDiagnosticSession> {
  const session = await getDiagnosticRepository().findSessionById(sessionId);
  if (!session || session.businessProfileId !== profileId) {
    throw sessionNotFoundError();
  }
  return session;
}

export async function listMyDiagnosticSessions(
  authHeader: string | undefined,
  businessRequestId?: string,
): Promise<ListDiagnosticSessionsResponse> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const [sessions, { orders, bids, deals }] = await Promise.all([
    getDiagnosticRepository().listSessionsByProfileId(workspace.profile.id, businessRequestId),
    getCustomerProjectActivity(user),
  ]);
  const summary = sessions.map((session) => {
    const deal = deals.find((item) => item.sessionId === session.id);
    const order = orders.find((item) => item.sessionId === session.id);
    const bid = bids.find(
      (item) =>
        item.sessionId === session.id &&
        (item.status === 'selected' || item.status === 'converted_to_project'),
    );
    const chosenContractorId = deal?.contractorId ?? bid?.contractorId ?? null;
    const published =
      order?.publicationLifecycle === 'published' &&
      (!order.requiresCurrentTz ||
        (session.tzApproved &&
          session.tzVersion === order.approvedTzSnapshot.version &&
          (!order.tzApprovedAt || session.tzApprovedAt === order.tzApprovedAt)));
    const dealStatus = deal?.safeDealStatus
      ? SAFE_DEAL_STATUS_LABELS[deal.safeDealStatus]
      : deal?.externalStatus
        ? EXTERNAL_DEAL_STATUS_LABELS[deal.externalStatus]
        : null;
    const projectStatus =
      dealStatus ??
      (chosenContractorId
        ? 'Исполнитель выбран'
        : published
          ? 'На бирже'
          : session.tzApproved
            ? 'Подбор исполнителя'
            : 'Черновик');
    return { ...session, chosenContractorId, projectStatus, dealId: deal?.id ?? null };
  });
  recordDomainEvent('diagnostic', 'list_sessions', 'ok');
  return { sessions: summary };
}

export async function startMyDiagnosticSession(
  authHeader: string | undefined,
  input: StartDiagnosticSessionRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);

  const usePrefill = user.customerProfile.preferences?.prefillCompany !== false;
  let validatedWebsiteUrl = usePrefill ? workspace.profile.website : null;
  if (input.websiteUrl && input.websiteUrl.trim().length > 0) {
    const parsedUrl = await validateSafePublicUrl(input.websiteUrl.trim(), {
      skipDnsLookup: true,
    });
    validatedWebsiteUrl = parsedUrl.toString();
  }

  const attachedDocuments = await resolveSelectedProfileDocuments(user.id, input.documentIds);

  const rawQuery =
    input.rawQuery ||
    attachedDocuments[0]?.extractedText?.slice(0, 4000) ||
    `Диагностика по ТЗ «${attachedDocuments[0]?.originalName ?? 'документ'}»`;
  const businessRequest = await ensureDiagnosticBusinessRequest({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: input.businessRequestId,
    requestType: input.requestType,
    rawQuery: rawQuery,
  });

  const snapshot = await initializeDiagnosticSession({
    businessDescription: input.businessDescription,
    ragRetrieval: await retrieveCases(rawQuery),
    profile: usePrefill
      ? workspace.profile
      : {
          ...workspace.profile,
          companyName: '',
          website: null,
          industry: { ...workspace.profile.industry, value: null },
          businessDescription: { ...workspace.profile.businessDescription, value: null },
          activities: { ...workspace.profile.activities, value: [] },
          employeeRange: null,
        },
    systems: usePrefill ? workspace.systems : [],
    documents: attachedDocuments,
    requestType: input.requestType,
    rawQuery: rawQuery,
    websiteUrl: validatedWebsiteUrl,
  });

  const created = await getDiagnosticRepository().createSession({
    businessProfileId: workspace.profile.id,
    businessRequestId: businessRequest.id,
    createdByUserId: user.id,
    kbVersion: snapshot.kbVersion,
    requestType: input.requestType,
    rawQuery: rawQuery,
    websiteUrl: validatedWebsiteUrl,
    attachedDocumentIds: attachedDocuments.map((d) => d.id),
    status: snapshot.status,
    sufficiencyScore: snapshot.sufficiencyScore,
    prepopulatedSlotKeys: snapshot.prepopulatedSlotKeys,
    classification: snapshot.classification,
    activeScenarios: snapshot.activeScenarios,
    symptoms: snapshot.symptoms,
    facts: snapshot.facts,
    hypotheses: snapshot.hypotheses,
    currentQuestion: snapshot.currentQuestion,
    problemProposal: snapshot.problemProposal,
    result: null,
    engineState: snapshot.engineState,
  });

  await syncDiagnosticOutcomeToBusinessProfile({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: businessRequest.id,
    actionType: 'diagnostic_started',
    summary: `Запущена диагностика (${snapshot.classification.processFamilyL1}); предзаполнено слотов: ${snapshot.prepopulatedSlotKeys.length}`,
    payload: {
      sessionId: created.id,
      kbVersion: created.kbVersion,
      requestType: created.requestType,
      prepopulatedSlotKeys: created.prepopulatedSlotKeys,
      primaryScenarioId: snapshot.engineState.primaryScenarioId,
      attachedDocumentsCount: attachedDocuments.length,
    },
    requestPatch: { status: 'diagnosing' },
    discoveredEmployeeRange: snapshot.engineState.discoveredEmployeeRange,
    discoveredIndustry: snapshot.engineState.discoveredIndustry,
    discoveredSystems: snapshot.engineState.discoveredSystems,
  });

  recordDomainEvent('diagnostic', 'start_session', 'ok');
  return toPublicDiagnosticSession(created);
}

export async function getMyDiagnosticSession(
  authHeader: string | undefined,
  sessionId: string,
): Promise<DiagnosticSession> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  recordDomainEvent('diagnostic', 'get_session', 'ok');
  return toPublicDiagnosticSession(session);
}

export async function submitMyDiagnosticAnswer(
  authHeader: string | undefined,
  sessionId: string,
  input: SubmitDiagnosticAnswerRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);

  const newlyAttachedDocuments = await resolveSelectedProfileDocuments(user.id, input.documentIds);

  const processed = await processDiagnosticAnswer({
    current: session,
    requestType: session.requestType,
    rawQuery: focusedQuery(session),
    profile: workspace.profile,
    answer: input,
    newlyAttachedDocuments,
    turnsCount: session.turns.length - (session.engineState.focusTurnOffset ?? 0),
  });

  processed.snapshot.engineState.ragRetrieval = await retrieveCases(
    focusedQuery(session),
    processed.snapshot.engineState,
  );
  const repository = getDiagnosticRepository();
  const activeQuestion = session.currentQuestion;
  if (!activeQuestion) {
    throw new AppError('INVALID_SESSION_STATE', 'В сессии отсутствует активный вопрос', 409);
  }

  await repository.appendTurn({
    sessionId: session.id,
    stepNumber: session.turns.length + 1,
    question: activeQuestion,
    answerDisplay: processed.answerDisplay,
    answeredFormat: input.answerFormat,
    skipped: processed.skipped,
    attachedDocumentIds: processed.attachedDocumentIds,
    rawAnswerPayload: input as unknown as Record<string, unknown>,
  });

  const mergedDocumentIds = Array.from(
    new Set([...session.attachedDocumentIds, ...processed.attachedDocumentIds]),
  );

  const updated = await repository.updateSession(session.id, {
    attachedDocumentIds: mergedDocumentIds,
    status: processed.snapshot.status,
    sufficiencyScore: processed.snapshot.sufficiencyScore,
    classification: processed.snapshot.classification,
    activeScenarios: processed.snapshot.activeScenarios,
    symptoms: processed.snapshot.symptoms,
    facts: processed.snapshot.facts,
    hypotheses: processed.snapshot.hypotheses,
    currentQuestion: processed.snapshot.currentQuestion,
    problemProposal: processed.snapshot.problemProposal,
    result: null,
    engineState: processed.snapshot.engineState,
  });

  await syncDiagnosticOutcomeToBusinessProfile({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: session.businessRequestId,
    actionType: 'diagnostic_answer_recorded',
    summary: `Зафиксирован ответ диагностики (шаг ${session.turns.length + 1}, ${activeQuestion.slotKey})`,
    payload: {
      sessionId: session.id,
      questionId: activeQuestion.id,
      slotKey: activeQuestion.slotKey,
      answerFormat: input.answerFormat,
      skipped: processed.skipped,
      nextStatus: updated.status,
      sufficiencyScore: updated.sufficiencyScore,
    },
    discoveredEmployeeRange: processed.newlyDiscoveredEmployeeRange,
    discoveredIndustry: processed.newlyDiscoveredIndustry,
    discoveredSystems: processed.newlyDiscoveredSystems,
  });

  recordDomainEvent('diagnostic', 'submit_answer', 'ok');
  return toPublicDiagnosticSession(updated);
}

export async function updateMyDiagnosticConfirmationDraft(
  authHeader: string | undefined,
  sessionId: string,
  input: UpdateDiagnosticConfirmationDraftRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  if (session.status !== 'awaiting_confirmation')
    throw new AppError(
      'INVALID_SESSION_STATE',
      'Редактирование доступно на этапе подтверждения диагностики',
      409,
    );
  const hasProfileEdits = [
    'companyName',
    'website',
    'industry',
    'businessDescription',
    'activities',
    'employeeRange',
    'systems',
  ].some((key) => key in input);
  const profile = hasProfileEdits
    ? await applyStage6ProfileDraftEdits(user.id, input)
    : workspace.profile;
  const patch = recalculateDiagnosticConfirmationDraft(
    session,
    { requestType: session.requestType, rawQuery: focusedQuery(session) },
    profile,
    input,
  );
  patch.engineState.ragRetrieval = await retrieveCases(
    patch.engineState.customProblemStatement ?? focusedQuery(session),
    patch.engineState,
  );
  const updated = await getDiagnosticRepository().updateSession(sessionId, {
    ...patch,
    ...(input.website !== undefined ? { websiteUrl: profile.website } : {}),
  });
  recordDomainEvent('diagnostic', 'update_confirmation_draft', 'ok');
  return toPublicDiagnosticSession(updated);
}

export async function reopenMyDiagnosticConfirmation(
  authHeader: string | undefined,
  sessionId: string,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  if (session.status !== 'completed')
    throw new AppError(
      'INVALID_SESSION_STATE',
      'Вернуться к подтверждению можно только после завершения диагностики',
      409,
    );
  const nextTzVersion = Math.max(
    session.engineState.tzVersion ?? 0,
    session.result?.technicalSpec?.version ?? 0,
  );
  const updated = await getDiagnosticRepository().updateSession(sessionId, {
    status: 'awaiting_confirmation',
    result: null,
    engineState: {
      ...session.engineState,
      tzVersion: nextTzVersion || undefined,
      expertReview: null,
    },
  });
  await syncDiagnosticOutcomeToBusinessProfile({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: session.businessRequestId,
    actionType: 'diagnostic_problem_corrected',
    summary: 'Заказчик вернулся к подтверждению диагностики',
    payload: { sessionId },
    requestPatch: { status: 'diagnosing' },
  });
  recordDomainEvent('diagnostic', 'reopen_confirmation', 'ok');
  await emitMatchingInvalidation({
    trigger: 'SpecificationVersionChanged',
    sessionId,
    reason: 'Заказчик вернул диагностику на пересмотр требований ТЗ',
  });
  return toPublicDiagnosticSession(updated);
}

export async function approveMyTechnicalSpec(
  authHeader: string | undefined,
  sessionId: string,
  input: ApproveTechnicalSpecRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  if (session.status !== 'completed' || !session.result)
    throw new AppError('INVALID_SESSION_STATE', 'Для утверждения необходимо сформировать ТЗ', 409);
  // Completed sessions created before Stage 7 have a task card but no specification.
  const spec =
    session.result.technicalSpec ??
    buildVersionedSpecification(workspace.profile, session.engineState, session.result);
  if (input.version !== undefined && input.version !== spec.version) {
    throw new AppError('STALE_TZ_VERSION', 'Утвердить можно только текущую версию ТЗ', 409);
  }
  const state = session.engineState.customerDiagnostic;
  const document = state?.tzDocument;
  if (state && (!document?.confirmed || input.version !== document.version)) {
    throw new AppError('STALE_TZ_VERSION', 'Укажите текущую версию сформированного ТЗ', 409);
  }
  const tzDocument = document ? approveCustomerTzDocument(document, input) : null;
  const customerNote = tzDocument
    ? tzDocument.notes || null
    : input.customerNote === undefined
      ? session.result.customerNote
      : input.customerNote.trim() || null;
  const terms = {
    desiredTimeline: input.desiredTimeline ?? spec.desiredTimeline,
    definedBudgetRub: tzDocument
      ? tzDocument.budgetMax
      : input.definedBudgetRub === undefined
        ? spec.definedBudgetRub
        : input.definedBudgetRub,
  };
  if (
    tzDocument &&
    document?.approvedVersion === spec.version &&
    JSON.stringify(tzDocument) === JSON.stringify(document) &&
    terms.desiredTimeline === spec.desiredTimeline &&
    terms.definedBudgetRub === spec.definedBudgetRub
  ) {
    return toPublicDiagnosticSession(session);
  }
  const technicalSpec = approveTechnicalSpecification(spec, terms);
  if (tzDocument && spec.approvedAt) {
    technicalSpec.approvedAt = new Date(
      Math.max(Date.now(), Date.parse(spec.approvedAt) + 1),
    ).toISOString();
  }
  if (tzDocument) {
    technicalSpec.sections = technicalSpec.sections.map((section) =>
      section.id === 'timeline_budget'
        ? { ...section, content: describeCustomerTzTerms(tzDocument) }
        : section,
    );
  }
  const updated = await getDiagnosticRepository().updateSession(
    sessionId,
    {
      engineState: {
        ...session.engineState,
        ...terms,
        customerNote,
        tzVersion: spec.version,
        ...(state && tzDocument
          ? {
              customerDiagnostic: {
                ...state,
                tzDocument,
                deadline: { weeksMin: tzDocument.weeksMin, weeksMax: tzDocument.weeksMax },
              },
            }
          : {}),
      },
      problemProposal: session.problemProposal ? { ...session.problemProposal, ...terms } : null,
      result: { ...session.result, technicalSpec, customerNote },
    },
    session.updatedAt,
  );
  await syncDiagnosticOutcomeToBusinessProfile({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: session.businessRequestId,
    actionType: 'tz_approved',
    summary: `Заказчик утвердил ТЗ (версия ${spec.version})`,
    payload: { sessionId, version: spec.version },
    requestPatch: { status: 'solution_matched' },
  });
  recordDomainEvent('diagnostic', 'approve_tz', 'ok');
  await emitMatchingInvalidation({
    trigger: 'SpecificationApproved',
    sessionId,
    reason: `Утверждена версия ТЗ v${technicalSpec.version}`,
  });
  return toPublicDiagnosticSession(updated);
}

export async function confirmMyDiagnosticProblem(
  authHeader: string | undefined,
  sessionId: string,
  input: ConfirmDiagnosticProblemRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);

  const nextSnapshot = await processDiagnosticConfirmation({
    current: session,
    requestType: session.requestType,
    rawQuery: focusedQuery(session),
    profile: workspace.profile,
    decision: input.decision,
    desiredTimeline: input.desiredTimeline,
    definedBudgetRub: input.definedBudgetRub,
    correctionNote: input.correctionNote,
    customerNote: input.customerNote,
    turnsCount: session.turns.length - (session.engineState.focusTurnOffset ?? 0),
  });

  nextSnapshot.engineState.ragRetrieval = await retrieveCases(
    focusedQuery(session),
    nextSnapshot.engineState,
  );
  const updated = await getDiagnosticRepository().updateSession(session.id, nextSnapshot);

  if (input.decision === 'correct') {
    await syncDiagnosticOutcomeToBusinessProfile({
      userId: user.id,
      profileId: workspace.profile.id,
      businessRequestId: session.businessRequestId,
      actionType: 'diagnostic_problem_corrected',
      summary: `Заказчик скорректировал формулировку проблемы (ред. ${nextSnapshot.problemProposal?.revision ?? 2})`,
      payload: {
        sessionId: session.id,
        revision: nextSnapshot.problemProposal?.revision ?? 2,
        nextStatus: updated.status,
        correctionNote: input.correctionNote ?? '',
      },
    });
    recordDomainEvent('diagnostic', 'confirm_problem', 'corrected');
    return toPublicDiagnosticSession(updated);
  }

  const finalResult = updated.result;
  if (!finalResult) {
    throw new Error('Confirmed diagnostic session is missing final result');
  }

  const requestSync = buildDiagnosticRequestSyncSummary(finalResult);
  await syncDiagnosticOutcomeToBusinessProfile({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: session.businessRequestId,
    actionType: 'diagnostic_problem_confirmed',
    summary: `Заказчик подтвердил проблему: ${finalResult.taskCard.confirmedProblem.slice(0, 140)}`,
    payload: {
      sessionId: session.id,
      revision: updated.problemProposal?.revision ?? 1,
    },
    requestPatch: {
      status: 'solution_matched',
      identifiedProblem: requestSync.identifiedProblem,
      rootCauses: requestSync.rootCauses,
      desiredOutcome: requestSync.desiredOutcome,
      diagnosticSummary: requestSync.diagnosticSummary,
      recommendedSolution: requestSync.recommendedSolution,
    },
    extraInteractions: [
      {
        actionType: 'diagnostic_completed',
        summary: `Диагностика завершена: рекомендован подход ${finalResult.aiAssessment.recommendedApproach} (ИИ: ${finalResult.aiAssessment.isAiNeeded ? 'нужен' : 'не требуется'})`,
        payload: {
          sessionId: session.id,
          recommendedApproach: finalResult.aiAssessment.recommendedApproach,
          isAiNeeded: finalResult.aiAssessment.isAiNeeded,
          aiSuitabilityVerdict: finalResult.aiAssessment.aiSuitabilityVerdict,
        },
      },
    ],
  });

  recordDomainEvent('diagnostic', 'confirm_problem', 'confirmed');
  await emitMatchingInvalidation({
    trigger: 'SpecificationVersionChanged',
    sessionId,
    reason: 'Сформирована обновлённая версия ТЗ после подтверждения диагностики',
  });
  return toPublicDiagnosticSession(updated);
}

export async function focusMyDiagnosticPain(
  authHeader: string | undefined,
  sessionId: string,
  input: FocusMixedPainRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  const state = session.engineState;
  const pain = state.detectedPains?.find((item) => item.id === input.primaryPainId);
  if (!pain) throw new AppError('VALIDATION_ERROR', 'Выберите одну из выявленных проблем', 400);
  if (session.status === 'completed') {
    throw new AppError('INVALID_SESSION_STATE', 'Диагностика уже завершена', 409);
  }

  const snapshot =
    state.focusedPainId === pain.id
      ? null
      : await initializeDiagnosticSession({
          profile: workspace.profile,
          systems: workspace.systems,
          documents: await resolveSelectedProfileDocuments(user.id, session.attachedDocumentIds),
          requestType: session.requestType,
          rawQuery: pain.fragment,
          businessDescription: state.businessDescription,
          websiteUrl: session.websiteUrl,
          focus: pain,
          ragRetrieval: await retrieveCases(pain.fragment),
        });
  const next = snapshot?.engineState ?? state;
  if (snapshot) {
    next.detectedPains = state.detectedPains;
    next.deferredRequestIds = state.deferredRequestIds;
    next.customerNote = state.customerNote;
    next.tzVersion = state.tzVersion;
    next.focusTurnOffset = session.turns.length;
  }
  if (input.saveOthersAsDraftRequests && !next.deferredRequestIds.length) {
    for (const other of state.detectedPains) {
      if (other.id === pain.id) continue;
      const draft = await createDeferredDiagnosticRequest({
        userId: user.id,
        profileId: workspace.profile.id,
        requestType: session.requestType,
        rawQuery: other.fragment,
      });
      next.deferredRequestIds.push(draft.id);
    }
  }
  const updated = await getDiagnosticRepository().updateSession(
    session.id,
    snapshot ?? { engineState: next },
  );
  recordDomainEvent('diagnostic', 'focus_pain', 'ok');
  return toPublicDiagnosticSession(updated);
}

export async function updateMyDiagnosticNote(
  authHeader: string | undefined,
  sessionId: string,
  input: UpdateDiagnosticCustomerNoteRequest,
): Promise<DiagnosticSession> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  const customerNote = input.customerNote.trim() || null;
  const updated = await getDiagnosticRepository().updateSession(session.id, {
    engineState: { ...session.engineState, customerNote },
    result: session.result ? { ...session.result, customerNote } : null,
  });
  recordDomainEvent('diagnostic', 'update_note', 'ok');
  return toPublicDiagnosticSession(updated);
}

export async function requestMyExpertReview(
  authHeader: string | undefined,
  sessionId: string,
  input: RequestExpertReviewInput,
): Promise<DiagnosticSession> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  if (session.status === 'questioning') {
    throw new AppError('INVALID_SESSION_STATE', 'Сначала завершите диагностику проблемы', 409);
  }
  const state = session.engineState;
  state.ragRetrieval ??= await retrieveCases(focusedQuery(session), state);
  const triggerReason =
    input.triggerReason ??
    (state.ragRetrieval.coverage === 'none'
      ? 'out_of_rag'
      : state.proposalRevision >= 3
        ? 'multiple_corrections'
        : session.result?.aiAssessment.estimatedComplexity === 'high'
          ? 'high_complexity'
          : 'manual');
  state.expertReview = {
    status: 'pending',
    triggerReason,
    depositModel: 'refundable_escrow_credit',
    depositAmountRub: 5000,
    customerComment: input.customerComment?.trim() || null,
    expertName: null,
    expertConclusion: null,
    recommendedApproachOverride: null,
    addedToRagCaseId: null,
    requestedAt: new Date().toISOString(),
    resolvedAt: null,
  };
  const updated = await getDiagnosticRepository().updateSession(session.id, { engineState: state });
  recordDomainEvent('diagnostic', 'request_expert_review', 'ok');
  return toPublicDiagnosticSession(updated);
}

export async function resolveMyExpertReview(
  authHeader: string | undefined,
  sessionId: string,
  input: ResolveExpertReviewInput,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  const review = session.engineState.expertReview;
  if (!review || session.status === 'questioning') {
    throw new AppError('INVALID_SESSION_STATE', 'Проверка экспертом не запрошена', 409);
  }
  if (review.status === 'approved_by_expert') return toPublicDiagnosticSession(session);

  const query = focusedQuery(session);
  const snapshot =
    session.status === 'awaiting_confirmation'
      ? await processDiagnosticConfirmation({
          current: session,
          requestType: session.requestType,
          rawQuery: query,
          profile: workspace.profile,
          decision: 'confirm',
          turnsCount: session.turns.length - (session.engineState.focusTurnOffset ?? 0),
        })
      : null;
  const result = snapshot?.result ?? session.result;
  if (!result) throw new AppError('INVALID_SESSION_STATE', 'Не сформировано ТЗ', 409);
  const state = snapshot?.engineState ?? session.engineState;
  if (input.customerNote !== undefined) {
    state.customerNote = input.customerNote.trim() || null;
    result.customerNote = state.customerNote;
  }
  const assessment = result.aiAssessment;
  const approach = input.recommendedApproachOverride ?? assessment.recommendedApproach;
  const conclusion =
    input.expertConclusion?.trim() ||
    `Проверено ТЗ по процессу «${result.taskCard.affectedProcesses[1] ?? result.taskCard.confirmedProblem}». Рекомендуется: ${SOLUTION_APPROACH_LABELS[approach]}. До масштабирования согласовать метрики пилота, права доступа и порядок обработки исключений.`;
  const problemProposal = snapshot?.problemProposal ?? session.problemProposal;
  if (input.recommendedApproachOverride) {
    assessment.recommendedApproach = approach;
    assessment.isAiNeeded = approachNeedsAi(approach);
    assessment.aiSuitabilityVerdict = assessment.isAiNeeded ? 'recommended' : 'not_needed';
    assessment.secondaryApproaches = assessment.secondaryApproaches.filter(
      (other) => other !== approach,
    );
    assessment.rationale = conclusion;
    assessment.suggestedNextStep =
      'Проверить согласованный с экспертом подход на пилотном участке.';
    // The initial confirmation and expert resolution can be part of the same operation.
    result.technicalSpec = buildVersionedSpecification(
      workspace.profile,
      session.engineState,
      result,
    );
    state.tzVersion = result.technicalSpec.version;
    if (problemProposal) {
      problemProposal.proposedSolution = approach;
      problemProposal.isAiNeeded = assessment.isAiNeeded;
      problemProposal.aiSuitabilityVerdict = assessment.aiSuitabilityVerdict;
      problemProposal.approachRationale = assessment.rationale;
      problemProposal.estimatedBudgetRange = result.technicalSpec.estimatedBudgetRange;
    }
  }
  state.expertReview = {
    ...review,
    status: 'approved_by_expert',
    expertName: input.expertName ?? 'Дежурный тех. архитектор платформы',
    expertConclusion: conclusion,
    recommendedApproachOverride: input.recommendedApproachOverride ?? null,
    resolvedAt: new Date().toISOString(),
  };
  const repository = getDiagnosticRepository();
  state.ragRetrieval = await retrieveCases(query, state);
  if (state.ragRetrieval.coverage === 'none') {
    const item = approvedRagCase(`expert-${randomUUID()}`, result);
    await repository.insertRagCase(item);
    state.expertReview.addedToRagCaseId = item.id;
    state.ragRetrieval = await retrieveCases(query, state);
  }
  const updated = await repository.updateSession(session.id, {
    ...snapshot,
    problemProposal,
    engineState: state,
    result,
  });
  await syncDiagnosticOutcomeToBusinessProfile({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: session.businessRequestId,
    actionType: 'diagnostic_completed',
    summary: `Технический эксперт согласовал ТЗ. Подход: ${SOLUTION_APPROACH_LABELS[approach]}`,
    payload: {
      sessionId,
      expertReviewStatus: state.expertReview.status,
      recommendedApproach: approach,
      addedToRagCaseId: state.expertReview.addedToRagCaseId,
    },
    requestPatch: { status: 'solution_matched', ...buildDiagnosticRequestSyncSummary(result) },
  });
  recordDomainEvent('diagnostic', 'resolve_expert_review', 'ok');
  return toPublicDiagnosticSession(updated);
}

export interface DiagnosticSessionTzInfo {
  sessionId: string;
  businessProfileId: string;
  createdByUserId: string;
  projectTitle: string;
  tzVersion: number;
  approvedAt: string | null;
  requiresExplicitApproval?: boolean;
  sourceProjectId: string | null;
  preselectedContractorId: string | null;
  isFastTrack: boolean;
}

export async function findDiagnosticSessionTzInfo(
  sessionId: string,
): Promise<DiagnosticSessionTzInfo | null> {
  const session = await getDiagnosticRepository().findSessionById(sessionId);
  if (session?.status !== 'completed' || !session.result) {
    return null;
  }
  const spec = session.result.technicalSpec;
  const tzVersion = spec?.version ?? session.problemProposal?.revision ?? 1;
  return {
    sessionId: session.id,
    businessProfileId: session.businessProfileId,
    createdByUserId: session.createdByUserId,
    projectTitle:
      session.result.taskCard.confirmedProblem.slice(0, 120) ||
      spec?.title ||
      'Проект автоматизации',
    tzVersion,
    approvedAt: spec?.approvedAt ?? null,
    requiresExplicitApproval: Boolean(session.engineState.customerDiagnostic),
    sourceProjectId: session.sourceProjectId ?? null,
    preselectedContractorId: session.preselectedContractorId ?? null,
    isFastTrack: session.isFastTrack ?? false,
  };
}

type DiagnosticWorkspaceProfile = Awaited<
  ReturnType<typeof getCustomerWorkspaceForDiagnostic>
>['workspace']['profile'];

const FAST_TRACK_CLARIFICATION_QUESTION_ID = 'fast_track_substantial_clarification';

function hasExplicitTargetOrVolume(text: string): boolean {
  return /(целев|результат|сократ|снизить|уменьш|увелич|ускор|%|₽|руб|в\s+(неделю|месяц|день|час)|заявок|документов|операций|сотрудник|интеграц|внедр|автоматизир)/i.test(
    text,
  );
}

function derivePreviousTechnologies(session: StoredDiagnosticSession): string[] {
  const technologies = session.facts
    .filter((fact) => /технолог|систем/i.test(`${fact.key} ${fact.label}`))
    .flatMap((fact) => fact.value.split(/[,;]/))
    .map((item) => item.trim())
    .filter(Boolean);
  return Array.from(new Set(technologies));
}

function buildInheritedContext(
  sourceSession: StoredDiagnosticSession,
  systems: ReadonlyArray<{ name: string }>,
): InheritedProjectContextSummary {
  const spec = sourceSession.result?.technicalSpec ?? null;
  return {
    sourceProjectId: sourceSession.id,
    sourceProjectTitle:
      spec?.title ??
      sourceSession.fastTrackTitle ??
      sourceSession.result?.taskCard.confirmedProblem.slice(0, 120) ??
      sourceSession.rawQuery.slice(0, 120),
    businessContextInherited: true,
    inheritedSystems: systems.map((system) => system.name),
    inheritedTechnologies: derivePreviousTechnologies(sourceSession),
    inheritedMaterialDocumentIds: [...sourceSession.attachedDocumentIds],
  };
}

function buildFastTrackChangeReason(
  newL0Label: string,
  originalL0Label: string,
  newApproachLabel: string | null,
  originalApproachLabel: string | null,
): string {
  const parts: string[] = [];
  if (newL0Label !== originalL0Label) {
    parts.push(`новая задача относится к контуру «${newL0Label}» вместо «${originalL0Label}»`);
  }
  if (newApproachLabel && originalApproachLabel && newApproachLabel !== originalApproachLabel) {
    parts.push(
      `изменяется рекомендуемый класс решения: «${newApproachLabel}» вместо «${originalApproachLabel}»`,
    );
  }
  return `Задача существенно отличается от исходного проекта: ${parts.join('; ')}. Уточните целевой результат, объём работ и ожидаемый эффект, чтобы сформировать корректное ТЗ.`;
}

function buildFastTrackClarificationQuestion(
  reason: string,
  scenarioId: string,
): DiagnosticQuestion {
  return {
    id: FAST_TRACK_CLARIFICATION_QUESTION_ID,
    slotKey: FAST_TRACK_CLARIFICATION_QUESTION_ID,
    scenarioId,
    moduleId: null,
    title:
      'Опишите, что именно изменилось по сравнению с прошлым проектом: целевой результат, объём и ожидаемый эффект новой задачи.',
    rationale: reason,
    answerFormat: 'free_text',
    options: [],
    numberConfig: null,
    allowSkip: false,
    phase: 'enrichment',
  };
}

function applyFastTrackSpecification(input: {
  spec: TechnicalSpecification;
  title: string;
  uploadedTzText?: string;
  inheritedContext: InheritedProjectContextSummary | null;
  desiredTimeline: DesiredTimeline;
  definedBudgetRub: number | null;
}): TechnicalSpecification {
  const timelineSection = input.spec.sections.find((section) => section.id === 'timeline_budget');
  const sections = input.spec.sections
    .filter((section) => section.id !== 'timeline_budget')
    .map((section) => ({ ...section }));

  if (input.uploadedTzText) {
    sections.push({
      id: 'uploaded_tz',
      title: 'Загруженное ТЗ заказчика',
      content: input.uploadedTzText.trim(),
    });
  }

  if (input.inheritedContext) {
    const inheritedLines = [
      input.inheritedContext.inheritedSystems.length > 0
        ? `Системы из прошлого проекта: ${input.inheritedContext.inheritedSystems.join(', ')}.`
        : null,
      input.inheritedContext.inheritedTechnologies.length > 0
        ? `Технологии из прошлого проекта: ${input.inheritedContext.inheritedTechnologies.join(', ')}.`
        : null,
    ].filter((line): line is string => Boolean(line));
    if (inheritedLines.length > 0) {
      sections.push({
        id: 'inherited_context',
        title: 'Контекст прошлого проекта',
        content: inheritedLines.join(' '),
      });
    }
  }

  if (timelineSection) {
    sections.push({ ...timelineSection });
  }

  return {
    ...input.spec,
    title: input.title,
    approvedAt: null,
    desiredTimeline: input.desiredTimeline,
    definedBudgetRub: input.definedBudgetRub,
    sections,
  };
}

async function completeFastTrackSnapshot(input: {
  snapshot: Awaited<ReturnType<typeof initializeDiagnosticSession>>;
  rawQuery: string;
  profile: DiagnosticWorkspaceProfile;
  desiredTimeline?: DesiredTimeline;
  definedBudgetRub?: number | null;
  customerNote?: string;
}): Promise<Awaited<ReturnType<typeof processDiagnosticConfirmation>>> {
  const current =
    input.snapshot.status === 'awaiting_confirmation'
      ? input.snapshot
      : {
          ...input.snapshot,
          status: 'awaiting_confirmation' as const,
          currentQuestion: null,
        };
  return processDiagnosticConfirmation({
    current,
    requestType: 'knows_problem',
    rawQuery: input.rawQuery,
    profile: input.profile,
    decision: 'confirm',
    desiredTimeline: input.desiredTimeline,
    definedBudgetRub: input.definedBudgetRub,
    customerNote: input.customerNote,
    turnsCount: 0,
  });
}

function assertContractorAdmitted(
  contractor: NonNullable<Awaited<ReturnType<typeof findContractorFullProfileById>>>,
): void {
  if (contractor.verificationStatus !== 'approved') {
    throw new AppError('CONTRACTOR_NOT_ELIGIBLE', 'Допуск исполнителя не подтверждён', 409);
  }
  const hasBlockingRestriction =
    contractor.reputationSnapshot?.transactional.hasActiveBlockingRestriction === true ||
    (contractor.violations ?? []).some(
      (violation) =>
        !violation.revokedAt &&
        (violation.severity === 'blocking_restriction' || violation.blocksNewInvitations),
    );
  if (hasBlockingRestriction) {
    throw new AppError(
      'CONTRACTOR_RESTRICTED',
      'У исполнителя действует блокирующее ограничение на новые приглашения и сделки',
      409,
    );
  }
}

export async function createMyFastTrackProject(
  authHeader: string | undefined,
  input: CreateFastTrackProjectRequest,
): Promise<CreateFastTrackProjectResponse> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);

  const contractor = await findContractorFullProfileById(input.contractorId);
  if (!contractor) {
    throw new AppError('CONTRACTOR_NOT_FOUND', 'Исполнитель не найден', 404);
  }
  assertContractorAdmitted(contractor);
  await assertNoCounterpartySelfDealing({
    customer: {
      userId: user.id,
      businessProfileId: workspace.profile.id,
      organizationId: workspace.profile.organizationId ?? null,
      inn: workspace.profile.inn,
    },
    contractor: {
      contractorId: contractor.id,
      ownerUserId: contractor.ownerUserId ?? null,
      organizationId: contractor.organizationId ?? null,
      inn: contractor.legalProfile.inn,
    },
  });

  let sourceSession: StoredDiagnosticSession | null = null;
  if (input.sourceProjectId) {
    sourceSession = await getOwnedSessionOrThrow(workspace.profile.id, input.sourceProjectId);
  }

  const usePreviousContext = input.usePreviousContext === true && sourceSession !== null;
  const inheritedDocumentIds =
    usePreviousContext && sourceSession ? sourceSession.attachedDocumentIds : [];
  const mergedDocumentIds = Array.from(
    new Set([...(input.documentIds ?? []), ...inheritedDocumentIds]),
  );
  const attachedDocuments = await resolveSelectedProfileDocuments(user.id, mergedDocumentIds);

  const rawQuery = `${input.title}. ${input.taskDescription}`;
  const snapshot = await initializeDiagnosticSession({
    profile: workspace.profile,
    systems: workspace.systems,
    documents: attachedDocuments,
    requestType: 'knows_problem',
    rawQuery,
    websiteUrl: workspace.profile.website,
    ragRetrieval: await retrieveCases(rawQuery),
  });

  const completed = await completeFastTrackSnapshot({
    snapshot,
    rawQuery,
    profile: workspace.profile,
    desiredTimeline: input.desiredTimeline,
    definedBudgetRub: input.definedBudgetRub,
    customerNote: input.customerNote,
  });

  const inheritedContext =
    usePreviousContext && sourceSession
      ? buildInheritedContext(sourceSession, workspace.systems)
      : null;

  const originalApproach =
    sourceSession?.result?.aiAssessment.recommendedApproach ??
    sourceSession?.problemProposal?.proposedSolution ??
    null;
  const newApproach = completed.result?.aiAssessment.recommendedApproach ?? null;
  const functionChanged =
    sourceSession !== null &&
    completed.classification.businessFunctionL0 !== sourceSession.classification.businessFunctionL0;
  const approachChanged =
    sourceSession !== null && originalApproach !== null && newApproach !== originalApproach;
  const requiresClarification =
    Boolean(sourceSession) &&
    !input.uploadedTzText &&
    (functionChanged || approachChanged) &&
    input.taskDescription.trim().length < 220 &&
    !hasExplicitTargetOrVolume(`${input.title} ${input.taskDescription}`);

  const substantialChangeReason =
    requiresClarification && sourceSession
      ? buildFastTrackChangeReason(
          DIAGNOSTIC_FUNCTION_L0_LABELS[completed.classification.businessFunctionL0],
          DIAGNOSTIC_FUNCTION_L0_LABELS[sourceSession.classification.businessFunctionL0],
          newApproach ? SOLUTION_APPROACH_LABELS[newApproach] : null,
          originalApproach ? SOLUTION_APPROACH_LABELS[originalApproach] : null,
        )
      : null;

  const businessRequest = await ensureDiagnosticBusinessRequest({
    userId: user.id,
    profileId: workspace.profile.id,
    requestType: 'knows_problem',
    rawQuery,
  });

  const completedResult = completed.result;
  if (!completedResult) {
    throw new Error('Fast-Track diagnostic completion is missing final result');
  }
  const technicalSpec = applyFastTrackSpecification({
    spec:
      completedResult.technicalSpec ??
      buildVersionedSpecification(workspace.profile, completed.engineState, completedResult),
    title: input.title,
    uploadedTzText: input.uploadedTzText,
    inheritedContext,
    desiredTimeline: input.desiredTimeline ?? '1_2_months',
    definedBudgetRub: input.definedBudgetRub ?? null,
  });
  const result = { ...completedResult, technicalSpec };

  const repository = getDiagnosticRepository();
  const created = await repository.createSession({
    businessProfileId: workspace.profile.id,
    businessRequestId: businessRequest.id,
    createdByUserId: user.id,
    kbVersion: snapshot.kbVersion,
    requestType: 'knows_problem',
    rawQuery,
    websiteUrl: workspace.profile.website,
    attachedDocumentIds: attachedDocuments.map((document) => document.id),
    status: requiresClarification ? 'questioning' : 'completed',
    sufficiencyScore: requiresClarification ? Math.min(completed.sufficiencyScore, 0.82) : 1,
    prepopulatedSlotKeys: snapshot.prepopulatedSlotKeys,
    classification: completed.classification,
    activeScenarios: snapshot.activeScenarios,
    symptoms: completed.symptoms,
    facts: completed.facts,
    hypotheses: completed.hypotheses,
    currentQuestion: requiresClarification
      ? buildFastTrackClarificationQuestion(
          substantialChangeReason ?? 'Требуется уточнение новой задачи',
          completed.engineState.primaryScenarioId,
        )
      : null,
    problemProposal: completed.problemProposal,
    result: requiresClarification ? null : result,
    sourceProjectId: input.sourceProjectId ?? null,
    preselectedContractorId: input.contractorId,
    isFastTrack: true,
    usePreviousContext,
    fastTrackTitle: input.title,
    substantialChangeDetected: requiresClarification,
    substantialChangeReason,
    engineState: completed.engineState,
  });

  await syncDiagnosticOutcomeToBusinessProfile({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: businessRequest.id,
    actionType: 'diagnostic_completed',
    summary: requiresClarification
      ? `Fast-Track проект «${input.title}» требует уточнения существенного изменения задачи`
      : `Fast-Track проект «${input.title}» сформирован по контексту повторного сотрудничества`,
    payload: {
      sessionId: created.id,
      isFastTrack: true,
      requiresClarification,
      sourceProjectId: input.sourceProjectId ?? null,
      contractorId: input.contractorId,
    },
    requestPatch: requiresClarification ? undefined : { status: 'solution_matched' },
  });

  recordDomainEvent(
    'diagnostic',
    'fast_track_created',
    requiresClarification ? 'clarification_needed' : 'tz_draft_ready',
  );

  return {
    session: toPublicDiagnosticSession(created),
    requiresClarification,
    substantialChangeReason,
    inheritedContext,
  };
}

export async function submitMyFastTrackClarification(
  authHeader: string | undefined,
  sessionId: string,
  input: SubmitFastTrackClarificationRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  if (!session.isFastTrack) {
    throw new AppError('INVALID_SESSION_STATE', 'Сессия не является Fast-Track проектом', 409);
  }
  if (session.status !== 'questioning') {
    throw new AppError(
      'INVALID_SESSION_STATE',
      'Уточнение доступно только для Fast-Track сессии в статусе вопроса',
      409,
    );
  }

  const question = session.currentQuestion;
  const rawQuery = `${session.rawQuery}\nУточнение: ${input.clarificationAnswer}`;
  await getDiagnosticRepository().appendTurn({
    sessionId: session.id,
    stepNumber: session.turns.length + 1,
    question:
      question ??
      buildFastTrackClarificationQuestion(
        session.substantialChangeReason ?? 'Требуется уточнение новой задачи',
        session.engineState.primaryScenarioId,
      ),
    answerDisplay: input.clarificationAnswer,
    answeredFormat: 'free_text',
    skipped: false,
    attachedDocumentIds: [],
    rawAnswerPayload: { clarificationAnswer: input.clarificationAnswer },
  });

  const completed = await completeFastTrackSnapshot({
    snapshot: {
      ...session,
      status: 'awaiting_confirmation',
      currentQuestion: null,
    },
    rawQuery,
    profile: workspace.profile,
    desiredTimeline: session.engineState.desiredTimeline,
    definedBudgetRub: session.engineState.definedBudgetRub,
    customerNote: session.engineState.customerNote ?? undefined,
  });

  const sourceSession = session.sourceProjectId
    ? await getDiagnosticRepository().findSessionById(session.sourceProjectId)
    : null;
  const inheritedContext =
    session.usePreviousContext && sourceSession
      ? buildInheritedContext(sourceSession, workspace.systems)
      : null;

  const completedResult = completed.result;
  if (!completedResult) {
    throw new Error('Fast-Track clarification is missing final result');
  }
  const technicalSpec = applyFastTrackSpecification({
    spec:
      completedResult.technicalSpec ??
      buildVersionedSpecification(workspace.profile, completed.engineState, completedResult),
    title: session.fastTrackTitle ?? session.rawQuery.slice(0, 120),
    inheritedContext,
    desiredTimeline: session.engineState.desiredTimeline ?? '1_2_months',
    definedBudgetRub: session.engineState.definedBudgetRub ?? null,
  });
  const result = { ...completedResult, technicalSpec };

  const updated = await getDiagnosticRepository().updateSession(session.id, {
    status: 'completed',
    sufficiencyScore: 1,
    classification: completed.classification,
    activeScenarios: completed.activeScenarios,
    symptoms: completed.symptoms,
    facts: completed.facts,
    hypotheses: completed.hypotheses,
    currentQuestion: null,
    problemProposal: completed.problemProposal,
    result,
    engineState: completed.engineState,
  });

  await syncDiagnosticOutcomeToBusinessProfile({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: session.businessRequestId,
    actionType: 'diagnostic_completed',
    summary: `Fast-Track проект «${session.fastTrackTitle ?? input.clarificationAnswer.slice(0, 80)}» уточнён и готов к утверждению ТЗ`,
    payload: {
      sessionId: session.id,
      clarificationAnswer: input.clarificationAnswer,
    },
    requestPatch: { status: 'solution_matched' },
  });

  recordDomainEvent('diagnostic', 'fast_track_clarified', 'ok');
  return toPublicDiagnosticSession(updated);
}

function requireStructuredBrief(session: StoredDiagnosticSession): CustomerDiagnosticState {
  const state = session.engineState.customerDiagnostic;
  if (!state) throw new AppError('CUSTOMER_BRIEF_REQUIRED', 'Сначала заполните бриф', 409);
  return state;
}

function describeCustomerTzTerms(document: CustomerTzDocument): string {
  const budget =
    document.budgetMin !== null || document.budgetMax !== null
      ? `${[document.budgetMin, document.budgetMax].filter((item) => item !== null).join('–')} ₽`
      : 'не указан';
  return `Срок: ${document.timeline}. Бюджет заказчика: ${budget}.`;
}

function approveCustomerTzDocument(
  document: CustomerTzDocument,
  input: ApproveTechnicalSpecRequest,
): CustomerTzDocument {
  const budgetMin = input.budgetMin === undefined ? document.budgetMin : input.budgetMin;
  const budgetMax = input.budgetMax === undefined ? document.budgetMax : input.budgetMax;
  const weeksMin = input.weeksMin ?? document.weeksMin;
  const weeksMax = input.weeksMax ?? document.weeksMax;
  if (weeksMin > weeksMax || (budgetMin !== null && budgetMax !== null && budgetMin > budgetMax)) {
    throw new AppError('INVALID_TZ_TERMS', 'Проверьте диапазоны бюджета и срока', 400);
  }
  return {
    ...document,
    budgetMin,
    budgetMax,
    weeksMin,
    weeksMax,
    timeline: `${weeksMin}–${weeksMax} нед.`,
    notes: input.notes ?? input.customerNote ?? document.notes,
    approvedVersion: document.version,
  };
}

async function saveCustomerDiagnosticDraft(
  session: StoredDiagnosticSession,
  state: CustomerDiagnosticState,
  contextPatch: Pick<StoredDiagnosticSession, 'websiteUrl'> = { websiteUrl: session.websiteUrl },
  rag = session.engineState.ragRetrieval,
): Promise<DiagnosticSession> {
  const updated = await getDiagnosticRepository().updateSession(
    session.id,
    {
      ...contextPatch,
      status: 'awaiting_confirmation',
      currentQuestion: null,
      result: null,
      engineState: {
        ...session.engineState,
        customerDiagnostic: invalidateCustomerTz(state),
        expertReview: null,
        ragRetrieval: rag,
      },
    },
    session.updatedAt,
  );
  if (session.result?.technicalSpec) {
    await emitMatchingInvalidation({
      trigger: 'SpecificationVersionChanged',
      sessionId: session.id,
      reason: 'Данные диагностики изменились, ТЗ требуется пересобрать',
    });
  }
  return toPublicDiagnosticSession(updated);
}

export async function submitMyCustomerBrief(
  authHeader: string | undefined,
  sessionId: string,
  brief: CustomerDiagnosticBrief,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  const previous = session.engineState.customerDiagnostic;
  const prefill = user.customerProfile.preferences?.prefillCompany !== false;
  const { profile, systems } = workspace;
  const context: CustomerCompanyContext = {
    company:
      brief.company ?? previous?.companyContext.company ?? (prefill ? profile.companyName : ''),
    website: brief.website ?? previous?.companyContext.website ?? session.websiteUrl ?? '',
    business:
      brief.business ??
      previous?.companyContext.business ??
      session.engineState.businessDescription ??
      (prefill ? (profile.businessDescription.value ?? '') : ''),
    industry: brief.industry,
    scale:
      brief.scale ??
      previous?.companyContext.scale ??
      (prefill ? toCustomerCompanyScale(profile.employeeRange) : ''),
    software: brief.system === 'Да' ? brief.software : '',
    areas: brief.areas,
  };
  const docs = (await listProfileDocumentsForDiagnostic(user.id)).filter((doc) =>
    session.attachedDocumentIds.includes(doc.id),
  );
  const excerpts = docs
    .map((doc) => doc.extractedText)
    .filter(Boolean)
    .join('\n')
    .slice(0, 8000);
  const rag = await retrieveCases(
    [session.rawQuery, brief.expected, brief.additional, excerpts].join('\n'),
    session.engineState,
  );
  const pairs = await synthesizeCustomerDiagnosis({
    rawQuery: session.rawQuery,
    problems: session.engineState.detectedPains.map((pain) => pain.fragment),
    brief,
    context,
    documentExcerpts: excerpts,
    rag,
  });
  const updatedWorkspace = await updateMyCustomerCompany(authHeader, {
    industry: brief.industry,
    company: brief.company,
    website: brief.website ?? session.websiteUrl ?? undefined,
    business: brief.business ?? (context.business || undefined),
    scale: brief.scale,
    areas: brief.areas,
    software: brief.system === 'Не знаю' && systems.length ? undefined : context.software,
  });
  if (context.website) context.website = updatedWorkspace.profile?.website ?? '';
  const updated = await saveCustomerDiagnosticDraft(
    session,
    {
      brief,
      companyContext: context,
      diagnosisPairs: pairs,
      estimate: estimateCustomerDiagnosis(pairs, context),
      deadline: previous?.deadline ?? null,
      tzDocument: previous?.tzDocument ?? null,
      refinementHistory: [],
    },
    { websiteUrl: context.website || null },
    rag,
  );
  recordDomainEvent('diagnostic', 'customer_brief', 'ok');
  return updated;
}

export async function updateMyCustomerDiagnosticReview(
  authHeader: string | undefined,
  sessionId: string,
  { weeksMin, weeksMax, ...company }: UpdateCustomerDiagnosticReview,
): Promise<DiagnosticSession> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  const state = requireStructuredBrief(session);
  const context = { ...state.companyContext, ...company };
  if (Object.keys(company).length) {
    const updated = await updateMyCustomerCompany(authHeader, company);
    if (company.website !== undefined) context.website = updated.profile?.website ?? '';
  }
  const updated = await saveCustomerDiagnosticDraft(
    session,
    {
      ...state,
      companyContext: context,
      estimate: estimateCustomerDiagnosis(state.diagnosisPairs, context),
      deadline:
        weeksMin !== undefined && weeksMax !== undefined ? { weeksMin, weeksMax } : state.deadline,
    },
    { websiteUrl: context.website || null },
  );
  recordDomainEvent('diagnostic', 'customer_review', 'ok');
  return updated;
}

export async function refineMyCustomerDiagnosis(
  authHeader: string | undefined,
  sessionId: string,
  input: RefineCustomerDiagnosis,
) {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  const state = requireStructuredBrief(session);
  const pair = state.diagnosisPairs[input.pairIndex];
  if (!pair) throw new AppError('DIAGNOSIS_PAIR_NOT_FOUND', 'Задача не найдена', 404);
  const context = JSON.stringify([
    session.id,
    session.updatedAt,
    pair.id,
    input.mode,
    input.prompt,
  ]);
  const proposedPair =
    input.apply && input.previewToken
      ? readRefinementPreview(context, input.previewToken)
      : await proposeCustomerRefinement(
          pair,
          state.companyContext,
          input,
          await retrieveCases(`${pair.problem} ${input.prompt}`, session.engineState),
        );
  const changes = describeRefinement(pair, proposedPair);
  if (!input.apply)
    return { proposedPair, changes, previewToken: issueRefinementPreview(context, proposedPair) };
  const pairs = state.diagnosisPairs.map((item) => (item.id === pair.id ? proposedPair : item));
  const updated = await saveCustomerDiagnosticDraft(session, {
    ...state,
    diagnosisPairs: pairs,
    estimate: estimateCustomerDiagnosis(pairs, state.companyContext),
    refinementHistory: [
      ...state.refinementHistory,
      {
        proposedPair,
        changes,
        mode: input.mode,
        prompt: input.prompt,
        createdAt: new Date().toISOString(),
      },
    ],
  });
  recordDomainEvent('diagnostic', 'customer_refinement_applied', 'ok');
  return { proposedPair, changes, session: updated };
}

const pendingTz = new Map<string, Promise<DiagnosticSession>>();

export async function generateMyCustomerTz(
  authHeader: string | undefined,
  sessionId: string,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);
  const state = requireStructuredBrief(session);
  if (state.tzDocument?.confirmed && session.result?.technicalSpec)
    return toPublicDiagnosticSession(session);
  // Only share work after ownership checks, and never across edits to the brief.
  const key = `${session.id}:${session.updatedAt}`;
  const pending = pendingTz.get(key);
  if (pending) return pending;
  const generation = generateCustomerTz(session, state, workspace.profile, user.id);
  pendingTz.set(key, generation);
  try {
    return await generation;
  } finally {
    pendingTz.delete(key);
  }
}

async function generateCustomerTz(
  session: StoredDiagnosticSession,
  state: CustomerDiagnosticState,
  profile: DiagnosticWorkspaceProfile,
  userId: string,
): Promise<DiagnosticSession> {
  const sessionId = session.id;
  const { diagnosisPairs: pairs, companyContext: context } = state;
  const query = { requestType: session.requestType, rawQuery: session.rawQuery };
  const draft = recalculateDiagnosticConfirmationDraft(
    session,
    query,
    {
      ...profile,
      companyName: context.company,
      website: context.website || null,
      industry: { ...profile.industry, value: context.industry },
      businessDescription: { ...profile.businessDescription, value: context.business },
      activities: { ...profile.activities, value: context.areas },
    },
    {
      problemStatement: pairs.map((pair) => pair.problem).join('\n'),
      expectedOutcome: pairs.map((pair) => pair.target).join('\n'),
      primaryCauses: pairs.map((pair) => pair.cause),
    },
  );
  const rag = await retrieveCases(
    pairs.map((pair) => `${pair.problem} ${pair.solution}`).join('\n'),
    draft.engineState,
  );
  draft.engineState.ragRetrieval = rag;
  const next = await processDiagnosticConfirmation({
    ...query,
    current: { ...session, ...draft, status: 'awaiting_confirmation' },
    profile,
    decision: 'confirm',
    turnsCount: session.turns.length,
  });
  const result = next.result;
  const spec = result?.technicalSpec;
  if (!result || !spec) throw new Error('Technical specification generation failed');
  const document = await renderCustomerTz(state, spec.version, rag);
  const sections = [
    ['context', 'Контекст компании', document.context],
    ['goal', 'Цель проекта', document.goal],
    ['scope', 'Объём работ', document.scope],
    ['acceptance', 'Критерии приёмки', document.acceptance],
    ['requirements', 'Функциональные требования', document.requirements],
    ['deliverables', 'Результаты поставки', document.deliverables],
    ['timeline_budget', 'Сроки и бюджет', describeCustomerTzTerms(document)],
    ['risks', 'Риски', document.risks],
  ];
  spec.sections = sections.map(([id, title, content]) => ({
    id: id ?? '',
    title: title ?? '',
    content: content ?? '',
  }));
  spec.estimatedBudgetRange = {
    ...spec.estimatedBudgetRange,
    minRub: state.estimate.priceMin,
    maxRub: state.estimate.priceMax,
    formattedLabel: `${state.estimate.priceMin}–${state.estimate.priceMax} ₽`,
  };
  next.engineState.customerDiagnostic = { ...state, tzDocument: document };
  const updated = await getDiagnosticRepository().updateSession(sessionId, next, session.updatedAt);
  await syncDiagnosticOutcomeToBusinessProfile({
    userId,
    profileId: profile.id,
    businessRequestId: session.businessRequestId,
    actionType: 'diagnostic_completed',
    summary: `Сформировано ТЗ версии ${document.version}`,
    payload: { sessionId, version: document.version },
    requestPatch: { status: 'diagnosing', ...buildDiagnosticRequestSyncSummary(result) },
  });
  await emitMatchingInvalidation({
    trigger: 'SpecificationVersionChanged',
    sessionId,
    reason: `Сформирована версия ТЗ ${document.version}`,
  });
  recordDomainEvent('diagnostic', 'customer_generate_tz', 'ok');
  return toPublicDiagnosticSession(updated);
}

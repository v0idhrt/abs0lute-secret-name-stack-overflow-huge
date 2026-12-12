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
  validateSafePublicUrl,
} from '@api/modules/business-profile';
import type {
  ApproveTechnicalSpecRequest,
  ConfirmDiagnosticProblemRequest,
  DiagnosticSession,
  FocusMixedPainRequest,
  ListDiagnosticSessionsResponse,
  RequestExpertReviewInput,
  ResolveExpertReviewInput,
  StartDiagnosticSessionRequest,
  SubmitDiagnosticAnswerRequest,
  UpdateDiagnosticConfirmationDraftRequest,
  UpdateDiagnosticCustomerNoteRequest,
} from '@app/shared';
import { SOLUTION_APPROACH_LABELS } from '@app/shared';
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
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const sessions = await getDiagnosticRepository().listSessionsByProfileId(
    workspace.profile.id,
    businessRequestId,
  );
  recordDomainEvent('diagnostic', 'list_sessions', 'ok');
  return { sessions };
}

export async function startMyDiagnosticSession(
  authHeader: string | undefined,
  input: StartDiagnosticSessionRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);

  let validatedWebsiteUrl = workspace.profile.website;
  if (input.websiteUrl && input.websiteUrl.trim().length > 0) {
    const parsedUrl = await validateSafePublicUrl(input.websiteUrl.trim(), {
      skipDnsLookup: true,
    });
    validatedWebsiteUrl = parsedUrl.toString();
  }

  const attachedDocuments = await resolveSelectedProfileDocuments(user.id, input.documentIds);

  const businessRequest = await ensureDiagnosticBusinessRequest({
    userId: user.id,
    profileId: workspace.profile.id,
    businessRequestId: input.businessRequestId,
    requestType: input.requestType,
    rawQuery: input.rawQuery,
  });

  const snapshot = await initializeDiagnosticSession({
    businessDescription: input.businessDescription,
    ragRetrieval: await retrieveCases(input.rawQuery),
    profile: workspace.profile,
    systems: workspace.systems,
    documents: attachedDocuments,
    requestType: input.requestType,
    rawQuery: input.rawQuery,
    websiteUrl: validatedWebsiteUrl,
  });

  const created = await getDiagnosticRepository().createSession({
    businessProfileId: workspace.profile.id,
    businessRequestId: businessRequest.id,
    createdByUserId: user.id,
    kbVersion: snapshot.kbVersion,
    requestType: input.requestType,
    rawQuery: input.rawQuery,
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
  const customerNote =
    input.customerNote === undefined
      ? session.result.customerNote
      : input.customerNote.trim() || null;
  const terms = {
    desiredTimeline: input.desiredTimeline ?? spec.desiredTimeline,
    definedBudgetRub:
      input.definedBudgetRub === undefined ? spec.definedBudgetRub : input.definedBudgetRub,
  };
  const technicalSpec = approveTechnicalSpecification(spec, terms);
  const updated = await getDiagnosticRepository().updateSession(sessionId, {
    engineState: { ...session.engineState, ...terms, customerNote, tzVersion: spec.version },
    problemProposal: session.problemProposal ? { ...session.problemProposal, ...terms } : null,
    result: { ...session.result, technicalSpec, customerNote },
  });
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
  };
}

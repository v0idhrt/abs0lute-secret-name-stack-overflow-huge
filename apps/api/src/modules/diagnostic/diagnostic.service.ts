import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import {
  type DiagnosticProfileDocument,
  ensureDiagnosticBusinessRequest,
  getCustomerWorkspaceForDiagnostic,
  listProfileDocumentsForDiagnostic,
  syncDiagnosticOutcomeToBusinessProfile,
  validateSafePublicUrl,
} from '@api/modules/business-profile';
import type {
  ConfirmDiagnosticProblemRequest,
  DiagnosticSession,
  ListDiagnosticSessionsResponse,
  StartDiagnosticSessionRequest,
  SubmitDiagnosticAnswerRequest,
} from '@app/shared';
import {
  buildDiagnosticRequestSyncSummary,
  initializeDiagnosticSession,
  processDiagnosticAnswer,
  processDiagnosticConfirmation,
} from './diagnostic.engine';
import {
  getDiagnosticRepository,
  type StoredDiagnosticSession,
  toPublicDiagnosticSession,
} from './diagnostic.repository';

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

  let validatedWebsiteUrl: string | null = null;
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
    current: {
      kbVersion: session.kbVersion,
      status: session.status,
      sufficiencyScore: session.sufficiencyScore,
      prepopulatedSlotKeys: session.prepopulatedSlotKeys,
      classification: session.classification,
      activeScenarios: session.activeScenarios,
      symptoms: session.symptoms,
      facts: session.facts,
      hypotheses: session.hypotheses,
      currentQuestion: session.currentQuestion,
      problemProposal: session.problemProposal,
      result: session.result,
      engineState: session.engineState,
    },
    requestType: session.requestType,
    rawQuery: session.rawQuery,
    profile: workspace.profile,
    answer: input,
    newlyAttachedDocuments,
    turnsCount: session.turns.length,
  });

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

export async function confirmMyDiagnosticProblem(
  authHeader: string | undefined,
  sessionId: string,
  input: ConfirmDiagnosticProblemRequest,
): Promise<DiagnosticSession> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getOwnedSessionOrThrow(workspace.profile.id, sessionId);

  const nextSnapshot = await processDiagnosticConfirmation({
    current: {
      kbVersion: session.kbVersion,
      status: session.status,
      sufficiencyScore: session.sufficiencyScore,
      prepopulatedSlotKeys: session.prepopulatedSlotKeys,
      classification: session.classification,
      activeScenarios: session.activeScenarios,
      symptoms: session.symptoms,
      facts: session.facts,
      hypotheses: session.hypotheses,
      currentQuestion: session.currentQuestion,
      problemProposal: session.problemProposal,
      result: session.result,
      engineState: session.engineState,
    },
    requestType: session.requestType,
    rawQuery: session.rawQuery,
    profile: workspace.profile,
    decision: input.decision,
    correctionNote: input.correctionNote,
    turnsCount: session.turns.length,
  });

  const updated = await getDiagnosticRepository().updateSession(session.id, {
    status: nextSnapshot.status,
    sufficiencyScore: nextSnapshot.sufficiencyScore,
    classification: nextSnapshot.classification,
    activeScenarios: nextSnapshot.activeScenarios,
    symptoms: nextSnapshot.symptoms,
    facts: nextSnapshot.facts,
    hypotheses: nextSnapshot.hypotheses,
    currentQuestion: nextSnapshot.currentQuestion,
    problemProposal: nextSnapshot.problemProposal,
    result: nextSnapshot.status === 'completed' ? nextSnapshot.result : null,
    engineState: nextSnapshot.engineState,
  });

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
  return toPublicDiagnosticSession(updated);
}

import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { emitMatchingInvalidation } from '@api/core/matching-invalidation';
import {
  type CustomerWorkspaceSnapshotForExpert,
  getCustomerWorkspaceSnapshotByUserId,
  syncDiagnosticOutcomeToBusinessProfile,
} from '@api/modules/business-profile';
import {
  type DiagnosticSession,
  type ExpertOverallResult,
  type ExpertProjectSnapshotVersion,
  type ExpertProposedChange,
  type ExpertRecalculatedDomain,
  type ExpertReturnFlowStage,
  type ExpertReviewTriggerReason,
  type RootCauseHypothesis,
  SOLUTION_APPROACH_LABELS,
} from '@app/shared';
import {
  applyDataFormatCorrection,
  buildDiagnosticRequestSyncSummary,
  buildVersionedSpecification,
  extractConstraintsFromText,
  processDiagnosticConfirmation,
} from './diagnostic.engine';
import {
  getDiagnosticRepository,
  type StoredDiagnosticSession,
  toPublicDiagnosticSession,
} from './diagnostic.repository';
import { approachNeedsAi, approvedRagCase, describeRetrieval } from './knowledge-base/rag-cases';
import { assessAiSuitability, estimateMarketBudgetRange } from './solution-suitability';

export interface DiagnosticProjectExpertContext {
  session: DiagnosticSession;
  workspace: CustomerWorkspaceSnapshotForExpert;
  snapshotVersion: ExpertProjectSnapshotVersion;
  projectTitle: string;
  industry: string;
  aiTriggerReason: ExpertReviewTriggerReason | null;
}

export function buildDiagnosticSnapshotVersion(
  session: Pick<DiagnosticSession, 'status' | 'problemProposal' | 'result' | 'turns' | 'updatedAt'>,
): ExpertProjectSnapshotVersion {
  return {
    sessionStatus: session.status,
    proposalRevision: session.problemProposal?.revision ?? 0,
    tzVersion: session.result?.technicalSpec?.version ?? null,
    tzApprovedAt: session.result?.technicalSpec?.approvedAt ?? null,
    turnsCount: session.turns.length,
    capturedAt: session.updatedAt,
  };
}

export function isSnapshotStillFresh(
  reviewed: ExpertProjectSnapshotVersion,
  current: ExpertProjectSnapshotVersion,
): boolean {
  return (
    reviewed.sessionStatus === current.sessionStatus &&
    reviewed.proposalRevision === current.proposalRevision &&
    reviewed.tzVersion === current.tzVersion &&
    reviewed.turnsCount === current.turnsCount
  );
}

export async function getDiagnosticProjectContextForExpert(
  sessionId: string,
): Promise<DiagnosticProjectExpertContext | null> {
  const stored = await getDiagnosticRepository().findSessionById(sessionId);
  if (!stored) {
    return null;
  }
  const workspace = await getCustomerWorkspaceSnapshotByUserId(stored.createdByUserId);
  if (!workspace) {
    return null;
  }
  const session = toPublicDiagnosticSession(stored);
  const projectTitle =
    session.result?.taskCard.confirmedProblem.slice(0, 120) ||
    session.problemProposal?.problemTitle ||
    session.rawQuery.slice(0, 120) ||
    'Проект автоматизации';
  const industry =
    workspace.profile.industry.value?.trim() ||
    session.classification.industry ||
    'Отрасль не уточнена';

  const ragCoverage = session.ragRetrieval?.coverage;
  const aiTriggerReason: ExpertReviewTriggerReason | null =
    ragCoverage === 'none'
      ? 'out_of_rag'
      : (session.problemProposal?.revision ?? 0) >= 3
        ? 'multiple_corrections'
        : session.result?.aiAssessment.estimatedComplexity === 'high'
          ? 'high_complexity'
          : null;

  return {
    session,
    workspace,
    snapshotVersion: buildDiagnosticSnapshotVersion(session),
    projectTitle,
    industry,
    aiTriggerReason,
  };
}

export interface ApplyExpertConclusionToDiagnosticInput {
  sessionId: string;
  conclusionId: string;
  expertName: string;
  overallResult: ExpertOverallResult;
  shortSummary: string;
  proposedChanges: ExpertProposedChange[];
  markTzAsExpertVerified: boolean;
}

export interface ApplyExpertConclusionToDiagnosticResult {
  session: DiagnosticSession;
  recalculatedDomains: ExpertRecalculatedDomain[];
  returnStage: ExpertReturnFlowStage;
  updatedTzVersion: number | null;
  addedToRagCaseId: string | null;
}

function resolveFocusedQuery(stored: StoredDiagnosticSession): string {
  const state = stored.engineState;
  return (
    state.detectedPains?.find((pain) => pain.id === state.focusedPainId)?.fragment ??
    stored.rawQuery
  );
}

export async function applyExpertConclusionToDiagnosticSession(
  input: ApplyExpertConclusionToDiagnosticInput,
): Promise<ApplyExpertConclusionToDiagnosticResult> {
  const repository = getDiagnosticRepository();
  const stored = await repository.findSessionById(input.sessionId);
  if (!stored) {
    throw new AppError('DIAGNOSTIC_SESSION_NOT_FOUND', 'Сессия диагностики не найдена', 404);
  }
  const workspace = await getCustomerWorkspaceSnapshotByUserId(stored.createdByUserId);
  if (!workspace) {
    throw new AppError('BUSINESS_PROFILE_NOT_FOUND', 'Профиль бизнеса заказчика не найден', 404);
  }

  const recalculated = new Set<ExpertRecalculatedDomain>();
  const nowIso = new Date().toISOString();

  // If the session is still in questioning without a proposal/result, confirm/materialize only if possible
  if (stored.status === 'questioning' && !stored.problemProposal && !stored.result) {
    return {
      session: toPublicDiagnosticSession(stored),
      recalculatedDomains: [],
      returnStage: 'diagnostic_questioning',
      updatedTzVersion: null,
      addedToRagCaseId: null,
    };
  }

  const query = resolveFocusedQuery(stored);
  const autoConfirmedSnapshot =
    stored.status === 'awaiting_confirmation' &&
    (input.overallResult === 'materials_correct' ||
      input.overallResult === 'changes_required' ||
      input.overallResult === 'implementation_not_recommended')
      ? await processDiagnosticConfirmation({
          current: stored,
          requestType: stored.requestType,
          rawQuery: query,
          profile: workspace.profile,
          decision: 'confirm',
          turnsCount: stored.turns.length - (stored.engineState.focusTurnOffset ?? 0),
        })
      : null;

  const state = structuredClone(autoConfirmedSnapshot?.engineState ?? stored.engineState);
  const problemProposal = structuredClone(
    autoConfirmedSnapshot?.problemProposal ?? stored.problemProposal,
  );
  const result = structuredClone(autoConfirmedSnapshot?.result ?? stored.result);
  let facts = structuredClone(autoConfirmedSnapshot?.facts ?? stored.facts);
  const symptoms = structuredClone(autoConfirmedSnapshot?.symptoms ?? stored.symptoms);
  const hypotheses = structuredClone(autoConfirmedSnapshot?.hypotheses ?? stored.hypotheses);

  if (!result) {
    return {
      session: toPublicDiagnosticSession(stored),
      recalculatedDomains: [],
      returnStage: 'diagnostic_confirmation',
      updatedTzVersion: null,
      addedToRagCaseId: null,
    };
  }

  const DEFAULT_NO_CONSTRAINTS_PLACEHOLDER =
    'Жёсткие технические или регуляторные ограничения на этапе диагностики не заявлены';
  const addConstraintToTaskCardAndState = (note: string) => {
    const trimmed = note.trim();
    if (!trimmed) {
      return;
    }
    result.taskCard.knownConstraints = result.taskCard.knownConstraints.filter(
      (constraint) => constraint !== DEFAULT_NO_CONSTRAINTS_PLACEHOLDER,
    );
    if (!result.taskCard.knownConstraints.includes(trimmed)) {
      result.taskCard.knownConstraints.push(trimmed);
    }
    if (!state.constraints.includes(trimmed)) {
      state.constraints.push(trimmed);
    }
  };

  let touchesProblem = false;
  let touchesSolution = false;
  let explicitSolutionOverride = false;
  let touchesEconomics = false;
  let touchesTechRequirements = false;
  const problemChangeTexts: string[] = [];
  const additionalFunctionalRequirements: string[] = [];

  if (input.overallResult === 'implementation_not_recommended') {
    touchesSolution = true;
    explicitSolutionOverride = true;
    result.aiAssessment.recommendedApproach = 'no_implementation_needed';
    result.aiAssessment.isAiNeeded = false;
    result.aiAssessment.aiSuitabilityVerdict = 'not_needed';
    result.aiAssessment.estimatedComplexity = 'low';
    result.aiAssessment.rationale = input.shortSummary;
  }

  for (const change of input.proposedChanges) {
    const patch = change.structuredPatch;
    if (change.targetSection === 'problem_or_causes') {
      touchesProblem = true;
      const nextProblem = patch?.confirmedProblem ?? change.newValue;
      result.taskCard.confirmedProblem = nextProblem;
      state.customProblemStatement = nextProblem;
      problemChangeTexts.push(nextProblem, change.rationale);

      if (patch?.rootCauses && patch.rootCauses.length > 0) {
        state.customPrimaryCauses = [...patch.rootCauses];
        result.taskCard.rootCauses = patch.rootCauses.map((cause) => ({
          cause,
          confirmationLevel: 'confirmed',
          evidence: `Уточнено по заключению эксперта (${input.expertName})`,
        }));
        if (problemProposal) {
          problemProposal.primaryCauses = patch.rootCauses.map((title) => ({
            title,
            confidence: 'confirmed',
            evidence: `Уточнено по заключению эксперта (${input.expertName})`,
          }));
        }
        problemChangeTexts.push(...patch.rootCauses);
      }

      if (patch?.expectedOutcome) {
        result.taskCard.desiredOutcome = patch.expectedOutcome;
        state.customExpectedOutcome = patch.expectedOutcome;
        problemChangeTexts.push(patch.expectedOutcome);
      }

      if (problemProposal) {
        problemProposal.problemStatement = result.taskCard.confirmedProblem;
        problemProposal.expectedOutcome = result.taskCard.desiredOutcome;
        problemProposal.revision = Math.max(1, problemProposal.revision) + 1;
        state.proposalRevision = problemProposal.revision;
      }
    }

    if (change.targetSection === 'solution' || patch?.recommendedApproach) {
      touchesSolution = true;
      explicitSolutionOverride = true;
      const nextApproach = patch?.recommendedApproach ?? result.aiAssessment.recommendedApproach;
      result.aiAssessment.recommendedApproach = nextApproach;
      result.aiAssessment.isAiNeeded = approachNeedsAi(nextApproach);
      result.aiAssessment.aiSuitabilityVerdict = result.aiAssessment.isAiNeeded
        ? 'recommended'
        : 'not_needed';
      result.aiAssessment.secondaryApproaches = result.aiAssessment.secondaryApproaches.filter(
        (other) => other !== nextApproach,
      );
      if (
        nextApproach === 'no_implementation_needed' ||
        nextApproach === 'organizational_change' ||
        nextApproach === 'process_optimization' ||
        nextApproach === 'existing_software_config'
      ) {
        result.aiAssessment.estimatedComplexity = 'low';
      } else if (
        (nextApproach === 'ai_solution' ||
          nextApproach === 'combined_solution' ||
          nextApproach === 'custom_development') &&
        result.aiAssessment.estimatedComplexity === 'low'
      ) {
        result.aiAssessment.estimatedComplexity = 'medium';
      }
      result.aiAssessment.rationale = `${change.rationale} (${change.newValue})`;
    }

    if (
      change.targetSection === 'economic_assumptions' ||
      patch?.definedBudgetRub !== undefined ||
      patch?.desiredTimeline !== undefined
    ) {
      touchesEconomics = true;
      if (patch?.definedBudgetRub !== undefined) {
        state.definedBudgetRub = patch.definedBudgetRub;
        if (result.technicalSpec) {
          result.technicalSpec.definedBudgetRub = patch.definedBudgetRub;
        }
        if (problemProposal) {
          problemProposal.definedBudgetRub = patch.definedBudgetRub;
        }
      }
      if (patch?.desiredTimeline !== undefined) {
        state.desiredTimeline = patch.desiredTimeline;
        if (result.technicalSpec) {
          result.technicalSpec.desiredTimeline = patch.desiredTimeline;
        }
        if (problemProposal) {
          problemProposal.desiredTimeline = patch.desiredTimeline;
        }
      }
      if (change.targetSection === 'economic_assumptions') {
        const economicNote = `Экономическое условие (заключение эксперта): ${change.newValue}`;
        if (!additionalFunctionalRequirements.includes(economicNote)) {
          additionalFunctionalRequirements.push(economicNote);
        }
      }
    }

    if (
      change.targetSection === 'technical_requirements' ||
      patch?.addedConstraint ||
      patch?.technicalRequirementNote
    ) {
      touchesTechRequirements = true;
      if (patch?.addedConstraint) {
        addConstraintToTaskCardAndState(patch.addedConstraint);
      }
      if (patch?.technicalRequirementNote) {
        addConstraintToTaskCardAndState(patch.technicalRequirementNote);
        if (!additionalFunctionalRequirements.includes(patch.technicalRequirementNote)) {
          additionalFunctionalRequirements.push(patch.technicalRequirementNote);
        }
      }
      if (!patch?.addedConstraint && !patch?.technicalRequirementNote) {
        addConstraintToTaskCardAndState(change.newValue);
        if (!additionalFunctionalRequirements.includes(change.newValue)) {
          additionalFunctionalRequirements.push(change.newValue);
        }
      }
    }
  }

  // Cascade Step 1: When problem or causes changed without an explicit solution override,
  // re-evaluate solution suitability from the updated problem, causes, facts, and constraints.
  if (touchesProblem) {
    const problemText = problemChangeTexts.join('\n');
    facts = applyDataFormatCorrection(state.slotValues, facts, problemText);
    for (const extractedConstraint of extractConstraintsFromText(problemText, state.constraints)) {
      addConstraintToTaskCardAndState(extractedConstraint);
    }

    if (!explicitSolutionOverride) {
      const updatedHypotheses: RootCauseHypothesis[] =
        result.taskCard.rootCauses.length > 0
          ? result.taskCard.rootCauses.map((rc, index) => ({
              id: `expert_rc_${index + 1}`,
              scenarioId: state.primaryScenarioId,
              title: rc.cause,
              description: rc.cause,
              confidence: rc.confirmationLevel,
              supportingFacts: [rc.evidence],
              missingVerification: null,
            }))
          : hypotheses;
      result.aiAssessment = assessAiSuitability({
        requestType: stored.requestType,
        rawQuery: result.taskCard.confirmedProblem,
        primaryScenarioId: state.primaryScenarioId,
        classification: stored.classification,
        symptoms,
        facts,
        hypotheses: updatedHypotheses,
        slotValues: state.slotValues,
        weeklyVolume: state.weeklyVolume,
        constraints: state.constraints,
      });
    }
  }

  // FLOW 07 Section 4 Cascade Matrix:
  // problem_or_causes -> solution, economics, TZ
  // solution -> economics, TZ
  // economic_assumptions -> calculations & dependent TZ requirements
  // technical_requirements -> constraints/functional requirements & TZ
  if (touchesProblem) {
    recalculated.add('problem_and_causes');
    recalculated.add('solution');
    recalculated.add('economics');
    recalculated.add('technical_spec');
  } else if (touchesSolution) {
    recalculated.add('solution');
    recalculated.add('economics');
    recalculated.add('technical_spec');
  } else if (touchesEconomics) {
    recalculated.add('economics');
    recalculated.add('technical_spec');
  } else if (touchesTechRequirements) {
    recalculated.add('technical_spec');
  }

  if (recalculated.has('solution') && problemProposal) {
    problemProposal.proposedSolution = result.aiAssessment.recommendedApproach;
    problemProposal.isAiNeeded = result.aiAssessment.isAiNeeded;
    problemProposal.aiSuitabilityVerdict = result.aiAssessment.aiSuitabilityVerdict;
    problemProposal.approachRationale = result.aiAssessment.rationale;
  }

  const anyMaterialChanged =
    touchesProblem || touchesSolution || touchesEconomics || touchesTechRequirements;

  const hasOnPremConstraint =
    result.taskCard.knownConstraints.some((c) =>
      /152[- ]?фз|on[-_]?prem|локальн|контур/i.test(c),
    ) || state.constraints.some((c) => /152[- ]?фз|on[-_]?prem|локальн|контур/i.test(c));

  const systemsSlot = state.slotValues.current_it_systems;
  const systemsCount = Math.max(
    workspace.systems.length,
    Array.isArray(systemsSlot) ? systemsSlot.length : state.discoveredSystems.length,
  );
  const recalculatedBudgetRange = recalculated.has('economics')
    ? estimateMarketBudgetRange({
        approach: result.aiAssessment.recommendedApproach,
        complexity: result.aiAssessment.estimatedComplexity,
        employeeRange: workspace.profile.employeeRange ?? state.discoveredEmployeeRange,
        systemsCount,
        hasOnPremConstraint,
      })
    : undefined;

  if (recalculatedBudgetRange && problemProposal) {
    problemProposal.estimatedBudgetRange = recalculatedBudgetRange;
  }

  if (anyMaterialChanged || !result.technicalSpec) {
    const nextDesiredTimeline =
      state.desiredTimeline ??
      result.technicalSpec?.desiredTimeline ??
      problemProposal?.desiredTimeline ??
      '1_2_months';
    const nextDefinedBudgetRub =
      state.definedBudgetRub !== undefined
        ? state.definedBudgetRub
        : (result.technicalSpec?.definedBudgetRub ?? problemProposal?.definedBudgetRub ?? null);
    state.desiredTimeline = nextDesiredTimeline;
    state.definedBudgetRub = nextDefinedBudgetRub;
    state.tzVersion = Math.max(state.tzVersion ?? 0, result.technicalSpec?.version ?? 0);

    const rebuiltSpec = buildVersionedSpecification(workspace.profile, state, result, nowIso, {
      estimatedBudgetRange: recalculatedBudgetRange,
      additionalFunctionalRequirements,
    });
    // Customer must re-approve updated TZ after material changes (expert never approves TZ for customer!)
    rebuiltSpec.approvedAt = null;
    result.technicalSpec = rebuiltSpec;
    state.tzVersion = rebuiltSpec.version;
    if (problemProposal) {
      problemProposal.desiredTimeline = rebuiltSpec.desiredTimeline;
      problemProposal.definedBudgetRub = rebuiltSpec.definedBudgetRub;
      problemProposal.estimatedBudgetRange = rebuiltSpec.estimatedBudgetRange;
    }
    recalculated.add('technical_spec');
  }

  if (result.technicalSpec && input.markTzAsExpertVerified) {
    result.technicalSpec.expertVerifiedTzVersion = result.technicalSpec.version;
    result.technicalSpec.expertVerifiedConclusionId = input.conclusionId;
    result.technicalSpec.expertVerifiedByName = input.expertName;
    result.technicalSpec.expertVerifiedAt = nowIso;
  }

  // Sync legacy expertReview summary & pgvector RAG flywheel on out_of_rag
  let addedToRagCaseId: string | null = state.expertReview?.addedToRagCaseId ?? null;
  const ragMatches = await repository.searchRagCases(query);
  const retrieval = describeRetrieval(ragMatches);
  state.ragRetrieval = retrieval;
  if (
    retrieval.coverage === 'none' &&
    !addedToRagCaseId &&
    (input.overallResult === 'materials_correct' || input.overallResult === 'changes_required')
  ) {
    const item = approvedRagCase(`expert-${randomUUID()}`, result);
    await repository.insertRagCase(item);
    addedToRagCaseId = item.id;
    state.ragRetrieval = describeRetrieval(await repository.searchRagCases(query));
  }

  state.expertReview = {
    status: 'approved_by_expert',
    triggerReason: state.expertReview?.triggerReason ?? 'manual',
    depositModel: 'refundable_escrow_credit',
    depositAmountRub: state.expertReview?.depositAmountRub ?? 5000,
    customerComment: state.expertReview?.customerComment ?? null,
    expertName: input.expertName,
    expertConclusion: input.shortSummary,
    recommendedApproachOverride: result.aiAssessment.recommendedApproach,
    addedToRagCaseId,
    requestedAt: state.expertReview?.requestedAt ?? nowIso,
    resolvedAt: nowIso,
  };

  const updated = await repository.updateSession(stored.id, {
    ...(autoConfirmedSnapshot ?? {}),
    status: 'completed',
    facts,
    problemProposal,
    engineState: state,
    result,
  });

  if (recalculated.has('technical_spec')) {
    recalculated.add('matching_invalidated');
    await emitMatchingInvalidation({
      trigger: 'SpecificationVersionChanged',
      sessionId: stored.id,
      reason: 'Применены рекомендации профильного эксперта Ассоциации (обновлена версия ТЗ)',
    });
  }

  const requestSync = buildDiagnosticRequestSyncSummary(result);
  await syncDiagnosticOutcomeToBusinessProfile({
    userId: stored.createdByUserId,
    profileId: workspace.profile.id,
    businessRequestId: stored.businessRequestId,
    actionType: 'diagnostic_completed',
    summary: `Применено заключение эксперта (${input.expertName}). Подход: ${SOLUTION_APPROACH_LABELS[result.aiAssessment.recommendedApproach]}`,
    payload: {
      sessionId: stored.id,
      conclusionId: input.conclusionId,
      tzVersion: result.technicalSpec?.version ?? null,
      recalculatedDomains: Array.from(recalculated),
    },
    requestPatch: {
      status: 'solution_matched',
      ...requestSync,
    },
  });

  const returnStage: ExpertReturnFlowStage = result.technicalSpec?.approvedAt
    ? 'contractor_matching'
    : 'technical_spec_review';

  return {
    session: toPublicDiagnosticSession(updated),
    recalculatedDomains: Array.from(recalculated),
    returnStage,
    updatedTzVersion: result.technicalSpec?.version ?? null,
    addedToRagCaseId,
  };
}

export async function syncExpertRequestStatusToDiagnosticSession(input: {
  sessionId: string;
  status: 'pending' | 'approved_by_expert' | null;
  triggerReason?: ExpertReviewTriggerReason | null;
  customerComment?: string | null;
  expertName?: string | null;
  expertConclusion?: string | null;
}): Promise<void> {
  const repository = getDiagnosticRepository();
  const stored = await repository.findSessionById(input.sessionId);
  if (!stored) {
    return;
  }
  const state = structuredClone(stored.engineState);
  if (input.status === null) {
    state.expertReview = null;
  } else {
    const nowIso = new Date().toISOString();
    state.expertReview = {
      status: input.status,
      triggerReason: input.triggerReason ?? state.expertReview?.triggerReason ?? 'manual',
      depositModel: 'refundable_escrow_credit',
      depositAmountRub: 5000,
      customerComment: input.customerComment ?? state.expertReview?.customerComment ?? null,
      expertName: input.expertName ?? state.expertReview?.expertName ?? null,
      expertConclusion: input.expertConclusion ?? state.expertReview?.expertConclusion ?? null,
      recommendedApproachOverride: state.expertReview?.recommendedApproachOverride ?? null,
      addedToRagCaseId: state.expertReview?.addedToRagCaseId ?? null,
      requestedAt: state.expertReview?.requestedAt ?? nowIso,
      resolvedAt: input.status === 'approved_by_expert' ? nowIso : null,
    };
  }
  await repository.updateSession(stored.id, { engineState: state });
}

import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import {
  recordSafeDealAcceptedOnContractor,
  recordSafeDealPenaltyOnContractor,
  updateSafeDealCasePublicityOnContractor,
} from '@api/modules/contractor';
import { resolveExecutorContext } from '@api/modules/matching';
import type {
  AuthUser,
  ConfirmFinancialOperationRequest,
  CuratorUnilateralAcceptanceRequest,
  DealAcceptanceCriterion,
  DealArtifactInput,
  DealArtifactReference,
  DealAttentionFlags,
  DealClosureSummary,
  DealDisputeRecord,
  DealFinancialOperation,
  DealOutcomeStatus,
  DealReputationTransfer,
  DealReworkRequest,
  DealStage,
  DealStageStatus,
  DealTerminationRecord,
  DealTermsChangeRequest,
  DelayFaultParty,
  DelayReasonCode,
  DeliverStageRequest,
  FundDealStageRequest,
  OpenDealDisputeRequest,
  ProjectDeal,
  ProposeDealTerminationRequest,
  ProposeTermsChangeRequest,
  ReputationAcceptanceOutcome,
  ReputationDelayResponsibility,
  ReputationObligationBreach,
  RespondDealTerminationRequest,
  RespondTermsChangeRequest,
  ReviewStageDeliveryRequest,
  SafeDealOfferVersion,
  SafeDealStatus,
  UpdateCasePublicityRequest,
  UpdateDealDisputeRequest,
} from '@app/shared';
import { getDealsRepository, toPublicDeal } from './deals.repository';
import type { StoredProjectDeal } from './deals.schema';

const DEFAULT_ACCEPTANCE_PERIOD_DAYS = 5;
const DEFAULT_OBSERVATION_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

function nowIso(): string {
  return new Date().toISOString();
}

function addDays(baseIso: string | null, days: number): string {
  const base = baseIso ? new Date(baseIso) : new Date();
  return new Date(base.getTime() + days * DAY_MS).toISOString();
}

function toArtifacts(items: ReadonlyArray<DealArtifactInput>): DealArtifactReference[] {
  return items.map((item) => ({
    id: `artifact-${randomUUID()}`,
    kind: item.kind,
    title: item.title,
    urlOrReference: item.urlOrReference,
  }));
}

function parseCriteriaFromText(
  text: string | undefined,
  stagePrefix: string,
): DealAcceptanceCriterion[] {
  const raw = (text ?? '')
    .split(/[;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
  if (raw.length > 0) {
    return raw.slice(0, 8).map((title, index) => ({
      id: `${stagePrefix}-crit-${index + 1}`,
      title: title.slice(0, 300),
      description: null,
      required: true,
    }));
  }
  return [
    {
      id: `${stagePrefix}-crit-1`,
      title: 'Результат соответствует согласованному ТЗ и объёму этапа',
      description: null,
      required: true,
    },
    {
      id: `${stagePrefix}-crit-2`,
      title: 'Переданы рабочие артефакты и подтверждена работоспособность',
      description: null,
      required: true,
    },
  ];
}

export function mentionsUsageInstructions(text: string): boolean {
  return (
    /инструкц/iu.test(text) ||
    /(?:руководств|документац)[а-яё]*\s+по\s+(?:работе|эксплуатац|использован)/iu.test(text) ||
    /руководств[а-яё]*\s+(?:для\s+)?(?:пользовател|оператор|администратор)/iu.test(text) ||
    /(?:эксплуатационн|пользовательск)[а-яё]*\s+(?:документац|руководств)/iu.test(text)
  );
}

function requiresUsageInstructions(deal: StoredProjectDeal, deliverable: string): boolean {
  const { executiveSummary, sections } = deal.agreedTzSnapshot;
  const offer = deal.offerVersions.at(-1);
  return [
    executiveSummary,
    ...sections.flatMap(({ title, content }) => [title, content]),
    offer?.expectedDeliverables ?? deal.expectedResultSummary,
    offer?.acceptanceCriteria ?? '',
    deliverable,
  ].some(mentionsUsageInstructions);
}

function buildInitialStages(deal: StoredProjectDeal): DealStage[] {
  const latestOffer = deal.offerVersions.at(-1);
  const milestones = latestOffer?.milestones ?? [];
  const acceptanceText = latestOffer?.acceptanceCriteria ?? deal.expectedResultSummary;
  const dealAccepted =
    deal.acceptedAt !== null ||
    deal.safeDealStatus === 'accepted' ||
    deal.safeDealStatus === 'completed' ||
    deal.safeDealStatus === 'awaiting_efficiency_evaluation' ||
    deal.safeDealStatus === 'metrics_submitted' ||
    deal.safeDealStatus === 'metrics_verified' ||
    deal.safeDealStatus === 'efficiency_evaluation_completed';

  const sourceList =
    milestones.length > 0
      ? milestones.map((m, idx) => ({
          id: m.id,
          order: idx + 1,
          title: m.title,
          deliverable: m.deliverable,
          dueDays: m.dueDays,
          amountRub: m.amountRub,
          legacyStatus: m.status,
        }))
      : [
          {
            id: 'stage-1',
            order: 1,
            title: 'Основной этап реализации',
            deliverable: deal.expectedResultSummary.slice(0, 500),
            dueDays: deal.agreedTimelineDays,
            amountRub: deal.agreedCostRub,
            legacyStatus: dealAccepted
              ? ('accepted' as const)
              : deal.deliveredAt
                ? ('delivered' as const)
                : ('pending' as const),
          },
        ];

  const acceptancePeriodDays = deal.acceptancePeriodDays ?? DEFAULT_ACCEPTANCE_PERIOD_DAYS;
  let assignedActive = false;

  return sourceList.map((item, idx) => {
    const isLegacyAccepted = dealAccepted || item.legacyStatus === 'accepted';
    const isLast = idx === sourceList.length - 1;
    let status: DealStageStatus = 'awaiting_start';
    let fundingStatus: DealStage['fundingStatus'] = 'unfunded';
    let startedAt: string | null = null;
    let initialDeadlineAt: string | null = null;
    let currentDeadlineAt: string | null = null;
    let actualCompletedAt: string | null = null;
    let acceptanceDueAt: string | null = null;

    if (deal.safeDealStatus === 'cancelled') {
      status = isLegacyAccepted ? 'accepted' : 'cancelled';
      fundingStatus = isLegacyAccepted ? 'paid_out' : 'refunded';
      actualCompletedAt = isLegacyAccepted ? (deal.acceptedAt ?? deal.updatedAt) : null;
    } else if (isLegacyAccepted) {
      status = 'accepted';
      fundingStatus = deal.contractorPaidOutAt ? 'paid_out' : 'reserved';
      startedAt = deal.workStartedAt;
      initialDeadlineAt = deal.workStartedAt ? addDays(deal.workStartedAt, item.dueDays) : null;
      currentDeadlineAt = isLast
        ? (deal.currentDeadlineAt ?? initialDeadlineAt)
        : initialDeadlineAt;
      actualCompletedAt = deal.acceptedAt ?? deal.deliveredAt ?? deal.updatedAt;
    } else if (deal.paymentReservedAt && !assignedActive) {
      assignedActive = true;
      fundingStatus = 'reserved';
      startedAt = deal.workStartedAt ?? deal.paymentReservedAt;
      initialDeadlineAt = isLast
        ? (deal.initialDeadlineAt ?? addDays(startedAt, item.dueDays))
        : addDays(startedAt, item.dueDays);
      currentDeadlineAt = isLast
        ? (deal.currentDeadlineAt ?? initialDeadlineAt)
        : initialDeadlineAt;
      if (deal.safeDealStatus === 'under_acceptance' || deal.safeDealStatus === 'delivered') {
        status = 'under_acceptance';
        acceptanceDueAt = addDays(deal.deliveredAt ?? nowIso(), acceptancePeriodDays);
      } else if (deal.safeDealStatus === 'returned_for_rework') {
        status = 'in_rework';
      } else if (deal.safeDealStatus === 'disputed') {
        status = 'suspended';
      } else {
        status = 'in_progress';
      }
    }

    const criteria = parseCriteriaFromText(acceptanceText, item.id);
    const submissions =
      status === 'under_acceptance' && deal.deliveredAt
        ? [
            {
              version: 1,
              submittedAt: deal.deliveredAt,
              description: deal.deliverySummaryNote ?? 'Результат передан на приёмку',
              fulfilledCriteriaIds: criteria.map((c) => c.id),
              artifacts: [],
              usageInstructions: null,
              acceptanceDueAt: acceptanceDueAt ?? addDays(deal.deliveredAt, acceptancePeriodDays),
            },
          ]
        : [];

    return {
      id: item.id,
      order: item.order,
      title: item.title,
      deliverable: item.deliverable,
      dueDays: item.dueDays,
      amountRub: item.amountRub,
      status,
      fundingStatus,
      acceptanceCriteria: criteria,
      usageInstructionsRequired: requiresUsageInstructions(deal, item.deliverable),
      startedAt,
      initialDeadlineAt,
      currentDeadlineAt,
      actualCompletedAt,
      delayReason: null,
      delayFaultParty: null,
      currentSubmissionVersion: submissions.length,
      submissions,
      reworkRequests: [],
      reworkIterationsCount: 0,
      escalatedToCurator: false,
      latestCriteriaVerdicts: {},
      acceptanceDueAt,
      isOverdue: false,
      isAcceptanceOverdue: false,
      hasActiveDispute: false,
      curatorHelpRequested: false,
      curatorHelpNote: null,
      unilateralAcceptanceNote: null,
    };
  });
}

function mapDelayFaultToReputation(
  faults: ReadonlyArray<DelayFaultParty | null | undefined>,
  hasOverdue: boolean,
): ReputationDelayResponsibility {
  const nonNull = faults.filter((f): f is DelayFaultParty => Boolean(f));
  if (nonNull.length === 0) {
    return hasOverdue ? 'undetermined' : 'none';
  }
  const hasContractor = nonNull.includes('contractor');
  const hasCustomer = nonNull.includes('customer');
  const hasMutual = nonNull.includes('mutual');
  if ((hasContractor && hasCustomer) || hasMutual) return 'both';
  if (hasContractor) return 'executor';
  if (hasCustomer) return 'customer';
  if (nonNull.includes('force_majeure')) return 'none';
  return 'undetermined';
}

function computeReputationTransfer(
  deal: StoredProjectDeal,
  stages: ReadonlyArray<DealStage>,
  hasOverdue: boolean,
): DealReputationTransfer {
  const countsInReputation = deal.format === 'safe_deal';
  const acceptedStages = stages.filter((s) => s.status === 'accepted').length;
  const partialStages = stages.filter((s) => s.status === 'partially_accepted').length;
  const totalStages = stages.length;

  let acceptanceOutcome: ReputationAcceptanceOutcome | null = null;
  if (deal.dealOutcome === 'completed' || (totalStages > 0 && acceptedStages === totalStages)) {
    acceptanceOutcome = 'full';
  } else if (
    deal.dealOutcome === 'partially_completed' ||
    deal.safeDealStatus === 'partially_completed' ||
    partialStages > 0 ||
    (acceptedStages > 0 && deal.safeDealStatus === 'cancelled')
  ) {
    acceptanceOutcome = 'partial';
  } else if (deal.safeDealStatus === 'cancelled' || deal.externalStatus === 'cancelled') {
    acceptanceOutcome = 'cancelled';
  } else if (
    deal.disputes.some(
      (d) =>
        d.status === 'resolved' &&
        (d.resolutionType === 'full_or_partial_refund' ||
          d.resolutionType === 'terminate_cooperation') &&
        d.faultParty === 'contractor',
    )
  ) {
    acceptanceOutcome = 'rejected';
  }

  const allFaults: Array<DelayFaultParty | null | undefined> = [
    ...deal.deadlineHistory.map((h) => h.faultParty),
    ...stages.map((s) => s.delayFaultParty),
  ];
  const delayResponsibility = mapDelayFaultToReputation(allFaults, hasOverdue);

  const hasActiveDispute = deal.disputes.some((d) => d.status !== 'resolved');
  const hasConfirmedBreach =
    (deal.activeViolationIds?.length ?? 0) > 0 ||
    (deal.closureSummary?.confirmedViolationsCount ?? 0) > 0 ||
    // Only legacy deals without a violation ledger infer a breach from dispute history.
    (deal.activeViolationIds === undefined &&
      deal.disputes.some((d) => d.status === 'resolved' && d.faultParty === 'contractor'));

  const obligationBreachStatus: ReputationObligationBreach = hasConfirmedBreach
    ? 'confirmed'
    : hasActiveDispute
      ? 'under_review'
      : 'not_confirmed';

  const actualCompletedAt =
    deal.closureSummary?.closedAt ?? deal.acceptedAt ?? deal.deliveredAt ?? null;
  const actualTimelineDays =
    deal.workStartedAt && actualCompletedAt
      ? Math.max(
          1,
          Math.ceil(
            (new Date(actualCompletedAt).getTime() - new Date(deal.workStartedAt).getTime()) /
              DAY_MS,
          ),
        )
      : null;

  return {
    countsInReputation,
    acceptanceOutcome,
    delayResponsibility,
    obligationBreachStatus,
    plannedTimelineDays: deal.agreedTimelineDays,
    actualTimelineDays,
    plannedDeadlineAt: deal.initialDeadlineAt,
    actualCompletedAt,
    cooperationOutcome: deal.dealOutcome ?? null,
    lastSyncedAt: deal.reputationTransfer?.lastSyncedAt ?? deal.updatedAt,
  };
}

export function hydrateDealFlow04(deal: StoredProjectDeal): StoredProjectDeal {
  const acceptancePeriodDays = deal.acceptancePeriodDays ?? DEFAULT_ACCEPTANCE_PERIOD_DAYS;
  const rawStages =
    deal.format === 'safe_deal'
      ? deal.stages && deal.stages.length > 0
        ? deal.stages
        : buildInitialStages(deal)
      : (deal.stages ?? []);

  const nowMs = Date.now();
  const activeDisputes = deal.disputes.filter((d) => d.status !== 'resolved');

  const stages: DealStage[] = rawStages.map((stage) => {
    const isOverdue =
      (stage.status === 'in_progress' || stage.status === 'in_rework') &&
      stage.currentDeadlineAt !== null &&
      nowMs > new Date(stage.currentDeadlineAt).getTime();
    const isAcceptanceOverdue =
      stage.status === 'under_acceptance' &&
      stage.acceptanceDueAt !== null &&
      nowMs > new Date(stage.acceptanceDueAt).getTime();
    const hasActiveDispute = activeDisputes.some(
      (d) =>
        d.stageId === stage.id ||
        (!d.stageId &&
          ['in_progress', 'under_acceptance', 'in_rework', 'suspended'].includes(stage.status)),
    );
    return {
      ...stage,
      usageInstructionsRequired:
        stage.usageInstructionsRequired ??
        (requiresUsageInstructions(deal, stage.deliverable) ||
          stage.acceptanceCriteria.some((criterion) => mentionsUsageInstructions(criterion.title))),
      isOverdue,
      isAcceptanceOverdue,
      hasActiveDispute,
    };
  });

  const termsChangeRequests = deal.termsChangeRequests ?? [];
  const terminations = deal.terminations ?? [];
  const financialOperations = deal.financialOperations ?? [];

  const dealLevelOverdue =
    deal.format === 'safe_deal' &&
    deal.currentDeadlineAt !== null &&
    nowMs > new Date(deal.currentDeadlineAt).getTime() &&
    deal.safeDealStatus !== null &&
    ['in_progress', 'under_acceptance', 'delivered', 'returned_for_rework'].includes(
      deal.safeDealStatus,
    );

  const isOverdue = stages.some((s) => s.isOverdue) || dealLevelOverdue;
  const isAcceptanceOverdue = stages.some((s) => s.isAcceptanceOverdue);
  const hasActiveDispute = activeDisputes.length > 0;
  const hasReworkEscalation = stages.some((s) => s.escalatedToCurator && s.status !== 'accepted');
  const hasCuratorHelpRequest = stages.some(
    (s) => s.curatorHelpRequested && s.status === 'under_acceptance',
  );
  const hasUnderfundedNextStage = stages.some((stage, index) => {
    if (index === 0) return false;
    const prev = stages[index - 1];
    return (
      prev !== undefined &&
      (prev.status === 'accepted' || prev.status === 'partially_accepted') &&
      (stage.status === 'awaiting_start' || stage.status === 'suspended') &&
      stage.fundingStatus === 'unfunded'
    );
  });
  const hasPendingTermsChange = termsChangeRequests.some(
    (req) => req.status === 'pending_curator' || req.status === 'awaiting_additional_reserve',
  );
  const hasPendingTermination = terminations.some((t) => t.status === 'awaiting_curator');

  const reasons: string[] = [];
  if (hasActiveDispute) reasons.push('Открыт спор по сделке');
  if (hasReworkEscalation) reasons.push('Эскалация после 2+ неудачных итераций доработки');
  if (isAcceptanceOverdue) reasons.push('Просрочка приёмки заказчиком (отсутствие реакции)');
  if (hasCuratorHelpRequest) reasons.push('Заказчик запросил помощь куратора в приёмке');
  if (hasUnderfundedNextStage) reasons.push('Следующий этап не профинансирован заказчиком');
  if (hasPendingTermsChange) reasons.push('Запрос изменения условий ожидает проверки куратора');
  if (hasPendingTermination) reasons.push('Запрос прекращения сделки ожидает решения куратора');
  if (isOverdue) reasons.push('Зафиксирована просрочка согласованного срока');

  const attentionFlags: DealAttentionFlags = {
    requiresCuratorAttention: reasons.length > 0,
    reasons,
    isOverdue,
    isAcceptanceOverdue,
    hasActiveDispute,
    hasReworkEscalation,
    hasCuratorHelpRequest,
    hasUnderfundedNextStage,
    hasPendingTermsChange,
    hasPendingTermination,
  };

  const reputationTransfer = computeReputationTransfer(deal, stages, isOverdue);

  return {
    ...deal,
    acceptancePeriodDays,
    stages,
    termsChangeRequests,
    terminations,
    financialOperations,
    dealOutcome: deal.dealOutcome ?? null,
    closureSummary: deal.closureSummary ?? null,
    attentionFlags,
    reputationTransfer,
  };
}

// ---------------------------------------------------------------------------
// Access helpers
// ---------------------------------------------------------------------------

async function getHydratedDealOrThrow(dealId: string): Promise<StoredProjectDeal> {
  const deal = await getDealsRepository().findDealById(dealId);
  if (!deal) {
    throw new AppError('DEAL_NOT_FOUND', 'Сделка не найдена', 404);
  }
  return hydrateDealFlow04(deal);
}

function assertSafeDeal(deal: StoredProjectDeal): void {
  if (deal.format !== 'safe_deal') {
    throw new AppError(
      'DEAL_NOT_SAFE_DEAL',
      'Действие доступно только для безопасной сделки через платформу',
      400,
    );
  }
}

async function resolveActorRole(
  deal: StoredProjectDeal,
  user: AuthUser,
): Promise<'customer' | 'executor' | 'curator'> {
  if (user.role === 'customer' && deal.customerUserId === user.id) {
    return 'customer';
  }
  if (user.role === 'executor') {
    const executor = await resolveExecutorContext(user);
    if (deal.contractorOwnerUserId === user.id || deal.contractorId === executor.contractorId) {
      return 'executor';
    }
  }
  if (user.role === 'curator') {
    if (deal.curatorUserId !== null && deal.curatorUserId !== user.id) {
      throw new AppError('CURATOR_NOT_ASSIGNED', 'Сделка закреплена за другим куратором', 403);
    }
    return 'curator';
  }
  throw new AppError('DEAL_NOT_PARTICIPANT', 'Вы не являетесь участником этой сделки', 403);
}

function findStageOrThrow(deal: StoredProjectDeal, stageId: string): DealStage {
  const stage = (deal.stages ?? []).find((s) => s.id === stageId);
  if (!stage) {
    throw new AppError('DEAL_STAGE_NOT_FOUND', 'Этап сделки не найден', 404);
  }
  return stage;
}

function replaceStage(stages: ReadonlyArray<DealStage>, updated: DealStage): DealStage[] {
  return stages.map((s) => (s.id === updated.id ? updated : s));
}

function dealObligationUnitId(deal: StoredProjectDeal): string {
  return deal.obligationUnitId ?? deal.sourceCommercialProposalId ?? deal.id;
}

function contractorDelayFaultParty(
  party: DelayFaultParty | null | undefined,
): 'executor' | 'customer' | 'mutual' | 'external_or_force_majeure' | 'unknown' | undefined {
  if (!party) return undefined;
  if (party === 'contractor') return 'executor';
  if (party === 'force_majeure') return 'external_or_force_majeure';
  return party;
}

function actualDurationDays(deal: StoredProjectDeal, endIso: string): number {
  const startMs = deal.workStartedAt ? new Date(deal.workStartedAt).getTime() : Date.now();
  const endMs = new Date(endIso).getTime();
  return Math.max(1, Math.ceil((endMs - startMs) / DAY_MS));
}

function isStageTerminal(status: DealStageStatus): boolean {
  return status === 'accepted' || status === 'partially_accepted' || status === 'cancelled';
}

function advanceNextStageIfFunded(
  stages: DealStage[],
  completedStageOrder: number,
  now: string,
): { stages: DealStage[]; startedNextStage: boolean; nextStageUnderfunded: boolean } {
  const nextIndex = stages.findIndex((s) => s.order === completedStageOrder + 1);
  if (nextIndex < 0) {
    return { stages, startedNextStage: false, nextStageUnderfunded: false };
  }
  const nextStage = stages[nextIndex];
  if (nextStage?.status !== 'awaiting_start') {
    return { stages, startedNextStage: false, nextStageUnderfunded: false };
  }
  if (nextStage.fundingStatus !== 'reserved') {
    // Section 10: Next stage does NOT start and deadlines do NOT tick until funded.
    return { stages, startedNextStage: false, nextStageUnderfunded: true };
  }
  const deadline = addDays(now, nextStage.dueDays);
  const updatedStages = [...stages];
  updatedStages[nextIndex] = {
    ...nextStage,
    status: 'in_progress',
    startedAt: now,
    initialDeadlineAt: deadline,
    currentDeadlineAt: deadline,
  };
  return { stages: updatedStages, startedNextStage: true, nextStageUnderfunded: false };
}

function createFinancialOperation(input: {
  type: DealFinancialOperation['type'];
  status: DealFinancialOperation['status'];
  stageId: string | null;
  amountRub: number;
  initiatedByRole: DealFinancialOperation['initiatedByRole'];
  commissionNote?: string;
  partnerReference?: string | null;
  partnerConfirmedAt?: string | null;
}): DealFinancialOperation {
  return {
    id: `finop-${randomUUID()}`,
    type: input.type,
    status: input.status,
    stageId: input.stageId,
    amountRub: input.amountRub,
    commissionNote:
      input.commissionNote ??
      'Демонстрационная финансовая операция (правила комиссии определяются моделью монетизации и платёжным партнёром).',
    isDemoOperation: true,
    initiatedByRole: input.initiatedByRole,
    partnerReference: input.partnerReference ?? null,
    failureReason: null,
    createdAt: nowIso(),
    partnerConfirmedAt: input.partnerConfirmedAt ?? null,
  };
}

async function finalizeDealClosureIfReady(
  deal: StoredProjectDeal,
  options: {
    outcomeOverride?: DealOutcomeStatus;
    terminationReason?: string | null;
    acceptedResultsSummaryOverride?: string;
    launchedInProduction?: boolean;
  } = {},
): Promise<StoredProjectDeal> {
  const stages = deal.stages ?? [];
  const allStagesTerminal = stages.length > 0 && stages.every((s) => isStageTerminal(s.status));
  const finOps = deal.financialOperations ?? [];
  const hasPendingSettlement = finOps.some(
    (op) => op.type !== 'reserve' && (op.status === 'pending' || op.status === 'processing'),
  );
  if (!allStagesTerminal || hasPendingSettlement) {
    return deal;
  }

  const now = nowIso();
  const acceptedStages = stages.filter((s) => s.status === 'accepted');
  const partialStages = stages.filter((s) => s.status === 'partially_accepted');
  const completedStagesCount = acceptedStages.length + partialStages.length;

  const outcome: DealOutcomeStatus =
    options.outcomeOverride ??
    (acceptedStages.length === stages.length && stages.length > 0
      ? 'completed'
      : completedStagesCount > 0
        ? 'partially_completed'
        : 'terminated');

  const totalPaidToContractorRub = finOps
    .filter(
      (op) =>
        (op.type === 'full_payout' || op.type === 'partial_payout') && op.status === 'completed',
    )
    .reduce((sum, op) => sum + op.amountRub, 0);

  const totalRefundedToCustomerRub = finOps
    .filter(
      (op) =>
        (op.type === 'full_refund' || op.type === 'partial_refund') && op.status === 'completed',
    )
    .reduce((sum, op) => sum + op.amountRub, 0);

  const delayReasons = Array.from(
    new Set<DelayReasonCode>([
      ...stages.map((s) => s.delayReason).filter((r): r is DelayReasonCode => Boolean(r)),
      ...deal.deadlineHistory
        .map((h) => h.delayReasonCode)
        .filter((r): r is DelayReasonCode => Boolean(r)),
    ]),
  );

  const contractorFaultDelayCount =
    deal.deadlineHistory.filter((h) => h.faultParty === 'contractor').length +
    stages.filter((s) => s.delayFaultParty === 'contractor').length;

  const onTime =
    contractorFaultDelayCount === 0 &&
    stages.every(
      (s) =>
        !s.actualCompletedAt ||
        !s.currentDeadlineAt ||
        new Date(s.actualCompletedAt).getTime() <= new Date(s.currentDeadlineAt).getTime(),
    );

  const latestFaultParty =
    [...deal.deadlineHistory].reverse().find((h) => Boolean(h.faultParty))?.faultParty ??
    stages.find((s) => Boolean(s.delayFaultParty))?.delayFaultParty ??
    undefined;

  const acceptedResultsSummary =
    options.acceptedResultsSummaryOverride ??
    (completedStagesCount > 0
      ? stages
          .filter((s) => s.status === 'accepted' || s.status === 'partially_accepted')
          .map((s) => `${s.title}: ${s.deliverable}`)
          .join('; ')
      : 'Принятых этапов нет.');

  const launched = options.launchedInProduction ?? deal.launchedInProductionAt !== null;

  let portfolioCaseId = deal.portfolioCaseId;
  if (completedStagesCount > 0) {
    const accepted = await recordSafeDealAcceptedOnContractor({
      contractorId: deal.contractorId,
      safeDealId: deal.id,
      obligationUnitId: dealObligationUnitId(deal),
      counterpartyKey: deal.customerOrganizationId
        ? `org:${deal.customerOrganizationId}`
        : `profile:${deal.businessProfileId}`,
      isRepeatCollaboration: Boolean(deal.isRepeatCollaboration),
      sourceProjectId: deal.sourceProjectId ?? null,
      eventKey: `safe-deal-closure-accepted:${deal.id}:${outcome}`,
      projectTitle: deal.projectTitle,
      clientName: deal.hidden.hideClientName ? null : deal.customerDisplayLabel,
      clientIndustry: deal.hidden.clientIndustry,
      businessProblem: deal.hidden.businessProblem,
      solutionType: deal.hidden.solutionType,
      approach: deal.recommendedApproach,
      usedAi: deal.hidden.usedAi,
      solutionDescription: acceptedResultsSummary,
      servicesProvided: deal.hidden.servicesProvided,
      technologies: deal.hidden.technologies,
      actualCostRub: totalPaidToContractorRub > 0 ? totalPaidToContractorRub : deal.agreedCostRub,
      actualDurationDays: actualDurationDays(deal, now),
      completedOnTime: onTime,
      delayFaultParty: onTime ? undefined : contractorDelayFaultParty(latestFaultParty),
      contractorFaultDelayCount,
      hideClientName: true, // Draft awaits explicit customer publicity control (Section 13)
      metricsEvaluationApplicable: deal.metrics.length > 0 && launched,
      metricsEvaluationDue: false,
    });
    portfolioCaseId = accepted.caseId;
  } else {
    await recordSafeDealPenaltyOnContractor({
      contractorId: deal.contractorId,
      safeDealId: deal.id,
      obligationUnitId: dealObligationUnitId(deal),
      eventKey: `safe-deal-closure-terminated:${deal.id}`,
      workAccepted: false,
      acceptanceApplicable: true,
      isCompletedSafeDeal: false,
      hasOpenDispute: false,
    });
  }

  const observationWindowDays =
    deal.offerVersions.at(-1)?.observationWindowDays ?? DEFAULT_OBSERVATION_WINDOW_DAYS;
  const transitionedToEfficiencyEvaluation =
    completedStagesCount > 0 && launched && deal.metrics.length > 0;

  const finalSafeDealStatus: SafeDealStatus =
    outcome === 'terminated'
      ? 'cancelled'
      : transitionedToEfficiencyEvaluation
        ? 'awaiting_efficiency_evaluation'
        : outcome === 'partially_completed'
          ? 'partially_completed'
          : 'completed';

  const closureSummary: DealClosureSummary = {
    outcome,
    closedAt: now,
    plannedCostRub: deal.offerVersions[0]?.costRub ?? deal.agreedCostRub,
    actualCostRub: totalPaidToContractorRub,
    plannedTimelineDays: deal.offerVersions[0]?.timelineDays ?? deal.agreedTimelineDays,
    actualTimelineDays: actualDurationDays(deal, now),
    acceptedResultsSummary,
    completedStagesCount,
    totalStagesCount: stages.length,
    confirmedViolationsCount: Math.max(
      deal.closureSummary?.confirmedViolationsCount ?? 0,
      deal.activeViolationIds?.length ?? 0,
    ),
    delayReasons,
    terminationReason:
      options.terminationReason ??
      deal.terminations?.find((t) => t.status === 'finalized')?.reason ??
      null,
    totalPaidToContractorRub,
    totalRefundedToCustomerRub,
    finalFinancialState: `Перечислено исполнителю: ${totalPaidToContractorRub} ₽; возвращено заказчику: ${totalRefundedToCustomerRub} ₽ (подтверждено платёжным партнёром, демо).`,
    portfolioCaseDraftId: portfolioCaseId,
    casePublicityControl:
      deal.closureSummary?.casePublicityControl ?? 'draft_awaiting_customer_control',
    casePublicityUpdatedAt: deal.closureSummary?.casePublicityUpdatedAt ?? null,
    transitionedToEfficiencyEvaluation,
    payoutIndependentOfMetrics: true,
  };

  return {
    ...deal,
    safeDealStatus: finalSafeDealStatus,
    dealOutcome: outcome,
    acceptedAt: completedStagesCount > 0 ? (deal.acceptedAt ?? now) : deal.acceptedAt,
    contractorPaidOutAt: totalPaidToContractorRub > 0 ? now : deal.contractorPaidOutAt,
    launchedInProductionAt: transitionedToEfficiencyEvaluation
      ? (deal.launchedInProductionAt ?? now)
      : deal.launchedInProductionAt,
    scheduledEfficiencyEvaluationAt: transitionedToEfficiencyEvaluation
      ? (deal.scheduledEfficiencyEvaluationAt ?? addDays(now, observationWindowDays))
      : deal.scheduledEfficiencyEvaluationAt,
    portfolioCaseId,
    closureSummary,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// 1. Stage delivery (Section 2)
// ---------------------------------------------------------------------------

export async function deliverDealStage(
  user: AuthUser,
  dealId: string,
  stageId: string,
  input: DeliverStageRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);
  if (role !== 'executor') {
    throw new AppError('EXECUTOR_ONLY', 'Передачу этапа на приёмку выполняет исполнитель', 403);
  }

  const stage = findStageOrThrow(deal, stageId);
  if (stage.status !== 'in_progress' && stage.status !== 'in_rework') {
    throw new AppError(
      'STAGE_NOT_DELIVERABLE',
      'Передать на приёмку можно только этап в работе или на доработке (с зарезервированной оплатой)',
      409,
    );
  }

  const now = nowIso();
  const nextVersion = stage.currentSubmissionVersion + 1;
  const acceptanceDueAt = addDays(now, deal.acceptancePeriodDays ?? DEFAULT_ACCEPTANCE_PERIOD_DAYS);
  const submission = {
    version: nextVersion,
    submittedAt: now,
    description: input.description,
    fulfilledCriteriaIds: input.fulfilledCriteriaIds,
    artifacts: toArtifacts(input.artifacts),
    usageInstructions: input.usageInstructions?.trim() || null,
    acceptanceDueAt,
  };
  if (stage.usageInstructionsRequired && !submission.usageInstructions) {
    throw new AppError(
      'USAGE_INSTRUCTIONS_REQUIRED',
      'По условиям ТЗ для сдачи этапа необходимо приложить инструкцию по использованию',
      400,
    );
  }

  const updatedStage: DealStage = {
    ...stage,
    status: 'under_acceptance',
    currentSubmissionVersion: nextVersion,
    submissions: [...stage.submissions, submission],
    acceptanceDueAt,
    curatorHelpRequested: false,
    curatorHelpNote: null,
  };

  const nextDeal = hydrateDealFlow04({
    ...deal,
    stages: replaceStage(deal.stages ?? [], updatedStage),
    deliveredAt: now,
    deliverySummaryNote: input.description,
    safeDealStatus: 'under_acceptance',
    updatedAt: now,
  });

  recordDomainEvent('deals', 'deliver_stage', `v${nextVersion}`);
  return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
}

// ---------------------------------------------------------------------------
// 2. Stage acceptance / rework / curator help / open dispute (Sections 3 & 4)
// ---------------------------------------------------------------------------

export async function reviewDealStageDelivery(
  user: AuthUser,
  dealId: string,
  stageId: string,
  input: ReviewStageDeliveryRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);
  if (role !== 'customer') {
    throw new AppError('CUSTOMER_ONLY', 'Приёмку этапа выполняет только заказчик', 403);
  }

  const stage = findStageOrThrow(deal, stageId);
  if (stage.status !== 'under_acceptance') {
    throw new AppError('STAGE_NOT_UNDER_ACCEPTANCE', 'Этап не находится на приёмке', 409);
  }

  const now = nowIso();

  if (input.action === 'request_curator_help') {
    const updatedStage: DealStage = {
      ...stage,
      latestCriteriaVerdicts: input.criteriaVerdicts,
      curatorHelpRequested: true,
      curatorHelpNote:
        input.remarks?.trim() ||
        'Заказчик запросил помощь куратора и привлечение эксперта для проверки критериев приёмки.',
    };
    const nextDeal = hydrateDealFlow04({
      ...deal,
      stages: replaceStage(deal.stages ?? [], updatedStage),
      updatedAt: now,
    });
    recordDomainEvent('deals', 'request_curator_help', 'ok');
    return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
  }

  if (input.action === 'open_dispute') {
    const remarks = input.remarks?.trim() || 'Заказчик открыл спор при проверке этапа';
    return openDealDispute(user, dealId, {
      category: input.disputeCategory ?? 'tz_mismatch',
      stageId: stage.id,
      description: remarks,
      relatedCriteriaIds: Object.entries(input.criteriaVerdicts)
        .filter(([, verdict]) => verdict === 'not_fulfilled')
        .map(([id]) => id),
      relatedTermsNote: null,
      evidence: input.evidence,
      desiredResolution:
        input.desiredResolution?.trim() || 'Урегулирование спора и проверка соответствия ТЗ',
    });
  }

  if (input.action === 'return_for_rework') {
    const remarks = input.remarks?.trim();
    if (!remarks || remarks.length < 2) {
      throw new AppError(
        'REWORK_REMARKS_REQUIRED',
        'Укажите описание замечаний для доработки',
        400,
      );
    }
    const iteration = stage.reworkIterationsCount + 1;
    const escalatedToCurator = stage.escalatedToCurator || iteration >= 2;
    const verdictsUnfulfilled = Object.entries(input.criteriaVerdicts)
      .filter(([, verdict]) => verdict === 'not_fulfilled')
      .map(([id]) => id);
    const unfulfilledCriteriaIds = Array.from(
      new Set([...(input.unfulfilledCriteriaIds ?? []), ...verdictsUnfulfilled]),
    );
    const reworkRecord: DealReworkRequest = {
      id: `rework-${randomUUID()}`,
      iteration,
      reviewScope: iteration === 1 ? 'initial_unified' : 'recheck_fixes_regressions_hidden',
      unfulfilledCriteriaIds,
      remarks,
      evidence: toArtifacts(input.evidence),
      proposedFixDeadlineAt: input.proposedFixDays ? addDays(now, input.proposedFixDays) : null,
      isFreeWithinAgreedTz: true,
      escalatedToCurator,
      createdAt: now,
    };

    const updatedStage: DealStage = {
      ...stage,
      status: 'in_rework',
      reworkIterationsCount: iteration,
      reworkRequests: [...stage.reworkRequests, reworkRecord],
      escalatedToCurator,
      latestCriteriaVerdicts: input.criteriaVerdicts,
      acceptanceDueAt: null,
      curatorHelpRequested: false,
      curatorHelpNote: null,
    };

    const nextDeal = hydrateDealFlow04({
      ...deal,
      stages: replaceStage(deal.stages ?? [], updatedStage),
      safeDealStatus: 'returned_for_rework',
      updatedAt: now,
    });

    recordDomainEvent(
      'deals',
      'stage_rework',
      escalatedToCurator ? 'escalated' : `iter_${iteration}`,
    );
    return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
  }

  // Action: accept
  const hasUnfulfilledVerdict = Object.values(input.criteriaVerdicts).some(
    (verdict) => verdict === 'not_fulfilled',
  );
  if (hasUnfulfilledVerdict) {
    throw new AppError(
      'UNFULFILLED_CRITERIA_PRESENT',
      'Нельзя принять этап, если часть критериев отмечена как «Не выполнен» — отправьте на доработку или откройте спор',
      400,
    );
  }

  const acceptedStage: DealStage = {
    ...stage,
    status: 'accepted',
    fundingStatus: 'payout_processing',
    actualCompletedAt: now,
    latestCriteriaVerdicts: input.criteriaVerdicts,
    acceptanceDueAt: null,
    curatorHelpRequested: false,
    curatorHelpNote: null,
  };

  let stages = replaceStage(deal.stages ?? [], acceptedStage);
  const { stages: advancedStages, startedNextStage } = advanceNextStageIfFunded(
    stages,
    stage.order,
    now,
  );
  stages = advancedStages;

  const payoutOp = createFinancialOperation({
    type: 'full_payout',
    status: 'processing',
    stageId: stage.id,
    amountRub: stage.amountRub,
    initiatedByRole: 'customer',
  });

  const allTerminal = stages.every((s) => isStageTerminal(s.status));
  const nextSafeStatus: SafeDealStatus = startedNextStage
    ? 'in_progress'
    : allTerminal
      ? 'accepted'
      : 'awaiting_payment_reservation';

  const nextDeal = hydrateDealFlow04({
    ...deal,
    stages,
    financialOperations: [...(deal.financialOperations ?? []), payoutOp],
    safeDealStatus: nextSafeStatus,
    acceptedAt: allTerminal ? now : deal.acceptedAt,
    launchedInProductionAt:
      allTerminal && input.launchedInProduction ? now : deal.launchedInProductionAt,
    updatedAt: now,
  });

  recordDomainEvent(
    'deals',
    'accept_stage',
    allTerminal ? 'all_stages_accepted' : 'stage_accepted',
  );
  return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
}

// ---------------------------------------------------------------------------
// 3. Reserve funding for next stage (Section 10)
// ---------------------------------------------------------------------------

export async function fundDealStage(
  user: AuthUser,
  dealId: string,
  stageId: string,
  input: FundDealStageRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);
  if (role !== 'customer') {
    throw new AppError(
      'CUSTOMER_ONLY',
      'Резервирование оплаты этапа выполняет только заказчик',
      403,
    );
  }

  const stage = findStageOrThrow(deal, stageId);
  if (stage.status === 'cancelled' || stage.fundingStatus !== 'unfunded') {
    throw new AppError(
      'STAGE_ALREADY_FUNDED',
      'Оплата этого этапа уже зарезервирована или этап отменён',
      409,
    );
  }

  const now = nowIso();
  const stages = deal.stages ?? [];
  const allPreviousDone = stages
    .filter((s) => s.order < stage.order)
    .every((s) => s.status === 'accepted' || s.status === 'partially_accepted');

  const deadline = allPreviousDone ? addDays(now, stage.dueDays) : null;
  const updatedStage: DealStage = {
    ...stage,
    fundingStatus: 'reserved',
    status: allPreviousDone ? 'in_progress' : stage.status,
    startedAt: allPreviousDone ? now : stage.startedAt,
    initialDeadlineAt: deadline ?? stage.initialDeadlineAt,
    currentDeadlineAt: deadline ?? stage.currentDeadlineAt,
  };

  const reserveOp = createFinancialOperation({
    type: 'reserve',
    status: 'completed',
    stageId: stage.id,
    amountRub: stage.amountRub,
    initiatedByRole: 'customer',
    partnerReference: input.paymentReferenceHint?.trim() || `escrow-stage-${stage.order}`,
    partnerConfirmedAt: now,
  });

  const nextDeal = hydrateDealFlow04({
    ...deal,
    stages: replaceStage(stages, updatedStage),
    financialOperations: [...(deal.financialOperations ?? []), reserveOp],
    safeDealStatus: allPreviousDone ? 'in_progress' : deal.safeDealStatus,
    currentDeadlineAt:
      allPreviousDone && deadline && (!deal.currentDeadlineAt || deadline > deal.currentDeadlineAt)
        ? deadline
        : deal.currentDeadlineAt,
    updatedAt: now,
  });

  recordDomainEvent('deals', 'fund_stage', allPreviousDone ? 'started' : 'reserved');
  return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
}

// ---------------------------------------------------------------------------
// 4. Unified terms change renegotiation (Section 5)
// ---------------------------------------------------------------------------

export async function proposeDealTermsChange(
  user: AuthUser,
  dealId: string,
  input: ProposeTermsChangeRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);
  if (role === 'curator') {
    throw new AppError(
      'PARTICIPANT_ONLY',
      'Запрос на изменение условий инициирует заказчик или исполнитель',
      403,
    );
  }

  if (input.reasonCategory === 'other' && !input.customReason?.trim()) {
    throw new AppError(
      'CUSTOM_REASON_REQUIRED',
      'При выборе причины «Другое» укажите описание причины изменения условий',
      400,
    );
  }

  const stages = deal.stages ?? [];
  for (const sid of input.affectedStageIds) {
    if (!stages.some((s) => s.id === sid)) {
      throw new AppError('DEAL_STAGE_NOT_FOUND', `Этап ${sid} не найден в сделке`, 404);
    }
  }

  const now = nowIso();
  const existingRequests = deal.termsChangeRequests ?? [];
  const nextVersion = existingRequests.length + 1;
  const costDeltaRub = input.newCostRub - deal.agreedCostRub;
  const timelineDeltaDays = input.newTimelineDays - deal.agreedTimelineDays;
  const additionalReserveRequiredRub = Math.max(0, costDeltaRub);

  const changeReq: DealTermsChangeRequest = {
    id: `terms-change-${randomUUID()}`,
    version: nextVersion,
    proposedByRole: role,
    reasonCategory: input.reasonCategory,
    customReason: input.customReason?.trim() || null,
    description: input.description,
    affectedStageIds: input.affectedStageIds,
    previousCostRub: deal.agreedCostRub,
    newCostRub: input.newCostRub,
    costDeltaRub,
    previousTimelineDays: deal.agreedTimelineDays,
    newTimelineDays: input.newTimelineDays,
    timelineDeltaDays,
    updatedAcceptanceCriteria: input.updatedAcceptanceCriteria?.trim() || null,
    additionalReserveRequiredRub,
    additionalReserveConfirmedAt: null,
    curatorReviewed: false,
    curatorApproved: false,
    curatorComment: null,
    customerConfirmed: role === 'customer',
    contractorConfirmed: role === 'executor',
    status: 'pending_curator',
    createdAt: now,
    appliedAt: null,
  };

  // Previous terms remain active until curator approves + both parties confirm + additional reserve (if needed).
  const nextDeal = hydrateDealFlow04({
    ...deal,
    termsChangeRequests: [...existingRequests, changeReq],
    updatedAt: now,
  });

  recordDomainEvent('deals', 'propose_terms_change', input.reasonCategory);
  return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
}

export async function respondDealTermsChange(
  user: AuthUser,
  dealId: string,
  changeId: string,
  input: RespondTermsChangeRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);

  const requests = deal.termsChangeRequests ?? [];
  const target = requests.find((r) => r.id === changeId);
  if (!target) {
    throw new AppError('TERMS_CHANGE_NOT_FOUND', 'Запрос изменения условий не найден', 404);
  }
  if (
    input.action === 'confirm_additional_reserve' &&
    target.additionalReserveConfirmedAt !== null
  ) {
    throw new AppError(
      'ADDITIONAL_RESERVE_ALREADY_CONFIRMED',
      'Дополнительное резервирование уже подтверждено',
      409,
    );
  }
  if (target.status === 'applied' || target.status === 'rejected') {
    throw new AppError('TERMS_CHANGE_CLOSED', 'Запрос изменения условий уже закрыт', 409);
  }

  const now = nowIso();
  const updated: DealTermsChangeRequest = { ...target };
  const finOps = [...(deal.financialOperations ?? [])];

  if (input.action === 'curator_approve' || input.action === 'curator_reject') {
    if (role !== 'curator') {
      throw new AppError('CURATOR_ONLY', 'Проверку условий выполняет только куратор', 403);
    }
    updated.curatorReviewed = true;
    updated.curatorApproved = input.action === 'curator_approve';
    updated.curatorComment = input.comment?.trim() || null;
    if (!updated.curatorApproved) {
      updated.status = 'rejected';
    }
  } else if (input.action === 'confirm' || input.action === 'reject') {
    if (role === 'curator') {
      throw new AppError('PARTICIPANT_ONLY', 'Подтверждение условий выполняют стороны сделки', 403);
    }
    if (input.action === 'reject') {
      updated.status = 'rejected';
    } else if (role === 'customer') {
      updated.customerConfirmed = true;
    } else {
      updated.contractorConfirmed = true;
    }
  } else if (input.action === 'confirm_additional_reserve') {
    if (role !== 'customer') {
      throw new AppError(
        'CUSTOMER_ONLY',
        'Дополнительное резервирование оплаты выполняет только заказчик',
        403,
      );
    }
    if (updated.additionalReserveRequiredRub <= 0) {
      throw new AppError(
        'NO_ADDITIONAL_RESERVE_NEEDED',
        'Дополнительное резервирование не требуется',
        409,
      );
    }
    if (
      updated.status !== 'awaiting_additional_reserve' ||
      !updated.curatorApproved ||
      !updated.customerConfirmed ||
      !updated.contractorConfirmed
    ) {
      throw new AppError(
        'TERMS_CHANGE_NOT_READY_FOR_RESERVE',
        'Дополнительное резервирование выполняется после одобрения куратора и подтверждения обеих сторон',
        409,
      );
    }
    updated.additionalReserveConfirmedAt = now;
    finOps.push(
      createFinancialOperation({
        type: 'reserve',
        status: 'completed',
        stageId: updated.affectedStageIds[0] ?? null,
        amountRub: updated.additionalReserveRequiredRub,
        initiatedByRole: 'customer',
        partnerReference: `additional-reserve-v${updated.version}`,
        partnerConfirmedAt: now,
      }),
    );
  }

  let nextDeal: StoredProjectDeal = { ...deal, financialOperations: finOps };

  if (updated.status !== 'rejected') {
    const bothConfirmed = updated.customerConfirmed && updated.contractorConfirmed;
    const reserveSatisfied =
      updated.additionalReserveRequiredRub === 0 || updated.additionalReserveConfirmedAt !== null;

    if (!updated.curatorApproved) {
      updated.status = 'pending_curator';
    } else if (!bothConfirmed) {
      updated.status = 'awaiting_parties';
    } else if (!reserveSatisfied) {
      updated.status = 'awaiting_additional_reserve';
    } else {
      updated.status = 'applied';
      updated.appliedAt = now;

      // Apply agreed new terms to active deal, offer versions, and affected stages.
      const prevOffer = deal.offerVersions.at(-1);
      const nextOfferVersion: SafeDealOfferVersion = {
        version: (prevOffer?.version ?? 0) + 1,
        proposedByRole: updated.proposedByRole,
        scopeOfWork: prevOffer
          ? `${prevOffer.scopeOfWork}\n\nИзменение условий #${updated.version}: ${updated.description}`
          : updated.description,
        costRub: updated.newCostRub,
        paymentTerms:
          prevOffer?.paymentTerms ??
          'Оплата резервируется платформой и выплачивается после приёмки работ по ТЗ.',
        timelineDays: updated.newTimelineDays,
        startCondition:
          prevOffer?.startCondition ??
          'После резервирования оплаты платформой и предоставления доступов.',
        expectedDeliverables: prevOffer?.expectedDeliverables ?? deal.expectedResultSummary,
        acceptanceCriteria:
          updated.updatedAcceptanceCriteria ??
          prevOffer?.acceptanceCriteria ??
          'Результат соответствует утверждённому ТЗ.',
        milestones: prevOffer?.milestones ?? [],
        changeManagementOrder:
          prevOffer?.changeManagementOrder ??
          'Изменения объёма оформляются новой версией оффера и требуют подтверждения обеих сторон.',
        cancellationTerms: prevOffer?.cancellationTerms ?? '',
        refundTerms: prevOffer?.refundTerms ?? '',
        disputeResolutionOrder: prevOffer?.disputeResolutionOrder ?? '',
        platformCommissionLabel: prevOffer?.platformCommissionLabel ?? '',
        observationWindowDays: prevOffer?.observationWindowDays ?? DEFAULT_OBSERVATION_WINDOW_DAYS,
        customerConfirmed: true,
        contractorConfirmed: true,
        curatorReviewed: true,
        createdAt: now,
      };

      const affectedSet = new Set(updated.affectedStageIds);
      const perStageCostDelta =
        affectedSet.size > 0 ? Math.trunc(updated.costDeltaRub / affectedSet.size) : 0;
      const updatedStages = (deal.stages ?? []).map((stage) => {
        if (!affectedSet.has(stage.id)) return stage;
        const nextDueDays = Math.max(1, stage.dueDays + updated.timelineDeltaDays);
        const nextDeadline =
          stage.currentDeadlineAt && updated.timelineDeltaDays !== 0
            ? addDays(stage.currentDeadlineAt, updated.timelineDeltaDays)
            : stage.currentDeadlineAt;
        return {
          ...stage,
          dueDays: nextDueDays,
          amountRub: Math.max(0, stage.amountRub + perStageCostDelta),
          currentDeadlineAt: nextDeadline,
          acceptanceCriteria: updated.updatedAcceptanceCriteria
            ? parseCriteriaFromText(
                updated.updatedAcceptanceCriteria,
                `${stage.id}-v${updated.version}`,
              )
            : stage.acceptanceCriteria,
        };
      });

      const nextDeadlineAt =
        deal.currentDeadlineAt && updated.timelineDeltaDays !== 0
          ? addDays(deal.currentDeadlineAt, updated.timelineDeltaDays)
          : deal.currentDeadlineAt;

      nextDeal = {
        ...nextDeal,
        agreedCostRub: updated.newCostRub,
        agreedTimelineDays: updated.newTimelineDays,
        currentDeadlineAt: nextDeadlineAt,
        offerVersions: [...deal.offerVersions, nextOfferVersion],
        stages: updatedStages,
        deadlineHistory:
          updated.timelineDeltaDays !== 0 && deal.currentDeadlineAt && nextDeadlineAt
            ? [
                ...deal.deadlineHistory,
                {
                  id: `deadline-${randomUUID()}`,
                  previousDeadlineAt: deal.currentDeadlineAt,
                  newDeadlineAt: nextDeadlineAt,
                  reason: `Согласованное изменение условий #${updated.version}: ${updated.description}`,
                  delayReasonCode: 'agreed_scope_change',
                  stageId: updated.affectedStageIds[0] ?? null,
                  faultParty: 'mutual',
                  requestedByRole: updated.proposedByRole,
                  customerConfirmed: true,
                  contractorConfirmed: true,
                  curatorNote: updated.curatorComment,
                  createdAt: now,
                },
              ]
            : deal.deadlineHistory,
      };
    }
  }

  const saved = hydrateDealFlow04({
    ...nextDeal,
    termsChangeRequests: requests.map((r) => (r.id === changeId ? updated : r)),
    updatedAt: now,
  });

  recordDomainEvent('deals', 'respond_terms_change', updated.status);
  return toPublicDeal(await getDealsRepository().saveDeal(saved));
}

// ---------------------------------------------------------------------------
// 5. Bilateral disputes & curator resolution (Sections 7 & 8)
// ---------------------------------------------------------------------------

export async function openDealDispute(
  user: AuthUser,
  dealId: string,
  input: OpenDealDisputeRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);
  if (role === 'curator') {
    throw new AppError('PARTICIPANT_ONLY', 'Спор открывает заказчик или исполнитель', 403);
  }

  const stages = deal.stages ?? [];
  const targetStage = input.stageId ? findStageOrThrow(deal, input.stageId) : null;
  if (
    targetStage &&
    targetStage.status === 'accepted' &&
    targetStage.fundingStatus === 'paid_out'
  ) {
    throw new AppError(
      'ACCEPTED_STAGE_PROTECTED',
      'Ранее принятые и оплаченные этапы автоматически не пересматриваются',
      409,
    );
  }

  const now = nowIso();
  const disputedAmountRub = targetStage
    ? targetStage.amountRub
    : stages
        .filter((s) => s.status !== 'accepted' && s.status !== 'cancelled')
        .reduce((sum, s) => sum + s.amountRub, 0);

  const dispute: DealDisputeRecord = {
    id: `dispute-${randomUUID()}`,
    openedByRole: role,
    reason: input.description,
    evidenceSummary:
      input.evidence.length > 0
        ? input.evidence.map((e) => `${e.title} (${e.urlOrReference})`).join('; ')
        : input.description,
    status: 'open',
    faultParty: null,
    curatorDecision: null,
    resolvedByCuratorName: null,
    openedAt: now,
    resolvedAt: null,
    category: input.category,
    stageId: targetStage?.id ?? null,
    relatedCriteriaIds: input.relatedCriteriaIds,
    relatedTermsNote: input.relatedTermsNote?.trim() || null,
    evidence: toArtifacts(input.evidence),
    desiredResolution: input.desiredResolution,
    disputedAmountRub,
    payoutSuspended: true,
    priorAcceptedStagesPreserved: true,
    resolutionType: null,
    resolutionBasis: null,
    regulationBasisNote: null,
    proposedResolutionSummary: null,
    proposedPayoutToContractorRub: null,
    proposedRefundToCustomerRub: null,
    customerAgreed: false,
    contractorAgreed: false,
    expertInvolved: false,
    expertNote: null,
  };

  // Suspend disputed stage while preserving previously accepted stages untouched.
  const updatedStages = stages.map((stage) => {
    if (stage.status === 'accepted' || stage.status === 'cancelled') {
      return stage;
    }
    if (targetStage && stage.id !== targetStage.id) {
      return stage;
    }
    return {
      ...stage,
      status: 'suspended' as const,
      hasActiveDispute: true,
    };
  });

  // Pause any pending/processing payout on the disputed stage.
  const updatedFinOps = (deal.financialOperations ?? []).map((op) => {
    if (
      (op.type === 'full_payout' || op.type === 'partial_payout') &&
      op.status === 'processing' &&
      (!targetStage || op.stageId === targetStage.id)
    ) {
      return { ...op, status: 'pending' as const };
    }
    return op;
  });

  // Neutral reputation signal: opening a dispute NEVER penalizes contractor rating.
  await recordSafeDealPenaltyOnContractor({
    contractorId: deal.contractorId,
    safeDealId: deal.id,
    obligationUnitId: dealObligationUnitId(deal),
    eventKey: `dispute-open:${deal.id}:${dispute.id}`,
    hasOpenDispute: true,
  });

  const nextDeal = hydrateDealFlow04({
    ...deal,
    stages: updatedStages,
    financialOperations: updatedFinOps,
    safeDealStatus: 'disputed',
    disputes: [...deal.disputes, dispute],
    updatedAt: now,
  });

  recordDomainEvent('deals', 'open_dispute', input.category);
  return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
}

async function applyDisputeResolution(
  deal: StoredProjectDeal,
  dispute: DealDisputeRecord,
  options: {
    resolutionType: NonNullable<DealDisputeRecord['resolutionType']>;
    resolutionBasis: 'mutual_agreement' | 'association_regulation';
    faultParty: DelayFaultParty | null;
    curatorName: string;
    comment: string;
    regulationBasisNote?: string | null;
    payoutToContractorRub?: number | null;
    refundToCustomerRub?: number | null;
  },
): Promise<StoredProjectDeal> {
  const now = nowIso();
  const resolvedDispute: DealDisputeRecord = {
    ...dispute,
    status: 'resolved',
    faultParty: options.faultParty,
    resolutionType: options.resolutionType,
    resolutionBasis: options.resolutionBasis,
    regulationBasisNote: options.regulationBasisNote ?? dispute.regulationBasisNote ?? null,
    curatorDecision: `${options.resolutionType} (${options.resolutionBasis}): ${options.comment}`,
    resolvedByCuratorName: options.curatorName,
    resolvedAt: now,
  };

  const disputes = deal.disputes.map((d) => (d.id === dispute.id ? resolvedDispute : d));
  const stillHasActiveDispute = disputes.some((d) => d.status !== 'resolved');

  await recordSafeDealPenaltyOnContractor({
    contractorId: deal.contractorId,
    safeDealId: deal.id,
    obligationUnitId: dealObligationUnitId(deal),
    eventKey: `dispute-resolved:${deal.id}:${dispute.id}`,
    hasOpenDispute: stillHasActiveDispute,
    justifiedClaimsDelta: options.faultParty === 'contractor' ? 1 : 0,
    ...(options.faultParty
      ? { delayFaultParty: contractorDelayFaultParty(options.faultParty) }
      : {}),
  });

  let stages = [...(deal.stages ?? [])];
  const finOps = [...(deal.financialOperations ?? [])];
  const terminations = [...(deal.terminations ?? [])];
  const targetIndex = dispute.stageId
    ? stages.findIndex((s) => s.id === dispute.stageId)
    : stages.findIndex((s) => s.status === 'suspended' || s.status === 'under_acceptance');

  let safeDealStatus: SafeDealStatus = deal.safeDealStatus ?? 'in_progress';
  let dealOutcome: DealOutcomeStatus | null = deal.dealOutcome ?? null;

  const targetStage = targetIndex >= 0 ? stages[targetIndex] : undefined;
  const stageAmount = targetStage?.amountRub ?? dispute.disputedAmountRub ?? deal.agreedCostRub;

  switch (options.resolutionType) {
    case 'continue_work': {
      if (targetStage && targetIndex >= 0) {
        stages[targetIndex] = { ...targetStage, status: 'in_progress', hasActiveDispute: false };
      }
      safeDealStatus = 'in_progress';
      break;
    }
    case 'rework': {
      if (targetStage && targetIndex >= 0) {
        stages[targetIndex] = { ...targetStage, status: 'in_rework', hasActiveDispute: false };
      }
      safeDealStatus = 'returned_for_rework';
      break;
    }
    case 'change_terms': {
      if (targetStage && targetIndex >= 0) {
        stages[targetIndex] = { ...targetStage, status: 'in_progress', hasActiveDispute: false };
      }
      safeDealStatus = 'negotiating_terms';
      break;
    }
    case 'full_acceptance_and_payout': {
      if (targetStage && targetIndex >= 0) {
        stages[targetIndex] = {
          ...targetStage,
          status: 'accepted',
          fundingStatus: 'payout_processing',
          actualCompletedAt: now,
          hasActiveDispute: false,
        };
        const advanced = advanceNextStageIfFunded(stages, targetStage.order, now);
        stages = advanced.stages;
        finOps.push(
          createFinancialOperation({
            type: 'full_payout',
            status: 'processing',
            stageId: targetStage.id,
            amountRub: options.payoutToContractorRub ?? stageAmount,
            initiatedByRole: 'curator',
          }),
        );
        safeDealStatus = advanced.startedNextStage
          ? 'in_progress'
          : stages.every((stage) => isStageTerminal(stage.status))
            ? 'accepted'
            : 'awaiting_payment_reservation';
      } else {
        safeDealStatus = 'completed';
      }
      break;
    }
    case 'partial_acceptance_and_payout': {
      const payoutAmount = options.payoutToContractorRub ?? Math.round(stageAmount * 0.5);
      const refundAmount = options.refundToCustomerRub ?? Math.max(0, stageAmount - payoutAmount);
      if (targetStage && targetIndex >= 0) {
        stages[targetIndex] = {
          ...targetStage,
          status: 'partially_accepted',
          fundingStatus: 'payout_processing',
          actualCompletedAt: now,
          hasActiveDispute: false,
        };
        const advanced = advanceNextStageIfFunded(stages, targetStage.order, now);
        stages = advanced.stages;
        const allTerminal = stages.every((stage) => isStageTerminal(stage.status));
        safeDealStatus = advanced.startedNextStage
          ? 'in_progress'
          : allTerminal
            ? 'partially_completed'
            : 'awaiting_payment_reservation';
        dealOutcome = allTerminal ? 'partially_completed' : null;
      }
      if (payoutAmount > 0) {
        finOps.push(
          createFinancialOperation({
            type: 'partial_payout',
            status: 'processing',
            stageId: targetStage?.id ?? null,
            amountRub: payoutAmount,
            initiatedByRole: 'curator',
          }),
        );
      }
      if (refundAmount > 0) {
        finOps.push(
          createFinancialOperation({
            type: 'partial_refund',
            status: 'processing',
            stageId: targetStage?.id ?? null,
            amountRub: refundAmount,
            initiatedByRole: 'curator',
          }),
        );
      }
      break;
    }
    case 'full_or_partial_refund': {
      const refundAmount = options.refundToCustomerRub ?? stageAmount;
      const payoutAmount = options.payoutToContractorRub ?? Math.max(0, stageAmount - refundAmount);
      if (targetStage && targetIndex >= 0) {
        stages[targetIndex] = {
          ...targetStage,
          status: 'cancelled',
          fundingStatus: 'refunded',
          hasActiveDispute: false,
        };
      }
      if (refundAmount > 0) {
        finOps.push(
          createFinancialOperation({
            type: refundAmount >= stageAmount ? 'full_refund' : 'partial_refund',
            status: 'processing',
            stageId: targetStage?.id ?? null,
            amountRub: refundAmount,
            initiatedByRole: 'curator',
          }),
        );
      }
      if (payoutAmount > 0) {
        finOps.push(
          createFinancialOperation({
            type: 'partial_payout',
            status: 'processing',
            stageId: targetStage?.id ?? null,
            amountRub: payoutAmount,
            initiatedByRole: 'curator',
          }),
        );
      }
      safeDealStatus = stages.some((s) => s.status === 'accepted')
        ? 'partially_completed'
        : 'cancelled';
      break;
    }
    case 'terminate_cooperation': {
      const payoutAmount = options.payoutToContractorRub ?? 0;
      const refundAmount = options.refundToCustomerRub ?? Math.max(0, stageAmount - payoutAmount);
      stages = stages.map((s) =>
        s.status === 'accepted' || s.status === 'partially_accepted'
          ? s
          : { ...s, status: 'cancelled' as const, hasActiveDispute: false },
      );
      if (payoutAmount > 0) {
        finOps.push(
          createFinancialOperation({
            type: 'partial_payout',
            status: 'processing',
            stageId: targetStage?.id ?? null,
            amountRub: payoutAmount,
            initiatedByRole: 'curator',
          }),
        );
      }
      if (refundAmount > 0) {
        finOps.push(
          createFinancialOperation({
            type: payoutAmount === 0 ? 'full_refund' : 'partial_refund',
            status: 'processing',
            stageId: targetStage?.id ?? null,
            amountRub: refundAmount,
            initiatedByRole: 'curator',
          }),
        );
      }
      const hasAccepted = stages.some(
        (s) => s.status === 'accepted' || s.status === 'partially_accepted',
      );
      dealOutcome = hasAccepted ? 'partially_completed' : 'terminated';
      safeDealStatus = hasAccepted ? 'partially_completed' : 'cancelled';
      terminations.push({
        id: `term-${randomUUID()}`,
        scenario: 'via_dispute',
        initiatedByRole: 'curator',
        reason: `Прекращение сотрудничества по итогам спора (${dispute.category ?? 'other'})`,
        description: options.comment,
        completedWorkSummary: hasAccepted
          ? 'Сохранены ранее принятые этапы сделки.'
          : 'Принятые этапы отсутствуют.',
        proposedPayoutToContractorRub: payoutAmount,
        proposedRefundToCustomerRub: refundAmount,
        evidence: dispute.evidence ?? [],
        customerConfirmed: options.resolutionBasis === 'mutual_agreement',
        contractorConfirmed: options.resolutionBasis === 'mutual_agreement',
        curatorApproved: true,
        status: 'finalized',
        acceptedDeliverablesSummary: hasAccepted
          ? stages
              .filter((s) => s.status === 'accepted' || s.status === 'partially_accepted')
              .map((s) => s.title)
              .join(', ')
          : 'Нет принятых результатов',
        finalPayoutToContractorRub: payoutAmount,
        finalRefundToCustomerRub: refundAmount,
        ipTransferTermsNote:
          'Права на результаты, исходники и материалы передаются пропорционально согласованному объёму принятых и оплаченных работ.',
        curatorComment: options.comment,
        createdAt: now,
        finalizedAt: now,
      });
      break;
    }
  }

  let nextDeal: StoredProjectDeal = {
    ...deal,
    disputes,
    stages,
    financialOperations: finOps,
    terminations,
    safeDealStatus,
    dealOutcome,
    updatedAt: now,
  };
  nextDeal = await finalizeDealClosureIfReady(nextDeal, {
    outcomeOverride: dealOutcome ?? undefined,
  });
  return hydrateDealFlow04(nextDeal);
}

export async function updateDealDispute(
  user: AuthUser,
  dealId: string,
  disputeId: string,
  input: UpdateDealDisputeRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);

  const dispute = deal.disputes.find((d) => d.id === disputeId);
  if (!dispute) {
    throw new AppError('DISPUTE_NOT_FOUND', 'Спор не найден', 404);
  }
  if (dispute.status === 'resolved') {
    throw new AppError('DISPUTE_ALREADY_RESOLVED', 'Спор уже разрешён', 409);
  }

  const now = nowIso();

  if (input.action === 'party_confirm_agreement') {
    if (role === 'curator') {
      throw new AppError(
        'PARTICIPANT_ONLY',
        'Соглашение по спору подтверждают стороны сделки',
        403,
      );
    }
    if (dispute.status !== 'awaiting_agreement' || !dispute.resolutionType) {
      throw new AppError(
        'DISPUTE_NOT_AWAITING_AGREEMENT',
        'Сначала куратор должен предложить проект решения для согласования сторонами',
        409,
      );
    }
    const updatedDispute: DealDisputeRecord = {
      ...dispute,
      customerAgreed: role === 'customer' ? true : Boolean(dispute.customerAgreed),
      contractorAgreed: role === 'executor' ? true : Boolean(dispute.contractorAgreed),
    };
    const bothAgreed = Boolean(updatedDispute.customerAgreed && updatedDispute.contractorAgreed);
    if (bothAgreed) {
      const finalized = await applyDisputeResolution(deal, updatedDispute, {
        resolutionType: dispute.resolutionType,
        resolutionBasis: 'mutual_agreement',
        faultParty: dispute.faultParty,
        curatorName: deal.curatorName ?? 'Куратор сделки',
        comment: dispute.proposedResolutionSummary ?? input.comment,
        payoutToContractorRub: dispute.proposedPayoutToContractorRub,
        refundToCustomerRub: dispute.proposedRefundToCustomerRub,
      });
      recordDomainEvent('deals', 'dispute_resolved', 'mutual_agreement');
      return toPublicDeal(await getDealsRepository().saveDeal(finalized));
    }

    const nextDeal = hydrateDealFlow04({
      ...deal,
      disputes: deal.disputes.map((d) => (d.id === disputeId ? updatedDispute : d)),
      updatedAt: now,
    });
    recordDomainEvent('deals', 'dispute_party_agreed', role);
    return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
  }

  if (role !== 'curator') {
    throw new AppError('CURATOR_ONLY', 'Рассмотрение спора выполняет только куратор', 403);
  }

  if (input.action === 'start_review') {
    const updatedDispute: DealDisputeRecord = {
      ...dispute,
      status: 'under_review',
      curatorDecision: input.comment,
    };
    const nextDeal = hydrateDealFlow04({
      ...deal,
      disputes: deal.disputes.map((d) => (d.id === disputeId ? updatedDispute : d)),
      updatedAt: now,
    });
    recordDomainEvent('deals', 'dispute_review', 'under_review');
    return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
  }

  if (input.action === 'involve_expert') {
    const updatedDispute: DealDisputeRecord = {
      ...dispute,
      status: dispute.status === 'open' ? 'under_review' : dispute.status,
      expertInvolved: true,
      expertNote: input.expertNote?.trim() || input.comment,
    };
    const nextDeal = hydrateDealFlow04({
      ...deal,
      disputes: deal.disputes.map((d) => (d.id === disputeId ? updatedDispute : d)),
      updatedAt: now,
    });
    recordDomainEvent('deals', 'dispute_involve_expert', 'ok');
    return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
  }

  if (input.action === 'propose_resolution') {
    if (!input.resolutionType) {
      throw new AppError(
        'RESOLUTION_TYPE_REQUIRED',
        'Выберите предлагаемый вариант решения спора',
        400,
      );
    }
    const updatedDispute: DealDisputeRecord = {
      ...dispute,
      status: 'awaiting_agreement',
      resolutionType: input.resolutionType,
      faultParty: input.faultParty ?? null,
      proposedResolutionSummary: input.comment,
      proposedPayoutToContractorRub: input.payoutToContractorRub ?? null,
      proposedRefundToCustomerRub: input.refundToCustomerRub ?? null,
      customerAgreed: false,
      contractorAgreed: false,
    };
    const nextDeal = hydrateDealFlow04({
      ...deal,
      disputes: deal.disputes.map((d) => (d.id === disputeId ? updatedDispute : d)),
      updatedAt: now,
    });
    recordDomainEvent('deals', 'dispute_propose_resolution', input.resolutionType);
    return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
  }

  // Action: resolve_by_regulation
  if (!input.resolutionType) {
    throw new AppError('RESOLUTION_TYPE_REQUIRED', 'Выберите решение по спору', 400);
  }
  const regulationNote = input.regulationBasisNote?.trim();
  if (!regulationNote || regulationNote.length < 4) {
    throw new AppError(
      'REGULATION_BASIS_REQUIRED',
      'Куратор не может распоряжаться средствами произвольно — укажите основание по регламенту Ассоциации и платёжного партнёра',
      400,
    );
  }

  const finalized = await applyDisputeResolution(deal, dispute, {
    resolutionType: input.resolutionType,
    resolutionBasis: 'association_regulation',
    faultParty: input.faultParty ?? null,
    curatorName: user.fullName,
    comment: input.comment,
    regulationBasisNote: regulationNote,
    payoutToContractorRub: input.payoutToContractorRub,
    refundToCustomerRub: input.refundToCustomerRub,
  });

  recordDomainEvent('deals', 'dispute_resolved', 'association_regulation');
  return toPublicDeal(await getDealsRepository().saveDeal(finalized));
}

// ---------------------------------------------------------------------------
// 6. Deal termination (Section 9)
// ---------------------------------------------------------------------------

export async function proposeDealTermination(
  user: AuthUser,
  dealId: string,
  input: ProposeDealTerminationRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);

  const now = nowIso();
  const record: DealTerminationRecord = {
    id: `term-${randomUUID()}`,
    scenario: input.scenario,
    initiatedByRole: role,
    reason: input.reason,
    description: input.description,
    completedWorkSummary: input.completedWorkSummary,
    proposedPayoutToContractorRub: input.proposedPayoutToContractorRub,
    proposedRefundToCustomerRub: input.proposedRefundToCustomerRub,
    evidence: toArtifacts(input.evidence),
    customerConfirmed: role === 'customer',
    contractorConfirmed: role === 'executor',
    curatorApproved: false,
    status: role === 'curator' ? 'awaiting_curator' : 'awaiting_counterparty',
    acceptedDeliverablesSummary: null,
    finalPayoutToContractorRub: null,
    finalRefundToCustomerRub: null,
    ipTransferTermsNote: null,
    curatorComment: null,
    createdAt: now,
    finalizedAt: null,
  };

  const nextDeal = hydrateDealFlow04({
    ...deal,
    terminations: [...(deal.terminations ?? []), record],
    updatedAt: now,
  });

  recordDomainEvent('deals', 'propose_termination', input.scenario);
  return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
}

export async function respondDealTermination(
  user: AuthUser,
  dealId: string,
  terminationId: string,
  input: RespondDealTerminationRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);

  const list = deal.terminations ?? [];
  const target = list.find((t) => t.id === terminationId);
  if (!target) {
    throw new AppError('TERMINATION_NOT_FOUND', 'Запрос на прекращение сделки не найден', 404);
  }
  if (target.status === 'finalized' || target.status === 'rejected') {
    throw new AppError('TERMINATION_CLOSED', 'Запрос на прекращение сделки уже закрыт', 409);
  }

  const now = nowIso();
  let updated: DealTerminationRecord = { ...target };

  if (input.action === 'confirm' || input.action === 'reject') {
    if (role === 'curator') {
      throw new AppError(
        'PARTICIPANT_ONLY',
        'Подтверждение или отклонение выполняет сторона сделки',
        403,
      );
    }
    if (input.action === 'reject') {
      updated.status = 'rejected';
    } else {
      updated.customerConfirmed = role === 'customer' ? true : updated.customerConfirmed;
      updated.contractorConfirmed = role === 'executor' ? true : updated.contractorConfirmed;
      if (updated.customerConfirmed && updated.contractorConfirmed) {
        updated.status = 'awaiting_curator';
      }
    }

    const nextDeal = hydrateDealFlow04({
      ...deal,
      terminations: list.map((t) => (t.id === terminationId ? updated : t)),
      updatedAt: now,
    });
    recordDomainEvent('deals', 'respond_termination', updated.status);
    return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
  }

  // Action: curator_finalize
  if (role !== 'curator') {
    throw new AppError('CURATOR_ONLY', 'Финализацию прекращения сделки выполняет куратор', 403);
  }
  if (
    updated.scenario === 'mutual_consent' &&
    (!updated.customerConfirmed || !updated.contractorConfirmed)
  ) {
    throw new AppError(
      'MUTUAL_CONSENT_REQUIRED',
      'Для прекращения по взаимному согласию требуется подтверждение обеих сторон',
      409,
    );
  }

  const finalPayout = input.finalPayoutToContractorRub ?? updated.proposedPayoutToContractorRub;
  const finalRefund = input.finalRefundToCustomerRub ?? updated.proposedRefundToCustomerRub;

  const stages = (deal.stages ?? []).map((s) =>
    s.status === 'accepted' || s.status === 'partially_accepted'
      ? s
      : { ...s, status: 'cancelled' as const, hasActiveDispute: false },
  );
  const hasAcceptedStages = stages.some(
    (s) => s.status === 'accepted' || s.status === 'partially_accepted',
  );

  const finOps = [...(deal.financialOperations ?? [])];
  if (finalPayout > 0) {
    finOps.push(
      createFinancialOperation({
        type: 'partial_payout',
        status: 'processing',
        stageId: null,
        amountRub: finalPayout,
        initiatedByRole: 'curator',
      }),
    );
  }
  if (finalRefund > 0) {
    finOps.push(
      createFinancialOperation({
        type: finalPayout === 0 ? 'full_refund' : 'partial_refund',
        status: 'processing',
        stageId: null,
        amountRub: finalRefund,
        initiatedByRole: 'curator',
      }),
    );
  }

  updated = {
    ...updated,
    curatorApproved: true,
    status: 'finalized',
    acceptedDeliverablesSummary:
      input.acceptedDeliverablesSummary?.trim() || updated.completedWorkSummary,
    finalPayoutToContractorRub: finalPayout,
    finalRefundToCustomerRub: finalRefund,
    ipTransferTermsNote:
      input.ipTransferTermsNote?.trim() ||
      'Права на результаты, исходники и материалы передаются согласно условиям сделки и объёму принятых работ.',
    curatorComment: input.comment?.trim() || null,
    finalizedAt: now,
  };

  const outcome: DealOutcomeStatus = hasAcceptedStages ? 'partially_completed' : 'terminated';
  let nextDeal: StoredProjectDeal = {
    ...deal,
    stages,
    financialOperations: finOps,
    terminations: list.map((t) => (t.id === terminationId ? updated : t)),
    safeDealStatus: hasAcceptedStages ? 'partially_completed' : 'cancelled',
    dealOutcome: outcome,
    updatedAt: now,
  };

  nextDeal = await finalizeDealClosureIfReady(nextDeal, {
    outcomeOverride: outcome,
    terminationReason: updated.reason,
    acceptedResultsSummaryOverride: updated.acceptedDeliverablesSummary ?? undefined,
    launchedInProduction: false,
  });

  const hydrated = hydrateDealFlow04(nextDeal);
  recordDomainEvent('deals', 'finalize_termination', outcome);
  return toPublicDeal(await getDealsRepository().saveDeal(hydrated));
}

// ---------------------------------------------------------------------------
// 7. Financial operation confirmation by payment partner (Sections 12 & 13)
// ---------------------------------------------------------------------------

export async function confirmFinancialOperation(
  user: AuthUser,
  dealId: string,
  operationId: string,
  input: ConfirmFinancialOperationRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);
  if (role !== 'curator') {
    throw new AppError(
      'CURATOR_ONLY',
      'Подтверждение статуса финансовой операции от платёжного партнёра (демо) выполняет куратор',
      403,
    );
  }

  const finOps = deal.financialOperations ?? [];
  const target = finOps.find((op) => op.id === operationId);
  if (!target) {
    throw new AppError('FINANCIAL_OPERATION_NOT_FOUND', 'Финансовая операция не найдена', 404);
  }

  const now = nowIso();
  const updatedOp: DealFinancialOperation = {
    ...target,
    status: input.status,
    partnerReference:
      input.partnerReference?.trim() ||
      target.partnerReference ||
      `partner-${operationId.slice(-6)}`,
    failureReason:
      input.status === 'failed'
        ? input.failureReason?.trim() || 'Ошибка платёжного партнёра'
        : null,
    partnerConfirmedAt: input.status === 'completed' ? now : target.partnerConfirmedAt,
  };

  const updatedFinOps = finOps.map((op) => (op.id === operationId ? updatedOp : op));

  const stages = (deal.stages ?? []).map((stage) => {
    if (stage.id !== target.stageId || input.status !== 'completed') return stage;
    if (target.type === 'full_payout' || target.type === 'partial_payout') {
      return { ...stage, fundingStatus: 'paid_out' as const };
    }
    if (target.type === 'full_refund' || target.type === 'partial_refund') {
      return { ...stage, fundingStatus: 'refunded' as const };
    }
    return stage;
  });

  let nextDeal: StoredProjectDeal = {
    ...deal,
    stages,
    financialOperations: updatedFinOps,
    updatedAt: now,
  };

  if (input.status === 'completed') {
    nextDeal = await finalizeDealClosureIfReady(nextDeal);
  }

  const hydrated = hydrateDealFlow04(nextDeal);
  recordDomainEvent('deals', 'confirm_financial_operation', input.status);
  return toPublicDeal(await getDealsRepository().saveDeal(hydrated));
}

// ---------------------------------------------------------------------------
// 8. Unilateral acceptance when customer ignores acceptance deadline (Section 11)
// ---------------------------------------------------------------------------

export async function curatorUnilateralAcceptance(
  user: AuthUser,
  dealId: string,
  stageId: string,
  input: CuratorUnilateralAcceptanceRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);
  if (role !== 'curator') {
    throw new AppError(
      'CURATOR_ONLY',
      'Одностороннюю приёмку оформляет только куратор по регламенту',
      403,
    );
  }

  const stage = findStageOrThrow(deal, stageId);
  if (stage.status !== 'under_acceptance') {
    throw new AppError('STAGE_NOT_UNDER_ACCEPTANCE', 'Этап не находится на приёмке', 409);
  }
  if (!stage.isAcceptanceOverdue) {
    throw new AppError(
      'ACCEPTANCE_NOT_OVERDUE',
      'Односторонняя приёмка возможна только после истечения согласованного срока приёмки заказчиком',
      409,
    );
  }

  const now = nowIso();
  const updatedStage: DealStage = {
    ...stage,
    status: 'accepted',
    fundingStatus: 'payout_processing',
    actualCompletedAt: now,
    acceptanceDueAt: null,
    isAcceptanceOverdue: false,
    curatorHelpRequested: false,
    unilateralAcceptanceNote: `Односторонняя приёмка (MVP/демо, ручное рассмотрение куратором ${user.fullName}): ${input.regulationBasisNote}`,
  };

  let stages = replaceStage(deal.stages ?? [], updatedStage);
  const { stages: advancedStages, startedNextStage } = advanceNextStageIfFunded(
    stages,
    stage.order,
    now,
  );
  stages = advancedStages;

  const payoutOp = createFinancialOperation({
    type: 'full_payout',
    status: 'processing',
    stageId: stage.id,
    amountRub: stage.amountRub,
    initiatedByRole: 'curator',
    commissionNote:
      'Демонстрационная операция по односторонней приёмке (в реальном продукте требует согласованного юридического регламента и поддержки платёжного партнёра).',
  });

  const allTerminal = stages.every((s) => isStageTerminal(s.status));
  const nextDeal = hydrateDealFlow04({
    ...deal,
    stages,
    financialOperations: [...(deal.financialOperations ?? []), payoutOp],
    safeDealStatus: startedNextStage
      ? 'in_progress'
      : allTerminal
        ? 'accepted'
        : 'awaiting_payment_reservation',
    acceptedAt: allTerminal ? now : deal.acceptedAt,
    launchedInProductionAt:
      allTerminal && input.launchedInProduction ? now : deal.launchedInProductionAt,
    updatedAt: now,
  });

  recordDomainEvent('deals', 'unilateral_acceptance', 'ok');
  return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
}

// ---------------------------------------------------------------------------
// 9. Customer publicity control on auto-created commercial case draft (Section 13)
// ---------------------------------------------------------------------------

export async function updateDealCasePublicity(
  user: AuthUser,
  dealId: string,
  input: UpdateCasePublicityRequest,
): Promise<ProjectDeal> {
  const deal = await getHydratedDealOrThrow(dealId);
  assertSafeDeal(deal);
  const role = await resolveActorRole(deal, user);
  if (role !== 'customer') {
    throw new AppError(
      'CUSTOMER_ONLY',
      'Публичность черновика коммерческого кейса контролирует только заказчик',
      403,
    );
  }
  if (!deal.closureSummary && !deal.portfolioCaseId) {
    throw new AppError(
      'CASE_DRAFT_NOT_CREATED',
      'Черновик коммерческого кейса создаётся после закрытия сделки с принятыми результатами',
      409,
    );
  }

  const now = nowIso();
  await updateSafeDealCasePublicityOnContractor({
    contractorId: deal.contractorId,
    safeDealId: deal.id,
    publicity: input.publicity,
    clientName: deal.customerDisplayLabel,
  });

  const nextDeal = hydrateDealFlow04({
    ...deal,
    hidden: {
      ...deal.hidden,
      hideClientName: input.publicity !== 'public_with_client',
    },
    closureSummary: deal.closureSummary
      ? {
          ...deal.closureSummary,
          casePublicityControl: input.publicity,
          casePublicityUpdatedAt: now,
        }
      : null,
    updatedAt: now,
  });

  recordDomainEvent('deals', 'update_case_publicity', input.publicity);
  return toPublicDeal(await getDealsRepository().saveDeal(nextDeal));
}

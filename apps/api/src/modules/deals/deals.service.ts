import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { objectStorage } from '@api/core/storage';
import {
  downloadCustomerAttachment,
  putCustomerAttachment,
} from '@api/core/storage/customer-attachment';
import {
  getCustomerWorkspaceForDiagnostic,
  getCustomerWorkspaceSnapshotByUserId,
} from '@api/modules/business-profile';
import {
  findContractorFullProfileById,
  recordSafeDealAcceptedOnContractor,
  recordSafeDealPenaltyOnContractor,
  recordSafeDealVerifiedMetricsOnContractor,
} from '@api/modules/contractor';
import { findDiagnosticSessionTzInfo, getMyDiagnosticSession } from '@api/modules/diagnostic';
import {
  findContractorSummaryById,
  findMarketplaceOrderBySessionId,
  findProposalDealContextForExecutor,
  getContractorOwnerUserId,
  resolveExecutorContext,
} from '@api/modules/matching';
import {
  assertNoCounterpartySelfDealing,
  resolveCounterpartyIdentityForContractor,
  resolveCounterpartyIdentityForCustomer,
} from '@api/modules/organizations';
import {
  ADDITIONAL_EXPENSES_STATE_LABELS,
  type AuthUser,
  type CollaborationProposalTzSnapshot,
  type CommercialProposalVersion,
  type ConfirmDealTermsRequest,
  type ContractorViolationRecord,
  type CounterpartyConfirmMetricsRequest,
  type CreateProjectDealRequest,
  type CuratorReviewDealCheckpointRequest,
  type CuratorValidateMetricsRequest,
  type CuratorWorkspaceResponse,
  type CustomerDealAssessmentInput,
  type CustomerReviewDeliveryRequest,
  computeFactualFinancialEvaluation,
  type DeadlineChangeRecord,
  type DealEfficiencyMetric,
  type DealFormat,
  type DealMaterial,
  type DealMilestone,
  type DelayFaultParty,
  type DeliverDealWorkRequest,
  type ImplementationEffectState,
  type ListCooperationHistoryResponse,
  type ListProjectDealsResponse,
  type MetricEvidenceItem,
  PROPOSAL_START_CONDITION_LABELS,
  type ProjectDeal,
  type ProposeSafeDealOfferRevisionRequest,
  type RequestDeadlineChangeRequest,
  type ReserveSafeDealPaymentRequest,
  type SafeDealOfferVersion,
  type SafeDealStatus,
  SOLUTION_APPROACH_LABELS,
  type SolutionApproach,
  type SubmitEfficiencyMetricsRequest,
  suggestMetricsForSolutionApproach,
} from '@app/shared';
import { hydrateDealFlow04, mentionsUsageInstructions } from './deals.flow04';
import { getDealsRepository, toPublicDeal as toRawPublicDeal } from './deals.repository';
import type { DealHiddenContext, StoredProjectDeal } from './deals.schema';
import { DEMO_DEAL_CURATOR_NAME, DEMO_DEAL_CURATOR_USER_ID } from './deals.seed';

function toPublicDeal(deal: StoredProjectDeal): ProjectDeal {
  return toRawPublicDeal(hydrateDealFlow04(deal));
}

const DEAL_OBSERVATION_WINDOW_DEFAULT = 30;

function nowIso(): string {
  return new Date().toISOString();
}

function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

function addDays(dateIso: string | null, days: number): string {
  const base = dateIso ? new Date(dateIso) : new Date();
  return new Date(base.getTime() + days * 86_400_000).toISOString();
}

function addDaysFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function isLowerBetter(metricName: string): boolean {
  const normalized = metricName.toLowerCase();
  return (
    normalized.includes('время') ||
    normalized.includes('ошиб') ||
    normalized.includes('трудозатрат') ||
    normalized.includes('потер')
  );
}

function computeAchievedTarget(metric: DealEfficiencyMetric): boolean | null {
  if (metric.targetValue === null || metric.measuredAfterValue === null) {
    return null;
  }
  return (metric.direction ? metric.direction === 'decrease' : isLowerBetter(metric.name))
    ? metric.measuredAfterValue <= metric.targetValue
    : metric.measuredAfterValue >= metric.targetValue;
}

function dealNotFoundError(): AppError {
  return new AppError('DEAL_NOT_FOUND', 'Сделка не найдена', 404);
}

function participantError(): AppError {
  return new AppError('DEAL_NOT_PARTICIPANT', 'Вы не являетесь участником этой сделки', 403);
}

function curatorOnlyError(): AppError {
  return new AppError('CURATOR_ONLY', 'Действие доступно только куратору безопасных сделок', 403);
}

function notSafeDealError(): AppError {
  return new AppError(
    'DEAL_NOT_SAFE_DEAL',
    'Действие доступно только для безопасной сделки через платформу',
    400,
  );
}

async function getDealOrThrow(dealId: string): Promise<StoredProjectDeal> {
  const deal = await getDealsRepository().findDealById(dealId);
  if (!deal) {
    throw dealNotFoundError();
  }
  return deal;
}

async function resolveParticipant(
  deal: StoredProjectDeal,
  user: AuthUser,
): Promise<{ role: 'customer' | 'executor' }> {
  if (user.role === 'customer' && deal.customerUserId === user.id) {
    return { role: 'customer' };
  }
  if (user.role === 'executor') {
    const executor = await resolveExecutorContext(user);
    if (deal.contractorOwnerUserId === user.id || deal.contractorId === executor.contractorId) {
      return { role: 'executor' };
    }
  }
  throw participantError();
}

async function requireCurator(user: AuthUser): Promise<Extract<AuthUser, { role: 'curator' }>> {
  if (user.role !== 'curator') {
    throw curatorOnlyError();
  }
  return user;
}

function requireCuratorDeal(
  deal: StoredProjectDeal,
  curator: Extract<AuthUser, { role: 'curator' }>,
): StoredProjectDeal {
  if (deal.curatorUserId !== null && deal.curatorUserId !== curator.id) {
    throw new AppError('CURATOR_NOT_ASSIGNED', 'Сделка закреплена за другим куратором', 403);
  }
  return {
    ...deal,
    curatorUserId: deal.curatorUserId ?? curator.id,
    curatorName: deal.curatorName ?? curator.fullName,
  };
}

function buildTzSnapshotFromSpec(snapshot: CollaborationProposalTzSnapshot) {
  return snapshot;
}

interface DealCreationContext {
  businessProfileId: string;
  customerUserId: string;
  customerDisplayLabel: string;
  projectTitle: string;
  approvedTzSnapshot: CollaborationProposalTzSnapshot;
  recommendedApproach: SolutionApproach;
  hidden: DealHiddenContext;
}

interface SafeDealMetricInput {
  name: string;
  definition: string;
  unit: string;
  direction?: DealEfficiencyMetric['direction'];
  measurementDate?: string;
  baselineValue?: number | null;
  baselineUnknownNote?: string | null;
  baselinePeriodLabel?: string;
  dataSource: string;
  calculationMethod: string;
  targetValue?: number | null;
  responsibleParty: 'customer' | 'executor';
  observationWindowDays: number;
}

function buildDealMetrics(
  approach: SolutionApproach,
  provided: SafeDealMetricInput[] | undefined,
): DealEfficiencyMetric[] {
  const templates = suggestMetricsForSolutionApproach(approach);
  const source: SafeDealMetricInput[] =
    provided && provided.length > 0
      ? provided.map((metric) => ({ ...metric }))
      : templates.map((template) => ({ ...template }));

  let index = 0;
  while (source.length < 2 && index < templates.length) {
    const template = templates[index];
    if (template && !source.some((metric) => metric.name === template.name)) {
      source.push({ ...template });
    }
    index += 1;
  }

  return source.slice(0, 3).map((metric) => {
    const baselineValue = metric.baselineValue ?? null;
    return {
      id: `metric-${randomUUID()}`,
      name: metric.name,
      definition: metric.definition,
      unit: metric.unit,
      baselineValue,
      direction: metric.direction,
      measurementDate: metric.measurementDate,
      baselineUnknownNote:
        baselineValue === null
          ? (metric.baselineUnknownNote ?? 'Требуется стартовый замер до запуска в эксплуатацию')
          : null,
      baselinePeriodLabel: metric.baselinePeriodLabel ?? 'До запуска в эксплуатацию',
      dataSource: metric.dataSource,
      calculationMethod: metric.calculationMethod,
      targetValue: metric.targetValue ?? null,
      responsibleParty: metric.responsibleParty,
      observationWindowDays: metric.observationWindowDays,
      measuredAfterValue: null,
      measuredAfterPeriodLabel: null,
      comparableConditionsNote: null,
      achievedTarget: null,
      submittedByRole: null,
      counterpartyConfirmed: false,
      counterpartyDisputeNote: null,
      curatorComment: null,
      validationStatus: 'awaiting_measurement',
      evidence: [],
    };
  });
}

function buildOfferVersion(input: {
  proposedByRole: 'customer' | 'executor';
  scopeOfWork: string;
  costRub: number;
  paymentTerms: string;
  timelineDays: number;
  startCondition?: string;
  expectedDeliverables: string;
  acceptanceCriteria: string;
  milestones: DealMilestone[];
  observationWindowDays: number;
}): SafeDealOfferVersion {
  return {
    version: 1,
    proposedByRole: input.proposedByRole,
    scopeOfWork: input.scopeOfWork,
    costRub: input.costRub,
    paymentTerms: input.paymentTerms,
    timelineDays: input.timelineDays,
    startCondition:
      input.startCondition?.trim() ||
      'После резервирования оплаты платформой и предоставления доступов.',
    expectedDeliverables: input.expectedDeliverables,
    acceptanceCriteria: input.acceptanceCriteria,
    milestones: input.milestones,
    changeManagementOrder:
      'Изменения объёма оформляются новой версией оффера и требуют подтверждения обеих сторон.',
    cancellationTerms:
      'Отмена до старта работ возвращает зарезервированную оплату заказчику; после старта оплачиваются принятые этапы.',
    refundTerms:
      'При непринятии результата куратор фиксирует причину и принимает решение о доработке или частичном возврате.',
    disputeResolutionOrder:
      'Спор рассматривает куратор платформы: изучает ТЗ, этапы, переписку и доказательства сторон.',
    platformCommissionLabel:
      'Комиссия платформы 5%, часть возвращается заказчику за подтверждённые метрики.',
    observationWindowDays: input.observationWindowDays,
    customerConfirmed: input.proposedByRole === 'customer',
    contractorConfirmed: input.proposedByRole === 'executor',
    curatorReviewed: false,
    createdAt: nowIso(),
  };
}

async function buildDealCreationContext(
  authHeader: string | undefined,
  user: AuthUser,
  input: CreateProjectDealRequest,
): Promise<DealCreationContext> {
  if (user.role === 'customer') {
    const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
    const session = await getMyDiagnosticSession(authHeader, input.sessionId);
    if (session.status !== 'completed' || !session.result) {
      throw new AppError(
        'DIAGNOSTIC_NOT_COMPLETED',
        'Сделка создаётся после завершения диагностики и утверждения ТЗ',
        409,
      );
    }
    const technicalSpec = session.result.technicalSpec;
    if (!technicalSpec) {
      throw new AppError('DIAGNOSTIC_TZ_MISSING', 'Утверждённое ТЗ не найдено', 409);
    }
    const order = await findMarketplaceOrderBySessionId(session.id);
    return {
      businessProfileId: workspace.profile.id,
      customerUserId: user.id,
      customerDisplayLabel: workspace.profile.companyName,
      projectTitle: truncate(session.result.taskCard.confirmedProblem, 120) || technicalSpec.title,
      approvedTzSnapshot: buildTzSnapshotFromSpec({
        title: technicalSpec.title,
        version: technicalSpec.version,
        executiveSummary: technicalSpec.executiveSummary,
        sections: technicalSpec.sections,
      }),
      recommendedApproach: technicalSpec.recommendedApproach,
      hidden: {
        clientIndustry:
          workspace.profile.industry.value ?? session.classification.industry ?? 'Не указана',
        businessProblem: session.result.taskCard.confirmedProblem,
        solutionType:
          order?.solutionType ?? SOLUTION_APPROACH_LABELS[technicalSpec.recommendedApproach],
        usedAi: technicalSpec.isAiNeeded,
        servicesProvided: order?.requiredServices ?? [],
        technologies:
          order?.technologies ??
          Array.from(new Set(workspace.systems.map((system) => system.name).filter(Boolean))),
        additionalImplementationCostRub: 0,
        hideClientName: false,
      },
    };
  }

  if (user.role === 'executor') {
    const executor = await resolveExecutorContext(user);
    if (input.contractorId !== executor.contractorId) {
      throw new AppError(
        'DEAL_CONTRACTOR_MISMATCH',
        'Исполнитель может создавать сделку только от своего профиля',
        403,
      );
    }
    const order = await findMarketplaceOrderBySessionId(input.sessionId);
    if (order) {
      return {
        businessProfileId: order.businessProfileId,
        customerUserId: order.createdByUserId,
        customerDisplayLabel: order.publicCompanyLabel,
        projectTitle: order.title,
        approvedTzSnapshot: order.approvedTzSnapshot,
        recommendedApproach: order.recommendedApproach,
        hidden: {
          clientIndustry: order.industry,
          businessProblem: order.businessProblem,
          solutionType: order.solutionType,
          usedAi: order.isAiNeeded,
          servicesProvided: order.requiredServices,
          technologies: order.technologies,
          additionalImplementationCostRub: 0,
          hideClientName: order.disclosure.hideCompanyName,
        },
      };
    }

    const proposalContext = await findProposalDealContextForExecutor(
      input.sessionId,
      executor.contractorId,
      input.sourceProposalId,
    );
    if (!proposalContext) {
      throw new AppError(
        'DEAL_SESSION_NOT_AVAILABLE',
        'Не найдено опубликованное ТЗ или входящее предложение для этой сессии',
        404,
      );
    }

    return {
      businessProfileId: proposalContext.businessProfileId,
      customerUserId: proposalContext.customerUserId,
      customerDisplayLabel: proposalContext.customerDisplayLabel,
      projectTitle: proposalContext.projectTitle,
      approvedTzSnapshot: proposalContext.approvedTzSnapshot,
      recommendedApproach: proposalContext.recommendedApproach,
      hidden: {
        clientIndustry: proposalContext.industry,
        businessProblem: proposalContext.businessProblem,
        solutionType: SOLUTION_APPROACH_LABELS[proposalContext.recommendedApproach],
        usedAi: false,
        servicesProvided: [],
        technologies: [],
        additionalImplementationCostRub: 0,
        hideClientName: false,
      },
    };
  }

  throw new AppError('FORBIDDEN_ROLE', 'Сделку может создать заказчик или исполнитель', 403);
}

async function resolveContractorReference(contractorId: string): Promise<{
  name: string;
  ownerUserId: string | null;
}> {
  const fullProfile = await findContractorFullProfileById(contractorId);
  if (fullProfile) {
    return { name: fullProfile.displayName, ownerUserId: fullProfile.ownerUserId ?? null };
  }
  const summary = await findContractorSummaryById(contractorId);
  return {
    name: summary?.name ?? contractorId,
    ownerUserId: getContractorOwnerUserId(contractorId),
  };
}

function dealObligationUnitKey(deal: StoredProjectDeal): string {
  return deal.obligationUnitId ?? deal.sourceCommercialProposalId ?? deal.id;
}

function isCancelledDeal(deal: StoredProjectDeal): boolean {
  return deal.externalStatus === 'cancelled' || deal.safeDealStatus === 'cancelled';
}

function isSameCustomerDeal(
  deal: StoredProjectDeal,
  input: {
    customerUserId: string;
    businessProfileId: string;
    customerOrganizationId: string | null;
  },
): boolean {
  return (
    (input.customerOrganizationId !== null &&
      deal.customerOrganizationId === input.customerOrganizationId) ||
    deal.businessProfileId === input.businessProfileId ||
    deal.customerUserId === input.customerUserId
  );
}

function isSameContractorDeal(
  deal: StoredProjectDeal,
  input: { contractorId: string; contractorOrganizationId: string | null },
): boolean {
  return (
    (input.contractorOrganizationId !== null &&
      deal.contractorOrganizationId === input.contractorOrganizationId) ||
    deal.contractorId === input.contractorId
  );
}

export async function listProjectDeals(
  user: AuthUser,
  query: { sessionId?: string },
): Promise<ListProjectDealsResponse> {
  const deals = await getDealsRepository().listDeals();
  let visible: StoredProjectDeal[];

  if (user.role === 'customer') {
    visible = deals.filter((deal) => deal.customerUserId === user.id);
  } else if (user.role === 'executor') {
    const executor = await resolveExecutorContext(user);
    visible = deals.filter(
      (deal) =>
        deal.contractorOwnerUserId === user.id || deal.contractorId === executor.contractorId,
    );
  } else if (user.role === 'curator') {
    visible = deals.filter((deal) => deal.curatorUserId === user.id || deal.curatorUserId === null);
  } else {
    throw new AppError('FORBIDDEN_ROLE', 'Недостаточно прав для просмотра сделок', 403);
  }

  if (query.sessionId) {
    visible = visible.filter((deal) => deal.sessionId === query.sessionId);
  }

  recordDomainEvent('deals', 'list_deals', 'ok');
  return {
    deals: visible
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map(toPublicDeal),
  };
}

export async function listCooperationHistory(
  user: AuthUser,
): Promise<ListCooperationHistoryResponse> {
  const deals = await getDealsRepository().listDeals();
  let visible: StoredProjectDeal[];

  if (user.role === 'customer') {
    visible = deals.filter((deal) => deal.customerUserId === user.id);
  } else if (user.role === 'executor') {
    const executor = await resolveExecutorContext(user);
    visible = deals.filter(
      (deal) =>
        deal.contractorOwnerUserId === user.id || deal.contractorId === executor.contractorId,
    );
  } else {
    throw new AppError(
      'FORBIDDEN_ROLE',
      'История сотрудничества доступна заказчику или исполнителю',
      403,
    );
  }

  const sorted = [...visible].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const primaryDeals = sorted.filter((deal) => !deal.isRepeatCollaboration);
  const repeatDeals = sorted.filter((deal) => Boolean(deal.isRepeatCollaboration));

  const familiarContractorMap = new Map<
    string,
    {
      contractorId: string;
      contractorName: string;
      contractorOrganizationId: string | null;
      totalDealsCount: number;
      completedDealsCount: number;
      repeatDealsCount: number;
      lastProjectSessionId: string;
      lastProjectTitle: string;
      lastDealId: string;
      lastInteractionAt: string;
    }
  >();

  for (const deal of user.role === 'customer' ? sorted : []) {
    const existing = familiarContractorMap.get(deal.contractorId);
    const completed = deal.acceptedAt !== null || deal.externalStatus === 'completed_externally';
    if (!existing) {
      familiarContractorMap.set(deal.contractorId, {
        contractorId: deal.contractorId,
        contractorName: deal.contractorName,
        contractorOrganizationId: deal.contractorOrganizationId ?? null,
        totalDealsCount: 1,
        completedDealsCount: completed ? 1 : 0,
        repeatDealsCount: deal.isRepeatCollaboration ? 1 : 0,
        lastProjectSessionId: deal.sessionId,
        lastProjectTitle: deal.projectTitle,
        lastDealId: deal.id,
        lastInteractionAt: deal.updatedAt,
      });
      continue;
    }

    existing.totalDealsCount += 1;
    if (completed) existing.completedDealsCount += 1;
    if (deal.isRepeatCollaboration) existing.repeatDealsCount += 1;
    existing.contractorOrganizationId ??= deal.contractorOrganizationId ?? null;
    if (deal.updatedAt > existing.lastInteractionAt) {
      existing.lastInteractionAt = deal.updatedAt;
      existing.lastProjectSessionId = deal.sessionId;
      existing.lastProjectTitle = deal.projectTitle;
      existing.lastDealId = deal.id;
    }
  }

  recordDomainEvent('deals', 'list_cooperation_history', 'ok');
  return {
    primaryDeals: primaryDeals.map(toPublicDeal),
    repeatDeals: repeatDeals.map(toPublicDeal),
    familiarContractors: [...familiarContractorMap.values()].sort((left, right) =>
      right.lastInteractionAt.localeCompare(left.lastInteractionAt),
    ),
  };
}

export async function createProjectDeal(
  authHeader: string | undefined,
  user: AuthUser,
  input: CreateProjectDealRequest,
): Promise<ProjectDeal> {
  const context = await buildDealCreationContext(authHeader, user, input);
  const contractor = await resolveContractorReference(input.contractorId);
  const contractorProfile = await findContractorFullProfileById(input.contractorId);
  const customerSnapshot = await getCustomerWorkspaceSnapshotByUserId(context.customerUserId);
  const [customerIdentity, contractorIdentity, tzInfo] = await Promise.all([
    resolveCounterpartyIdentityForCustomer({
      userId: context.customerUserId,
      businessProfileId: context.businessProfileId,
      organizationId: customerSnapshot?.profile.organizationId ?? null,
      inn: customerSnapshot?.profile.inn ?? null,
    }),
    resolveCounterpartyIdentityForContractor({
      contractorId: input.contractorId,
      ownerUserId: contractor.ownerUserId,
      organizationId: contractorProfile?.organizationId ?? null,
      inn: contractorProfile?.legalProfile.inn ?? null,
    }),
    findDiagnosticSessionTzInfo(input.sessionId),
  ]);
  await assertNoCounterpartySelfDealing({
    customer: {
      userId: context.customerUserId,
      businessProfileId: context.businessProfileId,
      organizationId: customerIdentity.organizationId ?? null,
      inn: customerSnapshot?.profile.inn ?? null,
    },
    contractor: {
      contractorId: input.contractorId,
      ownerUserId: contractor.ownerUserId,
      organizationId: contractorIdentity.organizationId ?? null,
      inn: contractorProfile?.legalProfile.inn ?? null,
    },
  });

  const customerOrganizationId = customerIdentity.organizationId ?? null;
  const contractorOrganizationId = contractorIdentity.organizationId ?? null;
  const sourceProjectId = input.sourceProjectId ?? tzInfo?.sourceProjectId ?? null;
  const obligationUnitId = input.obligationUnitId ?? input.sourceCommercialProposalId ?? null;

  const now = nowIso();
  const creatorRole = user.role === 'customer' ? 'customer' : 'executor';
  const format: DealFormat = input.format;
  const observationWindowDays = input.observationWindowDays ?? DEAL_OBSERVATION_WINDOW_DEFAULT;

  const milestones: DealMilestone[] = (input.milestones ?? []).map((milestone, index) => ({
    id: `milestone-${index + 1}-${randomUUID()}`,
    title: milestone.title,
    deliverable: milestone.deliverable,
    dueDays: milestone.dueDays,
    amountRub: milestone.amountRub,
    status: 'pending',
  }));

  const dealId = `deal-${randomUUID()}`;
  const resolvedObligationUnitId = obligationUnitId ?? dealId;
  const priorDeals = (await getDealsRepository().listDeals()).filter(
    (deal) =>
      deal.id !== dealId &&
      !isCancelledDeal(deal) &&
      dealObligationUnitKey(deal) !== resolvedObligationUnitId &&
      isSameCustomerDeal(deal, {
        customerUserId: context.customerUserId,
        businessProfileId: context.businessProfileId,
        customerOrganizationId,
      }) &&
      isSameContractorDeal(deal, {
        contractorId: input.contractorId,
        contractorOrganizationId,
      }),
  );
  const latestPriorDeal =
    [...priorDeals].sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null;
  const baseDeal: StoredProjectDeal = {
    id: dealId,
    sessionId: input.sessionId,
    businessProfileId: context.businessProfileId,
    customerUserId: context.customerUserId,
    customerOrganizationId,
    customerDisplayLabel: context.customerDisplayLabel,
    contractorId: input.contractorId,
    contractorOwnerUserId: contractor.ownerUserId,
    contractorOrganizationId,
    contractorName: contractor.name,
    sourceProjectId,
    isRepeatCollaboration: priorDeals.length > 0,
    repeatCollaborationIndex: priorDeals.length + 1,
    previousDealId: latestPriorDeal?.id ?? null,
    sourceOrderId: input.sourceOrderId ?? null,
    sourceProposalId: input.sourceProposalId ?? null,
    sourceBidId: input.sourceBidId ?? null,
    sourceCommercialProposalId: input.sourceCommercialProposalId ?? null,
    sourceCommercialProposalVersion: input.sourceCommercialProposalVersion ?? null,
    obligationUnitId: resolvedObligationUnitId,
    threadId: input.threadId ?? null,
    projectTitle: context.projectTitle,
    recommendedApproach: context.recommendedApproach,
    agreedTzSnapshot: context.approvedTzSnapshot,
    format,
    externalStatus: null,
    safeDealStatus: null,
    agreedCostRub: input.agreedCostRub,
    agreedTimelineDays: input.agreedTimelineDays,
    expectedResultSummary: input.expectedResultSummary,
    agreedStartConditions: input.agreedStartConditions,
    additionalExpensesSummary: input.additionalExpensesSummary ?? null,
    customerObligationsSummary: input.customerObligationsSummary ?? null,
    customerConfirmedAgreement: creatorRole === 'customer',
    contractorConfirmedAgreement: creatorRole === 'executor',
    curatorUserId: null,
    curatorName: null,
    paymentReservedAt: null,
    workStartedAt: null,
    initialDeadlineAt: null,
    currentDeadlineAt: null,
    deliveredAt: null,
    deliverySummaryNote: null,
    acceptedAt: null,
    contractorPaidOutAt: null,
    launchedInProductionAt: null,
    scheduledEfficiencyEvaluationAt: null,
    offerVersions: [],
    deadlineHistory: [],
    disputes: [],
    metrics: [],
    financialEvaluation: null,
    customerCommissionRebateEligible: false,
    customerCommissionRebateNote: null,
    portfolioCaseId: null,
    acceptancePeriodDays: input.acceptancePeriodDays ?? 5,
    createdAt: now,
    updatedAt: now,
    hidden: context.hidden,
  };

  if (format === 'external') {
    baseDeal.externalStatus = 'pending_confirmation';
    recordDomainEvent('deals', 'create_deal', 'external');
    return toPublicDeal(await getDealsRepository().saveDeal(baseDeal));
  }

  baseDeal.safeDealStatus = 'negotiating_terms';
  baseDeal.curatorUserId = DEMO_DEAL_CURATOR_USER_ID;
  baseDeal.curatorName = DEMO_DEAL_CURATOR_NAME;
  baseDeal.metrics = buildDealMetrics(context.recommendedApproach, input.metrics);
  baseDeal.offerVersions = [
    buildOfferVersion({
      proposedByRole: creatorRole,
      scopeOfWork: input.scopeOfWork ?? input.expectedResultSummary,
      costRub: input.agreedCostRub,
      paymentTerms:
        input.paymentTerms ??
        'Оплата резервируется платформой и выплачивается после приёмки работ по ТЗ.',
      timelineDays: input.agreedTimelineDays,
      startCondition: input.startCondition,
      expectedDeliverables: input.expectedResultSummary,
      acceptanceCriteria:
        input.acceptanceCriteria ??
        'Результат соответствует утверждённому ТЗ и согласованным метрикам.',
      milestones,
      observationWindowDays,
    }),
  ];

  const hydratedBase = hydrateDealFlow04(baseDeal);
  if (input.milestones && input.milestones.length > 0 && hydratedBase.stages) {
    hydratedBase.stages = hydratedBase.stages.map((stage, index) => {
      const milestone = input.milestones?.[index];
      const customCriteria = milestone?.acceptanceCriteria;
      return {
        ...stage,
        usageInstructionsRequired:
          milestone?.usageInstructionsRequired ??
          Boolean(
            stage.usageInstructionsRequired || customCriteria?.some(mentionsUsageInstructions),
          ),
        acceptanceCriteria: customCriteria?.length
          ? customCriteria.map((title, critIndex) => ({
              id: `${stage.id}-crit-${critIndex + 1}`,
              title,
              description: null,
              required: true,
            }))
          : stage.acceptanceCriteria,
      };
    });
  }

  recordDomainEvent('deals', 'create_deal', 'safe_deal');
  return toPublicDeal(await getDealsRepository().saveDeal(hydratedBase));
}

export async function confirmDealTerms(
  user: AuthUser,
  dealId: string,
  input: ConfirmDealTermsRequest,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  const participant = await resolveParticipant(deal, user);

  if (input.action === 'cancel') {
    const cancelled: StoredProjectDeal = {
      ...deal,
      externalStatus: deal.format === 'external' ? 'cancelled' : deal.externalStatus,
      safeDealStatus: deal.format === 'safe_deal' ? 'cancelled' : deal.safeDealStatus,
      updatedAt: nowIso(),
    };
    recordDomainEvent('deals', 'confirm_terms', 'cancelled');
    return toPublicDeal(await getDealsRepository().saveDeal(cancelled));
  }

  const customerConfirmedAgreement =
    participant.role === 'customer' ? true : deal.customerConfirmedAgreement;
  const contractorConfirmedAgreement =
    participant.role === 'executor' ? true : deal.contractorConfirmedAgreement;
  const bothConfirmed = customerConfirmedAgreement && contractorConfirmedAgreement;

  const offerVersions = deal.offerVersions.map((offer, index) =>
    index === deal.offerVersions.length - 1
      ? {
          ...offer,
          customerConfirmed: participant.role === 'customer' ? true : offer.customerConfirmed,
          contractorConfirmed: participant.role === 'executor' ? true : offer.contractorConfirmed,
        }
      : offer,
  );

  let externalStatus = deal.externalStatus;
  let safeDealStatus = deal.safeDealStatus;

  if (bothConfirmed) {
    if (deal.format === 'external') {
      externalStatus = 'agreed';
    } else if (safeDealStatus === 'negotiating_terms' || safeDealStatus === 'terms_agreed') {
      safeDealStatus = 'awaiting_payment_reservation';
    }
  }

  const updated: StoredProjectDeal = {
    ...deal,
    customerConfirmedAgreement,
    contractorConfirmedAgreement,
    offerVersions,
    externalStatus,
    safeDealStatus,
    updatedAt: nowIso(),
  };

  recordDomainEvent('deals', 'confirm_terms', bothConfirmed ? 'both' : participant.role);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

export async function proposeSafeDealOfferRevision(
  user: AuthUser,
  dealId: string,
  input: ProposeSafeDealOfferRevisionRequest,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  await resolveParticipant(deal, user);
  if (deal.format !== 'safe_deal') {
    throw notSafeDealError();
  }

  const participantRole = user.role === 'customer' ? 'customer' : 'executor';
  const latestVersion = deal.offerVersions.reduce((max, offer) => Math.max(max, offer.version), 0);
  const newOffer: SafeDealOfferVersion = {
    version: latestVersion + 1,
    proposedByRole: participantRole,
    scopeOfWork: input.scopeOfWork,
    costRub: input.costRub,
    paymentTerms: input.paymentTerms,
    timelineDays: input.timelineDays,
    startCondition: 'После резервирования оплаты платформой и предоставления доступов.',
    expectedDeliverables: deal.expectedResultSummary,
    acceptanceCriteria: input.acceptanceCriteria,
    milestones: deal.offerVersions.at(-1)?.milestones ?? [],
    changeManagementOrder:
      'Изменения объёма оформляются новой версией оффера и требуют подтверждения обеих сторон.',
    cancellationTerms:
      'Отмена до старта работ возвращает зарезервированную оплату заказчику; после старта оплачиваются принятые этапы.',
    refundTerms:
      'При непринятии результата куратор фиксирует причину и принимает решение о доработке или частичном возврате.',
    disputeResolutionOrder:
      'Спор рассматривает куратор платформы: изучает ТЗ, этапы, переписку и доказательства сторон.',
    platformCommissionLabel:
      'Комиссия платформы 5%, часть возвращается заказчику за подтверждённые метрики.',
    observationWindowDays: input.observationWindowDays,
    customerConfirmed: participantRole === 'customer',
    contractorConfirmed: participantRole === 'executor',
    curatorReviewed: false,
    createdAt: nowIso(),
  };

  const updated: StoredProjectDeal = {
    ...deal,
    agreedCostRub: input.costRub,
    agreedTimelineDays: input.timelineDays,
    safeDealStatus: 'negotiating_terms',
    customerConfirmedAgreement: participantRole === 'customer',
    contractorConfirmedAgreement: participantRole === 'executor',
    offerVersions: [...deal.offerVersions, newOffer],
    updatedAt: nowIso(),
  };

  recordDomainEvent('deals', 'propose_offer_revision', `v${newOffer.version}`);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

export async function reserveSafeDealPayment(
  user: AuthUser,
  dealId: string,
  _input: ReserveSafeDealPaymentRequest,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  await resolveParticipant(deal, user);
  if (user.role !== 'customer' || deal.customerUserId !== user.id) {
    throw new AppError('CUSTOMER_ONLY', 'Резервирование оплаты выполняет только заказчик', 403);
  }
  if (deal.format !== 'safe_deal') {
    throw notSafeDealError();
  }
  if (!deal.customerConfirmedAgreement || !deal.contractorConfirmedAgreement) {
    throw new AppError(
      'DEAL_TERMS_NOT_CONFIRMED',
      'Оплата резервируется после подтверждения условий обеими сторонами',
      409,
    );
  }

  const now = nowIso();
  const deadline = addDaysFromNow(deal.agreedTimelineDays);
  const hydratedBefore = hydrateDealFlow04(deal);
  const currentStages = hydratedBefore.stages ?? [];
  const nextUnfundedIndex = currentStages.findIndex(
    (stage) =>
      stage.fundingStatus === 'unfunded' &&
      stage.status !== 'accepted' &&
      stage.status !== 'partially_accepted' &&
      stage.status !== 'cancelled',
  );
  const resolvedIndex =
    nextUnfundedIndex >= 0
      ? nextUnfundedIndex
      : currentStages.findIndex(
          (stage) =>
            stage.status !== 'accepted' &&
            stage.status !== 'partially_accepted' &&
            stage.status !== 'cancelled' &&
            stage.fundingStatus !== 'paid_out' &&
            stage.fundingStatus !== 'payout_processing' &&
            stage.fundingStatus !== 'refunded',
        );
  const stages = currentStages.map((stage, index) => {
    if (index !== resolvedIndex) return stage;
    const stageDeadline = addDays(now, stage.dueDays);
    return {
      ...stage,
      status: 'in_progress' as const,
      fundingStatus: 'reserved' as const,
      startedAt: stage.startedAt ?? now,
      initialDeadlineAt: stage.initialDeadlineAt ?? stageDeadline,
      currentDeadlineAt: stage.currentDeadlineAt ?? stageDeadline,
    };
  });
  const targetStage = resolvedIndex >= 0 ? stages[resolvedIndex] : undefined;
  const reserveOp = targetStage
    ? {
        id: `finop-${randomUUID()}`,
        type: 'reserve' as const,
        status: 'completed' as const,
        stageId: targetStage.id,
        amountRub: targetStage.amountRub,
        commissionNote: 'Демонстрационное резервирование средств этапа безопасной сделки.',
        isDemoOperation: true,
        initiatedByRole: 'customer' as const,
        partnerReference:
          _input.paymentReferenceHint?.trim() || `escrow-stage-${targetStage.order}`,
        failureReason: null,
        createdAt: now,
        partnerConfirmedAt: now,
      }
    : null;
  const updated: StoredProjectDeal = hydrateDealFlow04({
    ...hydratedBefore,
    paymentReservedAt: deal.paymentReservedAt ?? now,
    workStartedAt: deal.workStartedAt ?? now,
    initialDeadlineAt: deal.initialDeadlineAt ?? deadline,
    currentDeadlineAt: deal.currentDeadlineAt ?? deadline,
    safeDealStatus: 'in_progress',
    stages,
    financialOperations: reserveOp
      ? [...(hydratedBefore.financialOperations ?? []), reserveOp]
      : hydratedBefore.financialOperations,
    updatedAt: now,
  });

  recordDomainEvent('deals', 'reserve_payment', 'ok');
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

export async function requestDealDeadlineChange(
  user: AuthUser,
  dealId: string,
  input: RequestDeadlineChangeRequest,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  if (user.role === 'curator') {
    if (deal.curatorUserId !== null && deal.curatorUserId !== user.id) {
      throw new AppError('CURATOR_NOT_ASSIGNED', 'Сделка закреплена за другим куратором', 403);
    }
  } else {
    await resolveParticipant(deal, user);
  }
  if (deal.format !== 'safe_deal') {
    throw notSafeDealError();
  }

  const requestedByRole: DeadlineChangeRecord['requestedByRole'] =
    user.role === 'curator' ? 'curator' : user.role === 'customer' ? 'customer' : 'executor';
  const previousDeadlineAt = deal.currentDeadlineAt ?? nowIso();
  const newDeadlineAt = addDays(previousDeadlineAt, input.addDays);

  const record: DeadlineChangeRecord = {
    id: `deadline-${randomUUID()}`,
    previousDeadlineAt,
    newDeadlineAt,
    reason: input.reason,
    ...(input.delayReasonCode ? { delayReasonCode: input.delayReasonCode } : {}),
    ...(input.stageId !== undefined ? { stageId: input.stageId } : {}),
    faultParty: input.faultParty,
    requestedByRole,
    customerConfirmed: requestedByRole === 'customer' || requestedByRole === 'curator',
    contractorConfirmed: requestedByRole === 'executor' || requestedByRole === 'curator',
    curatorNote: null,
    createdAt: nowIso(),
  };

  const hydrated = hydrateDealFlow04(deal);
  const updatedStages = (hydrated.stages ?? []).map((stage) => {
    const matches = input.stageId
      ? stage.id === input.stageId
      : stage.status === 'in_progress' || stage.status === 'in_rework';
    if (!matches) return stage;
    return {
      ...stage,
      currentDeadlineAt: addDays(stage.currentDeadlineAt ?? previousDeadlineAt, input.addDays),
      delayReason: input.delayReasonCode ?? stage.delayReason,
      delayFaultParty: input.faultParty,
    };
  });

  const updated: StoredProjectDeal = {
    ...hydrated,
    stages: updatedStages,
    currentDeadlineAt: newDeadlineAt,
    deadlineHistory: [...deal.deadlineHistory, record],
    updatedAt: nowIso(),
  };

  recordDomainEvent('deals', 'deadline_change', input.faultParty);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

export async function deliverDealWork(
  user: AuthUser,
  dealId: string,
  input: DeliverDealWorkRequest,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  const participant = await resolveParticipant(deal, user);
  if (participant.role !== 'executor') {
    throw new AppError('EXECUTOR_ONLY', 'Передачу результата выполняет исполнитель', 403);
  }

  const now = nowIso();
  const hydrated = deal.format === 'safe_deal' ? hydrateDealFlow04(deal) : deal;
  const acceptanceDueAt = addDays(now, hydrated.acceptancePeriodDays ?? 5);
  let deliveredOne = false;
  const stages =
    deal.format === 'safe_deal'
      ? (hydrated.stages ?? []).map((stage) => {
          if (!deliveredOne && (stage.status === 'in_progress' || stage.status === 'in_rework')) {
            deliveredOne = true;
            const nextVersion = stage.currentSubmissionVersion + 1;
            return {
              ...stage,
              status: 'under_acceptance' as const,
              currentSubmissionVersion: nextVersion,
              acceptanceDueAt,
              submissions: [
                ...stage.submissions,
                {
                  version: nextVersion,
                  submittedAt: now,
                  description: input.deliverySummaryNote,
                  fulfilledCriteriaIds: stage.acceptanceCriteria.map((c) => c.id),
                  artifacts: [],
                  usageInstructions: null,
                  acceptanceDueAt,
                },
              ],
            };
          }
          return stage;
        })
      : hydrated.stages;

  const updated: StoredProjectDeal = {
    ...hydrated,
    stages,
    deliveredAt: now,
    deliverySummaryNote: input.deliverySummaryNote,
    externalStatus: deal.format === 'external' ? 'completed_externally' : deal.externalStatus,
    safeDealStatus: deal.format === 'safe_deal' ? 'under_acceptance' : deal.safeDealStatus,
    updatedAt: now,
  };

  recordDomainEvent('deals', 'deliver_work', deal.format);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

function completedOnTime(deal: StoredProjectDeal): boolean {
  if (!deal.deliveredAt || !deal.currentDeadlineAt) {
    return true;
  }
  return new Date(deal.deliveredAt).getTime() <= new Date(deal.currentDeadlineAt).getTime();
}

function actualDurationDays(deal: StoredProjectDeal): number {
  const start = deal.workStartedAt ? new Date(deal.workStartedAt).getTime() : Date.now();
  const end = deal.deliveredAt ? new Date(deal.deliveredAt).getTime() : Date.now();
  return Math.max(1, Math.ceil((end - start) / 86_400_000));
}

function contractorDelayFaultParty(
  party: DelayFaultParty | undefined,
): 'executor' | 'customer' | 'mutual' | 'external_or_force_majeure' | 'unknown' | undefined {
  if (!party) return undefined;
  if (party === 'contractor') return 'executor';
  if (party === 'force_majeure') return 'external_or_force_majeure';
  return party;
}

function latestDeadlineFaultParty(deal: StoredProjectDeal): DelayFaultParty | undefined {
  return [...deal.deadlineHistory].reverse().find((change) => Boolean(change.faultParty))
    ?.faultParty;
}

function dealObligationUnitId(deal: StoredProjectDeal): string {
  return deal.obligationUnitId ?? deal.sourceCommercialProposalId ?? deal.id;
}

function buildSafeDealAcceptedInput(
  deal: StoredProjectDeal,
): Parameters<typeof recordSafeDealAcceptedOnContractor>[0] {
  const contractorFaultDelayCount = deal.deadlineHistory.filter(
    (change) => change.faultParty === 'contractor',
  ).length;
  const onTime = completedOnTime(deal);
  return {
    contractorId: deal.contractorId,
    safeDealId: deal.id,
    obligationUnitId: dealObligationUnitId(deal),
    counterpartyKey: deal.customerOrganizationId
      ? `org:${deal.customerOrganizationId}`
      : `profile:${deal.businessProfileId}`,
    isRepeatCollaboration: Boolean(deal.isRepeatCollaboration),
    sourceProjectId: deal.sourceProjectId ?? null,
    eventKey: `safe-deal-accepted:${deal.id}`,
    projectTitle: deal.projectTitle,
    clientName: deal.hidden.hideClientName ? null : deal.customerDisplayLabel,
    clientIndustry: deal.hidden.clientIndustry,
    businessProblem: deal.hidden.businessProblem,
    solutionType: deal.hidden.solutionType,
    approach: deal.recommendedApproach,
    usedAi: deal.hidden.usedAi,
    solutionDescription: deal.expectedResultSummary,
    servicesProvided: deal.hidden.servicesProvided,
    technologies: deal.hidden.technologies,
    actualCostRub: deal.agreedCostRub,
    actualDurationDays: actualDurationDays(deal),
    completedOnTime: onTime,
    delayFaultParty: onTime ? undefined : contractorDelayFaultParty(latestDeadlineFaultParty(deal)),
    contractorFaultDelayCount,
    hideClientName: deal.hidden.hideClientName,
    metricsEvaluationApplicable: deal.metrics.length > 0,
    metricsEvaluationDue:
      deal.scheduledEfficiencyEvaluationAt !== null &&
      new Date(deal.scheduledEfficiencyEvaluationAt).getTime() <= Date.now(),
  };
}

export async function reviewDealDelivery(
  user: AuthUser,
  dealId: string,
  input: CustomerReviewDeliveryRequest,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  if (user.role !== 'customer' || deal.customerUserId !== user.id) {
    throw new AppError('CUSTOMER_ONLY', 'Приёмку выполняет только заказчик', 403);
  }

  if (input.decision === 'accept') {
    if (deal.format === 'external') {
      const updated: StoredProjectDeal = {
        ...deal,
        externalStatus: 'completed_externally',
        updatedAt: nowIso(),
      };
      recordDomainEvent('deals', 'review_delivery', 'external_completed');
      return toPublicDeal(await getDealsRepository().saveDeal(updated));
    }

    const now = nowIso();
    const observationWindowDays =
      deal.offerVersions.at(-1)?.observationWindowDays ?? DEAL_OBSERVATION_WINDOW_DEFAULT;
    const scheduledEvaluation = input.launchedInProduction
      ? addDays(now, observationWindowDays)
      : null;

    const accepted = await recordSafeDealAcceptedOnContractor(buildSafeDealAcceptedInput(deal));
    const hydrated = hydrateDealFlow04(deal);
    const stages = (hydrated.stages ?? []).map((stage) =>
      stage.status === 'cancelled'
        ? stage
        : {
            ...stage,
            status: 'accepted' as const,
            fundingStatus: 'paid_out' as const,
            actualCompletedAt: stage.actualCompletedAt ?? now,
            acceptanceDueAt: null,
          },
    );
    const payoutOp = {
      id: `finop-${randomUUID()}`,
      type: 'full_payout' as const,
      status: 'completed' as const,
      stageId: stages.at(-1)?.id ?? null,
      amountRub: deal.agreedCostRub,
      commissionNote: 'Демонстрационное перечисление средств после приёмки сделки.',
      isDemoOperation: true,
      initiatedByRole: 'customer' as const,
      partnerReference: `payout-demo-${deal.id.slice(-6)}`,
      failureReason: null,
      createdAt: now,
      partnerConfirmedAt: now,
    };

    const updated: StoredProjectDeal = {
      ...hydrated,
      stages,
      financialOperations: [...(hydrated.financialOperations ?? []), payoutOp],
      safeDealStatus: 'awaiting_efficiency_evaluation',
      dealOutcome: 'completed',
      acceptedAt: now,
      contractorPaidOutAt: now,
      launchedInProductionAt: input.launchedInProduction ? now : null,
      scheduledEfficiencyEvaluationAt: scheduledEvaluation,
      portfolioCaseId: accepted.caseId,
      updatedAt: now,
    };
    recordDomainEvent('deals', 'review_delivery', 'safe_deal_accepted');
    return toPublicDeal(await getDealsRepository().saveDeal(updated));
  }

  if (deal.format !== 'safe_deal') {
    throw notSafeDealError();
  }

  if (input.decision === 'return_for_rework') {
    const updated: StoredProjectDeal = {
      ...deal,
      safeDealStatus: 'returned_for_rework',
      updatedAt: nowIso(),
    };
    recordDomainEvent('deals', 'review_delivery', 'returned_for_rework');
    return toPublicDeal(await getDealsRepository().saveDeal(updated));
  }

  const now = nowIso();
  const dispute = {
    id: `dispute-${randomUUID()}`,
    openedByRole: 'customer' as const,
    reason: input.comment ?? 'Заказчик открыл спор при приёмке результата',
    evidenceSummary: input.comment ?? 'Заказчик приложил замечания при приёмке результата',
    status: 'open' as const,
    faultParty: null,
    curatorDecision: null,
    resolvedByCuratorName: null,
    openedAt: now,
    resolvedAt: null,
  };
  const updated: StoredProjectDeal = {
    ...deal,
    safeDealStatus: 'disputed',
    disputes: [...deal.disputes, dispute],
    updatedAt: now,
  };
  // Open disputes are neutral: the contractor is never penalized automatically.
  await recordSafeDealPenaltyOnContractor({
    contractorId: deal.contractorId,
    safeDealId: deal.id,
    obligationUnitId: dealObligationUnitId(deal),
    eventKey: `dispute-open:${deal.id}:${dispute.id}`,
    hasOpenDispute: true,
  });
  recordDomainEvent('deals', 'review_delivery', 'dispute_opened');
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

function buildEvidenceFromMeasurement(
  measurement: SubmitEfficiencyMetricsRequest['measurements'][number],
  user: AuthUser,
): MetricEvidenceItem | null {
  if (!measurement.evidenceKind || !measurement.evidenceTitle || !measurement.evidenceSummary) {
    return null;
  }
  return {
    id: `evidence-${randomUUID()}`,
    kind: measurement.evidenceKind,
    title: measurement.evidenceTitle,
    referenceOrSummary: measurement.evidenceSummary,
    materialId: measurement.materialId,
    submittedByRole: user.role === 'executor' ? 'executor' : 'customer',
    submittedAt: nowIso(),
  };
}

export async function submitEfficiencyMetrics(
  user: AuthUser,
  dealId: string,
  input: SubmitEfficiencyMetricsRequest,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  await resolveParticipant(deal, user);
  if (deal.format !== 'safe_deal') {
    throw notSafeDealError();
  }

  const submittedByRole = user.role === 'executor' ? 'executor' : 'customer';
  const measurementsById = new Map(
    input.measurements.map((measurement) => [measurement.metricId, measurement]),
  );

  for (const measurement of input.measurements) {
    if (
      measurement.materialId &&
      !deal.materials?.some(
        (item) => item.id === measurement.materialId && item.purpose === 'measurement',
      )
    ) {
      throw new AppError('ATTACHMENT_NOT_FOUND', 'Файл замера не найден', 404);
    }
  }
  const metrics = deal.metrics.map((metric) => {
    const measurement = measurementsById.get(metric.id);
    if (!measurement) {
      return metric;
    }
    const evidence = buildEvidenceFromMeasurement(measurement, user);
    const nextMetric: DealEfficiencyMetric = {
      ...metric,
      measuredAfterValue: measurement.measuredAfterValue,
      measuredAfterPeriodLabel: measurement.measuredAfterPeriodLabel,
      comparableConditionsNote: measurement.comparableConditionsNote ?? null,
      submittedByRole,
      validationStatus: 'declared',
      evidence: evidence ? [...metric.evidence, evidence] : metric.evidence,
    };
    return {
      ...nextMetric,
      achievedTarget: computeAchievedTarget(nextMetric),
    };
  });

  for (const metricId of measurementsById.keys()) {
    if (!deal.metrics.some((metric) => metric.id === metricId)) {
      throw new AppError('METRIC_NOT_FOUND', `Метрика ${metricId} не относится к этой сделке`, 404);
    }
  }

  const financialEvaluation = computeFactualFinancialEvaluation({
    actualDevelopmentCostRub:
      input.actualCostRub ?? deal.implementationAssessment?.actualCostRub ?? deal.agreedCostRub,
    additionalImplementationCostRub: deal.hidden.additionalImplementationCostRub,
    monthlyOperatingCostRub:
      input.monthlyOperatingCostRub ?? deal.financialEvaluation?.monthlyOperatingCostRub ?? null,
    confirmedMonthlyMonetaryBenefitRub:
      input.confirmedMonthlyMonetaryBenefitRub ??
      deal.financialEvaluation?.confirmedMonthlyMonetaryBenefitRub ??
      null,
  });

  const updated: StoredProjectDeal = {
    ...deal,
    ...(input.actualCostRub !== undefined || input.effectSummary !== undefined
      ? {
          implementationAssessment: {
            actualCostRub:
              input.actualCostRub ??
              deal.implementationAssessment?.actualCostRub ??
              deal.agreedCostRub,
            effectSummary:
              input.effectSummary ?? deal.implementationAssessment?.effectSummary ?? '',
          },
        }
      : {}),
    metrics,
    financialEvaluation,
    safeDealStatus: 'metrics_submitted',
    updatedAt: nowIso(),
  };

  recordDomainEvent('deals', 'submit_metrics', 'ok');
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

export async function confirmEfficiencyMetrics(
  user: AuthUser,
  dealId: string,
  input: CounterpartyConfirmMetricsRequest,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  const participant = await resolveParticipant(deal, user);
  if (deal.format !== 'safe_deal') {
    throw notSafeDealError();
  }

  const submittedByRole =
    deal.metrics.find((metric) => metric.submittedByRole !== null)?.submittedByRole ?? null;
  if (submittedByRole === null) {
    throw new AppError(
      'METRICS_NOT_SUBMITTED',
      'Сначала одна из сторон должна внести замеры эффективности',
      409,
    );
  }
  if (submittedByRole === participant.role) {
    throw new AppError('NOT_COUNTERPARTY', 'Метрики подтверждает вторая сторона сделки', 403);
  }

  const confirmed = input.decision === 'confirm';
  const metrics = deal.metrics.map((metric) => {
    if (metric.submittedByRole === null) {
      return metric;
    }
    return {
      ...metric,
      counterpartyConfirmed: confirmed,
      counterpartyDisputeNote: confirmed ? null : (input.comment ?? 'Замечания второй стороны'),
      validationStatus: confirmed ? ('confirmed_by_counterparty' as const) : ('disputed' as const),
    };
  });

  const updated: StoredProjectDeal = {
    ...deal,
    metrics,
    updatedAt: nowIso(),
  };

  recordDomainEvent('deals', 'confirm_metrics', input.decision);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

export async function getCuratorWorkspace(user: AuthUser): Promise<CuratorWorkspaceResponse> {
  const curator = await requireCurator(user);
  const deals = (await getDealsRepository().listDeals())
    .filter((deal) => deal.curatorUserId === curator.id || deal.curatorUserId === null)
    .map(hydrateDealFlow04);
  const openDisputesCount = deals.reduce(
    (count, deal) =>
      count + deal.disputes.filter((dispute) => dispute.status !== 'resolved').length,
    0,
  );
  const pendingMetricsValidationCount = deals.filter(
    (deal) =>
      deal.safeDealStatus === 'metrics_submitted' ||
      deal.metrics.some(
        (metric) =>
          metric.validationStatus === 'declared' ||
          metric.validationStatus === 'confirmed_by_counterparty',
      ),
  ).length;
  const overdueDealsCount = deals.filter((deal) =>
    Boolean(deal.attentionFlags?.isOverdue || deal.attentionFlags?.isAcceptanceOverdue),
  ).length;
  const attentionDeals = deals.filter((deal) =>
    Boolean(deal.attentionFlags?.requiresCuratorAttention),
  );

  recordDomainEvent('deals', 'curator_queue', 'ok');
  return {
    deals: deals
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map(toPublicDeal),
    openDisputesCount,
    pendingMetricsValidationCount,
    overdueDealsCount,
    attentionDealsCount: attentionDeals.length,
    attentionDealIds: attentionDeals.map((deal) => deal.id),
  };
}

export async function curatorReviewDealCheckpoint(
  user: AuthUser,
  dealId: string,
  input: CuratorReviewDealCheckpointRequest,
): Promise<ProjectDeal> {
  const curator = await requireCurator(user);
  const deal = requireCuratorDeal(await getDealOrThrow(dealId), curator);
  const now = nowIso();

  let updated: StoredProjectDeal = deal;

  switch (input.action) {
    case 'approve_offer_and_plan': {
      const offerVersions = deal.offerVersions.map((offer, index) =>
        index === deal.offerVersions.length - 1 ? { ...offer, curatorReviewed: true } : offer,
      );
      const latest = offerVersions.at(-1);
      const bothConfirmed = Boolean(latest?.customerConfirmed && latest?.contractorConfirmed);
      const safeDealStatus: SafeDealStatus =
        deal.safeDealStatus === 'negotiating_terms' || deal.safeDealStatus === 'terms_agreed'
          ? bothConfirmed
            ? 'terms_agreed'
            : 'negotiating_terms'
          : (deal.safeDealStatus ?? 'negotiating_terms');
      updated = {
        ...deal,
        offerVersions,
        safeDealStatus,
      };
      break;
    }
    case 'record_delay_fault': {
      const faultParty: DelayFaultParty = input.faultParty ?? 'mutual';
      const currentDeadline = deal.currentDeadlineAt ?? now;
      const record: DeadlineChangeRecord = {
        id: `deadline-${randomUUID()}`,
        previousDeadlineAt: currentDeadline,
        newDeadlineAt: currentDeadline,
        reason: input.comment,
        ...(input.delayReasonCode ? { delayReasonCode: input.delayReasonCode } : {}),
        ...(input.stageId !== undefined ? { stageId: input.stageId } : {}),
        faultParty,
        requestedByRole: 'curator',
        customerConfirmed: true,
        contractorConfirmed: true,
        curatorNote: input.comment,
        createdAt: now,
      };
      await recordSafeDealPenaltyOnContractor({
        contractorId: deal.contractorId,
        safeDealId: deal.id,
        obligationUnitId: dealObligationUnitId(deal),
        eventKey: `deadline-fault:${record.id}`,
        delayFaultParty: contractorDelayFaultParty(faultParty),
        contractorFaultDelaysDelta: faultParty === 'contractor' ? 1 : 0,
      });
      const hydrated = hydrateDealFlow04(deal);
      const updatedStages = (hydrated.stages ?? []).map((stage) => {
        const matches = input.stageId
          ? stage.id === input.stageId
          : stage.isOverdue || stage.status === 'in_progress' || stage.status === 'in_rework';
        if (!matches) return stage;
        return {
          ...stage,
          delayReason: input.delayReasonCode ?? stage.delayReason,
          delayFaultParty: faultParty,
        };
      });
      updated = {
        ...hydrated,
        stages: updatedStages,
        deadlineHistory: [...deal.deadlineHistory, record],
      };
      break;
    }
    case 'resolve_dispute': {
      const faultParty = input.faultParty ?? null;
      const outcome = input.resolutionOutcome ?? 'accept_work';
      const openDispute = deal.disputes.find((dispute) => dispute.status === 'open');
      const disputes = deal.disputes.map((dispute) =>
        dispute.status === 'open'
          ? {
              ...dispute,
              status: 'resolved' as const,
              faultParty,
              curatorDecision: `${outcome}: ${input.comment}`,
              resolvedByCuratorName: curator.fullName,
              resolvedAt: now,
            }
          : dispute,
      );
      await recordSafeDealPenaltyOnContractor({
        contractorId: deal.contractorId,
        safeDealId: deal.id,
        obligationUnitId: dealObligationUnitId(deal),
        eventKey: `dispute-resolved:${deal.id}:${openDispute?.id ?? 'none'}`,
        hasOpenDispute: false,
        justifiedClaimsDelta: faultParty === 'contractor' ? 1 : 0,
      });
      const safeDealStatus: SafeDealStatus =
        outcome === 'accept_work'
          ? 'completed'
          : outcome === 'return_for_rework'
            ? 'returned_for_rework'
            : outcome === 'partial_completion'
              ? 'partially_completed'
              : 'cancelled';
      updated = {
        ...deal,
        disputes,
        safeDealStatus,
      };
      break;
    }
    case 'mark_efficiency_not_evaluated': {
      updated = {
        ...deal,
        safeDealStatus: 'efficiency_not_evaluated',
        metrics: deal.metrics.map((metric) => ({
          ...metric,
          validationStatus: 'not_evaluated',
          curatorComment: input.comment,
        })),
      };
      break;
    }
    case 'record_violation': {
      const violationId = input.violationId ?? `violation-${randomUUID()}`;
      const severity = input.violationSeverity ?? 'ranking_warning';
      const violation: ContractorViolationRecord = {
        id: violationId,
        dealId: deal.id,
        obligationUnitId: dealObligationUnitId(deal),
        severity,
        publicSummary: input.comment,
        internalDetails: input.comment,
        blocksNewRecommendations: severity === 'blocking_restriction',
        blocksNewInvitations: severity === 'blocking_restriction',
        publiclyDisclosable: input.publiclyDisclosable ?? false,
        decidedAt: now,
        revokedAt: null,
        version: 1,
      };
      await recordSafeDealPenaltyOnContractor({
        contractorId: deal.contractorId,
        safeDealId: deal.id,
        obligationUnitId: dealObligationUnitId(deal),
        eventKey: `violation-recorded:${violationId}:v1`,
        violationDecision: violation,
      });
      updated = {
        ...deal,
        activeViolationIds: Array.from(new Set([...(deal.activeViolationIds ?? []), violationId])),
      };
      break;
    }
    case 'revoke_violation': {
      if (!input.violationId)
        throw new AppError(
          'VIOLATION_ID_REQUIRED',
          'Укажите идентификатор нарушения для отмены',
          400,
        );
      await recordSafeDealPenaltyOnContractor({
        contractorId: deal.contractorId,
        safeDealId: deal.id,
        obligationUnitId: dealObligationUnitId(deal),
        eventKey: `violation-revoked:${input.violationId}`,
        revokeViolationId: input.violationId,
      });
      updated = {
        ...deal,
        activeViolationIds: (deal.activeViolationIds ?? []).filter(
          (id) => id !== input.violationId,
        ),
      };
      break;
    }
    default:
      break;
  }

  if (input.action === 'record_violation' || input.action === 'revoke_violation') {
    if (updated.closureSummary) {
      updated.closureSummary = {
        ...updated.closureSummary,
        confirmedViolationsCount: updated.activeViolationIds?.length ?? 0,
      };
    }
    updated = hydrateDealFlow04(updated);
  }
  updated = { ...updated, updatedAt: now };
  recordDomainEvent('deals', 'curator_checkpoint', input.action);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

function metricValueLabel(value: number | null, unknownNote: string | null): string {
  if (value === null) {
    return unknownNote ?? 'не замерено';
  }
  return String(value);
}

function metricEffectSummary(metric: DealEfficiencyMetric): string {
  const before = metricValueLabel(metric.baselineValue, metric.baselineUnknownNote);
  const after = metricValueLabel(metric.measuredAfterValue, null);
  return `${metric.name}: ${before} → ${after} ${metric.unit}`;
}

function metricImplementationEffectState(metric: DealEfficiencyMetric): ImplementationEffectState {
  if (metric.measuredAfterValue === null) return 'not_measured_yet';
  if (metric.achievedTarget === true) return 'positive';
  if (metric.achievedTarget === false) return 'negative';
  if (
    metric.direction &&
    metric.baselineValue !== null &&
    metric.measuredAfterValue !== metric.baselineValue
  ) {
    return metric.measuredAfterValue > metric.baselineValue === (metric.direction === 'increase')
      ? 'positive'
      : 'negative';
  }
  return 'neutral';
}

function metricValidationEventKey(
  deal: StoredProjectDeal,
  metrics: ReadonlyArray<DealEfficiencyMetric>,
): string {
  const signature = metrics
    .map((metric) => `${metric.id}:${metric.measuredAfterValue ?? 'null'}`)
    .join('|');
  return `metrics-verified:${deal.id}:${signature}`;
}

export async function curatorValidateMetrics(
  user: AuthUser,
  dealId: string,
  input: CuratorValidateMetricsRequest,
): Promise<ProjectDeal> {
  const curator = await requireCurator(user);
  const deal = requireCuratorDeal(await getDealOrThrow(dealId), curator);
  if (deal.format !== 'safe_deal') {
    throw notSafeDealError();
  }

  if (input.decision === 'checked_by_curator') {
    const hasEvidence = deal.metrics.some((metric) => metric.evidence.length > 0);
    if (!hasEvidence) {
      throw new AppError(
        'MISSING_METRIC_EVIDENCE',
        'Для проверки метрик нужно хотя бы одно доказательство',
        409,
      );
    }
    const metrics = deal.metrics.map((metric) => ({
      ...metric,
      validationStatus: 'checked_by_curator' as const,
      curatorComment: input.comment,
    }));
    const achievedKpi = metrics.some((metric) => metric.achievedTarget === true);
    const evaluationPeriodLabel =
      metrics.find((metric) => metric.measuredAfterPeriodLabel !== null)
        ?.measuredAfterPeriodLabel ?? null;

    const verifiedMetricsInput = {
      contractorId: deal.contractorId,
      safeDealId: deal.id,
      obligationUnitId: dealObligationUnitId(deal),
      eventKey: metricValidationEventKey(deal, metrics),
      metricsStatus: 'checked_by_curator' as const,
      verifiedMetricsSummary: metrics.map((metric) => ({
        metricName: metric.name,
        unit: metric.unit,
        beforeValueLabel: metricValueLabel(metric.baselineValue, metric.baselineUnknownNote),
        afterValueLabel: metricValueLabel(metric.measuredAfterValue, null),
        effectSummary: metricEffectSummary(metric),
        agreedTargetLabel:
          metric.targetValue === null ? null : `${metric.targetValue} ${metric.unit}`,
        targetAchieved: metric.achievedTarget,
        effectState: metricImplementationEffectState(metric),
        isPubliclyDisclosed: !deal.hidden.hideClientName,
        contextNote: metric.comparableConditionsNote,
      })),
      achievedKpi,
      evaluationPeriodLabel,
    };

    let portfolioCaseId = deal.portfolioCaseId;
    try {
      await recordSafeDealVerifiedMetricsOnContractor(verifiedMetricsInput);
    } catch (error) {
      if (error instanceof AppError && error.code === 'SAFE_DEAL_CASE_NOT_FOUND') {
        const created = await recordSafeDealAcceptedOnContractor(buildSafeDealAcceptedInput(deal));
        portfolioCaseId = created.caseId;
        await recordSafeDealVerifiedMetricsOnContractor(verifiedMetricsInput);
      } else {
        throw error;
      }
    }

    const updated: StoredProjectDeal = {
      ...deal,
      metrics,
      safeDealStatus: 'efficiency_evaluation_completed',
      customerCommissionRebateEligible: true,
      customerCommissionRebateNote:
        'Возврат части комиссии положен за предоставление и подтверждение данных независимо от знака эффекта.',
      portfolioCaseId,
      updatedAt: nowIso(),
    };
    recordDomainEvent('deals', 'validate_metrics', 'checked_by_curator');
    return toPublicDeal(await getDealsRepository().saveDeal(updated));
  }

  let safeDealStatus: SafeDealStatus | null = deal.safeDealStatus;
  let metrics = deal.metrics;
  if (input.decision === 'needs_clarification') {
    metrics = deal.metrics.map((metric) => ({
      ...metric,
      validationStatus: 'needs_clarification',
      curatorComment: input.comment,
    }));
    safeDealStatus = 'awaiting_customer_action';
  } else if (input.decision === 'disputed') {
    metrics = deal.metrics.map((metric) => ({
      ...metric,
      validationStatus: 'disputed',
      curatorComment: input.comment,
    }));
    safeDealStatus = 'disputed';
  } else if (input.decision === 'not_evaluated') {
    metrics = deal.metrics.map((metric) => ({
      ...metric,
      validationStatus: 'not_evaluated',
      curatorComment: input.comment,
    }));
    safeDealStatus = 'efficiency_not_evaluated';
  }

  const updated: StoredProjectDeal = {
    ...deal,
    metrics,
    safeDealStatus,
    updatedAt: nowIso(),
  };
  recordDomainEvent('deals', 'validate_metrics', input.decision);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

// ---------------------------------------------------------------------------
// FLOW 02 facade: agreed collaboration → ProjectDeal without re-entering terms.
// ---------------------------------------------------------------------------

function proposalStartConditionLabel(proposal: CommercialProposalVersion): string {
  const labels = proposal.startConditions.map((code) =>
    code === 'custom'
      ? proposal.customStartCondition?.trim() || PROPOSAL_START_CONDITION_LABELS.custom
      : PROPOSAL_START_CONDITION_LABELS[code],
  );
  return labels.join('; ');
}

function proposalStartConditions(proposal: CommercialProposalVersion): string[] {
  return proposal.startConditions.map((code) =>
    code === 'custom'
      ? proposal.customStartCondition?.trim() || PROPOSAL_START_CONDITION_LABELS.custom
      : PROPOSAL_START_CONDITION_LABELS[code],
  );
}

function proposalAdditionalExpensesSummary(proposal: CommercialProposalVersion): string {
  if (proposal.additionalExpensesState === 'none') {
    return ADDITIONAL_EXPENSES_STATE_LABELS.none;
  }
  if (proposal.additionalExpensesState === 'unknown') {
    return ADDITIONAL_EXPENSES_STATE_LABELS.unknown;
  }

  const items = [
    ...proposal.oneTimeExpenses.map(
      (expense) => `${expense.title} — ${expense.amountLabel} (разово)`,
    ),
    ...proposal.recurringExpenses.map(
      (expense) => `${expense.title} — ${expense.amountLabel} (${expense.periodicity})`,
    ),
  ];
  if (items.length === 0) {
    return ADDITIONAL_EXPENSES_STATE_LABELS.specified;
  }
  return `${ADDITIONAL_EXPENSES_STATE_LABELS.specified}: ${items.join('; ')}`;
}

export interface CreateDealFromAgreedCollaborationInput {
  authHeader?: string;
  actingUser: AuthUser;
  sessionId: string;
  contractorId: string;
  threadId: string;
  sourceOrderId?: string | null;
  sourceProposalId?: string | null;
  sourceBidId?: string | null;
  format: DealFormat;
  commercialProposal: CommercialProposalVersion;
}

/**
 * Creates a ProjectDeal from a fully agreed FLOW 02 collaboration: both sides
 * already confirmed the deal format and the accepted Commercial Proposal
 * version, so no commercial terms are requested again.
 */
export async function createDealFromAgreedCollaboration(
  input: CreateDealFromAgreedCollaborationInput,
): Promise<ProjectDeal> {
  const proposal = input.commercialProposal;
  const agreedStartConditions = proposalStartConditions(proposal);
  const startCondition = proposalStartConditionLabel(proposal);
  const additionalExpensesSummary = proposalAdditionalExpensesSummary(proposal);

  const agreement = proposal.agreement;
  const safeTerms = agreement?.format === 'safe_deal' ? agreement : null;
  const existing = (await getDealsRepository().listDeals()).find(
    (deal) =>
      deal.threadId === input.threadId &&
      deal.sourceCommercialProposalId === proposal.id &&
      !isCancelledDeal(deal),
  );
  if (existing?.customerConfirmedAgreement && existing.contractorConfirmedAgreement)
    return toPublicDeal(existing);

  const request: CreateProjectDealRequest = {
    sessionId: input.sessionId,
    contractorId: input.contractorId,
    sourceOrderId: input.sourceOrderId ?? null,
    sourceProposalId: input.sourceProposalId ?? null,
    sourceBidId: input.sourceBidId ?? null,
    sourceCommercialProposalId: proposal.id,
    sourceCommercialProposalVersion: proposal.version,
    threadId: input.threadId,
    format: input.format,
    agreedCostRub: proposal.costRub,
    agreedTimelineDays: proposal.timelineDays,
    expectedResultSummary: proposal.deliverableSummary,
    startCondition,
    agreedStartConditions,
    additionalExpensesSummary,
    acceptanceCriteria: safeTerms?.acceptanceCriteria,
    paymentTerms:
      safeTerms?.payment === 'by_stage'
        ? 'Оплата по этапам'
        : safeTerms?.payment === 'on_acceptance'
          ? 'Оплата по приёмке'
          : undefined,
    metrics: safeTerms?.metrics.map((metric) => ({
      name: metric.name,
      definition: metric.name,
      unit: metric.unit,
      direction: metric.direction,
      measurementDate: metric.measurementDate,
      baselineValue: metric.baselineValue,
      baselineUnknownNote: metric.baselinePlan,
      dataSource: metric.source,
      calculationMethod: metric.method,
      responsibleParty: metric.responsibleParty,
      observationWindowDays: Math.max(
        7,
        Math.min(
          365,
          Math.round(
            (Date.parse(metric.measurementDate) - Date.parse(safeTerms.startDate)) / 86400000,
          ),
        ),
      ),
    })),
    customerObligationsSummary: proposal.customerObligations,
    scopeOfWork: proposal.proposedApproach
      ? `${proposal.deliverableSummary}\n\nПодход: ${proposal.proposedApproach}`
      : proposal.deliverableSummary,
  };

  const created =
    existing ?? (await createProjectDeal(input.authHeader, input.actingUser, request));
  const stored = await getDealsRepository().findDealById(created.id);
  if (!stored) {
    throw new AppError('DEAL_NOT_FOUND', 'Сделка не найдена после создания', 404);
  }

  let updated: StoredProjectDeal = {
    ...stored,
    agreement,
    sourceCommercialProposalId: proposal.id,
    sourceCommercialProposalVersion: proposal.version,
    agreedStartConditions,
    additionalExpensesSummary,
    customerObligationsSummary: proposal.customerObligations,
    customerConfirmedAgreement: true,
    contractorConfirmedAgreement: true,
    updatedAt: nowIso(),
  };

  if (input.format === 'external') {
    updated = {
      ...updated,
      externalStatus: 'agreed',
      safeDealStatus: null,
    };
  } else {
    const offerVersions = updated.offerVersions.map((offer, index) =>
      index === updated.offerVersions.length - 1
        ? {
            ...offer,
            costRub: proposal.costRub,
            timelineDays: proposal.timelineDays,
            startCondition,
            expectedDeliverables: proposal.deliverableSummary,
            customerConfirmed: true,
            contractorConfirmed: true,
          }
        : offer,
    );
    updated = {
      ...updated,
      safeDealStatus: 'awaiting_payment_reservation',
      offerVersions,
    };
  }

  recordDomainEvent('deals', 'create_deal_from_collaboration', input.format);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

/**
 * Cancels a deal that was created from an agreed collaboration but has not
 * started real work yet. Used when the customer cancels the selected executor
 * and resumes the project search.
 */
export async function cancelUnstartedDealForSearchResumption(
  dealId: string,
): Promise<ProjectDeal | null> {
  const deal = await getDealsRepository().findDealById(dealId);
  if (!deal) {
    return null;
  }

  const startedSafeDealStatuses: SafeDealStatus[] = [
    'in_progress',
    'delivered',
    'under_acceptance',
    'accepted',
    'completed',
    'awaiting_efficiency_evaluation',
  ];
  const startedExternally =
    deal.externalStatus === 'in_progress' || deal.externalStatus === 'completed_externally';
  const startedSafeDeal =
    deal.safeDealStatus !== null && startedSafeDealStatuses.includes(deal.safeDealStatus);

  if (
    deal.paymentReservedAt !== null ||
    deal.workStartedAt !== null ||
    deal.deliveredAt !== null ||
    startedSafeDeal ||
    startedExternally
  ) {
    throw new AppError(
      'DEAL_ALREADY_IN_PROGRESS',
      'Сделка уже в работе — используйте регламент прекращения сделки',
      409,
    );
  }

  const updated: StoredProjectDeal = {
    ...deal,
    externalStatus: deal.format === 'external' ? 'cancelled' : deal.externalStatus,
    safeDealStatus: deal.format === 'safe_deal' ? 'cancelled' : deal.safeDealStatus,
    updatedAt: nowIso(),
  };

  recordDomainEvent('deals', 'cancel_unstarted_deal', deal.format);
  return toPublicDeal(await getDealsRepository().saveDeal(updated));
}

export async function getMyProjectDeal(user: AuthUser, dealId: string): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  if (user.role === 'curator') requireCuratorDeal(deal, user);
  else await resolveParticipant(deal, user);
  return toPublicDeal(deal);
}

export async function completeExternalProjectDeal(
  user: AuthUser,
  dealId: string,
): Promise<ProjectDeal> {
  const deal = await getDealOrThrow(dealId);
  await resolveParticipant(deal, user);
  if (
    deal.format !== 'external' ||
    !['agreed', 'in_progress', 'completed_externally'].includes(deal.externalStatus ?? '')
  ) {
    throw new AppError('INVALID_DEAL_STATE', 'Внешняя сделка недоступна для завершения', 409);
  }
  recordDomainEvent('deals', 'complete_external', 'ok');
  return toPublicDeal(
    await getDealsRepository().saveDeal({
      ...deal,
      externalStatus: 'completed_externally',
      updatedAt: nowIso(),
    }),
  );
}

export async function assessMyProjectDeal(
  user: AuthUser,
  dealId: string,
  input: CustomerDealAssessmentInput,
) {
  const deal = await getDealOrThrow(dealId);
  if (user.role !== 'customer' || user.id !== deal.customerUserId) throw participantError();
  if (!deal.acceptedAt && deal.externalStatus !== 'completed_externally') {
    throw new AppError('INVALID_DEAL_STATE', 'Оценка доступна после приёмки результата', 409);
  }
  const now = nowIso();
  const updated = await getDealsRepository().saveDeal({
    ...deal,
    customerAssessment: { ...input, updatedAt: now },
    updatedAt: now,
  });
  recordDomainEvent('deals', 'customer_assessment', 'ok');
  return toPublicDeal(updated);
}

export async function addProjectDealMaterial(
  user: AuthUser,
  dealId: string,
  purpose: DealMaterial['purpose'],
  note: string,
  file: unknown,
): Promise<DealMaterial> {
  const deal = await getDealOrThrow(dealId);
  const participant = await resolveParticipant(deal, user);
  if (!note && !file)
    throw new AppError('MATERIAL_REQUIRED', 'Опишите материал или приложите файл', 400);
  const uploaded = file
    ? await putCustomerAttachment(`project-deals/${deal.id}`, file, true)
    : null;
  const material: DealMaterial = {
    id: uploaded?.attachment.id ?? randomUUID(),
    purpose,
    note,
    attachment: uploaded?.attachment,
    submittedBy: participant.role,
    createdAt: nowIso(),
  };
  try {
    await getDealsRepository().appendDealMaterial(deal.id, material);
  } catch (error) {
    if (uploaded) await objectStorage.deleteObject(uploaded.key).catch(() => {});
    throw error;
  }
  recordDomainEvent('deals', 'upload_material', purpose);
  return material;
}

export async function downloadProjectDealMaterial(
  user: AuthUser,
  dealId: string,
  materialId: string,
) {
  const deal = await getMyProjectDeal(user, dealId);
  const attachment = deal.materials?.find((item) => item.id === materialId)?.attachment;
  if (!attachment) throw new AppError('ATTACHMENT_NOT_FOUND', 'Файл сделки не найден', 404);
  return downloadCustomerAttachment(`project-deals/${dealId}`, attachment);
}

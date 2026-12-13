import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { getCustomerWorkspaceSnapshotByUserId } from '@api/modules/business-profile';
import { findContractorFullProfileById } from '@api/modules/contractor';
import {
  cancelUnstartedDealForSearchResumption,
  completeExternalProjectDeal,
  createDealFromAgreedCollaboration,
} from '@api/modules/deals';
import { type DiagnosticSessionTzInfo, findDiagnosticSessionTzInfo } from '@api/modules/diagnostic';
import {
  appendSystemMessageToOrderThread,
  applyPrimaryContractorSelectionOnMatching,
  deriveOrderPublicationLifecycle,
  findContractorSummaryById,
  findOrderThreadForCollaboration,
  hasContractorFullTzAccess,
  listOrderThreadsBySessionForCollaboration,
  listProjectBidsAndProposalsForCollaboration,
  resolveExecutorContext,
  resolveProjectAllowedDealFormat,
  resumeProjectSearchOnMatching,
} from '@api/modules/matching';
import { assertNoCounterpartySelfDealing } from '@api/modules/organizations';
import {
  ALLOWED_DEAL_FORMAT_LABELS,
  type AllowedDealFormat,
  type AuthUser,
  type CollaborationFormatNegotiation,
  type CollaborationLifecycleStatus,
  type CollaborationNextActionHint,
  type CollaborationStatusHistoryEntry,
  type CommercialProposalVersion,
  type CreateCommercialProposalRequest,
  type CustomerReviewCommercialProposalRequest,
  type CustomerSelectCollaborationFormatRequest,
  calculateSafeDealCommissionPreview,
  DEAL_FORMAT_LABELS,
  type InteractionUnifiedStatus,
  type MarkExternalCollaborationMilestoneRequest,
  type ProjectCollaborationOverviewResponse,
  type ProjectInteractionItem,
  type ResumeProjectSearchRequest,
  type SuggestSafeDealInThreadRequest,
  type ThreadCollaborationStateResponse,
  type WithdrawCommercialProposalRequest,
} from '@app/shared';
import { getCollaborationRepository } from './collaboration.repository';

type StoredOrderThread = NonNullable<Awaited<ReturnType<typeof findOrderThreadForCollaboration>>>;
type ParticipantRole = 'customer' | 'executor' | 'curator';

const ACTIVE_PRIMARY_LIFECYCLES: CollaborationLifecycleStatus[] = [
  'safe_deal_onboarding',
  'external_collaboration_agreed',
  'in_progress',
];

const ACTIVE_PROPOSAL_STATUSES: CommercialProposalVersion['status'][] = [
  'sent',
  'changes_requested',
  'accepted',
];

const SYSTEM_PARTY = {
  customer: 'Заказчик',
  executor: 'Исполнитель',
} as const;

function nowIso(): string {
  return new Date().toISOString();
}

function formatRub(amount: number): string {
  return `${amount.toLocaleString('ru-RU')} ₽`;
}

function formatProposalLabel(proposal: CommercialProposalVersion): string {
  return `КП v${proposal.version} (${formatRub(proposal.costRub)}, ${proposal.timelineDays} дн.)`;
}

function withCurrentTz(
  proposal: CommercialProposalVersion,
  currentTzVersion: number,
): CommercialProposalVersion {
  return { ...proposal, isTzOutdated: proposal.tzVersion !== currentTzVersion };
}

function sortProposalsAscending(
  left: CommercialProposalVersion,
  right: CommercialProposalVersion,
): number {
  return left.version - right.version || left.createdAt.localeCompare(right.createdAt);
}

function pickActiveProposal(
  proposals: CommercialProposalVersion[],
): CommercialProposalVersion | null {
  return (
    [...proposals]
      .filter((proposal) => ACTIVE_PROPOSAL_STATUSES.includes(proposal.status))
      .sort((left, right) => right.version - left.version)[0] ?? null
  );
}

function allowedDealFormatLabel(format: AllowedDealFormat): string {
  return ALLOWED_DEAL_FORMAT_LABELS[format];
}

function buildDefaultNegotiation(
  thread: StoredOrderThread,
  session: DiagnosticSessionTzInfo,
  allowedDealFormat: AllowedDealFormat,
): CollaborationFormatNegotiation {
  return {
    threadId: thread.id,
    sessionId: thread.sessionId,
    contractorId: thread.contractorId,
    acceptedProposalVersionId: null,
    acceptedProposalVersion: null,
    tzVersion: session.tzVersion,
    allowedDealFormat,
    safeDealSuggestedByRole: null,
    selectedFormat: null,
    customerConfirmedFormat: false,
    contractorConfirmedFormat: false,
    lifecycleStatus: 'negotiating',
    linkedDealId: thread.dealId,
    externalWorkStartedAt: null,
    externalWorkCompletedAt: null,
    cancellationReason: null,
    updatedAt: nowIso(),
  };
}

function deriveNextAction(input: {
  activeProposal: CommercialProposalVersion | null;
  negotiation: CollaborationFormatNegotiation;
  hasFullTzAccess: boolean;
  hasIncomingInteraction: boolean;
}): CollaborationNextActionHint {
  const { activeProposal, negotiation, hasFullTzAccess, hasIncomingInteraction } = input;
  const empty: CollaborationNextActionHint = {
    awaitedParty: 'none',
    summary: 'Действий не требуется',
    whatToConfirm: null,
    changedConditionsNote: null,
    blockedReason: null,
    requiresCustomerAttention: false,
    requiresExecutorAttention: false,
  };

  switch (negotiation.lifecycleStatus) {
    case 'cancelled':
      return {
        ...empty,
        summary: negotiation.cancellationReason ?? 'Сотрудничество отменено',
      };
    case 'in_progress':
      return {
        ...empty,
        awaitedParty: 'executor',
        summary: 'Работы по проекту выполняются',
        whatToConfirm: 'Отметить завершение работ и передать результат',
        requiresExecutorAttention: true,
      };
    case 'safe_deal_onboarding':
      return {
        ...empty,
        awaitedParty: 'customer',
        summary: 'Формат безопасной сделки согласован — оформите сопровождение',
        whatToConfirm: 'Зарезервировать оплату и согласовать этапы приёмки',
        requiresCustomerAttention: true,
      };
    case 'external_collaboration_agreed':
      return {
        ...empty,
        awaitedParty: 'both',
        summary: 'Внешнее сотрудничество согласовано сторонами',
        whatToConfirm: 'Отметьте старт работ и фактическое завершение',
        requiresCustomerAttention: true,
        requiresExecutorAttention: true,
      };
    case 'awaiting_format_confirmation':
      return {
        ...empty,
        awaitedParty: 'executor',
        summary: 'Заказчик выбрал формат сделки — требуется подтверждение исполнителя',
        whatToConfirm: negotiation.selectedFormat
          ? DEAL_FORMAT_LABELS[negotiation.selectedFormat]
          : 'Подтвердить выбранный формат сотрудничества',
        requiresExecutorAttention: true,
      };
    case 'commercial_terms_accepted':
      return {
        ...empty,
        awaitedParty: 'customer',
        summary: 'Коммерческие условия приняты — выберите формат сотрудничества',
        whatToConfirm: 'Выбрать безопасную сделку или внешнее сотрудничество',
        requiresCustomerAttention: true,
      };
    default:
      break;
  }

  if (activeProposal?.status === 'sent') {
    return {
      ...empty,
      awaitedParty: 'customer',
      summary: `Ожидает решения заказчика по ${formatProposalLabel(activeProposal)}`,
      whatToConfirm: 'Принять коммерческие условия, запросить изменения или отклонить',
      changedConditionsNote: activeProposal.isTzOutdated
        ? 'ТЗ обновилось — требуется новая версия КП'
        : null,
      requiresCustomerAttention: true,
    };
  }

  if (activeProposal?.status === 'changes_requested') {
    return {
      ...empty,
      awaitedParty: 'executor',
      summary: 'Заказчик запросил изменения коммерческого предложения',
      whatToConfirm: 'Отправить новую версию КП с учётом замечаний',
      requiresExecutorAttention: true,
    };
  }

  if (activeProposal?.status === 'accepted') {
    return {
      ...empty,
      awaitedParty: 'customer',
      summary: 'Коммерческие условия приняты — выберите формат сотрудничества',
      whatToConfirm: 'Выбрать безопасную сделку или внешнее сотрудничество',
      requiresCustomerAttention: true,
    };
  }

  if (hasIncomingInteraction) {
    return {
      ...empty,
      awaitedParty: 'customer',
      summary: 'Ожидает решения заказчика по отклику или приглашению',
      whatToConfirm: 'Ответить исполнителю и запросить коммерческое предложение',
      requiresCustomerAttention: true,
    };
  }

  return {
    ...empty,
    awaitedParty: 'executor',
    summary: 'Ожидает коммерческого предложения исполнителя',
    whatToConfirm: 'Отправить КП с обязательными коммерческими условиями',
    blockedReason: hasFullTzAccess
      ? null
      : 'Полное ТЗ не раскрыто исполнителю — заказчик может выдать доступ в переписке',
    requiresExecutorAttention: true,
  };
}

function resolveUnifiedStatus(input: {
  bid: ProjectInteractionItem['bid'];
  invitation: ProjectInteractionItem['invitation'];
  negotiation: CollaborationFormatNegotiation;
}): InteractionUnifiedStatus {
  const { bid, invitation, negotiation } = input;

  if (
    bid?.status === 'other_contractor_selected' ||
    invitation?.status === 'other_contractor_selected'
  ) {
    return 'other_contractor_selected';
  }
  if (
    ACTIVE_PRIMARY_LIFECYCLES.includes(negotiation.lifecycleStatus) ||
    bid?.status === 'selected' ||
    bid?.status === 'converted_to_project' ||
    invitation?.status === 'accepted'
  ) {
    return 'contractor_selected';
  }
  if (bid?.status === 'withdrawn' || invitation?.status === 'withdrawn') {
    return 'withdrawn';
  }
  if (bid?.status === 'rejected' || invitation?.status === 'declined') {
    return 'rejected';
  }
  if (
    bid?.status === 'in_discussion' ||
    bid?.status === 'under_review' ||
    invitation?.status === 'interested' ||
    invitation?.status === 'viewed' ||
    negotiation.lifecycleStatus !== 'negotiating'
  ) {
    return 'discussing';
  }
  return 'sent';
}

async function requireSession(sessionId: string): Promise<DiagnosticSessionTzInfo> {
  const session = await findDiagnosticSessionTzInfo(sessionId);
  if (!session || (session.requiresExplicitApproval && !session.approvedAt)) {
    throw new AppError(
      'COLLABORATION_TZ_NOT_APPROVED',
      'Сотрудничество доступно только после завершения диагностики и утверждения ТЗ',
      409,
    );
  }
  return session;
}

async function requireCustomerOwnsSession(
  user: AuthUser,
  session: DiagnosticSessionTzInfo,
): Promise<void> {
  if (user.role !== 'customer') {
    throw new AppError('CUSTOMER_ONLY', 'Действие доступно только заказчику проекта', 403);
  }
  if (session.createdByUserId !== user.id) {
    throw new AppError(
      'COLLABORATION_NOT_PARTICIPANT',
      'Вы не являетесь участником этого проекта',
      403,
    );
  }
}

async function requireThread(threadId: string): Promise<StoredOrderThread> {
  const thread = await findOrderThreadForCollaboration(threadId);
  if (!thread) {
    throw new AppError('THREAD_NOT_FOUND', 'Переписка по проекту не найдена', 404);
  }
  return thread;
}

async function assertNoSelfDealingForCollaboration(
  thread: StoredOrderThread,
  session: DiagnosticSessionTzInfo,
): Promise<void> {
  const customerUserId = thread.customerUserId || session.createdByUserId;
  const [customerSnapshot, contractorProfile] = await Promise.all([
    getCustomerWorkspaceSnapshotByUserId(customerUserId),
    findContractorFullProfileById(thread.contractorId),
  ]);
  await assertNoCounterpartySelfDealing({
    customer: {
      userId: customerUserId,
      businessProfileId: session.businessProfileId,
      organizationId: customerSnapshot?.profile.organizationId ?? null,
      inn: customerSnapshot?.profile.inn ?? null,
    },
    contractor: {
      contractorId: thread.contractorId,
      ownerUserId: thread.contractorOwnerUserId ?? contractorProfile?.ownerUserId ?? null,
      organizationId: contractorProfile?.organizationId ?? null,
      inn: contractorProfile?.legalProfile.inn ?? null,
    },
  });
}

async function resolveParticipantRole(
  thread: StoredOrderThread,
  session: DiagnosticSessionTzInfo,
  user: AuthUser,
): Promise<ParticipantRole> {
  if (
    user.role === 'customer' &&
    (thread.customerUserId === user.id || session.createdByUserId === user.id)
  ) {
    return 'customer';
  }
  if (user.role === 'executor') {
    if (thread.contractorOwnerUserId === user.id) {
      return 'executor';
    }
    const executor = await resolveExecutorContext(user);
    if (executor.contractorId === thread.contractorId) {
      return 'executor';
    }
  }
  if (user.role === 'curator') {
    return 'curator';
  }
  throw new AppError(
    'COLLABORATION_NOT_PARTICIPANT',
    'Вы не являетесь участником этой переписки',
    403,
  );
}

async function resolveNegotiation(
  thread: StoredOrderThread,
  session: DiagnosticSessionTzInfo,
  allowedDealFormat?: AllowedDealFormat,
): Promise<CollaborationFormatNegotiation> {
  const repository = getCollaborationRepository();
  const stored = await repository.findNegotiationByThreadId(thread.id);
  if (stored) {
    return stored;
  }
  const projectFormat =
    allowedDealFormat ??
    (await resolveProjectAllowedDealFormat(
      session.businessProfileId,
      session.sessionId,
      thread.contractorId,
    ));
  return buildDefaultNegotiation(thread, session, projectFormat);
}

async function saveNegotiation(
  negotiation: CollaborationFormatNegotiation,
  session: DiagnosticSessionTzInfo,
): Promise<CollaborationFormatNegotiation> {
  const updated = { ...negotiation, updatedAt: nowIso() };
  return getCollaborationRepository().saveNegotiation(updated, session.createdByUserId);
}

async function resolveEffectiveAllowedFormat(
  session: DiagnosticSessionTzInfo,
  contractorId: string,
  negotiation: CollaborationFormatNegotiation | null,
): Promise<AllowedDealFormat> {
  const projectFormat = await resolveProjectAllowedDealFormat(
    session.businessProfileId,
    session.sessionId,
    contractorId,
  );
  if (projectFormat === 'safe_deal_only' && negotiation?.allowedDealFormat === 'any') {
    return 'any';
  }
  return projectFormat;
}

async function appendStatusHistory(input: {
  session: DiagnosticSessionTzInfo;
  threadId: string | null;
  contractorId: string | null;
  user: AuthUser;
  actorRole: CollaborationStatusHistoryEntry['actorRole'];
  actorName: string;
  eventType: string;
  summary: string;
  tzVersion?: number | null;
  proposalVersion?: number | null;
  costRub?: number | null;
  timelineDays?: number | null;
  dealFormat?: CollaborationStatusHistoryEntry['dealFormat'];
  reason?: string | null;
}): Promise<CollaborationStatusHistoryEntry> {
  const entry: CollaborationStatusHistoryEntry = {
    id: `collaboration-history-${randomUUID()}`,
    sessionId: input.session.sessionId,
    threadId: input.threadId,
    contractorId: input.contractorId,
    actorUserId: input.user.id,
    actorRole: input.actorRole,
    actorName: input.actorName,
    eventType: input.eventType,
    summary: input.summary,
    tzVersion: input.tzVersion ?? null,
    proposalVersion: input.proposalVersion ?? null,
    costRub: input.costRub ?? null,
    timelineDays: input.timelineDays ?? null,
    dealFormat: input.dealFormat ?? null,
    reason: input.reason ?? null,
    createdAt: nowIso(),
  };
  await getCollaborationRepository().appendStatusHistoryEntry(entry);
  return entry;
}

async function postSystemMessage(
  threadId: string,
  body: string,
  dealId?: string | null,
): Promise<void> {
  await appendSystemMessageToOrderThread({ threadId, body, dealId: dealId ?? undefined });
}

async function assertNoOtherPrimaryCollaboration(
  sessionId: string,
  threadId: string,
): Promise<void> {
  const negotiations = await getCollaborationRepository().listNegotiationsBySessionId(sessionId);
  const conflict = negotiations.find(
    (negotiation) =>
      negotiation.threadId !== threadId &&
      ACTIVE_PRIMARY_LIFECYCLES.includes(negotiation.lifecycleStatus),
  );
  if (conflict) {
    throw new AppError(
      'PRIMARY_CONTRACTOR_ALREADY_SELECTED',
      'По проекту уже оформлен основной исполнитель — сначала завершите или отмените выбор',
      409,
    );
  }
}

async function buildThreadState(
  thread: StoredOrderThread,
  session: DiagnosticSessionTzInfo,
): Promise<ThreadCollaborationStateResponse> {
  const repository = getCollaborationRepository();
  const negotiation = await resolveNegotiation(thread, session);
  const allowedDealFormat = await resolveEffectiveAllowedFormat(
    session,
    thread.contractorId,
    negotiation,
  );
  const proposals = (await repository.listProposalsByThreadId(thread.id))
    .map((proposal) => withCurrentTz(proposal, session.tzVersion))
    .sort(sortProposalsAscending);
  const activeProposal = pickActiveProposal(proposals);
  const hasFullTzAccess = await hasContractorFullTzAccess({
    businessProfileId: session.businessProfileId,
    sessionId: session.sessionId,
    contractorId: thread.contractorId,
  });
  const nextAction = deriveNextAction({
    activeProposal,
    negotiation,
    hasFullTzAccess,
    hasIncomingInteraction: true,
  });
  const statusHistory = await repository.listStatusHistoryByThreadId(thread.id);

  return {
    threadId: thread.id,
    sessionId: thread.sessionId,
    projectTitle: session.projectTitle,
    contractorId: thread.contractorId,
    contractorName: thread.contractorName,
    customerDisplayLabel: thread.customerDisplayLabel,
    currentTzVersion: session.tzVersion,
    hasFullTzAccess,
    allowedDealFormat: negotiation.allowedDealFormat === 'any' ? 'any' : allowedDealFormat,
    activeProposal,
    proposalVersions: proposals,
    formatNegotiation: negotiation,
    nextAction,
    statusHistory,
  };
}

async function buildOverview(
  session: DiagnosticSessionTzInfo,
): Promise<ProjectCollaborationOverviewResponse> {
  const repository = getCollaborationRepository();
  const { order, bids, proposals } = await listProjectBidsAndProposalsForCollaboration(
    session.businessProfileId,
    session.sessionId,
  );
  const threads = await listOrderThreadsBySessionForCollaboration(session.sessionId);
  const sessionProposals = await repository.listProposalsBySessionId(session.sessionId);
  const negotiations = await repository.listNegotiationsBySessionId(session.sessionId);
  const negotiationByThreadId = new Map(
    negotiations.map((negotiation) => [negotiation.threadId, negotiation]),
  );

  interface InteractionBucket {
    contractorId: string;
    threads: StoredOrderThread[];
    bid: ProjectInteractionItem['bid'];
    invitation: ProjectInteractionItem['invitation'];
  }

  const buckets = new Map<string, InteractionBucket>();
  const ensureBucket = (contractorId: string): InteractionBucket => {
    const existing = buckets.get(contractorId);
    if (existing) {
      return existing;
    }
    const created: InteractionBucket = {
      contractorId,
      threads: [],
      bid: null,
      invitation: null,
    };
    buckets.set(contractorId, created);
    return created;
  };

  for (const thread of threads) {
    ensureBucket(thread.contractorId).threads.push(thread);
  }
  for (const bid of bids) {
    const bucket = ensureBucket(bid.contractorId);
    if (!bucket.bid || bucket.bid.updatedAt.localeCompare(bid.updatedAt) < 0) {
      bucket.bid = bid;
    }
  }
  for (const proposal of proposals) {
    ensureBucket(proposal.contractorId).invitation = proposal;
  }

  const interactions: ProjectInteractionItem[] = [];

  for (const bucket of buckets.values()) {
    const sortThreadsByActivity = [...bucket.threads].sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt),
    );

    const contractorProposals = sessionProposals
      .filter((proposal) => proposal.contractorId === bucket.contractorId)
      .map((proposal) => withCurrentTz(proposal, session.tzVersion));
    const latestProposalGroup = [...contractorProposals]
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .at(0);
    const proposalVersions = latestProposalGroup
      ? contractorProposals
          .filter((proposal) => proposal.proposalGroupId === latestProposalGroup.proposalGroupId)
          .sort(sortProposalsAscending)
      : [];

    const primaryThread =
      (latestProposalGroup
        ? bucket.threads.find((thread) => thread.id === latestProposalGroup.threadId)
        : null) ??
      (bucket.bid ? bucket.threads.find((thread) => thread.id === bucket.bid?.threadId) : null) ??
      (bucket.invitation
        ? bucket.threads.find((thread) => thread.proposalId === bucket.invitation?.id)
        : null) ??
      sortThreadsByActivity[0] ??
      null;

    const threadId =
      primaryThread?.id ??
      bucket.bid?.threadId ??
      `collaboration-invitation-${bucket.invitation?.id ?? bucket.contractorId}`;
    const contractorName =
      bucket.bid?.contractorName ??
      bucket.invitation?.contractorName ??
      primaryThread?.contractorName ??
      bucket.contractorId;
    const contractorHeadline =
      bucket.bid?.contractorHeadline ??
      bucket.invitation?.contractorHeadline ??
      primaryThread?.contractorName ??
      contractorName;

    const contractorSummary = await findContractorSummaryById(bucket.contractorId);
    const contractorFullProfile = contractorSummary
      ? null
      : await findContractorFullProfileById(bucket.contractorId);

    const contractorVerificationStatus =
      contractorSummary?.verificationStatus ??
      bucket.bid?.contractorVerificationStatus ??
      bucket.invitation?.contractorVerificationStatus ??
      'verified_specialist';
    const transactionalReliabilityLevel =
      contractorSummary?.transactionalReputation?.level ??
      bucket.bid?.transactionalReliabilityLevel ??
      contractorFullProfile?.transactionalReputation.level ??
      'no_safe_deals';

    const storedNegotiation = primaryThread
      ? negotiationByThreadId.get(primaryThread.id)
      : undefined;
    const defaultAllowedDealFormat = await resolveProjectAllowedDealFormat(
      session.businessProfileId,
      session.sessionId,
      bucket.contractorId,
    );
    const negotiation =
      storedNegotiation ??
      (primaryThread
        ? buildDefaultNegotiation(primaryThread, session, defaultAllowedDealFormat)
        : buildSyntheticNegotiation(
            threadId,
            session,
            bucket.contractorId,
            defaultAllowedDealFormat,
          ));

    const hasFullTzAccess = await hasContractorFullTzAccess({
      businessProfileId: session.businessProfileId,
      sessionId: session.sessionId,
      contractorId: bucket.contractorId,
    });
    const activeCommercialProposal = pickActiveProposal(proposalVersions);
    const nextAction = deriveNextAction({
      activeProposal: activeCommercialProposal,
      negotiation,
      hasFullTzAccess,
      hasIncomingInteraction: Boolean(bucket.bid ?? bucket.invitation),
    });

    const proposedCostLabel =
      bucket.bid?.proposedCostRub !== null && bucket.bid?.proposedCostRub !== undefined
        ? formatRub(bucket.bid.proposedCostRub)
        : (bucket.invitation?.budgetLabel ?? null);
    const proposedTimelineLabel =
      bucket.bid?.proposedTimelineLabel ??
      (bucket.bid?.proposedTimelineDays ? `${bucket.bid.proposedTimelineDays} дн.` : null) ??
      bucket.invitation?.desiredTimelineLabel ??
      null;

    const lastActivityAt = [
      primaryThread?.updatedAt ?? null,
      bucket.bid?.updatedAt ?? null,
      bucket.invitation?.updatedAt ?? null,
      proposalVersions.at(-1)?.updatedAt ?? null,
      storedNegotiation?.updatedAt ?? null,
    ]
      .filter((value): value is string => typeof value === 'string')
      .sort((left, right) => right.localeCompare(left))
      .at(0);

    interactions.push({
      threadId,
      sessionId: session.sessionId,
      contractorId: bucket.contractorId,
      contractorName,
      contractorHeadline,
      contractorVerificationStatus,
      transactionalReliabilityLevel,
      sources: [
        ...(bucket.bid ? (['marketplace_bid'] as const) : []),
        ...(bucket.invitation ? (['personal_invitation'] as const) : []),
      ],
      bid: bucket.bid,
      invitation: bucket.invitation,
      hasFullTzAccess,
      unifiedStatus: resolveUnifiedStatus({
        bid: bucket.bid,
        invitation: bucket.invitation,
        negotiation,
      }),
      terminationReason:
        bucket.bid?.terminationReason ?? bucket.invitation?.terminationReason ?? null,
      proposedCostLabel,
      proposedTimelineLabel,
      coverLetter: bucket.bid?.coverLetter ?? bucket.invitation?.coverLetter ?? null,
      attachedCaseIds: bucket.bid?.attachedCaseIds ?? [],
      activeCommercialProposal,
      proposalVersions,
      formatNegotiation: negotiation,
      nextAction,
      lastActivityAt: lastActivityAt ?? nowIso(),
    });
  }

  interactions.sort((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));

  const primaryNegotiation =
    [...negotiations]
      .filter((negotiation) => ACTIVE_PRIMARY_LIFECYCLES.includes(negotiation.lifecycleStatus))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .at(0) ?? null;

  return {
    sessionId: session.sessionId,
    projectTitle: session.projectTitle,
    currentTzVersion: session.tzVersion,
    allowedDealFormat: await resolveProjectAllowedDealFormat(
      session.businessProfileId,
      session.sessionId,
    ),
    publicationLifecycle: deriveOrderPublicationLifecycle(order),
    primaryContractorId: primaryNegotiation?.contractorId ?? null,
    activeDealId: primaryNegotiation?.linkedDealId ?? null,
    attentionCount: interactions.filter((item) => item.nextAction.requiresCustomerAttention).length,
    interactions,
    statusHistory: await repository.listStatusHistoryBySessionId(session.sessionId),
  };
}

function buildSyntheticNegotiation(
  threadId: string,
  session: DiagnosticSessionTzInfo,
  contractorId: string,
  allowedDealFormat: AllowedDealFormat,
): CollaborationFormatNegotiation {
  return {
    threadId,
    sessionId: session.sessionId,
    contractorId,
    acceptedProposalVersionId: null,
    acceptedProposalVersion: null,
    tzVersion: session.tzVersion,
    allowedDealFormat,
    safeDealSuggestedByRole: null,
    selectedFormat: null,
    customerConfirmedFormat: false,
    contractorConfirmedFormat: false,
    lifecycleStatus: 'negotiating',
    linkedDealId: null,
    externalWorkStartedAt: null,
    externalWorkCompletedAt: null,
    cancellationReason: null,
    updatedAt: nowIso(),
  };
}

export async function getProjectCollaboration(
  user: AuthUser,
  sessionId: string,
): Promise<ProjectCollaborationOverviewResponse> {
  const session = await requireSession(sessionId);
  await requireCustomerOwnsSession(user, session);
  recordDomainEvent('collaboration', 'project_overview', 'ok');
  return buildOverview(session);
}

export async function getThreadCollaboration(
  user: AuthUser,
  threadId: string,
): Promise<ThreadCollaborationStateResponse> {
  const thread = await requireThread(threadId);
  const session = await requireSession(thread.sessionId);
  await resolveParticipantRole(thread, session, user);
  recordDomainEvent('collaboration', 'thread_state', 'ok');
  return buildThreadState(thread, session);
}

export async function createCommercialProposal(
  user: AuthUser,
  threadId: string,
  input: CreateCommercialProposalRequest,
): Promise<CommercialProposalVersion> {
  const thread = await requireThread(threadId);
  const session = await requireSession(thread.sessionId);
  const role = await resolveParticipantRole(thread, session, user);
  if (role !== 'executor' && (role !== 'customer' || !input.agreement)) {
    throw new AppError('EXECUTOR_ONLY', 'КП формирует только исполнитель', 403);
  }
  if (role === 'customer') {
    await requireCustomerOwnsSession(user, session);
  } else {
    const executor = await resolveExecutorContext(user);
    if (!executor.isApproved) {
      throw new AppError(
        'CONTRACTOR_NOT_VERIFIED',
        'Создание КП доступно только верифицированному исполнителю',
        403,
      );
    }
  }
  if (input.agreement?.format === 'safe_deal') {
    const { startDate, metrics } = input.agreement;
    if (
      metrics.some((metric) => metric.measurementDate <= startDate) ||
      new Set(metrics.map((metric) => metric.name.toLowerCase())).size !== metrics.length
    ) {
      throw new AppError(
        'INVALID_AGREEMENT_METRICS',
        'Укажите разные показатели и даты замеров после начала работ',
        400,
      );
    }
  }
  await assertNoSelfDealingForCollaboration(thread, session);
  if (input.startConditions.includes('custom') && !input.customStartCondition?.trim()) {
    throw new AppError(
      'CUSTOM_START_CONDITION_REQUIRED',
      'Укажите собственное условие начала работ',
      400,
    );
  }

  const repository = getCollaborationRepository();
  const existing = await repository.listProposalsByThreadId(thread.id);
  const maxVersion = existing.reduce((max, proposal) => Math.max(max, proposal.version), 0);
  if (input.expectedVersion !== undefined && input.expectedVersion !== maxVersion) {
    throw new AppError(
      'PROPOSAL_VERSION_OUTDATED',
      'Условия изменились. Откройте актуальную версию',
      409,
    );
  }
  const proposalFormat = input.agreement?.format;
  if (
    proposalFormat === 'external' &&
    (await resolveProjectAllowedDealFormat(
      session.businessProfileId,
      session.sessionId,
      thread.contractorId,
    )) === 'safe_deal_only'
  ) {
    throw new AppError(
      'SAFE_DEAL_ONLY_RESTRICTION',
      'Для проекта разрешена только безопасная сделка',
      409,
    );
  }
  const version = maxVersion + 1;
  const proposalGroupId = existing[0]?.proposalGroupId ?? `proposal-group-${randomUUID()}`;
  const now = nowIso();

  const proposal: CommercialProposalVersion = {
    id: `commercial-proposal-${randomUUID()}`,
    proposalGroupId,
    ...(input.agreement ? { agreement: input.agreement, proposedByRole: role } : {}),
    version,
    sessionId: thread.sessionId,
    threadId: thread.id,
    contractorId: thread.contractorId,
    contractorName: thread.contractorName,
    customerUserId: session.createdByUserId,
    tzVersion: session.tzVersion,
    isTzOutdated: false,
    costRub: input.costRub,
    timelineDays: input.timelineDays,
    deliverableSummary: input.deliverableSummary,
    startConditions: input.startConditions,
    customStartCondition: input.customStartCondition?.trim() || null,
    proposedApproach: input.proposedApproach?.trim() || null,
    additionalExpensesState: input.additionalExpensesState ?? 'none',
    oneTimeExpenses: input.oneTimeExpenses ?? [],
    recurringExpenses: input.recurringExpenses ?? [],
    scopeLimitations: input.scopeLimitations?.trim() || null,
    customerObligations: input.customerObligations?.trim() || null,
    attachmentNames: input.attachmentNames ?? [],
    commissionPreview: calculateSafeDealCommissionPreview(input.costRub),
    status: 'sent',
    customerFeedback: null,
    rejectionOrWithdrawReason: null,
    createdAt: now,
    updatedAt: now,
  };

  const negotiation = await resolveNegotiation(thread, session);
  const dealAlreadyCreated = negotiation.linkedDealId !== null;
  if (input.agreement && dealAlreadyCreated) {
    throw new AppError(
      'AGREEMENT_ALREADY_CONCLUDED',
      'Изменения согласованной сделки подаются в её карточке',
      409,
    );
  }

  const superseded: CommercialProposalVersion[] = [];
  if (!dealAlreadyCreated) {
    for (const current of existing) {
      if (ACTIVE_PROPOSAL_STATUSES.includes(current.status)) {
        const updated = await repository.saveProposal({
          ...current,
          status: 'superseded',
          updatedAt: now,
        });
        superseded.push(updated);
      }
    }
  }

  await repository.saveProposal(proposal);

  const resetConfirmations =
    !dealAlreadyCreated &&
    (negotiation.customerConfirmedFormat || negotiation.contractorConfirmedFormat);
  const nextNegotiation: CollaborationFormatNegotiation = {
    ...negotiation,
    tzVersion: session.tzVersion,
    acceptedProposalVersionId: dealAlreadyCreated ? negotiation.acceptedProposalVersionId : null,
    acceptedProposalVersion: dealAlreadyCreated ? negotiation.acceptedProposalVersion : null,
    selectedFormat: resetConfirmations ? null : negotiation.selectedFormat,
    customerConfirmedFormat: resetConfirmations ? false : negotiation.customerConfirmedFormat,
    contractorConfirmedFormat: resetConfirmations ? false : negotiation.contractorConfirmedFormat,
    lifecycleStatus: dealAlreadyCreated ? negotiation.lifecycleStatus : 'negotiating',
  };
  await saveNegotiation(nextNegotiation, session);

  await appendStatusHistory({
    session,
    threadId: thread.id,
    contractorId: thread.contractorId,
    user,
    actorRole: role,
    actorName: user.fullName,
    eventType: version > 1 ? 'proposal_version_sent' : 'proposal_sent',
    summary:
      version > 1
        ? `${SYSTEM_PARTY[role]} отправил новую версию КП v${version}; предыдущая версия заменена`
        : `${SYSTEM_PARTY[role]} отправил КП v${version}`,
    tzVersion: proposal.tzVersion,
    proposalVersion: proposal.version,
    costRub: proposal.costRub,
    timelineDays: proposal.timelineDays,
  });

  const supersededNote =
    superseded.length > 0
      ? ` Предыдущая версия (v${superseded.map((item) => item.version).join(', v')}) заменена новой версией.`
      : '';
  await postSystemMessage(
    thread.id,
    `${SYSTEM_PARTY[role]} отправил коммерческое предложение v${version}: ${formatRub(proposal.costRub)}, ${proposal.timelineDays} дн.${supersededNote}`,
  );
  recordDomainEvent('collaboration', 'create_proposal', version > 1 ? 'versioned' : 'ok');
  return proposal;
}

export async function withdrawCommercialProposal(
  user: AuthUser,
  proposalId: string,
  input: WithdrawCommercialProposalRequest,
): Promise<CommercialProposalVersion> {
  const repository = getCollaborationRepository();
  const proposal = await repository.findProposalById(proposalId);
  if (!proposal) {
    throw new AppError('PROPOSAL_NOT_FOUND', 'Коммерческое предложение не найдено', 404);
  }
  const thread = await requireThread(proposal.threadId);
  const session = await requireSession(thread.sessionId);
  const role = await resolveParticipantRole(thread, session, user);
  if (role !== 'executor') {
    throw new AppError('EXECUTOR_ONLY', 'Отозвать КП может только исполнитель-автор', 403);
  }
  const executor = await resolveExecutorContext(user);
  if (executor.contractorId !== proposal.contractorId && thread.contractorOwnerUserId !== user.id) {
    throw new AppError('PROPOSAL_NOT_AUTHOR', 'КП принадлежит другому исполнителю', 403);
  }

  const negotiation = await resolveNegotiation(thread, session);
  if (negotiation.linkedDealId) {
    throw new AppError(
      'DEAL_ALREADY_CREATED',
      'Сделка уже оформлена — отзыв коммерческого предложения невозможен',
      409,
    );
  }

  const updated = await repository.saveProposal({
    ...proposal,
    status: 'withdrawn',
    rejectionOrWithdrawReason: input.reason?.trim() || 'Исполнитель отозвал предложение',
    updatedAt: nowIso(),
  });
  await saveNegotiation(
    {
      ...negotiation,
      acceptedProposalVersionId:
        negotiation.acceptedProposalVersionId === proposal.id
          ? null
          : negotiation.acceptedProposalVersionId,
      acceptedProposalVersion:
        negotiation.acceptedProposalVersionId === proposal.id
          ? null
          : negotiation.acceptedProposalVersion,
      lifecycleStatus: 'negotiating',
    },
    session,
  );

  await appendStatusHistory({
    session,
    threadId: thread.id,
    contractorId: thread.contractorId,
    user,
    actorRole: 'executor',
    actorName: user.fullName,
    eventType: 'proposal_withdrawn',
    summary: `Исполнитель отозвал КП v${proposal.version}`,
    tzVersion: proposal.tzVersion,
    proposalVersion: proposal.version,
    costRub: proposal.costRub,
    timelineDays: proposal.timelineDays,
    reason: updated.rejectionOrWithdrawReason,
  });
  await postSystemMessage(
    thread.id,
    `Исполнитель отозвал коммерческое предложение v${proposal.version}. ${updated.rejectionOrWithdrawReason ?? ''}`.trim(),
  );
  recordDomainEvent('collaboration', 'withdraw_proposal', 'ok');
  return updated;
}

export async function reviewCommercialProposal(
  user: AuthUser,
  proposalId: string,
  input: CustomerReviewCommercialProposalRequest,
  authHeader?: string,
): Promise<ThreadCollaborationStateResponse> {
  const repository = getCollaborationRepository();
  const proposal = await repository.findProposalById(proposalId);
  if (!proposal) {
    throw new AppError('PROPOSAL_NOT_FOUND', 'Коммерческое предложение не найдено', 404);
  }
  const thread = await requireThread(proposal.threadId);
  const session = await requireSession(thread.sessionId);
  const role = await resolveParticipantRole(thread, session, user);
  const proposer = proposal.proposedByRole ?? 'executor';
  if (role === 'curator' || role === proposer) {
    throw new AppError('CUSTOMER_ONLY', 'Предложение согласует другая сторона', 403);
  }
  if (role === 'customer') await requireCustomerOwnsSession(user, session);

  if (proposal.status !== 'sent') {
    throw new AppError(
      'PROPOSAL_VERSION_OUTDATED',
      'Версия КП уже неактуальна — запросите актуальную версию у исполнителя',
      409,
    );
  }

  const negotiation = await resolveNegotiation(thread, session);

  if (input.action === 'accept') {
    if (proposal.tzVersion !== session.tzVersion) {
      throw new AppError('PROPOSAL_TZ_OUTDATED', 'ТЗ обновилось, требуется новая версия КП', 409);
    }

    const contractorProfile = await findContractorFullProfileById(proposal.contractorId);
    if (contractorProfile && contractorProfile.verificationStatus !== 'approved') {
      throw new AppError(
        'CONTRACTOR_VERIFICATION_LOST',
        'Исполнитель потерял статус верификации — оформление сотрудничества невозможно',
        409,
      );
    }

    if (proposal.agreement) {
      await concludeCollaboration(
        user,
        role,
        thread,
        session,
        {
          ...negotiation,
          selectedFormat: proposal.agreement.format,
          customerConfirmedFormat: true,
          contractorConfirmedFormat: true,
          acceptedProposalVersionId: proposal.id,
          acceptedProposalVersion: proposal.version,
        },
        proposal,
        input.comment,
        authHeader,
      );
      await repository.saveProposal({ ...proposal, status: 'accepted', updatedAt: nowIso() });
      return buildThreadState(thread, session);
    }

    await assertNoOtherPrimaryCollaboration(session.sessionId, thread.id);

    await repository.saveProposal({
      ...proposal,
      status: 'accepted',
      customerFeedback: input.comment?.trim() || null,
      updatedAt: nowIso(),
    });
    await saveNegotiation(
      {
        ...negotiation,
        acceptedProposalVersionId: proposal.id,
        acceptedProposalVersion: proposal.version,
        tzVersion: session.tzVersion,
        lifecycleStatus: 'commercial_terms_accepted',
      },
      session,
    );

    await appendStatusHistory({
      session,
      threadId: thread.id,
      contractorId: thread.contractorId,
      user,
      actorRole: 'customer',
      actorName: user.fullName,
      eventType: 'proposal_accepted',
      summary: `Заказчик принял коммерческие условия ${formatProposalLabel(proposal)}`,
      tzVersion: proposal.tzVersion,
      proposalVersion: proposal.version,
      costRub: proposal.costRub,
      timelineDays: proposal.timelineDays,
      reason: input.comment?.trim() || null,
    });
    await postSystemMessage(
      thread.id,
      `Заказчик принял коммерческие условия по КП v${proposal.version}. Переход к выбору формата сотрудничества.`,
    );
    recordDomainEvent('collaboration', 'review_proposal', 'accepted');
    return buildThreadState(thread, session);
  }

  if (input.action === 'request_changes') {
    await repository.saveProposal({
      ...proposal,
      status: 'changes_requested',
      customerFeedback: input.comment?.trim() || null,
      updatedAt: nowIso(),
    });
    await saveNegotiation(
      {
        ...negotiation,
        acceptedProposalVersionId: null,
        acceptedProposalVersion: null,
        lifecycleStatus: 'negotiating',
      },
      session,
    );
    await appendStatusHistory({
      session,
      threadId: thread.id,
      contractorId: thread.contractorId,
      user,
      actorRole: role,
      actorName: user.fullName,
      eventType: 'proposal_changes_requested',
      summary: `${SYSTEM_PARTY[role]} запросил изменения КП v${proposal.version}`,
      tzVersion: proposal.tzVersion,
      proposalVersion: proposal.version,
      costRub: proposal.costRub,
      timelineDays: proposal.timelineDays,
      reason: input.comment?.trim() || null,
    });
    await postSystemMessage(
      thread.id,
      `${SYSTEM_PARTY[role]} запросил изменения по КП v${proposal.version}${input.comment ? `: ${input.comment}` : '.'}`,
    );
    recordDomainEvent('collaboration', 'review_proposal', 'changes_requested');
    return buildThreadState(thread, session);
  }

  await repository.saveProposal({
    ...proposal,
    status: 'rejected',
    rejectionOrWithdrawReason:
      input.comment?.trim() || `${SYSTEM_PARTY[role]} отклонил предложение`,
    updatedAt: nowIso(),
  });
  await saveNegotiation(
    {
      ...negotiation,
      acceptedProposalVersionId: null,
      acceptedProposalVersion: null,
      lifecycleStatus: 'negotiating',
    },
    session,
  );
  await appendStatusHistory({
    session,
    threadId: thread.id,
    contractorId: thread.contractorId,
    user,
    actorRole: role,
    actorName: user.fullName,
    eventType: 'proposal_rejected',
    summary: `${SYSTEM_PARTY[role]} отклонил КП v${proposal.version}`,
    tzVersion: proposal.tzVersion,
    proposalVersion: proposal.version,
    costRub: proposal.costRub,
    timelineDays: proposal.timelineDays,
    reason: input.comment?.trim() || null,
  });
  await postSystemMessage(
    thread.id,
    `${SYSTEM_PARTY[role]} отклонил КП v${proposal.version}${input.comment ? `: ${input.comment}` : '.'}`,
  );
  recordDomainEvent('collaboration', 'review_proposal', 'rejected');
  return buildThreadState(thread, session);
}

export async function suggestSafeDealInThread(
  user: AuthUser,
  threadId: string,
  input: SuggestSafeDealInThreadRequest,
): Promise<ThreadCollaborationStateResponse> {
  const thread = await requireThread(threadId);
  const session = await requireSession(thread.sessionId);
  const role = await resolveParticipantRole(thread, session, user);
  if (role !== 'customer' && role !== 'executor') {
    throw new AppError(
      'COLLABORATION_NOT_PARTICIPANT',
      'Предложить безопасную сделку может только сторона переговоров',
      403,
    );
  }

  const negotiation = await resolveNegotiation(thread, session);
  await saveNegotiation(
    {
      ...negotiation,
      safeDealSuggestedByRole: role,
    },
    session,
  );

  await appendStatusHistory({
    session,
    threadId: thread.id,
    contractorId: thread.contractorId,
    user,
    actorRole: role,
    actorName: user.fullName,
    eventType: 'safe_deal_suggested',
    summary: `${SYSTEM_PARTY[role]} предложил провести безопасную сделку`,
    tzVersion: session.tzVersion,
    reason: input.note?.trim() || null,
  });
  await postSystemMessage(
    thread.id,
    `${SYSTEM_PARTY[role]} предложил провести безопасную сделку с сопровождением Ассоциации.${input.note ? ` Комментарий: ${input.note}` : ''}`,
  );
  recordDomainEvent('collaboration', 'suggest_safe_deal', role);
  return buildThreadState(thread, session);
}

export async function selectCollaborationFormat(
  user: AuthUser,
  threadId: string,
  input: CustomerSelectCollaborationFormatRequest,
): Promise<ThreadCollaborationStateResponse> {
  const thread = await requireThread(threadId);
  const session = await requireSession(thread.sessionId);
  const role = await resolveParticipantRole(thread, session, user);
  if (role !== 'customer') {
    throw new AppError('CUSTOMER_ONLY', 'Формат сотрудничества выбирает заказчик', 403);
  }
  await requireCustomerOwnsSession(user, session);
  await assertNoSelfDealingForCollaboration(thread, session);

  const repository = getCollaborationRepository();
  const negotiation = await resolveNegotiation(thread, session);
  const acceptedProposal = negotiation.acceptedProposalVersionId
    ? await repository.findProposalById(negotiation.acceptedProposalVersionId)
    : null;
  if (acceptedProposal?.status !== 'accepted') {
    throw new AppError(
      'PROPOSAL_NOT_ACCEPTED',
      'Сначала примите актуальную версию коммерческого предложения',
      409,
    );
  }
  if (acceptedProposal.tzVersion !== session.tzVersion) {
    throw new AppError('PROPOSAL_TZ_OUTDATED', 'ТЗ обновилось, требуется новая версия КП', 409);
  }

  const projectFormat = await resolveProjectAllowedDealFormat(
    session.businessProfileId,
    session.sessionId,
    thread.contractorId,
  );
  const overrideApplied =
    input.format === 'external' &&
    projectFormat === 'safe_deal_only' &&
    negotiation.allowedDealFormat !== 'any';

  if (overrideApplied && !input.allowExternalOverride) {
    throw new AppError(
      'SAFE_DEAL_ONLY_RESTRICTION',
      'Для заказа задан формат только безопасной сделки; явно снимите ограничение перед выбором внешней сделки',
      409,
    );
  }

  const nextNegotiation: CollaborationFormatNegotiation = {
    ...negotiation,
    allowedDealFormat: overrideApplied ? 'any' : negotiation.allowedDealFormat,
    selectedFormat: input.format,
    customerConfirmedFormat: true,
    contractorConfirmedFormat: false,
    lifecycleStatus: 'awaiting_format_confirmation',
  };
  await saveNegotiation(nextNegotiation, session);

  const restrictionNote = overrideApplied
    ? ` Ограничение «${allowedDealFormatLabel('safe_deal_only')}» снято заказчиком.`
    : '';
  await appendStatusHistory({
    session,
    threadId: thread.id,
    contractorId: thread.contractorId,
    user,
    actorRole: 'customer',
    actorName: user.fullName,
    eventType: 'format_selected',
    summary: `Заказчик выбрал формат «${DEAL_FORMAT_LABELS[input.format]}» и ожидает подтверждения исполнителя`,
    tzVersion: session.tzVersion,
    proposalVersion: acceptedProposal.version,
    costRub: acceptedProposal.costRub,
    timelineDays: acceptedProposal.timelineDays,
    dealFormat: input.format,
    reason: input.note?.trim() || null,
  });
  await postSystemMessage(
    thread.id,
    `Заказчик выбрал формат «${DEAL_FORMAT_LABELS[input.format]}» и ожидает подтверждения исполнителя.${restrictionNote}`,
  );
  recordDomainEvent('collaboration', 'select_format', input.format);
  return buildThreadState(thread, session);
}

async function concludeCollaboration(
  user: AuthUser,
  role: 'customer' | 'executor',
  thread: StoredOrderThread,
  session: DiagnosticSessionTzInfo,
  negotiation: CollaborationFormatNegotiation,
  acceptedProposal: CommercialProposalVersion,
  note?: string,
  authHeader?: string,
): Promise<void> {
  if (!negotiation.selectedFormat || negotiation.linkedDealId) {
    throw new AppError('AGREEMENT_ALREADY_CONCLUDED', 'Проверьте актуальные условия сделки', 409);
  }
  const projectFormat = await resolveProjectAllowedDealFormat(
    session.businessProfileId,
    session.sessionId,
    thread.contractorId,
  );
  if (
    negotiation.selectedFormat === 'external' &&
    projectFormat === 'safe_deal_only' &&
    negotiation.allowedDealFormat !== 'any'
  ) {
    throw new AppError(
      'SAFE_DEAL_ONLY_RESTRICTION',
      'Для заказа задан формат только безопасной сделки; явно снимите ограничение перед выбором внешней сделки',
      409,
    );
  }

  await assertNoOtherPrimaryCollaboration(session.sessionId, thread.id);

  const deal = await createDealFromAgreedCollaboration({
    actingUser: user,
    authHeader,
    sessionId: thread.sessionId,
    contractorId: thread.contractorId,
    threadId: thread.id,
    sourceOrderId: thread.orderId,
    sourceProposalId: thread.proposalId,
    sourceBidId: thread.bidId,
    format: negotiation.selectedFormat,
    commercialProposal: acceptedProposal,
  });

  const lifecycleStatus: CollaborationLifecycleStatus =
    negotiation.selectedFormat === 'safe_deal'
      ? 'safe_deal_onboarding'
      : 'external_collaboration_agreed';

  await saveNegotiation(
    {
      ...negotiation,
      contractorConfirmedFormat: true,
      linkedDealId: deal.id,
      lifecycleStatus,
      cancellationReason: null,
    },
    session,
  );

  await applyPrimaryContractorSelectionOnMatching({
    businessProfileId: session.businessProfileId,
    sessionId: session.sessionId,
    primaryContractorId: thread.contractorId,
    closeOrder: true,
    dealId: deal.id,
    threadId: thread.id,
  });

  await appendStatusHistory({
    session,
    threadId: thread.id,
    contractorId: thread.contractorId,
    user,
    actorRole: role,
    actorName: user.fullName,
    eventType: 'format_confirmed',
    summary: `${SYSTEM_PARTY[role]} подтвердил формат «${DEAL_FORMAT_LABELS[negotiation.selectedFormat]}»; сделка ${deal.id} оформлена`,
    tzVersion: session.tzVersion,
    proposalVersion: acceptedProposal.version,
    costRub: acceptedProposal.costRub,
    timelineDays: acceptedProposal.timelineDays,
    dealFormat: negotiation.selectedFormat,
    reason: note?.trim() || null,
  });
  await postSystemMessage(
    thread.id,
    `${SYSTEM_PARTY[role]} подтвердил формат «${DEAL_FORMAT_LABELS[negotiation.selectedFormat]}». Условия КП перенесены в сделку ${deal.id}, публикация заказа закрыта.`,
    deal.id,
  );
  recordDomainEvent(
    'collaboration',
    'confirm_format',
    negotiation.selectedFormat === 'safe_deal' ? 'safe_deal' : 'external',
  );
}

export async function respondToCollaborationFormat(
  user: AuthUser,
  threadId: string,
  input: {
    action: 'confirm' | 'propose_other_format' | 'return_to_negotiation' | 'decline';
    proposedFormat?: 'external' | 'safe_deal';
    note?: string;
  },
): Promise<ThreadCollaborationStateResponse> {
  const thread = await requireThread(threadId);
  const session = await requireSession(thread.sessionId);
  const role = await resolveParticipantRole(thread, session, user);
  if (role !== 'executor') {
    throw new AppError('EXECUTOR_ONLY', 'Ответ на формат сделки даёт исполнитель', 403);
  }
  const executor = await resolveExecutorContext(user);
  if (executor.contractorId !== thread.contractorId && thread.contractorOwnerUserId !== user.id) {
    throw new AppError(
      'COLLABORATION_NOT_PARTICIPANT',
      'Ответить может только исполнитель этой переписки',
      403,
    );
  }

  const repository = getCollaborationRepository();
  const negotiation = await resolveNegotiation(thread, session);
  if (!negotiation.selectedFormat || !negotiation.customerConfirmedFormat) {
    throw new AppError('FORMAT_NOT_SELECTED', 'Заказчик ещё не выбрал формат сотрудничества', 409);
  }

  if (input.action === 'confirm') {
    const acceptedProposal = negotiation.acceptedProposalVersionId
      ? await repository.findProposalById(negotiation.acceptedProposalVersionId)
      : null;
    if (acceptedProposal?.status !== 'accepted') {
      throw new AppError(
        'PROPOSAL_VERSION_OUTDATED',
        'Принятая версия КП больше неактуальна — запросите новую версию',
        409,
      );
    }
    if (acceptedProposal.tzVersion !== session.tzVersion) {
      throw new AppError('PROPOSAL_TZ_OUTDATED', 'ТЗ обновилось, требуется новая версия КП', 409);
    }

    await concludeCollaboration(
      user,
      'executor',
      thread,
      session,
      negotiation,
      acceptedProposal,
      input.note,
    );
    return buildThreadState(thread, session);
  }

  if (input.action === 'propose_other_format') {
    const proposedFormat = input.proposedFormat;
    if (!proposedFormat) {
      throw new AppError(
        'FORMAT_NOT_PROVIDED',
        'Укажите формат сотрудничества, который предлагает исполнитель',
        400,
      );
    }
    const projectFormat = await resolveProjectAllowedDealFormat(
      session.businessProfileId,
      session.sessionId,
      thread.contractorId,
    );
    if (
      proposedFormat === 'external' &&
      projectFormat === 'safe_deal_only' &&
      negotiation.allowedDealFormat !== 'any'
    ) {
      throw new AppError(
        'SAFE_DEAL_ONLY_RESTRICTION',
        'Для заказа задан формат только безопасной сделки; явно снимите ограничение перед выбором внешней сделки',
        409,
      );
    }

    await saveNegotiation(
      {
        ...negotiation,
        selectedFormat: proposedFormat,
        customerConfirmedFormat: false,
        contractorConfirmedFormat: false,
        lifecycleStatus: 'commercial_terms_accepted',
      },
      session,
    );
    await appendStatusHistory({
      session,
      threadId: thread.id,
      contractorId: thread.contractorId,
      user,
      actorRole: 'executor',
      actorName: user.fullName,
      eventType: 'format_other_proposed',
      summary: `Исполнитель предложил другой формат «${DEAL_FORMAT_LABELS[proposedFormat]}»`,
      tzVersion: session.tzVersion,
      dealFormat: proposedFormat,
      reason: input.note?.trim() || null,
    });
    await postSystemMessage(
      thread.id,
      `Исполнитель предложил другой формат «${DEAL_FORMAT_LABELS[proposedFormat]}» и ожидает решения заказчика.${input.note ? ` Комментарий: ${input.note}` : ''}`,
    );
    recordDomainEvent('collaboration', 'propose_other_format', proposedFormat);
    return buildThreadState(thread, session);
  }

  if (input.action === 'return_to_negotiation') {
    await saveNegotiation(
      {
        ...negotiation,
        selectedFormat: null,
        customerConfirmedFormat: false,
        contractorConfirmedFormat: false,
        lifecycleStatus: 'negotiating',
      },
      session,
    );
    await appendStatusHistory({
      session,
      threadId: thread.id,
      contractorId: thread.contractorId,
      user,
      actorRole: 'executor',
      actorName: user.fullName,
      eventType: 'format_returned_to_negotiation',
      summary: 'Стороны вернулись к обсуждению коммерческих условий',
      tzVersion: session.tzVersion,
      reason: input.note?.trim() || null,
    });
    await postSystemMessage(
      thread.id,
      `Исполнитель вернул переговоры к обсуждению коммерческих условий.${input.note ? ` Комментарий: ${input.note}` : ''}`,
    );
    recordDomainEvent('collaboration', 'return_to_negotiation', 'ok');
    return buildThreadState(thread, session);
  }

  await saveNegotiation(
    {
      ...negotiation,
      customerConfirmedFormat: false,
      contractorConfirmedFormat: false,
      lifecycleStatus: 'cancelled',
      cancellationReason: input.note?.trim() || 'Исполнитель отказался от сотрудничества',
    },
    session,
  );
  await appendStatusHistory({
    session,
    threadId: thread.id,
    contractorId: thread.contractorId,
    user,
    actorRole: 'executor',
    actorName: user.fullName,
    eventType: 'collaboration_declined',
    summary: 'Исполнитель отказался от сотрудничества',
    tzVersion: session.tzVersion,
    reason: input.note?.trim() || null,
  });
  await postSystemMessage(
    thread.id,
    `Исполнитель отказался от сотрудничества.${input.note ? ` Причина: ${input.note}` : ''}`,
  );
  recordDomainEvent('collaboration', 'confirm_format', 'declined');
  return buildThreadState(thread, session);
}

export async function reopenUnfundedAgreement(
  user: AuthUser,
  threadId: string,
  reason: string,
): Promise<ThreadCollaborationStateResponse> {
  const thread = await requireThread(threadId);
  const session = await requireSession(thread.sessionId);
  const role = await resolveParticipantRole(thread, session, user);
  if (role === 'curator') {
    throw new AppError(
      'COLLABORATION_NOT_PARTICIPANT',
      'Пересогласование доступно сторонам сделки',
      403,
    );
  }
  const negotiation = await resolveNegotiation(thread, session);
  if (negotiation.lifecycleStatus !== 'safe_deal_onboarding' || !negotiation.linkedDealId) {
    throw new AppError(
      'AGREEMENT_NOT_REOPENABLE',
      'Пересогласование доступно до резервирования средств',
      409,
    );
  }
  const repository = getCollaborationRepository();
  const proposal = negotiation.acceptedProposalVersionId
    ? await repository.findProposalById(negotiation.acceptedProposalVersionId)
    : null;
  if (!proposal?.agreement) {
    throw new AppError('AGREEMENT_NOT_REOPENABLE', 'Согласованный оффер не найден', 409);
  }
  await cancelUnstartedDealForSearchResumption(negotiation.linkedDealId);
  await repository.saveProposal({
    ...proposal,
    status: 'changes_requested',
    customerFeedback: reason,
    updatedAt: nowIso(),
  });
  await saveNegotiation(
    {
      ...negotiation,
      linkedDealId: null,
      acceptedProposalVersionId: null,
      acceptedProposalVersion: null,
      customerConfirmedFormat: false,
      contractorConfirmedFormat: false,
      selectedFormat: null,
      lifecycleStatus: 'negotiating',
    },
    session,
  );
  await appendStatusHistory({
    session,
    threadId,
    contractorId: thread.contractorId,
    user,
    actorRole: role,
    actorName: user.fullName,
    eventType: 'agreement_reopened',
    summary: 'Оффер возвращён на пересогласование',
    tzVersion: session.tzVersion,
    proposalVersion: proposal.version,
    reason,
  });
  recordDomainEvent('collaboration', 'reopen_agreement', 'ok');
  return buildThreadState(thread, session);
}

export async function markExternalCollaborationMilestone(
  user: AuthUser,
  threadId: string,
  input: MarkExternalCollaborationMilestoneRequest,
): Promise<ThreadCollaborationStateResponse> {
  const thread = await requireThread(threadId);
  const session = await requireSession(thread.sessionId);
  const role = await resolveParticipantRole(thread, session, user);
  if (role !== 'customer' && role !== 'executor') {
    throw new AppError(
      'COLLABORATION_NOT_PARTICIPANT',
      'Отметить этап внешней сделки может только сторона сотрудничества',
      403,
    );
  }

  const negotiation = await resolveNegotiation(thread, session);
  if (
    negotiation.selectedFormat !== 'external' ||
    !negotiation.linkedDealId ||
    (negotiation.lifecycleStatus !== 'external_collaboration_agreed' &&
      negotiation.lifecycleStatus !== 'in_progress')
  ) {
    throw new AppError(
      'EXTERNAL_COLLABORATION_REQUIRED',
      'Согласованная внешняя сделка не найдена',
      409,
    );
  }

  if (input.milestone === 'request_completion' || input.milestone === 'confirm_completion') {
    if (negotiation.externalWorkCompletedAt) return buildThreadState(thread, session);
    const requester = negotiation.externalCompletionRequestedBy;
    if (input.milestone === 'confirm_completion' && (!requester || requester === role)) {
      throw new AppError(
        'EXTERNAL_COMPLETION_NOT_PENDING',
        'Завершение подтверждает другая сторона',
        409,
      );
    }
    if (input.milestone === 'request_completion' && requester)
      return buildThreadState(thread, session);
    const completed = input.milestone === 'confirm_completion';
    const now = nowIso();
    if (completed) await completeExternalProjectDeal(user, negotiation.linkedDealId);
    await saveNegotiation(
      {
        ...negotiation,
        externalCompletionRequestedBy: completed ? null : role,
        externalWorkCompletedAt: completed ? now : null,
      },
      session,
    );
    await appendStatusHistory({
      session,
      threadId,
      contractorId: thread.contractorId,
      user,
      actorRole: role,
      actorName: user.fullName,
      eventType: completed ? 'external_work_completed' : 'external_completion_requested',
      summary: completed
        ? 'Завершение внешней сделки подтверждено'
        : 'Запрошено завершение внешней сделки',
      tzVersion: session.tzVersion,
      dealFormat: 'external',
      reason: input.note,
    });
    return buildThreadState(thread, session);
  }

  const now = nowIso();
  if (input.milestone === 'work_started') {
    await saveNegotiation(
      {
        ...negotiation,
        externalWorkStartedAt: negotiation.externalWorkStartedAt ?? now,
        lifecycleStatus: 'in_progress',
      },
      session,
    );
    await appendStatusHistory({
      session,
      threadId: thread.id,
      contractorId: thread.contractorId,
      user,
      actorRole: role,
      actorName: user.fullName,
      eventType: 'external_work_started',
      summary: 'Стороны отметили старт работ по внешней сделке',
      tzVersion: session.tzVersion,
      dealFormat: 'external',
      reason: input.note?.trim() || null,
    });
    await postSystemMessage(
      thread.id,
      `Старт работ по внешней сделке отмечен (${SYSTEM_PARTY[role]}).${input.note ? ` Комментарий: ${input.note}` : ''}`,
      negotiation.linkedDealId,
    );
    recordDomainEvent('collaboration', 'external_milestone', 'work_started');
  } else {
    if (!negotiation.externalWorkStartedAt) {
      throw new AppError(
        'EXTERNAL_WORK_NOT_STARTED',
        'Сначала отметьте старт работ по внешней сделке',
        409,
      );
    }
    await saveNegotiation(
      {
        ...negotiation,
        externalWorkCompletedAt: now,
      },
      session,
    );
    await appendStatusHistory({
      session,
      threadId: thread.id,
      contractorId: thread.contractorId,
      user,
      actorRole: role,
      actorName: user.fullName,
      eventType: 'external_work_completed',
      summary:
        'Стороны отметили завершение внешней сделки (без транзакционной репутации платформы)',
      tzVersion: session.tzVersion,
      dealFormat: 'external',
      reason: input.note?.trim() || null,
    });
    await postSystemMessage(
      thread.id,
      `Завершение внешней сделки отмечено (${SYSTEM_PARTY[role]}). Такая сделка не формирует транзакционную репутацию и верифицированные метрики платформы.${input.note ? ` Комментарий: ${input.note}` : ''}`,
      negotiation.linkedDealId,
    );
    recordDomainEvent('collaboration', 'external_milestone', 'work_completed');
  }

  return buildThreadState(thread, session);
}

export async function resumeProjectSearch(
  user: AuthUser,
  sessionId: string,
  input: ResumeProjectSearchRequest,
): Promise<ProjectCollaborationOverviewResponse> {
  const session = await requireSession(sessionId);
  await requireCustomerOwnsSession(user, session);

  const repository = getCollaborationRepository();
  const negotiations = await repository.listNegotiationsBySessionId(session.sessionId);
  if (negotiations.some((negotiation) => negotiation.lifecycleStatus === 'in_progress')) {
    throw new AppError(
      'COLLABORATION_IN_PROGRESS',
      'Работы уже начаты — используйте регламент прекращения сделки',
      409,
    );
  }

  const active = [...negotiations]
    .filter(
      (negotiation) =>
        negotiation.lifecycleStatus === 'safe_deal_onboarding' ||
        negotiation.lifecycleStatus === 'external_collaboration_agreed',
    )
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .at(0);
  if (!active) {
    throw new AppError(
      'COLLABORATION_NOT_ACTIVE',
      'Нет активного выбора исполнителя для отмены',
      409,
    );
  }

  const cancellationReason = input.reason?.trim() || 'Заказчик возобновил поиск исполнителя';

  if (active.linkedDealId) {
    await cancelUnstartedDealForSearchResumption(active.linkedDealId);
  }

  await saveNegotiation(
    {
      ...active,
      customerConfirmedFormat: false,
      contractorConfirmedFormat: false,
      lifecycleStatus: 'cancelled',
      cancellationReason,
    },
    session,
  );

  await resumeProjectSearchOnMatching({
    businessProfileId: session.businessProfileId,
    sessionId: session.sessionId,
    cancelledContractorId: active.contractorId,
    reopenMarketplaceOrder: input.reopenMarketplaceOrder,
  });

  await appendStatusHistory({
    session,
    threadId: active.threadId,
    contractorId: active.contractorId,
    user,
    actorRole: 'customer',
    actorName: user.fullName,
    eventType: 'search_resumed',
    summary: 'Заказчик отменил выбор исполнителя и возобновил поиск',
    tzVersion: session.tzVersion,
    dealFormat: active.selectedFormat,
    reason: cancellationReason,
  });
  await postSystemMessage(
    active.threadId,
    `Заказчик отменил выбор исполнителя и возобновил поиск. Причина: ${cancellationReason}`,
  );
  recordDomainEvent('collaboration', 'resume_search', 'ok');
  return buildOverview(session);
}

// Session ownership is checked by the customer dashboard before loading its events.
export function listProjectCollaborationEvents(sessionId: string) {
  return getCollaborationRepository().listStatusHistoryBySessionId(sessionId);
}

import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import { AppError } from '@api/core/errors';
import { subscribeMatchingInvalidation } from '@api/core/matching-invalidation';
import type {
  AllowedDealFormat,
  CollaborationProposal,
  CollaborationProposalStatus,
  CollaborationProposalTzSnapshot,
  ContractorSummary,
  ContractorVerificationStatus,
  DesiredTimeline,
  MarketplaceOrder,
  MatchingCandidate,
  MatchingRun,
  OrderBid,
  OrderChatMessage,
  OrderChatThread,
} from '@app/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  type CollaborationProposalRow,
  collaborationProposals,
  type ExecutorProposalInboxMetadata,
  executorProposalInbox,
  type MarketplaceOrderBidRow,
  type MarketplaceOrderRow,
  type MatchingCandidateRow,
  type MatchingRunRow,
  marketplaceOrderBids,
  marketplaceOrders,
  matchingCandidates,
  matchingCaseEmbeddings,
  matchingContractors,
  matchingRuns,
  type OrderChatThreadRow,
  orderChatThreads,
} from './matching.schema';
import {
  CATALOGUE_CONTRACTORS,
  DEFAULT_CONTRACTORS,
  DEFAULT_MARKETPLACE_ORDERS,
  DEFAULT_SEED_COLLABORATION_PROPOSALS,
  DEFAULT_SEED_INBOX_METADATA,
  DEFAULT_SEED_ORDER_THREADS,
  type SeedCollaborationProposal,
} from './matching.seed';

export interface CreateCollaborationProposalInput {
  sessionId: string;
  businessProfileId: string;
  businessRequestId: string;
  createdByUserId: string;
  contractorId: string;
  contractorName: string;
  contractorHeadline: string;
  contractorVerificationStatus: ContractorVerificationStatus;
  status: CollaborationProposalStatus;
  approvedTzSnapshot: CollaborationProposalTzSnapshot;
  customerNote: string | null;
  desiredTimeline: DesiredTimeline;
  desiredTimelineLabel: string;
  budgetLabel: string;
  definedBudgetRub: number | null;
  coverLetter: string | null;
  allowedDealFormat?: AllowedDealFormat;
  grantFullTzAccess?: boolean;
  terminationReason?: string | null;
}

export interface UpdateCollaborationProposalPatch {
  status?: CollaborationProposalStatus;
  approvedTzSnapshot?: CollaborationProposalTzSnapshot;
  customerNote?: string | null;
  desiredTimeline?: DesiredTimeline;
  desiredTimelineLabel?: string;
  budgetLabel?: string;
  definedBudgetRub?: number | null;
  coverLetter?: string | null;
  allowedDealFormat?: AllowedDealFormat;
  grantFullTzAccess?: boolean;
  terminationReason?: string | null;
}

function bidHistoryEntry(bid: OrderBid): NonNullable<OrderBid['statusHistory']>[number] {
  return {
    status: bid.status,
    at: bid.updatedAt,
    tzVersion: bid.tzVersion,
    coverLetter: bid.coverLetter,
    proposedCostRub: bid.proposedCostRub,
    proposedCostMinRub: bid.proposedCostMinRub,
    proposedCostMaxRub: bid.proposedCostMaxRub,
    proposedTimelineDays: bid.proposedTimelineDays,
    attachedCaseIds: bid.attachedCaseIds,
  };
}

function withBidHistory(bid: OrderBid, previous?: OrderBid | null): OrderBid {
  const history = previous?.statusHistory ?? (previous ? [bidHistoryEntry(previous)] : []);
  const next = bidHistoryEntry(bid);
  const latest = history.at(-1);
  return {
    ...bid,
    statusHistory:
      latest && JSON.stringify({ ...latest, at: next.at }) === JSON.stringify(next)
        ? history
        : [...history, next],
  };
}

function selectMarketplaceWinner(
  order: MarketplaceOrder | undefined,
  bids: OrderBid[],
  winner: OrderBid,
  tzVersion: number,
) {
  const current = bids.find((bid) => bid.id === winner.id);
  if (order?.status === 'contractor_selected' && current?.status === 'selected') {
    return { order, bids: [], winner: current };
  }
  const selectable = (bid: OrderBid) =>
    ['sent', 'under_review', 'in_discussion'].includes(bid.status);
  if (
    !order ||
    !current ||
    !selectable(current) ||
    !['open', 'in_negotiation'].includes(order.status) ||
    ['paused', 'draft', 'closed'].includes(order.publicationLifecycle ?? '') ||
    order.approvedTzSnapshot.version !== tzVersion
  ) {
    throw new AppError(
      'ORDER_NOT_OPEN',
      'Выбор исполнителя доступен для актуальной публикации',
      409,
    );
  }
  const updatedWinner = withBidHistory(
    { ...current, status: 'selected', updatedAt: winner.updatedAt },
    current,
  );
  const otherBids = bids
    .filter((bid) => bid.id !== winner.id && selectable(bid))
    .map((bid) =>
      withBidHistory(
        { ...bid, status: 'other_contractor_selected', updatedAt: winner.updatedAt },
        bid,
      ),
    );
  return {
    order: {
      ...order,
      status: 'contractor_selected',
      publicationLifecycle: 'paused',
      updatedAt: winner.updatedAt,
    } satisfies MarketplaceOrder,
    bids: [updatedWinner, ...otherBids],
    winner: updatedWinner,
  };
}

export type StoredOrderChatThread = OrderChatThread & { contractorOwnerUserId: string | null };

export interface MatchingRunWithCandidates {
  run: MatchingRun;
  candidates: MatchingCandidate[];
}

export interface MatchingRepository {
  listContractors(): Promise<ContractorSummary[]>;
  listCaseEmbeddings(): Promise<Map<string, number[]>>;
  findContractorById(contractorId: string): Promise<ContractorSummary | null>;
  listProposalsBySessionId(
    businessProfileId: string,
    sessionId: string,
  ): Promise<CollaborationProposal[]>;
  listProposalsByContractorId(contractorId: string): Promise<CollaborationProposal[]>;
  findProposalById(proposalId: string): Promise<CollaborationProposal | null>;
  findProposalBySessionAndContractor(
    businessProfileId: string,
    sessionId: string,
    contractorId: string,
  ): Promise<CollaborationProposal | null>;
  createProposal(input: CreateCollaborationProposalInput): Promise<CollaborationProposal>;
  updateProposal(
    proposalId: string,
    patch: UpdateCollaborationProposalPatch,
  ): Promise<CollaborationProposal>;
  listMarketplaceOrders(): Promise<MarketplaceOrder[]>;
  findMarketplaceOrderById(orderId: string): Promise<MarketplaceOrder | null>;
  findMarketplaceOrderBySessionId(sessionId: string): Promise<MarketplaceOrder | null>;
  saveMarketplaceOrder(order: MarketplaceOrder): Promise<MarketplaceOrder>;
  listOrderBids(): Promise<OrderBid[]>;
  listOrderBidsByOrderId(orderId: string): Promise<OrderBid[]>;
  listOrderBidsBySessionId(sessionId: string): Promise<OrderBid[]>;
  listOrderBidsByContractorId(contractorId: string): Promise<OrderBid[]>;
  findOrderBidById(bidId: string): Promise<OrderBid | null>;
  saveOrderBid(bid: OrderBid): Promise<OrderBid>;
  selectOrderBid(bid: OrderBid, tzVersion: number): Promise<OrderBid>;
  listOrderThreads(): Promise<StoredOrderChatThread[]>;
  findOrderThreadById(threadId: string): Promise<StoredOrderChatThread | null>;
  findOrderThreadByBidId(bidId: string): Promise<StoredOrderChatThread | null>;
  findOrderThreadByProposalId(proposalId: string): Promise<StoredOrderChatThread | null>;
  findOrderThreadBySessionAndContractor(
    sessionId: string,
    contractorId: string,
  ): Promise<StoredOrderChatThread | null>;
  saveOrderThread(thread: StoredOrderChatThread): Promise<StoredOrderChatThread>;
  appendOrderThreadMessage(
    threadId: string,
    message: OrderChatMessage,
  ): Promise<StoredOrderChatThread>;
  listExecutorProposalInbox(contractorId: string): Promise<ExecutorProposalInboxMetadata[]>;
  findExecutorProposalInboxByProposalId(
    proposalId: string,
  ): Promise<ExecutorProposalInboxMetadata | null>;
  saveExecutorProposalInbox(
    item: ExecutorProposalInboxMetadata,
  ): Promise<ExecutorProposalInboxMetadata>;
  saveMatchingRunWithCandidates(
    run: MatchingRun,
    candidates: MatchingCandidate[],
  ): Promise<MatchingRunWithCandidates>;
  findLatestMatchingRunByProjectId(projectId: string): Promise<MatchingRunWithCandidates | null>;
  findMatchingRunById(runId: string): Promise<MatchingRunWithCandidates | null>;
  markMatchingRunsOutdatedByProject(projectId: string, reason: string): Promise<number>;
  markMatchingRunsOutdatedByContractor(
    contractorId: string,
    reason: string,
    includeAllCompleted?: boolean,
  ): Promise<number>;
  markMatchingRunOutdatedById(runId: string, reason: string): Promise<MatchingRun | null>;
}

type StoredCollaborationProposal = CollaborationProposal & { createdByUserId: string };

function toPublicProposal(proposal: StoredCollaborationProposal): CollaborationProposal {
  return {
    id: proposal.id,
    sessionId: proposal.sessionId,
    businessProfileId: proposal.businessProfileId,
    businessRequestId: proposal.businessRequestId,
    contractorId: proposal.contractorId,
    contractorName: proposal.contractorName,
    contractorHeadline: proposal.contractorHeadline,
    contractorVerificationStatus: proposal.contractorVerificationStatus,
    status: proposal.status,
    statusHistory: proposal.statusHistory ?? [
      {
        status: proposal.status,
        at: proposal.updatedAt,
        tzVersion: proposal.approvedTzSnapshot.version,
      },
    ],
    approvedTzSnapshot: proposal.approvedTzSnapshot,
    customerNote: proposal.customerNote,
    desiredTimeline: proposal.desiredTimeline,
    desiredTimelineLabel: proposal.desiredTimelineLabel,
    budgetLabel: proposal.budgetLabel,
    definedBudgetRub: proposal.definedBudgetRub,
    coverLetter: proposal.coverLetter,
    ...(proposal.allowedDealFormat !== undefined
      ? { allowedDealFormat: proposal.allowedDealFormat }
      : {}),
    ...(proposal.grantFullTzAccess !== undefined
      ? { grantFullTzAccess: proposal.grantFullTzAccess }
      : {}),
    ...(proposal.terminationReason !== undefined
      ? { terminationReason: proposal.terminationReason }
      : {}),
    sentAt: proposal.sentAt,
    updatedAt: proposal.updatedAt,
  };
}

function toPublicThread(thread: StoredOrderChatThread): OrderChatThread {
  const { contractorOwnerUserId: _owner, ...publicThread } = thread;
  return publicThread;
}

interface ProposalExtraMeta {
  allowedDealFormat?: AllowedDealFormat;
  grantFullTzAccess?: boolean;
  terminationReason?: string | null;
}

function mapProposalRow(
  row: CollaborationProposalRow,
  extra?: ProposalExtraMeta | null,
): CollaborationProposal {
  return {
    id: row.id,
    sessionId: row.sessionId,
    businessProfileId: row.businessProfileId,
    businessRequestId: row.businessRequestId,
    contractorId: row.contractorId,
    contractorName: row.contractorName,
    contractorHeadline: row.contractorHeadline,
    contractorVerificationStatus: row.contractorVerificationStatus,
    status: row.status,
    statusHistory: row.statusHistory.length
      ? row.statusHistory
      : [
          {
            status: row.status,
            at: row.updatedAt.toISOString(),
            tzVersion: row.approvedTzSnapshot.version,
          },
        ],
    approvedTzSnapshot: row.approvedTzSnapshot,
    customerNote: row.customerNote ?? null,
    desiredTimeline: row.desiredTimeline,
    desiredTimelineLabel: row.desiredTimelineLabel,
    budgetLabel: row.budgetLabel,
    definedBudgetRub: row.definedBudgetRub ?? null,
    coverLetter: row.coverLetter ?? null,
    ...(extra?.allowedDealFormat !== undefined
      ? { allowedDealFormat: extra.allowedDealFormat }
      : {}),
    ...(extra?.grantFullTzAccess !== undefined
      ? { grantFullTzAccess: extra.grantFullTzAccess }
      : {}),
    ...(extra?.terminationReason !== undefined
      ? { terminationReason: extra.terminationReason }
      : {}),
    sentAt: row.sentAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapSeedProposal(proposal: SeedCollaborationProposal): StoredCollaborationProposal {
  return structuredClone(proposal);
}

function mapMatchingRunRow(row: MatchingRunRow): MatchingRun {
  return {
    id: row.id,
    projectId: row.projectId,
    specificationVersionId: row.specificationVersionId,
    specificationVersionNumber: row.specificationVersionNumber,
    initiatedBy: row.initiatedBy,
    requirements: row.requirements,
    policyVersion: row.policyVersion,
    rotationKey: row.rotationKey,
    status: row.status,
    outcome: row.outcome,
    rejectionSummary: row.rejectionSummary ?? null,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    outdatedReason: row.outdatedReason ?? null,
    errorCode: row.errorCode ?? null,
  };
}

function mapMatchingCandidateRow(row: MatchingCandidateRow): MatchingCandidate {
  return {
    id: row.id,
    matchingRunId: row.matchingRunId,
    contractorId: row.contractorId,
    category: row.category,
    rankPosition: row.rankPosition ?? null,
    baseRank: row.baseRank ?? null,
    hasRiskWarningSeparation: row.hasRiskWarningSeparation,
    mandatoryChecks: row.mandatoryChecks,
    preferredMatches: row.preferredMatches,
    evidence: row.evidence,
    explanations: row.explanations,
    missingInformation: row.missingInformation,
    riskReference: row.riskReference,
    exclusionReasons: row.exclusionReasons,
    sourceVersions: row.sourceVersions,
    coreMatcherAnalytics: row.coreMatcherAnalytics ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

function sortStoredCandidates(candidates: MatchingCandidate[]): MatchingCandidate[] {
  return [...candidates].sort((left, right) => {
    const leftRank = left.rankPosition ?? Number.MAX_SAFE_INTEGER;
    const rightRank = right.rankPosition ?? Number.MAX_SAFE_INTEGER;
    return leftRank - rightRank || left.contractorId.localeCompare(right.contractorId);
  });
}

export class DrizzleMatchingRepository implements MatchingRepository {
  private proposalMetaById = new Map<string, ProposalExtraMeta>();

  private async hydrateProposalRows(
    rows: CollaborationProposalRow[],
  ): Promise<CollaborationProposal[]> {
    if (rows.length === 0) {
      return [];
    }
    const ids = rows.map((row) => row.id);
    const inboxRows = await getDb()
      .select()
      .from(executorProposalInbox)
      .where(inArray(executorProposalInbox.proposalId, ids));
    const inboxByProposalId = new Map(inboxRows.map((item) => [item.proposalId, item.details]));
    return rows.map((row) => {
      const inbox = inboxByProposalId.get(row.id);
      const cached = this.proposalMetaById.get(row.id);
      const extra: ProposalExtraMeta = {
        allowedDealFormat: inbox?.allowedDealFormat ?? cached?.allowedDealFormat,
        grantFullTzAccess: inbox?.grantFullTzAccess ?? cached?.grantFullTzAccess,
        terminationReason:
          inbox?.terminationReason !== undefined
            ? inbox.terminationReason
            : cached?.terminationReason,
      };
      return mapProposalRow(row, extra);
    });
  }

  async listCaseEmbeddings() {
    const rows = await getDb()
      .select({ id: matchingCaseEmbeddings.caseId, embedding: matchingCaseEmbeddings.embedding })
      .from(matchingCaseEmbeddings);
    return new Map(rows.map((row) => [row.id, row.embedding]));
  }

  private async loadContractorCatalogue(): Promise<ContractorSummary[]> {
    const rows = await getDb().select().from(matchingContractors);
    if (rows.length === 0) {
      return [...CATALOGUE_CONTRACTORS];
    }
    return rows.map((row) => row.details);
  }

  async listContractors(): Promise<ContractorSummary[]> {
    return this.loadContractorCatalogue();
  }

  async findContractorById(contractorId: string): Promise<ContractorSummary | null> {
    const contractors = await this.loadContractorCatalogue();
    return contractors.find((contractor) => contractor.id === contractorId) ?? null;
  }

  async listProposalsBySessionId(
    businessProfileId: string,
    sessionId: string,
  ): Promise<CollaborationProposal[]> {
    const rows = await getDb()
      .select()
      .from(collaborationProposals)
      .where(
        and(
          eq(collaborationProposals.businessProfileId, businessProfileId),
          eq(collaborationProposals.sessionId, sessionId),
        ),
      )
      .orderBy(desc(collaborationProposals.sentAt));
    return this.hydrateProposalRows(rows);
  }

  async listProposalsByContractorId(contractorId: string): Promise<CollaborationProposal[]> {
    const rows = await getDb()
      .select()
      .from(collaborationProposals)
      .where(eq(collaborationProposals.contractorId, contractorId))
      .orderBy(desc(collaborationProposals.sentAt));
    return this.hydrateProposalRows(rows);
  }

  async findProposalById(proposalId: string): Promise<CollaborationProposal | null> {
    const [row] = await getDb()
      .select()
      .from(collaborationProposals)
      .where(eq(collaborationProposals.id, proposalId))
      .limit(1);
    if (!row) {
      return null;
    }
    const [hydrated] = await this.hydrateProposalRows([row]);
    return hydrated ?? null;
  }

  async findProposalBySessionAndContractor(
    businessProfileId: string,
    sessionId: string,
    contractorId: string,
  ): Promise<CollaborationProposal | null> {
    const [row] = await getDb()
      .select()
      .from(collaborationProposals)
      .where(
        and(
          eq(collaborationProposals.businessProfileId, businessProfileId),
          eq(collaborationProposals.sessionId, sessionId),
          eq(collaborationProposals.contractorId, contractorId),
        ),
      )
      .limit(1);
    if (!row) {
      return null;
    }
    const [hydrated] = await this.hydrateProposalRows([row]);
    return hydrated ?? null;
  }

  async createProposal(input: CreateCollaborationProposalInput): Promise<CollaborationProposal> {
    const { allowedDealFormat, grantFullTzAccess, terminationReason, ...dbValues } = input;
    const now = new Date();
    const [row] = await getDb()
      .insert(collaborationProposals)
      .values({
        ...dbValues,
        sentAt: now,
        updatedAt: now,
        statusHistory: [
          {
            status: input.status,
            at: now.toISOString(),
            tzVersion: input.approvedTzSnapshot.version,
          },
        ],
      })
      .returning();
    if (!row) {
      throw new Error('Failed to create collaboration proposal');
    }
    const extra: ProposalExtraMeta = {
      allowedDealFormat,
      grantFullTzAccess,
      terminationReason,
    };
    this.proposalMetaById.set(row.id, extra);
    return mapProposalRow(row, extra);
  }

  async updateProposal(
    proposalId: string,
    patch: UpdateCollaborationProposalPatch,
  ): Promise<CollaborationProposal> {
    const { allowedDealFormat, grantFullTzAccess, terminationReason, ...dbPatch } = patch;
    const now = new Date();
    const { status, approvedTzSnapshot, statusHistory, updatedAt } = collaborationProposals;
    const newStatus = patch.status ? sql`${patch.status}::text` : status;
    const newVersion =
      patch.approvedTzSnapshot?.version ?? sql`(${approvedTzSnapshot}->>'version')::int`;
    const [row] = await getDb()
      .update(collaborationProposals)
      .set({
        ...dbPatch,
        updatedAt: now,
        statusHistory: sql`
          case when ${newStatus} is distinct from ${status} or ${newVersion} is distinct from (${approvedTzSnapshot}->>'version')::int then
            (case when ${statusHistory} = '[]'::jsonb then
              jsonb_build_array(jsonb_build_object('status', ${status}, 'at', ${updatedAt}, 'tzVersion', (${approvedTzSnapshot}->>'version')::int))
             else ${statusHistory} end)
            || jsonb_build_array(jsonb_build_object('status', ${newStatus}, 'at', ${now.toISOString()}::text, 'tzVersion', (${newVersion})::int))
          else ${statusHistory} end`,
      })
      .where(eq(collaborationProposals.id, proposalId))
      .returning();
    if (!row) {
      throw new Error('Collaboration proposal not found');
    }

    const existingInbox = await this.findExecutorProposalInboxByProposalId(proposalId);
    const prevCached = this.proposalMetaById.get(proposalId);
    const mergedMeta: ProposalExtraMeta = {
      allowedDealFormat:
        allowedDealFormat ?? existingInbox?.allowedDealFormat ?? prevCached?.allowedDealFormat,
      grantFullTzAccess:
        grantFullTzAccess ?? existingInbox?.grantFullTzAccess ?? prevCached?.grantFullTzAccess,
      terminationReason:
        terminationReason !== undefined
          ? terminationReason
          : existingInbox?.terminationReason !== undefined
            ? existingInbox.terminationReason
            : prevCached?.terminationReason,
    };
    this.proposalMetaById.set(proposalId, mergedMeta);

    if (existingInbox) {
      await this.saveExecutorProposalInbox({
        ...existingInbox,
        ...(mergedMeta.allowedDealFormat !== undefined
          ? { allowedDealFormat: mergedMeta.allowedDealFormat }
          : {}),
        ...(mergedMeta.grantFullTzAccess !== undefined
          ? { grantFullTzAccess: mergedMeta.grantFullTzAccess }
          : {}),
        ...(mergedMeta.terminationReason !== undefined
          ? { terminationReason: mergedMeta.terminationReason }
          : {}),
      });
    }

    return mapProposalRow(row, mergedMeta);
  }

  async listMarketplaceOrders(): Promise<MarketplaceOrder[]> {
    const rows = await getDb().select().from(marketplaceOrders);
    return rows.map((row: MarketplaceOrderRow) => row.details);
  }

  async findMarketplaceOrderById(orderId: string): Promise<MarketplaceOrder | null> {
    const [row] = await getDb()
      .select()
      .from(marketplaceOrders)
      .where(eq(marketplaceOrders.id, orderId))
      .limit(1);
    return row?.details ?? null;
  }

  async findMarketplaceOrderBySessionId(sessionId: string): Promise<MarketplaceOrder | null> {
    const [row] = await getDb()
      .select()
      .from(marketplaceOrders)
      .where(eq(marketplaceOrders.sessionId, sessionId))
      .limit(1);
    return row?.details ?? null;
  }

  async saveMarketplaceOrder(order: MarketplaceOrder): Promise<MarketplaceOrder> {
    const [row] = await getDb()
      .insert(marketplaceOrders)
      .values({
        id: order.id,
        sessionId: order.sessionId,
        businessProfileId: order.businessProfileId,
        createdByUserId: order.createdByUserId,
        details: order,
        createdAt: new Date(order.publishedAt),
        updatedAt: new Date(order.updatedAt),
      })
      .onConflictDoUpdate({
        target: marketplaceOrders.id,
        set: { details: order, updatedAt: new Date(order.updatedAt) },
      })
      .returning();
    return row?.details ?? order;
  }

  async listOrderBids(): Promise<OrderBid[]> {
    const rows = await getDb().select().from(marketplaceOrderBids);
    return rows.map((row: MarketplaceOrderBidRow) => row.details);
  }

  async listOrderBidsByOrderId(orderId: string): Promise<OrderBid[]> {
    const rows = await getDb()
      .select()
      .from(marketplaceOrderBids)
      .where(eq(marketplaceOrderBids.orderId, orderId));
    return rows.map((row: MarketplaceOrderBidRow) => row.details);
  }

  async listOrderBidsBySessionId(sessionId: string): Promise<OrderBid[]> {
    const rows = await getDb()
      .select()
      .from(marketplaceOrderBids)
      .where(eq(marketplaceOrderBids.sessionId, sessionId));
    return rows.map((row: MarketplaceOrderBidRow) => row.details);
  }

  async listOrderBidsByContractorId(contractorId: string): Promise<OrderBid[]> {
    const rows = await getDb()
      .select()
      .from(marketplaceOrderBids)
      .where(eq(marketplaceOrderBids.contractorId, contractorId));
    return rows.map((row: MarketplaceOrderBidRow) => row.details);
  }

  async findOrderBidById(bidId: string): Promise<OrderBid | null> {
    const [row] = await getDb()
      .select()
      .from(marketplaceOrderBids)
      .where(eq(marketplaceOrderBids.id, bidId))
      .limit(1);
    return row?.details ?? null;
  }

  async saveOrderBid(bid: OrderBid): Promise<OrderBid> {
    bid = withBidHistory(bid, await this.findOrderBidById(bid.id));
    const [row] = await getDb()
      .insert(marketplaceOrderBids)
      .values({
        id: bid.id,
        orderId: bid.orderId,
        sessionId: bid.sessionId,
        contractorId: bid.contractorId,
        contractorOwnerUserId: bid.contractorOwnerUserId,
        details: bid,
        createdAt: new Date(bid.createdAt),
        updatedAt: new Date(bid.updatedAt),
      })
      .onConflictDoUpdate({
        target: marketplaceOrderBids.id,
        set: { details: bid, updatedAt: new Date(bid.updatedAt) },
      })
      .returning();
    return row?.details ?? bid;
  }

  async selectOrderBid(bid: OrderBid, tzVersion: number): Promise<OrderBid> {
    return getDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(marketplaceOrders)
        .where(eq(marketplaceOrders.id, bid.orderId))
        .for('update');
      const rows = await tx
        .select()
        .from(marketplaceOrderBids)
        .where(eq(marketplaceOrderBids.orderId, bid.orderId))
        .for('update');
      const selected = selectMarketplaceWinner(
        row?.details,
        rows.map((item) => item.details),
        bid,
        tzVersion,
      );
      const updatedAt = new Date(bid.updatedAt);
      for (const item of selected.bids) {
        await tx
          .update(marketplaceOrderBids)
          .set({ details: item, updatedAt })
          .where(eq(marketplaceOrderBids.id, item.id));
      }
      if (selected.bids.length) {
        await tx
          .update(marketplaceOrders)
          .set({ details: selected.order, updatedAt })
          .where(eq(marketplaceOrders.id, bid.orderId));
      }
      return selected.winner;
    });
  }

  async appendOrderThreadMessage(
    threadId: string,
    message: OrderChatMessage,
  ): Promise<StoredOrderChatThread> {
    return getDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(orderChatThreads)
        .where(eq(orderChatThreads.id, threadId))
        .for('update');
      if (!row) throw new AppError('THREAD_NOT_FOUND', 'Переписка не найдена', 404);
      const details = {
        ...row.details,
        updatedAt: message.createdAt,
        messages: [...row.details.messages, message],
      };
      await tx
        .update(orderChatThreads)
        .set({ details, updatedAt: new Date(message.createdAt) })
        .where(eq(orderChatThreads.id, threadId));
      return details;
    });
  }

  async listOrderThreads(): Promise<StoredOrderChatThread[]> {
    const rows = await getDb().select().from(orderChatThreads);
    return rows.map((row: OrderChatThreadRow) => row.details);
  }

  async findOrderThreadById(threadId: string): Promise<StoredOrderChatThread | null> {
    const [row] = await getDb()
      .select()
      .from(orderChatThreads)
      .where(eq(orderChatThreads.id, threadId))
      .limit(1);
    return row?.details ?? null;
  }

  async findOrderThreadByBidId(bidId: string): Promise<StoredOrderChatThread | null> {
    const threads = await this.listOrderThreads();
    return threads.find((thread) => thread.bidId === bidId) ?? null;
  }

  async findOrderThreadByProposalId(proposalId: string): Promise<StoredOrderChatThread | null> {
    const threads = await this.listOrderThreads();
    return threads.find((thread) => thread.proposalId === proposalId) ?? null;
  }

  async findOrderThreadBySessionAndContractor(
    sessionId: string,
    contractorId: string,
  ): Promise<StoredOrderChatThread | null> {
    const rows = await getDb()
      .select()
      .from(orderChatThreads)
      .where(eq(orderChatThreads.sessionId, sessionId));
    return (
      rows.map((row) => row.details).find((thread) => thread.contractorId === contractorId) ?? null
    );
  }

  async saveOrderThread(thread: StoredOrderChatThread): Promise<StoredOrderChatThread> {
    const [row] = await getDb()
      .insert(orderChatThreads)
      .values({
        id: thread.id,
        sessionId: thread.sessionId,
        details: thread,
        updatedAt: new Date(thread.updatedAt),
      })
      .onConflictDoUpdate({
        target: orderChatThreads.id,
        set: { details: thread, updatedAt: new Date(thread.updatedAt) },
      })
      .returning();
    return row?.details ?? thread;
  }

  async listExecutorProposalInbox(contractorId: string): Promise<ExecutorProposalInboxMetadata[]> {
    const rows = await getDb()
      .select()
      .from(executorProposalInbox)
      .where(eq(executorProposalInbox.contractorId, contractorId));
    return rows.map((row) => row.details);
  }

  async findExecutorProposalInboxByProposalId(
    proposalId: string,
  ): Promise<ExecutorProposalInboxMetadata | null> {
    const [row] = await getDb()
      .select()
      .from(executorProposalInbox)
      .where(eq(executorProposalInbox.proposalId, proposalId))
      .limit(1);
    return row?.details ?? null;
  }

  async saveExecutorProposalInbox(
    item: ExecutorProposalInboxMetadata,
  ): Promise<ExecutorProposalInboxMetadata> {
    const [row] = await getDb()
      .insert(executorProposalInbox)
      .values({
        proposalId: item.proposalId,
        contractorId: item.contractorId,
        details: item,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: executorProposalInbox.proposalId,
        set: { details: item, updatedAt: new Date() },
      })
      .returning();
    return row?.details ?? item;
  }

  async saveMatchingRunWithCandidates(
    run: MatchingRun,
    candidates: MatchingCandidate[],
  ): Promise<MatchingRunWithCandidates> {
    await getDb().transaction(async (tx) => {
      await tx
        .insert(matchingRuns)
        .values({
          id: run.id,
          projectId: run.projectId,
          specificationVersionId: run.specificationVersionId,
          specificationVersionNumber: run.specificationVersionNumber,
          initiatedBy: run.initiatedBy,
          requirements: run.requirements,
          policyVersion: run.policyVersion,
          rotationKey: run.rotationKey,
          status: run.status,
          outcome: run.outcome,
          rejectionSummary: run.rejectionSummary,
          outdatedReason: run.outdatedReason,
          errorCode: run.errorCode,
          createdAt: new Date(run.createdAt),
          completedAt: run.completedAt ? new Date(run.completedAt) : null,
        })
        .onConflictDoUpdate({
          target: matchingRuns.id,
          set: {
            status: run.status,
            outcome: run.outcome,
            rejectionSummary: run.rejectionSummary,
            outdatedReason: run.outdatedReason,
            errorCode: run.errorCode,
            completedAt: run.completedAt ? new Date(run.completedAt) : null,
          },
        });

      await tx.delete(matchingCandidates).where(eq(matchingCandidates.matchingRunId, run.id));
      if (candidates.length > 0) {
        await tx.insert(matchingCandidates).values(
          candidates.map((candidate) => ({
            id: candidate.id,
            matchingRunId: run.id,
            contractorId: candidate.contractorId,
            category: candidate.category,
            rankPosition: candidate.rankPosition,
            baseRank: candidate.baseRank,
            hasRiskWarningSeparation: candidate.hasRiskWarningSeparation,
            mandatoryChecks: candidate.mandatoryChecks,
            preferredMatches: candidate.preferredMatches,
            evidence: candidate.evidence,
            explanations: candidate.explanations,
            missingInformation: candidate.missingInformation,
            riskReference: candidate.riskReference,
            exclusionReasons: candidate.exclusionReasons,
            sourceVersions: candidate.sourceVersions,
            coreMatcherAnalytics: candidate.coreMatcherAnalytics ?? null,
            createdAt: new Date(candidate.createdAt),
          })),
        );
      }
    });

    return {
      run: structuredClone(run),
      candidates: sortStoredCandidates(structuredClone(candidates)),
    };
  }

  async findLatestMatchingRunByProjectId(
    projectId: string,
  ): Promise<MatchingRunWithCandidates | null> {
    const [row] = await getDb()
      .select()
      .from(matchingRuns)
      .where(eq(matchingRuns.projectId, projectId))
      .orderBy(desc(matchingRuns.createdAt))
      .limit(1);
    if (!row) {
      return null;
    }
    const candidateRows = await getDb()
      .select()
      .from(matchingCandidates)
      .where(eq(matchingCandidates.matchingRunId, row.id));
    return {
      run: mapMatchingRunRow(row),
      candidates: sortStoredCandidates(candidateRows.map(mapMatchingCandidateRow)),
    };
  }

  async findMatchingRunById(runId: string): Promise<MatchingRunWithCandidates | null> {
    const [row] = await getDb()
      .select()
      .from(matchingRuns)
      .where(eq(matchingRuns.id, runId))
      .limit(1);
    if (!row) {
      return null;
    }
    const candidateRows = await getDb()
      .select()
      .from(matchingCandidates)
      .where(eq(matchingCandidates.matchingRunId, row.id));
    return {
      run: mapMatchingRunRow(row),
      candidates: sortStoredCandidates(candidateRows.map(mapMatchingCandidateRow)),
    };
  }

  async markMatchingRunsOutdatedByProject(projectId: string, reason: string): Promise<number> {
    const rows = await getDb()
      .update(matchingRuns)
      .set({ status: 'OUTDATED', outdatedReason: reason })
      .where(and(eq(matchingRuns.projectId, projectId), eq(matchingRuns.status, 'COMPLETED')))
      .returning({ id: matchingRuns.id });
    return rows.length;
  }

  async markMatchingRunsOutdatedByContractor(
    contractorId: string,
    reason: string,
    includeAllCompleted = false,
  ): Promise<number> {
    const db = getDb();
    if (includeAllCompleted) {
      const rows = await db
        .update(matchingRuns)
        .set({ status: 'OUTDATED', outdatedReason: reason })
        .where(eq(matchingRuns.status, 'COMPLETED'))
        .returning({ id: matchingRuns.id });
      return rows.length;
    }
    const candidateRows = await db
      .select({ matchingRunId: matchingCandidates.matchingRunId })
      .from(matchingCandidates)
      .where(eq(matchingCandidates.contractorId, contractorId));
    const runIds = Array.from(new Set(candidateRows.map((row) => row.matchingRunId)));
    if (runIds.length === 0) {
      return 0;
    }
    const rows = await db
      .update(matchingRuns)
      .set({ status: 'OUTDATED', outdatedReason: reason })
      .where(and(inArray(matchingRuns.id, runIds), eq(matchingRuns.status, 'COMPLETED')))
      .returning({ id: matchingRuns.id });
    return rows.length;
  }

  async markMatchingRunOutdatedById(runId: string, reason: string): Promise<MatchingRun | null> {
    const [row] = await getDb()
      .update(matchingRuns)
      .set({ status: 'OUTDATED', outdatedReason: reason })
      .where(eq(matchingRuns.id, runId))
      .returning();
    return row ? mapMatchingRunRow(row) : null;
  }
}

export class InMemoryMatchingRepository implements MatchingRepository {
  private contractorsById = new Map<string, ContractorSummary>();
  private proposalsById = new Map<string, StoredCollaborationProposal>();
  private ordersById = new Map<string, MarketplaceOrder>();
  private bidsById = new Map<string, OrderBid>();
  private threadsById = new Map<string, StoredOrderChatThread>();
  private inboxByProposalId = new Map<string, ExecutorProposalInboxMetadata>();
  private matchingRunsById = new Map<string, MatchingRun>();
  private matchingCandidatesByRunId = new Map<string, MatchingCandidate[]>();
  private matchingRunSequence = 0;
  private matchingRunOrder = new Map<string, number>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.contractorsById = new Map(
      CATALOGUE_CONTRACTORS.map((contractor) => [contractor.id, structuredClone(contractor)]),
    );
    this.proposalsById = new Map(
      DEFAULT_SEED_COLLABORATION_PROPOSALS.map((proposal) => [
        proposal.id,
        mapSeedProposal(proposal),
      ]),
    );
    this.ordersById = new Map(
      DEFAULT_MARKETPLACE_ORDERS.map((order) => [order.id, structuredClone(order)]),
    );
    this.bidsById.clear();
    this.threadsById = new Map(
      DEFAULT_SEED_ORDER_THREADS.map((thread) => [thread.id, structuredClone(thread)]),
    );
    this.inboxByProposalId = new Map(
      DEFAULT_SEED_INBOX_METADATA.map((item) => [item.proposalId, structuredClone(item)]),
    );
    this.matchingRunsById.clear();
    this.matchingCandidatesByRunId.clear();
    this.matchingRunOrder.clear();
    this.matchingRunSequence = 0;
  }

  async listCaseEmbeddings() {
    const vectors = new Map<string, number[]>();
    for (const person of DEFAULT_CONTRACTORS)
      for (const item of person.cases) {
        const vector = item.matcherCaseMeta?.embedding384;
        if (vector) vectors.set(item.id, vector);
      }
    return vectors;
  }

  async listContractors(): Promise<ContractorSummary[]> {
    return Array.from(this.contractorsById.values()).map((contractor) =>
      structuredClone(contractor),
    );
  }

  async findContractorById(contractorId: string): Promise<ContractorSummary | null> {
    const contractor = this.contractorsById.get(contractorId);
    return contractor ? structuredClone(contractor) : null;
  }

  async listProposalsBySessionId(
    businessProfileId: string,
    sessionId: string,
  ): Promise<CollaborationProposal[]> {
    return Array.from(this.proposalsById.values())
      .filter(
        (proposal) =>
          proposal.businessProfileId === businessProfileId && proposal.sessionId === sessionId,
      )
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
      .map(toPublicProposal);
  }

  async listProposalsByContractorId(contractorId: string): Promise<CollaborationProposal[]> {
    return Array.from(this.proposalsById.values())
      .filter((proposal) => proposal.contractorId === contractorId)
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
      .map(toPublicProposal);
  }

  async findProposalById(proposalId: string): Promise<CollaborationProposal | null> {
    const found = this.proposalsById.get(proposalId);
    return found ? toPublicProposal(found) : null;
  }

  async findProposalBySessionAndContractor(
    businessProfileId: string,
    sessionId: string,
    contractorId: string,
  ): Promise<CollaborationProposal | null> {
    const found = Array.from(this.proposalsById.values()).find(
      (proposal) =>
        proposal.businessProfileId === businessProfileId &&
        proposal.sessionId === sessionId &&
        proposal.contractorId === contractorId,
    );
    return found ? toPublicProposal(found) : null;
  }

  async createProposal(input: CreateCollaborationProposalInput): Promise<CollaborationProposal> {
    const nowIso = new Date().toISOString();
    const proposal: StoredCollaborationProposal = {
      id: randomUUID(),
      sessionId: input.sessionId,
      businessProfileId: input.businessProfileId,
      businessRequestId: input.businessRequestId,
      createdByUserId: input.createdByUserId,
      contractorId: input.contractorId,
      contractorName: input.contractorName,
      contractorHeadline: input.contractorHeadline,
      contractorVerificationStatus: input.contractorVerificationStatus,
      status: input.status,
      statusHistory: [
        { status: input.status, at: nowIso, tzVersion: input.approvedTzSnapshot.version },
      ],
      approvedTzSnapshot: structuredClone(input.approvedTzSnapshot),
      customerNote: input.customerNote,
      desiredTimeline: input.desiredTimeline,
      desiredTimelineLabel: input.desiredTimelineLabel,
      budgetLabel: input.budgetLabel,
      definedBudgetRub: input.definedBudgetRub,
      coverLetter: input.coverLetter,
      ...(input.allowedDealFormat !== undefined
        ? { allowedDealFormat: input.allowedDealFormat }
        : {}),
      ...(input.grantFullTzAccess !== undefined
        ? { grantFullTzAccess: input.grantFullTzAccess }
        : {}),
      ...(input.terminationReason !== undefined
        ? { terminationReason: input.terminationReason }
        : {}),
      sentAt: nowIso,
      updatedAt: nowIso,
    };
    this.proposalsById.set(proposal.id, structuredClone(proposal));
    return toPublicProposal(proposal);
  }

  async updateProposal(
    proposalId: string,
    patch: UpdateCollaborationProposalPatch,
  ): Promise<CollaborationProposal> {
    const existing = this.proposalsById.get(proposalId);
    if (!existing) {
      throw new Error('Collaboration proposal not found');
    }
    const updated: StoredCollaborationProposal = {
      ...existing,
      ...patch,
      approvedTzSnapshot: patch.approvedTzSnapshot
        ? structuredClone(patch.approvedTzSnapshot)
        : existing.approvedTzSnapshot,
      updatedAt: new Date().toISOString(),
    };
    if (
      updated.status !== existing.status ||
      updated.approvedTzSnapshot.version !== existing.approvedTzSnapshot.version
    ) {
      updated.statusHistory = [
        ...(toPublicProposal(existing).statusHistory ?? []),
        {
          status: updated.status,
          at: updated.updatedAt,
          tzVersion: updated.approvedTzSnapshot.version,
        },
      ];
    }
    this.proposalsById.set(proposalId, structuredClone(updated));
    return toPublicProposal(updated);
  }

  async listMarketplaceOrders(): Promise<MarketplaceOrder[]> {
    return Array.from(this.ordersById.values()).map((order) => structuredClone(order));
  }

  async findMarketplaceOrderById(orderId: string): Promise<MarketplaceOrder | null> {
    const order = this.ordersById.get(orderId);
    return order ? structuredClone(order) : null;
  }

  async findMarketplaceOrderBySessionId(sessionId: string): Promise<MarketplaceOrder | null> {
    const order = Array.from(this.ordersById.values()).find((item) => item.sessionId === sessionId);
    return order ? structuredClone(order) : null;
  }

  async saveMarketplaceOrder(order: MarketplaceOrder): Promise<MarketplaceOrder> {
    this.ordersById.set(order.id, structuredClone(order));
    return structuredClone(order);
  }

  async listOrderBids(): Promise<OrderBid[]> {
    return Array.from(this.bidsById.values()).map((bid) => structuredClone(bid));
  }

  async listOrderBidsByOrderId(orderId: string): Promise<OrderBid[]> {
    return Array.from(this.bidsById.values())
      .filter((bid) => bid.orderId === orderId)
      .map((bid) => structuredClone(bid));
  }

  async listOrderBidsBySessionId(sessionId: string): Promise<OrderBid[]> {
    return Array.from(this.bidsById.values())
      .filter((bid) => bid.sessionId === sessionId)
      .map((bid) => structuredClone(bid));
  }

  async listOrderBidsByContractorId(contractorId: string): Promise<OrderBid[]> {
    return Array.from(this.bidsById.values())
      .filter((bid) => bid.contractorId === contractorId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((bid) => structuredClone(bid));
  }

  async findOrderBidById(bidId: string): Promise<OrderBid | null> {
    const bid = this.bidsById.get(bidId);
    return bid ? structuredClone(bid) : null;
  }

  async saveOrderBid(bid: OrderBid): Promise<OrderBid> {
    bid = withBidHistory(bid, this.bidsById.get(bid.id));
    this.bidsById.set(bid.id, structuredClone(bid));
    return structuredClone(bid);
  }

  async selectOrderBid(bid: OrderBid, tzVersion: number): Promise<OrderBid> {
    const selected = selectMarketplaceWinner(
      this.ordersById.get(bid.orderId),
      [...this.bidsById.values()].filter((item) => item.orderId === bid.orderId),
      bid,
      tzVersion,
    );
    for (const item of selected.bids) this.bidsById.set(item.id, structuredClone(item));
    this.ordersById.set(bid.orderId, structuredClone(selected.order));
    return structuredClone(selected.winner);
  }

  async appendOrderThreadMessage(
    threadId: string,
    message: OrderChatMessage,
  ): Promise<StoredOrderChatThread> {
    const thread = this.threadsById.get(threadId);
    if (!thread) throw new AppError('THREAD_NOT_FOUND', 'Переписка не найдена', 404);
    return this.saveOrderThread({
      ...thread,
      updatedAt: message.createdAt,
      messages: [...thread.messages, message],
    });
  }

  async listOrderThreads(): Promise<StoredOrderChatThread[]> {
    return Array.from(this.threadsById.values()).map((thread) => structuredClone(thread));
  }

  async findOrderThreadById(threadId: string): Promise<StoredOrderChatThread | null> {
    const thread = this.threadsById.get(threadId);
    return thread ? structuredClone(thread) : null;
  }

  async findOrderThreadByBidId(bidId: string): Promise<StoredOrderChatThread | null> {
    const thread = Array.from(this.threadsById.values()).find((item) => item.bidId === bidId);
    return thread ? structuredClone(thread) : null;
  }

  async findOrderThreadByProposalId(proposalId: string): Promise<StoredOrderChatThread | null> {
    const thread = Array.from(this.threadsById.values()).find(
      (item) => item.proposalId === proposalId,
    );
    return thread ? structuredClone(thread) : null;
  }

  async findOrderThreadBySessionAndContractor(
    sessionId: string,
    contractorId: string,
  ): Promise<StoredOrderChatThread | null> {
    const thread = Array.from(this.threadsById.values()).find(
      (item) => item.sessionId === sessionId && item.contractorId === contractorId,
    );
    return thread ? structuredClone(thread) : null;
  }

  async saveOrderThread(thread: StoredOrderChatThread): Promise<StoredOrderChatThread> {
    this.threadsById.set(thread.id, structuredClone(thread));
    return structuredClone(thread);
  }

  async listExecutorProposalInbox(contractorId: string): Promise<ExecutorProposalInboxMetadata[]> {
    return Array.from(this.inboxByProposalId.values())
      .filter((item) => item.contractorId === contractorId)
      .map((item) => structuredClone(item));
  }

  async findExecutorProposalInboxByProposalId(
    proposalId: string,
  ): Promise<ExecutorProposalInboxMetadata | null> {
    const item = this.inboxByProposalId.get(proposalId);
    return item ? structuredClone(item) : null;
  }

  async saveExecutorProposalInbox(
    item: ExecutorProposalInboxMetadata,
  ): Promise<ExecutorProposalInboxMetadata> {
    this.inboxByProposalId.set(item.proposalId, structuredClone(item));
    return structuredClone(item);
  }

  async saveMatchingRunWithCandidates(
    run: MatchingRun,
    candidates: MatchingCandidate[],
  ): Promise<MatchingRunWithCandidates> {
    this.matchingRunsById.set(run.id, structuredClone(run));
    if (!this.matchingRunOrder.has(run.id)) {
      this.matchingRunSequence += 1;
      this.matchingRunOrder.set(run.id, this.matchingRunSequence);
    }
    const deduped = Array.from(
      new Map(candidates.map((candidate) => [candidate.contractorId, candidate])).values(),
    );
    const sorted = sortStoredCandidates(structuredClone(deduped));
    this.matchingCandidatesByRunId.set(run.id, sorted);
    return {
      run: structuredClone(run),
      candidates: structuredClone(sorted),
    };
  }

  async findLatestMatchingRunByProjectId(
    projectId: string,
  ): Promise<MatchingRunWithCandidates | null> {
    const runs = Array.from(this.matchingRunsById.values())
      .filter((run) => run.projectId === projectId)
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) ||
          (this.matchingRunOrder.get(right.id) ?? 0) - (this.matchingRunOrder.get(left.id) ?? 0),
      );
    const latest = runs[0];
    if (!latest) {
      return null;
    }
    const candidates = this.matchingCandidatesByRunId.get(latest.id) ?? [];
    return {
      run: structuredClone(latest),
      candidates: sortStoredCandidates(structuredClone(candidates)),
    };
  }

  async findMatchingRunById(runId: string): Promise<MatchingRunWithCandidates | null> {
    const run = this.matchingRunsById.get(runId);
    if (!run) {
      return null;
    }
    const candidates = this.matchingCandidatesByRunId.get(runId) ?? [];
    return {
      run: structuredClone(run),
      candidates: sortStoredCandidates(structuredClone(candidates)),
    };
  }

  async markMatchingRunsOutdatedByProject(projectId: string, reason: string): Promise<number> {
    let updated = 0;
    for (const [id, run] of this.matchingRunsById.entries()) {
      if (run.projectId === projectId && run.status === 'COMPLETED') {
        this.matchingRunsById.set(id, {
          ...run,
          status: 'OUTDATED',
          outdatedReason: reason,
        });
        updated += 1;
      }
    }
    return updated;
  }

  async markMatchingRunsOutdatedByContractor(
    contractorId: string,
    reason: string,
    includeAllCompleted = false,
  ): Promise<number> {
    let updated = 0;
    for (const [id, run] of this.matchingRunsById.entries()) {
      if (run.status !== 'COMPLETED') {
        continue;
      }
      const candidates = this.matchingCandidatesByRunId.get(id) ?? [];
      const containsContractor =
        includeAllCompleted || candidates.some((c) => c.contractorId === contractorId);
      if (containsContractor) {
        this.matchingRunsById.set(id, {
          ...run,
          status: 'OUTDATED',
          outdatedReason: reason,
        });
        updated += 1;
      }
    }
    return updated;
  }

  async markMatchingRunOutdatedById(runId: string, reason: string): Promise<MatchingRun | null> {
    const run = this.matchingRunsById.get(runId);
    if (!run) {
      return null;
    }
    const updated: MatchingRun = {
      ...run,
      status: 'OUTDATED',
      outdatedReason: reason,
    };
    this.matchingRunsById.set(runId, updated);
    return structuredClone(updated);
  }
}

let invalidationSubscribed = false;

function ensureMatchingInvalidationSubscription(): void {
  if (invalidationSubscribed) {
    return;
  }
  invalidationSubscribed = true;
  subscribeMatchingInvalidation(async (signal) => {
    const repository = getMatchingRepository();
    if (signal.sessionId) {
      await repository.markMatchingRunsOutdatedByProject(signal.sessionId, signal.reason);
    }
    if (signal.contractorId) {
      await repository.markMatchingRunsOutdatedByContractor(
        signal.contractorId,
        signal.reason,
        signal.trigger === 'ContractorVerified',
      );
    }
  });
}

ensureMatchingInvalidationSubscription();

const inMemoryMatchingRepository = new InMemoryMatchingRepository();
let drizzleMatchingRepository: DrizzleMatchingRepository | null = null;

export function getMatchingRepository(): MatchingRepository {
  if (!config.DATABASE_URL) {
    return inMemoryMatchingRepository;
  }

  if (!drizzleMatchingRepository) {
    drizzleMatchingRepository = new DrizzleMatchingRepository();
  }

  return drizzleMatchingRepository;
}

export function resetMatchingRepository(): void {
  inMemoryMatchingRepository.reset();
}

export { toPublicThread };

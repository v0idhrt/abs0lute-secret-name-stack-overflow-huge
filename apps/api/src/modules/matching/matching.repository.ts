import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import type {
  AllowedDealFormat,
  CollaborationProposal,
  CollaborationProposalStatus,
  CollaborationProposalTzSnapshot,
  ContractorSummary,
  ContractorVerificationStatus,
  DesiredTimeline,
  MarketplaceOrder,
  OrderBid,
  OrderChatThread,
} from '@app/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  type CollaborationProposalRow,
  collaborationProposals,
  type ExecutorProposalInboxMetadata,
  executorProposalInbox,
  type MarketplaceOrderBidRow,
  type MarketplaceOrderRow,
  marketplaceOrderBids,
  marketplaceOrders,
  matchingContractors,
  type OrderChatThreadRow,
  orderChatThreads,
} from './matching.schema';
import {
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

export type StoredOrderChatThread = OrderChatThread & { contractorOwnerUserId: string | null };

export interface MatchingRepository {
  listContractors(): Promise<ContractorSummary[]>;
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
  listOrderThreads(): Promise<StoredOrderChatThread[]>;
  findOrderThreadById(threadId: string): Promise<StoredOrderChatThread | null>;
  findOrderThreadByBidId(bidId: string): Promise<StoredOrderChatThread | null>;
  findOrderThreadByProposalId(proposalId: string): Promise<StoredOrderChatThread | null>;
  findOrderThreadBySessionAndContractor(
    sessionId: string,
    contractorId: string,
  ): Promise<StoredOrderChatThread | null>;
  saveOrderThread(thread: StoredOrderChatThread): Promise<StoredOrderChatThread>;
  listExecutorProposalInbox(contractorId: string): Promise<ExecutorProposalInboxMetadata[]>;
  findExecutorProposalInboxByProposalId(
    proposalId: string,
  ): Promise<ExecutorProposalInboxMetadata | null>;
  saveExecutorProposalInbox(
    item: ExecutorProposalInboxMetadata,
  ): Promise<ExecutorProposalInboxMetadata>;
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

  private async loadContractorCatalogue(): Promise<ContractorSummary[]> {
    const rows = await getDb().select().from(matchingContractors);
    if (rows.length === 0) {
      return [...DEFAULT_CONTRACTORS];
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
      .values({ ...dbValues, sentAt: now, updatedAt: now })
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
    const [row] = await getDb()
      .update(collaborationProposals)
      .set({ ...dbPatch, updatedAt: new Date() })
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
}

export class InMemoryMatchingRepository implements MatchingRepository {
  private contractorsById = new Map<string, ContractorSummary>();
  private proposalsById = new Map<string, StoredCollaborationProposal>();
  private ordersById = new Map<string, MarketplaceOrder>();
  private bidsById = new Map<string, OrderBid>();
  private threadsById = new Map<string, StoredOrderChatThread>();
  private inboxByProposalId = new Map<string, ExecutorProposalInboxMetadata>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.contractorsById = new Map(
      DEFAULT_CONTRACTORS.map((contractor) => [contractor.id, structuredClone(contractor)]),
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
    this.bidsById.set(bid.id, structuredClone(bid));
    return structuredClone(bid);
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
}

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

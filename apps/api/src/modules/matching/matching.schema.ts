import type {
  AllowedDealFormat,
  CollaborationProposalStatus,
  CollaborationProposalTzSnapshot,
  ContractorSummary,
  ContractorVerificationStatus,
  DesiredTimeline,
  MarketplaceOrder,
  OrderBid,
  OrderChatThread,
} from '@app/shared';
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const matchingContractors = pgTable('matching_contractors', {
  id: text('id').primaryKey(),
  details: jsonb('details').$type<ContractorSummary>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const collaborationProposals = pgTable(
  'collaboration_proposals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id').notNull(),
    businessProfileId: uuid('business_profile_id').notNull(),
    businessRequestId: uuid('business_request_id').notNull(),
    createdByUserId: uuid('created_by_user_id').notNull(),
    contractorId: text('contractor_id').notNull(),
    contractorName: text('contractor_name').notNull(),
    contractorHeadline: text('contractor_headline').notNull(),
    contractorVerificationStatus: text('contractor_verification_status')
      .$type<ContractorVerificationStatus>()
      .notNull(),
    status: text('status').$type<CollaborationProposalStatus>().notNull().default('sent'),
    approvedTzSnapshot: jsonb('approved_tz_snapshot')
      .$type<CollaborationProposalTzSnapshot>()
      .notNull(),
    customerNote: text('customer_note'),
    desiredTimeline: text('desired_timeline').$type<DesiredTimeline>().notNull(),
    desiredTimelineLabel: text('desired_timeline_label').notNull(),
    budgetLabel: text('budget_label').notNull(),
    definedBudgetRub: integer('defined_budget_rub'),
    coverLetter: text('cover_letter'),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('collaboration_proposals_session_idx').on(table.sessionId),
    index('collaboration_proposals_profile_idx').on(table.businessProfileId),
    index('collaboration_proposals_contractor_idx').on(table.contractorId),
  ],
);

/**
 * Order Board (Биржа заказов) public project listings. Raw diagnostic Q&A turns
 * are intentionally not persisted here: only the approved ТЗ snapshot and the
 * customer-selected disclosure scope are stored.
 */
export const marketplaceOrders = pgTable(
  'marketplace_orders',
  {
    id: text('id').primaryKey(),
    sessionId: uuid('session_id').notNull(),
    businessProfileId: uuid('business_profile_id').notNull(),
    createdByUserId: uuid('created_by_user_id').notNull(),
    details: jsonb('details').$type<MarketplaceOrder>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('marketplace_orders_session_idx').on(table.sessionId),
    index('marketplace_orders_profile_idx').on(table.businessProfileId),
  ],
);

export const marketplaceOrderBids = pgTable(
  'marketplace_order_bids',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    contractorId: text('contractor_id').notNull(),
    contractorOwnerUserId: uuid('contractor_owner_user_id'),
    details: jsonb('details').$type<OrderBid>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('marketplace_order_bids_order_idx').on(table.orderId),
    index('marketplace_order_bids_contractor_idx').on(table.contractorId),
  ],
);

export const orderChatThreads = pgTable(
  'order_chat_threads',
  {
    id: text('id').primaryKey(),
    sessionId: uuid('session_id').notNull(),
    details: jsonb('details')
      .$type<OrderChatThread & { contractorOwnerUserId: string | null }>()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('order_chat_threads_session_idx').on(table.sessionId)],
);

/**
 * Extra inbox metadata for personal collaboration invitations. The proposal body
 * itself stays in `collaboration_proposals`; this table adds the marketplace
 * labels, ballpark terms and the negotiation thread id used by the executor inbox.
 */
export const executorProposalInbox = pgTable(
  'executor_proposal_inbox',
  {
    proposalId: text('proposal_id').primaryKey(),
    contractorId: text('contractor_id').notNull(),
    details: jsonb('details').$type<ExecutorProposalInboxMetadata>().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('executor_proposal_inbox_contractor_idx').on(table.contractorId)],
);

export interface ExecutorProposalInboxMetadata {
  proposalId: string;
  contractorId: string;
  publicCompanyLabel: string;
  industry: string;
  businessProblem: string;
  proposedCostRub: number | null;
  proposedTimelineLabel: string | null;
  contractorResponseNote: string | null;
  threadId: string;
  allowedDealFormat?: AllowedDealFormat;
  grantFullTzAccess?: boolean;
  terminationReason?: string | null;
}

export type MatchingContractorRow = typeof matchingContractors.$inferSelect;
export type CollaborationProposalRow = typeof collaborationProposals.$inferSelect;
export type MarketplaceOrderRow = typeof marketplaceOrders.$inferSelect;
export type MarketplaceOrderBidRow = typeof marketplaceOrderBids.$inferSelect;
export type OrderChatThreadRow = typeof orderChatThreads.$inferSelect;
export type ExecutorProposalInboxRow = typeof executorProposalInbox.$inferSelect;

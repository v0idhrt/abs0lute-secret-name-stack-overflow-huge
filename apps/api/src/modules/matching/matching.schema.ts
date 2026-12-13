import type {
  AllowedDealFormat,
  CandidateSourceVersions,
  CollaborationProposal,
  CollaborationProposalStatus,
  CollaborationProposalTzSnapshot,
  ContractorSummary,
  ContractorVerificationStatus,
  CoreMatcherCandidateAnalytics,
  DesiredTimeline,
  ExtractedProjectRequirement,
  MandatoryRequirementCheck,
  MarketplaceOrder,
  MatchingCandidateCategory,
  MatchingEvidenceItem,
  MatchingExplanationItem,
  MatchingOutcome,
  MatchingRejectionSummary,
  MatchingRunStatus,
  OrderBid,
  OrderChatThread,
  PreferredRequirementMatch,
  PublicRiskWarning,
} from '@app/shared';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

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
    statusHistory: jsonb('status_history')
      .$type<NonNullable<CollaborationProposal['statusHistory']>>()
      .notNull()
      .default([]),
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

export const matchingRuns = pgTable(
  'matching_runs',
  {
    id: text('id').primaryKey(),
    projectId: uuid('project_id').notNull(),
    specificationVersionId: text('specification_version_id').notNull(),
    specificationVersionNumber: integer('specification_version_number').notNull(),
    initiatedBy: text('initiated_by').notNull(),
    requirements: jsonb('requirements').$type<ExtractedProjectRequirement[]>().notNull(),
    policyVersion: text('policy_version').notNull(),
    rotationKey: text('rotation_key').notNull(),
    status: text('status').$type<MatchingRunStatus>().notNull(),
    outcome: text('outcome').$type<MatchingOutcome>().notNull(),
    rejectionSummary: jsonb('rejection_summary').$type<MatchingRejectionSummary | null>(),
    outdatedReason: text('outdated_reason'),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [index('matching_runs_project_idx').on(table.projectId)],
);

export const matchingCandidates = pgTable(
  'matching_candidates',
  {
    id: text('id').primaryKey(),
    matchingRunId: text('matching_run_id').notNull(),
    contractorId: text('contractor_id').notNull(),
    category: text('category').$type<MatchingCandidateCategory>().notNull(),
    coreMatcherAnalytics: jsonb(
      'core_matcher_analytics',
    ).$type<CoreMatcherCandidateAnalytics | null>(),
    rankPosition: integer('rank_position'),
    baseRank: integer('base_rank'),
    hasRiskWarningSeparation: boolean('has_risk_warning_separation').notNull().default(false),
    mandatoryChecks: jsonb('mandatory_checks').$type<MandatoryRequirementCheck[]>().notNull(),
    preferredMatches: jsonb('preferred_matches').$type<PreferredRequirementMatch[]>().notNull(),
    evidence: jsonb('evidence').$type<MatchingEvidenceItem[]>().notNull(),
    explanations: jsonb('explanations').$type<MatchingExplanationItem[]>().notNull(),
    missingInformation: jsonb('missing_information').$type<string[]>().notNull(),
    riskReference: jsonb('risk_reference').$type<PublicRiskWarning[]>().notNull(),
    exclusionReasons: jsonb('exclusion_reasons').$type<string[]>().notNull(),
    sourceVersions: jsonb('source_versions').$type<CandidateSourceVersions>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('matching_candidates_run_idx').on(table.matchingRunId),
    uniqueIndex('matching_candidates_run_contractor_uidx').on(
      table.matchingRunId,
      table.contractorId,
    ),
  ],
);

export type MatchingContractorRow = typeof matchingContractors.$inferSelect;
export type CollaborationProposalRow = typeof collaborationProposals.$inferSelect;
export type MarketplaceOrderRow = typeof marketplaceOrders.$inferSelect;
export type MarketplaceOrderBidRow = typeof marketplaceOrderBids.$inferSelect;
export type OrderChatThreadRow = typeof orderChatThreads.$inferSelect;
export type ExecutorProposalInboxRow = typeof executorProposalInbox.$inferSelect;
export type MatchingRunRow = typeof matchingRuns.$inferSelect;
export type MatchingCandidateRow = typeof matchingCandidates.$inferSelect;

export const matchingCaseEmbeddings = pgTable(
  'matching_case_embeddings',
  {
    caseId: text('case_id').primaryKey(),
    contractorId: text('contractor_id').notNull(),
    embeddingModel: text('embedding_model').notNull(),
    embedding: vector('embedding', { dimensions: 384 }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('matching_case_embeddings_contractor_idx').on(table.contractorId)],
);

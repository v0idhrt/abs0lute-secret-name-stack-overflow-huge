import type {
  CollaborationProposalStatus,
  CollaborationProposalTzSnapshot,
  ContractorSummary,
  ContractorVerificationStatus,
  DesiredTimeline,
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
  ],
);

export type MatchingContractorRow = typeof matchingContractors.$inferSelect;
export type CollaborationProposalRow = typeof collaborationProposals.$inferSelect;

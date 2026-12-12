import type {
  CollaborationFormatNegotiation,
  CollaborationStatusHistoryEntry,
  CommercialProposalVersion,
} from '@app/shared';
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Versioned Commercial Proposal (КП). The structured payload lives in `details`
 * so the proposal version can evolve without a migration per field, while the
 * lookup columns stay queryable.
 */
export const commercialProposals = pgTable(
  'commercial_proposals',
  {
    id: text('id').primaryKey(),
    proposalGroupId: text('proposal_group_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    threadId: text('thread_id').notNull(),
    contractorId: text('contractor_id').notNull(),
    customerUserId: uuid('customer_user_id').notNull(),
    version: integer('version').notNull(),
    details: jsonb('details').$type<CommercialProposalVersion>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('commercial_proposals_session_idx').on(table.sessionId),
    index('commercial_proposals_thread_idx').on(table.threadId),
  ],
);

/**
 * Format negotiation and bilateral confirmation state for one interaction
 * thread. A thread starts with a derived "negotiating" state and is persisted
 * only after the first action.
 */
export const collaborationNegotiations = pgTable(
  'collaboration_negotiations',
  {
    threadId: text('thread_id').primaryKey(),
    sessionId: uuid('session_id').notNull(),
    contractorId: text('contractor_id').notNull(),
    customerUserId: uuid('customer_user_id').notNull(),
    details: jsonb('details').$type<CollaborationFormatNegotiation>().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('collaboration_negotiations_session_idx').on(table.sessionId)],
);

/**
 * Audit trail of FLOW 02 transitions (proposal versions, format choices,
 * confirmations, deal creation, search resumption).
 */
export const collaborationStatusHistory = pgTable(
  'collaboration_status_history',
  {
    id: text('id').primaryKey(),
    sessionId: uuid('session_id').notNull(),
    threadId: text('thread_id'),
    details: jsonb('details').$type<CollaborationStatusHistoryEntry>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('collaboration_status_history_session_idx').on(table.sessionId),
    index('collaboration_status_history_thread_idx').on(table.threadId),
  ],
);

export type CommercialProposalRow = typeof commercialProposals.$inferSelect;
export type CollaborationNegotiationRow = typeof collaborationNegotiations.$inferSelect;
export type CollaborationStatusHistoryRow = typeof collaborationStatusHistory.$inferSelect;

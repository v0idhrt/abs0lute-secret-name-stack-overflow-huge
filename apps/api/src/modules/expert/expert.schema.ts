import type {
  ExpertConclusion,
  ExpertProfile,
  ExpertQuestion,
  ExpertRequest,
  ExpertSectionReview,
} from '@app/shared';
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Internal state of an ExpertRequest. Public DTO fields that are computed from
 * the live project (current snapshot, assigned expert card, questions,
 * conclusions) are hydrated by the service, while everything that must survive
 * a project change is persisted here.
 */
export type ExpertRequestDetails = Omit<
  ExpertRequest,
  | 'assignedExpert'
  | 'currentProjectSnapshotVersion'
  | 'questions'
  | 'conclusions'
  | 'latestConclusion'
  | 'recommendedReturnStage'
  | 'hasActiveConcludedDeal'
> & {
  /** Experts who used to be assigned and therefore lost access immediately. */
  previousExpertUserIds: string[];
  /** Expert's working draft of section reviews, never shown to the customer. */
  sectionReviewsDraft: ExpertSectionReview[];
  /** Cached deterministic/LLM materials summary for the 07.04 work card. */
  aiMaterialsSummary: string | null;
  aiMaterialsSummaryKey: string | null;
  /** Per-user last viewed timestamps used to derive unread message counters. */
  lastViewedByUserId: Record<string, string>;
};

export const expertProfiles = pgTable('expert_profiles', {
  userId: uuid('user_id').primaryKey(),
  admissionStatus: text('admission_status').notNull(),
  availability: text('availability').notNull(),
  details: jsonb('details').$type<ExpertProfile>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const expertRequests = pgTable(
  'expert_requests',
  {
    id: uuid('id').primaryKey(),
    requestNumber: text('request_number').notNull().unique(),
    sessionId: uuid('session_id').notNull(),
    businessProfileId: uuid('business_profile_id').notNull(),
    customerUserId: uuid('customer_user_id').notNull(),
    assignedExpertUserId: uuid('assigned_expert_user_id'),
    status: text('status').notNull(),
    details: jsonb('details').$type<ExpertRequestDetails>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('expert_requests_session_idx').on(table.sessionId),
    index('expert_requests_business_profile_idx').on(table.businessProfileId),
    index('expert_requests_customer_idx').on(table.customerUserId),
    index('expert_requests_assigned_expert_idx').on(table.assignedExpertUserId),
    index('expert_requests_status_idx').on(table.status),
  ],
);

export const expertQuestions = pgTable(
  'expert_questions',
  {
    id: uuid('id').primaryKey(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => expertRequests.id, { onDelete: 'cascade' }),
    expertUserId: uuid('expert_user_id').notNull(),
    status: text('status').notNull(),
    details: jsonb('details').$type<ExpertQuestion>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('expert_questions_request_idx').on(table.requestId),
    index('expert_questions_expert_idx').on(table.expertUserId),
    index('expert_questions_status_idx').on(table.status),
  ],
);

export const expertConclusions = pgTable(
  'expert_conclusions',
  {
    id: uuid('id').primaryKey(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => expertRequests.id, { onDelete: 'cascade' }),
    expertUserId: uuid('expert_user_id').notNull(),
    version: integer('version').notNull(),
    publicationStatus: text('publication_status').notNull(),
    details: jsonb('details').$type<ExpertConclusion>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('expert_conclusions_request_idx').on(table.requestId),
    index('expert_conclusions_expert_idx').on(table.expertUserId),
    index('expert_conclusions_status_idx').on(table.publicationStatus),
  ],
);

export type ExpertProfileRow = typeof expertProfiles.$inferSelect;
export type ExpertRequestRow = typeof expertRequests.$inferSelect;
export type ExpertQuestionRow = typeof expertQuestions.$inferSelect;
export type ExpertConclusionRow = typeof expertConclusions.$inferSelect;

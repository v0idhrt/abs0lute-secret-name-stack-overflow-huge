import type { PartnerCase, PartnerProfile } from '@app/shared';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const partnerProfiles = pgTable(
  'partner_profiles',
  {
    id: uuid('id').primaryKey(),
    displayName: text('display_name').notNull(),
    organizationName: text('organization_name'),
    acquisitionMechanism: text('acquisition_mechanism').notNull(),
    sourceCaseId: uuid('source_case_id'),
    verificationStatus: text('verification_status').notNull(),
    availability: text('availability').notNull(),
    entryFeeFree: boolean('entry_fee_free').notNull().default(true),
    casesTransferredCount: integer('cases_transferred_count').notNull().default(0),
    completedCasesCount: integer('completed_cases_count').notNull().default(0),
    returnedToPlatformCount: integer('returned_to_platform_count').notNull().default(0),
    details: jsonb('details').$type<PartnerProfile>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('partner_profiles_status_idx').on(table.verificationStatus),
    index('partner_profiles_availability_idx').on(table.availability),
    index('partner_profiles_acquisition_idx').on(table.acquisitionMechanism),
  ],
);

export const partnerCases = pgTable(
  'partner_cases',
  {
    id: uuid('id').primaryKey(),
    caseNumber: text('case_number').notNull().unique(),
    diagnosticSessionId: uuid('diagnostic_session_id'),
    businessRequestId: uuid('business_request_id'),
    customerUserId: uuid('customer_user_id'),
    partnerId: uuid('partner_id').references(() => partnerProfiles.id, { onDelete: 'set null' }),
    stage: text('stage').notNull(),
    interactionModel: text('interaction_model'),
    keepsCaseInEcosystem: boolean('keeps_case_in_ecosystem').notNull().default(true),
    customerConsentStatus: text('customer_consent_status').notNull().default('not_requested'),
    assignedCuratorUserId: uuid('assigned_curator_user_id'),
    details: jsonb('details').$type<PartnerCase>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('partner_cases_session_idx').on(table.diagnosticSessionId),
    index('partner_cases_customer_idx').on(table.customerUserId),
    index('partner_cases_partner_idx').on(table.partnerId),
    index('partner_cases_stage_idx').on(table.stage),
    index('partner_cases_consent_idx').on(table.customerConsentStatus),
  ],
);

export type PartnerProfileRow = typeof partnerProfiles.$inferSelect;
export type PartnerCaseRow = typeof partnerCases.$inferSelect;

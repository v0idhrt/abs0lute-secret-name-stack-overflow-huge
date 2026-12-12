import type {
  BusinessDocumentKind,
  CustomerTrack,
  DeepSearchSummary,
  DocumentExtractionStatus,
  EmployeeRange,
  InteractionHistoryItem,
  LegalEntityType,
  RequestStatus,
  RequestType,
  SystemCategory,
  SystemUsageStatus,
  TrackedStringField,
  TrackedStringListField,
} from '@app/shared';
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const businessProfiles = pgTable(
  'business_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUserId: uuid('owner_user_id').notNull(),
    organizationId: uuid('organization_id'),
    customerTrack: text('customer_track').$type<CustomerTrack>().notNull(),
    companyName: text('company_name').notNull(),
    inn: text('inn'),
    legalEntityType: text('legal_entity_type').$type<LegalEntityType | null>(),
    website: text('website'),
    industry: jsonb('industry').$type<TrackedStringField>().notNull(),
    businessDescription: jsonb('business_description').$type<TrackedStringField>().notNull(),
    businessModel: jsonb('business_model').$type<TrackedStringField>().notNull(),
    activities: jsonb('activities').$type<TrackedStringListField>().notNull(),
    productsAndServices: jsonb('products_and_services').$type<TrackedStringListField>().notNull(),
    clientCategories: jsonb('client_categories').$type<TrackedStringListField>().notNull(),
    geography: jsonb('geography').$type<TrackedStringField>().notNull(),
    employeeRange: text('employee_range').$type<EmployeeRange | null>(),
    locationsCount: integer('locations_count'),
    lastDeepSearch: jsonb('last_deep_search').$type<DeepSearchSummary | null>().default(null),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('business_profiles_owner_idx').on(table.ownerUserId),
    index('business_profiles_org_idx').on(table.organizationId),
  ],
);

export const businessMembers = pgTable(
  'business_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessProfileId: uuid('business_profile_id')
      .notNull()
      .references(() => businessProfiles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    memberRole: text('member_role').$type<'owner' | 'member'>().notNull().default('owner'),
    position: text('position'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('business_members_profile_idx').on(table.businessProfileId),
    index('business_members_user_idx').on(table.userId),
  ],
);

export const businessSystems = pgTable(
  'business_systems',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessProfileId: uuid('business_profile_id')
      .notNull()
      .references(() => businessProfiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    category: text('category').$type<SystemCategory>().notNull(),
    usageStatus: text('usage_status').$type<SystemUsageStatus>().notNull(),
    purpose: text('purpose'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('business_systems_profile_idx').on(table.businessProfileId)],
);

export const businessRequests = pgTable(
  'business_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessProfileId: uuid('business_profile_id')
      .notNull()
      .references(() => businessProfiles.id, { onDelete: 'cascade' }),
    createdByUserId: uuid('created_by_user_id').notNull(),
    sourceProjectId: uuid('source_project_id'),
    preselectedContractorId: text('preselected_contractor_id'),
    rawQuery: text('raw_query').notNull(),
    requestType: text('request_type').$type<RequestType>().notNull(),
    identifiedProblem: text('identified_problem'),
    rootCauses: text('root_causes'),
    desiredOutcome: text('desired_outcome'),
    diagnosticSummary: text('diagnostic_summary'),
    recommendedSolution: text('recommended_solution'),
    selectedSolution: text('selected_solution'),
    status: text('status').$type<RequestStatus>().notNull().default('draft'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('business_requests_profile_idx').on(table.businessProfileId)],
);

export const businessInteractions = pgTable(
  'business_interactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessProfileId: uuid('business_profile_id')
      .notNull()
      .references(() => businessProfiles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    businessRequestId: uuid('business_request_id').references(() => businessRequests.id, {
      onDelete: 'set null',
    }),
    actionType: text('action_type').$type<InteractionHistoryItem['actionType']>().notNull(),
    summary: text('summary').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('business_interactions_profile_idx').on(table.businessProfileId)],
);

export const businessDocuments = pgTable(
  'business_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessProfileId: uuid('business_profile_id')
      .notNull()
      .references(() => businessProfiles.id, { onDelete: 'cascade' }),
    businessRequestId: uuid('business_request_id').references(() => businessRequests.id, {
      onDelete: 'set null',
    }),
    uploadedByUserId: uuid('uploaded_by_user_id').notNull(),
    kind: text('kind').$type<BusinessDocumentKind>().notNull().default('other'),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageBucket: text('storage_bucket').notNull(),
    storageKey: text('storage_key').notNull(),
    extractedText: text('extracted_text'),
    extractedCharCount: integer('extracted_char_count').notNull().default(0),
    extractionStatus: text('extraction_status').$type<DocumentExtractionStatus>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('business_documents_profile_idx').on(table.businessProfileId)],
);

export type BusinessProfileRow = typeof businessProfiles.$inferSelect;
export type NewBusinessProfileRow = typeof businessProfiles.$inferInsert;
export type BusinessMemberRow = typeof businessMembers.$inferSelect;
export type NewBusinessMemberRow = typeof businessMembers.$inferInsert;
export type BusinessSystemRow = typeof businessSystems.$inferSelect;
export type NewBusinessSystemRow = typeof businessSystems.$inferInsert;
export type BusinessRequestRow = typeof businessRequests.$inferSelect;
export type NewBusinessRequestRow = typeof businessRequests.$inferInsert;
export type BusinessInteractionRow = typeof businessInteractions.$inferSelect;
export type NewBusinessInteractionRow = typeof businessInteractions.$inferInsert;
export type BusinessDocumentRow = typeof businessDocuments.$inferSelect;
export type NewBusinessDocumentRow = typeof businessDocuments.$inferInsert;

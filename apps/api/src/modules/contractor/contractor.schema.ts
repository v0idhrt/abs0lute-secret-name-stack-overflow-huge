import type {
  ContractorFullProfile,
  DocumentAccessLogEntry,
  TransactionalStatsSeed,
} from '@app/shared';
import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { ContractorRecord } from './contractor.profile';

export const contractorProfiles = pgTable('contractor_profiles', {
  id: text('id').primaryKey(),
  ownerUserId: uuid('owner_user_id').unique(),
  organizationId: uuid('organization_id'),
  verificationStatus: text('verification_status')
    .$type<ContractorFullProfile['verificationStatus']>()
    .notNull(),
  details: jsonb('details').$type<Omit<ContractorRecord, 'stats'>>().notNull(),
  txStats: jsonb('tx_stats').$type<TransactionalStatsSeed>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contractorDocumentAccessLogs = pgTable('contractor_document_access_logs', {
  id: uuid('id').primaryKey(),
  contractorId: text('contractor_id')
    .notNull()
    .references(() => contractorProfiles.id),
  caseId: text('case_id').notNull(),
  documentId: text('document_id').notNull(),
  accessedByUserId: uuid('accessed_by_user_id').notNull(),
  accessedByName: text('accessed_by_name').notNull(),
  accessedByRole: text('accessed_by_role')
    .$type<DocumentAccessLogEntry['accessedByRole']>()
    .notNull(),
  action: text('action').$type<DocumentAccessLogEntry['action']>().notNull(),
  accessedAt: timestamp('accessed_at', { withTimezone: true, mode: 'string' }).notNull(),
});

export function toRow({
  stats,
  ...details
}: ContractorRecord): typeof contractorProfiles.$inferInsert {
  const p = details.profile;
  return {
    id: p.id,
    ownerUserId: p.ownerUserId,
    organizationId: p.organizationId ?? null,
    verificationStatus: p.verificationStatus,
    details,
    txStats: stats,
    createdAt: new Date(p.createdAt),
    updatedAt: new Date(p.updatedAt),
  };
}

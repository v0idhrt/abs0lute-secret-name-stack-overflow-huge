import type { OrganizationAccessStatus, OrganizationMemberRole } from '@app/shared';
import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * FLOW 08 v2.0 (Section 4) — Organizations, Organization Members & Organization Invitations.
 * Stored independently from BusinessProfile and ContractorProfile so users can act across
 * multiple organizations and both customer/contractor sides with deterministic self-dealing guards.
 */
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    displayName: text('display_name').notNull(),
    legalName: text('legal_name'),
    inn: text('inn'),
    createdByUserId: uuid('created_by_user_id').notNull(),
    customerProfileId: uuid('customer_profile_id'),
    contractorProfileId: text('contractor_profile_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('organizations_inn_idx').on(table.inn),
    index('organizations_created_by_idx').on(table.createdByUserId),
    index('organizations_customer_profile_idx').on(table.customerProfileId),
    index('organizations_contractor_profile_idx').on(table.contractorProfileId),
  ],
);

export const organizationMembers = pgTable(
  'organization_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    role: text('role').$type<OrganizationMemberRole>().notNull().default('owner'),
    status: text('status').$type<OrganizationAccessStatus>().notNull().default('active'),
    position: text('position'),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('organization_members_org_idx').on(table.organizationId),
    index('organization_members_user_idx').on(table.userId),
  ],
);

export const organizationInvitations = pgTable(
  'organization_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    invitedByUserId: uuid('invited_by_user_id').notNull(),
    phone: text('phone'),
    inviteToken: text('invite_token'),
    role: text('role').$type<OrganizationMemberRole>().notNull(),
    status: text('status').$type<OrganizationAccessStatus>().notNull().default('invited'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedByUserId: uuid('accepted_by_user_id'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('organization_invitations_org_idx').on(table.organizationId)],
);

export type OrganizationRow = typeof organizations.$inferSelect;
export type NewOrganizationRow = typeof organizations.$inferInsert;
export type OrganizationMemberRow = typeof organizationMembers.$inferSelect;
export type NewOrganizationMemberRow = typeof organizationMembers.$inferInsert;
export type OrganizationInvitationRow = typeof organizationInvitations.$inferSelect;
export type NewOrganizationInvitationRow = typeof organizationInvitations.$inferInsert;

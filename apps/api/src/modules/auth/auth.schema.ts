import type { CustomerProfile, ExecutorProfile, UserRole } from '@app/shared';
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Auth module-owned user accounts shared by both platform roles.
 * Role-specific data is stored in dedicated jsonb profile columns.
 */
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  phone: text('phone').unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').$type<UserRole>().notNull(),
  fullName: text('full_name').notNull(),
  isDemo: boolean('is_demo').notNull().default(false),
  customerProfile: jsonb('customer_profile').$type<CustomerProfile | null>().default(null),
  executorProfile: jsonb('executor_profile').$type<ExecutorProfile | null>().default(null),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;

/**
 * Rotating opaque refresh tokens. Raw tokens are never stored: `tokenHash`
 * keeps only the SHA-256 hex digest, and the active role is preserved so a
 * dual-role session stays on the role the user switched to.
 */
export const authRefreshTokens = pgTable(
  'auth_refresh_tokens',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    activeRole: text('active_role').$type<UserRole>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedByTokenId: uuid('replaced_by_token_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('auth_refresh_tokens_user_id_idx').on(table.userId),
    index('auth_refresh_tokens_expires_at_idx').on(table.expiresAt),
  ],
);

export type AuthRefreshTokenRow = typeof authRefreshTokens.$inferSelect;
export type NewAuthRefreshTokenRow = typeof authRefreshTokens.$inferInsert;

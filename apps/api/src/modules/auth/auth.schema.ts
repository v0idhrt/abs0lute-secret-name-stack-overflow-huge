import type { CustomerProfile, ExecutorProfile, UserRole } from '@app/shared';
import { boolean, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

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

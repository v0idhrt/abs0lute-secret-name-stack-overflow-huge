import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Canonical module-scoped Drizzle schema.
 * Each backend module owns its own `*.schema.ts` file (auto-discovered by drizzle-kit).
 */
export const systemAuditEvents = pgTable('system_audit_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventType: text('event_type').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

import type { getDb } from '@api/core/db';

/**
 * FLOW 02 collaboration state is created on demand: every interaction thread
 * starts from a derived "negotiating" state, proposals appear on the first
 * executor action and the audit trail grows with every transition. There is no
 * baseline dataset to insert, so the seed stays a safe idempotent no-op that
 * can run on every deploy without touching existing demo negotiations.
 */
export async function seedCollaboration(_db: ReturnType<typeof getDb>): Promise<void> {
  // Intentionally empty.
}

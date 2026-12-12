import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedDemoUsers } from '@api/modules/auth';
import { seedDemoBusinessProfile } from '@api/modules/business-profile';
import { seedCollaboration } from '@api/modules/collaboration';
import { seedContractors } from '@api/modules/contractor';
import { seedDeals } from '@api/modules/deals';
import { seedDiagnosticRagCases } from '@api/modules/diagnostic';
import { seedExpertSupport } from '@api/modules/expert';
import { seedMatchingContractors } from '@api/modules/matching';
import { seedOrganizations } from '@api/modules/organizations';
import { seedPartnerNetwork } from '@api/modules/partner-network';
import { systemAuditEvents } from '@api/modules/system/system.schema';
import { count } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { config } from './config';

const currentDir = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = resolve(currentDir, '../../drizzle');

export async function runMigrateAndSeed(databaseUrl = config.DATABASE_URL): Promise<void> {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run migrations and seed');
  }

  const sql = postgres(databaseUrl, { max: 1 });
  const db = drizzle(sql);

  try {
    console.info('[db:bootstrap] Ensuring pgvector extension is enabled...');
    await sql`CREATE EXTENSION IF NOT EXISTS vector`;

    console.info(`[db:bootstrap] Applying migrations from ${migrationsFolder}...`);
    await migrate(db, { migrationsFolder });

    console.info('[db:bootstrap] Running idempotent seed...');
    await seedDemoUsers(db);
    await seedOrganizations(db);
    await seedDemoBusinessProfile(db);
    await seedDiagnosticRagCases(db);
    await seedExpertSupport(db);
    await seedContractors(db);
    await seedMatchingContractors(db);
    await seedCollaboration(db);
    await seedDeals(db);
    await seedPartnerNetwork(db);

    const existing = await db.select({ value: count() }).from(systemAuditEvents);
    const total = existing[0]?.value ?? 0;

    if (total === 0) {
      await db.insert(systemAuditEvents).values({
        eventType: 'system.bootstrapped',
        payload: {
          seededAt: new Date().toISOString(),
          note: 'Initial idempotent bootstrap seed',
        },
      });
      console.info('[db:bootstrap] Inserted initial bootstrap audit event.');
    } else {
      console.info('[db:bootstrap] Database already seeded, skipping.');
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (import.meta.main) {
  runMigrateAndSeed()
    .then(() => {
      console.info('[db:bootstrap] Completed successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[db:bootstrap] Failed:', err);
      process.exit(1);
    });
}

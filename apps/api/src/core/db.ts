import type { DependencyStatus } from '@app/shared';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { config } from './config';

let sqlClient: Sql | null = null;
let dbInstance: PostgresJsDatabase | null = null;

export interface DatabaseDiagnosticsProbe {
  status: DependencyStatus;
  latencyMs: number | null;
  appliedMigrations: number | null;
  usersCount: number | null;
}

export function getDb(): PostgresJsDatabase {
  if (!config.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured');
  }
  if (!dbInstance) {
    sqlClient = postgres(config.DATABASE_URL, {
      max: 10,
      idle_timeout: 20,
      connect_timeout: 5,
    });
    dbInstance = drizzle(sqlClient);
  }
  return dbInstance;
}

export async function checkDatabaseHealth(): Promise<DependencyStatus> {
  if (!config.DATABASE_URL) {
    return 'unconfigured';
  }
  try {
    const probe = postgres(config.DATABASE_URL, {
      max: 1,
      connect_timeout: 2,
      idle_timeout: 1,
    });
    try {
      await probe`SELECT 1`;
      return 'up';
    } finally {
      await probe.end({ timeout: 1 });
    }
  } catch {
    return 'down';
  }
}

export async function probeDatabaseDiagnostics(): Promise<DatabaseDiagnosticsProbe> {
  if (!config.DATABASE_URL) {
    return {
      status: 'unconfigured',
      latencyMs: null,
      appliedMigrations: null,
      usersCount: null,
    };
  }

  const start = performance.now();
  try {
    const probe = postgres(config.DATABASE_URL, {
      max: 1,
      connect_timeout: 2,
      idle_timeout: 1,
    });
    try {
      await probe`SELECT 1`;
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;

      let appliedMigrations: number | null = null;
      try {
        const rows = await probe<Array<{ count: string }>>`
          SELECT COUNT(*)::text AS count FROM drizzle.__drizzle_migrations
        `;
        const parsed = Number.parseInt(rows[0]?.count ?? '', 10);
        appliedMigrations = Number.isNaN(parsed) ? null : parsed;
      } catch {
        appliedMigrations = null;
      }

      let usersCount: number | null = null;
      try {
        const rows = await probe<Array<{ count: string }>>`
          SELECT COUNT(*)::text AS count FROM public.users
        `;
        const parsed = Number.parseInt(rows[0]?.count ?? '', 10);
        usersCount = Number.isNaN(parsed) ? null : parsed;
      } catch {
        usersCount = null;
      }

      return {
        status: 'up',
        latencyMs,
        appliedMigrations,
        usersCount,
      };
    } finally {
      await probe.end({ timeout: 1 });
    }
  } catch {
    return {
      status: 'down',
      latencyMs: null,
      appliedMigrations: null,
      usersCount: null,
    };
  }
}

export async function closeDatabase(): Promise<void> {
  if (sqlClient) {
    await sqlClient.end({ timeout: 5 });
    sqlClient = null;
    dbInstance = null;
  }
}

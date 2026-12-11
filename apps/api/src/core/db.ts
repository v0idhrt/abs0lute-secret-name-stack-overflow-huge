import type { DependencyStatus } from '@app/shared';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { config } from './config';

let sqlClient: Sql | null = null;
let dbInstance: PostgresJsDatabase | null = null;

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

export async function closeDatabase(): Promise<void> {
  if (sqlClient) {
    await sqlClient.end({ timeout: 5 });
    sqlClient = null;
    dbInstance = null;
  }
}

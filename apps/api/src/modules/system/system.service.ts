import { config } from '@api/core/config';
import { checkDatabaseHealth } from '@api/core/db';
import { llmGateway } from '@api/core/llm';
import type { SystemHealth } from '@app/shared';

const startedAt = Date.now();

export async function getSystemHealth(): Promise<SystemHealth> {
  const dbStatus = await checkDatabaseHealth();
  const llmStatus = llmGateway.mode === 'mock' ? 'mock' : 'up';

  return {
    status: dbStatus === 'down' ? 'degraded' : 'ok',
    service: '@app/api',
    version: '0.1.0',
    environment: config.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    dependencies: {
      database: dbStatus,
      llmGateway: llmStatus,
    },
  };
}

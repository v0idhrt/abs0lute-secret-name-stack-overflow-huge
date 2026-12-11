import { config } from '@api/core/config';
import { checkDatabaseHealth, probeDatabaseDiagnostics } from '@api/core/db';
import { llmGateway } from '@api/core/llm';
import { getMetricsSnapshot, renderPrometheusMetrics } from '@api/core/metrics';
import {
  fetchPrometheusTargetsAndAlerts,
  probePrometheusOverview,
  queryPrometheusInstant,
  queryPrometheusRange,
} from '@api/core/prometheus-client';
import { checkRedisHealth, probeRedisDiagnostics } from '@api/core/redis';
import { checkObjectStorageHealth, probeObjectStorageDiagnostics } from '@api/core/storage';
import type {
  PrometheusProxyResponse,
  PrometheusQueryParams,
  PrometheusRangeQueryParams,
  PrometheusTargetsResponse,
  SystemDiagnostics,
  SystemHealth,
} from '@app/shared';

const startedAt = Date.now();

export async function getSystemHealth(): Promise<SystemHealth> {
  const [dbStatus, redisStatus, objectStorageStatus] = await Promise.all([
    checkDatabaseHealth(),
    checkRedisHealth(),
    checkObjectStorageHealth(),
  ]);
  const llmStatus = llmGateway.mode === 'mock' ? 'mock' : 'up';
  const isDegraded =
    dbStatus === 'down' || redisStatus === 'down' || objectStorageStatus === 'down';

  return {
    status: isDegraded ? 'degraded' : 'ok',
    service: '@app/api',
    version: '0.1.0',
    environment: config.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    dependencies: {
      database: dbStatus,
      redis: redisStatus,
      llmGateway: llmStatus,
      objectStorage: objectStorageStatus,
    },
  };
}

export async function getSystemDiagnostics(): Promise<SystemDiagnostics> {
  const [database, redis, objectStorage, prometheus] = await Promise.all([
    probeDatabaseDiagnostics(),
    probeRedisDiagnostics(),
    probeObjectStorageDiagnostics(),
    probePrometheusOverview(),
  ]);

  const metricsSnapshot = getMetricsSnapshot();
  const memory = process.memoryUsage();
  const isDegraded =
    database.status === 'down' || redis.status === 'down' || objectStorage.status === 'down';

  return {
    status: isDegraded ? 'degraded' : 'ok',
    service: '@app/api',
    version: '0.1.0',
    environment: config.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    process: {
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
    },
    storage: {
      authStorageMode: config.DATABASE_URL ? 'postgres' : 'in-memory',
      database,
      redis,
      objectStorage,
    },
    http: metricsSnapshot.http,
    llmGateway: {
      mode: llmGateway.mode,
      configuredModel: config.LLM_MODEL,
      totalRequests: metricsSnapshot.llm.totalRequests,
      totalDurationMs: metricsSnapshot.llm.totalDurationMs,
      byProviderStatus: metricsSnapshot.llm.byProviderStatus,
    },
    domainEvents: metricsSnapshot.domainEvents,
    prometheus,
    recentErrors: metricsSnapshot.recentErrors,
    slowRequests: metricsSnapshot.slowRequests,
    recentLlmCalls: metricsSnapshot.recentLlmCalls,
  };
}

export function getSystemMetricsText(): string {
  return renderPrometheusMetrics();
}

export async function querySystemPrometheusInstant(
  params: PrometheusQueryParams,
): Promise<PrometheusProxyResponse> {
  return queryPrometheusInstant(params);
}

export async function querySystemPrometheusRange(
  params: PrometheusRangeQueryParams,
): Promise<PrometheusProxyResponse> {
  return queryPrometheusRange(params);
}

export async function getSystemPrometheusTargets(): Promise<PrometheusTargetsResponse> {
  return fetchPrometheusTargetsAndAlerts();
}

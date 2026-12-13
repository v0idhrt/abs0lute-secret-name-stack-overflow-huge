import type { DependencyStatus } from '@app/shared';
import Redis from 'ioredis';
import { config } from './config';

let redisInstance: Redis | null = null;

export interface RedisDiagnosticsProbe {
  status: DependencyStatus;
  latencyMs: number | null;
}

export function getRedis(): Redis {
  if (!config.REDIS_URL) {
    throw new Error('REDIS_URL is not configured');
  }
  if (!redisInstance) {
    redisInstance = new Redis(config.REDIS_URL, {
      maxRetriesPerRequest: 2,
      connectTimeout: 3_000,
      lazyConnect: false,
    });
    redisInstance.on('error', () => {
      // Callers handle Redis unavailability via fallback; avoid unhandled error events.
    });
  }
  return redisInstance;
}

export async function checkRedisHealth(): Promise<DependencyStatus> {
  if (!config.REDIS_URL) {
    return 'unconfigured';
  }
  const probe = new Redis(config.REDIS_URL, {
    maxRetriesPerRequest: 0,
    connectTimeout: 2_000,
    enableOfflineQueue: false,
    lazyConnect: true,
  });

  try {
    await probe.connect();
    const reply = await probe.ping();
    return reply === 'PONG' ? 'up' : 'down';
  } catch {
    return 'down';
  } finally {
    probe.disconnect();
  }
}

export async function probeRedisDiagnostics(): Promise<RedisDiagnosticsProbe> {
  if (!config.REDIS_URL) {
    return { status: 'unconfigured', latencyMs: null };
  }

  const probe = new Redis(config.REDIS_URL, {
    maxRetriesPerRequest: 0,
    connectTimeout: 2_000,
    enableOfflineQueue: false,
    lazyConnect: true,
  });

  const start = performance.now();
  try {
    await probe.connect();
    const reply = await probe.ping();
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    return reply === 'PONG' ? { status: 'up', latencyMs } : { status: 'down', latencyMs: null };
  } catch {
    return { status: 'down', latencyMs: null };
  } finally {
    probe.disconnect();
  }
}

export async function closeRedis(): Promise<void> {
  if (redisInstance) {
    await redisInstance.quit().catch(() => {
      redisInstance?.disconnect();
    });
    redisInstance = null;
  }
}

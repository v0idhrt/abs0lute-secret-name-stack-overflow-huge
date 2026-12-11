import type { DependencyStatus } from '@app/shared';
import Redis from 'ioredis';
import { config } from './config';

let redisInstance: Redis | null = null;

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

export async function closeRedis(): Promise<void> {
  if (redisInstance) {
    await redisInstance.quit().catch(() => {
      redisInstance?.disconnect();
    });
    redisInstance = null;
  }
}

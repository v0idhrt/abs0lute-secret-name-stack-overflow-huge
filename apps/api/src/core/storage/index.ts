import type { DependencyStatus, ObjectStorageDiagnostics } from '@app/shared';
import { type AppConfig, config } from '../config';
import { InMemoryObjectStorageAdapter } from './in-memory.adapter';
import { S3ObjectStorageAdapter } from './s3.adapter';
import type { ObjectStorageGateway } from './storage.port';

export type ObjectStorageConfig = Pick<
  AppConfig,
  'S3_ENDPOINT' | 'S3_REGION' | 'S3_BUCKET' | 'S3_ACCESS_KEY' | 'S3_SECRET_KEY' | 'S3_TIMEOUT_MS'
> &
  Partial<AppConfig>;

export function createObjectStorage(cfg: ObjectStorageConfig = config): ObjectStorageGateway {
  const endpoint = cfg.S3_ENDPOINT?.trim();
  if (endpoint && endpoint.length > 0) {
    return new S3ObjectStorageAdapter({
      endpoint,
      region: cfg.S3_REGION,
      bucket: cfg.S3_BUCKET,
      accessKey: cfg.S3_ACCESS_KEY,
      secretKey: cfg.S3_SECRET_KEY,
      timeoutMs: cfg.S3_TIMEOUT_MS,
    });
  }

  return new InMemoryObjectStorageAdapter(cfg.S3_BUCKET);
}

export const objectStorage: ObjectStorageGateway = createObjectStorage();

export async function checkObjectStorageHealth(
  gateway: ObjectStorageGateway = objectStorage,
): Promise<DependencyStatus> {
  const probe = await gateway.probeHealth();
  return probe.status;
}

export async function probeObjectStorageDiagnostics(
  gateway: ObjectStorageGateway = objectStorage,
): Promise<ObjectStorageDiagnostics> {
  const probe = await gateway.probeHealth();
  return {
    mode: gateway.mode,
    status: probe.status,
    endpoint: gateway.endpoint,
    bucket: gateway.bucket,
    latencyMs: probe.latencyMs,
  };
}

export function resetInMemoryObjectStorageForTests(): void {
  if (objectStorage instanceof InMemoryObjectStorageAdapter) {
    objectStorage.clear();
  }
}

export { InMemoryObjectStorageAdapter } from './in-memory.adapter';
export { type S3AdapterOptions, S3ObjectStorageAdapter } from './s3.adapter';
export * from './storage.port';

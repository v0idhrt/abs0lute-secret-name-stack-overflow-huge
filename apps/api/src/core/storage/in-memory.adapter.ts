import { createHash } from 'node:crypto';
import type { ObjectStorageMode } from '@app/shared';
import {
  assertValidStorageKey,
  type GetObjectResult,
  type HeadObjectResult,
  type ObjectStorageGateway,
  type ObjectStorageHealthProbe,
  type PutObjectInput,
  type PutObjectResult,
} from './storage.port';

interface StoredEntry {
  body: Uint8Array;
  contentType: string;
  etag: string;
}

export class InMemoryObjectStorageAdapter implements ObjectStorageGateway {
  readonly mode: ObjectStorageMode = 'in-memory';
  readonly bucket: string;
  readonly endpoint: string | null = null;

  private readonly objects = new Map<string, StoredEntry>();

  constructor(bucket = 'platform-documents') {
    this.bucket = bucket;
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const validKey = assertValidStorageKey(input.key);
    const rawBytes =
      typeof input.body === 'string'
        ? new Uint8Array(Buffer.from(input.body, 'utf8'))
        : new Uint8Array(input.body);
    const etag = createHash('sha256').update(rawBytes).digest('hex');

    this.objects.set(validKey, {
      body: rawBytes,
      contentType: input.contentType || 'application/octet-stream',
      etag,
    });

    return {
      key: validKey,
      bucket: this.bucket,
      sizeBytes: rawBytes.byteLength,
      etag,
    };
  }

  async getObject(key: string): Promise<GetObjectResult | null> {
    const validKey = assertValidStorageKey(key);
    const entry = this.objects.get(validKey);
    if (!entry) {
      return null;
    }
    return {
      body: new Uint8Array(entry.body),
      contentType: entry.contentType,
      sizeBytes: entry.body.byteLength,
      etag: entry.etag,
    };
  }

  async headObject(key: string): Promise<HeadObjectResult> {
    const validKey = assertValidStorageKey(key);
    const entry = this.objects.get(validKey);
    if (!entry) {
      return {
        exists: false,
        sizeBytes: null,
        contentType: null,
      };
    }
    return {
      exists: true,
      sizeBytes: entry.body.byteLength,
      contentType: entry.contentType,
    };
  }

  async deleteObject(key: string): Promise<void> {
    const validKey = assertValidStorageKey(key);
    this.objects.delete(validKey);
  }

  createPresignedDownloadUrl(_key: string, _expiresInSeconds?: number): string | null {
    return null;
  }

  async probeHealth(): Promise<ObjectStorageHealthProbe> {
    return {
      status: 'mock',
      latencyMs: 0,
    };
  }

  clear(): void {
    this.objects.clear();
  }
}

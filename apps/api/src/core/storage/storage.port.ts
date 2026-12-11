import type { DependencyStatus, ObjectStorageMode } from '@app/shared';

export interface PutObjectInput {
  key: string;
  body: Uint8Array | string;
  contentType: string;
}

export interface PutObjectResult {
  key: string;
  bucket: string;
  sizeBytes: number;
  etag: string | null;
}

export interface GetObjectResult {
  body: Uint8Array;
  contentType: string;
  sizeBytes: number;
  etag: string | null;
}

export interface HeadObjectResult {
  exists: boolean;
  sizeBytes: number | null;
  contentType: string | null;
}

export interface ObjectStorageHealthProbe {
  status: DependencyStatus;
  latencyMs: number | null;
}

export interface ObjectStorageGateway {
  readonly mode: ObjectStorageMode;
  readonly bucket: string;
  readonly endpoint: string | null;
  putObject(input: PutObjectInput): Promise<PutObjectResult>;
  getObject(key: string): Promise<GetObjectResult | null>;
  headObject(key: string): Promise<HeadObjectResult>;
  deleteObject(key: string): Promise<void>;
  createPresignedDownloadUrl(key: string, expiresInSeconds?: number): string | null;
  probeHealth(): Promise<ObjectStorageHealthProbe>;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates and normalizes an object storage key, rejecting traversal, leading slashes,
 * backslashes, empty segments, and ASCII control characters.
 */
export function assertValidStorageKey(key: string): string {
  if (!key || key.trim().length === 0) {
    throw new Error('Invalid storage key: key must not be empty');
  }
  if (key.startsWith('/') || key.endsWith('/')) {
    throw new Error('Invalid storage key: key must not start or end with "/"');
  }
  if (key.includes('\\')) {
    throw new Error('Invalid storage key: backslashes are not allowed');
  }
  if (hasControlCharacters(key)) {
    throw new Error('Invalid storage key: control characters are not allowed');
  }

  const segments = key.split('/');
  for (const segment of segments) {
    if (segment.length === 0 || segment === '.' || segment === '..') {
      throw new Error(`Invalid storage key: forbidden path segment "${segment}"`);
    }
  }

  return key;
}

import { createHash, createHmac } from 'node:crypto';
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

const AWS_ALGORITHM = 'AWS4-HMAC-SHA256';
const AWS_SERVICE = 's3';
const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const MAX_PRESIGN_EXPIRES_SECONDS = 604_800; // 7 days (SigV4 maximum)

export interface S3AdapterOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function formatAmzTimestamps(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString();
  // YYYY-MM-DDTHH:mm:ss.sssZ -> YYYYMMDDTHHMMSSZ & YYYYMMDD
  const dateStamp = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}`;
  const timeStamp = `${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
  return {
    amzDate: `${dateStamp}T${timeStamp}Z`,
    dateStamp,
  };
}

function normalizeEtag(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^W\//, '').replace(/^"|"$/g, '');
  return trimmed.length > 0 ? trimmed : null;
}

function roundMs(value: number): number {
  return Math.round(Math.max(0, value) * 100) / 100;
}

export class S3ObjectStorageAdapter implements ObjectStorageGateway {
  readonly mode: ObjectStorageMode = 's3';
  readonly bucket: string;
  readonly endpoint: string;

  private readonly parsedEndpoint: URL;
  private readonly basePathPrefix: string;
  private readonly region: string;
  private readonly accessKey: string;
  private readonly secretKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;

  private bucketEnsured = false;
  private ensureBucketPromise: Promise<void> | null = null;

  constructor(options: S3AdapterOptions) {
    const trimmedEndpoint = options.endpoint.trim().replace(/\/+$/, '');
    this.parsedEndpoint = new URL(trimmedEndpoint);
    this.endpoint = trimmedEndpoint;
    this.basePathPrefix = this.parsedEndpoint.pathname.replace(/\/+$/, '');
    this.region = options.region.trim() || 'ru-central-1';
    this.bucket = options.bucket.trim() || 'platform-documents';
    this.accessKey = options.accessKey;
    this.secretKey = options.secretKey;
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.now = options.now ?? (() => new Date());
  }

  private buildCanonicalUri(key?: string): string {
    const encodedBucket = encodeRfc3986(this.bucket);
    const parts: string[] = [];

    if (this.basePathPrefix && this.basePathPrefix !== '/') {
      for (const seg of this.basePathPrefix.split('/').filter(Boolean)) {
        parts.push(encodeRfc3986(seg));
      }
    }
    parts.push(encodedBucket);

    if (key !== undefined) {
      const validKey = assertValidStorageKey(key);
      for (const seg of validKey.split('/')) {
        parts.push(encodeRfc3986(seg));
      }
    }

    return `/${parts.join('/')}`;
  }

  private deriveSigningKey(dateStamp: string): Buffer {
    const kDate = hmacSha256(`AWS4${this.secretKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, AWS_SERVICE);
    return hmacSha256(kService, 'aws4_request');
  }

  private async signedFetch(input: {
    method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
    key?: string;
    body?: Uint8Array;
    contentType?: string;
  }): Promise<Response> {
    const canonicalUri = this.buildCanonicalUri(input.key);
    const url = `${this.parsedEndpoint.origin}${canonicalUri}`;
    const host = this.parsedEndpoint.host;
    const { amzDate, dateStamp } = formatAmzTimestamps(this.now());
    const credentialScope = `${dateStamp}/${this.region}/${AWS_SERVICE}/aws4_request`;

    const payloadHash =
      input.body && input.body.byteLength > 0 ? sha256Hex(input.body) : EMPTY_SHA256;

    const headerEntries: Array<[string, string]> = [
      ['host', host],
      ['x-amz-content-sha256', payloadHash],
      ['x-amz-date', amzDate],
    ];
    if (input.contentType) {
      headerEntries.push(['content-type', input.contentType]);
    }
    headerEntries.sort(([a], [b]) => a.localeCompare(b));

    const canonicalHeaders = headerEntries
      .map(([name, value]) => `${name}:${value.trim().replace(/\s+/g, ' ')}\n`)
      .join('');
    const signedHeaders = headerEntries.map(([name]) => name).join(';');

    const canonicalRequest = [
      input.method,
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const stringToSign = [
      AWS_ALGORITHM,
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = this.deriveSigningKey(dateStamp);
    const signature = createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

    const headers = new Headers();
    headers.set('x-amz-date', amzDate);
    headers.set('x-amz-content-sha256', payloadHash);
    headers.set(
      'authorization',
      `${AWS_ALGORITHM} Credential=${this.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    );
    if (input.contentType) {
      headers.set('content-type', input.contentType);
    }

    const requestBody = input.body
      ? new Uint8Array(input.body.buffer, input.body.byteOffset, input.body.byteLength).slice()
      : undefined;

    return this.fetchImpl(url, {
      method: input.method,
      headers,
      body: requestBody,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }

  private async ensureBucket(): Promise<void> {
    if (this.bucketEnsured) {
      return;
    }

    if (!this.ensureBucketPromise) {
      this.ensureBucketPromise = (async () => {
        const headRes = await this.signedFetch({ method: 'HEAD' });
        if (headRes.ok) {
          this.bucketEnsured = true;
          return;
        }

        if (headRes.status !== 404) {
          throw new Error(
            `S3 bucket check failed for "${this.bucket}" with HTTP ${headRes.status}`,
          );
        }

        const createRes = await this.signedFetch({ method: 'PUT' });
        if (createRes.ok || createRes.status === 409) {
          this.bucketEnsured = true;
          return;
        }

        const detail = await createRes.text().catch(() => '');
        throw new Error(
          `S3 bucket creation failed for "${this.bucket}" with HTTP ${createRes.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
        );
      })().finally(() => {
        this.ensureBucketPromise = null;
      });
    }

    await this.ensureBucketPromise;
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const validKey = assertValidStorageKey(input.key);
    const bodyBytes =
      typeof input.body === 'string' ? new Uint8Array(Buffer.from(input.body, 'utf8')) : input.body;

    await this.ensureBucket();

    const res = await this.signedFetch({
      method: 'PUT',
      key: validKey,
      body: bodyBytes,
      contentType: input.contentType || 'application/octet-stream',
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(
        `S3 putObject failed for "${validKey}" with HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }

    return {
      key: validKey,
      bucket: this.bucket,
      sizeBytes: bodyBytes.byteLength,
      etag: normalizeEtag(res.headers.get('etag')),
    };
  }

  async getObject(key: string): Promise<GetObjectResult | null> {
    const validKey = assertValidStorageKey(key);
    const res = await this.signedFetch({
      method: 'GET',
      key: validKey,
    });

    if (res.status === 404) {
      return null;
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(
        `S3 getObject failed for "${validKey}" with HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }

    const buffer = new Uint8Array(await res.arrayBuffer());
    return {
      body: buffer,
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      sizeBytes: buffer.byteLength,
      etag: normalizeEtag(res.headers.get('etag')),
    };
  }

  async headObject(key: string): Promise<HeadObjectResult> {
    const validKey = assertValidStorageKey(key);
    const res = await this.signedFetch({
      method: 'HEAD',
      key: validKey,
    });

    if (res.status === 404) {
      return {
        exists: false,
        sizeBytes: null,
        contentType: null,
      };
    }

    if (!res.ok) {
      throw new Error(`S3 headObject failed for "${validKey}" with HTTP ${res.status}`);
    }

    const contentLengthHeader = res.headers.get('content-length');
    const parsedLength =
      contentLengthHeader !== null ? Number.parseInt(contentLengthHeader, 10) : Number.NaN;

    return {
      exists: true,
      sizeBytes: Number.isFinite(parsedLength) && parsedLength >= 0 ? parsedLength : null,
      contentType: res.headers.get('content-type'),
    };
  }

  async deleteObject(key: string): Promise<void> {
    const validKey = assertValidStorageKey(key);
    const res = await this.signedFetch({
      method: 'DELETE',
      key: validKey,
    });

    if (res.status === 404 || res.ok) {
      return;
    }

    const detail = await res.text().catch(() => '');
    throw new Error(
      `S3 deleteObject failed for "${validKey}" with HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
    );
  }

  createPresignedDownloadUrl(key: string, expiresInSeconds = 900): string {
    const validKey = assertValidStorageKey(key);
    const clampedExpires = Math.max(
      1,
      Math.min(MAX_PRESIGN_EXPIRES_SECONDS, Math.trunc(expiresInSeconds)),
    );

    const canonicalUri = this.buildCanonicalUri(validKey);
    const host = this.parsedEndpoint.host;
    const { amzDate, dateStamp } = formatAmzTimestamps(this.now());
    const credentialScope = `${dateStamp}/${this.region}/${AWS_SERVICE}/aws4_request`;

    const queryPairs: Array<[string, string]> = [
      ['X-Amz-Algorithm', AWS_ALGORITHM],
      ['X-Amz-Credential', `${this.accessKey}/${credentialScope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(clampedExpires)],
      ['X-Amz-SignedHeaders', 'host'],
    ];

    const encodedQueryPairs = queryPairs
      .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as [string, string])
      .sort(([aKey, aVal], [bKey, bVal]) =>
        aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
      );

    const canonicalQueryString = encodedQueryPairs.map(([k, v]) => `${k}=${v}`).join('&');
    const canonicalHeaders = `host:${host}\n`;
    const signedHeaders = 'host';

    const canonicalRequest = [
      'GET',
      canonicalUri,
      canonicalQueryString,
      canonicalHeaders,
      signedHeaders,
      UNSIGNED_PAYLOAD,
    ].join('\n');

    const stringToSign = [
      AWS_ALGORITHM,
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = this.deriveSigningKey(dateStamp);
    const signature = createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

    return `${this.parsedEndpoint.origin}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
  }

  async probeHealth(): Promise<ObjectStorageHealthProbe> {
    const start = performance.now();
    try {
      const res = await this.signedFetch({ method: 'HEAD' });
      const latencyMs = roundMs(performance.now() - start);
      // 200/204 means bucket exists; 404 means S3 server is reachable and authenticated, bucket will be created lazily on first upload
      if (res.ok || res.status === 404) {
        if (res.ok) {
          this.bucketEnsured = true;
        }
        return { status: 'up', latencyMs };
      }
      return { status: 'down', latencyMs: null };
    } catch {
      return { status: 'down', latencyMs: null };
    }
  }
}

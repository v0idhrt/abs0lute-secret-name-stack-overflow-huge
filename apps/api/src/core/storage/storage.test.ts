import { createHash, createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createObjectStorage, InMemoryObjectStorageAdapter, S3ObjectStorageAdapter } from './index';

const TEST_ACCESS_KEY = 'test_s3_access';
const TEST_SECRET_KEY = 'test_s3_super_secret_key_2026';
const TEST_REGION = 'ru-central-1';
const TEST_BUCKET = 'platform-docs-test';

function sha256Hex(data: Buffer | Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function verifySigV4Header(
  req: IncomingMessage,
  rawBody: Buffer,
  secretKey: string,
): { valid: boolean; reason?: string } {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('AWS4-HMAC-SHA256 ')) {
    return { valid: false, reason: 'Missing AWS4-HMAC-SHA256 Authorization header' };
  }

  const credMatch = auth.match(/Credential=([^,\s]+)/);
  const signedMatch = auth.match(/SignedHeaders=([^,\s]+)/);
  const sigMatch = auth.match(/Signature=([0-9a-f]+)/);
  if (!credMatch?.[1] || !signedMatch?.[1] || !sigMatch?.[1]) {
    return { valid: false, reason: 'Malformed Authorization header' };
  }

  const credParts = credMatch[1].split('/');
  const [accessKey, dateStamp, region, service, terminator] = credParts;
  if (
    accessKey !== TEST_ACCESS_KEY ||
    region !== TEST_REGION ||
    service !== 's3' ||
    terminator !== 'aws4_request' ||
    !dateStamp
  ) {
    return { valid: false, reason: `Invalid credential scope: ${credMatch[1]}` };
  }

  const amzDate = String(req.headers['x-amz-date'] ?? '');
  const payloadHash = String(req.headers['x-amz-content-sha256'] ?? '');
  const expectedPayloadHash = sha256Hex(rawBody);
  if (payloadHash !== expectedPayloadHash) {
    return {
      valid: false,
      reason: `Payload hash mismatch: got ${payloadHash}, expected ${expectedPayloadHash}`,
    };
  }

  const signedHeaderNames = signedMatch[1].split(';');
  const canonicalHeaders = signedHeaderNames
    .map(
      (name) =>
        `${name}:${String(req.headers[name] ?? '')
          .trim()
          .replace(/\s+/g, ' ')}\n`,
    )
    .join('');

  const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
  const canonicalRequest = [
    req.method ?? 'GET',
    parsedUrl.pathname,
    '',
    canonicalHeaders,
    signedMatch[1],
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const expectedSig = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  if (expectedSig !== sigMatch[1]) {
    return { valid: false, reason: 'Signature mismatch' };
  }

  return { valid: true };
}

function verifyPresignedQuery(
  req: IncomingMessage,
  secretKey: string,
): { valid: boolean; reason?: string } {
  const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
  const params = parsedUrl.searchParams;
  const algorithm = params.get('X-Amz-Algorithm');
  const credential = params.get('X-Amz-Credential');
  const amzDate = params.get('X-Amz-Date');
  const expires = params.get('X-Amz-Expires');
  const signedHeaders = params.get('X-Amz-SignedHeaders');
  const signature = params.get('X-Amz-Signature');

  if (!algorithm || !credential || !amzDate || !expires || !signedHeaders || !signature) {
    return { valid: false, reason: 'Missing presigned query parameters' };
  }
  if (algorithm !== 'AWS4-HMAC-SHA256' || signedHeaders !== 'host') {
    return { valid: false, reason: 'Unexpected algorithm or signed headers' };
  }

  const [accessKey, dateStamp, region, service, terminator] = credential.split('/');
  if (
    accessKey !== TEST_ACCESS_KEY ||
    !dateStamp ||
    region !== TEST_REGION ||
    service !== 's3' ||
    terminator !== 'aws4_request'
  ) {
    return { valid: false, reason: 'Invalid presigned credential scope' };
  }

  const rawQuery = parsedUrl.search.slice(1);
  const withoutSig = rawQuery
    .split('&')
    .filter((pair) => !pair.startsWith('X-Amz-Signature='))
    .join('&');

  const host = String(req.headers.host ?? '');
  const canonicalRequest = [
    req.method ?? 'GET',
    parsedUrl.pathname,
    withoutSig,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const expectedSig = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  if (expectedSig !== signature) {
    return { valid: false, reason: 'Presigned signature mismatch' };
  }

  return { valid: true };
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe('object storage port & adapters', () => {
  describe('InMemoryObjectStorageAdapter', () => {
    it('supports put, head, get, delete, health probe, and key validation', async () => {
      const storage = new InMemoryObjectStorageAdapter('test-bucket');
      expect(storage.mode).toBe('in-memory');
      expect(storage.endpoint).toBeNull();
      expect(storage.bucket).toBe('test-bucket');

      const health = await storage.probeHealth();
      expect(health).toEqual({ status: 'mock', latencyMs: 0 });
      expect(storage.createPresignedDownloadUrl('docs/a.txt')).toBeNull();

      const putRes = await storage.putObject({
        key: 'profiles/p1/doc.txt',
        body: 'Привет, мир!',
        contentType: 'text/plain; charset=utf-8',
      });
      expect(putRes.bucket).toBe('test-bucket');
      expect(putRes.sizeBytes).toBe(Buffer.byteLength('Привет, мир!', 'utf8'));
      expect(putRes.etag).toBeTruthy();

      const head = await storage.headObject('profiles/p1/doc.txt');
      expect(head).toEqual({
        exists: true,
        sizeBytes: putRes.sizeBytes,
        contentType: 'text/plain; charset=utf-8',
      });

      const fetched = await storage.getObject('profiles/p1/doc.txt');
      expect(fetched).not.toBeNull();
      expect(Buffer.from(fetched?.body ?? []).toString('utf8')).toBe('Привет, мир!');

      await storage.deleteObject('profiles/p1/doc.txt');
      expect(await storage.getObject('profiles/p1/doc.txt')).toBeNull();
      expect(await storage.headObject('profiles/p1/doc.txt')).toEqual({
        exists: false,
        sizeBytes: null,
        contentType: null,
      });

      await expect(
        storage.putObject({ key: '../escape.txt', body: 'x', contentType: 'text/plain' }),
      ).rejects.toThrow(/Invalid storage key/);
    });

    it('falls back to in-memory adapter in createObjectStorage when S3_ENDPOINT is unset', () => {
      const storage = createObjectStorage({
        S3_ENDPOINT: undefined,
        S3_REGION: 'ru-central-1',
        S3_BUCKET: 'fallback-bucket',
        S3_ACCESS_KEY: 'a',
        S3_SECRET_KEY: 'b',
        S3_TIMEOUT_MS: 5000,
      });
      expect(storage.mode).toBe('in-memory');
      expect(storage.bucket).toBe('fallback-bucket');
    });
  });

  describe('S3ObjectStorageAdapter (AWS SigV4 over local HTTP mock S3 server)', () => {
    let server: Server;
    let endpoint = '';
    const buckets = new Set<string>();
    const objects = new Map<string, { body: Buffer; contentType: string; etag: string }>();
    const recordedRequests: Array<{ method: string; path: string; payloadHash: string | null }> =
      [];
    let forceStatus: number | null = null;

    beforeAll(async () => {
      server = createServer(async (req, res) => {
        const rawBody = await readBody(req);
        const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        recordedRequests.push({
          method: req.method ?? 'GET',
          path: parsedUrl.pathname,
          payloadHash:
            typeof req.headers['x-amz-content-sha256'] === 'string'
              ? req.headers['x-amz-content-sha256']
              : null,
        });

        if (forceStatus !== null) {
          res.writeHead(forceStatus);
          res.end('Forced error');
          return;
        }

        const isPresigned = parsedUrl.searchParams.has('X-Amz-Signature');
        const authCheck = isPresigned
          ? verifyPresignedQuery(req, TEST_SECRET_KEY)
          : verifySigV4Header(req, rawBody, TEST_SECRET_KEY);

        if (!authCheck.valid) {
          res.writeHead(403, { 'content-type': 'text/plain' });
          res.end(`Forbidden: ${authCheck.reason}`);
          return;
        }

        const pathParts = parsedUrl.pathname.slice(1).split('/').filter(Boolean);
        const bucket = decodeURIComponent(pathParts[0] ?? '');
        const keyParts = pathParts.slice(1).map((seg) => decodeURIComponent(seg));
        const objectKey = keyParts.join('/');

        // Bucket-level operations
        if (keyParts.length === 0) {
          if (req.method === 'HEAD') {
            res.writeHead(buckets.has(bucket) ? 200 : 404);
            res.end();
            return;
          }
          if (req.method === 'PUT') {
            buckets.add(bucket);
            res.writeHead(200);
            res.end();
            return;
          }
          res.writeHead(405);
          res.end();
          return;
        }

        const fullId = `${bucket}/${objectKey}`;
        if (!buckets.has(bucket)) {
          res.writeHead(404);
          res.end('NoSuchBucket');
          return;
        }

        if (req.method === 'PUT') {
          const etag = sha256Hex(rawBody);
          const contentType = String(req.headers['content-type'] ?? 'application/octet-stream');
          objects.set(fullId, { body: rawBody, contentType, etag });
          res.writeHead(200, { etag: `"${etag}"` });
          res.end();
          return;
        }

        if (req.method === 'GET') {
          const entry = objects.get(fullId);
          if (!entry) {
            res.writeHead(404);
            res.end('NoSuchKey');
            return;
          }
          res.writeHead(200, {
            'content-type': entry.contentType,
            'content-length': String(entry.body.byteLength),
            etag: `"${entry.etag}"`,
          });
          res.end(entry.body);
          return;
        }

        if (req.method === 'HEAD') {
          const entry = objects.get(fullId);
          if (!entry) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, {
            'content-type': entry.contentType,
            'content-length': String(entry.body.byteLength),
            etag: `"${entry.etag}"`,
          });
          res.end();
          return;
        }

        if (req.method === 'DELETE') {
          objects.delete(fullId);
          res.writeHead(204);
          res.end();
          return;
        }

        res.writeHead(405);
        res.end();
      });

      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve());
      });
      const address = server.address() as AddressInfo;
      endpoint = `http://127.0.0.1:${address.port}`;
    });

    afterAll(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    });

    beforeEach(() => {
      buckets.clear();
      objects.clear();
      recordedRequests.length = 0;
      forceStatus = null;
    });

    function createAdapter(): S3ObjectStorageAdapter {
      return new S3ObjectStorageAdapter({
        endpoint,
        region: TEST_REGION,
        bucket: TEST_BUCKET,
        accessKey: TEST_ACCESS_KEY,
        secretKey: TEST_SECRET_KEY,
        timeoutMs: 3_000,
      });
    }

    it('auto-creates bucket lazily (HEAD 404 -> PUT), signs requests with SigV4, and executes PUT/GET/HEAD/DELETE', async () => {
      const adapter = createAdapter();
      expect(adapter.mode).toBe('s3');
      expect(adapter.endpoint).toBe(endpoint);

      const payload = Buffer.from('Техническое задание v1 — интеграция CRM + 1С', 'utf8');
      const key = 'business-profiles/p-1/docs/tz-2026.md';

      const putRes = await adapter.putObject({
        key,
        body: payload,
        contentType: 'text/markdown; charset=utf-8',
      });

      expect(putRes.bucket).toBe(TEST_BUCKET);
      expect(putRes.key).toBe(key);
      expect(putRes.sizeBytes).toBe(payload.byteLength);
      expect(putRes.etag).toBe(sha256Hex(payload));

      // Verify lazy bucket creation sequence: HEAD bucket -> PUT bucket -> PUT object
      expect(recordedRequests.slice(0, 3).map((r) => `${r.method} ${r.path}`)).toEqual([
        `HEAD /${TEST_BUCKET}`,
        `PUT /${TEST_BUCKET}`,
        `PUT /${TEST_BUCKET}/${key}`,
      ]);
      expect(recordedRequests[2]?.payloadHash).toBe(sha256Hex(payload));

      // Second upload should NOT re-run HEAD/PUT bucket
      await adapter.putObject({
        key: 'business-profiles/p-1/docs/second.txt',
        body: 'second file',
        contentType: 'text/plain',
      });
      const bucketCreates = recordedRequests.filter(
        (r) => r.method === 'PUT' && r.path === `/${TEST_BUCKET}`,
      );
      expect(bucketCreates).toHaveLength(1);

      const headRes = await adapter.headObject(key);
      expect(headRes).toEqual({
        exists: true,
        sizeBytes: payload.byteLength,
        contentType: 'text/markdown; charset=utf-8',
      });

      const getRes = await adapter.getObject(key);
      expect(getRes).not.toBeNull();
      expect(Buffer.from(getRes?.body ?? []).toString('utf8')).toBe(payload.toString('utf8'));
      expect(getRes?.contentType).toBe('text/markdown; charset=utf-8');

      await adapter.deleteObject(key);
      expect(await adapter.getObject(key)).toBeNull();
      expect((await adapter.headObject(key)).exists).toBe(false);
    });

    it('generates valid SigV4 presigned GET URLs with UNSIGNED-PAYLOAD', async () => {
      const adapter = createAdapter();
      const key = 'profiles/u-1/spec-final.txt';
      await adapter.putObject({
        key,
        body: 'Presigned content payload',
        contentType: 'text/plain',
      });

      const presignedUrl = adapter.createPresignedDownloadUrl(key, 300);
      const parsed = new URL(presignedUrl);
      expect(parsed.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
      expect(parsed.searchParams.get('X-Amz-Expires')).toBe('300');
      expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe('host');
      expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);

      const downloadRes = await fetch(presignedUrl);
      expect(downloadRes.status).toBe(200);
      expect(await downloadRes.text()).toBe('Presigned content payload');
    });

    it('rejects path traversal and malformed storage keys before sending HTTP requests', async () => {
      const adapter = createAdapter();
      const badKeys = [
        '',
        '   ',
        '/leading/slash',
        'trailing/',
        'a/../b',
        'a/./b',
        'a//b',
        'a\\b',
        'a\u0000b',
      ];

      for (const badKey of badKeys) {
        await expect(
          adapter.putObject({ key: badKey, body: 'x', contentType: 'text/plain' }),
        ).rejects.toThrow(/Invalid storage key/);
        expect(() => adapter.createPresignedDownloadUrl(badKey)).toThrow(/Invalid storage key/);
      }

      expect(recordedRequests).toHaveLength(0);
    });

    it('reports health status accurately (up vs down)', async () => {
      const adapter = createAdapter();

      // Server up even before bucket exists (404 on HEAD bucket) -> up
      const freshHealth = await adapter.probeHealth();
      expect(freshHealth.status).toBe('up');
      expect(freshHealth.latencyMs).toBeTypeOf('number');

      // Server returns 500 -> down
      forceStatus = 500;
      const errHealth = await adapter.probeHealth();
      expect(errHealth).toEqual({ status: 'down', latencyMs: null });

      // Unreachable endpoint -> down
      const offlineAdapter = new S3ObjectStorageAdapter({
        endpoint: 'http://127.0.0.1:1',
        region: TEST_REGION,
        bucket: TEST_BUCKET,
        accessKey: TEST_ACCESS_KEY,
        secretKey: TEST_SECRET_KEY,
        timeoutMs: 500,
      });
      const offlineHealth = await offlineAdapter.probeHealth();
      expect(offlineHealth).toEqual({ status: 'down', latencyMs: null });
    });
  });
});

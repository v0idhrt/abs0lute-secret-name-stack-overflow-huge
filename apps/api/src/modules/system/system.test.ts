import { createApp } from '@api/app';
import { config } from '@api/core/config';
import { createLlmGateway, MockLlmAdapter } from '@api/core/llm';
import {
  recordErrorEvent,
  recordSlowRequest,
  redactSensitiveText,
  resetMetricsForTests,
} from '@api/core/metrics';
import {
  PrometheusProxyResponseSchema,
  PrometheusTargetsResponseSchema,
  SystemDiagnosticsSchema,
  SystemHealthSchema,
  SystemTeapotResponseSchema,
} from '@app/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('system module', () => {
  const app = createApp();
  const originalDiagnosticsToken = config.DIAGNOSTICS_TOKEN;
  const originalPrometheusUrl = config.PROMETHEUS_URL;

  beforeEach(() => {
    resetMetricsForTests();
    config.DIAGNOSTICS_TOKEN = originalDiagnosticsToken;
    config.PROMETHEUS_URL = originalPrometheusUrl;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    config.DIAGNOSTICS_TOKEN = originalDiagnosticsToken;
    config.PROMETHEUS_URL = originalPrometheusUrl;
  });

  it('returns valid health payload matching shared contract', async () => {
    const res = await app.request('/api/v1/system/health');
    expect(res.status).toBe(200);

    const body = await res.json();
    const parsed = SystemHealthSchema.safeParse(body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.service).toBe('@app/api');
      expect(parsed.data.dependencies.redis).toBeDefined();
      expect(parsed.data.dependencies.objectStorage).toBeDefined();
      expect(parsed.data.status).toBe('ok');
    }
  });

  it('exposes Prometheus exposition metrics on /api/metrics and /api/v1/system/metrics', async () => {
    await app.request('/api/v1/system/health');
    await app.request('/api/v1/unknown-route');

    const rootMetricsRes = await app.request('/api/metrics');
    expect(rootMetricsRes.status).toBe(200);
    expect(rootMetricsRes.headers.get('content-type')).toContain('text/plain');

    const rootText = await rootMetricsRes.text();
    expect(rootText).toContain('platform_http_requests_total');
    expect(rootText).toContain('platform_http_request_duration_seconds_bucket');
    expect(rootText).toContain('platform_http_errors_total');

    const systemMetricsRes = await app.request('/api/v1/system/metrics');
    expect(systemMetricsRes.status).toBe(200);
    expect(systemMetricsRes.headers.get('content-type')).toContain('text/plain');

    const systemText = await systemMetricsRes.text();
    expect(systemText).toContain('platform_http_requests_total');
    expect(systemText).toContain('platform_http_errors_total');
  });

  it('exposes OpenAPI 3.1 specification with system telemetry routes', async () => {
    const res = await app.request('/api/openapi.json');
    expect(res.status).toBe(200);

    const spec = (await res.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/api/v1/system/health']).toBeDefined();
    expect(spec.paths['/api/v1/system/diagnostics']).toBeDefined();
    expect(spec.paths['/api/v1/system/metrics']).toBeDefined();
    expect(spec.paths['/api/v1/system/prometheus/query']).toBeDefined();
    expect(spec.paths['/api/v1/system/prometheus/query-range']).toBeDefined();
    expect(spec.paths['/api/v1/system/prometheus/targets']).toBeDefined();
    expect(spec.paths['/api/v1/system/teapot']).toBeDefined();
  });

  it('returns uniform structured 404 error', async () => {
    const res = await app.request('/api/v1/unknown-route');
    expect(res.status).toBe(404);

    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('defaults LLM gateway to deterministic mock when no API key is configured', async () => {
    const gateway = createLlmGateway({
      NODE_ENV: 'test',
      PORT: 3000,
      CORS_ORIGIN: '*',
      LLM_PROVIDER: 'auto',
      LLM_BASE_URL: 'http://localhost:11434/v1',
      LLM_MODEL: 'test-model',
      LLM_TIMEOUT_MS: 5000,
    });

    expect(gateway).toBeInstanceOf(MockLlmAdapter);
    const result = await gateway.complete({
      messages: [{ role: 'user', content: 'ping' }],
    });
    expect(result.provider).toBe('mock');
    expect(result.content).toContain('ping');
  });

  it('redacts Bearer tokens, JWTs, password/secret assignments, and DB/Redis credentials', () => {
    const sampleJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.sig_1234567890';
    const raw = [
      `Authorization: Bearer super.secret-token_123`,
      `jwt=${sampleJwt}`,
      `password=TopSecret123`,
      `{"secret":"my-api-secret"}`,
      `postgresql://app_user:db_pass@localhost:5432/platform`,
      `redis://default:redis_pass@localhost:6379/0`,
      `S3_SECRET_KEY=my_s3_secret_999`,
      `https://s3.local/bucket/file?X-Amz-Credential=admin%2F20261211%2Fru-central-1%2Fs3%2Faws4_request&X-Amz-Signature=deadbeef1234567890abcdef`,
    ].join(' | ');

    const scrubbed = redactSensitiveText(raw);
    expect(scrubbed).not.toContain('super.secret-token_123');
    expect(scrubbed).not.toContain(sampleJwt);
    expect(scrubbed).not.toContain('TopSecret123');
    expect(scrubbed).not.toContain('my-api-secret');
    expect(scrubbed).not.toContain('db_pass');
    expect(scrubbed).not.toContain('redis_pass');
    expect(scrubbed).not.toContain('my_s3_secret_999');
    expect(scrubbed).not.toContain('deadbeef1234567890abcdef');
    expect(scrubbed).not.toContain('admin%2F20261211');
    expect(scrubbed).toContain('Bearer [REDACTED]');
    expect(scrubbed).toContain('[REDACTED_JWT]');
    expect(scrubbed).toContain('postgresql://***:***@localhost:5432/platform');
    expect(scrubbed).toContain('redis://***:***@localhost:6379/0');
    expect(scrubbed).toContain('S3_SECRET_KEY=[REDACTED]');
    expect(scrubbed).toContain('X-Amz-Credential=[REDACTED]');
    expect(scrubbed).toContain('X-Amz-Signature=[REDACTED]');
  });

  it('returns valid diagnostics capturing validation errors, auth events, LLM calls, and redacted secrets', async () => {
    // 1. Trigger a 400 VALIDATION_ERROR on auth route
    const validationRes = await app.request('/api/v1/auth/register/customer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    expect(validationRes.status).toBe(400);

    // 2. Trigger a 401 UNAUTHORIZED auth error + domain event
    const unauthorizedRes = await app.request('/api/v1/auth/me');
    expect(unauthorizedRes.status).toBe(401);

    // 3. Trigger a MockLlmAdapter call
    const mockLlm = new MockLlmAdapter();
    await mockLlm.complete({
      operation: 'diagnostics.test',
      messages: [{ role: 'user', content: 'hello telemetry' }],
    });

    // 4. Record an error containing sensitive JWT and Bearer tokens
    const leakedJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZG1pbiJ9.signature_secret_value';
    recordErrorEvent({
      method: 'POST',
      route: '/api/v1/test-secret',
      status: 500,
      code: 'SECRET_TEST',
      message: `Failed with Bearer tok_live_987654 and token ${leakedJwt}`,
      stack: 'Error: boom\n    at line1\n    at line2',
    });

    // 5. Record a slow request
    recordSlowRequest({
      method: 'GET',
      route: '/api/v1/slow-test',
      status: 200,
      durationMs: 420.5,
    });

    const diagRes = await app.request('/api/v1/system/diagnostics');
    expect(diagRes.status).toBe(200);

    const parsed = SystemDiagnosticsSchema.safeParse(await diagRes.json());
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }

    const diag = parsed.data;
    expect(diag.storage.authStorageMode).toBe(config.DATABASE_URL ? 'postgres' : 'in-memory');
    expect(diag.storage.objectStorage.mode).toBe(config.S3_ENDPOINT ? 's3' : 'in-memory');
    expect(diag.storage.objectStorage.bucket).toBe(config.S3_BUCKET);

    const validationErr = diag.recentErrors.find((event) => event.code === 'VALIDATION_ERROR');
    expect(validationErr).toBeDefined();
    expect(validationErr?.status).toBe(400);
    expect(validationErr?.details?.length).toBeGreaterThan(0);

    const authErr = diag.recentErrors.find((event) => event.code === 'UNAUTHORIZED');
    expect(authErr).toBeDefined();
    expect(authErr?.status).toBe(401);
    expect(authErr?.stack).toBeNull();

    const secretErr = diag.recentErrors.find((event) => event.code === 'SECRET_TEST');
    expect(secretErr).toBeDefined();
    expect(secretErr?.message).not.toContain('tok_live_987654');
    expect(secretErr?.message).not.toContain(leakedJwt);
    expect(secretErr?.message).toContain('Bearer [REDACTED]');
    expect(secretErr?.message).toContain('[REDACTED_JWT]');

    const authDomainEvent = diag.domainEvents.find(
      (item) => item.module === 'auth' && item.action === 'me' && item.outcome === 'unauthorized',
    );
    expect(authDomainEvent?.count).toBe(1);

    expect(diag.recentLlmCalls.length).toBeGreaterThanOrEqual(1);
    expect(diag.recentLlmCalls[0]?.operation).toBe('diagnostics.test');
    expect(diag.recentLlmCalls[0]?.provider).toBe('mock');
    expect(diag.recentLlmCalls[0]?.status).toBe('ok');

    expect(diag.slowRequests.some((item) => item.route === '/api/v1/slow-test')).toBe(true);

    const metricsRes = await app.request('/api/v1/system/metrics');
    expect(metricsRes.status).toBe(200);
    const metricsText = await metricsRes.text();
    expect(metricsText).toContain(
      'platform_domain_events_total{module="auth",action="me",outcome="unauthorized"} 1',
    );
    expect(metricsText).toContain('platform_slow_requests_total{route="/api/v1/slow-test"} 1');
  });

  it('handles Prometheus instant query gracefully when Prometheus is offline and when mocked online', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    const offlineRes = await app.request('/api/v1/system/prometheus/query?query=up');
    expect(offlineRes.status).toBe(200);
    const offlineBody = PrometheusProxyResponseSchema.parse(await offlineRes.json());
    expect(offlineBody.source).toBe('unavailable');
    expect(offlineBody.status).toBe('error');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'success',
          data: {
            resultType: 'vector',
            result: [{ metric: { job: 'platform-api' }, value: [1700000000, '1'] }],
          },
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );

    const onlineRes = await app.request('/api/v1/system/prometheus/query?query=up');
    expect(onlineRes.status).toBe(200);
    const onlineBody = PrometheusProxyResponseSchema.parse(await onlineRes.json());
    expect(onlineBody.source).toBe('prometheus');
    expect(onlineBody.status).toBe('success');
    expect(onlineBody.data).toEqual({
      resultType: 'vector',
      result: [{ metric: { job: 'platform-api' }, value: [1700000000, '1'] }],
    });
  });

  it('handles Prometheus range query, targets, and query validation errors', async () => {
    const invalidRes = await app.request('/api/v1/system/prometheus/query');
    expect(invalidRes.status).toBe(400);
    const invalidBody = (await invalidRes.json()) as { error: { code: string } };
    expect(invalidBody.error.code).toBe('VALIDATION_ERROR');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'success',
          data: {
            resultType: 'matrix',
            result: [{ metric: { job: 'platform-api' }, values: [[1700000000, '1']] }],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const rangeRes = await app.request(
      '/api/v1/system/prometheus/query-range?query=up&start=1700000000&end=1700000060&step=15s',
    );
    expect(rangeRes.status).toBe(200);
    const rangeBody = PrometheusProxyResponseSchema.parse(await rangeRes.json());
    expect(rangeBody.source).toBe('prometheus');
    expect(rangeBody.status).toBe('success');

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'success',
            data: {
              activeTargets: [
                {
                  labels: { job: 'platform-api', instance: 'api:3000' },
                  scrapeUrl: 'http://api:3000/api/metrics',
                  health: 'up',
                  lastScrape: '2026-12-11T00:00:00Z',
                  lastError: '',
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'success',
            data: { alerts: [] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const targetsRes = await app.request('/api/v1/system/prometheus/targets');
    expect(targetsRes.status).toBe(200);
    const targetsBody = PrometheusTargetsResponseSchema.parse(await targetsRes.json());
    expect(targetsBody.status).toBe('up');
    expect(targetsBody.activeTargets).toHaveLength(1);
    expect(targetsBody.activeTargets[0]?.job).toBe('platform-api');
  });

  it('enforces X-Diagnostics-Token only when DIAGNOSTICS_TOKEN is configured', async () => {
    config.DIAGNOSTICS_TOKEN = 'secret-diag-token-2026';

    const healthRes = await app.request('/api/v1/system/health');
    expect(healthRes.status).toBe(200);

    const forbiddenRes = await app.request('/api/v1/system/diagnostics');
    expect(forbiddenRes.status).toBe(403);
    const forbiddenBody = (await forbiddenRes.json()) as { error: { code: string } };
    expect(forbiddenBody.error.code).toBe('DIAGNOSTICS_FORBIDDEN');

    const metricsForbidden = await app.request('/api/v1/system/metrics', {
      headers: { 'x-diagnostics-token': 'wrong-token' },
    });
    expect(metricsForbidden.status).toBe(403);

    const allowedRes = await app.request('/api/v1/system/metrics', {
      headers: { 'x-diagnostics-token': 'secret-diag-token-2026' },
    });
    expect(allowedRes.status).toBe(200);
  });

  it('serves RFC 2324 teapot easter egg, hints on health, and records Prometheus discovery metrics', async () => {
    const healthRes = await app.request('/api/v1/system/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-easter-egg')).toBe('GET /api/v1/system/teapot');
    expect(healthRes.headers.get('x-built-with')).toContain('Bun');

    const coffeeRes = await app.request('/api/v1/system/teapot', {
      headers: { 'user-agent': 'Codex-Audit-Agent/1.0' },
    });
    expect(coffeeRes.status).toBe(418);
    expect(coffeeRes.headers.get('x-greeting')).toBe('Privet ot stack!');
    expect(coffeeRes.headers.get('x-teapot-status')).toBe('short-and-stout');
    expect(coffeeRes.headers.get('x-next-clue')).toBe('/api/v1/system/teapot?drink=tea');

    const coffeeBody = SystemTeapotResponseSchema.parse(await coffeeRes.json());
    expect(coffeeBody.status).toBe(418);
    expect(coffeeBody.served).toBe(false);
    expect(coffeeBody.drinkRequested).toBe('coffee');
    expect(coffeeBody.message).toContain('стак (stack)');
    expect(coffeeBody.note).toContain('Воронки Инноваций');
    expect(coffeeBody.discoveriesTotal).toBe(1);
    expect(coffeeBody.nextClue).toBe('/api/v1/system/teapot?drink=tea');

    const teaRes = await app.request('/api/v1/system/teapot?drink=tea', {
      headers: { 'user-agent': 'curl/8.7.1' },
    });
    expect(teaRes.status).toBe(200);
    expect(teaRes.headers.get('x-greeting')).toBe('Privet ot stack!');
    expect(teaRes.headers.get('x-achievement-unlocked')).toBe('curious-reviewer');

    const teaBody = SystemTeapotResponseSchema.parse(await teaRes.json());
    expect(teaBody.status).toBe(200);
    expect(teaBody.served).toBe(true);
    expect(teaBody.message).toContain('стак (stack)');
    expect(teaBody.note).toContain('bun run stack');
    expect(teaBody.achievement).toContain('Curious Reviewer');
    expect(teaBody.discoveriesTotal).toBe(2);

    const invalidRes = await app.request('/api/v1/system/teapot?drink=soda');
    expect(invalidRes.status).toBe(400);

    const metricsRes = await app.request('/api/v1/system/metrics');
    expect(metricsRes.status).toBe(200);
    const metricsText = await metricsRes.text();
    expect(metricsText).toContain(
      'platform_easter_egg_discoveries_total{egg="teapot",stage="418_coffee",caller="codex"} 1',
    );
    expect(metricsText).toContain(
      'platform_easter_egg_discoveries_total{egg="teapot",stage="200_tea",caller="curl"} 1',
    );
    expect(metricsText).toContain(
      'platform_domain_events_total{module="system",action="teapot_brew",outcome="teapot_418"} 1',
    );
    expect(metricsText).toContain(
      'platform_domain_events_total{module="system",action="teapot_brew",outcome="tea_served"} 1',
    );
    expect(metricsText).toContain('platform_hackathon_coffee_cups_remaining 0');
  });
});

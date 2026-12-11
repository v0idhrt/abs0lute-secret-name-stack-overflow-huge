import { createApp } from '@api/app';
import { createLlmGateway, MockLlmAdapter } from '@api/core/llm';
import { SystemHealthSchema } from '@app/shared';
import { describe, expect, it } from 'vitest';

describe('system module', () => {
  const app = createApp();

  it('returns valid health payload matching shared contract', async () => {
    const res = await app.request('/api/v1/system/health');
    expect(res.status).toBe(200);

    const body = await res.json();
    const parsed = SystemHealthSchema.safeParse(body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.service).toBe('@app/api');
    }
  });

  it('exposes OpenAPI 3.1 specification', async () => {
    const res = await app.request('/api/openapi.json');
    expect(res.status).toBe(200);

    const spec = (await res.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/api/v1/system/health']).toBeDefined();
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
});

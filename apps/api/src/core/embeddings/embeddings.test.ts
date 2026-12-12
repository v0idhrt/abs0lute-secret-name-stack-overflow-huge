import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config';
import { createLlmGateway } from '../llm';
import {
  getEmbeddingMetricsSummary,
  renderPrometheusMetrics,
  resetMetricsForTests,
} from '../metrics';
import { getRedis } from '../redis';
import { DeterministicEmbeddingAdapter } from './deterministic.adapter';
import { createEmbeddingGateway } from './index';
import { OpenAiCompatibleEmbeddingAdapter } from './openai.adapter';

vi.mock('../redis', () => ({ getRedis: vi.fn() }));

const testConfig = loadConfig({
  NODE_ENV: 'test',
  LLM_API_KEY: 'test-key',
});

function cosineOfUnitVectors(left: number[], right: number[]): number {
  return left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);
}

function embeddingResponse(...vectors: number[][]): Response {
  return Response.json({
    data: vectors.map((embedding, index) => ({ embedding, index })).reverse(),
  });
}

describe('embedding gateways', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetch);
    fetch.mockReset();
    vi.mocked(getRedis).mockReset();
    resetMetricsForTests();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('keeps auto mode offline in tests even when the LLM key is present', async () => {
    const gateway = createEmbeddingGateway(testConfig);
    expect(gateway.mode).toBe('deterministic');
    expect((await gateway.embedText({ text: 'Test' })).vector).toHaveLength(384);
    expect(createLlmGateway(testConfig).mode).toBe('mock');
    expect(createLlmGateway({ ...testConfig, LLM_PROVIDER: 'openai' }).mode).toBe('openai');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('produces finite, normalized, repeatable multilingual vectors with lexical similarity', async () => {
    const adapter = new DeterministicEmbeddingAdapter();
    const { vectors } = await adapter.embedBatch({
      texts: [
        'Автоматизация обработки заявок клиентов',
        'Автоматизация обработки заявки клиента',
        'Доставка арбузов по железной дороге',
        'Автоматизация обработки заявок клиентов',
        '  ',
        'CRM',
      ],
    });
    for (const vector of vectors) {
      expect(vector).toHaveLength(384);
      expect(vector.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...vector)).toBeCloseTo(1, 10);
    }
    const [first = [], similar = [], distinct = [], repeat] = vectors;
    expect(first).toEqual(repeat);
    expect(cosineOfUnitVectors(first, similar)).toBeGreaterThan(
      cosineOfUnitVectors(first, distinct),
    );
  });

  it('batches distinct misses, restores response order, and caches normalized vectors', async () => {
    fetch.mockResolvedValueOnce(embeddingResponse([3, 4], [...new Array<number>(384).fill(1), 99]));
    const adapter = createEmbeddingGateway({ ...testConfig, EMBEDDING_PROVIDER: 'openai' });
    const initial = await adapter.embedBatch({ texts: [' Первый ', 'Второй', 'Первый'] });
    expect(initial.provider).toBe('openai');
    expect(initial.cacheHits).toBe(0);
    expect(initial.vectors[0]?.slice(0, 4)).toEqual([0.6, 0.8, 0, 0]);
    expect(initial.vectors[0]).toHaveLength(384);
    expect(initial.vectors[1]).toHaveLength(384);
    expect(Math.hypot(...(initial.vectors[1] ?? []))).toBeCloseTo(1, 10);
    expect(initial.vectors[2]).toEqual(initial.vectors[0]);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://polza.ai/api/v1/embeddings',
      expect.objectContaining({
        body: JSON.stringify({
          model: 'qwen/qwen3-embedding-4b',
          input: ['Первый', 'Второй'],
          dimensions: 384,
          encoding_format: 'float',
        }),
      }),
    );

    initial.vectors[0]?.fill(0);
    const hit = await adapter.embedText({ text: 'Первый' });
    expect(hit.cached).toBe(true);
    expect(hit.vector).toEqual(initial.vectors[2]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(getEmbeddingMetricsSummary()).toMatchObject({ totalRequests: 2, cacheHits: 1 });
    expect(renderPrometheusMetrics()).toContain(
      'platform_embedding_cache_hits_total{provider="openai",model="qwen/qwen3-embedding-4b",operation="embeddings.embedText",status="ok"} 1',
    );
  });

  it('uses Redis across adapter instances and treats Redis failures as cache misses', async () => {
    const key = `embeddings:${createHash('sha256').update('qwen/qwen3-embedding-4b:384:Redis test').digest('hex')}`;
    const mget = vi.fn().mockResolvedValueOnce([null]).mockRejectedValueOnce(new Error('offline'));
    const set = vi.fn();
    const exec = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'));
    vi.mocked(getRedis).mockReturnValue({
      mget,
      pipeline: () => ({ set, exec }),
    } as unknown as ReturnType<typeof getRedis>);
    const cfg = { ...testConfig, REDIS_URL: 'redis://localhost:6379' };
    fetch
      .mockResolvedValueOnce(embeddingResponse([3, 4]))
      .mockResolvedValueOnce(embeddingResponse([1]));

    const writer = new OpenAiCompatibleEmbeddingAdapter(cfg);
    const fresh = await writer.embedText({ text: 'Redis test' });
    expect(fresh.cached).toBe(false);
    expect(mget).toHaveBeenCalledWith([key]);
    expect(set).toHaveBeenCalledWith(key, JSON.stringify(fresh.vector), 'EX', 604_800);

    const reader = new OpenAiCompatibleEmbeddingAdapter(cfg);
    const afterFailure = await reader.embedText({ text: 'Different text' });
    expect(afterFailure).toMatchObject({ provider: 'openai', cached: false });

    mget.mockResolvedValueOnce([JSON.stringify(fresh.vector)]);
    const hit = await reader.embedText({ text: 'Redis test' });
    expect(hit).toMatchObject({ cached: true, vector: fresh.vector });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('falls back for the whole batch, records the fallback, and retries misses on the next call', async () => {
    fetch
      .mockResolvedValueOnce(embeddingResponse([1]))
      .mockRejectedValueOnce(new Error('network offline'))
      .mockResolvedValueOnce(embeddingResponse([0, 1]));
    const adapter = createEmbeddingGateway({ ...testConfig, NODE_ENV: 'production' });
    await adapter.embedText({ text: 'В кэше' });
    const texts = ['В кэше', 'Новый текст'];
    const result = await adapter.embedBatch({ texts, operation: 'test.fallback' });
    const deterministic = new DeterministicEmbeddingAdapter();
    expect(result).toMatchObject({
      provider: 'deterministic',
      model: deterministic.model,
      vectors: texts.map((text) => deterministic.embedVector(text)),
      cacheHits: 0,
    });
    expect(renderPrometheusMetrics()).toContain(
      'platform_embedding_requests_total{provider="openai",model="qwen/qwen3-embedding-4b",operation="test.fallback",status="fallback"} 1',
    );

    const recovered = await adapter.embedBatch({ texts });
    expect(recovered).toMatchObject({ provider: 'openai', cacheHits: 1 });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid provider vectors in explicit OpenAI mode', async () => {
    fetch.mockResolvedValueOnce(embeddingResponse([0]));
    const adapter = createEmbeddingGateway({ ...testConfig, EMBEDDING_PROVIDER: 'openai' });
    await expect(adapter.embedText({ text: 'Invalid vector' })).rejects.toThrow(
      'Zero embedding vector',
    );
    expect(renderPrometheusMetrics()).toContain('status="error"} 1');
  });
});

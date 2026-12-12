import { createApp } from '@api/app';
import { embeddingGateway } from '@api/core/embeddings';
import { llmGateway } from '@api/core/llm';
import { DemoEvaluateMatchingResponseSchema } from '@app/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateCatalogue,
  mapContractors,
  rankingScore,
  rerankTopCandidatesWithLlm,
} from './core-matcher-bridge';
import { DEFAULT_CONTRACTORS } from './matching.seed';

const app = createApp();
function post(body: unknown) {
  return app.request('/api/v1/matching/evaluate-preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const task = {
  title: 'Синхронизировать заказы с 1С',
  process_id: 'order_sync',
  tags: ['orders', 'integration'],
};

afterEach(() => vi.restoreAllMocks());

describe('Core Matcher — каталог и публичное демо', () => {
  it('использует 93 готовых вектора, а новые кейсы отправляет одним пакетом', async () => {
    const batch = vi.spyOn(embeddingGateway, 'embedBatch');
    const { cases, contractors } = await mapContractors(DEFAULT_CONTRACTORS);
    expect(contractors).toHaveLength(32);
    expect(new Set(cases.map((c) => c.id)).size).toBe(93);
    expect(
      cases.every(
        (c) =>
          c.process_id &&
          c.embedding?.length === 384 &&
          c.embedding.every(Number.isFinite) &&
          c.embedding.some(Boolean),
      ),
    ).toBe(true);
    expect(batch).not.toHaveBeenCalled();
    const first = DEFAULT_CONTRACTORS[0];
    if (!first) throw new Error('Пустой каталог');
    const extra = await mapContractors([
      {
        ...first,
        matcherProfileMeta: { integrationCodes: null, availableTriState: null },
        cases: first.cases.map((c) => ({ ...c, matcherCaseMeta: undefined })),
      },
    ]);
    expect(extra.contractors[0]?.available).toBeNull();
    expect(extra.contractors[0]?.integrations).toBeNull();
    expect(batch).toHaveBeenCalledTimes(1);
    expect(extra.cases.every((c) => c.embedding?.length === 384)).toBe(true);
  });

  it('POST без авторизации строит эмбеддинг, возвращает разбор и пояснения только топ-5', async () => {
    const embed = vi.spyOn(embeddingGateway, 'embedText');
    const response = await post({ task, limit: 20 });
    expect(response.status).toBe(200);
    const result = DemoEvaluateMatchingResponseSchema.parse(await response.json());
    expect(embed).toHaveBeenCalledWith({ text: task.title, operation: 'matching.task_embedding' });
    expect(result).toMatchObject({
      embeddingProvider: 'deterministic',
      embeddingDimension: 384,
      rerankProvider: 'mock',
      totalContractorsEvaluated: 32,
      totalCasesEvaluated: 93,
    });
    expect(result.candidates.length).toBeGreaterThan(5);
    expect(result.candidates.filter((c) => c.rerank?.rationale)).toHaveLength(5);
    expect(result.candidates.slice(5).every((c) => !c.rerank)).toBe(true);
  });

  it('принимает готовый вектор, исключает конфликт цены и пропускает реранк', async () => {
    const embed = vi.spyOn(embeddingGateway, 'embedText');
    const id = 'contractor-erp-crm-integration';
    const embedding = DEFAULT_CONTRACTORS[0]?.cases[0]?.matcherCaseMeta?.embedding384;
    const response = await post({
      task: { ...task, embedding, budget_rub: 100, budget_hard: true },
      quotes: { [id]: { price_rub: 101 } },
      enableLlmRerank: false,
    });
    expect(response.status).toBe(200);
    const result = DemoEvaluateMatchingResponseSchema.parse(await response.json());
    expect(embed).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      embeddingProvider: 'precomputed',
      rerankProvider: 'skipped',
      rerankLatencyMs: 0,
    });
    expect(result.excluded.find((c) => c.id === id)?.checks).toContainEqual({
      field: 'budget',
      status: 'conflict',
      actual: 101,
      limit: 100,
      hard: true,
    });
    expect(result.candidates.every((c) => c.rerank === null)).toBe(true);
  });

  it('отклоняет ошибочные векторы и жёсткие условия без порога', async () => {
    for (const invalid of [
      { embedding: [1] },
      { embedding: Array(384).fill(0) },
      { budget_hard: true },
      { deadline_hard: true },
    ]) {
      expect((await post({ task: invalid })).status).toBe(400);
    }
  });

  it('проверяет состав Top-K и целиком отклоняет некорректный ответ модели', async () => {
    const { candidates } = await evaluateCatalogue(
      { task, business: {}, limit: 20, enableLlmRerank: false },
      DEFAULT_CONTRACTORS,
    );
    const args = { candidates, taskText: task.title, business: {} };
    const result = candidates
      .slice(0, 5)
      .map(({ id }) => ({ id, rerankScore: 1, rationale: 'Похожий масштаб.' }));
    const model = { provider: 'openai' as const, model: 'anthropic/claude-haiku-5.5' };
    const complete = vi.spyOn(llmGateway, 'complete');
    const original = llmGateway.mode;
    try {
      Object.assign(llmGateway, { mode: 'openai' });
      complete.mockResolvedValueOnce({ ...model, content: JSON.stringify({ candidates: result }) });
      const scores = await rerankTopCandidatesWithLlm(args);
      expect(complete).toHaveBeenCalledWith(
        expect.objectContaining({ operation: 'matching.rerank_candidates' }),
      );
      expect(scores.size).toBe(5);
      for (const rerank of scores.values()) {
        expect(rerank.applied).toBe(true);
        expect(rankingScore({ similarity: 0.8, rerank })).toBeCloseTo(0.81);
      }
      for (const content of [
        'не JSON',
        JSON.stringify({ candidates: result.slice(1) }),
        JSON.stringify({ candidates: result.map((item) => ({ ...item, rerankScore: 2 })) }),
      ]) {
        complete.mockResolvedValueOnce({ ...model, content });
        const fallback = await rerankTopCandidatesWithLlm(args);
        expect(
          [...fallback.values()].every((r) => !r.applied && r.rationale && r.rerankScore === null),
        ).toBe(true);
      }
    } finally {
      Object.assign(llmGateway, { mode: original });
    }
  });
});

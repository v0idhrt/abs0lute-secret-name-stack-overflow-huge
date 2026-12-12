import { createHash } from 'node:crypto';
import OpenAI from 'openai';
import type { AppConfig } from '../config';
import { recordEmbeddingCall } from '../metrics';
import { getRedis } from '../redis';
import type { DeterministicEmbeddingAdapter } from './deterministic.adapter';
import {
  type EmbedBatchInput,
  type EmbedBatchOutput,
  type EmbeddingGateway,
  type EmbedTextInput,
  type EmbedTextOutput,
  toEmbedTextOutput,
} from './embeddings.port';

const MEMORY_CACHE_SIZE = 2_000;
const REDIS_TTL_SECONDS = 7 * 24 * 60 * 60;

export type EmbeddingAdapterConfig = Pick<
  AppConfig,
  | 'EMBEDDING_BASE_URL'
  | 'EMBEDDING_API_KEY'
  | 'EMBEDDING_MODEL'
  | 'EMBEDDING_DIMENSIONS'
  | 'LLM_BASE_URL'
  | 'LLM_API_KEY'
  | 'LLM_TIMEOUT_MS'
  | 'REDIS_URL'
>;

function normalizeVector(embedding: unknown, dimensions: number): number[] {
  if (!Array.isArray(embedding)) throw new Error('Invalid embedding vector');

  const vector = new Array<number>(dimensions).fill(0);
  let scale = 0;
  for (let index = 0; index < Math.min(embedding.length, dimensions); index++) {
    const value: unknown = embedding[index];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error('Non-finite embedding value');
    }
    vector[index] = value;
    scale = Math.max(scale, Math.abs(value));
  }
  if (scale === 0) throw new Error('Zero embedding vector');

  // Scale first so the norm does not overflow or underflow on extreme provider values.
  const scaled = vector.map((value) => value / scale);
  const norm = Math.sqrt(scaled.reduce((sum, value) => sum + value * value, 0));
  return scaled.map((value) => value / norm);
}

function parseCachedVector(value: string, dimensions: number): number[] | undefined {
  try {
    const vector: unknown = JSON.parse(value);
    if (!Array.isArray(vector) || vector.length !== dimensions) return;
    if (!vector.every((item) => typeof item === 'number' && Number.isFinite(item))) return;
    const squaredNorm = vector.reduce((sum, item) => sum + item * item, 0);
    if (Math.abs(squaredNorm - 1) < 1e-6) return vector;
  } catch {
    // A malformed cache entry can be recomputed by the provider.
  }
}

export class OpenAiCompatibleEmbeddingAdapter implements EmbeddingGateway {
  readonly mode = 'openai' as const;
  readonly model: string;
  readonly dimensions: number;
  private readonly client: OpenAI;
  private readonly useRedis: boolean;
  private readonly memory = new Map<string, number[]>();

  constructor(
    cfg: EmbeddingAdapterConfig,
    private readonly fallback?: DeterministicEmbeddingAdapter,
  ) {
    this.model = cfg.EMBEDDING_MODEL;
    this.dimensions = cfg.EMBEDDING_DIMENSIONS;
    this.useRedis = Boolean(cfg.REDIS_URL);
    this.client = new OpenAI({
      baseURL: cfg.EMBEDDING_BASE_URL || cfg.LLM_BASE_URL,
      apiKey: cfg.EMBEDDING_API_KEY || cfg.LLM_API_KEY || 'local-no-key',
      timeout: cfg.LLM_TIMEOUT_MS,
      maxRetries: 0,
    });
  }

  async embedText({
    text,
    operation = 'embeddings.embedText',
  }: EmbedTextInput): Promise<EmbedTextOutput> {
    return toEmbedTextOutput(await this.embedBatch({ texts: [text], operation }));
  }

  async embedBatch({
    texts,
    operation = 'embeddings.embedBatch',
  }: EmbedBatchInput): Promise<EmbedBatchOutput> {
    const start = performance.now();
    const vectorsByKey = new Map<string, number[]>();
    const misses = new Map<string, string>();
    const keys = texts.map((text) => {
      const normalizedText = text.normalize('NFC').trim().replace(/\s+/gu, ' ');
      const digest = createHash('sha256')
        .update(`${this.model}:${this.dimensions}:${normalizedText}`)
        .digest('hex');
      const key = `embeddings:${digest}`;
      const cached = this.memory.get(key);
      if (cached) {
        this.remember(key, cached);
        vectorsByKey.set(key, cached);
      } else {
        misses.set(key, normalizedText || ' ');
      }
      return key;
    });

    await this.readRedis(misses, vectorsByKey);
    const cacheHits = keys.filter((key) => vectorsByKey.has(key)).length;
    const metric = { operation, provider: this.mode, model: this.model, batchSize: texts.length };

    try {
      if (misses.size > 0) {
        const generated = await this.requestVectors(misses);
        for (const [key, vector] of generated) {
          this.remember(key, vector);
          vectorsByKey.set(key, vector);
        }
        await this.writeRedis(generated);
      }
      const vectors = keys.map((key) => {
        const vector = vectorsByKey.get(key);
        if (!vector) throw new Error('Missing embedding vector');
        return [...vector];
      });
      const durationMs = performance.now() - start;
      recordEmbeddingCall({ ...metric, status: 'ok', cacheHits, durationMs });
      return { vectors, provider: this.mode, model: this.model, cacheHits, durationMs };
    } catch (error) {
      const fallback = this.fallback;
      if (!fallback) {
        recordEmbeddingCall({
          ...metric,
          status: 'error',
          cacheHits,
          durationMs: performance.now() - start,
        });
        throw error;
      }

      // The caller must receive the entire batch in the same embedding space.
      const vectors = texts.map((text) => fallback.embedVector(text));
      const durationMs = performance.now() - start;
      recordEmbeddingCall({ ...metric, status: 'fallback', cacheHits, durationMs });
      return { vectors, provider: fallback.mode, model: fallback.model, cacheHits: 0, durationMs };
    }
  }

  private async requestVectors(misses: Map<string, string>): Promise<Map<string, number[]>> {
    const response = await this.client.embeddings.create({
      model: this.model,
      input: [...misses.values()],
      dimensions: this.dimensions,
      encoding_format: 'float',
    });
    if (response.data.length !== misses.size) throw new Error('Unexpected embedding count');

    const byIndex = new Map(response.data.map(({ index, embedding }) => [index, embedding]));
    return new Map(
      Array.from(misses.keys(), (key, index) => [
        key,
        normalizeVector(byIndex.get(index), this.dimensions),
      ]),
    );
  }

  private remember(key: string, vector: number[]): void {
    this.memory.delete(key);
    this.memory.set(key, vector);
    if (this.memory.size > MEMORY_CACHE_SIZE) {
      const oldest = this.memory.keys().next().value;
      if (oldest !== undefined) this.memory.delete(oldest);
    }
  }

  private async readRedis(
    misses: Map<string, string>,
    vectorsByKey: Map<string, number[]>,
  ): Promise<void> {
    if (!this.useRedis || misses.size === 0) return;
    try {
      const keys = [...misses.keys()];
      const entries = await getRedis().mget(keys);
      keys.forEach((key, index) => {
        const value = entries[index];
        const vector = value && parseCachedVector(value, this.dimensions);
        if (vector) {
          this.remember(key, vector);
          vectorsByKey.set(key, vector);
          misses.delete(key);
        }
      });
    } catch {
      // Redis is optional; continue with the local cache and provider.
    }
  }

  private async writeRedis(vectors: Map<string, number[]>): Promise<void> {
    if (!this.useRedis) return;
    try {
      const pipeline = getRedis().pipeline();
      for (const [key, vector] of vectors) {
        pipeline.set(key, JSON.stringify(vector), 'EX', REDIS_TTL_SECONDS);
      }
      await pipeline.exec();
    } catch {
      // The vectors are already available in memory.
    }
  }
}

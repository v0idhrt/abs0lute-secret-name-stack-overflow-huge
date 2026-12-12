import { recordEmbeddingCall } from '../metrics';
import {
  type EmbedBatchInput,
  type EmbedBatchOutput,
  type EmbeddingGateway,
  type EmbedTextInput,
  type EmbedTextOutput,
  toEmbedTextOutput,
} from './embeddings.port';

function addFeature(vector: number[], feature: string, weight: number): void {
  let hash = 0x811c9dc5;
  for (let index = 0; index < feature.length; index++) {
    hash = Math.imul(hash ^ feature.charCodeAt(index), 0x01000193);
  }
  const bucket = (hash >>> 0) % vector.length;
  vector[bucket] = (vector[bucket] ?? 0) + (hash < 0 ? -weight : weight);
}

export class DeterministicEmbeddingAdapter implements EmbeddingGateway {
  readonly mode = 'deterministic' as const;
  readonly model = 'deterministic-ngram-v1';

  constructor(readonly dimensions: number = 384) {}

  embedVector(text: string): number[] {
    const normalized = text.normalize('NFKC').toLowerCase();
    const tokens = normalized.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
    const vector = new Array<number>(this.dimensions).fill(0);

    for (const token of tokens) {
      addFeature(vector, `word:${token}`, 2);
      const characters = Array.from(`^${token}$`);
      for (let size = 3; size <= 5; size++) {
        for (let offset = 0; offset + size <= characters.length; offset++) {
          addFeature(vector, characters.slice(offset, offset + size).join(''), 1);
        }
      }
    }
    if (tokens.length === 0) addFeature(vector, `text:${normalized.trim()}`, 1);

    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    if (norm === 0) {
      vector[0] = 1;
      return vector;
    }
    return vector.map((value) => value / norm);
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
    const vectors = texts.map((text) => this.embedVector(text));
    const result = {
      vectors,
      provider: this.mode,
      model: this.model,
      cacheHits: 0,
      durationMs: performance.now() - start,
    };
    recordEmbeddingCall({ ...result, operation, status: 'ok', batchSize: texts.length });
    return result;
  }
}

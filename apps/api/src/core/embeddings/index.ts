import { type AppConfig, config } from '../config';
import { DeterministicEmbeddingAdapter } from './deterministic.adapter';
import type { EmbeddingGateway } from './embeddings.port';
import { type EmbeddingAdapterConfig, OpenAiCompatibleEmbeddingAdapter } from './openai.adapter';

type EmbeddingGatewayConfig = EmbeddingAdapterConfig &
  Pick<AppConfig, 'EMBEDDING_PROVIDER'> &
  Partial<Pick<AppConfig, 'NODE_ENV'>>;

export function createEmbeddingGateway(cfg: EmbeddingGatewayConfig = config): EmbeddingGateway {
  if (cfg.EMBEDDING_PROVIDER === 'openai') {
    return new OpenAiCompatibleEmbeddingAdapter(cfg);
  }

  const deterministic = new DeterministicEmbeddingAdapter(cfg.EMBEDDING_DIMENSIONS);
  const apiKey = cfg.EMBEDDING_API_KEY || cfg.LLM_API_KEY;
  if (
    cfg.EMBEDDING_PROVIDER === 'auto' &&
    (cfg.NODE_ENV ?? config.NODE_ENV) !== 'test' &&
    apiKey?.trim()
  ) {
    return new OpenAiCompatibleEmbeddingAdapter(cfg, deterministic);
  }
  return deterministic;
}

export const embeddingGateway = createEmbeddingGateway();
export type {
  EmbedBatchInput,
  EmbedBatchOutput,
  EmbeddingGateway,
  EmbedTextInput,
  EmbedTextOutput,
} from './embeddings.port';

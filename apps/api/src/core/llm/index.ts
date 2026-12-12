import { type AppConfig, config } from '../config';
import type { LlmGateway } from './llm.port';
import { MockLlmAdapter } from './mock.adapter';
import { OpenAiCompatibleLlmAdapter } from './openai.adapter';

export type LlmGatewayConfig = Pick<
  AppConfig,
  'LLM_PROVIDER' | 'LLM_BASE_URL' | 'LLM_API_KEY' | 'LLM_MODEL' | 'LLM_TIMEOUT_MS'
> &
  Partial<AppConfig>;

export function createLlmGateway(cfg: LlmGatewayConfig = config): LlmGateway {
  const mock = new MockLlmAdapter();

  if (cfg.LLM_PROVIDER === 'mock') {
    return mock;
  }

  if (cfg.LLM_PROVIDER === 'openai') {
    return new OpenAiCompatibleLlmAdapter(cfg);
  }

  // "auto": use OpenAI-compatible adapter only when explicitly configured with an API key, with mock fallback
  if ((cfg.NODE_ENV ?? config.NODE_ENV) !== 'test' && cfg.LLM_API_KEY?.trim()) {
    return new OpenAiCompatibleLlmAdapter(cfg, mock);
  }

  return mock;
}

export const llmGateway = createLlmGateway();
export * from './llm.port';
export { MockLlmAdapter } from './mock.adapter';
export { OpenAiCompatibleLlmAdapter } from './openai.adapter';

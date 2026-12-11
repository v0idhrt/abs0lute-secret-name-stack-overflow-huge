import OpenAI from 'openai';
import type { AppConfig } from '../config';
import { recordLlmMetric } from '../metrics';
import type { LlmCompletionInput, LlmCompletionOutput, LlmGateway } from './llm.port';

export class OpenAiCompatibleLlmAdapter implements LlmGateway {
  readonly mode = 'openai' as const;
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly fallback?: LlmGateway;

  constructor(cfg: AppConfig, fallback?: LlmGateway) {
    this.model = cfg.LLM_MODEL;
    this.fallback = fallback;
    this.client = new OpenAI({
      baseURL: cfg.LLM_BASE_URL,
      apiKey: cfg.LLM_API_KEY || 'local-no-key',
      timeout: cfg.LLM_TIMEOUT_MS,
      maxRetries: 1,
    });
  }

  async complete(input: LlmCompletionInput): Promise<LlmCompletionOutput> {
    const start = performance.now();
    try {
      const response = await this.client.chat.completions.create({
        model: this.model,
        messages: input.messages,
        temperature: input.temperature ?? 0.2,
      });

      recordLlmMetric('openai', 'ok', (performance.now() - start) / 1000);
      const content = response.choices[0]?.message?.content ?? '';
      return {
        content,
        provider: 'openai',
        model: response.model || this.model,
      };
    } catch (error) {
      const elapsed = (performance.now() - start) / 1000;
      if (this.fallback) {
        recordLlmMetric('openai', 'fallback', elapsed);
        return this.fallback.complete(input);
      }
      recordLlmMetric('openai', 'error', elapsed);
      throw error;
    }
  }
}

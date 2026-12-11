import OpenAI from 'openai';
import type { AppConfig } from '../config';
import { recordLlmCall } from '../metrics';
import type { LlmCompletionInput, LlmCompletionOutput, LlmGateway } from './llm.port';

export type LlmAdapterConfig = Pick<
  AppConfig,
  'LLM_BASE_URL' | 'LLM_API_KEY' | 'LLM_MODEL' | 'LLM_TIMEOUT_MS'
>;

export class OpenAiCompatibleLlmAdapter implements LlmGateway {
  readonly mode = 'openai' as const;
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly fallback?: LlmGateway;

  constructor(cfg: LlmAdapterConfig, fallback?: LlmGateway) {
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
    const operation = input.operation ?? 'chat.complete';
    try {
      const response = await this.client.chat.completions.create({
        model: this.model,
        messages: input.messages,
        temperature: input.temperature ?? 0.2,
      });

      const content = response.choices[0]?.message?.content ?? '';
      const resolvedModel = response.model || this.model;
      recordLlmCall({
        operation,
        provider: 'openai',
        model: resolvedModel,
        status: 'ok',
        durationMs: performance.now() - start,
        promptMessages: input.messages.length,
        responseChars: content.length,
        errorMessage: null,
      });

      return {
        content,
        provider: 'openai',
        model: resolvedModel,
      };
    } catch (error) {
      const durationMs = performance.now() - start;
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (this.fallback) {
        recordLlmCall({
          operation,
          provider: 'openai',
          model: this.model,
          status: 'fallback',
          durationMs,
          promptMessages: input.messages.length,
          responseChars: 0,
          errorMessage,
        });
        return this.fallback.complete(input);
      }
      recordLlmCall({
        operation,
        provider: 'openai',
        model: this.model,
        status: 'error',
        durationMs,
        promptMessages: input.messages.length,
        responseChars: 0,
        errorMessage,
      });
      throw error;
    }
  }
}

import { recordLlmCall } from '@api/core/metrics';
import type { LlmCompletionInput, LlmCompletionOutput, LlmGateway } from './llm.port';

export class MockLlmAdapter implements LlmGateway {
  readonly mode = 'mock' as const;

  async complete(input: LlmCompletionInput): Promise<LlmCompletionOutput> {
    const start = performance.now();
    const lastUserMessage =
      [...input.messages].reverse().find((msg) => msg.role === 'user')?.content ?? '';
    const content = `[mock-llm] Processed prompt (${lastUserMessage.slice(0, 80)})`;
    const model = 'deterministic-mock-v1';

    recordLlmCall({
      operation: input.operation ?? 'chat.complete',
      provider: 'mock',
      model,
      status: 'ok',
      durationMs: performance.now() - start,
      promptMessages: input.messages.length,
      responseChars: content.length,
      errorMessage: null,
    });

    return {
      content,
      provider: 'mock',
      model,
    };
  }
}

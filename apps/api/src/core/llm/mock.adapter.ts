import { recordLlmMetric } from '@api/core/metrics';
import type { LlmCompletionInput, LlmCompletionOutput, LlmGateway } from './llm.port';

export class MockLlmAdapter implements LlmGateway {
  readonly mode = 'mock' as const;

  async complete(input: LlmCompletionInput): Promise<LlmCompletionOutput> {
    const start = performance.now();
    const lastUserMessage =
      [...input.messages].reverse().find((msg) => msg.role === 'user')?.content ?? '';

    recordLlmMetric('mock', 'ok', (performance.now() - start) / 1000);
    return {
      content: `[mock-llm] Processed prompt (${lastUserMessage.slice(0, 80)})`,
      provider: 'mock',
      model: 'deterministic-mock-v1',
    };
  }
}

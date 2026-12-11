import type { LlmMode } from '@app/shared';

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCompletionInput {
  messages: LlmMessage[];
  temperature?: number;
  operation?: string;
}

export interface LlmCompletionOutput {
  content: string;
  provider: LlmMode;
  model: string;
}

export interface LlmGateway {
  readonly mode: LlmMode;
  complete(input: LlmCompletionInput): Promise<LlmCompletionOutput>;
}

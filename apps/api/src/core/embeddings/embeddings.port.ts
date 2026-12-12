export interface EmbedTextInput {
  text: string;
  operation?: string;
}

export interface EmbedBatchInput {
  texts: string[];
  operation?: string;
}

export interface EmbedBatchOutput {
  vectors: number[][];
  provider: 'openai' | 'deterministic';
  model: string;
  cacheHits: number;
  durationMs: number;
}

export interface EmbedTextOutput
  extends Pick<EmbedBatchOutput, 'provider' | 'model' | 'durationMs'> {
  vector: number[];
  cached: boolean;
}

export interface EmbeddingGateway {
  readonly mode: 'deterministic' | 'openai';
  readonly model: string;
  readonly dimensions: number;
  embedText(input: EmbedTextInput): Promise<EmbedTextOutput>;
  embedBatch(input: EmbedBatchInput): Promise<EmbedBatchOutput>;
}

export function toEmbedTextOutput(result: EmbedBatchOutput): EmbedTextOutput {
  const {
    vectors: [vector],
    cacheHits,
    ...metadata
  } = result;
  if (!vector) throw new Error('Expected one embedding vector');
  return { ...metadata, vector, cached: cacheHits === 1 };
}

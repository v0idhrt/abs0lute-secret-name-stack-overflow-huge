import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONTRACTORS } from '../apps/api/src/modules/matching/matching.seed';

/**
 * Precomputes live 384d case embeddings for the Core Matcher v2 demo dataset.
 *
 * Usage: `bun run scripts/vectorize-matching-seed.ts`
 *
 * Requires `LLM_API_KEY` (Bun loads the root `.env` automatically). The key is never
 * logged. Vectors are rounded to 6 decimals so the JSON stays compact (~400–600 KB).
 */

const EMBEDDING_MODEL = 'qwen/qwen3-embedding-4b';
const EMBEDDING_DIMENSIONS = 384;
const EMBEDDINGS_URL = 'https://polza.ai/api/v1/embeddings';
const BATCH_SIZE = 25;
const OUTPUT_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'apps',
  'api',
  'src',
  'modules',
  'matching',
  'precomputed-case-embeddings.json',
);

interface CaseSeed {
  caseId: string;
  text: string;
}

interface CaseStudyLike {
  id: string;
  title: string;
  problemSolved: string;
  solutionDelivered: string;
  verifiedResultKpi: string;
}

interface EmbeddingsApiItem {
  embedding: number[];
  index?: number;
}

interface EmbeddingsApiResponse {
  data?: EmbeddingsApiItem[];
  error?: { message?: string };
}

function collectCaseSeeds(): CaseSeed[] {
  const contractors = DEFAULT_CONTRACTORS as ReadonlyArray<{
    id: string;
    cases: ReadonlyArray<CaseStudyLike>;
  }>;

  const seen = new Map<string, string>();
  for (const contractor of contractors) {
    for (const caseItem of contractor.cases) {
      if (seen.has(caseItem.id)) {
        throw new Error(`Duplicate case id across seed datasets: ${caseItem.id}`);
      }
      seen.set(
        caseItem.id,
        `${caseItem.title}. ${caseItem.problemSolved} ${caseItem.solutionDelivered} Результат: ${caseItem.verifiedResultKpi}`,
      );
    }
  }

  return Array.from(seen, ([caseId, text]) => ({ caseId, text }));
}

function roundVector(vector: number[]): number[] {
  return vector.map((value) => Number(value.toFixed(6)));
}

function assertValidVector(caseId: string, vector: unknown): number[] {
  if (!Array.isArray(vector)) {
    throw new Error(`Embedding for ${caseId} is not an array`);
  }
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Embedding for ${caseId} has ${vector.length} dimensions, expected ${EMBEDDING_DIMENSIONS}`,
    );
  }
  const rounded = roundVector(
    vector.map((value) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`Embedding for ${caseId} contains a non-finite value`);
      }
      return value;
    }),
  );
  const norm = Math.sqrt(rounded.reduce((sum, value) => sum + value * value, 0));
  if (!(norm > 0)) {
    throw new Error(`Embedding for ${caseId} has a zero norm`);
  }
  return rounded;
}

async function requestEmbeddings(apiKey: string, batch: CaseSeed[]): Promise<number[][]> {
  const response = await fetch(EMBEDDINGS_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      input: batch.map((item) => item.text),
    }),
  });

  const payload = (await response.json()) as EmbeddingsApiResponse;
  if (!response.ok || !Array.isArray(payload.data)) {
    const reason = payload.error?.message ?? `HTTP ${response.status}`;
    throw new Error(`Embedding request failed: ${reason}`);
  }
  if (payload.data.length !== batch.length) {
    throw new Error(
      `Embedding request returned ${payload.data.length} vectors for ${batch.length} inputs`,
    );
  }

  const ordered = payload.data
    .map((item, fallbackIndex) => ({
      index: item.index ?? fallbackIndex,
      embedding: item.embedding,
    }))
    .sort((left, right) => left.index - right.index);

  return ordered.map((item) =>
    assertValidVector(batch[item.index]?.caseId ?? 'unknown', item.embedding),
  );
}

async function main(): Promise<void> {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) {
    throw new Error('LLM_API_KEY is not set. Add it to the root .env before running this script.');
  }

  const cases = collectCaseSeeds();
  console.log(`Collecting embeddings for ${cases.length} cases in batches of ${BATCH_SIZE}...`);

  const vectors: Record<string, number[]> = {};
  for (let offset = 0; offset < cases.length; offset += BATCH_SIZE) {
    const batch = cases.slice(offset, offset + BATCH_SIZE);
    const startedAt = Date.now();
    const batchVectors = await requestEmbeddings(apiKey, batch);
    batch.forEach((item, index) => {
      vectors[item.caseId] = batchVectors[index] as number[];
    });
    console.log(
      `  batch ${offset / BATCH_SIZE + 1}: ${batch.length} vectors in ${Date.now() - startedAt} ms`,
    );
  }

  const missing = cases.filter((item) => !vectors[item.caseId]);
  if (missing.length > 0) {
    throw new Error(`Missing embeddings for: ${missing.map((item) => item.caseId).join(', ')}`);
  }

  const payload = {
    model: EMBEDDING_MODEL,
    dimensions: EMBEDDING_DIMENSIONS,
    generatedAt: new Date().toISOString(),
    vectors,
  };

  await writeFile(OUTPUT_PATH, `${JSON.stringify(payload)}\n`, 'utf8');
  console.log(
    `Saved ${Object.keys(vectors).length} × ${EMBEDDING_DIMENSIONS}d vectors to ${OUTPUT_PATH}`,
  );
}

await main();

import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  LLM_PROVIDER: z.enum(['mock', 'openai', 'auto']).default('auto'),
  LLM_BASE_URL: z.string().default('http://localhost:11434/v1'),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default('qwen2.5:7b'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  return EnvSchema.parse(env);
}

export const config = loadConfig();

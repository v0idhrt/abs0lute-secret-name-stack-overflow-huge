import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('ru-central-1'),
  S3_BUCKET: z.string().default('platform-documents'),
  S3_ACCESS_KEY: z.string().default('platform_s3_admin'),
  S3_SECRET_KEY: z.string().default('platform_s3_secret'),
  S3_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  LLM_PROVIDER: z.enum(['mock', 'openai', 'auto']).default('auto'),
  LLM_BASE_URL: z.string().default('https://polza.ai/api/v1'),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default('anthropic/claude-haiku-5.5'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(20_000),
  EMBEDDING_PROVIDER: z.enum(['deterministic', 'openai', 'auto']).default('auto'),
  EMBEDDING_BASE_URL: z.string().optional(),
  EMBEDDING_API_KEY: z.string().optional(),
  EMBEDDING_MODEL: z.string().default('qwen/qwen3-embedding-4b'),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(384),
  JWT_SECRET: z.string().min(16).default('platform-dev-jwt-secret-change-in-production-2026'),
  JWT_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(86_400),
  PROMETHEUS_URL: z.string().default('http://127.0.0.1:9090'),
  SLOW_REQUEST_THRESHOLD_MS: z.coerce.number().int().positive().default(300),
  DIAGNOSTICS_TOKEN: z.string().optional(),
  DEEP_SEARCH_MAX_PER_HOUR: z.coerce.number().int().positive().default(60),
  DEEP_SEARCH_ENABLE_NETWORK: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v !== 'false'),
  DADATA_API_KEY: z.string().optional(),
  OTP_DEV_FALLBACK: z.preprocess((value) => {
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === '') return undefined;
      if (
        normalized === 'false' ||
        normalized === '0' ||
        normalized === 'no' ||
        normalized === 'off'
      )
        return false;
      if (
        normalized === 'true' ||
        normalized === '1' ||
        normalized === 'yes' ||
        normalized === 'on'
      )
        return true;
    }
    return value;
  }, z.coerce.boolean().default(true)),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  return EnvSchema.parse(env);
}

export const config = loadConfig();

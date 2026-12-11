import { z } from 'zod';

export const LlmModeSchema = z.enum(['mock', 'openai']);
export type LlmMode = z.infer<typeof LlmModeSchema>;

export const DependencyStatusSchema = z.enum(['up', 'down', 'unconfigured', 'mock']);
export type DependencyStatus = z.infer<typeof DependencyStatusSchema>;

export const SystemHealthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  version: z.string(),
  environment: z.enum(['development', 'test', 'production']),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
  dependencies: z.object({
    database: DependencyStatusSchema,
    redis: DependencyStatusSchema,
    llmGateway: DependencyStatusSchema,
  }),
});
export type SystemHealth = z.infer<typeof SystemHealthSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

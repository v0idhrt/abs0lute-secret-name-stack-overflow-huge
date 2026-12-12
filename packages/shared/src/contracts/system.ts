import { z } from 'zod';

export const LlmModeSchema = z.enum(['mock', 'openai']);
export type LlmMode = z.infer<typeof LlmModeSchema>;

export const EmbeddingModeSchema = z.enum(['deterministic', 'openai']);
export type EmbeddingMode = z.infer<typeof EmbeddingModeSchema>;

export const ObjectStorageModeSchema = z.enum(['s3', 'in-memory']);
export type ObjectStorageMode = z.infer<typeof ObjectStorageModeSchema>;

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
    objectStorage: DependencyStatusSchema,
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

export const DiagnosticErrorEventSchema = z.object({
  timestamp: z.string(),
  requestId: z.string().nullable(),
  method: z.string(),
  route: z.string(),
  status: z.number().int(),
  code: z.string(),
  message: z.string(),
  details: z.array(z.string()).optional(),
  stack: z.string().nullable(),
});
export type DiagnosticErrorEvent = z.infer<typeof DiagnosticErrorEventSchema>;

export const SlowRequestEventSchema = z.object({
  timestamp: z.string(),
  requestId: z.string().nullable(),
  method: z.string(),
  route: z.string(),
  status: z.number().int(),
  durationMs: z.number(),
});
export type SlowRequestEvent = z.infer<typeof SlowRequestEventSchema>;

export const LlmTraceStatusSchema = z.enum(['ok', 'fallback', 'error']);
export type LlmTraceStatus = z.infer<typeof LlmTraceStatusSchema>;

export const LlmTraceEventSchema = z.object({
  timestamp: z.string(),
  operation: z.string(),
  provider: z.string(),
  model: z.string(),
  status: LlmTraceStatusSchema,
  durationMs: z.number(),
  promptMessages: z.number().int().nonnegative(),
  responseChars: z.number().int().nonnegative(),
  errorMessage: z.string().nullable(),
});
export type LlmTraceEvent = z.infer<typeof LlmTraceEventSchema>;

export const RouteMetricSummarySchema = z.object({
  method: z.string(),
  route: z.string(),
  status: z.number().int(),
  count: z.number().int().nonnegative(),
});
export type RouteMetricSummary = z.infer<typeof RouteMetricSummarySchema>;

export const DomainEventCounterSchema = z.object({
  module: z.string(),
  action: z.string(),
  outcome: z.string(),
  count: z.number().int().nonnegative(),
});
export type DomainEventCounter = z.infer<typeof DomainEventCounterSchema>;

export const PrometheusProbeStatusSchema = z.enum(['up', 'down', 'unconfigured']);
export type PrometheusProbeStatus = z.infer<typeof PrometheusProbeStatusSchema>;

export const PrometheusProbeSchema = z.object({
  status: PrometheusProbeStatusSchema,
  url: z.string().nullable(),
  activeTargets: z.number().int().nonnegative(),
  unhealthyTargets: z.number().int().nonnegative(),
  instantMetrics: z.object({
    rps1m: z.number().nullable(),
    errorRate1m: z.number().nullable(),
    p95LatencyMs1m: z.number().nullable(),
  }),
});
export type PrometheusProbe = z.infer<typeof PrometheusProbeSchema>;

export const ObjectStorageDiagnosticsSchema = z.object({
  mode: ObjectStorageModeSchema,
  status: DependencyStatusSchema,
  endpoint: z.string().nullable(),
  bucket: z.string(),
  latencyMs: z.number().nullable(),
});
export type ObjectStorageDiagnostics = z.infer<typeof ObjectStorageDiagnosticsSchema>;

export const StorageDiagnosticsSchema = z.object({
  authStorageMode: z.enum(['postgres', 'in-memory']),
  database: z.object({
    status: DependencyStatusSchema,
    latencyMs: z.number().nullable(),
    appliedMigrations: z.number().int().nullable(),
    usersCount: z.number().int().nullable(),
  }),
  redis: z.object({
    status: DependencyStatusSchema,
    latencyMs: z.number().nullable(),
  }),
  objectStorage: ObjectStorageDiagnosticsSchema,
});
export type StorageDiagnostics = z.infer<typeof StorageDiagnosticsSchema>;

export const SystemDiagnosticsSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  version: z.string(),
  environment: z.enum(['development', 'test', 'production']),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
  process: z.object({
    rssBytes: z.number().int().nonnegative(),
    heapUsedBytes: z.number().int().nonnegative(),
    heapTotalBytes: z.number().int().nonnegative(),
  }),
  storage: StorageDiagnosticsSchema,
  http: z.object({
    totalRequests: z.number().int().nonnegative(),
    errorRequests4xx: z.number().int().nonnegative(),
    errorRequests5xx: z.number().int().nonnegative(),
    p95LatencyMsEstimate: z.number().nonnegative(),
    slowThresholdMs: z.number().int().positive(),
    byRoute: z.array(RouteMetricSummarySchema),
  }),
  llmGateway: z.object({
    mode: LlmModeSchema,
    configuredModel: z.string(),
    totalRequests: z.number().int().nonnegative(),
    totalDurationMs: z.number().nonnegative(),
    byProviderStatus: z.array(
      z.object({
        provider: z.string(),
        status: LlmTraceStatusSchema,
        count: z.number().int().nonnegative(),
      }),
    ),
  }),
  embeddingGateway: z
    .object({
      mode: EmbeddingModeSchema,
      configuredModel: z.string(),
      dimensions: z.number().int().positive(),
      totalRequests: z.number().int().nonnegative(),
      cacheHits: z.number().int().nonnegative(),
      totalDurationMs: z.number().nonnegative(),
    })
    .optional(),
  domainEvents: z.array(DomainEventCounterSchema),
  prometheus: PrometheusProbeSchema,
  recentErrors: z.array(DiagnosticErrorEventSchema),
  slowRequests: z.array(SlowRequestEventSchema),
  recentLlmCalls: z.array(LlmTraceEventSchema),
});
export type SystemDiagnostics = z.infer<typeof SystemDiagnosticsSchema>;

export const PrometheusQueryParamsSchema = z.object({
  query: z.string().trim().min(1).max(2000),
  time: z.string().trim().optional(),
});
export type PrometheusQueryParams = z.infer<typeof PrometheusQueryParamsSchema>;

export const PrometheusRangeQueryParamsSchema = z.object({
  query: z.string().trim().min(1).max(2000),
  start: z.string().trim().min(1),
  end: z.string().trim().min(1),
  step: z.string().trim().min(1),
});
export type PrometheusRangeQueryParams = z.infer<typeof PrometheusRangeQueryParamsSchema>;

export const PrometheusProxyResponseSchema = z.object({
  status: z.enum(['success', 'error']),
  source: z.enum(['prometheus', 'unavailable']),
  data: z.unknown().optional(),
  errorType: z.string().optional(),
  error: z.string().optional(),
});
export type PrometheusProxyResponse = z.infer<typeof PrometheusProxyResponseSchema>;

export const PrometheusTargetSummarySchema = z.object({
  job: z.string(),
  instance: z.string(),
  scrapeUrl: z.string(),
  health: z.string(),
  lastScrape: z.string().nullable(),
  lastError: z.string().nullable(),
});
export type PrometheusTargetSummary = z.infer<typeof PrometheusTargetSummarySchema>;

export const PrometheusTargetsResponseSchema = z.object({
  status: PrometheusProbeStatusSchema,
  url: z.string().nullable(),
  activeTargets: z.array(PrometheusTargetSummarySchema),
  alerts: z.array(z.unknown()),
  error: z.string().optional(),
});
export type PrometheusTargetsResponse = z.infer<typeof PrometheusTargetsResponseSchema>;

export const TeapotDrinkSchema = z.enum(['coffee', 'espresso', 'tea', 'matcha']);
export type TeapotDrink = z.infer<typeof TeapotDrinkSchema>;

export const TeapotQueryParamsSchema = z.object({
  drink: TeapotDrinkSchema.optional(),
});
export type TeapotQueryParams = z.infer<typeof TeapotQueryParamsSchema>;

export const SystemTeapotResponseSchema = z.object({
  status: z.union([z.literal(418), z.literal(200)]),
  rfc: z.literal('RFC 2324'),
  drinkRequested: TeapotDrinkSchema,
  served: z.boolean(),
  achievement: z.string().nullable(),
  message: z.string(),
  asciiArt: z.array(z.string()),
  discoveriesTotal: z.number().int().nonnegative(),
  nextClue: z.string().nullable(),
  note: z.string(),
});
export type SystemTeapotResponse = z.infer<typeof SystemTeapotResponseSchema>;

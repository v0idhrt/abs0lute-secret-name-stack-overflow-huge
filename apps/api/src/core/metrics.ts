import type {
  DiagnosticErrorEvent,
  DomainEventCounter,
  LlmTraceEvent,
  LlmTraceStatus,
  RouteMetricSummary,
  SlowRequestEvent,
} from '@app/shared';
import type { MiddlewareHandler } from 'hono';
import { config } from './config';

const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
const MAX_RECENT_ERRORS = 100;
const MAX_SLOW_REQUESTS = 50;
const MAX_RECENT_LLM_CALLS = 50;

const IGNORED_METRIC_PATHS = new Set([
  '/api/metrics',
  '/api/v1/system/metrics',
  '/api/v1/system/diagnostics',
]);

const startedAt = Date.now();
const httpRequestCounts = new Map<string, number>();
const httpErrorCounts = new Map<string, number>();
const slowRequestCounts = new Map<string, number>();
const httpDurationBuckets = new Array<number>(LATENCY_BUCKETS.length + 1).fill(0);
let httpDurationSum = 0;
let httpDurationCount = 0;

const llmRequestCounts = new Map<string, number>();
let llmDurationSum = 0;
let llmDurationCount = 0;

const embeddingCounts = new Map<string, { requests: number; cacheHits: number; inputs: number }>();
let embeddingDurationMs = 0;

const domainEventCounts = new Map<string, number>();
const easterEggCounts = new Map<string, number>();
let easterEggDiscoveriesTotal = 0;

const recentErrors: DiagnosticErrorEvent[] = [];
const slowRequests: SlowRequestEvent[] = [];
const recentLlmCalls: LlmTraceEvent[] = [];

export interface RecordErrorEventInput {
  requestId?: string | null;
  method: string;
  route: string;
  status: number;
  code: string;
  message: string;
  details?: string[];
  stack?: string | null;
  timestamp?: string;
}

export interface RecordSlowRequestInput {
  requestId?: string | null;
  method: string;
  route: string;
  status: number;
  durationMs: number;
  timestamp?: string;
}

export interface RecordLlmCallInput {
  operation: string;
  provider: string;
  model: string;
  status: LlmTraceStatus;
  durationMs: number;
  promptMessages: number;
  responseChars: number;
  errorMessage?: string | null;
  timestamp?: string;
}

export interface RecordEmbeddingCallInput {
  operation: string;
  provider: 'deterministic' | 'openai';
  model: string;
  status: LlmTraceStatus;
  cacheHits: number;
  batchSize: number;
  durationMs: number;
}

export interface MetricsSnapshot {
  http: {
    totalRequests: number;
    errorRequests4xx: number;
    errorRequests5xx: number;
    p95LatencyMsEstimate: number;
    slowThresholdMs: number;
    byRoute: RouteMetricSummary[];
  };
  llm: {
    totalRequests: number;
    totalDurationMs: number;
    byProviderStatus: Array<{
      provider: string;
      status: LlmTraceStatus;
      count: number;
    }>;
  };
  domainEvents: DomainEventCounter[];
  recentErrors: DiagnosticErrorEvent[];
  slowRequests: SlowRequestEvent[];
  recentLlmCalls: LlmTraceEvent[];
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function normalizeRoute(path: string): string {
  return path.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id');
}

function roundMs(value: number): number {
  return Math.round(Math.max(0, value) * 100) / 100;
}

function pushBounded<T>(buffer: T[], item: T, maxSize: number): void {
  buffer.unshift(item);
  if (buffer.length > maxSize) {
    buffer.length = maxSize;
  }
}

export function redactSensitiveText(text: string): string {
  return text
    .replace(/(postgres(?:ql)?|rediss?):\/\/([^:@/\s]*):([^@/\s]+)@/gi, '$1://***:***@')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]')
    .replace(/\b(X-Amz-Signature)=([0-9a-fA-F]+)/gi, '$1=[REDACTED]')
    .replace(/\b(X-Amz-Credential)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(
      /(["'][a-z0-9_-]*(?:password|passwd|pwd|secret(?:[-_]?key)?|api[-_]?key|token)["']\s*:\s*["'])([^"']*)(["'])/gi,
      '$1[REDACTED]$3',
    )
    .replace(
      /\b([a-z0-9_-]*(?:password|passwd|pwd|secret(?:[-_]?key)?|api[-_]?key|token))\s*=\s*(?:"[^"]*"|'[^']*'|[^\s&,;}\]]+)/gi,
      '$1=[REDACTED]',
    );
}

export function recordHttpMetric(
  method: string,
  route: string,
  status: number,
  durationSeconds: number,
): void {
  const key = JSON.stringify([method, normalizeRoute(route), String(status)]);
  httpRequestCounts.set(key, (httpRequestCounts.get(key) ?? 0) + 1);

  httpDurationSum += durationSeconds;
  httpDurationCount += 1;

  for (let i = 0; i < LATENCY_BUCKETS.length; i++) {
    const bound = LATENCY_BUCKETS[i];
    if (bound !== undefined && durationSeconds <= bound) {
      httpDurationBuckets[i] = (httpDurationBuckets[i] ?? 0) + 1;
    }
  }
  const infIdx = LATENCY_BUCKETS.length;
  httpDurationBuckets[infIdx] = (httpDurationBuckets[infIdx] ?? 0) + 1;
}

export function recordErrorEvent(input: RecordErrorEventInput): void {
  const normalizedRoute = normalizeRoute(input.route);
  const redactedMessage = redactSensitiveText(input.message);
  const redactedDetails = input.details?.map((item) => redactSensitiveText(item));
  const redactedStack = input.stack ? redactSensitiveText(input.stack) : null;

  const event: DiagnosticErrorEvent = {
    timestamp: input.timestamp ?? new Date().toISOString(),
    requestId: input.requestId ?? null,
    method: input.method,
    route: normalizedRoute,
    status: input.status,
    code: input.code,
    message: redactedMessage,
    ...(redactedDetails !== undefined ? { details: redactedDetails } : {}),
    stack: redactedStack,
  };

  pushBounded(recentErrors, event, MAX_RECENT_ERRORS);

  const key = JSON.stringify([input.code, normalizedRoute, String(input.status)]);
  httpErrorCounts.set(key, (httpErrorCounts.get(key) ?? 0) + 1);
}

export function recordSlowRequest(input: RecordSlowRequestInput): void {
  const normalizedRoute = normalizeRoute(input.route);
  const event: SlowRequestEvent = {
    timestamp: input.timestamp ?? new Date().toISOString(),
    requestId: input.requestId ?? null,
    method: input.method,
    route: normalizedRoute,
    status: input.status,
    durationMs: roundMs(input.durationMs),
  };

  pushBounded(slowRequests, event, MAX_SLOW_REQUESTS);

  slowRequestCounts.set(normalizedRoute, (slowRequestCounts.get(normalizedRoute) ?? 0) + 1);
}

export function recordLlmMetric(
  provider: string,
  status: LlmTraceStatus,
  durationSeconds: number,
): void {
  const key = JSON.stringify([provider, status]);
  llmRequestCounts.set(key, (llmRequestCounts.get(key) ?? 0) + 1);
  llmDurationSum += durationSeconds;
  llmDurationCount += 1;
}

export function recordLlmCall(input: RecordLlmCallInput): void {
  const safeDurationMs = roundMs(input.durationMs);
  recordLlmMetric(input.provider, input.status, Math.max(0, input.durationMs) / 1000);

  const event: LlmTraceEvent = {
    timestamp: input.timestamp ?? new Date().toISOString(),
    operation: input.operation,
    provider: input.provider,
    model: input.model,
    status: input.status,
    durationMs: safeDurationMs,
    promptMessages: Math.max(0, Math.trunc(input.promptMessages)),
    responseChars: Math.max(0, Math.trunc(input.responseChars)),
    errorMessage: input.errorMessage ? redactSensitiveText(input.errorMessage) : null,
  };

  pushBounded(recentLlmCalls, event, MAX_RECENT_LLM_CALLS);
}

export function recordEmbeddingCall(input: RecordEmbeddingCallInput): void {
  const key = JSON.stringify([input.provider, input.model, input.operation, input.status]);
  const counts = embeddingCounts.get(key) ?? { requests: 0, cacheHits: 0, inputs: 0 };
  counts.requests += 1;
  counts.cacheHits += input.cacheHits;
  counts.inputs += input.batchSize;
  embeddingCounts.set(key, counts);
  embeddingDurationMs += input.durationMs;
}

export function getEmbeddingMetricsSummary() {
  let totalRequests = 0;
  let cacheHits = 0;
  for (const counts of embeddingCounts.values()) {
    totalRequests += counts.requests;
    cacheHits += counts.cacheHits;
  }
  return { totalRequests, cacheHits, totalDurationMs: roundMs(embeddingDurationMs) };
}

export function recordDomainEvent(module: string, action: string, outcome: string): void {
  const key = JSON.stringify([module, action, outcome]);
  domainEventCounts.set(key, (domainEventCounts.get(key) ?? 0) + 1);
}

export type EasterEggCaller = 'codex' | 'agent' | 'curl' | 'browser' | 'script' | 'unknown';

export function classifyEasterEggCaller(userAgent: string | undefined): EasterEggCaller {
  const ua = (userAgent ?? '').toLowerCase();
  if (!ua) {
    return 'unknown';
  }
  if (ua.includes('codex')) {
    return 'codex';
  }
  if (
    ua.includes('openai') ||
    ua.includes('anthropic') ||
    ua.includes('claude') ||
    ua.includes('gemini') ||
    ua.includes('agent') ||
    ua.includes('bot')
  ) {
    return 'agent';
  }
  if (ua.includes('curl') || ua.includes('httpie') || ua.includes('wget')) {
    return 'curl';
  }
  if (
    ua.includes('mozilla') ||
    ua.includes('chrome') ||
    ua.includes('safari') ||
    ua.includes('firefox')
  ) {
    return 'browser';
  }
  if (
    ua.includes('node') ||
    ua.includes('bun') ||
    ua.includes('undici') ||
    ua.includes('python') ||
    ua.includes('httpx') ||
    ua.includes('fetch')
  ) {
    return 'script';
  }
  return 'unknown';
}

export function recordEasterEggDiscovery(
  egg: string,
  stage: string,
  caller: EasterEggCaller,
): number {
  const key = JSON.stringify([egg, stage, caller]);
  easterEggCounts.set(key, (easterEggCounts.get(key) ?? 0) + 1);
  easterEggDiscoveriesTotal += 1;
  return easterEggDiscoveriesTotal;
}

export function getEasterEggDiscoveriesTotal(): number {
  return easterEggDiscoveriesTotal;
}

export function estimateP95LatencyMs(): number {
  if (httpDurationCount === 0) {
    return 0;
  }

  const rank = 0.95 * httpDurationCount;
  for (let i = 0; i < LATENCY_BUCKETS.length; i++) {
    const cumulative = httpDurationBuckets[i] ?? 0;
    const upperBound = LATENCY_BUCKETS[i];
    if (upperBound !== undefined && cumulative >= rank) {
      const lowerBound = i === 0 ? 0 : (LATENCY_BUCKETS[i - 1] ?? 0);
      const prevCount = i === 0 ? 0 : (httpDurationBuckets[i - 1] ?? 0);
      const bucketCount = cumulative - prevCount;
      const quantileSeconds =
        bucketCount <= 0
          ? upperBound
          : lowerBound + ((rank - prevCount) / bucketCount) * (upperBound - lowerBound);
      return roundMs(quantileSeconds * 1000);
    }
  }

  const maxBucket = LATENCY_BUCKETS[LATENCY_BUCKETS.length - 1] ?? 5;
  return roundMs(maxBucket * 1000);
}

export function getMetricsSnapshot(): MetricsSnapshot {
  let totalRequests = 0;
  let errorRequests4xx = 0;
  let errorRequests5xx = 0;
  const byRoute: RouteMetricSummary[] = [];

  for (const [rawKey, count] of httpRequestCounts.entries()) {
    const [method, route, statusText] = JSON.parse(rawKey) as [string, string, string];
    const status = Number.parseInt(statusText, 10);
    totalRequests += count;
    if (status >= 400 && status < 500) {
      errorRequests4xx += count;
    } else if (status >= 500) {
      errorRequests5xx += count;
    }
    byRoute.push({ method, route, status, count });
  }
  byRoute.sort((a, b) => b.count - a.count);

  const byProviderStatus: MetricsSnapshot['llm']['byProviderStatus'] = [];
  for (const [rawKey, count] of llmRequestCounts.entries()) {
    const [provider, status] = JSON.parse(rawKey) as [string, LlmTraceStatus];
    byProviderStatus.push({ provider, status, count });
  }

  const domainEvents: DomainEventCounter[] = [];
  for (const [rawKey, count] of domainEventCounts.entries()) {
    const [module, action, outcome] = JSON.parse(rawKey) as [string, string, string];
    domainEvents.push({ module, action, outcome, count });
  }

  return {
    http: {
      totalRequests,
      errorRequests4xx,
      errorRequests5xx,
      p95LatencyMsEstimate: estimateP95LatencyMs(),
      slowThresholdMs: config.SLOW_REQUEST_THRESHOLD_MS,
      byRoute,
    },
    llm: {
      totalRequests: llmDurationCount,
      totalDurationMs: roundMs(llmDurationSum * 1000),
      byProviderStatus,
    },
    domainEvents,
    recentErrors: [...recentErrors],
    slowRequests: [...slowRequests],
    recentLlmCalls: [...recentLlmCalls],
  };
}

export function resetMetricsForTests(): void {
  httpRequestCounts.clear();
  httpErrorCounts.clear();
  slowRequestCounts.clear();
  httpDurationBuckets.fill(0);
  httpDurationSum = 0;
  httpDurationCount = 0;

  llmRequestCounts.clear();
  llmDurationSum = 0;
  llmDurationCount = 0;

  embeddingCounts.clear();
  embeddingDurationMs = 0;

  domainEventCounts.clear();
  easterEggCounts.clear();
  easterEggDiscoveriesTotal = 0;
  recentErrors.length = 0;
  slowRequests.length = 0;
  recentLlmCalls.length = 0;
}

export function metricsMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    if (IGNORED_METRIC_PATHS.has(c.req.path)) {
      await next();
      return;
    }

    const start = performance.now();
    await next();
    const durationMs = performance.now() - start;
    const durationSeconds = durationMs / 1000;
    recordHttpMetric(c.req.method, c.req.path, c.res.status, durationSeconds);

    if (durationMs >= config.SLOW_REQUEST_THRESHOLD_MS) {
      const requestId = (c.get('requestId') as string | undefined) ?? null;
      recordSlowRequest({
        requestId,
        method: c.req.method,
        route: c.req.path,
        status: c.res.status,
        durationMs,
      });
    }
  };
}

export function renderPrometheusMetrics(): string {
  const lines: string[] = [];

  lines.push('# HELP platform_process_uptime_seconds Process uptime in seconds.');
  lines.push('# TYPE platform_process_uptime_seconds gauge');
  lines.push(`platform_process_uptime_seconds ${((Date.now() - startedAt) / 1000).toFixed(3)}`);

  lines.push('# HELP platform_process_resident_memory_bytes Resident memory size in bytes.');
  lines.push('# TYPE platform_process_resident_memory_bytes gauge');
  lines.push(`platform_process_resident_memory_bytes ${process.memoryUsage().rss}`);

  lines.push('# HELP platform_http_requests_total Total HTTP requests handled by API.');
  lines.push('# TYPE platform_http_requests_total counter');
  for (const [rawKey, count] of httpRequestCounts.entries()) {
    const [method, route, status] = JSON.parse(rawKey) as [string, string, string];
    lines.push(
      `platform_http_requests_total{method="${escapeLabel(method)}",route="${escapeLabel(route)}",status="${escapeLabel(status)}"} ${count}`,
    );
  }

  lines.push('# HELP platform_http_errors_total Total HTTP errors handled by API.');
  lines.push('# TYPE platform_http_errors_total counter');
  for (const [rawKey, count] of httpErrorCounts.entries()) {
    const [code, route, status] = JSON.parse(rawKey) as [string, string, string];
    lines.push(
      `platform_http_errors_total{code="${escapeLabel(code)}",route="${escapeLabel(route)}",status="${escapeLabel(status)}"} ${count}`,
    );
  }

  lines.push('# HELP platform_slow_requests_total Total slow HTTP requests exceeding threshold.');
  lines.push('# TYPE platform_slow_requests_total counter');
  for (const [route, count] of slowRequestCounts.entries()) {
    lines.push(`platform_slow_requests_total{route="${escapeLabel(route)}"} ${count}`);
  }

  lines.push('# HELP platform_http_request_duration_seconds HTTP request latency histogram.');
  lines.push('# TYPE platform_http_request_duration_seconds histogram');
  for (let i = 0; i < LATENCY_BUCKETS.length; i++) {
    const bound = LATENCY_BUCKETS[i];
    const value = httpDurationBuckets[i] ?? 0;
    lines.push(`platform_http_request_duration_seconds_bucket{le="${bound}"} ${value}`);
  }
  lines.push(
    `platform_http_request_duration_seconds_bucket{le="+Inf"} ${httpDurationBuckets[LATENCY_BUCKETS.length] ?? 0}`,
  );
  lines.push(`platform_http_request_duration_seconds_sum ${httpDurationSum.toFixed(6)}`);
  lines.push(`platform_http_request_duration_seconds_count ${httpDurationCount}`);

  lines.push('# HELP platform_llm_requests_total Total LLM gateway invocations.');
  lines.push('# TYPE platform_llm_requests_total counter');
  for (const [rawKey, count] of llmRequestCounts.entries()) {
    const [provider, status] = JSON.parse(rawKey) as [string, string];
    lines.push(
      `platform_llm_requests_total{provider="${escapeLabel(provider)}",status="${escapeLabel(status)}"} ${count}`,
    );
  }

  lines.push('# HELP platform_llm_request_duration_seconds Total LLM gateway duration.');
  lines.push('# TYPE platform_llm_request_duration_seconds summary');
  lines.push(`platform_llm_request_duration_seconds_sum ${llmDurationSum.toFixed(6)}`);
  lines.push(`platform_llm_request_duration_seconds_count ${llmDurationCount}`);

  lines.push('# HELP platform_embedding_requests_total Total embedding gateway invocations.');
  lines.push('# TYPE platform_embedding_requests_total counter');
  lines.push('# HELP platform_embedding_cache_hits_total Total embedding inputs found in cache.');
  lines.push('# TYPE platform_embedding_cache_hits_total counter');
  lines.push(
    '# HELP platform_embedding_inputs_total Total texts submitted to the embedding gateway.',
  );
  lines.push('# TYPE platform_embedding_inputs_total counter');
  for (const [rawKey, counts] of embeddingCounts) {
    const [provider, model, operation, status] = JSON.parse(rawKey) as [
      string,
      string,
      string,
      string,
    ];
    const labels = `provider="${escapeLabel(provider)}",model="${escapeLabel(model)}",operation="${escapeLabel(operation)}",status="${escapeLabel(status)}"`;
    lines.push(`platform_embedding_requests_total{${labels}} ${counts.requests}`);
    lines.push(`platform_embedding_cache_hits_total{${labels}} ${counts.cacheHits}`);
    lines.push(`platform_embedding_inputs_total{${labels}} ${counts.inputs}`);
  }

  lines.push('# HELP platform_domain_events_total Total domain events by module, action, outcome.');
  lines.push('# TYPE platform_domain_events_total counter');
  for (const [rawKey, count] of domainEventCounts.entries()) {
    const [module, action, outcome] = JSON.parse(rawKey) as [string, string, string];
    lines.push(
      `platform_domain_events_total{module="${escapeLabel(module)}",action="${escapeLabel(action)}",outcome="${escapeLabel(outcome)}"} ${count}`,
    );
  }

  lines.push(
    '# HELP platform_easter_egg_discoveries_total Curious humans and agents who found our hackathon easter eggs.',
  );
  lines.push('# TYPE platform_easter_egg_discoveries_total counter');
  for (const [rawKey, count] of easterEggCounts.entries()) {
    const [egg, stage, caller] = JSON.parse(rawKey) as [string, string, string];
    lines.push(
      `platform_easter_egg_discoveries_total{egg="${escapeLabel(egg)}",stage="${escapeLabel(stage)}",caller="${escapeLabel(caller)}"} ${count}`,
    );
  }

  lines.push(
    '# HELP platform_hackathon_coffee_cups_remaining Estimated coffee cups remaining before demo day (see /api/v1/system/teapot).',
  );
  lines.push('# TYPE platform_hackathon_coffee_cups_remaining gauge');
  lines.push('platform_hackathon_coffee_cups_remaining 0');

  return `${lines.join('\n')}\n`;
}

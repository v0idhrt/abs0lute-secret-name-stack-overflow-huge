import type { MiddlewareHandler } from 'hono';

const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];

const startedAt = Date.now();
const httpRequestCounts = new Map<string, number>();
const httpDurationBuckets = new Array<number>(LATENCY_BUCKETS.length + 1).fill(0);
let httpDurationSum = 0;
let httpDurationCount = 0;

const llmRequestCounts = new Map<string, number>();
let llmDurationSum = 0;
let llmDurationCount = 0;

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function normalizeRoute(path: string): string {
  return path.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id');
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

export function recordLlmMetric(
  provider: string,
  status: 'ok' | 'error' | 'fallback',
  durationSeconds: number,
): void {
  const key = JSON.stringify([provider, status]);
  llmRequestCounts.set(key, (llmRequestCounts.get(key) ?? 0) + 1);
  llmDurationSum += durationSeconds;
  llmDurationCount += 1;
}

export function metricsMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.path === '/api/metrics') {
      await next();
      return;
    }

    const start = performance.now();
    await next();
    const durationSeconds = (performance.now() - start) / 1000;
    recordHttpMetric(c.req.method, c.req.path, c.res.status, durationSeconds);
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

  return `${lines.join('\n')}\n`;
}

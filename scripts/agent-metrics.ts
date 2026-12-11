import { createConnection } from 'node:net';
import type {
  DiagnosticErrorEvent,
  LlmTraceEvent,
  PrometheusProxyResponse,
  PrometheusTargetSummary,
  PrometheusTargetsResponse,
  SystemDiagnostics,
} from '../packages/shared/src/contracts/system';

type Command = 'summary' | 'errors' | 'prom' | 'targets' | 'raw';

interface CliOptions {
  command: Command;
  positional: string[];
  json: boolean;
  prod: boolean;
  hasCustomUrl: boolean;
  apiBase: string;
  promBase: string;
  token?: string;
  range?: string;
  step?: string;
  filter?: string;
  help: boolean;
}

interface PortProbeResult {
  service: string;
  host: string;
  port: number;
  listening: boolean;
  latencyMs: number | null;
}

interface OfflineReport {
  status: 'offline';
  command: Command;
  apiBase: string;
  message: string;
  error: string;
  localPorts: PortProbeResult[];
  prometheus: PrometheusTargetsResponse | null;
}

interface PromQueryEnvelope {
  source: 'direct-prometheus' | 'api-proxy';
  endpoint: string;
  query: string;
  range?: {
    start: string;
    end: string;
    step: string;
  };
  response: PrometheusProxyResponse;
}

const DEFAULT_LOCAL_API = 'http://localhost:3000';
const DEFAULT_LOCAL_PROM = 'http://127.0.0.1:9090';
const DEFAULT_PROD_DOMAIN = 'sad31dasd13esd.boxes-app.site';
const PORT_PROBE_TIMEOUT_MS = 500;
const API_TIMEOUT_MS = 8000;
const DIRECT_PROM_TIMEOUT_MS = 2500;

const LOCAL_PORTS: ReadonlyArray<{ service: string; host: string; port: number }> = [
  { service: 'API', host: '127.0.0.1', port: 3000 },
  { service: 'Web', host: '127.0.0.1', port: 5173 },
  { service: 'PostgreSQL', host: '127.0.0.1', port: 5432 },
  { service: 'Redis', host: '127.0.0.1', port: 6379 },
  { service: 'SeaweedFS S3', host: '127.0.0.1', port: 8333 },
  { service: 'Prometheus', host: '127.0.0.1', port: 9090 },
];

const COMMANDS = new Set<Command>(['summary', 'errors', 'prom', 'targets', 'raw']);

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function getUsageText(): string {
  return [
    'Usage: bun run diag [command] [options]',
    '',
    'Commands:',
    '  summary (default)         Fetch full diagnostics summary from /api/v1/system/diagnostics',
    '  errors                    Show recent API errors (with details/stacks) and failed/fallback LLM calls',
    "  prom '<PromQL>'           Run instant or range PromQL query (local :9090 -> API proxy fallback)",
    '  targets                   Inspect Prometheus scrape targets and active alerts',
    '  raw                       Fetch raw Prometheus exposition text from /api/v1/system/metrics',
    '',
    'Options:',
    '  --json                    Output pure machine-readable JSON',
    '  --url <baseUrl>           Override API base URL (default: AGENT_DIAG_API_URL or http://localhost:3000)',
    `  --prod                    Target production API (https://${process.env.PUBLIC_DOMAIN || DEFAULT_PROD_DOMAIN})`,
    '  --token <token>           Send X-Diagnostics-Token header (fallback: env DIAGNOSTICS_TOKEN)',
    '  --range <minutes>         For "prom": range window in minutes (also accepts 30s, 15m, 2h)',
    '  --step <step>             For "prom" with --range: step duration (e.g. 15s, 30s, 1m)',
    '  --filter <substring>      For "raw": filter exposition lines by substring',
    '  -h, --help                Show this help message',
    '',
    'Examples:',
    '  bun run diag',
    '  bun run diag --json',
    '  bun run diag:errors',
    "  bun run diag:prom 'sum(rate(platform_http_requests_total[1m]))'",
    "  bun run diag:prom 'platform_process_resident_memory_bytes' --range 15 --step 30s",
    '  bun run diag:targets --prod',
    '  bun run diag raw --filter platform_domain_events_total',
  ].join('\n');
}

function takeFlagValue(argv: string[], index: number, flagName: string): [string, number] {
  const token = argv[index] ?? '';
  const eqIdx = token.indexOf('=');
  if (eqIdx !== -1) {
    const val = token.slice(eqIdx + 1);
    if (!val) {
      throw new Error(`Missing value for ${flagName}`);
    }
    return [val, index];
  }
  const next = argv[index + 1];
  if (!next || next.startsWith('-')) {
    throw new Error(`Missing value for ${flagName}`);
  }
  return [next, index + 1];
}

function parseArgs(argv: string[]): CliOptions {
  let command: Command | null = null;
  const positional: string[] = [];
  let json = false;
  let prod = false;
  let customUrl: string | undefined;
  let token: string | undefined;
  let range: string | undefined;
  let step: string | undefined;
  let filter: string | undefined;
  let help = false;
  let passthroughPositional = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;

    if (passthroughPositional) {
      positional.push(arg);
      continue;
    }

    if (arg === '--') {
      passthroughPositional = true;
      continue;
    }

    if (arg === '-h' || arg === '--help') {
      help = true;
      continue;
    }

    if (arg === '--json') {
      json = true;
      continue;
    }

    if (arg === '--prod') {
      prod = true;
      continue;
    }

    if (arg === '--url' || arg.startsWith('--url=')) {
      const [val, nextIdx] = takeFlagValue(argv, i, '--url');
      customUrl = val;
      i = nextIdx;
      continue;
    }

    if (arg === '--token' || arg.startsWith('--token=')) {
      const [val, nextIdx] = takeFlagValue(argv, i, '--token');
      token = val;
      i = nextIdx;
      continue;
    }

    if (arg === '--range' || arg.startsWith('--range=')) {
      const [val, nextIdx] = takeFlagValue(argv, i, '--range');
      range = val;
      i = nextIdx;
      continue;
    }

    if (arg === '--step' || arg.startsWith('--step=')) {
      const [val, nextIdx] = takeFlagValue(argv, i, '--step');
      step = val;
      i = nextIdx;
      continue;
    }

    if (arg === '--filter' || arg.startsWith('--filter=')) {
      const [val, nextIdx] = takeFlagValue(argv, i, '--filter');
      filter = val;
      i = nextIdx;
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }

    if (command === null && COMMANDS.has(arg as Command)) {
      command = arg as Command;
      continue;
    }

    positional.push(arg);
  }

  const resolvedCommand: Command = command ?? 'summary';

  if (command === null && positional.length > 0 && !help) {
    throw new Error(
      `Unknown command "${positional[0]}". Expected one of: summary, errors, prom, targets, raw`,
    );
  }

  const prodDomain = (process.env.PUBLIC_DOMAIN || DEFAULT_PROD_DOMAIN).trim();
  const envApiUrl = process.env.AGENT_DIAG_API_URL?.trim();
  const apiBase = stripTrailingSlash(
    customUrl || (prod ? `https://${prodDomain}` : envApiUrl || DEFAULT_LOCAL_API),
  );
  const promBase = stripTrailingSlash((process.env.PROMETHEUS_URL || DEFAULT_LOCAL_PROM).trim());
  const resolvedToken = (token ?? process.env.DIAGNOSTICS_TOKEN)?.trim() || undefined;

  return {
    command: resolvedCommand,
    positional,
    json,
    prod,
    hasCustomUrl: Boolean(customUrl),
    apiBase,
    promBase,
    token: resolvedToken,
    range,
    step,
    filter,
    help,
  };
}

function isLocalUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

function buildHeaders(accept: string, token?: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: accept };
  if (token) {
    headers['X-Diagnostics-Token'] = token;
  }
  return headers;
}

class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

class HttpStatusError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, statusText: string, body: string, url: string) {
    super(`HTTP ${status} ${statusText} from ${url}`);
    this.name = 'HttpStatusError';
    this.status = status;
    this.body = body;
  }
}

async function fetchJson<T>(
  url: string,
  options: { timeoutMs?: number; token?: string; allowErrorStatus?: boolean } = {},
): Promise<{ status: number; data: T }> {
  const res = await fetch(url, {
    method: 'GET',
    headers: buildHeaders('application/json', options.token),
    signal: AbortSignal.timeout(options.timeoutMs ?? API_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok && !options.allowErrorStatus) {
    throw new HttpStatusError(res.status, res.statusText, text, url);
  }
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    throw new HttpStatusError(res.status, res.statusText, text, url);
  }
  return { status: res.status, data };
}

async function fetchText(
  url: string,
  options: { timeoutMs?: number; token?: string } = {},
): Promise<string> {
  const res = await fetch(url, {
    method: 'GET',
    headers: buildHeaders('text/plain', options.token),
    signal: AbortSignal.timeout(options.timeoutMs ?? API_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new HttpStatusError(res.status, res.statusText, text, url);
  }
  return text;
}

function probePort(host: string, port: number, service: string): Promise<PortProbeResult> {
  return new Promise((resolve) => {
    const start = performance.now();
    let settled = false;
    const socket = createConnection({ host, port });

    const finish = (listening: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        service,
        host,
        port,
        listening,
        latencyMs: listening ? Math.round((performance.now() - start) * 10) / 10 : null,
      });
    };

    socket.setTimeout(PORT_PROBE_TIMEOUT_MS);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function probeLocalPorts(): Promise<PortProbeResult[]> {
  return Promise.all(LOCAL_PORTS.map((item) => probePort(item.host, item.port, item.service)));
}

interface RawPromTargetsApi {
  status: string;
  data?: {
    activeTargets?: Array<{
      labels?: Record<string, string>;
      scrapeUrl?: string;
      health?: string;
      lastScrape?: string;
      lastError?: string;
    }>;
  };
  error?: string;
}

interface RawPromAlertsApi {
  status: string;
  data?: {
    alerts?: unknown[];
  };
}

async function fetchDirectPrometheusTargets(promBase: string): Promise<PrometheusTargetsResponse> {
  const targetsUrl = `${promBase}/api/v1/targets`;
  const alertsUrl = `${promBase}/api/v1/alerts`;

  const [targetsRes, alertsRes] = await Promise.all([
    fetchJson<RawPromTargetsApi>(targetsUrl, { timeoutMs: DIRECT_PROM_TIMEOUT_MS }),
    fetchJson<RawPromAlertsApi>(alertsUrl, { timeoutMs: DIRECT_PROM_TIMEOUT_MS }).catch(() => null),
  ]);

  const rawTargets = targetsRes.data.data?.activeTargets ?? [];
  const activeTargets: PrometheusTargetSummary[] = rawTargets.map((target) => ({
    job: target.labels?.job ?? 'unknown',
    instance: target.labels?.instance ?? 'unknown',
    scrapeUrl: target.scrapeUrl ?? '',
    health: target.health ?? 'unknown',
    lastScrape: target.lastScrape ?? null,
    lastError: target.lastError || null,
  }));

  return {
    status: targetsRes.data.status === 'success' ? 'up' : 'down',
    url: promBase,
    activeTargets,
    alerts: alertsRes?.data.data?.alerts ?? [],
    ...(targetsRes.data.error ? { error: targetsRes.data.error } : {}),
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KiB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MiB`;
  return `${(mb / 1024).toFixed(2)} GiB`;
}

function formatUptime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  parts.push(`${secs}s`);
  return parts.join(' ');
}

function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return 'n/a';
  return `${Number(ms).toFixed(1)}ms`;
}

function formatNullableNum(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined) return 'n/a';
  return Number(val).toFixed(digits);
}

function formatMetricLabels(metric: Record<string, string> | undefined): string {
  if (!metric) return '{}';
  const name = metric.__name__ ?? '';
  const entries = Object.entries(metric)
    .filter(([k]) => k !== '__name__')
    .map(([k, v]) => `${k}="${v}"`);
  if (entries.length === 0) return name || '{}';
  return `${name}{${entries.join(', ')}}`;
}

function parseRangeWindowSeconds(rangeInput: string): number {
  const trimmed = rangeInput.trim();
  const match = /^(\d+(?:\.\d+)?)(s|m|h)?$/i.exec(trimmed);
  if (!match?.[1]) {
    throw new CliUsageError(
      `Invalid --range value "${rangeInput}". Use minutes (e.g. 15) or 30s/15m/2h.`,
    );
  }
  const amount = Number(match[1]);
  const unit = (match[2] ?? 'm').toLowerCase();
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new CliUsageError(`--range must be positive, got "${rangeInput}".`);
  }
  if (unit === 's') return Math.round(amount);
  if (unit === 'h') return Math.round(amount * 3600);
  return Math.round(amount * 60);
}

function defaultStepForRange(rangeSeconds: number): string {
  if (rangeSeconds <= 900) return '15s';
  if (rangeSeconds <= 3600) return '30s';
  if (rangeSeconds <= 21600) return '60s';
  return '300s';
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function printSummaryReport(diag: SystemDiagnostics, apiBase: string): void {
  const lines: string[] = [];
  lines.push(`=== Diagnostics Summary (${apiBase}) ===`);
  lines.push(
    `Service: ${diag.service} v${diag.version} [${diag.environment}] | status=${diag.status} | uptime=${formatUptime(diag.uptimeSeconds)} | at=${diag.timestamp}`,
  );
  lines.push(
    `Process: rss=${formatBytes(diag.process.rssBytes)} | heap=${formatBytes(diag.process.heapUsedBytes)}/${formatBytes(diag.process.heapTotalBytes)}`,
  );
  lines.push('');

  lines.push('Storage & Dependencies:');
  lines.push(`  authStorageMode : ${diag.storage.authStorageMode}`);
  lines.push(
    `  database        : ${diag.storage.database.status} (latency=${formatMs(diag.storage.database.latencyMs)}, migrations=${diag.storage.database.appliedMigrations ?? 'n/a'}, users=${diag.storage.database.usersCount ?? 'n/a'})`,
  );
  lines.push(
    `  redis           : ${diag.storage.redis.status} (latency=${formatMs(diag.storage.redis.latencyMs)})`,
  );
  lines.push(
    `  objectStorage   : ${diag.storage.objectStorage.status} (mode=${diag.storage.objectStorage.mode}, bucket=${diag.storage.objectStorage.bucket}, endpoint=${diag.storage.objectStorage.endpoint ?? 'in-memory'}, latency=${formatMs(diag.storage.objectStorage.latencyMs)})`,
  );
  lines.push(
    `  prometheus      : ${diag.prometheus.status} (url=${diag.prometheus.url ?? 'none'}, targets=${diag.prometheus.activeTargets} active / ${diag.prometheus.unhealthyTargets} unhealthy, rps1m=${formatNullableNum(diag.prometheus.instantMetrics.rps1m)}, err1m=${formatNullableNum(diag.prometheus.instantMetrics.errorRate1m)}, p95_1m=${formatMs(diag.prometheus.instantMetrics.p95LatencyMs1m)})`,
  );
  lines.push('');

  lines.push('HTTP Traffic:');
  lines.push(
    `  total=${diag.http.totalRequests} | 4xx=${diag.http.errorRequests4xx} | 5xx=${diag.http.errorRequests5xx} | p95=${formatMs(diag.http.p95LatencyMsEstimate)} | slowThreshold=${diag.http.slowThresholdMs}ms`,
  );
  if (diag.http.byRoute.length > 0) {
    const topRoutes = [...diag.http.byRoute].sort((a, b) => b.count - a.count).slice(0, 8);
    for (const r of topRoutes) {
      lines.push(`  - ${r.method} ${r.route} [${r.status}]: ${r.count}`);
    }
  }
  lines.push('');

  lines.push('LLM Gateway:');
  lines.push(
    `  mode=${diag.llmGateway.mode} | model=${diag.llmGateway.configuredModel} | totalCalls=${diag.llmGateway.totalRequests} | totalDuration=${formatMs(diag.llmGateway.totalDurationMs)}`,
  );
  if (diag.llmGateway.byProviderStatus.length > 0) {
    const breakdown = diag.llmGateway.byProviderStatus
      .map((item) => `${item.provider}:${item.status}=${item.count}`)
      .join(', ');
    lines.push(`  breakdown: ${breakdown}`);
  }
  lines.push('');

  lines.push(`Domain Events (${diag.domainEvents.length}):`);
  if (diag.domainEvents.length === 0) {
    lines.push('  (none)');
  } else {
    for (const ev of diag.domainEvents) {
      lines.push(`  - ${ev.module}.${ev.action} [${ev.outcome}]: ${ev.count}`);
    }
  }
  lines.push('');

  lines.push(`Recent Errors (${diag.recentErrors.length}):`);
  if (diag.recentErrors.length === 0) {
    lines.push('  (none)');
  } else {
    for (const err of diag.recentErrors.slice(0, 5)) {
      const detailSuffix =
        err.details && err.details.length > 0 ? ` | details: ${err.details.join('; ')}` : '';
      lines.push(
        `  - [${err.timestamp}] ${err.method} ${err.route} (${err.status}) code=${err.code} reqId=${err.requestId ?? 'n/a'} :: ${err.message}${detailSuffix}`,
      );
    }
  }
  lines.push('');

  lines.push(`Slow Requests (${diag.slowRequests.length}):`);
  if (diag.slowRequests.length === 0) {
    lines.push('  (none)');
  } else {
    for (const slow of diag.slowRequests.slice(0, 5)) {
      lines.push(
        `  - [${slow.timestamp}] ${slow.method} ${slow.route} (${slow.status}) ${formatMs(slow.durationMs)} reqId=${slow.requestId ?? 'n/a'}`,
      );
    }
  }
  lines.push('');

  lines.push(`Recent LLM Calls (${diag.recentLlmCalls.length}):`);
  if (diag.recentLlmCalls.length === 0) {
    lines.push('  (none)');
  } else {
    for (const call of diag.recentLlmCalls.slice(0, 5)) {
      const errPart = call.errorMessage ? ` | error=${call.errorMessage}` : '';
      lines.push(
        `  - [${call.timestamp}] ${call.operation} (${call.provider}/${call.model}) status=${call.status} ${formatMs(call.durationMs)} msgs=${call.promptMessages} chars=${call.responseChars}${errPart}`,
      );
    }
  }

  console.log(lines.join('\n'));
}

function printErrorsReport(
  errors: DiagnosticErrorEvent[],
  failedLlmCalls: LlmTraceEvent[],
  apiBase: string,
): void {
  const lines: string[] = [];
  lines.push(`=== Recent Errors & Failed/Fallback LLM Calls (${apiBase}) ===`);
  lines.push('');
  lines.push(`API Errors (${errors.length}):`);
  if (errors.length === 0) {
    lines.push('  (none)');
  } else {
    for (const err of errors) {
      lines.push(
        `  - [${err.timestamp}] ${err.method} ${err.route} (${err.status}) code=${err.code} reqId=${err.requestId ?? 'n/a'}`,
      );
      lines.push(`    message: ${err.message}`);
      if (err.details && err.details.length > 0) {
        lines.push(`    details: ${err.details.join(' | ')}`);
      }
      if (err.stack) {
        const indentedStack = err.stack
          .split('\n')
          .map((line) => `      ${line}`)
          .join('\n');
        lines.push(`    stack:\n${indentedStack}`);
      }
    }
  }

  lines.push('');
  lines.push(`Failed / Fallback LLM Calls (${failedLlmCalls.length}):`);
  if (failedLlmCalls.length === 0) {
    lines.push('  (none)');
  } else {
    for (const call of failedLlmCalls) {
      lines.push(
        `  - [${call.timestamp}] ${call.operation} (${call.provider}/${call.model}) status=${call.status} ${formatMs(call.durationMs)} msgs=${call.promptMessages} chars=${call.responseChars}`,
      );
      if (call.errorMessage) {
        lines.push(`    error: ${call.errorMessage}`);
      }
    }
  }

  console.log(lines.join('\n'));
}

function printPromResult(envelope: PromQueryEnvelope): void {
  const lines: string[] = [];
  lines.push(`=== PromQL Result (${envelope.source}: ${envelope.endpoint}) ===`);
  lines.push(`Query: ${envelope.query}`);
  if (envelope.range) {
    lines.push(
      `Range: start=${envelope.range.start}, end=${envelope.range.end}, step=${envelope.range.step}`,
    );
  }
  lines.push(`Status: ${envelope.response.status} (source=${envelope.response.source})`);

  if (envelope.response.status !== 'success') {
    lines.push(
      `Error: ${envelope.response.errorType ? `[${envelope.response.errorType}] ` : ''}${envelope.response.error ?? 'Unknown Prometheus error'}`,
    );
    console.log(lines.join('\n'));
    return;
  }

  const data = envelope.response.data as
    | {
        resultType?: string;
        result?: Array<{
          metric?: Record<string, string>;
          value?: [number, string];
          values?: Array<[number, string]>;
        }>;
      }
    | undefined;

  const resultType = data?.resultType ?? 'unknown';
  const series = data?.result ?? [];
  lines.push(`ResultType: ${resultType} (${series.length} series)`);

  if (series.length === 0) {
    lines.push('  (empty result)');
  } else {
    for (const item of series) {
      const label = formatMetricLabels(item.metric);
      if (item.value) {
        lines.push(`  - ${label} => ${item.value[1]} @ ${item.value[0]}`);
      } else if (item.values && item.values.length > 0) {
        const first = item.values[0];
        const last = item.values[item.values.length - 1];
        lines.push(
          `  - ${label} => ${item.values.length} samples (first=${first?.[1]}@${first?.[0]}, last=${last?.[1]}@${last?.[0]})`,
        );
      } else {
        lines.push(`  - ${label} => ${JSON.stringify(item)}`);
      }
    }
  }

  console.log(lines.join('\n'));
}

function printTargetsReport(targets: PrometheusTargetsResponse, sourceLabel: string): void {
  const lines: string[] = [];
  lines.push(`=== Prometheus Targets & Alerts (${sourceLabel}) ===`);
  lines.push(`Status: ${targets.status} | url=${targets.url ?? 'none'}`);
  if (targets.error) {
    lines.push(`Error: ${targets.error}`);
  }
  lines.push('');
  lines.push(`Active Targets (${targets.activeTargets.length}):`);
  if (targets.activeTargets.length === 0) {
    lines.push('  (none)');
  } else {
    for (const t of targets.activeTargets) {
      const errSuffix = t.lastError ? ` | lastError=${t.lastError}` : '';
      lines.push(
        `  - [${t.health}] job=${t.job} instance=${t.instance} url=${t.scrapeUrl} lastScrape=${t.lastScrape ?? 'n/a'}${errSuffix}`,
      );
    }
  }
  lines.push('');
  lines.push(`Alerts (${targets.alerts.length}):`);
  if (targets.alerts.length === 0) {
    lines.push('  (none)');
  } else {
    for (const alert of targets.alerts) {
      lines.push(`  - ${JSON.stringify(alert)}`);
    }
  }

  console.log(lines.join('\n'));
}

async function handleOfflineDiagnostics(options: CliOptions, err: unknown): Promise<void> {
  const errMsg = getErrorMessage(err);
  const local = !options.prod && !options.hasCustomUrl && isLocalUrl(options.apiBase);

  if (!local) {
    const payload = {
      status: 'error',
      command: options.command,
      apiBase: options.apiBase,
      error: errMsg,
      ...(err instanceof HttpStatusError ? { httpStatus: err.status, body: err.body } : {}),
    };
    if (options.json) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.error(`Failed to reach ${options.apiBase}: ${errMsg}`);
      if (err instanceof HttpStatusError && err.body) {
        console.error(`Response body: ${err.body.slice(0, 500)}`);
      }
    }
    process.exit(1);
  }

  const ports = await probeLocalPorts();
  const promPort = ports.find((p) => p.port === 9090);
  let promStatus: PrometheusTargetsResponse | null = null;
  if (promPort?.listening) {
    promStatus = await fetchDirectPrometheusTargets(options.promBase).catch(() => null);
  }

  const message = `API server is not running on ${options.apiBase}; start with 'bun run dev:api' or pass '--prod'`;
  const report: OfflineReport = {
    status: 'offline',
    command: options.command,
    apiBase: options.apiBase,
    message,
    error: errMsg,
    localPorts: ports,
    prometheus: promStatus,
  };

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const lines: string[] = [];
  lines.push(`=== Local Offline Diagnostics (${options.apiBase}) ===`);
  lines.push(message);
  lines.push('');
  lines.push('Local TCP Ports (500ms probe):');
  for (const p of ports) {
    const state = p.listening ? `UP (${formatMs(p.latencyMs)})` : 'DOWN';
    lines.push(`  - ${p.service.padEnd(11)} ${p.host}:${p.port} -> ${state}`);
  }
  if (promStatus) {
    lines.push('');
    const healthy = promStatus.activeTargets.filter((t) => t.health === 'up').length;
    lines.push(
      `Direct Prometheus (${promStatus.url}): status=${promStatus.status}, activeTargets=${promStatus.activeTargets.length} (${healthy} up), alerts=${promStatus.alerts.length}`,
    );
  }

  console.log(lines.join('\n'));
}

async function runSummary(options: CliOptions): Promise<void> {
  const url = `${options.apiBase}/api/v1/system/diagnostics`;
  const { data } = await fetchJson<SystemDiagnostics>(url, { token: options.token });
  if (options.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  printSummaryReport(data, options.apiBase);
}

async function runErrors(options: CliOptions): Promise<void> {
  const url = `${options.apiBase}/api/v1/system/diagnostics`;
  const { data } = await fetchJson<SystemDiagnostics>(url, { token: options.token });
  const failedLlmCalls = data.recentLlmCalls.filter((call) => call.status !== 'ok');

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          apiBase: options.apiBase,
          status: data.status,
          timestamp: data.timestamp,
          recentErrors: data.recentErrors,
          failedLlmCalls,
        },
        null,
        2,
      ),
    );
    return;
  }

  printErrorsReport(data.recentErrors, failedLlmCalls, options.apiBase);
}

async function runProm(options: CliOptions): Promise<void> {
  const query = options.positional.join(' ').trim();
  if (!query) {
    throw new CliUsageError("Missing PromQL expression. Usage: bun run diag:prom '<PromQL>'");
  }

  let rangeMeta: { start: string; end: string; step: string } | undefined;
  if (options.range) {
    const durationSec = parseRangeWindowSeconds(options.range);
    const endSec = Math.floor(Date.now() / 1000);
    const startSec = endSec - durationSec;
    rangeMeta = {
      start: String(startSec),
      end: String(endSec),
      step: options.step?.trim() || defaultStepForRange(durationSec),
    };
  }

  const useDirectFirst = !options.prod && !options.hasCustomUrl;
  let envelope: PromQueryEnvelope | null = null;

  if (useDirectFirst) {
    const params = new URLSearchParams({ query });
    let directUrl = `${options.promBase}/api/v1/query`;
    if (rangeMeta) {
      directUrl = `${options.promBase}/api/v1/query_range`;
      params.set('start', rangeMeta.start);
      params.set('end', rangeMeta.end);
      params.set('step', rangeMeta.step);
    }
    const fullDirectUrl = `${directUrl}?${params.toString()}`;

    try {
      const { status, data } = await fetchJson<{
        status: 'success' | 'error';
        data?: unknown;
        errorType?: string;
        error?: string;
      }>(fullDirectUrl, { timeoutMs: DIRECT_PROM_TIMEOUT_MS, allowErrorStatus: true });

      if (status < 500) {
        envelope = {
          source: 'direct-prometheus',
          endpoint: options.promBase,
          query,
          ...(rangeMeta ? { range: rangeMeta } : {}),
          response: {
            status: data.status === 'success' ? 'success' : 'error',
            source: 'prometheus',
            ...(data.data !== undefined ? { data: data.data } : {}),
            ...(data.errorType ? { errorType: data.errorType } : {}),
            ...(data.error ? { error: data.error } : {}),
          },
        };
      }
    } catch {
      // Direct local Prometheus is unreachable; fall back to API PromQL proxy below.
    }
  }

  if (!envelope) {
    const params = new URLSearchParams({ query });
    let proxyPath = '/api/v1/system/prometheus/query';
    if (rangeMeta) {
      proxyPath = '/api/v1/system/prometheus/query-range';
      params.set('start', rangeMeta.start);
      params.set('end', rangeMeta.end);
      params.set('step', rangeMeta.step);
    }
    const proxyUrl = `${options.apiBase}${proxyPath}?${params.toString()}`;
    const { status, data } = await fetchJson<PrometheusProxyResponse>(proxyUrl, {
      token: options.token,
      allowErrorStatus: true,
    });
    if (status === 401 || status === 403 || (status >= 400 && data?.status !== 'error')) {
      throw new HttpStatusError(status, 'Error', JSON.stringify(data), proxyUrl);
    }
    envelope = {
      source: 'api-proxy',
      endpoint: options.apiBase,
      query,
      ...(rangeMeta ? { range: rangeMeta } : {}),
      response: data,
    };
  }

  if (options.json) {
    console.log(JSON.stringify(envelope, null, 2));
    return;
  }

  printPromResult(envelope);
}

async function runTargets(options: CliOptions): Promise<void> {
  const useDirectFirst = !options.prod && !options.hasCustomUrl;

  if (useDirectFirst) {
    try {
      const direct = await fetchDirectPrometheusTargets(options.promBase);
      if (options.json) {
        console.log(JSON.stringify({ source: 'direct-prometheus', ...direct }, null, 2));
        return;
      }
      printTargetsReport(direct, `direct-prometheus: ${options.promBase}`);
      return;
    } catch {
      // Fall back to API targets proxy.
    }
  }

  const proxyUrl = `${options.apiBase}/api/v1/system/prometheus/targets`;
  const { data } = await fetchJson<PrometheusTargetsResponse>(proxyUrl, { token: options.token });
  if (options.json) {
    console.log(JSON.stringify({ source: 'api-proxy', ...data }, null, 2));
    return;
  }
  printTargetsReport(data, `api-proxy: ${options.apiBase}`);
}

async function runRaw(options: CliOptions): Promise<void> {
  const url = `${options.apiBase}/api/v1/system/metrics`;
  const rawText = await fetchText(url, { token: options.token });
  const allLines = rawText.split('\n').filter((line) => line.length > 0);
  const needle = options.filter?.toLowerCase();
  const matched = needle
    ? allLines.filter((line) => line.toLowerCase().includes(needle))
    : allLines;

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          apiBase: options.apiBase,
          filter: options.filter ?? null,
          totalLines: allLines.length,
          matchedLines: matched.length,
          lines: matched,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (matched.length === 0) {
    console.log(
      options.filter
        ? `No metrics matched filter "${options.filter}" (${allLines.length} total lines).`
        : '(empty metrics output)',
    );
    return;
  }

  console.log(matched.join('\n'));
}

async function main(): Promise<void> {
  let options: CliOptions;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    const message = getErrorMessage(err);
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify({ status: 'error', error: message }, null, 2));
    } else {
      console.error(`Error: ${message}\n`);
      console.error(getUsageText());
    }
    process.exit(1);
    return;
  }

  if (options.help) {
    console.log(getUsageText());
    process.exit(0);
  }

  try {
    switch (options.command) {
      case 'summary':
        await runSummary(options);
        break;
      case 'errors':
        await runErrors(options);
        break;
      case 'prom':
        await runProm(options);
        break;
      case 'targets':
        await runTargets(options);
        break;
      case 'raw':
        await runRaw(options);
        break;
    }
  } catch (err) {
    if (err instanceof CliUsageError) {
      if (options.json) {
        console.log(JSON.stringify({ status: 'error', error: err.message }, null, 2));
      } else {
        console.error(`Error: ${err.message}\n`);
        console.error(getUsageText());
      }
      process.exit(1);
    }

    if (err instanceof HttpStatusError) {
      if (options.json) {
        console.log(
          JSON.stringify(
            {
              status: 'error',
              command: options.command,
              apiBase: options.apiBase,
              httpStatus: err.status,
              error: err.message,
              body: err.body,
            },
            null,
            2,
          ),
        );
      } else {
        console.error(err.message);
        if (err.body) {
          console.error(err.body.slice(0, 500));
        }
      }
      process.exit(1);
    }

    await handleOfflineDiagnostics(options, err);
  }
}

await main();

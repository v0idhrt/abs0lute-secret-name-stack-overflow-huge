import type {
  PrometheusProbe,
  PrometheusProxyResponse,
  PrometheusQueryParams,
  PrometheusRangeQueryParams,
  PrometheusTargetSummary,
  PrometheusTargetsResponse,
} from '@app/shared';
import { config } from './config';

const PROMETHEUS_TIMEOUT_MS = 2_000;

interface PrometheusApiPayload {
  status?: unknown;
  data?: unknown;
  errorType?: unknown;
  error?: unknown;
}

interface RawPrometheusTarget {
  labels?: Record<string, string>;
  discoveredLabels?: Record<string, string>;
  scrapeUrl?: string;
  health?: string;
  lastScrape?: string;
  lastError?: string;
}

function getPrometheusBaseUrl(): string | null {
  const trimmed = config.PROMETHEUS_URL.trim().replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function fetchPrometheusJson(
  url: string,
): Promise<
  | { ok: true; httpStatus: number; payload: PrometheusApiPayload }
  | { ok: false; errorType: string; error: string }
> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(PROMETHEUS_TIMEOUT_MS),
    });

    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }

    if (isRecord(parsed) && (parsed.status === 'success' || parsed.status === 'error')) {
      return {
        ok: true,
        httpStatus: response.status,
        payload: parsed as PrometheusApiPayload,
      };
    }

    return {
      ok: false,
      errorType: 'http_error',
      error: `Prometheus responded with HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      errorType: 'network_error',
      error: normalizeErrorMessage(error),
    };
  }
}

function toProxyResponse(
  result: Awaited<ReturnType<typeof fetchPrometheusJson>>,
): PrometheusProxyResponse {
  if (!result.ok) {
    return {
      status: 'error',
      source: 'unavailable',
      errorType: result.errorType,
      error: result.error,
    };
  }

  if (result.payload.status === 'success') {
    return {
      status: 'success',
      source: 'prometheus',
      data: result.payload.data,
    };
  }

  return {
    status: 'error',
    source: 'prometheus',
    ...(typeof result.payload.errorType === 'string'
      ? { errorType: result.payload.errorType }
      : {}),
    error:
      typeof result.payload.error === 'string'
        ? result.payload.error
        : `Prometheus query failed with HTTP ${result.httpStatus}`,
  };
}

function mapActiveTargets(rawTargets: unknown): PrometheusTargetSummary[] {
  if (!Array.isArray(rawTargets)) {
    return [];
  }

  return rawTargets.filter(isRecord).map((item) => {
    const target = item as RawPrometheusTarget;
    const job = target.labels?.job ?? target.discoveredLabels?.job ?? 'unknown';
    const instance = target.labels?.instance ?? target.discoveredLabels?.__address__ ?? 'unknown';
    const scrapeUrl = typeof target.scrapeUrl === 'string' ? target.scrapeUrl : '';
    const health = typeof target.health === 'string' ? target.health : 'unknown';
    const lastScrape =
      typeof target.lastScrape === 'string' && target.lastScrape.length > 0
        ? target.lastScrape
        : null;
    const lastError =
      typeof target.lastError === 'string' && target.lastError.length > 0 ? target.lastError : null;

    return {
      job,
      instance,
      scrapeUrl,
      health,
      lastScrape,
      lastError,
    };
  });
}

function extractScalarMetric(response: PrometheusProxyResponse): number | null {
  if (response.status !== 'success' || !isRecord(response.data)) {
    return null;
  }

  const result = response.data.result;
  if (!Array.isArray(result) || result.length === 0) {
    return null;
  }

  const first = result[0];
  if (!isRecord(first) || !Array.isArray(first.value) || first.value.length < 2) {
    return null;
  }

  const parsed = Number(first.value[1]);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  return Math.round(parsed * 10_000) / 10_000;
}

export async function queryPrometheusInstant(
  params: PrometheusQueryParams,
): Promise<PrometheusProxyResponse> {
  const baseUrl = getPrometheusBaseUrl();
  if (!baseUrl) {
    return {
      status: 'error',
      source: 'unavailable',
      errorType: 'unconfigured',
      error: 'PROMETHEUS_URL is not configured',
    };
  }

  const search = new URLSearchParams({ query: params.query });
  if (params.time) {
    search.set('time', params.time);
  }

  const result = await fetchPrometheusJson(`${baseUrl}/api/v1/query?${search.toString()}`);
  return toProxyResponse(result);
}

export async function queryPrometheusRange(
  params: PrometheusRangeQueryParams,
): Promise<PrometheusProxyResponse> {
  const baseUrl = getPrometheusBaseUrl();
  if (!baseUrl) {
    return {
      status: 'error',
      source: 'unavailable',
      errorType: 'unconfigured',
      error: 'PROMETHEUS_URL is not configured',
    };
  }

  const search = new URLSearchParams({
    query: params.query,
    start: params.start,
    end: params.end,
    step: params.step,
  });

  const result = await fetchPrometheusJson(`${baseUrl}/api/v1/query_range?${search.toString()}`);
  return toProxyResponse(result);
}

export async function fetchPrometheusTargetsAndAlerts(): Promise<PrometheusTargetsResponse> {
  const baseUrl = getPrometheusBaseUrl();
  if (!baseUrl) {
    return {
      status: 'unconfigured',
      url: null,
      activeTargets: [],
      alerts: [],
    };
  }

  const [targetsResult, alertsResult] = await Promise.all([
    fetchPrometheusJson(`${baseUrl}/api/v1/targets`),
    fetchPrometheusJson(`${baseUrl}/api/v1/alerts`),
  ]);

  if (!targetsResult.ok || targetsResult.payload.status !== 'success') {
    const error = !targetsResult.ok
      ? targetsResult.error
      : typeof targetsResult.payload.error === 'string'
        ? targetsResult.payload.error
        : 'Failed to fetch Prometheus targets';

    return {
      status: 'down',
      url: baseUrl,
      activeTargets: [],
      alerts: [],
      error,
    };
  }

  const targetsData = isRecord(targetsResult.payload.data) ? targetsResult.payload.data : {};
  const activeTargets = mapActiveTargets(targetsData.activeTargets);

  let alerts: unknown[] = [];
  if (
    alertsResult.ok &&
    alertsResult.payload.status === 'success' &&
    isRecord(alertsResult.payload.data) &&
    Array.isArray(alertsResult.payload.data.alerts)
  ) {
    alerts = alertsResult.payload.data.alerts;
  }

  return {
    status: 'up',
    url: baseUrl,
    activeTargets,
    alerts,
  };
}

export async function probePrometheusOverview(): Promise<PrometheusProbe> {
  const baseUrl = getPrometheusBaseUrl();
  if (!baseUrl) {
    return {
      status: 'unconfigured',
      url: null,
      activeTargets: 0,
      unhealthyTargets: 0,
      instantMetrics: {
        rps1m: null,
        errorRate1m: null,
        p95LatencyMs1m: null,
      },
    };
  }

  const targetsResult = await fetchPrometheusJson(`${baseUrl}/api/v1/targets`);
  if (!targetsResult.ok || targetsResult.payload.status !== 'success') {
    return {
      status: 'down',
      url: baseUrl,
      activeTargets: 0,
      unhealthyTargets: 0,
      instantMetrics: {
        rps1m: null,
        errorRate1m: null,
        p95LatencyMs1m: null,
      },
    };
  }

  const targetsData = isRecord(targetsResult.payload.data) ? targetsResult.payload.data : {};
  const activeTargets = mapActiveTargets(targetsData.activeTargets);
  const unhealthyTargets = activeTargets.filter((target) => target.health !== 'up').length;

  const [rpsRes, errorRateRes, p95Res] = await Promise.all([
    queryPrometheusInstant({ query: 'sum(rate(platform_http_requests_total[1m]))' }),
    queryPrometheusInstant({
      query:
        '(sum(rate(platform_http_requests_total{status=~"4..|5.."}[1m])) or vector(0)) / sum(rate(platform_http_requests_total[1m]))',
    }),
    queryPrometheusInstant({
      query:
        'histogram_quantile(0.95, sum(rate(platform_http_request_duration_seconds_bucket[1m])) by (le)) * 1000',
    }),
  ]);

  return {
    status: 'up',
    url: baseUrl,
    activeTargets: activeTargets.length,
    unhealthyTargets,
    instantMetrics: {
      rps1m: extractScalarMetric(rpsRes),
      errorRate1m: extractScalarMetric(errorRateRes),
      p95LatencyMs1m: extractScalarMetric(p95Res),
    },
  };
}

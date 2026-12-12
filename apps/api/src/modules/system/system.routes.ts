import { config } from '@api/core/config';
import { AppError } from '@api/core/errors';
import { recordErrorEvent } from '@api/core/metrics';
import {
  ApiErrorSchema,
  PrometheusProxyResponseSchema,
  PrometheusQueryParamsSchema,
  PrometheusRangeQueryParamsSchema,
  PrometheusTargetsResponseSchema,
  SystemDiagnosticsSchema,
  SystemHealthSchema,
  SystemTeapotResponseSchema,
  TeapotQueryParamsSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  brewSystemTeapot,
  getSystemDiagnostics,
  getSystemHealth,
  getSystemMetricsText,
  getSystemPrometheusTargets,
  querySystemPrometheusInstant,
  querySystemPrometheusRange,
} from './system.service';

function assertDiagnosticsAccess(tokenHeader: string | undefined): void {
  const configuredToken = config.DIAGNOSTICS_TOKEN?.trim();
  if (!configuredToken) {
    return;
  }
  if (tokenHeader !== configuredToken) {
    throw new AppError(
      'DIAGNOSTICS_FORBIDDEN',
      'Invalid or missing X-Diagnostics-Token header',
      403,
    );
  }
}

const healthRoute = createRoute({
  method: 'get',
  path: '/health',
  tags: ['System'],
  summary: 'Service readiness and dependency status',
  responses: {
    200: {
      description: 'Current API health and adapter statuses',
      content: {
        'application/json': {
          schema: SystemHealthSchema,
        },
      },
    },
  },
});

const diagnosticsRoute = createRoute({
  method: 'get',
  path: '/diagnostics',
  tags: ['System'],
  summary: 'Runtime telemetry, storage probes, ring-buffers, and Prometheus overview',
  responses: {
    200: {
      description: 'Detailed API runtime diagnostics snapshot',
      content: {
        'application/json': {
          schema: SystemDiagnosticsSchema,
        },
      },
    },
    403: {
      description: 'Diagnostics token is required or invalid',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const metricsRoute = createRoute({
  method: 'get',
  path: '/metrics',
  tags: ['System'],
  summary: 'Prometheus exposition text metrics',
  responses: {
    200: {
      description: 'Prometheus text exposition format metrics',
      content: {
        'text/plain': {
          schema: z.string(),
        },
      },
    },
    403: {
      description: 'Diagnostics token is required or invalid',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const prometheusQueryRoute = createRoute({
  method: 'get',
  path: '/prometheus/query',
  tags: ['System'],
  summary: 'Execute an instant PromQL query against Prometheus',
  request: {
    query: PrometheusQueryParamsSchema,
  },
  responses: {
    200: {
      description: 'Prometheus instant query result or unavailable status',
      content: {
        'application/json': {
          schema: PrometheusProxyResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid query parameters',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Diagnostics token is required or invalid',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const prometheusQueryRangeRoute = createRoute({
  method: 'get',
  path: '/prometheus/query-range',
  tags: ['System'],
  summary: 'Execute a range PromQL query against Prometheus',
  request: {
    query: PrometheusRangeQueryParamsSchema,
  },
  responses: {
    200: {
      description: 'Prometheus range query result or unavailable status',
      content: {
        'application/json': {
          schema: PrometheusProxyResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid query parameters',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Diagnostics token is required or invalid',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const prometheusTargetsRoute = createRoute({
  method: 'get',
  path: '/prometheus/targets',
  tags: ['System'],
  summary: 'Inspect active Prometheus scrape targets and alerts',
  responses: {
    200: {
      description: 'Prometheus targets and alerts snapshot',
      content: {
        'application/json': {
          schema: PrometheusTargetsResponseSchema,
        },
      },
    },
    403: {
      description: 'Diagnostics token is required or invalid',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const teapotRoute = createRoute({
  method: 'get',
  path: '/teapot',
  tags: ['System'],
  summary: 'HTCPCP/1.0 coffee brewer status (RFC 2324)',
  request: {
    query: TeapotQueryParamsSchema,
  },
  responses: {
    200: {
      description: 'Tea brewed successfully — curious reviewer achievement unlocked',
      content: {
        'application/json': {
          schema: SystemTeapotResponseSchema,
        },
      },
    },
    400: {
      description: 'Unsupported drink parameter',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    418: {
      description: "I'm a teapot (RFC 2324) — refuses to brew coffee",
      content: {
        'application/json': {
          schema: SystemTeapotResponseSchema,
        },
      },
    },
  },
});

export const systemRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }

    const details = result.error.issues.map((issue) => {
      const path = issue.path.join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    });

    const message = details.join('; ') || 'Invalid request parameters';
    const requestId = (c.get('requestId') as string | undefined) ?? null;

    recordErrorEvent({
      requestId,
      method: c.req.method,
      route: c.req.path,
      status: 400,
      code: 'VALIDATION_ERROR',
      message,
      details,
      stack: null,
    });

    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message,
          ...(requestId ? { requestId } : {}),
        },
      },
      400,
    );
  },
})
  .openapi(healthRoute, async (c) => {
    const health = await getSystemHealth();
    c.header('X-Built-With', 'Bun, Hono, Drizzle, and questionable amounts of caffeine');
    c.header('X-Easter-Egg', 'GET /api/v1/system/teapot');
    return c.json(health, 200);
  })
  .openapi(diagnosticsRoute, async (c) => {
    assertDiagnosticsAccess(c.req.header('x-diagnostics-token'));
    const diagnostics = await getSystemDiagnostics();
    return c.json(diagnostics, 200);
  })
  .openapi(metricsRoute, (c) => {
    assertDiagnosticsAccess(c.req.header('x-diagnostics-token'));
    return c.text(getSystemMetricsText(), 200, {
      'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
    });
  })
  .openapi(prometheusQueryRoute, async (c) => {
    assertDiagnosticsAccess(c.req.header('x-diagnostics-token'));
    const result = await querySystemPrometheusInstant(c.req.valid('query'));
    return c.json(result, 200);
  })
  .openapi(prometheusQueryRangeRoute, async (c) => {
    assertDiagnosticsAccess(c.req.header('x-diagnostics-token'));
    const result = await querySystemPrometheusRange(c.req.valid('query'));
    return c.json(result, 200);
  })
  .openapi(prometheusTargetsRoute, async (c) => {
    assertDiagnosticsAccess(c.req.header('x-diagnostics-token'));
    const result = await getSystemPrometheusTargets();
    return c.json(result, 200);
  })
  .openapi(teapotRoute, (c) => {
    const { drink } = c.req.valid('query');
    const payload = brewSystemTeapot(drink, c.req.header('user-agent'));
    c.header('X-Greeting', 'Privet s Region 93!');
    if (payload.status === 200) {
      c.header('X-Achievement-Unlocked', 'curious-reviewer');
      return c.json(payload, 200);
    }
    c.header('X-Teapot-Status', 'short-and-stout');
    c.header('X-Next-Clue', '/api/v1/system/teapot?drink=tea');
    return c.json(payload, 418);
  });

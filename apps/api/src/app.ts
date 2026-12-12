import { OpenAPIHono } from '@hono/zod-openapi';
import { Scalar } from '@scalar/hono-api-reference';
import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { config } from './core/config';
import { handleError, handleNotFound } from './core/errors';
import { metricsMiddleware, renderPrometheusMetrics } from './core/metrics';
import { authRoutes } from './modules/auth';
import { businessProfileRoutes } from './modules/business-profile';
import { collaborationRoutes } from './modules/collaboration';
import { contractorRoutes } from './modules/contractor';
import { dealsRoutes } from './modules/deals';
import { diagnosticRoutes } from './modules/diagnostic';
import { expertRoutes } from './modules/expert';
import { matchingRoutes } from './modules/matching';
import { organizationsRoutes } from './modules/organizations';
import { partnerNetworkRoutes } from './modules/partner-network';
import { systemRoutes } from './modules/system';

export function createApp() {
  const base = new OpenAPIHono();

  base.use('*', requestId());
  base.use('*', metricsMiddleware());
  base.use(
    '/api/*',
    cors({
      origin: config.CORS_ORIGIN,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Diagnostics-Token'],
    }),
  );

  base.onError(handleError);
  base.notFound(handleNotFound);

  // Register module vertical slices here (chained for end-to-end Hono RPC type inference)
  const routes = base
    .route('/api/v1/system', systemRoutes)
    .route('/api/v1/auth', authRoutes)
    .route('/api/v1/organizations', organizationsRoutes)
    .route('/api/v1/business-profile', businessProfileRoutes)
    .route('/api/v1/diagnostic', diagnosticRoutes)
    .route('/api/v1/expert', expertRoutes)
    .route('/api/v1/contractor', contractorRoutes)
    .route('/api/v1/matching', matchingRoutes)
    .route('/api/v1/collaboration', collaborationRoutes)
    .route('/api/v1/deals', dealsRoutes)
    .route('/api/v1/partner-network', partnerNetworkRoutes);

  base.get('/api/metrics', (c) => {
    return c.body(renderPrometheusMetrics(), 200, {
      'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
    });
  });

  base.doc('/api/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Platform API',
      version: '0.1.0',
      description: 'Modular Monolith API (Hono + Zod OpenAPI + Drizzle + Redis)',
    },
  });

  base.get(
    '/api/docs',
    Scalar({
      url: '/api/openapi.json',
      pageTitle: 'Platform API Reference',
    }),
  );

  return routes;
}

export const app = createApp();
export type AppType = typeof app;

import { OpenAPIHono } from '@hono/zod-openapi';
import { Scalar } from '@scalar/hono-api-reference';
import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { config } from './core/config';
import { handleError, handleNotFound } from './core/errors';
import { systemRoutes } from './modules/system';

export function createApp() {
  const base = new OpenAPIHono();

  base.use('*', requestId());
  base.use(
    '/api/*',
    cors({
      origin: config.CORS_ORIGIN,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  base.onError(handleError);
  base.notFound(handleNotFound);

  // Register module vertical slices here (chained for end-to-end Hono RPC type inference)
  const routes = base.route('/api/v1/system', systemRoutes);

  base.doc('/api/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Platform API',
      version: '0.1.0',
      description: 'Modular Monolith API (Hono + Zod OpenAPI + Drizzle)',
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

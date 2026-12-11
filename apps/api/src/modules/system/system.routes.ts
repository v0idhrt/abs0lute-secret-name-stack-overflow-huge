import { SystemHealthSchema } from '@app/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { getSystemHealth } from './system.service';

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

export const systemRoutes = new OpenAPIHono().openapi(healthRoute, async (c) => {
  const health = await getSystemHealth();
  return c.json(health, 200);
});

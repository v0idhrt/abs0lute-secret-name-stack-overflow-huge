import { config } from '@api/core/config';
import { AppError } from '@api/core/errors';
import { recordDomainEvent, recordErrorEvent } from '@api/core/metrics';
import { ApiErrorSchema, ListMyOrganizationsResponseSchema } from '@app/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { verify } from 'hono/jwt';
import { listActiveOrganizationsForUser } from './organizations.service';

const JWT_ALGORITHM = 'HS256';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function unauthorized(): AppError {
  return new AppError('UNAUTHORIZED', 'Требуется авторизация', 401);
}

/**
 * Verifies Bearer JWT locally via hono/jwt + config.JWT_SECRET so that the organizations
 * module stays a leaf module without importing @api/modules/auth (zero circular dependencies).
 */
async function resolveAuthenticatedUserId(authHeader: string | undefined): Promise<string> {
  if (!authHeader) {
    throw unauthorized();
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1];
  if (!token) {
    throw unauthorized();
  }

  try {
    const payload = await verify(token, config.JWT_SECRET, JWT_ALGORITHM);
    if (typeof payload.sub !== 'string' || !UUID_RE.test(payload.sub)) {
      throw unauthorized();
    }
    return payload.sub;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw unauthorized();
  }
}

const listMyOrganizationsRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['Organizations'],
  summary: 'List active organizations and memberships for the authenticated user',
  responses: {
    200: {
      description: 'Active organization contexts for the authenticated user',
      content: {
        'application/json': {
          schema: ListMyOrganizationsResponseSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid access token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

export const organizationsRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }

    const details = result.error.issues.map((issue) => {
      const path = issue.path.join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    });

    const message = details.join('; ') || 'Некорректные данные запроса';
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
}).openapi(listMyOrganizationsRoute, async (c) => {
  const userId = await resolveAuthenticatedUserId(c.req.header('authorization'));
  const items = await listActiveOrganizationsForUser(userId);
  recordDomainEvent('organizations', 'list_my_organizations', 'ok');
  return c.json(
    {
      activeOrganizationId: items[0]?.organization.id ?? null,
      items,
    },
    200,
  );
});

import { recordErrorEvent } from '@api/core/metrics';
import {
  ApiErrorSchema,
  BusinessRequestSchema,
  BusinessWorkspaceResponseSchema,
  CompleteCustomerOnboardingRequestSchema,
  CreateBusinessRequestInputSchema,
  EnrichBusinessProfileRequestSchema,
  UpsertAdaptiveContextRequestSchema,
  VerifyBusinessProfileFieldsRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  completeCustomerOnboarding,
  createMyBusinessRequest,
  enrichMyBusinessProfile,
  getMyBusinessWorkspace,
  listMyBusinessRequests,
  upsertMyAdaptiveContext,
  verifyMyBusinessProfileFields,
} from './business-profile.service';

const getMeRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['BusinessProfile'],
  summary: 'Get authenticated customer business workspace',
  responses: {
    200: {
      description: 'Customer business profile, member, systems, requests, and interaction history',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may access business profiles',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const completeOnboardingRoute = createRoute({
  method: 'post',
  path: '/onboarding/complete',
  tags: ['BusinessProfile'],
  summary: 'Complete customer onboarding with protected $0 Agentic Deep-Search',
  request: {
    body: {
      content: {
        'application/json': {
          schema: CompleteCustomerOnboardingRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Created or updated customer business workspace',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation error or unsafe website URL',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may complete business onboarding',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    429: {
      description: 'Per-user Deep-Search hourly quota exceeded',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const enrichProfileRoute = createRoute({
  method: 'post',
  path: '/me/enrich',
  tags: ['BusinessProfile'],
  summary: 'Re-run $0 Agentic Deep-Search on unconfirmed business profile fields',
  request: {
    body: {
      content: {
        'application/json': {
          schema: EnrichBusinessProfileRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated business workspace with refreshed unconfirmed hypotheses',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation error or unsafe website URL',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may enrich business profiles',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    429: {
      description: 'Per-user Deep-Search hourly quota exceeded',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const verifyFieldsRoute = createRoute({
  method: 'patch',
  path: '/me/verify',
  tags: ['BusinessProfile'],
  summary: 'Confirm or correct extracted business profile fields with audit trail',
  request: {
    body: {
      content: {
        'application/json': {
          schema: VerifyBusinessProfileFieldsRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated business workspace with verified fields and interaction history',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid verification payload',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may verify business profiles',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const upsertAdaptiveContextRoute = createRoute({
  method: 'patch',
  path: '/me/adaptive-context',
  tags: ['BusinessProfile'],
  summary: 'Update adaptive business context (scale, representative position, IT systems)',
  request: {
    body: {
      content: {
        'application/json': {
          schema: UpsertAdaptiveContextRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated business workspace with adaptive context',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid adaptive context payload',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may update adaptive context',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const listRequestsRoute = createRoute({
  method: 'get',
  path: '/requests',
  tags: ['BusinessProfile'],
  summary: 'List business requests for the authenticated customer profile',
  responses: {
    200: {
      description: 'Customer business requests ordered newest first',
      content: {
        'application/json': {
          schema: z.object({
            requests: z.array(BusinessRequestSchema),
          }),
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may view business requests',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const createRequestRoute = createRoute({
  method: 'post',
  path: '/requests',
  tags: ['BusinessProfile'],
  summary: 'Create a new business request under the authenticated customer profile',
  request: {
    body: {
      content: {
        'application/json': {
          schema: CreateBusinessRequestInputSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created business request',
      content: {
        'application/json': {
          schema: BusinessRequestSchema,
        },
      },
    },
    400: {
      description: 'Invalid request payload',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may create business requests',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

export const businessProfileRoutes = new OpenAPIHono({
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
})
  .openapi(getMeRoute, async (c) => {
    const workspace = await getMyBusinessWorkspace(c.req.header('authorization'));
    return c.json(workspace, 200);
  })
  .openapi(completeOnboardingRoute, async (c) => {
    const workspace = await completeCustomerOnboarding(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(workspace, 200);
  })
  .openapi(enrichProfileRoute, async (c) => {
    const workspace = await enrichMyBusinessProfile(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(workspace, 200);
  })
  .openapi(verifyFieldsRoute, async (c) => {
    const workspace = await verifyMyBusinessProfileFields(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(workspace, 200);
  })
  .openapi(upsertAdaptiveContextRoute, async (c) => {
    const workspace = await upsertMyAdaptiveContext(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(workspace, 200);
  })
  .openapi(listRequestsRoute, async (c) => {
    const result = await listMyBusinessRequests(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(createRequestRoute, async (c) => {
    const created = await createMyBusinessRequest(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(created, 201);
  });

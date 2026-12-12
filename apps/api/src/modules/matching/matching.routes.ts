import { recordErrorEvent } from '@api/core/metrics';
import {
  ApiErrorSchema,
  ContractorProfileDetailResponseSchema,
  ListCollaborationProposalsResponseSchema,
  ProjectMatchingResponseSchema,
  SendCollaborationProposalsRequestSchema,
  SendCollaborationProposalsResponseSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  getContractorProfile,
  getProjectMatching,
  listCollaborationProposals,
  sendCollaborationProposals,
} from './matching.service';

const SessionIdParamSchema = z.object({
  sessionId: z.string().uuid(),
});

const ContractorParamSchema = z.object({
  contractorId: z.string().min(1),
});

const ContractorProfileQuerySchema = z.object({
  sessionId: z.string().uuid().optional(),
});

const getProjectMatchingRoute = createRoute({
  method: 'get',
  path: '/projects/{sessionId}',
  tags: ['Matching'],
  summary: 'Rank contractors for a completed diagnostic session and its approved ТЗ',
  request: {
    params: SessionIdParamSchema,
  },
  responses: {
    200: {
      description: 'Ranked contractors with relevance arguments and sent proposals',
      content: { 'application/json': { schema: ProjectMatchingResponseSchema } },
    },
    400: {
      description: 'Invalid sessionId',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may access contractor matching',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Diagnostic session or business profile not found',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    409: {
      description: 'Diagnostic session is not completed yet',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const getContractorProfileRoute = createRoute({
  method: 'get',
  path: '/contractors/{contractorId}',
  tags: ['Matching'],
  summary: 'Get contractor profile and, optionally, relevance for a diagnostic session',
  request: {
    params: ContractorParamSchema,
    query: ContractorProfileQuerySchema,
  },
  responses: {
    200: {
      description: 'Contractor profile with generic strengths or session-specific arguments',
      content: { 'application/json': { schema: ContractorProfileDetailResponseSchema } },
    },
    400: {
      description: 'Invalid contractorId or sessionId',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may view contractor profiles',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Contractor or diagnostic session not found',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    409: {
      description: 'Diagnostic session is not completed yet',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const listProposalsRoute = createRoute({
  method: 'get',
  path: '/projects/{sessionId}/proposals',
  tags: ['Matching'],
  summary: 'List collaboration proposals sent for a project session',
  request: {
    params: SessionIdParamSchema,
  },
  responses: {
    200: {
      description: 'Tracked collaboration proposals with statuses',
      content: { 'application/json': { schema: ListCollaborationProposalsResponseSchema } },
    },
    400: {
      description: 'Invalid sessionId',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may view collaboration proposals',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Diagnostic session or business profile not found',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const sendProposalsRoute = createRoute({
  method: 'post',
  path: '/projects/{sessionId}/proposals',
  tags: ['Matching'],
  summary: 'Send collaboration proposals to one or more selected contractors',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: {
        'application/json': { schema: SendCollaborationProposalsRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created or refreshed collaboration proposals',
      content: { 'application/json': { schema: SendCollaborationProposalsResponseSchema } },
    },
    400: {
      description: 'Invalid request payload',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may send collaboration proposals',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Contractor, diagnostic session, or business profile not found',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    409: {
      description: 'Diagnostic session is not completed yet',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

export const matchingRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }

    const requestId = (c.get('requestId') as string | undefined) ?? null;
    const firstIssue = result.error.issues[0];
    const message = firstIssue?.message ?? 'Ошибка валидации входных данных подбора подрядчиков';

    recordErrorEvent({
      requestId,
      method: c.req.method,
      route: c.req.path,
      status: 400,
      code: 'VALIDATION_ERROR',
      message,
      details: result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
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
  .openapi(getProjectMatchingRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await getProjectMatching(c.req.header('authorization'), sessionId);
    return c.json(result, 200);
  })
  .openapi(getContractorProfileRoute, async (c) => {
    const { contractorId } = c.req.valid('param');
    const { sessionId } = c.req.valid('query');
    const result = await getContractorProfile(
      c.req.header('authorization'),
      contractorId,
      sessionId,
    );
    return c.json(result, 200);
  })
  .openapi(listProposalsRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await listCollaborationProposals(c.req.header('authorization'), sessionId);
    return c.json(result, 200);
  })
  .openapi(sendProposalsRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await sendCollaborationProposals(
      c.req.header('authorization'),
      sessionId,
      c.req.valid('json'),
    );
    return c.json(result, 201);
  });

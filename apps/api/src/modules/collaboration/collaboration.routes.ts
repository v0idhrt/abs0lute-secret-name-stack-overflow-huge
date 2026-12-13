import { recordErrorEvent } from '@api/core/metrics';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import {
  ApiErrorSchema,
  CommercialProposalVersionSchema,
  ContractorRespondCollaborationFormatRequestSchema,
  CreateCommercialProposalRequestSchema,
  CustomerReviewCommercialProposalRequestSchema,
  CustomerSelectCollaborationFormatRequestSchema,
  MarkExternalCollaborationMilestoneRequestSchema,
  ProjectCollaborationOverviewResponseSchema,
  ReopenAgreementRequestSchema,
  ResumeProjectSearchRequestSchema,
  SuggestSafeDealInThreadRequestSchema,
  ThreadCollaborationStateResponseSchema,
  WithdrawCommercialProposalRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  createCommercialProposal,
  getProjectCollaboration,
  getThreadCollaboration,
  markExternalCollaborationMilestone,
  reopenUnfundedAgreement,
  respondToCollaborationFormat,
  resumeProjectSearch,
  reviewCommercialProposal,
  selectCollaborationFormat,
  suggestSafeDealInThread,
  withdrawCommercialProposal,
} from './collaboration.service';

const SessionIdParamSchema = z.object({
  sessionId: z.string().uuid(),
});

const ThreadIdParamSchema = z.object({
  threadId: z.string().min(1),
});

const ProposalIdParamSchema = z.object({
  proposalId: z.string().min(1),
});

const jsonError = { 'application/json': { schema: ApiErrorSchema } };

const unauthorizedError = { description: 'Missing or invalid Bearer token', content: jsonError };
const validationError = { description: 'Invalid request payload', content: jsonError };
const forbiddenError = { description: 'Role or participation check failed', content: jsonError };
const notFoundError = { description: 'Thread, proposal or session not found', content: jsonError };
const conflictError = {
  description: 'Operation is not allowed in the current collaboration state',
  content: jsonError,
};

const projectOverviewRoute = createRoute({
  method: 'get',
  path: '/projects/{sessionId}',
  tags: ['Collaboration'],
  summary: 'Unified customer view of all project interactions, proposals and formats',
  request: { params: SessionIdParamSchema },
  responses: {
    200: {
      description: 'Unified collaboration overview for the project customer',
      content: { 'application/json': { schema: ProjectCollaborationOverviewResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const threadStateRoute = createRoute({
  method: 'get',
  path: '/threads/{threadId}',
  tags: ['Collaboration'],
  summary: 'Negotiation state of a single customer-executor thread',
  request: { params: ThreadIdParamSchema },
  responses: {
    200: {
      description: 'Thread collaboration state with versions, format and next action',
      content: { 'application/json': { schema: ThreadCollaborationStateResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const createProposalRoute = createRoute({
  method: 'post',
  path: '/threads/{threadId}/proposals',
  tags: ['Collaboration'],
  summary: 'Send a versioned commercial proposal or bilateral agreement offer',
  request: {
    params: ThreadIdParamSchema,
    body: {
      content: { 'application/json': { schema: CreateCommercialProposalRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created commercial proposal version',
      content: { 'application/json': { schema: CommercialProposalVersionSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const withdrawProposalRoute = createRoute({
  method: 'post',
  path: '/proposals/{proposalId}/withdraw',
  tags: ['Collaboration'],
  summary: 'Executor withdraws their commercial proposal',
  request: {
    params: ProposalIdParamSchema,
    body: {
      content: { 'application/json': { schema: WithdrawCommercialProposalRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Withdrawn commercial proposal version',
      content: { 'application/json': { schema: CommercialProposalVersionSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const reviewProposalRoute = createRoute({
  method: 'post',
  path: '/proposals/{proposalId}/review',
  tags: ['Collaboration'],
  summary: 'Customer accepts, requests changes or rejects a commercial proposal',
  request: {
    params: ProposalIdParamSchema,
    body: {
      content: {
        'application/json': { schema: CustomerReviewCommercialProposalRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated thread collaboration state',
      content: { 'application/json': { schema: ThreadCollaborationStateResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const suggestSafeDealRoute = createRoute({
  method: 'post',
  path: '/threads/{threadId}/suggest-safe-deal',
  tags: ['Collaboration'],
  summary: 'Either side suggests a safe deal during negotiation',
  request: {
    params: ThreadIdParamSchema,
    body: {
      content: { 'application/json': { schema: SuggestSafeDealInThreadRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Thread collaboration state after the suggestion',
      content: { 'application/json': { schema: ThreadCollaborationStateResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const selectFormatRoute = createRoute({
  method: 'post',
  path: '/threads/{threadId}/select-format',
  tags: ['Collaboration'],
  summary: 'Customer selects the collaboration format after accepting the proposal',
  request: {
    params: ThreadIdParamSchema,
    body: {
      content: {
        'application/json': { schema: CustomerSelectCollaborationFormatRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Thread collaboration state awaiting executor confirmation',
      content: { 'application/json': { schema: ThreadCollaborationStateResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const confirmFormatRoute = createRoute({
  method: 'post',
  path: '/threads/{threadId}/confirm-format',
  tags: ['Collaboration'],
  summary: 'Executor confirms, changes, returns to negotiation or declines the format',
  request: {
    params: ThreadIdParamSchema,
    body: {
      content: {
        'application/json': { schema: ContractorRespondCollaborationFormatRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Thread collaboration state after the bilateral format decision',
      content: { 'application/json': { schema: ThreadCollaborationStateResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const externalMilestoneRoute = createRoute({
  method: 'post',
  path: '/threads/{threadId}/external-milestone',
  tags: ['Collaboration'],
  summary: 'Either side marks start or completion of an agreed external collaboration',
  request: {
    params: ThreadIdParamSchema,
    body: {
      content: {
        'application/json': { schema: MarkExternalCollaborationMilestoneRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Thread collaboration state after the external milestone',
      content: { 'application/json': { schema: ThreadCollaborationStateResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const resumeSearchRoute = createRoute({
  method: 'post',
  path: '/projects/{sessionId}/resume-search',
  tags: ['Collaboration'],
  summary: 'Customer cancels an unstarted selection and resumes the project search',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: { 'application/json': { schema: ResumeProjectSearchRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Project collaboration overview after search resumption',
      content: { 'application/json': { schema: ProjectCollaborationOverviewResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

export const collaborationRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }
    const requestId = (c.get('requestId') as string | undefined) ?? null;
    const firstIssue = result.error.issues[0];
    const message = firstIssue?.message ?? 'Ошибка валидации данных сотрудничества';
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
  .openapi(projectOverviewRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { sessionId } = c.req.valid('param');
    const result = await getProjectCollaboration(user, sessionId);
    return c.json(result, 200);
  })
  .openapi(threadStateRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { threadId } = c.req.valid('param');
    const result = await getThreadCollaboration(user, threadId);
    return c.json(result, 200);
  })
  .openapi(createProposalRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { threadId } = c.req.valid('param');
    const result = await createCommercialProposal(user, threadId, c.req.valid('json'));
    return c.json(result, 201);
  })
  .openapi(withdrawProposalRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { proposalId } = c.req.valid('param');
    const result = await withdrawCommercialProposal(user, proposalId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(reviewProposalRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { proposalId } = c.req.valid('param');
    const result = await reviewCommercialProposal(
      user,
      proposalId,
      c.req.valid('json'),
      c.req.header('authorization'),
    );
    return c.json(result, 200);
  })
  .openapi(suggestSafeDealRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { threadId } = c.req.valid('param');
    const result = await suggestSafeDealInThread(user, threadId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(selectFormatRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { threadId } = c.req.valid('param');
    const result = await selectCollaborationFormat(user, threadId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(confirmFormatRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { threadId } = c.req.valid('param');
    const result = await respondToCollaborationFormat(user, threadId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(externalMilestoneRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { threadId } = c.req.valid('param');
    const result = await markExternalCollaborationMilestone(user, threadId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(
    createRoute({
      method: 'post',
      path: '/threads/{threadId}/reopen-agreement',
      tags: ['Collaboration'],
      request: {
        params: ThreadIdParamSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: ReopenAgreementRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'Переговоры по офферу',
          content: { 'application/json': { schema: ThreadCollaborationStateResponseSchema } },
        },
        400: validationError,
        401: unauthorizedError,
        403: forbiddenError,
        404: notFoundError,
        409: conflictError,
      },
    }),
    async (c) => {
      const user = await getCurrentUserFromHeader(c.req.header('authorization'));
      return c.json(
        await reopenUnfundedAgreement(
          user,
          c.req.valid('param').threadId,
          c.req.valid('json').reason,
        ),
        200,
      );
    },
  )
  .openapi(resumeSearchRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { sessionId } = c.req.valid('param');
    const result = await resumeProjectSearch(user, sessionId, c.req.valid('json'));
    return c.json(result, 200);
  });

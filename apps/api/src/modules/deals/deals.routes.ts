import { recordErrorEvent } from '@api/core/metrics';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import {
  ApiErrorSchema,
  ConfirmDealTermsRequestSchema,
  CounterpartyConfirmMetricsRequestSchema,
  CreateProjectDealRequestSchema,
  CuratorReviewDealCheckpointRequestSchema,
  CuratorValidateMetricsRequestSchema,
  CuratorWorkspaceResponseSchema,
  CustomerReviewDeliveryRequestSchema,
  DeliverDealWorkRequestSchema,
  ListCooperationHistoryResponseSchema,
  ListProjectDealsResponseSchema,
  ProjectDealSchema,
  ProposeSafeDealOfferRevisionRequestSchema,
  RequestDeadlineChangeRequestSchema,
  ReserveSafeDealPaymentRequestSchema,
  SubmitEfficiencyMetricsRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  confirmDealTerms,
  confirmEfficiencyMetrics,
  createProjectDeal,
  curatorReviewDealCheckpoint,
  curatorValidateMetrics,
  deliverDealWork,
  getCuratorWorkspace,
  listCooperationHistory,
  listProjectDeals,
  proposeSafeDealOfferRevision,
  requestDealDeadlineChange,
  reserveSafeDealPayment,
  reviewDealDelivery,
  submitEfficiencyMetrics,
} from './deals.service';

const DealIdParamSchema = z.object({
  dealId: z.string().min(1),
});

const ListDealsQuerySchema = z.object({
  sessionId: z.string().uuid().optional(),
});

const jsonError = { 'application/json': { schema: ApiErrorSchema } };

const unauthorizedError = { description: 'Missing or invalid Bearer token', content: jsonError };
const validationError = { description: 'Invalid request payload', content: jsonError };
const forbiddenError = { description: 'Role or ownership check failed', content: jsonError };
const notFoundError = { description: 'Deal or related entity not found', content: jsonError };
const conflictError = {
  description: 'Operation is not allowed in the current deal state',
  content: jsonError,
};

const listDealsRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Deals'],
  summary: 'List deals visible to the current customer, executor or curator',
  request: { query: ListDealsQuerySchema },
  responses: {
    200: {
      description: 'Deals visible to the current user',
      content: { 'application/json': { schema: ListProjectDealsResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const cooperationHistoryRoute = createRoute({
  method: 'get',
  path: '/cooperation-history',
  tags: ['Deals'],
  summary: 'Repeat-collaboration history with familiar contractors for Fast-Track preselection',
  responses: {
    200: {
      description: 'Primary and repeat deals plus aggregated familiar contractors',
      content: { 'application/json': { schema: ListCooperationHistoryResponseSchema } },
    },
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const createDealRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Deals'],
  summary: 'Create an external deal or a curated safe deal',
  request: {
    body: {
      content: { 'application/json': { schema: CreateProjectDealRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created deal with offer v1 and suggested metrics for safe deals',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const confirmTermsRoute = createRoute({
  method: 'post',
  path: '/{dealId}/confirm-terms',
  tags: ['Deals'],
  summary: 'Confirm or cancel deal terms from the current side',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: ConfirmDealTermsRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated deal after side confirmation',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const offerRevisionRoute = createRoute({
  method: 'post',
  path: '/{dealId}/offer-revisions',
  tags: ['Deals'],
  summary: 'Propose a new safe-deal offer version',
  request: {
    params: DealIdParamSchema,
    body: {
      content: {
        'application/json': { schema: ProposeSafeDealOfferRevisionRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Deal with a new offer version and reset counterparty confirmation',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const reservePaymentRoute = createRoute({
  method: 'post',
  path: '/{dealId}/reserve-payment',
  tags: ['Deals'],
  summary: 'Reserve safe-deal payment and start the project',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: ReserveSafeDealPaymentRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal moved to in_progress with deadlines',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const deadlineChangeRoute = createRoute({
  method: 'post',
  path: '/{dealId}/deadline-changes',
  tags: ['Deals'],
  summary: 'Log a deadline extension with fault attribution',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: RequestDeadlineChangeRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal with updated deadline and history record',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const deliverRoute = createRoute({
  method: 'post',
  path: '/{dealId}/deliver',
  tags: ['Deals'],
  summary: 'Executor delivers the work result',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: DeliverDealWorkRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal marked delivered or completed externally',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const reviewDeliveryRoute = createRoute({
  method: 'post',
  path: '/{dealId}/review-delivery',
  tags: ['Deals'],
  summary: 'Customer accepts, returns for rework or opens a dispute',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: CustomerReviewDeliveryRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal after customer review with immediate safe-deal payout on accept',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const submitMetricsRoute = createRoute({
  method: 'post',
  path: '/{dealId}/metrics/submit',
  tags: ['Deals'],
  summary: 'Submit post-launch efficiency measurements and evidence',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: SubmitEfficiencyMetricsRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal with declared metrics and factual financial evaluation',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const confirmMetricsRoute = createRoute({
  method: 'post',
  path: '/{dealId}/metrics/confirm',
  tags: ['Deals'],
  summary: 'Counterparty confirms or disputes declared metrics',
  request: {
    params: DealIdParamSchema,
    body: {
      content: {
        'application/json': { schema: CounterpartyConfirmMetricsRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal with bilateral metric confirmation (still not curator-checked)',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const curatorQueueRoute = createRoute({
  method: 'get',
  path: '/curator/queue',
  tags: ['Deals'],
  summary: 'Curator workspace queue with disputes, metrics and overdue counters',
  responses: {
    200: {
      description: 'Curator queue',
      content: { 'application/json': { schema: CuratorWorkspaceResponseSchema } },
    },
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const curatorCheckpointRoute = createRoute({
  method: 'post',
  path: '/curator/deals/{dealId}/checkpoint',
  tags: ['Deals'],
  summary: 'Curator checkpoint: offer, delay fault, dispute, or not evaluated',
  request: {
    params: DealIdParamSchema,
    body: {
      content: {
        'application/json': { schema: CuratorReviewDealCheckpointRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal after curator checkpoint',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const curatorValidateMetricsRoute = createRoute({
  method: 'post',
  path: '/curator/deals/{dealId}/validate-metrics',
  tags: ['Deals'],
  summary: 'Curator validates metrics and grants the customer commission rebate',
  request: {
    params: DealIdParamSchema,
    body: {
      content: {
        'application/json': { schema: CuratorValidateMetricsRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal after curator metric validation',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

export const dealsRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }
    const requestId = (c.get('requestId') as string | undefined) ?? null;
    const firstIssue = result.error.issues[0];
    const message = firstIssue?.message ?? 'Ошибка валидации данных сделки';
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
  .openapi(listDealsRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const result = await listProjectDeals(user, c.req.valid('query'));
    return c.json(result, 200);
  })
  .openapi(cooperationHistoryRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const result = await listCooperationHistory(user);
    return c.json(result, 200);
  })
  .openapi(createDealRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const result = await createProjectDeal(
      c.req.header('authorization'),
      user,
      c.req.valid('json'),
    );
    return c.json(result, 201);
  })
  .openapi(confirmTermsRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await confirmDealTerms(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(offerRevisionRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await proposeSafeDealOfferRevision(user, dealId, c.req.valid('json'));
    return c.json(result, 201);
  })
  .openapi(reservePaymentRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await reserveSafeDealPayment(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(deadlineChangeRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await requestDealDeadlineChange(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(deliverRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await deliverDealWork(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(reviewDeliveryRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await reviewDealDelivery(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(submitMetricsRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await submitEfficiencyMetrics(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(confirmMetricsRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await confirmEfficiencyMetrics(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(curatorQueueRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const result = await getCuratorWorkspace(user);
    return c.json(result, 200);
  })
  .openapi(curatorCheckpointRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await curatorReviewDealCheckpoint(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(curatorValidateMetricsRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await curatorValidateMetrics(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  });

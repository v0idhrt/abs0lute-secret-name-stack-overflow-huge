import { recordErrorEvent } from '@api/core/metrics';
import {
  ApiErrorSchema,
  CollaborationProposalSchema,
  ContractorCatalogueQuerySchema,
  ContractorProfileDetailResponseSchema,
  CustomerDecideBidRequestSchema,
  CustomerNotificationsSchema,
  CustomerProjectMarketplaceStateSchema,
  CustomerRecommendationsSchema,
  DemoEvaluateMatchingRequestSchema,
  DemoEvaluateMatchingResponseSchema,
  ExecutorProposalInboxItemSchema,
  GrantFullTzAccessRequestSchema,
  LaunchFastTrackCollaborationRequestSchema,
  LaunchFastTrackCollaborationResponseSchema,
  ListCollaborationProposalsResponseSchema,
  ListContractorCatalogueResponseSchema,
  ListExecutorProposalsResponseSchema,
  ListMarketplaceOrdersResponseSchema,
  ListMyBidsResponseSchema,
  ListOrderChatThreadsResponseSchema,
  ListPublicContractorCasesResponseSchema,
  ManualInviteCompatibilityResponseSchema,
  MarketplaceOrderSchema,
  MarketplaceOrdersFilterQuerySchema,
  MatchingRunDetailResponseSchema,
  OrderBidSchema,
  OrderChatThreadSchema,
  ProjectMatchingResponseSchema,
  PublicPortfolioCaseDetailSchema,
  PublishMarketplaceOrderRequestSchema,
  ReadCustomerNotificationsSchema,
  RecommendationQuerySchema,
  ReputationSnapshotSchema,
  RespondCollaborationProposalRequestSchema,
  SendCollaborationProposalsRequestSchema,
  SendCollaborationProposalsResponseSchema,
  SendOrderChatMessageRequestSchema,
  SubmitOrderBidRequestSchema,
  TriggerProjectMatchingRequestSchema,
  UpdateMarketplaceOrderLifecycleRequestSchema,
  UpdateOrderBidEstimateRequestSchema,
  WithdrawCollaborationProposalRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  decideOrderBid,
  downloadOrderThreadAttachment,
  evaluateMatchingPreview,
  getContractorProfile,
  getCustomerProjectMarketplace,
  getCustomerRecommendations,
  getExecutorMarketplaceOrders,
  getLatestProjectMatchingRun,
  getManualInviteCompatibility,
  getMarketplaceOrder,
  getMatchingRunById,
  getMyCustomerNotifications,
  getProjectMatching,
  getPublicCaseDetail,
  getPublicContractorReputation,
  launchFastTrackCollaboration,
  listCollaborationProposals,
  listContractorCatalogue,
  listExecutorProposals,
  listMyOrderBids,
  listOrderThreads,
  listPublicContractorCases,
  markMyCustomerNotificationsRead,
  publishMarketplaceOrder,
  respondToCollaborationProposal,
  sendCollaborationProposals,
  sendOrderThreadAttachment,
  sendOrderThreadMessage,
  setContractorFullTzAccess,
  submitOrderBid,
  triggerProjectMatching,
  updateMarketplaceOrderLifecycle,
  updateOrderBidEstimate,
  withdrawCollaborationProposal,
  withdrawOrderBid,
} from './matching.service';

const SessionIdParamSchema = z.object({
  sessionId: z.string().uuid(),
});

const ContractorParamSchema = z.object({
  contractorId: z.string().min(1),
});

const OrderIdParamSchema = z.object({
  orderId: z.string().min(1),
});

const BidIdParamSchema = z.object({
  bidId: z.string().min(1),
});

const ProposalIdParamSchema = z.object({
  proposalId: z.string().min(1),
});

const ThreadIdParamSchema = z.object({
  threadId: z.string().min(1),
});

const SessionBidParamSchema = z.object({
  sessionId: z.string().uuid(),
  bidId: z.string().min(1),
});

const SessionProposalParamSchema = z.object({
  sessionId: z.string().uuid(),
  proposalId: z.string().min(1),
});

const RunIdParamSchema = z.object({
  runId: z.string().min(1),
});

const CaseIdParamSchema = z.object({
  caseId: z.string().min(1),
});

const SessionContractorParamSchema = z.object({
  sessionId: z.string().uuid(),
  contractorId: z.string().min(1),
});

const ContractorProfileQuerySchema = z.object({
  sessionId: z.string().uuid().optional(),
});

const jsonError = { 'application/json': { schema: ApiErrorSchema } };

const unauthorizedError = {
  description: 'Missing or invalid Bearer token',
  content: jsonError,
};
const validationError = {
  description: 'Invalid request payload',
  content: jsonError,
};
const forbiddenError = {
  description: 'Role or ownership check failed',
  content: jsonError,
};
const notFoundError = {
  description: 'Requested entity not found',
  content: jsonError,
};
const conflictError = {
  description: 'Operation is not allowed in the current state',
  content: jsonError,
};

const evaluatePreviewRoute = createRoute({
  method: 'post',
  path: '/evaluate-preview',
  tags: ['Matching'],
  summary: 'Демо подбора по синтетическому каталогу без авторизации',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: DemoEvaluateMatchingRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Кандидаты, исключения и вклад признаков',
      content: { 'application/json': { schema: DemoEvaluateMatchingResponseSchema } },
    },
    400: validationError,
  },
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
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const triggerProjectMatchingRoute = createRoute({
  method: 'post',
  path: '/projects/{sessionId}/matching',
  tags: ['Matching'],
  summary: 'Run or recalculate the FLOW 06 v2.0 10-stage Intelligent Matching Engine for a project',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: {
        'application/json': { schema: TriggerProjectMatchingRequestSchema },
      },
      required: false,
    },
  },
  responses: {
    201: {
      description:
        'Persisted MatchingRun with categorized candidates and evidence-backed explanations',
      content: { 'application/json': { schema: MatchingRunDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const getLatestProjectMatchingRoute = createRoute({
  method: 'get',
  path: '/projects/{sessionId}/matching/latest',
  tags: ['Matching'],
  summary: 'Get latest MatchingRun with live staleness check (OUTDATED) and live NDA redaction',
  request: {
    params: SessionIdParamSchema,
  },
  responses: {
    200: {
      description: 'Latest MatchingRun and categorized candidate recommendations',
      content: { 'application/json': { schema: MatchingRunDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const getMatchingRunByIdRoute = createRoute({
  method: 'get',
  path: '/runs/{runId}',
  tags: ['Matching'],
  summary: 'Read a specific MatchingRun by id with live NDA filtering',
  request: {
    params: RunIdParamSchema,
  },
  responses: {
    200: {
      description: 'MatchingRun details and candidates',
      content: { 'application/json': { schema: MatchingRunDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const getManualInviteCompatibilityRoute = createRoute({
  method: 'get',
  path: '/projects/{sessionId}/contractors/{contractorId}/compatibility',
  tags: ['Matching'],
  summary: 'Check manual invite compatibility of a contractor against the approved ТЗ',
  request: {
    params: SessionContractorParamSchema,
  },
  responses: {
    200: {
      description: 'Eligibility, warnings and unknown conditions for manual invite',
      content: { 'application/json': { schema: ManualInviteCompatibilityResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const listPublicContractorCasesRoute = createRoute({
  method: 'get',
  path: '/contractors/{contractorId}/cases',
  tags: ['Matching'],
  summary: 'Public NDA-filtered portfolio cases of a verified contractor (guest read-only allowed)',
  request: {
    params: ContractorParamSchema,
  },
  responses: {
    200: {
      description: 'List of publicly disclosed portfolio cases',
      content: { 'application/json': { schema: ListPublicContractorCasesResponseSchema } },
    },
    400: validationError,
    404: notFoundError,
  },
});

const getPublicCaseDetailRoute = createRoute({
  method: 'get',
  path: '/cases/{caseId}',
  tags: ['Matching'],
  summary: 'Public NDA-filtered portfolio case detail with optional project relevance context',
  request: {
    params: CaseIdParamSchema,
    query: ContractorProfileQuerySchema,
  },
  responses: {
    200: {
      description: 'Public portfolio case detail',
      content: { 'application/json': { schema: PublicPortfolioCaseDetailSchema } },
    },
    400: validationError,
    404: notFoundError,
  },
});

const getPublicContractorReputationRoute = createRoute({
  method: 'get',
  path: '/contractors/{contractorId}/reputation',
  tags: ['Matching'],
  summary: 'Public FLOW 06 v2.0 ReputationSnapshot (guest read-only allowed)',
  request: {
    params: ContractorParamSchema,
  },
  responses: {
    200: {
      description: 'Structured professional & transactional reputation snapshot',
      content: { 'application/json': { schema: ReputationSnapshotSchema } },
    },
    400: validationError,
    404: notFoundError,
  },
});

const listContractorCatalogueRoute = createRoute({
  method: 'get',
  path: '/contractors',
  tags: ['Matching'],
  summary: 'Browse and filter the verified contractor catalogue with optional session relevance',
  request: {
    query: ContractorCatalogueQuerySchema,
  },
  responses: {
    200: {
      description: 'Filtered contractors with relevance score and arguments',
      content: { 'application/json': { schema: ListContractorCatalogueResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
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
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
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
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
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
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const launchFastTrackRoute = createRoute({
  method: 'post',
  path: '/projects/{sessionId}/fast-track-launch',
  tags: ['Matching'],
  summary:
    'Launch FLOW 02 collaboration for an approved Fast-Track project without re-running matching',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: {
        'application/json': { schema: LaunchFastTrackCollaborationRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Collaboration proposal and negotiation thread for the preselected contractor',
      content: {
        'application/json': { schema: LaunchFastTrackCollaborationResponseSchema },
      },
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
  path: '/projects/{sessionId}/proposals/{proposalId}/withdraw',
  tags: ['Matching'],
  summary: 'Withdraw a customer collaboration proposal sent to a contractor',
  request: {
    params: SessionProposalParamSchema,
    body: {
      content: {
        'application/json': { schema: WithdrawCollaborationProposalRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Withdrawn collaboration proposal',
      content: { 'application/json': { schema: CollaborationProposalSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const setContractorFullTzAccessRoute = createRoute({
  method: 'post',
  path: '/projects/{sessionId}/tz-access',
  tags: ['Matching'],
  summary: 'Grant or revoke full ТЗ access for a specific contractor',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: { 'application/json': { schema: GrantFullTzAccessRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated customer project marketplace state with TZ access permissions',
      content: { 'application/json': { schema: CustomerProjectMarketplaceStateSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const updateMarketplaceLifecycleRoute = createRoute({
  method: 'post',
  path: '/projects/{sessionId}/marketplace/lifecycle',
  tags: ['Matching'],
  summary: 'Transition marketplace order publication lifecycle (publish, pause, resume, close)',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: {
        'application/json': { schema: UpdateMarketplaceOrderLifecycleRequestSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated marketplace order with new lifecycle status',
      content: { 'application/json': { schema: MarketplaceOrderSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const getCustomerMarketplaceRoute = createRoute({
  method: 'get',
  path: '/projects/{sessionId}/marketplace',
  tags: ['Matching'],
  summary: 'Customer marketplace state: published order, bids and negotiation threads',
  request: { params: SessionIdParamSchema },
  responses: {
    200: {
      description: 'Order board state for the customer project',
      content: { 'application/json': { schema: CustomerProjectMarketplaceStateSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const publishMarketplaceRoute = createRoute({
  method: 'post',
  path: '/projects/{sessionId}/marketplace',
  tags: ['Matching'],
  summary: 'Publish or update the approved ТЗ on the open Order Board',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: { 'application/json': { schema: PublishMarketplaceOrderRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Published marketplace order with disclosure scope applied',
      content: { 'application/json': { schema: MarketplaceOrderSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const decideBidRoute = createRoute({
  method: 'post',
  path: '/projects/{sessionId}/bids/{bidId}/decide',
  tags: ['Matching'],
  summary: 'Customer decision on a contractor bid',
  request: {
    params: SessionBidParamSchema,
    body: {
      content: { 'application/json': { schema: CustomerDecideBidRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated bid status and order state',
      content: { 'application/json': { schema: OrderBidSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const listMarketplaceOrdersRoute = createRoute({
  method: 'get',
  path: '/marketplace/orders',
  tags: ['Matching'],
  summary: 'Open Order Board listings for the current executor with filters',
  request: {
    query: MarketplaceOrdersFilterQuerySchema,
  },
  responses: {
    200: {
      description: 'Filtered open orders and bid submission availability',
      content: { 'application/json': { schema: ListMarketplaceOrdersResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const getMarketplaceOrderRoute = createRoute({
  method: 'get',
  path: '/marketplace/orders/{orderId}',
  tags: ['Matching'],
  summary: 'Get a single marketplace order',
  request: { params: OrderIdParamSchema },
  responses: {
    200: {
      description: 'Marketplace order details',
      content: { 'application/json': { schema: MarketplaceOrderSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const submitBidRoute = createRoute({
  method: 'post',
  path: '/marketplace/orders/{orderId}/bids',
  tags: ['Matching'],
  summary: 'Submit an executor bid (direct estimate or clarify-before-estimate)',
  request: {
    params: OrderIdParamSchema,
    body: {
      content: { 'application/json': { schema: SubmitOrderBidRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created bid and negotiation thread',
      content: { 'application/json': { schema: OrderBidSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const updateBidEstimateRoute = createRoute({
  method: 'patch',
  path: '/bids/{bidId}/estimate',
  tags: ['Matching'],
  summary: 'Update bid cost and timeline after clarification',
  request: {
    params: BidIdParamSchema,
    body: {
      content: { 'application/json': { schema: UpdateOrderBidEstimateRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated bid estimate',
      content: { 'application/json': { schema: OrderBidSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const withdrawBidRoute = createRoute({
  method: 'post',
  path: '/bids/{bidId}/withdraw',
  tags: ['Matching'],
  summary: 'Withdraw an executor bid',
  request: { params: BidIdParamSchema },
  responses: {
    200: {
      description: 'Withdrawn bid',
      content: { 'application/json': { schema: OrderBidSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const listMyBidsRoute = createRoute({
  method: 'get',
  path: '/executor/bids',
  tags: ['Matching'],
  summary: 'List my bids',
  responses: {
    200: {
      description: 'Bids submitted by the current executor',
      content: { 'application/json': { schema: ListMyBidsResponseSchema } },
    },
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const listExecutorProposalsRoute = createRoute({
  method: 'get',
  path: '/executor/proposals',
  tags: ['Matching'],
  summary: 'Incoming personal collaboration proposals for the current executor',
  responses: {
    200: {
      description: 'Executor proposal inbox',
      content: { 'application/json': { schema: ListExecutorProposalsResponseSchema } },
    },
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const respondProposalRoute = createRoute({
  method: 'post',
  path: '/executor/proposals/{proposalId}/respond',
  tags: ['Matching'],
  summary: 'Discuss, counter-offer or decline an incoming collaboration proposal',
  request: {
    params: ProposalIdParamSchema,
    body: {
      content: { 'application/json': { schema: RespondCollaborationProposalRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated proposal inbox item',
      content: { 'application/json': { schema: ExecutorProposalInboxItemSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const listThreadsRoute = createRoute({
  method: 'get',
  path: '/threads',
  tags: ['Matching'],
  summary: 'Order-bound negotiation threads for the current user',
  responses: {
    200: {
      description: 'Threads where the current user is customer, contractor owner or curator',
      content: { 'application/json': { schema: ListOrderChatThreadsResponseSchema } },
    },
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const sendThreadMessageRoute = createRoute({
  method: 'post',
  path: '/threads/{threadId}/messages',
  tags: ['Matching'],
  summary: 'Send a message in an order-bound negotiation thread',
  request: {
    params: ThreadIdParamSchema,
    body: {
      content: { 'application/json': { schema: SendOrderChatMessageRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Updated thread with the new message',
      content: { 'application/json': { schema: OrderChatThreadSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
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
  .openapi(
    createRoute({
      method: 'get',
      path: '/projects/{sessionId}/recommendations',
      tags: ['Matching'],
      request: { params: SessionIdParamSchema, query: RecommendationQuerySchema },
      responses: {
        200: {
          description: 'Рекомендации исполнителей',
          content: { 'application/json': { schema: CustomerRecommendationsSchema } },
        },
      },
    }),
    async (c) =>
      c.json(
        await getCustomerRecommendations(
          c.req.header('authorization'),
          c.req.valid('param').sessionId,
          c.req.valid('query').withHistory ?? true,
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/notifications',
      tags: ['Matching'],
      responses: {
        200: {
          description: 'Уведомления заказчика',
          content: { 'application/json': { schema: CustomerNotificationsSchema } },
        },
      },
    }),
    async (c) => c.json(await getMyCustomerNotifications(c.req.header('authorization')), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/notifications/read',
      tags: ['Matching'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: ReadCustomerNotificationsSchema } },
        },
      },
      responses: {
        200: {
          description: 'Уведомления заказчика',
          content: { 'application/json': { schema: CustomerNotificationsSchema } },
        },
      },
    }),
    async (c) =>
      c.json(
        await markMyCustomerNotificationsRead(
          c.req.header('authorization'),
          c.req.valid('json').ids,
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/threads/{threadId}/attachments',
      tags: ['Matching'],
      request: {
        params: ThreadIdParamSchema,
        body: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: z.object({
                body: z.string().trim().max(4000).optional(),
                file: z.any().openapi({ type: 'string', format: 'binary' }),
              }),
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Сообщение с файлом',
          content: { 'application/json': { schema: OrderChatThreadSchema } },
        },
      },
    }),
    async (c) => {
      const { body, file } = c.req.valid('form');
      return c.json(
        await sendOrderThreadAttachment(
          c.req.header('authorization'),
          c.req.valid('param').threadId,
          body ?? '',
          file,
        ),
        200,
      );
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/threads/{threadId}/attachments/{attachmentId}',
      tags: ['Matching'],
      request: { params: ThreadIdParamSchema.extend({ attachmentId: z.string().uuid() }) },
      responses: {
        200: {
          description: 'Файл переписки',
          content: {
            'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) },
          },
        },
      },
    }),
    async (c) => {
      const { threadId, attachmentId } = c.req.valid('param');
      return downloadOrderThreadAttachment(c.req.header('authorization'), threadId, attachmentId);
    },
  )
  .openapi(evaluatePreviewRoute, async (c) =>
    c.json(await evaluateMatchingPreview(c.req.valid('json')), 200),
  )
  .openapi(getProjectMatchingRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await getProjectMatching(c.req.header('authorization'), sessionId);
    return c.json(result, 200);
  })
  .openapi(triggerProjectMatchingRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const contentType = c.req.header('content-type') ?? '';
    const body = contentType.includes('application/json') ? (c.req.valid('json') ?? {}) : {};
    const result = await triggerProjectMatching(c.req.header('authorization'), sessionId, body);
    return c.json(result, 201);
  })
  .openapi(getLatestProjectMatchingRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await getLatestProjectMatchingRun(c.req.header('authorization'), sessionId);
    return c.json(result, 200);
  })
  .openapi(getMatchingRunByIdRoute, async (c) => {
    const { runId } = c.req.valid('param');
    const result = await getMatchingRunById(c.req.header('authorization'), runId);
    return c.json(result, 200);
  })
  .openapi(getManualInviteCompatibilityRoute, async (c) => {
    const { sessionId, contractorId } = c.req.valid('param');
    const result = await getManualInviteCompatibility(
      c.req.header('authorization'),
      sessionId,
      contractorId,
    );
    return c.json(result, 200);
  })
  .openapi(listPublicContractorCasesRoute, async (c) => {
    const { contractorId } = c.req.valid('param');
    const result = await listPublicContractorCases(c.req.header('authorization'), contractorId);
    return c.json(result, 200);
  })
  .openapi(getPublicCaseDetailRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const { sessionId } = c.req.valid('query');
    const result = await getPublicCaseDetail(c.req.header('authorization'), caseId, sessionId);
    return c.json(result, 200);
  })
  .openapi(getPublicContractorReputationRoute, async (c) => {
    const { contractorId } = c.req.valid('param');
    const result = await getPublicContractorReputation(c.req.header('authorization'), contractorId);
    return c.json(result, 200);
  })
  .openapi(listContractorCatalogueRoute, async (c) => {
    const result = await listContractorCatalogue(
      c.req.header('authorization'),
      c.req.valid('query'),
    );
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
  })
  .openapi(withdrawProposalRoute, async (c) => {
    const { sessionId, proposalId } = c.req.valid('param');
    const result = await withdrawCollaborationProposal(
      c.req.header('authorization'),
      sessionId,
      proposalId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(launchFastTrackRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await launchFastTrackCollaboration(
      c.req.header('authorization'),
      sessionId,
      c.req.valid('json'),
    );
    return c.json(result, 201);
  })
  .openapi(setContractorFullTzAccessRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await setContractorFullTzAccess(
      c.req.header('authorization'),
      sessionId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(updateMarketplaceLifecycleRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await updateMarketplaceOrderLifecycle(
      c.req.header('authorization'),
      sessionId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(getCustomerMarketplaceRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await getCustomerProjectMarketplace(c.req.header('authorization'), sessionId);
    return c.json(result, 200);
  })
  .openapi(publishMarketplaceRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await publishMarketplaceOrder(
      c.req.header('authorization'),
      sessionId,
      c.req.valid('json'),
    );
    return c.json(result, 201);
  })
  .openapi(decideBidRoute, async (c) => {
    const { sessionId, bidId } = c.req.valid('param');
    const result = await decideOrderBid(
      c.req.header('authorization'),
      sessionId,
      bidId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(listMarketplaceOrdersRoute, async (c) => {
    const result = await getExecutorMarketplaceOrders(
      c.req.header('authorization'),
      c.req.valid('query'),
    );
    return c.json(result, 200);
  })
  .openapi(getMarketplaceOrderRoute, async (c) => {
    const { orderId } = c.req.valid('param');
    const result = await getMarketplaceOrder(c.req.header('authorization'), orderId);
    return c.json(result, 200);
  })
  .openapi(submitBidRoute, async (c) => {
    const { orderId } = c.req.valid('param');
    const result = await submitOrderBid(
      c.req.header('authorization'),
      orderId,
      c.req.valid('json'),
    );
    return c.json(result, 201);
  })
  .openapi(updateBidEstimateRoute, async (c) => {
    const { bidId } = c.req.valid('param');
    const result = await updateOrderBidEstimate(
      c.req.header('authorization'),
      bidId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(withdrawBidRoute, async (c) => {
    const { bidId } = c.req.valid('param');
    const result = await withdrawOrderBid(c.req.header('authorization'), bidId);
    return c.json(result, 200);
  })
  .openapi(listMyBidsRoute, async (c) => {
    const result = await listMyOrderBids(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(listExecutorProposalsRoute, async (c) => {
    const result = await listExecutorProposals(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(respondProposalRoute, async (c) => {
    const { proposalId } = c.req.valid('param');
    const result = await respondToCollaborationProposal(
      c.req.header('authorization'),
      proposalId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(listThreadsRoute, async (c) => {
    const result = await listOrderThreads(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(sendThreadMessageRoute, async (c) => {
    const { threadId } = c.req.valid('param');
    const result = await sendOrderThreadMessage(
      c.req.header('authorization'),
      threadId,
      c.req.valid('json'),
    );
    return c.json(result, 201);
  });

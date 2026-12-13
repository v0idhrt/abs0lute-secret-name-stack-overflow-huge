import { recordErrorEvent } from '@api/core/metrics';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import {
  ApiErrorSchema,
  ConfirmDealTermsRequestSchema,
  ConfirmFinancialOperationRequestSchema,
  CounterpartyConfirmMetricsRequestSchema,
  CreateProjectDealRequestSchema,
  CuratorReviewDealCheckpointRequestSchema,
  CuratorUnilateralAcceptanceRequestSchema,
  CuratorValidateMetricsRequestSchema,
  CuratorWorkspaceResponseSchema,
  CustomerDealAssessmentSchema,
  CustomerReviewDeliveryRequestSchema,
  DealMaterialSchema,
  DeliverDealWorkRequestSchema,
  DeliverStageRequestSchema,
  FundDealStageRequestSchema,
  ListCooperationHistoryResponseSchema,
  ListProjectDealsResponseSchema,
  OpenDealDisputeRequestSchema,
  ProjectDealSchema,
  ProposeDealTerminationRequestSchema,
  ProposeSafeDealOfferRevisionRequestSchema,
  ProposeTermsChangeRequestSchema,
  RequestDeadlineChangeRequestSchema,
  ReserveSafeDealPaymentRequestSchema,
  RespondDealTerminationRequestSchema,
  RespondTermsChangeRequestSchema,
  ReviewStageDeliveryRequestSchema,
  SubmitEfficiencyMetricsRequestSchema,
  UpdateCasePublicityRequestSchema,
  UpdateDealDisputeRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  confirmFinancialOperation,
  curatorUnilateralAcceptance,
  deliverDealStage,
  fundDealStage,
  openDealDispute,
  proposeDealTermination,
  proposeDealTermsChange,
  respondDealTermination,
  respondDealTermsChange,
  reviewDealStageDelivery,
  updateDealCasePublicity,
  updateDealDispute,
} from './deals.flow04';
import {
  addProjectDealMaterial,
  assessMyProjectDeal,
  confirmDealTerms,
  confirmEfficiencyMetrics,
  createProjectDeal,
  curatorReviewDealCheckpoint,
  curatorValidateMetrics,
  deliverDealWork,
  downloadProjectDealMaterial,
  getCuratorWorkspace,
  getMyProjectDeal,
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

const DealStageParamSchema = z.object({
  dealId: z.string().min(1),
  stageId: z.string().min(1),
});

const DealTermsChangeParamSchema = z.object({
  dealId: z.string().min(1),
  changeId: z.string().min(1),
});

const DealDisputeParamSchema = z.object({
  dealId: z.string().min(1),
  disputeId: z.string().min(1),
});

const DealTerminationParamSchema = z.object({
  dealId: z.string().min(1),
  terminationId: z.string().min(1),
});

const DealFinancialOpParamSchema = z.object({
  dealId: z.string().min(1),
  operationId: z.string().min(1),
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

const deliverStageRoute = createRoute({
  method: 'post',
  path: '/{dealId}/stages/{stageId}/deliver',
  tags: ['Deals'],
  summary:
    'FLOW 04: Executor hands over a stage for acceptance with criteria checklist and artifacts',
  request: {
    params: DealStageParamSchema,
    body: {
      content: { 'application/json': { schema: DeliverStageRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal with stage moved to under_acceptance and versioned submission',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const reviewStageRoute = createRoute({
  method: 'post',
  path: '/{dealId}/stages/{stageId}/review',
  tags: ['Deals'],
  summary:
    'FLOW 04: Customer accepts stage, returns for rework (auto-escalates at 2nd iteration), requests curator help, or opens dispute',
  request: {
    params: DealStageParamSchema,
    body: {
      content: { 'application/json': { schema: ReviewStageDeliveryRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated deal after stage review',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const fundStageRoute = createRoute({
  method: 'post',
  path: '/{dealId}/stages/{stageId}/fund',
  tags: ['Deals'],
  summary:
    'FLOW 04: Customer reserves payment for a stage and starts its schedule when prior stages are accepted',
  request: {
    params: DealStageParamSchema,
    body: {
      content: { 'application/json': { schema: FundDealStageRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal with funded stage',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const proposeTermsChangeRoute = createRoute({
  method: 'post',
  path: '/{dealId}/terms-changes',
  tags: ['Deals'],
  summary:
    'FLOW 04: Propose a unified terms change (previous terms stay active until fully agreed)',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: ProposeTermsChangeRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Deal with pending terms change request',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const respondTermsChangeRoute = createRoute({
  method: 'post',
  path: '/{dealId}/terms-changes/{changeId}/respond',
  tags: ['Deals'],
  summary: 'FLOW 04: Curator or party confirms/rejects terms change or confirms additional reserve',
  request: {
    params: DealTermsChangeParamSchema,
    body: {
      content: { 'application/json': { schema: RespondTermsChangeRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal after terms change response',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const openDisputeRoute = createRoute({
  method: 'post',
  path: '/{dealId}/disputes',
  tags: ['Deals'],
  summary:
    'FLOW 04: Either side opens a dispute; pauses disputed payout while preserving prior accepted stages',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: OpenDealDisputeRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Deal with open dispute',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const updateDisputeRoute = createRoute({
  method: 'post',
  path: '/{dealId}/disputes/{disputeId}/action',
  tags: ['Deals'],
  summary:
    'FLOW 04: Curator reviews, involves expert, proposes agreement, resolves by regulation, or party confirms agreement',
  request: {
    params: DealDisputeParamSchema,
    body: {
      content: { 'application/json': { schema: UpdateDealDisputeRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal after dispute lifecycle action',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const proposeTerminationRoute = createRoute({
  method: 'post',
  path: '/{dealId}/terminations',
  tags: ['Deals'],
  summary:
    'FLOW 04: Propose deal termination by mutual consent or via dispute with financial split',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: ProposeDealTerminationRequestSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Deal with termination request',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const respondTerminationRoute = createRoute({
  method: 'post',
  path: '/{dealId}/terminations/{terminationId}/respond',
  tags: ['Deals'],
  summary:
    'FLOW 04: Counterparty confirms/rejects termination or curator finalizes settlement and IP transfer terms',
  request: {
    params: DealTerminationParamSchema,
    body: {
      content: { 'application/json': { schema: RespondDealTerminationRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal after termination response',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const confirmFinancialOpRoute = createRoute({
  method: 'post',
  path: '/{dealId}/financial-operations/{operationId}/confirm',
  tags: ['Deals'],
  summary:
    'FLOW 04: Confirm or fail a financial operation by payment partner (demo) and finalize deal closure when settled',
  request: {
    params: DealFinancialOpParamSchema,
    body: {
      content: { 'application/json': { schema: ConfirmFinancialOperationRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal after payment partner confirmation',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const unilateralAcceptanceRoute = createRoute({
  method: 'post',
  path: '/curator/deals/{dealId}/stages/{stageId}/unilateral-acceptance',
  tags: ['Deals'],
  summary:
    'FLOW 04: Curator regulated unilateral acceptance after customer acceptance timeout (MVP demo)',
  request: {
    params: DealStageParamSchema,
    body: {
      content: { 'application/json': { schema: CuratorUnilateralAcceptanceRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal after regulated unilateral acceptance',
      content: { 'application/json': { schema: ProjectDealSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const updateCasePublicityRoute = createRoute({
  method: 'post',
  path: '/{dealId}/case-publicity',
  tags: ['Deals'],
  summary:
    'FLOW 04: Customer sets publicity control for the auto-created commercial portfolio case draft',
  request: {
    params: DealIdParamSchema,
    body: {
      content: { 'application/json': { schema: UpdateCasePublicityRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Deal with updated case publicity control',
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
  .openapi(cooperationHistoryRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const result = await listCooperationHistory(user);
    return c.json(result, 200);
  })
  .openapi(
    createRoute({
      method: 'get',
      path: '/{dealId}',
      tags: ['Deals'],
      request: { params: DealIdParamSchema },
      responses: {
        200: {
          description: 'Сделка',
          content: { 'application/json': { schema: ProjectDealSchema } },
        },
        401: unauthorizedError,
        403: forbiddenError,
        404: notFoundError,
      },
    }),
    async (c) =>
      c.json(
        await getMyProjectDeal(
          await getCurrentUserFromHeader(c.req.header('authorization')),
          c.req.valid('param').dealId,
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/{dealId}/assessment',
      tags: ['Deals'],
      request: {
        params: DealIdParamSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: CustomerDealAssessmentSchema } },
        },
      },
      responses: {
        200: {
          description: 'Сделка с оценкой',
          content: { 'application/json': { schema: ProjectDealSchema } },
        },
        401: unauthorizedError,
        403: forbiddenError,
        404: notFoundError,
        409: conflictError,
      },
    }),
    async (c) =>
      c.json(
        await assessMyProjectDeal(
          await getCurrentUserFromHeader(c.req.header('authorization')),
          c.req.valid('param').dealId,
          c.req.valid('json'),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/{dealId}/materials',
      tags: ['Deals'],
      request: {
        params: DealIdParamSchema,
        body: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: z.object({
                purpose: DealMaterialSchema.shape.purpose,
                note: z.string().trim().max(3000).optional(),
                file: z.any().openapi({ type: 'string', format: 'binary' }).optional(),
              }),
            },
          },
        },
      },
      responses: {
        201: {
          description: 'Материал сделки',
          content: { 'application/json': { schema: DealMaterialSchema } },
        },
        400: validationError,
        401: unauthorizedError,
        403: forbiddenError,
        404: notFoundError,
      },
    }),
    async (c) => {
      const { purpose, note, file } = c.req.valid('form');
      const user = await getCurrentUserFromHeader(c.req.header('authorization'));
      return c.json(
        await addProjectDealMaterial(user, c.req.valid('param').dealId, purpose, note ?? '', file),
        201,
      );
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/{dealId}/materials/{materialId}',
      tags: ['Deals'],
      request: { params: DealIdParamSchema.extend({ materialId: z.string().uuid() }) },
      responses: {
        200: {
          description: 'Файл сделки',
          content: {
            'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) },
          },
        },
        401: unauthorizedError,
        403: forbiddenError,
        404: notFoundError,
      },
    }),
    async (c) => {
      const { dealId, materialId } = c.req.valid('param');
      const user = await getCurrentUserFromHeader(c.req.header('authorization'));
      return downloadProjectDealMaterial(user, dealId, materialId);
    },
  )
  .openapi(listDealsRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const result = await listProjectDeals(user, c.req.valid('query'));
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
  })
  .openapi(deliverStageRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId, stageId } = c.req.valid('param');
    const result = await deliverDealStage(user, dealId, stageId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(reviewStageRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId, stageId } = c.req.valid('param');
    const result = await reviewDealStageDelivery(user, dealId, stageId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(fundStageRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId, stageId } = c.req.valid('param');
    const result = await fundDealStage(user, dealId, stageId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(proposeTermsChangeRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await proposeDealTermsChange(user, dealId, c.req.valid('json'));
    return c.json(result, 201);
  })
  .openapi(respondTermsChangeRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId, changeId } = c.req.valid('param');
    const result = await respondDealTermsChange(user, dealId, changeId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(openDisputeRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await openDealDispute(user, dealId, c.req.valid('json'));
    return c.json(result, 201);
  })
  .openapi(updateDisputeRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId, disputeId } = c.req.valid('param');
    const result = await updateDealDispute(user, dealId, disputeId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(proposeTerminationRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await proposeDealTermination(user, dealId, c.req.valid('json'));
    return c.json(result, 201);
  })
  .openapi(respondTerminationRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId, terminationId } = c.req.valid('param');
    const result = await respondDealTermination(user, dealId, terminationId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(confirmFinancialOpRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId, operationId } = c.req.valid('param');
    const result = await confirmFinancialOperation(user, dealId, operationId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(unilateralAcceptanceRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId, stageId } = c.req.valid('param');
    const result = await curatorUnilateralAcceptance(user, dealId, stageId, c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(updateCasePublicityRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    const { dealId } = c.req.valid('param');
    const result = await updateDealCasePublicity(user, dealId, c.req.valid('json'));
    return c.json(result, 200);
  });

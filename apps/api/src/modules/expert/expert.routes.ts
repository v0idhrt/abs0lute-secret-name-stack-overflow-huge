import { recordErrorEvent } from '@api/core/metrics';
import {
  AddExpertRequestMaterialsInputSchema,
  AnswerExpertQuestionInputSchema,
  ApiErrorSchema,
  AssignExpertRequestInputSchema,
  CancelExpertRequestInputSchema,
  CreateExpertQuestionsInputSchema,
  CreateOrOpenExpertRequestResponseSchema,
  CreateOrUpdateExpertRequestInputSchema,
  CustomerConclusionDecisionInputSchema,
  CustomerConclusionDecisionResponseSchema,
  ExpertMessagesFeedResponseSchema,
  ExpertProfileSchema,
  ExpertRequestMessageSchema,
  ExpertRequestSchema,
  ExpertWorkCardResponseSchema,
  ListExpertQueueQuerySchema,
  ListExpertQueueResponseSchema,
  ListProjectExpertRequestsResponseSchema,
  ManageExpertAdmissionRequestSchema,
  MarkExpertUnavailableInputSchema,
  PublishExpertConclusionInputSchema,
  ReturnExpertRequestToQueueInputSchema,
  SaveExpertWorkDraftInputSchema,
  SendExpertMessageInputSchema,
  UpdateContractorConclusionSharingInputSchema,
  UpdateMyExpertProfileRequestSchema,
  WithdrawExpertConclusionInputSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  addExpertRequestMaterials,
  answerExpertQuestion,
  assignExpertToRequest,
  cancelExpertRequest,
  createExpertQuestions,
  createOrUpdateProjectExpertRequest,
  decideOnExpertConclusion,
  getExpertRequestById,
  getExpertWorkCard,
  getMyExpertProfile,
  listAllExpertProfiles,
  listExpertQueue,
  listMyExpertMessagesFeed,
  listProjectExpertRequests,
  manageExpertAdmission,
  markExpertServiceUnavailable,
  publishExpertConclusion,
  returnExpertRequestToQueue,
  saveExpertWorkDraft,
  sendExpertRequestMessage,
  updateContractorConclusionSharing,
  updateMyExpertProfile,
  withdrawExpertConclusion,
} from './expert.service';

const SessionIdParamSchema = z.object({ sessionId: z.string().uuid() });
const RequestIdParamSchema = z.object({ requestId: z.string().uuid() });
const QuestionParamsSchema = z.object({
  requestId: z.string().uuid(),
  questionId: z.string().uuid(),
});
const ConclusionParamsSchema = z.object({
  requestId: z.string().uuid(),
  conclusionId: z.string().uuid(),
});
const ExpertUserIdParamSchema = z.object({ expertUserId: z.string().uuid() });

const jsonError = { 'application/json': { schema: ApiErrorSchema } };
const unauthorizedError = { description: 'Missing or invalid Bearer token', content: jsonError };
const validationError = { description: 'Invalid request payload', content: jsonError };
const forbiddenError = { description: 'Role or participation check failed', content: jsonError };
const notFoundError = { description: 'Request, expert or project not found', content: jsonError };
const conflictError = {
  description: 'Operation is not allowed in the current expert request state',
  content: jsonError,
};

const listProjectRequestsRoute = createRoute({
  method: 'get',
  path: '/projects/{sessionId}/requests',
  tags: ['Expert support'],
  summary: 'Customer expert-support history and prefill suggestion for a project',
  request: { params: SessionIdParamSchema },
  responses: {
    200: {
      description: 'Active request, history and prefill suggestion',
      content: { 'application/json': { schema: ListProjectExpertRequestsResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const createRequestRoute = createRoute({
  method: 'post',
  path: '/requests',
  tags: ['Expert support'],
  summary: 'Create, update a draft or reopen the active expert-support request',
  request: {
    body: {
      content: { 'application/json': { schema: CreateOrUpdateExpertRequestInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Created/updated request or the reused active request',
      content: { 'application/json': { schema: CreateOrOpenExpertRequestResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const getRequestRoute = createRoute({
  method: 'get',
  path: '/requests/{requestId}',
  tags: ['Expert support'],
  summary: 'Expert request details available to the customer, assigned expert and staff',
  request: { params: RequestIdParamSchema },
  responses: {
    200: {
      description: 'Expert request with questions, conclusion versions and messages',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const addMaterialsRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/materials',
  tags: ['Expert support'],
  summary: 'Customer attaches additional materials to the active request',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: AddExpertRequestMaterialsInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert request',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const answerQuestionRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/questions/{questionId}/answer',
  tags: ['Expert support'],
  summary: 'Customer answers an expert question in any diagnostic answer format',
  request: {
    params: QuestionParamsSchema,
    body: {
      content: { 'application/json': { schema: AnswerExpertQuestionInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert request',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const cancelRequestRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/cancel',
  tags: ['Expert support'],
  summary: 'Customer cancels the request before the conclusion is published',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: CancelExpertRequestInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Cancelled expert request with refunded deposit',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const contractorSharingRoute = createRoute({
  method: 'patch',
  path: '/requests/{requestId}/contractor-sharing',
  tags: ['Expert support'],
  summary: 'Customer toggles sharing the conclusion with contractors',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: {
        'application/json': { schema: UpdateContractorConclusionSharingInputSchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert request',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const conclusionDecisionRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/conclusion-decision',
  tags: ['Expert support'],
  summary: 'Customer accepts, rejects, requests a revision or completes the support',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: CustomerConclusionDecisionInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated request and cascade recalculation summary',
      content: { 'application/json': { schema: CustomerConclusionDecisionResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const sendMessageRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/messages',
  tags: ['Expert support'],
  summary: 'Send a message inside the expert request thread',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: SendExpertMessageInputSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created request message',
      content: { 'application/json': { schema: ExpertRequestMessageSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const queueRoute = createRoute({
  method: 'get',
  path: '/queue',
  tags: ['Expert support'],
  summary: 'Expert or Association queue with filters',
  request: { query: ListExpertQueueQuerySchema },
  responses: {
    200: {
      description: 'Filtered queue and expert profiles',
      content: { 'application/json': { schema: ListExpertQueueResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const assignRequestRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/assign',
  tags: ['Expert support'],
  summary: 'Association assigns or reassigns an expert and revokes previous access',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: AssignExpertRequestInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert request',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const markUnavailableRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/unavailable',
  tags: ['Expert support'],
  summary: 'Association records that no expert is currently available',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: MarkExpertUnavailableInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert request',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const workCardRoute = createRoute({
  method: 'get',
  path: '/requests/{requestId}/work-card',
  tags: ['Expert support'],
  summary: 'Expert work card with materials strictly gated by the checklist',
  request: { params: RequestIdParamSchema },
  responses: {
    200: {
      description: 'Work card with permitted materials and AI summary',
      content: { 'application/json': { schema: ExpertWorkCardResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const saveWorkDraftRoute = createRoute({
  method: 'put',
  path: '/requests/{requestId}/work-draft',
  tags: ['Expert support'],
  summary: 'Assigned expert saves conflict confirmation and section review drafts',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: SaveExpertWorkDraftInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated work card',
      content: { 'application/json': { schema: ExpertWorkCardResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const createQuestionsRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/questions',
  tags: ['Expert support'],
  summary: 'Assigned expert asks clarifying questions to the customer',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: CreateExpertQuestionsInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert request with new open questions',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const returnToQueueRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/return-to-queue',
  tags: ['Expert support'],
  summary: 'Assigned expert declines the request or reports a conflict of interest',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: ReturnExpertRequestToQueueInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Request returned to the Association queue',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const publishConclusionRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/conclusions',
  tags: ['Expert support'],
  summary: 'Assigned expert publishes a new versioned conclusion',
  request: {
    params: RequestIdParamSchema,
    body: {
      content: { 'application/json': { schema: PublishExpertConclusionInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert request with the new conclusion version',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const withdrawConclusionRoute = createRoute({
  method: 'post',
  path: '/requests/{requestId}/conclusions/{conclusionId}/withdraw',
  tags: ['Expert support'],
  summary: 'Assigned expert withdraws a published conclusion before it is applied',
  request: {
    params: ConclusionParamsSchema,
    body: {
      content: { 'application/json': { schema: WithdrawExpertConclusionInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert request',
      content: { 'application/json': { schema: ExpertRequestSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const messagesFeedRoute = createRoute({
  method: 'get',
  path: '/messages',
  tags: ['Expert support'],
  summary: 'Message threads of the current expert',
  responses: {
    200: {
      description: 'Expert message feed',
      content: { 'application/json': { schema: ExpertMessagesFeedResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const myProfileRoute = createRoute({
  method: 'get',
  path: '/me/profile',
  tags: ['Expert support'],
  summary: 'Current expert profile (07.06)',
  responses: {
    200: {
      description: 'Expert profile with dynamically calculated active requests count',
      content: { 'application/json': { schema: ExpertProfileSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const updateMyProfileRoute = createRoute({
  method: 'put',
  path: '/me/profile',
  tags: ['Expert support'],
  summary: 'Current expert updates their profile (07.06)',
  request: {
    body: {
      content: { 'application/json': { schema: UpdateMyExpertProfileRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert profile',
      content: { 'application/json': { schema: ExpertProfileSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const profilesRoute = createRoute({
  method: 'get',
  path: '/profiles',
  tags: ['Expert support'],
  summary: 'Association lists all expert profiles for admission management (07.06)',
  responses: {
    200: {
      description: 'All expert profiles',
      content: { 'application/json': { schema: z.array(ExpertProfileSchema) } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const admissionRoute = createRoute({
  method: 'patch',
  path: '/profiles/{expertUserId}/admission',
  tags: ['Expert support'],
  summary: 'Association manages expert admission status (07.06)',
  request: {
    params: ExpertUserIdParamSchema,
    body: {
      content: { 'application/json': { schema: ManageExpertAdmissionRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated expert profile',
      content: { 'application/json': { schema: ExpertProfileSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

export const expertRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }
    const requestId = (c.get('requestId') as string | undefined) ?? null;
    const firstIssue = result.error.issues[0];
    const message = firstIssue?.message ?? 'Ошибка валидации экспертной заявки';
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
  .openapi(listProjectRequestsRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await listProjectExpertRequests(c.req.header('authorization'), sessionId);
    return c.json(result, 200);
  })
  .openapi(createRequestRoute, async (c) => {
    const result = await createOrUpdateProjectExpertRequest(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(getRequestRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await getExpertRequestById(c.req.header('authorization'), requestId);
    return c.json(result, 200);
  })
  .openapi(addMaterialsRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await addExpertRequestMaterials(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(answerQuestionRoute, async (c) => {
    const { requestId, questionId } = c.req.valid('param');
    const result = await answerExpertQuestion(
      c.req.header('authorization'),
      requestId,
      questionId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(cancelRequestRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await cancelExpertRequest(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(contractorSharingRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await updateContractorConclusionSharing(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(conclusionDecisionRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await decideOnExpertConclusion(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(sendMessageRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await sendExpertRequestMessage(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 201);
  })
  .openapi(queueRoute, async (c) => {
    const result = await listExpertQueue(c.req.header('authorization'), c.req.valid('query'));
    return c.json(result, 200);
  })
  .openapi(assignRequestRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await assignExpertToRequest(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(markUnavailableRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await markExpertServiceUnavailable(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(workCardRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await getExpertWorkCard(c.req.header('authorization'), requestId);
    return c.json(result, 200);
  })
  .openapi(saveWorkDraftRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await saveExpertWorkDraft(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(createQuestionsRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await createExpertQuestions(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(returnToQueueRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await returnExpertRequestToQueue(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(publishConclusionRoute, async (c) => {
    const { requestId } = c.req.valid('param');
    const result = await publishExpertConclusion(
      c.req.header('authorization'),
      requestId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(withdrawConclusionRoute, async (c) => {
    const { requestId, conclusionId } = c.req.valid('param');
    const result = await withdrawExpertConclusion(
      c.req.header('authorization'),
      requestId,
      conclusionId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(messagesFeedRoute, async (c) => {
    const result = await listMyExpertMessagesFeed(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(myProfileRoute, async (c) => {
    const result = await getMyExpertProfile(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(updateMyProfileRoute, async (c) => {
    const result = await updateMyExpertProfile(c.req.header('authorization'), c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(profilesRoute, async (c) => {
    const result = await listAllExpertProfiles(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(admissionRoute, async (c) => {
    const { expertUserId } = c.req.valid('param');
    const result = await manageExpertAdmission(
      c.req.header('authorization'),
      expertUserId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  });

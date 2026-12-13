import { recordErrorEvent } from '@api/core/metrics';
import {
  ApiErrorSchema,
  ApproveTechnicalSpecRequestSchema,
  ConfirmDiagnosticProblemRequestSchema,
  CreateFastTrackProjectRequestSchema,
  CreateFastTrackProjectResponseSchema,
  CustomerDiagnosticBriefSchema,
  DiagnosticSessionSchema,
  FocusMixedPainRequestSchema,
  ListDiagnosticSessionsResponseSchema,
  RefineCustomerDiagnosisResponseSchema,
  RefineCustomerDiagnosisSchema,
  RequestExpertReviewInputSchema,
  ResolveExpertReviewInputSchema,
  StartDiagnosticSessionRequestSchema,
  SubmitDiagnosticAnswerRequestSchema,
  SubmitFastTrackClarificationRequestSchema,
  UpdateCustomerDiagnosticReviewSchema,
  UpdateDiagnosticConfirmationDraftRequestSchema,
  UpdateDiagnosticCustomerNoteRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  approveMyTechnicalSpec,
  confirmMyDiagnosticProblem,
  createMyFastTrackProject,
  focusMyDiagnosticPain,
  generateMyCustomerTz,
  getMyDiagnosticSession,
  listMyDiagnosticSessions,
  refineMyCustomerDiagnosis,
  reopenMyDiagnosticConfirmation,
  requestMyExpertReview,
  resolveMyExpertReview,
  startMyDiagnosticSession,
  submitMyCustomerBrief,
  submitMyDiagnosticAnswer,
  submitMyFastTrackClarification,
  updateMyCustomerDiagnosticReview,
  updateMyDiagnosticConfirmationDraft,
  updateMyDiagnosticNote,
} from './diagnostic.service';

const SessionIdParamSchema = z.object({
  sessionId: z.string().uuid(),
});

const ListSessionsQuerySchema = z.object({
  businessRequestId: z.string().uuid().optional(),
});

const listSessionsRoute = createRoute({
  method: 'get',
  path: '/sessions',
  tags: ['Diagnostic'],
  summary: 'List diagnostic sessions for the authenticated customer business profile',
  request: {
    query: ListSessionsQuerySchema,
  },
  responses: {
    200: {
      description: 'Diagnostic sessions ordered by most recently updated',
      content: {
        'application/json': {
          schema: ListDiagnosticSessionsResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid query parameter',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may access diagnostic sessions',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const startSessionRoute = createRoute({
  method: 'post',
  path: '/sessions',
  tags: ['Diagnostic'],
  summary: 'Start a new adaptive diagnostic session hydrated with BusinessProfile & S3 documents',
  request: {
    body: {
      content: {
        'application/json': {
          schema: StartDiagnosticSessionRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created diagnostic session with initial classification and first question',
      content: {
        'application/json': {
          schema: DiagnosticSessionSchema,
        },
      },
    },
    400: {
      description: 'Validation error or unsafe website URL',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may start diagnostic sessions',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Business profile, request, or attached document not found',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const getSessionRoute = createRoute({
  method: 'get',
  path: '/sessions/{sessionId}',
  tags: ['Diagnostic'],
  summary: 'Get a single diagnostic session by ID',
  request: {
    params: SessionIdParamSchema,
  },
  responses: {
    200: {
      description:
        'Full diagnostic session state, turns, hypotheses, proposal, and result (only after confirmation)',
      content: {
        'application/json': {
          schema: DiagnosticSessionSchema,
        },
      },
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
      description: 'Only customer accounts may view diagnostic sessions',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Diagnostic session not found',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const submitAnswerRoute = createRoute({
  method: 'post',
  path: '/sessions/{sessionId}/answers',
  tags: ['Diagnostic'],
  summary: 'Submit an answer to the active diagnostic question and advance the State Machine',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: SubmitDiagnosticAnswerRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated diagnostic session with next question or problem confirmation proposal',
      content: {
        'application/json': {
          schema: DiagnosticSessionSchema,
        },
      },
    },
    400: {
      description: 'Invalid answer payload or question mismatch',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may submit diagnostic answers',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Diagnostic session or document not found',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    409: {
      description: 'Session is not currently accepting answers',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const confirmProblemRoute = createRoute({
  method: 'post',
  path: '/sessions/{sessionId}/confirm',
  tags: ['Diagnostic'],
  summary: 'Confirm the formulated problem to unlock recommendations, or submit a correction',
  request: {
    params: SessionIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: ConfirmDiagnosticProblemRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description:
        'Confirmed session with taskCard + aiAssessment, or updated proposal / extra question after correction',
      content: {
        'application/json': {
          schema: DiagnosticSessionSchema,
        },
      },
    },
    400: {
      description: 'Invalid session request payload',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may change diagnostic sessions',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    404: {
      description: 'Diagnostic session not found',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    409: {
      description: 'Session is not in awaiting_confirmation state',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const sessionResponses = {
  200: {
    description: 'Updated diagnostic session',
    content: { 'application/json': { schema: DiagnosticSessionSchema } },
  },
  400: confirmProblemRoute.responses[400],
  401: confirmProblemRoute.responses[401],
  403: confirmProblemRoute.responses[403],
  404: confirmProblemRoute.responses[404],
  409: {
    description: 'Invalid session state',
    content: { 'application/json': { schema: ApiErrorSchema } },
  },
};

export const diagnosticRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }

    const requestId = (c.get('requestId') as string | undefined) ?? null;
    const firstIssue = result.error.issues[0];
    const message = firstIssue?.message ?? 'Ошибка валидации входных данных диагностики';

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
  .openapi(listSessionsRoute, async (c) => {
    const query = c.req.valid('query');
    const result = await listMyDiagnosticSessions(
      c.req.header('authorization'),
      query.businessRequestId,
    );
    return c.json(result, 200);
  })
  .openapi(startSessionRoute, async (c) => {
    const created = await startMyDiagnosticSession(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(created, 201);
  })
  .openapi(getSessionRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const session = await getMyDiagnosticSession(c.req.header('authorization'), sessionId);
    return c.json(session, 200);
  })
  .openapi(submitAnswerRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const updated = await submitMyDiagnosticAnswer(
      c.req.header('authorization'),
      sessionId,
      c.req.valid('json'),
    );
    return c.json(updated, 200);
  })
  .openapi(
    createRoute({
      method: 'patch',
      path: '/sessions/{sessionId}/confirmation-draft',
      tags: ['Diagnostic'],
      summary: 'Edit the business profile and recalculate the proposal',
      request: {
        params: SessionIdParamSchema,
        body: {
          required: true,
          content: {
            'application/json': { schema: UpdateDiagnosticConfirmationDraftRequestSchema },
          },
        },
      },
      responses: sessionResponses,
    }),
    async (c) =>
      c.json(
        await updateMyDiagnosticConfirmationDraft(
          c.req.header('authorization'),
          c.req.valid('param').sessionId,
          c.req.valid('json'),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/reopen-confirmation',
      tags: ['Diagnostic'],
      summary: 'Return to diagnostic confirmation',
      request: { params: SessionIdParamSchema },
      responses: sessionResponses,
    }),
    async (c) =>
      c.json(
        await reopenMyDiagnosticConfirmation(
          c.req.header('authorization'),
          c.req.valid('param').sessionId,
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/approve-tz',
      tags: ['Diagnostic'],
      summary: 'Approve the technical specification',
      request: {
        params: SessionIdParamSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: ApproveTechnicalSpecRequestSchema } },
        },
      },
      responses: sessionResponses,
    }),
    async (c) =>
      c.json(
        await approveMyTechnicalSpec(
          c.req.header('authorization'),
          c.req.valid('param').sessionId,
          c.req.valid('json'),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/brief',
      tags: ['Diagnostic'],
      request: {
        params: SessionIdParamSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: CustomerDiagnosticBriefSchema } },
        },
      },
      responses: sessionResponses,
    }),
    async (c) =>
      c.json(
        await submitMyCustomerBrief(
          c.req.header('authorization'),
          c.req.valid('param').sessionId,
          c.req.valid('json'),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'patch',
      path: '/sessions/{sessionId}/review',
      tags: ['Diagnostic'],
      request: {
        params: SessionIdParamSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: UpdateCustomerDiagnosticReviewSchema } },
        },
      },
      responses: sessionResponses,
    }),
    async (c) =>
      c.json(
        await updateMyCustomerDiagnosticReview(
          c.req.header('authorization'),
          c.req.valid('param').sessionId,
          c.req.valid('json'),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/generate-tz',
      tags: ['Diagnostic'],
      request: { params: SessionIdParamSchema },
      responses: sessionResponses,
    }),
    async (c) =>
      c.json(
        await generateMyCustomerTz(c.req.header('authorization'), c.req.valid('param').sessionId),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/refine',
      tags: ['Diagnostic'],
      request: {
        params: SessionIdParamSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: RefineCustomerDiagnosisSchema } },
        },
      },
      responses: {
        ...sessionResponses,
        200: {
          description: 'Уточнение диагноза',
          content: { 'application/json': { schema: RefineCustomerDiagnosisResponseSchema } },
        },
      },
    }),
    async (c) =>
      c.json(
        await refineMyCustomerDiagnosis(
          c.req.header('authorization'),
          c.req.valid('param').sessionId,
          c.req.valid('json'),
        ),
        200,
      ),
  )
  .openapi(confirmProblemRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const updated = await confirmMyDiagnosticProblem(
      c.req.header('authorization'),
      sessionId,
      c.req.valid('json'),
    );
    return c.json(updated, 200);
  })
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/focus-pain',
      tags: ['Diagnostic'],
      summary: 'Choose the primary problem and defer other requests',
      request: {
        params: SessionIdParamSchema,
        body: {
          content: { 'application/json': { schema: FocusMixedPainRequestSchema } },
          required: true,
        },
      },
      responses: sessionResponses,
    }),
    async (c) => {
      const updated = await focusMyDiagnosticPain(
        c.req.header('authorization'),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      );
      return c.json(updated, 200);
    },
  )
  .openapi(
    createRoute({
      method: 'patch',
      path: '/sessions/{sessionId}/note',
      tags: ['Diagnostic'],
      summary: 'Update or clear the customer note',
      request: {
        params: SessionIdParamSchema,
        body: {
          content: { 'application/json': { schema: UpdateDiagnosticCustomerNoteRequestSchema } },
          required: true,
        },
      },
      responses: sessionResponses,
    }),
    async (c) => {
      const updated = await updateMyDiagnosticNote(
        c.req.header('authorization'),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      );
      return c.json(updated, 200);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/expert-review',
      tags: ['Diagnostic'],
      summary: 'Request technical review of the proposal or task card',
      request: {
        params: SessionIdParamSchema,
        body: {
          content: { 'application/json': { schema: RequestExpertReviewInputSchema } },
          required: true,
        },
      },
      responses: sessionResponses,
    }),
    async (c) => {
      const updated = await requestMyExpertReview(
        c.req.header('authorization'),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      );
      return c.json(updated, 200);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/expert-review/resolve',
      tags: ['Diagnostic'],
      summary: 'Approve the task card after technical review',
      request: {
        params: SessionIdParamSchema,
        body: {
          content: { 'application/json': { schema: ResolveExpertReviewInputSchema } },
          required: true,
        },
      },
      responses: sessionResponses,
    }),
    async (c) => {
      const updated = await resolveMyExpertReview(
        c.req.header('authorization'),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      );
      return c.json(updated, 200);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/fast-track',
      tags: ['Diagnostic'],
      summary: 'Create a repeat-collaboration Fast-Track project from a previous project',
      request: {
        body: {
          content: { 'application/json': { schema: CreateFastTrackProjectRequestSchema } },
          required: true,
        },
      },
      responses: {
        201: {
          description:
            'Created Fast-Track session; completed with an unapproved TZ draft or awaiting clarification',
          content: {
            'application/json': { schema: CreateFastTrackProjectResponseSchema },
          },
        },
        ...sessionResponses,
      },
    }),
    async (c) => {
      const result = await createMyFastTrackProject(
        c.req.header('authorization'),
        c.req.valid('json'),
      );
      return c.json(result, 201);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/sessions/{sessionId}/fast-track-clarify',
      tags: ['Diagnostic'],
      summary: 'Answer the single substantial-change clarifying question of a Fast-Track project',
      request: {
        params: SessionIdParamSchema,
        body: {
          content: {
            'application/json': { schema: SubmitFastTrackClarificationRequestSchema },
          },
          required: true,
        },
      },
      responses: sessionResponses,
    }),
    async (c) => {
      const updated = await submitMyFastTrackClarification(
        c.req.header('authorization'),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      );
      return c.json(updated, 200);
    },
  );

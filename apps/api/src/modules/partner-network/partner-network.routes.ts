import { recordErrorEvent } from '@api/core/metrics';
import {
  AlignPartnerCaseTermsInputSchema,
  ApiErrorSchema,
  ConnectPartnerToCaseInputSchema,
  CreatePartnerCaseInputSchema,
  CreatePartnerInputSchema,
  CustomerProjectPartnerCaseResponseSchema,
  DecidePartnerCustomerConsentInputSchema,
  ListEligiblePartnerProjectsResponseSchema,
  ListPartnerCasesQuerySchema,
  ListPartnerCasesResponseSchema,
  ListPartnersQuerySchema,
  ListPartnersResponseSchema,
  MatchPartnerToCaseInputSchema,
  PartnerCaseDetailResponseSchema,
  PartnerDetailResponseSchema,
  PartnerNetworkOverviewResponseSchema,
  PartnerProfileSchema,
  RecordPartnerCaseOutcomeInputSchema,
  SendAnonymizedLeadInputSchema,
  SubmitPartnerApplicationInputSchema,
  SubmitPartnerApplicationResponseSchema,
  TransitionPartnerCaseInputSchema,
  UpdatePartnerInputSchema,
  UpdatePartnerLeadBriefInputSchema,
  VerifyPartnerInputSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  alignPartnerCaseTerms,
  connectPartnerToCase,
  createPartner,
  createPartnerCase,
  decideCustomerConsent,
  getCustomerProjectPartnerCase,
  getPartnerCaseDetail,
  getPartnerDetail,
  getPartnerNetworkOverview,
  listEligibleProjects,
  listPartnerCases,
  listPartners,
  matchPartnerToCase,
  recordPartnerCaseOutcome,
  sendAnonymizedLead,
  submitPartnerApplication,
  transitionPartnerCase,
  updatePartner,
  updatePartnerCaseBrief,
  verifyPartner,
} from './partner-network.service';

const PartnerIdParamSchema = z.object({ partnerId: z.string().uuid() });
const CaseIdParamSchema = z.object({ caseId: z.string().uuid() });
const SessionIdParamSchema = z.object({ sessionId: z.string().uuid() });

const jsonError = { 'application/json': { schema: ApiErrorSchema } };
const validationError = { description: 'Invalid request payload', content: jsonError };
const unauthorizedError = { description: 'Missing or invalid Bearer token', content: jsonError };
const forbiddenError = { description: 'Role or ownership check failed', content: jsonError };
const notFoundError = { description: 'Partner, case or project not found', content: jsonError };
const conflictError = {
  description: 'Operation violates FLOW 09 partner-network invariant',
  content: jsonError,
};

const submitApplicationRoute = createRoute({
  method: 'post',
  path: '/applications',
  tags: ['Partner network'],
  summary: 'Public partnership proposal submission (free entry in MVP, no partner account)',
  request: {
    body: {
      content: { 'application/json': { schema: SubmitPartnerApplicationInputSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Partnership application accepted for curator verification',
      content: { 'application/json': { schema: SubmitPartnerApplicationResponseSchema } },
    },
    400: validationError,
  },
});

const overviewRoute = createRoute({
  method: 'get',
  path: '/overview',
  tags: ['Partner network'],
  summary: 'Curator/manager overview counters and explicit MVP boundary',
  responses: {
    200: {
      description: 'Partner network overview metrics and MVP boundary',
      content: { 'application/json': { schema: PartnerNetworkOverviewResponseSchema } },
    },
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const listPartnersRoute = createRoute({
  method: 'get',
  path: '/partners',
  tags: ['Partner network'],
  summary: 'List and filter partners in the Association registry',
  request: { query: ListPartnersQuerySchema },
  responses: {
    200: {
      description: 'Filtered partner registry',
      content: { 'application/json': { schema: ListPartnersResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const createPartnerRoute = createRoute({
  method: 'post',
  path: '/partners',
  tags: ['Partner network'],
  summary: 'Add a partner via proactive search or case-driven search',
  request: {
    body: {
      content: { 'application/json': { schema: CreatePartnerInputSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created partner profile',
      content: { 'application/json': { schema: PartnerProfileSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const getPartnerRoute = createRoute({
  method: 'get',
  path: '/partners/{partnerId}',
  tags: ['Partner network'],
  summary: 'Get partner profile details and transferred case history',
  request: { params: PartnerIdParamSchema },
  responses: {
    200: {
      description: 'Partner profile with case history',
      content: { 'application/json': { schema: PartnerDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const updatePartnerRoute = createRoute({
  method: 'patch',
  path: '/partners/{partnerId}',
  tags: ['Partner network'],
  summary: 'Update partner profile details, competencies, availability or terms',
  request: {
    params: PartnerIdParamSchema,
    body: {
      content: { 'application/json': { schema: UpdatePartnerInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated partner profile',
      content: { 'application/json': { schema: PartnerProfileSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const verifyPartnerRoute = createRoute({
  method: 'post',
  path: '/partners/{partnerId}/verify',
  tags: ['Partner network'],
  summary:
    'Verify partner competencies, experience and cooperation terms to activate or update status',
  request: {
    params: PartnerIdParamSchema,
    body: {
      content: { 'application/json': { schema: VerifyPartnerInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Verified or updated partner profile',
      content: { 'application/json': { schema: PartnerProfileSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const listEligibleProjectsRoute = createRoute({
  method: 'get',
  path: '/eligible-projects',
  tags: ['Partner network'],
  summary: 'List diagnostic projects eligible for industry partner involvement',
  responses: {
    200: {
      description: 'Diagnostic sessions with suggested partner triggers',
      content: { 'application/json': { schema: ListEligiblePartnerProjectsResponseSchema } },
    },
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const listCasesRoute = createRoute({
  method: 'get',
  path: '/cases',
  tags: ['Partner network'],
  summary: 'List partner cases filtered by stage, interaction model, partner or consent status',
  request: { query: ListPartnerCasesQuerySchema },
  responses: {
    200: {
      description: 'Filtered list of partner cases',
      content: { 'application/json': { schema: ListPartnerCasesResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
  },
});

const createCaseRoute = createRoute({
  method: 'post',
  path: '/cases',
  tags: ['Partner network'],
  summary:
    'Create a partner case from a diagnostic session or standalone brief with PII sanitization',
  request: {
    body: {
      content: { 'application/json': { schema: CreatePartnerCaseInputSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created partner case with sanitized anonymized brief',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const getCaseRoute = createRoute({
  method: 'get',
  path: '/cases/{caseId}',
  tags: ['Partner network'],
  summary: 'Get partner case details, anonymized brief, consent state and audit log',
  request: { params: CaseIdParamSchema },
  responses: {
    200: {
      description: 'Partner case detail with matched partner',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const updateCaseBriefRoute = createRoute({
  method: 'patch',
  path: '/cases/{caseId}/brief',
  tags: ['Partner network'],
  summary: 'Update qualified anonymized lead brief (automatically re-sanitized from PII)',
  request: {
    params: CaseIdParamSchema,
    body: {
      content: { 'application/json': { schema: UpdatePartnerLeadBriefInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated partner case with sanitized brief',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const matchPartnerRoute = createRoute({
  method: 'post',
  path: '/cases/{caseId}/match-partner',
  tags: ['Partner network'],
  summary: 'Match an existing active partner or start case-driven search for a new partner',
  request: {
    params: CaseIdParamSchema,
    body: {
      content: { 'application/json': { schema: MatchPartnerToCaseInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated partner case with match or search mode',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const sendAnonymizedLeadRoute = createRoute({
  method: 'post',
  path: '/cases/{caseId}/send-anonymized-lead',
  tags: ['Partner network'],
  summary:
    'Send anonymized qualified 8-field lead brief to an active partner without customer contacts',
  request: {
    params: CaseIdParamSchema,
    body: {
      content: { 'application/json': { schema: SendAnonymizedLeadInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated partner case after anonymized lead transfer',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const alignTermsRoute = createRoute({
  method: 'post',
  path: '/cases/{caseId}/align-terms',
  tags: ['Partner network'],
  summary:
    'Align interaction model, individual monetization terms and optionally request customer consent',
  request: {
    params: CaseIdParamSchema,
    body: {
      content: { 'application/json': { schema: AlignPartnerCaseTermsInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated partner case with aligned terms',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const connectPartnerRoute = createRoute({
  method: 'post',
  path: '/cases/{caseId}/connect-partner',
  tags: ['Partner network'],
  summary: 'Connect partner to case after explicit customer consent is granted',
  request: {
    params: CaseIdParamSchema,
    body: {
      content: { 'application/json': { schema: ConnectPartnerToCaseInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated partner case with partner connected',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const transitionCaseRoute = createRoute({
  method: 'post',
  path: '/cases/{caseId}/transition',
  tags: ['Partner network'],
  summary:
    'Transition case to expert diagnostics, returned to platform, or referral transfer to partner',
  request: {
    params: CaseIdParamSchema,
    body: {
      content: { 'application/json': { schema: TransitionPartnerCaseInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated partner case after stage transition',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const recordOutcomeRoute = createRoute({
  method: 'post',
  path: '/cases/{caseId}/record-outcome',
  tags: ['Partner network'],
  summary:
    'Record cooperation outcome, update partner aggregates and optionally publish anonymized insight to RAG',
  request: {
    params: CaseIdParamSchema,
    body: {
      content: { 'application/json': { schema: RecordPartnerCaseOutcomeInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated partner case with outcome and updated partner profile',
      content: { 'application/json': { schema: PartnerCaseDetailResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
    409: conflictError,
  },
});

const getCustomerProjectCaseRoute = createRoute({
  method: 'get',
  path: '/projects/{sessionId}/case',
  tags: ['Partner network'],
  summary:
    'Customer view of industry partner involvement and consent state for a diagnostic project',
  request: { params: SessionIdParamSchema },
  responses: {
    200: {
      description: 'Customer-safe view of the partner case (or null if none)',
      content: { 'application/json': { schema: CustomerProjectPartnerCaseResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

const decideCustomerConsentRoute = createRoute({
  method: 'post',
  path: '/cases/{caseId}/customer-consent',
  tags: ['Partner network'],
  summary:
    'Customer grants, declines or revokes consent to disclose contacts to the matched partner',
  request: {
    params: CaseIdParamSchema,
    body: {
      content: { 'application/json': { schema: DecidePartnerCustomerConsentInputSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated customer-safe partner case view',
      content: { 'application/json': { schema: CustomerProjectPartnerCaseResponseSchema } },
    },
    400: validationError,
    401: unauthorizedError,
    403: forbiddenError,
    404: notFoundError,
  },
});

export const partnerNetworkRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }
    const requestId = (c.get('requestId') as string | undefined) ?? null;
    const firstIssue = result.error.issues[0];
    const message = firstIssue?.message ?? 'Ошибка валидации запроса партнёрской сети';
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
  .openapi(submitApplicationRoute, async (c) => {
    const result = await submitPartnerApplication(c.req.valid('json'));
    return c.json(result, 201);
  })
  .openapi(overviewRoute, async (c) => {
    const result = await getPartnerNetworkOverview(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(listPartnersRoute, async (c) => {
    const result = await listPartners(c.req.header('authorization'), c.req.valid('query'));
    return c.json(result, 200);
  })
  .openapi(createPartnerRoute, async (c) => {
    const result = await createPartner(c.req.header('authorization'), c.req.valid('json'));
    return c.json(result, 201);
  })
  .openapi(getPartnerRoute, async (c) => {
    const { partnerId } = c.req.valid('param');
    const result = await getPartnerDetail(c.req.header('authorization'), partnerId);
    return c.json(result, 200);
  })
  .openapi(updatePartnerRoute, async (c) => {
    const { partnerId } = c.req.valid('param');
    const result = await updatePartner(
      c.req.header('authorization'),
      partnerId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(verifyPartnerRoute, async (c) => {
    const { partnerId } = c.req.valid('param');
    const result = await verifyPartner(
      c.req.header('authorization'),
      partnerId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(listEligibleProjectsRoute, async (c) => {
    const result = await listEligibleProjects(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(listCasesRoute, async (c) => {
    const result = await listPartnerCases(c.req.header('authorization'), c.req.valid('query'));
    return c.json(result, 200);
  })
  .openapi(createCaseRoute, async (c) => {
    const result = await createPartnerCase(c.req.header('authorization'), c.req.valid('json'));
    return c.json(result, 201);
  })
  .openapi(getCaseRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await getPartnerCaseDetail(c.req.header('authorization'), caseId);
    return c.json(result, 200);
  })
  .openapi(updateCaseBriefRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await updatePartnerCaseBrief(
      c.req.header('authorization'),
      caseId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(matchPartnerRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await matchPartnerToCase(
      c.req.header('authorization'),
      caseId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(sendAnonymizedLeadRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await sendAnonymizedLead(
      c.req.header('authorization'),
      caseId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(alignTermsRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await alignPartnerCaseTerms(
      c.req.header('authorization'),
      caseId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(connectPartnerRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await connectPartnerToCase(
      c.req.header('authorization'),
      caseId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(transitionCaseRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await transitionPartnerCase(
      c.req.header('authorization'),
      caseId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(recordOutcomeRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await recordPartnerCaseOutcome(
      c.req.header('authorization'),
      caseId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  })
  .openapi(getCustomerProjectCaseRoute, async (c) => {
    const { sessionId } = c.req.valid('param');
    const result = await getCustomerProjectPartnerCase(c.req.header('authorization'), sessionId);
    return c.json(result, 200);
  })
  .openapi(decideCustomerConsentRoute, async (c) => {
    const { caseId } = c.req.valid('param');
    const result = await decideCustomerConsent(
      c.req.header('authorization'),
      caseId,
      c.req.valid('json'),
    );
    return c.json(result, 200);
  });

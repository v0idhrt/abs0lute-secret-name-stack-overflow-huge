import { AppError } from '@api/core/errors';
import { recordDomainEvent, recordErrorEvent } from '@api/core/metrics';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import {
  ApiErrorSchema,
  CaseSupportingDocumentSchema,
  ContractorAchievementSchema,
  ContractorFullProfileSchema,
  ContractorPortfolioCaseSchema,
  ContractorSummarySchema,
  CustomDictionaryProposalSchema,
  type ExecutorUser,
  InnLookupRequestSchema,
  InnLookupResponseSchema,
  InspectConfidentialDocumentResponseSchema,
  ManagerDecideCaseRequestSchema,
  ManagerDecideContractorRequestSchema,
  type ManagerUser,
  ManagerVerificationQueueResponseSchema,
  OwnReputationDetailResponseSchema,
  ProposeDictionaryValueRequestSchema,
  SubmitContractorVerificationRequestSchema,
  UpdateContractorAvailabilityRequestSchema,
  UpdateContractorBasicProfileRequestSchema,
  UpdateContractorLegalProfileRequestSchema,
  UpdateContractorSettingsRequestSchema,
  UploadCaseSupportingDocumentRequestSchema,
  UpsertAchievementRequestSchema,
  UpsertPortfolioCaseRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { routePath } from 'hono/route';
import { lookupInn, publicSummary } from './contractor.profile';
import {
  addAchievement,
  decideCase,
  decideContractor,
  inspectDocument,
  managerQueue,
  ownProfile,
  ownReputation,
  proposeValue,
  saveCase,
  settings,
  submitVerification,
  updateAvailability,
  updateBasic,
  updateLegal,
  uploadDocument,
} from './contractor.service';

function jsonBody<T extends z.ZodType>(schema: T) {
  return { required: true as const, content: { 'application/json': { schema } } };
}
function jsonResponse<T extends z.ZodType>(schema: T, description: string) {
  return { description, content: { 'application/json': { schema } } };
}
const errors = {
  400: jsonResponse(ApiErrorSchema, 'Invalid request'),
  401: jsonResponse(ApiErrorSchema, 'Authentication required'),
  403: jsonResponse(ApiErrorSchema, 'Access denied'),
  404: jsonResponse(ApiErrorSchema, 'Resource not found'),
  409: jsonResponse(ApiErrorSchema, 'Conflict'),
};

const base = new OpenAPIHono<{
  Variables: { executor: ExecutorUser; manager: ManagerUser; requestId: string };
}>({
  defaultHook: (result, c) => {
    if (result.success) return;
    const details = result.error.issues.map((issue) =>
      [issue.path.join('.'), issue.message].filter(Boolean).join(': '),
    );
    const message = details.join('; ') || 'Некорректные данные запроса';
    const requestId = c.get('requestId') ?? null;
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
      { error: { code: 'VALIDATION_ERROR', message, ...(requestId ? { requestId } : {}) } },
      400,
    );
  },
});
base
  .use('*', async (c, next) => {
    await next();
    recordDomainEvent(
      'contractor',
      `${c.req.method} ${routePath(c, -1)}`,
      c.res.ok ? 'ok' : String(c.res.status),
    );
  })
  .use('/me/*', async (c, next) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    if (user.role !== 'executor')
      throw new AppError('ROLE_MISMATCH', 'Доступ только для исполнителей', 403);
    c.set('executor', user);
    await next();
  })
  .use('/manager/*', async (c, next) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    if (user.role !== 'manager')
      throw new AppError('ROLE_MISMATCH', 'Доступ только для менеджеров верификации', 403);
    c.set('manager', user);
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
export const contractorRoutes = base
  .openapi(
    createRoute({
      method: 'get',
      path: '/me',
      tags: ['Contractor'],
      responses: {
        200: jsonResponse(ContractorFullProfileSchema, 'ContractorFullProfile'),
        ...errors,
      },
    }),
    async (c) => c.json(await ownProfile(c.get('executor')), 200),
  )
  .openapi(
    createRoute({
      method: 'put',
      path: '/me/basic',
      tags: ['Contractor'],
      request: { body: jsonBody(UpdateContractorBasicProfileRequestSchema) },
      responses: {
        200: jsonResponse(ContractorFullProfileSchema, 'ContractorFullProfile'),
        ...errors,
      },
    }),
    async (c) => c.json(await updateBasic(c.get('executor'), c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/dictionary-proposals',
      tags: ['Contractor'],
      request: { body: jsonBody(ProposeDictionaryValueRequestSchema) },
      responses: {
        201: jsonResponse(CustomDictionaryProposalSchema, 'CustomDictionaryProposal'),
        ...errors,
      },
    }),
    async (c) => c.json(await proposeValue(c.get('executor'), c.req.valid('json')), 201),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/legal/inn-lookup',
      tags: ['Contractor'],
      request: { body: jsonBody(InnLookupRequestSchema) },
      responses: { 200: jsonResponse(InnLookupResponseSchema, 'InnLookupResponse'), ...errors },
    }),
    async (c) => c.json(lookupInn(c.req.valid('json'), c.get('executor').fullName), 200),
  )
  .openapi(
    createRoute({
      method: 'put',
      path: '/me/legal',
      tags: ['Contractor'],
      request: { body: jsonBody(UpdateContractorLegalProfileRequestSchema) },
      responses: {
        200: jsonResponse(ContractorFullProfileSchema, 'ContractorFullProfile'),
        ...errors,
      },
    }),
    async (c) => c.json(await updateLegal(c.get('executor'), c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/verification/submit',
      tags: ['Contractor'],
      request: { body: jsonBody(SubmitContractorVerificationRequestSchema) },
      responses: {
        200: jsonResponse(ContractorFullProfileSchema, 'ContractorFullProfile'),
        ...errors,
      },
    }),
    async (c) => c.json(await submitVerification(c.get('executor'), c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/cases',
      tags: ['Contractor'],
      request: { body: jsonBody(UpsertPortfolioCaseRequestSchema) },
      responses: {
        201: jsonResponse(ContractorPortfolioCaseSchema, 'ContractorPortfolioCase'),
        ...errors,
      },
    }),
    async (c) => c.json(await saveCase(c.get('executor'), c.req.valid('json')), 201),
  )
  .openapi(
    createRoute({
      method: 'put',
      path: '/me/cases/{caseId}',
      tags: ['Contractor'],
      request: {
        params: z.object({ caseId: z.string().min(1) }),
        body: jsonBody(UpsertPortfolioCaseRequestSchema),
      },
      responses: {
        200: jsonResponse(ContractorPortfolioCaseSchema, 'ContractorPortfolioCase'),
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await saveCase(c.get('executor'), c.req.valid('json'), c.req.valid('param').caseId),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/cases/{caseId}/documents',
      tags: ['Contractor'],
      request: {
        params: z.object({ caseId: z.string().min(1) }),
        body: jsonBody(UploadCaseSupportingDocumentRequestSchema),
      },
      responses: {
        201: jsonResponse(CaseSupportingDocumentSchema, 'CaseSupportingDocument'),
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await uploadDocument(c.get('executor'), c.req.valid('param').caseId, c.req.valid('json')),
        201,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/achievements',
      tags: ['Contractor'],
      request: { body: jsonBody(UpsertAchievementRequestSchema) },
      responses: {
        201: jsonResponse(ContractorAchievementSchema, 'ContractorAchievement'),
        ...errors,
      },
    }),
    async (c) => c.json(await addAchievement(c.get('executor'), c.req.valid('json')), 201),
  )
  .openapi(
    createRoute({
      method: 'patch',
      path: '/me/settings',
      tags: ['Contractor'],
      request: { body: jsonBody(UpdateContractorSettingsRequestSchema) },
      responses: {
        200: jsonResponse(ContractorFullProfileSchema, 'ContractorFullProfile'),
        ...errors,
      },
    }),
    async (c) => c.json(await settings(c.get('executor'), c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'patch',
      path: '/me/availability',
      tags: ['Contractor'],
      request: { body: jsonBody(UpdateContractorAvailabilityRequestSchema) },
      responses: {
        200: jsonResponse(ContractorFullProfileSchema, 'ContractorFullProfile'),
        ...errors,
      },
    }),
    async (c) => c.json(await updateAvailability(c.get('executor'), c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/me/reputation',
      tags: ['Contractor'],
      responses: {
        200: jsonResponse(OwnReputationDetailResponseSchema, 'OwnReputationDetailResponse'),
        ...errors,
      },
    }),
    async (c) => c.json(await ownReputation(c.get('executor')), 200),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/me/public-preview',
      tags: ['Contractor'],
      responses: { 200: jsonResponse(ContractorSummarySchema, 'ContractorSummary'), ...errors },
    }),
    async (c) => c.json(publicSummary(await ownProfile(c.get('executor')), true), 200),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/manager/applications',
      tags: ['Contractor'],
      responses: {
        200: jsonResponse(
          ManagerVerificationQueueResponseSchema,
          'ManagerVerificationQueueResponse',
        ),
        ...errors,
      },
    }),
    async (c) => c.json(await managerQueue(), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/manager/applications/{contractorId}/decide',
      tags: ['Contractor'],
      request: {
        params: z.object({ contractorId: z.string().min(1) }),
        body: jsonBody(ManagerDecideContractorRequestSchema),
      },
      responses: {
        200: jsonResponse(ContractorFullProfileSchema, 'ContractorFullProfile'),
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await decideContractor(
          c.get('manager'),
          c.req.valid('param').contractorId,
          c.req.valid('json'),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/manager/cases/{contractorId}/{caseId}/decide',
      tags: ['Contractor'],
      request: {
        params: z.object({ contractorId: z.string().min(1), caseId: z.string().min(1) }),
        body: jsonBody(ManagerDecideCaseRequestSchema),
      },
      responses: {
        200: jsonResponse(ContractorPortfolioCaseSchema, 'ContractorPortfolioCase'),
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await decideCase(
          c.get('manager'),
          c.req.valid('param').contractorId,
          c.req.valid('param').caseId,
          c.req.valid('json'),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/manager/documents/{contractorId}/{caseId}/{documentId}',
      tags: ['Contractor'],
      request: {
        params: z.object({
          contractorId: z.string().min(1),
          caseId: z.string().min(1),
          documentId: z.string().min(1),
        }),
      },
      responses: {
        200: jsonResponse(
          InspectConfidentialDocumentResponseSchema,
          'InspectConfidentialDocumentResponse',
        ),
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await inspectDocument(
          c.get('manager'),
          c.req.valid('param').contractorId,
          c.req.valid('param').caseId,
          c.req.valid('param').documentId,
        ),
        200,
      ),
  );

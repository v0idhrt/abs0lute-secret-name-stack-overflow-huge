import {
  ApiErrorSchema,
  type ApproveTechnicalSpecRequest,
  type CompletePhoneRegistration,
  type CounterpartyConfirmMetricsRequest,
  type CreateCommercialProposalRequest,
  type CustomerCompanyContext,
  type CustomerDealAssessmentInput,
  type CustomerDecideBidRequest,
  type CustomerDiagnosticBrief,
  type CustomerReviewCommercialProposalRequest,
  type DealMaterial,
  type EnrichBusinessProfileRequest,
  type OpenDealDisputeRequest,
  type PublishMarketplaceOrderRequest,
  type RefineCustomerDiagnosis,
  type ReviewStageDeliveryRequest,
  type SendCollaborationProposalsRequest,
  type StartDiagnosticSessionRequest,
  type SubmitEfficiencyMetricsRequest,
  type UpdateCasePublicityRequest,
  type UpdateCustomerAccountRequest,
  type UpdateCustomerDiagnosticReview,
  type UpdateMarketplaceOrderLifecycleRequest,
} from '@app/shared';
import { apiClient } from '@/core/api-client';

const tokenKey = 'podelu:auth:customer:token';
const {
  auth,
  'business-profile': business,
  collaboration,
  deals,
  diagnostic,
  matching,
} = apiClient.api.v1;
const session = diagnostic.sessions[':sessionId'];
const project = matching.projects[':sessionId'];
const contractor = matching.contractors[':contractorId'];
const thread = matching.threads[':threadId'];
const agreement = collaboration.threads[':threadId'];
const deal = deals[':dealId'];
const stage = deal.stages[':stageId'];

export type CustomerCatalogueQuery = NonNullable<
  NonNullable<Parameters<typeof matching.contractors.$get>[0]>['query']
>;

async function blob(request: Promise<Response>) {
  const response = await request;
  await checkResponse(response);
  return response.blob();
}

export function getCustomerToken() {
  try {
    return window.localStorage.getItem(tokenKey);
  } catch {
    return null;
  }
}

export function setCustomerToken(token: string | null) {
  if (token) window.localStorage.setItem(tokenKey, token);
  else window.localStorage.removeItem(tokenKey);
}

function authorize(token = getCustomerToken()) {
  if (!token) throw new Error('Войдите в аккаунт заказчика');
  return { headers: { Authorization: 'Bearer ' + token } };
}

export class CustomerApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function checkResponse(response: Response) {
  if (response.ok) return;
  const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => null));
  throw new CustomerApiError(
    parsed.success ? parsed.data.error.message : 'Не удалось выполнить запрос. Попробуйте ещё раз.',
    response.status,
    parsed.success ? parsed.data.error.code : undefined,
  );
}

async function json<T extends Response>(
  request: Promise<T>,
): Promise<Awaited<ReturnType<Extract<T, { ok: true }>['json']>>> {
  const response = await request;
  await checkResponse(response);
  return (response as Extract<T, { ok: true }>).json();
}

export function customerErrorMessage(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : 'Не удалось выполнить запрос. Попробуйте ещё раз.';
}

export const customerApi = {
  requestOtp: (phone: string) =>
    json(auth.otp.request.$post({ json: { phone, role: 'customer' } })),
  verifyOtp: (phone: string, code: string) =>
    json(auth.otp.verify.$post({ json: { phone, role: 'customer', code } })),
  register: (data: Omit<CompletePhoneRegistration, 'role'>) =>
    json(auth.otp['complete-registration'].$post({ json: { ...data, role: 'customer' } })),
  me: (token?: string) => json(auth.me.$get({}, authorize(token))),
  updateAccount: (data: UpdateCustomerAccountRequest) =>
    json(auth.me.$patch({ json: data }, authorize())),
  businessProfile: (token?: string) => json(business.me.$get({}, authorize(token))),
  updateBusinessProfile: (data: Partial<CustomerCompanyContext>) =>
    json(business.me.$patch({ json: data }, authorize())),
  enrichBusinessProfile: (data: EnrichBusinessProfileRequest) =>
    json(business.me.enrich.$post({ json: data }, authorize())),
  uploadDocument: (file: File) =>
    json(business.documents.$post({ form: { file, kind: 'technical_spec' } }, authorize())),
  async downloadDocument(documentId: string) {
    const response = await business.documents[':documentId'].download.$get(
      { param: { documentId } },
      authorize(),
    );
    await checkResponse(response);
    return response.blob();
  },
  listSessions: (token?: string) => json(diagnostic.sessions.$get({ query: {} }, authorize(token))),
  getSession: (sessionId: string, token?: string) =>
    json(session.$get({ param: { sessionId } }, authorize(token))),
  startSession: (data: StartDiagnosticSessionRequest) =>
    json(diagnostic.sessions.$post({ json: data }, authorize())),
  submitBrief: (sessionId: string, data: CustomerDiagnosticBrief) =>
    json(session.brief.$post({ param: { sessionId }, json: data }, authorize())),
  updateReview: (sessionId: string, data: UpdateCustomerDiagnosticReview) =>
    json(session.review.$patch({ param: { sessionId }, json: data }, authorize())),
  refine: (sessionId: string, data: RefineCustomerDiagnosis) =>
    json(session.refine.$post({ param: { sessionId }, json: data }, authorize())),
  generateTz: (sessionId: string) =>
    json(session['generate-tz'].$post({ param: { sessionId } }, authorize())),
  approveTz: (sessionId: string, data: ApproveTechnicalSpecRequest) =>
    json(session['approve-tz'].$post({ param: { sessionId }, json: data }, authorize())),
  catalogue: (query: CustomerCatalogueQuery = {}) =>
    json(matching.contractors.$get({ query }, authorize())),
  contractor: (contractorId: string) =>
    json(contractor.$get({ param: { contractorId }, query: {} }, authorize())),
  contractorCases: (contractorId: string) =>
    json(contractor.cases.$get({ param: { contractorId } }, authorize())),
  recommendations: (sessionId: string, withHistory: boolean) =>
    json(
      project.recommendations.$get({ param: { sessionId }, query: { withHistory } }, authorize()),
    ),
  proposals: (sessionId: string) =>
    json(project.proposals.$get({ param: { sessionId } }, authorize())),
  sendProposals: (sessionId: string, data: SendCollaborationProposalsRequest) =>
    json(project.proposals.$post({ param: { sessionId }, json: data }, authorize())),
  marketplace: (sessionId: string) =>
    json(project.marketplace.$get({ param: { sessionId } }, authorize())),
  publish: (sessionId: string, data: PublishMarketplaceOrderRequest) =>
    json(project.marketplace.$post({ param: { sessionId }, json: data }, authorize())),
  marketplaceLifecycle: (sessionId: string, data: UpdateMarketplaceOrderLifecycleRequest) =>
    json(project.marketplace.lifecycle.$post({ param: { sessionId }, json: data }, authorize())),
  decideBid: (sessionId: string, bidId: string, data: CustomerDecideBidRequest) =>
    json(
      project.bids[':bidId'].decide.$post({ param: { sessionId, bidId }, json: data }, authorize()),
    ),
  threads: () => json(matching.threads.$get({}, authorize())),
  sendMessage: (threadId: string, body: string) =>
    json(thread.messages.$post({ param: { threadId }, json: { body } }, authorize())),
  sendAttachment: (threadId: string, file: File, body: string) =>
    json(thread.attachments.$post({ param: { threadId }, form: { file, body } }, authorize())),
  downloadAttachment: (threadId: string, attachmentId: string) =>
    blob(
      thread.attachments[':attachmentId'].$get({ param: { threadId, attachmentId } }, authorize()),
    ),
  notifications: () => json(matching.notifications.$get({}, authorize())),
  markNotificationsRead: (ids: string[]) =>
    json(matching.notifications.read.$post({ json: { ids } }, authorize())),
  collaborationOverview: (sessionId: string) =>
    json(collaboration.projects[':sessionId'].$get({ param: { sessionId } }, authorize())),
  agreement: (threadId: string) => json(agreement.$get({ param: { threadId } }, authorize())),
  sendAgreement: (threadId: string, data: CreateCommercialProposalRequest) =>
    json(agreement.proposals.$post({ param: { threadId }, json: data }, authorize())),
  reviewAgreement: (proposalId: string, data: CustomerReviewCommercialProposalRequest) =>
    json(
      collaboration.proposals[':proposalId'].review.$post(
        { param: { proposalId }, json: data },
        authorize(),
      ),
    ),
  reopenAgreement: (threadId: string, reason: string) =>
    json(
      agreement['reopen-agreement'].$post({ param: { threadId }, json: { reason } }, authorize()),
    ),
  externalMilestone: (threadId: string, milestone: 'request_completion' | 'confirm_completion') =>
    json(
      agreement['external-milestone'].$post(
        { param: { threadId }, json: { milestone } },
        authorize(),
      ),
    ),
  deal: (dealId: string) => json(deal.$get({ param: { dealId } }, authorize())),
  reservePayment: (dealId: string) =>
    json(deal['reserve-payment'].$post({ param: { dealId }, json: {} }, authorize())),
  fundStage: (dealId: string, stageId: string) =>
    json(stage.fund.$post({ param: { dealId, stageId }, json: {} }, authorize())),
  reviewStage: (dealId: string, stageId: string, data: ReviewStageDeliveryRequest) =>
    json(stage.review.$post({ param: { dealId, stageId }, json: data }, authorize())),
  openDispute: (dealId: string, data: OpenDealDisputeRequest) =>
    json(deal.disputes.$post({ param: { dealId }, json: data }, authorize())),
  uploadMaterial: (dealId: string, purpose: DealMaterial['purpose'], note: string, file?: File) =>
    json(deal.materials.$post({ param: { dealId }, form: { purpose, note, file } }, authorize())),
  downloadMaterial: (dealId: string, materialId: string) =>
    blob(deal.materials[':materialId'].$get({ param: { dealId, materialId } }, authorize())),
  submitMetrics: (dealId: string, data: SubmitEfficiencyMetricsRequest) =>
    json(deal.metrics.submit.$post({ param: { dealId }, json: data }, authorize())),
  confirmMetrics: (dealId: string, data: CounterpartyConfirmMetricsRequest) =>
    json(deal.metrics.confirm.$post({ param: { dealId }, json: data }, authorize())),
  submitAssessment: (dealId: string, data: CustomerDealAssessmentInput) =>
    json(deal.assessment.$post({ param: { dealId }, json: data }, authorize())),
  casePublicity: (dealId: string, data: UpdateCasePublicityRequest) =>
    json(deal['case-publicity'].$post({ param: { dealId }, json: data }, authorize())),
};

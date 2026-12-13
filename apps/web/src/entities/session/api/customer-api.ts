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
import {
  CUSTOMER_REFRESH_TOKEN_KEY,
  CUSTOMER_TOKEN_KEY,
  clearCustomerTokens,
  getCustomerRefreshToken,
  getCustomerSessionEpoch,
  getCustomerToken,
  hasCustomerSessionTokens,
  RefreshTransientError,
  refreshCustomerAccessToken,
  setCustomerSessionTokens,
  setCustomerToken,
  useHasCustomerSessionTokens,
} from '@/shared/auth/session-tokens';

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

export {
  CUSTOMER_REFRESH_TOKEN_KEY,
  CUSTOMER_TOKEN_KEY,
  clearCustomerTokens,
  getCustomerRefreshToken,
  getCustomerSessionEpoch,
  getCustomerToken,
  hasCustomerSessionTokens,
  refreshCustomerAccessToken,
  setCustomerSessionTokens,
  setCustomerToken,
  useHasCustomerSessionTokens,
};

export type CustomerCatalogueQuery = NonNullable<
  NonNullable<Parameters<typeof matching.contractors.$get>[0]>['query']
>;

type AuthOptions = { headers: { Authorization: string } };

function authHeaders(token: string): AuthOptions {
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

async function withAuth<T extends Response>(
  call: (authOptions: AuthOptions) => Promise<T>,
  explicitToken?: string,
): Promise<T> {
  let token = explicitToken ?? getCustomerToken();
  if (!token && !explicitToken && getCustomerRefreshToken()) {
    try {
      token = await refreshCustomerAccessToken(null);
    } catch (error) {
      if (error instanceof RefreshTransientError) {
        throw new CustomerApiError(error.message, error.status, error.code);
      }
      throw error;
    }
  }
  if (!token) {
    throw new CustomerApiError('Войдите в аккаунт заказчика', 401, 'UNAUTHENTICATED');
  }

  let response = await call(authHeaders(token));
  if (response.status === 401 && (!explicitToken || explicitToken === getCustomerToken())) {
    let refreshed: string | null;
    try {
      refreshed = await refreshCustomerAccessToken(token);
    } catch (error) {
      if (error instanceof RefreshTransientError) {
        throw new CustomerApiError(error.message, error.status, error.code);
      }
      throw error;
    }
    if (refreshed) {
      response = await call(authHeaders(refreshed));
    }
  }
  return response;
}

async function jsonWithAuth<T extends Response>(
  call: (authOptions: AuthOptions) => Promise<T>,
  explicitToken?: string,
): Promise<Awaited<ReturnType<Extract<T, { ok: true }>['json']>>> {
  const response = await withAuth(call, explicitToken);
  await checkResponse(response);
  return (response as Extract<T, { ok: true }>).json();
}

async function blobWithAuth(
  call: (authOptions: AuthOptions) => Promise<Response>,
  explicitToken?: string,
): Promise<Blob> {
  const response = await withAuth(call, explicitToken);
  await checkResponse(response);
  return response.blob();
}

export function customerErrorMessage(error: unknown, fallback?: string) {
  if (
    fallback &&
    (error instanceof TypeError || (error instanceof CustomerApiError && !error.code))
  ) {
    return fallback;
  }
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
  async logout() {
    const refreshToken = getCustomerRefreshToken();
    try {
      await auth.logout.$post({ json: refreshToken ? { refreshToken } : {} });
    } catch {
      /* Ignore transient logout network errors; local tokens are cleared in finally. */
    } finally {
      clearCustomerTokens();
    }
  },
  switchRole: (targetRole: 'customer' | 'executor') =>
    jsonWithAuth((authOptions) => auth['switch-role'].$post({ json: { targetRole } }, authOptions)),
  me: (token?: string) => jsonWithAuth((authOptions) => auth.me.$get({}, authOptions), token),
  updateAccount: (data: UpdateCustomerAccountRequest) =>
    jsonWithAuth((authOptions) => auth.me.$patch({ json: data }, authOptions)),
  businessProfile: (token?: string) =>
    jsonWithAuth((authOptions) => business.me.$get({}, authOptions), token),
  updateBusinessProfile: (data: Partial<CustomerCompanyContext>) =>
    jsonWithAuth((authOptions) => business.me.$patch({ json: data }, authOptions)),
  enrichBusinessProfile: (data: EnrichBusinessProfileRequest) =>
    jsonWithAuth((authOptions) => business.me.enrich.$post({ json: data }, authOptions)),
  uploadDocument: (file: File) =>
    jsonWithAuth((authOptions) =>
      business.documents.$post({ form: { file, kind: 'technical_spec' } }, authOptions),
    ),
  downloadDocument: (documentId: string) =>
    blobWithAuth((authOptions) =>
      business.documents[':documentId'].download.$get({ param: { documentId } }, authOptions),
    ),
  listSessions: (token?: string) =>
    jsonWithAuth((authOptions) => diagnostic.sessions.$get({ query: {} }, authOptions), token),
  getSession: (sessionId: string, token?: string) =>
    jsonWithAuth((authOptions) => session.$get({ param: { sessionId } }, authOptions), token),
  startSession: (data: StartDiagnosticSessionRequest) =>
    jsonWithAuth((authOptions) => diagnostic.sessions.$post({ json: data }, authOptions)),
  submitBrief: (sessionId: string, data: CustomerDiagnosticBrief) =>
    jsonWithAuth((authOptions) =>
      session.brief.$post({ param: { sessionId }, json: data }, authOptions),
    ),
  updateReview: (sessionId: string, data: UpdateCustomerDiagnosticReview) =>
    jsonWithAuth((authOptions) =>
      session.review.$patch({ param: { sessionId }, json: data }, authOptions),
    ),
  refine: (sessionId: string, data: RefineCustomerDiagnosis) =>
    jsonWithAuth((authOptions) =>
      session.refine.$post({ param: { sessionId }, json: data }, authOptions),
    ),
  generateTz: (sessionId: string) =>
    jsonWithAuth((authOptions) =>
      session['generate-tz'].$post({ param: { sessionId } }, authOptions),
    ),
  approveTz: (sessionId: string, data: ApproveTechnicalSpecRequest) =>
    jsonWithAuth((authOptions) =>
      session['approve-tz'].$post({ param: { sessionId }, json: data }, authOptions),
    ),
  catalogue: (query: CustomerCatalogueQuery = {}) =>
    jsonWithAuth((authOptions) => matching.contractors.$get({ query }, authOptions)),
  contractor: (contractorId: string) =>
    jsonWithAuth((authOptions) =>
      contractor.$get({ param: { contractorId }, query: {} }, authOptions),
    ),
  contractorCases: (contractorId: string) =>
    jsonWithAuth((authOptions) => contractor.cases.$get({ param: { contractorId } }, authOptions)),
  recommendations: (sessionId: string, withHistory: boolean) =>
    jsonWithAuth((authOptions) =>
      project.recommendations.$get({ param: { sessionId }, query: { withHistory } }, authOptions),
    ),
  proposals: (sessionId: string) =>
    jsonWithAuth((authOptions) => project.proposals.$get({ param: { sessionId } }, authOptions)),
  sendProposals: (sessionId: string, data: SendCollaborationProposalsRequest) =>
    jsonWithAuth((authOptions) =>
      project.proposals.$post({ param: { sessionId }, json: data }, authOptions),
    ),
  marketplace: (sessionId: string) =>
    jsonWithAuth((authOptions) => project.marketplace.$get({ param: { sessionId } }, authOptions)),
  publish: (sessionId: string, data: PublishMarketplaceOrderRequest) =>
    jsonWithAuth((authOptions) =>
      project.marketplace.$post({ param: { sessionId }, json: data }, authOptions),
    ),
  marketplaceLifecycle: (sessionId: string, data: UpdateMarketplaceOrderLifecycleRequest) =>
    jsonWithAuth((authOptions) =>
      project.marketplace.lifecycle.$post({ param: { sessionId }, json: data }, authOptions),
    ),
  decideBid: (sessionId: string, bidId: string, data: CustomerDecideBidRequest) =>
    jsonWithAuth((authOptions) =>
      project.bids[':bidId'].decide.$post({ param: { sessionId, bidId }, json: data }, authOptions),
    ),
  threads: () => jsonWithAuth((authOptions) => matching.threads.$get({}, authOptions)),
  sendMessage: (threadId: string, body: string) =>
    jsonWithAuth((authOptions) =>
      thread.messages.$post({ param: { threadId }, json: { body } }, authOptions),
    ),
  sendAttachment: (threadId: string, file: File, body: string) =>
    jsonWithAuth((authOptions) =>
      thread.attachments.$post({ param: { threadId }, form: { file, body } }, authOptions),
    ),
  downloadAttachment: (threadId: string, attachmentId: string) =>
    blobWithAuth((authOptions) =>
      thread.attachments[':attachmentId'].$get({ param: { threadId, attachmentId } }, authOptions),
    ),
  notifications: () => jsonWithAuth((authOptions) => matching.notifications.$get({}, authOptions)),
  markNotificationsRead: (ids: string[]) =>
    jsonWithAuth((authOptions) =>
      matching.notifications.read.$post({ json: { ids } }, authOptions),
    ),
  collaborationOverview: (sessionId: string) =>
    jsonWithAuth((authOptions) =>
      collaboration.projects[':sessionId'].$get({ param: { sessionId } }, authOptions),
    ),
  agreement: (threadId: string) =>
    jsonWithAuth((authOptions) => agreement.$get({ param: { threadId } }, authOptions)),
  sendAgreement: (threadId: string, data: CreateCommercialProposalRequest) =>
    jsonWithAuth((authOptions) =>
      agreement.proposals.$post({ param: { threadId }, json: data }, authOptions),
    ),
  reviewAgreement: (proposalId: string, data: CustomerReviewCommercialProposalRequest) =>
    jsonWithAuth((authOptions) =>
      collaboration.proposals[':proposalId'].review.$post(
        { param: { proposalId }, json: data },
        authOptions,
      ),
    ),
  reopenAgreement: (threadId: string, reason: string) =>
    jsonWithAuth((authOptions) =>
      agreement['reopen-agreement'].$post({ param: { threadId }, json: { reason } }, authOptions),
    ),
  externalMilestone: (threadId: string, milestone: 'request_completion' | 'confirm_completion') =>
    jsonWithAuth((authOptions) =>
      agreement['external-milestone'].$post(
        { param: { threadId }, json: { milestone } },
        authOptions,
      ),
    ),
  deal: (dealId: string) =>
    jsonWithAuth((authOptions) => deal.$get({ param: { dealId } }, authOptions)),
  reservePayment: (dealId: string) =>
    jsonWithAuth((authOptions) =>
      deal['reserve-payment'].$post({ param: { dealId }, json: {} }, authOptions),
    ),
  fundStage: (dealId: string, stageId: string) =>
    jsonWithAuth((authOptions) =>
      stage.fund.$post({ param: { dealId, stageId }, json: {} }, authOptions),
    ),
  reviewStage: (dealId: string, stageId: string, data: ReviewStageDeliveryRequest) =>
    jsonWithAuth((authOptions) =>
      stage.review.$post({ param: { dealId, stageId }, json: data }, authOptions),
    ),
  openDispute: (dealId: string, data: OpenDealDisputeRequest) =>
    jsonWithAuth((authOptions) =>
      deal.disputes.$post({ param: { dealId }, json: data }, authOptions),
    ),
  uploadMaterial: (dealId: string, purpose: DealMaterial['purpose'], note: string, file?: File) =>
    jsonWithAuth((authOptions) =>
      deal.materials.$post({ param: { dealId }, form: { purpose, note, file } }, authOptions),
    ),
  downloadMaterial: (dealId: string, materialId: string) =>
    blobWithAuth((authOptions) =>
      deal.materials[':materialId'].$get({ param: { dealId, materialId } }, authOptions),
    ),
  submitMetrics: (dealId: string, data: SubmitEfficiencyMetricsRequest) =>
    jsonWithAuth((authOptions) =>
      deal.metrics.submit.$post({ param: { dealId }, json: data }, authOptions),
    ),
  confirmMetrics: (dealId: string, data: CounterpartyConfirmMetricsRequest) =>
    jsonWithAuth((authOptions) =>
      deal.metrics.confirm.$post({ param: { dealId }, json: data }, authOptions),
    ),
  submitAssessment: (dealId: string, data: CustomerDealAssessmentInput) =>
    jsonWithAuth((authOptions) =>
      deal.assessment.$post({ param: { dealId }, json: data }, authOptions),
    ),
  casePublicity: (dealId: string, data: UpdateCasePublicityRequest) =>
    jsonWithAuth((authOptions) =>
      deal['case-publicity'].$post({ param: { dealId }, json: data }, authOptions),
    ),
};

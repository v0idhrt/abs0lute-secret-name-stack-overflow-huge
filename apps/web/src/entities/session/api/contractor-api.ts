import {
  ApiErrorSchema,
  type CompletePhoneRegistration,
  type CounterpartyConfirmMetricsRequest,
  type CreateCommercialProposalRequest,
  type CuratorReviewDealCheckpointRequest,
  type CuratorValidateMetricsRequest,
  type CustomerReviewCommercialProposalRequest,
  type DealMaterial,
  type DeliverStageRequest,
  type InnLookupRequest,
  type ManagerDecideCaseRequest,
  type ManagerDecideContractorRequest,
  type MarketplaceOrdersFilterQuery,
  type OpenDealDisputeRequest,
  type RespondCollaborationProposalRequest,
  type SubmitContractorVerificationRequest,
  type SubmitEfficiencyMetricsRequest,
  type SubmitOrderBidRequest,
  type UpdateContractorBasicProfileRequest,
  type UpdateContractorLegalProfileRequest,
  type UpdateContractorSettingsRequest,
  type UpdateDealDisputeRequest,
  type UpdateOrderBidEstimateRequest,
  type UploadCaseSupportingDocumentRequest,
  type UpsertPortfolioCaseRequest,
} from '@app/shared';
import { apiClient } from '@/core/api-client';
import {
  CONTRACTOR_REFRESH_TOKEN_KEY,
  CONTRACTOR_TOKEN_KEY,
  clearContractorTokens,
  getContractorRefreshToken,
  getContractorSessionEpoch,
  getContractorToken,
  hasContractorSessionTokens,
  RefreshTransientError,
  refreshContractorAccessToken,
  setContractorSessionTokens,
  setContractorToken,
  useHasContractorSessionTokens,
} from '@/shared/auth/contractor-token';

const { auth, collaboration, contractor, deals, matching } = apiClient.api.v1;
const me = contractor.me;
const order = matching.marketplace.orders[':orderId'];
const bid = matching.bids[':bidId'];
const proposal = matching.executor.proposals[':proposalId'];
const thread = matching.threads[':threadId'];
const agreement = collaboration.threads[':threadId'];
const deal = deals[':dealId'];

export {
  CONTRACTOR_REFRESH_TOKEN_KEY,
  CONTRACTOR_TOKEN_KEY,
  clearContractorTokens,
  getContractorRefreshToken,
  getContractorSessionEpoch,
  getContractorToken,
  hasContractorSessionTokens,
  refreshContractorAccessToken,
  setContractorSessionTokens,
  setContractorToken,
  useHasContractorSessionTokens,
};

type AuthOptions = { headers: { Authorization: string } };

function authHeaders(token: string): AuthOptions {
  return { headers: { Authorization: 'Bearer ' + token } };
}

export class ContractorApiError extends Error {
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
  throw new ContractorApiError(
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
  let token = explicitToken ?? getContractorToken();
  if (!token && !explicitToken && getContractorRefreshToken()) {
    try {
      token = await refreshContractorAccessToken(null);
    } catch (error) {
      if (error instanceof RefreshTransientError) {
        throw new ContractorApiError(error.message, error.status, error.code);
      }
      throw error;
    }
  }
  if (!token) {
    throw new ContractorApiError('Войдите в аккаунт исполнителя', 401, 'UNAUTHENTICATED');
  }

  let response = await call(authHeaders(token));
  if (response.status === 401 && (!explicitToken || explicitToken === getContractorToken())) {
    let refreshed: string | null;
    try {
      refreshed = await refreshContractorAccessToken(token);
    } catch (error) {
      if (error instanceof RefreshTransientError) {
        throw new ContractorApiError(error.message, error.status, error.code);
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

const MANAGER_TOKEN_KEY = 'podelu:manager-token';
const CURATOR_TOKEN_KEY = 'podelu:curator-token';

function readSessionToken(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSessionToken(key: string, token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, token);
  } catch {
    /* Ignore storage quota/availability errors in restricted contexts. */
  }
}

function removeSessionToken(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    /* Ignore storage errors. */
  }
}

type StaffRole = 'manager' | 'curator';

function staffTokenKey(role: StaffRole): string {
  return role === 'manager' ? MANAGER_TOKEN_KEY : CURATOR_TOKEN_KEY;
}

async function jsonWithStaffAuth<T extends Response>(
  role: StaffRole,
  call: (authOptions: AuthOptions) => Promise<T>,
  explicitToken?: string,
): Promise<Awaited<ReturnType<Extract<T, { ok: true }>['json']>>> {
  const token = explicitToken ?? readSessionToken(staffTokenKey(role));
  if (!token) {
    throw new ContractorApiError(
      role === 'manager' ? 'Войдите в кабинет менеджера' : 'Войдите в кабинет куратора',
      401,
      'UNAUTHENTICATED',
    );
  }
  const response = await call(authHeaders(token));
  await checkResponse(response);
  return (response as Extract<T, { ok: true }>).json();
}

async function blobWithStaffAuth(
  role: StaffRole,
  call: (authOptions: AuthOptions) => Promise<Response>,
  explicitToken?: string,
): Promise<Blob> {
  const token = explicitToken ?? readSessionToken(staffTokenKey(role));
  if (!token) {
    throw new ContractorApiError(
      role === 'manager' ? 'Войдите в кабинет менеджера' : 'Войдите в кабинет куратора',
      401,
      'UNAUTHENTICATED',
    );
  }
  const response = await call(authHeaders(token));
  await checkResponse(response);
  return response.blob();
}

export function contractorErrorMessage(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : 'Не удалось выполнить запрос. Попробуйте ещё раз.';
}

export const contractorApi = {
  requestOtp: (phone: string) =>
    json(auth.otp.request.$post({ json: { phone, role: 'executor' } })),
  verifyOtp: (phone: string, code: string) =>
    json(auth.otp.verify.$post({ json: { phone, role: 'executor', code } })),
  register: (data: Omit<CompletePhoneRegistration, 'role'>) =>
    json(auth.otp['complete-registration'].$post({ json: { ...data, role: 'executor' } })),
  async logout() {
    const refreshToken = getContractorRefreshToken();
    clearContractorTokens();
    try {
      await auth.logout.$post({ json: refreshToken ? { refreshToken } : {} });
    } catch {
      /* Local tokens are already cleared; ignore transient logout network errors. */
    }
  },
  me: (token?: string) => jsonWithAuth((authOptions) => auth.me.$get({}, authOptions), token),
  profile: (token?: string) => jsonWithAuth((authOptions) => me.$get({}, authOptions), token),
  publicPreview: (token?: string) =>
    jsonWithAuth((authOptions) => me['public-preview'].$get({}, authOptions), token),
  updateBasicProfile: (data: UpdateContractorBasicProfileRequest) =>
    jsonWithAuth((authOptions) => me.basic.$put({ json: data }, authOptions)),
  proposeDictionary: (
    dictionaryKind: 'service' | 'solution_type' | 'technology' | 'industry',
    proposedValue: string,
  ) =>
    jsonWithAuth((authOptions) =>
      me['dictionary-proposals'].$post({ json: { dictionaryKind, proposedValue } }, authOptions),
    ),
  innLookup: (data: InnLookupRequest) =>
    jsonWithAuth((authOptions) => me.legal['inn-lookup'].$post({ json: data }, authOptions)),
  updateLegalProfile: (data: UpdateContractorLegalProfileRequest) =>
    jsonWithAuth((authOptions) => me.legal.$put({ json: data }, authOptions)),
  submitVerification: (data: SubmitContractorVerificationRequest) =>
    jsonWithAuth((authOptions) => me.verification.submit.$post({ json: data }, authOptions)),
  updateSettings: (data: UpdateContractorSettingsRequest) =>
    jsonWithAuth((authOptions) => me.settings.$patch({ json: data }, authOptions)),
  createCase: (data: UpsertPortfolioCaseRequest) =>
    jsonWithAuth((authOptions) => me.cases.$post({ json: data }, authOptions)),
  updateCase: (caseId: string, data: UpsertPortfolioCaseRequest) =>
    jsonWithAuth((authOptions) =>
      me.cases[':caseId'].$put({ param: { caseId }, json: data }, authOptions),
    ),
  uploadCaseDocument: (caseId: string, data: UploadCaseSupportingDocumentRequest) =>
    jsonWithAuth((authOptions) =>
      me.cases[':caseId'].documents.$post({ param: { caseId }, json: data }, authOptions),
    ),
  marketplace: (query: Partial<MarketplaceOrdersFilterQuery> = {}) =>
    jsonWithAuth((authOptions) =>
      matching.marketplace.orders.$get({ query: query as never }, authOptions),
    ),
  marketplaceOrder: (orderId: string) =>
    jsonWithAuth((authOptions) => order.$get({ param: { orderId } }, authOptions)),
  submitBid: (orderId: string, data: SubmitOrderBidRequest) =>
    jsonWithAuth((authOptions) =>
      order.bids.$post({ param: { orderId }, json: data }, authOptions),
    ),
  updateBid: (bidId: string, data: UpdateOrderBidEstimateRequest) =>
    jsonWithAuth((authOptions) =>
      bid.estimate.$patch({ param: { bidId }, json: data }, authOptions),
    ),
  withdrawBid: (bidId: string) =>
    jsonWithAuth((authOptions) => bid.withdraw.$post({ param: { bidId } }, authOptions)),
  bids: () => jsonWithAuth((authOptions) => matching.executor.bids.$get({}, authOptions)),
  proposals: () => jsonWithAuth((authOptions) => matching.executor.proposals.$get({}, authOptions)),
  respondProposal: (proposalId: string, data: RespondCollaborationProposalRequest) =>
    jsonWithAuth((authOptions) =>
      proposal.respond.$post({ param: { proposalId }, json: data }, authOptions),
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
  collaboration: (threadId: string) =>
    jsonWithAuth((authOptions) => agreement.$get({ param: { threadId } }, authOptions)),
  sendProposal: (threadId: string, data: CreateCommercialProposalRequest) =>
    jsonWithAuth((authOptions) =>
      agreement.proposals.$post({ param: { threadId }, json: data }, authOptions),
    ),
  reviewProposal: (proposalId: string, data: CustomerReviewCommercialProposalRequest) =>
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
  deals: () => jsonWithAuth((authOptions) => deals.$get({ query: {} }, authOptions)),
  deal: (dealId: string) =>
    jsonWithAuth((authOptions) => deal.$get({ param: { dealId } }, authOptions)),
  deliverStage: (dealId: string, stageId: string, data: DeliverStageRequest) =>
    jsonWithAuth((authOptions) =>
      deal.stages[':stageId'].deliver.$post(
        { param: { dealId, stageId }, json: data },
        authOptions,
      ),
    ),
  submitMetrics: (dealId: string, data: SubmitEfficiencyMetricsRequest) =>
    jsonWithAuth((authOptions) =>
      deal.metrics.submit.$post({ param: { dealId }, json: data }, authOptions),
    ),
  confirmMetrics: (dealId: string, data: CounterpartyConfirmMetricsRequest) =>
    jsonWithAuth((authOptions) =>
      deal.metrics.confirm.$post({ param: { dealId }, json: data }, authOptions),
    ),
  uploadMaterial: (dealId: string, purpose: DealMaterial['purpose'], note: string, file?: File) =>
    jsonWithAuth((authOptions) =>
      deal.materials.$post({ param: { dealId }, form: { purpose, note, file } }, authOptions),
    ),
  downloadMaterial: (dealId: string, materialId: string) =>
    blobWithAuth((authOptions) =>
      deal.materials[':materialId'].$get({ param: { dealId, materialId } }, authOptions),
    ),
  openDispute: (dealId: string, data: OpenDealDisputeRequest) =>
    jsonWithAuth((authOptions) =>
      deal.disputes.$post({ param: { dealId }, json: data }, authOptions),
    ),

  // Staff session tokens (stored in sessionStorage)
  getManagerToken: () => readSessionToken(MANAGER_TOKEN_KEY),
  setManagerToken: (token: string) => writeSessionToken(MANAGER_TOKEN_KEY, token),
  clearManagerToken: () => removeSessionToken(MANAGER_TOKEN_KEY),
  getCuratorToken: () => readSessionToken(CURATOR_TOKEN_KEY),
  setCuratorToken: (token: string) => writeSessionToken(CURATOR_TOKEN_KEY, token),
  clearCuratorToken: () => removeSessionToken(CURATOR_TOKEN_KEY),

  // Staff authentication
  loginManager: (email: string, password: string) =>
    json(auth.login.manager.$post({ json: { email, password } })),
  loginCurator: (email: string, password: string) =>
    json(auth.login.curator.$post({ json: { email, password } })),

  // Manager verification cabinet API
  managerApplications: (token?: string) =>
    jsonWithStaffAuth(
      'manager',
      (authOptions) => contractor.manager.applications.$get({}, authOptions),
      token,
    ),
  managerDecideApplication: (
    contractorId: string,
    data: ManagerDecideContractorRequest,
    token?: string,
  ) =>
    jsonWithStaffAuth(
      'manager',
      (authOptions) =>
        contractor.manager.applications[':contractorId'].decide.$post(
          { param: { contractorId }, json: data },
          authOptions,
        ),
      token,
    ),
  managerDecideCase: (
    contractorId: string,
    caseId: string,
    data: ManagerDecideCaseRequest,
    token?: string,
  ) =>
    jsonWithStaffAuth(
      'manager',
      (authOptions) =>
        contractor.manager.cases[':contractorId'][':caseId'].decide.$post(
          { param: { contractorId, caseId }, json: data },
          authOptions,
        ),
      token,
    ),
  managerInspectDocument: (
    contractorId: string,
    caseId: string,
    documentId: string,
    token?: string,
  ) =>
    jsonWithStaffAuth(
      'manager',
      (authOptions) =>
        contractor.manager.documents[':contractorId'][':caseId'][':documentId'].$get(
          { param: { contractorId, caseId, documentId } },
          authOptions,
        ),
      token,
    ),

  // Curator safe deals cabinet API
  curatorQueue: (token?: string) =>
    jsonWithStaffAuth('curator', (authOptions) => deals.curator.queue.$get({}, authOptions), token),
  curatorValidateMetrics: (dealId: string, data: CuratorValidateMetricsRequest, token?: string) =>
    jsonWithStaffAuth(
      'curator',
      (authOptions) =>
        deals.curator.deals[':dealId']['validate-metrics'].$post(
          { param: { dealId }, json: data },
          authOptions,
        ),
      token,
    ),
  curatorCheckpoint: (dealId: string, data: CuratorReviewDealCheckpointRequest, token?: string) =>
    jsonWithStaffAuth(
      'curator',
      (authOptions) =>
        deals.curator.deals[':dealId'].checkpoint.$post(
          { param: { dealId }, json: data },
          authOptions,
        ),
      token,
    ),
  curatorDisputeAction: (
    dealId: string,
    disputeId: string,
    data: UpdateDealDisputeRequest,
    token?: string,
  ) =>
    jsonWithStaffAuth(
      'curator',
      (authOptions) =>
        deals[':dealId'].disputes[':disputeId'].action.$post(
          { param: { dealId, disputeId }, json: data },
          authOptions,
        ),
      token,
    ),
  curatorDownloadMaterial: (dealId: string, materialId: string, token?: string) =>
    blobWithStaffAuth(
      'curator',
      (authOptions) =>
        deals[':dealId'].materials[':materialId'].$get(
          { param: { dealId, materialId } },
          authOptions,
        ),
      token,
    ),
};

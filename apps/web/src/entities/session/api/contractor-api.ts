import {
  ApiErrorSchema,
  type CompletePhoneRegistration,
  type CounterpartyConfirmMetricsRequest,
  type CreateCommercialProposalRequest,
  type CustomerReviewCommercialProposalRequest,
  type DealMaterial,
  type DeliverStageRequest,
  type InnLookupRequest,
  type MarketplaceOrdersFilterQuery,
  type RespondCollaborationProposalRequest,
  type SubmitContractorVerificationRequest,
  type SubmitEfficiencyMetricsRequest,
  type SubmitOrderBidRequest,
  type UpdateContractorBasicProfileRequest,
  type UpdateContractorLegalProfileRequest,
  type UpdateContractorSettingsRequest,
  type UpdateOrderBidEstimateRequest,
  type UploadCaseSupportingDocumentRequest,
  type UpsertPortfolioCaseRequest,
} from '@app/shared';
import { apiClient } from '@/core/api-client';
import {
  getContractorToken as readContractorToken,
  setContractorToken as writeContractorToken,
} from '@/shared/auth/contractor-token';

const { auth, collaboration, contractor, deals, matching } = apiClient.api.v1;
const me = contractor.me;
const order = matching.marketplace.orders[':orderId'];
const bid = matching.bids[':bidId'];
const proposal = matching.executor.proposals[':proposalId'];
const thread = matching.threads[':threadId'];
const agreement = collaboration.threads[':threadId'];
const deal = deals[':dealId'];

async function blob(request: Promise<Response>) {
  const response = await request;
  await checkResponse(response);
  return response.blob();
}

export function getContractorToken() {
  return readContractorToken();
}

export function setContractorToken(token: string | null) {
  writeContractorToken(token);
}

function authorize(token = getContractorToken()) {
  if (!token) throw new Error('Войдите в аккаунт исполнителя');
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
  me: (token?: string) => json(auth.me.$get({}, authorize(token))),
  profile: (token?: string) => json(me.$get({}, authorize(token))),
  publicPreview: (token?: string) => json(me['public-preview'].$get({}, authorize(token))),
  updateBasicProfile: (data: UpdateContractorBasicProfileRequest) =>
    json(me.basic.$put({ json: data }, authorize())),
  proposeDictionary: (
    dictionaryKind: 'service' | 'solution_type' | 'technology' | 'industry',
    proposedValue: string,
  ) =>
    json(
      me['dictionary-proposals'].$post({ json: { dictionaryKind, proposedValue } }, authorize()),
    ),
  innLookup: (data: InnLookupRequest) =>
    json(me.legal['inn-lookup'].$post({ json: data }, authorize())),
  updateLegalProfile: (data: UpdateContractorLegalProfileRequest) =>
    json(me.legal.$put({ json: data }, authorize())),
  submitVerification: (data: SubmitContractorVerificationRequest) =>
    json(me.verification.submit.$post({ json: data }, authorize())),
  updateSettings: (data: UpdateContractorSettingsRequest) =>
    json(me.settings.$patch({ json: data }, authorize())),
  createCase: (data: UpsertPortfolioCaseRequest) =>
    json(me.cases.$post({ json: data }, authorize())),
  updateCase: (caseId: string, data: UpsertPortfolioCaseRequest) =>
    json(me.cases[':caseId'].$put({ param: { caseId }, json: data }, authorize())),
  uploadCaseDocument: (caseId: string, data: UploadCaseSupportingDocumentRequest) =>
    json(me.cases[':caseId'].documents.$post({ param: { caseId }, json: data }, authorize())),
  marketplace: (query: Partial<MarketplaceOrdersFilterQuery> = {}) =>
    json(matching.marketplace.orders.$get({ query: query as never }, authorize())),
  marketplaceOrder: (orderId: string) => json(order.$get({ param: { orderId } }, authorize())),
  submitBid: (orderId: string, data: SubmitOrderBidRequest) =>
    json(order.bids.$post({ param: { orderId }, json: data }, authorize())),
  updateBid: (bidId: string, data: UpdateOrderBidEstimateRequest) =>
    json(bid.estimate.$patch({ param: { bidId }, json: data }, authorize())),
  withdrawBid: (bidId: string) => json(bid.withdraw.$post({ param: { bidId } }, authorize())),
  bids: () => json(matching.executor.bids.$get({}, authorize())),
  proposals: () => json(matching.executor.proposals.$get({}, authorize())),
  respondProposal: (proposalId: string, data: RespondCollaborationProposalRequest) =>
    json(proposal.respond.$post({ param: { proposalId }, json: data }, authorize())),
  threads: () => json(matching.threads.$get({}, authorize())),
  sendMessage: (threadId: string, body: string) =>
    json(thread.messages.$post({ param: { threadId }, json: { body } }, authorize())),
  sendAttachment: (threadId: string, file: File, body: string) =>
    json(thread.attachments.$post({ param: { threadId }, form: { file, body } }, authorize())),
  downloadAttachment: (threadId: string, attachmentId: string) =>
    blob(
      thread.attachments[':attachmentId'].$get({ param: { threadId, attachmentId } }, authorize()),
    ),
  collaboration: (threadId: string) => json(agreement.$get({ param: { threadId } }, authorize())),
  sendProposal: (threadId: string, data: CreateCommercialProposalRequest) =>
    json(agreement.proposals.$post({ param: { threadId }, json: data }, authorize())),
  reviewProposal: (proposalId: string, data: CustomerReviewCommercialProposalRequest) =>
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
  deals: () => json(deals.$get({ query: {} }, authorize())),
  deal: (dealId: string) => json(deal.$get({ param: { dealId } }, authorize())),
  deliverStage: (dealId: string, stageId: string, data: DeliverStageRequest) =>
    json(
      deal.stages[':stageId'].deliver.$post(
        { param: { dealId, stageId }, json: data },
        authorize(),
      ),
    ),
  submitMetrics: (dealId: string, data: SubmitEfficiencyMetricsRequest) =>
    json(deal.metrics.submit.$post({ param: { dealId }, json: data }, authorize())),
  confirmMetrics: (dealId: string, data: CounterpartyConfirmMetricsRequest) =>
    json(deal.metrics.confirm.$post({ param: { dealId }, json: data }, authorize())),
  uploadMaterial: (dealId: string, purpose: DealMaterial['purpose'], note: string, file?: File) =>
    json(deal.materials.$post({ param: { dealId }, form: { purpose, note, file } }, authorize())),
  downloadMaterial: (dealId: string, materialId: string) =>
    blob(deal.materials[':materialId'].$get({ param: { dealId, materialId } }, authorize())),
};

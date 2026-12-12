import {
  type AcceptanceCriterionVerdict,
  type ApiError,
  ConfirmFinancialOperationRequestSchema,
  CuratorUnilateralAcceptanceRequestSchema,
  type DealArtifactInput,
  DeliverStageRequestSchema,
  FundDealStageRequestSchema,
  OpenDealDisputeRequestSchema,
  type ProjectDeal,
  ProposeDealTerminationRequestSchema,
  ProposeTermsChangeRequestSchema,
  RespondDealTerminationRequestSchema,
  RespondTermsChangeRequestSchema,
  ReviewStageDeliveryRequestSchema,
  UpdateCasePublicityRequestSchema,
  UpdateDealDisputeRequestSchema,
} from '@app/shared';
import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';

const dealsApi = apiClient.api.v1.deals;
const dealApi = dealsApi[':dealId'];
const curatorDealsApi = dealsApi.curator.deals[':dealId'];

const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body: ApiError | null = await response.json().catch(() => null);
    throw new Error(body?.error?.message || 'Не удалось выполнить операцию по сделке');
  }
  return response.json();
}

export function formText(data: FormData, name: string): string {
  return String(data.get(name) ?? '').trim();
}

export function formNumber(data: FormData, name: string): number | null {
  const raw = formText(data, name);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Parses lines in the format `Title | URL or file reference` (or plain URL/file line)
 * into structured DealArtifactInput records.
 */
export function parseArtifactLines(raw: string): DealArtifactInput[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [first, ...rest] = line.split('|').map((part) => part.trim());
      const ref = rest.join(' | ').trim() || first || line;
      const title = rest.length > 0 && first ? first : ref.slice(0, 120);
      const kind: 'file' | 'link' = /^https?:\/\//i.test(ref) ? 'link' : 'file';
      return { kind, title, urlOrReference: ref };
    });
}

function useDealFlowMutation<TInput>(
  invalidateKeys: ReadonlyArray<QueryKey>,
  mutationFn: (input: TInput) => Promise<ProjectDeal>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all(invalidateKeys.map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
}

export function useDeliverStage(
  token: string,
  dealId: string,
  stageId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const fulfilledCriteriaIds = data
      .getAll('fulfilledCriteriaIds')
      .map((item) => String(item).trim())
      .filter(Boolean);
    const artifacts = parseArtifactLines(formText(data, 'artifacts'));
    const usageInstructions = formText(data, 'usageInstructions');
    const json = DeliverStageRequestSchema.parse({
      description: formText(data, 'description'),
      fulfilledCriteriaIds,
      artifacts,
      ...(usageInstructions ? { usageInstructions } : {}),
    });
    return readResponse<ProjectDeal>(
      await dealApi.stages[':stageId'].deliver.$post(
        { param: { dealId, stageId }, json },
        auth(token),
      ),
    );
  });
}

export function useReviewStage(
  token: string,
  dealId: string,
  stageId: string,
  criteriaIds: ReadonlyArray<string>,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const criteriaVerdicts: Record<string, AcceptanceCriterionVerdict> = {};
    for (const id of criteriaIds) {
      const verdict = formText(data, `verdict-${id}`);
      if (verdict === 'fulfilled' || verdict === 'not_fulfilled' || verdict === 'cannot_verify') {
        criteriaVerdicts[id] = verdict;
      }
    }
    const remarks = formText(data, 'remarks');
    const proposedFixDays = formNumber(data, 'proposedFixDays');
    const disputeCategory = formText(data, 'disputeCategory');
    const desiredResolution = formText(data, 'desiredResolution');
    const json = ReviewStageDeliveryRequestSchema.parse({
      action: formText(data, 'action'),
      criteriaVerdicts,
      ...(remarks ? { remarks } : {}),
      evidence: parseArtifactLines(formText(data, 'evidence')),
      ...(proposedFixDays !== null ? { proposedFixDays } : {}),
      launchedInProduction: data.get('launchedInProduction') !== null,
      ...(disputeCategory ? { disputeCategory } : {}),
      ...(desiredResolution ? { desiredResolution } : {}),
    });
    return readResponse<ProjectDeal>(
      await dealApi.stages[':stageId'].review.$post(
        { param: { dealId, stageId }, json },
        auth(token),
      ),
    );
  });
}

export function useFundStage(
  token: string,
  dealId: string,
  stageId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async () => {
    const json = FundDealStageRequestSchema.parse({});
    return readResponse<ProjectDeal>(
      await dealApi.stages[':stageId'].fund.$post(
        { param: { dealId, stageId }, json },
        auth(token),
      ),
    );
  });
}

export function useProposeTermsChange(
  token: string,
  dealId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const affectedStageIds = data
      .getAll('affectedStageIds')
      .map((item) => String(item).trim())
      .filter(Boolean);
    const customReason = formText(data, 'customReason');
    const updatedAcceptanceCriteria = formText(data, 'updatedAcceptanceCriteria');
    const json = ProposeTermsChangeRequestSchema.parse({
      reasonCategory: formText(data, 'reasonCategory'),
      ...(customReason ? { customReason } : {}),
      description: formText(data, 'description'),
      affectedStageIds,
      newCostRub: formNumber(data, 'newCostRub'),
      newTimelineDays: formNumber(data, 'newTimelineDays'),
      ...(updatedAcceptanceCriteria ? { updatedAcceptanceCriteria } : {}),
    });
    return readResponse<ProjectDeal>(
      await dealApi['terms-changes'].$post({ param: { dealId }, json }, auth(token)),
    );
  });
}

export function useRespondTermsChange(
  token: string,
  dealId: string,
  changeId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const comment = formText(data, 'comment');
    const json = RespondTermsChangeRequestSchema.parse({
      action: formText(data, 'action'),
      ...(comment ? { comment } : {}),
    });
    return readResponse<ProjectDeal>(
      await dealApi['terms-changes'][':changeId'].respond.$post(
        { param: { dealId, changeId }, json },
        auth(token),
      ),
    );
  });
}

export function useOpenDispute(
  token: string,
  dealId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const stageId = formText(data, 'stageId');
    const relatedCriteriaIds = data
      .getAll('relatedCriteriaIds')
      .map((item) => String(item).trim())
      .filter(Boolean);
    const relatedTermsNote = formText(data, 'relatedTermsNote');
    const json = OpenDealDisputeRequestSchema.parse({
      category: formText(data, 'category'),
      ...(stageId ? { stageId } : {}),
      description: formText(data, 'description'),
      relatedCriteriaIds,
      ...(relatedTermsNote ? { relatedTermsNote } : {}),
      evidence: parseArtifactLines(formText(data, 'evidence')),
      desiredResolution: formText(data, 'desiredResolution'),
    });
    return readResponse<ProjectDeal>(
      await dealApi.disputes.$post({ param: { dealId }, json }, auth(token)),
    );
  });
}

export function useUpdateDispute(
  token: string,
  dealId: string,
  disputeId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const resolutionType = formText(data, 'resolutionType');
    const faultParty = formText(data, 'faultParty');
    const payoutToContractorRub = formNumber(data, 'payoutToContractorRub');
    const refundToCustomerRub = formNumber(data, 'refundToCustomerRub');
    const regulationBasisNote = formText(data, 'regulationBasisNote');
    const expertNote = formText(data, 'expertNote');
    const json = UpdateDealDisputeRequestSchema.parse({
      action: formText(data, 'action'),
      ...(resolutionType ? { resolutionType } : {}),
      ...(faultParty ? { faultParty } : {}),
      ...(payoutToContractorRub !== null ? { payoutToContractorRub } : {}),
      ...(refundToCustomerRub !== null ? { refundToCustomerRub } : {}),
      ...(regulationBasisNote ? { regulationBasisNote } : {}),
      ...(expertNote ? { expertNote } : {}),
      comment: formText(data, 'comment'),
    });
    return readResponse<ProjectDeal>(
      await dealApi.disputes[':disputeId'].action.$post(
        { param: { dealId, disputeId }, json },
        auth(token),
      ),
    );
  });
}

export function useProposeTermination(
  token: string,
  dealId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const scenario = formText(data, 'scenario') || 'mutual_consent';
    const json = ProposeDealTerminationRequestSchema.parse({
      scenario,
      reason: formText(data, 'reason'),
      description: formText(data, 'description'),
      completedWorkSummary: formText(data, 'completedWorkSummary'),
      proposedPayoutToContractorRub: formNumber(data, 'proposedPayoutToContractorRub') ?? 0,
      proposedRefundToCustomerRub: formNumber(data, 'proposedRefundToCustomerRub') ?? 0,
      evidence: parseArtifactLines(formText(data, 'evidence')),
    });
    return readResponse<ProjectDeal>(
      await dealApi.terminations.$post({ param: { dealId }, json }, auth(token)),
    );
  });
}

export function useRespondTermination(
  token: string,
  dealId: string,
  terminationId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const acceptedDeliverablesSummary = formText(data, 'acceptedDeliverablesSummary');
    const finalPayoutToContractorRub = formNumber(data, 'finalPayoutToContractorRub');
    const finalRefundToCustomerRub = formNumber(data, 'finalRefundToCustomerRub');
    const ipTransferTermsNote = formText(data, 'ipTransferTermsNote');
    const comment = formText(data, 'comment');
    const json = RespondDealTerminationRequestSchema.parse({
      action: formText(data, 'action'),
      ...(acceptedDeliverablesSummary ? { acceptedDeliverablesSummary } : {}),
      ...(finalPayoutToContractorRub !== null ? { finalPayoutToContractorRub } : {}),
      ...(finalRefundToCustomerRub !== null ? { finalRefundToCustomerRub } : {}),
      ...(ipTransferTermsNote ? { ipTransferTermsNote } : {}),
      ...(comment ? { comment } : {}),
    });
    return readResponse<ProjectDeal>(
      await dealApi.terminations[':terminationId'].respond.$post(
        { param: { dealId, terminationId }, json },
        auth(token),
      ),
    );
  });
}

export function useConfirmFinancialOperation(
  token: string,
  dealId: string,
  operationId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const partnerReference = formText(data, 'partnerReference');
    const failureReason = formText(data, 'failureReason');
    const json = ConfirmFinancialOperationRequestSchema.parse({
      status: formText(data, 'status'),
      ...(partnerReference ? { partnerReference } : {}),
      ...(failureReason ? { failureReason } : {}),
    });
    return readResponse<ProjectDeal>(
      await dealApi['financial-operations'][':operationId'].confirm.$post(
        { param: { dealId, operationId }, json },
        auth(token),
      ),
    );
  });
}

export function useUnilateralAcceptance(
  token: string,
  dealId: string,
  stageId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const json = CuratorUnilateralAcceptanceRequestSchema.parse({
      regulationBasisNote: formText(data, 'regulationBasisNote'),
      launchedInProduction: data.get('launchedInProduction') !== null,
    });
    return readResponse<ProjectDeal>(
      await curatorDealsApi.stages[':stageId']['unilateral-acceptance'].$post(
        { param: { dealId, stageId }, json },
        auth(token),
      ),
    );
  });
}

export function useUpdateCasePublicity(
  token: string,
  dealId: string,
  invalidateKeys: ReadonlyArray<QueryKey>,
) {
  return useDealFlowMutation(invalidateKeys, async (data: FormData) => {
    const json = UpdateCasePublicityRequestSchema.parse({
      publicity: formText(data, 'publicity'),
    });
    return readResponse<ProjectDeal>(
      await dealApi['case-publicity'].$post({ param: { dealId }, json }, auth(token)),
    );
  });
}

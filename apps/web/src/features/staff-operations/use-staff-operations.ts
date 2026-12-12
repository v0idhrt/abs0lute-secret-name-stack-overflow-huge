import {
  type ApiError,
  type ContractorFullProfile,
  type ContractorPortfolioCase,
  CuratorReviewDealCheckpointRequestSchema,
  CuratorValidateMetricsRequestSchema,
  type CuratorWorkspaceResponse,
  type InspectConfidentialDocumentResponse,
  ManagerDecideCaseRequestSchema,
  ManagerDecideContractorRequestSchema,
  type ManagerVerificationQueueResponse,
  type ProjectDeal,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';

const manager = apiClient.api.v1.contractor.manager;
const curator = apiClient.api.v1.deals.curator;

const managerKey = (token: string) => ['staff-operations', 'manager', token] as const;
export const curatorKey = (token: string) => ['staff-operations', 'curator', token] as const;
const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body: ApiError | null = await response.json().catch(() => null);
    throw new Error(body?.error?.message || 'Не удалось выполнить запрос');
  }
  return response.json();
}

function text(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim();
}

export function useManagerQueue(token: string) {
  return useQuery({
    queryKey: managerKey(token),
    queryFn: async () =>
      readResponse<ManagerVerificationQueueResponse>(await manager.applications.$get(auth(token))),
  });
}

export function useDecideContractor(token: string, contractorId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const json = ManagerDecideContractorRequestSchema.parse({
        decision: text(data, 'decision'),
        comment: text(data, 'comment'),
      });
      return readResponse<ContractorFullProfile>(
        await manager.applications[':contractorId'].decide.$post(
          { param: { contractorId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: () => client.invalidateQueries({ queryKey: managerKey(token) }),
  });
}

export function useDecideCase(token: string, contractorId: string, caseId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const verifiedFacts = text(data, 'verifiedFacts')
        .split('\n')
        .map((fact) => fact.trim())
        .filter(Boolean);
      const completionStatus = text(data, 'completionStatus');
      const json = ManagerDecideCaseRequestSchema.parse({
        decision: text(data, 'decision'),
        comment: text(data, 'comment'),
        ...(verifiedFacts.length > 0 ? { verifiedFacts } : {}),
        ...(completionStatus ? { completionStatus } : {}),
      });
      return readResponse<ContractorPortfolioCase>(
        await manager.cases[':contractorId'][':caseId'].decide.$post(
          { param: { contractorId, caseId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: () => client.invalidateQueries({ queryKey: managerKey(token) }),
  });
}

export function useInspectDocument(
  token: string,
  contractorId: string,
  caseId: string,
  documentId: string,
) {
  return useMutation({
    mutationFn: async () =>
      readResponse<InspectConfidentialDocumentResponse>(
        await manager.documents[':contractorId'][':caseId'][':documentId'].$get(
          { param: { contractorId, caseId, documentId } },
          auth(token),
        ),
      ),
  });
}

export function useCuratorQueue(token: string) {
  return useQuery({
    queryKey: curatorKey(token),
    queryFn: async () =>
      readResponse<CuratorWorkspaceResponse>(await curator.queue.$get(auth(token))),
  });
}

export function useCheckpoint(token: string, dealId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const faultParty = text(data, 'faultParty');
      const delayReasonCode = text(data, 'delayReasonCode');
      const stageId = text(data, 'stageId');
      const resolutionOutcome = text(data, 'resolutionOutcome');
      const violationId = text(data, 'violationId');
      const violationSeverity = text(data, 'violationSeverity');
      const json = CuratorReviewDealCheckpointRequestSchema.parse({
        action: text(data, 'action'),
        ...(faultParty ? { faultParty } : {}),
        ...(delayReasonCode ? { delayReasonCode } : {}),
        ...(stageId ? { stageId } : {}),
        ...(resolutionOutcome ? { resolutionOutcome } : {}),
        ...(violationId ? { violationId } : {}),
        ...(violationSeverity ? { violationSeverity } : {}),
        ...(data.has('publiclyDisclosable') ? { publiclyDisclosable: true } : {}),
        comment: text(data, 'comment'),
      });
      return readResponse<ProjectDeal>(
        await curator.deals[':dealId'].checkpoint.$post({ param: { dealId }, json }, auth(token)),
      );
    },
    onSuccess: () => client.invalidateQueries({ queryKey: curatorKey(token) }),
  });
}

export function useValidateMetrics(token: string, dealId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const json = CuratorValidateMetricsRequestSchema.parse({
        decision: text(data, 'decision'),
        comment: text(data, 'comment'),
      });
      return readResponse<ProjectDeal>(
        await curator.deals[':dealId']['validate-metrics'].$post(
          { param: { dealId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: () => client.invalidateQueries({ queryKey: curatorKey(token) }),
  });
}

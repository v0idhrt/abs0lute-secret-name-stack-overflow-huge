import type {
  CollaborationProposal,
  ContractorCatalogueQuery,
  ContractorWorkFormat,
  CustomerProjectMarketplaceState,
  CustomerReviewCommercialProposalRequest,
  CustomerSelectCollaborationFormatRequest,
  GrantFullTzAccessRequest,
  ListContractorCatalogueResponse,
  MarkExternalCollaborationMilestoneRequest,
  MarketplaceOrder,
  ProjectCollaborationOverviewResponse,
  ResumeProjectSearchRequest,
  SuggestSafeDealInThreadRequest,
  ThreadCollaborationStateResponse,
  UpdateMarketplaceOrderLifecycleRequest,
} from '@app/shared';
import {
  CustomerReviewCommercialProposalRequestSchema,
  CustomerSelectCollaborationFormatRequestSchema,
  GrantFullTzAccessRequestSchema,
  MarkExternalCollaborationMilestoneRequestSchema,
  ResumeProjectSearchRequestSchema,
  SuggestSafeDealInThreadRequestSchema,
  UpdateMarketplaceOrderLifecycleRequestSchema,
  WithdrawCollaborationProposalRequestSchema,
} from '@app/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';
import {
  auth,
  collaborationKey,
  dealsKey,
  marketplaceKey,
  projectKey,
  readOptional,
  readResponse,
} from './use-project-matching';

const matching = apiClient.api.v1.matching;
const projectApi = matching.projects[':sessionId'];
const collaborationApi = apiClient.api.v1.collaboration;

export interface ContractorCatalogueFilters {
  q: string;
  industry: string;
  service: string;
  solutionType: string;
  technology: string;
  workFormat: ContractorWorkFormat | '';
}

export const EMPTY_CATALOGUE_FILTERS: ContractorCatalogueFilters = {
  q: '',
  industry: '',
  service: '',
  solutionType: '',
  technology: '',
  workFormat: '',
};

const catalogueKey = (token: string, sessionId: string, filters: ContractorCatalogueFilters) =>
  [...projectKey(token, sessionId), 'catalogue', filters] as const;

function buildCatalogueQuery(
  sessionId: string,
  filters: ContractorCatalogueFilters,
): ContractorCatalogueQuery {
  return {
    sessionId,
    ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
    ...(filters.industry.trim() ? { industry: filters.industry.trim() } : {}),
    ...(filters.service.trim() ? { service: filters.service.trim() } : {}),
    ...(filters.solutionType.trim() ? { solutionType: filters.solutionType.trim() } : {}),
    ...(filters.technology.trim() ? { technology: filters.technology.trim() } : {}),
    ...(filters.workFormat ? { workFormat: filters.workFormat } : {}),
  };
}

function isCollaborationOverview(value: unknown): value is ProjectCollaborationOverviewResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ProjectCollaborationOverviewResponse>;
  return (
    typeof candidate.sessionId === 'string' &&
    typeof candidate.attentionCount === 'number' &&
    Array.isArray(candidate.interactions) &&
    Array.isArray(candidate.statusHistory)
  );
}

/**
 * Unified FLOW 02 customer overview (`GET /api/v1/collaboration/projects/{sessionId}`).
 * Uses optional read so older test mocks returning 404 or legacy payloads degrade gracefully.
 */
export function useProjectCollaborationOverview(token: string, sessionId: string, enabled = true) {
  return useQuery({
    queryKey: collaborationKey(token, sessionId),
    queryFn: async () => {
      const result = await readOptional<unknown>(
        collaborationApi.projects[':sessionId'].$get({ param: { sessionId } }, auth(token)),
        null,
      );
      return isCollaborationOverview(result) ? result : null;
    },
    enabled,
    placeholderData: keepPreviousData,
    gcTime: 0,
    retry: false,
  });
}

export function useContractorCatalogue(
  token: string,
  sessionId: string,
  filters: ContractorCatalogueFilters,
  enabled = true,
) {
  return useQuery({
    queryKey: catalogueKey(token, sessionId, filters),
    queryFn: async () =>
      readResponse<ListContractorCatalogueResponse>(
        await matching.contractors.$get(
          { query: buildCatalogueQuery(sessionId, filters) },
          auth(token),
        ),
      ),
    enabled,
    placeholderData: keepPreviousData,
    gcTime: 0,
    retry: false,
  });
}

export function useWithdrawCollaborationProposal(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { proposalId: string; reason?: string }) => {
      const json = WithdrawCollaborationProposalRequestSchema.parse(
        input.reason?.trim() ? { reason: input.reason.trim() } : {},
      );
      return readResponse<CollaborationProposal>(
        await projectApi.proposals[':proposalId'].withdraw.$post(
          { param: { sessionId, proposalId: input.proposalId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: projectKey(token, sessionId), exact: true }),
        client.invalidateQueries({ queryKey: collaborationKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
      ]);
    },
  });
}

export function useUpdateMarketplaceLifecycle(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateMarketplaceOrderLifecycleRequest) => {
      const json = UpdateMarketplaceOrderLifecycleRequestSchema.parse(input);
      return readResponse<MarketplaceOrder>(
        await projectApi.marketplace.lifecycle.$post({ param: { sessionId }, json }, auth(token)),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: collaborationKey(token, sessionId) }),
      ]);
    },
  });
}

export function useSetContractorFullTzAccess(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: GrantFullTzAccessRequest) => {
      const json = GrantFullTzAccessRequestSchema.parse(input);
      return readResponse<CustomerProjectMarketplaceState>(
        await projectApi['tz-access'].$post({ param: { sessionId }, json }, auth(token)),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: collaborationKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: projectKey(token, sessionId), exact: true }),
      ]);
    },
  });
}

export function useReviewCommercialProposal(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      proposalId: string;
      action: CustomerReviewCommercialProposalRequest['action'];
      comment?: string;
    }) => {
      const json = CustomerReviewCommercialProposalRequestSchema.parse({
        action: input.action,
        ...(input.comment?.trim() ? { comment: input.comment.trim() } : {}),
      });
      return readResponse<ThreadCollaborationStateResponse>(
        await collaborationApi.proposals[':proposalId'].review.$post(
          { param: { proposalId: input.proposalId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: collaborationKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
      ]);
    },
  });
}

export function useSuggestSafeDeal(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { threadId: string; note?: string }) => {
      const json: SuggestSafeDealInThreadRequest = SuggestSafeDealInThreadRequestSchema.parse(
        input.note?.trim() ? { note: input.note.trim() } : {},
      );
      return readResponse<ThreadCollaborationStateResponse>(
        await collaborationApi.threads[':threadId']['suggest-safe-deal'].$post(
          { param: { threadId: input.threadId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: collaborationKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
      ]);
    },
  });
}

export function useSelectCollaborationFormat(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      threadId: string;
      format: CustomerSelectCollaborationFormatRequest['format'];
      allowExternalOverride?: boolean;
      note?: string;
    }) => {
      const json = CustomerSelectCollaborationFormatRequestSchema.parse({
        format: input.format,
        allowExternalOverride: input.allowExternalOverride ?? false,
        ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      });
      return readResponse<ThreadCollaborationStateResponse>(
        await collaborationApi.threads[':threadId']['select-format'].$post(
          { param: { threadId: input.threadId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: collaborationKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: dealsKey(token, sessionId) }),
      ]);
    },
  });
}

export function useMarkExternalMilestone(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      threadId: string;
      milestone: MarkExternalCollaborationMilestoneRequest['milestone'];
      note?: string;
    }) => {
      const json = MarkExternalCollaborationMilestoneRequestSchema.parse({
        milestone: input.milestone,
        ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      });
      return readResponse<ThreadCollaborationStateResponse>(
        await collaborationApi.threads[':threadId']['external-milestone'].$post(
          { param: { threadId: input.threadId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: collaborationKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: dealsKey(token, sessionId) }),
      ]);
    },
  });
}

export function useResumeProjectSearch(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: Partial<ResumeProjectSearchRequest> = {}) => {
      const json = ResumeProjectSearchRequestSchema.parse({
        reopenMarketplaceOrder: input.reopenMarketplaceOrder ?? true,
        ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      });
      return readResponse<ProjectCollaborationOverviewResponse>(
        await collaborationApi.projects[':sessionId']['resume-search'].$post(
          { param: { sessionId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: collaborationKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: dealsKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: projectKey(token, sessionId), exact: true }),
      ]);
    },
  });
}

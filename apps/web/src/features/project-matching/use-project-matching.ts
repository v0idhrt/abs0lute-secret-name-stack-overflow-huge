import type {
  ApiError,
  ConfirmDealTermsRequest,
  ContractorProfileDetailResponse,
  CounterpartyConfirmMetricsRequest,
  CreateProjectDealRequest,
  CustomerDecideBidRequest,
  CustomerProjectMarketplaceState,
  CustomerReviewDeliveryRequest,
  DealFormat,
  DesiredTimeline,
  ListProjectDealsResponse,
  MarketplaceOrder,
  OrderBid,
  OrderChatThread,
  ProjectDeal,
  ProjectMatchingResponse,
  SendCollaborationProposalsRequest,
  SendCollaborationProposalsResponse,
} from '@app/shared';
import {
  CounterpartyConfirmMetricsRequestSchema,
  CreateProjectDealRequestSchema,
  CustomerReviewDeliveryRequestSchema,
  PublishMarketplaceOrderRequestSchema,
  SendOrderChatMessageRequestSchema,
  SubmitEfficiencyMetricsRequestSchema,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiClient } from '@/core/api-client';

const matching = apiClient.api.v1.matching;
const projectApi = matching.projects[':sessionId'];
const dealsApi = apiClient.api.v1.deals;
const dealApi = dealsApi[':dealId'];
const projectKey = (token: string, sessionId: string) =>
  ['project-matching', token, sessionId] as const;
const marketplaceKey = (token: string, sessionId: string) =>
  [...projectKey(token, sessionId), 'marketplace'] as const;
const dealsKey = (token: string, sessionId: string) =>
  [...projectKey(token, sessionId), 'deals'] as const;
const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body: ApiError | null = await response.json().catch(() => null);
    throw new Error(body?.error?.message || 'Не удалось загрузить данные проекта');
  }
  return response.json();
}

async function readOptional<T>(request: Promise<Response>, fallback: T): Promise<T> {
  const response = await request;
  if (!response.ok) return fallback;
  return response.json();
}

function text(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim();
}

function amount(data: FormData, name: string) {
  const raw = text(data, name);
  return raw ? Number(raw) : null;
}

export function useProjectMatching(token: string, sessionId: string) {
  return useQuery({
    queryKey: projectKey(token, sessionId),
    queryFn: async () =>
      readResponse<ProjectMatchingResponse>(
        await projectApi.$get({ param: { sessionId } }, auth(token)),
      ),
    // При возврате с этапа 7 у того же проекта могут измениться ТЗ и примечания.
    gcTime: 0,
    refetchInterval: (query) => (query.state.data?.proposals.length ? 30_000 : false),
    select: (project) => ({
      ...project,
      recommendedContractors: [...project.recommendedContractors].sort(
        (a, b) => b.relevanceScore - a.relevanceScore,
      ),
    }),
  });
}

export function useContractorProfile(token: string, contractorId: string, sessionId: string) {
  return useQuery({
    queryKey: [...projectKey(token, sessionId), 'contractor', contractorId],
    queryFn: async () =>
      readResponse<ContractorProfileDetailResponse>(
        await matching.contractors[':contractorId'].$get(
          { param: { contractorId }, query: { sessionId } },
          auth(token),
        ),
      ),
    gcTime: 0,
  });
}

export function useSendCollaborationProposals(token: string, sessionId: string) {
  const client = useQueryClient();
  const queryKey = projectKey(token, sessionId);
  return useMutation({
    mutationFn: async (json: SendCollaborationProposalsRequest) =>
      readResponse<SendCollaborationProposalsResponse>(
        await projectApi.proposals.$post({ param: { sessionId }, json }, auth(token)),
      ),
    onSuccess: async ({ allProposals }) => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<ProjectMatchingResponse>(
        queryKey,
        (project) => project && { ...project, proposals: allProposals },
      );
    },
  });
}

/**
 * Order Board state for the customer project. Legacy mocks and older API builds
 * may not know the route (404), so the panel degrades to an empty state instead
 * of failing the whole matching workspace.
 */
export function useProjectMarketplace(token: string, sessionId: string, enabled = true) {
  return useQuery({
    queryKey: marketplaceKey(token, sessionId),
    queryFn: () =>
      readOptional<CustomerProjectMarketplaceState>(
        projectApi.marketplace.$get({ param: { sessionId } }, auth(token)),
        { order: null, bids: [], threads: [] },
      ),
    enabled,
    gcTime: 0,
    retry: false,
  });
}

/** Deals attached to the project session; gracefully empty when unavailable (404). */
export function useProjectDeals(token: string, sessionId: string, enabled = true) {
  return useQuery({
    queryKey: dealsKey(token, sessionId),
    queryFn: () =>
      readOptional<ListProjectDealsResponse>(dealsApi.$get({ query: { sessionId } }, auth(token)), {
        deals: [],
      }),
    enabled,
    gcTime: 0,
    retry: false,
  });
}

export function usePublishMarketplace(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const json = PublishMarketplaceOrderRequestSchema.parse({
        hideCompanyName: data.get('hideCompanyName') === 'on',
        hideWebsite: data.get('hideWebsite') === 'on',
      });
      return readResponse<MarketplaceOrder>(
        await projectApi.marketplace.$post({ param: { sessionId }, json }, auth(token)),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) });
    },
  });
}

export function useDecideBid(token: string, sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      bidId: string;
      decision: CustomerDecideBidRequest['decision'];
      message?: string;
    }) =>
      readResponse<OrderBid>(
        await projectApi.bids[':bidId'].decide.$post(
          {
            param: { sessionId, bidId: input.bidId },
            json: {
              decision: input.decision,
              ...(input.message ? { message: input.message } : {}),
            },
          },
          auth(token),
        ),
      ),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: projectKey(token, sessionId), exact: true }),
      ]);
    },
  });
}

export function useSendThreadMessage(token: string, sessionId: string, threadId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const json = SendOrderChatMessageRequestSchema.parse({ body: text(data, 'body') });
      return readResponse<OrderChatThread>(
        await matching.threads[':threadId'].messages.$post(
          { param: { threadId }, json },
          auth(token),
        ),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) });
    },
  });
}

export function useCreateProjectDeal(token: string, sessionId: string, thread: OrderChatThread) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const json: CreateProjectDealRequest = CreateProjectDealRequestSchema.parse({
        sessionId,
        contractorId: thread.contractorId,
        threadId: thread.id,
        sourceOrderId: thread.orderId,
        sourceProposalId: thread.proposalId,
        sourceBidId: thread.bidId,
        format: text(data, 'format') as DealFormat,
        agreedCostRub: amount(data, 'agreedCostRub'),
        agreedTimelineDays: amount(data, 'agreedTimelineDays'),
        expectedResultSummary: text(data, 'expectedResultSummary'),
      });
      return readResponse<ProjectDeal>(await dealsApi.$post({ json }, auth(token)));
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: dealsKey(token, sessionId) }),
        client.invalidateQueries({ queryKey: marketplaceKey(token, sessionId) }),
      ]);
    },
  });
}

export function useConfirmTerms(token: string, sessionId: string, dealId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const json: ConfirmDealTermsRequest = {
        action: text(data, 'action') === 'cancel' ? 'cancel' : 'confirm',
      };
      return readResponse<ProjectDeal>(
        await dealApi['confirm-terms'].$post({ param: { dealId }, json }, auth(token)),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: dealsKey(token, sessionId) });
    },
  });
}

export function useReservePayment(token: string, sessionId: string, dealId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      readResponse<ProjectDeal>(
        await dealApi['reserve-payment'].$post({ param: { dealId }, json: {} }, auth(token)),
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: dealsKey(token, sessionId) });
    },
  });
}

export function useReviewDelivery(token: string, sessionId: string, dealId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const comment = text(data, 'comment');
      const json: CustomerReviewDeliveryRequest = CustomerReviewDeliveryRequestSchema.parse({
        decision: text(data, 'decision'),
        ...(comment ? { comment } : {}),
        launchedInProduction: data.get('launchedInProduction') !== null,
      });
      return readResponse<ProjectDeal>(
        await dealApi['review-delivery'].$post({ param: { dealId }, json }, auth(token)),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: dealsKey(token, sessionId) });
    },
  });
}

export function useSubmitMetrics(token: string, sessionId: string, deal: ProjectDeal) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const measurements = deal.metrics
        .map((metric) => {
          const period = text(data, `period-${metric.id}`);
          const measuredAfterValue = amount(data, `value-${metric.id}`);
          return period
            ? {
                metricId: metric.id,
                measuredAfterValue,
                measuredAfterPeriodLabel: period,
              }
            : null;
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);
      if (measurements.length === 0) {
        throw new Error('Укажите период хотя бы для одной метрики');
      }
      const json = SubmitEfficiencyMetricsRequestSchema.parse({
        measurements,
        monthlyOperatingCostRub: amount(data, 'monthlyOperatingCostRub'),
        confirmedMonthlyMonetaryBenefitRub: amount(data, 'confirmedMonthlyMonetaryBenefitRub'),
      });
      return readResponse<ProjectDeal>(
        await dealApi.metrics.submit.$post({ param: { dealId: deal.id }, json }, auth(token)),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: dealsKey(token, sessionId) });
    },
  });
}

export function useConfirmMetrics(token: string, sessionId: string, dealId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (data: FormData) => {
      const comment = text(data, 'comment');
      const json: CounterpartyConfirmMetricsRequest = CounterpartyConfirmMetricsRequestSchema.parse(
        {
          decision: text(data, 'decision'),
          ...(comment ? { comment } : {}),
        },
      );
      return readResponse<ProjectDeal>(
        await dealApi.metrics.confirm.$post({ param: { dealId }, json }, auth(token)),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: dealsKey(token, sessionId) });
    },
  });
}

export function useContractorSelection(token: string, project: ProjectMatchingResponse) {
  const send = useSendCollaborationProposals(token, project.sessionId);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [selectedContractorIds, setIds] = useState<string[]>([]);
  const [coverLetter, setCoverLetter] = useState('');
  const [desiredTimeline, setTimeline] = useState<DesiredTimeline>(project.desiredTimeline);
  const [budget, setBudget] = useState(project.definedBudgetRub?.toString() ?? '');
  const toggle = (id: string) => {
    setIds((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
    send.reset();
  };
  const submit = () => {
    send.mutate(
      {
        contractorIds: selectedContractorIds,
        desiredTimeline,
        definedBudgetRub: budget === '' ? null : Number(budget),
        ...(coverLetter.trim() ? { coverLetter: coverLetter.trim() } : {}),
      },
      {
        onSuccess: () => {
          setIds([]);
          setCoverLetter('');
          setProfileId(null);
        },
      },
    );
  };
  return {
    profileId,
    setProfileId,
    selectedContractorIds,
    toggle,
    canSelect: (id: string) =>
      !send.isPending && (selectedContractorIds.length < 10 || selectedContractorIds.includes(id)),
    coverLetter,
    setCoverLetter,
    desiredTimeline,
    setTimeline,
    budget,
    setBudget,
    submit,
    isPending: send.isPending,
    error: send.error,
    isSuccess: send.isSuccess,
  };
}

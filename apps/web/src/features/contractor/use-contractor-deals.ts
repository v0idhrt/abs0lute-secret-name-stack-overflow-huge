import {
  ConfirmDealTermsRequestSchema,
  CounterpartyConfirmMetricsRequestSchema,
  CreateProjectDealRequestSchema,
  DeliverDealWorkRequestSchema,
  type ListCooperationHistoryResponse,
  type ListProjectDealsResponse,
  type OrderChatThread,
  type ProjectDeal,
  ProposeSafeDealOfferRevisionRequestSchema,
  RequestDeadlineChangeRequestSchema,
  SubmitEfficiencyMetricsRequestSchema,
} from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';
import { amount, auth, read, useAction, value, workspaceKey } from './rpc';

const deals = apiClient.api.v1.deals;
const deal = deals[':dealId'];

export function useDeals(token: string) {
  return useQuery({
    queryKey: workspaceKey(token, 'deals'),
    queryFn: () => read<ListProjectDealsResponse>(deals.$get({ query: {} }, auth(token))),
  });
}

export function useContractorCooperationHistory(token: string) {
  return useQuery({
    queryKey: workspaceKey(token, 'cooperation-history'),
    queryFn: () =>
      read<ListCooperationHistoryResponse>(deals['cooperation-history'].$get({}, auth(token))),
    retry: false,
  });
}

export function splitContractorDeals(
  allDeals: ReadonlyArray<ProjectDeal> | undefined,
  history: ListCooperationHistoryResponse | undefined,
): { primaryDeals: ProjectDeal[]; repeatDeals: ProjectDeal[] } {
  const byId = new Map<string, ProjectDeal>();
  for (const item of allDeals ?? []) {
    byId.set(item.id, item);
  }
  for (const item of history?.primaryDeals ?? []) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  const repeatIds = new Set<string>();
  for (const item of history?.repeatDeals ?? []) {
    repeatIds.add(item.id);
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }

  const primaryDeals: ProjectDeal[] = [];
  const repeatDeals: ProjectDeal[] = [];

  for (const item of byId.values()) {
    if (item.isRepeatCollaboration === true || repeatIds.has(item.id)) {
      repeatDeals.push(item);
    } else {
      primaryDeals.push(item);
    }
  }

  return { primaryDeals, repeatDeals };
}
export function useCreateDeal(token: string, thread: OrderChatThread) {
  return useAction(
    token,
    async (data) => {
      const json = CreateProjectDealRequestSchema.parse({
        threadId: thread.id,
        sessionId: thread.sessionId,
        contractorId: thread.contractorId,
        sourceOrderId: thread.orderId,
        sourceProposalId: thread.proposalId,
        sourceBidId: thread.bidId,
        format: value(data, 'format'),
        agreedCostRub: amount(data, 'agreedCostRub'),
        agreedTimelineDays: amount(data, 'agreedTimelineDays'),
        expectedResultSummary: value(data, 'expectedResultSummary'),
      });
      return read(deals.$post({ json }, auth(token)));
    },
    'deals',
    'cooperation-history',
    'threads',
    'bids',
  );
}
export function useConfirmTerms(token: string, dealId: string) {
  return useAction(
    token,
    async (data) => {
      const json = ConfirmDealTermsRequestSchema.parse(Object.fromEntries(data));
      return read(deal['confirm-terms'].$post({ param: { dealId }, json }, auth(token)));
    },
    'deals',
    'cooperation-history',
    'threads',
  );
}
export function useOffer(token: string, dealId: string) {
  return useAction(
    token,
    async (data) => {
      const json = ProposeSafeDealOfferRevisionRequestSchema.parse({
        ...Object.fromEntries(data),
        costRub: amount(data, 'costRub'),
        timelineDays: amount(data, 'timelineDays'),
        observationWindowDays: amount(data, 'observationWindowDays'),
      });
      return read(deal['offer-revisions'].$post({ param: { dealId }, json }, auth(token)));
    },
    'deals',
    'cooperation-history',
    'threads',
  );
}
export function useDeadline(token: string, dealId: string) {
  return useAction(
    token,
    async (data) => {
      const json = RequestDeadlineChangeRequestSchema.parse({
        ...Object.fromEntries(data),
        addDays: amount(data, 'addDays'),
      });
      return read(deal['deadline-changes'].$post({ param: { dealId }, json }, auth(token)));
    },
    'deals',
    'cooperation-history',
  );
}
export function useDeliver(token: string, dealId: string) {
  return useAction(
    token,
    async (data) => {
      const json = DeliverDealWorkRequestSchema.parse(Object.fromEntries(data));
      return read(deal.deliver.$post({ param: { dealId }, json }, auth(token)));
    },
    'deals',
    'cooperation-history',
    'threads',
  );
}

export function useMeasurements(token: string, project: ProjectDeal) {
  return useAction(
    token,
    async (data) => {
      const measurements = project.metrics
        .map(({ id }) => ({
          metricId: id,
          measuredAfterValue: amount(data, `value-${id}`),
          measuredAfterPeriodLabel: value(data, `period-${id}`),
          comparableConditionsNote: value(data, `note-${id}`) || null,
          evidenceKind: value(data, `kind-${id}`) || undefined,
          evidenceTitle: value(data, `title-${id}`) || undefined,
          evidenceSummary: value(data, `summary-${id}`) || undefined,
        }))
        .filter(
          (m) =>
            m.measuredAfterValue !== null ||
            m.measuredAfterPeriodLabel ||
            m.evidenceTitle ||
            m.evidenceSummary ||
            m.evidenceKind ||
            m.comparableConditionsNote,
        );
      for (const item of measurements) {
        if (!item.measuredAfterPeriodLabel) throw new Error('Укажите период для каждого замера');
        if (
          (item.evidenceKind || item.evidenceTitle || item.evidenceSummary) &&
          !(item.evidenceKind && item.evidenceTitle && item.evidenceSummary)
        )
          throw new Error('Укажите вид, название и описание доказательства');
      }
      if (!measurements.length) throw new Error('Добавьте хотя бы один замер и период наблюдения');
      const json = SubmitEfficiencyMetricsRequestSchema.parse({
        measurements,
        monthlyOperatingCostRub: amount(data, 'monthlyOperatingCostRub'),
        confirmedMonthlyMonetaryBenefitRub: amount(data, 'confirmedMonthlyMonetaryBenefitRub'),
      });
      return read(deal.metrics.submit.$post({ param: { dealId: project.id }, json }, auth(token)));
    },
    'deals',
    'profile',
  );
}
export function useConfirmMetrics(token: string, dealId: string) {
  return useAction(
    token,
    async (data) => {
      const json = CounterpartyConfirmMetricsRequestSchema.parse(Object.fromEntries(data));
      return read(deal.metrics.confirm.$post({ param: { dealId }, json }, auth(token)));
    },
    'deals',
    'profile',
  );
}

export function availableActions(project: ProjectDeal) {
  const status = project.safeDealStatus;
  const external = project.externalStatus;
  const active = status === 'in_progress' || status === 'returned_for_rework';
  const customerMetrics = project.metrics.some(
    (m) => m.submittedByRole === 'customer' && !m.counterpartyConfirmed,
  );
  return {
    terms:
      external === 'pending_confirmation' ||
      status === 'negotiating_terms' ||
      status === 'terms_agreed',
    deadline: active,
    deliver: active || external === 'agreed' || external === 'in_progress',
    submit:
      !customerMetrics &&
      (status === 'awaiting_efficiency_evaluation' ||
        status === 'awaiting_customer_action' ||
        status === 'accepted' ||
        status === 'completed' ||
        project.metrics.some((m) => m.validationStatus === 'needs_clarification')),
    confirm: customerMetrics && status === 'metrics_submitted',
  };
}

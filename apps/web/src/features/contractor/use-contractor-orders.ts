import {
  type ListExecutorProposalsResponse,
  type ListMarketplaceOrdersResponse,
  type ListMyBidsResponse,
  type ListOrderChatThreadsResponse,
  RespondCollaborationProposalRequestSchema,
  SendOrderChatMessageRequestSchema,
  SubmitOrderBidRequestSchema,
  UpdateOrderBidEstimateRequestSchema,
} from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiClient } from '@/core/api-client';
import { amount, auth, list, read, useAction, value, workspaceKey } from './rpc';

const matching = apiClient.api.v1.matching;
export function useMarketplace(token: string) {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const orders = useQuery({
    queryKey: [...workspaceKey(token, 'orders'), filters],
    queryFn: () =>
      read<ListMarketplaceOrdersResponse>(
        matching.marketplace.orders.$get({ query: filters }, auth(token)),
      ),
  });
  function apply(data: FormData) {
    const entries: Record<string, string> = {};
    for (const [key, raw] of data)
      if (typeof raw === 'string' && raw.trim()) entries[key] = raw.trim();
    setFilters(entries);
  }
  return { orders, apply };
}
export function useBids(token: string) {
  return useQuery({
    queryKey: workspaceKey(token, 'bids'),
    queryFn: () => read<ListMyBidsResponse>(matching.executor.bids.$get({}, auth(token))),
  });
}
export function useProposals(token: string) {
  return useQuery({
    queryKey: workspaceKey(token, 'proposals'),
    queryFn: () =>
      read<ListExecutorProposalsResponse>(matching.executor.proposals.$get({}, auth(token))),
  });
}
export function useThreads(token: string) {
  return useQuery({
    queryKey: workspaceKey(token, 'threads'),
    queryFn: () => read<ListOrderChatThreadsResponse>(matching.threads.$get({}, auth(token))),
  });
}

function estimate(data: FormData) {
  const proposedTimelineDays = amount(data, 'proposedTimelineDays');
  if (!proposedTimelineDays && !value(data, 'proposedTimelineLabel'))
    throw new Error('Укажите срок в днях или опишите срок выполнения');
  return UpdateOrderBidEstimateRequestSchema.parse({
    proposedCostRub: amount(data, 'proposedCostRub'),
    costType: value(data, 'costType'),
    proposedTimelineDays,
    proposedTimelineLabel:
      value(data, 'proposedTimelineLabel') ||
      (proposedTimelineDays ? `${proposedTimelineDays} дн.` : ''),
    coverLetter: value(data, 'coverLetter') || null,
  });
}

export function useSubmitBid(token: string, orderId: string) {
  return useAction(
    token,
    async (data) => {
      const mode = value(data, 'mode');
      const attachedCaseIds = data.getAll('attachedCaseIds').map(String);
      if (attachedCaseIds.length > 5) throw new Error('Выберите не более пяти кейсов');
      const coverLetter = value(data, 'coverLetter') || null;

      if (mode === 'clarify_before_estimate') {
        const clarificationQuestions = value(data, 'clarificationQuestions');
        if (!clarificationQuestions) throw new Error('Задайте вопрос заказчику');
        const json = SubmitOrderBidRequestSchema.parse({
          mode,
          clarificationQuestions,
          attachedCaseIds,
          coverLetter,
        });
        return read(
          matching.marketplace.orders[':orderId'].bids.$post(
            { param: { orderId }, json },
            auth(token),
          ),
        );
      }

      const priceOption = value(data, 'priceOption') || 'exact';
      const timelineOption = value(data, 'timelineOption') || 'days';
      const payload: Record<string, unknown> = { mode, attachedCaseIds, coverLetter };

      if (priceOption === 'range') {
        const proposedCostMinRub = amount(data, 'proposedCostMinRub');
        const proposedCostMaxRub = amount(data, 'proposedCostMaxRub');
        if (proposedCostMinRub === null || proposedCostMaxRub === null)
          throw new Error('Укажите минимальную и максимальную стоимость');
        if (proposedCostMinRub > proposedCostMaxRub)
          throw new Error('Минимальная стоимость не может превышать максимальную');
        payload.priceOption = 'range';
        payload.proposedCostMinRub = proposedCostMinRub;
        payload.proposedCostMaxRub = proposedCostMaxRub;
        payload.costType = value(data, 'costType') || 'preliminary';
      } else if (priceOption === 'negotiable') {
        payload.priceOption = 'negotiable';
      } else {
        const proposedCostRub = amount(data, 'proposedCostRub');
        if (proposedCostRub === null) throw new Error('Укажите стоимость работ');
        payload.proposedCostRub = proposedCostRub;
        payload.costType = value(data, 'costType') || 'preliminary';
      }

      if (timelineOption === 'negotiable') {
        payload.timelineOption = 'negotiable';
      } else {
        const proposedTimelineDays = amount(data, 'proposedTimelineDays');
        const proposedTimelineLabel = value(data, 'proposedTimelineLabel');
        if (!proposedTimelineDays && !proposedTimelineLabel)
          throw new Error('Укажите срок в днях или опишите срок выполнения');
        payload.proposedTimelineDays = proposedTimelineDays;
        payload.proposedTimelineLabel =
          proposedTimelineLabel || (proposedTimelineDays ? `${proposedTimelineDays} дн.` : null);
      }

      const json = SubmitOrderBidRequestSchema.parse(payload);
      return read(
        matching.marketplace.orders[':orderId'].bids.$post(
          { param: { orderId }, json },
          auth(token),
        ),
      );
    },
    'orders',
    'bids',
    'threads',
  );
}
export function useUpdateBid(token: string, bidId: string) {
  return useAction(
    token,
    async (data) =>
      read(
        matching.bids[':bidId'].estimate.$patch(
          { param: { bidId }, json: estimate(data) },
          auth(token),
        ),
      ),
    'bids',
    'threads',
  );
}
export function useWithdrawBid(token: string, bidId: string) {
  return useAction(
    token,
    () => read(matching.bids[':bidId'].withdraw.$post({ param: { bidId } }, auth(token))),
    'bids',
    'orders',
    'threads',
  );
}
export function useAnswerProposal(token: string, proposalId: string) {
  return useAction(
    token,
    async (data) => {
      const action = value(data, 'action');
      if (
        action === 'counter_offer' &&
        (!value(data, 'proposedTimelineLabel') || amount(data, 'proposedCostRub') === null)
      )
        throw new Error('Укажите стоимость и срок');
      const json = RespondCollaborationProposalRequestSchema.parse({
        action,
        message: value(data, 'message') || undefined,
        ...(action === 'counter_offer'
          ? {
              proposedCostRub: amount(data, 'proposedCostRub'),
              proposedTimelineLabel: value(data, 'proposedTimelineLabel'),
            }
          : {}),
      });
      return read(
        matching.executor.proposals[':proposalId'].respond.$post(
          { param: { proposalId }, json },
          auth(token),
        ),
      );
    },
    'proposals',
    'threads',
  );
}
export function useSendMessage(token: string, threadId: string) {
  return useAction(
    token,
    async (data) => {
      const attachmentNames = list(data, 'attachmentNames');
      const json = SendOrderChatMessageRequestSchema.parse({
        body: value(data, 'body'),
        ...(attachmentNames.length > 0 ? { attachmentNames } : {}),
      });
      return read(
        matching.threads[':threadId'].messages.$post({ param: { threadId }, json }, auth(token)),
      );
    },
    'threads',
  );
}

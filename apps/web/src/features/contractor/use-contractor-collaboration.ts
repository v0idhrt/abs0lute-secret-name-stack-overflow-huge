import {
  type CommercialProposalVersion,
  ContractorRespondCollaborationFormatRequestSchema,
  CreateCommercialProposalRequestSchema,
  MarkExternalCollaborationMilestoneRequestSchema,
  SuggestSafeDealInThreadRequestSchema,
  type ThreadCollaborationStateResponse,
  WithdrawCommercialProposalRequestSchema,
} from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';
import { amount, auth, list, read, useAction, value, workspaceKey } from './rpc';

const collaboration = apiClient.api.v1.collaboration;

export function useThreadCollaboration(token: string, threadId: string) {
  return useQuery({
    queryKey: [...workspaceKey(token, 'collaboration'), threadId],
    queryFn: async (): Promise<ThreadCollaborationStateResponse | null> => {
      const response = await collaboration.threads[':threadId'].$get(
        { param: { threadId } },
        auth(token),
      );
      if (!response.ok) return null;
      return (await response.json()) as ThreadCollaborationStateResponse;
    },
  });
}

export function useSuggestSafeDeal(token: string, threadId: string) {
  return useAction(
    token,
    async (data) => {
      const json = SuggestSafeDealInThreadRequestSchema.parse({
        note: value(data, 'note') || undefined,
      });
      return read<ThreadCollaborationStateResponse>(
        collaboration.threads[':threadId']['suggest-safe-deal'].$post(
          { param: { threadId }, json },
          auth(token),
        ),
      );
    },
    'collaboration',
    'threads',
  );
}

function oneTimeExpenses(data: FormData) {
  if (value(data, 'additionalExpensesState') !== 'specified') return [];
  const title = value(data, 'oneTimeTitle');
  const amountLabel = value(data, 'oneTimeAmountLabel');
  return title && amountLabel ? [{ title, amountLabel }] : [];
}

function recurringExpenses(data: FormData) {
  if (value(data, 'additionalExpensesState') !== 'specified') return [];
  const title = value(data, 'recurringTitle');
  const amountLabel = value(data, 'recurringAmountLabel');
  const periodicity = value(data, 'recurringPeriodicity');
  return title && amountLabel && periodicity ? [{ title, amountLabel, periodicity }] : [];
}

export function useCreateProposal(token: string, threadId: string) {
  return useAction(
    token,
    async (data) => {
      const json = CreateCommercialProposalRequestSchema.parse({
        costRub: amount(data, 'costRub'),
        timelineDays: amount(data, 'timelineDays'),
        deliverableSummary: value(data, 'deliverableSummary'),
        startConditions: data.getAll('startConditions').map(String),
        customStartCondition: value(data, 'customStartCondition') || null,
        proposedApproach: value(data, 'proposedApproach') || null,
        additionalExpensesState: value(data, 'additionalExpensesState') || 'none',
        oneTimeExpenses: oneTimeExpenses(data),
        recurringExpenses: recurringExpenses(data),
        scopeLimitations: value(data, 'scopeLimitations') || null,
        customerObligations: value(data, 'customerObligations') || null,
        attachmentNames: list(data, 'attachmentNames'),
      });
      return read<CommercialProposalVersion>(
        collaboration.threads[':threadId'].proposals.$post(
          { param: { threadId }, json },
          auth(token),
        ),
      );
    },
    'collaboration',
    'threads',
  );
}

export function useWithdrawProposal(token: string, proposalId: string) {
  return useAction(
    token,
    async (data) => {
      const json = WithdrawCommercialProposalRequestSchema.parse({
        reason: value(data, 'reason') || undefined,
      });
      return read<CommercialProposalVersion>(
        collaboration.proposals[':proposalId'].withdraw.$post(
          { param: { proposalId }, json },
          auth(token),
        ),
      );
    },
    'collaboration',
    'threads',
  );
}

export function useRespondFormat(
  token: string,
  threadId: string,
  proposedFormat?: 'external' | 'safe_deal',
) {
  return useAction(
    token,
    async (data) => {
      const action = value(data, 'action');
      const json = ContractorRespondCollaborationFormatRequestSchema.parse({
        action,
        ...(action === 'propose_other_format' && proposedFormat ? { proposedFormat } : {}),
        note: value(data, 'note') || undefined,
      });
      return read<ThreadCollaborationStateResponse>(
        collaboration.threads[':threadId']['confirm-format'].$post(
          { param: { threadId }, json },
          auth(token),
        ),
      );
    },
    'collaboration',
    'threads',
  );
}

export function useExternalMilestone(token: string, threadId: string) {
  return useAction(
    token,
    async (data) => {
      const json = MarkExternalCollaborationMilestoneRequestSchema.parse({
        milestone: value(data, 'milestone'),
        note: value(data, 'note') || undefined,
      });
      return read<ThreadCollaborationStateResponse>(
        collaboration.threads[':threadId']['external-milestone'].$post(
          { param: { threadId }, json },
          auth(token),
        ),
      );
    },
    'collaboration',
    'threads',
  );
}

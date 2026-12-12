import type {
  ApiError,
  ContractorProfileDetailResponse,
  DesiredTimeline,
  ProjectMatchingResponse,
  SendCollaborationProposalsRequest,
  SendCollaborationProposalsResponse,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiClient } from '@/core/api-client';

const matching = apiClient.api.v1.matching;
const projectApi = matching.projects[':sessionId'];
const projectKey = (token: string, sessionId: string) =>
  ['project-matching', token, sessionId] as const;
const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body: ApiError | null = await response.json().catch(() => null);
    throw new Error(body?.error?.message || 'Не удалось загрузить данные проекта');
  }
  return response.json();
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

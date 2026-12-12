import type {
  AssignExpertRequestInput,
  CreateExpertQuestionsInput,
  ExpertMessagesFeedResponse,
  ExpertProfile,
  ExpertRequest,
  ExpertWorkCardResponse,
  ListExpertQueueQuery,
  ListExpertQueueResponse,
  ManageExpertAdmissionRequest,
  MarkExpertUnavailableInput,
  PublishExpertConclusionInput,
  ReturnExpertRequestToQueueInput,
  SaveExpertWorkDraftInput,
  SendExpertMessageInput,
  UpdateMyExpertProfileRequest,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';

const expertApi = apiClient.api.v1.expert;

const workspaceKey = (token: string) => ['expert-workspace', token] as const;
const expertAuth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function readResponse<T>(response: Promise<Response>): Promise<T> {
  const resolved = await response;
  if (!resolved.ok) {
    const body: { error?: { message?: string } } | null = await resolved.json().catch(() => null);
    throw new Error(body?.error?.message || 'Не удалось выполнить запрос');
  }
  return resolved.json();
}

export const expertWorkspaceKeys = {
  queue: (token: string, filters: ListExpertQueueQuery) =>
    [...workspaceKey(token), 'queue', filters] as const,
  workCard: (token: string, requestId: string) =>
    [...workspaceKey(token), 'work-card', requestId] as const,
  request: (token: string, requestId: string) =>
    [...workspaceKey(token), 'request', requestId] as const,
  messages: (token: string) => [...workspaceKey(token), 'messages'] as const,
  myProfile: (token: string) => [...workspaceKey(token), 'my-profile'] as const,
  profiles: (token: string) => [...workspaceKey(token), 'profiles'] as const,
};

export function useExpertQueue(token: string, filters: ListExpertQueueQuery = {}) {
  return useQuery({
    queryKey: expertWorkspaceKeys.queue(token, filters),
    queryFn: () =>
      readResponse<ListExpertQueueResponse>(
        expertApi.queue.$get({ query: filters }, expertAuth(token)),
      ),
    enabled: token.length > 0,
  });
}

export function useExpertWorkCard(token: string, requestId: string) {
  return useQuery({
    queryKey: expertWorkspaceKeys.workCard(token, requestId),
    queryFn: () =>
      readResponse<ExpertWorkCardResponse>(
        expertApi.requests[':requestId']['work-card'].$get(
          { param: { requestId } },
          expertAuth(token),
        ),
      ),
    enabled: token.length > 0 && requestId.length > 0,
  });
}

export function useExpertRequest(token: string, requestId: string) {
  return useQuery({
    queryKey: expertWorkspaceKeys.request(token, requestId),
    queryFn: () =>
      readResponse<ExpertRequest>(
        expertApi.requests[':requestId'].$get({ param: { requestId } }, expertAuth(token)),
      ),
    enabled: token.length > 0 && requestId.length > 0,
  });
}

export function useSaveExpertWorkDraft(token: string, requestId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveExpertWorkDraftInput) =>
      readResponse<ExpertWorkCardResponse>(
        expertApi.requests[':requestId']['work-draft'].$put(
          { param: { requestId }, json: input },
          expertAuth(token),
        ),
      ),
    onSuccess: (data) => {
      client.setQueryData(expertWorkspaceKeys.workCard(token, requestId), data);
      return client.invalidateQueries({ queryKey: workspaceKey(token) });
    },
  });
}

export function useCreateExpertQuestions(token: string, requestId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateExpertQuestionsInput) =>
      readResponse<ExpertRequest>(
        expertApi.requests[':requestId'].questions.$post(
          { param: { requestId }, json: input },
          expertAuth(token),
        ),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: workspaceKey(token) }),
  });
}

export function useReturnExpertRequestToQueue(token: string, requestId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ReturnExpertRequestToQueueInput) =>
      readResponse<ExpertRequest>(
        expertApi.requests[':requestId']['return-to-queue'].$post(
          { param: { requestId }, json: input },
          expertAuth(token),
        ),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: workspaceKey(token) }),
  });
}

export function usePublishExpertConclusion(token: string, requestId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: PublishExpertConclusionInput) =>
      readResponse<ExpertRequest>(
        expertApi.requests[':requestId'].conclusions.$post(
          { param: { requestId }, json: input },
          expertAuth(token),
        ),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: workspaceKey(token) }),
  });
}

export function useWithdrawExpertConclusion(token: string, requestId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { conclusionId: string; reason: string }) =>
      readResponse<ExpertRequest>(
        expertApi.requests[':requestId'].conclusions[':conclusionId'].withdraw.$post(
          {
            param: { requestId, conclusionId: input.conclusionId },
            json: { reason: input.reason },
          },
          expertAuth(token),
        ),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: workspaceKey(token) }),
  });
}

export function useExpertMessagesFeed(token: string) {
  return useQuery({
    queryKey: expertWorkspaceKeys.messages(token),
    queryFn: () =>
      readResponse<ExpertMessagesFeedResponse>(expertApi.messages.$get({}, expertAuth(token))),
    enabled: token.length > 0,
  });
}

export function useSendExpertWorkspaceMessage(token: string, requestId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SendExpertMessageInput) =>
      expertApi.requests[':requestId'].messages.$post(
        { param: { requestId }, json: input },
        expertAuth(token),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: expertWorkspaceKeys.messages(token) }),
  });
}

export function useMyExpertProfile(token: string) {
  return useQuery({
    queryKey: expertWorkspaceKeys.myProfile(token),
    queryFn: () => readResponse<ExpertProfile>(expertApi.me.profile.$get({}, expertAuth(token))),
    enabled: token.length > 0,
  });
}

export function useUpdateMyExpertProfile(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateMyExpertProfileRequest) =>
      readResponse<ExpertProfile>(expertApi.me.profile.$put({ json: input }, expertAuth(token))),
    onSuccess: (data) => {
      client.setQueryData(expertWorkspaceKeys.myProfile(token), data);
    },
  });
}

export function useAssignExpertToRequest(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (
      input: AssignExpertRequestInput & {
        requestId: string;
      },
    ) => {
      const { requestId, ...json } = input;
      return readResponse<ExpertRequest>(
        expertApi.requests[':requestId'].assign.$post(
          { param: { requestId }, json },
          expertAuth(token),
        ),
      );
    },
    onSuccess: () => client.invalidateQueries({ queryKey: workspaceKey(token) }),
  });
}

export function useMarkExpertUnavailable(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: MarkExpertUnavailableInput & { requestId: string }) => {
      const { requestId, ...json } = input;
      return readResponse<ExpertRequest>(
        expertApi.requests[':requestId'].unavailable.$post(
          { param: { requestId }, json },
          expertAuth(token),
        ),
      );
    },
    onSuccess: () => client.invalidateQueries({ queryKey: workspaceKey(token) }),
  });
}

export function useAllExpertProfiles(token: string) {
  return useQuery({
    queryKey: expertWorkspaceKeys.profiles(token),
    queryFn: () => readResponse<ExpertProfile[]>(expertApi.profiles.$get({}, expertAuth(token))),
    enabled: token.length > 0,
  });
}

export function useManageExpertAdmission(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ManageExpertAdmissionRequest & { expertUserId: string }) => {
      const { expertUserId, ...json } = input;
      return readResponse<ExpertProfile>(
        expertApi.profiles[':expertUserId'].admission.$patch(
          { param: { expertUserId }, json },
          expertAuth(token),
        ),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: expertWorkspaceKeys.profiles(token) }),
        client.invalidateQueries({ queryKey: workspaceKey(token) }),
      ]);
    },
  });
}

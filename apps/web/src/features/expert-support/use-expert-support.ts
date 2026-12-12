import type {
  AddExpertRequestMaterialsInput,
  AnswerExpertQuestionInput,
  ApiError,
  CancelExpertRequestInput,
  CreateOrOpenExpertRequestResponse,
  CreateOrUpdateExpertRequestInput,
  CustomerConclusionDecisionInput,
  CustomerConclusionDecisionResponse,
  ExpertRequest,
  ExpertRequestMessage,
  ListProjectExpertRequestsResponse,
  SendExpertMessageInput,
  UpdateContractorConclusionSharingInput,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';

const expertApi = apiClient.api.v1.expert;
const requestApi = expertApi.requests[':requestId'];

export function getProjectExpertRequestsQueryKey(token: string | null, sessionId: string | null) {
  return ['expert-support', 'project', token, sessionId] as const;
}

function getAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
  };
}

function requireToken(token: string | null): string {
  if (!token) {
    throw new Error('Требуется авторизация');
  }
  return token;
}

function requireSessionId(sessionId: string | null): string {
  if (!sessionId) {
    throw new Error('Проект диагностики не выбран');
  }
  return sessionId;
}

async function extractApiErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as Partial<ApiError> | null;
    const message = body?.error?.message;
    if (typeof message === 'string' && message.trim().length > 0) {
      return message;
    }
  } catch {
    // Fallback to generic error when response is not JSON
  }
  return 'Ошибка запроса экспертного сопровождения';
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }
  return (await response.json()) as T;
}

async function fetchProjectExpertRequests(
  token: string,
  sessionId: string,
): Promise<ListProjectExpertRequestsResponse> {
  const response = await expertApi.projects[':sessionId'].requests.$get(
    { param: { sessionId } },
    { headers: getAuthHeaders(token) },
  );
  return readJson<ListProjectExpertRequestsResponse>(response);
}

export function useProjectExpertRequests(
  token: string | null,
  sessionId: string | null,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: getProjectExpertRequestsQueryKey(token, sessionId),
    queryFn: () => fetchProjectExpertRequests(requireToken(token), requireSessionId(sessionId)),
    enabled: Boolean(token && sessionId && (options?.enabled ?? true)),
    retry: false,
  });
}

export type SubmitExpertRequestVariables = Omit<CreateOrUpdateExpertRequestInput, 'sessionId'> & {
  sessionId?: string;
};

export function useSubmitExpertRequest(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: SubmitExpertRequestVariables,
    ): Promise<CreateOrOpenExpertRequestResponse> => {
      const targetSessionId = input.sessionId ?? requireSessionId(sessionId);
      const response = await expertApi.requests.$post(
        {
          json: {
            sessionId: targetSessionId,
            originStage: input.originStage ?? 'project_page',
            ...(input.aiTriggerReason !== undefined
              ? { aiTriggerReason: input.aiTriggerReason }
              : {}),
            inspectionSubjects: input.inspectionSubjects,
            reason: input.reason,
            ...(input.additionalQuestion !== undefined
              ? { additionalQuestion: input.additionalQuestion }
              : {}),
            additionalMaterials: input.additionalMaterials ?? [],
            sharedMaterialsChecklist: input.sharedMaterialsChecklist,
            dataTransferConsent: input.dataTransferConsent,
            acceptServiceTerms: input.acceptServiceTerms ?? true,
            submitImmediately: input.submitImmediately ?? true,
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<CreateOrOpenExpertRequestResponse>(response);
    },
    onSuccess: (data) => {
      const resolvedSessionId = data.request.sessionId;
      void queryClient.invalidateQueries({
        queryKey: getProjectExpertRequestsQueryKey(token, resolvedSessionId),
      });
      void queryClient.invalidateQueries({
        queryKey: ['diagnostic', 'session', token, resolvedSessionId],
      });
      void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'sessions'] });
    },
  });
}

export interface AddExpertMaterialsVariables {
  requestId: string;
  input: AddExpertRequestMaterialsInput;
}

export function useAddExpertMaterials(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      requestId,
      input,
    }: AddExpertMaterialsVariables): Promise<ExpertRequest> => {
      const response = await requestApi.materials.$post(
        {
          param: { requestId },
          json: {
            materials: input.materials,
            ...(input.comment ? { comment: input.comment } : {}),
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<ExpertRequest>(response);
    },
    onSuccess: (request) => {
      void queryClient.invalidateQueries({
        queryKey: getProjectExpertRequestsQueryKey(token, sessionId ?? request.sessionId),
      });
    },
  });
}

export interface AnswerExpertQuestionVariables {
  requestId: string;
  questionId: string;
  input: Partial<AnswerExpertQuestionInput>;
}

export function useAnswerExpertQuestion(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      requestId,
      questionId,
      input,
    }: AnswerExpertQuestionVariables): Promise<ExpertRequest> => {
      const response = await requestApi.questions[':questionId'].answer.$post(
        {
          param: { requestId, questionId },
          json: {
            ...(input.answerText !== undefined ? { answerText: input.answerText } : {}),
            ...(input.selectedOptionIds !== undefined
              ? { selectedOptionIds: input.selectedOptionIds }
              : {}),
            ...(input.numberValue !== undefined ? { numberValue: input.numberValue } : {}),
            ...(input.rangeMin !== undefined ? { rangeMin: input.rangeMin } : {}),
            ...(input.rangeMax !== undefined ? { rangeMax: input.rangeMax } : {}),
            ...(input.yesNoValue !== undefined ? { yesNoValue: input.yesNoValue } : {}),
            isUnknownAnswer: input.isUnknownAnswer ?? false,
            attachments: input.attachments ?? [],
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<ExpertRequest>(response);
    },
    onSuccess: (request) => {
      void queryClient.invalidateQueries({
        queryKey: getProjectExpertRequestsQueryKey(token, sessionId ?? request.sessionId),
      });
    },
  });
}

export interface SendExpertMessageVariables {
  requestId: string;
  input: Pick<SendExpertMessageInput, 'body'> & {
    attachments?: SendExpertMessageInput['attachments'];
  };
}

export function useSendExpertMessage(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      requestId,
      input,
    }: SendExpertMessageVariables): Promise<ExpertRequestMessage> => {
      const response = await requestApi.messages.$post(
        {
          param: { requestId },
          json: {
            body: input.body,
            attachments: input.attachments ?? [],
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<ExpertRequestMessage>(response);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: getProjectExpertRequestsQueryKey(token, sessionId),
      });
    },
  });
}

export interface CancelExpertRequestVariables {
  requestId: string;
  input?: CancelExpertRequestInput;
}

export function useCancelExpertRequest(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      requestId,
      input,
    }: CancelExpertRequestVariables): Promise<ExpertRequest> => {
      const response = await requestApi.cancel.$post(
        {
          param: { requestId },
          json: input?.reason ? { reason: input.reason } : {},
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<ExpertRequest>(response);
    },
    onSuccess: (request) => {
      const resolvedSessionId = sessionId ?? request.sessionId;
      void queryClient.invalidateQueries({
        queryKey: getProjectExpertRequestsQueryKey(token, resolvedSessionId),
      });
      void queryClient.invalidateQueries({
        queryKey: ['diagnostic', 'session', token, resolvedSessionId],
      });
      void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'sessions'] });
    },
  });
}

export interface ToggleContractorConclusionSharingVariables {
  requestId: string;
  input: UpdateContractorConclusionSharingInput;
}

export function useToggleContractorConclusionSharing(
  token: string | null,
  sessionId: string | null,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      requestId,
      input,
    }: ToggleContractorConclusionSharingVariables): Promise<ExpertRequest> => {
      const response = await requestApi['contractor-sharing'].$patch(
        {
          param: { requestId },
          json: input,
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<ExpertRequest>(response);
    },
    onSuccess: (request) => {
      void queryClient.invalidateQueries({
        queryKey: getProjectExpertRequestsQueryKey(token, sessionId ?? request.sessionId),
      });
    },
  });
}

export interface DecideExpertConclusionVariables {
  requestId: string;
  input: CustomerConclusionDecisionInput;
}

export function useDecideExpertConclusion(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      requestId,
      input,
    }: DecideExpertConclusionVariables): Promise<CustomerConclusionDecisionResponse> => {
      const response = await requestApi['conclusion-decision'].$post(
        {
          param: { requestId },
          json: {
            decision: input.decision,
            ...(input.note ? { note: input.note } : {}),
          },
        },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      return readJson<CustomerConclusionDecisionResponse>(response);
    },
    onSuccess: (data) => {
      const resolvedSessionId = sessionId ?? data.request.sessionId;
      void queryClient.invalidateQueries({
        queryKey: getProjectExpertRequestsQueryKey(token, resolvedSessionId),
      });
      void queryClient.invalidateQueries({
        queryKey: ['diagnostic', 'session', token, resolvedSessionId],
      });
      void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'sessions'] });
      void queryClient.invalidateQueries({
        queryKey: ['project-matching', token, resolvedSessionId],
      });
    },
  });
}

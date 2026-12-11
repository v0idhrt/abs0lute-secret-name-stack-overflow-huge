import type {
  ApiError,
  ConfirmDiagnosticProblemRequest,
  DiagnosticSession,
  ListDiagnosticSessionsResponse,
  StartDiagnosticSessionRequest,
  SubmitDiagnosticAnswerRequest,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';

function getDiagnosticSessionsQueryKey(token: string | null, businessRequestId?: string) {
  return ['diagnostic', 'sessions', token, businessRequestId ?? 'all'] as const;
}

function getDiagnosticSessionQueryKey(token: string | null, sessionId: string | null) {
  return ['diagnostic', 'session', token, sessionId] as const;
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
    throw new Error('Сессия диагностики не выбрана');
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
    // Fallback to default message when response body is not JSON
  }

  return 'Ошибка запроса';
}

async function fetchDiagnosticSessions(
  token: string,
  businessRequestId?: string,
): Promise<ListDiagnosticSessionsResponse> {
  const response = await apiClient.api.v1.diagnostic.sessions.$get(
    {
      query: businessRequestId ? { businessRequestId } : {},
    },
    {
      headers: getAuthHeaders(token),
    },
  );

  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }

  return (await response.json()) as ListDiagnosticSessionsResponse;
}

async function fetchDiagnosticSession(
  token: string,
  sessionId: string,
): Promise<DiagnosticSession> {
  const response = await apiClient.api.v1.diagnostic.sessions[':sessionId'].$get(
    {
      param: { sessionId },
    },
    {
      headers: getAuthHeaders(token),
    },
  );

  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }

  return (await response.json()) as DiagnosticSession;
}

export function useDiagnosticSessions(token: string | null, businessRequestId?: string) {
  return useQuery({
    queryKey: getDiagnosticSessionsQueryKey(token, businessRequestId),
    queryFn: () => fetchDiagnosticSessions(requireToken(token), businessRequestId),
    enabled: token !== null,
    retry: false,
  });
}

export function useDiagnosticSession(token: string | null, sessionId: string | null) {
  return useQuery({
    queryKey: getDiagnosticSessionQueryKey(token, sessionId),
    queryFn: () => fetchDiagnosticSession(requireToken(token), requireSessionId(sessionId)),
    enabled: Boolean(token && sessionId),
    retry: false,
  });
}

export function useStartDiagnosticSession(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: StartDiagnosticSessionRequest): Promise<DiagnosticSession> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1.diagnostic.sessions.$post(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as DiagnosticSession;
    },
    onSuccess: (session) => {
      queryClient.setQueryData(getDiagnosticSessionQueryKey(token, session.id), session);
      void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['business-profile', 'me', token] });
    },
  });
}

export function useSubmitDiagnosticAnswer(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: SubmitDiagnosticAnswerRequest): Promise<DiagnosticSession> => {
      const authToken = requireToken(token);
      const activeSessionId = requireSessionId(sessionId);
      const response = await apiClient.api.v1.diagnostic.sessions[':sessionId'].answers.$post(
        {
          param: { sessionId: activeSessionId },
          json: input,
        },
        {
          headers: getAuthHeaders(authToken),
        },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as DiagnosticSession;
    },
    onSuccess: (session) => {
      queryClient.setQueryData(getDiagnosticSessionQueryKey(token, session.id), session);
      void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['business-profile', 'me', token] });
    },
  });
}

export function useConfirmDiagnosticProblem(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: ConfirmDiagnosticProblemRequest): Promise<DiagnosticSession> => {
      const authToken = requireToken(token);
      const activeSessionId = requireSessionId(sessionId);
      const response = await apiClient.api.v1.diagnostic.sessions[':sessionId'].confirm.$post(
        {
          param: { sessionId: activeSessionId },
          json: input,
        },
        {
          headers: getAuthHeaders(authToken),
        },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as DiagnosticSession;
    },
    onSuccess: (session) => {
      queryClient.setQueryData(getDiagnosticSessionQueryKey(token, session.id), session);
      void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['business-profile', 'me', token] });
    },
  });
}

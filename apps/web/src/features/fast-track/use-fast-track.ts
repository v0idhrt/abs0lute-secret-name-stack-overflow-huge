import type {
  ApiError,
  ApproveTechnicalSpecRequest,
  BusinessDocument,
  BusinessWorkspaceResponse,
  CreateFastTrackProjectRequest,
  CreateFastTrackProjectResponse,
  DiagnosticSession,
  DiagnosticSessionSummary,
  LaunchFastTrackCollaborationRequest,
  LaunchFastTrackCollaborationResponse,
  ListCooperationHistoryResponse,
  ListDiagnosticSessionsResponse,
  SubmitFastTrackClarificationRequest,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';

const diagnosticApi = apiClient.api.v1.diagnostic;
const sessionApi = diagnosticApi.sessions[':sessionId'];
const matchingProjectApi = apiClient.api.v1.matching.projects[':sessionId'];
const dealsApi = apiClient.api.v1.deals;

const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

/**
 * Fast-Track API error that keeps the machine-readable server code so the UI can
 * explain 409 conflicts such as SELF_DEALING_FORBIDDEN or TZ_APPROVAL_REQUIRED.
 */
export class FastTrackApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'FastTrackApiError';
    this.code = code;
    this.status = status;
  }
}

async function readFastTrackResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as Partial<ApiError> | null;
    const code = body?.error?.code ?? 'REQUEST_FAILED';
    const message = body?.error?.message ?? 'Ошибка запроса Fast-Track';
    throw new FastTrackApiError(message, code, response.status);
  }
  return (await response.json()) as T;
}

function requireToken(token: string | null): string {
  if (!token) {
    throw new Error('Требуется авторизация');
  }
  return token;
}

function requireSessionId(sessionId: string | null): string {
  if (!sessionId) {
    throw new Error('Fast-Track сессия не выбрана');
  }
  return sessionId;
}

const FAST_TRACK_ERROR_MESSAGES: Record<string, string> = {
  SELF_DEALING_FORBIDDEN:
    'Нельзя предложить проект самому себе или своей организации (SELF_DEALING_FORBIDDEN)',
  TZ_APPROVAL_REQUIRED: 'Сначала утвердите актуальное ТЗ (TZ_APPROVAL_REQUIRED)',
  CONTRACTOR_NOT_ELIGIBLE: 'Допуск исполнителя не подтверждён (CONTRACTOR_NOT_ELIGIBLE)',
  CONTRACTOR_RESTRICTED:
    'У исполнителя действует блокирующее ограничение на новые приглашения (CONTRACTOR_RESTRICTED)',
  CONTRACTOR_NOT_FOUND: 'Исполнитель не найден (CONTRACTOR_NOT_FOUND)',
  CONTRACTOR_ID_REQUIRED: 'Не выбран исполнитель для Fast-Track запуска (CONTRACTOR_ID_REQUIRED)',
  INVALID_SESSION_STATE:
    'Fast-Track сессия находится в недопустимом состоянии (INVALID_SESSION_STATE)',
};

/** Turns a thrown Fast-Track error into a message that is safe to render in the UI. */
export function describeFastTrackError(error: unknown): string {
  if (error instanceof FastTrackApiError) {
    return FAST_TRACK_ERROR_MESSAGES[error.code] ?? `${error.message} (${error.code})`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'Произошла ошибка Fast-Track';
}

function sessionKey(token: string | null, sessionId: string | null) {
  return ['diagnostic', 'session', token, sessionId] as const;
}

function invalidateFastTrackQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  token: string | null,
) {
  void queryClient.invalidateQueries({ queryKey: ['diagnostic'] });
  void queryClient.invalidateQueries({ queryKey: ['project-matching'] });
  void queryClient.invalidateQueries({ queryKey: ['deals'] });
  void queryClient.invalidateQueries({ queryKey: ['collaboration'] });
  void queryClient.invalidateQueries({ queryKey: ['fast-track', 'cooperation-history', token] });
  void queryClient.invalidateQueries({ queryKey: ['customer-completed-projects', token] });
}

export function useCustomerCooperationHistory(token: string | null) {
  return useQuery({
    queryKey: ['fast-track', 'cooperation-history', token] as const,
    queryFn: async (): Promise<ListCooperationHistoryResponse> => {
      const response = await dealsApi['cooperation-history'].$get({}, auth(requireToken(token)));
      return readFastTrackResponse<ListCooperationHistoryResponse>(response);
    },
    enabled: Boolean(token),
    retry: false,
  });
}

/**
 * Fallback sources for the Fast-Track wizard when a host screen does not already
 * hold the customer's projects and S3 documents. Kept inside the feature to avoid
 * dependency cycles between the diagnostic, onboarding and matching slices.
 */
export function useFastTrackCustomerSessions(token: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['fast-track', 'customer-sessions', token] as const,
    queryFn: async (): Promise<DiagnosticSessionSummary[]> => {
      const response = await diagnosticApi.sessions.$get({ query: {} }, auth(requireToken(token)));
      const data = await readFastTrackResponse<ListDiagnosticSessionsResponse>(response);
      return data.sessions.filter((session) => session.status === 'completed');
    },
    enabled: Boolean(token) && enabled,
    retry: false,
  });
}

export function useFastTrackCustomerDocuments(token: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['fast-track', 'customer-documents', token] as const,
    queryFn: async (): Promise<BusinessDocument[]> => {
      const response = await apiClient.api.v1['business-profile'].me.$get(
        {},
        auth(requireToken(token)),
      );
      const data = await readFastTrackResponse<BusinessWorkspaceResponse>(response);
      return data.documents;
    },
    enabled: Boolean(token) && enabled,
    retry: false,
  });
}

export function useCreateFastTrackProject(token: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateFastTrackProjectRequest) => {
      const response = await diagnosticApi['fast-track'].$post(
        { json: input },
        auth(requireToken(token)),
      );
      return readFastTrackResponse<CreateFastTrackProjectResponse>(response);
    },
    onSuccess: (result) => {
      queryClient.setQueryData(sessionKey(token, result.session.id), result.session);
      invalidateFastTrackQueries(queryClient, token);
    },
  });
}

export function useSubmitFastTrackClarification(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SubmitFastTrackClarificationRequest) => {
      const response = await sessionApi['fast-track-clarify'].$post(
        { param: { sessionId: requireSessionId(sessionId) }, json: input },
        auth(requireToken(token)),
      );
      return readFastTrackResponse<DiagnosticSession>(response);
    },
    onSuccess: (session) => {
      queryClient.setQueryData(sessionKey(token, session.id), session);
      invalidateFastTrackQueries(queryClient, token);
    },
  });
}

export function useApproveFastTrackTz(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ApproveTechnicalSpecRequest) => {
      const response = await sessionApi['approve-tz'].$post(
        { param: { sessionId: requireSessionId(sessionId) }, json: input },
        auth(requireToken(token)),
      );
      return readFastTrackResponse<DiagnosticSession>(response);
    },
    onSuccess: (session) => {
      queryClient.setQueryData(sessionKey(token, session.id), session);
      invalidateFastTrackQueries(queryClient, token);
    },
  });
}

export function useLaunchFastTrackCollaboration(token: string | null, sessionId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: LaunchFastTrackCollaborationRequest) => {
      const response = await matchingProjectApi['fast-track-launch'].$post(
        { param: { sessionId: requireSessionId(sessionId) }, json: input },
        auth(requireToken(token)),
      );
      return readFastTrackResponse<LaunchFastTrackCollaborationResponse>(response);
    },
    onSuccess: () => {
      invalidateFastTrackQueries(queryClient, token);
    },
  });
}

import type {
  ApiError,
  ApproveTechnicalSpecRequest,
  ConfirmDiagnosticProblemRequest,
  DiagnosticSession,
  ExpertReviewTriggerReason,
  FocusMixedPainRequest,
  ListDiagnosticSessionsResponse,
  RequestExpertReviewInput,
  ResolveExpertReviewInput,
  StartDiagnosticSessionRequest,
  SubmitDiagnosticAnswerRequest,
  UpdateDiagnosticConfirmationDraftRequest,
  UpdateDiagnosticCustomerNoteRequest,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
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

const sessionApi = apiClient.api.v1.diagnostic.sessions[':sessionId'];

function useSessionMutation<Input>(
  token: string | null,
  sessionId: string | null,
  send: (
    request: { param: { sessionId: string }; json: Input },
    options: { headers: Record<string, string> },
  ) => Promise<Response>,
  workspaceKey?: readonly (string | null)[],
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (json: Input): Promise<DiagnosticSession> => {
      const response = await send(
        { param: { sessionId: requireSessionId(sessionId) }, json },
        { headers: getAuthHeaders(requireToken(token)) },
      );
      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }
      return (await response.json()) as DiagnosticSession;
    },
    onSuccess: (session) => {
      queryClient.setQueryData(getDiagnosticSessionQueryKey(token, session.id), session);
      void queryClient.invalidateQueries({ queryKey: ['diagnostic', 'sessions'] });
      if (workspaceKey) {
        void queryClient.invalidateQueries({ queryKey: workspaceKey });
      }
    },
  });
}

export function useSubmitDiagnosticAnswer(token: string | null, sessionId: string | null) {
  return useSessionMutation<SubmitDiagnosticAnswerRequest>(
    token,
    sessionId,
    (request, options) => sessionApi.answers.$post(request, options),
    ['business-profile', 'me', token],
  );
}

export function useConfirmDiagnosticProblem(token: string | null, sessionId: string | null) {
  return useSessionMutation<ConfirmDiagnosticProblemRequest>(
    token,
    sessionId,
    (request, options) => sessionApi.confirm.$post(request, options),
    ['business-profile', 'me', token],
  );
}

export function useUpdateDiagnosticConfirmationDraft(
  token: string | null,
  sessionId: string | null,
) {
  return useSessionMutation<UpdateDiagnosticConfirmationDraftRequest>(
    token,
    sessionId,
    (request, options) => sessionApi['confirmation-draft'].$patch(request, options),
    ['business-profile'],
  );
}

export function useReopenDiagnosticConfirmation(token: string | null, sessionId: string | null) {
  return useSessionMutation<void>(
    token,
    sessionId,
    ({ param }, options) => sessionApi['reopen-confirmation'].$post({ param }, options),
    ['business-profile'],
  );
}

export function useApproveTechnicalSpec(token: string | null, sessionId: string | null) {
  return useSessionMutation<ApproveTechnicalSpecRequest>(
    token,
    sessionId,
    (request, options) => sessionApi['approve-tz'].$post(request, options),
    ['business-profile'],
  );
}

export function useFocusDiagnosticPain(token: string | null, sessionId: string | null) {
  return useSessionMutation<FocusMixedPainRequest>(
    token,
    sessionId,
    (request, options) => sessionApi['focus-pain'].$post(request, options),
    ['business-profile'],
  );
}

export function useUpdateDiagnosticCustomerNote(token: string | null, sessionId: string | null) {
  return useSessionMutation<UpdateDiagnosticCustomerNoteRequest>(
    token,
    sessionId,
    (request, options) => sessionApi.note.$patch(request, options),
    ['project-matching', token, sessionId],
  );
}

export function useRequestExpertReview(token: string | null, sessionId: string | null) {
  return useSessionMutation<RequestExpertReviewInput>(token, sessionId, (request, options) =>
    sessionApi['expert-review'].$post(request, options),
  );
}

export function useResolveExpertReview(token: string | null, sessionId: string | null) {
  return useSessionMutation<ResolveExpertReviewInput>(
    token,
    sessionId,
    (request, options) => sessionApi['expert-review'].resolve.$post(request, options),
    ['business-profile'],
  );
}

export function useDiagnosticApproval(token: string, session: DiagnosticSession) {
  const reopen = useReopenDiagnosticConfirmation(token, session.id);
  const approve = useApproveTechnicalSpec(token, session.id);
  const [viewSpec, setViewSpec] = useState(false);
  const spec = session.result?.technicalSpec;
  const update = useUpdateDiagnosticCustomerNote(token, session.id);
  const request = useRequestExpertReview(token, session.id);
  const resolve = useResolveExpertReview(token, session.id);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [conclusion, setConclusion] = useState('');
  const customerNote = noteDraft ?? session.result?.customerNote ?? '';
  const note = customerNote.trim() ? { customerNote: customerNote.trim() } : {};

  const recommendation: ExpertReviewTriggerReason | null = session.ragRetrieval
    ?.expertReviewRecommended
    ? 'out_of_rag'
    : (session.problemProposal?.revision ?? 0) >= 3
      ? 'multiple_corrections'
      : session.result?.aiAssessment.estimatedComplexity === 'high'
        ? 'high_complexity'
        : null;

  return {
    customerNote,
    setNoteDraft,
    comment,
    setComment,
    conclusion,
    setConclusion,
    recommendation,
    confirmInput: { decision: 'confirm', ...note } as const,
    showMatching: Boolean(spec?.approvedAt) && !viewSpec,
    setViewSpec,
    reopen: () => reopen.mutate(),
    approve: () =>
      approve.mutate({
        customerNote: customerNote.trim(),
        desiredTimeline: spec?.desiredTimeline,
        definedBudgetRub: spec?.definedBudgetRub,
      }),
    specError: reopen.error ?? approve.error,
    saveNote: () =>
      update.mutate({ customerNote: customerNote.trim() }, { onSuccess: () => setNoteDraft(null) }),
    requestReview: () => request.mutate(comment.trim() ? { customerComment: comment.trim() } : {}),
    resolveReview: () =>
      resolve.mutate({
        ...(conclusion.trim() ? { expertConclusion: conclusion.trim() } : {}),
        ...(session.status === 'awaiting_confirmation' ? note : {}),
      }),
    isPending:
      reopen.isPending ||
      approve.isPending ||
      update.isPending ||
      request.isPending ||
      resolve.isPending,
    noteError: update.error,
    reviewError: request.error ?? resolve.error,
  };
}

export function usePainSelection(token: string, sessionId: string, firstPainId: string) {
  const focus = useFocusDiagnosticPain(token, sessionId);
  const [primaryPainId, setPrimaryPainId] = useState(firstPainId);
  const [saveOthers, setSaveOthers] = useState(true);
  return {
    primaryPainId,
    setPrimaryPainId,
    saveOthers,
    setSaveOthers,
    submit: () => focus.mutate({ primaryPainId, saveOthersAsDraftRequests: saveOthers }),
    isPending: focus.isPending,
    error: focus.error,
  };
}

/** FLOW 08 v2.0: the single substantial-change question of a Fast-Track project. */
export const FAST_TRACK_CLARIFICATION_QUESTION_ID = 'fast_track_substantial_clarification';

export function isFastTrackClarificationSession(
  session: DiagnosticSession | null | undefined,
): boolean {
  return Boolean(
    session?.isFastTrack &&
      session.status === 'questioning' &&
      session.currentQuestion?.id === FAST_TRACK_CLARIFICATION_QUESTION_ID,
  );
}

export function isFastTrackReadyForLaunch(session: DiagnosticSession | null | undefined): boolean {
  return Boolean(
    session?.isFastTrack &&
      session.result?.technicalSpec?.approvedAt &&
      session.preselectedContractorId,
  );
}

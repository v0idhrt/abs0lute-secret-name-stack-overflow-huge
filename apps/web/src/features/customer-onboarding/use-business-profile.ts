import type {
  ApiError,
  BusinessRequest,
  BusinessWorkspaceResponse,
  CompleteCustomerOnboardingRequest,
  CreateBusinessRequestInput,
  EnrichBusinessProfileRequest,
  UpsertAdaptiveContextRequest,
  VerifyBusinessProfileFieldsRequest,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/api-client';
import { clearOnboardingDraft } from './onboarding-draft-storage';

function getBusinessWorkspaceQueryKey(token: string | null) {
  return ['business-profile', 'me', token] as const;
}

function getAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
  };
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

function requireToken(token: string | null): string {
  if (!token) {
    throw new Error('Требуется авторизация');
  }
  return token;
}

async function fetchMyBusinessWorkspace(token: string): Promise<BusinessWorkspaceResponse> {
  const response = await apiClient.api.v1['business-profile'].me.$get(
    {},
    {
      headers: getAuthHeaders(token),
    },
  );

  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }

  return (await response.json()) as BusinessWorkspaceResponse;
}

export function useMyBusinessWorkspace(token: string | null) {
  return useQuery({
    queryKey: getBusinessWorkspaceQueryKey(token),
    queryFn: () => fetchMyBusinessWorkspace(requireToken(token)),
    enabled: token !== null,
    retry: false,
  });
}

export function useCompleteCustomerOnboarding(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: CompleteCustomerOnboardingRequest,
    ): Promise<BusinessWorkspaceResponse> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].onboarding.complete.$post(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessWorkspaceResponse;
    },
    onSuccess: (workspace) => {
      clearOnboardingDraft();
      queryClient.setQueryData(getBusinessWorkspaceQueryKey(token), workspace);
    },
  });
}

export function useEnrichBusinessProfile(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: EnrichBusinessProfileRequest): Promise<BusinessWorkspaceResponse> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].me.enrich.$post(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessWorkspaceResponse;
    },
    onSuccess: (workspace) => {
      queryClient.setQueryData(getBusinessWorkspaceQueryKey(token), workspace);
    },
  });
}

export function useVerifyBusinessProfile(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: VerifyBusinessProfileFieldsRequest,
    ): Promise<BusinessWorkspaceResponse> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].me.verify.$patch(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessWorkspaceResponse;
    },
    onSuccess: (workspace) => {
      queryClient.setQueryData(getBusinessWorkspaceQueryKey(token), workspace);
    },
  });
}

export function useUpdateAdaptiveContext(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpsertAdaptiveContextRequest): Promise<BusinessWorkspaceResponse> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].me['adaptive-context'].$patch(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessWorkspaceResponse;
    },
    onSuccess: (workspace) => {
      queryClient.setQueryData(getBusinessWorkspaceQueryKey(token), workspace);
    },
  });
}

export function useCreateBusinessRequest(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateBusinessRequestInput): Promise<BusinessRequest> => {
      const authToken = requireToken(token);
      const response = await apiClient.api.v1['business-profile'].requests.$post(
        { json: input },
        { headers: getAuthHeaders(authToken) },
      );

      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }

      return (await response.json()) as BusinessRequest;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: getBusinessWorkspaceQueryKey(token) });
    },
  });
}

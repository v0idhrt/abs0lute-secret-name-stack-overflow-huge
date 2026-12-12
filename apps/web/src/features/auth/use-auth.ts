import type {
  ActivateCustomerRoleRequest,
  ActivateExecutorRoleRequest,
  ApiError,
  AuthSessionResponse,
  AuthUser,
  DemoAccountsResponse,
  ListMyOrganizationsResponse,
  LoginRequest,
  RegisterCustomerRequest,
  RegisterExecutorRequest,
  SendCustomerPhoneCodeRequest,
  SendCustomerPhoneCodeResponse,
  SendExecutorPhoneCodeRequest,
  SendExecutorPhoneCodeResponse,
  SwitchAccountRoleRequest,
  VerifyCustomerPhoneCodeRequest,
  VerifyExecutorPhoneCodeRequest,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { apiClient } from '@/core/api-client';
import {
  clearStoredAuthToken,
  getStoredAuthToken,
  setStoredAuthToken,
  subscribeAuthToken,
} from './auth-storage';

const AUTH_ME_QUERY_KEY = ['auth', 'me'] as const;
const DEMO_ACCOUNTS_QUERY_KEY = ['auth', 'demo-accounts'] as const;
const MY_ORGANIZATIONS_QUERY_KEY = ['organizations', 'me'] as const;

export class AuthApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'AuthApiError';
    this.code = code;
    this.status = status;
  }

  get isRoleOnboardingRequired(): boolean {
    return this.status === 409 && this.code === 'ROLE_PROFILE_ONBOARDING_REQUIRED';
  }
}

export function isRoleOnboardingRequiredError(error: unknown): error is AuthApiError {
  return error instanceof AuthApiError && error.isRoleOnboardingRequired;
}

async function extractApiError(response: Response): Promise<AuthApiError> {
  try {
    const body = (await response.json()) as Partial<ApiError> | null;
    const message = body?.error?.message;
    const code = body?.error?.code;
    if (typeof message === 'string' && message.trim().length > 0) {
      return new AuthApiError(
        message,
        typeof code === 'string' && code.trim().length > 0 ? code : 'REQUEST_FAILED',
        response.status,
      );
    }
  } catch {
    // Fallback to default message when response body is not JSON
  }

  return new AuthApiError('Ошибка запроса', 'REQUEST_FAILED', response.status);
}

async function extractApiErrorMessage(response: Response): Promise<string> {
  const error = await extractApiError(response);
  return error.message;
}

async function fetchDemoAccounts(): Promise<DemoAccountsResponse> {
  const response = await apiClient.api.v1.auth['demo-accounts'].$get();
  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }
  return (await response.json()) as DemoAccountsResponse;
}

async function fetchCurrentUser(token: string): Promise<AuthUser> {
  const response = await apiClient.api.v1.auth.me.$get(
    {},
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (response.status === 401) {
    clearStoredAuthToken();
    throw new Error(await extractApiErrorMessage(response));
  }

  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response));
  }

  return (await response.json()) as AuthUser;
}

function getServerAuthTokenSnapshot(): string | null {
  return null;
}

export function useDemoAccounts() {
  return useQuery({
    queryKey: DEMO_ACCOUNTS_QUERY_KEY,
    queryFn: fetchDemoAccounts,
  });
}

export function useAuthSession() {
  const queryClient = useQueryClient();
  const token = useSyncExternalStore(
    subscribeAuthToken,
    getStoredAuthToken,
    getServerAuthTokenSnapshot,
  );

  const query = useQuery({
    queryKey: [...AUTH_ME_QUERY_KEY, token],
    queryFn: () => {
      if (!token) {
        throw new Error('Требуется авторизация');
      }
      return fetchCurrentUser(token);
    },
    enabled: token !== null,
    retry: false,
  });

  const logout = useCallback(() => {
    clearStoredAuthToken();
    queryClient.removeQueries({ queryKey: AUTH_ME_QUERY_KEY });
    queryClient.removeQueries({ queryKey: MY_ORGANIZATIONS_QUERY_KEY });
  }, [queryClient]);

  return {
    token,
    user: token ? (query.data ?? null) : null,
    isLoading: token !== null && query.isLoading,
    isError: token !== null && query.isError,
    logout,
  };
}

function useAuthSessionMutation<TInput>(
  mutationFn: (input: TInput) => Promise<AuthSessionResponse>,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn,
    onSuccess: (session) => {
      setStoredAuthToken(session.token);
      queryClient.setQueryData([...AUTH_ME_QUERY_KEY, session.token], session.user);
    },
  });
}

export function useLoginCustomer() {
  return useAuthSessionMutation<LoginRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.login.customer.$post({ json: input });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useLoginExecutor() {
  return useAuthSessionMutation<LoginRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.login.executor.$post({ json: input });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useRegisterCustomer() {
  return useAuthSessionMutation<RegisterCustomerRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.register.customer.$post({ json: input });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useRegisterExecutor() {
  return useAuthSessionMutation<RegisterExecutorRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.register.executor.$post({ json: input });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useSendCustomerPhoneCode() {
  return useMutation({
    mutationFn: async (
      input: SendCustomerPhoneCodeRequest,
    ): Promise<SendCustomerPhoneCodeResponse> => {
      const response = await apiClient.api.v1.auth.customer.phone['send-code'].$post({
        json: input,
      });
      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }
      return (await response.json()) as SendCustomerPhoneCodeResponse;
    },
  });
}

export function useVerifyCustomerPhoneCode() {
  return useAuthSessionMutation<VerifyCustomerPhoneCodeRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.customer.phone['verify-code'].$post({
      json: input,
    });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}
export function useLoginManager() {
  return useAuthSessionMutation<LoginRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.login.manager.$post({ json: input });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useLoginCurator() {
  return useAuthSessionMutation<LoginRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.login.curator.$post({ json: input });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useLoginExpert() {
  return useAuthSessionMutation<LoginRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.login.expert.$post({ json: input });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useSendExecutorPhoneCode() {
  return useMutation({
    mutationFn: async (
      input: SendExecutorPhoneCodeRequest,
    ): Promise<SendExecutorPhoneCodeResponse> => {
      const response = await apiClient.api.v1.auth.executor.phone['send-code'].$post({
        json: input,
      });
      if (!response.ok) {
        throw new Error(await extractApiErrorMessage(response));
      }
      return (await response.json()) as SendExecutorPhoneCodeResponse;
    },
  });
}

export function useVerifyExecutorPhoneCode() {
  return useAuthSessionMutation<VerifyExecutorPhoneCodeRequest>(async (input) => {
    const response = await apiClient.api.v1.auth.executor.phone['verify-code'].$post({
      json: input,
    });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response));
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

function useRoleTransitionMutation<TInput>(
  mutationFn: (input: TInput) => Promise<AuthSessionResponse>,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn,
    onSuccess: (session) => {
      setStoredAuthToken(session.token);
      queryClient.setQueryData([...AUTH_ME_QUERY_KEY, session.token], session.user);
      void queryClient.invalidateQueries({
        predicate: (query) =>
          !(
            query.queryKey[0] === AUTH_ME_QUERY_KEY[0] &&
            query.queryKey[1] === AUTH_ME_QUERY_KEY[1] &&
            query.queryKey[2] === session.token
          ),
      });
    },
  });
}

export function useSwitchAccountRole(token: string) {
  return useRoleTransitionMutation<SwitchAccountRoleRequest>(async (input) => {
    const response = await apiClient.api.v1.auth['switch-role'].$post(
      { json: input },
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );
    if (!response.ok) {
      throw await extractApiError(response);
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useActivateCustomerRole(token: string) {
  return useRoleTransitionMutation<ActivateCustomerRoleRequest>(async (input) => {
    const response = await apiClient.api.v1.auth['activate-role'].customer.$post(
      { json: input },
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );
    if (!response.ok) {
      throw await extractApiError(response);
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useActivateExecutorRole(token: string) {
  return useRoleTransitionMutation<ActivateExecutorRoleRequest>(async (input) => {
    const response = await apiClient.api.v1.auth['activate-role'].executor.$post(
      { json: input },
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );
    if (!response.ok) {
      throw await extractApiError(response);
    }
    return (await response.json()) as AuthSessionResponse;
  });
}

export function useMyOrganizations(token: string | null) {
  return useQuery({
    queryKey: [...MY_ORGANIZATIONS_QUERY_KEY, token],
    queryFn: async (): Promise<ListMyOrganizationsResponse> => {
      if (!token) {
        throw new Error('Требуется авторизация');
      }
      const response = await apiClient.api.v1.organizations.me.$get(
        {},
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );
      if (!response.ok) {
        throw await extractApiError(response);
      }
      return (await response.json()) as ListMyOrganizationsResponse;
    },
    enabled: token !== null && token.length > 0,
    retry: false,
  });
}

import { ApiErrorSchema } from '@app/shared';
import { useSyncExternalStore } from 'react';
import { apiClient } from '@/core/api-client';

export const CUSTOMER_TOKEN_KEY = 'podelu:auth:customer:token';
export const CUSTOMER_REFRESH_TOKEN_KEY = 'podelu:auth:customer:refresh';
export const CONTRACTOR_TOKEN_KEY = 'podelu:auth:contractor:token';
export const CONTRACTOR_REFRESH_TOKEN_KEY = 'podelu:auth:contractor:refresh';

export type SessionTokenPair = {
  token: string;
  refreshToken?: string | null;
};

export class RefreshTransientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'RefreshTransientError';
  }
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    /* Storage may be unavailable. */
  }
}

async function runWithLock<T>(lockName: string, task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(lockName, task);
  }
  return task();
}

function createRoleTokenStore(tokenKey: string, refreshKey: string, lockName: string) {
  let epoch = 0;
  let inFlight: Promise<string | null> | null = null;
  const listeners = new Set<() => void>();

  function emit() {
    for (const listener of listeners) {
      listener();
    }
  }

  function onStorage(event: StorageEvent) {
    if (event.storageArea !== window.localStorage) return;
    if (event.key !== null && event.key !== tokenKey && event.key !== refreshKey) return;
    emit();
  }

  function getToken(): string | null {
    return readStorage(tokenKey);
  }

  function getRefreshToken(): string | null {
    return readStorage(refreshKey);
  }

  function hasSessionTokens(): boolean {
    return Boolean(getToken() || getRefreshToken());
  }

  function getSessionEpoch(): number {
    return epoch;
  }

  function clearTokens(options: { bumpEpoch?: boolean } = {}) {
    if (options.bumpEpoch !== false) epoch += 1;
    writeStorage(tokenKey, null);
    writeStorage(refreshKey, null);
    emit();
  }

  function setSessionTokens(
    tokens: SessionTokenPair | null,
    options: { bumpEpoch?: boolean } = {},
  ) {
    if (!tokens) {
      clearTokens(options);
      return;
    }
    if (options.bumpEpoch !== false) epoch += 1;
    writeStorage(tokenKey, tokens.token);
    if (tokens.refreshToken !== undefined) {
      writeStorage(refreshKey, tokens.refreshToken);
    }
    emit();
  }

  function setToken(token: string | null) {
    if (!token) {
      clearTokens();
      return;
    }
    epoch += 1;
    writeStorage(tokenKey, token);
    emit();
  }

  function subscribe(listener: () => void) {
    if (typeof window !== 'undefined' && !listeners.size) {
      window.addEventListener('storage', onStorage);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (typeof window !== 'undefined' && !listeners.size) {
        window.removeEventListener('storage', onStorage);
      }
    };
  }

  async function executeRefresh(failedToken?: string | null): Promise<string | null> {
    return runWithLock(lockName, async () => {
      const currentToken = getToken();
      if (currentToken && (!failedToken || currentToken !== failedToken)) {
        return currentToken;
      }

      const refreshToken = getRefreshToken();
      if (!refreshToken) return null;

      const startedEpoch = epoch;
      const response = await apiClient.api.v1.auth.refresh.$post({
        json: { refreshToken },
      });

      if (epoch !== startedEpoch) {
        return null;
      }

      if (response.ok) {
        const payload = await response.json();
        setSessionTokens(
          { token: payload.token, refreshToken: payload.refreshToken },
          { bumpEpoch: false },
        );
        return payload.token;
      }

      const rawResponse: Response = response;
      const status = rawResponse.status;
      if (status === 400 || status === 401 || status === 403) {
        clearTokens({ bumpEpoch: false });
        return null;
      }

      const parsed = ApiErrorSchema.safeParse(await rawResponse.json().catch(() => null));
      throw new RefreshTransientError(
        parsed.success
          ? parsed.data.error.message
          : 'Не удалось обновить сессию. Попробуйте ещё раз.',
        status,
        parsed.success ? parsed.data.error.code : undefined,
      );
    });
  }

  function refreshAccessToken(failedToken?: string | null): Promise<string | null> {
    if (inFlight) return inFlight;
    const promise = executeRefresh(failedToken).finally(() => {
      if (inFlight === promise) inFlight = null;
    });
    inFlight = promise;
    return promise;
  }

  return {
    getToken,
    getRefreshToken,
    hasSessionTokens,
    getSessionEpoch,
    setSessionTokens,
    setToken,
    clearTokens,
    subscribe,
    refreshAccessToken,
  };
}

const customerStore = createRoleTokenStore(
  CUSTOMER_TOKEN_KEY,
  CUSTOMER_REFRESH_TOKEN_KEY,
  'podelu:auth:refresh:customer',
);

const contractorStore = createRoleTokenStore(
  CONTRACTOR_TOKEN_KEY,
  CONTRACTOR_REFRESH_TOKEN_KEY,
  'podelu:auth:refresh:contractor',
);

export const getCustomerToken = customerStore.getToken;
export const getCustomerRefreshToken = customerStore.getRefreshToken;
export const hasCustomerSessionTokens = customerStore.hasSessionTokens;
export const getCustomerSessionEpoch = customerStore.getSessionEpoch;
export const setCustomerSessionTokens = customerStore.setSessionTokens;
export const setCustomerToken = customerStore.setToken;
export const clearCustomerTokens = customerStore.clearTokens;
export const refreshCustomerAccessToken = customerStore.refreshAccessToken;

export const getContractorToken = contractorStore.getToken;
export const getContractorRefreshToken = contractorStore.getRefreshToken;
export const hasContractorSessionTokens = contractorStore.hasSessionTokens;
export const getContractorSessionEpoch = contractorStore.getSessionEpoch;
export const setContractorSessionTokens = contractorStore.setSessionTokens;
export const setContractorToken = contractorStore.setToken;
export const clearContractorTokens = contractorStore.clearTokens;
export const refreshContractorAccessToken = contractorStore.refreshAccessToken;

export function useHasCustomerSessionTokens(): boolean {
  return useSyncExternalStore(customerStore.subscribe, customerStore.hasSessionTokens, () => false);
}

export function useHasContractorSessionTokens(): boolean {
  return useSyncExternalStore(
    contractorStore.subscribe,
    contractorStore.hasSessionTokens,
    () => false,
  );
}

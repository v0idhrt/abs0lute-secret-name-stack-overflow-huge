const AUTH_TOKEN_STORAGE_KEY = 'platform.auth.token';

const tokenListeners = new Set<() => void>();

function getLocalStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const storage = window.localStorage;
    if (
      storage &&
      typeof storage.getItem === 'function' &&
      typeof storage.setItem === 'function' &&
      typeof storage.removeItem === 'function'
    ) {
      return storage;
    }
    return null;
  } catch {
    return null;
  }
}

function notifyAuthTokenListeners(): void {
  for (const listener of tokenListeners) {
    listener();
  }
}

export function getStoredAuthToken(): string | null {
  const storage = getLocalStorage();
  if (!storage) {
    return null;
  }

  try {
    const value = storage.getItem(AUTH_TOKEN_STORAGE_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string): void {
  const storage = getLocalStorage();
  if (storage) {
    try {
      storage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }
  notifyAuthTokenListeners();
}

export function clearStoredAuthToken(): void {
  const storage = getLocalStorage();
  if (storage) {
    try {
      storage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
  notifyAuthTokenListeners();
}

export function subscribeAuthToken(listener: () => void): () => void {
  tokenListeners.add(listener);

  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {
      tokenListeners.delete(listener);
    };
  }

  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key === null || event.key === AUTH_TOKEN_STORAGE_KEY) {
      listener();
    }
  };

  window.addEventListener('storage', handleStorageEvent);

  return () => {
    tokenListeners.delete(listener);
    window.removeEventListener('storage', handleStorageEvent);
  };
}

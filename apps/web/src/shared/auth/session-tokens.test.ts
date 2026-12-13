import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CUSTOMER_REFRESH_TOKEN_KEY,
  CUSTOMER_TOKEN_KEY,
  getCustomerRefreshToken,
  getCustomerToken,
  RefreshTransientError,
  refreshCustomerAccessToken,
  setCustomerSessionTokens,
  setCustomerToken,
} from './session-tokens';

describe('session-tokens refresh coordination', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it('clears both access and refresh tokens when setCustomerToken(null) is called', () => {
    setCustomerSessionTokens({ token: 'access-1', refreshToken: 'refresh-1' });
    expect(getCustomerToken()).toBe('access-1');
    expect(getCustomerRefreshToken()).toBe('refresh-1');

    setCustomerToken(null);
    expect(getCustomerToken()).toBeNull();
    expect(getCustomerRefreshToken()).toBeNull();
  });

  it('deduplicates concurrent in-tab refreshes into a single /api/v1/auth/refresh call', async () => {
    setCustomerSessionTokens({ token: 'expired-access', refreshToken: 'rt_initial_1234567890' });

    const fetchMock = vi.fn(async () => {
      await Promise.resolve();
      return new Response(
        JSON.stringify({
          token: 'fresh-access',
          expiresAt: '2026-12-14T00:00:00.000Z',
          refreshToken: 'rt_rotated_9876543210',
          refreshExpiresAt: '2027-01-13T00:00:00.000Z',
          user: {},
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const [first, second, third] = await Promise.all([
      refreshCustomerAccessToken('expired-access'),
      refreshCustomerAccessToken('expired-access'),
      refreshCustomerAccessToken('expired-access'),
    ]);

    expect(first).toBe('fresh-access');
    expect(second).toBe('fresh-access');
    expect(third).toBe('fresh-access');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBe('fresh-access');
    expect(window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY)).toBe('rt_rotated_9876543210');
  });

  it('short-circuits inside navigator.locks when another tab already rotated the token', async () => {
    setCustomerSessionTokens({ token: 'expired-access', refreshToken: 'rt_initial_1234567890' });

    const lockNames: string[] = [];
    vi.stubGlobal('navigator', {
      locks: {
        request: async (name: string, callback: () => Promise<string | null>) => {
          lockNames.push(name);
          // Simulate another tab finishing refresh right before we acquire the lock.
          window.localStorage.setItem(CUSTOMER_TOKEN_KEY, 'rotated-by-other-tab');
          window.localStorage.setItem(CUSTOMER_REFRESH_TOKEN_KEY, 'rt_other_tab_9999999999');
          return callback();
        },
      },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await refreshCustomerAccessToken('expired-access');

    expect(result).toBe('rotated-by-other-tab');
    expect(lockNames).toEqual(['podelu:auth:refresh:customer']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves refreshToken on transient 5xx failure and throws RefreshTransientError', async () => {
    setCustomerSessionTokens({ token: 'expired-access', refreshToken: 'rt_keep_me_1234567890' });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { code: 'SERVICE_UNAVAILABLE', message: 'Временная ошибка сервера' },
            }),
            { status: 503, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );

    await expect(refreshCustomerAccessToken('expired-access')).rejects.toBeInstanceOf(
      RefreshTransientError,
    );
    expect(getCustomerRefreshToken()).toBe('rt_keep_me_1234567890');
  });

  it('clears both tokens and returns null when /api/v1/auth/refresh responds with 401', async () => {
    setCustomerSessionTokens({ token: 'expired-access', refreshToken: 'rt_revoked_1234567890' });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token revoked' },
            }),
            { status: 401, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );

    await expect(refreshCustomerAccessToken('expired-access')).resolves.toBeNull();
    expect(getCustomerToken()).toBeNull();
    expect(getCustomerRefreshToken()).toBeNull();
  });
});

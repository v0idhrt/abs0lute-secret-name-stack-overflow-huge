/**
 * Contractor sessions live under their own storage key so that a dual-role
 * demo can stay logged in as a customer and a contractor in different tabs.
 */
export const CONTRACTOR_TOKEN_KEY = 'podelu:auth:contractor:token';

export function getContractorToken(): string | null {
  try {
    return window.localStorage.getItem(CONTRACTOR_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setContractorToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(CONTRACTOR_TOKEN_KEY, token);
    else window.localStorage.removeItem(CONTRACTOR_TOKEN_KEY);
  } catch {
    /* Storage may be unavailable. */
  }
}

import {
  type CustomerTrack,
  CustomerTrackSchema,
  type RequestType,
  RequestTypeSchema,
} from '@app/shared';

const ONBOARDING_DRAFT_STORAGE_KEY = 'platform.customer_onboarding.draft';

export interface CustomerOnboardingDraft {
  customerTrack: CustomerTrack;
  companyName: string;
  inn: string;
  website: string;
  initialQuery: string;
  requestType: RequestType;
}

function getSessionStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const storage = window.sessionStorage;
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

export function getOnboardingDraft(): CustomerOnboardingDraft | null {
  const storage = getSessionStorage();
  if (!storage) {
    return null;
  }

  try {
    const raw = storage.getItem(ONBOARDING_DRAFT_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }

    const candidate = parsed as Record<string, unknown>;
    const trackResult = CustomerTrackSchema.safeParse(candidate.customerTrack);
    const requestTypeResult = RequestTypeSchema.safeParse(candidate.requestType);

    if (!trackResult.success || !requestTypeResult.success) {
      return null;
    }

    return {
      customerTrack: trackResult.data,
      companyName: typeof candidate.companyName === 'string' ? candidate.companyName : '',
      inn: typeof candidate.inn === 'string' ? candidate.inn : '',
      website: typeof candidate.website === 'string' ? candidate.website : '',
      initialQuery: typeof candidate.initialQuery === 'string' ? candidate.initialQuery : '',
      requestType: requestTypeResult.data,
    };
  } catch {
    return null;
  }
}

export function saveOnboardingDraft(draft: CustomerOnboardingDraft): void {
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }

  try {
    storage.setItem(ONBOARDING_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearOnboardingDraft(): void {
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(ONBOARDING_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

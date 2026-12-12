export interface PendingContractorInvite {
  contractorId: string;
  contractorName: string;
}

const STORAGE_KEY = 'platform.matching.pending_contractor_invite';

export function getPendingContractorInvite(): PendingContractorInvite | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingContractorInvite> | null;
    if (
      parsed &&
      typeof parsed.contractorId === 'string' &&
      parsed.contractorId.trim().length > 0 &&
      typeof parsed.contractorName === 'string' &&
      parsed.contractorName.trim().length > 0
    ) {
      return {
        contractorId: parsed.contractorId.trim(),
        contractorName: parsed.contractorName.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function savePendingContractorInvite(invite: PendingContractorInvite): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        contractorId: invite.contractorId.trim(),
        contractorName: invite.contractorName.trim(),
      }),
    );
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearPendingContractorInvite(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

/**
 * Lightweight in-process invalidation bus for FLOW 06 MatchingRuns (Sections 21.3 & 27).
 *
 * Lives in `@api/core` so upstream modules (`diagnostic`, `contractor`, `deals`) can emit
 * primary-fact change notifications synchronously without creating cyclic imports with `matching`.
 */
export type MatchingInvalidationTrigger =
  | 'SpecificationApproved'
  | 'SpecificationVersionChanged'
  | 'ContractorVerified'
  | 'ContractorAccessChanged'
  | 'ContractorProfileUpdated'
  | 'ContractorAvailabilityChanged'
  | 'CaseVerificationChanged'
  | 'CaseVisibilityChanged'
  | 'AchievementVerificationChanged'
  | 'InvitationStatusChanged'
  | 'DealDeadlineOutcomeRecorded'
  | 'DealAcceptanceFinalized'
  | 'DealClosed'
  | 'ViolationDecisionFinalized'
  | 'ViolationDecisionRevoked'
  | 'MetricVerificationCompleted'
  | 'MetricVerificationRevoked'
  | 'MetricVisibilityChanged';

export interface MatchingInvalidationSignal {
  trigger: MatchingInvalidationTrigger;
  sessionId?: string;
  contractorId?: string;
  reason: string;
  emittedAt: string;
}

type MatchingInvalidationListener = (signal: MatchingInvalidationSignal) => void | Promise<void>;

const listeners = new Set<MatchingInvalidationListener>();

export function subscribeMatchingInvalidation(listener: MatchingInvalidationListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function emitMatchingInvalidation(
  signal: Omit<MatchingInvalidationSignal, 'emittedAt'> & { emittedAt?: string },
): Promise<void> {
  const fullSignal: MatchingInvalidationSignal = {
    ...signal,
    emittedAt: signal.emittedAt ?? new Date().toISOString(),
  };
  for (const listener of listeners) {
    await listener(fullSignal);
  }
}

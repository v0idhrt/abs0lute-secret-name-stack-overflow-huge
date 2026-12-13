import type { DemoState } from '@/entities/session';

export type Role = 'client' | 'provider';

export function issueCode(state: DemoState, role: Role, phone: string) {
  const now = Date.now();
  const previous = state.challenges?.[role];
  const request = role === 'client' ? state.pendingRequest?.draftId : undefined;
  if (previous?.phone === phone && previous.retryAt > now && previous.request === request) return;
  // Visible demo codes only. Production verification must happen on the server.
  const code =
    previous?.phone === phone ? String(1000 + ((Number(previous.code) - 999) % 9000)) : '1234';
  state.challenges ??= {};
  state.challenges[role] = {
    phone,
    code,
    request,
    retryAt: now + 30000,
    expiresAt: now + 180000,
  };
  delete state.confirmed[role];
}

export function signIn(state: DemoState, role: Role, phone: string) {
  if (role === 'provider') {
    state.active = phone;
    delete state.orderId;
    delete state.editCase;
  } else {
    const previous = state.phone.client;
    state.savedCustomers ??= {};
    if (previous && previous !== phone) {
      state.savedCustomers[previous] = {
        customer: state.customer,
        publication: state.publication,
      };
    }
    if (state.pendingRequest) {
      const account = state.customerAccounts?.[phone];
      state.customer = {
        ...(account?.prefill === false ? {} : account?.business),
        ...state.pendingRequest,
      };
      delete state.pendingRequest;
      delete state.publication;
    } else if (previous !== phone) {
      state.customer = state.savedCustomers[phone]?.customer ?? {};
      state.publication = state.savedCustomers[phone]?.publication;
    }
    delete state.savedCustomers[phone];
  }
  state.phone[role] = phone;
  delete state.confirmed[role];
  delete state.challenges?.[role];
}

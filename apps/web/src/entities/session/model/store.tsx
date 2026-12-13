import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { providerDemoAccounts } from '@/entities/account';
import type { Order } from '@/entities/order';
import {
  clearContractorTokens,
  getContractorSessionEpoch,
  hasContractorSessionTokens,
  useHasContractorSessionTokens,
} from '@/shared/auth/contractor-token';
import { NavigationMode } from '@/shared/routing/navigation';
import { ContractorApiError } from '../api/contractor-api';
import {
  CustomerApiError,
  clearCustomerTokens,
  customerApi,
  getCustomerSessionEpoch,
  hasCustomerSessionTokens,
  useHasCustomerSessionTokens,
} from '../api/customer-api';
import type { ContractorProjectState } from './contractor-session';
import {
  clearContractorState,
  contractorAlerts,
  hydrateContractorState,
  loadContractorWorkspace,
} from './contractor-session';
import {
  activateCustomerProject,
  type CustomerProjectState,
  hydrateCustomerState,
  loadCustomerProject,
  loadCustomerSession,
  syncCustomerUser,
} from './customer-session';
import { recordInvitationHistory } from './invitations';
import {
  addDemoContacts,
  preparePreview,
  showcase,
  showcaseClient,
  showcaseProvider,
} from './showcase';
import type { WorkState } from './work';

export type PortfolioCase = {
  photos?: string[];
  id: string;
  fields: Record<string, string>;
  status: string;
  documents?: Partial<Record<'contract' | 'evidence', { id: string; name: string }>>;
  history?: { at: string; status: string; note: string }[];
};
export type Project = {
  kind: 'external' | 'safe';
  status: string;
  terms: Record<string, string>;
  versions: Record<string, string>[];
  events: string[];
  assessment?: import('./results').Assessment;
  work?: WorkState;
  agreement?: {
    proposer: 'customer' | 'contractor';
    revision: string;
    accepted?: number;
    completionBy?: 'customer' | 'contractor';
    note?: string;
  };
  metrics?: Record<string, string>;
  metricsStatus?: string;
  published?: boolean;
};
export type Reply = {
  fields: Record<string, string>;
  status: string;
  history?: {
    status: string;
    at: string;
    fields: Record<string, string>;
    version?: string;
  }[];
};
export type Message =
  | string
  | {
      author: 'customer' | 'contractor';
      text: string;
      at?: string;
      file?: { id: string; name: string; size: number };
    };
export type Account = {
  name: string;
  company: string;
  identity: string;
  favorites?: string[];
  readAlerts?: string[];
  verification: string;
  legalDraft?: Record<string, string>;
  verificationHistory?: {
    at: string;
    actor: 'manager' | 'contractor';
    status: string;
    note: string;
  }[];
  profile: Record<string, string | string[]>;
  legal: Record<string, string>;
  cases: PortfolioCase[];
  responses: Record<string, Reply>;
  threads: Record<string, Message[]>;
  orders?: Record<string, Order>;
  projects: Record<string, Project>;
};
type Challenge = {
  phone: string;
  code?: string;
  devCode?: string;
  requestId?: string;
  request?: string;
  retryAt: number;
  expiresAt: number;
};
export type DemoState = {
  customerVerificationToken?: string;
  providerVerificationToken?: string;
  customerProject?: CustomerProjectState;
  contractor?: { userId: string; contractorId: string };
  contractorProject?: ContractorProjectState;
  challenges?: Partial<Record<'client' | 'provider', Challenge>>;
  pendingRequest?: Record<string, string> & { draftId: string };
  demoContacts?: boolean;
  showcaseProjects?: Record<string, { customer: DemoState['customer']; publication?: Order }>;
  savedCustomers?: Record<string, { customer: DemoState['customer']; publication?: Order }>;
  customer: Record<string, string | string[]>;
  phone: { client?: string; provider?: string };
  confirmed: { client?: string; provider?: string };
  customerAccounts?: Record<
    string,
    {
      email?: string;
      position?: string;
      business?: Partial<
        Record<'company' | 'industry' | 'business' | 'website' | 'scale' | 'software', string>
      >;
      muted?: boolean;
      prefill?: boolean;
    }
  >;
  clients: Record<string, string>;
  accounts: Record<string, Account>;
  active?: string;
  orderId?: string;
  editCase?: string;
  publication?: Order;
  selections?: Record<string, string>;
  invites: (Order & {
    recipient: string;
    status: string;
    history?: string[];
  })[];
};

const productInitial: DemoState = {
  customer: {},
  phone: {},
  confirmed: {},
  clients: {},
  accounts: {},
  invites: [],
};

const initial: DemoState = {
  customer: {},
  phone: {},
  confirmed: {},
  clients: { '79000000000': 'Демо-заказчик' },
  accounts: Object.fromEntries(
    Object.entries(providerDemoAccounts).map(([phone, account]) => [
      phone,
      {
        ...account,
        profile: {},
        legal: {},
        cases: [],
        responses: {},
        threads: {},
        projects: {},
      },
    ]),
  ),
  invites: [],
};

function recordReplyChanges(before: DemoState, after: DemoState) {
  for (const [key, team] of Object.entries(after.accounts)) {
    for (const [id, reply] of Object.entries(team.responses ?? {})) {
      const old = before.accounts[key]?.responses?.[id];
      if (old?.status === reply.status) continue;
      const previous =
        old?.history ??
        (old
          ? [
              {
                status: old.status,
                fields: old.fields,
                at: '',
                version: before.accounts[key]?.orders?.[id]?.version,
              },
            ]
          : []);
      reply.history = [
        ...previous,
        {
          status: reply.status,
          at: new Date().toISOString(),
          fields: { ...reply.fields },
          version: team.orders?.[id]?.version,
        },
      ];
    }
  }
}

function createDemoStore(key: string) {
  const baseInitial = key === 'podelu-product-demo-v1' ? productInitial : initial;
  const empty = () => (key.endsWith('-showcase') ? showcase(initial) : baseInitial);
  let state = baseInitial;
  let loaded = false;
  function load(saved: string | null): DemoState {
    const next = saved ? { ...baseInitial, ...JSON.parse(saved) } : empty();
    if (key.endsWith('-showcase')) addDemoContacts(next);
    return next;
  }
  const listeners = new Set<() => void>();
  function sync(event: StorageEvent) {
    if (event.storageArea !== window.localStorage || (event.key !== key && event.key !== null))
      return;
    try {
      const saved = window.localStorage.getItem(key);
      state = load(saved);
      loaded = true;
      listeners.forEach((listener) => {
        listener();
      });
    } catch {
      /* Keep the last readable snapshot. */
    }
  }
  return {
    subscribe(listener: () => void) {
      if (!listeners.size) window.addEventListener('storage', sync);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) window.removeEventListener('storage', sync);
      };
    },
    getServerSnapshot: () => baseInitial,
    getSnapshot() {
      if (!loaded && typeof window !== 'undefined') {
        loaded = true;
        try {
          const saved = window.localStorage.getItem(key);
          state = load(saved);
          if (
            state.showcaseProjects &&
            new URLSearchParams(window.location.search).get('demo') === '1'
          ) {
            if (
              key === 'podelu-next-demo-v1-showcase' &&
              new URLSearchParams(window.location.search).get('preview') === '1'
            )
              preparePreview(state, window.location.pathname.split('/').at(-1) || '');
            state.active = showcaseProvider;
            state.phone.provider = showcaseProvider;
            if (state.phone.client !== showcaseClient) {
              const first = Object.values(state.showcaseProjects)[0];
              state.phone.client = showcaseClient;
              state.customer = first.customer;
              state.publication = first.publication;
            }
          }
        } catch {
          /* Storage may be unavailable. */
        }
      }
      return state;
    },
    async updateAgreement(change: (draft: DemoState) => void) {
      const commit = () => {
        // Other tabs may have signed a version before their storage event arrives.
        const saved = window.localStorage.getItem(key);
        if (saved) state = load(saved);
        this.update(change);
      };
      if (navigator.locks) await navigator.locks.request(key + ':agreement', commit);
      else commit();
    },
    update(change: (draft: DemoState) => void) {
      const next = structuredClone(this.getSnapshot());
      change(next);
      recordInvitationHistory(next);
      recordReplyChanges(state, next);
      const c = next.customer;
      if (
        next.publication &&
        (c.draftId !== next.publication.id ||
          !c.publishedAt ||
          (next.publication.version && next.publication.version !== c.version) ||
          ('approval' in c && (!c.approval || c.approval !== c.version)))
      ) {
        delete next.publication;
        c.publishedAt = '';
        c.listing = '';
      }
      if (
        next.showcaseProjects &&
        typeof c.draftId === 'string' &&
        next.phone.client === showcaseClient
      )
        next.showcaseProjects[c.draftId] = {
          customer: c,
          publication: next.publication,
        };
      state = next;
      try {
        window.localStorage.setItem(
          key,
          JSON.stringify({ ...next, customerProject: undefined, contractorProject: undefined }),
        );
      } catch {
        /* Keep the session in memory. */
      }
      listeners.forEach((listener) => {
        listener();
      });
    },
  };
}

const DemoContext = createContext<{
  store: ReturnType<typeof createDemoStore>;
  customerHydrating: boolean;
  contractorHydrating: boolean;
  refreshContractor: () => Promise<boolean>;
} | null>(null);

export function DemoProvider({
  children,
  storageKey,
}: {
  children: ReactNode;
  storageKey: string;
}) {
  const [store] = useState(() => createDemoStore(storageKey));
  const mode = useContext(NavigationMode);
  const [customerHydrating, setCustomerHydrating] = useState(
    () => mode === 'product' && hasCustomerSessionTokens(),
  );
  const [contractorHydrating, setContractorHydrating] = useState(
    () => mode === 'product' && hasContractorSessionTokens(),
  );
  const hydration = useRef(false);
  const contractorHydration = useRef(false);
  const { mutate: hydrate } = useMutation({
    mutationFn: async (startedEpoch: number) => {
      const preferred = store.getSnapshot().customer.sessionId;
      const data = await loadCustomerSession(
        undefined,
        typeof preferred === 'string' ? preferred : undefined,
      );
      if (getCustomerSessionEpoch() === startedEpoch && hasCustomerSessionTokens())
        store.update((state) => hydrateCustomerState(state, data));
    },
    onError: (error, startedEpoch) => {
      if (
        error instanceof CustomerApiError &&
        error.status === 401 &&
        getCustomerSessionEpoch() === startedEpoch
      ) {
        clearCustomerTokens();
        store.update((state) => {
          delete state.phone.client;
          state.customer = {};
          delete state.customerProject;
        });
      }
    },
    onSettled: () => setCustomerHydrating(false),
  });
  const contractorQuery = useQueryClient();
  const { mutateAsync: hydrateContractor } = useMutation({
    mutationFn: async (startedEpoch: number) => {
      const data = await loadContractorWorkspace();
      return { data, startedEpoch };
    },
    onSuccess: ({ data, startedEpoch }) => {
      if (getContractorSessionEpoch() === startedEpoch && hasContractorSessionTokens()) {
        store.update((state) => hydrateContractorState(state, data));
      }
    },
    onError: (error: unknown, startedEpoch) => {
      if (
        error instanceof ContractorApiError &&
        error.status === 401 &&
        getContractorSessionEpoch() === startedEpoch
      ) {
        clearContractorTokens();
        store.update(clearContractorState);
      }
    },
    onSettled: () => setContractorHydrating(false),
  });
  useEffect(() => {
    if (mode !== 'product' || !hasCustomerSessionTokens() || hydration.current) return;
    hydration.current = true;
    hydrate(getCustomerSessionEpoch());
  }, [hydrate, mode]);
  useEffect(() => {
    if (mode !== 'product' || !hasContractorSessionTokens() || contractorHydration.current) return;
    contractorHydration.current = true;
    void hydrateContractor(getContractorSessionEpoch());
  }, [hydrateContractor, mode]);
  async function refreshContractor() {
    if (!hasContractorSessionTokens()) return false;
    setContractorHydrating(true);
    try {
      const result = await hydrateContractor(getContractorSessionEpoch());
      await contractorQuery.invalidateQueries({ queryKey: ['contractor-flow'] });
      return !!result.data;
    } catch {
      return false;
    }
  }
  return (
    <DemoContext.Provider
      value={{ store, customerHydrating, contractorHydrating, refreshContractor }}
    >
      {children}
    </DemoContext.Provider>
  );
}

export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error('DemoProvider is missing');
  const { store, customerHydrating, contractorHydrating, refreshContractor } = context;
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  return {
    state,
    customerHydrating,
    contractorHydrating,
    refreshContractor,
    account: state.active ? state.accounts[state.active] : undefined,
    update: store.update.bind(store),
    updateAgreement: store.updateAgreement.bind(store),
  };
}

export function useCustomerConnection() {
  const mode = useContext(NavigationMode);
  const { state, customerHydrating } = useDemo();
  const hasTokens = useHasCustomerSessionTokens();
  const userId = state.customer.userId;
  return mode === 'product' && !customerHydrating && typeof userId === 'string' && hasTokens
    ? userId
    : '';
}

export function useCustomerQuery<T>(
  key: readonly unknown[],
  queryFn: () => Promise<T>,
  options: { enabled?: boolean; initialData?: T; refetchInterval?: number } = {},
) {
  const user = useCustomerConnection();
  return useQuery({
    queryKey: ['customer-flow', user, ...key],
    queryFn,
    ...options,
    enabled: !!user && options.enabled !== false,
  });
}

export function useCustomerProject(enabled = true) {
  const { state } = useDemo();
  const { sessionId, approval, version } = state.customer;
  const id = typeof sessionId === 'string' ? sessionId : '';
  const approved = !!approval && approval === version;
  const saved = state.customerProject;
  return useCustomerQuery(
    ['project', id, version, approved],
    () => loadCustomerProject(id, approved),
    {
      enabled: enabled && !!id,
      initialData: saved?.id === id && saved.approved === approved ? saved : undefined,
      refetchInterval: 15000,
    },
  );
}

export function useCustomerAction<T, R>(
  action: (data: T) => Promise<R>,
  refresh: readonly string[] = ['project', 'projects', 'threads', 'notifications'],
) {
  const user = useCustomerConnection();
  const query = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSettled: async () => {
      if (!user) return;
      await Promise.all(
        refresh.map((key) => query.invalidateQueries({ queryKey: ['customer-flow', user, key] })),
      );
    },
  });
}

export function useCustomerProjectSwitcher() {
  const user = useCustomerConnection();
  const { update } = useDemo();
  const query = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const startedEpoch = getCustomerSessionEpoch();
      if (!user || !hasCustomerSessionTokens()) return false;
      const [session, workspace] = await Promise.all([
        customerApi.getSession(id),
        customerApi.businessProfile(),
      ]);
      const version = session.tzDocument?.version;
      const approved = !!version && version === session.tzDocument?.approvedVersion;
      const project = await loadCustomerProject(id, approved);
      if (getCustomerSessionEpoch() !== startedEpoch || !hasCustomerSessionTokens()) return false;
      query.setQueryData(
        ['customer-flow', user, 'project', id, String(version ?? ''), approved],
        project,
      );
      update((draft) => activateCustomerProject(draft, session, project, workspace.documents));
      return true;
    },
  });
}

export function useCustomerFavorite() {
  const { state, update } = useDemo();
  const userId = useCustomerConnection();
  const favorites = Array.isArray(state.customer.favorites) ? state.customer.favorites : [];
  const { mutate, isPending } = useCustomerAction(
    async (ids: string[]) => {
      const user = await customerApi.updateAccount({ favoriteContractorIds: ids });
      if (user.role === 'customer' && user.id === userId)
        update((draft) => {
          if (draft.customer.userId === userId) syncCustomerUser(draft, user);
        });
    },
    ['catalogue'],
  );
  return {
    isPending,
    toggle(id: string) {
      const next = favorites.includes(id)
        ? favorites.filter((item) => item !== id)
        : [...favorites, id];
      if (userId) mutate(next);
      else
        update((draft) => {
          draft.customer.favorites = next;
        });
    },
  };
}

export function useCustomerNotifications(enabled = true) {
  return useCustomerQuery(['notifications'], customerApi.notifications, {
    enabled,
    refetchInterval: 15000,
  });
}

export function useReadCustomerNotifications() {
  const user = useCustomerConnection();
  const query = useQueryClient();
  return useMutation({
    mutationFn: customerApi.markNotificationsRead,
    onSuccess: (data) => query.setQueryData(['customer-flow', user, 'notifications'], data),
  });
}

export function useContractorConnection() {
  const mode = useContext(NavigationMode);
  const { state, contractorHydrating } = useDemo();
  const hasTokens = useHasContractorSessionTokens();
  const id = state.contractor?.contractorId;
  return mode === 'product' && !contractorHydrating && typeof id === 'string' && hasTokens
    ? id
    : '';
}

export function useContractorQuery<T>(
  key: readonly unknown[],
  queryFn: () => Promise<T>,
  options: { enabled?: boolean; initialData?: T; refetchInterval?: number } = {},
) {
  const contractor = useContractorConnection();
  return useQuery({
    queryKey: ['contractor-flow', contractor, ...key],
    queryFn,
    ...options,
    enabled: !!contractor && options.enabled !== false,
  });
}

export function useContractorAction<T, R>(
  action: (data: T) => Promise<R>,
  refresh: readonly string[] = ['workspace', 'marketplace', 'bids', 'proposals', 'threads'],
) {
  const contractor = useContractorConnection();
  const query = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSettled: async () => {
      if (!contractor) return;
      await Promise.all(
        refresh.map((key) =>
          query.invalidateQueries({ queryKey: ['contractor-flow', contractor, key] }),
        ),
      );
    },
  });
}

export function useContractorWorkspace(enabled = true) {
  return useContractorQuery(['workspace'], loadContractorWorkspace, {
    enabled,
    refetchInterval: 20000,
  });
}

export function useContractorAlerts(enabled = true) {
  const { state } = useDemo();
  const workspace = useContractorWorkspace(enabled);
  const read = state.active ? (state.accounts[state.active]?.readAlerts ?? []) : [];
  return {
    workspace,
    items: workspace.data ? contractorAlerts(workspace.data, read) : [],
  };
}

export function useReadContractorAlerts() {
  const { state, update } = useDemo();
  const active = state.active;
  return (keys: string[]) => {
    if (!active || !keys.length) return;
    update((draft) => {
      const team = draft.accounts[active];
      if (!team) return;
      const read = Array.isArray(team.readAlerts) ? team.readAlerts : [];
      team.readAlerts = [...new Set([...read, ...keys])];
    });
  };
}

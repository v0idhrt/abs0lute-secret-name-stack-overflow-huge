import {
  type BusinessDocument,
  type BusinessWorkspaceResponse,
  COLLABORATION_PROPOSAL_STATUS_LABELS,
  type CollaborationProposal,
  type CollaborationProposalTzSnapshot,
  type CustomerCompanyContext,
  type CustomerNotification,
  type CustomerUser,
  type DiagnosticSession,
  type EmployeeRange,
  type OrderChatThread,
  type RequestType,
} from '@app/shared';
import { customerApi } from '../api/customer-api';
import type { AlertItem } from './inbox';
import type { Account, DemoState, Message } from './store';

const segmentByType = {
  knows_problem: 'Есть боль, но нет решения',
  knows_solution: 'Есть боль, есть решение',
  seeks_growth: 'Нет проблемы, ищу точки роста',
} satisfies Record<RequestType, string>;

export const customerRequestSegments = Object.values(segmentByType);
export function customerRequestType(segment: string): RequestType {
  if (segment === segmentByType.knows_solution) return 'knows_solution';
  if (segment === segmentByType.seeks_growth) return 'seeks_growth';
  return 'knows_problem';
}

const companyScales = {
  '1': 'До 10 человек',
  '2-10': 'До 10 человек',
  '11-50': '11–50 человек',
  '51-200': '51–250 человек',
  '51-250': '51–250 человек',
  '251+': 'Более 250 человек',
  '201-500': 'Более 250 человек',
  '501-1000': 'Более 250 человек',
  '1000+': 'Более 250 человек',
} satisfies Record<EmployeeRange, CustomerCompanyContext['scale']>;

export function businessContext(workspace: BusinessWorkspaceResponse) {
  const { profile, systems } = workspace;
  return {
    company: profile?.companyName ?? '',
    website: profile?.website ?? '',
    industry: profile?.industry.value ?? '',
    business: profile?.businessDescription.value ?? '',
    scale: profile?.employeeRange ? companyScales[profile.employeeRange] : '',
    software: systems.map((system) => system.name).join(', '),
  } satisfies Omit<CustomerCompanyContext, 'areas'>;
}

export function syncCustomerBusiness(state: DemoState, workspace: BusinessWorkspaceResponse) {
  const phone = state.phone.client;
  if (!phone) return;
  state.customerAccounts ??= {};
  state.customerAccounts[phone] = {
    ...state.customerAccounts[phone],
    business: businessContext(workspace),
  };
}

export function syncCustomerUser(state: DemoState, user: CustomerUser) {
  const phone = user.phone?.replace(/\D/g, '');
  if (!phone) throw new Error('У аккаунта заказчика нет номера телефона');
  const { customerProfile: profile } = user;
  state.phone.client = phone;
  state.clients[phone] = user.fullName;
  state.customerAccounts ??= {};
  state.customerAccounts[phone] = {
    ...state.customerAccounts[phone],
    email: profile.contactEmail ?? '',
    position: profile.position ?? '',
    muted: profile.preferences?.notificationsMuted ?? false,
    prefill: profile.preferences?.prefillCompany ?? true,
  };
  state.customer.userId = user.id;
  state.customer.favorites = profile.preferences?.favoriteContractorIds ?? [];
  state.customer.readAlerts = profile.preferences?.readNotificationIds ?? [];
}

export function syncDiagnosticSession(
  state: DemoState,
  session: DiagnosticSession,
  documents: BusinessDocument[] = [],
) {
  const c = state.customer;
  const sameSession = c.sessionId === session.id;
  const pairs = session.diagnosisPairs ?? [];
  const tz = session.tzDocument;
  const spec =
    !tz && session.status === 'completed' ? (session.result?.technicalSpec ?? null) : null;
  const specSection = (...ids: string[]) =>
    spec?.sections.find((item) => ids.includes(item.id))?.content ?? '';
  const fallbackResult = !pairs.length && session.status === 'completed' ? session.result : null;
  const hasBriefDone =
    session.status !== 'questioning' ||
    Boolean(session.brief) ||
    pairs.length > 0 ||
    Boolean(session.result);
  const ranges = session.deadline ?? tz;
  const documentId = session.attachedDocumentIds[0] ?? '';
  const document = documents.find((item) => item.id === documentId);
  const fileName = document?.originalName ?? (c.documentId === documentId ? c.fileName : '');
  const previousAnalysisReady =
    typeof c.analysisProfileReady === 'string' ? c.analysisProfileReady : '';
  for (const key of Object.keys(c)) {
    if (key.startsWith('chat:')) delete c[key];
  }
  for (const item of session.refinementHistory ?? []) {
    const key = 'chat:' + pairs.findIndex((pair) => pair.id === item.proposedPair.id);
    const history = c[key];
    c[key] = [
      ...(Array.isArray(history) ? history : []),
      'Вы · ' + item.prompt,
      'ПоДелу · ' + item.changes.join(' · '),
    ];
  }
  const resolvedProblems = pairs.length
    ? pairs.map((pair) => pair.problem)
    : fallbackResult
      ? [fallbackResult.taskCard.confirmedProblem || session.rawQuery]
      : [];
  const resolvedCauses = pairs.length
    ? pairs.map((pair) => pair.cause)
    : fallbackResult
      ? [fallbackResult.taskCard.rootCauses.map((item) => item.cause).join('; ')]
      : [];
  const resolvedTargets = pairs.length
    ? pairs.map((pair) => pair.target)
    : fallbackResult
      ? [fallbackResult.taskCard.desiredOutcome]
      : [];
  const resolvedSolutions = pairs.length
    ? pairs.map((pair) => pair.solution)
    : fallbackResult
      ? [fallbackResult.aiAssessment.suggestedNextStep || fallbackResult.aiAssessment.rationale]
      : [];
  const resolvedReasons = pairs.length
    ? pairs.map((pair) => pair.reason)
    : fallbackResult
      ? [fallbackResult.aiAssessment.rationale]
      : [];
  const resolvedAiNeeds = pairs.length
    ? pairs.map((pair) => pair.aiNeeded)
    : fallbackResult
      ? [fallbackResult.aiAssessment.isAiNeeded ? 'Нужно проверить на пилоте' : 'Не требуется']
      : [];
  Object.assign(c, session.brief, session.companyContext, {
    sessionId: session.id,
    sessionStatus: session.status,
    briefDone: hasBriefDone ? 'yes' : '',
    draftId: session.id,
    businessRequestId: session.businessRequestId,
    businessProfileId: session.businessProfileId,
    requestType: session.requestType,
    segment: segmentByType[session.requestType],
    problem: session.rawQuery,
    website: session.companyContext?.website ?? session.websiteUrl ?? '',
    documentId,
    attachment: documentId ? 'doc:' + documentId : '',
    fileName: documentId ? fileName : '',
    pairIds: pairs.map((pair) => pair.id),
    problems: resolvedProblems,
    causes: resolvedCauses,
    targets: resolvedTargets,
    solutions: resolvedSolutions,
    reasons: resolvedReasons,
    aiNeeds: resolvedAiNeeds,
    estimatePriceMin: String(session.estimate?.priceMin ?? spec?.estimatedBudgetRange.minRub ?? ''),
    estimatePriceMax: String(session.estimate?.priceMax ?? spec?.estimatedBudgetRange.maxRub ?? ''),
    estimateWeeksMin: String(session.estimate?.weeksMin ?? ''),
    estimateWeeksMax: String(session.estimate?.weeksMax ?? ''),
    context:
      tz?.context ??
      (spec ? specSection('business_context', 'context') || spec.executiveSummary : ''),
    goal:
      tz?.goal ??
      (spec ? specSection('outcome', 'goal') || session.result?.taskCard.desiredOutcome || '' : ''),
    scope:
      tz?.scope ??
      (spec
        ? [specSection('problem'), specSection('approach')].filter(Boolean).join('\n\n') ||
          spec.executiveSummary
        : ''),
    acceptance:
      tz?.acceptance ??
      (spec
        ? specSection('acceptance', 'outcome') || session.result?.taskCard.desiredOutcome || ''
        : ''),
    requirements:
      tz?.requirements ??
      (spec
        ? [specSection('requirements'), specSection('integrations')].filter(Boolean).join('\n\n')
        : ''),
    deliverables: tz?.deliverables ?? '',
    timeline: tz?.timeline ?? (spec ? specSection('timeline_budget', 'timeline') : ''),
    risks: tz?.risks ?? '',
    version: String(tz?.version ?? (spec ? spec.version || 1 : '')),
    confirmed: tz?.confirmed || spec ? 'yes' : '',
    approval: String(tz?.approvedVersion ?? (spec?.approvedAt ? spec.version || 1 : '')),
    notes: tz?.notes ?? session.result?.customerNote ?? '',
    priceMin: String(
      tz?.budgetMin ?? spec?.definedBudgetRub ?? spec?.estimatedBudgetRange.minRub ?? '',
    ),
    priceMax: String(
      tz?.budgetMax ?? spec?.definedBudgetRub ?? spec?.estimatedBudgetRange.maxRub ?? '',
    ),
    weeksMin: String(ranges?.weeksMin ?? ''),
    weeksMax: String(ranges?.weeksMax ?? ''),
  });
  const isApproved = Boolean(tz?.approvedVersion || (spec && spec.approvedAt));
  if (!sameSession || !isApproved) c.picked = [];
  c.contextSources = ['problem', 'fileName', 'website', 'business', 'profileIndustry'].filter(
    (key) => c[key],
  );
  delete c.onboardingDraftId;
  const syncedWebsite = typeof c.website === 'string' ? c.website : '';
  const syncedBusiness = typeof c.business === 'string' ? c.business : '';
  if (previousAnalysisReady === `ready:${syncedWebsite}|${syncedBusiness}`) {
    c.analysisProfileReady = previousAnalysisReady;
  } else {
    delete c.analysisProfileReady;
  }
}

export async function loadCustomerSession(token?: string, preferredSessionId?: string) {
  const [user, workspace, { sessions }] = await Promise.all([
    customerApi.me(token),
    customerApi.businessProfile(token),
    customerApi.listSessions(token),
  ]);
  if (user.role !== 'customer') throw new Error('Войдите в аккаунт заказчика');
  const active = sessions.find((session) => session.id === preferredSessionId) ?? sessions[0];
  const session = active ? await customerApi.getSession(active.id, token) : undefined;
  return { user, workspace, session };
}

export function startCustomerProjectDraft(
  state: DemoState,
  request: Record<string, string> & { draftId: string },
) {
  const phone = state.phone.client;
  const account = phone ? state.customerAccounts?.[phone] : undefined;
  const prefill = account?.prefill !== false;
  const business =
    prefill && account?.business
      ? {
          ...account.business,
          profileIndustry: account.business.industry ?? '',
        }
      : {};
  const preserved: Record<string, string | string[]> = {};
  if (typeof state.customer.userId === 'string') preserved.userId = state.customer.userId;
  if (Array.isArray(state.customer.favorites)) preserved.favorites = state.customer.favorites;
  if (Array.isArray(state.customer.readAlerts)) preserved.readAlerts = state.customer.readAlerts;

  state.customer = {
    ...business,
    ...preserved,
    ...request,
    onboardingDraftId: request.draftId,
    sessionStatus: '',
    briefDone: '',
  };
  delete state.pendingRequest;
  delete state.customerProject;
  delete state.publication;
  delete state.challenges?.client;
  delete state.confirmed.client;
  delete state.customerVerificationToken;
}

export function hydrateCustomerState(
  state: DemoState,
  { user, workspace, session }: Awaited<ReturnType<typeof loadCustomerSession>>,
  consumeRequest = false,
) {
  const cached = state.customer;
  const sameUser = cached.userId === user.id;
  const localDraft = sameUser && cached.onboardingDraftId;
  const pending = consumeRequest ? state.pendingRequest : undefined;
  const business = businessContext(workspace);
  const prefill = user.customerProfile.preferences?.prefillCompany !== false;
  const context = prefill ? { ...business, profileIndustry: business.industry } : {};
  if (pending) {
    state.customer = { ...context, ...pending, onboardingDraftId: pending.draftId };
    delete state.pendingRequest;
  } else if (localDraft) {
    state.customer = cached;
  } else if (session) {
    state.customer = sameUser && cached.sessionId === session.id ? cached : context;
    syncDiagnosticSession(state, session, workspace.documents);
  } else {
    state.customer = context;
  }
  syncCustomerUser(state, user);
  syncCustomerBusiness(state, workspace);
}

export async function loadCustomerProject(id: string, approved: boolean) {
  const [marketplace, { proposals }, overview] = await Promise.all([
    customerApi.marketplace(id),
    customerApi.proposals(id),
    approved ? customerApi.collaborationOverview(id) : undefined,
  ]);
  const bid = marketplace.bids.find(
    (item) => item.status === 'selected' || item.status === 'converted_to_project',
  );
  const contractorId = overview?.primaryContractorId ?? bid?.contractorId;
  const thread = marketplace.threads.find((item) => item.contractorId === contractorId);
  const interaction = overview?.interactions.find((item) => item.contractorId === contractorId);
  const threadId = thread?.id ?? interaction?.threadId ?? bid?.threadId;
  const agreement = approved && threadId ? await customerApi.agreement(threadId) : undefined;
  const dealId =
    agreement?.formatNegotiation.linkedDealId ?? overview?.activeDealId ?? thread?.dealId;
  const deal = dealId ? await customerApi.deal(dealId) : undefined;
  return {
    id,
    approved,
    proposals,
    marketplace,
    overview,
    contractorId,
    threadId,
    agreement,
    deal,
  };
}

export type CustomerProjectState = Awaited<ReturnType<typeof loadCustomerProject>>;

export function activateCustomerProject(
  state: DemoState,
  session: DiagnosticSession,
  project: CustomerProjectState,
  documents: BusinessDocument[],
) {
  if (state.customer.sessionId !== session.id) {
    const { userId, favorites, readAlerts } = state.customer;
    state.customer = { userId, favorites, readAlerts, sessionStatus: '', briefDone: '' };
  }
  syncDiagnosticSession(state, session, documents);
  state.customerProject = project;
  state.orderId = session.id;
}

export function formatTzSnapshot(snapshot: CollaborationProposalTzSnapshot) {
  return [
    snapshot.executiveSummary,
    ...snapshot.sections.map(({ title, content }) => title + '\n' + content),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function customerInvitation(proposal: CollaborationProposal) {
  const snapshot = proposal.approvedTzSnapshot;
  return {
    id: proposal.sessionId,
    recipient: proposal.contractorId,
    name: proposal.contractorName,
    title: snapshot.title,
    industry: '',
    problem: snapshot.executiveSummary,
    summary: snapshot.executiveSummary,
    version: String(snapshot.version),
    status: COLLABORATION_PROPOSAL_STATUS_LABELS[proposal.status],
    history: proposal.statusHistory?.map(({ status, at, tzVersion }) =>
      [
        COLLABORATION_PROPOSAL_STATUS_LABELS[status],
        new Date(at).toLocaleString('ru-RU'),
        'ТЗ №' + tzVersion,
      ].join(' · '),
    ) ?? [COLLABORATION_PROPOSAL_STATUS_LABELS[proposal.status]],
    createdAt: proposal.sentAt,
    spec: formatTzSnapshot(snapshot),
    notes: proposal.customerNote ?? undefined,
    letter: proposal.coverLetter ?? undefined,
    budget: proposal.definedBudgetRub ?? undefined,
  };
}

export function customerThreadAccount(thread: OrderChatThread): Account {
  const messages: Message[] = thread.messages.map((message) => ({
    author: message.senderRole === 'customer' ? 'customer' : 'contractor',
    text: message.body,
    at: message.createdAt,
    file: message.attachment,
  }));
  return {
    name: thread.contractorName,
    company: thread.contractorName,
    identity: thread.contractorId,
    verification: 'approved',
    threads: { [thread.sessionId]: messages },
    profile: {},
    legal: {},
    cases: [],
    responses: {},
    projects: {},
  };
}

export function customerAlert(item: CustomerNotification): AlertItem {
  const kinds = {
    invitation: 'invite',
    reply: 'reply',
    chat: 'chat',
    agreement: 'project',
    deal: 'project',
    result: 'result',
  } as const;
  return {
    key: item.id,
    id: item.sessionId,
    kind: kinds[item.kind],
    peer: item.contractorId ?? undefined,
    at: item.createdAt,
    detail: item.detail,
    title: item.title,
    read: item.read,
  };
}

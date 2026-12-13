import {
  CASE_VERIFICATION_STATUS_LABELS,
  type CollaborationProposal,
  type CommercialProposalVersion,
  type ContractorFullProfile,
  type ContractorLegalStatus,
  type ContractorPortfolioCase,
  type CustomerAgreementTerms,
  type ExecutorProposalInboxItem,
  type ExecutorUser,
  type ListExecutorProposalsResponse,
  type ListMarketplaceOrdersResponse,
  type ListMyBidsResponse,
  type ListOrderChatThreadsResponse,
  type ListProjectDealsResponse,
  ORDER_BID_COST_TYPE_LABELS,
  ORDER_BID_STATUS_LABELS,
  type OrderBid,
  type OrderChatThread,
  type ProjectDeal,
  type ThreadCollaborationStateResponse,
} from '@app/shared';
import { type Order, orderFromMarketplace, orderSpec } from '@/entities/order';
import { contractorApi } from '../api/contractor-api';
import type { AlertItem } from './inbox';
import type { Account, DemoState, Message, PortfolioCase, Project, Reply } from './store';

/**
 * Backend-backed contractor workspace.
 *
 * The PoDelu contractor screens were written against the demo `Account` model,
 * so this module maps the real `apps/api` payloads onto the same shapes and
 * keeps every screen working unchanged in both `viewer` and `product` modes.
 */
export type ContractorWorkspace = {
  user: ExecutorUser;
  profile: ContractorFullProfile;
  marketplace: ListMarketplaceOrdersResponse;
  bids: ListMyBidsResponse;
  proposals: ListExecutorProposalsResponse;
  threads: ListOrderChatThreadsResponse;
  deals: ListProjectDealsResponse;
};

export type ContractorProjectState = {
  orderId: string;
  contractorId: string;
  threadId: string;
  bidId: string;
  dealId: string;
  collaboration: ThreadCollaborationStateResponse | null;
  deal: ProjectDeal | null;
  thread: OrderChatThread | null;
  order: Order;
};

const verification: Record<string, string> = {
  draft: 'draft',
  pending_review: 'pending',
  needs_clarification: 'revision',
  approved: 'approved',
  rejected: 'rejected',
  suspended: 'suspended',
};

const legalStatusByType: Record<string, ContractorLegalStatus> = {
  'Юридическое лицо': 'legal_entity',
  ИП: 'sole_proprietor',
  Самозанятый: 'self_employed',
  'Физлицо без специального статуса': 'individual_no_status',
};

const typeByLegalStatus: Record<ContractorLegalStatus, string> = {
  legal_entity: 'Юридическое лицо',
  sole_proprietor: 'ИП',
  self_employed: 'Самозанятый',
  individual_no_status: 'Физлицо без специального статуса',
};

const organizationFormat: Record<string, string> = {
  individual: 'Индивидуальный специалист',
  team: 'Команда специалистов',
  company: 'ИТ-компания или студия',
};

const organizationFormatByLabel: Record<string, 'individual' | 'team' | 'company'> = {
  'Индивидуальный специалист': 'individual',
  'Команда специалистов': 'team',
  'ИТ-компания или студия': 'company',
};

const workFormat: Record<string, string> = {
  remote: 'Удалённо',
  onsite: 'Очно',
  hybrid: 'Оба варианта',
};

const workFormatByLabel: Record<string, 'remote' | 'onsite' | 'hybrid'> = {
  Удалённо: 'remote',
  Очно: 'onsite',
  'Оба варианта': 'hybrid',
};

const bidStatus: Record<string, string> = {
  sent: 'Отправлен',
  under_review: 'На рассмотрении',
  in_discussion: 'В обсуждении',
  rejected: 'Отклонён',
  withdrawn: 'Отозван',
  selected: 'Перешёл в проект',
  other_contractor_selected: 'Выбран другой исполнитель',
  converted_to_project: 'Перешёл в проект',
};

const caseStatus: Record<string, string> = {
  draft: 'Черновик',
  unverified: 'Черновик',
  pending_review: 'На проверке',
  needs_clarification: 'Нужны уточнения',
  partially_verified: 'Частично подтверждён',
  verified: 'Подтверждён',
  rejected: 'Отклонён',
};

export function contractorLegalStatus(legalType: string): ContractorLegalStatus {
  return legalStatusByType[legalType] ?? 'individual_no_status';
}

export function contractorLegalType(status: ContractorLegalStatus): string {
  return typeByLegalStatus[status] ?? 'Физлицо без специального статуса';
}

export function contractorOrganizationFormat(label: string) {
  return organizationFormatByLabel[label] ?? 'individual';
}

export function contractorOrganizationFormatLabel(value: string) {
  return organizationFormat[value] ?? 'Индивидуальный специалист';
}

export function contractorWorkFormat(label: string) {
  return workFormatByLabel[label] ?? 'remote';
}

export function contractorWorkFormatLabel(value: string) {
  return workFormat[value] ?? 'Удалённо';
}

const EXAMPLE_CASE_COVERS = new Set(['contour', 'metric', 'studio']);
const DIRECT_IMAGE_URL_RE = /^https?:\/\/.+\.(webp|png|jpe?g)(\?.*)?$/i;

function extractCasePhotoId(link: string): string | null {
  if (link.startsWith('photo:')) return link.slice(6) || null;
  if (
    EXAMPLE_CASE_COVERS.has(link) ||
    link.startsWith('data:image/') ||
    link.startsWith('/') ||
    DIRECT_IMAGE_URL_RE.test(link)
  ) {
    return link;
  }
  return null;
}

export function contractorCaseFields(item: ContractorPortfolioCase): Record<string, string> {
  const documents: PortfolioCase['documents'] = {};
  for (const document of item.supportingDocuments ?? []) {
    const slot =
      document.kind === 'contract_proof'
        ? 'contract'
        : document.kind === 'execution_or_payment_proof'
          ? 'evidence'
          : undefined;
    if (slot && !documents[slot])
      documents[slot] = { id: document.id, name: document.fileName ?? 'Документ' };
  }
  const externalMediaLinks = (item.mediaLinks ?? []).filter((link) => !extractCasePhotoId(link));
  return {
    type: item.projectKind === 'commercial' ? 'Коммерческий' : 'Некоммерческий',
    title: item.title,
    industry: item.clientIndustry,
    period: item.periodLabel,
    role: item.contractorRole,
    task: item.businessProblem,
    solution: item.solutionDescription,
    stack: item.technologies.join(', '),
    result: item.resultDescription,
    price: item.costRub ? String(item.costRub) : '',
    entity: item.executionLegalEntityName ?? '',
    entityRelation: item.executionLegalEntityRelationNote ?? '',
    nda: item.isNda ? 'yes' : '',
    ...(externalMediaLinks.length ? { externalMediaLinks: externalMediaLinks.join('\n') } : {}),
    summary: [
      item.clientIndustry,
      item.periodLabel,
      item.contractorRole,
      item.businessProblem,
      item.solutionDescription,
      item.technologies.join(', '),
      item.resultDescription,
    ]
      .filter(Boolean)
      .join(' · '),
  };
}

export function contractorCase(item: ContractorPortfolioCase): PortfolioCase {
  const documents: PortfolioCase['documents'] = {};
  for (const document of item.supportingDocuments ?? []) {
    const slot =
      document.kind === 'contract_proof'
        ? 'contract'
        : document.kind === 'execution_or_payment_proof'
          ? 'evidence'
          : undefined;
    if (slot && !documents[slot])
      documents[slot] = { id: document.id, name: document.fileName ?? 'Документ' };
  }
  const photos = (item.mediaLinks ?? []).flatMap((link) => {
    const photoId = extractCasePhotoId(link);
    return photoId ? [photoId] : [];
  });
  return {
    id: item.id,
    status:
      caseStatus[item.verificationStatus] ??
      CASE_VERIFICATION_STATUS_LABELS[item.verificationStatus],
    fields: contractorCaseFields(item),
    photos,
    documents,
    history: [
      {
        at: item.updatedAt,
        status: caseStatus[item.verificationStatus] ?? item.verificationStatus,
        note: item.managerReviewComment ?? '',
      },
    ],
  };
}

export function contractorAccountFrom(
  { user, profile, deals }: Pick<ContractorWorkspace, 'user' | 'profile' | 'deals'>,
  previous?: Account,
): Account {
  const legal = profile.legalProfile;
  const projects = Object.fromEntries(
    deals.deals.map((deal) => [deal.sourceOrderId ?? deal.sessionId, projectFromDeal(deal)]),
  );
  const mappedVerification =
    profile.verificationStatus === 'draft' && legal.legalStatus === 'individual_no_status'
      ? 'unresolved'
      : (verification[profile.verificationStatus] ?? 'none');
  const preservedLogo =
    profile.avatarUrl || (typeof previous?.profile.logo === 'string' ? previous.profile.logo : '');
  return {
    name: user.fullName,
    company: profile.displayName,
    identity: profile.id,
    verification: mappedVerification,
    favorites: previous?.favorites ?? [],
    readAlerts: previous?.readAlerts ?? [],
    legalDraft: previous?.legalDraft,
    verificationHistory: profile.verificationDecisionHistory.map((item) => ({
      at: item.decidedAt,
      actor: 'manager',
      status: verification[item.decision] ?? item.decision,
      note: item.comment,
    })),
    profile: {
      format: organizationFormat[profile.organizationFormat],
      about: profile.shortDescription,
      services: profile.services,
      solutions: profile.solutionTypes,
      technologies: profile.technologies,
      industries: profile.industries,
      region: profile.city,
      workMode: workFormat[profile.workFormat],
      teamSize: profile.teamSize ? String(profile.teamSize) : '',
      minBudget: profile.minBudgetRub === null ? '' : String(profile.minBudgetRub),
      website: profile.website ?? '',
      professionalLink: profile.githubUrl ?? '',
      portfolioLink: profile.website ?? profile.githubUrl ?? '',
      logo: preservedLogo,
      achievements: profile.achievements.map((item) => item.title).join('; '),
      email: user.email,
      mail: profile.settings.emailNotifications ? 'yes' : '',
      hideTeamSize: profile.settings.hideExactTeamSizePublicly ? 'yes' : '',
      headline: profile.headline,
    },
    legal: {
      type: legal.legalStatus ? contractorLegalType(legal.legalStatus) : '',
      inn: legal.inn ?? '',
      legalName: legal.legalName ?? '',
      registrationId: legal.ogrnOrOgrnip ?? '',
      representative: legal.representativeFullName ?? '',
      role: legal.representativePosition ?? '',
      authority: legal.authorityConfirmed ? 'Подтверждено' : '',
      selfStatus: legal.selfEmployedStatusConfirmed ? 'yes' : '',
      comment: profile.additionalInfoForManager ?? '',
    },
    cases: profile.cases.map(contractorCase),
    responses: {},
    threads: {},
    projects,
  };
}

export function contractorThreadAccount(thread: OrderChatThread): Account {
  return {
    name: thread.customerDisplayLabel,
    company: thread.customerDisplayLabel,
    identity: thread.sessionId,
    verification: 'approved',
    threads: { [thread.sessionId]: messagesOf(thread) },
    profile: {},
    legal: {},
    cases: [],
    responses: {},
    projects: {},
  };
}

function messagesOf(thread: OrderChatThread): Message[] {
  return thread.messages.map((message) => ({
    author: message.senderRole === 'customer' ? 'customer' : 'contractor',
    text: message.body,
    at: message.createdAt,
    file: message.attachment,
  }));
}

export function contractorThreadMessages(thread: OrderChatThread): Message[] {
  return messagesOf(thread);
}

export function contractorReply(bid: OrderBid): Reply {
  return {
    fields: {
      amount: String(bid.proposedCostRub ?? bid.proposedCostMinRub ?? ''),
      weeks: bid.proposedTimelineDays
        ? String(Math.max(1, Math.round(bid.proposedTimelineDays / 7)))
        : '',
      pricing: bid.costType ? ORDER_BID_COST_TYPE_LABELS[bid.costType] : '',
      letter: bid.coverLetter ?? '',
      cases: bid.attachedCaseIds.join(', '),
    },
    status: bidStatus[bid.status] ?? ORDER_BID_STATUS_LABELS[bid.status],
    history:
      bid.statusHistory?.map((entry) => ({
        status: bidStatus[entry.status] ?? ORDER_BID_STATUS_LABELS[entry.status],
        at: entry.at,
        fields: {
          amount: String(entry.proposedCostRub ?? entry.proposedCostMinRub ?? ''),
          weeks: entry.proposedTimelineDays
            ? String(Math.max(1, Math.round(entry.proposedTimelineDays / 7)))
            : '',
          pricing: bid.costType ? ORDER_BID_COST_TYPE_LABELS[bid.costType] : '',
          letter: entry.coverLetter ?? '',
          cases: entry.attachedCaseIds.join(', '),
        },
        version: entry.tzVersion ? String(entry.tzVersion) : undefined,
      })) ?? undefined,
  };
}

export function proposalOrder(item: ExecutorProposalInboxItem): Order {
  const proposal = item.proposal;
  return {
    id: proposal.sessionId,
    version: String(proposal.approvedTzSnapshot.version),
    createdAt: proposal.sentAt,
    scale: proposal.desiredTimelineLabel,
    customerName: item.publicCompanyLabel,
    title: proposal.approvedTzSnapshot.title,
    industry: item.industry,
    problem: item.businessProblem,
    summary: proposal.approvedTzSnapshot.executiveSummary,
    spec: orderSpec(proposal.approvedTzSnapshot),
    notes: proposal.customerNote ?? undefined,
    letter: proposal.coverLetter ?? undefined,
    budget: proposal.definedBudgetRub ?? undefined,
    weeks: proposalWeeks(proposal.desiredTimeline),
    recipient: proposal.contractorId,
  };
}

const proposalTimelineWeeks: Record<string, number> = {
  asap_pilot_2_4_weeks: 3,
  '1_2_months': 6,
  '3_4_months': 14,
  '6_plus_months': 24,
};

function proposalWeeks(timeline: string) {
  return proposalTimelineWeeks[timeline];
}

export function contractorInvite(item: ExecutorProposalInboxItem) {
  const proposal = item.proposal;
  return {
    ...proposalOrder(item),
    recipient: proposal.contractorId,
    status: proposalStatus(proposal),
    history: proposal.statusHistory?.map(
      ({ status, at, tzVersion }) =>
        proposalStatusLabel(status) +
        ' · ' +
        new Date(at).toLocaleString('ru-RU') +
        ' · ТЗ №' +
        tzVersion,
    ) ?? [proposalStatus(proposal)],
  };
}

function proposalStatus(proposal: CollaborationProposal) {
  return proposalStatusLabel(proposal.status);
}

function proposalStatusLabel(status: CollaborationProposal['status']) {
  const labels: Record<CollaborationProposal['status'], string> = {
    sent: 'Новое',
    viewed: 'Просмотрено',
    interested: 'В обсуждении',
    accepted: 'Условия согласованы',
    declined: 'Отклонено',
    withdrawn: 'Отозвано',
    other_contractor_selected: 'Выбран другой исполнитель',
  };
  return labels[status] ?? status;
}

export function threadForOrder(threads: ListOrderChatThreadsResponse['threads'], orderId: string) {
  return (
    threads.find((thread) => thread.orderId === orderId) ??
    threads.find((thread) => thread.sessionId === orderId)
  );
}

const safeStatus: Record<string, string> = {
  negotiating_terms: 'Оффер отправлен',
  terms_agreed: 'Ожидает резервирования',
  awaiting_payment_reservation: 'Ожидает резервирования',
  in_progress: 'В работе',
  delivered: 'На приёмке',
  under_acceptance: 'На приёмке',
  returned_for_rework: 'Нужна доработка',
  accepted: 'Принят',
  completed: 'Принят',
  partially_completed: 'Выполнен частично',
  awaiting_efficiency_evaluation: 'Принят',
  metrics_submitted: 'Принят',
  metrics_verified: 'Принят',
  efficiency_evaluation_completed: 'Принят',
  efficiency_not_evaluated: 'Принят',
  awaiting_customer_action: 'Принят',
  cancelled: 'Отменён',
  disputed: 'Спор на рассмотрении куратора',
};

const lifecycleStatus: Record<string, string> = {
  negotiating: 'Оффер отправлен',
  commercial_terms_accepted: 'Оффер отправлен',
  awaiting_format_confirmation: 'Оффер отправлен',
  collaboration_agreed: 'Ожидает резервирования',
  safe_deal_onboarding: 'Ожидает резервирования',
  external_collaboration_agreed: 'Согласовано',
  in_progress: 'В работе',
  cancelled: 'Отменён',
};

function metricTerms(metrics: Extract<CustomerAgreementTerms, { format: 'safe_deal' }>['metrics']) {
  const out: Record<string, string> = {};
  metrics.slice(0, 3).forEach((metric, index) => {
    const key = index === 0 ? '' : String(index + 1);
    out['metric' + key] = metric.name;
    out['unit' + key] = metric.unit;
    out['direction' + key] = metric.direction === 'decrease' ? 'Снижение' : 'Рост';
    out['baseline' + key] = metric.baselineValue === null ? '' : String(metric.baselineValue);
    out['plan' + key] = metric.baselinePlan ?? '';
    out['source' + key] = metric.source;
    out['method' + key] = metric.method;
    out['owner' + key] = metric.responsibleParty === 'customer' ? 'Заказчик' : 'Исполнитель';
    out['date' + key] = metric.measurementDate;
  });
  return out;
}

function agreementTerms(
  base: Record<string, string>,
  agreement: CustomerAgreementTerms | undefined,
): Record<string, string> {
  if (!agreement || agreement.format !== 'safe_deal') return base;
  return {
    ...base,
    start: agreement.startDate,
    stages: agreement.stagePlan,
    responsibility: agreement.responsibility,
    acceptance: agreement.acceptanceCriteria,
    payment: agreement.payment === 'by_stage' ? 'По этапам' : 'По приёмке',
    changes: agreement.changePolicy,
    cancel: agreement.cancellationPolicy,
    ...metricTerms(agreement.metrics),
  };
}

function versionTerms(version: CommercialProposalVersion): Record<string, string> {
  return agreementTerms(
    {
      version: String(version.tzVersion),
      author: version.proposedByRole === 'customer' ? 'customer' : 'contractor',
      sentAt: version.createdAt,
      amount: String(version.costRub),
      weeks: String(Math.max(1, Math.round(version.timelineDays / 7))),
      scope: version.deliverableSummary,
    },
    version.agreement,
  );
}

function dealTerms(deal: ProjectDeal, tzVersion: string): Record<string, string> {
  return agreementTerms(
    {
      version: tzVersion,
      amount: String(deal.agreedCostRub),
      weeks: String(Math.max(1, Math.round(deal.agreedTimelineDays / 7))),
      scope: deal.expectedResultSummary,
      acceptance: deal.agreement?.format === 'safe_deal' ? deal.agreement.acceptanceCriteria : '',
    },
    deal.agreement,
  );
}

function projectStatus(
  deal: ProjectDeal | undefined,
  collaboration: ThreadCollaborationStateResponse | null,
) {
  if (deal?.format === 'safe_deal' && deal.safeDealStatus)
    return safeStatus[deal.safeDealStatus] ?? '';
  if (deal?.format === 'external' && deal.externalStatus)
    return deal.externalStatus === 'completed_externally'
      ? 'Завершён'
      : deal.externalStatus === 'pending_confirmation'
        ? 'Ожидает завершения'
        : deal.externalStatus === 'cancelled'
          ? 'Отменён'
          : 'Согласовано';
  if (collaboration?.formatNegotiation.lifecycleStatus)
    return lifecycleStatus[collaboration.formatNegotiation.lifecycleStatus] ?? '';
  return '';
}

function metricsStatus(deal: ProjectDeal | undefined) {
  const states = deal?.metrics?.map((metric) => metric.validationStatus) ?? [];
  if (states.some((state) => state === 'checked_by_curator')) return 'Проверено';
  if (states.some((state) => state === 'needs_clarification')) return 'Нужны уточнения';
  if (states.some((state) => state === 'declared' || state === 'confirmed_by_counterparty'))
    return 'На проверке';
  return '';
}

function styleTerms(deal: ProjectDeal): Record<string, string> {
  if (!deal.agreement || deal.agreement.format !== 'safe_deal') return {};
  return metricTerms(deal.agreement.metrics);
}

function dealWork(deal: ProjectDeal | undefined) {
  if (!deal) return undefined;
  const openDispute = deal.disputes?.find((dispute) => dispute.status !== 'resolved');
  return {
    deadline: deal.currentDeadlineAt ?? undefined,
    payment: deal.contractorPaidOutAt
      ? ('paid' as const)
      : deal.safeDealStatus === 'cancelled'
        ? ('refunded' as const)
        : undefined,
    acceptedAt: deal.acceptedAt ?? undefined,
    request: openDispute
      ? {
          kind: 'dispute' as const,
          by: (openDispute.openedByRole === 'executor' ? 'contractor' : 'customer') as
            | 'contractor'
            | 'customer',
          note: openDispute.reason,
        }
      : undefined,
    records: (deal.stages ?? []).flatMap((stage) =>
      stage.submissions.map((submission) => ({
        at: submission.submittedAt,
        actor: 'contractor' as const,
        action: 'deliver' as const,
        note: submission.description,
      })),
    ),
  };
}

function dealMetrics(deal: ProjectDeal | undefined) {
  if (!deal?.metrics?.length) return undefined;
  const values: Record<string, string> = {
    period: deal.metrics[0]?.measuredAfterPeriodLabel ?? '',
    cost: deal.financialEvaluation?.actualDevelopmentCostRub
      ? String(deal.financialEvaluation.actualDevelopmentCostRub)
      : '',
    effect: deal.implementationAssessment?.effectSummary ?? '',
    evidence: deal.metrics[0]?.evidence[0]?.referenceOrSummary ?? '',
  };
  deal.metrics.slice(0, 3).forEach((metric, index) => {
    const key = index === 0 ? '' : String(index + 1);
    values['measured' + key] =
      metric.measuredAfterValue === null ? '' : String(metric.measuredAfterValue);
  });
  return values;
}

export function projectFromDeal(deal: ProjectDeal): Project {
  const tzVersion = String(deal.agreedTzSnapshot.version || '1');
  const stageCount = deal.stages?.length ?? 0;
  const published =
    deal.closureSummary?.casePublicityControl === 'public_anonymous' ||
    deal.closureSummary?.casePublicityControl === 'public_with_client';
  return {
    kind: deal.format === 'safe_deal' ? 'safe' : 'external',
    status: projectStatus(deal, null),
    terms: { ...dealTerms(deal, tzVersion), ...styleTerms(deal) },
    versions: [],
    events: [
      deal.projectTitle,
      ...(deal.stages ?? []).map(
        (stage) => 'Этап ' + stage.order + ' · ' + stage.title + ' · ' + stage.amountRub + ' ₽',
      ),
    ].filter(Boolean),
    agreement: {
      proposer:
        deal.offerVersions.at(-1)?.proposedByRole === 'customer' ? 'customer' : 'contractor',
      revision: [deal.updatedAt, deal.safeDealStatus ?? deal.externalStatus ?? '', stageCount].join(
        ':',
      ),
      completionBy: deal.externalStatus === 'pending_confirmation' ? 'customer' : undefined,
    },
    work: dealWork(deal),
    metrics: dealMetrics(deal),
    metricsStatus: metricsStatus(deal),
    published,
    assessment: { history: [], consent: published },
  };
}

export function projectFromState(
  state: ContractorProjectState,
  deal: ProjectDeal | undefined = state.deal ?? undefined,
  collaboration: ThreadCollaborationStateResponse | null = state.collaboration,
): Project | undefined {
  if (!deal && !collaboration?.proposalVersions?.length) return undefined;
  const tzVersion = String(
    collaboration?.currentTzVersion ?? deal?.agreedTzSnapshot.version ?? '1',
  );
  const active = collaboration?.activeProposal ?? collaboration?.proposalVersions.at(-1) ?? null;
  const versions = (collaboration?.proposalVersions ?? []).map(versionTerms);
  const terms = active
    ? versionTerms(active)
    : deal
      ? dealTerms(deal, tzVersion)
      : { version: tzVersion };
  const format = deal
    ? deal.format === 'safe_deal'
      ? ('safe' as const)
      : ('external' as const)
    : active?.agreement?.format === 'external'
      ? ('external' as const)
      : ('safe' as const);
  const published =
    deal?.closureSummary?.casePublicityControl === 'public_anonymous' ||
    deal?.closureSummary?.casePublicityControl === 'public_with_client';
  return {
    kind: format,
    status: projectStatus(deal, collaboration),
    terms: { ...terms, ...(deal ? styleTerms(deal) : {}) },
    versions,
    events:
      collaboration?.statusHistory.map(
        (entry) => entry.summary + ' · ' + new Date(entry.createdAt).toLocaleString('ru-RU'),
      ) ?? [],
    agreement: {
      proposer: active?.proposedByRole === 'customer' ? 'customer' : 'contractor',
      revision: [
        collaboration?.formatNegotiation.updatedAt ?? '',
        versions.length,
        deal?.safeDealStatus ?? deal?.externalStatus ?? '',
        deal?.updatedAt ?? '',
      ].join(':'),
      accepted: collaboration?.formatNegotiation.acceptedProposalVersion ?? undefined,
      completionBy:
        collaboration?.formatNegotiation.externalCompletionRequestedBy === 'executor'
          ? 'contractor'
          : collaboration?.formatNegotiation.externalCompletionRequestedBy === 'customer'
            ? 'customer'
            : undefined,
      note: active?.customerFeedback ?? undefined,
    },
    work: dealWork(deal),
    metrics: dealMetrics(deal),
    metricsStatus: metricsStatus(deal),
    published,
    assessment: { history: [], consent: published },
  };
}

export function offersFromDeals(deals: ProjectDeal[]) {
  return Object.fromEntries(
    deals.map((deal) => [deal.sourceOrderId ?? deal.sessionId, projectFromDeal(deal)]),
  );
}

export async function loadContractorWorkspace(): Promise<ContractorWorkspace> {
  const [user, profile, marketplace, bids, proposals, threads, deals] = await Promise.all([
    contractorApi.me(),
    contractorApi.profile(),
    contractorApi.marketplace(),
    contractorApi.bids(),
    contractorApi.proposals(),
    contractorApi.threads(),
    contractorApi.deals(),
  ]);
  if (user.role !== 'executor') throw new Error('Войдите в аккаунт исполнителя');
  return { user, profile, marketplace, bids, proposals, threads, deals };
}

export function hydrateContractorState(
  state: DemoState,
  { user, profile, deals, bids, threads }: ContractorWorkspace,
) {
  const previous = state.accounts[profile.id];
  const account = contractorAccountFrom({ user, profile, deals }, previous);
  account.responses = Object.fromEntries(
    bids.bids.map((bid) => [bid.orderId, contractorReply(bid)]),
  );
  account.threads = Object.fromEntries(
    threads.threads.map((thread) => [thread.orderId ?? thread.sessionId, messagesOf(thread)]),
  );
  state.contractor = {
    userId: user.id,
    contractorId: profile.id,
  };
  state.active = profile.id;
  state.accounts[profile.id] = account;
}

export function clearContractorState(state: DemoState) {
  const contractorId = state.contractor?.contractorId;
  delete state.contractor;
  delete state.contractorProject;
  if (contractorId && state.active === contractorId) delete state.active;
  if (contractorId) delete state.accounts[contractorId];
}

export async function loadContractorProject(
  workspace: ContractorWorkspace,
  orderId: string,
): Promise<ContractorProjectState> {
  const thread = threadForOrder(workspace.threads.threads, orderId);
  const bid =
    workspace.bids.bids.find((item) => item.orderId === orderId) ??
    workspace.bids.bids.find((item) => item.threadId === thread?.id);
  const deal =
    workspace.deals.deals.find((item) => item.sourceOrderId === orderId) ??
    workspace.deals.deals.find((item) => item.sessionId === orderId) ??
    workspace.deals.deals.find((item) => item.threadId === thread?.id);
  const listing =
    workspace.marketplace.orders.find((item) => item.id === orderId) ??
    workspace.marketplace.orders.find((item) => item.sessionId === orderId);
  const proposal = workspace.proposals.proposals.find(
    (item) => item.proposal.sessionId === orderId,
  );
  const order = listing
    ? orderFromMarketplace(listing)
    : proposal
      ? proposalOrder(proposal)
      : bid
        ? orderFromBid(bid)
        : fallbackOrder(orderId);
  const threadId = thread?.id ?? deal?.threadId ?? bid?.threadId ?? '';
  const dealId = deal?.id ?? thread?.dealId ?? '';
  const [collaboration, detail] = await Promise.all([
    threadId ? contractorApi.collaboration(threadId).catch(() => null) : null,
    dealId ? contractorApi.deal(dealId).catch(() => null) : null,
  ]);
  return {
    orderId,
    contractorId: workspace.profile.id,
    threadId,
    bidId: bid?.id ?? '',
    dealId,
    collaboration,
    deal: detail ?? deal ?? null,
    thread: thread ?? null,
    order,
  };
}

function orderFromBid(bid: OrderBid): Order {
  return {
    id: bid.orderId,
    title: bid.orderTitle,
    industry: '',
    problem: bid.coverLetter ?? '',
    summary: bid.proposedTimelineLabel ?? '',
    spec: '',
    budget: bid.proposedCostRub ?? undefined,
    weeks: bid.proposedTimelineDays
      ? Math.max(1, Math.round(bid.proposedTimelineDays / 7))
      : undefined,
  };
}

function fallbackOrder(orderId: string): Order {
  return {
    id: orderId,
    title: 'Заказ',
    industry: '',
    problem: '',
    summary: '',
    spec: '',
  };
}

export function contractorAlerts(
  workspace: ContractorWorkspace,
  read: readonly string[],
): AlertItem[] {
  const items: AlertItem[] = [];
  const seen = new Set(read);
  for (const thread of workspace.threads.threads) {
    const last = thread.messages.at(-1);
    if (!last || last.senderRole !== 'customer') continue;
    const id = thread.sessionId;
    items.push({
      key: 'msg:' + thread.id + ':' + thread.messages.length,
      id,
      peer: thread.id,
      kind: 'chat',
      title: 'Сообщение · ' + thread.customerDisplayLabel,
      detail: thread.projectTitle + ' — ' + (last.body || last.attachment?.name || ''),
      at: last.createdAt,
      read: seen.has('msg:' + thread.id + ':' + thread.messages.length),
    });
  }
  for (const item of workspace.proposals.proposals) {
    const proposal = item.proposal;
    if (!['sent', 'viewed'].includes(proposal.status)) continue;
    items.push({
      key: 'invite:' + proposal.id + ':' + proposal.status,
      id: proposal.sessionId,
      kind: 'invite',
      title: 'Приглашение · ' + proposalStatus(proposal),
      detail: proposal.approvedTzSnapshot.title,
      at: proposal.sentAt,
      read: seen.has('invite:' + proposal.id + ':' + proposal.status),
    });
  }
  for (const deal of workspace.deals.deals) {
    items.push({
      key: 'deal:' + deal.id + ':' + deal.updatedAt,
      id: deal.sourceOrderId ?? deal.sessionId,
      kind: 'project',
      title: 'Проект · ' + projectFromDeal(deal).status,
      detail: deal.projectTitle,
      at: deal.updatedAt,
      read: seen.has('deal:' + deal.id + ':' + deal.updatedAt),
    });
    if (deal.acceptedAt)
      items.push({
        key: 'result:' + deal.id + ':' + deal.acceptedAt,
        id: deal.sourceOrderId ?? deal.sessionId,
        kind: 'result',
        title: 'Результат принят',
        detail: deal.projectTitle,
        at: deal.acceptedAt,
        read: seen.has('result:' + deal.id + ':' + deal.acceptedAt),
      });
  }
  const decision = workspace.profile.verificationDecisionHistory.at(-1);
  if (decision)
    items.push({
      key: 'check:' + decision.id,
      id: '',
      kind: 'verification',
      title: 'Проверка аккаунта',
      detail: decision.comment || 'Обновлён статус проверки',
      at: decision.decidedAt,
      read: seen.has('check:' + decision.id),
    });
  return items.sort(
    (a, b) => Number(a.read) - Number(b.read) || (b.at || '').localeCompare(a.at || ''),
  );
}

export function contractorUnread(workspace: ContractorWorkspace, read: readonly string[]) {
  return contractorAlerts(workspace, read).filter((item) => !item.read).length;
}

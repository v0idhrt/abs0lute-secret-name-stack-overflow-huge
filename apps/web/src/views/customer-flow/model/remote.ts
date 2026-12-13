import {
  type CollaborationProposalTzSnapshot,
  type CommercialProposalVersion,
  type CreateCommercialProposalRequest,
  type CustomerAgreementTerms,
  type MarketplaceOrder,
  ORDER_BID_COST_TYPE_LABELS,
  ORDER_BID_STATUS_LABELS,
  type OrderBid,
  type ProjectDeal,
  type ThreadCollaborationStateResponse,
} from '@app/shared';
import { useQueryClient } from '@tanstack/react-query';
import type { Order } from '@/entities/order';
import {
  type Account,
  type AgreementRemote,
  customerApi,
  customerErrorMessage,
  type DemoState,
  formatTzSnapshot,
  type Material,
  type Project,
  type ResultsRemote,
  useCustomerConnection,
  type WorkAction,
  type WorkRemote,
} from '@/entities/session';
import type { Candidate } from './project';

type RemoteState = NonNullable<DemoState['customerProject']>;
type SafeAgreementTerms = Extract<CustomerAgreementTerms, { format: 'safe_deal' }>;

const suffixes = ['', '2', '3'];

function metricTerms(metrics: SafeAgreementTerms['metrics']): Record<string, string> {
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
  awaiting_efficiency_evaluation: 'Принят',
  metrics_submitted: 'Принят',
  metrics_verified: 'Принят',
  efficiency_evaluation_completed: 'Принят',
  efficiency_not_evaluated: 'Принят',
  awaiting_customer_action: 'Принят',
  cancelled: 'Отменён',
  disputed: 'В работе',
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

function projectStatus(
  deal: ProjectDeal | undefined,
  agreement: ThreadCollaborationStateResponse | undefined,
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
  if (agreement?.formatNegotiation.lifecycleStatus)
    return lifecycleStatus[agreement.formatNegotiation.lifecycleStatus] ?? '';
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

function bidFields(bid: OrderBid): Record<string, string> {
  return {
    amount: String(bid.proposedCostRub ?? bid.proposedCostMinRub ?? ''),
    weeks: bid.proposedTimelineDays
      ? String(Math.max(1, Math.round(bid.proposedTimelineDays / 7)))
      : '',
    pricing: bid.costType ? ORDER_BID_COST_TYPE_LABELS[bid.costType] : '',
    letter: bid.coverLetter ?? '',
    cases: bid.attachedCaseIds.join(', '),
  };
}

function fallbackCandidate(bid: OrderBid): Candidate {
  return {
    id: bid.contractorId,
    name: bid.contractorName,
    about: bid.contractorHeadline,
    details: '',
    score: 0,
    reasons: [],
    skills: [],
    entries: [],
    featured: {
      title: bid.contractorName,
      summary: bid.contractorHeadline,
      outcome: '',
      demo: false,
    },
    directions: [],
    technologies: [],
    level: '',
    results: [],
    useExamples: false,
  };
}

function snapshotOf(
  proposal: RemoteState['proposals'][number] | undefined,
  deal: ProjectDeal | undefined,
): CollaborationProposalTzSnapshot | undefined {
  return proposal?.approvedTzSnapshot ?? deal?.agreedTzSnapshot;
}

export type RemoteMarketView = {
  id: string;
  order?: Order;
  team?: Account;
  project?: Project;
  chosen: string;
  live: boolean;
  orderBoard: MarketplaceOrder | undefined;
  replies: {
    team: Candidate;
    reply: { fields: Record<string, string>; status: string };
    bid: OrderBid;
    account: Account | undefined;
  }[];
  threads: RemoteState['marketplace']['threads'];
};

/**
 * Maps the real customer project payload onto the demo `Project`/`Order`/`Account`
 * shapes so the shared deal widgets can render it without any markup change.
 */
export function buildRemoteMarket(
  remote: RemoteState | undefined,
  teams: Candidate[],
): RemoteMarketView | undefined {
  if (!remote) return undefined;
  const { agreement, deal } = remote;
  const contractorId = remote.contractorId ?? '';
  const proposal = contractorId
    ? remote.proposals.find((item) => item.contractorId === contractorId)
    : remote.proposals[0];
  const snapshot = snapshotOf(proposal, deal) ?? remote.marketplace.order?.approvedTzSnapshot;
  const tzVersion = String(agreement?.currentTzVersion ?? snapshot?.version ?? '1');
  const active = agreement?.activeProposal ?? agreement?.proposalVersions.at(-1) ?? null;
  const versions = (agreement?.proposalVersions ?? []).map(versionTerms);
  const terms = active
    ? versionTerms(active)
    : deal
      ? dealTerms(deal, tzVersion)
      : { version: tzVersion };
  const status = projectStatus(deal, agreement);
  const kind: Project['kind'] = deal ? (deal.format === 'safe_deal' ? 'safe' : 'external') : 'safe';
  const published =
    deal?.closureSummary?.casePublicityControl === 'public_anonymous' ||
    deal?.closureSummary?.casePublicityControl === 'public_with_client';
  const metrics = dealMetrics(deal);
  const currentMetricsStatus = metricsStatus(deal);
  const order: Order | undefined =
    contractorId || snapshot || remote.marketplace.order
      ? {
          id: remote.id,
          version: tzVersion,
          title:
            agreement?.projectTitle ||
            remote.marketplace.order?.title ||
            proposal?.approvedTzSnapshot.title ||
            'Проект',
          industry: remote.marketplace.order?.industry ?? '',
          problem: snapshot?.executiveSummary ?? '',
          summary: deal?.expectedResultSummary ?? terms.scope ?? '',
          spec: snapshot ? formatTzSnapshot(snapshot) : '',
          budget: deal?.agreedCostRub ?? remote.marketplace.order?.definedBudgetRub ?? undefined,
          weeks: deal ? Math.max(1, Math.round(deal.agreedTimelineDays / 7)) : undefined,
        }
      : undefined;
  const project: Project | undefined = contractorId
    ? {
        kind,
        status,
        terms: { ...terms, ...(deal ? styleTerms(deal) : {}) },
        versions,
        events:
          agreement?.statusHistory.map(
            (entry) => `${entry.summary} · ${new Date(entry.createdAt).toLocaleString('ru-RU')}`,
          ) ?? [],
        agreement: {
          proposer: active?.proposedByRole === 'customer' ? 'customer' : 'contractor',
          revision: [
            agreement?.formatNegotiation.updatedAt ?? '',
            versions.length,
            deal?.safeDealStatus ?? deal?.externalStatus ?? '',
            deal?.updatedAt ?? '',
          ].join(':'),
          accepted: agreement?.formatNegotiation.acceptedProposalVersion ?? undefined,
          completionBy:
            agreement?.formatNegotiation.externalCompletionRequestedBy === 'executor'
              ? 'contractor'
              : agreement?.formatNegotiation.externalCompletionRequestedBy === 'customer'
                ? 'customer'
                : undefined,
          note: active?.customerFeedback ?? undefined,
        },
        work: dealWork(deal),
        metrics,
        metricsStatus: currentMetricsStatus,
        published,
        assessment: { history: [], consent: published },
      }
    : undefined;
  const team: Account | undefined =
    contractorId && project
      ? {
          name: deal?.contractorName ?? agreement?.contractorName ?? proposal?.contractorName ?? '',
          company:
            deal?.contractorName ?? agreement?.contractorName ?? proposal?.contractorName ?? '',
          identity: contractorId,
          verification: 'approved',
          profile: {},
          legal: {},
          cases: [],
          responses: {},
          threads: {},
          projects: { [remote.id]: project },
        }
      : undefined;
  const replies = remote.marketplace.bids.map((bid) => ({
    team: teams.find((candidate) => candidate.id === bid.contractorId) ?? fallbackCandidate(bid),
    reply: {
      fields: bidFields(bid),
      status: ORDER_BID_STATUS_LABELS[bid.status],
    },
    bid,
    account: undefined,
  }));
  return {
    id: remote.id,
    order,
    team,
    project,
    chosen: contractorId,
    live:
      remote.marketplace.order?.status === 'open' &&
      (remote.marketplace.order?.publicationLifecycle === 'published' ||
        remote.marketplace.order?.publicationLifecycle === undefined),
    orderBoard: remote.marketplace.order ?? undefined,
    replies,
    threads: remote.marketplace.threads,
  };
}

export function remoteWorkActions(deal: ProjectDeal | undefined): WorkAction[] {
  if (!deal || deal.format !== 'safe_deal') return [];
  const stage = deal.stages?.find((item) => item.status === 'under_acceptance');
  if (stage) return ['accept', 'revise', 'dispute'];
  const status = deal.safeDealStatus;
  if (status === 'terms_agreed' || status === 'awaiting_payment_reservation') return ['reserve'];
  if (status === 'in_progress') return ['materials'];
  if (status === 'returned_for_rework') return ['materials'];
  return [];
}

export function remoteResultsActions(deal: ProjectDeal | undefined): ResultsRemote['actions'] {
  if (!deal || deal.format !== 'safe_deal') return [];
  const status = deal.safeDealStatus;
  const active = [
    'accepted',
    'completed',
    'awaiting_efficiency_evaluation',
    'metrics_submitted',
    'metrics_verified',
    'efficiency_evaluation_completed',
    'efficiency_not_evaluated',
  ].includes(status ?? '');
  if (!active) return [];
  const metrics = deal.metrics ?? [];
  const verified = metrics.some((metric) => metric.validationStatus === 'checked_by_curator');
  const submitted = metrics.some(
    (metric) =>
      metric.validationStatus === 'declared' ||
      metric.validationStatus === 'confirmed_by_counterparty',
  );
  if (verified) {
    const published =
      deal.closureSummary?.casePublicityControl === 'public_anonymous' ||
      deal.closureSummary?.casePublicityControl === 'public_with_client';
    return published ? ['revoke'] : ['allow'];
  }
  if (submitted) return ['verify'];
  return ['submit'];
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function safeMetrics(terms: Record<string, string>): SafeAgreementTerms['metrics'] {
  const keys = suffixes.filter((suffix) => (terms['metric' + suffix] ?? '').trim());
  return keys.slice(0, 3).map((suffix) => ({
    name: terms['metric' + suffix],
    unit: terms['unit' + suffix] || 'шт.',
    direction:
      terms['direction' + suffix] === 'Снижение' ? ('decrease' as const) : ('increase' as const),
    baselineValue:
      (terms['baseline' + suffix] ?? '').trim() === '' ? null : Number(terms['baseline' + suffix]),
    baselinePlan: (terms['plan' + suffix] ?? '').trim() || undefined,
    source: terms['source' + suffix] || 'Источник уточняется',
    method: terms['method' + suffix] || 'Метод уточняется',
    responsibleParty:
      terms['owner' + suffix] === 'Исполнитель' ? ('executor' as const) : ('customer' as const),
    measurementDate: (terms['date' + suffix] || '').slice(0, 10) || today(),
  }));
}

function proposalRequest(
  kind: 'safe' | 'external',
  terms: Record<string, string>,
): CreateCommercialProposalRequest {
  const request: CreateCommercialProposalRequest = {
    costRub: Math.max(0, Math.round(Number(terms.amount) || 0)),
    timelineDays: Math.max(1, Math.round((Number(terms.weeks) || 1) * 7)),
    deliverableSummary: (terms.scope || 'Согласованный объём работ').slice(0, 3000),
    startConditions: ['after_terms_agreed'],
    additionalExpensesState: 'none',
    oneTimeExpenses: [],
    recurringExpenses: [],
    attachmentNames: [],
  };
  if (kind === 'external') return { ...request, agreement: { format: 'external' as const } };
  const metrics = safeMetrics(terms);
  if (metrics.length < 2) return request;
  return {
    ...request,
    agreement: {
      format: 'safe_deal' as const,
      startDate: (terms.start || '').slice(0, 10) || today(),
      stagePlan: terms.stages || 'Этапы согласованы сторонами',
      responsibility: terms.responsibility || 'Стороны действуют согласно договорённостям',
      acceptanceCriteria: terms.acceptance || 'Приёмка по согласованным критериям',
      payment: terms.payment === 'По этапам' ? ('by_stage' as const) : ('on_acceptance' as const),
      changePolicy: terms.changes || 'Изменения согласуются письменно',
      cancellationPolicy: terms.cancel || 'Отмена по согласованию сторон',
      metrics,
    },
  };
}

export function useRemoteMarketActions(remote: RemoteState | undefined, fallbackSessionId = '') {
  const query = useQueryClient();
  const user = useCustomerConnection();
  const sessionId = remote?.id ?? fallbackSessionId;
  const threadId = remote?.threadId ?? remote?.agreement?.threadId ?? '';
  const dealId = remote?.deal?.id ?? '';
  const active = remote?.agreement?.activeProposal ?? null;
  const deal = remote?.deal;
  async function refresh() {
    if (!user) return;
    await Promise.all(
      ['project', 'projects', 'threads', 'notifications'].map((key) =>
        query.invalidateQueries({ queryKey: ['customer-flow', user, key] }),
      ),
    );
  }
  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await refresh();
      return '';
    } catch (error) {
      return customerErrorMessage(error);
    }
  }
  const agreement: AgreementRemote = {
    async propose(kind, terms) {
      return run(async () => {
        if (!threadId) throw new Error('Переписка по проекту ещё не создана');
        await customerApi.sendAgreement(threadId, proposalRequest(kind, terms));
      });
    },
    async review(action, note) {
      return run(async () => {
        if (!active) throw new Error('Активное коммерческое предложение не найдено');
        await customerApi.reviewAgreement(active.id, {
          action:
            action === 'accept' ? 'accept' : action === 'reject' ? 'reject' : 'request_changes',
          comment: note || undefined,
        });
      });
    },
    async reopen(note) {
      return run(async () => {
        if (!threadId) throw new Error('Переписка по проекту ещё не создана');
        await customerApi.reopenAgreement(threadId, note || 'Пересогласование условий');
      });
    },
    async external(milestone) {
      return run(async () => {
        if (!threadId) throw new Error('Переписка по проекту ещё не создана');
        await customerApi.externalMilestone(threadId, milestone);
      });
    },
  };
  const work: WorkRemote = {
    actions: remoteWorkActions(deal),
    async act(action, input) {
      return run(async () => {
        if (!dealId) throw new Error('Сделка ещё не создана');
        if (action === 'reserve') {
          await customerApi.reservePayment(dealId);
          return;
        }
        if (action === 'materials') {
          await customerApi.uploadMaterial(
            dealId,
            'work_material',
            input.note || 'Материалы по проекту',
            input.file,
          );
          return;
        }
        if (action === 'accept' || action === 'revise') {
          const stage =
            deal?.stages?.find((item) => item.status === 'under_acceptance') ??
            deal?.stages?.find((item) => item.status === 'in_progress');
          if (!stage) throw new Error('Этап на приёмке не найден');
          await customerApi.reviewStage(dealId, stage.id, {
            action: action === 'accept' ? 'accept' : 'return_for_rework',
            criteriaVerdicts: {},
            evidence: [],
            remarks: input.note || (action === 'accept' ? 'Работы приняты' : 'Требуется доработка'),
            launchedInProduction: action === 'accept',
          });
          return;
        }
        if (action === 'dispute') {
          await customerApi.openDispute(dealId, {
            category: 'other',
            description: input.note || 'Спор по приёмке этапа',
            desiredResolution: input.note || 'Разрешить спор по этапу',
            relatedCriteriaIds: [],
            evidence: [],
          });
          return;
        }
        throw new Error('Действие недоступно для текущего состояния сделки');
      });
    },
    download: (file: Material) => customerApi.downloadMaterial(dealId, file.key),
  };
  const results: ResultsRemote = {
    actions: remoteResultsActions(deal),
    async act(action, values, file) {
      return run(async () => {
        if (!dealId) throw new Error('Сделка ещё не создана');
        if (action === 'submit') {
          if (!deal?.metrics?.length) throw new Error('Для сделки не заданы показатели');
          const measurements = deal.metrics.slice(0, 3).map((metric, index) => {
            const key = index === 0 ? '' : String(index + 1);
            return {
              metricId: metric.id,
              measuredAfterValue:
                (values['measured' + key] ?? '').trim() === ''
                  ? null
                  : Number(values['measured' + key]),
              measuredAfterPeriodLabel: values.period || 'После внедрения',
              comparableConditionsNote: values.evidence || null,
              evidenceKind: 'other' as const,
              evidenceTitle: (values.evidence || 'Подтверждение').slice(0, 200),
              evidenceSummary: values.evidence,
            };
          });
          await customerApi.submitMetrics(dealId, {
            actualCostRub: Number(values.cost) || undefined,
            effectSummary: values.effect || undefined,
            measurements,
          });
          if (file)
            await customerApi.uploadMaterial(
              dealId,
              'measurement',
              values.evidence || 'Замер',
              file,
            );
          return;
        }
        if (action === 'verify') {
          await customerApi.confirmMetrics(dealId, {
            decision: 'confirm',
            comment: values.note || undefined,
          });
          return;
        }
        if (action === 'allow' || action === 'publish') {
          await customerApi.casePublicity(dealId, { publicity: 'public_anonymous' });
          return;
        }
        if (action === 'revoke' || action === 'hide') {
          await customerApi.casePublicity(dealId, { publicity: 'private_hidden' });
          return;
        }
        throw new Error('Действие недоступно');
      });
    },
    download: (file: Material) => customerApi.downloadMaterial(dealId, file.key),
  };
  return {
    agreement,
    work,
    results,
    publish: () =>
      run(async () => {
        if (!sessionId) throw new Error('Сессия проекта не найдена');
        await customerApi.publish(sessionId, { hideCompanyName: false, hideWebsite: false });
      }),
    lifecycle: (action: 'publish' | 'pause' | 'resume' | 'close') =>
      run(async () => {
        if (!sessionId) throw new Error('Сессия проекта не найдена');
        await customerApi.marketplaceLifecycle(sessionId, { action });
      }),
    decideBid: (bidId: string, decision: 'in_review' | 'selected') =>
      run(async () => {
        if (!sessionId) throw new Error('Сессия проекта не найдена');
        await customerApi.decideBid(sessionId, bidId, { decision });
      }),
  };
}

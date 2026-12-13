import type {
  CreateCommercialProposalRequest,
  CustomerAgreementTerms,
  ProjectDeal,
} from '@app/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Order } from '@/entities/order';
import { contractorApi, contractorErrorMessage } from '../api/contractor-api';
import {
  type ContractorProjectState,
  type ContractorWorkspace,
  loadContractorProject,
  projectFromState,
} from './contractor-session';
import type { AgreementRemote, ResultsRemote, WorkRemote } from './customer-remote';
import type { Account } from './store';
import { useContractorConnection } from './store';
import type { Material, WorkAction } from './work';

type SafeAgreementTerms = Extract<CustomerAgreementTerms, { format: 'safe_deal' }>;

const suffixes = ['', '2', '3'];

function today() {
  return new Date().toISOString().slice(0, 10);
}

export function useContractorProjectQuery(
  workspace: ContractorWorkspace | undefined,
  orderId: string,
) {
  const contractorId = useContractorConnection();
  return useQuery({
    queryKey: ['contractor-flow', contractorId, 'project', orderId],
    queryFn: () => loadContractorProject(workspace as ContractorWorkspace, orderId),
    enabled: !!contractorId && !!workspace && !!orderId,
    refetchInterval: 15000,
  });
}

/** Account enriched with the live project so the shared widgets render it. */
export function contractorTeam(account: Account, state: ContractorProjectState): Account {
  const project = projectFromState(state);
  return {
    ...account,
    projects: project ? { ...account.projects, [state.orderId]: project } : { ...account.projects },
  };
}

export function contractorProjectView(account: Account, state: ContractorProjectState) {
  const team = contractorTeam(account, state);
  return { team, order: state.order, project: team.projects[state.orderId] };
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
      terms['owner' + suffix] === 'Заказчик' ? ('customer' as const) : ('executor' as const),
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

export function contractorWorkActions(deal: ProjectDeal | undefined): WorkAction[] {
  if (!deal || deal.format !== 'safe_deal') return [];
  const status = deal.safeDealStatus;
  if (status === 'disputed' || status === 'partially_completed' || status === 'cancelled')
    return [];
  if (status === 'returned_for_rework' || status === 'in_progress')
    return ['materials', 'deliver', 'dispute'];
  if (status === 'delivered' || status === 'under_acceptance') return ['materials', 'dispute'];
  return [];
}

export function contractorResultsActions(deal: ProjectDeal | undefined): ResultsRemote['actions'] {
  if (!deal || deal.format !== 'safe_deal') return [];
  const active = [
    'accepted',
    'completed',
    'awaiting_efficiency_evaluation',
    'metrics_submitted',
    'metrics_verified',
    'efficiency_evaluation_completed',
    'efficiency_not_evaluated',
    'awaiting_customer_action',
  ].includes(deal.safeDealStatus ?? '');
  if (!active) return [];
  const metrics = deal.metrics ?? [];
  const submitted = metrics.some((metric) =>
    ['declared', 'confirmed_by_counterparty', 'checked_by_curator'].includes(
      metric.validationStatus,
    ),
  );
  return submitted ? [] : ['submit'];
}

export function useContractorRemote(state: ContractorProjectState | undefined) {
  const query = useQueryClient();
  const contractorId = useContractorConnection();
  const threadId = state?.threadId ?? '';
  const dealId = state?.dealId ?? '';
  const active = state?.collaboration?.activeProposal ?? null;
  const deal = state?.deal ?? undefined;
  async function refresh() {
    if (!contractorId) return;
    await Promise.all(
      ['workspace', 'project', 'marketplace', 'bids', 'proposals', 'threads'].map((key) =>
        query.invalidateQueries({ queryKey: ['contractor-flow', contractorId, key] }),
      ),
    );
  }
  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await refresh();
      return '';
    } catch (error) {
      return contractorErrorMessage(error);
    }
  }
  const agreement: AgreementRemote = {
    async propose(kind, terms) {
      return run(async () => {
        if (!threadId) throw new Error('Переписка по проекту ещё не создана');
        await contractorApi.sendProposal(threadId, proposalRequest(kind, terms));
      });
    },
    async review(action, note) {
      return run(async () => {
        if (!active) throw new Error('Активное коммерческое предложение не найдено');
        await contractorApi.reviewProposal(active.id, {
          action:
            action === 'accept' ? 'accept' : action === 'reject' ? 'reject' : 'request_changes',
          comment: note || undefined,
        });
      });
    },
    async reopen(note) {
      return run(async () => {
        if (!threadId) throw new Error('Переписка по проекту ещё не создана');
        await contractorApi.reopenAgreement(threadId, note || 'Пересогласование условий');
      });
    },
    async external(milestone) {
      return run(async () => {
        if (!threadId) throw new Error('Переписка по проекту ещё не создана');
        await contractorApi.externalMilestone(threadId, milestone);
      });
    },
  };
  const work: WorkRemote = {
    actions: contractorWorkActions(deal),
    async act(action, input) {
      return run(async () => {
        if (!dealId) throw new Error('Сделка ещё не создана');
        if (action === 'materials') {
          await contractorApi.uploadMaterial(
            dealId,
            'work_material',
            input.note || 'Материалы по проекту',
            input.file,
          );
          return;
        }
        if (action === 'deliver') {
          const stage =
            deal?.stages?.find((item) => item.status === 'in_progress') ??
            deal?.stages?.find((item) => item.status === 'in_rework');
          if (!stage) throw new Error('Активный этап сделки не найден');
          await contractorApi.deliverStage(dealId, stage.id, {
            description: (input.note || 'Результат этапа передан на приёмку').slice(0, 3000),
            fulfilledCriteriaIds: stage.acceptanceCriteria.map((criterion) => criterion.id),
            artifacts: [],
            usageInstructions: input.note || null,
          });
          if (input.file)
            await contractorApi.uploadMaterial(
              dealId,
              'work_material',
              input.note || 'Материалы этапа',
              input.file,
            );
          return;
        }
        if (action === 'dispute') {
          const note = input.note.trim();
          if (note.length < 4) throw new Error('Опишите суть спора или вопроса к куратору');
          const stage =
            deal?.stages?.find((item) =>
              ['in_progress', 'in_rework', 'under_acceptance', 'delivered'].includes(item.status),
            ) ?? null;
          await contractorApi.openDispute(dealId, {
            category: 'other',
            stageId: stage?.id ?? null,
            description: note.slice(0, 3000),
            relatedCriteriaIds: [],
            evidence: [],
            desiredResolution: 'Помощь куратора по текущему этапу сделки',
          });
          if (input.file) await contractorApi.uploadMaterial(dealId, 'dispute', note, input.file);
          return;
        }
        throw new Error('Действие недоступно для текущего состояния сделки');
      });
    },
    download: (file: Material) => contractorApi.downloadMaterial(dealId, file.key),
  };
  const results: ResultsRemote = {
    actions: contractorResultsActions(deal),
    async act(action, values, file) {
      return run(async () => {
        if (!dealId) throw new Error('Сделка ещё не создана');
        if (action !== 'submit') throw new Error('Действие недоступно исполнителю');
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
        await contractorApi.submitMetrics(dealId, {
          actualCostRub: Number(values.cost) || undefined,
          effectSummary: values.effect || undefined,
          measurements,
        });
        if (file)
          await contractorApi.uploadMaterial(
            dealId,
            'measurement',
            values.evidence || 'Замер',
            file,
          );
      });
    },
    download: (file: Material) => contractorApi.downloadMaterial(dealId, file.key),
  };
  return { agreement, work, results };
}

export function contractorOrderId(order: Order) {
  return order.id;
}

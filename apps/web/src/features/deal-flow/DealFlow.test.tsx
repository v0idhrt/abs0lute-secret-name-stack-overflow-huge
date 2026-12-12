import type {
  CuratorUser,
  CuratorWorkspaceResponse,
  DealDisputeRecord,
  DealFinancialOperation,
  DealStage,
  DealTermsChangeRequest,
  ProjectDeal,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { CuratorWorkspace } from '@/features/staff-operations';
import { CuratorFlow04DealPanel, DealFlowPanel } from './index';

const NOW_ISO = '2026-12-12T10:00:00.000Z';
const DUE_ISO = '2026-12-20T10:00:00.000Z';
const OVERDUE_ISO = '2026-12-01T10:00:00.000Z';

const curatorUser: CuratorUser = {
  role: 'curator',
  id: '33333333-3333-4333-8333-333333333333',
  fullName: 'Алексей Куратор',
  email: 'curator@example.com',
  isDemo: false,
  createdAt: NOW_ISO,
};

function makeStage(overrides: Partial<DealStage> = {}): DealStage {
  return {
    id: 'stage-1',
    order: 1,
    title: 'Интеграция CRM и выгрузка',
    deliverable: 'Работающий коннектор обмена заявками',
    dueDays: 10,
    amountRub: 150000,
    status: 'in_progress',
    fundingStatus: 'reserved',
    acceptanceCriteria: [
      { id: 'crit-1', title: 'Заявки передаются в CRM без потерь', required: true },
      { id: 'crit-2', title: 'Логирование ошибок синхронизации настроено', required: true },
    ],
    startedAt: NOW_ISO,
    initialDeadlineAt: DUE_ISO,
    currentDeadlineAt: DUE_ISO,
    actualCompletedAt: null,
    delayReason: null,
    delayFaultParty: null,
    currentSubmissionVersion: 0,
    submissions: [],
    reworkRequests: [],
    reworkIterationsCount: 0,
    escalatedToCurator: false,
    latestCriteriaVerdicts: {},
    acceptanceDueAt: null,
    isOverdue: false,
    isAcceptanceOverdue: false,
    hasActiveDispute: false,
    curatorHelpRequested: false,
    curatorHelpNote: null,
    unilateralAcceptanceNote: null,
    usageInstructionsRequired: true,
    ...overrides,
  };
}

function makeDeal(overrides: Partial<ProjectDeal> = {}): ProjectDeal {
  return {
    id: 'deal-flow-1',
    sessionId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    customerUserId: '44444444-4444-4444-8444-444444444444',
    customerDisplayLabel: 'ООО Заказчик',
    contractorId: 'contractor-1',
    contractorOwnerUserId: '55555555-5555-4555-8555-555555555555',
    contractorName: 'Студия Интеграция',
    sourceOrderId: null,
    sourceProposalId: null,
    sourceBidId: null,
    threadId: null,
    projectTitle: 'Автоматизация обработки заявок',
    recommendedApproach: 'system_integration',
    agreedTzSnapshot: {
      title: 'ТЗ по интеграции CRM',
      version: 1,
      executiveSummary: 'Двусторонняя интеграция CRM и склада',
      sections: [],
    },
    format: 'safe_deal',
    externalStatus: null,
    safeDealStatus: 'in_progress',
    agreedCostRub: 300000,
    agreedTimelineDays: 20,
    expectedResultSummary: 'Автоматическая передача заявок между системами',
    customerConfirmedAgreement: true,
    contractorConfirmedAgreement: true,
    curatorUserId: curatorUser.id,
    curatorName: curatorUser.fullName,
    paymentReservedAt: NOW_ISO,
    workStartedAt: NOW_ISO,
    initialDeadlineAt: DUE_ISO,
    currentDeadlineAt: DUE_ISO,
    deliveredAt: null,
    deliverySummaryNote: null,
    acceptedAt: null,
    contractorPaidOutAt: null,
    launchedInProductionAt: null,
    scheduledEfficiencyEvaluationAt: null,
    offerVersions: [],
    deadlineHistory: [],
    disputes: [],
    metrics: [],
    financialEvaluation: null,
    customerCommissionRebateEligible: false,
    customerCommissionRebateNote: null,
    portfolioCaseId: null,
    acceptancePeriodDays: 5,
    stages: [
      makeStage(),
      makeStage({
        id: 'stage-2',
        order: 2,
        title: 'Обучение и передача в эксплуатацию',
        deliverable: 'Обученная команда и регламент поддержки',
        dueDays: 10,
        amountRub: 150000,
        status: 'awaiting_start',
        fundingStatus: 'unfunded',
        acceptanceCriteria: [
          { id: 'crit-3', title: 'Проведено обучение менеджеров', required: true },
        ],
        startedAt: null,
        initialDeadlineAt: null,
        currentDeadlineAt: null,
        usageInstructionsRequired: false,
      }),
    ],
    termsChangeRequests: [],
    terminations: [],
    financialOperations: [],
    dealOutcome: null,
    closureSummary: null,
    attentionFlags: {
      requiresCuratorAttention: false,
      reasons: [],
      isOverdue: false,
      isAcceptanceOverdue: false,
      hasActiveDispute: false,
      hasReworkEscalation: false,
      hasCuratorHelpRequest: false,
      hasUnderfundedNextStage: true,
      hasPendingTermsChange: false,
      hasPendingTermination: false,
    },
    reputationTransfer: {
      countsInReputation: true,
      acceptanceOutcome: null,
      delayResponsibility: 'none',
      obligationBreachStatus: 'not_confirmed',
      plannedTimelineDays: 20,
      actualTimelineDays: null,
      plannedDeadlineAt: DUE_ISO,
      actualCompletedAt: null,
      cooperationOutcome: null,
      lastSyncedAt: NOW_ISO,
    },
    activeViolationIds: [],
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (input instanceof Request) return input.url;
  if (input instanceof URL) return input.toString();
  return String(input);
}

function getRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  return init?.method ?? (input instanceof Request ? input.method : 'GET');
}

function renderWithQueryClient(ui: ReactElement) {
  const client = createQueryClient(false);
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return client;
}

describe('FLOW 04: Кабинет исполнителя (DealFlowPanel)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('показывает этапы, критерии, предупреждение о недофинансировании и сдаёт этап с обязательной инструкцией', async () => {
    const deal = makeDeal();
    const deliverPayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (method === 'POST' && url.endsWith('/api/v1/deals/deal-flow-1/stages/stage-1/deliver')) {
        deliverPayloads.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      return Response.json({}, { status: 404 });
    });

    renderWithQueryClient(
      <DealFlowPanel
        token="exec-token"
        deal={deal}
        viewerRole="executor"
        invalidateKeys={[['contractor', 'deals']]}
      />,
    );

    expect(screen.getByText('Обзор и этапы (FLOW 04)')).toBeInTheDocument();

    const stage1 = screen.getByRole('region', { name: 'Этап 1: Интеграция CRM и выгрузка' });
    expect(stage1).toHaveTextContent('В работе');
    expect(stage1).toHaveTextContent('Оплата зарезервирована');
    expect(stage1).toHaveTextContent('Заявки передаются в CRM без потерь');

    const stage2 = screen.getByRole('region', {
      name: 'Этап 2: Обучение и передача в эксплуатацию',
    });
    expect(stage2).toHaveTextContent('Ожидает начала');
    expect(stage2).toHaveTextContent('Ожидает резервирования оплаты');
    expect(
      within(stage2).getByText(
        'Этап не начат и сроки не отсчитываются до резервирования оплаты заказчиком.',
      ),
    ).toBeInTheDocument();

    const deliverForm = within(stage1).getByRole('form', {
      name: 'Передать на приёмку этап «Интеграция CRM и выгрузка»',
    });
    const instructionsInput = within(deliverForm).getByLabelText(
      'Инструкция по использованию (обязательно по ТЗ)',
    );
    expect(instructionsInput).toBeRequired();

    fireEvent.change(
      within(deliverForm).getByLabelText('Описание выполненных работ (обязательно)'),
      {
        target: { value: 'Реализован коннектор синхронизации заявок с ретраями и логами.' },
      },
    );
    fireEvent.change(within(deliverForm).getByLabelText(/Результаты работ \(файлы \/ ссылки/), {
      target: {
        value: 'Репозиторий | https://git.example.com/crm-sync\nАкт | connector-report.pdf',
      },
    });
    fireEvent.change(instructionsInput, {
      target: { value: 'Откройте панель администратора и нажмите «Запустить синхронизацию».' },
    });
    fireEvent.click(within(deliverForm).getByRole('button', { name: 'Передать на приёмку' }));

    await waitFor(() =>
      expect(deliverPayloads).toEqual([
        {
          description: 'Реализован коннектор синхронизации заявок с ретраями и логами.',
          fulfilledCriteriaIds: ['crit-1', 'crit-2'],
          artifacts: [
            {
              kind: 'link',
              title: 'Репозиторий',
              urlOrReference: 'https://git.example.com/crm-sync',
            },
            {
              kind: 'file',
              title: 'Акт',
              urlOrReference: 'connector-report.pdf',
            },
          ],
          usageInstructions: 'Откройте панель администратора и нажмите «Запустить синхронизацию».',
        },
      ]),
    );
    expect(await within(deliverForm).findByText('Этап передан на приёмку')).toBeInTheDocument();
  });

  it('оставляет инструкцию необязательной, если usageInstructionsRequired не задан', () => {
    const deal = makeDeal({
      stages: [makeStage({ usageInstructionsRequired: false })],
    });

    renderWithQueryClient(
      <DealFlowPanel token="exec-token" deal={deal} viewerRole="executor" invalidateKeys={[]} />,
    );

    const deliverForm = screen.getByRole('form', {
      name: 'Передать на приёмку этап «Интеграция CRM и выгрузка»',
    });
    const instructionsInput = within(deliverForm).getByLabelText(
      'Инструкция по использованию (если предусмотрена ТЗ)',
    );
    expect(instructionsInput).not.toBeRequired();
  });

  it('позволяет инициировать прекращение сделки и открыть спор со связанными критериями приёмки', async () => {
    const deal = makeDeal();
    const disputePayloads: unknown[] = [];
    const terminationPayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (method === 'POST' && url.endsWith('/api/v1/deals/deal-flow-1/disputes')) {
        disputePayloads.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      if (method === 'POST' && url.endsWith('/api/v1/deals/deal-flow-1/terminations')) {
        terminationPayloads.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      return Response.json({}, { status: 404 });
    });

    renderWithQueryClient(
      <DealFlowPanel token="exec-token" deal={deal} viewerRole="executor" invalidateKeys={[]} />,
    );

    const disputeForm = screen.getByRole('form', {
      name: 'Открытие спора по сделке «Автоматизация обработки заявок»',
    });
    fireEvent.change(within(disputeForm).getByLabelText('Категория спора'), {
      target: { value: 'unjustified_acceptance_refusal' },
    });
    fireEvent.change(within(disputeForm).getByLabelText('Затронутый этап'), {
      target: { value: 'stage-1' },
    });
    fireEvent.change(within(disputeForm).getByLabelText('Описание ситуации (обязательно)'), {
      target: { value: 'Заказчик отклоняет сданный этап вне критериев согласованного ТЗ.' },
    });
    fireEvent.click(
      within(disputeForm).getByLabelText(
        'Этап 1 (Интеграция CRM и выгрузка): Заявки передаются в CRM без потерь',
      ),
    );
    fireEvent.click(
      within(disputeForm).getByLabelText(
        'Этап 2 (Обучение и передача в эксплуатацию): Проведено обучение менеджеров',
      ),
    );
    fireEvent.change(within(disputeForm).getByLabelText('Связанные критерии и условия сделки'), {
      target: { value: 'Раздел 3.2 согласованного ТЗ' },
    });
    fireEvent.change(
      within(disputeForm).getByLabelText('Желаемый результат разрешения спора (обязательно)'),
      {
        target: { value: 'Подтвердить выполнение критериев этапа 1 и перечислить оплату.' },
      },
    );
    fireEvent.click(within(disputeForm).getByRole('button', { name: 'Открыть спор' }));

    await waitFor(() =>
      expect(disputePayloads).toEqual([
        {
          category: 'unjustified_acceptance_refusal',
          stageId: 'stage-1',
          description: 'Заказчик отклоняет сданный этап вне критериев согласованного ТЗ.',
          relatedCriteriaIds: ['crit-1', 'crit-3'],
          relatedTermsNote: 'Раздел 3.2 согласованного ТЗ',
          evidence: [],
          desiredResolution: 'Подтвердить выполнение критериев этапа 1 и перечислить оплату.',
        },
      ]),
    );

    const terminationForm = screen.getByRole('form', {
      name: 'Прекращение сделки «Автоматизация обработки заявок»',
    });
    fireEvent.change(within(terminationForm).getByLabelText('Сценарий прекращения'), {
      target: { value: 'mutual_consent' },
    });
    fireEvent.change(within(terminationForm).getByLabelText('Причина прекращения (обязательно)'), {
      target: { value: 'Изменение бизнес-приоритетов заказчика' },
    });
    fireEvent.change(within(terminationForm).getByLabelText('Описание ситуации (обязательно)'), {
      target: { value: 'Этап 1 выполнен полностью, этап 2 решено перенести на следующий год.' },
    });
    fireEvent.change(
      within(terminationForm).getByLabelText('Объём выполненных работ (обязательно)'),
      {
        target: { value: 'Коннектор CRM полностью готов и протестирован.' },
      },
    );
    fireEvent.change(
      within(terminationForm).getByLabelText('Предлагаемая выплата исполнителю, ₽'),
      {
        target: { value: '150000' },
      },
    );
    fireEvent.change(within(terminationForm).getByLabelText('Предлагаемый возврат заказчику, ₽'), {
      target: { value: '150000' },
    });
    fireEvent.click(
      within(terminationForm).getByRole('button', { name: 'Предложить прекращение сделки' }),
    );

    await waitFor(() =>
      expect(terminationPayloads).toEqual([
        {
          scenario: 'mutual_consent',
          reason: 'Изменение бизнес-приоритетов заказчика',
          description: 'Этап 1 выполнен полностью, этап 2 решено перенести на следующий год.',
          completedWorkSummary: 'Коннектор CRM полностью готов и протестирован.',
          proposedPayoutToContractorRub: 150000,
          proposedRefundToCustomerRub: 150000,
          evidence: [],
        },
      ]),
    );
  });
});

describe('FLOW 04: Кабинет заказчика (DealFlowPanel)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('проводит приёмку этапа (принять, доработка, помощь куратора) и резервирует оплату этапа 2', async () => {
    const deal = makeDeal({
      safeDealStatus: 'under_acceptance',
      stages: [
        makeStage({
          status: 'under_acceptance',
          currentSubmissionVersion: 1,
          acceptanceDueAt: DUE_ISO,
          submissions: [
            {
              version: 1,
              submittedAt: NOW_ISO,
              description: 'Сдаём интеграцию этапа 1',
              fulfilledCriteriaIds: ['crit-1', 'crit-2'],
              artifacts: [
                {
                  id: 'art-1',
                  kind: 'link',
                  title: 'Демо-стенд',
                  urlOrReference: 'https://demo.example.com',
                },
              ],
              usageInstructions: 'Запустите синхронизацию в настройках',
              acceptanceDueAt: DUE_ISO,
            },
          ],
        }),
        makeStage({
          id: 'stage-2',
          order: 2,
          title: 'Обучение и запуск',
          status: 'awaiting_start',
          fundingStatus: 'unfunded',
          amountRub: 150000,
          acceptanceCriteria: [{ id: 'crit-3', title: 'Обучение проведено', required: true }],
        }),
      ],
    });

    const reviewPayloads: unknown[] = [];
    const fundCalls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (method === 'POST' && url.endsWith('/api/v1/deals/deal-flow-1/stages/stage-1/review')) {
        reviewPayloads.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      if (method === 'POST' && url.endsWith('/api/v1/deals/deal-flow-1/stages/stage-2/fund')) {
        fundCalls.push(url);
        return Response.json(deal);
      }
      return Response.json({}, { status: 404 });
    });

    renderWithQueryClient(
      <DealFlowPanel
        token="cust-token"
        deal={deal}
        viewerRole="customer"
        invalidateKeys={[['customer', 'deals']]}
      />,
    );

    const reviewForm = screen.getByRole('form', {
      name: 'Приёмка этапа «Интеграция CRM и выгрузка»',
    });

    fireEvent.change(within(reviewForm).getByLabelText('Заявки передаются в CRM без потерь'), {
      target: { value: 'fulfilled' },
    });
    fireEvent.change(
      within(reviewForm).getByLabelText('Логирование ошибок синхронизации настроено'),
      {
        target: { value: 'not_fulfilled' },
      },
    );
    fireEvent.change(
      within(reviewForm).getByLabelText(
        'Описание замечаний / комментарий (обязательно для доработки и спора)',
      ),
      {
        target: { value: 'Не логируются таймауты внешнего API.' },
      },
    );
    fireEvent.change(
      within(reviewForm).getByLabelText('Предлагаемый срок исправления, дн. (необязательно)'),
      {
        target: { value: '3' },
      },
    );
    fireEvent.click(within(reviewForm).getByRole('button', { name: 'Отправить на доработку' }));

    await waitFor(() =>
      expect(reviewPayloads).toContainEqual({
        action: 'return_for_rework',
        criteriaVerdicts: {
          'crit-1': 'fulfilled',
          'crit-2': 'not_fulfilled',
        },
        remarks: 'Не логируются таймауты внешнего API.',
        evidence: [],
        proposedFixDays: 3,
        launchedInProduction: true,
      }),
    );

    fireEvent.change(
      within(reviewForm).getByLabelText('Логирование ошибок синхронизации настроено'),
      {
        target: { value: 'cannot_verify' },
      },
    );
    fireEvent.click(within(reviewForm).getByRole('button', { name: 'Запросить помощь куратора' }));

    await waitFor(() =>
      expect(reviewPayloads).toContainEqual({
        action: 'request_curator_help',
        criteriaVerdicts: {
          'crit-1': 'fulfilled',
          'crit-2': 'cannot_verify',
        },
        remarks: 'Не логируются таймауты внешнего API.',
        evidence: [],
        proposedFixDays: 3,
        launchedInProduction: true,
      }),
    );

    fireEvent.change(
      within(reviewForm).getByLabelText('Логирование ошибок синхронизации настроено'),
      {
        target: { value: 'fulfilled' },
      },
    );
    fireEvent.click(within(reviewForm).getByRole('button', { name: 'Принять работу' }));

    await waitFor(() =>
      expect(reviewPayloads).toContainEqual({
        action: 'accept',
        criteriaVerdicts: {
          'crit-1': 'fulfilled',
          'crit-2': 'fulfilled',
        },
        remarks: 'Не логируются таймауты внешнего API.',
        evidence: [],
        proposedFixDays: 3,
        launchedInProduction: true,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Зарезервировать оплату этапа 2/ }));
    await waitFor(() => expect(fundCalls).toHaveLength(1));
    expect(fundCalls[0]).toContain('/api/v1/deals/deal-flow-1/stages/stage-2/fund');
  });

  it('подтверждает изменение условий, резервирует доплату, подтверждает соглашение по спору и управляет публичностью кейса', async () => {
    const termsChangeConfirm: DealTermsChangeRequest = {
      id: 'tc-1',
      version: 1,
      proposedByRole: 'executor',
      reasonCategory: 'new_requirements',
      customReason: null,
      description: 'Добавлен отчёт по SLA в дашборд',
      affectedStageIds: ['stage-1'],
      previousCostRub: 300000,
      newCostRub: 340000,
      costDeltaRub: 40000,
      previousTimelineDays: 20,
      newTimelineDays: 24,
      timelineDeltaDays: 4,
      updatedAcceptanceCriteria: null,
      additionalReserveRequiredRub: 40000,
      additionalReserveConfirmedAt: null,
      curatorReviewed: true,
      curatorApproved: true,
      curatorComment: 'Проверено куратором',
      customerConfirmed: false,
      contractorConfirmed: true,
      status: 'awaiting_parties',
      createdAt: NOW_ISO,
      appliedAt: null,
    };

    const termsChangeReserve: DealTermsChangeRequest = {
      ...termsChangeConfirm,
      id: 'tc-2',
      version: 2,
      customerConfirmed: true,
      status: 'awaiting_additional_reserve',
    };

    const disputeAwaitingAgreement: DealDisputeRecord = {
      id: 'disp-1',
      openedByRole: 'executor',
      reason: 'Спор по доработке выгрузки',
      evidenceSummary: 'Логи интеграции',
      status: 'awaiting_agreement',
      faultParty: null,
      curatorDecision: null,
      resolvedByCuratorName: null,
      openedAt: NOW_ISO,
      resolvedAt: null,
      category: 'tz_mismatch',
      payoutSuspended: true,
      priorAcceptedStagesPreserved: true,
      resolutionType: 'partial_acceptance_and_payout',
      proposedResolutionSummary: 'Принять этап 1 и доработать отчёт за 2 дня',
      customerAgreed: false,
      contractorAgreed: true,
    };

    const deal = makeDeal({
      safeDealStatus: 'completed',
      dealOutcome: 'completed',
      termsChangeRequests: [termsChangeConfirm, termsChangeReserve],
      disputes: [disputeAwaitingAgreement],
      closureSummary: {
        outcome: 'completed',
        closedAt: NOW_ISO,
        plannedCostRub: 300000,
        actualCostRub: 340000,
        plannedTimelineDays: 20,
        actualTimelineDays: 22,
        acceptedResultsSummary: 'Все этапы приняты заказчиком',
        completedStagesCount: 2,
        totalStagesCount: 2,
        confirmedViolationsCount: 0,
        delayReasons: [],
        terminationReason: null,
        totalPaidToContractorRub: 340000,
        totalRefundedToCustomerRub: 0,
        finalFinancialState: 'Полная оплата перечислена исполнителю',
        portfolioCaseDraftId: 'case-draft-1',
        casePublicityControl: 'draft_awaiting_customer_control',
        casePublicityUpdatedAt: null,
        transitionedToEfficiencyEvaluation: true,
        payoutIndependentOfMetrics: true,
      },
    });

    const termsResponses: Array<{ changeId: string; body: unknown }> = [];
    const disputeActions: unknown[] = [];
    const publicityPayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (method === 'POST' && url.includes('/terms-changes/tc-1/respond')) {
        termsResponses.push({ changeId: 'tc-1', body: JSON.parse(String(init?.body)) });
        return Response.json(deal);
      }
      if (method === 'POST' && url.includes('/terms-changes/tc-2/respond')) {
        termsResponses.push({ changeId: 'tc-2', body: JSON.parse(String(init?.body)) });
        return Response.json(deal);
      }
      if (method === 'POST' && url.endsWith('/api/v1/deals/deal-flow-1/disputes/disp-1/action')) {
        disputeActions.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      if (method === 'POST' && url.endsWith('/api/v1/deals/deal-flow-1/case-publicity')) {
        publicityPayloads.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      return Response.json({}, { status: 404 });
    });

    renderWithQueryClient(
      <DealFlowPanel token="cust-token" deal={deal} viewerRole="customer" invalidateKeys={[]} />,
    );

    const confirmForm = screen.getByRole('form', { name: 'Ответ на изменение условий v1' });
    fireEvent.click(within(confirmForm).getByRole('button', { name: 'Подтвердить новые условия' }));

    const reserveForm = screen.getByRole('form', { name: 'Ответ на изменение условий v2' });
    fireEvent.click(within(reserveForm).getByRole('button', { name: /Зарезервировать доплату/ }));

    const disputeAgreementForm = screen.getByRole('form', {
      name: 'Согласование решения по спору disp-1',
    });
    fireEvent.click(
      within(disputeAgreementForm).getByRole('button', {
        name: 'Подтвердить соглашение по спору',
      }),
    );

    await waitFor(() => {
      expect(termsResponses).toContainEqual({ changeId: 'tc-1', body: { action: 'confirm' } });
      expect(termsResponses).toContainEqual({
        changeId: 'tc-2',
        body: { action: 'confirm_additional_reserve' },
      });
      expect(disputeActions).toContainEqual({
        action: 'party_confirm_agreement',
        comment: 'Сторона подтвердила соглашение по спору',
      });
    });

    const closureSection = screen.getByRole('region', { name: 'Итоги закрытия сделки' });
    expect(closureSection).toHaveTextContent('300 000 ₽ / 340 000 ₽');
    expect(closureSection).toHaveTextContent('20 / 22 дн.');
    expect(closureSection).toHaveTextContent('Полная оплата перечислена исполнителю');

    const publicityForm = within(closureSection).getByRole('form', {
      name: 'Контроль публичности кейса исполнителя',
    });
    const publicitySelect = within(publicityForm).getByLabelText(
      'Режим публикации коммерческого кейса',
    );

    for (const publicity of ['public_with_client', 'public_anonymous', 'private_hidden'] as const) {
      fireEvent.change(publicitySelect, { target: { value: publicity } });
      fireEvent.click(
        within(publicityForm).getByRole('button', { name: 'Сохранить публичность кейса' }),
      );
      await waitFor(() => expect(publicityPayloads).toContainEqual({ publicity }));
    }
  });
});

describe('FLOW 04: Кабинет куратора (CuratorFlow04DealPanel и CuratorWorkspace)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('поддерживает все действия куратора по спору, финоперации, односторонней приёмке и показывает репутацию FLOW 06', async () => {
    const overdueStage = makeStage({
      id: 'stage-overdue',
      order: 1,
      title: 'Миграция данных',
      status: 'under_acceptance',
      acceptanceDueAt: OVERDUE_ISO,
      isAcceptanceOverdue: true,
    });

    const openDispute: DealDisputeRecord = {
      id: 'disp-cur-1',
      openedByRole: 'customer',
      reason: 'Задержка сдачи миграции',
      evidenceSummary: 'Переписка в треде',
      status: 'open',
      faultParty: null,
      curatorDecision: null,
      resolvedByCuratorName: null,
      openedAt: NOW_ISO,
      resolvedAt: null,
      category: 'deadline_breach',
      desiredResolution: 'Пересмотреть сроки или вернуть часть резерва',
    };

    const pendingFinOp: DealFinancialOperation = {
      id: 'finop-1',
      type: 'full_payout',
      status: 'pending',
      stageId: 'stage-overdue',
      amountRub: 150000,
      commissionNote: 'Комиссия 5%',
      isDemoOperation: true,
      initiatedByRole: 'system',
      partnerReference: null,
      failureReason: null,
      createdAt: NOW_ISO,
      partnerConfirmedAt: null,
    };

    const deal = makeDeal({
      safeDealStatus: 'disputed',
      stages: [overdueStage],
      disputes: [openDispute],
      financialOperations: [pendingFinOp],
      attentionFlags: {
        requiresCuratorAttention: true,
        reasons: ['Открыт спор по сделке', 'Просрочен срок приёмки заказчиком'],
        isOverdue: false,
        isAcceptanceOverdue: true,
        hasActiveDispute: true,
        hasReworkEscalation: false,
        hasCuratorHelpRequest: false,
        hasUnderfundedNextStage: false,
        hasPendingTermsChange: false,
        hasPendingTermination: false,
      },
      reputationTransfer: {
        countsInReputation: true,
        acceptanceOutcome: 'partial',
        delayResponsibility: 'executor',
        obligationBreachStatus: 'confirmed',
        plannedTimelineDays: 20,
        actualTimelineDays: 25,
        plannedDeadlineAt: DUE_ISO,
        actualCompletedAt: NOW_ISO,
        cooperationOutcome: 'partially_completed',
        lastSyncedAt: NOW_ISO,
      },
      activeViolationIds: ['viol-101', 'viol-202'],
    });

    const disputeActions: unknown[] = [];
    const finOpConfirms: unknown[] = [];
    const unilateralPayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (
        method === 'POST' &&
        url.endsWith('/api/v1/deals/deal-flow-1/disputes/disp-cur-1/action')
      ) {
        disputeActions.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      if (
        method === 'POST' &&
        url.endsWith('/api/v1/deals/deal-flow-1/financial-operations/finop-1/confirm')
      ) {
        finOpConfirms.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      if (
        method === 'POST' &&
        url.endsWith(
          '/api/v1/deals/curator/deals/deal-flow-1/stages/stage-overdue/unilateral-acceptance',
        )
      ) {
        unilateralPayloads.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      return Response.json({}, { status: 404 });
    });

    renderWithQueryClient(
      <CuratorFlow04DealPanel token="cur-token" deal={deal} invalidateKeys={[]} />,
    );

    expect(screen.getByText('Причины внимания куратора:')).toBeInTheDocument();
    expect(screen.getByText('Открыт спор по сделке')).toBeInTheDocument();
    expect(screen.getByText('Просрочен срок приёмки заказчиком')).toBeInTheDocument();

    expect(
      screen.getByText('Передача данных в рейтинг и репутацию (FLOW 06):'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Срок план\/факт: 20 \/ 25 дн\./)).toBeInTheDocument();
    expect(
      screen.getByText('Активные подтверждённые нарушения: viol-101, viol-202'),
    ).toBeInTheDocument();

    const disputeForm = screen.getByRole('form', { name: 'Рассмотрение спора disp-cur-1' });
    const commentField = within(disputeForm).getByLabelText(
      'Комментарий куратора / проект соглашения (обязательно)',
    );

    fireEvent.change(commentField, { target: { value: 'Принял спор в работу' } });
    fireEvent.click(within(disputeForm).getByRole('button', { name: 'Взять на рассмотрение' }));
    await waitFor(() =>
      expect(disputeActions).toContainEqual({
        action: 'start_review',
        resolutionType: 'rework',
        comment: 'Принял спор в работу',
      }),
    );

    fireEvent.change(commentField, { target: { value: 'Нужна техническая экспертиза кода' } });
    fireEvent.click(
      within(disputeForm).getByRole('button', { name: 'Подключить профильного эксперта' }),
    );
    await waitFor(() =>
      expect(disputeActions).toContainEqual(
        expect.objectContaining({
          action: 'involve_expert',
          comment: 'Нужна техническая экспертиза кода',
        }),
      ),
    );

    fireEvent.change(within(disputeForm).getByLabelText('Вариант решения спора'), {
      target: { value: 'partial_acceptance_and_payout' },
    });
    fireEvent.change(within(disputeForm).getByLabelText('Выплата исполнителю, ₽ (опционально)'), {
      target: { value: '100000' },
    });
    fireEvent.change(within(disputeForm).getByLabelText('Возврат заказчику, ₽ (опционально)'), {
      target: { value: '50000' },
    });
    fireEvent.change(commentField, {
      target: { value: 'Предлагаем частичную выплату 100 000 ₽ и возврат 50 000 ₽' },
    });
    fireEvent.click(
      within(disputeForm).getByRole('button', { name: 'Предложить решение сторонам' }),
    );
    await waitFor(() =>
      expect(disputeActions).toContainEqual({
        action: 'propose_resolution',
        resolutionType: 'partial_acceptance_and_payout',
        payoutToContractorRub: 100000,
        refundToCustomerRub: 50000,
        comment: 'Предлагаем частичную выплату 100 000 ₽ и возврат 50 000 ₽',
      }),
    );

    fireEvent.change(within(disputeForm).getByLabelText('Вариант решения спора'), {
      target: { value: 'full_or_partial_refund' },
    });
    fireEvent.change(within(disputeForm).getByLabelText(/Основание по регламенту Ассоциации/), {
      target: { value: 'Пункт 7.4 регламента Ассоциации и платёжного партнёра' },
    });
    fireEvent.change(commentField, {
      target: { value: 'Решение вынесено по регламенту при недостижении согласия' },
    });
    fireEvent.click(
      within(disputeForm).getByRole('button', { name: 'Разрешить по регламенту Ассоциации' }),
    );
    await waitFor(() =>
      expect(disputeActions).toContainEqual({
        action: 'resolve_by_regulation',
        resolutionType: 'full_or_partial_refund',
        regulationBasisNote: 'Пункт 7.4 регламента Ассоциации и платёжного партнёра',
        comment: 'Решение вынесено по регламенту при недостижении согласия',
      }),
    );

    const finOpForm = screen.getByRole('form', {
      name: 'Подтверждение финансовой операции finop-1',
    });
    fireEvent.change(within(finOpForm).getByLabelText('Референс платёжного партнёра (демо)'), {
      target: { value: 'partner-tx-777' },
    });
    fireEvent.click(
      within(finOpForm).getByRole('button', { name: 'Подтвердить выполнение (демо)' }),
    );
    await waitFor(() =>
      expect(finOpConfirms).toEqual([
        {
          status: 'completed',
          partnerReference: 'partner-tx-777',
        },
      ]),
    );

    const unilateralForm = screen.getByRole('form', {
      name: 'Односторонняя приёмка этапа «Миграция данных»',
    });
    fireEvent.change(
      within(unilateralForm).getByLabelText(
        'Обоснование проверки обстоятельств по регламенту (обязательно)',
      ),
      {
        target: {
          value: 'Заказчик не ответил в регламентный срок 5 дней, все критерии ТЗ выполнены.',
        },
      },
    );
    fireEvent.click(
      within(unilateralForm).getByRole('button', {
        name: 'Оформить одностороннюю приёмку (MVP/демо)',
      }),
    );
    await waitFor(() =>
      expect(unilateralPayloads).toEqual([
        {
          regulationBasisNote:
            'Заказчик не ответил в регламентный срок 5 дней, все критерии ТЗ выполнены.',
          launchedInProduction: false,
        },
      ]),
    );
  });

  it('фильтрует вкладку «Требуют внимания» в CuratorWorkspace и отправляет delayReasonCode + stageId', async () => {
    const attentionDeal = makeDeal({
      id: 'deal-attention',
      projectTitle: 'Срочный проект с просрочкой',
      attentionFlags: {
        requiresCuratorAttention: true,
        reasons: ['Просрочка срока этапа'],
        isOverdue: true,
        isAcceptanceOverdue: false,
        hasActiveDispute: false,
        hasReworkEscalation: false,
        hasCuratorHelpRequest: false,
        hasUnderfundedNextStage: false,
        hasPendingTermsChange: false,
        hasPendingTermination: false,
      },
      activeViolationIds: ['viol-99'],
    });
    const calmDeal = makeDeal({
      id: 'deal-calm',
      projectTitle: 'Спокойный проект без проблем',
      attentionFlags: {
        requiresCuratorAttention: false,
        reasons: [],
        isOverdue: false,
        isAcceptanceOverdue: false,
        hasActiveDispute: false,
        hasReworkEscalation: false,
        hasCuratorHelpRequest: false,
        hasUnderfundedNextStage: false,
        hasPendingTermsChange: false,
        hasPendingTermination: false,
      },
    });

    const queueResponse: CuratorWorkspaceResponse = {
      deals: [attentionDeal, calmDeal],
      openDisputesCount: 0,
      pendingMetricsValidationCount: 0,
      overdueDealsCount: 1,
      attentionDealsCount: 1,
      attentionDealIds: ['deal-attention'],
    };

    const checkpointPayloads: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (method === 'GET' && url.endsWith('/deals/curator/queue')) {
        return Response.json(queueResponse);
      }
      if (method === 'POST' && url.endsWith('/curator/deals/deal-attention/checkpoint')) {
        checkpointPayloads.push(JSON.parse(String(init?.body)));
        return Response.json(attentionDeal);
      }
      return Response.json({}, { status: 404 });
    });

    renderWithQueryClient(
      <CuratorWorkspace user={curatorUser} token="cur-token" onLogout={() => undefined} />,
    );

    expect(await screen.findByText('Срочный проект с просрочкой')).toBeInTheDocument();
    expect(screen.getByText('Спокойный проект без проблем')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Требуют внимания (1)' }));

    const attentionSection = await screen.findByRole('region', {
      name: 'Требуют внимания куратора',
    });
    expect(within(attentionSection).getByText('Срочный проект с просрочкой')).toBeInTheDocument();
    expect(
      within(attentionSection).queryByText('Спокойный проект без проблем'),
    ).not.toBeInTheDocument();
    expect(
      within(attentionSection).getByText('Активные подтверждённые нарушения: viol-99'),
    ).toBeInTheDocument();

    const delayForm = within(attentionSection).getByRole('form', { name: 'Фиксация просрочки' });
    fireEvent.change(within(delayForm).getByLabelText('Ответственная сторона'), {
      target: { value: 'customer' },
    });
    fireEvent.change(within(delayForm).getByLabelText('Причина просрочки'), {
      target: { value: 'customer_delay' },
    });
    fireEvent.change(within(delayForm).getByLabelText('Затронутый этап'), {
      target: { value: 'stage-1' },
    });
    fireEvent.change(within(delayForm).getByLabelText(/Причина и комментарий/), {
      target: { value: 'Заказчик задержал выдачу доступов к тестовой CRM' },
    });
    fireEvent.click(
      within(delayForm).getByRole('button', {
        name: 'Зафиксировать просрочку и ответственную сторону',
      }),
    );

    await waitFor(() =>
      expect(checkpointPayloads).toEqual([
        {
          action: 'record_delay_fault',
          faultParty: 'customer',
          delayReasonCode: 'customer_delay',
          stageId: 'stage-1',
          comment: 'Заказчик задержал выдачу доступов к тестовой CRM',
        },
      ]),
    );
  });
});

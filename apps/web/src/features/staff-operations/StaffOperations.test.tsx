import {
  type ContractorFullProfile,
  type ContractorPortfolioCase,
  type CuratorUser,
  type CuratorWorkspaceResponse,
  computeContractorReputation,
  type DocumentAccessLogEntry,
  type InspectConfidentialDocumentResponse,
  type ManagerUser,
  type ManagerVerificationQueueResponse,
  type ProjectDeal,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { CuratorWorkspace, ManagerWorkspace } from './index';

const manager: ManagerUser = {
  role: 'manager',
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Мария Менеджер',
  email: 'manager@example.com',
  isDemo: true,
  createdAt: '2026-01-01',
};

const curator: CuratorUser = {
  role: 'curator',
  id: '33333333-3333-4333-8333-333333333333',
  fullName: 'Куратор Сделок',
  email: 'curator@example.com',
  isDemo: false,
  createdAt: '2026-01-01',
};

const at = '2026-12-12T10:00:00.000Z';
const reputation = computeContractorReputation([], [], {
  totalSafeDealsCount: 0,
  completedSafeDealsCount: 0,
  onTimeProjectsCount: 0,
  contractorFaultDelaysCount: 0,
  justifiedClaimsCount: 0,
  verifiedMetricsProjectsCount: 0,
  achievedKpiProjectsCount: 0,
});

const document = {
  id: 'doc-1',
  caseId: 'case-1',
  kind: 'contract_proof' as const,
  fileName: 'contract.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2048,
  sha256: 'a'.repeat(64),
  contractNumberHint: '42',
  redactedByContractor: true,
  duplicateOfDocumentIds: ['doc-duplicate'],
  uploadedAt: at,
};

const contractor: ContractorFullProfile = {
  id: 'contractor-1',
  ownerUserId: null,
  displayName: 'ООО Ромашка',
  headline: 'Интеграция CRM и автоматизация',
  organizationFormat: 'company',
  shortDescription: 'Внедряем CRM',
  services: ['Интеграция информационных систем'],
  solutionTypes: ['CRM-система'],
  technologies: ['PostgreSQL', 'React'],
  industries: ['Логистика'],
  supportedApproaches: ['system_integration'],
  teamSize: 12,
  city: 'Москва',
  workFormat: 'remote',
  website: null,
  githubUrl: null,
  minBudgetRub: null,
  typicalTimelineLabel: '1 месяц',
  typicalBudgetRangeLabel: 'от 100 тыс. ₽',
  avatarUrl: null,
  mentorReady: false,
  verificationStatus: 'pending_review',
  additionalInfoForManager: 'Кейс выполнен через субподряд.',
  verificationDecisionHistory: [],
  legalProfile: {
    legalStatus: 'legal_entity',
    inn: '7701234567',
    legalName: 'ООО Ромашка',
    ogrnOrOgrnip: '1157746123456',
    entityStatus: 'Действующее',
    registrationDate: '2015-04-01',
    regionName: 'Москва',
    representativeFullName: 'Иван Петров',
    representativePosition: 'Генеральный директор',
    authorityConfirmed: true,
    selfEmployedStatusConfirmed: false,
    autoFilledByInn: true,
    financialSummary: {
      reportingYear: 2025,
      revenueRub: 2400000,
      netProfitRub: -100000,
      headcount: 8,
      revenueTrendLabel: 'Снижение на 10%',
      riskNotes: ['Убыток по итогам года'],
    },
    payoutRequisites: null,
    updatedAt: at,
  },
  financialDiscrepancyAlert: {
    hasDiscrepancy: true,
    claimedPortfolioCostRub: 18000000,
    reportedRevenueRub: 2400000,
    ratio: 7.5,
    explanationHint: 'Возможен субподряд или смена юрлица — проверьте комментарий исполнителя.',
  },
  cases: [
    {
      id: 'case-1',
      contractorId: 'contractor-1',
      title: 'Интеграция CRM',
      projectKind: 'commercial',
      nonCommercialSubtype: null,
      origin: 'external',
      clientName: 'Логистика Плюс',
      clientIndustry: 'Логистика',
      businessFunction: 'Продажи',
      businessProblem: 'Заявки переносились вручную',
      solutionType: 'CRM-система',
      approach: 'system_integration',
      usedAi: false,
      solutionDescription: 'Настроили интеграцию CRM и склада',
      coreFunctionality: null,
      servicesProvided: ['Интеграция информационных систем'],
      technologies: ['PostgreSQL'],
      contractorRole: 'Руководитель проекта',
      contractorContribution: 'Спроектировал интеграцию',
      periodLabel: '2024',
      durationLabel: '3 месяца',
      resultDescription: 'Время обработки заявки сократилось на 40%',
      costRub: 1500000,
      executionLegalEntityName: 'ООО Другое',
      executionLegalEntityInn: '7709876543',
      executionLegalEntityRelationNote: 'Субподряд',
      mediaLinks: [],
      isNda: false,
      publicDisclosureScope: {
        hideClientName: false,
        hideProjectCost: false,
        hideArchitectureDetails: false,
        allowedResultSummary: null,
      },
      verificationStatus: 'pending_review',
      managerReviewComment: null,
      verifiedAt: null,
      supportingDocuments: [document],
      safeDealBadge: null,
      createdAt: at,
      updatedAt: at,
    },
  ],
  achievements: [],
  customDictionaryProposals: [],
  professionalReputation: reputation.professional,
  transactionalReputation: reputation.transactional,
  settings: {
    emailNotifications: true,
    inviteNotifications: true,
    deadlineReminders: true,
    hideExactTeamSizePublicly: false,
  },
  createdAt: at,
  updatedAt: at,
};

const queue: ManagerVerificationQueueResponse = {
  items: [
    {
      contractor,
      relatedLegalEntities: [
        {
          inn: '7709876543',
          legalName: 'ООО Другое',
          relationNotes: ['Субподряд'],
          caseIds: ['case-1'],
        },
      ],
      duplicateDocumentFlagsCount: 1,
      pendingCasesCount: 1,
    },
  ],
  recentDocumentAccessLog: [],
};

const accessLogEntry: DocumentAccessLogEntry = {
  id: 'log-1',
  documentId: 'doc-1',
  caseId: 'case-1',
  contractorId: 'contractor-1',
  accessedByUserId: manager.id,
  accessedByName: manager.fullName,
  accessedByRole: 'manager',
  action: 'download_content',
  accessedAt: at,
};

const inspection: InspectConfidentialDocumentResponse = {
  document,
  previewText: 'Договор №42 · Интеграция CRM · ООО Логистика Плюс',
  presignedDownloadUrl: null,
  accessLogEntry,
};

function renderManager() {
  render(
    <QueryClientProvider client={createQueryClient(false)}>
      <ManagerWorkspace user={manager} token="test" onLogout={() => undefined} />
    </QueryClientProvider>,
  );
}

describe('Кабинет менеджера верификации', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('показывает финрасхождение, антифрод, журнал доступа и сохраняет решения', async () => {
    const caseDecisions: unknown[] = [];
    const contractorDecisions: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith('/contractor/manager/applications')) {
        return Response.json(queue);
      }
      if (method === 'GET' && url.includes('/contractor/manager/documents/')) {
        return Response.json(inspection);
      }
      if (method === 'POST' && url.endsWith('/applications/contractor-1/decide')) {
        contractorDecisions.push(JSON.parse(String(init?.body)));
        return Response.json({ ...contractor, verificationStatus: 'approved' });
      }
      if (method === 'POST' && url.endsWith('/cases/contractor-1/case-1/decide')) {
        caseDecisions.push(JSON.parse(String(init?.body)));
        return Response.json(contractor.cases[0]);
      }
      return Response.json({}, { status: 404 });
    });

    renderManager();
    expect((await screen.findAllByText('ООО Ромашка')).length).toBeGreaterThan(0);
    expect(screen.getByText('Менеджер верификации')).toBeInTheDocument();
    expect(screen.getByText('Демо')).toBeInTheDocument();

    const alert = screen.getByText('Финансовое расхождение').closest('[role="alert"]');
    expect(alert).toHaveTextContent('18 000 000 ₽');
    expect(alert).toHaveTextContent('2 400 000 ₽');
    expect(alert).toHaveTextContent('Возможен субподряд');

    expect(screen.getByText('Только для менеджера')).toBeInTheDocument();
    expect(screen.getByText('Кейс выполнен через субподряд.')).toBeInTheDocument();

    const related = screen.getByRole('region', { name: 'Связанные юридические лица' });
    expect(related).toHaveTextContent('7709876543');
    expect(related).toHaveTextContent('Субподряд');

    expect(screen.getByText(/Обнаружены дубликаты документов по SHA-256/)).toBeInTheDocument();
    expect(screen.getByText(/Документ совпадает по SHA-256/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Просмотреть документ (с записью в журнал доступа)'));
    expect(await screen.findByText(/Договор №42/)).toBeInTheDocument();
    const log = screen.getByRole('region', { name: 'Журнал доступа к документам' });
    expect(log).toHaveTextContent('Мария Менеджер');
    expect(log).toHaveTextContent('download_content');

    const caseForm = screen.getByRole('form', { name: 'Решение по кейсу «Интеграция CRM»' });
    fireEvent.change(within(caseForm).getByLabelText(/Комментарий менеджера/), {
      target: { value: 'Документы проверены, кейс подтверждён' },
    });
    fireEvent.click(within(caseForm).getByText('Подтвердить кейс'));
    await waitFor(() =>
      expect(caseDecisions).toEqual([
        { decision: 'verified', comment: 'Документы проверены, кейс подтверждён' },
      ]),
    );

    const admissionForm = screen.getByRole('form', { name: 'Решение по допуску исполнителя' });
    fireEvent.change(within(admissionForm).getByLabelText(/Комментарий менеджера/), {
      target: { value: 'Допуск к заказам открыт' },
    });
    fireEvent.click(within(admissionForm).getByText('Одобрено'));
    await waitFor(() =>
      expect(contractorDecisions).toEqual([
        { decision: 'approved', comment: 'Допуск к заказам открыт' },
      ]),
    );

    fireEvent.click(screen.getByText('Отклонено / Приостановлено'));
    expect(await screen.findByText('Заявок с выбранным статусом нет.')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Все'));
    expect(await screen.findByText('Кейс выполнен через субподряд.')).toBeInTheDocument();
  });

  it('частично подтверждает кейс с фактами и незавершённым участием', async () => {
    const existingCase = contractor.cases.find((item) => item.id === 'case-1');
    if (!existingCase) throw new Error('Тестовый кейс не найден');
    let caseState: ContractorPortfolioCase = { ...existingCase };
    const decisions: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith('/contractor/manager/applications')) {
        return Response.json({
          ...queue,
          items: [
            {
              ...queue.items[0],
              contractor: { ...contractor, cases: [caseState] },
            },
          ],
        });
      }
      if (method === 'POST' && url.endsWith('/cases/contractor-1/case-1/decide')) {
        const body = JSON.parse(String(init?.body)) as {
          verifiedFacts?: string[];
          completionStatus?: ContractorPortfolioCase['completionStatus'];
        };
        decisions.push(body);
        caseState = {
          ...caseState,
          verificationStatus: 'partially_verified',
          verifiedFacts: body.verifiedFacts,
          completionStatus: body.completionStatus,
        };
        return Response.json(caseState);
      }
      return Response.json({}, { status: 404 });
    });

    renderManager();
    const form = await screen.findByRole('form', {
      name: 'Решение по кейсу «Интеграция CRM»',
    });
    fireEvent.change(within(form).getByLabelText(/Комментарий менеджера/), {
      target: { value: 'Подтверждены отдельные факты' },
    });
    fireEvent.change(within(form).getByLabelText(/Подтверждённые факты/), {
      target: { value: 'Договор подписан\nАкт приёмки есть' },
    });
    fireEvent.change(within(form).getByLabelText('Статус завершённости проекта'), {
      target: { value: 'in_progress_confirmed_participation' },
    });
    fireEvent.click(within(form).getByText('Частично подтвердить факты'));
    await waitFor(() =>
      expect(decisions).toEqual([
        {
          decision: 'partially_verified',
          comment: 'Подтверждены отдельные факты',
          verifiedFacts: ['Договор подписан', 'Акт приёмки есть'],
          completionStatus: 'in_progress_confirmed_participation',
        },
      ]),
    );
    const card = await screen.findByRole('region', { name: 'Кейс «Интеграция CRM»' });
    expect(await within(card).findByText('Договор подписан')).toBeInTheDocument();
    expect(within(card).getByText('Акт приёмки есть')).toBeInTheDocument();
    expect(within(card).getByText('Подтверждённые факты')).toBeInTheDocument();
  });

  it('переключается на вкладку экспертного сопровождения FLOW 07', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith('/contractor/manager/applications')) {
        return Response.json(queue);
      }
      if (method === 'GET' && url.endsWith('/expert/queue')) {
        return Response.json({ items: [], experts: [] });
      }
      if (method === 'GET' && url.endsWith('/expert/profiles')) {
        return Response.json([]);
      }
      return Response.json({}, { status: 404 });
    });

    renderManager();
    expect((await screen.findAllByText('ООО Ромашка')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Экспертное сопровождение (FLOW 07)' }));
    expect(await screen.findByLabelText('Экспертное сопровождение Ассоциации')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Основная очередь' }));
    expect((await screen.findAllByText('ООО Ромашка')).length).toBeGreaterThan(0);
  });
});

const dealSessionId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const businessProfileId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const customerUserId = '44444444-4444-4444-8444-444444444444';

const deal: ProjectDeal = {
  id: 'deal-1',
  sessionId: dealSessionId,
  businessProfileId,
  customerUserId,
  customerDisplayLabel: 'ООО Заказчик',
  contractorId: 'contractor-1',
  contractorOwnerUserId: null,
  contractorName: 'Студия Ромашка',
  sourceOrderId: null,
  sourceProposalId: null,
  sourceBidId: null,
  threadId: null,
  projectTitle: 'Внедрение CRM',
  recommendedApproach: 'system_integration',
  agreedTzSnapshot: { title: 'ТЗ', version: 1, executiveSummary: 'Внедрение', sections: [] },
  format: 'safe_deal',
  externalStatus: null,
  safeDealStatus: 'in_progress',
  agreedCostRub: 300000,
  agreedTimelineDays: 30,
  expectedResultSummary: 'Сократить время обработки заявки',
  customerConfirmedAgreement: true,
  contractorConfirmedAgreement: true,
  curatorUserId: null,
  curatorName: null,
  paymentReservedAt: at,
  workStartedAt: at,
  initialDeadlineAt: '2026-01-01T00:00:00.000Z',
  currentDeadlineAt: '2026-01-10T00:00:00.000Z',
  deliveredAt: null,
  deliverySummaryNote: null,
  acceptedAt: null,
  contractorPaidOutAt: null,
  launchedInProductionAt: null,
  scheduledEfficiencyEvaluationAt: null,
  offerVersions: [
    {
      version: 1,
      proposedByRole: 'customer',
      scopeOfWork: 'Внедрить CRM',
      costRub: 300000,
      paymentTerms: '50% аванс, 50% после приёмки',
      timelineDays: 30,
      startCondition: 'После резервирования оплаты',
      expectedDeliverables: 'Настроенная CRM',
      acceptanceCriteria: 'Приёмка по чек-листу',
      milestones: [
        {
          id: 'm1',
          title: 'Этап 1',
          deliverable: 'Настройка воронки',
          dueDays: 10,
          amountRub: 100000,
          status: 'pending',
        },
      ],
      changeManagementOrder: 'Через новую версию оффера',
      cancellationTerms: 'До старта оплата возвращается',
      refundTerms: 'Возврат за непринятые этапы',
      disputeResolutionOrder: 'Спор рассматривает куратор',
      platformCommissionLabel: 'Комиссия 5%',
      observationWindowDays: 14,
      customerConfirmed: true,
      contractorConfirmed: true,
      curatorReviewed: false,
      createdAt: at,
    },
  ],
  deadlineHistory: [
    {
      id: 'deadline-1',
      previousDeadlineAt: '2026-01-01T00:00:00.000Z',
      newDeadlineAt: '2026-01-10T00:00:00.000Z',
      reason: 'Срыв поставки комплектующих',
      faultParty: 'contractor',
      requestedByRole: 'curator',
      customerConfirmed: true,
      contractorConfirmed: true,
      curatorNote: 'Просрочка по вине исполнителя',
      createdAt: at,
    },
  ],
  disputes: [
    {
      id: 'dispute-1',
      openedByRole: 'customer',
      reason: 'Не принят результат',
      evidenceSummary: 'Список замечаний',
      status: 'open',
      faultParty: null,
      curatorDecision: null,
      resolvedByCuratorName: null,
      openedAt: at,
      resolvedAt: null,
    },
  ],
  metrics: [
    {
      id: 'metric-1',
      name: 'Время обработки заявки',
      definition: 'Среднее время от заявки до ответа',
      unit: 'мин',
      baselineValue: 30,
      baselineUnknownNote: null,
      baselinePeriodLabel: 'до запуска',
      dataSource: 'CRM',
      calculationMethod: 'Медиана за 14 дней',
      targetValue: 15,
      responsibleParty: 'customer',
      observationWindowDays: 14,
      measuredAfterValue: 12,
      measuredAfterPeriodLabel: '14 дней',
      comparableConditionsNote: null,
      achievedTarget: true,
      submittedByRole: 'executor',
      counterpartyConfirmed: false,
      counterpartyDisputeNote: null,
      curatorComment: null,
      validationStatus: 'declared',
      evidence: [
        {
          id: 'evidence-1',
          kind: 'crm_export',
          title: 'Выгрузка из CRM',
          referenceOrSummary: 'Отчёт за 14 дней',
          submittedByRole: 'executor',
          submittedAt: at,
        },
      ],
    },
  ],
  financialEvaluation: {
    actualDevelopmentCostRub: 300000,
    additionalImplementationCostRub: 0,
    monthlyOperatingCostRub: 10000,
    confirmedMonthlyMonetaryBenefitRub: 60000,
    netMonthlyEffectRub: 50000,
    estimatedPaybackMonths: 6,
  },
  customerCommissionRebateEligible: true,
  customerCommissionRebateNote: 'Возврат за подтверждённые данные',
  portfolioCaseId: null,
  createdAt: at,
  updatedAt: at,
};

const curatorQueue: CuratorWorkspaceResponse = {
  deals: [deal],
  openDisputesCount: 1,
  pendingMetricsValidationCount: 1,
  overdueDealsCount: 1,
};

function renderCurator() {
  render(
    <QueryClientProvider client={createQueryClient(false)}>
      <CuratorWorkspace user={curator} token="test" onLogout={() => undefined} />
    </QueryClientProvider>,
  );
}

describe('Кабинет куратора безопасных сделок', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('показывает сделки, фиксирует просрочку, разрешает спор и валидирует метрики', async () => {
    const checkpoints: unknown[] = [];
    const metricDecisions: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith('/deals/curator/queue')) {
        return Response.json(curatorQueue);
      }
      if (method === 'POST' && url.endsWith('/curator/deals/deal-1/checkpoint')) {
        checkpoints.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      if (method === 'POST' && url.endsWith('/curator/deals/deal-1/validate-metrics')) {
        metricDecisions.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      return Response.json({}, { status: 404 });
    });

    renderCurator();
    expect(await screen.findByText('Куратор безопасных сделок')).toBeInTheDocument();
    expect(await screen.findByText('Открытые споры')).toBeInTheDocument();
    expect(screen.getByText('Открытые споры').parentElement).toHaveTextContent('1');
    expect(screen.getByText('Ожидают проверки метрик').parentElement).toHaveTextContent('1');
    expect(screen.getByText('Просроченные этапы').parentElement).toHaveTextContent('1');

    const card = screen.getByRole('region', { name: 'Сделка «Внедрение CRM»' });
    for (const text of [
      'Проект в работе',
      '300 000 ₽',
      '50 000 ₽',
      '6 мес.',
      'Срыв поставки комплектующих',
      'Не принят результат',
      'Время обработки заявки',
      'Выгрузка из CRM',
      'Доступен возврат части комиссии',
    ]) {
      expect(card).toHaveTextContent(text);
    }

    const delayForm = screen.getByRole('form', { name: 'Фиксация просрочки' });
    fireEvent.change(within(delayForm).getByLabelText('Ответственная сторона'), {
      target: { value: 'contractor' },
    });
    fireEvent.change(within(delayForm).getByLabelText('Причина просрочки'), {
      target: { value: 'contractor_delay' },
    });
    fireEvent.change(within(delayForm).getByLabelText(/Причина и комментарий/), {
      target: { value: 'Просрочка по вине исполнителя' },
    });
    fireEvent.click(within(delayForm).getByText('Зафиксировать просрочку и ответственную сторону'));
    await waitFor(() =>
      expect(checkpoints).toContainEqual({
        action: 'record_delay_fault',
        faultParty: 'contractor',
        delayReasonCode: 'contractor_delay',
        comment: 'Просрочка по вине исполнителя',
      }),
    );

    const disputeForm = screen.getByRole('form', { name: 'Разрешение спора' });
    fireEvent.change(within(disputeForm).getByLabelText('Ответственная сторона'), {
      target: { value: 'contractor' },
    });
    fireEvent.change(within(disputeForm).getByLabelText('Итог спора'), {
      target: { value: 'accept_work' },
    });
    fireEvent.change(within(disputeForm).getByLabelText(/Решение куратора/), {
      target: { value: 'Принять работу и закрыть спор' },
    });
    fireEvent.click(within(disputeForm).getByText('Разрешить спор'));
    await waitFor(() =>
      expect(checkpoints).toContainEqual({
        action: 'resolve_dispute',
        faultParty: 'contractor',
        resolutionOutcome: 'accept_work',
        comment: 'Принять работу и закрыть спор',
      }),
    );

    const metricsForm = screen.getByRole('form', { name: 'Валидация метрик эффективности' });
    fireEvent.change(within(metricsForm).getByLabelText('Решение по метрикам'), {
      target: { value: 'checked_by_curator' },
    });
    fireEvent.change(within(metricsForm).getByLabelText(/Комментарий куратора/), {
      target: { value: 'Артефакты сопоставимы, метрика подтверждена' },
    });
    fireEvent.click(within(metricsForm).getByText('Применить решение по метрикам'));
    await waitFor(() =>
      expect(metricDecisions).toContainEqual({
        decision: 'checked_by_curator',
        comment: 'Артефакты сопоставимы, метрика подтверждена',
      }),
    );
  });

  it('фиксирует и отменяет подтверждённое нарушение исполнителя', async () => {
    const checkpoints: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith('/deals/curator/queue')) {
        return Response.json(curatorQueue);
      }
      if (method === 'POST' && url.endsWith('/curator/deals/deal-1/checkpoint')) {
        checkpoints.push(JSON.parse(String(init?.body)));
        return Response.json(deal);
      }
      return Response.json({}, { status: 404 });
    });

    renderCurator();
    const violationForm = await screen.findByRole('form', {
      name: 'Фиксация подтверждённого нарушения',
    });
    fireEvent.change(within(violationForm).getByLabelText('Степень нарушения'), {
      target: { value: 'blocking_restriction' },
    });
    fireEvent.click(
      within(violationForm).getByLabelText('Публично раскрывать предупреждение о нарушении'),
    );
    fireEvent.change(within(violationForm).getByLabelText(/Основание и комментарий/), {
      target: { value: 'Систематические просрочки' },
    });
    fireEvent.click(within(violationForm).getByText('Зафиксировать нарушение'));
    await waitFor(() =>
      expect(checkpoints).toContainEqual({
        action: 'record_violation',
        violationSeverity: 'blocking_restriction',
        publiclyDisclosable: true,
        comment: 'Систематические просрочки',
      }),
    );

    const revokeForm = screen.getByRole('form', { name: 'Отмена решения о нарушении' });
    fireEvent.change(within(revokeForm).getByLabelText('Идентификатор нарушения'), {
      target: { value: 'violation-1' },
    });
    fireEvent.change(within(revokeForm).getByLabelText(/Причина отмены/), {
      target: { value: 'Нарушение зафиксировано ошибочно' },
    });
    fireEvent.click(within(revokeForm).getByText('Отменить решение о нарушении'));
    await waitFor(() =>
      expect(checkpoints).toContainEqual({
        action: 'revoke_violation',
        violationId: 'violation-1',
        comment: 'Нарушение зафиксировано ошибочно',
      }),
    );
  });

  it('переключается на вкладку экспертного сопровождения FLOW 07', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith('/deals/curator/queue')) {
        return Response.json(curatorQueue);
      }
      if (method === 'GET' && url.endsWith('/expert/queue')) {
        return Response.json({ items: [], experts: [] });
      }
      if (method === 'GET' && url.endsWith('/expert/profiles')) {
        return Response.json([]);
      }
      return Response.json({}, { status: 404 });
    });

    renderCurator();
    expect(await screen.findByText('Куратор безопасных сделок')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Экспертное сопровождение (FLOW 07)' }));
    expect(await screen.findByLabelText('Экспертное сопровождение Ассоциации')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Основная очередь' }));
    expect(await screen.findByText('Куратор безопасных сделок')).toBeInTheDocument();
  });
});

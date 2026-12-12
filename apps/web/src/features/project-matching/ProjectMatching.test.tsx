import {
  type CollaborationProposal,
  type CommercialProposalVersion,
  calculateSafeDealCommissionPreview,
  type DiagnosticSessionSummary,
  type ManualInviteCompatibilityResponse,
  type MarketplaceOrder,
  type MatchedContractorItem,
  type MatchingRun,
  NO_SAFE_DEAL_HISTORY_LABEL,
  type OrderBid,
  type ProjectCollaborationOverviewResponse,
  type ProjectDeal,
  type ProjectMatchingResponse,
  type PublicPortfolioCaseDetail,
  type ReputationSnapshot,
  SAFE_DEAL_CUSTOMER_HEADLINE,
  type SendCollaborationProposalsRequest,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import {
  clearPendingContractorInvite,
  getPendingContractorInvite,
  ProjectMatchingWorkspace,
  StandaloneContractorCatalogue,
} from './index';

const sessionId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const requestId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sentAt = '2026-12-11T10:00:00.000Z';
const estimatedBudgetRange = {
  minRub: 100000,
  maxRub: 250000,
  formattedLabel: '100–250 тыс. ₽',
  breakdownHint: 'Интеграция и тестирование',
};

function match(id: string, name: string, relevanceScore: number): MatchedContractorItem {
  const study = {
    id: 'crm',
    title: 'Заявки в CRM',
    clientIndustry: 'Логистика',
    problemSolved: 'Дублирование записей',
    solutionDelivered: 'Настроили вебхуки',
    verifiedResultKpi: 'Ошибок на 20% меньше',
    approach: 'system_integration' as const,
    usedAi: false,
    systemsInvolved: ['Bitrix24'],
    timelineLabel: '5 недель',
    budgetLabel: '150 тыс. ₽',
  };
  return {
    contractor: {
      id,
      name,
      headline: 'Интегратор',
      city: 'Казань',
      description: 'Внедряем CRM',
      organizationType: 'studio',
      competencies: ['Автоматизация'],
      services: ['Интеграция API'],
      industries: ['Логистика'],
      supportedApproaches: ['system_integration'],
      systemsStack: ['Bitrix24'],
      verifiedResultsSummary: ['Ускорили приём заявок'],
      reputationScore: 4.8,
      completedPilotsCount: 12,
      verificationStatus: 'verified_company',
      typicalBudgetRangeLabel: 'от 100 тыс. ₽',
      typicalTimelineLabel: '1 месяц',
      cases: [
        study,
        { ...study, id: 'other', title: 'Дополнительный кейс', problemSolved: 'Потеря данных' },
      ],
    },
    relevanceScore,
    matchArguments: ['Есть опыт интеграции в логистике', 'Работает с вашей CRM'],
    relevantCases: [study],
    existingProposalId: null,
    existingProposalStatus: null,
  };
}

const project: ProjectMatchingResponse = {
  sessionId,
  businessRequestId: requestId,
  projectTitle: 'Автоматизация заявок',
  estimatedBudgetRange,
  customerNote: 'Начать с пилота',
  desiredTimeline: '1_2_months',
  definedBudgetRub: null,
  proposals: [],
  approvedTz: {
    version: 2,
    generatedAt: sentAt,
    approvedAt: sentAt,
    title: 'ТЗ по интеграции',
    executiveSummary: 'Синхронизация каналов',
    sections: [],
    recommendedApproach: 'system_integration',
    isAiNeeded: false,
    estimatedBudgetRange,
    desiredTimeline: '1_2_months',
    definedBudgetRub: null,
  },
  recommendedContractors: [match('second', 'Студия Б', 73), match('first', 'Студия А', 96)],
};

function renderProject() {
  const client = createQueryClient(false);
  render(
    <QueryClientProvider client={client}>
      <ProjectMatchingWorkspace token="test" sessionId={sessionId} />
    </QueryClientProvider>,
  );
  return client;
}

describe('Подбор подрядчиков и предложения', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('ранжирует карточки, показывает все кейсы и отправляет предложение выбранным подрядчикам', async () => {
    const requests: SendCollaborationProposalsRequest[] = [];
    let proposals: CollaborationProposal[] = [];
    const profileUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith(`/matching/projects/${sessionId}`))
        return Response.json({ ...project, proposals });
      if (url.includes('/matching/contractors/')) {
        profileUrls.push(url);
        return Response.json(project.recommendedContractors[1]);
      }
      if (url.endsWith(`/matching/projects/${sessionId}/proposals`) && init?.method === 'POST') {
        const body: SendCollaborationProposalsRequest = JSON.parse(String(init.body));
        requests.push(body);
        proposals = project.recommendedContractors.map(({ contractor: c }) => ({
          id: crypto.randomUUID(),
          sessionId,
          businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          businessRequestId: requestId,
          contractorId: c.id,
          contractorName: c.name,
          contractorHeadline: c.headline,
          contractorVerificationStatus: c.verificationStatus,
          status: 'sent',
          approvedTzSnapshot: project.approvedTz,
          customerNote: project.customerNote,
          desiredTimeline: '3_4_months',
          desiredTimelineLabel: '3–4 месяца',
          budgetLabel: '180 000 ₽',
          definedBudgetRub: 180000,
          coverLetter: body.coverLetter ?? null,
          sentAt,
          updatedAt: sentAt,
        }));
        return Response.json({ createdProposals: proposals, allProposals: proposals });
      }
      return Response.json({}, { status: 404 });
    });
    const client = renderProject();
    const cards = await screen.findAllByRole('article');
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(['Студия А', 'Студия Б']);
    expect(screen.getByText(/Утверждённое ТЗ v2/)).toHaveTextContent('1–2 месяца');
    const card = screen.getByRole('article', { name: 'Студия А' });
    for (const text of [
      'Интегратор',
      'Казань',
      'Внедряем CRM',
      'Автоматизация',
      'Интеграция API',
      'Bitrix24',
      'Заявки в CRM · Логистика',
      'Ускорили приём заявок',
      'Ошибок на 20% меньше',
      'Высокая релевантность',
      'Завершено пилотов: 12',
      'Проверенная ИТ-компания',
      'Почему подходит для вашей задачи',
      'Есть опыт интеграции в логистике',
      'Работает с вашей CRM',
    ]) {
      expect(card).toHaveTextContent(text);
    }
    expect(card).not.toHaveTextContent('4.8');
    expect(card).not.toHaveTextContent('из 5');
    expect(card).not.toHaveTextContent('96%');
    expect(card).not.toHaveTextContent('Дополнительный кейс');
    fireEvent.click(within(card).getByText('Открыть профиль и кейсы'));
    expect(await screen.findByText('Дополнительный кейс · Логистика')).toBeInTheDocument();
    expect(profileUrls[0]).toContain(`/contractors/first?sessionId=${sessionId}`);
    const profile = screen.getByRole('region', { name: 'Профиль подрядчика' });
    for (const text of [
      'Дублирование записей',
      'Настроили вебхуки',
      'Ошибок на 20% меньше',
      '5 недель',
      '150 тыс. ₽',
      'Потеря данных',
    ]) {
      expect(profile).toHaveTextContent(text);
    }
    fireEvent.click(within(profile).getByText('Выбрать подрядчика'));
    expect(within(card).getByRole('checkbox')).toBeChecked();
    fireEvent.click(
      within(screen.getByRole('article', { name: 'Студия Б' })).getByRole('checkbox'),
    );
    const form = screen.getByRole('form', { name: 'Предложение сотрудничества' });
    for (const text of [
      'Студия А, Студия Б',
      'ТЗ по интеграции · v2',
      'Начать с пилота',
      '100–250 тыс. ₽',
    ])
      expect(form).toHaveTextContent(text);
    fireEvent.change(within(form).getByLabelText('Желаемые сроки'), {
      target: { value: '3_4_months' },
    });
    fireEvent.change(within(form).getByLabelText(/Бюджет/), { target: { value: '180000' } });
    fireEvent.change(within(form).getByLabelText(/Сопроводительное письмо/), {
      target: { value: '  Ждём вашу оценку  ' },
    });
    fireEvent.click(
      within(form).getByText('Отправить предложение сотрудничества выбранным подрядчикам'),
    );
    expect(await screen.findByText('Предложения отправлены.')).toBeInTheDocument();
    expect(requests).toEqual([
      {
        contractorIds: ['first', 'second'],
        desiredTimeline: '3_4_months',
        definedBudgetRub: 180000,
        coverLetter: 'Ждём вашу оценку',
      },
    ]);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    const history = within(screen.getByRole('region', { name: 'Отправленные предложения' }));
    expect(history.getAllByText('Отправлено')).toHaveLength(2);
    expect(card).toHaveTextContent('Предложение отправлено');
    for (const row of history.getAllByRole('article')) {
      expect(row).toHaveTextContent('Проверенная ИТ-компания');
      expect(row).toHaveTextContent('ТЗ v2 · 3–4 месяца · 180 000 ₽');
      expect(row).toHaveTextContent('Ждём вашу оценку');
      expect(row.querySelector('time')).toHaveAttribute('dateTime', sentAt);
    }
    proposals = proposals.map((p) => ({
      ...p,
      status: p.contractorId === 'first' ? 'accepted' : 'viewed',
    }));
    await client.invalidateQueries();
    expect(await history.findByText('Предложение принято')).toBeInTheDocument();
    expect(history.getByText('Просмотрено подрядчиком')).toBeInTheDocument();
  });

  it('сохраняет выбор и текст письма после ошибки отправки', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) =>
      init?.method === 'POST'
        ? Response.json({ error: { message: 'Не удалось отправить' } }, { status: 500 })
        : Response.json(project),
    );
    renderProject();
    const card = await screen.findByRole('article', { name: 'Студия А' });
    fireEvent.click(within(card).getByRole('checkbox'));
    const letter = screen.getByLabelText(/Сопроводительное письмо/);
    fireEvent.change(letter, { target: { value: 'Письмо' } });
    fireEvent.click(screen.getByText(/Отправить предложение сотрудничества/));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось отправить');
    expect(letter).toHaveValue('Письмо');
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
  });
});

const bid: OrderBid = {
  id: 'bid-1',
  orderId: 'order-1',
  sessionId,
  orderTitle: 'Автоматизация заявок',
  contractorId: 'first',
  contractorOwnerUserId: null,
  contractorName: 'Студия А',
  contractorHeadline: 'Интегратор',
  contractorVerificationStatus: 'verified_company',
  transactionalReliabilityLevel: 'verified_reliability',
  mode: 'estimate',
  proposedCostRub: 180000,
  costType: 'fixed',
  proposedTimelineDays: 30,
  proposedTimelineLabel: '1 месяц',
  coverLetter: 'Готовы начать',
  clarificationQuestions: null,
  attachedCaseIds: [],
  status: 'sent',
  threadId: 'thread-1',
  createdAt: sentAt,
  updatedAt: sentAt,
};

function makeDeal(
  overrides: Partial<ProjectDeal> & { id: string; projectTitle: string },
): ProjectDeal {
  return {
    sessionId,
    businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    customerUserId: '44444444-4444-4444-8444-444444444444',
    customerDisplayLabel: 'Студия А',
    contractorId: 'first',
    contractorOwnerUserId: null,
    contractorName: 'Студия А',
    sourceOrderId: null,
    sourceProposalId: null,
    sourceBidId: null,
    threadId: null,
    recommendedApproach: 'system_integration',
    agreedTzSnapshot: { title: 'ТЗ по интеграции', version: 2, executiveSummary: '', sections: [] },
    format: 'safe_deal',
    externalStatus: null,
    safeDealStatus: 'in_progress',
    agreedCostRub: 180000,
    agreedTimelineDays: 30,
    expectedResultSummary: 'Синхронизировать заявки',
    customerConfirmedAgreement: true,
    contractorConfirmedAgreement: true,
    curatorUserId: null,
    curatorName: 'Куратор Сделок',
    paymentReservedAt: sentAt,
    workStartedAt: sentAt,
    initialDeadlineAt: sentAt,
    currentDeadlineAt: sentAt,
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
    createdAt: sentAt,
    updatedAt: sentAt,
    ...overrides,
  };
}

const metric = {
  id: 'metric-1',
  name: 'Время обработки заявки',
  definition: 'Среднее время обработки',
  unit: 'мин',
  baselineValue: 30,
  baselineUnknownNote: null,
  baselinePeriodLabel: 'до запуска',
  dataSource: 'CRM',
  calculationMethod: 'Медиана за 14 дней',
  targetValue: 15,
  responsibleParty: 'customer' as const,
  observationWindowDays: 14,
  measuredAfterValue: 12,
  measuredAfterPeriodLabel: '14 дней',
  comparableConditionsNote: null,
  achievedTarget: true,
  submittedByRole: 'executor' as const,
  counterpartyConfirmed: false,
  counterpartyDisputeNote: null,
  curatorComment: null,
  validationStatus: 'declared' as const,
  evidence: [],
};

describe('Трёхконтурная репутация и Customer Bridge', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('показывает статус проверки и уровень транзакционной репутации отдельно', async () => {
    const enriched = match('enriched', 'Студия Надёжная', 90);
    enriched.contractor.transactionalReputation = {
      level: 'verified_reliability',
      totalSafeDealsCount: 3,
      completedSafeDealsCount: 3,
      completionRatePercent: 100,
      onTimeProjectsCount: 2,
      onTimeRatePercent: 67,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 2,
      achievedKpiProjectsCount: 1,
      rankingModifier: 7,
    };
    enriched.contractor.professionalReputation = {
      verifiedCommercialCasesCount: 3,
      verifiedNdaCasesCount: 1,
      nonCommercialCasesCount: 0,
      verifiedAchievementsCount: 1,
      score: 58,
      summaryLabel: '3 подтвержд. комм. кейса',
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json({
          ...project,
          recommendedContractors: [enriched],
          proposals: [],
        });
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();
    const card = await screen.findByRole('article', { name: 'Студия Надёжная' });
    for (const text of [
      'Проверенная ИТ-компания',
      'Подтверждённый уровень надёжности',
      'Завершено безопасных сделок: 3',
      'Без просрочек по вине исполнителя: 2 из 3',
      'Проверены результаты внедрений: 2 из 3',
      'Профессиональная репутация: 3 подтвержд. комм. кейса',
    ]) {
      expect(card).toHaveTextContent(text);
    }
    expect(card).not.toHaveTextContent('67%');
    expect(card).not.toHaveTextContent('58/100');
    expect(card).not.toHaveTextContent('из 5');
  });

  it('публикует заказ на бирже со скрытием компании и выбирает отклик подрядчика', async () => {
    const published: unknown[] = [];
    const decisions: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json(project);
      }
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}/marketplace`)) {
        return Response.json({ order: null, bids: [bid], threads: [] });
      }
      if (method === 'GET' && url.includes('/deals?')) {
        return Response.json({ deals: [] });
      }
      if (method === 'POST' && url.endsWith(`/matching/projects/${sessionId}/marketplace`)) {
        published.push(JSON.parse(String(init?.body)));
        return Response.json({});
      }
      if (method === 'POST' && url.endsWith(`/matching/projects/${sessionId}/bids/bid-1/decide`)) {
        decisions.push(JSON.parse(String(init?.body)));
        return Response.json({ ...bid, status: 'selected' });
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();
    await screen.findByRole('article', { name: 'Студия А' });
    fireEvent.click(screen.getByText('Открыть биржу заказов и сделки'));

    const marketplace = await screen.findByRole('region', { name: 'Биржа заказов' });
    expect(await within(marketplace).findByText('Студия А')).toBeInTheDocument();
    fireEvent.click(within(marketplace).getByLabelText('Скрыть название компании на бирже'));
    fireEvent.click(within(marketplace).getByText('Опубликовать заказ на бирже'));
    await waitFor(() => expect(published).toEqual([{ hideCompanyName: true, hideWebsite: false }]));

    fireEvent.click(within(marketplace).getByText('Выбрать исполнителя'));
    await waitFor(() => expect(decisions).toEqual([{ decision: 'selected' }]));
    expect(
      await within(marketplace).findByText('Решение по отклику сохранено'),
    ).toBeInTheDocument();
  });

  it('резервирует оплату, принимает работы и подтверждает метрики с возвратом комиссии', async () => {
    const reservations: string[] = [];
    const reviews: unknown[] = [];
    const metricConfirmations: unknown[] = [];
    const reservationDeal = makeDeal({
      id: 'deal-reserve',
      projectTitle: 'Проект с резервированием',
      safeDealStatus: 'awaiting_payment_reservation',
    });
    const deliveryDeal = makeDeal({
      id: 'deal-delivery',
      projectTitle: 'Проект на приёмке',
      safeDealStatus: 'under_acceptance',
      metrics: [metric],
      financialEvaluation: {
        actualDevelopmentCostRub: 180000,
        additionalImplementationCostRub: 0,
        monthlyOperatingCostRub: 10000,
        confirmedMonthlyMonetaryBenefitRub: 60000,
        netMonthlyEffectRub: 50000,
        estimatedPaybackMonths: 6,
      },
      customerCommissionRebateEligible: true,
      customerCommissionRebateNote: 'Возврат за подтверждённые данные',
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json(project);
      }
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}/marketplace`)) {
        return Response.json({ order: null, bids: [], threads: [] });
      }
      if (method === 'GET' && url.includes('/deals?')) {
        return Response.json({ deals: [reservationDeal, deliveryDeal] });
      }
      if (method === 'POST' && url.endsWith('/deals/deal-reserve/reserve-payment')) {
        reservations.push(url);
        return Response.json(reservationDeal);
      }
      if (method === 'POST' && url.endsWith('/deals/deal-delivery/review-delivery')) {
        reviews.push(JSON.parse(String(init?.body)));
        return Response.json(deliveryDeal);
      }
      if (method === 'POST' && url.endsWith('/deals/deal-delivery/metrics/confirm')) {
        metricConfirmations.push(JSON.parse(String(init?.body)));
        return Response.json(deliveryDeal);
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();
    await screen.findByRole('article', { name: 'Студия А' });
    fireEvent.click(screen.getByText('Открыть биржу заказов и сделки'));

    fireEvent.click(await screen.findByText('Зарезервировать оплату безопасной сделки'));
    await waitFor(() => expect(reservations).toHaveLength(1));

    const delivery = screen.getByRole('region', { name: 'Переговоры и сделки по проекту' });
    expect(delivery).toHaveTextContent('Доступен возврат части комиссии за предоставление метрик');
    expect(delivery).toHaveTextContent('50 000 ₽');
    expect(delivery).toHaveTextContent('6 мес.');

    fireEvent.click(within(delivery).getByText('Принять работы'));
    await waitFor(() =>
      expect(reviews).toEqual([{ decision: 'accept', launchedInProduction: true }]),
    );

    fireEvent.click(within(delivery).getByText('Подтвердить метрики'));
    await waitFor(() => expect(metricConfirmations).toEqual([{ decision: 'confirm' }]));
  });
});

function makeOrder(overrides: Partial<MarketplaceOrder> = {}): MarketplaceOrder {
  return {
    id: 'order-1',
    sessionId,
    businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    businessRequestId: requestId,
    createdByUserId: '44444444-4444-4444-8444-444444444444',
    title: 'Автоматизация заявок',
    publicCompanyLabel: 'Компания из отрасли «Логистика»',
    companyWebsite: null,
    industry: 'Логистика',
    businessProblem: 'Дублирование заявок',
    proposedSolutionSummary: 'Синхронизация каналов',
    recommendedApproach: 'system_integration',
    isAiNeeded: false,
    solutionType: 'Интеграция информационных систем',
    requiredServices: ['Интеграция API'],
    technologies: ['Bitrix24'],
    approvedTzSnapshot: project.approvedTz,
    customerNote: project.customerNote,
    desiredTimeline: '1_2_months',
    desiredTimelineLabel: '1–2 месяца',
    budgetLabel: '180 000 ₽',
    definedBudgetRub: 180000,
    estimatedBudgetRange,
    disclosure: {
      hideCompanyName: true,
      hideWebsite: true,
      publicCompanyLabel: 'Компания из отрасли «Логистика»',
      allowTechnologiesDisclosure: true,
      fullTzAccessMode: 'brief_only_until_granted',
      grantedContractorIds: [],
    },
    status: 'open',
    publicationLifecycle: 'published',
    allowedDealFormat: 'safe_deal_only',
    budgetMode: 'exact',
    budgetMinRub: null,
    budgetMaxRub: null,
    budgetConfirmed: true,
    timelineMode: 'preset',
    targetDeadlineDate: null,
    durationDays: null,
    timelineConfirmed: true,
    shortBrief: {
      industry: 'Логистика',
      anonymizedBusinessContext: 'Компания из отрасли «Логистика»',
      problemSummary: 'Дублирование заявок',
      solutionType: 'Интеграция информационных систем',
      keyRequirements: ['Синхронизация CRM'],
      budgetSummary: '180 000 ₽',
      timelineSummary: '1–2 месяца',
      technologies: ['Bitrix24'],
    },
    hasFullTzAccess: true,
    attachedDocumentIds: [],
    bidsCount: 1,
    publishedAt: sentAt,
    updatedAt: sentAt,
    ...overrides,
  };
}

function makeCommercialProposal(
  overrides: Partial<CommercialProposalVersion> = {},
): CommercialProposalVersion {
  return {
    id: 'cp-v1',
    proposalGroupId: 'cp-group-1',
    version: 1,
    sessionId,
    threadId: 'thread-1',
    contractorId: 'first',
    contractorName: 'Студия А',
    customerUserId: '44444444-4444-4444-8444-444444444444',
    tzVersion: 2,
    isTzOutdated: false,
    costRub: 200000,
    timelineDays: 30,
    deliverableSummary: 'Готовая двусторонняя интеграция CRM и уведомлений',
    startConditions: ['after_safe_deal_reservation', 'after_access_and_materials'],
    customStartCondition: null,
    proposedApproach: 'Поэтапная интеграция через вебхуки',
    additionalExpensesState: 'specified',
    oneTimeExpenses: [{ title: 'Настройка тестового контура', amountLabel: '15 000 ₽' }],
    recurringExpenses: [
      { title: 'Облачный хостинг', amountLabel: '3 000 ₽', periodicity: 'ежемесячно' },
    ],
    scopeLimitations: 'Без доработки мобильного приложения',
    customerObligations: 'Предоставить API-ключи за 2 дня',
    attachmentNames: ['plan.pdf'],
    commissionPreview: calculateSafeDealCommissionPreview(200000),
    status: 'sent',
    customerFeedback: null,
    rejectionOrWithdrawReason: null,
    createdAt: sentAt,
    updatedAt: sentAt,
    ...overrides,
  };
}

function makeCollaborationOverview(
  overrides: Partial<ProjectCollaborationOverviewResponse> = {},
): ProjectCollaborationOverviewResponse {
  const cp = makeCommercialProposal();
  return {
    sessionId,
    projectTitle: 'Автоматизация заявок',
    currentTzVersion: 2,
    allowedDealFormat: 'safe_deal_only',
    publicationLifecycle: 'published',
    primaryContractorId: null,
    activeDealId: null,
    attentionCount: 1,
    interactions: [
      {
        threadId: 'thread-1',
        sessionId,
        contractorId: 'first',
        contractorName: 'Студия А',
        contractorHeadline: 'Интегратор',
        contractorVerificationStatus: 'verified_company',
        transactionalReliabilityLevel: 'verified_reliability',
        sources: ['marketplace_bid', 'personal_invitation'],
        bid,
        invitation: null,
        hasFullTzAccess: false,
        unifiedStatus: 'discussing',
        terminationReason: null,
        proposedCostLabel: '200 000 ₽',
        proposedTimelineLabel: '30 дн.',
        coverLetter: 'Готовы реализовать интеграцию под ключ',
        attachedCaseIds: ['crm'],
        activeCommercialProposal: cp,
        proposalVersions: [cp],
        formatNegotiation: {
          threadId: 'thread-1',
          sessionId,
          contractorId: 'first',
          acceptedProposalVersionId: null,
          acceptedProposalVersion: null,
          tzVersion: 2,
          allowedDealFormat: 'safe_deal_only',
          safeDealSuggestedByRole: null,
          selectedFormat: null,
          customerConfirmedFormat: false,
          contractorConfirmedFormat: false,
          lifecycleStatus: 'negotiating',
          linkedDealId: null,
          externalWorkStartedAt: null,
          externalWorkCompletedAt: null,
          cancellationReason: null,
          updatedAt: sentAt,
        },
        nextAction: {
          awaitedParty: 'customer',
          summary: 'Исполнитель направил КП v1 — требуется ваше решение',
          whatToConfirm: 'Стоимость, срок и результат работ в КП v1',
          changedConditionsNote: null,
          blockedReason: null,
          requiresCustomerAttention: true,
          requiresExecutorAttention: false,
        },
        lastActivityAt: sentAt,
      },
    ],
    statusHistory: [
      {
        id: 'hist-1',
        sessionId,
        threadId: 'thread-1',
        contractorId: 'first',
        actorUserId: 'exec-1',
        actorRole: 'executor',
        actorName: 'Студия А',
        eventType: 'proposal_created',
        summary: 'Исполнитель отправил КП v1 на сумму 200 000 ₽',
        tzVersion: 2,
        proposalVersion: 1,
        costRub: 200000,
        timelineDays: 30,
        dealFormat: null,
        reason: null,
        createdAt: sentAt,
      },
    ],
    ...overrides,
  };
}

describe('FLOW 02 — каталог, жизненный цикл публикации, КП и Экран 12 безопасной сделки', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('ищет подрядчика в общем каталоге, отправляет приглашение и отзывает активное приглашение', async () => {
    const catalogueUrls: string[] = [];
    const invitePayloads: SendCollaborationProposalsRequest[] = [];
    const withdrawUrls: string[] = [];
    const catalogContractor = match('catalog-1', 'Студия Каталог', 88);
    const initialProposal: CollaborationProposal = {
      id: '11111111-1111-4111-8111-111111111111',
      sessionId,
      businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      businessRequestId: requestId,
      contractorId: 'first',
      contractorName: 'Студия А',
      contractorHeadline: 'Интегратор',
      contractorVerificationStatus: 'verified_company',
      status: 'sent',
      approvedTzSnapshot: project.approvedTz,
      customerNote: project.customerNote,
      desiredTimeline: '1_2_months',
      desiredTimelineLabel: '1–2 месяца',
      budgetLabel: '180 000 ₽',
      definedBudgetRub: 180000,
      coverLetter: 'Приглашение к пилоту',
      sentAt,
      updatedAt: sentAt,
    };
    let proposals: CollaborationProposal[] = [initialProposal];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json({ ...project, proposals });
      }
      if (method === 'GET' && url.includes('/matching/contractors?')) {
        catalogueUrls.push(url);
        return Response.json({ contractors: [catalogContractor] });
      }
      if (method === 'POST' && url.endsWith(`/matching/projects/${sessionId}/proposals`)) {
        const body: SendCollaborationProposalsRequest = JSON.parse(String(init?.body));
        invitePayloads.push(body);
        const created: CollaborationProposal = {
          ...initialProposal,
          id: '22222222-2222-4222-8222-222222222222',
          contractorId: 'catalog-1',
          contractorName: 'Студия Каталог',
          allowedDealFormat: body.allowedDealFormat,
          grantFullTzAccess: body.grantFullTzAccess,
        };
        proposals = [...proposals, created];
        return Response.json(
          { createdProposals: [created], allProposals: proposals },
          { status: 201 },
        );
      }
      if (
        method === 'POST' &&
        url.endsWith(`/matching/projects/${sessionId}/proposals/${initialProposal.id}/withdraw`)
      ) {
        withdrawUrls.push(url);
        const withdrawn: CollaborationProposal = { ...initialProposal, status: 'withdrawn' };
        proposals = proposals.map((p) => (p.id === initialProposal.id ? withdrawn : p));
        return Response.json(withdrawn);
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();
    const history = within(await screen.findByRole('region', { name: 'Отправленные предложения' }));
    fireEvent.click(history.getByText('Отозвать приглашение'));
    await waitFor(() => expect(withdrawUrls).toHaveLength(1));
    expect(await history.findByText('Отозвано заказчиком')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Общий каталог подрядчиков'));
    const catalogue = await screen.findByRole('region', { name: 'Общий каталог подрядчиков' });
    expect(await within(catalogue).findByText('Студия Каталог')).toBeInTheDocument();

    fireEvent.change(within(catalogue).getByLabelText('Поиск по каталогу'), {
      target: { value: 'Bitrix24' },
    });
    await waitFor(() => expect(catalogueUrls.some((url) => url.includes('q=Bitrix24'))).toBe(true));

    fireEvent.click(await within(catalogue).findByText('Пригласить в проект'));
    const inviteForm = within(catalogue).getByRole('form', {
      name: 'Персональное приглашение для Студия Каталог',
    });
    fireEvent.change(within(inviteForm).getByLabelText('Допустимый формат сделки'), {
      target: { value: 'safe_deal_only' },
    });
    fireEvent.click(
      within(inviteForm).getByLabelText('Открыть доступ к полному ТЗ этому исполнителю'),
    );
    fireEvent.click(within(inviteForm).getByText('Отправить приглашение'));

    await waitFor(() =>
      expect(invitePayloads).toEqual([
        {
          contractorIds: ['catalog-1'],
          desiredTimeline: '1_2_months',
          definedBudgetRub: null,
          allowedDealFormat: 'safe_deal_only',
          grantFullTzAccess: true,
        },
      ]),
    );
  });

  it('управляет жизненным циклом публикации (pause/resume) и доступом к полному ТЗ исполнителя', async () => {
    const lifecycleActions: unknown[] = [];
    const tzAccessPayloads: unknown[] = [];
    let currentOrder = makeOrder();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json(project);
      }
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}/marketplace`)) {
        return Response.json({ order: currentOrder, bids: [bid], threads: [] });
      }
      if (method === 'GET' && url.includes('/deals?')) {
        return Response.json({ deals: [] });
      }
      if (
        method === 'POST' &&
        url.endsWith(`/matching/projects/${sessionId}/marketplace/lifecycle`)
      ) {
        const body = JSON.parse(String(init?.body)) as { action: 'pause' | 'resume' | 'close' };
        lifecycleActions.push(body);
        currentOrder = makeOrder({
          status: body.action === 'pause' ? 'paused' : 'open',
          publicationLifecycle: body.action === 'pause' ? 'paused' : 'published',
        });
        return Response.json(currentOrder);
      }
      if (method === 'POST' && url.endsWith(`/matching/projects/${sessionId}/tz-access`)) {
        const body = JSON.parse(String(init?.body)) as { contractorId: string; granted: boolean };
        tzAccessPayloads.push(body);
        currentOrder = makeOrder({
          ...currentOrder,
          disclosure: {
            ...currentOrder.disclosure,
            grantedContractorIds: body.granted ? [body.contractorId] : [],
          },
        });
        return Response.json({ order: currentOrder, bids: [bid], threads: [] });
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();
    await screen.findByRole('article', { name: 'Студия А' });
    fireEvent.click(screen.getByText('Открыть биржу заказов и сделки'));

    const marketplace = await screen.findByRole('region', { name: 'Биржа заказов' });
    expect(
      await within(marketplace).findByText('Публичный краткий бриф заказа'),
    ).toBeInTheDocument();

    fireEvent.click(within(marketplace).getByText('Приостановить публикацию'));
    await waitFor(() => expect(lifecycleActions).toEqual([{ action: 'pause' }]));
    expect(await within(marketplace).findByText('Возобновить публикацию')).toBeInTheDocument();

    fireEvent.click(within(marketplace).getByText('Возобновить публикацию'));
    await waitFor(() =>
      expect(lifecycleActions).toEqual([{ action: 'pause' }, { action: 'resume' }]),
    );

    fireEvent.click(within(marketplace).getByText('Открыть полное ТЗ исполнителю'));
    await waitFor(() =>
      expect(tzAccessPayloads).toEqual([{ contractorId: 'first', granted: true }]),
    );
    expect(await within(marketplace).findByText('Закрыть доступ к полному ТЗ')).toBeInTheDocument();

    fireEvent.click(within(marketplace).getByText('Закрыть доступ к полному ТЗ'));
    await waitFor(() =>
      expect(tzAccessPayloads).toEqual([
        { contractorId: 'first', granted: true },
        { contractorId: 'first', granted: false },
      ]),
    );
  });

  it('принимает КП во вкладке FLOW 02, показывает Экран 12 с защитой safe_deal_only, оформляет безопасную сделку и возобновляет поиск', async () => {
    const reviewPayloads: unknown[] = [];
    const formatPayloads: unknown[] = [];
    const resumePayloads: unknown[] = [];
    let overview = makeCollaborationOverview();
    const baseInteraction = overview.interactions[0];
    if (!baseInteraction) {
      throw new Error('Expected base interaction');
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json(project);
      }
      if (method === 'GET' && url.endsWith(`/collaboration/projects/${sessionId}`)) {
        return Response.json(overview);
      }
      if (method === 'POST' && url.endsWith('/collaboration/proposals/cp-v1/review')) {
        const body = JSON.parse(String(init?.body));
        reviewPayloads.push(body);
        const acceptedCp = makeCommercialProposal({ status: 'accepted' });
        overview = makeCollaborationOverview({
          interactions: [
            {
              ...baseInteraction,
              activeCommercialProposal: acceptedCp,
              proposalVersions: [acceptedCp],
              formatNegotiation: {
                ...baseInteraction.formatNegotiation,
                acceptedProposalVersionId: acceptedCp.id,
                acceptedProposalVersion: acceptedCp.version,
                lifecycleStatus: 'commercial_terms_accepted',
              },
            },
          ],
        });
        return Response.json({});
      }
      if (method === 'POST' && url.endsWith('/collaboration/threads/thread-1/select-format')) {
        const body = JSON.parse(String(init?.body));
        formatPayloads.push(body);
        const acceptedCp = makeCommercialProposal({ status: 'accepted' });
        overview = makeCollaborationOverview({
          primaryContractorId: 'first',
          activeDealId: 'deal-safe-1',
          publicationLifecycle: 'paused',
          attentionCount: 0,
          interactions: [
            {
              ...baseInteraction,
              unifiedStatus: 'contractor_selected',
              activeCommercialProposal: acceptedCp,
              proposalVersions: [acceptedCp],
              formatNegotiation: {
                ...baseInteraction.formatNegotiation,
                acceptedProposalVersionId: 'cp-v1',
                acceptedProposalVersion: 1,
                selectedFormat: 'safe_deal',
                customerConfirmedFormat: true,
                contractorConfirmedFormat: true,
                lifecycleStatus: 'safe_deal_onboarding',
                linkedDealId: 'deal-safe-1',
              },
            },
          ],
        });
        return Response.json({});
      }
      if (method === 'POST' && url.endsWith(`/collaboration/projects/${sessionId}/resume-search`)) {
        const body = JSON.parse(String(init?.body));
        resumePayloads.push(body);
        overview = makeCollaborationOverview({
          primaryContractorId: null,
          activeDealId: null,
          publicationLifecycle: 'published',
          attentionCount: 0,
          interactions: [],
        });
        return Response.json(overview);
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();
    const flowTab = await screen.findByText('Предложения и КП (FLOW 02)');
    fireEvent.click(flowTab);
    expect(await screen.findByText('Предложения и КП (FLOW 02) (1)')).toBeInTheDocument();

    const card = await screen.findByRole('article', { name: 'Студия А' });
    expect(card).toHaveTextContent('Отклик на бирже');
    expect(card).toHaveTextContent('Персональное приглашение');
    expect(card).toHaveTextContent('КП v1');
    expect(card).toHaveTextContent('200 000 ₽');

    fireEvent.click(within(card).getByText('Принять коммерческие условия'));
    await waitFor(() => expect(reviewPayloads).toEqual([{ action: 'accept' }]));

    const screen12 = await screen.findByRole('region', {
      name: 'Выбор формата сотрудничества — Студия А',
    });
    expect(screen12).toHaveTextContent(SAFE_DEAL_CUSTOMER_HEADLINE);
    expect(screen12).toHaveTextContent('Безопасная сделка (рекомендуемый формат)');
    expect(screen12).toHaveTextContent('Внешняя сделка');
    expect(screen12).toHaveTextContent('Персональный куратор');
    expect(screen12).toHaveTextContent('Аудит эффективности внедрения');

    const externalButton = within(screen12).getByText('Сотрудничать самостоятельно');
    expect(externalButton).toBeDisabled();
    fireEvent.click(
      within(screen12).getByLabelText(
        'Снять ограничение «Только безопасная сделка» и разрешить внешний формат',
      ),
    );
    expect(externalButton).toBeEnabled();

    fireEvent.click(within(screen12).getByText('Оформить безопасную сделку'));
    await waitFor(() =>
      expect(formatPayloads).toEqual([{ format: 'safe_deal', allowExternalOverride: false }]),
    );

    const resumeButton = await screen.findByText('Отменить выбор исполнителя и возобновить поиск');
    fireEvent.click(resumeButton);
    await waitFor(() => expect(resumePayloads).toEqual([{ reopenMarketplaceOrder: true }]));
    expect(
      await screen.findByText('Выбор исполнителя отменён, поиск возобновлён'),
    ).toBeInTheDocument();
  });
});

function makeReputationSnapshot(
  contractorId: string,
  overrides: Partial<ReputationSnapshot> = {},
): ReputationSnapshot {
  return {
    contractorId,
    professional: {
      verificationStatusLabel: 'Проверенная ИТ-компания',
      verifiedCompletedCommercialCasesCount: 4,
      verifiedIncompleteCommercialCasesCount: 1,
      partiallyVerifiedCasesCount: 1,
      unverifiedCommercialCasesCount: 0,
      nonCommercialCasesCount: 2,
      verifiedAwardsCount: 1,
      unverifiedAwardsCount: 0,
      confirmedCompetencies: [
        {
          name: 'Интеграция информационных систем',
          kind: 'service',
          evidenceLevel: 'result_verified',
          supportingCaseIds: ['case-detail-1'],
          supportingSafeDealIds: ['deal-1'],
        },
        {
          name: 'Битрикс24',
          kind: 'technology',
          evidenceLevel: 'case_verified',
          supportingCaseIds: ['case-detail-1'],
          supportingSafeDealIds: [],
        },
      ],
      declaredCompetencies: [
        {
          name: 'RPA-решение',
          kind: 'solution_type',
          evidenceLevel: 'declared',
          supportingCaseIds: [],
          supportingSafeDealIds: [],
        },
      ],
    },
    transactional: {
      hasPlatformSafeDealHistory: true,
      emptyHistoryLabel: NO_SAFE_DEAL_HISTORY_LABEL,
      completedSafeDealsCount: 3,
      acceptedWorks: { numerator: 3, denominator: 3, formatted: '3 из 3' },
      onTimeWithoutContractorFault: { numerator: 2, denominator: 3, formatted: '2 из 3' },
      metricsVerifiedWhenDue: { numerator: 2, denominator: 2, formatted: '2 из 2' },
      confirmedViolationsCount: 0,
      assessedDealsForViolationsCount: 3,
      openDisputesCount: 0,
      uncertainOrNotApplicableCount: 0,
      publicRiskWarnings: [],
      hasActiveBlockingRestriction: false,
    },
    verifiedImplementationResults: [
      {
        id: 'metric-pub-1',
        safeDealId: 'deal-1',
        caseId: 'case-detail-1',
        metricName: 'Скорость обработки заявок',
        unit: 'мин',
        beforeValueLabel: '45 мин',
        afterValueLabel: '12 мин',
        actualChangeLabel: '-73% к исходному уровню',
        agreedTargetLabel: 'до 15 мин',
        targetAchieved: true,
        effectState: 'positive',
        measurementPeriodLabel: '30 дней после запуска',
        verificationStatusLabel: 'Подтверждено обеими сторонами',
        contextNote: 'Пилот в отделе продаж',
        isPubliclyDisclosed: true,
      },
    ],
    totalVerifiedResultsCount: 3,
    hiddenByConfidentialityResultsCount: 2,
    incompletePublicResultsNotice:
      'Показано 1 из 3 проверенных результатов внедрений: часть показателей скрыта по условиям конфиденциальности (NDA) и не отражает полную выборку всех сделок.',
    isDemoSyntheticData: true,
    demoDataNotice: 'Демонстрационные синтетические данные прототипа.',
    policyVersion: 'flow06-v2.0',
    calculatedAt: sentAt,
    ...overrides,
  };
}

function makeMatchingRun(overrides: Partial<MatchingRun> = {}): MatchingRun {
  return {
    id: 'run-1',
    projectId: sessionId,
    specificationVersionId: 'tz-v2',
    specificationVersionNumber: 2,
    initiatedBy: 'customer',
    requirements: [],
    policyVersion: 'flow06-v2.0',
    rotationKey: 'seed-1',
    status: 'COMPLETED',
    outcome: 'MATCHES_FOUND',
    rejectionSummary: null,
    createdAt: sentAt,
    completedAt: sentAt,
    outdatedReason: null,
    errorCode: null,
    ...overrides,
  };
}

function makeCaseDetail(
  overrides: Partial<PublicPortfolioCaseDetail> = {},
): PublicPortfolioCaseDetail {
  return {
    id: 'case-detail-1',
    contractorId: 'first',
    contractorName: 'Студия А',
    title: 'Интеграция CRM и 1С для логистики',
    projectKind: 'commercial',
    origin: 'platform_safe_deal',
    industry: 'Логистика',
    businessProblem: 'Потеря заявок между CRM и складом',
    solutionDelivered: 'Настроили двустороннюю шину событий',
    businessProcesses: ['Обработка входящих заявок'],
    servicesProvided: ['Интеграция информационных систем'],
    solutionTypes: ['Интеграция информационных систем'],
    technologies: ['Битрикс24', '1С'],
    contractorRole: 'Ведущий интегратор',
    personalContribution: 'Архитектура коннектора и запуск в продакшн',
    periodLabel: '2026 Q2 (6 недель)',
    completionStatus: 'in_progress_confirmed_participation',
    completionNotice:
      'Подтверждено только участие исполнителя в первом этапе; проект ещё не завершён.',
    costLabel: '220 000 ₽',
    mediaLinks: [],
    isNda: true,
    ndaNotice: 'Название клиента скрыто по условиям NDA.',
    verificationStatus: 'partially_verified',
    verificationStatusLabel: 'Частично проверен',
    confirmedFacts: ['Подтверждено участие в настройке коннектора Битрикс24 ↔ 1С'],
    verifiedResults: makeReputationSnapshot('first').verifiedImplementationResults,
    projectRelevanceContext: {
      sessionId,
      projectTitle: 'Автоматизация заявок',
      matchedAspects: ['Аналогичный процесс обработки входящих заявок'],
      applicabilityNotes: ['Опыт напрямую применим к вашей CRM'],
    },
    ...overrides,
  };
}

describe('FLOW 06 v2.0 — Экраны 06.01, 06.02 (п. 18), 06.03 и 06.04', () => {
  afterEach(() => {
    cleanup();
    clearPendingContractorInvite();
    vi.restoreAllMocks();
  });

  it('Экран 06.01: рендерит Top-3, раскрывает остальные подходящие, выделяет Требуется уточнение и обновляет OUTDATED подбор', async () => {
    const group = { score: 0.8, coverage: 1, weight: 0.25, weights: {}, values: {} };
    const top1: MatchedContractorItem = {
      coreMatcherAnalytics: {
        similarity: 0.823,
        coverage: 0.706,
        matchedCaseId: 'case-1',
        matchedCaseTitle: 'Синхронизация заказов',
        verified: true,
        processMatchOnly: false,
        status: 'compatible',
        checks: [],
        components: {
          task_case: group,
          task_contractor: group,
          business_case: group,
          business_contractor: { ...group, score: null },
        },
        embeddingProvider: 'precomputed',
        embeddingModel: 'test',
        rerank: {
          applied: true,
          provider: 'openai',
          model: 'test',
          rerankScore: 0.83,
          rationale: 'Совпадают системы и масштаб проекта.',
        },
      },
      ...match('top-1', 'Лидер Интеграции', 95),
      category: 'HIGH_RELEVANCE',
      rankPosition: 1,
      explanations: [
        {
          type: 'analogous_verified_case',
          text: 'Есть проверенный аналогичный кейс в логистике',
          evidenceIds: ['ev-1'],
          caseId: 'case-detail-1',
          isDeclaredOnly: false,
        },
        {
          type: 'declared_technologies_match',
          text: 'Заявлено владение Битрикс24',
          evidenceIds: ['ev-2'],
          caseId: null,
          isDeclaredOnly: true,
        },
      ],
    };
    const top2: MatchedContractorItem = {
      ...match('top-2', 'Второй Интегратор', 84),
      category: 'SUITABLE',
      rankPosition: 2,
    };
    const top3: MatchedContractorItem = {
      ...match('top-3', 'Третий Интегратор', 81),
      category: 'SUITABLE',
      rankPosition: 3,
    };
    const other4: MatchedContractorItem = {
      ...match('other-4', 'Четвёртый Подходящий', 75),
      category: 'SUITABLE',
      rankPosition: 4,
    };
    const conditional: MatchedContractorItem = {
      ...match('cond-1', 'Условный Кандидат', 70),
      category: 'NEEDS_CLARIFICATION',
      missingInformation: ['Не указан минимальный бюджет', 'Не подтверждён срок запуска'],
    };

    const outdatedRun = makeMatchingRun({
      status: 'OUTDATED',
      outdatedReason: 'Утверждена новая версия ТЗ v3',
    });
    const refreshedRun = makeMatchingRun({
      id: 'run-2',
      status: 'COMPLETED',
      specificationVersionNumber: 3,
    });

    const triggerCalls: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json({
          ...project,
          latestMatchingRun: outdatedRun,
          topRecommendations: [top1, top2, top3],
          otherSuitableCandidates: [other4],
          conditionalCandidates: [conditional],
          riskSeparatedCandidates: [],
          recommendedContractors: [top1, top2, top3, other4, conditional],
        });
      }
      if (method === 'POST' && url.endsWith(`/matching/projects/${sessionId}/matching`)) {
        triggerCalls.push(JSON.parse(String(init?.body ?? '{}')));
        return Response.json(
          {
            run: refreshedRun,
            candidates: [],
            topRecommendations: [top1, top2, top3],
            otherSuitableCandidates: [other4],
            conditionalCandidates: [conditional],
            riskSeparatedCandidates: [],
          },
          { status: 201 },
        );
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();

    expect(
      await screen.findByText('Результат подбора устарел — рекомендуется обновить рекомендации'),
    ).toBeInTheDocument();
    expect(screen.getByText('Утверждена новая версия ТЗ v3')).toBeInTheDocument();

    const leaderCard = screen.getByRole('article', { name: 'Лидер Интеграции' });
    expect(leaderCard).toHaveTextContent('Высокая релевантность');
    expect(leaderCard).toHaveTextContent('[заявлено]');
    expect(leaderCard).not.toHaveTextContent('95%');
    expect(leaderCard).not.toHaveTextContent('из 5');

    const summary = within(leaderCard).getByText(
      'Алгоритм матчинга: сходство 82.3% · покрытие данными 70.6% · кейс «Синхронизация заказов»',
    );
    fireEvent.click(summary);
    expect(summary.closest('details')).toHaveAttribute('open');
    for (const label of [
      'Задача ↔ Кейс',
      'Задача ↔ Специалист',
      'Бизнес ↔ Кейс',
      'Бизнес ↔ Специалист',
      'Нет данных',
      'Совпадают системы и масштаб проекта.',
    ])
      expect(leaderCard).toHaveTextContent(label);

    // Top-3 shown; 4th is hidden until user expands
    expect(screen.queryByRole('article', { name: 'Четвёртый Подходящий' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Показать остальные подходящие варианты (1)'));
    expect(screen.getByRole('article', { name: 'Четвёртый Подходящий' })).toBeInTheDocument();

    // Conditional block separated
    const conditionalSection = screen.getByRole('region', { name: 'Требуется уточнение' });
    expect(conditionalSection).toHaveTextContent('Условный Кандидат');
    expect(conditionalSection).toHaveTextContent('Не указан минимальный бюджет');
    expect(conditionalSection).toHaveTextContent('Не подтверждён срок запуска');

    // Recalculate matching from OUTDATED banner
    fireEvent.click(screen.getByText('Обновить подбор сейчас'));
    await waitFor(() => expect(triggerCalls).toHaveLength(1));
    expect(
      await screen.findByText('Подбор исполнителей обновлён по актуальному ТЗ.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Результат подбора устарел — рекомендуется обновить рекомендации'),
    ).not.toBeInTheDocument();
  });

  it('Экран 06.01: отображает состояние NO_MATCHES с причинами отсева и противоречием в ТЗ', async () => {
    const noMatchRun = makeMatchingRun({
      outcome: 'NO_MATCHES',
      rejectionSummary: {
        totalEvaluated: 14,
        ineligibleReasons: ['Бюджет ниже минимального порога всех кандидатов'],
        unknownConditions: ['Не подтверждена дата старта'],
        suggestedActions: ['Уточните бюджет или откройте публикацию на бирже'],
        hasContradictoryRequirements: true,
        contradictionNote: 'Требование 152-ФЗ on-premise противоречит бюджету 50 000 ₽',
      },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json({
          ...project,
          latestMatchingRun: noMatchRun,
          topRecommendations: [],
          otherSuitableCandidates: [],
          conditionalCandidates: [],
          riskSeparatedCandidates: [],
          recommendedContractors: [],
        });
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();
    const noMatches = await screen.findByRole('region', {
      name: 'Нет совпадений по обязательным условиям',
    });
    expect(noMatches).toHaveTextContent(
      'Требование 152-ФЗ on-premise противоречит бюджету 50 000 ₽',
    );
    expect(noMatches).toHaveTextContent('Бюджет ниже минимального порога всех кандидатов');
    expect(noMatches).toHaveTextContent('Не подтверждена дата старта');
    expect(within(noMatches).getByText('Повторить подбор')).toBeInTheDocument();
    expect(within(noMatches).getByText('Открыть общий каталог')).toBeInTheDocument();
    expect(within(noMatches).getByText('Перейти к публикации на бирже')).toBeInTheDocument();
  });

  it('Экраны 06.03 и 06.04: показывает репутацию X из Y, нейтральную пустую историю, NDA дисклеймер и детальную карточку кейса', async () => {
    const snapshot = makeReputationSnapshot('first');
    const emptyHistoryContractor = match('empty-hist', 'Новая Команда', 82);
    emptyHistoryContractor.contractor.reputationSnapshot = makeReputationSnapshot('empty-hist', {
      transactional: {
        hasPlatformSafeDealHistory: false,
        emptyHistoryLabel: NO_SAFE_DEAL_HISTORY_LABEL,
        completedSafeDealsCount: 0,
        acceptedWorks: { numerator: 0, denominator: 0, formatted: 'Нет оценённых сделок' },
        onTimeWithoutContractorFault: {
          numerator: 0,
          denominator: 0,
          formatted: 'Нет оценённых сделок',
        },
        metricsVerifiedWhenDue: { numerator: 0, denominator: 0, formatted: 'Нет оценённых сделок' },
        confirmedViolationsCount: 0,
        assessedDealsForViolationsCount: 0,
        openDisputesCount: 0,
        uncertainOrNotApplicableCount: 0,
        publicRiskWarnings: [],
        hasActiveBlockingRestriction: false,
      },
      incompletePublicResultsNotice: null,
      verifiedImplementationResults: [],
    });

    const firstContractor = match('first', 'Студия А', 92);
    const baseCase = firstContractor.contractor.cases[0];
    if (!baseCase) {
      throw new Error('Expected base case study');
    }
    firstContractor.contractor.reputationSnapshot = snapshot;
    firstContractor.contractor.cases = [
      {
        ...baseCase,
        id: 'case-detail-1',
        title: 'Интеграция CRM и 1С для логистики',
        completionStatus: 'in_progress_confirmed_participation',
        verificationLevel: 'partially_verified',
        isNda: true,
      },
    ];

    const caseUrls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith(`/matching/projects/${sessionId}`)) {
        return Response.json({
          ...project,
          topRecommendations: [firstContractor, emptyHistoryContractor],
          otherSuitableCandidates: [],
          conditionalCandidates: [],
          riskSeparatedCandidates: [],
          recommendedContractors: [firstContractor, emptyHistoryContractor],
        });
      }
      if (url.includes('/matching/contractors/first')) {
        return Response.json({
          contractor: firstContractor.contractor,
          matchArguments: firstContractor.matchArguments,
          relevanceScore: 92,
          reputationSnapshot: snapshot,
          projectCandidate: null,
          compatibility: null,
        });
      }
      if (url.includes('/matching/cases/case-detail-1')) {
        caseUrls.push(url);
        return Response.json(makeCaseDetail());
      }
      return Response.json({}, { status: 404 });
    });

    renderProject();

    // Neutral empty safe-deal history text for contractor without platform deals
    const emptyCard = await screen.findByRole('article', { name: 'Новая Команда' });
    expect(emptyCard).toHaveTextContent(NO_SAFE_DEAL_HISTORY_LABEL);

    // Open Screen 06.03 public profile
    const firstCard = screen.getByRole('article', { name: 'Студия А' });
    fireEvent.click(within(firstCard).getByText('Открыть профиль и кейсы'));

    const profile = await screen.findByRole('region', { name: 'Профиль подрядчика' });
    await within(profile).findByText('Подробнее о кейсе');
    expect(profile).toHaveTextContent('Работы приняты: 3 из 3');
    expect(profile).toHaveTextContent('Без просрочек по вине исполнителя: 2 из 3');
    expect(profile).toHaveTextContent('Проверены результаты внедрений: 2 из 2');
    expect(profile).toHaveTextContent('Подкреплено проверенным результатом внедрения');
    expect(profile).toHaveTextContent('Подтверждено проверенным кейсом');
    expect(profile).toHaveTextContent('Заявлено в профиле');
    expect(profile).toHaveTextContent('Показано 1 из 3 проверенных результатов внедрений');
    expect(profile).toHaveTextContent('Положительный результат');
    expect(profile).toHaveTextContent('Целевой показатель достигнут');
    expect(profile).not.toHaveTextContent('из 5');
    expect(profile).not.toHaveTextContent('/100');

    // Open Screen 06.04 detailed case card
    fireEvent.click(within(profile).getByText('Подробнее о кейсе'));
    const caseCard = await screen.findByRole('region', {
      name: 'Карточка кейса: Интеграция CRM и 1С для логистики',
    });
    expect(
      await within(caseCard).findByText(/Подтверждено только участие исполнителя в первом этапе/),
    ).toBeInTheDocument();
    expect(caseUrls[0]).toContain(`/matching/cases/case-detail-1?sessionId=${sessionId}`);
    expect(caseCard).toHaveTextContent('Частично проверен');
    expect(caseCard).toHaveTextContent(
      'Подтверждено участие в настройке коннектора Битрикс24 ↔ 1С',
    );
    expect(caseCard).toHaveTextContent('Архитектура коннектора и запуск в продакшн');
    expect(caseCard).toHaveTextContent('Название клиента скрыто по условиям NDA.');
    expect(caseCard).toHaveTextContent('Аналогичный процесс обработки входящих заявок');
  });

  it('Экран 06.02: мультиселект-фильтры, нейтральная ротация, budgetNeedsClarification и сценарий 18.1 с предупреждением о совместимости', async () => {
    const catalogueUrls: string[] = [];
    const invitePayloads: SendCollaborationProposalsRequest[] = [];

    const catItem: MatchedContractorItem = {
      ...match('cat-1', 'Студия Интеграция', 80),
      budgetNeedsClarification: true,
    };
    catItem.contractor.minBudgetRub = null;
    catItem.contractor.availability = {
      status: 'available_from_date',
      availableFromDate: '2026-12-20',
      updatedAt: sentAt,
    };

    const completedSession: DiagnosticSessionSummary = {
      id: sessionId,
      businessRequestId: requestId,
      requestType: 'knows_problem',
      rawQuery: 'Синхронизация заявок CRM и 1С',
      status: 'completed',
      sufficiencyScore: 1,
      turnsCount: 5,
      businessFunctionL0: 'sales_and_marketing',
      processFamilyL1: 'Обработка заявок',
      confirmedProblem: 'Автоматизация обработки входящих заявок',
      recommendedApproach: 'system_integration',
      isAiNeeded: false,
      createdAt: sentAt,
      updatedAt: sentAt,
    };

    const compatResponse: ManualInviteCompatibilityResponse = {
      contractorId: 'cat-1',
      sessionId,
      specificationVersion: 2,
      isEligible: true,
      blockingReasons: [],
      warnings: ['Исполнитель освободится только с 2026-12-20, что позже желаемого старта'],
      unknownConditions: ['Минимальный бюджет исполнителя не указан'],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.includes('/api/v1/diagnostic/sessions')) {
        return Response.json({ sessions: [completedSession] });
      }
      if (method === 'GET' && url.includes('/api/v1/matching/contractors?')) {
        catalogueUrls.push(url);
        return Response.json({
          contractors: [catItem],
          totalCount: 1,
          rotationSeed: 'seed-stable',
          appliedSortBy: 'neutral_rotation',
        });
      }
      if (
        method === 'GET' &&
        url.endsWith(`/api/v1/matching/projects/${sessionId}/contractors/cat-1/compatibility`)
      ) {
        return Response.json(compatResponse);
      }
      if (method === 'POST' && url.endsWith(`/api/v1/matching/projects/${sessionId}/proposals`)) {
        invitePayloads.push(JSON.parse(String(init?.body)));
        return Response.json({ createdProposals: [], allProposals: [] }, { status: 201 });
      }
      return Response.json({}, { status: 404 });
    });

    const client = createQueryClient(false);
    render(
      <QueryClientProvider client={client}>
        <StandaloneContractorCatalogue token="cust-token" />
      </QueryClientProvider>,
    );

    const card = await screen.findByRole('article', { name: 'Студия Интеграция' });
    expect(card).toHaveTextContent('Минимальный бюджет требует уточнения');
    expect(card).toHaveTextContent('Доступен с определённой даты: 2026-12-20');
    expect(catalogueUrls[0]).toContain('sortBy=neutral_rotation');
    expect(catalogueUrls[0]).toContain('rotationSeed=');

    // Apply multiselect filters
    const servicesGroup = screen.getByRole('group', { name: 'Услуги', hidden: true });
    fireEvent.click(within(servicesGroup).getByLabelText('Интеграция информационных систем'));
    fireEvent.click(screen.getByLabelText('Есть подтверждённые кейсы'));
    await waitFor(() =>
      expect(
        catalogueUrls.some(
          (url) => url.includes('services=') && url.includes('hasVerifiedCases=true'),
        ),
      ).toBe(true),
    );

    // Section 18.1: Offer collaboration -> choose completed project -> see 18.2 compatibility warning -> send
    fireEvent.click(within(card).getByText('Предложить сотрудничество'));
    const picker = await screen.findByRole('region', { name: 'Выбор проекта для приглашения' });
    expect(
      await within(picker).findByText(
        'Исполнитель освободится только с 2026-12-20, что позже желаемого старта',
      ),
    ).toBeInTheDocument();
    expect(
      within(picker).getByText('Минимальный бюджет исполнителя не указан'),
    ).toBeInTheDocument();

    fireEvent.click(within(picker).getByText('Отправить приглашение'));
    await waitFor(() => expect(invitePayloads).toHaveLength(1));
    expect(invitePayloads[0]?.contractorIds).toEqual(['cat-1']);
  });

  it('Экран 06.02: сценарий 18.2 (нет утверждённого проекта) и гостевой read-only каталог сохраняют выбранного исполнителя', async () => {
    const catItem = match('cat-2', 'Студия Отложенная', 78);
    const guestHeaders: Array<string | null> = [];
    const onGuestRedirect = vi.fn();
    const onCreateProject = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/diagnostic/sessions')) {
        return Response.json({ sessions: [] });
      }
      if (url.includes('/api/v1/matching/contractors?')) {
        const hdr =
          init?.headers instanceof Headers
            ? init.headers.get('Authorization')
            : ((init?.headers as Record<string, string> | undefined)?.Authorization ?? null);
        guestHeaders.push(hdr);
        return Response.json({
          contractors: [catItem],
          totalCount: 1,
          appliedSortBy: 'neutral_rotation',
        });
      }
      return Response.json({}, { status: 404 });
    });

    // 1. Guest read-only catalogue
    const client1 = createQueryClient(false);
    const guestRender = render(
      <QueryClientProvider client={client1}>
        <StandaloneContractorCatalogue onGuestInviteRedirect={onGuestRedirect} />
      </QueryClientProvider>,
    );

    const guestCard = await screen.findByRole('article', { name: 'Студия Отложенная' });
    expect(guestHeaders[0]).toBeNull();
    fireEvent.click(within(guestCard).getByText('Предложить сотрудничество'));
    expect(onGuestRedirect).toHaveBeenCalledWith({
      contractorId: 'cat-2',
      contractorName: 'Студия Отложенная',
    });
    expect(getPendingContractorInvite()).toEqual({
      contractorId: 'cat-2',
      contractorName: 'Студия Отложенная',
    });
    guestRender.unmount();
    clearPendingContractorInvite();

    // 2. Authenticated customer with 0 approved projects (Section 18.2)
    const client2 = createQueryClient(false);
    render(
      <QueryClientProvider client={client2}>
        <StandaloneContractorCatalogue
          token="cust-token"
          onNavigateToCreateProject={onCreateProject}
        />
      </QueryClientProvider>,
    );

    const authCard = await screen.findByRole('article', { name: 'Студия Отложенная' });
    fireEvent.click(within(authCard).getByText('Предложить сотрудничество'));
    const deferred = await screen.findByRole('region', {
      name: 'Отложенное приглашение исполнителя',
    });
    expect(deferred).toHaveTextContent('Пока нет проекта с утверждённым ТЗ');
    fireEvent.click(
      within(deferred).getByText('Создать новый проект / завершить диагностику черновика'),
    );
    expect(onCreateProject).toHaveBeenCalledTimes(1);
    expect(getPendingContractorInvite()).toEqual({
      contractorId: 'cat-2',
      contractorName: 'Студия Отложенная',
    });
  });
});

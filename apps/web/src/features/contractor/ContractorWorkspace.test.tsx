import {
  type ContractorFullProfile,
  type ContractorPortfolioCase,
  calculateSafeDealCommissionPreview,
  computeContractorReputation,
  computeFlow06ReputationSnapshot,
  type ExecutorUser,
  type OwnReputationDetailResponse,
  type UploadCaseSupportingDocumentRequest,
  type UpsertPortfolioCaseRequest,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { ContractorWorkspace } from './index';

const user: ExecutorUser = {
  role: 'executor',
  id: '22222222-2222-4222-8222-222222222222',
  fullName: 'Иван Петров',
  isDemo: true,
  email: 'ivan@example.com',
  createdAt: '2026-01-01',
  executorProfile: {
    specialization: 'Разработка',
    skills: ['TypeScript'],
    experienceLevel: 'middle',
    mentorReady: true,
    bio: null,
    verifiedCasesCount: 0,
  },
};
const reputation = computeContractorReputation([], [], {
  totalSafeDealsCount: 0,
  completedSafeDealsCount: 0,
  onTimeProjectsCount: 0,
  contractorFaultDelaysCount: 0,
  justifiedClaimsCount: 0,
  verifiedMetricsProjectsCount: 0,
  achievedKpiProjectsCount: 0,
});
const profile: ContractorFullProfile = {
  id: 'contractor',
  ownerUserId: user.id,
  displayName: 'Иван и команда',
  headline: 'Разработка CRM',
  organizationFormat: 'team',
  shortDescription: 'Делаем CRM',
  services: ['Разработка'],
  solutionTypes: ['CRM'],
  technologies: ['React'],
  industries: ['Торговля'],
  supportedApproaches: [],
  teamSize: 2,
  city: 'Москва',
  workFormat: 'remote',
  website: null,
  githubUrl: null,
  minBudgetRub: null,
  typicalTimelineLabel: 'Месяц',
  typicalBudgetRangeLabel: 'По запросу',
  avatarUrl: null,
  mentorReady: true,
  verificationStatus: 'draft',
  additionalInfoForManager: null,
  verificationDecisionHistory: [],
  legalProfile: {
    legalStatus: 'individual_no_status',
    inn: null,
    legalName: null,
    ogrnOrOgrnip: null,
    entityStatus: null,
    registrationDate: null,
    regionName: null,
    representativeFullName: null,
    representativePosition: null,
    authorityConfirmed: false,
    selfEmployedStatusConfirmed: false,
    autoFilledByInn: false,
    financialSummary: null,
    payoutRequisites: null,
    updatedAt: null,
  },
  financialDiscrepancyAlert: {
    hasDiscrepancy: false,
    claimedPortfolioCostRub: 0,
    reportedRevenueRub: null,
    ratio: null,
    explanationHint: '',
  },
  cases: [],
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
  createdAt: '',
  updatedAt: '',
};
const reputationCase: ContractorPortfolioCase = {
  id: 'case-reputation',
  contractorId: profile.id,
  title: 'Интеграция CRM',
  projectKind: 'commercial',
  nonCommercialSubtype: null,
  origin: 'external',
  clientName: null,
  clientIndustry: 'Торговля',
  businessFunction: 'Продажи',
  businessProblem: 'Заявки терялись',
  solutionType: 'CRM',
  approach: 'system_integration',
  usedAi: false,
  solutionDescription: 'Настроили интеграцию CRM',
  coreFunctionality: null,
  servicesProvided: ['Разработка'],
  technologies: ['React'],
  contractorRole: 'Инженер',
  contractorContribution: 'Настроил интеграцию',
  periodLabel: '2025',
  durationLabel: null,
  resultDescription: 'Заявки перестали теряться',
  costRub: null,
  executionLegalEntityName: null,
  executionLegalEntityInn: null,
  executionLegalEntityRelationNote: null,
  mediaLinks: [],
  isNda: false,
  publicDisclosureScope: {
    hideClientName: false,
    hideProjectCost: false,
    hideArchitectureDetails: false,
    allowedResultSummary: null,
  },
  verificationStatus: 'verified',
  completionStatus: 'completed',
  verifiedFacts: ['Настроена интеграция'],
  managerReviewComment: null,
  verifiedAt: '2026-01-01T00:00:00.000Z',
  supportingDocuments: [],
  safeDealBadge: null,
  createdAt: '',
  updatedAt: '',
};
const reputationSnapshot = computeFlow06ReputationSnapshot({
  contractorId: profile.id,
  verificationStatusLabel: 'Профиль подтверждён',
  profileServices: profile.services,
  profileSolutionTypes: profile.solutionTypes,
  profileTechnologies: profile.technologies,
  cases: [
    {
      id: reputationCase.id,
      projectKind: 'commercial',
      verificationStatus: 'verified',
      completionStatus: 'completed',
      verifiedFacts: ['Настроена интеграция'],
      servicesProvided: ['Разработка'],
      solutionType: 'CRM',
      technologies: ['React'],
      businessFunction: 'Продажи',
      hasVerifiedSafeDealResult: false,
      safeDealId: null,
    },
  ],
  achievements: [],
  obligations: [],
  violations: [],
  implementationResults: [],
  isDemoSyntheticData: true,
});
const ownReputation: OwnReputationDetailResponse = {
  snapshot: reputationSnapshot,
  sources: [
    {
      indicatorKey: 'professional_experience',
      indicatorLabel: 'Профессиональный опыт и кейсы',
      formattedValue: '1 из 1',
      sourceFlow: 'FLOW_01',
      sourceEntities: [
        {
          entityType: 'case',
          entityId: reputationCase.id,
          title: reputationCase.title,
          statusLabel: 'Подтверждённый опыт',
        },
      ],
    },
  ],
  confirmedFacts: [
    {
      caseId: reputationCase.id,
      caseTitle: reputationCase.title,
      verificationStatus: 'Подтверждённый опыт',
      completionStatus: 'completed',
      facts: ['Настроена интеграция'],
    },
  ],
  missingOrUncertainItems: ['Статус доступности не указан'],
  activeRestrictions: [
    {
      id: 'violation-1',
      dealId: 'deal-1',
      obligationUnitId: null,
      severity: 'blocking_restriction',
      publicSummary: 'Нарушение SLA',
      internalDetails: null,
      blocksNewRecommendations: true,
      blocksNewInvitations: true,
      publiclyDisclosable: true,
      decidedAt: '2026-02-01T00:00:00.000Z',
      revokedAt: null,
      version: 1,
    },
  ],
  appealAndCorrectionPaths: [
    {
      scope: 'professional_experience',
      label: 'Оспорить или уточнить профессиональный опыт',
      targetSection: 'Портфолио и кейсы',
      ruleNote: 'Изменения рассматривает менеджер верификации.',
    },
  ],
};
const spec = {
  title: 'Внедрение CRM',
  version: 2,
  executiveSummary: 'Пилот',
  sections: [{ id: 'scope', title: 'Объём', content: 'Перенести 100 карточек' }],
};
const order = {
  id: 'order',
  title: 'Нужна интеграция',
  status: 'open',
  industry: 'Торговля',
  requiredServices: ['Разработка'],
  technologies: ['React'],
  approvedTzSnapshot: spec,
  customerNote: 'Только по будням',
  publicCompanyLabel: 'Сеть магазинов',
  budgetLabel: '100 000 ₽',
  desiredTimelineLabel: 'Месяц',
};
const board = 'GET /matching/marketplace/orders';
const me = 'GET /contractor/me';
const deals = 'GET /deals';
const bids = 'GET /matching/executor/bids';
const threads = 'GET /matching/threads';

const chatThread = {
  id: 't1',
  sessionId: user.id,
  orderId: 'order',
  proposalId: null,
  bidId: 'bid',
  dealId: null,
  projectTitle: 'Разработка витрины',
  customerUserId: user.id,
  customerDisplayLabel: 'Сеть магазинов',
  contractorId: profile.id,
  contractorName: profile.displayName,
  contextKind: 'marketplace_bid',
  messages: [
    {
      id: 'm1',
      threadId: 't1',
      senderUserId: user.id,
      senderRole: 'customer',
      senderName: 'Анна',
      body: 'Добрый день',
      isSystem: false,
      attachmentNames: [],
      createdAt: '2026-02-01',
    },
  ],
  updatedAt: '2026-02-01',
};

function makeNegotiation(overrides: Record<string, unknown> = {}) {
  return {
    threadId: 't1',
    sessionId: user.id,
    contractorId: profile.id,
    acceptedProposalVersionId: null,
    acceptedProposalVersion: null,
    tzVersion: 2,
    allowedDealFormat: 'any',
    safeDealSuggestedByRole: null,
    selectedFormat: null,
    customerConfirmedFormat: false,
    contractorConfirmedFormat: false,
    lifecycleStatus: 'negotiating',
    linkedDealId: null,
    externalWorkStartedAt: null,
    externalWorkCompletedAt: null,
    cancellationReason: null,
    updatedAt: '2026-02-01',
    ...overrides,
  };
}

function makeProposal(overrides: Record<string, unknown> = {}) {
  return {
    id: 'proposal-1',
    proposalGroupId: 'group-1',
    version: 1,
    sessionId: user.id,
    threadId: 't1',
    contractorId: profile.id,
    contractorName: profile.displayName,
    customerUserId: user.id,
    tzVersion: 2,
    isTzOutdated: false,
    costRub: 50000,
    timelineDays: 14,
    deliverableSummary: 'Готовое решение',
    startConditions: ['after_terms_agreed'],
    customStartCondition: null,
    proposedApproach: null,
    additionalExpensesState: 'none',
    oneTimeExpenses: [],
    recurringExpenses: [],
    scopeLimitations: null,
    customerObligations: null,
    attachmentNames: [],
    commissionPreview: calculateSafeDealCommissionPreview(50000),
    status: 'sent',
    customerFeedback: null,
    rejectionOrWithdrawReason: null,
    createdAt: '2026-02-01',
    updatedAt: '2026-02-01',
    ...overrides,
  };
}

function makeThreadState(overrides: Record<string, unknown> = {}) {
  return {
    threadId: 't1',
    sessionId: user.id,
    projectTitle: 'Разработка витрины',
    contractorId: profile.id,
    contractorName: profile.displayName,
    customerDisplayLabel: 'Сеть магазинов',
    currentTzVersion: 2,
    hasFullTzAccess: true,
    allowedDealFormat: 'any',
    activeProposal: null,
    proposalVersions: [],
    formatNegotiation: makeNegotiation(),
    nextAction: {
      awaitedParty: 'executor',
      summary: 'Ожидает коммерческого предложения исполнителя',
      whatToConfirm: null,
      changedConditionsNote: null,
      blockedReason: null,
      requiresCustomerAttention: false,
      requiresExecutorAttention: true,
    },
    statusHistory: [],
    ...overrides,
  };
}

function setup(routes: Record<string, unknown> = {}, account: ExecutorUser = user) {
  const calls: { path: string; body: unknown; auth: string | null; query: string }[] = [];
  const responses: Record<string, unknown> = {
    [me]: profile,
    [board]: { orders: [], canSubmitBid: true, bidBlockedReason: null },
    ...routes,
  };
  const logout = vi.fn();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const path = `${init?.method ?? 'GET'} ${url.pathname.replace('/api/v1', '').replace(/\/$/, '')}`;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({
      path,
      body,
      auth: new Headers(init?.headers).get('authorization'),
      query: url.search,
    });
    const handler = responses[path];
    if (handler === undefined)
      return Response.json({ error: { message: `Нет обработчика ${path}` } }, { status: 404 });
    const result = typeof handler === 'function' ? handler(body) : handler;
    return result instanceof Response ? result : Response.json(result);
  });
  render(
    <QueryClientProvider client={createQueryClient(false)}>
      <ContractorWorkspace token="test-token" user={account} onLogout={logout} />
    </QueryClientProvider>,
  );
  return {
    calls,
    logout,
    received: async (path: string) => {
      await waitFor(() => expect(calls.some((call) => call.path === path)).toBe(true));
      expect(calls.every((call) => call.auth === 'Bearer test-token')).toBe(true);
      return calls.find((call) => call.path === path)?.body;
    },
  };
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Кабинет исполнителя', () => {
  it('открывает биржу, даёт читать ТЗ до верификации и показывает ровно пять разделов', async () => {
    const { calls, logout } = setup({
      [board]: {
        orders: [order],
        canSubmitBid: false,
        bidBlockedReason: 'Сначала подтвердите профиль',
      },
    });
    expect(await screen.findByText(order.title)).toBeInTheDocument();
    expect(screen.getByText(profile.displayName)).toBeInTheDocument();
    const nav = within(screen.getByRole('navigation', { name: 'Разделы кабинета' }));
    expect(nav.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Заказы',
      'Мои проекты',
      'Сообщения',
      'Профиль и портфолио',
      'Настройки',
    ]);
    expect(nav.getByText('Заказы')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Сначала подтвердите профиль')).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Утверждённое ТЗ/));
    expect(screen.getByText('Перенести 100 карточек')).toBeVisible();
    expect(screen.getByText(order.customerNote, { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Отправить отклик')).toBeDisabled();
    fill('Бюджет до, ₽', '125000');
    click('Применить фильтры');
    await waitFor(() => expect(calls.some((c) => c.query === '?maxBudgetRub=125000')).toBe(true));
    fireEvent.click(await screen.findByText('Перейти к верификации в Настройках'));
    expect(screen.getByText('Отправить профиль на верификацию')).toBeInTheDocument();
    click('Выйти');
    expect(logout).toHaveBeenCalledOnce();
  });
  it('отправляет вопросы без цены и срока и принимает приглашение к обсуждению', async () => {
    const bid = 'POST /matching/marketplace/orders/order/bids';
    const respond = 'POST /matching/executor/proposals/invite/respond';
    const { received } = setup({
      [me]: { ...profile, verificationStatus: 'approved' },
      [board]: { orders: [order], canSubmitBid: true },
      [bid]: {},
      [respond]: {},
      'GET /matching/executor/proposals': {
        proposals: [
          {
            proposal: {
              id: 'invite',
              status: 'sent',
              approvedTzSnapshot: spec,
              coverLetter: 'Мы приглашаем вас',
            },
          },
        ],
      },
    });
    await screen.findByText(order.title);
    fill('Формат отклика', 'clarify_before_estimate');
    expect(screen.queryByLabelText('Стоимость, ₽')).toBeNull();
    fill('Вопросы заказчику', 'Какая CRM используется?');
    click('Отправить отклик');
    expect(await received(bid)).toEqual({
      mode: 'clarify_before_estimate',
      clarificationQuestions: 'Какая CRM используется?',
      attachedCaseIds: [],
      coverLetter: null,
    });
    click('Предложения сотрудничества');
    await screen.findByText('Мы приглашаем вас');
    click('Начать обсуждение');
    expect(await received(respond)).toEqual({ action: 'discuss' });
  });
  it('добавляет оценку к отклику после уточнения и отзывает его', async () => {
    const update = 'PATCH /matching/bids/b1/estimate';
    const withdraw = 'POST /matching/bids/b1/withdraw';
    const { received } = setup({
      [bids]: {
        bids: [{ id: 'b1', orderTitle: 'Задача', status: 'in_discussion', proposedCostRub: null }],
      },
      [update]: {},
      [withdraw]: {},
    });
    click('Мои отклики');
    await screen.findByText('Задача');
    fill('Стоимость, ₽', '9000');
    fill('Срок в днях', '4');
    fill('Тип стоимости', 'fixed');
    click('Сохранить оценку');
    expect(await received(update)).toMatchObject({
      proposedCostRub: 9000,
      proposedTimelineDays: 4,
      proposedTimelineLabel: '4 дн.',
      costType: 'fixed',
    });
    await screen.findByText('Сохранено');
    click('Отозвать отклик');
    await received(withdraw);
  });
  it('сохраняет NDA, прикладывает договор и акт и показывает только публичные сведения в предпросмотре', async () => {
    const save = 'POST /contractor/me/cases';
    const upload = 'POST /contractor/me/cases/c1/documents';
    const documents: unknown[] = [];
    let saved: UpsertPortfolioCaseRequest | undefined;
    const { received } = setup({
      [me]: () => ({
        ...profile,
        cases: saved
          ? [
              {
                ...saved,
                id: 'c1',
                origin: 'external',
                verificationStatus: 'draft',
                supportingDocuments: documents,
              },
            ]
          : [],
      }),
      [save]: (data: UpsertPortfolioCaseRequest) => {
        saved = data;
        return data;
      },
      [upload]: (data: UploadCaseSupportingDocumentRequest) => {
        const doc = {
          id: String(documents.length),
          kind: data.kind,
          fileName: data.fileName,
          sha256: '123abc',
          duplicateOfDocumentIds: documents.length ? ['duplicate'] : [],
        };
        documents.push(doc);
        return doc;
      },
      'GET /contractor/me/public-preview': {
        name: 'Профиль для заказчика',
        services: [],
        industries: [],
        systemsStack: [],
        cases: [
          {
            id: 'c1',
            title: 'CRM · Торговля (NDA)',
            verifiedResultKpi: 'Результат защищён NDA',
            systemsInvolved: [],
          },
        ],
      },
    });
    click('Профиль и портфолио');
    await screen.findByText('Коммерческие кейсы');
    click('Добавить кейс');
    fill('Название кейса', 'Секретный проект');
    fill('Название заказчика', 'Секретный заказчик');
    fill('Отрасль заказчика', 'Торговля');
    fill('Бизнес-проблема', 'Дублирование заявок');
    fill('Тип решения', 'CRM');
    fill('Статус завершённости проекта', 'in_progress_confirmed_participation');
    fill('Описание решения', 'Новая CRM');
    fill('Оказанные услуги (через запятую)', 'Внедрение, Поддержка');
    fill('Технологии (через запятую)', 'React');
    fill('Ваша роль', 'Инженер');
    fill('Ваш вклад', 'Перенос данных');
    fill('Период проекта', '2025');
    fill('Результат проекта', 'Секретные сведения');
    fireEvent.click(screen.getByLabelText('Кейс под NDA'));
    click('Сохранить кейс');
    expect(await received(save)).toMatchObject({
      projectKind: 'commercial',
      isNda: true,
      completionStatus: 'in_progress_confirmed_participation',
      publicDisclosureScope: {
        hideClientName: true,
        hideProjectCost: true,
        hideArchitectureDetails: true,
      },
      servicesProvided: ['Внедрение', 'Поддержка'],
    });
    fireEvent.click(await screen.findByText(/Конфиденциальные документы/));
    for (const [kind, name] of [
      ['contract_proof', 'contract.pdf'],
      ['execution_or_payment_proof', 'act.pdf'],
    ] as const) {
      fill('Вид документа', kind);
      const file = new File(['test'], name, { type: 'application/pdf' });
      fireEvent.change(screen.getByLabelText(/Файл документа/), { target: { files: [file] } });
      click('Прикрепить документ');
      await screen.findByText((text) => text.endsWith(`· ${name}`));
    }
    expect(await received(upload)).toMatchObject({
      kind: 'contract_proof',
      fileName: 'contract.pdf',
      mimeType: 'application/pdf',
      contentBase64OrText: 'dGVzdA==',
    });
    expect(documents[1]).toMatchObject({ kind: 'execution_or_payment_proof' });
    expect(screen.getByRole('alert')).toHaveTextContent('Возможный дубликат');
    click('Предпросмотр публичного профиля глазами заказчика');
    expect(await screen.findByText('CRM · Торговля (NDA)')).toBeInTheDocument();
    expect(screen.queryByText(/Секретн|contract.pdf|act.pdf/)).toBeNull();
  });
  it('заполняет данные по ИНН, сохраняет их и отправляет приватное пояснение менеджеру', async () => {
    const lookup = 'POST /contractor/me/legal/inn-lookup';
    const legal = 'PUT /contractor/me/legal';
    const submit = 'POST /contractor/me/verification/submit';
    const { received } = setup({
      [lookup]: {
        valid: true,
        normalizedInn: '7707083893',
        detectedLegalStatus: 'legal_entity',
        legalName: 'ООО «Маяк»',
        ogrnOrOgrnip: '1234567890123',
      },
      [legal]: profile,
      [submit]: profile,
    });
    click('Настройки');
    await screen.findByLabelText('ИНН');
    fill('ИНН', '7707083893');
    click('Автозаполнить по ИНН');
    expect(await received(lookup)).toMatchObject({ inn: '7707083893' });
    await screen.findByDisplayValue('ООО «Маяк»');
    expect(screen.getByLabelText('Юридический статус')).toHaveValue('legal_entity');
    click('Сохранить юридический профиль');
    expect(await received(legal)).toMatchObject({
      inn: '7707083893',
      legalName: 'ООО «Маяк»',
      ogrnOrOgrnip: '1234567890123',
      legalStatus: 'legal_entity',
    });
    fill(
      'Укажите дополнительную информацию, которую необходимо учитывать при проверке вашего профиля',
      'Работы через другое ООО',
    );
    click('Отправить профиль на верификацию');
    expect(await received(submit)).toEqual({ additionalInfoForManager: 'Работы через другое ООО' });
  });
  it('сдаёт работы и отправляет замеры с доказательством после запуска безопасной сделки', async () => {
    const deliver = 'POST /deals/d1/deliver';
    const submit = 'POST /deals/d1/metrics/submit';
    let delivered = false;
    const { received } = setup({
      [deals]: () => ({
        deals: [
          {
            id: 'd1',
            format: 'safe_deal',
            projectTitle: 'Умный склад',
            safeDealStatus: delivered ? 'awaiting_efficiency_evaluation' : 'in_progress',
            agreedTzSnapshot: spec,
            offerVersions: [],
            deadlineHistory: [],
            metrics: [
              {
                id: 'speed',
                name: 'Срок отгрузки',
                unit: 'ч',
                baselineValue: 8,
                targetValue: 4,
                evidence: [],
                validationStatus: 'declared',
              },
            ],
          },
        ],
      }),
      [deliver]: () => {
        delivered = true;
        return {};
      },
      [submit]: {},
    });
    click('Мои проекты');
    await screen.findByText('Умный склад');
    expect(screen.queryByLabelText('Значение после запуска')).toBeNull();
    fill('Описание результата работ', 'Модуль внедрён');
    click('Передать результат заказчику');
    expect(await received(deliver)).toEqual({ deliverySummaryNote: 'Модуль внедрён' });
    await screen.findByLabelText('Значение после запуска');
    fill('Значение после запуска', '3.5');
    fill('Период замера', 'Ноябрь');
    fill('Вид доказательства', 'system_logs');
    fill('Название доказательства', 'Логи склада');
    fill('Ссылка или описание доказательства', 'Журнал отгрузки');
    click('Отправить замеры эффективности');
    expect(await received(submit)).toMatchObject({
      measurements: [
        {
          metricId: 'speed',
          measuredAfterValue: 3.5,
          measuredAfterPeriodLabel: 'Ноябрь',
          evidenceKind: 'system_logs',
          evidenceTitle: 'Логи склада',
          evidenceSummary: 'Журнал отгрузки',
        },
      ],
    });
  });
  it.each(['external', 'safe_deal'])(
    'отправляет сообщение и оформляет сделку %s в контексте переписки',
    async (format) => {
      const message = 'POST /matching/threads/t1/messages';
      const create = 'POST /deals';
      const thread = {
        id: 't1',
        contractorId: profile.id,
        sessionId: user.id,
        contextKind: 'marketplace_bid',
        orderId: 'order',
        bidId: 'bid',
        proposalId: null,
        projectTitle: 'Разработка витрины',
        messages: [{ id: 'm1', body: 'Добрый день', senderName: 'Анна', createdAt: '2026-02-01' }],
      };
      const { received } = setup({
        [deals]: { deals: [] },
        [threads]: { threads: [thread] },
        [message]: {},
        [create]: {},
      });
      click('Сообщения');
      await screen.findByText('Добрый день');
      fill('Сообщение', 'Готов начать');
      click('Отправить сообщение');
      expect(await received(message)).toEqual({ body: 'Готов начать' });
      fireEvent.click(await screen.findByText('Оформить сотрудничество'));
      fill('Формат сделки', format);
      fill('Согласованная стоимость, ₽', '10000');
      fill('Срок в днях', '7');
      fill('Ожидаемый результат', 'Новый каталог');
      click('Создать сделку');
      expect(await received(create)).toEqual({
        format,
        threadId: thread.id,
        sessionId: user.id,
        contractorId: profile.id,
        sourceOrderId: 'order',
        sourceBidId: 'bid',
        sourceProposalId: null,
        agreedCostRub: 10000,
        agreedTimelineDays: 7,
        expectedResultSummary: 'Новый каталог',
      });
    },
  );

  it('отправляет предварительную оценку с кейсом и встречные условия по приглашению', async () => {
    const submit = 'POST /matching/marketplace/orders/order/bids';
    const respond = 'POST /matching/executor/proposals/invite/respond';
    const { received } = setup({
      [me]: {
        ...profile,
        verificationStatus: 'approved',
        cases: [{ id: 'c1', title: 'Похожий проект' }],
      },
      [board]: { orders: [order], canSubmitBid: true },
      [submit]: {},
      [respond]: {},
      'GET /matching/executor/proposals': {
        proposals: [
          {
            proposal: {
              id: 'invite',
              status: 'sent',
              approvedTzSnapshot: spec,
              coverLetter: 'Давайте обсудим',
            },
          },
        ],
      },
    });
    await screen.findByText(order.title);
    fill('Стоимость, ₽', '20000');
    fill('Срок выполнения', 'Одна неделя');
    fill('Сопроводительное письмо', 'Есть опыт');
    fireEvent.click(screen.getByText('Прикрепить релевантные кейсы (до 5)'));
    fireEvent.click(screen.getByLabelText('Похожий проект'));
    click('Отправить отклик');
    expect(await received(submit)).toMatchObject({
      mode: 'estimate',
      proposedCostRub: 20000,
      costType: 'preliminary',
      proposedTimelineLabel: 'Одна неделя',
      attachedCaseIds: ['c1'],
      coverLetter: 'Есть опыт',
    });
    click('Предложения сотрудничества');
    await screen.findByText('Давайте обсудим');
    fill('Ваша стоимость, ₽', '15000');
    fill('Ваш срок', 'Две недели');
    click('Предложить условия');
    expect(await received(respond)).toEqual({
      action: 'counter_offer',
      proposedCostRub: 15000,
      proposedTimelineLabel: 'Две недели',
    });
  });
  it('не раскрывает служебный email при входе по телефону и сохраняет настройки приватности', async () => {
    const patch = 'PATCH /contractor/me/settings';
    const { received } = setup(
      { [patch]: profile },
      {
        ...user,
        isDemo: false,
        phone: '+79991112233',
        email: 'phone-79991112233-abc@executor.local',
      },
    );
    click('Настройки');
    expect(await screen.findByLabelText('Электронная почта')).toHaveValue('');
    fireEvent.click(screen.getByLabelText('Скрывать точный размер команды'));
    click('Сохранить настройки');
    expect(await received(patch)).toEqual({
      ...profile.settings,
      hideExactTeamSizePublicly: true,
      fullName: user.fullName,
    });
  });

  it('показывает демо-квоту, маркер безопасной сделки, краткий бриф и отправляет отклик диапазоном', async () => {
    const submit = 'POST /matching/marketplace/orders/order/bids';
    const { received } = setup({
      [me]: { ...profile, verificationStatus: 'approved' },
      [board]: {
        orders: [
          {
            ...order,
            allowedDealFormat: 'safe_deal_only',
            hasFullTzAccess: false,
            shortBrief: {
              industry: 'Торговля',
              anonymizedBusinessContext: 'Розничная сеть в регионе',
              problemSummary: 'Заявки теряются',
              solutionType: 'CRM',
              keyRequirements: ['Интеграция с сайтом'],
              budgetSummary: '100 000 ₽',
              timelineSummary: 'Месяц',
              technologies: ['React'],
            },
          },
        ],
        canSubmitBid: true,
        bidBlockedReason: null,
        demoResponseQuota: {
          totalSlots: 5,
          usedSlots: 2,
          remainingSlots: 3,
          tariffLabel: 'Демо-пакет откликов',
        },
      },
      [submit]: {},
    });
    await screen.findByText(order.title);
    expect(screen.getByText('Доступно откликов: 3 из 5')).toBeInTheDocument();
    expect(screen.getByText('Демо-пакет откликов')).toBeInTheDocument();
    expect(
      screen.getByText('Ответы на персональные приглашения не расходуют пакет откликов'),
    ).toBeInTheDocument();
    const card = screen.getByRole('article');
    expect(within(card).getByText('Только безопасная сделка')).toBeInTheDocument();
    expect(
      within(card).getByText('Краткий бриф (полное ТЗ открывается по разрешению заказчика)'),
    ).toBeInTheDocument();
    expect(within(card).getByText('Заявки теряются')).toBeInTheDocument();
    fill('Вариант стоимости (FLOW 02)', 'range');
    fill('Стоимость от, ₽', '80000');
    fill('Стоимость до, ₽', '120000');
    fill('Срок в днях', '21');
    click('Отправить отклик');
    expect(await received(submit)).toMatchObject({
      mode: 'estimate',
      priceOption: 'range',
      proposedCostMinRub: 80000,
      proposedCostMaxRub: 120000,
      proposedTimelineDays: 21,
    });
  });

  it('формирует структурированное КП с расчётом комиссии и отзывает его', async () => {
    const create = 'POST /collaboration/threads/t1/proposals';
    const withdraw = 'POST /collaboration/proposals/proposal-1/withdraw';
    let created = false;
    const { received } = setup({
      [deals]: { deals: [] },
      [threads]: { threads: [chatThread] },
      'GET /collaboration/threads/t1': () =>
        created
          ? makeThreadState({
              activeProposal: makeProposal(),
              proposalVersions: [makeProposal()],
            })
          : makeThreadState(),
      [create]: () => {
        created = true;
        return makeProposal();
      },
      [withdraw]: () => makeProposal({ status: 'withdrawn' }),
    });
    click('Сообщения');
    await screen.findByText('Добрый день');
    fireEvent.click(
      screen.getByText('Коммерческое предложение (КП) и формат сотрудничества (FLOW 02)'),
    );
    await screen.findByText('Сформировать КП');
    fill('Стоимость работ, ₽', '50000');
    await screen.findByText(/Итоговая сумма к получению исполнителем/);
    fill('Срок реализации, календарных дней', '14');
    fill('Результат работ', 'Готовая витрина');
    fireEvent.click(screen.getByLabelText('После согласования условий'));
    fireEvent.click(screen.getByText('Дополнительные условия КП'));
    fill('Состояние дополнительных расходов', 'specified');
    fill('Название разового расхода', 'Хостинг');
    fill('Сумма или диапазон разового расхода', '5 000 ₽');
    fill('Название регулярного расхода', 'Подписка');
    fill('Сумма или диапазон регулярного расхода', '1 000 ₽');
    fill('Периодичность регулярного расхода', 'ежемесячно');
    click('Сформировать КП');
    expect(await received(create)).toMatchObject({
      costRub: 50000,
      timelineDays: 14,
      deliverableSummary: 'Готовая витрина',
      startConditions: ['after_terms_agreed'],
      additionalExpensesState: 'specified',
      oneTimeExpenses: [{ title: 'Хостинг', amountLabel: '5 000 ₽' }],
      recurringExpenses: [{ title: 'Подписка', amountLabel: '1 000 ₽', periodicity: 'ежемесячно' }],
    });
    fireEvent.click(await screen.findByText('Отозвать КП'));
    expect(await received(withdraw)).toEqual({});
  });

  it('продаёт безопасную сделку исполнителю и подтверждает формат', async () => {
    const confirm = 'POST /collaboration/threads/t1/confirm-format';
    const accepted = makeProposal({ status: 'accepted' });
    const { received } = setup({
      [deals]: { deals: [] },
      [threads]: { threads: [chatThread] },
      'GET /collaboration/threads/t1': makeThreadState({
        allowedDealFormat: 'safe_deal_only',
        activeProposal: accepted,
        proposalVersions: [accepted],
        formatNegotiation: makeNegotiation({
          selectedFormat: 'safe_deal',
          customerConfirmedFormat: true,
          lifecycleStatus: 'awaiting_format_confirmation',
          acceptedProposalVersionId: accepted.id,
          acceptedProposalVersion: accepted.version,
        }),
      }),
      [confirm]: {},
    });
    click('Сообщения');
    await screen.findByText('Добрый день');
    fireEvent.click(
      screen.getByText('Коммерческое предложение (КП) и формат сотрудничества (FLOW 02)'),
    );
    expect(
      await screen.findByText('Защитите оплату и превратите проект в подтверждённый кейс'),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Итоговая сумма к получению исполнителем/).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByRole('button', { name: 'Предложить внешний формат' })).toBeDisabled();
    click('Подтвердить безопасную сделку');
    expect(await received(confirm)).toEqual({ action: 'confirm' });
  });

  it('показывает карточку внешней сделки и отмечает старт и завершение в чате', async () => {
    const confirm = 'POST /collaboration/threads/t1/confirm-format';
    const milestone = 'POST /collaboration/threads/t1/external-milestone';
    const accepted = makeProposal({ status: 'accepted' });
    let stage: 'awaiting' | 'agreed' | 'in_progress' = 'awaiting';
    const state = () =>
      makeThreadState({
        activeProposal: accepted,
        proposalVersions: [accepted],
        formatNegotiation: makeNegotiation({
          selectedFormat: 'external',
          customerConfirmedFormat: true,
          contractorConfirmedFormat: stage !== 'awaiting',
          lifecycleStatus:
            stage === 'awaiting'
              ? 'awaiting_format_confirmation'
              : stage === 'agreed'
                ? 'external_collaboration_agreed'
                : 'in_progress',
          linkedDealId: 'deal-1',
          externalWorkStartedAt: stage === 'in_progress' ? '2026-02-02' : null,
          acceptedProposalVersionId: accepted.id,
          acceptedProposalVersion: accepted.version,
        }),
      });
    const { calls, received } = setup({
      [deals]: { deals: [] },
      [threads]: { threads: [chatThread] },
      'GET /collaboration/threads/t1': state,
      [confirm]: () => {
        stage = 'agreed';
        return state();
      },
      [milestone]: () => {
        stage = 'in_progress';
        return state();
      },
    });
    click('Сообщения');
    await screen.findByText('Добрый день');
    fireEvent.click(
      screen.getByText('Коммерческое предложение (КП) и формат сотрудничества (FLOW 02)'),
    );
    expect(
      await screen.findByText(/Внешнее сотрудничество \(без транзакционной репутации\)/),
    ).toBeInTheDocument();
    click('Подтвердить внешнее сотрудничество');
    expect(await received(confirm)).toEqual({ action: 'confirm' });
    fireEvent.click(await screen.findByText('Отметить начало работ'));
    await waitFor(() => expect(calls.some((call) => call.path === milestone)).toBe(true));
    click('Отметить завершение сотрудничества');
    await waitFor(() => expect(calls.filter((call) => call.path === milestone)).toHaveLength(2));
    expect(calls.filter((call) => call.path === milestone).at(-1)?.body).toEqual({
      milestone: 'work_completed',
    });
  });

  it('сохраняет статус доступности, дату старта и бизнес-процессы исполнителя', async () => {
    const availability = 'PATCH /contractor/me/availability';
    const basic = 'PUT /contractor/me/basic';
    const { received } = setup({
      [me]: {
        ...profile,
        businessProcesses: [],
        availability: { status: 'unspecified', availableFromDate: null, updatedAt: null },
      },
      [availability]: profile,
      [basic]: profile,
    });
    click('Профиль и портфолио');
    await screen.findByText('Доступность исполнителя');
    fill('Статус доступности', 'available_from_date');
    fill('Доступен с даты', '2027-01-15');
    click('Сохранить статус доступности');
    expect(await received(availability)).toEqual({
      status: 'available_from_date',
      availableFromDate: '2027-01-15',
    });

    fireEvent.click(screen.getByText(/Бизнес-процессы/));
    fireEvent.click(screen.getByLabelText('Продажи и воронка лидов'));
    click('Сохранить профиль');
    expect(await received(basic)).toMatchObject({
      businessProcesses: ['Продажи и воронка лидов'],
    });
  });

  it('показывает экран 06.05 с X из Y, источниками, ограничениями и без числовых рейтингов', async () => {
    setup({
      [me]: {
        ...profile,
        cases: [reputationCase],
        reputationSnapshot,
        isDemoSyntheticData: true,
        availability: { status: 'unspecified', availableFromDate: null, updatedAt: null },
      },
      'GET /contractor/me/reputation': ownReputation,
    });
    click('Профиль и портфолио');
    await screen.findByText('Доступность исполнителя');
    expect(
      screen.getByText('История безопасных сделок на платформе пока отсутствует'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\/5/)).toBeNull();
    expect(screen.queryByText(/\/100/)).toBeNull();

    click('Показать детализацию репутации и источников (Экран 06.05)');
    const detail = await screen.findByRole('region', {
      name: 'Детализация репутации и источников (Экран 06.05)',
    });
    expect(await within(detail).findByText('Профессиональный опыт и кейсы')).toBeInTheDocument();
    expect(within(detail).getByText(/1 из 1/)).toBeInTheDocument();
    expect(within(detail).getByText('Настроена интеграция')).toBeInTheDocument();
    expect(within(detail).getByText(/Нарушение SLA/)).toBeInTheDocument();
    expect(
      within(detail).getByText(/Оспорить или уточнить профессиональный опыт/),
    ).toBeInTheDocument();
    expect(within(detail).getByText(/Дата пересчёта репутации/)).toBeInTheDocument();
    const levels = screen.getByText(/Уровни подтверждения компетенций/);
    expect(levels).toHaveTextContent('Заявлено в профиле');
    expect(levels).toHaveTextContent('Подтверждено проверенным кейсом');
    expect(levels).toHaveTextContent('Подкреплено проверенным результатом внедрения');
    expect(within(detail).getByRole('link', { name: 'Интеграция CRM' })).toHaveAttribute(
      'href',
      '#portfolio-case-case-reputation',
    );
    expect(screen.getByText(/Демонстрационные синтетические данные/)).toBeInTheDocument();
    expect(within(detail).queryByText(/\/5/)).toBeNull();
    expect(within(detail).queryByText(/\/100/)).toBeNull();
  });

  it('отдельно отображает повторные сделки (FLOW 08), антифрод-пометку репутации, организацию и блокировку самоторговли', async () => {
    const orgId = '66666666-6666-4666-8666-666666666666';
    const snapshotWithRepeats = {
      ...reputationSnapshot,
      transactional: {
        ...reputationSnapshot.transactional,
        hasPlatformSafeDealHistory: true,
        completedSafeDealsCount: 3,
        repeatSafeDealsCount: 2,
        antiFraudExcludedRepeatPositiveCount: 1,
      },
    };
    const primaryDeal = {
      id: 'deal-primary-1',
      format: 'safe_deal',
      projectTitle: 'Первичный пилот CRM',
      customerDisplayLabel: 'ООО «Альфа»',
      safeDealStatus: 'completed',
      agreedCostRub: 300000,
      agreedTimelineDays: 21,
      expectedResultSummary: 'Запуск базовой CRM',
      agreedTzSnapshot: spec,
      offerVersions: [],
      deadlineHistory: [],
      metrics: [],
      isRepeatCollaboration: false,
    };
    const repeatDeal = {
      id: 'deal-repeat-2',
      format: 'safe_deal',
      projectTitle: 'Расширение CRM модулем аналитики',
      customerDisplayLabel: 'ООО «Альфа»',
      safeDealStatus: 'in_progress',
      agreedCostRub: 450000,
      agreedTimelineDays: 30,
      expectedResultSummary: 'Аналитика воронки',
      agreedTzSnapshot: spec,
      offerVersions: [],
      deadlineHistory: [],
      metrics: [],
      isRepeatCollaboration: true,
      repeatCollaborationIndex: 3,
      sourceProjectId: '77777777-7777-4777-8777-777777777777',
    };

    setup({
      [me]: {
        ...profile,
        organizationId: orgId,
        reputationSnapshot: snapshotWithRepeats,
      },
      [board]: { orders: [order], canSubmitBid: true, bidBlockedReason: null },
      'POST /matching/marketplace/orders/order/bids': () =>
        Response.json(
          {
            error: {
              code: 'SELF_DEALING_FORBIDDEN',
              message:
                'Нельзя отправлять приглашения, откликаться или заключать сделки с собственным аккаунтом',
            },
          },
          { status: 409 },
        ),
      [deals]: { deals: [primaryDeal, repeatDeal] },
      'GET /deals/cooperation-history': {
        primaryDeals: [primaryDeal],
        repeatDeals: [repeatDeal],
        familiarContractors: [],
      },
      'GET /organizations/me': {
        activeOrganizationId: orgId,
        items: [
          {
            organization: {
              id: orgId,
              displayName: 'Студия «Иван и команда»',
              legalName: 'ООО «Иван и команда»',
              inn: '7707083893',
              createdByUserId: user.id,
              customerProfileId: null,
              contractorProfileId: profile.id,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
            membership: {
              id: '88888888-8888-4888-8888-888888888888',
              organizationId: orgId,
              userId: user.id,
              fullName: user.fullName,
              phone: null,
              role: 'owner',
              status: 'active',
              position: 'Руководитель',
              joinedAt: '2026-01-01T00:00:00.000Z',
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          },
        ],
      },
    });

    // 1. Self-dealing 409 error shown clearly on bid submission
    await screen.findByText(order.title);
    fill('Стоимость, ₽', '100000');
    fill('Срок в днях', '14');
    click('Отправить отклик');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Нельзя отправлять приглашения, откликаться или заключать сделки с собственным аккаунтом',
    );
    expect(screen.queryByText(/Отклик отправлен/)).toBeNull();

    // 2. Separate primary & repeat deals sections in Projects
    click('Мои проекты');
    const primarySection = await screen.findByRole('region', { name: 'Основные сделки' });
    const repeatSection = screen.getByRole('region', {
      name: 'Повторные сделки (история повторного сотрудничества)',
    });
    expect(within(primarySection).getByText('Первичный пилот CRM')).toBeInTheDocument();
    expect(within(primarySection).queryByText('Расширение CRM модулем аналитики')).toBeNull();
    expect(within(repeatSection).getByText('Расширение CRM модулем аналитики')).toBeInTheDocument();
    expect(within(repeatSection).getByText('Повторное сотрудничество #3')).toBeInTheDocument();
    expect(
      within(repeatSection).getByText('Создано на основе предыдущего проекта'),
    ).toBeInTheDocument();

    // 3. Repeat safe deals & FLOW 06 anti-fraud note in Profile
    click('Профиль и портфолио');
    const repSection = await screen.findByRole('region', { name: 'Репутация' });
    expect(within(repSection).getByText(/Повторных безопасных сделок — 2/)).toBeInTheDocument();
    expect(
      within(repSection).getByText(/исключено из положительного зачёта: 1/),
    ).toBeInTheDocument();
    expect(
      within(repSection).getByText(/При расчёте репутации действуют правила антифрода FLOW 06/),
    ).toBeInTheDocument();

    // 4. Read-only contractor organization section in Settings
    click('Настройки');
    const orgSection = await screen.findByRole('region', {
      name: 'Организация профиля исполнителя',
    });
    expect(await within(orgSection).findByText('Студия «Иван и команда»')).toBeInTheDocument();
    expect(within(orgSection).getByText(/роль: Владелец/)).toBeInTheDocument();
    expect(
      within(orgSection).getByText(
        /Портфолио, верификация и репутация принадлежат профилю организации исполнителя/,
      ),
    ).toBeInTheDocument();
  });
});

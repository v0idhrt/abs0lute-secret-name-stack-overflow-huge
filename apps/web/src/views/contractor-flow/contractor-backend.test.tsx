import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { createQueryClient } from '@/core/query-client';
import { CONTRACTOR_REFRESH_TOKEN_KEY, CONTRACTOR_TOKEN_KEY } from '@/shared/auth/contractor-token';

const idbStore = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => idbStore.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
  setMany: vi.fn(async (entries: [string, unknown][]) => {
    for (const [key, value] of entries) idbStore.set(key, value);
  }),
  delMany: vi.fn(async (keys: string[]) => {
    for (const key of keys) idbStore.delete(key);
  }),
}));

const order = {
  id: 'order-demo-bi-sales-margin',
  sessionId: '00000000-0000-4000-8000-000000000112',
  businessProfileId: '00000000-0000-4000-8000-000000000301',
  businessRequestId: '00000000-0000-4000-8000-000000000302',
  createdByUserId: '00000000-0000-4000-8000-000000000001',
  title: 'BI-отчётность по продажам и марже',
  publicCompanyLabel: 'АО «ЛогистикПром»',
  companyWebsite: null,
  industry: 'Логистика и цепочки поставок',
  businessProblem: 'Собираем отчёты вручную в таблицах',
  proposedSolutionSummary: 'Витрина данных и дашборды',
  recommendedApproach: 'custom_development',
  isAiNeeded: false,
  solutionType: 'BI-система',
  requiredServices: ['Разработка программного обеспечения'],
  technologies: ['PostgreSQL', 'React'],
  approvedTzSnapshot: {
    title: 'BI-отчётность',
    version: 1,
    executiveSummary: 'Нужна единая витрина',
    sections: [],
    approvedVersion: 1,
    approvedAt: '2026-11-20T09:00:00.000Z',
  },
  customerNote: null,
  desiredTimeline: '1_2_months',
  desiredTimelineLabel: '1–2 месяца',
  budgetLabel: '650 000 ₽',
  definedBudgetRub: 650000,
  estimatedBudgetRange: { min: 450000, max: 900000 },
  disclosure: {
    hideCompanyName: false,
    hideWebsite: false,
    publicCompanyLabel: 'АО «ЛогистикПром»',
  },
  status: 'open',
  bidsCount: 0,
  publishedAt: '2026-11-20T09:00:00.000Z',
  updatedAt: '2026-11-20T09:00:00.000Z',
};

const profile = {
  id: 'contractor-demo-maria-kovaleva',
  ownerUserId: '00000000-0000-4000-8000-000000000002',
  displayName: 'Мария Ковалёва',
  headline: 'ML / LLM-инженер',
  organizationFormat: 'individual',
  shortDescription: 'Создаю поиск по регламентам',
  services: ['Разработка ИИ-решений'],
  solutionTypes: ['RAG-система'],
  technologies: ['Python'],
  industries: ['Логистика'],
  teamSize: null,
  city: 'Москва',
  workFormat: 'remote',
  website: null,
  githubUrl: null,
  minBudgetRub: null,
  verificationStatus: 'approved',
  additionalInfoForManager: null,
  verificationDecisionHistory: [],
  legalProfile: {
    legalStatus: 'self_employed',
    inn: null,
    legalName: null,
    ogrnOrOgrnip: null,
    entityStatus: null,
    registrationDate: null,
    regionName: null,
    representativeFullName: null,
    representativePosition: null,
    authorityConfirmed: false,
    selfEmployedStatusConfirmed: true,
    autoFilledByInn: false,
    financialSummary: null,
    payoutRequisites: null,
    updatedAt: null,
  },
  cases: [],
  achievements: [],
  settings: {
    emailNotifications: true,
    inviteNotifications: true,
    deadlineReminders: true,
    hideExactTeamSizePublicly: false,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const deal = {
  id: 'deal-demo-safe-erp-integration',
  sessionId: order.sessionId,
  businessProfileId: order.businessProfileId,
  customerUserId: order.createdByUserId,
  customerDisplayLabel: 'АО «ЛогистикПром»',
  contractorId: profile.id,
  contractorOwnerUserId: profile.ownerUserId,
  contractorName: profile.displayName,
  sourceOrderId: order.id,
  sourceProposalId: null,
  sourceBidId: null,
  threadId: 'thread-demo-1',
  projectTitle: 'Интеграция 1С и Битрикс24',
  recommendedApproach: 'system_integration',
  agreedTzSnapshot: order.approvedTzSnapshot,
  format: 'safe_deal',
  externalStatus: null,
  safeDealStatus: 'in_progress',
  agreedCostRub: 650000,
  agreedTimelineDays: 42,
  expectedResultSummary: 'Двусторонний обмен заказами',
  agreement: {
    format: 'safe_deal',
    startDate: '2026-12-01',
    stagePlan: 'Два этапа',
    responsibility: 'Стороны действуют по договору',
    acceptanceCriteria: 'Приёмка по критериям',
    payment: 'by_stage',
    changePolicy: 'Изменения письменно',
    cancellationPolicy: 'Отмена по согласованию',
    metrics: [],
  },
  customerConfirmedAgreement: true,
  contractorConfirmedAgreement: true,
  curatorUserId: null,
  curatorName: null,
  paymentReservedAt: '2026-12-01T00:00:00.000Z',
  workStartedAt: '2026-12-01T00:00:00.000Z',
  initialDeadlineAt: '2027-01-12T00:00:00.000Z',
  currentDeadlineAt: '2027-01-12T00:00:00.000Z',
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
  stages: [],
  termsChangeRequests: [],
  terminations: [],
  financialOperations: [],
  dealOutcome: null,
  closureSummary: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
};

const thread = {
  id: 'thread-demo-1',
  sessionId: order.sessionId,
  orderId: order.id,
  proposalId: null,
  bidId: null,
  dealId: deal.id,
  projectTitle: 'Интеграция 1С и Битрикс24',
  customerUserId: order.createdByUserId,
  customerDisplayLabel: 'АО «ЛогистикПром»',
  contractorId: profile.id,
  contractorName: profile.displayName,
  contextKind: 'deal',
  messages: [
    {
      id: 'message-1',
      threadId: 'thread-demo-1',
      senderUserId: order.createdByUserId,
      senderRole: 'customer',
      senderName: 'Алексей Смирнов',
      body: 'Готовы подтвердить этап',
      isSystem: false,
      createdAt: '2026-12-09T10:00:00.000Z',
    },
  ],
  updatedAt: '2026-12-09T10:00:00.000Z',
};

const collaboration = {
  threadId: thread.id,
  sessionId: order.sessionId,
  projectTitle: thread.projectTitle,
  contractorId: profile.id,
  contractorName: profile.displayName,
  customerDisplayLabel: thread.customerDisplayLabel,
  currentTzVersion: 1,
  hasFullTzAccess: true,
  allowedDealFormat: 'any',
  activeProposal: null,
  proposalVersions: [],
  formatNegotiation: {
    threadId: thread.id,
    sessionId: order.sessionId,
    contractorId: profile.id,
    acceptedProposalVersionId: null,
    acceptedProposalVersion: null,
    tzVersion: 1,
    allowedDealFormat: 'any',
    safeDealSuggestedByRole: null,
    selectedFormat: 'safe_deal',
    customerConfirmedFormat: true,
    contractorConfirmedFormat: true,
    lifecycleStatus: 'in_progress',
    linkedDealId: deal.id,
    externalWorkStartedAt: null,
    externalWorkCompletedAt: null,
    externalCompletionRequestedBy: null,
    cancellationReason: null,
    updatedAt: '2026-12-10T00:00:00.000Z',
  },
  nextAction: {},
  statusHistory: [],
};

function json(data: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  );
}

function route(url: string) {
  const path = new URL(url, 'http://localhost').pathname;
  if (path.endsWith('/auth/me'))
    return {
      id: '00000000-0000-4000-8000-000000000002',
      role: 'executor',
      email: 'executor@demo.platform.ru',
      fullName: 'Мария Ковалёва',
      isDemo: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      executorProfile: {
        specialization: 'ML',
        experienceLevel: 'middle',
        skills: ['Python'],
        mentorReady: true,
        bio: null,
        verifiedCasesCount: 0,
      },
    };
  if (path.endsWith('/contractor/me')) return profile;
  if (path.endsWith('/matching/marketplace/orders'))
    return { orders: [order], canSubmitBid: true, bidBlockedReason: null };
  if (path.endsWith('/matching/executor/bids')) return { bids: [] };
  if (path.endsWith('/matching/executor/proposals')) return { proposals: [] };
  if (path.endsWith('/matching/threads')) return { threads: [thread] };
  if (path.endsWith(`/collaboration/threads/${thread.id}`)) return collaboration;
  if (path.endsWith(`/deals/${deal.id}`)) return deal;
  if (path.endsWith('/deals')) return { deals: [deal] };
  return {};
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('contractor backend wiring', () => {
  beforeEach(() => {
    idbStore.clear();
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem(CONTRACTOR_TOKEN_KEY, 'contractor-token');
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      json(
        route(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url),
      ),
    );
  });

  it('renders the marketplace from the real executor endpoint', async () => {
    window.history.replaceState(null, '', '/contractor/market');
    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('BI-отчётность по продажам и марже')).toBeInTheDocument();
    });
    expect(screen.getByText('Биржа заказов')).toBeInTheDocument();
  });

  it('renders active projects and their deal status from the backend', async () => {
    window.history.replaceState(null, '', '/contractor/projects');
    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('BI-отчётность по продажам и марже')).toBeInTheDocument();
    });
    expect(screen.getByText('В работе')).toBeInTheDocument();
  });

  it('opens the deal step screen with backend work actions', async () => {
    window.history.replaceState(null, '', '/contractor/projects');
    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    const open = await screen.findByRole('button', {
      name: /BI-отчётность по продажам и марже/,
    });
    expect(open).toHaveTextContent('В работе');
    expect(open).toHaveTextContent('650');
    fireEvent.click(open);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/work');
    });
    await waitFor(() => {
      expect(screen.getByText('Исполнение сделки')).toBeInTheDocument();
    });
    expect(screen.getByText('Следующий шаг')).toBeInTheDocument();
    expect(screen.getByText('Этапы и критерии приёмки')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Передать материалы' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Передать результат на приёмку' }),
    ).toBeInTheDocument();
  });

  it('shows customer-proposed offer action cue on compact project rows', async () => {
    const negotiatingDeal = {
      ...deal,
      safeDealStatus: 'negotiating_terms',
      offerVersions: [
        {
          version: 1,
          proposedByRole: 'customer',
          scopeOfWork: 'Обновлённый объём',
          costRub: 700000,
          paymentTerms: 'По этапам',
          timelineDays: 35,
          startCondition: 'После резервирования',
          expectedDeliverables: 'Витрина',
          acceptanceCriteria: 'Критерии приёмки',
          milestones: [],
          changeManagementOrder: 'Письменно',
          cancellationTerms: 'По этапам',
        },
      ],
    };
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const pathname = new URL(url, 'http://localhost').pathname;
      if (pathname.endsWith('/deals')) return json({ deals: [negotiatingDeal] });
      return json(route(url));
    });

    window.history.replaceState(null, '', '/contractor/projects');
    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    const status = await screen.findByText('Проверьте условия заказчика');
    expect(status).toHaveAttribute('data-action', 'true');
  });

  it('uploads case photos via IndexedDB and syncs photo:<id> mediaLinks while rendering gallery', async () => {
    let createdPayload: Record<string, unknown> | undefined;
    const savedCases: Record<string, unknown>[] = [
      {
        id: 'case-existing-1',
        title: 'Синхронизация складов',
        projectKind: 'commercial',
        nonCommercialSubtype: null,
        clientIndustry: 'Логистика',
        businessProblem: 'Ручной учёт остатков',
        solutionType: 'Интеграция',
        usedAi: false,
        solutionDescription: 'Автоматический обмен с 1С',
        servicesProvided: ['Разработка ИИ-решений'],
        technologies: ['Python', 'PostgreSQL'],
        contractorRole: 'Ведущий разработчик',
        contractorContribution: 'Архитектура и код',
        periodLabel: '2026',
        resultDescription: 'Ускорили инвентаризацию в 4 раза',
        costRub: 500000,
        executionLegalEntityName: null,
        executionLegalEntityInn: null,
        executionLegalEntityRelationNote: null,
        mediaLinks: ['contour', 'https://github.com/example/private-repo'],
        isNda: false,
        publicDisclosureScope: {
          hideClientName: false,
          hideProjectCost: false,
          hideArchitectureDetails: false,
          allowedResultSummary: null,
        },
        supportingDocuments: [],
        verificationStatus: 'verified',
        managerReviewComment: null,
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-02T00:00:00.000Z',
      },
    ];

    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const pathname = new URL(url, 'http://localhost').pathname;
      if (pathname.endsWith('/contractor/me')) return json({ ...profile, cases: savedCases });
      if (pathname.endsWith('/contractor/me/cases') && init?.method === 'POST') {
        createdPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
        const created = {
          id: 'case-created-2',
          ...createdPayload,
          supportingDocuments: [],
          verificationStatus: 'draft',
          managerReviewComment: null,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
        };
        savedCases.push(created);
        return json(created);
      }
      return json(route(url));
    });

    window.history.replaceState(null, '', '/contractor/portfolio');
    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    // Lead case renders with its cover photo, ignoring non-image GitHub link
    await waitFor(() => {
      expect(screen.getByText('Синхронизация складов')).toBeInTheDocument();
    });
    expect(screen.getByText('Ускорили инвентаризацию в 4 раза')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Увеличить фото/ })).toHaveLength(1);

    // Open case editor and upload a PNG photo
    fireEvent.click(screen.getByRole('button', { name: 'Добавить кейс' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/case');
    });

    fireEvent.change(screen.getByLabelText('Название проекта'), {
      target: { value: 'Новый кейс с фото' },
    });
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ close: vi.fn() })),
    );
    const photoInput = screen.getByLabelText('Добавить фото работы') as HTMLInputElement;
    const photoFile = new File([new Uint8Array([137, 80, 78, 71])], 'screen.png', {
      type: 'image/png',
    });
    fireEvent.change(photoInput, { target: { files: [photoFile] } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Удалить фото 1' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));

    await waitFor(() => {
      expect(createdPayload).toBeDefined();
    });
    const mediaLinks = createdPayload?.mediaLinks as string[];
    expect(mediaLinks).toHaveLength(1);
    expect(mediaLinks[0]).toMatch(/^photo:/);
    const storedKey = `podelu-work-photo:${mediaLinks[0].slice(6)}`;
    expect(idbStore.get(storedKey)).toBe(photoFile);
  });

  it('renders ProcessSteps on /contractor landing and compact chat composer on /contractor/chat', async () => {
    window.history.replaceState(null, '', '/contractor');
    const first = render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Как работает ПоДелу')).toBeInTheDocument();
    });
    expect(screen.getByText('01')).toBeInTheDocument();
    expect(screen.getByText('02')).toBeInTheDocument();
    expect(screen.getByText('03')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Кабинет/ })).toBeInTheDocument();
    first.unmount();

    window.history.replaceState(null, '', '/contractor/chat');
    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('button', { name: 'Добавить вложение' })).toBeInTheDocument();
    expect(screen.getAllByText('Готовы подтвердить этап').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: 'Отправить' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Напишите сообщение')).toHaveAttribute('rows', '1');
  });

  it('silently refreshes expired contractor access token and revokes refresh token on logout', async () => {
    window.localStorage.setItem(CONTRACTOR_TOKEN_KEY, 'expired-contractor-token');
    window.localStorage.setItem(
      CONTRACTOR_REFRESH_TOKEN_KEY,
      'rt_contractor_valid_refresh_token_123456',
    );

    let refreshCount = 0;
    let logoutBody: string | undefined;

    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const rawUrl =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const pathname = new URL(rawUrl, 'http://localhost').pathname;

      if (pathname.endsWith('/auth/refresh')) {
        refreshCount += 1;
        return json({
          token: 'fresh-contractor-jwt',
          expiresAt: '2026-12-14T00:00:00.000Z',
          refreshToken: 'rt_contractor_rotated_refresh_token_999999',
          refreshExpiresAt: '2027-01-13T00:00:00.000Z',
          user: route('/api/v1/auth/me'),
        });
      }

      if (pathname.endsWith('/auth/logout')) {
        logoutBody = typeof init?.body === 'string' ? init.body : undefined;
        return json({ revoked: true });
      }

      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      if (headers.get('authorization') !== 'Bearer fresh-contractor-jwt') {
        return new Response(
          JSON.stringify({
            error: { code: 'UNAUTHORIZED', message: 'Access token expired' },
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        );
      }

      return json(route(rawUrl));
    });

    window.history.replaceState(null, '', '/contractor/settings');
    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    const logoutButton = await screen.findByRole('button', { name: 'Выйти' });
    expect(refreshCount).toBe(1);
    expect(window.localStorage.getItem(CONTRACTOR_TOKEN_KEY)).toBe('fresh-contractor-jwt');
    expect(window.localStorage.getItem(CONTRACTOR_REFRESH_TOKEN_KEY)).toBe(
      'rt_contractor_rotated_refresh_token_999999',
    );

    fireEvent.click(logoutButton);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/login');
    });
    expect(logoutBody).toContain('rt_contractor_rotated_refresh_token_999999');
    expect(window.localStorage.getItem(CONTRACTOR_TOKEN_KEY)).toBeNull();
    expect(window.localStorage.getItem(CONTRACTOR_REFRESH_TOKEN_KEY)).toBeNull();
  });
});

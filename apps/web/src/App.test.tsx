import type {
  AuthSessionResponse,
  BusinessWorkspaceResponse,
  DemoAccountsResponse,
  SystemHealth,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { clearStoredAuthToken } from '@/features/auth';
import { clearOnboardingDraft } from '@/features/customer-onboarding';
import { App } from './App';

const healthFixture: SystemHealth = {
  status: 'ok',
  service: '@app/api',
  version: '0.1.0',
  environment: 'test',
  timestamp: '2026-12-11T15:00:00.000Z',
  uptimeSeconds: 42,
  dependencies: {
    database: 'unconfigured',
    redis: 'unconfigured',
    llmGateway: 'mock',
    objectStorage: 'mock',
  },
};

const demoAccountsFixture: DemoAccountsResponse = {
  accounts: [
    {
      role: 'customer',
      email: 'customer@demo.platform.ru',
      demoPassword: 'CustomerDemo2026!',
      fullName: 'Алексей Смирнов',
      headline: 'Операционный директор логистической компании',
      organizationOrTrack: 'АО «ЛогистикПром»',
    },
    {
      role: 'executor',
      email: 'executor@demo.platform.ru',
      demoPassword: 'ExecutorDemo2026!',
      fullName: 'Мария Ковалёва',
      headline: 'ML / LLM-инженер',
      organizationOrTrack: 'NLP и RAG-решения',
    },
    {
      role: 'manager',
      email: 'manager@demo.platform.ru',
      demoPassword: 'ManagerDemo2026!',
      fullName: 'Елена Соколова',
      headline: 'Менеджер верификации исполнителей',
      organizationOrTrack: 'Юридическая и документальная проверка',
    },
    {
      role: 'curator',
      email: 'curator@demo.platform.ru',
      demoPassword: 'CuratorDemo2026!',
      fullName: 'Дмитрий Волков',
      headline: 'Куратор безопасных сделок',
      organizationOrTrack: 'Сопровождение безопасных сделок и метрик',
    },
    {
      role: 'expert',
      email: 'expert@demo.platform.ru',
      demoPassword: 'ExpertDemo2026!',
      fullName: 'Игорь Белов',
      headline: 'Эксперт по интеграциям и ИИ-решениям',
      organizationOrTrack: 'Ассоциация профильных экспертов',
    },
  ],
};

const customerSessionFixture: AuthSessionResponse = {
  token: 'demo-jwt-token',
  expiresAt: '2026-12-12T15:00:00.000Z',
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    role: 'customer',
    email: 'customer@demo.platform.ru',
    fullName: 'Алексей Смирнов',
    isDemo: true,
    createdAt: '2026-12-11T15:00:00.000Z',
    customerProfile: {
      companyName: 'АО «ЛогистикПром»',
      companyWebsite: 'https://logisticprom.demo.ru',
      businessDescription: 'Федеральный 3PL-оператор.',
      position: 'Операционный директор (COO)',
      industry: 'Логистика и цепочки поставок',
      businessGoal: 'Снизить время обработки накладных на 40%.',
    },
  },
};

const customerWorkspaceFixture: BusinessWorkspaceResponse = {
  profile: {
    id: '00000000-0000-4000-8000-000000000101',
    ownerUserId: '00000000-0000-4000-8000-000000000001',
    customerTrack: 'knows_problem',
    companyName: 'АО «ЛогистикПром»',
    inn: '7707083893',
    legalEntityType: 'legal_entity',
    website: 'https://logisticprom.demo.ru',
    industry: {
      value: 'Логистика и цепочки поставок',
      source: 'website',
      status: 'confirmed',
      updatedAt: '2026-12-11T15:00:00.000Z',
    },
    businessDescription: {
      value: 'Федеральный 3PL-оператор складской и магистральной логистики.',
      source: 'website',
      status: 'unconfirmed',
      updatedAt: '2026-12-11T15:00:00.000Z',
    },
    businessModel: {
      value: 'B2B',
      source: 'website',
      status: 'confirmed',
      updatedAt: '2026-12-11T15:00:00.000Z',
    },
    activities: {
      value: ['Складская логистика', 'Магистральные перевозки'],
      source: 'website',
      status: 'unconfirmed',
      updatedAt: '2026-12-11T15:00:00.000Z',
    },
    productsAndServices: {
      value: ['3PL-операции', 'Ответственное хранение'],
      source: 'website',
      status: 'unconfirmed',
      updatedAt: '2026-12-11T15:00:00.000Z',
    },
    clientCategories: {
      value: ['Ритейл-сети', 'Дистрибьюторы'],
      source: 'website',
      status: 'unconfirmed',
      updatedAt: '2026-12-11T15:00:00.000Z',
    },
    geography: {
      value: 'Москва и РФ',
      source: 'inn',
      status: 'confirmed',
      updatedAt: '2026-12-11T15:00:00.000Z',
    },
    employeeRange: '201-500',
    locationsCount: 6,
    lastDeepSearch: {
      ranAt: '2026-12-11T15:00:00.000Z',
      sourcesChecked: ['inn', 'website'],
      websitePagesRead: 2,
      searchSnippetsRead: 0,
      llmProvider: 'mock',
      notes: ['Демо-профиль предзаполнен'],
    },
    createdAt: '2026-12-11T15:00:00.000Z',
    updatedAt: '2026-12-11T15:00:00.000Z',
  },
  member: {
    id: '00000000-0000-4000-8000-000000000102',
    businessProfileId: '00000000-0000-4000-8000-000000000101',
    userId: '00000000-0000-4000-8000-000000000001',
    memberRole: 'owner',
    position: 'Операционный директор (COO)',
    createdAt: '2026-12-11T15:00:00.000Z',
  },
  systems: [],
  documents: [],
  requests: [],
  recentInteractions: [],
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('App customer onboarding, executor button & workspace integration', () => {
  beforeEach(() => {
    clearStoredAuthToken();
    clearOnboardingDraft();
  });

  afterEach(() => {
    cleanup();
    clearStoredAuthToken();
    clearOnboardingDraft();
    vi.restoreAllMocks();
  });

  it('opens Customer Step 1 by default, supports the "Получать заказы" CTA, and transitions to CustomerBusinessWorkspace on demo login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url.endsWith('/api/v1/system/health')) {
        return jsonResponse(healthFixture);
      }
      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsFixture);
      }
      if (url.endsWith('/api/v1/auth/login/customer')) {
        return jsonResponse(customerSessionFixture);
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(customerSessionFixture.user);
      }
      if (url.endsWith('/api/v1/business-profile/me')) {
        return jsonResponse(customerWorkspaceFixture);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const queryClient = createQueryClient(false);
    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    expect(
      screen.getByRole('heading', { name: 'Этап 1. Первоначальный запрос' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Знаю свою проблему, но не знаю решения.')).toBeInTheDocument();
    expect(screen.getByText('Знаю свою проблему и знаю, какое решение хочу.')).toBeInTheDocument();
    expect(
      screen.getByText('Хочу найти точки роста и возможности оптимизации бизнеса.'),
    ).toBeInTheDocument();

    // Switch to Executor screen via the "Получать заказы" CTA and return back
    fireEvent.click(screen.getByRole('button', { name: 'Получать заказы' }));
    expect(screen.getByRole('heading', { name: 'Вход для исполнителя' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '← К онбордингу заказчика' }));
    expect(
      screen.getByRole('heading', { name: 'Этап 1. Первоначальный запрос' }),
    ).toBeInTheDocument();

    // Open direct login / demo showcase and log in as demo customer
    fireEvent.click(screen.getByRole('button', { name: 'Уже есть аккаунт? Войти' }));
    const demoButtons = await screen.findAllByRole('button', { name: 'Войти демо' });
    const customerDemoBtn = demoButtons[0];
    if (!customerDemoBtn) {
      throw new Error('Expected demo login button');
    }
    fireEvent.click(customerDemoBtn);

    expect(await screen.findByRole('heading', { name: 'АО «ЛогистикПром»' })).toBeInTheDocument();
    expect(screen.getByText('ДЕМО-ПРОФИЛЬ')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: 'Этап 1. Первоначальный запрос',
        }),
      ).toBeInTheDocument();
    });
  });

  it('routes executor, manager, and curator demo logins to their dedicated schematic workspaces', async () => {
    const executorSession: AuthSessionResponse = {
      token: 'exec-jwt',
      expiresAt: '2026-12-12T15:00:00.000Z',
      user: {
        id: '00000000-0000-4000-8000-000000000002',
        role: 'executor',
        email: 'executor@demo.platform.ru',
        fullName: 'Мария Ковалёва',
        isDemo: true,
        createdAt: '2026-12-11T15:00:00.000Z',
        executorProfile: {
          specialization: 'ML / LLM-инженер',
          experienceLevel: 'middle',
          skills: ['Python', 'LLM / RAG'],
          mentorReady: true,
          bio: null,
          verifiedCasesCount: 2,
        },
      },
    };
    const managerSession: AuthSessionResponse = {
      token: 'mgr-jwt',
      expiresAt: '2026-12-12T15:00:00.000Z',
      user: {
        id: '00000000-0000-4000-8000-000000000003',
        role: 'manager',
        email: 'manager@demo.platform.ru',
        fullName: 'Елена Соколова',
        isDemo: true,
        createdAt: '2026-12-11T15:00:00.000Z',
      },
    };
    const curatorSession: AuthSessionResponse = {
      token: 'cur-jwt',
      expiresAt: '2026-12-12T15:00:00.000Z',
      user: {
        id: '00000000-0000-4000-8000-000000000004',
        role: 'curator',
        email: 'curator@demo.platform.ru',
        fullName: 'Дмитрий Волков',
        isDemo: true,
        createdAt: '2026-12-11T15:00:00.000Z',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/system/health')) return jsonResponse(healthFixture);
      if (url.endsWith('/api/v1/auth/demo-accounts')) return jsonResponse(demoAccountsFixture);
      if (url.endsWith('/api/v1/auth/login/executor')) return jsonResponse(executorSession);
      if (url.endsWith('/api/v1/auth/login/manager')) return jsonResponse(managerSession);
      if (url.endsWith('/api/v1/auth/login/curator')) return jsonResponse(curatorSession);
      if (url.includes('/api/v1/matching/marketplace/orders')) {
        return jsonResponse({ orders: [], canSubmitBid: true, bidBlockedReason: null });
      }
      if (url.endsWith('/api/v1/contractor/manager/applications')) {
        return jsonResponse({ items: [], recentDocumentAccessLog: [] });
      }
      if (url.endsWith('/api/v1/deals/curator/queue')) {
        return jsonResponse({
          deals: [],
          openDisputesCount: 0,
          pendingMetricsValidationCount: 0,
          overdueDealsCount: 0,
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const queryClient = createQueryClient(false);
    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    // 1. Executor workspace
    fireEvent.click(screen.getByRole('button', { name: 'Получать заказы' }));
    const demoButtons1 = await screen.findAllByRole('button', { name: 'Войти демо' });
    fireEvent.click(demoButtons1[1] as HTMLElement);
    expect(await screen.findByLabelText('Кабинет исполнителя')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Заказы' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Мои проекты' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сообщения' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Профиль и портфолио' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Настройки' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));

    // 2. Manager workspace
    fireEvent.click(await screen.findByRole('button', { name: 'Уже есть аккаунт? Войти' }));
    const demoButtons2 = await screen.findAllByRole('button', { name: 'Войти демо' });
    fireEvent.click(demoButtons2[2] as HTMLElement);
    expect(await screen.findByLabelText('Кабинет менеджера верификации')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));

    // 3. Curator workspace
    fireEvent.click(await screen.findByRole('button', { name: 'Уже есть аккаунт? Войти' }));
    const demoButtons3 = await screen.findAllByRole('button', { name: 'Войти демо' });
    fireEvent.click(demoButtons3[3] as HTMLElement);
    expect(await screen.findByLabelText('Кабинет куратора безопасных сделок')).toBeInTheDocument();
  });

  it('routes expert demo login to the expert Association workspace', async () => {
    const expertSession: AuthSessionResponse = {
      token: 'expert-jwt',
      expiresAt: '2026-12-12T15:00:00.000Z',
      user: {
        id: '00000000-0000-4000-8000-000000000005',
        role: 'expert',
        email: 'expert@demo.platform.ru',
        fullName: 'Игорь Белов',
        isDemo: true,
        createdAt: '2026-12-11T15:00:00.000Z',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/system/health')) return jsonResponse(healthFixture);
      if (url.endsWith('/api/v1/auth/demo-accounts')) return jsonResponse(demoAccountsFixture);
      if (url.endsWith('/api/v1/auth/login/expert')) return jsonResponse(expertSession);
      if (url.endsWith('/api/v1/expert/queue')) {
        return jsonResponse({ items: [], experts: [] });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Уже есть аккаунт? Войти' }));
    const demoButtons = await screen.findAllByRole('button', { name: 'Войти демо' });
    fireEvent.click(demoButtons[4] as HTMLElement);

    expect(await screen.findByLabelText('Кабинет эксперта Ассоциации')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Экспертные заявки' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сообщения' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Профиль' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Переключатель роли профиля' })).toBeNull();
  });

  it('supports Customer/Executor role switcher, second-profile onboarding, instant role switch, and restriction alert', async () => {
    const restrictedCustomerSession: AuthSessionResponse = {
      ...customerSessionFixture,
      token: 'cust-only-token',
      user: {
        ...customerSessionFixture.user,
        hasCustomerProfile: true,
        hasExecutorProfile: false,
        hasActiveAccountRestriction: true,
        accountRestrictionSummary: 'Ограничение по спору: переключение роли не снимает ограничения',
      },
    };
    const dualExecutorSession: AuthSessionResponse = {
      token: 'dual-exec-token',
      expiresAt: '2026-12-12T15:00:00.000Z',
      user: {
        id: customerSessionFixture.user.id,
        role: 'executor',
        email: customerSessionFixture.user.email,
        fullName: customerSessionFixture.user.fullName,
        isDemo: true,
        hasCustomerProfile: true,
        hasExecutorProfile: true,
        hasActiveAccountRestriction: true,
        accountRestrictionSummary: 'Ограничение по спору: переключение роли не снимает ограничения',
        createdAt: '2026-12-11T15:00:00.000Z',
        executorProfile: {
          specialization: 'AI-автоматизация',
          experienceLevel: 'senior',
          skills: ['Python', 'RAG'],
          mentorReady: false,
          bio: null,
          verifiedCasesCount: 0,
        },
      },
    };
    const dualCustomerSession: AuthSessionResponse = {
      ...restrictedCustomerSession,
      token: 'dual-cust-token',
      user: {
        ...restrictedCustomerSession.user,
        hasExecutorProfile: true,
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/system/health')) return jsonResponse(healthFixture);
      if (url.endsWith('/api/v1/auth/demo-accounts')) return jsonResponse(demoAccountsFixture);
      if (url.endsWith('/api/v1/auth/login/customer')) {
        return jsonResponse(restrictedCustomerSession);
      }
      if (url.endsWith('/api/v1/auth/activate-role/executor') && init?.method === 'POST') {
        return jsonResponse(dualExecutorSession, 201);
      }
      if (url.endsWith('/api/v1/auth/switch-role') && init?.method === 'POST') {
        return jsonResponse(dualCustomerSession, 200);
      }
      if (url.endsWith('/api/v1/organizations/me')) {
        return jsonResponse({ activeOrganizationId: null, items: [] });
      }
      if (url.endsWith('/api/v1/business-profile/me')) {
        return jsonResponse(customerWorkspaceFixture);
      }
      if (url.includes('/api/v1/matching/marketplace/orders')) {
        return jsonResponse({ orders: [], canSubmitBid: true, bidBlockedReason: null });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Уже есть аккаунт? Войти' }));
    const demoButtons = await screen.findAllByRole('button', { name: 'Войти демо' });
    fireEvent.click(demoButtons[0] as HTMLElement);

    expect(await screen.findByRole('heading', { name: 'АО «ЛогистикПром»' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Переключатель роли профиля' })).toBeInTheDocument();
    expect(
      screen.getByText('Ограничение по спору: переключение роли не снимает ограничения'),
    ).toBeInTheDocument();

    // Missing executor profile -> opens onboarding form
    fireEvent.click(screen.getByRole('button', { name: 'Исполнитель' }));
    fireEvent.change(screen.getByLabelText('Специализация'), {
      target: { value: 'AI-автоматизация' },
    });
    fireEvent.change(screen.getByLabelText('Ключевые навыки (через запятую)'), {
      target: { value: 'Python, RAG' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Активировать профиль исполнителя' }));

    // Transitions to ContractorWorkspace with restriction preserved
    expect(await screen.findByLabelText('Кабинет исполнителя')).toBeInTheDocument();
    expect(
      screen.getByText('Ограничение по спору: переключение роли не снимает ограничения'),
    ).toBeInTheDocument();

    // Both profiles now exist -> instant switch back to CustomerBusinessWorkspace
    fireEvent.click(screen.getByRole('button', { name: 'Заказчик' }));
    expect(await screen.findByRole('heading', { name: 'АО «ЛогистикПром»' })).toBeInTheDocument();
  });
});

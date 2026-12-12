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

  it('opens Customer Step 1 by default, supports the "Я исполнитель" button, and transitions to CustomerBusinessWorkspace on demo login', async () => {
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

    // Switch to Executor screen via the secondary button and return back
    fireEvent.click(screen.getByRole('button', { name: 'Я исполнитель' }));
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
});

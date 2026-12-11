import type {
  AuthSessionResponse,
  BusinessRequest,
  BusinessWorkspaceResponse,
  CompleteCustomerOnboardingRequest,
  CreateBusinessRequestInput,
  CustomerUser,
  DemoAccountsResponse,
  RegisterCustomerRequest,
  VerifyBusinessProfileFieldsRequest,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { clearStoredAuthToken, getStoredAuthToken } from '@/features/auth';
import { CustomerBusinessWorkspace } from './CustomerBusinessWorkspace';
import { CustomerGuestFlow } from './CustomerGuestFlow';
import { clearOnboardingDraft, getOnboardingDraft } from './onboarding-draft-storage';

const NOW_ISO = '2026-12-11T10:00:00.000Z';

const customerUser: CustomerUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'olga@vector.ru',
  fullName: 'Ольга Соколова',
  isDemo: false,
  createdAt: NOW_ISO,
  role: 'customer',
  customerProfile: {
    companyName: 'ООО «Вектор»',
    companyWebsite: 'https://vector.ru',
    businessDescription: null,
    position: null,
    industry: null,
    businessGoal: null,
  },
};

const customerSession: AuthSessionResponse = {
  token: 'customer-onboarding-jwt-token',
  expiresAt: '2026-12-20T00:00:00.000Z',
  user: customerUser,
};

const demoAccountsPayload: DemoAccountsResponse = {
  accounts: [
    {
      role: 'customer',
      email: 'customer.demo@example.com',
      demoPassword: 'DemoCustomer123!',
      fullName: 'Анна Смирнова',
      headline: 'Демо-заказчик',
      organizationOrTrack: 'ООО «Вектор»',
    },
  ],
};

function makeEmptyWorkspace(): BusinessWorkspaceResponse {
  return {
    profile: null,
    member: null,
    systems: [],
    requests: [],
    recentInteractions: [],
  };
}

function makeEnrichedWorkspace(
  overrides?: Partial<BusinessWorkspaceResponse>,
): BusinessWorkspaceResponse {
  return {
    profile: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ownerUserId: customerUser.id,
      customerTrack: 'test_2',
      companyName: 'ООО «Вектор»',
      inn: '7707083893',
      legalEntityType: 'legal_entity',
      website: 'https://vector.ru',
      industry: {
        value: 'Логистика и складской учёт',
        source: 'website',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      businessDescription: {
        value: 'Оператор складской логистики для B2B-клиентов',
        source: 'web_search',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      businessModel: {
        value: 'B2B',
        source: 'website',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      activities: {
        value: ['Складское хранение', 'Фулфилмент'],
        source: 'website',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      productsAndServices: {
        value: ['Ответственное хранение', 'Доставка по РФ'],
        source: 'web_search',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      clientCategories: {
        value: ['Интернет-магазины', 'Дистрибьюторы'],
        source: 'website',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      geography: {
        value: 'Москва',
        source: 'inn',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      employeeRange: null,
      locationsCount: null,
      lastDeepSearch: {
        ranAt: NOW_ISO,
        sourcesChecked: ['inn', 'website', 'web_search'],
        websitePagesRead: 2,
        searchSnippetsRead: 3,
        llmProvider: 'mock',
        notes: ['Гипотезы сформированы на основе ИНН и открытых страниц сайта'],
      },
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
    member: {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId: customerUser.id,
      memberRole: 'owner',
      position: null,
      createdAt: NOW_ISO,
    },
    systems: [],
    requests: [],
    recentInteractions: [],
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function renderWithQueryClient(ui: React.ReactElement) {
  const client = createQueryClient(false);
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('CustomerOnboarding', () => {
  afterEach(() => {
    cleanup();
    clearOnboardingDraft();
    clearStoredAuthToken();
    vi.restoreAllMocks();
  });

  it('validates INN offline on Step 1 with zero business-profile network calls and opens 3-field Step 2 Auth Gate', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(<CustomerGuestFlow />);

    expect(screen.getByText('Шаг 1. Выбор профиля и стартовый контекст')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Тест 1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Тест 2/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Тест 3/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Тест 2/ }));
    fireEvent.change(screen.getByLabelText('ИНН ИП или ООО (необязательно)'), {
      target: { value: '7707083890' },
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Контрольная сумма 10-значного ИНН не совпадает');

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    expect(screen.getByText('Шаг 1. Выбор профиля и стартовый контекст')).toBeInTheDocument();
    expect(
      screen.queryByText('Шаг 2. Регистрация для продолжения и автосбора профиля'),
    ).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('ИНН ИП или ООО (необязательно)'), {
      target: { value: '7707083893' },
    });

    expect(
      screen.getByText(
        'Формат ИНН проверен локально (ООО / Юрлицо). Данные компании будут собраны после регистрации.',
      ),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Название компании (необязательно)'), {
      target: { value: 'ООО «Вектор»' },
    });
    fireEvent.change(screen.getByLabelText('Сайт компании (необязательно)'), {
      target: { value: 'https://vector.ru' },
    });
    fireEvent.change(
      screen.getByLabelText('Кратко опишите задачу или с чем пришли (необязательно)'),
      {
        target: { value: 'Автоматизировать обработку входящих заявок' },
      },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(
      screen.getByText('Шаг 2. Регистрация для продолжения и автосбора профиля'),
    ).toBeInTheDocument();

    const businessProfileCalls = fetchSpy.mock.calls.filter(([input]) =>
      getRequestUrl(input).includes('/api/v1/business-profile'),
    );
    expect(businessProfileCalls).toHaveLength(0);

    // Registration gate asks ONLY 3 inputs: fullName, email, password
    const registerForm = screen
      .getByRole('button', { name: 'Зарегистрироваться и собрать профиль' })
      .closest('form');
    expect(registerForm).not.toBeNull();
    const formScope = within(registerForm as HTMLFormElement);
    expect(formScope.getByLabelText('Имя и фамилия')).toBeInTheDocument();
    expect(formScope.getByLabelText('Email')).toBeInTheDocument();
    expect(formScope.getByLabelText('Пароль')).toBeInTheDocument();
    expect(registerForm?.querySelectorAll('input')).toHaveLength(3);

    expect(
      await screen.findByRole('button', { name: 'Быстрый вход демо-заказчиком' }),
    ).toBeInTheDocument();
  });

  it('stores draft on Step 2 registration and auto-submits POST /onboarding/complete when workspace mounts', async () => {
    let capturedRegisterPayload: RegisterCustomerRequest | null = null;
    let capturedOnboardingPayload: CompleteCustomerOnboardingRequest | null = null;
    let capturedAuthHeader: string | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }

      if (url.endsWith('/api/v1/auth/register/customer') && init?.method === 'POST') {
        capturedRegisterPayload = JSON.parse(String(init.body)) as RegisterCustomerRequest;
        return jsonResponse(customerSession, 201);
      }

      if (url.endsWith('/api/v1/business-profile/me') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makeEmptyWorkspace(), 200);
      }

      if (url.endsWith('/api/v1/business-profile/onboarding/complete') && init?.method === 'POST') {
        capturedAuthHeader = new Headers(init.headers).get('authorization');
        capturedOnboardingPayload = JSON.parse(
          String(init.body),
        ) as CompleteCustomerOnboardingRequest;
        return jsonResponse(makeEnrichedWorkspace(), 200);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const guestView = renderWithQueryClient(<CustomerGuestFlow />);

    fireEvent.click(screen.getByRole('button', { name: /Тест 2/ }));
    fireEvent.change(screen.getByLabelText('Название компании (необязательно)'), {
      target: { value: 'ООО «Вектор»' },
    });
    fireEvent.change(screen.getByLabelText('ИНН ИП или ООО (необязательно)'), {
      target: { value: '7707083893' },
    });
    fireEvent.change(screen.getByLabelText('Сайт компании (необязательно)'), {
      target: { value: 'https://vector.ru' },
    });
    fireEvent.change(
      screen.getByLabelText('Кратко опишите задачу или с чем пришли (необязательно)'),
      {
        target: { value: 'Ускорить обработку заявок B2B' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    fireEvent.change(screen.getByLabelText('Имя и фамилия'), {
      target: { value: 'Ольга Соколова' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'olga@vector.ru' },
    });
    fireEvent.change(screen.getByLabelText('Пароль'), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться и собрать профиль' }));

    await waitFor(() => {
      expect(getStoredAuthToken()).toBe('customer-onboarding-jwt-token');
    });

    expect(capturedRegisterPayload).toEqual({
      fullName: 'Ольга Соколова',
      email: 'olga@vector.ru',
      password: 'SecretPass123!',
      companyName: 'ООО «Вектор»',
      companyWebsite: 'https://vector.ru',
    });

    // Draft remains in sessionStorage until CustomerBusinessWorkspace claims it
    expect(getOnboardingDraft()).toEqual({
      customerTrack: 'test_2',
      companyName: 'ООО «Вектор»',
      inn: '7707083893',
      website: 'https://vector.ru',
      initialQuery: 'Ускорить обработку заявок B2B',
      requestType: 'knows_problem',
    });

    guestView.unmount();

    renderWithQueryClient(
      <CustomerBusinessWorkspace
        user={customerUser}
        token="customer-onboarding-jwt-token"
        onLogout={vi.fn()}
      />,
    );

    expect(await screen.findByText('Логистика и складской учёт')).toBeInTheDocument();

    expect(capturedAuthHeader).toBe('Bearer customer-onboarding-jwt-token');
    expect(capturedOnboardingPayload).toEqual({
      customerTrack: 'test_2',
      companyName: 'ООО «Вектор»',
      inn: '7707083893',
      website: 'https://vector.ru',
      initialQuery: 'Ускорить обработку заявок B2B',
      requestType: 'knows_problem',
    });
    expect(getOnboardingDraft()).toBeNull();
  });

  it('displays unconfirmed Deep-Search fields with source badges, confirms a field, and creates a BusinessRequest', async () => {
    let workspaceState = makeEnrichedWorkspace();
    let capturedVerifyPayload: VerifyBusinessProfileFieldsRequest | null = null;
    let capturedRequestPayload: CreateBusinessRequestInput | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/business-profile/me') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(workspaceState, 200);
      }

      if (url.endsWith('/api/v1/business-profile/me/verify') && init?.method === 'PATCH') {
        capturedVerifyPayload = JSON.parse(String(init.body)) as VerifyBusinessProfileFieldsRequest;
        if (workspaceState.profile) {
          workspaceState = {
            ...workspaceState,
            profile: {
              ...workspaceState.profile,
              industry: {
                ...workspaceState.profile.industry,
                status: 'confirmed',
              },
            },
          };
        }
        return jsonResponse(workspaceState, 200);
      }

      if (url.endsWith('/api/v1/business-profile/requests') && init?.method === 'POST') {
        capturedRequestPayload = JSON.parse(String(init.body)) as CreateBusinessRequestInput;
        const createdRequest: BusinessRequest = {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          createdByUserId: customerUser.id,
          rawQuery: capturedRequestPayload.rawQuery,
          requestType: capturedRequestPayload.requestType,
          identifiedProblem: null,
          rootCauses: null,
          desiredOutcome: null,
          diagnosticSummary: null,
          recommendedSolution: null,
          selectedSolution: null,
          status: 'draft',
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
        };
        workspaceState = {
          ...workspaceState,
          requests: [createdRequest, ...workspaceState.requests],
        };
        return jsonResponse(createdRequest, 201);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerBusinessWorkspace
        user={customerUser}
        token="customer-onboarding-jwt-token"
        onLogout={vi.fn()}
      />,
    );

    expect(await screen.findByText('Логистика и складской учёт')).toBeInTheDocument();

    const industryItem = screen.getByText('Основная отрасль').closest('li');
    expect(industryItem).not.toBeNull();
    const industryScope = within(industryItem as HTMLElement);
    expect(industryScope.getByText('Источник: сайт')).toBeInTheDocument();
    expect(industryScope.getByText('Не подтверждено')).toBeInTheDocument();

    const geographyItem = screen.getByText('География').closest('li');
    expect(geographyItem).not.toBeNull();
    expect(within(geographyItem as HTMLElement).getByText('Источник: ИНН')).toBeInTheDocument();

    fireEvent.click(industryScope.getByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(industryScope.getByText('Подтверждено')).toBeInTheDocument();
    });
    expect(capturedVerifyPayload).toEqual({
      scalarUpdates: [{ field: 'industry', action: 'confirm' }],
    });

    fireEvent.change(screen.getByLabelText('Тип обращения'), {
      target: { value: 'seeks_growth' },
    });
    fireEvent.change(screen.getByLabelText('Описание обращения'), {
      target: { value: 'Найти точки роста маржинальности складских операций' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Добавить обращение' }));

    expect(
      await screen.findByText('Найти точки роста маржинальности складских операций'),
    ).toBeInTheDocument();
    expect(capturedRequestPayload).toEqual({
      requestType: 'seeks_growth',
      rawQuery: 'Найти точки роста маржинальности складских операций',
    });
  });
});

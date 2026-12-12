import type {
  ApiError,
  AuthSessionResponse,
  DemoAccountsResponse,
  RegisterCustomerRequest,
  RegisterExecutorRequest,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { AuthPortal } from './AuthPortal';
import { clearStoredAuthToken, getStoredAuthToken, setStoredAuthToken } from './auth-storage';
import { useAuthSession } from './use-auth';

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
    {
      role: 'executor',
      email: 'executor.demo@example.com',
      demoPassword: 'DemoExecutor123!',
      fullName: 'Дмитрий Ковалёв',
      headline: 'Демо-исполнитель',
      organizationOrTrack: 'Fullstack-разработка и интеграции',
    },
  ],
};

const customerSession: AuthSessionResponse = {
  token: 'customer-demo-jwt-token',
  expiresAt: '2026-12-20T00:00:00.000Z',
  user: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'customer.demo@example.com',
    fullName: 'Анна Смирнова',
    isDemo: true,
    createdAt: '2026-12-10T10:00:00.000Z',
    role: 'customer',
    customerProfile: {
      companyName: 'ООО «Вектор»',
      companyWebsite: 'https://vector.demo.ru',
      businessDescription: 'Складская логистика для B2B',
      position: 'Директор по цифровизации',
      industry: 'Логистика',
      businessGoal: null,
    },
  },
};

const executorSession: AuthSessionResponse = {
  token: 'executor-jwt-token',
  expiresAt: '2026-12-20T00:00:00.000Z',
  user: {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'ivan.dev@example.com',
    fullName: 'Иван Петров',
    isDemo: false,
    createdAt: '2026-12-11T10:00:00.000Z',
    role: 'executor',
    executorProfile: {
      specialization: 'Backend & AI-автоматизация',
      experienceLevel: 'middle',
      skills: ['TypeScript', 'PostgreSQL', 'Hono'],
      mentorReady: true,
      bio: 'Делаю пилоты для МСБ',
      verifiedCasesCount: 0,
    },
  },
};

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

function renderAuthPortal(onAuthenticated?: (session: AuthSessionResponse) => void) {
  const client = createQueryClient(false);
  return render(
    <QueryClientProvider client={client}>
      <AuthPortal onAuthenticated={onAuthenticated} />
    </QueryClientProvider>,
  );
}

describe('AuthPortal', () => {
  afterEach(() => {
    cleanup();
    clearStoredAuthToken();
    vi.restoreAllMocks();
  });

  it('renders fetched demo profiles with credentials and performs 1-click demo login', async () => {
    const onAuthenticated = vi.fn();
    let loginPayload: unknown = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }

      if (url.endsWith('/api/v1/auth/login/customer') && init?.method === 'POST') {
        loginPayload = JSON.parse(String(init.body));
        return jsonResponse(customerSession, 200);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderAuthPortal(onAuthenticated);

    expect(await screen.findByText('customer.demo@example.com')).toBeInTheDocument();
    expect(screen.getByText('DemoCustomer123!')).toBeInTheDocument();
    expect(screen.getByText('executor.demo@example.com')).toBeInTheDocument();
    expect(screen.getByText('DemoExecutor123!')).toBeInTheDocument();

    const customerDemoItem = screen.getByText('customer.demo@example.com').closest('li');
    expect(customerDemoItem).not.toBeNull();

    fireEvent.click(
      within(customerDemoItem as HTMLElement).getByRole('button', { name: 'Войти демо' }),
    );

    await waitFor(() => {
      expect(onAuthenticated).toHaveBeenCalledWith(customerSession);
    });

    expect(loginPayload).toEqual({
      email: 'customer.demo@example.com',
      password: 'DemoCustomer123!',
    });
    expect(getStoredAuthToken()).toBe('customer-demo-jwt-token');
  });

  it('registers a customer with only the 4 lightweight required fields', async () => {
    const onAuthenticated = vi.fn();
    let capturedPayload: RegisterCustomerRequest | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }

      if (url.endsWith('/api/v1/auth/register/customer') && init?.method === 'POST') {
        capturedPayload = JSON.parse(String(init.body)) as RegisterCustomerRequest;
        return jsonResponse(customerSession, 201);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderAuthPortal(onAuthenticated);

    fireEvent.click(screen.getByRole('button', { name: 'Регистрация' }));

    fireEvent.change(screen.getByLabelText('Имя и фамилия'), {
      target: { value: 'Ольга Соколова' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'olga@acme.ru' },
    });
    fireEvent.change(screen.getByLabelText('Пароль'), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.change(screen.getByLabelText('Название компании'), {
      target: { value: 'ООО «Рассвет»' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться как заказчик' }));

    await waitFor(() => {
      expect(onAuthenticated).toHaveBeenCalledWith(customerSession);
    });

    expect(capturedPayload).toEqual({
      fullName: 'Ольга Соколова',
      email: 'olga@acme.ru',
      password: 'SecretPass123!',
      companyName: 'ООО «Рассвет»',
    });
    expect(getStoredAuthToken()).toBe('customer-demo-jwt-token');
  });

  it('switches to executor registration and submits parsed skills, level, and specialization', async () => {
    const onAuthenticated = vi.fn();
    let capturedPayload: RegisterExecutorRequest | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }

      if (url.endsWith('/api/v1/auth/register/executor') && init?.method === 'POST') {
        capturedPayload = JSON.parse(String(init.body)) as RegisterExecutorRequest;
        return jsonResponse(executorSession, 201);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderAuthPortal(onAuthenticated);

    fireEvent.click(screen.getByRole('button', { name: 'Исполнитель' }));
    fireEvent.click(screen.getByRole('button', { name: 'Регистрация' }));

    fireEvent.change(screen.getByLabelText('Имя и фамилия'), {
      target: { value: 'Иван Петров' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'ivan.dev@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Пароль'), {
      target: { value: 'ExecutorPass123!' },
    });
    fireEvent.change(screen.getByLabelText('Специализация'), {
      target: { value: 'Backend & AI-автоматизация' },
    });
    fireEvent.change(screen.getByLabelText('Уровень'), {
      target: { value: 'middle' },
    });
    fireEvent.change(screen.getByLabelText('Навыки / стек (через запятую)'), {
      target: { value: ' TypeScript, PostgreSQL , , Hono ' },
    });
    fireEvent.click(screen.getByLabelText('Готов к микропилотам с куратором'));
    fireEvent.change(screen.getByLabelText('О себе (необязательно)'), {
      target: { value: 'Делаю пилоты для МСБ' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться как исполнитель' }));

    await waitFor(() => {
      expect(onAuthenticated).toHaveBeenCalledWith(executorSession);
    });

    expect(capturedPayload).toEqual({
      fullName: 'Иван Петров',
      email: 'ivan.dev@example.com',
      password: 'ExecutorPass123!',
      specialization: 'Backend & AI-автоматизация',
      experienceLevel: 'middle',
      skills: ['TypeScript', 'PostgreSQL', 'Hono'],
      mentorReady: true,
      bio: 'Делаю пилоты для МСБ',
    });
    expect(getStoredAuthToken()).toBe('executor-jwt-token');
  });

  it('renders an alert when login fails with 403 ROLE_MISMATCH', async () => {
    const roleMismatchError: ApiError = {
      error: {
        code: 'ROLE_MISMATCH',
        message: 'Этот аккаунт зарегистрирован как исполнитель. Используйте вход для исполнителей.',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }

      if (url.endsWith('/api/v1/auth/login/customer') && init?.method === 'POST') {
        return jsonResponse(roleMismatchError, 403);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderAuthPortal();

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'executor.demo@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Пароль'), {
      target: { value: 'DemoExecutor123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Войти как заказчик' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Этот аккаунт зарегистрирован как исполнитель. Используйте вход для исполнителей.',
    );
    expect(getStoredAuthToken()).toBeNull();
  });

  it('renders an alert when login fails with 401 INVALID_CREDENTIALS', async () => {
    const invalidCredentialsError: ApiError = {
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Неверный email или пароль',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }

      if (url.endsWith('/api/v1/auth/login/executor') && init?.method === 'POST') {
        return jsonResponse(invalidCredentialsError, 401);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderAuthPortal();

    fireEvent.click(screen.getByRole('button', { name: 'Исполнитель' }));
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'wrong@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Пароль'), {
      target: { value: 'wrong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Войти как исполнитель' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Неверный email или пароль');
    expect(getStoredAuthToken()).toBeNull();
  });
});

function SessionProbe() {
  const { token, user, isLoading, logout } = useAuthSession();
  return (
    <div>
      <span data-testid="token">{token ?? 'none'}</span>
      <span data-testid="user">{user?.email ?? 'anonymous'}</span>
      <span data-testid="loading">{String(isLoading)}</span>
      <button type="button" onClick={logout}>
        Выйти
      </button>
    </div>
  );
}

describe('useAuthSession', () => {
  afterEach(() => {
    cleanup();
    clearStoredAuthToken();
    vi.restoreAllMocks();
  });

  it('loads the current user with Bearer token and clears state on logout', async () => {
    setStoredAuthToken('valid-token');
    let authHeader: string | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/api/v1/auth/me')) {
        authHeader = new Headers(init?.headers).get('authorization');
        return jsonResponse(customerSession.user, 200);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const client = createQueryClient(false);
    render(
      <QueryClientProvider client={client}>
        <SessionProbe />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('customer.demo@example.com')).toBeInTheDocument();
    expect(authHeader).toBe('Bearer valid-token');

    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));

    await waitFor(() => {
      expect(screen.getByTestId('token')).toHaveTextContent('none');
      expect(screen.getByTestId('user')).toHaveTextContent('anonymous');
    });
    expect(getStoredAuthToken()).toBeNull();
  });

  it('clears the stored token when /api/v1/auth/me responds with 401', async () => {
    setStoredAuthToken('expired-token');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(
          { error: { code: 'UNAUTHORIZED', message: 'Требуется авторизация' } },
          401,
        );
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const client = createQueryClient(false);
    render(
      <QueryClientProvider client={client}>
        <SessionProbe />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(getStoredAuthToken()).toBeNull();
      expect(screen.getByTestId('token')).toHaveTextContent('none');
      expect(screen.getByTestId('user')).toHaveTextContent('anonymous');
    });
  });
});

describe('Дополнительные способы входа', () => {
  afterEach(() => {
    cleanup();
    clearStoredAuthToken();
    vi.restoreAllMocks();
  });
  it('registers an executor by phone only after consent and verification of the demo code', async () => {
    const requests: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith('demo-accounts')) return jsonResponse(demoAccountsPayload);
      requests.push([url.split('/auth/')[1], JSON.parse(String(init?.body))]);
      return jsonResponse(
        url.endsWith('send-code')
          ? {
              normalizedPhone: '+79991234567',
              isExistingAccount: false,
              expiresInSeconds: 120,
              devCode: '123456',
            }
          : executorSession,
      );
    });
    const authenticated = vi.fn();
    renderAuthPortal(authenticated);
    fireEvent.click(screen.getByRole('button', { name: 'Исполнитель' }));
    fireEvent.change(screen.getByLabelText('ФИО'), { target: { value: 'Иван Петров' } });
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '8 999 123-45-67' },
    });
    fireEvent.click(screen.getByText('Получить код'));
    expect(await screen.findByText(/Демо-код: 123456/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Код подтверждения'), { target: { value: '123456' } });
    fireEvent.click(screen.getByText('Подтвердить и войти'));
    expect(requests).toHaveLength(1);
    fireEvent.click(screen.getByLabelText('Согласен на обработку персональных данных'));
    fireEvent.click(screen.getByText('Подтвердить и войти'));
    await waitFor(() => expect(authenticated).toHaveBeenCalledWith(executorSession));
    const identity = { phone: '+79991234567', fullName: 'Иван Петров' };
    expect(requests).toEqual([
      ['executor/phone/send-code', identity],
      ['executor/phone/verify-code', { ...identity, code: '123456', personalDataConsent: true }],
    ]);
    expect(getStoredAuthToken()).toBe(executorSession.token);
  });
  it.each([
    ['manager', 'Менеджер верификации'],
    ['curator', 'Куратор безопасных сделок'],
    ['expert', 'Профильный эксперт Ассоциации'],
  ] as const)('routes demo and password login for %s without registration', async (role, label) => {
    const email = `${role}@example.com`;
    const account = { ...demoAccountsPayload.accounts[0], email, role, demoPassword: 'Demo1234!' };
    const session = { ...customerSession, user: { ...customerSession.user, email, role } };
    const logins: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith('demo-accounts')) return jsonResponse({ accounts: [account] });
      if (url.endsWith(`/login/${role}`)) logins.push(JSON.parse(String(init?.body)));
      return jsonResponse(session);
    });
    const authenticated = vi.fn();
    renderAuthPortal(authenticated);
    fireEvent.click(await screen.findByText('Войти демо'));
    await waitFor(() => expect(authenticated).toHaveBeenCalledWith(session));
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(screen.queryByText('Регистрация')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
    fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'Another123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Войти как/ }));
    await waitFor(() => expect(authenticated).toHaveBeenCalledTimes(2));
    expect(logins).toEqual([
      { email, password: account.demoPassword },
      { email, password: 'Another123!' },
    ]);
  });
  it('объясняет, что допуск экспертов осуществляет Ассоциация, без открытой регистрации', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('demo-accounts')) return jsonResponse(demoAccountsPayload);
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });
    renderAuthPortal();
    fireEvent.click(screen.getByRole('button', { name: 'Профильный эксперт Ассоциации' }));
    expect(
      screen.getByText(/допуск профильных экспертов осуществляется Ассоциацией/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Регистрация')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Войти как профильный эксперт ассоциации' }),
    ).toBeInTheDocument();
  });
});

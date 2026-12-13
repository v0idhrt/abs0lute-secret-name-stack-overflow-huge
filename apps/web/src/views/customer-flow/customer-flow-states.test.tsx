import { createApp } from '@api/app';
import { resetAuthRepository } from '@api/modules/auth';
import {
  resetBusinessProfileRepository,
  resetDeepSearchQuotaForTests,
} from '@api/modules/business-profile';
import { resetCollaborationRepository } from '@api/modules/collaboration';
import { resetContractorRepository } from '@api/modules/contractor';
import { resetDealsRepository } from '@api/modules/deals';
import { resetDiagnosticRepository } from '@api/modules/diagnostic';
import { resetMatchingRepository } from '@api/modules/matching';
import { resetOrganizationsRepository } from '@api/modules/organizations';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { createQueryClient } from '@/core/query-client';
import { CONTRACTOR_TOKEN_KEY } from '@/shared/auth/contractor-token';
import { CUSTOMER_REFRESH_TOKEN_KEY, CUSTOMER_TOKEN_KEY } from '@/shared/auth/session-tokens';

interface RecordedApiCall {
  method: string;
  path: string;
  query: string;
  status: number;
  bodyText?: string;
}

function resetAllBackendState() {
  resetAuthRepository();
  resetOrganizationsRepository();
  resetBusinessProfileRepository();
  resetDeepSearchQuotaForTests();
  resetContractorRepository();
  resetDiagnosticRepository();
  resetMatchingRepository();
  resetCollaborationRepository();
  resetDealsRepository();
}

function installApiBridge(app: ReturnType<typeof createApp>) {
  const calls: RecordedApiCall[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) {
      throw new Error(`Unexpected non-API fetch in test: ${rawUrl}`);
    }

    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => {
        headers.set(key, value);
      });
    }

    let body: BodyInit | null | undefined = init?.body;
    if (body === undefined && input instanceof Request && method !== 'GET' && method !== 'HEAD') {
      const cloned = input.clone();
      const buffer = await cloned.arrayBuffer();
      if (buffer.byteLength > 0) body = buffer;
    }

    let bodyText: string | undefined;
    if (typeof body === 'string') bodyText = body;
    else if (body instanceof ArrayBuffer) bodyText = new TextDecoder().decode(body);
    else if (ArrayBuffer.isView(body)) bodyText = new TextDecoder().decode(body);

    const requestInit: RequestInit = { method, headers };
    if (body !== undefined && body !== null && method !== 'GET' && method !== 'HEAD') {
      requestInit.body = body;
    }
    if (init?.signal) {
      requestInit.signal = init.signal;
    }

    const response = await app.request(url.pathname + url.search, requestInit);
    calls.push({
      method,
      path: url.pathname,
      query: url.search,
      status: response.status,
      bodyText,
    });
    return response;
  });

  return { calls, spy };
}

function renderApp(path: string) {
  window.history.replaceState(null, '', path);
  const queryClient = createQueryClient(false);
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    ),
  };
}

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? matches : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

async function registerCustomerViaOtp(phone: string, fullName: string) {
  fireEvent.change(screen.getByLabelText('Номер телефона'), {
    target: { value: phone },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  await waitFor(() => {
    expect(window.location.pathname).toBe('/customer/code');
  });
  const code =
    screen.getByRole('status').textContent?.match(/Код подтверждения: (\d{4})/)?.[1] ?? '';
  expect(code).toMatch(/^\d{4}$/);

  fireEvent.change(screen.getByLabelText('Код подтверждения'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
  await waitFor(() => {
    expect(window.location.pathname).toBe('/customer/name');
  });

  fireEvent.change(screen.getByLabelText('ФИО'), { target: { value: fullName } });
  fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
  await waitFor(() => {
    expect(window.location.pathname).toBe('/customer/company');
  });
}

describe('Customer flow state machine, dead-end elimination, crawler re-run & auth', () => {
  let app: ReturnType<typeof createApp>;
  let bridge: ReturnType<typeof installApiBridge>;

  beforeEach(() => {
    resetAllBackendState();
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
    window.sessionStorage.clear();
    stubReducedMotion(true);
    app = createApp();
    bridge = installApiBridge(app);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('recovers cleanly from skipping /customer/brief across dashboard, spec, review, and projects', async () => {
    renderApp('/customer');

    fireEvent.click(screen.getByRole('radio', { name: 'Ищу решение' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), {
      target: { value: 'Теряем заявки из мессенджеров, нужен порядок в обработке' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/login');
    });

    await registerCustomerViaOtp('+79995550101', 'Мария Козлова');

    fireEvent.change(screen.getByLabelText('Чем занимается компания'), {
      target: { value: 'Сервисный центр по ремонту техники' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить заявку' }));

    await waitFor(
      () => {
        expect(window.location.pathname).toBe('/customer/brief');
      },
      { timeout: 5000 },
    );

    // Leave /customer/brief without completing it -> visit /customer/projects
    fireEvent.click(screen.getByRole('link', { name: /Мои проекты/ }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/projects');
    });
    await waitFor(() => {
      expect(screen.getAllByText('Ожидает брифа').length).toBeGreaterThan(0);
    });

    // Click the project row -> opens /customer/dashboard with a direct CTA to /customer/brief
    const projectsRegion = screen.getByRole('region', { name: 'Список проектов' });
    const projectButton = projectsRegion.querySelector('button');
    expect(projectButton).toBeTruthy();
    if (projectButton) fireEvent.click(projectButton);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });
    expect(screen.getByRole('heading', { name: 'Заполните короткий бриф' })).toBeInTheDocument();
    const dashboardBriefLink = screen.getByRole('link', { name: 'Пройти бриф' });
    expect(dashboardBriefLink).toHaveAttribute('href', '/customer/brief');

    // Visit /customer/spec -> also guides directly to /customer/brief
    fireEvent.click(screen.getByRole('link', { name: 'ТЗ' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/spec');
    });
    expect(screen.getByRole('link', { name: 'Пройти бриф' })).toHaveAttribute(
      'href',
      '/customer/brief',
    );

    // Visit /customer/review directly -> shows clean gate instead of empty facts / 409 error
    cleanup();
    renderApp('/customer/review');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Бриф ещё не заполнен' })).toBeInTheDocument();
    });
    const reviewBriefLink = screen.getByRole('link', { name: 'Пройти бриф' });
    expect(reviewBriefLink).toHaveAttribute('href', '/customer/brief');

    // Return to /customer/brief, complete it, and verify review + spec without TOC
    fireEvent.click(reviewBriefLink);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/brief');
    });

    const industrySelect = screen.queryByLabelText('В какой отрасли работает компания?');
    if (industrySelect) {
      fireEvent.change(industrySelect, { target: { value: 'Услуги' } });
      fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
      await waitFor(() => {
        expect(screen.getByRole('radio', { name: 'Каждый день' })).toBeInTheDocument();
      });
    }

    fireEvent.click(screen.getByRole('radio', { name: 'Каждый день' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: 'Работа с клиентами' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Работа с клиентами' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Нет' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: 'Нет' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/Например, сократить обработку заявки/),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/Например, сократить обработку заявки/), {
      target: { value: 'Отвечать каждому клиенту в течение 10 минут' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Проверить информацию' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Проверить информацию' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/review');
    });
    expect(screen.getByText('Результат диагностики')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить и сформировать ТЗ' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/spec');
    });
    expect(screen.getByRole('heading', { name: /Версия 1/ })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Разделы ТЗ' })).not.toBeInTheDocument();
  }, 15_000);

  it('supports direct registration at /customer/login without a landing draft', async () => {
    renderApp('/customer/login');

    // Product mode must not impose demo phone instructions as intro text
    expect(
      screen.getByText('Введите номер телефона для входа или регистрации.'),
    ).toBeInTheDocument();

    await registerCustomerViaOtp('+79995550202', 'Дмитрий Волков');

    // No landing draft -> CompanyContext should allow submitting directly without error
    fireEvent.change(screen.getByLabelText('Какую задачу хотите решить?'), {
      target: { value: 'Автоматизировать обработку заявок на доставку' },
    });
    fireEvent.change(screen.getByLabelText('Сайт компании'), {
      target: { value: 'https://logistik.example' },
    });
    fireEvent.change(screen.getByLabelText('Чем занимается компания'), {
      target: { value: 'Курьерская доставка для интернет-магазинов' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить заявку' }));

    await waitFor(
      () => {
        expect(window.location.pathname).toBe('/customer/brief');
      },
      { timeout: 5000 },
    );

    expect(
      bridge.calls.some(
        (call) =>
          call.method === 'POST' &&
          call.path === '/api/v1/diagnostic/sessions' &&
          call.status === 201,
      ),
    ).toBe(true);

    // Clean product localStorage must NOT contain pre-seeded demo customer '79000000000'
    const stored = JSON.parse(window.localStorage.getItem('podelu-product-demo-v1') || '{}') as {
      clients?: Record<string, string>;
      accounts?: Record<string, unknown>;
    };
    expect(stored.clients?.['79000000000']).toBeUndefined();
    expect(Object.keys(stored.accounts ?? {})).toHaveLength(0);
  });

  it('re-runs enrich/stream when returning to /customer/company and changing website', async () => {
    renderApp('/customer/login');
    await registerCustomerViaOtp('+79995550303', 'Сергей Орлов');

    fireEvent.change(screen.getByLabelText('Сайт компании'), {
      target: { value: 'https://first-site.example' },
    });
    fireEvent.change(screen.getByLabelText('Чем занимается компания'), {
      target: { value: 'Производство упаковочных материалов' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить заявку' }));

    await waitFor(
      () => {
        expect(window.location.pathname).toBe('/customer/brief');
      },
      { timeout: 5000 },
    );

    const firstStreamCalls = bridge.calls.filter(
      (call) => call.method === 'POST' && call.path === '/api/v1/business-profile/me/enrich/stream',
    );
    expect(firstStreamCalls).toHaveLength(1);
    expect(firstStreamCalls[0]?.bodyText).toContain('first-site.example');

    // Click "Назад" from Brief -> back to /customer/company
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/company');
    });

    // Change website and re-submit -> must call PATCH /business-profile/me and enrich/stream again!
    fireEvent.change(screen.getByLabelText('Сайт компании'), {
      target: { value: 'https://second-site.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить заявку' }));

    await waitFor(
      () => {
        expect(window.location.pathname).toBe('/customer/brief');
      },
      { timeout: 5000 },
    );

    const allStreamCalls = bridge.calls.filter(
      (call) => call.method === 'POST' && call.path === '/api/v1/business-profile/me/enrich/stream',
    );
    expect(allStreamCalls).toHaveLength(2);
    expect(allStreamCalls[1]?.bodyText).toContain('second-site.example');
    // Must not create a duplicate diagnostic session when sessionId already exists
    const startSessionCalls = bridge.calls.filter(
      (call) => call.method === 'POST' && call.path === '/api/v1/diagnostic/sessions',
    );
    expect(startSessionCalls).toHaveLength(1);
  });

  it('logs out customer from /customer/settings, revokes refresh token, and clears session state', async () => {
    renderApp('/customer/login');
    await registerCustomerViaOtp('+79995550404', 'Елена Новикова');

    const initialAccess = window.localStorage.getItem(CUSTOMER_TOKEN_KEY);
    const initialRefresh = window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY);
    expect(initialAccess).toBeTruthy();
    expect(initialRefresh).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'Настройки' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/settings');
    });

    // Product settings must NOT show Demo mode card, and MUST show Account & Roles actions
    expect(screen.queryByRole('heading', { name: 'Деморежим' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Кабинет исполнителя' })).toBeInTheDocument();

    const callsBeforeLogout = bridge.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Выйти из аккаунта' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/login');
    });

    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBeNull();
    expect(window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY)).toBeNull();
    expect(
      bridge.calls
        .slice(callsBeforeLogout)
        .some(
          (call) =>
            call.method === 'POST' && call.path === '/api/v1/auth/logout' && call.status === 200,
        ),
    ).toBe(true);

    // Replaying the revoked refresh token against the backend fails with 401
    const replayRes = await app.request('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: initialRefresh }),
    });
    expect(replayRes.status).toBe(401);
  });

  it('redirects a newly registered unverified contractor to /contractor/profile on second login', async () => {
    renderApp('/contractor/login');

    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+79995550505' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/code');
    });

    const firstCode =
      screen.getByRole('status').textContent?.match(/Код подтверждения: (\d{4})/)?.[1] ?? '';
    fireEvent.change(screen.getByLabelText('Код подтверждения'), {
      target: { value: firstCode },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/register');
    });

    fireEvent.change(screen.getByLabelText('ФИО'), { target: { value: 'Алексей Разработчиков' } });
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Согласен на обработку персональных данных' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/profile');
    });
    expect(window.localStorage.getItem(CONTRACTOR_TOKEN_KEY)).toBeTruthy();

    // Visiting /contractor/login while already logged in as draft contractor must go to /contractor/profile, not /contractor/market!
    cleanup();
    renderApp('/contractor/login');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/profile');
    });
  });
});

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
import type { CrawlStreamEvent } from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { createQueryClient } from '@/core/query-client';
import { customerApi } from '@/entities/session';
import { CONTRACTOR_REFRESH_TOKEN_KEY, CONTRACTOR_TOKEN_KEY } from '@/shared/auth/contractor-token';
import { CUSTOMER_REFRESH_TOKEN_KEY, CUSTOMER_TOKEN_KEY } from '@/shared/auth/session-tokens';
import { showcaseDelay } from './ui/diagnosis';

interface RecordedApiCall {
  method: string;
  path: string;
  query: string;
  status: number;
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

function installApiBridge(app: ReturnType<typeof createApp>, crawlFixture?: CrawlStreamEvent[]) {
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

    const requestInit: RequestInit = { method, headers };
    if (body !== undefined && body !== null && method !== 'GET' && method !== 'HEAD') {
      requestInit.body = body;
    }
    if (init?.signal) {
      requestInit.signal = init.signal;
    }

    const mirror = crawlFixture?.find((event) => event.type === 'page');
    const response =
      mirror && url.pathname.endsWith('/crawl-mirror')
        ? Response.json({ page: mirror.page, evidence: [] })
        : await app.request(url.pathname + url.search, requestInit);
    calls.push({
      method,
      path: url.pathname,
      query: url.search,
      status: response.status,
    });
    if (crawlFixture && url.pathname.endsWith('/enrich/stream') && response.ok) {
      const frames = (await response.text()).match(/event: profile_ready[\s\S]*/)?.[0];
      if (!frames) throw new Error('В потоке нет события profile_ready');
      const prefix = crawlFixture
        .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        .join('');
      return new Response(prefix + frames, { headers: response.headers });
    }
    return response;
  });

  return { calls, spy };
}

function renderApp(path: string, { strict = false }: { strict?: boolean } = {}) {
  window.history.replaceState(null, '', path);
  const queryClient = createQueryClient(false);
  const tree = (
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  );
  return { queryClient, ...render(strict ? <StrictMode>{tree}</StrictMode> : tree) };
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

const siteSentence = 'Отгружаем оборудование со склада в день заказа.';
const crawlFixture: CrawlStreamEvent[] = [
  { type: 'status', phase: 'scanning' },
  {
    type: 'page',
    page: {
      url: 'https://sever.example/',
      path: '/',
      host: 'sever.example',
      title: 'Север',
      protocol: 'https',
      status: 'ok',
      blocks: [
        { id: 'title', kind: 'hero', text: 'Компания Север' },
        { id: 'shipping', kind: 'paragraph', text: siteSentence },
      ],
    },
  },
  {
    type: 'evidence',
    evidence: {
      id: 'company',
      fieldKey: 'company',
      blockId: 'title',
      pagePath: '/',
      label: 'Компания',
      value: 'Компания Север',
      confidence: 0.97,
    },
  },
];

function controlCrawlerFrames() {
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  let now = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  return (count: number) => {
    for (let i = 0; i < count; i++) {
      act(() => {
        const pending = [...frames.values()];
        frames.clear();
        now += 16;
        for (const callback of pending) callback(now);
      });
    }
  };
}

it.each([
  [0, 12],
  [6, 6],
  [10, 4],
  [22, 4],
])('budgets the showcase after %i seconds', (elapsed, delay) => {
  expect(showcaseDelay(elapsed * 1000)).toBe(delay * 1000);
});

describe('PoDelu customer & dual-role E2E journey against real API', () => {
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
    vi.useRealTimers();
  });

  it('guards landing against pre-auth API calls and navigates to /customer/login', async () => {
    renderApp('/customer');

    // Verify ProcessSteps and demo case covers are rendered on the landing page
    expect(screen.getByText('Уточняем задачу')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /Интерфейс ·/ }).length).toBeGreaterThanOrEqual(1);

    expect(screen.getAllByRole('radio')).toHaveLength(3);
    fireEvent.click(screen.getByRole('radio', { name: 'Ищу решение' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), {
      target: { value: 'Теряем заявки клиентов из почты и мессенджеров' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/login');
    });
    expect(bridge.calls).toHaveLength(0);
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBeNull();
  });

  it('registers a new customer via PhoneAuth OTP and supports repeated demo customer login', async () => {
    renderApp('/customer');

    // Submit a problem draft on the landing page.
    fireEvent.click(screen.getByRole('radio', { name: 'Ищу решение' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), {
      target: { value: 'Нужна единая система обработки заявок клиентов' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/login');
    });

    // Request OTP for a fresh phone number.
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+7 (999) 111-22-33' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/code');
    });

    const statusBanner = screen.getByRole('status');
    const otpCode = statusBanner.textContent?.match(/Код подтверждения: (\d{4})/)?.[1] ?? '';
    expect(otpCode).toMatch(/^\d{4}$/);

    // Verify OTP -> redirects to name step for new registration.
    fireEvent.change(screen.getByLabelText('Код подтверждения'), {
      target: { value: otpCode },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/name');
    });

    // Complete registration -> saves JWT under customer key and opens company context.
    fireEvent.change(screen.getByLabelText('ФИО'), {
      target: { value: 'Иван Петров' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/company');
    });

    const customerToken = window.localStorage.getItem(CUSTOMER_TOKEN_KEY);
    expect(customerToken).toBeTruthy();
    expect(bridge.calls.map((c) => `${c.method} ${c.path}`)).toEqual(
      expect.arrayContaining([
        'POST /api/v1/auth/otp/request',
        'POST /api/v1/auth/otp/verify',
        'POST /api/v1/auth/otp/complete-registration',
      ]),
    );

    // Clear session and test demo customer login (+79000000000 / 1234) twice back-to-back.
    cleanup();
    window.localStorage.clear();
    renderApp('/customer/login');

    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+7 (900) 000-00-00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/code');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Код подтверждения: 1234');

    fireEvent.change(screen.getByLabelText('Код подтверждения'), {
      target: { value: '1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBeTruthy();

    // Immediately test "Войти в демо" button again within 30s (must not fail with 429/400!).
    cleanup();
    window.localStorage.clear();
    renderApp('/customer/login');

    fireEvent.click(screen.getByRole('link', { name: /Войти в демо/ }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBeTruthy();
  });

  it('runs CompanyContext -> Analysis with <WebCrawlerStage> SSE under React StrictMode and supports Пропустить', async () => {
    stubReducedMotion(false);
    bridge = installApiBridge(app, crawlFixture);
    renderApp('/customer', { strict: true });

    // Start draft and register a fresh customer so we hit /customer/company -> /customer/done.
    fireEvent.click(screen.getByRole('radio', { name: 'Ищу решение' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), {
      target: { value: 'Заявки из чатов теряются, хотим навести порядок в CRM' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/login');
    });

    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+79992223344' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/code');
    });
    const code =
      screen.getByRole('status').textContent?.match(/Код подтверждения: (\d{4})/)?.[1] ?? '';
    fireEvent.change(screen.getByLabelText('Код подтверждения'), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/name');
    });
    fireEvent.change(screen.getByLabelText('ФИО'), { target: { value: 'Ольга Смирнова' } });
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/company');
    });

    // Fill website and business description, then proceed to Analysis (/customer/done).
    fireEvent.change(screen.getByLabelText('Сайт компании'), {
      target: { value: 'https://sever.example' },
    });
    fireEvent.change(screen.getByLabelText('Чем занимается компания'), {
      target: { value: 'Оптовая поставка автозапчастей для СТО' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить заявку' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/done');
    });

    // WebCrawlerStage must be mounted and stream real SSE from /enrich/stream without StrictMode abort errors.
    expect(screen.getByRole('region', { name: 'Веб-краулер' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Wait until diagnostic session creation finishes (draftId -> session.id) and verify Analysis/WebCrawlerStage was NOT remounted back to 'Подключаюсь'
    await waitFor(
      () => {
        expect(
          bridge.calls.some(
            (call) =>
              call.method === 'POST' &&
              call.path === '/api/v1/diagnostic/sessions' &&
              call.status === 201,
          ),
        ).toBe(true);
      },
      { timeout: 10_000 },
    );
    expect(window.location.pathname).toBe('/customer/done');
    expect(screen.queryByText('Подключаюсь')).not.toBeInTheDocument();

    // Clicking "Пропустить" should transition immediately to /customer/brief.
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }));

    await waitFor(
      () => {
        expect(window.location.pathname).toBe('/customer/brief');
      },
      { timeout: 10_000 },
    );

    expect(
      within(screen.getByRole('region', { name: 'Собрано с сайта' })).getByText(/Компания Север/),
    ).toBeInTheDocument();

    expect(
      bridge.calls.some(
        (call) =>
          call.method === 'POST' &&
          call.path === '/api/v1/business-profile/me/enrich/stream' &&
          call.status === 200,
      ),
    ).toBe(true);
    expect(
      bridge.calls.some(
        (call) =>
          call.method === 'POST' &&
          call.path === '/api/v1/diagnostic/sessions' &&
          call.status === 201,
      ),
    ).toBe(true);

    // Back to a completed analysis: the profile survives, but the mirror was only in memory.
    act(() => {
      window.history.pushState(null, '', '/customer/done');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await screen.findByRole('region', { name: 'Фрагмент сайта' });
    expect(bridge.calls.filter((call) => call.path.endsWith('/crawl-mirror'))).toHaveLength(1);
    expect(bridge.calls.filter((call) => call.path.endsWith('/enrich/stream'))).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }));
    expect(await screen.findByRole('region', { name: 'Собрано с сайта' })).toHaveTextContent(
      'Компания Север',
    );
  }, 15_000);

  it.each(['timer', 'button', 'reduced'] as const)(
    'persists the site dossier on the %s path',
    async (exit) => {
      stubReducedMotion(exit === 'reduced');
      bridge = installApiBridge(app, crawlFixture);
      const advanceFrames = controlCrawlerFrames();
      renderApp('/customer/login');
      fireEvent.click(screen.getByRole('link', { name: /Войти в демо/ }));
      fireEvent.click(await screen.findByRole('link', { name: 'Новый проект' }));
      fireEvent.click(await screen.findByRole('radio', { name: 'Ищу решение' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), {
        target: { value: 'Хотим видеть статус каждой отгрузки заказов' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
      fireEvent.change(await screen.findByLabelText('Сайт компании'), {
        target: { value: 'https://sever.example' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Отправить заявку' }));
      if (exit === 'reduced') {
        await screen.findByRole('region', { name: 'Собрано с сайта' });
      } else {
        await waitFor(() => {
          expect(
            bridge.calls.some(
              (call) => call.path === '/api/v1/diagnostic/sessions' && call.status === 201,
            ),
          ).toBe(true);
          expect(
            screen.getByText('Собираем информацию на сайте', { selector: 'li' }),
          ).toHaveAttribute('aria-current', 'step');
        });
        expect(screen.queryByText('Бриф готов.')).toBeNull();
        expect(screen.queryByText('Не нашли на сайте — уточним в брифе')).toBeNull();
        expect(screen.getByRole('button', { name: 'Готовлю бриф…' })).toBeDisabled();
        vi.useFakeTimers({
          toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
        });
        advanceFrames(1300);
        const button = screen.getByRole('button', { name: 'Перейти к брифу' });
        expect(button).toBeEnabled();
        const countdown = () => screen.getByText(/Автопереход к брифу через \d+ с/);
        const initialCount = countdown().textContent;
        const delay = Number(initialCount?.match(/(\d+) с/)?.[1]);
        expect(delay).toBeGreaterThanOrEqual(4);
        expect(delay).toBeLessThanOrEqual(12);
        expect(button).toHaveAttribute('data-auto');
        act(() => vi.advanceTimersByTime(1000));
        expect(countdown().textContent).not.toBe(initialCount);

        if (exit === 'button') {
          const preview = screen.getByRole('region', { name: 'Веб-краулер' });
          fireEvent.click(within(preview).getByRole('radio', { name: /паук.*02/ }));
          expect(button).not.toHaveAttribute('data-auto');
          const paragraph = within(preview).getByText(
            (_, element) => element?.tagName === 'P' && element.textContent === siteSentence,
          );
          fireEvent.click(paragraph);
          advanceFrames(150);
          expect(screen.getByText(/Автопереход отключён/)).toBeInTheDocument();
          expect(button).not.toHaveAttribute('data-auto');
          const dossier = within(screen.getByRole('region', { name: 'Что паук собрал о бизнесе' }));
          expect(dossier.getByText(siteSentence)).toBeInTheDocument();
          act(() => vi.advanceTimersByTime(32_000));
          expect(window.location.pathname).toBe('/customer/done');
          fireEvent.click(button);
        } else {
          act(() => vi.advanceTimersByTime((delay - 3) * 1000));
          expect(window.location.pathname).toBe('/customer/done');
          act(() => vi.advanceTimersByTime(2000));
        }
        vi.useRealTimers();
      }
      expect(window.location.pathname).toBe('/customer/brief');
      const strip = within(screen.getByRole('region', { name: 'Собрано с сайта' }));
      expect(strip.getByText(/Компания Север/)).toBeInTheDocument();
      if (exit === 'button') expect(strip.getByText(/Отгружаем оборудование/)).toBeInTheDocument();
      window.location.hash = 'additional';
      fireEvent(window, new HashChangeEvent('hashchange'));
      const answer = screen.getByLabelText('Дополнительные проблемы (необязательно)');
      fireEvent.change(answer, { target: { value: 'Обновить статусы заказов в личном кабинете' } });
      fireEvent.click(strip.getByRole('button', { name: 'Подробнее' }));
      expect(strip.getByRole('button', { name: 'Свернуть' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      expect(answer).toHaveValue('Обновить статусы заказов в личном кабинете');
    },
    15_000,
  );

  it('does not abort SSE stream under React StrictMode when website and business are empty', async () => {
    renderApp('/customer', { strict: true });

    fireEvent.click(screen.getByRole('radio', { name: 'Ищу решение' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), {
      target: { value: 'Нужно автоматизировать контроль сроков доставки заказов' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/login');
    });

    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+79993334455' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/code');
    });
    const code =
      screen.getByRole('status').textContent?.match(/Код подтверждения: (\d{4})/)?.[1] ?? '';
    fireEvent.change(screen.getByLabelText('Код подтверждения'), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/name');
    });
    fireEvent.change(screen.getByLabelText('ФИО'), { target: { value: 'Павел Морозов' } });
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/company');
    });

    // Leave both website and business empty -> submit -> Analysis runs streamBusinessEnrich synchronously before yielding!
    fireEvent.click(screen.getByRole('button', { name: 'Отправить заявку' }));

    await waitFor(
      () => {
        expect(window.location.pathname).toBe('/customer/brief');
      },
      { timeout: 5000 },
    );

    const streamCalls = bridge.calls.filter(
      (call) => call.path === '/api/v1/business-profile/me/enrich/stream',
    );
    expect(streamCalls).toHaveLength(1);
    expect(streamCalls[0]?.status).toBe(200);
    expect(screen.queryByRole('region', { name: 'Собрано с сайта' })).not.toBeInTheDocument();
  });

  it('completes Brief -> Review -> SolutionChat -> Spec -> Matching -> Exchange -> Favorites -> Notifications -> Chat -> Profile -> Settings', async () => {
    const { queryClient } = renderApp('/customer');

    // 1. Landing -> OTP registration -> CompanyContext -> Analysis -> Brief
    fireEvent.click(screen.getByRole('radio', { name: 'Ищу решение' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), {
      target: {
        value: 'Заявки теряются между почтой и мессенджерами, хотим сократить время ответа',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/login');
    });

    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+79994445566' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/code');
    });
    const code =
      screen.getByRole('status').textContent?.match(/Код подтверждения: (\d{4})/)?.[1] ?? '';
    fireEvent.change(screen.getByLabelText('Код подтверждения'), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/name');
    });
    fireEvent.change(screen.getByLabelText('ФИО'), { target: { value: 'Анна Соколова' } });
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/company');
    });

    fireEvent.change(screen.getByLabelText('Чем занимается компания'), {
      target: { value: 'Оптовые поставки электрооборудования' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить заявку' }));

    await waitFor(
      () => {
        expect(window.location.pathname).toBe('/customer/brief');
      },
      { timeout: 5000 },
    );

    // 2. Step through the Brief wizard (with collapsible "Мой запрос")
    expect(screen.getByText('Мой запрос')).toBeInTheDocument();
    const industrySelect = screen.queryByLabelText('В какой отрасли работает компания?');
    if (industrySelect) {
      fireEvent.change(industrySelect, { target: { value: 'Торговля' } });
      fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
      await waitFor(() => {
        expect(screen.getByRole('radio', { name: 'Каждый день' })).toBeInTheDocument();
      });
    }

    fireEvent.click(screen.getByRole('radio', { name: 'Каждый день' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: 'Продажи' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Продажи' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Да' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: 'Да' }));
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(screen.getByLabelText(/Какую систему используете/)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Какую систему используете/), {
      target: { value: 'amoCRM' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/Например, сократить обработку заявки/),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/Например, сократить обработку заявки/), {
      target: { value: 'Сократить время первого ответа клиенту до 15 минут' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Проверить информацию' })).toBeInTheDocument();
    });

    const briefGate = Promise.withResolvers<void>();
    const sendBrief = customerApi.submitBrief;
    vi.spyOn(customerApi, 'submitBrief')
      .mockRejectedValueOnce(new TypeError('Network error'))
      .mockImplementationOnce(async (...args) => {
        await briefGate.promise;
        return sendBrief(...args);
      });
    const additional = screen.getByPlaceholderText('Каждую проблему начните с новой строки');
    fireEvent.change(additional, { target: { value: 'Не хватает автоматических отчётов' } });
    fireEvent.click(screen.getByRole('button', { name: 'Проверить информацию' }));
    expect(await screen.findByText(/Ответы остались в форме/)).toBeVisible();
    expect(additional).toHaveValue('Не хватает автоматических отчётов');
    fireEvent.change(additional, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Проверить информацию' }));
    expect(await screen.findByRole('button', { name: 'Проверяем ответы…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Назад' })).toBeDisabled();
    briefGate.resolve();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/review');
    });
    expect(bridge.calls.some((call) => call.path.endsWith('/brief') && call.status === 200)).toBe(
      true,
    );
    expect(screen.getByText('Результат диагностики')).toBeInTheDocument();
    expect(screen.getByText('Оценка проекта')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Назад' })).toHaveAttribute('href', '/customer/brief');

    // 3. SolutionChat preview (apply: false) -> apply (apply: true)
    fireEvent.click(screen.getByRole('button', { name: 'Уточнить в чате' }));
    expect(screen.getByRole('region', { name: 'Чат по диагностике' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Предложить вариант без ИИ' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Применить изменения' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Применить изменения' }));
    await waitFor(() => {
      expect(
        screen.getByText('Данные обновлены. Проверьте решение и оценку перед подтверждением.'),
      ).toBeInTheDocument();
    });
    expect(
      bridge.calls.filter((call) => call.path.endsWith('/refine') && call.status === 200),
    ).toHaveLength(2);

    // 4. Generate TZ -> Approve TZ -> unlock matching
    const generate = customerApi.generateTz;
    const generationGate = Promise.withResolvers<void>();
    const requests = vi
      .spyOn(customerApi, 'generateTz')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementationOnce(async (id) => {
        await generationGate.promise;
        await generate(id);
        // A response lost after commit must be recovered from the same session.
        throw new TypeError('Connection reset');
      });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить и сформировать ТЗ' }));
    expect(await screen.findByText(/Не удалось получить ТЗ/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить и сформировать ТЗ' }));
    const busy = await screen.findByRole('button', { name: 'Формируем ТЗ…' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/Не удалось получить ТЗ/)).toBeNull();
    fireEvent.click(busy);
    expect(requests).toHaveBeenCalledTimes(2);
    generationGate.resolve();
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/spec');
    });
    expect(
      bridge.calls.some((call) => call.path.endsWith('/generate-tz') && call.status === 200),
    ).toBe(true);
    expect(screen.getByRole('heading', { name: /Версия 1/ })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Разделы ТЗ' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Контекст компании' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Критерии приёмки' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Примечания'), {
      target: { value: 'Пилот для отдела продаж' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Подтверждаю срок и версию ТЗ/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Утвердить ТЗ и подобрать подрядчиков' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/match');
    });
    expect(
      bridge.calls.some((call) => call.path.endsWith('/approve-tz') && call.status === 200),
    ).toBe(true);

    // 5. Matching recommendations + withHistory toggle
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.path.endsWith('/recommendations') &&
            call.query.includes('withHistory=true') &&
            call.status === 200,
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Открыть профиль' }).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Только по задаче' }));
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.path.endsWith('/recommendations') &&
            call.query.includes('withHistory=false') &&
            call.status === 200,
        ),
      ).toBe(true);
    });

    // Bookmark the first recommended contractor -> persists via PATCH /auth/me
    await screen.findAllByRole('button', { name: 'Открыть профиль' });
    const teamCards = screen.getAllByRole('article');
    const firstCard = teamCards[0];
    expect(firstCard).toBeDefined();
    const firstTeamName = firstCard?.querySelector('h3')?.textContent?.trim() ?? '';
    expect(firstTeamName).toBeTruthy();

    const firstBookmark = screen.getAllByRole('button', { name: 'В избранное' })[0];
    expect(firstBookmark).toBeDefined();
    if (firstBookmark) fireEvent.click(firstBookmark);
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.method === 'PATCH' && call.path === '/api/v1/auth/me' && call.status === 200,
        ),
      ).toBe(true);
    });

    // Select first two contractors to verify the Comparison modal, then keep only the first for invitation
    fireEvent.click(screen.getByRole('checkbox', { name: firstTeamName }));
    const secondTeamName = teamCards[1]?.querySelector('h3')?.textContent?.trim() ?? '';
    if (secondTeamName) {
      fireEvent.click(screen.getByRole('checkbox', { name: secondTeamName }));
      const compareBtn = screen.getByRole('button', { name: 'Сравнить команды' });
      fireEvent.click(compareBtn);
      expect(screen.getByRole('heading', { name: 'Сравнение команд' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Закрыть сравнение' }));
      fireEvent.click(screen.getByRole('checkbox', { name: secondTeamName }));
    }

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить на бирже' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/exchange');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Отправить предложение' }));
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.method === 'POST' && call.path.endsWith('/proposals') && call.status === 201,
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(window.location.hash).toBe('#sent');
    });
    await waitFor(() => {
      expect(screen.getByText('Отправленные предложения')).toBeInTheDocument();
    });

    // 6. Publish to marketplace on #replies
    window.location.hash = 'replies';
    fireEvent(window, new HashChangeEvent('hashchange'));

    const publishButton = await screen.findByRole('button', { name: 'Опубликовать на бирже' });
    fireEvent.click(publishButton);
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить публикацию' }));

    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.method === 'POST' && call.path.endsWith('/marketplace') && call.status === 201,
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getByText('Опубликовано на бирже')).toBeInTheDocument();
    });

    // Pause and re-publish via real backend lifecycle & publish endpoints
    fireEvent.click(screen.getByRole('button', { name: 'Снять с публикации' }));
    fireEvent.click(screen.getByRole('button', { name: 'Снять задание' }));
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.path.endsWith('/marketplace/lifecycle') &&
            call.status === 200,
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Опубликовать на бирже' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Опубликовать на бирже' }));
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить публикацию' }));
    await waitFor(() => {
      expect(screen.getByText('Опубликовано на бирже')).toBeInTheDocument();
    });

    // Have the demo executor submit a real bid and send a chat message so replies, chat, and notifications are backed by live records
    const executorLoginRes = await app.request('/api/v1/auth/login/executor', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'executor@demo.platform.ru',
        password: 'ExecutorDemo2026!',
      }),
    });
    expect(executorLoginRes.status).toBe(200);
    const { token: executorToken } = (await executorLoginRes.json()) as { token: string };

    const marketOrdersRes = await app.request('/api/v1/matching/marketplace/orders', {
      headers: { authorization: `Bearer ${executorToken}` },
    });
    expect(marketOrdersRes.status).toBe(200);
    const { orders: marketOrders } = (await marketOrdersRes.json()) as {
      orders: Array<{ id: string; businessProblem: string }>;
    };
    const publishedOrder = marketOrders.find((item) =>
      item.businessProblem.includes('Заявки теряются'),
    );
    expect(publishedOrder).toBeDefined();

    const bidRes = await app.request(
      `/api/v1/matching/marketplace/orders/${publishedOrder?.id}/bids`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${executorToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          mode: 'estimate',
          proposedCostRub: 460000,
          costType: 'fixed',
          proposedTimelineDays: 35,
          coverLetter: 'Готовы реализовать единую очередь заявок в amoCRM за 5 недель',
          attachedCaseIds: [],
        }),
      },
    );
    expect(bidRes.status).toBe(201);
    const createdBid = (await bidRes.json()) as { id: string; threadId: string };

    const execMsgRes = await app.request(
      `/api/v1/matching/threads/${createdBid.threadId}/messages`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${executorToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ body: 'Добрый день! Уточните число менеджеров отдела продаж.' }),
      },
    );
    expect(execMsgRes.status).toBe(201);

    // Refresh customer queries after out-of-band executor activity (simulating next poll / reload).
    await queryClient.invalidateQueries();

    // Verify the executor's bid shows up on #replies and can be taken into review.
    await waitFor(() => {
      expect(
        screen.getAllByText('Готовы реализовать единую очередь заявок в amoCRM за 5 недель').length,
      ).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Взять на рассмотрение' }));
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.path.endsWith(`/bids/${createdBid.id}/decide`) &&
            call.status === 200,
        ),
      ).toBe(true);
    });

    // 7. Verify contractor appears in /customer/favorites
    fireEvent.click(screen.getByRole('link', { name: /Избранное/ }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/favorites');
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: firstTeamName })).toBeInTheDocument();
    });

    // 8. Verify /customer/notifications loads real notifications (including the bid & chat message) and marks them read
    fireEvent.click(screen.getByRole('link', { name: 'Уведомления' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/notifications');
    });
    const markAllRead = await screen.findByRole('button', { name: 'Прочитать все' });
    fireEvent.click(markAllRead);
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.path === '/api/v1/matching/notifications/read' &&
            call.status === 200,
        ),
      ).toBe(true);
    });

    // 9. Verify /customer/chat renders the real executor message and sends a customer reply
    fireEvent.click(screen.getByRole('link', { name: 'Сообщения' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/chat');
    });
    await waitFor(() => {
      expect(
        screen.getAllByText('Добрый день! Уточните число менеджеров отдела продаж.').length,
      ).toBeGreaterThan(0);
    });
    fireEvent.change(screen.getByPlaceholderText(/Напишите сообщение/), {
      target: { value: 'У нас 12 менеджеров, работаем в amoCRM' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить сообщение' }));
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.path === `/api/v1/matching/threads/${createdBid.threadId}/messages` &&
            call.status === 201,
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getAllByText('У нас 12 менеджеров, работаем в amoCRM').length).toBeGreaterThan(
        0,
      );
    });

    // 10. Verify /customer/projects search/filter and navigation to /customer/dashboard via "Мои проекты"
    fireEvent.click(screen.getByRole('link', { name: /Мои проекты/ }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/projects');
    });
    const projectsRegion = screen.getByRole('region', { name: 'Список проектов' });
    expect(projectsRegion).toBeInTheDocument();

    const searchInput = screen.getByRole('searchbox', { name: 'Поиск проектов' });
    fireEvent.change(searchInput, { target: { value: 'несуществующий проект' } });
    expect(screen.getByText('По этим условиям проектов нет')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));

    const statusSelect = screen.getByRole('combobox', { name: 'Статус проекта' });
    expect(statusSelect).toBeInTheDocument();

    const firstProjectButton = projectsRegion.querySelector('button');
    expect(firstProjectButton).toBeDefined();
    if (firstProjectButton) fireEvent.click(firstProjectButton);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });
    expect(screen.getByText(/Приглашено команд · 1/)).toBeInTheDocument();

    // 11. Verify /customer/profile persists personal & company updates via PATCH /auth/me & PATCH /business-profile/me
    fireEvent.click(screen.getByRole('link', { name: 'Профиль' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/profile');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Изменить личные данные' }));
    fireEvent.change(screen.getByLabelText('Должность'), {
      target: { value: 'Операционный директор' },
    });
    fireEvent.change(screen.getByLabelText('Рабочая почта'), {
      target: { value: 'anna.sokolova@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить данные' }));
    await waitFor(() => {
      expect(screen.getByText('Операционный директор')).toBeInTheDocument();
    });
    expect(screen.getByText('anna.sokolova@example.com')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Изменить компанию|Добавить компанию/ }));
    fireEvent.change(screen.getByLabelText('Название компании'), {
      target: { value: 'ООО «ЭлектроСнаб»' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить компанию' }));
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) =>
            call.method === 'PATCH' &&
            call.path === '/api/v1/business-profile/me' &&
            call.status === 200,
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getByText('ООО «ЭлектроСнаб»')).toBeInTheDocument();
    });

    // 12. Verify /customer/settings toggles preferences via PATCH /auth/me
    fireEvent.click(screen.getByRole('link', { name: 'Настройки' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/settings');
    });
    const muteSwitch = screen.getByRole('switch', { name: 'Счётчик уведомлений' });
    expect(muteSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(muteSwitch);
    await waitFor(() => {
      expect(muteSwitch).toHaveAttribute('aria-checked', 'false');
    });
  }, 15_000);

  it('keeps customer and contractor JWT tokens isolated across dual-role login', async () => {
    // 1. Log in as demo customer
    renderApp('/customer/login');
    fireEvent.click(screen.getByRole('link', { name: /Войти в демо/ }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });
    const customerToken = window.localStorage.getItem(CUSTOMER_TOKEN_KEY);
    expect(customerToken).toBeTruthy();
    expect(window.localStorage.getItem(CONTRACTOR_TOKEN_KEY)).toBeNull();

    // 2. Log in as demo contractor (+79000000001 / 1234) in the same browser storage
    cleanup();
    renderApp('/contractor/login');
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+7 (900) 000-00-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/code');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Код подтверждения: 1234');

    fireEvent.change(screen.getByLabelText('Код подтверждения'), {
      target: { value: '1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/market');
    });

    const contractorToken = window.localStorage.getItem(CONTRACTOR_TOKEN_KEY);
    expect(contractorToken).toBeTruthy();
    expect(contractorToken).not.toBe(customerToken);
    // Customer token must remain intact and untouched!
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBe(customerToken);

    // 3. Re-entering customer dashboard still authenticates as customer with the preserved token
    cleanup();
    renderApp('/customer/dashboard');
    await waitFor(() => {
      expect(
        bridge.calls.some(
          (call) => call.method === 'GET' && call.path === '/api/v1/auth/me' && call.status === 200,
        ),
      ).toBe(true);
    });
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBe(customerToken);
    expect(window.localStorage.getItem(CONTRACTOR_TOKEN_KEY)).toBe(contractorToken);
  });

  it('silently refreshes expired customer JWT via single-flight refresh on reload and mutation', async () => {
    // 1. Log in as demo customer via OTP
    renderApp('/customer/login');
    fireEvent.click(screen.getByRole('link', { name: /Войти в демо/ }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });

    const initialAccess = window.localStorage.getItem(CUSTOMER_TOKEN_KEY);
    const initialRefresh = window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY);
    expect(initialAccess).toBeTruthy();
    expect(initialRefresh).toBeTruthy();

    // 2. Corrupt access JWT while keeping valid refresh token, then reload onto /customer/profile
    cleanup();
    window.localStorage.setItem(CUSTOMER_TOKEN_KEY, 'expired.jwt.token');
    const callsBeforeReload = bridge.calls.length;

    renderApp('/customer/profile');

    await waitFor(() => {
      const editBtn = screen.getByRole('button', { name: 'Изменить личные данные' });
      expect(editBtn).not.toBeDisabled();
    });

    const reloadCalls = bridge.calls.slice(callsBeforeReload);
    const refreshCalls = reloadCalls.filter(
      (call) => call.method === 'POST' && call.path === '/api/v1/auth/refresh',
    );
    expect(refreshCalls).toHaveLength(1);
    expect(refreshCalls[0]?.status).toBe(200);

    const rotatedAccess = window.localStorage.getItem(CUSTOMER_TOKEN_KEY);
    const rotatedRefresh = window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY);
    expect(rotatedAccess).toBeTruthy();
    expect(rotatedAccess).not.toBe('expired.jwt.token');
    expect(rotatedRefresh).toBeTruthy();
    expect(rotatedRefresh).not.toBe(initialRefresh);

    // 3. Expire access JWT again in-place and submit a profile update mutation
    window.localStorage.setItem(CUSTOMER_TOKEN_KEY, 'expired.jwt.token.2');
    const callsBeforePatch = bridge.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Изменить личные данные' }));
    fireEvent.change(screen.getByLabelText('Должность'), {
      target: { value: 'Операционный директор' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить данные' }));

    await waitFor(() => {
      expect(screen.getByText('Изменения сохранены')).toBeInTheDocument();
    });

    const patchCalls = bridge.calls.slice(callsBeforePatch);
    expect(
      patchCalls.filter(
        (call) =>
          call.method === 'POST' && call.path === '/api/v1/auth/refresh' && call.status === 200,
      ),
    ).toHaveLength(1);
    expect(
      patchCalls.some(
        (call) => call.method === 'PATCH' && call.path === '/api/v1/auth/me' && call.status === 200,
      ),
    ).toBe(true);
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).not.toBe('expired.jwt.token.2');
    expect(window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY)).not.toBe(rotatedRefresh);
  });

  it('preserves customer session on /customer landing, skips /customer/login for new requests, and redirects from /customer/login', async () => {
    // 1. Log in as demo customer
    renderApp('/customer/login');
    fireEvent.click(screen.getByRole('link', { name: /Войти в демо/ }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });

    const accessToken = window.localStorage.getItem(CUSTOMER_TOKEN_KEY);
    const refreshToken = window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY);
    expect(accessToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();

    // 2. Exit to /customer landing — header shows "Кабинет" and links back to /customer/dashboard
    cleanup();
    renderApp('/customer');

    const cabinetLink = await screen.findByRole('link', { name: 'Кабинет' });
    expect(cabinetLink).toHaveAttribute('href', '/customer/dashboard');
    fireEvent.click(cabinetLink);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });

    // 3. Return to /customer via "Новый проект" and submit a new task -> straight to /customer/company
    fireEvent.click(screen.getByRole('link', { name: 'Новый проект' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer');
    });
    expect(screen.getByRole('link', { name: 'Кабинет' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Ищу решение' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), {
      target: { value: 'Нужно автоматизировать контроль сроков отгрузки и оповещения клиентов' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/company');
    });
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBe(accessToken);
    expect(window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY)).toBe(refreshToken);

    // 4. Visiting /customer/login directly while already authenticated redirects to /customer/dashboard
    cleanup();
    renderApp('/customer/login');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/customer/dashboard');
    });
  });

  it('persists contractor refresh token, recovers from expired JWT on reload, redirects /contractor/login, and revokes on logout', async () => {
    // 1. Log in as demo contractor (+79000000001 / 1234)
    renderApp('/contractor/login');
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+7 (900) 000-00-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/code');
    });
    fireEvent.change(screen.getByLabelText('Код подтверждения'), {
      target: { value: '1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/market');
    });

    const initialAccess = window.localStorage.getItem(CONTRACTOR_TOKEN_KEY);
    const initialRefresh = window.localStorage.getItem(CONTRACTOR_REFRESH_TOKEN_KEY);
    expect(initialAccess).toBeTruthy();
    expect(initialRefresh).toBeTruthy();

    // 2. Visiting /contractor preserves session with "Кабинет", and /contractor/login redirects to market
    cleanup();
    renderApp('/contractor');
    const contractorCabinet = await screen.findByRole('link', { name: 'Кабинет' });
    expect(contractorCabinet).toHaveAttribute('href', '/contractor/market');

    cleanup();
    renderApp('/contractor/login');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/market');
    });

    // 3. Expire contractor access token while keeping valid refresh token, reload onto /contractor/settings
    cleanup();
    window.localStorage.setItem(CONTRACTOR_TOKEN_KEY, 'expired.contractor.jwt');
    const callsBeforeReload = bridge.calls.length;

    renderApp('/contractor/settings');

    const logoutButton = await screen.findByRole('button', { name: 'Выйти' });
    await waitFor(() => {
      const refreshCalls = bridge.calls
        .slice(callsBeforeReload)
        .filter((call) => call.method === 'POST' && call.path === '/api/v1/auth/refresh');
      expect(refreshCalls).toHaveLength(1);
      expect(refreshCalls[0]?.status).toBe(200);
      expect(window.localStorage.getItem(CONTRACTOR_TOKEN_KEY)).not.toBe('expired.contractor.jwt');
    });

    const rotatedRefresh = window.localStorage.getItem(CONTRACTOR_REFRESH_TOKEN_KEY);
    expect(rotatedRefresh).toBeTruthy();
    expect(rotatedRefresh).not.toBe(initialRefresh);

    // 4. Logout revokes refresh token via POST /api/v1/auth/logout and clears both tokens
    const callsBeforeLogout = bridge.calls.length;
    fireEvent.click(logoutButton);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/contractor/login');
    });
    expect(window.localStorage.getItem(CONTRACTOR_TOKEN_KEY)).toBeNull();
    expect(window.localStorage.getItem(CONTRACTOR_REFRESH_TOKEN_KEY)).toBeNull();

    const logoutCalls = bridge.calls.slice(callsBeforeLogout);
    expect(
      logoutCalls.some(
        (call) =>
          call.method === 'POST' && call.path === '/api/v1/auth/logout' && call.status === 200,
      ),
    ).toBe(true);

    // 5. Replaying the revoked refresh token directly against the backend fails with 401
    const replayRes = await app.request('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: rotatedRefresh }),
    });
    expect(replayRes.status).toBe(401);
  });
});

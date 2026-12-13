import type { CollaborationProposal, ContractorSummary, MatchedContractorItem } from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { CustomerApiError, customerApi, DemoProvider, type DemoState } from '@/entities/session';
import { clearCustomerTokens, setCustomerToken } from '@/shared/auth/session-tokens';
import { NavigationMode } from '@/shared/routing/navigation';
import { RouterProvider, usePathname } from '@/shared/routing/next-compat';
import { CustomerProject } from './project';

const userId = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const storageKey = 'podelu-product-demo-v1';
type Recommendations = Awaited<ReturnType<typeof customerApi.recommendations>>;

function contractor(id: string, name: string): ContractorSummary {
  return {
    id,
    name,
    headline: 'Внедрение CRM',
    organizationType: 'studio',
    description: 'Интегрирует CRM с учётными системами.',
    city: 'Казань',
    services: ['Интеграция'],
    competencies: ['CRM'],
    industries: ['Торговля'],
    supportedApproaches: ['custom_development'],
    systemsStack: ['1С'],
    verifiedResultsSummary: [],
    reputationScore: 0,
    completedPilotsCount: 0,
    verificationStatus: 'verified_company',
    typicalBudgetRangeLabel: '',
    typicalTimelineLabel: '',
    cases: [],
  };
}

function catalogueEntry(profile: ContractorSummary): MatchedContractorItem {
  return {
    contractor: profile,
    relevanceScore: 50,
    matchArguments: ['Профиль из каталога'],
    relevantCases: [],
    existingProposalId: null,
    existingProposalStatus: null,
  };
}

function recommendation(
  profile: ContractorSummary,
  baseRank: number,
  historyRank: number,
): Recommendations['contractors'][number] {
  return {
    profile,
    id: profile.id,
    name: profile.name,
    about: profile.description,
    level: 'Пока нет сделок',
    directions: profile.services,
    technologies: profile.systemsStack,
    skills: profile.competencies,
    details: '',
    verified: true,
    compatibility: 82,
    score: 81,
    baseRank,
    historyRank,
    historyAdjustment: baseRank - historyRank,
    reasons: ['Опыт интеграции CRM'],
    verifiedCases: [],
    results: [],
    demo: false,
    industry: null,
    kind: null,
  };
}

function mockCustomerApi(proposals: CollaborationProposal[] = []) {
  setCustomerToken('test-token');
  vi.spyOn(customerApi, 'me').mockResolvedValue({
    id: userId,
    email: 'test@example.com',
    phone: '+79990001122',
    fullName: 'Заказчик проекта',
    isDemo: false,
    createdAt: '',
    role: 'customer',
    customerProfile: {
      companyName: 'Компания заказчика',
      companyWebsite: null,
      businessDescription: null,
      position: null,
      industry: null,
      businessGoal: null,
    },
  });
  vi.spyOn(customerApi, 'businessProfile').mockResolvedValue({
    profile: null,
    member: null,
    systems: [],
    documents: [],
    requests: [],
    recentInteractions: [],
  });
  vi.spyOn(customerApi, 'listSessions').mockResolvedValue({ sessions: [] });
  vi.spyOn(customerApi, 'marketplace').mockResolvedValue({ order: null, bids: [], threads: [] });
  vi.spyOn(customerApi, 'proposals').mockResolvedValue({ proposals });
  vi.spyOn(customerApi, 'collaborationOverview').mockResolvedValue({
    sessionId,
    projectTitle: 'Интеграция CRM',
    currentTzVersion: 1,
    allowedDealFormat: 'any',
    publicationLifecycle: 'draft',
    primaryContractorId: null,
    activeDealId: null,
    attentionCount: 0,
    interactions: [],
    statusHistory: [],
  });
  vi.spyOn(customerApi, 'notifications').mockResolvedValue({
    notifications: [],
    unreadCount: 0,
    notificationsMuted: false,
  });
}

function ProjectRoute() {
  const path = usePathname();
  return (
    <CustomerProject screen={path === '/customer/exchange' ? 'client-exchange' : 'client-match'} />
  );
}

function renderMatch(mode: 'product' | 'viewer' = 'product', picked: string[] = []) {
  const key = mode === 'product' ? storageKey : 'podelu-match-viewer-test';
  const customer: DemoState['customer'] = {
    userId,
    sessionId,
    onboardingDraftId: 'test-draft',
    draftId: 'test-draft',
    problem: 'Интегрировать CRM и подготовить отчётность.',
    version: '1',
    approval: '1',
    picked,
  };
  window.localStorage.setItem(key, JSON.stringify({ customer }));
  window.history.replaceState(null, '', '/customer/match');
  render(
    <QueryClientProvider client={createQueryClient(false)}>
      <NavigationMode.Provider value={mode}>
        <RouterProvider>
          <DemoProvider storageKey={key}>
            <ProjectRoute />
          </DemoProvider>
        </RouterProvider>
      </NavigationMode.Provider>
    </QueryClientProvider>,
  );
}

function modeButton(withHistory: boolean) {
  return screen.getByRole('button', {
    name: withHistory ? 'С учётом истории' : 'Только по задаче',
  });
}

const continueToExchange = () => screen.getByRole('button', { name: 'Продолжить на бирже' });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearCustomerTokens();
  window.localStorage.clear();
});

describe('Карточки подбора подрядчиков', () => {
  it('показывает загрузку и порядок ответа API для каждого режима', async () => {
    mockCustomerApi();
    vi.spyOn(customerApi, 'catalogue').mockResolvedValue({ contractors: [] });
    const history = Promise.withResolvers<Recommendations>();
    const task = Promise.withResolvers<Recommendations>();
    const request = vi
      .spyOn(customerApi, 'recommendations')
      .mockImplementation((_, withHistory) => (withHistory ? history.promise : task.promise));
    const first = recommendation(contractor('first', 'Команда с историей'), 2, 1);
    const second = {
      ...recommendation(contractor('second', 'Команда по задаче'), 1, 2),
      verified: false,
      demo: true,
    };
    renderMatch();

    expect(screen.getByRole('status')).toHaveTextContent('Подбираем команды');
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(continueToExchange()).toBeDisabled();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    await waitFor(() => expect(request).toHaveBeenCalledWith(sessionId, true));
    history.resolve({ withHistory: true, tzVersion: 1, contractors: [first, second] });
    await screen.findByRole('heading', { name: first.name });
    expect(screen.getAllByRole('article')[0]).toHaveTextContent(first.name);
    fireEvent.click(screen.getByRole('checkbox', { name: first.name }));
    fireEvent.click(screen.getByRole('button', { name: 'Фильтры' }));
    const industry = screen.getByRole('combobox', { name: 'Отрасль' });
    fireEvent.change(industry, { target: { value: 'Торговля' } });

    fireEvent.click(modeButton(false));
    expect(modeButton(false)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Подбираем команды');
    expect(industry).toHaveValue('Торговля');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    await waitFor(() => expect(request).toHaveBeenCalledWith(sessionId, false));
    task.resolve({ withHistory: false, tzVersion: 1, contractors: [second, first] });
    await screen.findByRole('heading', { name: second.name });
    expect(screen.getAllByRole('article')[0]).toHaveTextContent(second.name);
    expect(screen.getByRole('checkbox', { name: first.name })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: second.name }));
    fireEvent.click(screen.getByRole('button', { name: 'Сравнить команды' }));
    expect(screen.getByRole('dialog', { name: 'Сравнение команд' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть сравнение' }));

    fireEvent.click(modeButton(true));
    expect(screen.getAllByRole('article')[0]).toHaveTextContent(first.name);
    expect(modeButton(true)).toHaveAttribute('aria-pressed', 'true');
  });

  it('при пустом подборе ждёт каталог, исключает приглашённых и сохраняет поиск между режимами', async () => {
    const invited = contractor('invited', 'Приглашённая команда');
    const available = contractor('available', 'Команда из каталога');
    mockCustomerApi([{ contractorId: invited.id } as CollaborationProposal]);
    const catalogue = Promise.withResolvers<Awaited<ReturnType<typeof customerApi.catalogue>>>();
    vi.spyOn(customerApi, 'catalogue').mockReturnValue(catalogue.promise);
    const request = vi
      .spyOn(customerApi, 'recommendations')
      .mockImplementation(async (_, withHistory) => ({
        withHistory,
        tzVersion: 1,
        contractors: [],
      }));
    renderMatch();
    await waitFor(() => expect(request).toHaveBeenCalledWith(sessionId, true));
    expect(screen.getByRole('status')).toHaveTextContent('Подбираем команды');
    expect(screen.queryByText('Демо-пример')).not.toBeInTheDocument();

    catalogue.resolve({ contractors: [catalogueEntry(invited), catalogueEntry(available)] });
    const article = await screen.findByRole('article');
    expect(article).toHaveTextContent(available.name);
    expect(article).toHaveTextContent('Из каталога');
    expect(within(article).queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: invited.name })).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'другая команда' } });
    fireEvent.click(modeButton(false));
    await screen.findByText('Нет совпадений');
    expect(screen.getByRole('searchbox')).toHaveValue('другая команда');
    expect(screen.queryByText('Демо-пример')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    fireEvent.click(screen.getByRole('checkbox', { name: available.name }));
    fireEvent.click(continueToExchange());
    expect(window.location.pathname).toBe('/customer/exchange');
    expect(screen.getByRole('button', { name: 'Отправить предложение' })).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(storageKey) ?? '{}').customer.picked).toEqual([
      available.id,
    ]);
  });

  it('показывает запасные примеры в обоих режимах и исключает их из отправки', async () => {
    mockCustomerApi();
    vi.spyOn(customerApi, 'catalogue').mockResolvedValue({ contractors: [] });
    vi.spyOn(customerApi, 'recommendations').mockImplementation(async (_, withHistory) => ({
      withHistory,
      tzVersion: 1,
      contractors: [],
    }));
    const profile = vi.spyOn(customerApi, 'contractor');
    const cases = vi.spyOn(customerApi, 'contractorCases');
    const send = vi.spyOn(customerApi, 'sendProposals');
    renderMatch('product', ['matching-example-contour']);

    const title = await screen.findByRole('heading', { name: 'Команда по CRM' });
    const card = title.closest('article');
    if (!card) throw new Error('Заголовок примера должен находиться внутри карточки');
    const article = within(card);
    expect(article.getByText('Демо-пример')).toBeInTheDocument();
    expect(article.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(article.queryByRole('button', { name: 'В избранное' })).not.toBeInTheDocument();
    fireEvent.click(article.getByRole('button', { name: 'Открыть профиль' }));
    const dialog = screen.getByRole('dialog', { name: 'Команда по CRM' });
    expect(within(dialog).getByText('Демо-пример')).toBeInTheDocument();
    expect(profile).not.toHaveBeenCalled();
    expect(cases).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }));

    fireEvent.click(modeButton(false));
    await screen.findByRole('heading', { name: 'Команда по CRM' });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(continueToExchange());
    expect(window.location.pathname).toBe('/customer/exchange');
    expect(screen.queryByRole('button', { name: 'Отправить предложение' })).not.toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });

  it('не предлагает пригласить команды из каталога, исключённые условиями ТЗ', async () => {
    mockCustomerApi();
    const unavailable = contractor('busy', 'Занятая команда');
    vi.spyOn(customerApi, 'catalogue').mockResolvedValue({
      contractors: [catalogueEntry(unavailable)],
    });
    vi.spyOn(customerApi, 'recommendations').mockImplementation(async (_, withHistory) => ({
      withHistory,
      tzVersion: 1,
      contractors: [],
      examples: [{ key: 'contour', name: 'Команда по CRM' }],
    }));
    renderMatch();
    for (const history of [true, false]) {
      fireEvent.click(modeButton(history));
      await screen.findByRole('heading', { name: 'Команда по CRM' });
      expect(screen.getAllByRole('article')).toHaveLength(1);
      expect(screen.queryByRole('heading', { name: unavailable.name })).toBeNull();
      expect(screen.queryByRole('checkbox')).toBeNull();
    }
  });

  it('показывает ошибку подбора и повторяет запрос выбранного режима', async () => {
    mockCustomerApi();
    vi.spyOn(customerApi, 'catalogue').mockResolvedValue({ contractors: [] });
    const request = vi
      .spyOn(customerApi, 'recommendations')
      .mockResolvedValueOnce({ withHistory: true, tzVersion: 1, contractors: [] })
      .mockRejectedValueOnce(new CustomerApiError('Сервис подбора недоступен', 503))
      .mockResolvedValue({ withHistory: false, tzVersion: 1, contractors: [] });
    renderMatch();

    await screen.findByRole('heading', { name: 'Команда по CRM' });
    fireEvent.click(modeButton(false));
    expect(await screen.findByRole('alert')).toHaveTextContent('Сервис подбора недоступен');
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByRole('heading', { name: 'Команда по CRM' });
    expect(request.mock.calls).toEqual([
      [sessionId, true],
      [sessionId, false],
      [sessionId, false],
    ]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('в демо показывает локальные команды в обоих режимах без вызова API', () => {
    const request = vi.spyOn(customerApi, 'recommendations');
    const catalogue = vi.spyOn(customerApi, 'catalogue');
    renderMatch('viewer');
    expect(screen.getByRole('heading', { name: 'ООО «Контур Процессов»' })).toBeInTheDocument();
    fireEvent.click(modeButton(false));
    expect(modeButton(false)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Учитываем только соответствие задаче.')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'ООО «Контур Процессов»' })).toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
    expect(catalogue).not.toHaveBeenCalled();
  });

  it('в product без авторизации предлагает вход и примеры без отправки', () => {
    const request = vi.spyOn(customerApi, 'recommendations');
    const catalogue = vi.spyOn(customerApi, 'catalogue');
    renderMatch();
    expect(screen.getByRole('link', { name: 'Войти, чтобы подобрать команды' })).toHaveAttribute(
      'href',
      '/customer/login',
    );
    fireEvent.click(modeButton(false));
    expect(screen.getByRole('heading', { name: 'Команда по CRM' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
    expect(catalogue).not.toHaveBeenCalled();
  });
});

// @role исполнитель
// biome-ignore-all lint/a11y/noNoninteractiveTabindex: the scrollable results region is focusable for keyboard scrolling

import { useContext, useState } from 'react';
import {
  type Order,
  orderFromMarketplace,
  orderSpec,
  providerCatalog,
  providerMarketOrders,
} from '@/entities/order';
import { useGetOrdersQuery } from '@/entities/order/client';
import {
  contractorApi,
  contractorErrorMessage,
  contractorInvite,
  contractorProjectView,
  contractorReply,
  contractorThreadMessages,
  invitationHistory,
  mayDiscuss,
  negotiating,
  offersFromDeals,
  publication,
  publicProfile,
  threadForOrder,
  useContractorConnection,
  useContractorProjectQuery,
  useContractorRemote,
  useContractorWorkspace,
  useDemo,
} from '@/entities/session';
import { NavigationMode, useNavigate, useScreenPath } from '@/shared/routing/navigation';
import { Link } from '@/shared/routing/next-compat';
import type { ContractorStep } from '@/shared/routing/routes';
import { Form, field, str, strings, type Values } from '@/shared/ui/form';
import { ArrowRight, Bookmark, ChevronDown, Search } from '@/shared/ui/icons';
import { EmptyState } from '@/shared/ui/illustration';
import { Badge, Button } from '@/shared/ui/kit';
import { SelectField } from '@/shared/ui/select-field';
import { Inbox, Notifications, ReplyHistory } from '@/widgets/negotiation';
import { Action, Card, Frame } from './cabinet';
import ui from './cabinet.module.css';
import { ProjectFlow } from './project-flow';

type Filters = Record<string, string>;

function trackOrderEdges(list: HTMLDivElement | null) {
  if (!list) return;
  const update = () => {
    const remaining = list.scrollHeight - list.clientHeight - list.scrollTop;
    list.style.setProperty('--fade-top', Math.min(48, Math.max(0, list.scrollTop)) + 'px');
    list.style.setProperty('--fade-bottom', Math.min(48, Math.max(0, remaining)) + 'px');
  };
  const observer = new ResizeObserver(update);
  observer.observe(list);
  if (list.firstElementChild) observer.observe(list.firstElementChild);
  list.addEventListener('scroll', update, { passive: true });
  update();
  return () => {
    observer.disconnect();
    list.removeEventListener('scroll', update);
  };
}

function MarketFilters({
  values,
  change,
  industries,
}: {
  industries: string[];
  values: Filters;
  change: (next: Filters) => void;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const bind = (name: string) => ({
    name,
    value: values[name] ?? '',
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      change({ ...values, [name]: event.target.value }),
  });
  const select = (name: string, label: string, options: readonly string[], all: string) => (
    // biome-ignore lint/a11y/noLabelWithoutControl: the label wraps the SelectField rendered below
    <label>
      {label}
      <SelectField {...bind(name)}>
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </SelectField>
    </label>
  );
  const count = ['solution', 'service', 'budget', 'weeks'].filter((key) => values[key]).length;
  const extra = count + Number(Boolean(values.industry)) + Number(Boolean(values.technology));
  return (
    <form
      data-open={filtersOpen}
      className={ui.filters}
      aria-label="Фильтры заказов"
      onSubmit={(event) => event.preventDefault()}
    >
      <label className={ui.search}>
        <Search size={20} aria-hidden />
        <input
          type="search"
          aria-label="Поиск по заказам"
          placeholder="Поиск по заказам"
          {...bind('query')}
        />
      </label>
      <button
        type="button"
        className={ui.mobileToggle}
        aria-expanded={filtersOpen}
        onClick={() => setFiltersOpen(!filtersOpen)}
      >
        Фильтры{extra > 0 ? ` · ${extra}` : ''}
        <ChevronDown size={18} />
      </button>
      {select('industry', 'Отрасль', industries, 'Все отрасли')}
      {select('technology', 'Технология', providerCatalog.technologies, 'Все технологии')}
      <details>
        <summary>
          Ещё фильтры{count > 0 && ' · ' + count}
          <ChevronDown size={18} />
        </summary>
        {select('solution', 'Тип решения', providerCatalog.solutions, 'Все решения')}
        {select('service', 'Услуга', providerCatalog.services, 'Все услуги')}
        <label>
          Бюджет до, ₽
          <input type="number" min="1" placeholder="Без ограничений" {...bind('budget')} />
        </label>
        <label>
          Срок до, недель
          <input type="number" min="1" placeholder="Без ограничений" {...bind('weeks')} />
        </label>
      </details>
      {Object.values(values).some(Boolean) && (
        <Button variant="ghost" size="sm" onClick={() => change({})}>
          Сбросить фильтры
        </Button>
      )}
    </form>
  );
}

export function OrderFlow({ screen }: { screen: string }) {
  const { state, account, update, refreshContractor } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const navigate = useNavigate();
  const path = useScreenPath();
  const backend = useContractorConnection();
  const { data: workspace } = useContractorWorkspace(!!backend);
  const { data, isFetching, isError, refetch } = useGetOrdersQuery(undefined, {
    skip: screen !== 'provider-market',
    showcase: Boolean(state.showcaseProjects),
  });
  const [filters, setFilters] = useState<Record<string, string>>({});
  const canBid = account?.verification === 'approved';
  const publicCases = account ? (publicProfile(account)?.cases ?? []) : [];
  const invites = backend
    ? (workspace?.proposals.proposals.map(contractorInvite) ?? [])
    : state.invites.filter((invite) => invite.recipient === account?.identity);
  const published = publication(state);
  const catalog = isDemoUi ? (data ?? providerMarketOrders) : (data ?? []);
  const available: readonly Order[] = published ? [published, ...catalog] : catalog;
  const responses = backend
    ? Object.fromEntries(
        (workspace?.bids.bids ?? []).map((bid) => [bid.orderId, contractorReply(bid)]),
      )
    : (account?.responses ?? {});
  const bidIds = Object.fromEntries(
    (workspace?.bids.bids ?? []).map((bid) => [bid.orderId, bid.id]),
  );
  const proposalIds = Object.fromEntries(
    (workspace?.proposals.proposals ?? []).map((item) => [
      item.proposal.sessionId,
      item.proposal.id,
    ]),
  );
  const dealProjects =
    backend && workspace ? offersFromDeals(workspace.deals.deals) : (account?.projects ?? {});
  const hasProjects = Object.keys(dealProjects).length > 0;
  const hasThreads = backend
    ? (workspace?.threads.threads.length ?? 0) > 0
    : Object.keys(account?.threads ?? {}).length > 0;
  const find = (id: string) => {
    const invite = invites.find((order) => order.id === id);
    if (published?.id === id && invite?.version !== published.version) return published;
    const known = invite ?? available.find((order) => order.id === id) ?? account?.orders?.[id];
    if (known) return known;
    const listing = workspace?.marketplace.orders.find(
      (item) => item.id === id || item.sessionId === id,
    );
    if (listing) return orderFromMarketplace(listing);
    const deal = workspace?.deals.deals.find(
      (item) => item.sessionId === id || item.sourceOrderId === id || item.threadId === id,
    );
    if (deal)
      return {
        id: deal.sourceOrderId ?? deal.sessionId,
        title: deal.projectTitle,
        industry: '',
        problem: deal.agreedTzSnapshot.executiveSummary,
        summary: deal.expectedResultSummary,
        spec: orderSpec(deal.agreedTzSnapshot),
        budget: deal.agreedCostRub,
        weeks: Math.max(1, Math.round(deal.agreedTimelineDays / 7)),
      } satisfies Order;
    const bid = workspace?.bids.bids.find((item) => item.orderId === id || item.threadId === id);
    if (bid)
      return {
        id: bid.orderId,
        title: bid.orderTitle,
        industry: '',
        problem: bid.coverLetter ?? '',
        summary: bid.proposedTimelineLabel ?? '',
        spec: '',
        budget: bid.proposedCostRub ?? undefined,
        weeks: bid.proposedTimelineDays
          ? Math.max(1, Math.round(bid.proposedTimelineDays / 7))
          : undefined,
      } satisfies Order;
    return undefined;
  };
  const order = find(state.orderId ?? available[0]?.id ?? invites[0]?.id ?? '');
  const invite = invites.find((item) => item.id === order?.id);
  const project = order && dealProjects[order.id];
  const threadEntry =
    backend && order && workspace ? threadForOrder(workspace.threads.threads, order.id) : undefined;
  const canDiscuss = !!(
    account &&
    order &&
    (catalog.some((o) => o.id === order.id) ||
      mayDiscuss(state, account, order.id) ||
      (backend && (project || threadEntry || proposalIds[order.id])))
  );
  const canStart = !!(
    order &&
    account &&
    (catalog.some((o) => o.id === order.id) ||
      state.selections?.[order.id] === account.identity ||
      dealProjects[order.id] ||
      (backend && (threadEntry || proposalIds[order.id])))
  );
  const response = order && responses[order.id];
  const thread =
    order &&
    (backend
      ? threadEntry
        ? contractorThreadMessages(threadEntry)
        : undefined
      : account?.threads[order.id]);
  const projectQuery = useContractorProjectQuery(backend ? workspace : undefined, order?.id ?? '');
  const remote = useContractorRemote(projectQuery.data);
  const view =
    backend && account && projectQuery.data
      ? contractorProjectView(account, projectQuery.data)
      : undefined;
  const team =
    view?.team ??
    (account ? { ...account, projects: { ...account.projects, ...dealProjects } } : account);
  const liveProject = view?.project ?? project;
  const go = (id: ContractorStep, nextOrder?: Order) => {
    if (nextOrder)
      update((draft) => {
        draft.orderId = nextOrder.id;
      });
    navigate(`provider-${id}`);
  };
  const openThread = (target: Order) => {
    if (invites.find((entry) => entry.id === target.id)?.status === 'Отклонено') return;
    const existingThread = backend
      ? Boolean(workspace && threadForOrder(workspace.threads.threads, target.id))
      : Boolean(account?.threads[target.id]);
    if (!canBid && !existingThread && !dealProjects[target.id]) return;
    if (backend) {
      go('chat', target);
      return;
    }
    update((draft) => {
      if (!draft.active) return;
      const a = draft.accounts[draft.active];
      a.orders ??= {};
      a.orders[target.id] ??= target;
      a.threads[target.id] ??= [];
      const entry = a.responses[target.id];
      if (entry && ['Отправлен', 'На рассмотрении'].includes(entry.status))
        entry.status = 'В обсуждении';
      const incoming = draft.invites.find(
        (entry) => entry.id === target.id && entry.recipient === a.identity,
      );
      if (incoming?.status === 'Новое') incoming.status = 'В обсуждении';
      draft.orderId = target.id;
    });
    go('chat');
  };
  async function withdrawBid(id: string) {
    const bidId = bidIds[id];
    if (backend) {
      if (!bidId) return;
      try {
        await contractorApi.withdrawBid(bidId);
        await refreshContractor();
      } catch {
        /* The card shows the current backend state after refresh. */
      }
      return;
    }
    update((draft) => {
      if (!draft.active) return;
      const a = draft.accounts[draft.active];
      a.responses[id].status = 'Отозван';
      const entry = draft.invites.find(
        (candidate) => candidate.id === id && candidate.recipient === a.identity,
      );
      if (entry && entry.status !== 'Отклонено')
        entry.status = a.threads[id] ? 'В обсуждении' : 'Новое';
    });
  }
  async function declineInvite(target: Order) {
    const proposalId = proposalIds[target.id];
    if (backend) {
      if (!proposalId) return;
      try {
        await contractorApi.respondProposal(proposalId, {
          action: 'decline',
          reason: 'Исполнитель отклонил предложение',
        });
        await refreshContractor();
      } catch {
        /* The refreshed invite list shows the server state. */
      }
      go('invites');
      return;
    }
    update((draft) => {
      const entry = draft.invites.find(
        (item) => item.id === target.id && item.recipient === account?.identity,
      );
      if (entry) entry.status = 'Отклонено';
      if (draft.active) {
        const reply = draft.accounts[draft.active].responses[target.id];
        if (reply) reply.status = 'Отозван';
      }
    });
    go('invites');
  }
  async function submitResponse(target: Order, v: Values) {
    if (
      ![v.amount, v.weeks].every(
        (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0,
      )
    )
      return 'Укажите стоимость и срок целыми числами больше нуля';
    const selected = Array.isArray(v.cases) ? v.cases : [];
    if (selected.some((title) => !publicCases.some((c) => c.title === title)))
      return 'Обновите выбор кейсов. Один из них больше не опубликован.';
    if (!backend) return '';
    const amount = Number(v.amount);
    const weeks = Number(v.weeks);
    const letter = str(v, 'letter') || null;
    const attachedCaseIds = selected
      .map((title) => account?.cases.find((item) => item.fields.title === title)?.id)
      .filter((id): id is string => !!id)
      .slice(0, 5);
    try {
      const proposalId = proposalIds[target.id];
      if (proposalId) {
        await contractorApi.respondProposal(proposalId, {
          action: 'counter_offer',
          proposedCostRub: amount,
          proposedTimelineLabel: weeks + ' нед.',
          message: letter ?? undefined,
        });
      } else {
        await contractorApi.submitBid(target.id, {
          mode: 'estimate',
          priceOption: 'exact',
          proposedCostRub: amount,
          costType: v.pricing === 'Предварительная' ? 'preliminary' : 'fixed',
          timelineOption: 'days',
          proposedTimelineDays: weeks * 7,
          proposedTimelineLabel: weeks + ' нед.',
          coverLetter: letter,
          attachedCaseIds,
        });
      }
      await refreshContractor();
      go(proposalId ? 'invites' : 'replies');
    } catch (error) {
      return contractorErrorMessage(error);
    }
  }
  const tabs = (
    <nav className={ui.tabs} aria-label="Источники заказов">
      <Action to="provider-market">
        <span className={ui.longTab}>Открытая биржа</span>
        <span className={ui.shortTab}>Биржа</span>
      </Action>
      <Action to="provider-invites">
        <span className={ui.longTab}>Предложения сотрудничества</span>
        <span className={ui.shortTab}>Приглашения</span>
        {invites.filter((item) => item.status === 'Новое').length
          ? ' · ' + invites.filter((item) => item.status === 'Новое').length
          : ''}
      </Action>
      <Action to="provider-replies">
        <span className={ui.longTab}>Мои отклики</span>
        <span className={ui.shortTab}>Отклики</span>
      </Action>
    </nav>
  );
  const frame = (title: string, body: React.ReactNode) => <Frame title={title}>{body}</Frame>;
  const respond = (item: Order) => {
    if (!account)
      return (
        <Link
          className={ui.mainLink}
          href={path('provider-login') + '?respond=' + encodeURIComponent(item.id)}
        >
          Откликнуться
        </Link>
      );
    const sent = responses[item.id];
    if (dealProjects[item.id] || (sent && sent.status !== 'Отозван')) return null;
    return (
      <Button
        onClick={() =>
          go(!account.company ? 'profile' : canBid ? 'response' : 'verification', item)
        }
      >
        {account.verification === 'pending' ? 'Статус проверки' : 'Откликнуться'}
      </Button>
    );
  };
  const verificationNotice =
    account && !canBid ? (
      <div role="status" className={ui.orderNote}>
        <strong>
          {account.verification === 'suspended'
            ? 'Допуск к новым откликам приостановлен'
            : account.verification === 'pending'
              ? 'Юридические данные на проверке'
              : 'Подача новых откликов откроется после проверки'}
        </strong>
        <p>
          Доступ к текущим проектам, сделкам и перепискам сохранён. Новые отклики откроются после
          решения менеджера.
        </p>
        <Action to="provider-verification">Статус проверки</Action>
      </div>
    ) : null;
  const access =
    account?.verification === 'suspended' ? (
      <Card title="Допуск приостановлен">
        <Action to="provider-verification">Посмотреть причину</Action>
      </Card>
    ) : account?.verification === 'pending' ? (
      <Card title="Анкета на проверке">
        <p>После проверки реквизитов вы сможете отправлять отклики и обсуждать заказы.</p>
        <Action to="provider-verification">Посмотреть статус</Action>
      </Card>
    ) : (
      <Card title="Отклики после проверки">
        <p>Биржу можно смотреть сразу. Для переписки и предложений подтвердите профиль.</p>
        <Action to={account ? 'provider-verification' : 'provider-login'}>
          {account ? 'К верификации' : 'Войти'}
        </Action>
      </Card>
    );
  function bookmark(item: Order) {
    const saved = account?.favorites?.includes(item.id);
    return (
      account && (
        <button
          className={ui.bookmark}
          type="button"
          aria-pressed={!!saved}
          aria-label={saved ? 'Убрать из избранного' : 'В избранное'}
          title={saved ? 'Убрать из избранного' : 'В избранное'}
          onClick={() =>
            update((draft) => {
              const team = draft.active && draft.accounts[draft.active];
              if (!team || team.identity !== account.identity) return;
              const ids = team.favorites ?? [];
              team.favorites = ids.includes(item.id)
                ? ids.filter((id) => id !== item.id)
                : [...ids, item.id];
            })
          }
        >
          <Bookmark size={20} />
        </button>
      )
    );
  }
  const row = (
    item: Order,
    label: string,
    action: () => void,
    status?: string,
    extra?: React.ReactNode,
  ) => (
    <Card key={item.id}>
      <div className={ui.tags}>
        {[item.industry, item.solution, item.technology].filter(Boolean).join(' · ')}
        {status && <Badge tone="info">{status}</Badge>}
        {['provider-market', 'provider-invites', 'provider-favorites'].includes(screen) &&
          bookmark(item)}
      </div>
      <h2>{item.title}</h2>
      <p>{item.problem}</p>
      {screen === 'provider-market' && (
        <small>
          Открыт
          {item.createdAt && ' · ' + new Date(item.createdAt).toLocaleDateString('ru-RU')}
        </small>
      )}
      {screen === 'provider-replies' && responses[item.id] && (
        <>
          <p>Ваши условия · {responses[item.id].fields.pricing}</p>
          <ReplyHistory reply={responses[item.id]} />
        </>
      )}
      <div className={ui.orderFooter}>
        <div className={ui.conditions}>
          <strong>
            {item.budget == null
              ? 'Бюджет обсуждается'
              : item.budget.toLocaleString('ru-RU') + ' ₽'}
          </strong>
          {item.weeks && <span>{item.weeks} нед.</span>}
        </div>
        <div className={ui.actions}>
          {screen === 'provider-market' && respond(item)}
          <Button variant={screen === 'provider-market' ? 'ghost' : 'primary'} onClick={action}>
            {label}
          </Button>
          {extra}
        </div>
      </div>
    </Card>
  );
  switch (screen) {
    case 'provider-market': {
      const matches = available.filter((item) => {
        const q = filters.query?.trim().toLowerCase();
        return (
          (!q ||
            [
              item.title,
              item.problem,
              item.technology,
              item.summary,
              item.industry,
              item.service,
              item.solution,
            ]
              .join(' ')
              .toLowerCase()
              .includes(q)) &&
          (['industry', 'solution', 'service', 'technology'] as const).every(
            (key) => !filters[key] || filters[key] === item[key],
          ) &&
          (!filters.budget || (item.budget ?? Infinity) <= Number(filters.budget)) &&
          (!filters.weeks || (item.weeks ?? Infinity) <= Number(filters.weeks))
        );
      });
      return frame(
        'Биржа заказов',
        <>
          {tabs}
          <div className={ui.market}>
            <MarketFilters
              values={filters}
              change={setFilters}
              industries={[
                ...new Set([
                  ...providerCatalog.industries,
                  ...available.map((o) => o.industry).filter(Boolean),
                ]),
              ]}
            />
            {/* biome-ignore lint/a11y/useSemanticElements lint/a11y/noNoninteractiveTabindex: a scrollable results region needs to stay focusable for keyboard scrolling */}
            <div
              ref={trackOrderEdges}
              className={ui.results}
              role="region"
              aria-label="Список заказов"
              tabIndex={0}
              key={'results-' + JSON.stringify(filters)}
            >
              <div className={ui.stack}>
                {account && !account.company && (
                  <Card title="Профиль ещё не заполнен">
                    <Action to="provider-profile">Продолжить заполнение профиля</Action>
                  </Card>
                )}
                {isFetching && <p role="status">Обновляем заказы…</p>}
                {isError && (
                  <Card>
                    <p>
                      {isDemoUi
                        ? 'Обновление не удалось. Показаны исходные демозаказы.'
                        : 'Не удалось обновить биржу заказов.'}
                    </p>
                    <Button variant="outline" onClick={refetch}>
                      Повторить
                    </Button>
                  </Card>
                )}
                {matches.length ? (
                  matches.map((item) => row(item, 'Смотреть заказ', () => go('order', item)))
                ) : !isDemoUi && !backend && !available.length ? (
                  <EmptyState subject="search" title="Войдите, чтобы смотреть актуальные заказы">
                    <p>
                      После входа и подтверждения профиля откроется биржа заказов и возможность
                      отправлять отклики.
                    </p>
                    <Action primary to="provider-login">
                      Войти по телефону
                    </Action>
                  </EmptyState>
                ) : (
                  <EmptyState subject="search" title="Заказы не найдены">
                    <p>Попробуйте другой запрос или уберите один из фильтров.</p>
                  </EmptyState>
                )}
              </div>
            </div>
          </div>
        </>,
      );
    }
    case 'provider-invites':
      return frame(
        'Предложения сотрудничества',
        <>
          {tabs}
          {!canBid ? (
            access
          ) : invites.length ? (
            invites.map((item) =>
              row(item, 'Открыть приглашение', () => go('order', item), item.status),
            )
          ) : (
            <EmptyState subject="envelope" title="Пока нет предложений">
              <p>Добавьте примеры работ, чтобы заказчикам было проще оценить ваш опыт.</p>
              <Action to="provider-portfolio">К портфолио</Action>
            </EmptyState>
          )}
        </>,
      );
    case 'provider-replies':
      if (!canBid && !Object.keys(responses).length)
        return frame(
          'Мои отклики',
          <>
            {tabs}
            {access}
          </>,
        );
      return frame(
        'Мои отклики',
        <>
          {tabs}
          {verificationNotice}
          {order && response?.status === 'Отправлен' && (
            <div role="status" className={ui.orderNote}>
              <strong>Отклик отправлен · {order.title}</strong>
              <span>Ответ заказчика появится в разделе «Сообщения».</span>
            </div>
          )}
          {Object.entries(responses).map(([id, reply]) => {
            const item = find(id);
            if (!item) return null;
            return row(
              {
                ...item,
                budget: Number(reply.fields.amount),
                weeks: Number(reply.fields.weeks),
              },
              'Открыть заказ',
              () => go('order', item),
              reply.status,
              <>
                <Button variant="outline" onClick={() => go('chat', item)}>
                  Переписка
                </Button>
                {['Отправлен', 'На рассмотрении', 'В обсуждении'].includes(reply.status) && (
                  <Button variant="outline" onClick={() => void withdrawBid(id)}>
                    Отозвать
                  </Button>
                )}
              </>,
            );
          })}
          {!Object.keys(responses).length && (
            <EmptyState subject="response" title="Откликов пока нет">
              <p>Здесь можно следить за ответами заказчиков и уточнять условия.</p>
              <Action to="provider-market">Найти заказ</Action>
            </EmptyState>
          )}
        </>,
      );
    case 'provider-projects':
      if (!account || (!canBid && !hasProjects)) return frame('Мои проекты', access);
      return frame(
        'Мои проекты',
        <>
          {verificationNotice}
          {Object.entries(dealProjects).map(([id, item]) => {
            const target = find(id);
            if (!target) return null;
            const needsReview =
              item.status === 'Оффер отправлен' && item.agreement?.proposer === 'customer';
            const status =
              item.status !== 'Оффер отправлен'
                ? item.status
                : needsReview
                  ? 'Проверьте условия заказчика'
                  : 'Ждём ответа заказчика';
            const step =
              item.kind === 'external'
                ? 'external'
                : negotiating.includes(item.status)
                  ? 'offer'
                  : 'work';
            const amount = Number(item.terms.amount) || target.budget;
            const weeks = Number(item.terms.weeks) || target.weeks;
            return (
              <button
                key={id}
                type="button"
                className={ui.projectRow}
                onClick={() => go(step, target)}
              >
                <span className={ui.projectName}>
                  <strong>{target.title}</strong>
                  <span>{[target.industry, target.problem].filter(Boolean).join(' · ')}</span>
                </span>
                <span className={ui.projectStatus} data-action={needsReview}>
                  {status}
                </span>
                <span className={ui.projectTerms}>
                  <strong>
                    {amount == null ? 'По договорённости' : amount.toLocaleString('ru-RU') + ' ₽'}
                  </strong>
                  {weeks && <span>{weeks} нед.</span>}
                </span>
                <ArrowRight size={19} aria-hidden="true" />
              </button>
            );
          })}
          {!Object.keys(dealProjects).length && (
            <EmptyState subject="deal" title="Проектов пока нет">
              <p>Когда согласуете условия с заказчиком, проект появится здесь.</p>
              <Action to="provider-market">Открыть биржу</Action>
            </EmptyState>
          )}
        </>,
      );
    case 'provider-chat':
      return frame(
        'Сообщения',
        account && (canBid || hasThreads) ? (
          <>
            {verificationNotice}
            <Inbox side="contractor" />
          </>
        ) : (
          access
        ),
      );
    case 'provider-notifications':
      return frame('Уведомления', account ? <Notifications side="contractor" /> : access);
    case 'provider-favorites': {
      if (!account) return frame('Избранное', access);
      const saved = (account.favorites ?? []).flatMap((id) => {
        const item =
          available.find((o) => o.id === id) ||
          (canBid ? invites.find((o) => o.id === id) : undefined);
        return item ? [item] : [];
      });
      return frame(
        'Избранное',
        saved.length ? (
          saved.map((item) => row(item, 'Смотреть заказ', () => go('order', item)))
        ) : (
          <EmptyState subject="bookmark" title="Нет сохранённых заказов">
            <p>Нажмите на закладку рядом с заказом на бирже.</p>
            <Action to="provider-market">Открыть биржу</Action>
          </EmptyState>
        ),
      );
    }
  }
  const hasExistingOrderContext = Boolean(project || thread || threadEntry);
  if (!order) return frame('Заказ недоступен', <Action to="provider-market">К бирже</Action>);
  if (!canBid && !hasExistingOrderContext && (invite || account?.orders?.[order.id]))
    return frame(order.title, access);
  if (screen === 'provider-order')
    return frame(
      order.title,
      <>
        {hasExistingOrderContext && verificationNotice}
        <Card title="Бизнес-задача">
          <div className={ui.tags}>
            <Badge tone="info">
              {invite?.status ??
                (project
                  ? 'В проекте'
                  : canDiscuss || available.some((o) => o.id === order.id)
                    ? 'Открыт'
                    : 'Закрыт')}
            </Badge>
            {[order.industry, order.scale, order.solution, order.service, order.technology]
              .filter(Boolean)
              .join(' · ')}
            {(invite || available.some((item) => item.id === order.id)) && bookmark(order)}
            {order.createdAt && (
              <time dateTime={order.createdAt}>
                {new Date(order.createdAt).toLocaleDateString('ru-RU')}
              </time>
            )}
          </div>
          <p>{order.problem}</p>
          <h3>Предлагаемое решение</h3>
          <p>{order.summary}</p>
          {(canBid || hasExistingOrderContext) && (
            <>
              <h3>Утверждённое ТЗ</h3>
              <p className="preserve-lines">{order.spec}</p>
              {order.notes && <p className="preserve-lines">Примечания · {order.notes}</p>}
              {order.letter && <p className="preserve-lines">Письмо заказчика · {order.letter}</p>}
            </>
          )}
        </Card>
        <Card title="Желаемые условия">
          <p>
            Бюджет:{' '}
            {order.budget ? order.budget.toLocaleString('ru-RU') + ' ₽' : 'по договорённости'} ·
            срок: {order.weeks ? order.weeks + ' нед.' : 'по договорённости'}
          </p>
          {invite && (
            <>
              <details>
                <summary>
                  <ChevronDown size={16} />
                  История приглашения
                </summary>
                <ol>
                  {invitationHistory(state, invite).map((status) => (
                    <li key={status}>{status}</li>
                  ))}
                </ol>
              </details>
            </>
          )}
          {response && <p>{response.status}</p>}
          {!canBid && !invite && !hasExistingOrderContext && respond(order)}
          {project ? (
            <div className={ui.actions}>
              <Action
                primary
                to={
                  project.kind === 'external'
                    ? 'provider-external'
                    : negotiating.includes(project.status)
                      ? 'provider-offer'
                      : 'provider-work'
                }
              >
                Открыть проект
              </Action>
              {thread && (
                <Button variant="outline" onClick={() => openThread(order)}>
                  Переписка
                </Button>
              )}
            </div>
          ) : response?.status === 'Отклонён' ? (
            <p>Выбрана другая команда</p>
          ) : canBid && canDiscuss ? (
            <div className={ui.actions}>
              {response && response.status !== 'Отозван' ? (
                <Action to="provider-replies">
                  <span className={ui.longTab}>Мои отклики</span>
                  <span className={ui.shortTab}>Отклики</span>
                </Action>
              ) : (
                <Action primary to="provider-response">
                  {invite ? 'Предложить свои условия' : 'Откликнуться'}
                </Action>
              )}
              <Button variant="outline" onClick={() => openThread(order)}>
                {invite ? 'Обсудить предложение' : 'Уточнить детали перед оценкой'}
              </Button>
              {invite && !state.selections?.[order.id] && (
                <Button variant="outline" onClick={() => void declineInvite(order)}>
                  Отклонить предложение
                </Button>
              )}
            </div>
          ) : (
            thread && (
              <div className={ui.actions}>
                <Button variant="outline" onClick={() => openThread(order)}>
                  Открыть переписку
                </Button>
              </div>
            )
          )}
        </Card>
        {!canBid && invite && !hasExistingOrderContext && access}
      </>,
    );
  if (screen === 'provider-response') {
    if (!canBid) return frame('Отклик на заказ', access);
    if (
      !canDiscuss ||
      project ||
      invite?.status === 'Отклонено' ||
      (response && response.status !== 'Отозван')
    )
      return frame('Отклик недоступен', <Action to="provider-order">К заказу</Action>);
    return frame(
      'Отклик на заказ',
      <>
        <div className={ui.orderNote}>
          <strong>{order.title}</strong>
          <p>После отправки заказчик увидит вашу стоимость, срок и сообщение.</p>
        </div>
        <Form
          draftKey={state.active + ':response:' + order.id}
          fields={[
            field('pricing', 'Тип стоимости', {
              type: 'select',
              options: ['Фиксированная', 'Предварительная'],
              required: true,
            }),
            field('amount', 'Стоимость, ₽', { type: 'number', required: true }),
            field('weeks', 'Срок реализации, недель', {
              type: 'number',
              required: true,
            }),
            field('letter', 'Сопроводительное письмо', { type: 'textarea' }),
            ...(publicCases.length
              ? [
                  field('cases', 'Кейсы', {
                    type: 'choices',
                    options: publicCases.map((item) => item.title),
                  }),
                ]
              : []),
          ]}
          label="Отправить предложение"
          submit={async (v) => {
            if (backend) return submitResponse(order, v);
            if (
              ![v.amount, v.weeks].every(
                (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0,
              )
            )
              return 'Укажите стоимость и срок целыми числами больше нуля';
            const selected = Array.isArray(v.cases) ? v.cases : [];
            if (selected.some((title) => !publicCases.some((c) => c.title === title)))
              return 'Обновите выбор кейсов. Один из них больше не опубликован.';
            update((draft) => {
              if (!draft.active) return;
              const target = draft.accounts[draft.active];
              if (
                target.identity !== account?.identity ||
                target.verification !== 'approved' ||
                (target.responses[order.id] && target.responses[order.id].status !== 'Отозван') ||
                (!catalog.some((item) => item.id === order.id) &&
                  !mayDiscuss(draft, target, order.id))
              )
                return;
              target.orders ??= {};
              target.orders[order.id] = order;
              target.threads[order.id] ??= [];
              target.responses[order.id] = {
                fields: { ...strings(v), cases: selected.join(', ') },
                status: 'Отправлен',
              };
              const entry = draft.invites.find(
                (item) => item.id === order.id && item.recipient === target.identity,
              );
              if (entry) entry.status = 'Условия предложены';
            });
            go('replies');
          }}
        >
          <Button type="button" variant="outline" onClick={() => openThread(order)}>
            Уточнить детали перед оценкой
          </Button>
        </Form>
      </>,
    );
  }
  const hasActiveProject = Boolean(liveProject || project);
  if (!account || (!hasActiveProject && (!canBid || !thread || !canStart || !canDiscuss)))
    return frame('Согласование недоступно', <Action to="provider-chat">К переговорам</Action>);
  return (
    <ProjectFlow
      screen={screen}
      order={order}
      project={liveProject}
      team={team ?? account}
      remote={backend ? remote : undefined}
      notice={verificationNotice}
    />
  );
}

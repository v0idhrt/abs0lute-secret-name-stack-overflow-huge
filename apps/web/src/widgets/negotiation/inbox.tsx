// @role заказчик, исполнитель

import type { OrderChatThread } from '@app/shared';
import { Suspense, useState } from 'react';
import { providerMarketOrders } from '@/entities/order';
import {
  type AlertItem,
  alerts,
  contractorAlerts,
  contractorThreadAccount,
  conversations,
  customerAlert,
  customerApi,
  customerThreadAccount,
  focusProject,
  type InboxSide,
  markRead,
  mayDiscuss,
  useContractorConnection,
  useContractorWorkspace,
  useCustomerConnection,
  useCustomerNotifications,
  useCustomerQuery,
  useDemo,
  useReadContractorAlerts,
  useReadCustomerNotifications,
} from '@/entities/session';
import { useScreenPath } from '@/shared/routing/navigation';
import { Link, useRouter, useSearchParams } from '@/shared/routing/next-compat';
import { Bell, Check, MessageCircle, Search } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/kit';
import { SelectField } from '@/shared/ui/select-field';
import s from './inbox.module.css';
import { Chat, ReplyHistory } from './negotiation';

function threadRow(thread: OrderChatThread) {
  const last = thread.messages.at(-1);
  return {
    team: customerThreadAccount(thread),
    id: thread.sessionId,
    threadId: thread.id,
    peer: thread.contractorId,
    name: thread.contractorName,
    preview: last?.body || last?.attachment?.name || 'Начните обсуждение',
    at: last?.createdAt,
    title: thread.projectTitle,
  };
}

function query(peer: string, id: string) {
  return '?' + new URLSearchParams({ peer, order: id }).toString();
}

function contractorThreadRow(thread: OrderChatThread) {
  const last = thread.messages.at(-1);
  return {
    team: contractorThreadAccount(thread),
    id: thread.sessionId,
    orderId: thread.orderId ?? thread.sessionId,
    threadId: thread.id,
    peer: thread.id,
    name: thread.customerDisplayLabel,
    preview: last?.body || last?.attachment?.name || 'Начните обсуждение',
    at: last?.createdAt,
    title: thread.projectTitle,
  };
}

function avatar(name: string) {
  return (
    <span className={s.avatar} aria-hidden>
      {name
        .replace(/^(ООО|ИП|Студия|Группа|Бюро)\s+/, '')
        .replace(/[«»"]/g, '')
        .slice(0, 2)
        .toUpperCase()}
    </span>
  );
}

export function Inbox({ side }: { side: InboxSide }) {
  return (
    <Suspense fallback={<p>Загружаем диалоги…</p>}>
      <Threads side={side} />
    </Suspense>
  );
}

function Threads({ side }: { side: InboxSide }) {
  const { state, update } = useDemo();
  const path = useScreenPath();
  const router = useRouter();
  const params = useSearchParams();
  const [search, setSearch] = useState('');
  const customer = side === 'customer';
  const backend = useCustomerConnection();
  const contractor = useContractorConnection();
  const { data: workspace } = useContractorWorkspace(!customer && !!contractor);
  const { data: remoteThreads } = useCustomerQuery(['threads'], customerApi.threads, {
    enabled: customer && !!backend,
  });
  const base = path(customer ? 'client-chat' : 'provider-chat');
  const rows = customer
    ? backend
      ? (remoteThreads?.threads ?? []).map(threadRow)
      : conversations(state, side)
    : contractor
      ? (workspace?.threads.threads ?? []).map(contractorThreadRow)
      : conversations(state, side);
  const wanted = params.get('order') || (customer ? state.customer.draftId : state.orderId);
  const requested = params.get('peer');
  const active =
    rows.find((r) => r.id === wanted && (!requested || r.peer === requested)) ||
    (!requested && rows[0]);
  if (!active && requested)
    return (
      <section className={s.empty}>
        <h2>Переписка недоступна</h2>
        <Link href={base}>Все диалоги</Link>
      </section>
    );
  if (!active)
    return (
      <section className={s.empty}>
        <MessageCircle size={32} />
        <h2>Пока нет переписок</h2>
        <p>
          {customer
            ? 'Диалоги появятся, когда команды ответят на предложение.'
            : 'Откройте заказ и уточните детали у заказчика.'}
        </p>
        <Link href={path(customer ? 'client-exchange' : 'provider-market')}>Перейти на биржу</Link>
      </section>
    );
  const { id } = active;
  const team = active.team;
  const peer = active.peer;
  const name = active.name;
  const remoteThreadId = (active as { threadId?: string }).threadId;
  const projects = rows.filter((r) => r.peer === peer);
  const matches = rows.filter((r) =>
    [r.name, r.title, customer ? r.team.name : '']
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const contacts = matches
    .filter((row, i) => matches.findIndex((r) => r.peer === row.peer) === i)
    .map((row) => (row.peer === peer && !search.trim() ? active : row));
  const sample = providerMarketOrders.some((o) => o.id === id);
  const deal =
    !customer && contractor
      ? workspace?.deals.deals.find(
          (item) => item.sessionId === id || item.threadId === remoteThreadId,
        )
      : undefined;
  const writable = customer || contractor ? true : sample || mayDiscuss(state, team, id);
  const start = customer
    ? false
    : contractor
      ? !!deal
      : sample || state.selections?.[id] === team.identity || !!team.projects[id];
  const response = team.responses[id];
  const offer = !response || response.status === 'Отозван';
  const target = customer
    ? 'client-exchange'
    : contractor
      ? deal
        ? deal.format === 'external'
          ? 'provider-external'
          : 'provider-work'
        : 'provider-deal'
      : !writable
        ? 'provider-order'
        : start
          ? 'provider-deal'
          : offer
            ? 'provider-response'
            : 'provider-order';
  function focus() {
    update((d) => {
      if (customer) focusProject(d, id);
      else d.orderId = id;
    });
  }
  return (
    <div className={s.inbox}>
      <nav className={s.contacts} aria-label="Собеседники">
        <label className={s.search}>
          <Search size={18} />
          <input
            type="search"
            aria-label="Поиск собеседника или проекта"
            placeholder="Имя, компания или проект"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className={s.people}>
          {contacts.map((row) => (
            <Link
              key={row.peer}
              className={s.person}
              aria-current={row.peer === peer ? 'true' : undefined}
              href={base + query(row.peer, row.id)}
              scroll={false}
            >
              {avatar(row.name)}
              <span>
                <strong>{row.name}</strong>
                <small>{row.title}</small>
                <small>{row.preview}</small>
              </span>
            </Link>
          ))}
          {!contacts.length && <p>Собеседники не найдены</p>}
        </div>
      </nav>
      <section className={s.thread}>
        <header className={s.head}>
          {avatar(name)}
          <div>
            <h2>{name}</h2>
            <small>{customer ? team.name : 'Заказчик'}</small>
          </div>
          <Link
            className={s.action}
            href={path(target) + (customer ? '#replies' : '')}
            onClick={focus}
          >
            {customer
              ? 'К проекту'
              : writable && start
                ? 'Согласовать формат сделки'
                : writable && offer
                  ? 'Предложить условия'
                  : 'К заказу'}
          </Link>
        </header>
        {projects.length > 1 ? (
          // biome-ignore lint/a11y/noLabelWithoutControl: the label wraps the SelectField rendered below
          <label className={s.choose}>
            Проект
            <SelectField
              value={id}
              onChange={(e) =>
                router.push(base + query(peer, e.target.value), {
                  scroll: false,
                })
              }
            >
              {projects.map((row) => (
                <option value={row.id} key={row.id}>
                  {row.title}
                </option>
              ))}
            </SelectField>
          </label>
        ) : (
          <strong>{active.title}</strong>
        )}
        {response && <ReplyHistory key={id} reply={response} />}
        {!writable && <p>Обсуждение закрыто. История доступна для чтения.</p>}
        <Chat
          key={JSON.stringify([team.identity, id])}
          side={side}
          team={team}
          id={id}
          peerName={name}
          remoteThreadId={remoteThreadId}
        />
      </section>
    </div>
  );
}

export function Notifications({ side }: { side: InboxSide }) {
  const { state, update } = useDemo();
  const path = useScreenPath();
  const [onlyNew, filter] = useState(false);
  const customer = side === 'customer';
  const backend = useCustomerConnection();
  const contractor = useContractorConnection();
  const { data: workspace } = useContractorWorkspace(!customer && !!contractor);
  const { data: remote } = useCustomerNotifications(customer && !!backend);
  const markRemote = useReadCustomerNotifications();
  const markContractor = useReadContractorAlerts();
  const readKeys = state.active ? (state.accounts[state.active]?.readAlerts ?? []) : [];
  const all = customer
    ? backend
      ? (remote?.notifications ?? []).map(customerAlert)
      : alerts(state, side)
    : contractor
      ? workspace
        ? contractorAlerts(workspace, readKeys)
        : []
      : alerts(state, side);
  const unread = all.filter((item) => !item.read);
  const list = onlyNew ? unread : all;
  function mark(items: AlertItem[]) {
    if (customer && backend) {
      if (items.length) markRemote.mutate(items.map((item) => item.key));
      return;
    }
    if (!customer && contractor) {
      markContractor(items.map((item) => item.key));
      return;
    }
    update((d) => markRead(d, side, items));
  }
  function href(item: AlertItem) {
    if (item.kind === 'result') return path(customer ? 'client-dashboard' : 'provider-results');
    if (item.kind === 'chat')
      return path(customer ? 'client-chat' : 'provider-chat') + query(item.peer || '', item.id);
    if (customer) return path('client-exchange') + (item.kind === 'invite' ? '#sent' : '#replies');
    if (item.kind === 'verification') return path('provider-verification');
    if (item.kind === 'case') return path('provider-portfolio');
    return path(item.kind === 'project' ? 'provider-deal' : 'provider-order');
  }
  return (
    <section className={s.feed}>
      <div className={s.filters}>
        <button type="button" aria-pressed={!onlyNew} onClick={() => filter(false)}>
          Все · {all.length}
        </button>
        <button type="button" aria-pressed={onlyNew} onClick={() => filter(true)}>
          Непрочитанные · {unread.length}
        </button>
        {!!unread.length && (
          <Button variant="ghost" onClick={() => mark(unread)}>
            Прочитать все
          </Button>
        )}
      </div>
      {!list.length && (
        <div className={s.empty}>
          <Bell size={30} />
          <h2>{onlyNew ? 'Всё прочитано' : 'Уведомлений пока нет'}</h2>
        </div>
      )}
      {list.map((item) => (
        <article className={s.notice} data-unread={!item.read} key={item.key}>
          <Link
            href={href(item)}
            onClick={() => {
              mark([item]);
              update((d) => {
                if (customer) focusProject(d, item.id);
                else if (item.id) d.orderId = item.id;
              });
            }}
          >
            <span className={s.avatar}>
              {item.kind === 'chat' ? <MessageCircle size={20} /> : <Bell size={20} />}
            </span>
            <span>
              <strong>{item.title}</strong>
              <small>{item.detail}</small>
            </span>
          </Link>
          {item.at && (
            <time dateTime={item.at}>
              {new Date(item.at).toLocaleString('ru-RU', {
                dateStyle: 'short',
                timeStyle: 'short',
              })}
            </time>
          )}
          {!item.read && (
            <button
              type="button"
              aria-label="Отметить прочитанным"
              title="Отметить прочитанным"
              onClick={() => mark([item])}
            >
              <Check size={18} />
            </button>
          )}
        </article>
      ))}
    </section>
  );
}

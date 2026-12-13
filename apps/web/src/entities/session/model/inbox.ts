import { type Order, providerMarketOrders } from '@/entities/order';
import { mayDiscuss, publication } from './exchange';
import { due } from './results';
import { showcaseClient } from './showcase';
import type { Account, DemoState } from './store';

export type InboxSide = 'customer' | 'contractor';
export function projectState(state: DemoState, id: string) {
  if (state.customer.draftId === id) return state;
  const saved = state.phone.client === showcaseClient && state.showcaseProjects?.[id];
  if (saved) return { ...state, ...saved };
}

export function focusProject(state: DemoState, id: string) {
  const project = projectState(state, id);
  if (!project) return;
  state.customer = project.customer;
  state.publication = project.publication;
}

export function threadOrder(state: DemoState, team: Account, id: string): Order | undefined {
  const live = publication(state);
  return (
    team.orders?.[id] ??
    state.invites.find((i) => i.id === id && i.recipient === team.identity) ??
    (live?.id === id ? live : providerMarketOrders.find((o) => o.id === id))
  );
}

export function conversations(state: DemoState, side: InboxSide) {
  const customer = side === 'customer';
  const teams = customer
    ? Object.values(state.accounts).filter(
        (team) => !team || team.identity !== state.contractor?.contractorId,
      )
    : state.active
      ? [state.accounts[state.active]]
      : [];
  return teams
    .flatMap((team) => {
      if (!team || team.verification !== 'approved') return [];
      return Object.entries(team.threads).flatMap(([id, thread]) => {
        const context = projectState(state, id);
        if (customer && (!context || !mayDiscuss(context, team, id))) return [];
        const order = threadOrder(context || state, team, id);
        const invite = state.invites.find((i) => i.id === id && i.recipient === team.identity);
        const sender =
          order?.customerName ||
          invite?.customerName ||
          (invite && context?.customer.company ? String(context.customer.company) : '');
        const name = customer
          ? team.company || team.name
          : sender || 'Заказчик · ' + (order?.industry || id);
        const peer = customer ? team.identity : sender || id;
        const last = thread.at(-1);
        const preview =
          typeof last === 'string' ? last : last?.text || last?.file?.name || 'Начните обсуждение';
        const at = typeof last === 'object' ? last.at : undefined;
        return [
          {
            team,
            id,
            peer,
            name,
            preview,
            at,
            title: order?.title || String(context?.customer.problem || 'Проект'),
          },
        ];
      });
    })
    .sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}

export type AlertItem = {
  key: string;
  title: string;
  detail: string;
  id: string;
  peer?: string;
  read: boolean;
  at?: string;
  recipient?: string;
  kind: 'result' | 'chat' | 'invite' | 'reply' | 'project' | 'case' | 'verification';
};

export function alerts(state: DemoState, side: InboxSide) {
  const customer = side === 'customer';
  const active = state.active ? state.accounts[state.active] : undefined;
  const items: AlertItem[] = [];
  function add(event: Omit<AlertItem, 'read'>, seen = false) {
    const context = projectState(state, event.id);
    const read = customer ? context?.customer.readAlerts : active?.readAlerts;
    items.push({ ...event, read: seen || !!read?.includes(event.key) });
  }
  for (const chat of conversations(state, side)) {
    const messages = chat.team.threads[chat.id];
    const last = messages.at(-1);
    if (typeof last !== 'object' || last.author === side) continue;
    add({
      kind: 'chat',
      key: 'msg:' + chat.team.identity + ':' + chat.id + ':' + messages.length,
      id: chat.id,
      peer: chat.peer,
      title: 'Сообщение · ' + chat.name,
      detail: chat.title + ' — ' + chat.preview,
      at: chat.at,
    });
  }
  for (const invite of state.invites) {
    const context = projectState(state, invite.id);
    if (customer ? !context : active?.identity !== invite.recipient) continue;
    const teamName = context?.customer['team:' + invite.recipient] || 'Команда';
    add(
      {
        kind: 'invite',
        key: ['invite', invite.id, invite.recipient, invite.history?.length, invite.status].join(
          ':',
        ),
        id: invite.id,
        recipient: invite.recipient,
        title: (customer ? teamName : 'Приглашение') + ' · ' + invite.status,
        detail: invite.title,
        at: invite.createdAt,
      },
      customer && context?.customer['seen:' + invite.recipient] === invite.status,
    );
  }
  for (const team of Object.values(state.accounts)) {
    if (!customer && team !== active) continue;
    for (const [id, reply] of Object.entries(team.responses)) {
      if (customer && !projectState(state, id)) continue;
      const order = threadOrder(state, team, id);
      if (!order) continue;
      const project = team.projects[id];
      if (project?.status === 'Принят' && project.kind === 'safe') {
        const date = due(project);
        const event = project.assessment?.history.at(-1);
        if (date || event)
          add({
            kind: 'result',
            id,
            key: ['result', team.identity, id, event?.at || date].join(':'),
            title: date
              ? 'Пора измерить результат'
              : project.published
                ? 'Кейс опубликован'
                : event?.action === 'revoke'
                  ? 'Разрешение на публикацию отозвано'
                  : event?.action === 'hide'
                    ? 'Кейс снят с публикации'
                    : event?.action === 'allow'
                      ? 'Заказчик разрешил публикацию'
                      : 'Замеры · ' + project.metricsStatus,
            detail: order.title,
            at: event?.at || date,
          });
      }
      const kind = project ? 'project' : 'reply';
      const status = project?.status || reply.status;
      add({
        kind,
        id,
        key: [
          kind,
          team.identity,
          id,
          status,
          project?.events.length ?? reply.history?.length,
        ].join(':'),
        title:
          (customer ? team.company : project ? 'Проект' : 'Отклик') +
          ' · ' +
          (project?.work?.request
            ? {
                delay: 'Запрос переноса',
                cancel: 'Запрос отмены',
                dispute: 'Открыт спор',
              }[project.work.request.kind]
            : project?.work?.payment === 'paid'
              ? 'Расчёт выполнен'
              : status),
        detail: order.title,
        at: project?.work?.records.at(-1)?.at || project?.terms.sentAt || reply.history?.at(-1)?.at,
      });
    }
  }
  if (!customer && active) {
    const check = active.verificationHistory?.at(-1);
    if (check?.actor === 'manager')
      add({
        kind: 'verification',
        key: 'check:' + check.at,
        id: '',
        title: 'Проверка аккаунта',
        detail: check.note || 'Обновлён статус проверки',
        at: check.at,
      });
    for (const item of active.cases) {
      const event = item.history?.at(-1);
      if (event && !['Черновик', 'На проверке'].includes(event.status))
        add({
          kind: 'case',
          key: 'case:' + item.id + event.at,
          id: '',
          title: 'Кейс · ' + item.status,
          detail: item.fields.title,
          at: event.at,
        });
    }
  }
  return items.sort(
    (a, b) => Number(a.read) - Number(b.read) || (b.at || '').localeCompare(a.at || ''),
  );
}

export function markRead(state: DemoState, side: InboxSide, items: AlertItem[]) {
  for (const item of items) {
    const context = projectState(state, item.id);
    const owner =
      side === 'customer'
        ? context?.customer
        : state.active
          ? state.accounts[state.active]
          : undefined;
    if (!owner) continue;
    if (item.kind === 'invite' && side === 'customer' && context) {
      const invite = state.invites.find((i) => i.id === item.id && i.recipient === item.recipient);
      if (invite) context.customer['seen:' + invite.recipient] = invite.status;
    }
    const read = Array.isArray(owner.readAlerts) ? owner.readAlerts : [];
    if (!read.includes(item.key)) owner.readAlerts = [...read, item.key];
  }
}

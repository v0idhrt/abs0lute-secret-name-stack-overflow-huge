import { type Order, providerMarketOrders } from '@/entities/order';
import type { DemoState, Project } from './store';

export type Party = 'contractor' | 'customer';
export type Terms = Project['terms'];
export const partyName = { contractor: 'Исполнитель', customer: 'Заказчик' };
export const negotiating = ['Оффер отправлен', 'Требуются изменения', 'Предложение отклонено'];
export type Decision = 'send' | 'accept' | 'revise' | 'decline' | 'finish' | 'reopen';
export function revision(project?: Project) {
  return project?.agreement?.revision ?? (project ? project.status + project.versions.length : '');
}

export function completeTerms(kind: Project['kind'], terms: Terms) {
  if (!terms.scope?.trim() || !(Number(terms.amount) > 0) || !(Number(terms.weeks) > 0))
    return false;
  if (kind === 'external') return true;
  if (
    ['start', 'stages', 'responsibility', 'acceptance', 'payment', 'changes', 'cancel'].some(
      (k) => !terms[k]?.trim(),
    )
  )
    return false;
  const suffixes = terms.metric3 ? ['', '2', '3'] : ['', '2'];
  const names = suffixes.map((k) => terms['metric' + k]?.trim().toLowerCase());
  return (
    new Set(names).size === names.length &&
    suffixes.every(
      (k) =>
        ['metric', 'unit', 'source', 'method', 'owner', 'direction'].every((key) =>
          terms[key + k]?.trim(),
        ) &&
        terms['date' + k] > terms.start &&
        (terms['baseline' + k]?.trim() || terms['plan' + k]?.trim()),
    )
  );
}

export function applyAgreement(
  state: DemoState,
  identity: string,
  order: Order,
  side: Party,
  expected: string,
  kind: Project['kind'],
  action: Decision,
  terms: Terms = {},
  note = '',
) {
  const id = order.id;
  const team = Object.values(state.accounts).find((a) => a.identity === identity);
  const sample = providerMarketOrders.some((item) => item.id === id);
  if (!team || team.verification !== 'approved' || !team.threads[id]) return false;
  if (!sample && state.selections?.[id] !== identity) return false;
  if (side === 'contractor' || sample) {
    if (!state.active || state.accounts[state.active]?.identity !== identity) return false;
  } else if (state.customer.draftId !== id || state.customer.chosenTeam !== identity) return false;
  const existing = team.projects[id];
  if (expected !== revision(existing) || (existing && existing.kind !== kind)) return false;
  const item: Project = existing ?? {
    kind,
    status: '',
    terms: {},
    versions: [],
    events: [],
  };
  const author = item.agreement?.proposer ?? 'contractor';
  const waiting = item.status === 'Оффер отправлен';
  const other = side !== author;
  const now = new Date().toISOString();
  const next = crypto.randomUUID();
  const log = (event: string) =>
    item.events.push(
      'Версия ' +
        item.versions.length +
        ' · ' +
        partyName[side] +
        ' · ' +
        event +
        (note.trim() ? ' — ' + note.trim() : '') +
        ' · ' +
        new Date(now).toLocaleString('ru-RU'),
    );
  switch (action) {
    case 'send': {
      if (!completeTerms(kind, terms)) return false;
      if (
        existing &&
        !(waiting && other) &&
        !['Требуются изменения', 'Предложение отклонено'].includes(item.status)
      )
        return false;
      const snapshot = {
        ...terms,
        version: order.version || '1',
        author: side,
        sentAt: now,
      };
      item.terms = snapshot;
      item.versions.push(snapshot);
      item.agreement = { proposer: side, revision: next };
      item.status = 'Оффер отправлен';
      team.projects[id] = item;
      log('условия предложены');
      return true;
    }
    case 'accept': {
      if (!waiting || !other || !item.versions.length || !completeTerms(kind, item.terms))
        return false;
      item.agreement = {
        revision: next,
        proposer: author,
        accepted: item.versions.length,
      };
      item.status = kind === 'safe' ? 'Ожидает резервирования' : 'Согласовано';
      log('условия приняты');
      if (team.responses[id]) team.responses[id].status = 'Перешёл в проект';
      const invite = state.invites.find((i) => i.id === id && i.recipient === identity);
      if (invite) invite.status = 'Перешло в проект';
      return true;
    }
    case 'revise':
    case 'decline':
    case 'reopen':
      if (
        action === 'reopen'
          ? item.status !== 'Ожидает резервирования'
          : !waiting || !other || !note.trim()
      )
        return false;
      item.status = action === 'decline' ? 'Предложение отклонено' : 'Требуются изменения';
      item.agreement = { revision: next, proposer: author, note: note.trim() };
      log(item.status);
      return true;
    case 'finish': {
      if (kind !== 'external' || !['Согласовано', 'Ожидает завершения'].includes(item.status))
        return false;
      const requested = item.agreement?.completionBy;
      if (requested === side) return false;
      item.agreement = {
        revision: next,
        proposer: author,
        accepted: item.versions.length,
        completionBy: requested ?? side,
      };
      item.status = requested ? 'Завершён' : 'Ожидает завершения';
      log(requested ? 'завершение подтверждено' : 'запрошено завершение');
      return true;
    }
  }
}

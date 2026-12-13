import { providerMarketOrders } from '@/entities/order';
import { negotiating, type Party, revision } from './agreement';
import type { DemoState, Project } from './store';

export type WorkRole = Party | 'curator';
export type Material = { key: string; name: string; digest?: string };
export type WorkState = {
  deadline?: string;
  payment?: 'paid' | 'refunded';
  acceptedAt?: string;
  request?: {
    kind: 'delay' | 'cancel' | 'dispute';
    by: Party;
    note: string;
    date?: string;
    responsible?: Party;
  };
  records: {
    at: string;
    actor: WorkRole;
    action: WorkAction;
    note: string;
    file?: Material;
  }[];
};
export const workLabels = {
  reserve: 'Зарезервировать сумму',
  deliver: 'Передать результат на приёмку',
  accept: 'Принять результат',
  revise: 'Запросить доработку',
  pay: 'Подтвердить расчёт',
  delay: 'Перенести срок',
  cancel: 'Запросить отмену',
  approve: 'Подтвердить запрос',
  reject: 'Отклонить запрос',
  dispute: 'Открыть спор',
  resume: 'Продолжить работу',
  correct: 'Вернуть на доработку',
  refund: 'Отменить с возвратом',
  materials: 'Передать материалы',
};
export type WorkAction = keyof typeof workLabels;
export const workRoles = {
  customer: 'Заказчик',
  contractor: 'Исполнитель',
  curator: 'Куратор',
};
export function workVersion(p: Project) {
  return [revision(p), p.status, p.work?.records.length ?? 0].join('/');
}
export function deadline(p: Project) {
  if (p.work?.deadline) return p.work.deadline;
  const start = Date.parse(p.terms.start);
  const end = new Date(start + Number(p.terms.weeks) * 604800000);
  return Number.isFinite(end.getTime()) ? end.toISOString().slice(0, 10) : '';
}
export function payment(p: Project) {
  return p.work?.payment || (p.events.includes('Расчёт зафиксирован в демо.') ? 'paid' : undefined);
}
export function workActions(p: Project, role: WorkRole): WorkAction[] {
  if (p.kind !== 'safe' || negotiating.includes(p.status) || payment(p)) return [];
  const request = p.work?.request;
  if (role === 'curator') return request?.kind === 'dispute' ? ['resume', 'correct', 'refund'] : [];
  if (p.status === 'Принят') return role === 'customer' ? ['pay'] : [];
  if (p.status === 'Ожидает резервирования') return role === 'customer' ? ['reserve'] : [];
  if (
    !['В работе', 'На приёмке', 'Нужна доработка'].includes(p.status) ||
    request?.kind === 'dispute'
  )
    return [];
  if (request) return request.by === role ? [] : ['approve', 'reject'];
  const actions: WorkAction[] = [];
  if (p.status === 'На приёмке') {
    if (role === 'customer') actions.push('accept', 'revise');
  } else if (role === 'contractor') actions.push('deliver');
  return [...actions, 'materials', 'delay', 'cancel', 'dispute'];
}

export type WorkInput = {
  note: string;
  date?: string;
  responsible?: Party;
  file?: Material;
};
export function authorizedProject(state: DemoState, identity: string, id: string, role: WorkRole) {
  const team = Object.values(state.accounts).find((a) => a.identity === identity);
  const sample = providerMarketOrders.some((order) => order.id === id);
  if (!team || (!sample && state.selections?.[id] !== identity)) return;
  if (role === 'contractor' || (sample && role === 'customer')) {
    if (
      !state.active ||
      state.accounts[state.active]?.identity !== identity ||
      team.verification !== 'approved'
    )
      return;
  } else if (
    role === 'customer' &&
    (state.customer.draftId !== id || state.customer.chosenTeam !== identity)
  )
    return;
  const p = team.projects[id];
  if (p?.kind === 'safe') return p;
}

export function applyWork(
  state: DemoState,
  identity: string,
  id: string,
  role: WorkRole,
  expected: string,
  action: WorkAction,
  input: WorkInput,
) {
  const p = authorizedProject(state, identity, id, role);
  if (!p || workVersion(p) !== expected || !workActions(p, role).includes(action))
    return 'Статус изменился. Проверьте историю проекта.';
  const note = input.note.trim();
  if (
    ['delay', 'cancel', 'dispute', 'reject', 'revise', 'resume', 'correct', 'refund'].includes(
      action,
    ) &&
    !note
  )
    return 'Укажите причину решения';
  if (['materials', 'deliver'].includes(action) && !note && !input.file)
    return 'Опишите результат или приложите файл';
  if (
    action === 'delay' &&
    (!input.date ||
      !Number.isFinite(Date.parse(input.date)) ||
      input.date <= deadline(p) ||
      !input.responsible)
  )
    return 'Укажите ответственную сторону и дату позже текущего срока';
  p.work ??= { records: [] };
  const work: WorkState = p.work;
  const request = work.request;
  const at = new Date().toISOString();
  let detail = note;
  if (role !== 'curator' && (action === 'delay' || action === 'cancel' || action === 'dispute')) {
    work.request = {
      kind: action,
      by: role,
      note,
      date: input.date,
      responsible: input.responsible,
    };
    if (action === 'delay' && input.responsible)
      detail += ' · ' + deadline(p) + ' → ' + input.date + ' · ' + workRoles[input.responsible];
  }
  if (action === 'reserve') p.status = 'В работе';
  if (action === 'deliver') p.status = 'На приёмке';
  if (action === 'revise' || action === 'correct') p.status = 'Нужна доработка';
  if (action === 'accept') {
    p.status = 'Принят';
    work.acceptedAt = at;
  }
  if (action === 'pay') work.payment = 'paid';
  if (action === 'approve' && request?.kind === 'delay') {
    work.deadline = request.date;
    detail = 'Новый срок · ' + work.deadline;
  }
  if (action === 'refund' || (action === 'approve' && request?.kind === 'cancel')) {
    work.payment = 'refunded';
    p.status = 'Отменён';
  }
  if (['approve', 'reject', 'correct', 'resume', 'refund'].includes(action)) delete work.request;
  if (work.payment)
    detail +=
      ' · ' + (work.payment === 'paid' ? 'Выплачено ' : 'Возвращено ') + p.terms.amount + ' ₽';
  work.records.push({
    at,
    actor: role,
    action,
    note: detail,
    file: input.file,
  });
  p.events.push([workRoles[role], workLabels[action], detail].filter(Boolean).join(' · '));
  return '';
}

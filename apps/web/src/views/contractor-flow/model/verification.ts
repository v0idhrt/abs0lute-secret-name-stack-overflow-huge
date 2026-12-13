import type { Account } from '@/entities/session';

export const statuses: Record<string, string> = {
  none: 'Требуется верификация',
  draft: 'Черновик',
  pending: 'На проверке',
  revision: 'Нужны уточнения',
  approved: 'Допущен',
  suspended: 'Допуск приостановлен',
  rejected: 'Отклонён',
  unresolved: 'Допуск к оплачиваемым заказам пока не определён',
};
export const types = ['Юридическое лицо', 'ИП', 'Самозанятый', 'Физлицо без специального статуса'];
export const decisions: Record<string, string[]> = {
  pending: ['approved', 'revision', 'rejected'],
  approved: ['suspended'],
  suspended: ['approved', 'revision'],
};
export type Legal = Account['legal'];

const digit = (value: string, weights: number[]) =>
  (weights.reduce((sum, w, i) => sum + w * Number(value[i]), 0) % 11) % 10;

export function validInn(value: string, company: boolean) {
  const weights = [2, 4, 10, 3, 5, 9, 4, 6, 8];
  if (/^0+$/.test(value)) return false;
  return company
    ? /^\d{10}$/.test(value) && digit(value, weights) === Number(value[9])
    : /^\d{12}$/.test(value) &&
        digit(value, [7, ...weights]) === Number(value[10]) &&
        digit(value, [3, 7, ...weights]) === Number(value[11]);
}

export function fieldsFor(data: Legal) {
  const fields: Record<string, string> = {};
  if (data.type !== types[3]) {
    fields.inn = 'ИНН';
    fields.legalName = data.type === types[0] ? 'Юридическое наименование' : 'ФИО';
    if (data.type === types[0]) {
      fields.registrationId = 'ОГРН';
      fields.representative = 'ФИО представителя';
      fields.role = 'Должность';
      fields.authority = 'Основание полномочий';
    } else if (data.type === types[1]) fields.registrationId = 'ОГРНИП';
    else fields.selfStatus = 'Подтверждаю статус самозанятого';
  }
  if (data.other) {
    fields.otherInn = 'ИНН другого юрлица';
    fields.relation = 'Связь с другим юрлицом и ваша роль';
  }
  return fields;
}

export function validate(data: Legal) {
  if (data.turnover && !/^\d{1,15}$/.test(data.turnover))
    return { key: 'turnover', message: 'Укажите сумму в целых рублях' };
  for (const [key, label] of Object.entries(fieldsFor(data))) {
    const value = data[key]?.trim();
    if (!value) return { key, message: 'Заполните поле «' + label + '»' };
    if (key === 'inn' && !validInn(value, data.type === types[0]))
      return { key, message: 'Проверьте ИНН и его контрольные цифры' };
    if (key === 'registrationId' && !(data.type === types[0] ? /^\d{13}$/ : /^\d{15}$/).test(value))
      return {
        key,
        message: 'Проверьте количество цифр в поле «' + label + '»',
      };
    if (key === 'otherInn' && (!validInn(value, true) || value === data.inn))
      return {
        key,
        message: 'Укажите корректный ИНН другого юридического лица',
      };
  }
}

export function example(type: string, name: string): Legal {
  if (type === types[0])
    return {
      type,
      inn: '7701234560',
      legalName: 'ООО «Пример»',
      registrationId: '1237700123456',
      representative: name,
      role: 'Директор',
      authority: 'Устав',
    };
  return {
    type,
    inn: '770123456703',
    legalName: name,
    ...(type === types[1] ? { registrationId: '323770012345678' } : { selfStatus: 'yes' }),
  };
}

export function record(
  account: Account,
  actor: 'manager' | 'contractor',
  status: string,
  note: string,
) {
  account.verification = status;
  account.verificationHistory ??= [];
  account.verificationHistory.push({
    actor,
    status,
    note,
    at: new Date().toISOString(),
  });
}

export function decide(account: Account, status: string, note: string) {
  if (!decisions[account.verification]?.includes(status) || (status !== 'approved' && !note.trim()))
    return;
  if (
    status === 'approved' &&
    account.verification === 'pending' &&
    (!types.slice(0, 3).includes(account.legal.type) || validate(account.legal))
  )
    return;
  record(account, 'manager', status, note.trim());
}

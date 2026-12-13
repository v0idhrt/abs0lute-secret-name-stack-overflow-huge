import { delMany, get, setMany } from 'idb-keyval';
import { z } from 'zod';
import type { PortfolioCase } from '@/entities/session';

export const kinds = ['Коммерческий', 'Некоммерческий'] as const;
export const documents = ['contract', 'evidence'] as const;
export type Slot = (typeof documents)[number];
export type Files = NonNullable<PortfolioCase['documents']>;
export const labels = {
  title: 'Название проекта',
  industry: 'Отрасль',
  period: 'Период реализации',
  role: 'Ваша роль и вклад',
  task: 'Задача',
  solution: 'Решение',
  stack: 'Технологии',
  result: 'Результат',
  price: 'Стоимость вашей части работ, ₽',
  entity: 'Через какое юрлицо выполнялись работы',
  entityRelation: 'ИНН и связь с другим юрлицом',
  contract: 'Договор или заказ',
  evidence: 'Акт или подтверждение выполнения',
};
const required = z.string().trim().min(1);
const schema = z.object({
  type: z.enum(kinds),
  title: required,
  industry: required,
  period: required,
  role: required,
  task: required,
  solution: required,
  stack: required,
  result: required,
});
export function problem(fields: PortfolioCase['fields'], files: Files) {
  const parsed = schema.safeParse(fields);
  if (!parsed.success) {
    const key = parsed.error.issues[0].path[0] as keyof typeof labels;
    return 'Заполните поле «' + (labels[key] || 'Тип кейса') + '»';
  }
  if (fields.type === kinds[0]) {
    if (!/^\d{1,12}$/.test(fields.price) || Number(fields.price) < 1)
      return 'Укажите стоимость в целых рублях больше нуля';
    if (fields.entity && !fields.entityRelation) return 'Укажите ИНН и связь с другим юрлицом';
    if (!files.contract || !files.evidence) return 'Приложите договор и подтверждение выполнения';
  }
}

export function summary(f: PortfolioCase['fields']) {
  return [f.industry, f.period, f.role, f.task, f.solution, f.stack, f.result]
    .filter(Boolean)
    .join(' · ');
}

export function history(item: PortfolioCase | undefined, status: string, note = '') {
  return [...(item?.history ?? []), { status, note, at: new Date().toISOString() }];
}

export function fileError(file: File) {
  if (!file.size || file.size > 10 * 1024 * 1024) return 'Выберите непустой файл до 10 МБ';
  if (
    !/\.(pdf|png|jpe?g)$/i.test(file.name) ||
    !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)
  )
    return 'Допустимы PDF, PNG и JPEG';
}

export function readDocument(id: string) {
  return get<File>('podelu-case:' + id);
}

export async function storeDocuments(
  files: Files,
  uploads: Partial<Record<Slot, File>>,
  photos: [string, File][] = [],
) {
  const next = { ...files };
  const entries: [string, File][] = [...photos];
  for (const slot of documents) {
    const file = uploads[slot];
    if (!file) continue;
    const id = crypto.randomUUID();
    next[slot] = { id, name: file.name };
    entries.push(['podelu-case:' + id, file]);
  }
  if (entries.length) await setMany(entries);
  return next;
}

export async function discardRemoved(before: Files, after: Files) {
  const keys = documents.flatMap((slot) =>
    before[slot] && before[slot].id !== after[slot]?.id ? ['podelu-case:' + before[slot].id] : [],
  );
  if (keys.length) await delMany(keys);
}

import type { CustomerCatalogueQuery } from '@/entities/session';
import { type Candidate, terms } from './project';
import { approved, type Customer, snapshot, text } from './specification';

type Offer = {
  industry: string;
  kind: string;
  technology: string;
  letter: string;
  quote?: { price: number; weeks: number; fixed: boolean };
};

export const offers: Record<string, Offer> = {
  contour: {
    industry: 'Медицина',
    kind: 'Автоматизация',
    technology: 'Битрикс24',
    letter: 'Сначала подключим один канал и проверим маршрутизацию заявок вместе с менеджерами.',
    quote: { price: 480000, weeks: 8, fixed: false },
  },
  metric: {
    industry: 'Торговля',
    kind: 'Аналитика',
    technology: '1С',
    letter:
      'Начнём с проверки выгрузок. Передадим инструкции и проведём обучение для вашей команды.',
    quote: { price: 320000, weeks: 6, fixed: true },
  },
  studio: {
    industry: 'Дистрибуция',
    kind: 'Веб-сервис',
    technology: 'React',
    letter:
      'Какие роли пользователей и внешние системы нужно поддержать? После уточнения сможем оценить проект.',
  },
};

export const emptyFilters = {
  query: '',
  industry: '',
  kind: '',
  skill: '',
  technology: '',
  budget: '',
  weeks: '',
};

export function matches(team: Candidate, filters: typeof emptyFilters) {
  const entry = offers[team.id];
  const industry = entry?.industry ?? team.industries?.[0];
  const kind = entry?.kind ?? team.solutionTypes?.[0];
  const quote = entry?.quote ?? team.quote;
  const haystack = [
    team.name,
    team.about,
    ...team.skills,
    ...team.directions,
    ...team.technologies,
    ...team.entries.map((e) => e.title),
    entry?.industry,
    entry?.technology,
    entry?.kind,
  ]
    .join(' ')
    .toLowerCase();
  return (
    filters.query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((word) => haystack.includes(word)) &&
    (!filters.industry ||
      industry === filters.industry ||
      (team.industries ?? []).includes(filters.industry)) &&
    (!filters.kind || kind === filters.kind || (team.solutionTypes ?? []).includes(filters.kind)) &&
    (!filters.technology ||
      entry?.technology === filters.technology ||
      team.technologies.includes(filters.technology)) &&
    (!filters.skill || team.skills.includes(filters.skill)) &&
    (!filters.budget || (quote ? quote.price <= Number(filters.budget) : true)) &&
    (!filters.weeks || (quote ? quote.weeks <= Number(filters.weeks) : true))
  );
}

export function listing(c: Customer) {
  const { price, time } = terms(c);
  const context = [text(c, 'industry'), text(c, 'scale')].filter(Boolean).join(' · ');
  return [
    text(c, 'problem'),
    snapshot({ ...c, context: context || 'Профиль скрыт' }),
    text(c, 'notes') && 'Примечания\n' + text(c, 'notes'),
    price + ' · ' + time,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function isPublished(c: Customer) {
  return approved(c) && !!c.publishedAt && c.listing === listing(c);
}

export function winner(c: Customer) {
  return text(c, 'chosenTeam');
}

export function catalogueFilters(filters: typeof emptyFilters): CustomerCatalogueQuery {
  const positiveInteger = (value: string) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : undefined;
  };
  return {
    q: filters.query.trim() || undefined,
    industry: filters.industry || undefined,
    solutionType: filters.kind || undefined,
    skill: filters.skill || undefined,
    technology: filters.technology || undefined,
    projectBudgetRub: positiveInteger(filters.budget),
    weeks: positiveInteger(filters.weeks),
  };
}

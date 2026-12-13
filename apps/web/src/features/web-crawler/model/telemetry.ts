import type { CrawlFieldKey } from '@app/shared';
import type { DomToken } from './dom-scanner';

export const FIELD_TELEMETRY = {
  company: { chip: 'Компания', label: 'Компания', reading: 'Ищу название компании' },
  industry: { chip: 'Сфера', label: 'Сфера', reading: 'Определяю сферу' },
  services: { chip: 'Услуга', label: 'Услуги', reading: 'Выписываю услуги' },
  software: { chip: 'ИТ-стек', label: 'ИТ-стек', reading: 'Ищу ИТ-системы' },
  scale: { chip: 'Масштаб', label: 'Масштаб', reading: 'Оцениваю масштаб' },
  contacts: { chip: 'Контакт', label: 'Контакты', reading: 'Сверяю контакты' },
} satisfies Record<CrawlFieldKey, { chip: string; label: string; reading: string }>;

type Token = Pick<DomToken, 'kind' | 'text' | 'region' | 'primary' | 'href'>;
type Scan = {
  token: Token;
  field?: CrawlFieldKey;
  locked?: boolean;
  harvested?: boolean;
  user?: boolean;
  source?: 'site' | 'synth';
  label?: string;
};

export function classifyDomToken(token: Token) {
  if (token.region === 'footer') return 'Реквизиты';
  if (token.href?.startsWith('mailto:')) return 'Почта';
  if (token.href?.startsWith('tel:')) return 'Телефон';
  switch (token.kind) {
    case 'heading':
      return token.primary ? 'Заголовок' : 'Подзаголовок';
    case 'link':
      return token.region === 'nav' ? 'Меню' : 'Ссылка';
    case 'contact':
      return token.text.includes('@') ? 'Почта' : 'Телефон';
    case 'inn':
      return 'ИНН';
    case 'tech':
      return 'ИТ-система';
    case 'number':
      return 'Показатель';
    default:
      return 'Текст';
  }
}

export function buildCanvasChipText(scan: Scan) {
  const { token, field, locked, harvested, user } = scan;
  if (user) {
    return harvested
      ? { label: 'Выделено вами ✓', status: '✓ закреплено' }
      : { label: 'Вы выбрали', status: locked ? 'читаю ваш фрагмент' : 'иду к фрагменту' };
  }
  if (scan.source)
    return {
      label: scan.source === 'synth' ? 'Открытые источники' : harvested ? 'Сверено ✓' : scan.label,
      status: harvested ? '✓ в досье' : locked ? 'сверяю…' : 'иду к факту',
    };
  if (field) {
    return {
      label: FIELD_TELEMETRY[field].chip,
      status: harvested ? '✓ в досье' : locked ? 'читаю…' : 'иду к факту',
    };
  }
  const label = classifyDomToken(token);
  const status = {
    Заголовок: 'смотрю структуру',
    Подзаголовок: 'смотрю структуру',
    Меню: 'смотрю структуру',
    Ссылка: 'смотрю структуру',
    ИНН: 'сверяю ИНН',
    Телефон: 'проверяю контакт',
    Почта: 'проверяю контакт',
    Реквизиты: 'проверяю реквизиты',
    Показатель: 'ищу цифры о бизнесе',
    'ИТ-система': 'сверяю систему',
    Текст: 'просматриваю',
  }[label];
  return { label, status: locked ? status : '' };
}

export function buildLoupeReadout(
  { token, field, harvested, user, source, label }: Scan,
  progress: number,
) {
  const percent = `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`;
  if (user) {
    return {
      text: harvested ? '✓ Выделено вами' : 'Ваш фрагмент · читаю',
      percent,
      tone: 'user',
    };
  }
  if (source)
    return {
      text:
        source === 'synth' ? 'Открытые источники' : harvested ? 'Сверено ✓' : 'Сверяю: ' + label,
      percent,
      tone: harvested ? 'ok' : undefined,
    };
  if (field) {
    const info = FIELD_TELEMETRY[field];
    return {
      text: harvested ? `✓ Добавлено: ${info.label}` : info.reading,
      percent,
      tone: harvested ? 'ok' : undefined,
    };
  }
  const text = {
    Заголовок: 'Изучаю структуру · заголовок',
    Подзаголовок: 'Изучаю структуру · подзаголовок',
    Меню: `Изучаю меню · «${token.text.slice(0, 24)}»`,
    Ссылка: 'Читаю название ссылки',
    ИНН: 'Проверяю реквизиты',
    Реквизиты: 'Проверяю реквизиты',
    Телефон: 'Проверяю телефон',
    Почта: 'Проверяю почту',
    Показатель: 'Нахожу цифры о бизнесе',
    'ИТ-система': 'Вижу упоминание системы',
    Текст: 'Читаю текст страницы',
  }[classifyDomToken(token)];
  return { text, percent, tone: undefined };
}

const plural = new Intl.PluralRules('ru');

export function formatCount(count: number, one: string, few: string, many: string) {
  const form = plural.select(count);
  return `${count} ${form === 'one' ? one : form === 'few' ? few : many}`;
}

export function buildHudStatus({
  phase,
  facts,
  scan,
  section,
  arrived,
  brief,
  callsign,
  pipeline,
  final,
  waiting,
  slow,
  host,
  blocked,
}: {
  callsign?: string;
  pipeline?: import('./useCrawlerTour').CrawlPipeline;
  final?: boolean;
  waiting?: boolean;
  host?: string;
  slow?: boolean;
  blocked?: boolean;
  phase: 'connecting' | 'scanning' | 'extracting' | 'done' | 'error';
  facts: number;
  scan?: Scan;
  section?: string;
  arrived?: boolean;
  brief?: boolean;
}) {
  const count = facts ? formatCount(facts, 'факт', 'факта', 'фактов') : '';
  if (callsign) {
    const prefix = callsign + ' · ';
    const suffix = count ? ' · ' + count : '';
    if (phase === 'error') return 'Автосбор прервался — продолжаем по заявке';
    if (final) return 'Готово · собрано ' + formatCount(facts, 'факт', 'факта', 'фактов');
    if (section)
      return '01 · ' + (arrived ? 'Раздел «' + section + '»' : 'Перехожу в «' + section + '»');
    if (scan?.user) return prefix + 'Читаю выбранный вами фрагмент';
    if (scan?.source)
      return (
        prefix +
        (scan.source === 'site' ? 'Сверяю на сайте: ' : 'Сверяю с открытыми источниками: ') +
        scan.label
      );
    if (scan?.field)
      return (
        prefix +
        (scan.locked ? 'Читаю: ' + FIELD_TELEMETRY[scan.field].label : 'Иду к факту') +
        suffix
      );
    if (pipeline === 'upload') return 'Загружаю заявку…';
    if (pipeline === 'session') return 'Готовлю вопросы брифа…';
    if (waiting)
      return slow ? 'Сайт отвечает медленно — жду' : 'Открываю ' + (host || 'сайт') + '…';
    if (blocked && phase !== 'done') return 'Сайт не ответил — читаю открытую карточку';
    if (phase === 'extracting') return prefix + 'Сверяю факты' + suffix;
    if (phase !== 'done')
      return (
        prefix +
        (brief
          ? 'Читаю вашу заявку'
          : callsign === '03'
            ? 'Проверяю реквизиты'
            : 'Осматриваю страницу') +
        suffix
      );
  }
  if (section) return arrived ? `Раздел «${section}»` : `Перехожу в «${section}»`;
  if (scan?.user) return 'Читаю выбранный вами фрагмент';
  if (phase === 'done') return count ? `Готово · собрано ${count}` : 'Обход завершён';
  const activity =
    phase === 'error'
      ? 'Автосбор прервался'
      : scan?.field
        ? scan.locked
          ? `Читаю: ${FIELD_TELEMETRY[scan.field].label.toLowerCase()}`
          : 'Иду к факту'
        : brief
          ? 'Читаю вашу заявку'
          : phase === 'connecting'
            ? 'Открываю сайт…'
            : 'Осматриваю страницу';
  return count ? `${activity} · ${count}` : activity;
}

export function formatTrailCrumb(sections: readonly string[]) {
  return sections.join(' → ');
}

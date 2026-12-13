import type { DiagnosisPair } from '@app/shared';
import type { DemoState } from '@/entities/session';
import { recommend } from './diagnosis';

export type Customer = DemoState['customer'];
export const scales = ['До 10 человек', '11–50 человек', '51–250 человек', 'Более 250 человек'];
export const aiOptions = ['Не требуется', 'Может пригодиться', 'Нужно проверить на пилоте'];

export function text(c: Customer, key: string) {
  return typeof c[key] === 'string' ? c[key] : '';
}

function item(c: Customer, key: string, index: number) {
  return Array.isArray(c[key]) ? c[key][index] : '';
}

export function assess(problem: string, c: Customer) {
  const sales = /заявк|crm|продаж|клиент/i.test(problem);
  const analytics = /отч[её]т|данн|аналит/i.test(problem);
  const software = text(c, 'software');
  return {
    cause: sales
      ? 'Обращения поступают из разных каналов без единого учёта.'
      : analytics
        ? 'Данные из разных систем приходится сводить вручную.'
        : 'В процессе могут быть повторяющиеся ручные операции.',
    reason: sales
      ? 'Единая очередь помогает отслеживать ответственного и сроки ответа.'
      : analytics
        ? 'Общий источник данных снижает число ручных сверок.'
        : 'Пилот позволит проверить эффект до внедрения во всей компании.',
    ai: /распозна|классифиц|прогноз|нейросет/i.test(problem) ? aiOptions[2] : aiOptions[0],
    solution:
      recommend(problem) + (software ? ' Проверить интеграцию с системой «' + software + '».' : ''),
  };
}

export function pairs(c: Customer) {
  const problems =
    Array.isArray(c.problems) && c.problems.length ? c.problems : [text(c, 'problem')];
  return problems.map((problem, index) => {
    if (c.sessionId) {
      return {
        problem: item(c, 'problems', index) || '',
        cause: item(c, 'causes', index) || '',
        solution: item(c, 'solutions', index) || '',
        target: item(c, 'targets', index) || '',
        reason: item(c, 'reasons', index) || '',
        ai: item(c, 'aiNeeds', index) || '',
      };
    }
    const defaults = assess(problem, c);
    return {
      problem,
      cause: item(c, 'causes', index) || defaults.cause,
      solution: item(c, 'solutions', index) || defaults.solution,
      target: item(c, 'targets', index) || text(c, 'expected'),
      reason: item(c, 'reasons', index) || defaults.reason,
      ai: item(c, 'aiNeeds', index) || defaults.ai,
    };
  });
}

export function displayPair({ problem, cause, target, solution, reason, aiNeeded }: DiagnosisPair) {
  return { problem, cause, target, solution, reason, ai: aiNeeded };
}

export function savePairs(list: ReturnType<typeof pairs>) {
  return {
    problems: list.map((p) => p.problem),
    solutions: list.map((p) => p.solution),
    causes: list.map((p) => p.cause),
    targets: list.map((p) => p.target),
    reasons: list.map((p) => p.reason),
    aiNeeds: list.map((p) => p.ai),
    problem: list[0].problem,
    expected: list[0].target,
  };
}

export function estimate(c: Customer) {
  if (c.sessionId) {
    const format = (key: string, unit: string) => {
      const from = text(c, key + 'Min');
      const to = text(c, key + 'Max');
      if (!from || !to) return 'Пока не определено';
      return Number(from).toLocaleString('ru-RU') + '–' + Number(to).toLocaleString('ru-RU') + unit;
    };
    return { price: format('estimatePrice', ' ₽'), time: format('estimateWeeks', ' недель') };
  }
  const list = pairs(c);
  const points =
    list.length -
    1 +
    Number(!!text(c, 'software')) +
    Number(scales.indexOf(text(c, 'scale')) >= 2) +
    Number(list.some((p) => p.ai !== aiOptions[0]));
  return {
    price: 350 + points * 120 + '–' + (780 + points * 240) + ' тыс. ₽',
    time: 6 + points * 2 + '–' + (12 + points * 3) + ' недель',
  };
}

export function documentFields(c: Customer) {
  const list = pairs(c);
  const context = ['company', 'industry', 'business', 'scale', 'software']
    .map((key) => text(c, key))
    .filter(Boolean);
  return {
    context: context.join(' · ') || 'Контекст компании не указан',
    goal: [...new Set(list.map((p) => p.target))].join('\n'),
    scope: list
      .map((p, i) => i + 1 + '. ' + p.problem + '\n' + p.solution + '\nИИ — ' + p.ai.toLowerCase())
      .join('\n\n'),
    acceptance: list
      .map(
        (p, i) =>
          i +
          1 +
          '. Для задачи «' +
          p.problem +
          '» проверить на пилоте результат «' +
          p.target +
          '» и согласовать итог с заказчиком.',
      )
      .join('\n'),
  };
}

export const sections = {
  context: 'Контекст компании',
  goal: 'Цель проекта',
  scope: 'Объём работ',
  acceptance: 'Критерии приёмки',
};

export function specificationSection(c: Customer, key: string) {
  const main = text(c, key);
  const extras =
    key === 'scope'
      ? [
          ['requirements', 'Требования'],
          ['deliverables', 'Результаты работ'],
        ]
      : key === 'acceptance'
        ? [
            ['timeline', 'Сроки'],
            ['risks', 'Риски'],
          ]
        : [];
  return [
    main,
    ...extras.flatMap(([field, title]) => {
      const value = text(c, field);
      return value ? [title + '\n' + value] : [];
    }),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function snapshot(c: Customer) {
  return [
    'Техническое задание · версия ' + (text(c, 'version') || '1'),
    ...Object.entries(sections).map(([key, title]) => title + '\n' + specificationSection(c, key)),
  ].join('\n\n');
}

export function approved(c: Customer) {
  // Older demo projects already at matching have a completed brief but no version metadata.
  if (!('approval' in c)) return Boolean(c.goal && c.scope && c.acceptance && !c.problems);
  return !!c.version && c.approval === c.version;
}

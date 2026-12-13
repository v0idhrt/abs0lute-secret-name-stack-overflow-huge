import { z } from 'zod';

export const industries = ['Торговля', 'Услуги', 'Производство', 'ИТ', 'Другая'];
export const areas = ['Продажи', 'Работа с клиентами', 'Внутренние процессы', 'Аналитика'];
export const statuses = ['Да', 'Нет', 'Не знаю'];
export const stages = [
  'Заявка получена',
  'Анализируем информацию о компании',
  'Изучаем первоначальный запрос',
  'Определяем бизнес-процессы и симптомы',
  'Формируем уточняющие вопросы',
];

export function scenario(segment: string) {
  if (segment === 'Есть боль, есть решение')
    return {
      question: 'Насколько подробно вы продумали решение?',
      options: ['Есть концепция', 'Есть требования', 'Есть прототип'],
      result: 'Как поймёте, что решение работает?',
    };
  if (segment === 'Нет проблемы, ищу точки роста')
    return {
      question: 'Где вы хотите найти точки роста?',
      options: ['Выручка', 'Экономия времени', 'Качество обслуживания'],
      result: 'Какой показатель хотите улучшить?',
    };
  return {
    question: 'Как часто возникает проблема?',
    options: ['Каждый день', 'Иногда', 'Пока неясно'],
    result: 'Какой результат хотите получить?',
  };
}

export const diagnosisSchema = z.object({
  industry: z.string().trim().min(1, 'Выберите отрасль'),
  areas: z.array(z.enum(areas)).min(1, 'Выберите хотя бы одну область'),
  priority: z.string().min(1, 'Выберите вариант'),
  system: z.enum(statuses, { error: 'Выберите ответ' }),
  software: z.string().trim().max(200),
  expected: z.string().trim().min(1, 'Опишите желаемый результат').max(1500),
  additional: z.string().trim().max(1500),
});

export type Answers = z.infer<typeof diagnosisSchema>;

export function recommend(problem: string) {
  if (/заявк|crm|продаж/i.test(problem))
    return 'Объединить каналы в CRM, настроить маршрутизацию и контроль обработки заявок.';
  if (/отч[её]т|данн|аналит/i.test(problem))
    return 'Объединить источники данных и автоматизировать отчётность.';
  return 'Описать текущий процесс, автоматизировать ручные этапы и проверить результат на пилоте.';
}

export function results(problem: string, answers: Answers) {
  const problems = [
    ...new Set(
      [
        problem.trim() || answers.expected,
        ...answers.additional.split('\n').map((line) => line.trim()),
      ].filter(Boolean),
    ),
  ];
  const software = answers.system === 'Да' ? answers.software : '';
  const advice = software
    ? ' Проверить интеграцию с системой «' + software + '».'
    : answers.system === 'Нет'
      ? ' Начать с пилота на одном процессе.'
      : '';
  const focus = answers.areas.includes('Аналитика')
    ? ' Определить метрики и источники данных.'
    : '';
  return {
    ...answers,
    software,
    problems,
    solutions: problems.map((item, index) => recommend(item) + (index === 0 ? advice + focus : '')),
  };
}

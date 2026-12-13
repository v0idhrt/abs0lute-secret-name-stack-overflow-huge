import { type Order, providerMarketOrders } from '@/entities/order';
import type { Account, DemoState, PortfolioCase, Project } from './store';

export const showcaseClient = '79000000100';
export const showcaseProvider = '79000000101';
const studio = 'Студия «Север»';
const company = 'ООО «Маяк Маркет»';
const identity = 'showcase-north';

const portfolio = [
  [
    'Единое окно продаж',
    'Услуги',
    'Битрикс24',
    'Объединили почту, сайт и телефонию в CRM',
    'Ответ на заявку за 7 минут вместо 40',
  ],
  [
    'Планирование поставок',
    'Торговля',
    'Python',
    'Рассчитали потребность по остаткам и сезонности',
    'Дефицит сократился на 18%',
  ],
  [
    'Маршруты курьеров',
    'Логистика',
    'Python',
    'Учли пробки и интервалы доставки',
    'Пробег уменьшился на 12%',
  ],
  [
    'Отчёт о маржинальности',
    'Торговля',
    'Power BI',
    'Свели продажи и себестоимость из пяти систем',
    'Отчёт готов за 3 минуты',
  ],
  [
    'Кабинет дилера',
    'Производство',
    'TypeScript',
    'Перенесли заказы и документы в личный кабинет',
    '67% заказов оформляются без звонка',
  ],
  [
    'Контроль качества',
    'Производство',
    'PostgreSQL',
    'Связали дефекты с партиями продукции',
    'Возвраты снизились на 14%',
  ],
  [
    'Согласование счетов',
    'Услуги',
    '1С',
    'Настроили маршрутизацию счетов по бюджетам',
    'Согласование занимает один день',
  ],
  [
    'Поддержка пользователей',
    'ИТ',
    'Python',
    'Внедрили поиск по базе знаний',
    'Треть запросов решается без оператора',
  ],
  [
    'Онлайн-запись в клинику',
    'Услуги',
    'TypeScript',
    'Синхронизировали расписание восьми филиалов',
    'Неявки снизились на 22%',
  ],
  [
    'Сверка складских остатков',
    'Логистика',
    '1С',
    'Добавили проверку расхождений по штрихкодам',
    'Инвентаризация быстрее на 34%',
  ],
  [
    'Прогноз оттока подписчиков',
    'ИТ',
    'Python',
    'Создали модель на истории платежей',
    'Продления выросли на 9%',
  ],
  [
    'Анализ возвратов',
    'Торговля',
    'Power BI',
    'Сгруппировали причины по категориям',
    'Выявили 16 проблемных позиций',
  ],
  [
    'Электронные путевые листы',
    'Логистика',
    'TypeScript',
    'Автоматизировали выпуск путевых листов',
    'Оформление за 2 минуты',
  ],
  [
    'Карта пунктов переработки',
    'Услуги',
    'TypeScript',
    'Собрали открытый каталог с фильтрами',
    'На карте 280 пунктов',
  ],
  [
    'Планировщик волонтёров',
    'Услуги',
    'PostgreSQL',
    'Сделали календарь смен для фонда',
    'Подключили 90 волонтёров',
  ],
  [
    'Тренажёр SQL',
    'ИТ',
    'PostgreSQL',
    'Разработали интерактивные учебные задачи',
    'Курс закончили 120 студентов',
  ],
];

function cases(): PortfolioCase[] {
  return portfolio.map(([title, industry, stack, solution, result], i) => {
    const commercial = i < 13;
    const role = 'Аналитика, разработка и внедрение';
    const period = String(2025 - Math.floor(i / 6));
    return {
      id: 'north-' + i,
      status: 'Подтверждён',
      fields: {
        title,
        industry,
        role,
        period,
        task: title,
        solution,
        stack,
        result,
        summary: [industry, period, role, solution, stack, result].join(' · '),
        type: commercial ? 'Коммерческий' : 'Некоммерческий',
        price: commercial ? String(320000 + i * 45000) : '',
        nda: i === 11 || i === 12 ? 'yes' : '',
      },
    };
  });
}

const orders: [string, string, string, number, number][] = [
  [
    'Автоматизация обработки заказов',
    'Заявки из магазинов теряются в почте',
    'Объединить заявки в CRM и назначать ответственных',
    670000,
    8,
  ],
  [
    'Аналитика продаж по регионам',
    'Отчёты сводятся вручную',
    'Построить дашборд выручки и маржи по филиалам',
    420000,
    6,
  ],
  [
    'Программа лояльности',
    'Бонусы не синхронизируются с сайтом',
    'Внедрить единый баланс бонусов и историю списаний',
    960000,
    12,
  ],
  [
    'Контроль доставок',
    'Клиенты звонят за статусом заказа',
    'Добавить отслеживание доставки и уведомления',
    510000,
    7,
  ],
  [
    'Кабинет оптового покупателя',
    'Прайсы рассылаются вручную',
    'Открыть персональные цены и повтор заказов',
    1350000,
    16,
  ],
  [
    'Цифровая приёмка товара',
    'Склад сверяет накладные на бумаге',
    'Подключить сканеры и сверку с 1С',
    730000,
    9,
  ],
  [
    'Подбор товаров на сайте',
    'Поиск не учитывает синонимы',
    'Настроить подсказки и поиск по характеристикам',
    580000,
    7,
  ],
  [
    'Возвраты без звонков',
    'Возврат требует визита в магазин',
    'Сделать форму возврата и контроль сроков',
    460000,
    6,
  ],
  [
    'Мониторинг цен',
    'Менеджеры вручную сравнивают прайсы',
    'Сопоставлять позиции из файлов поставщиков',
    350000,
    5,
  ],
  [
    'Расписание сотрудников',
    'Смены пересекаются в праздничные дни',
    'Внедрить календарь с проверкой доступности',
    290000,
    4,
  ],
  [
    'База знаний для продавцов',
    'Инструкции разбросаны по чатам',
    'Создать каталог инструкций с поиском',
    310000,
    5,
  ],
  [
    'Сверка платежей',
    'Оплаты сверяют по выпискам',
    'Автоматически связывать платёж и заказ',
    620000,
    8,
  ],
];

function deal(index: number, order: Order): Project {
  const external = index === 6;
  const status = [
    'Оффер отправлен',
    'Ожидает резервирования',
    'В работе',
    'На приёмке',
    'Принят',
    'Согласовано',
  ][index - 1];
  const terms = {
    version: '1',
    author: 'contractor',
    amount: String(order.budget),
    weeks: String(order.weeks),
    scope: order.summary,
    start: '2026-11-01',
    stages: 'Прототип, пилот в одном магазине, запуск сети',
    responsibility: 'Маяк предоставляет данные, Север выполняет внедрение',
    acceptance: 'Пройти 20 сценариев без ошибок',
    payment: 'По этапам',
    changes: 'Согласовать письменно',
    cancel: 'Оплатить принятые этапы',
    metric: 'Время операции',
    unit: 'мин',
    direction: 'Снижение',
    baseline: '12',
    source: 'Журнал за октябрь',
    method: 'Среднее за неделю',
    owner: 'Аналитик',
    date: '2027-03-01',
    metric2: 'Ошибки за смену',
    unit2: 'шт.',
    direction2: 'Снижение',
    baseline2: '8',
    source2: 'Отчёт за октябрь',
    method2: 'Среднее по магазинам',
    owner2: 'Руководитель отдела',
    date2: '2027-03-01',
  };
  return {
    kind: external ? 'external' : 'safe',
    status,
    terms,
    versions: [terms],
    events: ['Исполнитель предложил условия', status],
    agreement: {
      proposer: 'contractor',
      revision: order.id,
      accepted: index === 1 ? undefined : 1,
    },
    ...(index === 5
      ? {
          metricsStatus: 'Проверено',
          published: true,
          metrics: { measured: '4', measured2: '1' },
        }
      : {}),
  };
}

export function showcase(base: DemoState): DemoState {
  const state = structuredClone(base);
  const team: Account = {
    name: 'Андрей Власов',
    company: studio,
    identity,
    verification: 'approved',
    profile: {
      format: 'ИТ-компания или студия',
      about:
        'Разрабатываем корпоративные сервисы, интегрируем CRM и 1С, внедряем аналитику для торговых сетей.',
      region: 'Казань',
      workMode: 'Оба варианта',
      teamSize: '28',
      minBudget: '250000',
      email: 'hello@north.example',
      website: 'https://north.example',
      portfolioLink: 'https://north.example/work',
      professionalLink: 'https://north.example/team',
      services: ['Интеграция', 'Разработка', 'Автоматизация', 'Аналитика данных'],
      solutions: ['CRM-система', 'Веб-приложение', 'BI-система'],
      technologies: ['Python', 'TypeScript', 'Битрикс24', 'PostgreSQL', '1С', 'Power BI'],
      industries: ['Торговля', 'Логистика', 'Услуги', 'ИТ', 'Производство'],
      achievements: '16 подтверждённых кейсов. Внедрения в пяти отраслях.',
      mail: 'yes',
    },
    legal: {
      type: 'Юридическое лицо',
      inn: '7701234560',
      legalName: 'ООО «Север»',
      registrationId: '1237700123456',
      representative: 'Андрей Власов',
      role: 'Директор',
      authority: 'Устав',
    },
    cases: cases(),
    projects: {},
    responses: {},
    threads: {},
    orders: {},
  };
  state.active = showcaseProvider;
  state.phone = { client: showcaseClient, provider: showcaseProvider };
  state.clients[showcaseClient] = 'Мария Белова';
  state.accounts[showcaseProvider] = team;
  state.selections = {};
  state.showcaseProjects = {};
  orders.forEach(([title, problem, summary, budget, weeks], index) => {
    const id = 'mayak-' + (index + 1);
    const selected = index >= 1 && index <= 6;
    const createdAt = new Date(Date.UTC(2026, 9, 25 - index)).toISOString();
    const order: Order = {
      id,
      title,
      problem,
      summary,
      budget,
      weeks,
      version: '1',
      industry: 'Торговля',
      scale: '51–250 человек',
      createdAt,
      spec: [title, problem, summary, 'Проверить 20 сценариев в пилотном магазине'].join('\n'),
      notes: 'Начать с пилота в Казани.',
    };
    const customer: DemoState['customer'] = {
      draftId: id,
      company,
      industry: 'Торговля',
      scale: '51–250 человек',
      website: 'https://mayak.example',
      business: 'Сеть из 18 магазинов товаров для дома и интернет-магазин',
      software: '1С, Битрикс24',
      context: company + ' · Розничная торговля · 18 магазинов',
      problem: title,
      request: problem,
      problems: [problem],
      solutions: [summary],
      expected: summary,
      goal: summary,
      scope: summary,
      acceptance: 'Пройти 20 сценариев без ошибок',
      notes: order.notes!,
      priceMin: String(budget - 100000),
      priceMax: String(budget),
      weeksMin: String(weeks - 1),
      weeksMax: String(weeks),
      version: '1',
      approval: '1',
      confirmed: 'yes',
      favorites: [identity, 'metric'],
      ['team:' + identity]: studio,
    };
    state.showcaseProjects![id] = { customer };
    if (index === 0) {
      state.customer = customer;
      state.orderId = id;
    }
    if (index >= 10) return;
    const status = selected
      ? index === 1
        ? 'Исполнитель выбран'
        : 'Перешло в проект'
      : index === 8
        ? 'Новое'
        : index === 9
          ? 'В обсуждении'
          : 'Условия предложены';
    state.invites.push({
      ...order,
      recipient: identity,
      status,
      history: status === 'Новое' ? [status] : ['Новое', status],
      letter: 'Добрый день! Посмотрите задачу и предложите сроки пилота.',
    });
    customer['seen:' + identity] = 'Новое';
    if (index === 8) return;
    team.orders![id] = order;
    team.threads[id] = [
      {
        author: 'contractor',
        text: 'По задаче «' + title + '» можем начать с одного магазина. Есть тестовые данные?',
      },
      {
        author: 'customer',
        text: 'Да, подготовим выгрузку и доступ к тестовой базе.',
      },
    ];
    if (index === 9) return;
    team.responses[id] = {
      status: selected
        ? index === 1
          ? 'Исполнитель выбран'
          : 'Перешёл в проект'
        : index === 0
          ? 'На рассмотрении'
          : 'Отправлен',
      fields: {
        pricing: 'Фиксированная',
        amount: String(budget),
        weeks: String(weeks),
        letter: 'Предлагаем пилот и поэтапный запуск. ' + summary + '.',
        cases: portfolio[0][0],
      },
    };
    if (selected) {
      customer.chosenTeam = identity;
      customer.chosenName = studio;
      state.selections![id] = identity;
      team.projects[id] = deal(index, order);
    }
  });
  return state;
}

export function addDemoContacts(state: DemoState) {
  const team = state.accounts[showcaseProvider];
  if (!team || !state.showcaseProjects) return;
  const covers: Record<string, string> = {
    'north-0': 'contour',
    'north-3': 'metric',
    'north-4': 'studio',
  };
  for (const item of team.cases) {
    if (!item.photos && !item.history?.length && covers[item.id]) item.photos = [covers[item.id]];
  }
  if (state.demoContacts) return;
  state.demoContacts = true;
  team.favorites ??= ['demo-crm', 'demo-bi', 'demo-portal'];
  const peers = ['ООО «Форма»', 'Бюро «Линия»', 'Группа «Вектор»'];
  for (const [i, name] of peers.entries()) {
    const order = providerMarketOrders[i];
    team.orders ??= {};
    team.orders[order.id] ??= { ...order, customerName: name };
    team.threads[order.id] ??= [
      {
        author: 'customer',
        text: [
          'Сможете подключить ещё один канал заявок?',
          'Пришлю пример отчёта за прошлый месяц.',
          'Какие данные нужны для расчёта стоимости?',
        ][i],
      },
    ];
  }
  const others = Object.values(state.accounts).filter((a) =>
    ['metric', 'studio', 'contour'].includes(a.identity),
  );
  for (const [i, other] of others.entries()) {
    const id = 'mayak-' + (10 + i);
    const c = state.showcaseProjects[id]?.customer;
    if (
      !c ||
      state.invites.some((invite) => invite.id === id && invite.recipient === other.identity)
    )
      continue;
    c['team:' + other.identity] = other.company;
    state.invites.push({
      id,
      title: String(c.problem),
      industry: 'Торговля',
      problem: String(c.request),
      summary: String(c.scope),
      spec: String(c.acceptance),
      version: '1',
      recipient: other.identity,
      status: 'В обсуждении',
      history: ['Новое', 'В обсуждении'],
    });
    other.threads[id] ??= [
      {
        author: 'contractor',
        text: [
          'Есть похожий кейс. Показать, как мы организовали смены?',
          'Сколько сотрудников будут пользоваться базой знаний?',
          'Предлагаем обсудить интеграцию с учётной системой.',
        ][i],
      },
    ];
  }
}

// Used only by the isolated viewer when a screen is picked from the map.
export function preparePreview(state: DemoState, screen: string) {
  const orders: Record<string, string> = {
    'provider-order': 'demo-crm',
    'provider-response': 'demo-crm',
    'provider-deal': 'demo-crm',
    'provider-offer': 'mayak-2',
    'provider-external': 'mayak-7',
    'provider-work': 'mayak-4',
    'provider-results': 'mayak-6',
  };
  const order = orders[screen];
  if (order && state.accounts[showcaseProvider]?.orders?.[order]) state.orderId = order;
  if (screen === 'provider-case') delete state.editCase;
  const role = screen.startsWith('client-') ? 'client' : 'provider';
  const users = role === 'client' ? state.clients : state.accounts;
  let suffix = 999;
  while (users['7900' + String(suffix).padStart(7, '0')]) suffix++;
  const phone = '7900' + String(suffix).padStart(7, '0');
  if (screen === 'client-code' || screen === 'provider-code') {
    state.challenges ??= {};
    const now = Date.now();
    state.challenges[role] = {
      phone,
      code: '1234',
      retryAt: now + 30000,
      expiresAt: now + 180000,
      request: role === 'client' ? state.pendingRequest?.draftId : undefined,
    };
    delete state.confirmed[role];
  }
  if (screen === 'client-name' || screen === 'provider-register') {
    state.confirmed[role] = phone;
    delete state.challenges?.[role];
  }
}

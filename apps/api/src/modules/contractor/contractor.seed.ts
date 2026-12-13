import { objectStorage } from '@api/core/storage';
import {
  DEMO_CONTRACTOR_MARIA_ORGANIZATION_ID,
  DEMO_CONTRACTOR_PENDING_ORGANIZATION_ID,
  DEMO_CONTRACTOR_RANK_A_ORGANIZATION_ID,
  DEMO_CONTRACTOR_RANK_B_ORGANIZATION_ID,
  DEMO_CONTRACTOR_RANK_C_ORGANIZATION_ID,
  DEMO_CONTRACTOR_YOUNG_ORGANIZATION_ID,
} from '@api/modules/organizations';
import type {
  ContractorPortfolioCase,
  ContractorViolationRecord,
  NonCommercialSubtype,
  SupportingDocumentKind,
  VerifiedImplementationMetricPublic,
} from '@app/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { prepareDocument, storageKey, storeDocument } from './contractor.documents';
import {
  type ContractorRecord,
  draftProfile,
  portfolioCase,
  refresh,
  setLegal,
} from './contractor.profile';
import { contractorProfiles, toRow } from './contractor.schema';

const now = '2026-05-20T10:00:00.000Z';
const pendingId = 'contractor-pending-fin-mismatch';
const caseId = 'technovector-crm';
const evidence = (kind: SupportingDocumentKind, label: string) =>
  prepareDocument(
    caseId,
    {
      kind,
      fileName: `${label}-ТВ-18.txt`,
      mimeType: 'text/plain',
      contractNumberHint: 'ТВ-18',
      redactedByContractor: true,
      contentBase64OrText: `${label} № ТВ-18 от 18.04.2025. ООО «ТехноВектор Групп». Внедрение CRM и миграция сделок, 18 000 000 ₽. Демонстрационный документ.`,
    },
    `technovector-${kind}`,
    now,
  );
const proofs = [
  evidence('contract_proof', 'Договор'),
  evidence('execution_or_payment_proof', 'Акт приёмки'),
];

export async function ensureSeedDocuments() {
  for (const proof of proofs) {
    const key = storageKey(pendingId, proof.document);
    if (!(await objectStorage.headObject(key)).exists) await storeDocument(pendingId, proof);
  }
}

function company(id: string, name: string, inn: string, city: string) {
  const record = draftProfile(id, name, undefined, now);
  const p = record.profile;
  p.isDemoSyntheticData = true;
  Object.assign(p, {
    organizationFormat: 'company',
    headline: 'Сквозная автоматизация входящих заявок и интеграция CRM',
    shortDescription:
      'Объединяем почту, телефонию и сайты в одной очереди лидов. Настраиваем маршрутизацию и обмен с 1С, обучаем отдел продаж.',
    services: [
      'Интеграция информационных систем',
      'Автоматизация бизнес-процессов',
      'Настройка программного обеспечения',
      'Внедрение готовых продуктов',
    ],
    solutionTypes: ['CRM-система', 'Интеграция информационных систем', 'RPA-решение'],
    technologies: [
      'Битрикс24',
      'amoCRM',
      '1С',
      'CRM',
      'Telegram',
      'REST API',
      'Python',
      'PostgreSQL',
      'Excel',
    ],
    industries: ['Логистика', 'Розничная торговля', 'Производство', 'Услуги', 'Оптовая торговля'],
    teamSize: 12,
    city,
    minBudgetRub: 90000,
    typicalBudgetRangeLabel: '90–650 тыс. ₽',
    typicalTimelineLabel: '2–6 недель',
  });
  setLegal(
    p,
    { inn, legalStatus: 'legal_entity', legalName: name, authorityConfirmed: true },
    name,
    now,
  );
  p.verificationStatus = 'approved';
  return record;
}

function specialist(id: string, name: string, inn: string) {
  const record = draftProfile(id, name, undefined, now);
  const p = record.profile;
  p.isDemoSyntheticData = true;
  p.city = 'Москва';
  p.mentorReady = true;
  p.industries = ['Логистика', 'Розничная торговля', 'Образование'];
  p.services = ['Разработка программного обеспечения', 'Аналитика данных'];
  setLegal(p, { inn, legalStatus: 'self_employed', selfEmployedStatusConfirmed: true }, name, now);
  p.verificationStatus = 'approved';
  return record;
}

function project(
  { profile: p }: ContractorRecord,
  title: string,
  problem: string,
  solution: string,
  result: string,
  options: {
    nda?: boolean;
    subtype?: NonCommercialSubtype;
    link?: string;
    ai?: boolean;
    industry?: string;
  } = {},
) {
  const commercial = !options.subtype;
  const item = portfolioCase(
    p.id,
    {
      title,
      projectKind: commercial ? 'commercial' : 'non_commercial',
      nonCommercialSubtype: options.subtype,
      clientIndustry: options.industry ?? 'Логистика',
      clientName: commercial ? `ООО «Заказчик ${p.cases.length + 1}»` : null,
      businessFunction: options.ai ? 'Документооборот' : 'Продажи',
      businessProblem: problem,
      solutionType: p.solutionTypes[0] ?? 'CRM-система',
      approach: options.ai
        ? 'ai_solution'
        : commercial
          ? 'system_integration'
          : 'custom_development',
      usedAi: !!options.ai,
      solutionDescription: solution,
      servicesProvided: p.services,
      technologies: p.technologies,
      contractorRole: p.organizationFormat === 'company' ? 'Генеральный подрядчик' : 'Разработчик',
      contractorContribution: solution,
      periodLabel: '2025 год',
      durationLabel: '4 недели',
      resultDescription: result,
      costRub: commercial ? 280000 + p.cases.length * 35000 : null,
      isNda: !!options.nda,
      publicDisclosureScope: {
        hideClientName: !!options.nda,
        hideProjectCost: !!options.nda,
        hideArchitectureDetails: !!options.nda,
        allowedResultSummary: result,
      },
      mediaLinks: options.link ? [options.link] : [],
      submitForVerification: false,
    },
    undefined,
    now,
  );
  item.id = `${p.id}-case-${p.cases.length + 1}`;
  if (commercial) {
    item.verificationStatus = 'verified';
    item.verifiedAt = now;
  }
  p.cases.push(item);
  return item;
}

function markSafe(
  record: ContractorRecord,
  item: ContractorPortfolioCase,
  onTime: boolean,
  checked: boolean,
) {
  const stats = record.stats;
  stats.completedSafeDealsCount++;
  stats.totalSafeDealsCount++;
  if (onTime) stats.onTimeProjectsCount++;
  else stats.contractorFaultDelaysCount++;
  if (checked) {
    stats.verifiedMetricsProjectsCount++;
    stats.achievedKpiProjectsCount++;
    record.achievedCaseIds.push(item.id);
  }
  item.origin = 'platform_safe_deal';
  item.safeDealBadge = {
    safeDealId: `deal-${item.id}`,
    completedOnTime: onTime,
    actualCostRub: item.costRub,
    actualDurationDays: onTime ? 28 : 37,
    metricsStatus: checked ? 'checked_by_curator' : 'not_evaluated',
    evaluationPeriodLabel: checked ? '30 дней' : null,
    verifiedMetricsSummary: checked
      ? [
          {
            metricName: 'Время обработки',
            unit: 'мин',
            beforeValueLabel: '20',
            afterValueLabel: '5',
            effectSummary: item.resultDescription,
          },
        ]
      : [],
  };
}

const leads = [
  [
    'Распределение лидов в Битрикс24',
    'Заявки с сайта терялись в почте',
    'Настроили распределение входящих заявок по филиалам в CRM',
    'Время ответа сократилось с 20 до 5 минут',
    'Логистика',
  ],
  [
    'Единая очередь обращений',
    'Менеджеры вручную переносили заявки из мессенджеров',
    'Подключили Telegram и телефонию к amoCRM',
    'Обработка лида занимает 5 минут вместо 20',
    'Услуги',
  ],
  [
    'Заказы дилеров из CRM в 1С',
    'Отдел продаж повторно вводил реквизиты заказа',
    'Синхронизировали карточки сделок через REST API',
    'Время оформления заказа снизилось на 75%',
    'Оптовая торговля',
  ],
  [
    'Поиск дублей в воронке',
    'Повторные заявки искажали прогноз продаж',
    'Объединили контакты в CRM по телефону и почте',
    'Доля дублей снизилась до 2%',
    'Розничная торговля',
  ],
  [
    'Контроль SLA отдела продаж',
    'Срок реакции на лиды не отслеживался',
    'Настроили таймер ответа и эскалации в Битрикс24',
    '94% обращений в пределах SLA',
    'Производство',
  ],
] as const;

export function contractorSeeds(): ContractorRecord[] {
  const a = company(
    'contractor-rank-a-safe-leader',
    'ИТ-студия «Импульс Автоматизация»',
    '7710140679',
    'Москва',
  );
  a.profile.organizationId = DEMO_CONTRACTOR_RANK_A_ORGANIZATION_ID;
  const b = company(
    'contractor-rank-b-proven-external',
    'Интегратор «Системный Контур»',
    '7812014560',
    'Санкт-Петербург',
  );
  b.profile.organizationId = DEMO_CONTRACTOR_RANK_B_ORGANIZATION_ID;
  const c = company('contractor-rank-c-delayed', 'Студия «БетаСофт»', '7707049388', 'Москва');
  c.profile.organizationId = DEMO_CONTRACTOR_RANK_C_ORGANIZATION_ID;
  for (const record of [a, b, c]) {
    leads.forEach(([title, problem, solution, result, industry], i) => {
      const item = project(record, title, problem, solution, result, {
        industry,
        nda: record === b && i === 1,
      });
      if (record !== b && i < 4)
        markSafe(record, item, record === a || i < 2, record === a && i < 3);
    });
  }
  const pending = company(pendingId, 'ООО «ТехноВектор Групп»', '7707083893', 'Москва');
  pending.profile.organizationId = DEMO_CONTRACTOR_PENDING_ORGANIZATION_ID;
  pending.profile.verificationStatus = 'pending_review';
  pending.profile.additionalInfoForManager =
    'Перенесли команду и действующие договоры из сестринской компании с ИНН 7736207543. Часть выручки отражена в её отчётности.';
  const item = project(
    pending,
    'Миграция сети филиалов в CRM',
    'У филиалов раздельные базы клиентов',
    'Перенесли сделки из 40 баз и подключили телефонию',
    'Общая воронка для 40 филиалов',
  );
  item.id = caseId;
  item.costRub = 18000000;
  item.verificationStatus = 'pending_review';
  item.verifiedAt = null;
  item.supportingDocuments = proofs.map((p) => p.document);

  const maria = specialist('contractor-demo-maria-kovaleva', 'Мария Ковалёва', '500100732259');
  const m = maria.profile;
  m.ownerUserId = '00000000-0000-4000-8000-000000000002';
  m.organizationId = DEMO_CONTRACTOR_MARIA_ORGANIZATION_ID;
  m.headline = 'ML / LLM-инженер · RAG и OCR для документооборота';
  m.shortDescription =
    'Создаю поиск по регламентам и автоматизирую распознавание первичных документов для логистики.';
  m.services.push(
    'Разработка ИИ-решений',
    'Интеграция информационных систем',
    'Автоматизация бизнес-процессов',
  );
  m.solutionTypes = [
    'RAG-система',
    'ИИ-ассистент',
    'Система автоматизации документооборота',
    'Система компьютерного зрения',
  ];
  m.technologies = [
    'Python',
    'LLM / RAG',
    'OCR',
    'FastAPI',
    'GigaChat / YandexGPT',
    '1С',
    'PostgreSQL',
  ];
  m.typicalBudgetRangeLabel = '120–450 тыс. ₽';
  m.typicalTimelineLabel = '3–5 недель';
  markSafe(
    maria,
    project(
      maria,
      'Помощник диспетчера',
      'Долгий поиск инструкций',
      'Внедрила RAG-поиск с цитированием источников',
      'Поиск ускорился с 20 до 5 минут',
      { ai: true },
    ),
    true,
    true,
  );
  const ocr = project(
    maria,
    'Распознавание накладных',
    'Ошибки ручного ввода в 1С',
    'Обучила OCR для транспортных накладных',
    '92% накладных без ручного ввода',
    { nda: true, ai: true },
  );
  ocr.solutionType = 'Система компьютерного зрения';
  markSafe(maria, ocr, true, false);
  project(
    maria,
    'Открытый бенчмарк RAG',
    'Нет единой оценки поиска',
    'Собрала набор вопросов и скрипты оценки полноты',
    'Опубликован воспроизводимый тест',
    { ai: true, subtype: 'open_source', link: 'https://github.com/demo-platform/rag-benchmark' },
  );
  m.achievements.push({
    id: 'maria-hackathon',
    type: 'hackathon_win',
    title: 'Умная логистика',
    organizer: 'Транспортный хаб',
    year: 2025,
    resultOrPlace: 'II место',
    contractorRole: 'ML-инженер',
    proofUrl: null,
    verified: true,
  });

  const young = specialist('contractor-young-specialist', 'Артём Лебедев', '770123456703');
  const y = young.profile;
  y.organizationId = DEMO_CONTRACTOR_YOUNG_ORGANIZATION_ID;
  y.headline = 'Начинающий разработчик веб-приложений';
  y.shortDescription = 'Разрабатываю небольшие веб-сервисы и готов работать с наставником.';
  y.solutionTypes = ['Веб-приложение', 'Аналитическая система'];
  y.technologies = ['TypeScript', 'React', 'Python', 'PostgreSQL'];
  project(
    young,
    'Трекер посылок',
    'Статусы разбросаны по разным сайтам',
    'Собрал единый интерфейс поиска',
    'Отслеживание трёх служб доставки',
    { subtype: 'pet_project', link: 'https://github.com/demo-platform/parcels' },
  );
  project(
    young,
    'Хакатон открытых данных',
    'Сложно сравнить загрузку курьеров',
    'Разработал карту маршрутов на React',
    'Прототип представлен на финале',
    { subtype: 'hackathon', link: 'https://github.com/demo-platform/courier-map' },
  );

  y.headline = 'Разработчик интеграций · сильный внешний опыт';
  y.shortDescription =
    'Разрабатываю веб-сервисы и интеграции, работаю по актам этапов и передаю документацию. Готов работать с наставником.';
  y.services = [
    ...new Set([
      ...y.services,
      'Интеграция информационных систем',
      'Автоматизация бизнес-процессов',
      'Аналитика данных',
    ]),
  ];
  y.solutionTypes = ['CRM-система', 'Веб-приложение', 'BI-система'];
  y.technologies = ['Битрикс24', '1С', 'PostgreSQL', 'Python', 'React'];
  y.industries = ['Логистика', 'Оптовая торговля', 'Производство'];
  y.minBudgetRub = 150000;
  y.typicalBudgetRangeLabel = '150–600 тыс. ₽';
  y.availability = { status: 'accepting_orders', availableFromDate: null, updatedAt: now };
  y.businessProcesses = ['Продажи и воронка лидов', 'ИТ-интеграции и корпоративная отчётность'];
  const strongCase = project(
    young,
    'Интеграция CRM и 1С для дистрибьютора',
    'Заказы повторно вводили в двух системах',
    'Настроил двусторонний обмен сделками и остатками через REST API',
    'Ручной ввод заказов сократился на 70%',
    { industry: 'Оптовая торговля' },
  );
  strongCase.contractorContribution =
    'Спроектировал схему обмена и лично реализовал синхронизацию сделок, остатков и статусов оплат между CRM и 1С.';
  const partialCase = project(
    young,
    'Автоматизация обработки заявок',
    'Обращения терялись между почтой и телефоном',
    'Собрал единую очередь и маршрутизацию заявок',
    'Первый этап принят заказчиком',
    { industry: 'Логистика' },
  );
  partialCase.verificationStatus = 'partially_verified';
  partialCase.completionStatus = 'completed';
  partialCase.verifiedAt = now;
  partialCase.verifiedFacts = ['Подтверждено участие в интеграции 1С и CRM по акту этапа 1'];
  const incompleteCase = project(
    young,
    'BI-отчётность по складу',
    'Остатки собирали вручную в таблицах',
    'Настроил витрину данных и дашборды по складам',
    'Пилотные дашборды уже используются',
    { industry: 'Производство' },
  );
  incompleteCase.completionStatus = 'in_progress_confirmed_participation';

  const publicMetricCase = c.profile.cases[0];
  const ndaMetricCase = c.profile.cases[1];
  const publicMetricSafeDealId =
    publicMetricCase?.safeDealBadge?.safeDealId ?? 'demo-c-safe-public';
  const ndaMetricSafeDealId = ndaMetricCase?.safeDealBadge?.safeDealId ?? 'demo-c-safe-nda';
  const demoViolations: ContractorViolationRecord[] = [
    {
      id: 'violation-demo-beta-soft-sla',
      dealId: publicMetricSafeDealId,
      obligationUnitId: publicMetricSafeDealId,
      severity: 'ranking_warning',
      publicSummary:
        'Подтверждена просрочка по критичному этапу безопасной сделки без уважительной причины',
      internalDetails: 'Куратор зафиксировал нарушение SLA по промежуточной поставке.',
      blocksNewRecommendations: false,
      blocksNewInvitations: false,
      publiclyDisclosable: true,
      decidedAt: '2026-04-02T10:00:00.000Z',
      revokedAt: null,
      version: 1,
    },
  ];
  const demoImplementationResults: VerifiedImplementationMetricPublic[] = [
    {
      id: 'demo-c-metric-public-processing-time',
      safeDealId: publicMetricSafeDealId,
      caseId: publicMetricCase?.id ?? null,
      metricName: 'Время обработки заявки',
      unit: 'мин',
      beforeValueLabel: '20',
      afterValueLabel: '8',
      actualChangeLabel: '20 → 8 мин',
      agreedTargetLabel: '10 мин',
      targetAchieved: true,
      effectState: 'positive',
      measurementPeriodLabel: '30 дней после запуска',
      verificationStatusLabel: 'Проверено куратором',
      contextNote: null,
      isPubliclyDisclosed: true,
    },
    {
      id: 'demo-c-metric-nda-sla',
      safeDealId: ndaMetricSafeDealId,
      caseId: ndaMetricCase?.id ?? null,
      metricName: 'Доля обращений в пределах SLA',
      unit: '%',
      beforeValueLabel: '62',
      afterValueLabel: '94',
      actualChangeLabel: '62 → 94 %',
      agreedTargetLabel: '90 %',
      targetAchieved: true,
      effectState: 'positive',
      measurementPeriodLabel: '30 дней после запуска',
      verificationStatusLabel: 'Проверено куратором',
      contextNote: 'Показатель скрыт по условиям конфиденциальности заказчика.',
      isPubliclyDisclosed: false,
    },
  ];
  c.profile.violations = demoViolations;
  c.profile.implementationResults = demoImplementationResults;

  const records = [maria, a, b, c, pending, young];
  for (const record of records) refresh(record, now);
  return records;
}

export async function seedContractors(db: PostgresJsDatabase): Promise<void> {
  await ensureSeedDocuments();
  const rows = contractorSeeds().map(toRow);
  await db.insert(contractorProfiles).values(rows).onConflictDoNothing();
  for (const row of rows) {
    if (row.organizationId) {
      await db
        .update(contractorProfiles)
        .set({ organizationId: row.organizationId })
        .where(and(eq(contractorProfiles.id, row.id), isNull(contractorProfiles.organizationId)));
    }
  }
}

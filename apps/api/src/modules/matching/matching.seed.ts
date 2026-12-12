import type { getDb } from '@api/core/db';
import {
  type CollaborationProposal,
  type CollaborationProposalTzSnapshot,
  type ContractorCaseStudy,
  type ContractorSummary,
  computeFlow06ReputationSnapshot,
  type MarketplaceOrder,
  type ObligationOutcomeRecord,
  type OrderChatMessage,
  type OrderChatThread,
  type VerifiedImplementationMetricPublic,
} from '@app/shared';
import { sql } from 'drizzle-orm';
import {
  collaborationProposals,
  type ExecutorProposalInboxMetadata,
  executorProposalInbox,
  marketplaceOrders,
  matchingCaseEmbeddings,
  matchingContractors,
  orderChatThreads,
} from './matching.schema';
import precomputed from './precomputed-case-embeddings.json';
import {
  EXISTING_SEED_ENRICHMENT_META,
  SYNTHETIC_MATCHING_CONTRACTORS,
} from './synthetic-dataset.seed';

export const DEMO_CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000001';
export const DEMO_EXECUTOR_USER_ID = '00000000-0000-4000-8000-000000000002';
export const DEMO_CURATOR_USER_ID = '00000000-0000-4000-8000-000000000004';
export const DEMO_BUSINESS_PROFILE_ID = '00000000-0000-4000-8100-000000000001';
export const DEMO_BUSINESS_REQUEST_ID = '00000000-0000-4000-8100-000000000021';
export const DEMO_CONTRACTOR_ID = 'contractor-demo-maria-kovaleva';
export const DEMO_INCOMING_PROPOSAL_ID = '00000000-0000-4000-8000-000000000201';
export const DEMO_INCOMING_PROPOSAL_SESSION_ID = '00000000-0000-4000-8000-000000000101';
export const DEMO_INCOMING_PROPOSAL_THREAD_ID = 'thread-demo-proposal-maria';

/**
 * Demo owner mapping used offline/isolated runs before the contractor module has a
 * persisted profile for the seeded executor account. The live contractor profile
 * always wins when it is available.
 */
export const DEMO_CONTRACTOR_OWNER_USER_IDS: Readonly<Record<string, string>> = {
  [DEMO_CONTRACTOR_ID]: DEMO_EXECUTOR_USER_ID,
};

/**
 * Curated catalogue of Russian B2B IT contractors used for Stage 8 matching.
 * Every contractor exposes concrete measurable case results so the customer can
 * compare approaches without relying on marketing claims.
 */
const RAW_DEFAULT_CONTRACTORS: ReadonlyArray<ContractorSummary> = [
  {
    id: 'contractor-erp-crm-integration',
    name: 'Интегратор ERP/CRM «Контур Роста»',
    headline: 'Интеграция 1С, Битрикс24, amoCRM и ЭДО для торговли, логистики и производства',
    organizationType: 'studio',
    description:
      'Команда из 28 инженеров и аналитиков, 9 лет автоматизирует обмен данными между учётными системами, CRM и контрагентами. Работает по фиксированной смете пилота с приёмкой по KPI.',
    city: 'Москва',
    competencies: [
      'Интеграция 1С:ERP и 1С:УТ с CRM',
      'Настройка Битрикс24 и amoCRM',
      'Электронный документооборот (ЭДО)',
      'Обмен данными с МойСклад и маркетплейсами',
      'Проектирование API и вебхуков',
    ],
    services: [
      'Аудит текущих интеграций',
      'Пилот интеграции за 3–6 недель',
      'Настройка правил синхронизации и маппинга справочников',
      'Сопровождение и мониторинг обменов',
    ],
    industries: ['B2B-торговля', 'Логистика и грузоперевозки', 'Производство'],
    supportedApproaches: [
      'system_integration',
      'existing_software_config',
      'algorithmic_automation',
    ],
    systemsStack: ['1С', 'Битрикс24', 'amoCRM', 'ЭДО', 'МойСклад', 'PostgreSQL'],
    verifiedResultsSummary: [
      'Сократили ручной перенос заказов между сайтом, CRM и 1С на 92%',
      'Закрыли 41 интеграционный пилот с подтверждённой приёмкой по KPI',
      'Снизили количество ошибок в накладных на 78% за счёт валидации на входе',
    ],
    reputationScore: 4.87,
    completedPilotsCount: 34,
    verificationStatus: 'verified_company',
    professionalReputation: {
      verifiedCommercialCasesCount: 3,
      verifiedNdaCasesCount: 1,
      nonCommercialCasesCount: 0,
      verifiedAchievementsCount: 2,
      score: 74,
      summaryLabel: '3 подтверждённых коммерческих кейса',
    },
    transactionalReputation: {
      level: 'high_reliability',
      totalSafeDealsCount: 11,
      completedSafeDealsCount: 10,
      completionRatePercent: 91,
      onTimeProjectsCount: 10,
      onTimeRatePercent: 100,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 4,
      achievedKpiProjectsCount: 4,
      rankingModifier: 15,
    },
    typicalBudgetRangeLabel: '280 000 – 900 000 ₽',
    typicalTimelineLabel: '3–6 недель на пилот',
    cases: [
      {
        id: 'case-erp-crm-order-sync',
        title: 'Синхронизация заказов интернет-магазина, Битрикс24 и 1С:УТ',
        clientIndustry: 'B2B-торговля',
        problemSolved:
          'Менеджеры вручную переносили заказы из сайта в CRM и 1С, теряя до 14% позиций и задерживая отгрузки.',
        solutionDelivered:
          'Настроили двусторонний обмен заказами и справочниками через API, добавили валидацию номенклатуры и журнал расхождений.',
        verifiedResultKpi:
          'Ручной перенос заказов сокращён на 92%, срок комплектации уменьшился с 2 дней до 4 часов',
        approach: 'system_integration',
        usedAi: false,
        systemsInvolved: ['Битрикс24', '1С:УТ', 'PostgreSQL'],
        timelineLabel: '5 недель',
        budgetLabel: '640 000 ₽',
      },
      {
        id: 'case-warehouse-moiskлад',
        title: 'Обмен остатками между складом и МойСклад для сети дистрибьюторов',
        clientIndustry: 'Логистика и грузоперевозки',
        problemSolved:
          'Остатки на складе и в учётной системе расходились, из-за чего подтверждались несуществующие резервы.',
        solutionDelivered:
          'Построили событийную синхронизацию остатков и резервов, добавили контрольные сверки и алерты по расхождениям.',
        verifiedResultKpi:
          'Расхождения остатков снижены с 9% до 0,6%, отмены заказов уменьшились на 71%',
        approach: 'system_integration',
        usedAi: false,
        systemsInvolved: ['МойСклад', '1С:ERP', 'Telegram-алерты'],
        timelineLabel: '4 недели',
        budgetLabel: '420 000 ₽',
      },
      {
        id: 'case-edo-suppliers',
        title: 'Автоматическая приёмка ЭДО-документов от 180 поставщиков',
        clientIndustry: 'Производство',
        problemSolved:
          'Бухгалтерия вручную разбирала входящие УПД и сверяла суммы, закрытие месяца затягивалось на 6 дней.',
        solutionDelivered:
          'Настроили маршрутизацию ЭДО-документов, автоматическую сверку с заказами и очередь исключений для бухгалтера.',
        verifiedResultKpi:
          'Закрытие месяца ускорено на 4 дня, доля документов без ручного вмешательства — 83%',
        approach: 'algorithmic_automation',
        usedAi: false,
        systemsInvolved: ['ЭДО', '1С:Бухгалтерия', 'Битрикс24'],
        timelineLabel: '3 недели',
        budgetLabel: '310 000 ₽',
      },
    ],
  },
  {
    id: 'contractor-applied-ai-lab',
    name: 'Лаборатория прикладного ИИ «Смысл Данных»',
    headline: 'LLM/RAG и OCR-конвейеры для документов, поддержки и аналитики — с контуром 152-ФЗ',
    organizationType: 'studio',
    description:
      'Прикладная ИИ-лаборатория из 19 человек: внедряет RAG-поиск, разбор сканов и извлечение полей из документов. Разворачивает модели on-premise и измеряет качество на размеченной выборке заказчика.',
    city: 'Санкт-Петербург',
    competencies: [
      'LLM и RAG-контуры',
      'OCR и извлечение полей из PDF/сканов',
      'Классификация обращений',
      'Python и MLOps',
      'Развёртывание on-premise под 152-ФЗ',
    ],
    services: [
      'Диагностика данных и разметка пилотной выборки',
      'Пилот OCR/RAG с замером точности',
      'Интеграция ИИ-сервиса в текущие системы',
      'Передача модели и регламентов эксплуатации',
    ],
    industries: ['Финансы и страхование', 'Логистика и грузоперевозки', 'Клиентская поддержка'],
    supportedApproaches: ['ai_solution', 'combined_solution', 'custom_development'],
    systemsStack: ['LLM/RAG', 'OCR', 'PDF', 'Python', 'FastAPI', 'PostgreSQL', 'on-premise'],
    verifiedResultsSummary: [
      'Достигли точности извлечения реквизитов из сканов 97,4% на пилотной выборке',
      'Сократили время обработки обращения поддержки на 64% при контроле оператором',
      'Развернули ИИ-контур в закрытом контуре заказчика без передачи данных в облако',
    ],
    reputationScore: 4.92,
    completedPilotsCount: 27,
    verificationStatus: 'verified_company',
    professionalReputation: {
      verifiedCommercialCasesCount: 3,
      verifiedNdaCasesCount: 1,
      nonCommercialCasesCount: 0,
      verifiedAchievementsCount: 2,
      score: 80,
      summaryLabel: '3 подтверждённых коммерческих кейса',
    },
    transactionalReputation: {
      level: 'verified_reliability',
      totalSafeDealsCount: 6,
      completedSafeDealsCount: 5,
      completionRatePercent: 83,
      onTimeProjectsCount: 5,
      onTimeRatePercent: 100,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 3,
      achievedKpiProjectsCount: 2,
      rankingModifier: 9,
    },
    typicalBudgetRangeLabel: '450 000 – 1 800 000 ₽',
    typicalTimelineLabel: '4–8 недель на пилот',
    cases: [
      {
        id: 'case-ocr-invoices',
        title: 'OCR-разбор сканов счетов и накладных для логистического оператора',
        clientIndustry: 'Логистика и грузоперевозки',
        problemSolved:
          'Бухгалтеры вручную вводили данные из 12 000 сканов в месяц и ошибались в суммах НДС.',
        solutionDelivered:
          'Собрали OCR-конвейер с извлечением реквизитов, сверкой с заказом и очередью ручной проверки сомнительных полей.',
        verifiedResultKpi: 'Точность извлечения реквизитов 97,4%, ручной ввод сокращён на 81%',
        approach: 'ai_solution',
        usedAi: true,
        systemsInvolved: ['OCR', 'PDF', '1С:Бухгалтерия', 'Python'],
        timelineLabel: '6 недель',
        budgetLabel: '1 250 000 ₽',
      },
      {
        id: 'case-rag-support',
        title: 'RAG-ассистент первой линии поддержки на базе регламентов',
        clientIndustry: 'Клиентская поддержка',
        problemSolved:
          'Операторы искали ответы в 300 документах и передавали 38% обращений на вторую линию.',
        solutionDelivered:
          'Построили RAG-поиск по регламентам с цитированием источников и передачей спорных случаев оператору.',
        verifiedResultKpi:
          'Время ответа сокращено на 64%, эскалации на вторую линию снижены на 29%',
        approach: 'combined_solution',
        usedAi: true,
        systemsInvolved: ['LLM/RAG', 'Helpdesk', 'Python'],
        timelineLabel: '5 недель',
        budgetLabel: '780 000 ₽',
      },
      {
        id: 'case-ai-classification',
        title: 'Классификация входящих обращений для финансовой компании',
        clientIndustry: 'Финансы и страхование',
        problemSolved:
          'Обращения распределялись вручную между 9 очередями, среднее время маршрутизации — 18 минут.',
        solutionDelivered:
          'Обучили модель классификации на 24 000 исторических обращений и встроили её в правила маршрутизации.',
        verifiedResultKpi:
          'Точность маршрутизации 94%, среднее время распределения снизилось с 18 до 2 минут',
        approach: 'ai_solution',
        usedAi: true,
        systemsInvolved: ['LLM', 'CRM', 'Python', 'on-premise'],
        timelineLabel: '7 недель',
        budgetLabel: '1 480 000 ₽',
      },
    ],
  },
  {
    id: 'contractor-omnichannel-service',
    name: 'Центр омниканальной автоматизации «Клиентный Поток»',
    headline: 'Helpdesk, Telegram/WhatsApp, IP-телефония и CRM в едином клиентском сценарии',
    organizationType: 'studio',
    description:
      'Студия из 16 человек специализируется на клиентских коммуникациях: объединяет каналы, настраивает маршрутизацию, SLA и контроль качества ответов в Helpdesk и CRM.',
    city: 'Казань',
    competencies: [
      'Омниканальная маршрутизация обращений',
      'Настройка Helpdesk и SLA',
      'Telegram/WhatsApp-боты и шаблоны ответов',
      'IP-телефония и запись звонков',
      'Контроль качества коммуникаций',
    ],
    services: [
      'Аудит каналов и правил распределения',
      'Сборка единого окна обращений',
      'Автоматизация ответов и напоминаний',
      'Дашборды SLA и качества',
    ],
    industries: ['E-commerce и ритейл', 'Сервисные компании', 'EdTech'],
    supportedApproaches: ['combined_solution', 'ai_solution', 'existing_software_config'],
    systemsStack: [
      'Helpdesk',
      'Telegram',
      'WhatsApp',
      'IP-телефония',
      'CRM',
      'Битрикс24',
      'amoCRM',
    ],
    verifiedResultsSummary: [
      'Сократили первый ответ клиенту на 73% в среднем по 26 проектам',
      'Снизили потери обращений из мессенджеров на 88%',
      'Автоматизировали 46% типовых ответов без потери контроля оператора',
    ],
    reputationScore: 4.79,
    completedPilotsCount: 41,
    verificationStatus: 'verified_company',
    professionalReputation: {
      verifiedCommercialCasesCount: 3,
      verifiedNdaCasesCount: 0,
      nonCommercialCasesCount: 1,
      verifiedAchievementsCount: 1,
      score: 69,
      summaryLabel: '3 подтверждённых коммерческих кейса',
    },
    transactionalReputation: {
      level: 'no_safe_deals',
      totalSafeDealsCount: 0,
      completedSafeDealsCount: 0,
      completionRatePercent: null,
      onTimeProjectsCount: 0,
      onTimeRatePercent: null,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 0,
      achievedKpiProjectsCount: 0,
      rankingModifier: 0,
    },
    typicalBudgetRangeLabel: '190 000 – 750 000 ₽',
    typicalTimelineLabel: '2–5 недель',
    cases: [
      {
        id: 'case-telegram-crm',
        title: 'Единое окно Telegram, WhatsApp и amoCRM для интернет-магазина',
        clientIndustry: 'E-commerce и ритейл',
        problemSolved:
          'Заявки из мессенджеров терялись между менеджерами, первый ответ занимал до 40 минут.',
        solutionDelivered:
          'Объединили каналы в Helpdesk, настроили распределение по загрузке и шаблоны быстрых ответов.',
        verifiedResultKpi: 'Первый ответ ускорен с 40 до 6 минут, потери обращений снижены на 88%',
        approach: 'combined_solution',
        usedAi: false,
        systemsInvolved: ['Telegram', 'WhatsApp', 'amoCRM', 'Helpdesk'],
        timelineLabel: '3 недели',
        budgetLabel: '290 000 ₽',
      },
      {
        id: 'case-sla-edtech',
        title: 'SLA и контроль качества поддержки для EdTech-платформы',
        clientIndustry: 'EdTech',
        problemSolved:
          'Не было единого SLA: студенты ждали ответа по 2 дня, а руководитель не видел просрочки.',
        solutionDelivered:
          'Настроили приоритеты, таймеры SLA, эскалации и дашборд качества по каналам.',
        verifiedResultKpi:
          'Доля ответов в SLA выросла с 61% до 96%, повторные обращения снизились на 23%',
        approach: 'existing_software_config',
        usedAi: false,
        systemsInvolved: ['Helpdesk', 'CRM', 'Telegram'],
        timelineLabel: '2 недели',
        budgetLabel: '210 000 ₽',
      },
      {
        id: 'case-voice-analytics',
        title: 'Автоматическая расшифровка и контроль звонков в поддержку',
        clientIndustry: 'Сервисные компании',
        problemSolved:
          'Руководитель выборочно слушал 3% звонков и не видел системных причин недовольства.',
        solutionDelivered:
          'Подключили запись и расшифровку звонков, внедрили чек-лист качества и алерты по критичным фразам.',
        verifiedResultKpi:
          'Покрытие контролем качества выросло с 3% до 100% звонков, жалобы снизились на 34%',
        approach: 'ai_solution',
        usedAi: true,
        systemsInvolved: ['IP-телефония', 'LLM', 'CRM'],
        timelineLabel: '5 недель',
        budgetLabel: '560 000 ₽',
      },
    ],
  },
  {
    id: 'contractor-mentor-fast-pilot',
    name: 'Пилотная команда «Быстрый Старт»',
    headline: 'Бюджетные пилоты за 2–4 недели с KPI, эскроу и наставником от платформы',
    organizationType: 'mentor_team',
    description:
      'Команда из 7 практиков под кураторством наставника платформы. Берёт узкие процессы, фиксирует измеримый KPI и работает по эскроу-модели: оплата этапов после приёмки результата.',
    city: 'Екатеринбург',
    competencies: [
      'Быстрые пилоты автоматизации',
      'Скрипты и правила без сложной разработки',
      'Интеграция популярных сервисов',
      'Регламенты и чек-листы',
      'Приёмка по измеримому KPI',
    ],
    services: [
      'Экспресс-диагностика процесса за 2 дня',
      'Пилот с фиксированным KPI за 2–4 недели',
      'Эскроу-сопровождение этапов',
      'Передача инструкций команде заказчика',
    ],
    industries: ['Малый и средний B2B', 'Услуги', 'Логистика и грузоперевозки'],
    supportedApproaches: ['algorithmic_automation', 'system_integration', 'process_optimization'],
    systemsStack: ['Google Sheets', 'Telegram', 'Make', 'n8n', 'amoCRM', '1С'],
    verifiedResultsSummary: [
      'Запустили 52 пилота со средней окупаемостью 2,4 месяца',
      '88% пилотов достигли заявленного KPI в срок 2–4 недели',
      'Средний бюджет пилота — 180 000 ₽ без скрытых доплат',
    ],
    reputationScore: 4.7,
    completedPilotsCount: 52,
    verificationStatus: 'mentor_curated_team',
    professionalReputation: {
      verifiedCommercialCasesCount: 3,
      verifiedNdaCasesCount: 0,
      nonCommercialCasesCount: 0,
      verifiedAchievementsCount: 1,
      score: 55,
      summaryLabel: '3 подтверждённых коммерческих кейса',
    },
    transactionalReputation: {
      level: 'forming',
      totalSafeDealsCount: 2,
      completedSafeDealsCount: 1,
      completionRatePercent: 50,
      onTimeProjectsCount: 1,
      onTimeRatePercent: 100,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 0,
      achievedKpiProjectsCount: 0,
      rankingModifier: 3,
    },
    typicalBudgetRangeLabel: '90 000 – 350 000 ₽',
    typicalTimelineLabel: '2–4 недели',
    cases: [
      {
        id: 'case-fast-lead-routing',
        title: 'Маршрутизация лидов из Telegram в amoCRM за 3 недели',
        clientIndustry: 'Услуги',
        problemSolved:
          'Заявки из чатов попадали в общий чат и обрабатывались в порядке очереди, до 30% терялись.',
        solutionDelivered:
          'Собрали сценарий приёма заявок, распределение по менеджерам и напоминания о первом ответе.',
        verifiedResultKpi: 'Потери заявок снижены с 30% до 4%, первый ответ — в среднем 9 минут',
        approach: 'algorithmic_automation',
        usedAi: false,
        systemsInvolved: ['Telegram', 'amoCRM', 'n8n'],
        timelineLabel: '3 недели',
        budgetLabel: '175 000 ₽',
      },
      {
        id: 'case-fast-stock-alerts',
        title: 'Контроль остатков и автозаказ у поставщиков для B2B-магазина',
        clientIndustry: 'Малый и средний B2B',
        problemSolved:
          'Менеджер проверял остатки вручную дважды в день и пропускал критичное вымывание позиций.',
        solutionDelivered:
          'Настроили автоматические отчёты, пороги остатка и письма поставщикам по шаблону.',
        verifiedResultKpi:
          'Позиции вне наличия сокращены на 62%, ручные проверки — с 10 до 1 в день',
        approach: 'algorithmic_automation',
        usedAi: false,
        systemsInvolved: ['Google Sheets', '1С', 'Make'],
        timelineLabel: '2 недели',
        budgetLabel: '120 000 ₽',
      },
      {
        id: 'case-fast-warehouse-sop',
        title: 'Регламент приёмки и чек-лист склада для 3PL-оператора',
        clientIndustry: 'Логистика и грузоперевозки',
        problemSolved: 'Приёмка зависела от смены и опыта кладовщика, количество пересортов росло.',
        solutionDelivered: 'Описали процесс, ввели чек-лист и фотофиксацию, обучили две смены.',
        verifiedResultKpi: 'Пересорты снижены на 57%, время приёмки одной партии — на 18%',
        approach: 'process_optimization',
        usedAi: false,
        systemsInvolved: ['WMS', 'Google Sheets'],
        timelineLabel: '4 недели',
        budgetLabel: '260 000 ₽',
      },
    ],
  },
  {
    id: 'contractor-process-architect',
    name: 'Архитектор процессов Ольга Северина',
    headline: 'SLA, регламенты и перестройка продаж/склада без лишнего ПО',
    organizationType: 'specialist',
    description:
      'Независимый эксперт по операционным процессам с 14-летним опытом в ритейле и логистике. Сначала убирает лишние шаги и только потом предлагает автоматизацию, если она действительно нужна.',
    city: 'Новосибирск',
    competencies: [
      'Диагностика и перестройка процессов',
      'Регламенты, роли и SLA',
      'Чек-листы контроля качества',
      'Оптимизация продаж и склада',
      'Подготовка требований к автоматизации',
    ],
    services: [
      'Картирование процесса и поиск потерь',
      'Разработка регламентов и SLA',
      'Внедрение чек-листов и обучения',
      'Сопровождение изменений 4–8 недель',
    ],
    industries: ['Ритейл', 'Логистика и грузоперевозки', 'Производство'],
    supportedApproaches: [
      'process_optimization',
      'organizational_change',
      'existing_software_config',
    ],
    systemsStack: ['SLA-регламенты', 'QA-чек-листы', 'CRM', 'WMS', 'Bitrix24'],
    verifiedResultsSummary: [
      'Снизила операционные издержки в среднем на 21% без закупки нового ПО',
      'Внедрила SLA и чек-листы в 19 компаниях среднего бизнеса',
      'Сократила цикл сделки на 27% за счёт перестройки этапов продаж',
    ],
    reputationScore: 4.96,
    completedPilotsCount: 19,
    verificationStatus: 'verified_specialist',
    professionalReputation: {
      verifiedCommercialCasesCount: 3,
      verifiedNdaCasesCount: 1,
      nonCommercialCasesCount: 0,
      verifiedAchievementsCount: 2,
      score: 78,
      summaryLabel: '3 подтверждённых коммерческих кейса',
    },
    transactionalReputation: {
      level: 'verified_reliability',
      totalSafeDealsCount: 4,
      completedSafeDealsCount: 3,
      completionRatePercent: 75,
      onTimeProjectsCount: 3,
      onTimeRatePercent: 100,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 1,
      achievedKpiProjectsCount: 1,
      rankingModifier: 7,
    },
    typicalBudgetRangeLabel: '150 000 – 480 000 ₽',
    typicalTimelineLabel: '3–6 недель',
    cases: [
      {
        id: 'case-sales-process-redesign',
        title: 'Перестройка процесса продаж без замены CRM',
        clientIndustry: 'Ритейл',
        problemSolved:
          'Менеджеры вели сделки в разных таблицах, руководитель не видел причин срыва сделок.',
        solutionDelivered:
          'Описала этапы, ввела обязательные поля и ритм контроля в существующей CRM, обучила команду.',
        verifiedResultKpi:
          'Цикл сделки сокращён на 27%, доля сделок без следующего шага — с 41% до 8%',
        approach: 'process_optimization',
        usedAi: false,
        systemsInvolved: ['CRM', 'Bitrix24'],
        timelineLabel: '4 недели',
        budgetLabel: '240 000 ₽',
      },
      {
        id: 'case-warehouse-sla',
        title: 'SLA и чек-листы приёмки для регионального склада',
        clientIndustry: 'Логистика и грузоперевозки',
        problemSolved: 'Жалобы на сроки приёмки и пересорт не имели единой точки контроля.',
        solutionDelivered:
          'Ввела SLA по этапам, чек-листы приёмки и еженедельный разбор отклонений.',
        verifiedResultKpi: 'Соблюдение SLA выросло с 68% до 94%, пересорты снизились на 49%',
        approach: 'organizational_change',
        usedAi: false,
        systemsInvolved: ['WMS', 'QA-чек-листы', 'SLA-регламенты'],
        timelineLabel: '5 недель',
        budgetLabel: '310 000 ₽',
      },
      {
        id: 'case-production-planning',
        title: 'Регламент планирования производства без нового софта',
        clientIndustry: 'Производство',
        problemSolved:
          'План производства пересобирался вручную, цеха простаивали из-за несогласованных приоритетов.',
        solutionDelivered:
          'Описала роли и правила приоритизации, настроила шаблоны в текущей ERP и ритм планёрок.',
        verifiedResultKpi: 'Простои снижены на 16%, отклонение от плана — с 22% до 9%',
        approach: 'existing_software_config',
        usedAi: false,
        systemsInvolved: ['ERP', 'Google Sheets'],
        timelineLabel: '6 недель',
        budgetLabel: '380 000 ₽',
      },
    ],
  },
  {
    id: 'contractor-b2b-portal-analytics',
    name: 'Студия B2B-порталов и аналитики «Датамост»',
    headline: 'Кастомные B2B-порталы, BI-дашборды и закупочные кабинеты для промышленности',
    organizationType: 'studio',
    description:
      'Продуктовая студия из 22 человек разрабатывает клиентские и закупочные порталы, управленческую аналитику и интеграции с 1С/ERP для производственных и агропромышленных компаний.',
    city: 'Москва',
    competencies: [
      'Кастомные B2B-порталы',
      'BI и управленческие дашборды',
      'Закупочные кабинеты и личные кабинеты дилеров',
      'Интеграция с 1С и ERP',
      'Тиражные решения для отраслей',
    ],
    services: [
      'Прототип портала за 3 недели',
      'Разработка MVP и аналитики',
      'Интеграция с учётными системами',
      'Поддержка и развитие продукта',
    ],
    industries: ['Производство', 'Строительство', 'Агропром и промышленность'],
    supportedApproaches: ['custom_development', 'off_the_shelf_software', 'system_integration'],
    systemsStack: ['React', 'Node.js', 'PostgreSQL', '1С', 'ERP', 'BI', 'Grafana'],
    verifiedResultsSummary: [
      'Запустили 23 B2B-портала со средним сроком MVP 7 недель',
      'Сократили время подготовки управленческой отчётности на 68%',
      'Перевели 74% заказов дилеров в самообслуживание через портал',
    ],
    reputationScore: 4.83,
    completedPilotsCount: 23,
    verificationStatus: 'verified_company',
    professionalReputation: {
      verifiedCommercialCasesCount: 3,
      verifiedNdaCasesCount: 0,
      nonCommercialCasesCount: 0,
      verifiedAchievementsCount: 1,
      score: 66,
      summaryLabel: '3 подтверждённых коммерческих кейса',
    },
    transactionalReputation: {
      level: 'no_safe_deals',
      totalSafeDealsCount: 0,
      completedSafeDealsCount: 0,
      completionRatePercent: null,
      onTimeProjectsCount: 0,
      onTimeRatePercent: null,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 0,
      achievedKpiProjectsCount: 0,
      rankingModifier: 0,
    },
    typicalBudgetRangeLabel: '600 000 – 2 400 000 ₽',
    typicalTimelineLabel: '6–12 недель',
    cases: [
      {
        id: 'case-dealer-portal',
        title: 'Кабинет дилера с заказами и остатками для производителя',
        clientIndustry: 'Производство',
        problemSolved:
          'Дилеры отправляли заказы в Excel и звонили уточнять остатки, менеджеры тратили 60% времени на рутину.',
        solutionDelivered:
          'Разработали портал с каталогом, остатками, заказами и интеграцией с 1С:ERP.',
        verifiedResultKpi:
          '74% заказов дилеров ушли в самообслуживание, ручная обработка снизилась на 61%',
        approach: 'custom_development',
        usedAi: false,
        systemsInvolved: ['1С:ERP', 'PostgreSQL', 'React', 'Node.js'],
        timelineLabel: '9 недель',
        budgetLabel: '1 850 000 ₽',
      },
      {
        id: 'case-procurement-dashboard',
        title: 'BI-дашборд закупок и складов для строительной группы',
        clientIndustry: 'Строительство',
        problemSolved:
          'Отчётность по закупкам собиралась из пяти систем вручную и устаревала к моменту публикации.',
        solutionDelivered:
          'Собрали хранилище данных и дашборды по закупкам, запасам и исполнению бюджета.',
        verifiedResultKpi:
          'Подготовка отчётности ускорена на 68%, дефицит критичных позиций снижен на 24%',
        approach: 'custom_development',
        usedAi: false,
        systemsInvolved: ['BI', 'PostgreSQL', 'Grafana', '1С'],
        timelineLabel: '7 недель',
        budgetLabel: '980 000 ₽',
      },
      {
        id: 'case-agro-field-requests',
        title: 'Тиражный кабинет заявок на агрохимию для агрохолдинга',
        clientIndustry: 'Агропром и промышленность',
        problemSolved:
          'Заявки с полей принимались по телефону и терялись между агрономами и складом.',
        solutionDelivered:
          'Внедрили тиражный кабинет заявок с маршрутами согласования и интеграцией с учётной системой.',
        verifiedResultKpi:
          'Срок согласования заявки сокращён с 3 дней до 6 часов, потери заявок — на 79%',
        approach: 'off_the_shelf_software',
        usedAi: false,
        systemsInvolved: ['1С', 'PostgreSQL', 'React'],
        timelineLabel: '6 недель',
        budgetLabel: '720 000 ₽',
      },
    ],
  },
  {
    id: DEMO_CONTRACTOR_ID,
    name: 'Мария Ковалёва',
    headline: 'ML / LLM-инженер для автоматизации документооборота и логистики',
    organizationType: 'specialist',
    description:
      'Профильный ML/LLM-инженер с опытом OCR-конвейеров и RAG-ассистентов. Работает с Python, FastAPI и локальными моделями, фиксирует качество на размеченной выборке заказчика и передаёт регламенты эксплуатации.',
    city: 'Москва',
    workFormat: 'remote',
    competencies: [
      'OCR и извлечение реквизитов',
      'LLM и RAG-контуры',
      'Python и FastAPI',
      'Оценка качества моделей',
      'Интеграция ИИ-сервисов в ЭДО и CRM',
    ],
    services: [
      'Пилот OCR/RAG с замером точности',
      'Интеграция ИИ-модуля в текущие системы',
      'Разметка и контроль качества выборки',
      'Передача регламентов эксплуатации',
    ],
    industries: ['Логистика и грузоперевозки', 'Клиентская поддержка', 'Финансы и страхование'],
    supportedApproaches: ['ai_solution', 'combined_solution', 'custom_development'],
    systemsStack: ['LLM/RAG', 'OCR', 'Python', 'FastAPI', 'PostgreSQL', 'ЭДО'],
    verifiedResultsSummary: [
      'Достигла точности извлечения реквизитов из транспортных накладных 96,8%',
      'Сократила ручной ввод первичных документов на 78% в пилоте для 3PL-оператора',
      'Запустила RAG-ассистента поддержки с цитированием регламентов',
    ],
    reputationScore: 4.81,
    completedPilotsCount: 7,
    verificationStatus: 'verified_specialist',
    professionalReputation: {
      verifiedCommercialCasesCount: 2,
      verifiedNdaCasesCount: 1,
      nonCommercialCasesCount: 2,
      verifiedAchievementsCount: 1,
      score: 62,
      summaryLabel: '2 подтверждённых коммерческих кейса',
    },
    transactionalReputation: {
      level: 'verified_reliability',
      totalSafeDealsCount: 3,
      completedSafeDealsCount: 2,
      completionRatePercent: 67,
      onTimeProjectsCount: 2,
      onTimeRatePercent: 100,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 1,
      achievedKpiProjectsCount: 1,
      rankingModifier: 6,
    },
    typicalBudgetRangeLabel: '120 000 – 450 000 ₽',
    typicalTimelineLabel: '3–5 недель на пилот',
    cases: [
      {
        id: 'case-demo-ocr-ttn',
        title: 'OCR-разбор транспортных накладных для 3PL-оператора',
        clientIndustry: 'Логистика и грузоперевозки',
        problemSolved:
          'Сотрудники вручную вводили реквизиты ТТН и сверяли суммы, закрытие рейсов задерживалось.',
        solutionDelivered:
          'Собрала OCR-конвейер с извлечением полей, сверкой с 1С и очередью ручной проверки спорных документов.',
        verifiedResultKpi: 'Точность извлечения 96,8%, ручной ввод сокращён на 78%',
        approach: 'ai_solution',
        usedAi: true,
        systemsInvolved: ['OCR', '1С', 'Python', 'FastAPI'],
        timelineLabel: '5 недель',
        budgetLabel: '180 000 ₽',
        origin: 'platform_safe_deal',
        isNda: false,
        hasVerifiedSafeDealMetrics: true,
      },
      {
        id: 'case-demo-rag-regulations',
        title: 'RAG-ассистент по регламентам клиентской поддержки',
        clientIndustry: 'Клиентская поддержка',
        problemSolved: 'Операторы искали ответы в разрозненных регламентах и часто эскалировали.',
        solutionDelivered:
          'Построила RAG-поиск с цитированием источников и передачей спорных вопросов оператору.',
        verifiedResultKpi: 'Время ответа сокращено на 41%, доля корректных цитат — 93%',
        approach: 'combined_solution',
        usedAi: true,
        systemsInvolved: ['LLM/RAG', 'Helpdesk', 'Python'],
        timelineLabel: '4 недели',
        budgetLabel: '240 000 ₽',
      },
    ],
  },
  {
    id: 'contractor-newcomer-ocr-module',
    name: 'Андрей Соколов (модульный инженер OCR и 1С)',
    headline: 'Модульная разработка OCR-конвейеров, сверки первички и интеграций с 1С и ЭДО',
    organizationType: 'specialist',
    organizationFormat: 'individual',
    description:
      'Ведущий инженер-разработчик: лично проектировал и внедрял модули распознавания сканов ТТН/УПД и двусторонней сверки с 1С:УТ и ЭДО в коммерческих логистических проектах. Новый исполнитель на платформе (0 безопасных сделок), подтверждённый внешний опыт.',
    city: 'Москва',
    workFormat: 'remote',
    competencies: [
      'OCR-распознавание первичных документов и ТТН',
      'Модульная интеграция с 1С и ЭДО',
      'Python, FastAPI и контур 152-ФЗ (on-premise)',
      'Очередь ручной проверки спорных полей',
    ],
    services: [
      'Разработка ИИ-решений',
      'Интеграция информационных систем',
      'Автоматизация бизнес-процессов',
    ],
    solutionTypes: [
      'Приложение с использованием ИИ',
      'Система автоматизации документооборота',
      'Интеграция информационных систем',
    ],
    industries: ['Логистика и грузоперевозки', 'B2B-торговля'],
    businessProcesses: [
      'Документооборот и первичная бухгалтерия',
      'Склад, операции и логистика',
      'ИТ-интеграции и корпоративная отчётность',
    ],
    supportedApproaches: ['ai_solution', 'combined_solution', 'system_integration'],
    systemsStack: ['OCR', 'PDF', '1С', 'ЭДО', 'Python', 'FastAPI', 'PostgreSQL', 'on-premise'],
    verifiedResultsSummary: [
      'Лично реализовал модуль OCR-извлечения ТТН и сверки с 1С с точностью 97,9% в закрытом контуре',
      'Сократил ручной ввод транспортных накладных на 84% без передачи данных во внешние облака',
    ],
    reputationScore: 4.85,
    completedPilotsCount: 0,
    verificationStatus: 'verified_specialist',
    professionalReputation: {
      verifiedCommercialCasesCount: 1,
      verifiedNdaCasesCount: 0,
      nonCommercialCasesCount: 0,
      verifiedAchievementsCount: 0,
      score: 45,
      summaryLabel: '1 подтверждённый внешний коммерческий кейс',
    },
    transactionalReputation: {
      level: 'no_safe_deals',
      totalSafeDealsCount: 0,
      completedSafeDealsCount: 0,
      completionRatePercent: null,
      onTimeProjectsCount: 0,
      onTimeRatePercent: null,
      contractorFaultDelaysCount: 0,
      justifiedClaimsCount: 0,
      verifiedMetricsProjectsCount: 0,
      achievedKpiProjectsCount: 0,
      rankingModifier: 0,
    },
    availability: {
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    minBudgetRub: 180_000,
    typicalBudgetRangeLabel: '180 000 – 650 000 ₽',
    typicalTimelineLabel: '3–5 недель',
    isDemoSyntheticData: true,
    cases: [
      {
        id: 'case-newcomer-ocr-module-1c',
        title: 'Модуль OCR-разбора сканов ТТН и автосверки с 1С и ЭДО',
        clientIndustry: 'Логистика и грузоперевозки',
        problemSolved:
          'Бухгалтерия и диспетчеры логистической компании вручную перебивали сканы ТТН и счетов в 1С, из-за чего задерживалось закрытие рейсов.',
        solutionDelivered:
          'Спроектировал и разработал модуль OCR-извлечения реквизитов из PDF/сканов в закрытом контуре, коннектор сверки с 1С и ЭДО и интерфейс валидации исключений.',
        verifiedResultKpi: 'Точность извлечения 97,9%, ручной ввод ТТН и счетов сокращён на 84%',
        approach: 'ai_solution',
        usedAi: true,
        systemsInvolved: ['OCR', 'PDF', '1С', 'ЭДО', 'Python', 'FastAPI'],
        timelineLabel: '4 недели',
        budgetLabel: '420 000 ₽',
        projectKind: 'commercial',
        origin: 'external',
        isNda: false,
        contractorRole: 'Ведущий разработчик OCR и интеграционного модуля',
        personalContribution:
          'Лично спроектировал и реализовал весь OCR-конвейер извлечения реквизитов ТТН/УПД, правила автоматической сверки с 1С и ЭДО и очередь исключений.',
        businessProcesses: [
          'Документооборот и первичная бухгалтерия',
          'Склад, операции и логистика',
        ],
        servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        solutionTypes: ['Приложение с использованием ИИ', 'Система автоматизации документооборота'],
        completionStatus: 'completed',
        verificationLevel: 'verified',
        verifiedFacts: [
          'Подтверждён акт выполненных работ по внешнему коммерческому контракту',
          'Подтверждён личный вклад: разработка OCR-модуля и коннектора 1С/ЭДО',
        ],
      },
    ],
  },
];

interface SeedFlow06Meta {
  organizationFormat: 'individual' | 'team' | 'company';
  workFormat: 'remote' | 'onsite' | 'hybrid';
  minBudgetRub: number | null;
  solutionTypes: string[];
  businessProcesses: string[];
  availability: {
    status: 'accepting_orders' | 'temporarily_busy' | 'available_from_date' | 'unspecified';
    availableFromDate: string | null;
    updatedAt: string;
  };
  caseMeta?: Record<
    string,
    {
      contractorRole: string;
      personalContribution: string;
      businessProcesses: string[];
      servicesProvided: string[];
      solutionTypes: string[];
      verifiedFacts?: string[];
    }
  >;
  implementationResults?: VerifiedImplementationMetricPublic[];
}

const FLOW06_SEED_META: Record<string, SeedFlow06Meta> = {
  'contractor-erp-crm-integration': {
    organizationFormat: 'company',
    workFormat: 'hybrid',
    minBudgetRub: 280_000,
    solutionTypes: [
      'Интеграция информационных систем',
      'CRM-система',
      'ERP-система',
      'Система автоматизации документооборота',
    ],
    businessProcesses: [
      'Продажи и воронка лидов',
      'Склад, операции и логистика',
      'Документооборот и первичная бухгалтерия',
      'ИТ-интеграции и корпоративная отчётность',
    ],
    availability: {
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: '2026-12-01T09:00:00.000Z',
    },
    caseMeta: {
      'case-erp-crm-order-sync': {
        contractorRole: 'Интегратор полного цикла',
        personalContribution:
          'Проектирование схемы обмена, разработка API-коннекторов Битрикс24 ↔ 1С:УТ, журнал расхождений и запуск пилота.',
        businessProcesses: ['Продажи и воронка лидов', 'ИТ-интеграции и корпоративная отчётность'],
        servicesProvided: [
          'Интеграция информационных систем',
          'Настройка программного обеспечения',
        ],
        solutionTypes: ['Интеграция информационных систем', 'CRM-система'],
      },
      'case-warehouse-moiskлад': {
        contractorRole: 'Интегратор учётного контура',
        personalContribution:
          'Событийная синхронизация остатков и резервов между складом, МойСклад и 1С:ERP.',
        businessProcesses: [
          'Склад, операции и логистика',
          'ИТ-интеграции и корпоративная отчётность',
        ],
        servicesProvided: ['Интеграция информационных систем', 'Автоматизация бизнес-процессов'],
        solutionTypes: ['Интеграция информационных систем', 'ERP-система'],
      },
      'case-edo-suppliers': {
        contractorRole: 'Команда автоматизации ЭДО',
        personalContribution:
          'Маршрутизация входящих УПД по ЭДО, автоматическая сверка с заказами в 1С:Бухгалтерия.',
        businessProcesses: ['Документооборот и первичная бухгалтерия'],
        servicesProvided: ['Автоматизация бизнес-процессов', 'Интеграция информационных систем'],
        solutionTypes: ['Система автоматизации документооборота'],
      },
    },
    implementationResults: [
      {
        id: 'metric-seed-erp-1',
        safeDealId: 'seed-deal-erp-1',
        caseId: 'case-erp-crm-order-sync',
        metricName: 'Доля заказов без ручного переноса',
        unit: '%',
        beforeValueLabel: '8%',
        afterValueLabel: '92%',
        actualChangeLabel: '+84 п.п.',
        agreedTargetLabel: 'Не ниже 80%',
        targetAchieved: true,
        effectState: 'positive',
        measurementPeriodLabel: '30 дней после внедрения',
        verificationStatusLabel: 'Проверено куратором (FLOW 05)',
        contextNote: 'Демонстрационный кейс безопасной сделки',
        isPubliclyDisclosed: true,
      },
    ],
  },
  'contractor-applied-ai-lab': {
    organizationFormat: 'company',
    workFormat: 'remote',
    minBudgetRub: 450_000,
    solutionTypes: [
      'Приложение с использованием ИИ',
      'RAG-система',
      'Система автоматизации документооборота',
      'Система компьютерного зрения',
    ],
    businessProcesses: [
      'Документооборот и первичная бухгалтерия',
      'Клиентский сервис и поддержка',
      'Обработка входящих заявок',
    ],
    availability: {
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: '2026-12-01T09:15:00.000Z',
    },
    caseMeta: {
      'case-ocr-invoices': {
        contractorRole: 'Команда прикладного ИИ',
        personalContribution:
          'Разработка OCR-конвейера извлечения реквизитов из сканов, интеграция сверки с 1С:Бухгалтерия и развёртывание on-premise.',
        businessProcesses: ['Документооборот и первичная бухгалтерия'],
        servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        solutionTypes: ['Приложение с использованием ИИ', 'Система автоматизации документооборота'],
      },
      'case-rag-support': {
        contractorRole: 'Команда прикладного ИИ',
        personalContribution:
          'Построение RAG-поиска по регламентам, цитирование источников и интеграция в Helpdesk.',
        businessProcesses: ['Клиентский сервис и поддержка', 'HR, онбординг и база знаний'],
        servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        solutionTypes: ['RAG-система', 'ИИ-ассистент'],
      },
      'case-ai-classification': {
        contractorRole: 'ML-команда внедрения',
        personalContribution:
          'Обучение модели классификации обращений и встраивание в маршрутизацию CRM в закрытом контуре.',
        businessProcesses: ['Обработка входящих заявок', 'Клиентский сервис и поддержка'],
        servicesProvided: ['Разработка ИИ-решений', 'Автоматизация бизнес-процессов'],
        solutionTypes: ['Приложение с использованием ИИ'],
      },
    },
    implementationResults: [
      {
        id: 'metric-seed-ai-1',
        safeDealId: 'seed-deal-ai-1',
        caseId: 'case-ocr-invoices',
        metricName: 'Точность извлечения реквизитов из сканов',
        unit: '%',
        beforeValueLabel: 'Ручной ввод (ошибки ~6%)',
        afterValueLabel: '97,4%',
        actualChangeLabel: 'Ручной ввод сокращён на 81%',
        agreedTargetLabel: 'Не ниже 95%',
        targetAchieved: true,
        effectState: 'positive',
        measurementPeriodLabel: '45 дней эксплуатации',
        verificationStatusLabel: 'Проверено куратором (FLOW 05)',
        contextNote: 'Демонстрационный кейс безопасной сделки',
        isPubliclyDisclosed: true,
      },
    ],
  },
  'contractor-omnichannel-service': {
    organizationFormat: 'company',
    workFormat: 'remote',
    minBudgetRub: 190_000,
    solutionTypes: ['CRM-система', 'Чат-бот', 'ИИ-ассистент', 'Интеграция информационных систем'],
    businessProcesses: [
      'Клиентский сервис и поддержка',
      'Обработка входящих заявок',
      'Контроль качества и соблюдения SLA',
    ],
    availability: {
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: '2026-12-01T09:20:00.000Z',
    },
    caseMeta: {
      'case-telegram-crm': {
        contractorRole: 'Команда омниканальной автоматизации',
        personalContribution:
          'Интеграция Telegram/WhatsApp с Helpdesk и amoCRM, настройка правил распределения и SLA.',
        businessProcesses: ['Обработка входящих заявок', 'Клиентский сервис и поддержка'],
        servicesProvided: [
          'Интеграция информационных систем',
          'Настройка программного обеспечения',
        ],
        solutionTypes: ['CRM-система', 'Чат-бот'],
      },
      'case-sla-edtech': {
        contractorRole: 'Интегратор Helpdesk и SLA',
        personalContribution:
          'Настройка приоритетов, таймеров SLA, эскалаций и отчётности качества поддержки.',
        businessProcesses: ['Клиентский сервис и поддержка', 'Контроль качества и соблюдения SLA'],
        servicesProvided: ['Настройка программного обеспечения', 'Автоматизация бизнес-процессов'],
        solutionTypes: ['CRM-система'],
      },
      'case-voice-analytics': {
        contractorRole: 'Команда речевой аналитики',
        personalContribution:
          'Подключение IP-телефонии, расшифровка звонков и автоматический чек-лист контроля качества.',
        businessProcesses: ['Контроль качества и соблюдения SLA', 'Клиентский сервис и поддержка'],
        servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        solutionTypes: ['Приложение с использованием ИИ'],
      },
    },
  },
  'contractor-mentor-fast-pilot': {
    organizationFormat: 'team',
    workFormat: 'remote',
    minBudgetRub: 90_000,
    solutionTypes: ['RPA-решение', 'Интеграция информационных систем', 'CRM-система'],
    businessProcesses: [
      'Обработка входящих заявок',
      'Закупки и управление запасами',
      'Склад, операции и логистика',
    ],
    availability: {
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: '2026-12-01T09:25:00.000Z',
    },
    caseMeta: {
      'case-fast-lead-routing': {
        contractorRole: 'Пилотная команда автоматизации',
        personalContribution:
          'Сборка сценария маршрутизации заявок Telegram → amoCRM на n8n с контролем времени первого ответа.',
        businessProcesses: ['Обработка входящих заявок', 'Продажи и воронка лидов'],
        servicesProvided: ['Автоматизация бизнес-процессов', 'Интеграция информационных систем'],
        solutionTypes: ['RPA-решение', 'Интеграция информационных систем'],
      },
      'case-fast-stock-alerts': {
        contractorRole: 'Команда быстрой автоматизации',
        personalContribution:
          'Настройка порогов остатков в 1С и автоматического формирования заявок поставщикам.',
        businessProcesses: ['Закупки и управление запасами', 'Склад, операции и логистика'],
        servicesProvided: ['Автоматизация бизнес-процессов'],
        solutionTypes: ['RPA-решение'],
      },
      'case-fast-warehouse-sop': {
        contractorRole: 'Команда операционного пилота',
        personalContribution:
          'Описание регламента приёмки склада, внедрение чек-листов и обучение двух смен.',
        businessProcesses: ['Склад, операции и логистика', 'Контроль качества и соблюдения SLA'],
        servicesProvided: ['Аудит и консалтинг', 'Автоматизация бизнес-процессов'],
        solutionTypes: ['Внутренняя корпоративная система'],
      },
    },
  },
  'contractor-process-architect': {
    organizationFormat: 'individual',
    workFormat: 'hybrid',
    minBudgetRub: 150_000,
    solutionTypes: ['CRM-система', 'ERP-система', 'Внутренняя корпоративная система'],
    businessProcesses: [
      'Продажи и воронка лидов',
      'Склад, операции и логистика',
      'Контроль качества и соблюдения SLA',
    ],
    availability: {
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: '2026-12-01T09:30:00.000Z',
    },
    caseMeta: {
      'case-sales-process-redesign': {
        contractorRole: 'Архитектор бизнес-процессов',
        personalContribution:
          'Лично провела аудит воронки, перестроила этапы и обязательные поля в Битрикс24 без замены ПО.',
        businessProcesses: ['Продажи и воронка лидов'],
        servicesProvided: ['Аудит и консалтинг', 'Настройка программного обеспечения'],
        solutionTypes: ['CRM-система'],
      },
      'case-warehouse-sla': {
        contractorRole: 'Независимый консультант по SLA',
        personalContribution:
          'Разработка SLA приёмки, чек-листов контроля качества и регулярного разбора отклонений.',
        businessProcesses: ['Склад, операции и логистика', 'Контроль качества и соблюдения SLA'],
        servicesProvided: ['Аудит и консалтинг'],
        solutionTypes: ['Внутренняя корпоративная система'],
      },
      'case-production-planning': {
        contractorRole: 'Процессный архитектор',
        personalContribution:
          'Регламентация планирования цехов и настройка шаблонов приоритизации в существующей ERP.',
        businessProcesses: ['Склад, операции и логистика', 'Финансовый и управленческий учёт'],
        servicesProvided: ['Аудит и консалтинг', 'Настройка программного обеспечения'],
        solutionTypes: ['ERP-система'],
      },
    },
  },
  'contractor-b2b-portal-analytics': {
    organizationFormat: 'company',
    workFormat: 'hybrid',
    minBudgetRub: 600_000,
    solutionTypes: [
      'Веб-приложение',
      'BI-система',
      'Аналитическая система',
      'Внутренняя корпоративная система',
    ],
    businessProcesses: [
      'Закупки и управление запасами',
      'Финансовый и управленческий учёт',
      'ИТ-интеграции и корпоративная отчётность',
    ],
    availability: {
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: '2026-12-01T09:35:00.000Z',
    },
    caseMeta: {
      'case-dealer-portal': {
        contractorRole: 'Продуктовая команда разработки',
        personalContribution:
          'Разработка личного кабинета дилера на React/Node.js и двусторонняя интеграция с 1С:ERP.',
        businessProcesses: ['Продажи и воронка лидов', 'ИТ-интеграции и корпоративная отчётность'],
        servicesProvided: [
          'Разработка программного обеспечения',
          'Интеграция информационных систем',
        ],
        solutionTypes: ['Веб-приложение', 'Внутренняя корпоративная система'],
      },
      'case-procurement-dashboard': {
        contractorRole: 'Команда BI и хранилищ данных',
        personalContribution:
          'Сборка витрин данных по закупкам и запасам из 1С и дашбордов исполнения бюджета.',
        businessProcesses: [
          'Закупки и управление запасами',
          'Финансовый и управленческий учёт',
          'ИТ-интеграции и корпоративная отчётность',
        ],
        servicesProvided: ['Аналитика данных', 'Разработка программного обеспечения'],
        solutionTypes: ['BI-система', 'Аналитическая система'],
      },
      'case-agro-field-requests': {
        contractorRole: 'Команда внедрения портала',
        personalContribution:
          'Внедрение кабинета заявок, маршрутов согласования и обмена с учётной системой 1С.',
        businessProcesses: ['Обработка входящих заявок', 'Закупки и управление запасами'],
        servicesProvided: ['Внедрение готовых продуктов', 'Интеграция информационных систем'],
        solutionTypes: ['Веб-приложение', 'Внутренняя корпоративная система'],
      },
    },
  },
  [DEMO_CONTRACTOR_ID]: {
    organizationFormat: 'individual',
    workFormat: 'remote',
    minBudgetRub: 120_000,
    solutionTypes: [
      'Приложение с использованием ИИ',
      'RAG-система',
      'Система автоматизации документооборота',
    ],
    businessProcesses: [
      'Документооборот и первичная бухгалтерия',
      'Склад, операции и логистика',
      'Клиентский сервис и поддержка',
    ],
    availability: {
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: '2026-12-01T09:40:00.000Z',
    },
    caseMeta: {
      'case-demo-ocr-ttn': {
        contractorRole: 'ML/LLM-инженер',
        personalContribution:
          'Лично разработала OCR-пайплайн распознавания ТТН, модуль сверки с 1С и интерфейс разбора исключений.',
        businessProcesses: [
          'Документооборот и первичная бухгалтерия',
          'Склад, операции и логистика',
        ],
        servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        solutionTypes: ['Приложение с использованием ИИ', 'Система автоматизации документооборота'],
      },
      'case-demo-rag-regulations': {
        contractorRole: 'ML/LLM-инженер',
        personalContribution:
          'Собрала векторный индекс регламентов, механизм цитирования источников и интеграцию с Helpdesk.',
        businessProcesses: ['Клиентский сервис и поддержка', 'HR, онбординг и база знаний'],
        servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        solutionTypes: ['RAG-система', 'ИИ-ассистент'],
      },
    },
    implementationResults: [
      {
        id: 'metric-seed-maria-1',
        safeDealId: 'seed-deal-maria-1',
        caseId: 'case-demo-ocr-ttn',
        metricName: 'Сокращение ручного ввода ТТН',
        unit: '%',
        beforeValueLabel: '100% ручной ввод',
        afterValueLabel: '22% ручной проверки',
        actualChangeLabel: 'Ручной ввод сокращён на 78%',
        agreedTargetLabel: 'Сокращение от 70%',
        targetAchieved: true,
        effectState: 'positive',
        measurementPeriodLabel: '30 дней эксплуатации',
        verificationStatusLabel: 'Проверено куратором (FLOW 05)',
        contextNote: 'Демонстрационный кейс безопасной сделки',
        isPubliclyDisclosed: true,
      },
    ],
  },
};

function buildSeedObligations(contractor: ContractorSummary): ObligationOutcomeRecord[] {
  const tx = contractor.transactionalReputation;
  if (!tx || tx.completedSafeDealsCount === 0) {
    return [];
  }
  const obligations: ObligationOutcomeRecord[] = [];
  for (let i = 0; i < tx.completedSafeDealsCount; i += 1) {
    obligations.push({
      obligationUnitId: `seed-ob-${contractor.id}-${i + 1}`,
      dealIds: [`seed-deal-${contractor.id}-${i + 1}`],
      isCompletedSafeDeal: true,
      acceptanceApplicable: true,
      workAccepted: true,
      deadlineAssessmentApplicable: true,
      onTimeByContractor: i < tx.onTimeProjectsCount,
      delayFaultParty: i < tx.onTimeProjectsCount ? null : 'executor',
      hasOpenDispute: false,
      metricsEvaluationApplicable: i < tx.verifiedMetricsProjectsCount,
      metricsEvaluationDue: i < tx.verifiedMetricsProjectsCount,
      hasVerifiedMetrics: i < tx.verifiedMetricsProjectsCount,
      updatedAt: '2026-11-30T12:00:00.000Z',
    });
  }
  return obligations;
}

function enrichSeedContractor(raw: ContractorSummary): ContractorSummary {
  const meta = FLOW06_SEED_META[raw.id];
  const enrichedCases: ContractorCaseStudy[] = raw.cases.map((caseStudy) => {
    const cm = meta?.caseMeta?.[caseStudy.id];
    const resultsForCase = (meta?.implementationResults ?? []).filter(
      (item) => item.caseId === caseStudy.id,
    );
    return {
      ...caseStudy,
      projectKind: caseStudy.projectKind ?? 'commercial',
      origin: caseStudy.origin ?? 'external',
      isNda: caseStudy.isNda ?? false,
      contractorRole: caseStudy.contractorRole ?? cm?.contractorRole ?? 'Исполнитель проекта',
      personalContribution:
        caseStudy.personalContribution ?? cm?.personalContribution ?? caseStudy.solutionDelivered,
      businessProcesses: caseStudy.businessProcesses ?? cm?.businessProcesses ?? [],
      servicesProvided:
        caseStudy.servicesProvided ?? cm?.servicesProvided ?? raw.services.slice(0, 2),
      solutionTypes:
        caseStudy.solutionTypes ?? cm?.solutionTypes ?? meta?.solutionTypes.slice(0, 2) ?? [],
      completionStatus: caseStudy.completionStatus ?? 'completed',
      verificationLevel: caseStudy.verificationLevel ?? 'verified',
      verifiedFacts: caseStudy.verifiedFacts ??
        cm?.verifiedFacts ?? [
          `Подтверждён коммерческий проект: ${caseStudy.title}`,
          `Подтверждённый результат: ${caseStudy.verifiedResultKpi}`,
        ],
      ...(resultsForCase.length > 0 ? { verifiedImplementationResults: resultsForCase } : {}),
    };
  });

  const solutionTypes = raw.solutionTypes ?? meta?.solutionTypes ?? [];
  const businessProcesses = raw.businessProcesses ?? meta?.businessProcesses ?? [];
  const achievementsCount = raw.professionalReputation?.verifiedAchievementsCount ?? 0;
  const achievements = Array.from({ length: achievementsCount }, (_, idx) => ({
    id: `seed-ach-${raw.id}-${idx + 1}`,
    verified: true,
  }));

  const snapshot = computeFlow06ReputationSnapshot({
    contractorId: raw.id,
    verificationStatusLabel: 'Профиль верифицирован менеджером',
    profileServices: raw.services,
    profileSolutionTypes: solutionTypes,
    profileTechnologies: raw.systemsStack,
    cases: enrichedCases.map((c) => ({
      id: c.id,
      projectKind: c.projectKind ?? 'commercial',
      verificationStatus:
        c.verificationLevel === 'partially_verified'
          ? 'partially_verified'
          : c.verificationLevel === 'declared'
            ? 'unverified'
            : 'verified',
      completionStatus: c.completionStatus ?? 'completed',
      verifiedFacts: c.verifiedFacts,
      servicesProvided: c.servicesProvided ?? [],
      solutionType: c.solutionTypes?.[0] ?? solutionTypes[0] ?? '',
      technologies: c.systemsInvolved,
      businessFunction: c.businessProcesses?.[0] ?? null,
      hasVerifiedSafeDealResult: Boolean(c.hasVerifiedSafeDealMetrics),
      safeDealId: c.origin === 'platform_safe_deal' ? `seed-deal-${c.id}` : null,
    })),
    achievements,
    obligations: buildSeedObligations(raw),
    violations: [],
    implementationResults: meta?.implementationResults ?? [],
    isDemoSyntheticData: true,
    calculatedAt: '2026-12-01T12:00:00.000Z',
  });

  return {
    ...raw,
    organizationFormat: raw.organizationFormat ?? meta?.organizationFormat ?? 'company',
    workFormat: raw.workFormat ?? meta?.workFormat ?? 'remote',
    solutionTypes,
    businessProcesses,
    availability: raw.availability ??
      meta?.availability ?? {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T09:00:00.000Z',
      },
    minBudgetRub: raw.minBudgetRub !== undefined ? raw.minBudgetRub : (meta?.minBudgetRub ?? null),
    reputationSnapshot: snapshot,
    confirmedCompetencies: snapshot.professional.confirmedCompetencies,
    declaredCompetencies: snapshot.professional.declaredCompetencies,
    isDemoSyntheticData: true,
    cases: enrichedCases,
  };
}

const caseVectors: Record<string, number[]> = precomputed.vectors;
export const CATALOGUE_CONTRACTORS: ReadonlyArray<ContractorSummary> = [
  ...RAW_DEFAULT_CONTRACTORS.map(enrichSeedContractor),
  ...SYNTHETIC_MATCHING_CONTRACTORS,
].map((contractor) => ({
  ...contractor,
  matcherProfileMeta:
    contractor.matcherProfileMeta ??
    EXISTING_SEED_ENRICHMENT_META[contractor.id]?.matcherProfileMeta,
  cases: contractor.cases.map((item) => ({
    ...item,
    matcherCaseMeta:
      item.matcherCaseMeta ?? EXISTING_SEED_ENRICHMENT_META[item.id]?.matcherCaseMeta,
  })),
}));

// Векторы нужны при расчёте, но не в JSON каталога и публичных карточек.
export const DEFAULT_CONTRACTORS: ReadonlyArray<ContractorSummary> = CATALOGUE_CONTRACTORS.map(
  (contractor) => ({
    ...contractor,
    cases: contractor.cases.map((item) => ({
      ...item,
      matcherCaseMeta: { ...item.matcherCaseMeta, embedding384: caseVectors[item.id] },
    })),
  }),
);

export type SeedCollaborationProposal = CollaborationProposal & { createdByUserId: string };
export type SeedOrderChatThread = OrderChatThread & { contractorOwnerUserId: string | null };

function buildTzSnapshot(
  title: string,
  executiveSummary: string,
  sections: Array<[string, string, string]>,
): CollaborationProposalTzSnapshot {
  return {
    title,
    version: 1,
    executiveSummary,
    sections: sections.map(([id, sectionTitle, content]) => ({
      id,
      title: sectionTitle,
      content,
    })),
  };
}

function budgetRange(minRub: number, maxRub: number) {
  return {
    minRub,
    maxRub,
    formattedLabel: `${minRub.toLocaleString('ru-RU')} – ${maxRub.toLocaleString('ru-RU')} ₽`,
    breakdownHint:
      'Оценка по сложности из диагностики: аналитика, разработка/настройка и запуск пилота. Уточняется после короткого созвона с подрядчиком.',
  };
}

function seedMessage(
  threadId: string,
  senderRole: OrderChatMessage['senderRole'],
  senderUserId: string,
  senderName: string,
  body: string,
  createdAt: string,
): OrderChatMessage {
  return {
    id: `${threadId}-message-${Math.random().toString(36).slice(2, 10)}`,
    threadId,
    senderUserId,
    senderRole,
    senderName,
    body,
    createdAt,
  };
}

const ERP_ORDER_TZ = buildTzSnapshot(
  'Интеграция 1С:УТ и Битрикс24 без ИИ',
  'Настроить двусторонний обмен заказами и справочниками между интернет-магазином, Битрикс24 и 1С:УТ, убрать ручной перенос и потери позиций.',
  [
    [
      'context',
      'Контекст',
      'Оптовая торговля: заказы приходят из сайта и Битрикс24, менеджеры переносят их в 1С вручную.',
    ],
    [
      'scope',
      'Объём работ',
      'Маппинг справочников, двусторонний обмен заказами, журнал расхождений, контроль остатков.',
    ],
    [
      'constraints',
      'Ограничения',
      'Только интеграция и настройка существующего ПО, без внедрения ИИ и замены учётной системы.',
    ],
    [
      'acceptance',
      'Критерии приёмки',
      'Ручной перенос заказов сокращён минимум на 80%, расхождения справочников видны в журнале.',
    ],
  ],
);

const OCR_ORDER_TZ = buildTzSnapshot(
  'OCR-обработка первичных учётных документов',
  'Автоматически распознавать счета, ТТН и УПД, извлекать реквизиты и сверять их с заказами, оставляя человеку только спорные документы.',
  [
    [
      'context',
      'Контекст',
      'Логистический оператор получает 8–12 тысяч сканов первичных документов в месяц.',
    ],
    [
      'scope',
      'Объём работ',
      'OCR-конвейер, извлечение реквизитов, сверка с 1С и ЭДО, очередь исключений.',
    ],
    [
      'data',
      'Данные и защита',
      'Обработка в закрытом контуре заказчика, без передачи персональных данных в публичные облака.',
    ],
    [
      'acceptance',
      'Критерии приёмки',
      'Точность извлечения ключевых реквизитов не ниже 95%, ручной ввод сокращён минимум на 70%.',
    ],
  ],
);

const RAG_ORDER_TZ = buildTzSnapshot(
  'Омниканальный RAG-ассистент поддержки',
  'Собрать ответы из регламентов и базы знаний в единый ассистент поддержки с цитированием источников и передачей спорных случаев оператору.',
  [
    [
      'context',
      'Контекст',
      'Поддержка ведётся в Telegram, WhatsApp и Helpdesk, операторы ищут ответы в 300+ документах.',
    ],
    [
      'scope',
      'Объём работ',
      'RAG-поиск по регламентам, цитирование, маршрутизация сложных обращений, метрики качества.',
    ],
    [
      'constraints',
      'Ограничения',
      'Человек контролирует спорные ответы, ИИ не должен отвечать без источника.',
    ],
    [
      'acceptance',
      'Критерии приёмки',
      'Время первого ответа сокращено минимум на 35%, точность цитирования не ниже 90%.',
    ],
  ],
);

const BI_ORDER_TZ = buildTzSnapshot(
  'BI-отчётность по продажам и марже',
  'Собрать управленческую отчётность по продажам, скидкам и марже из 1С и CRM в единые дашборды с ежедневным обновлением.',
  [
    [
      'context',
      'Контекст',
      'Отчётность собирается в Excel из пяти источников и устаревает к моменту публикации.',
    ],
    [
      'scope',
      'Объём работ',
      'Хранилище данных, витрины продаж и маржи, дашборды, регламент обновления.',
    ],
    [
      'constraints',
      'Ограничения',
      'Без сложных ИИ-моделей: приоритет — надёжные правила расчёта и понятные источники данных.',
    ],
    [
      'acceptance',
      'Критерии приёмки',
      'Отчётность обновляется ежедневно, расхождения с 1С устранены, руководитель видит маржу по каналам.',
    ],
  ],
);

export const DEFAULT_MARKETPLACE_ORDERS: ReadonlyArray<MarketplaceOrder> = [
  {
    id: 'order-demo-erp-bitrix-integration',
    sessionId: '00000000-0000-4000-8000-000000000111',
    businessProfileId: DEMO_BUSINESS_PROFILE_ID,
    businessRequestId: DEMO_BUSINESS_REQUEST_ID,
    createdByUserId: DEMO_CUSTOMER_USER_ID,
    title: 'Интеграция 1С:УТ и Битрикс24 без ИИ',
    publicCompanyLabel: 'АО «ЛогистикПром»',
    companyWebsite: 'https://logisticprom.demo.ru',
    industry: 'Логистика и цепочки поставок',
    businessProblem:
      'Менеджеры вручную переносят заказы из сайта и Битрикс24 в 1С:УТ, теряя позиции и задерживая отгрузки.',
    proposedSolutionSummary:
      'Двусторонний обмен заказами и справочниками через API с журналом расхождений и контролем остатков.',
    recommendedApproach: 'system_integration',
    isAiNeeded: false,
    solutionType: 'Интеграция информационных систем',
    requiredServices: ['Интеграция информационных систем', 'Настройка программного обеспечения'],
    technologies: ['1С', 'Битрикс24', 'PostgreSQL'],
    approvedTzSnapshot: ERP_ORDER_TZ,
    customerNote: 'Готовы выделить ответственного за данные и доступ к тестовому контуру 1С.',
    desiredTimeline: '1_2_months',
    desiredTimelineLabel: '1–2 месяца',
    budgetLabel: '650 000 ₽',
    definedBudgetRub: 650_000,
    estimatedBudgetRange: budgetRange(450_000, 900_000),
    disclosure: {
      hideCompanyName: false,
      hideWebsite: false,
      publicCompanyLabel: 'АО «ЛогистикПром»',
    },
    status: 'open',
    bidsCount: 0,
    publishedAt: '2026-11-20T09:00:00.000Z',
    updatedAt: '2026-11-20T09:00:00.000Z',
  },
  {
    id: 'order-demo-ocr-primary-accounting',
    sessionId: '00000000-0000-4000-8000-000000000112',
    businessProfileId: DEMO_BUSINESS_PROFILE_ID,
    businessRequestId: DEMO_BUSINESS_REQUEST_ID,
    createdByUserId: DEMO_CUSTOMER_USER_ID,
    title: 'OCR-обработка первичных учётных документов',
    publicCompanyLabel: 'АО «ЛогистикПром»',
    companyWebsite: 'https://logisticprom.demo.ru',
    industry: 'Логистика и цепочки поставок',
    businessProblem:
      'Бухгалтерия вручную вводит реквизиты из сканов счетов, ТТН и УПД, закрытие месяца задерживается.',
    proposedSolutionSummary:
      'OCR-конвейер с извлечением реквизитов, сверкой с заказами и очередью ручной проверки спорных полей.',
    recommendedApproach: 'combined_solution',
    isAiNeeded: true,
    solutionType: 'Приложение с использованием ИИ',
    requiredServices: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
    technologies: ['LLM / RAG', 'OCR / Компьютерное зрение', 'Python', 'FastAPI', '1С'],
    approvedTzSnapshot: OCR_ORDER_TZ,
    customerNote: 'Есть размеченная выборка за 3 месяца, готовы дать доступ к историческим сканам.',
    desiredTimeline: '1_2_months',
    desiredTimelineLabel: '1–2 месяца',
    budgetLabel: '1 500 000 ₽',
    definedBudgetRub: 1_500_000,
    estimatedBudgetRange: budgetRange(900_000, 1_900_000),
    disclosure: {
      hideCompanyName: false,
      hideWebsite: false,
      publicCompanyLabel: 'АО «ЛогистикПром»',
    },
    status: 'open',
    bidsCount: 0,
    publishedAt: '2026-11-22T11:30:00.000Z',
    updatedAt: '2026-11-22T11:30:00.000Z',
  },
  {
    id: 'order-demo-omnichannel-rag-support',
    sessionId: '00000000-0000-4000-8000-000000000113',
    businessProfileId: DEMO_BUSINESS_PROFILE_ID,
    businessRequestId: DEMO_BUSINESS_REQUEST_ID,
    createdByUserId: DEMO_CUSTOMER_USER_ID,
    title: 'Омниканальный RAG-ассистент поддержки',
    publicCompanyLabel: 'АО «ЛогистикПром»',
    companyWebsite: 'https://logisticprom.demo.ru',
    industry: 'Логистика и цепочки поставок',
    businessProblem:
      'Операторы поддержки ищут ответы в разрозненных регламентах и передают 38% обращений на вторую линию.',
    proposedSolutionSummary:
      'RAG-ассистент с цитированием регламентов, единым окном каналов и передачей спорных случаев оператору.',
    recommendedApproach: 'combined_solution',
    isAiNeeded: true,
    solutionType: 'RAG-система',
    requiredServices: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
    technologies: ['LLM / RAG', 'Telegram / WhatsApp API', 'Helpdesk', 'Python'],
    approvedTzSnapshot: RAG_ORDER_TZ,
    customerNote: 'Важно сохранить возможность ручной проверки и цитирование источника.',
    desiredTimeline: '1_2_months',
    desiredTimelineLabel: '1–2 месяца',
    budgetLabel: '780 000 ₽',
    definedBudgetRub: 780_000,
    estimatedBudgetRange: budgetRange(450_000, 950_000),
    disclosure: {
      hideCompanyName: false,
      hideWebsite: false,
      publicCompanyLabel: 'АО «ЛогистикПром»',
    },
    status: 'open',
    bidsCount: 0,
    publishedAt: '2026-11-24T14:10:00.000Z',
    updatedAt: '2026-11-24T14:10:00.000Z',
  },
  {
    id: 'order-demo-bi-sales-margin',
    sessionId: '00000000-0000-4000-8000-000000000114',
    businessProfileId: DEMO_BUSINESS_PROFILE_ID,
    businessRequestId: DEMO_BUSINESS_REQUEST_ID,
    createdByUserId: DEMO_CUSTOMER_USER_ID,
    title: 'BI-отчётность по продажам и марже',
    publicCompanyLabel: 'Компания из отрасли «Логистика и цепочки поставок»',
    companyWebsite: null,
    industry: 'Логистика и цепочки поставок',
    businessProblem:
      'Управленческая отчётность по продажам и марже собирается в Excel из пяти систем и быстро устаревает.',
    proposedSolutionSummary:
      'Хранилище данных и дашборды по продажам, скидкам и марже с ежедневным обновлением и понятными источниками.',
    recommendedApproach: 'custom_development',
    isAiNeeded: false,
    solutionType: 'BI-система',
    requiredServices: ['Аналитика данных', 'Разработка программного обеспечения'],
    technologies: ['BI / DataLens / Power BI', 'PostgreSQL', '1С'],
    approvedTzSnapshot: BI_ORDER_TZ,
    customerNote: 'Название компании и сайт скрыты до этапа переговоров.',
    desiredTimeline: '3_4_months',
    desiredTimelineLabel: '3–4 месяца',
    budgetLabel: '900 000 ₽',
    definedBudgetRub: 900_000,
    estimatedBudgetRange: budgetRange(600_000, 1_400_000),
    disclosure: {
      hideCompanyName: true,
      hideWebsite: true,
      publicCompanyLabel: 'Компания из отрасли «Логистика и цепочки поставок»',
    },
    status: 'open',
    bidsCount: 0,
    publishedAt: '2026-11-26T10:00:00.000Z',
    updatedAt: '2026-11-26T10:00:00.000Z',
  },
];

const DEMO_INCOMING_TZ = buildTzSnapshot(
  'OCR-разбор транспортных накладных и первичных документов',
  'Автоматизировать извлечение реквизитов из ТТН и счетов, сверять с 1С и сократить ручной ввод в логистическом операторе.',
  [
    [
      'context',
      'Контекст',
      '3PL-оператор обрабатывает тысячи сканов ТТН в месяц, сверка с 1С идёт вручную.',
    ],
    [
      'scope',
      'Объём работ',
      'OCR-конвейер, извлечение полей, сверка с 1С, очередь исключений для бухгалтера.',
    ],
    [
      'metrics',
      'Метрики пилота',
      'Точность извлечения реквизитов, доля документов без ручного ввода, время закрытия рейса.',
    ],
  ],
);

export const DEFAULT_SEED_COLLABORATION_PROPOSALS: ReadonlyArray<SeedCollaborationProposal> = [
  {
    id: DEMO_INCOMING_PROPOSAL_ID,
    sessionId: DEMO_INCOMING_PROPOSAL_SESSION_ID,
    businessProfileId: DEMO_BUSINESS_PROFILE_ID,
    businessRequestId: DEMO_BUSINESS_REQUEST_ID,
    createdByUserId: DEMO_CUSTOMER_USER_ID,
    contractorId: DEMO_CONTRACTOR_ID,
    contractorName: 'Мария Ковалёва',
    contractorHeadline: 'ML / LLM-инженер для автоматизации документооборота и логистики',
    contractorVerificationStatus: 'verified_specialist',
    status: 'sent',
    approvedTzSnapshot: DEMO_INCOMING_TZ,
    customerNote: 'Готовы начать пилот в течение месяца, нужен доступ к историческим сканам.',
    desiredTimeline: 'asap_pilot_2_4_weeks',
    desiredTimelineLabel: 'Быстрый пилот (2–4 недели)',
    budgetLabel: '180 000 ₽',
    definedBudgetRub: 180_000,
    coverLetter:
      'Здравствуйте, Мария! Нам подходит ваш опыт с OCR транспортных накладных. Хотим обсудить пилот с фиксацией точности извлечения.',
    sentAt: '2026-11-27T08:40:00.000Z',
    updatedAt: '2026-11-27T08:40:00.000Z',
  },
];

export const DEFAULT_SEED_ORDER_THREADS: ReadonlyArray<SeedOrderChatThread> = [
  {
    id: DEMO_INCOMING_PROPOSAL_THREAD_ID,
    sessionId: DEMO_INCOMING_PROPOSAL_SESSION_ID,
    orderId: null,
    proposalId: DEMO_INCOMING_PROPOSAL_ID,
    bidId: null,
    dealId: null,
    projectTitle: 'OCR-разбор транспортных накладных и первичных документов',
    customerUserId: DEMO_CUSTOMER_USER_ID,
    customerDisplayLabel: 'АО «ЛогистикПром»',
    contractorId: DEMO_CONTRACTOR_ID,
    contractorName: 'Мария Ковалёва',
    contractorOwnerUserId: DEMO_EXECUTOR_USER_ID,
    contextKind: 'collaboration_proposal',
    messages: [
      seedMessage(
        DEMO_INCOMING_PROPOSAL_THREAD_ID,
        'customer',
        DEMO_CUSTOMER_USER_ID,
        'Алексей Смирнов',
        'Здравствуйте! Нам подходит ваш опыт с OCR транспортных накладных. Предлагаем обсудить пилот: точность извлечения реквизитов и сокращение ручного ввода.',
        '2026-11-27T08:40:00.000Z',
      ),
    ],
    updatedAt: '2026-11-27T08:40:00.000Z',
  },
];

export const DEFAULT_SEED_INBOX_METADATA: ReadonlyArray<ExecutorProposalInboxMetadata> = [
  {
    proposalId: DEMO_INCOMING_PROPOSAL_ID,
    contractorId: DEMO_CONTRACTOR_ID,
    publicCompanyLabel: 'АО «ЛогистикПром»',
    industry: 'Логистика и цепочки поставок',
    businessProblem:
      'Бухгалтерия вручную вводит реквизиты из сканов ТТН и счетов, закрытие рейсов задерживается.',
    proposedCostRub: 180_000,
    proposedTimelineLabel: 'Быстрый пилот (2–4 недели)',
    contractorResponseNote: null,
    threadId: DEMO_INCOMING_PROPOSAL_THREAD_ID,
  },
];

export async function seedMatchingContractors(db: ReturnType<typeof getDb>): Promise<void> {
  await db
    .insert(matchingContractors)
    .values(CATALOGUE_CONTRACTORS.map((contractor) => ({ id: contractor.id, details: contractor })))
    .onConflictDoUpdate({
      target: matchingContractors.id,
      set: { details: sql`excluded.details`, updatedAt: sql`excluded.updated_at` },
      setWhere: sql`${matchingContractors.details} is distinct from excluded.details`,
    });

  await db
    .insert(matchingCaseEmbeddings)
    .values(
      DEFAULT_CONTRACTORS.flatMap((contractor) =>
        contractor.cases.map((item) => {
          const embedding = item.matcherCaseMeta?.embedding384;
          if (!embedding) throw new Error(`Нет эмбеддинга кейса ${item.id}`);
          return {
            caseId: item.id,
            contractorId: contractor.id,
            embeddingModel: precomputed.model,
            embedding,
          };
        }),
      ),
    )
    .onConflictDoUpdate({
      target: matchingCaseEmbeddings.caseId,
      set: {
        contractorId: sql`excluded.contractor_id`,
        embedding: sql`excluded.embedding`,
        embeddingModel: sql`excluded.embedding_model`,
        updatedAt: sql`excluded.updated_at`,
      },
      setWhere: sql`(${matchingCaseEmbeddings.contractorId}, ${matchingCaseEmbeddings.embeddingModel}, ${matchingCaseEmbeddings.embedding}) is distinct from (excluded.contractor_id, excluded.embedding_model, excluded.embedding)`,
    });

  await db
    .insert(marketplaceOrders)
    .values(
      DEFAULT_MARKETPLACE_ORDERS.map((order) => ({
        id: order.id,
        sessionId: order.sessionId,
        businessProfileId: order.businessProfileId,
        createdByUserId: order.createdByUserId,
        details: order,
        createdAt: new Date(order.publishedAt),
        updatedAt: new Date(order.updatedAt),
      })),
    )
    .onConflictDoNothing();

  await db
    .insert(collaborationProposals)
    .values(
      DEFAULT_SEED_COLLABORATION_PROPOSALS.map((proposal) => ({
        id: proposal.id,
        sessionId: proposal.sessionId,
        businessProfileId: proposal.businessProfileId,
        businessRequestId: proposal.businessRequestId,
        createdByUserId: proposal.createdByUserId,
        contractorId: proposal.contractorId,
        contractorName: proposal.contractorName,
        contractorHeadline: proposal.contractorHeadline,
        contractorVerificationStatus: proposal.contractorVerificationStatus,
        status: proposal.status,
        approvedTzSnapshot: proposal.approvedTzSnapshot,
        customerNote: proposal.customerNote,
        desiredTimeline: proposal.desiredTimeline,
        desiredTimelineLabel: proposal.desiredTimelineLabel,
        budgetLabel: proposal.budgetLabel,
        definedBudgetRub: proposal.definedBudgetRub,
        coverLetter: proposal.coverLetter,
        sentAt: new Date(proposal.sentAt),
        updatedAt: new Date(proposal.updatedAt),
      })),
    )
    .onConflictDoNothing();

  await db
    .insert(orderChatThreads)
    .values(
      DEFAULT_SEED_ORDER_THREADS.map((thread) => ({
        id: thread.id,
        sessionId: thread.sessionId,
        details: thread,
        updatedAt: new Date(thread.updatedAt),
      })),
    )
    .onConflictDoNothing();

  await db
    .insert(executorProposalInbox)
    .values(
      DEFAULT_SEED_INBOX_METADATA.map((item) => ({
        proposalId: item.proposalId,
        contractorId: item.contractorId,
        details: item,
        updatedAt: new Date('2026-11-27T08:40:00.000Z'),
      })),
    )
    .onConflictDoNothing();
}

import type { getDb } from '@api/core/db';
import type { ContractorSummary } from '@app/shared';
import { matchingContractors } from './matching.schema';

/**
 * Curated catalogue of Russian B2B IT contractors used for Stage 8 matching.
 * Every contractor exposes concrete measurable case results so the customer can
 * compare approaches without relying on marketing claims.
 */
export const DEFAULT_CONTRACTORS: ReadonlyArray<ContractorSummary> = [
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
];

export async function seedMatchingContractors(db: ReturnType<typeof getDb>): Promise<void> {
  await db
    .insert(matchingContractors)
    .values(DEFAULT_CONTRACTORS.map((contractor) => ({ id: contractor.id, details: contractor })))
    .onConflictDoNothing();
}

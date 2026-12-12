import type {
  DiagnosticFunctionL0,
  DiagnosticWorkType,
  EmployeeRange,
  SystemCategory,
} from '@app/shared';

export const KB_VERSION = 'v1' as const;

export interface TaxonomyL2Process {
  id: string;
  label: string;
  workType: DiagnosticWorkType;
  businessObject: string;
  keywords: string[];
}

export interface TaxonomyL1Family {
  id: string;
  label: string;
  businessFunctionL0: DiagnosticFunctionL0;
  defaultWorkType: DiagnosticWorkType;
  defaultBusinessObject: string;
  keywords: string[];
  processesL2: TaxonomyL2Process[];
}

export const TAXONOMY_CATALOG: ReadonlyArray<TaxonomyL1Family> = [
  {
    id: 'l1_lead_intake',
    label: 'Обработка входящих лидов и заявок',
    businessFunctionL0: 'sales_and_marketing',
    defaultWorkType: 'data_entry_and_sync',
    defaultBusinessObject: 'Входящая заявка / лид',
    keywords: ['лид', 'заявк', 'crm', 'amocrm', 'битрикс', 'воронк', 'конверси', 'обращени'],
    processesL2: [
      {
        id: 'l2_lead_messenger_to_crm',
        label: 'Приём и перенос заявок из мессенджеров, сайта и почты в CRM',
        workType: 'data_entry_and_sync',
        businessObject: 'Входящая заявка / лид',
        keywords: ['телеграм', 'telegram', 'whatsapp', 'почт', 'сайт', 'crm', 'перенос', 'копир'],
      },
      {
        id: 'l2_lead_qualification_routing',
        label: 'Первичная квалификация и распределение лидов между менеджерами',
        workType: 'classification_and_routing',
        businessObject: 'Входящая заявка / лид',
        keywords: ['квалифик', 'распредел', 'маршрут', 'менеджер', 'очеред'],
      },
    ],
  },
  {
    id: 'l1_sales_qa',
    label: 'Контроль качества продаж и коммуникаций',
    businessFunctionL0: 'sales_and_marketing',
    defaultWorkType: 'quality_and_sla_monitoring',
    defaultBusinessObject: 'Звонок / чат менеджера',
    keywords: ['звонк', 'скрипт', 'отдел продаж', 'прослуш', 'качество', 'менеджер', 'телефони'],
    processesL2: [
      {
        id: 'l2_call_script_qa',
        label: 'Проверка звонков и чатов менеджеров на соблюдение скриптов и регламентов',
        workType: 'quality_and_sla_monitoring',
        businessObject: 'Звонок / чат менеджера',
        keywords: ['звонк', 'аудио', 'запис', 'скрипт', 'роп', 'чат', 'оценк'],
      },
    ],
  },
  {
    id: 'l1_customer_support_l1',
    label: 'Первая линия клиентской поддержки',
    businessFunctionL0: 'customer_support',
    defaultWorkType: 'classification_and_routing',
    defaultBusinessObject: 'Тикет / обращение клиента',
    keywords: ['поддержк', 'саппорт', 'тикет', 'sla', 'клиент', 'helpdesk', 'оператор', 'жалоб'],
    processesL2: [
      {
        id: 'l2_support_triage_and_answers',
        label: 'Обработка типовых обращений, статусов заказов и маршрутизация тикетов',
        workType: 'classification_and_routing',
        businessObject: 'Тикет / обращение клиента',
        keywords: ['типов', 'статус', 'очеред', 'поддержк', 'чат', 'тикет'],
      },
    ],
  },
  {
    id: 'l1_primary_documents',
    label: 'Сверка и обработка первичных документов',
    businessFunctionL0: 'finance_and_documents',
    defaultWorkType: 'document_processing_and_verification',
    defaultBusinessObject: 'Транспортная накладная / счёт / акт / договор',
    keywords: [
      'накладн',
      'ттн',
      'упд',
      'счёт',
      'счет',
      'акт',
      'договор',
      'сверк',
      '1с',
      'эдо',
      'скан',
      'pdf',
    ],
    processesL2: [
      {
        id: 'l2_invoice_ttn_1c_reconciliation',
        label: 'Сверка накладных, ТТН, УПД и счетов с учётной системой 1С / ERP',
        workType: 'document_processing_and_verification',
        businessObject: 'Транспортная накладная / счёт / акт',
        keywords: ['ттн', 'накладн', 'упд', 'счет', 'счёт', '1с', 'erp', 'бухгалт', 'скан'],
      },
      {
        id: 'l2_contract_and_tz_review',
        label: 'Разбор и проверка договоров, спецификаций и технических заданий',
        workType: 'document_processing_and_verification',
        businessObject: 'Договор / спецификация / ТЗ',
        keywords: ['договор', 'тз', 'спецификац', 'тендер', 'приложен', 'юрист'],
      },
    ],
  },
  {
    id: 'l1_warehouse_dispatch',
    label: 'Складская логистика и диспетчеризация',
    businessFunctionL0: 'operations_and_logistics',
    defaultWorkType: 'process_orchestration',
    defaultBusinessObject: 'Заказ / рейс / складская позиция',
    keywords: [
      'склад',
      'остатк',
      'рейс',
      'диспетчер',
      'отгрузк',
      'комплектац',
      'wms',
      'логистик',
      'доставк',
    ],
    processesL2: [
      {
        id: 'l2_warehouse_inventory_dispatch',
        label: 'Учёт остатков, комплектация заказов и диспетчеризация отгрузок',
        workType: 'process_orchestration',
        businessObject: 'Заказ / рейс / складская позиция',
        keywords: ['склад', 'пересорт', 'комплектац', 'остатк', 'отгрузк', 'диспетчер', 'рейс'],
      },
    ],
  },
  {
    id: 'l1_procurement_supply',
    label: 'Закупки и пополнение запасов',
    businessFunctionL0: 'procurement_and_supply',
    defaultWorkType: 'forecasting_and_planning',
    defaultBusinessObject: 'Заявка на закупку / позиция запаса',
    keywords: ['закупк', 'поставщик', 'запас', 'дефицит', 'неликвид', 'тендер'],
    processesL2: [
      {
        id: 'l2_supply_replenishment',
        label: 'Планирование закупок, контроль остатков и сверка предложений поставщиков',
        workType: 'forecasting_and_planning',
        businessObject: 'Заявка на закупку / позиция запаса',
        keywords: ['закупк', 'поставщик', 'прайс', 'запас', 'дефицит'],
      },
    ],
  },
  {
    id: 'l1_knowledge_onboarding',
    label: 'Внутренняя база знаний и онбординг сотрудников',
    businessFunctionL0: 'hr_and_knowledge',
    defaultWorkType: 'search_and_consultation',
    defaultBusinessObject: 'Регламент / инструкция / техкарта / прайс',
    keywords: [
      'регламент',
      'база знаний',
      'инструкц',
      'онбординг',
      'новичок',
      'техкарт',
      'обучени',
      'hr',
      'сотрудник',
    ],
    processesL2: [
      {
        id: 'l2_internal_knowledge_search',
        label: 'Поиск по регламентам, прайсам, техкартам и адаптация новых сотрудников',
        workType: 'search_and_consultation',
        businessObject: 'Регламент / инструкция / техкарта',
        keywords: ['регламент', 'база знаний', 'поиск', 'инструкц', 'прайс', 'новичок', 'техкарт'],
      },
    ],
  },
  {
    id: 'l1_it_integration_analytics',
    label: 'ИТ-интеграции и синхронизация контуров',
    businessFunctionL0: 'it_and_analytics',
    defaultWorkType: 'data_entry_and_sync',
    defaultBusinessObject: 'Запись / статус между ИТ-системами',
    keywords: [
      'интеграц',
      'api',
      'вебхук',
      'webhook',
      'синхрониз',
      'выгрузк',
      'отчет',
      'отчёт',
      'дашборд',
    ],
    processesL2: [
      {
        id: 'l2_system_sync_automation',
        label: 'Синхронизация данных и статусов между корпоративными системами',
        workType: 'data_entry_and_sync',
        businessObject: 'Запись / статус между ИТ-системами',
        keywords: ['интеграц', 'синхрониз', 'api', 'вебхук', 'выгрузк'],
      },
    ],
  },
  {
    id: 'l1_cross_functional_growth',
    label: 'Операционная эффективность и поиск точек роста',
    businessFunctionL0: 'cross_functional',
    defaultWorkType: 'process_orchestration',
    defaultBusinessObject: 'Сквозной операционный процесс',
    keywords: ['рост', 'оптимиз', 'узкие места', 'аудит', 'эффективност', 'масштабир', 'издержк'],
    processesL2: [
      {
        id: 'l2_operational_bottleneck_audit',
        label: 'Выявление узких мест и приоритетных зон автоматизации в операционке',
        workType: 'process_orchestration',
        businessObject: 'Сквозной операционный процесс',
        keywords: ['рост', 'узкие места', 'аудит', 'оптимиз', 'процесс'],
      },
    ],
  },
];

interface IndustryRule {
  label: string;
  keywords: string[];
}

const INDUSTRY_RULES: ReadonlyArray<IndustryRule> = [
  {
    label: 'Логистика и цепочки поставок',
    keywords: [
      'логистик',
      'перевозк',
      'транспорт',
      'экспедиц',
      'ттн',
      'фрахт',
      'рейс',
      'склад',
      'доставк',
    ],
  },
  {
    label: 'E-commerce и ритейл',
    keywords: [
      'интернет-магазин',
      'ecommerce',
      'e-commerce',
      'маркетплейс',
      'wildberries',
      'ozon',
      'ритейл',
      'розниц',
    ],
  },
  {
    label: 'B2B-продажи и дистрибуция',
    keywords: ['дистриб', 'оптов', 'b2b', 'поставк', 'торговл', 'прайс', 'кп'],
  },
  {
    label: 'Производство и промышленность',
    keywords: ['производств', 'завод', 'цех', 'техкарт', 'станок', 'промышлен', 'сборк'],
  },
  {
    label: 'Финансы, бухгалтерия и юридические услуги',
    keywords: ['бухгалт', 'финанс', 'аудит', 'юридич', 'банк', 'страхов'],
  },
  {
    label: 'ИТ, SaaS и цифровые сервисы',
    keywords: ['saas', 'разработк', 'агентств', 'веб-студ', 'ит-компан', 'телеком'],
  },
  {
    label: 'Медицина, клиники и услуги',
    keywords: ['клиник', 'медиц', 'стоматолог', 'сервисн', 'услуг', 'салон'],
  },
];

export function detectIndustryFromText(text: string): string | null {
  const lower = text.toLowerCase();
  let best: { label: string; score: number } | null = null;

  for (const rule of INDUSTRY_RULES) {
    let score = 0;
    for (const kw of rule.keywords) {
      if (lower.includes(kw)) {
        score += 1;
      }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { label: rule.label, score };
    }
  }

  return best?.label ?? null;
}

export function normalizeIndustry(
  profileIndustry: string | null | undefined,
  textHint: string,
): string {
  if (profileIndustry && profileIndustry.trim().length > 0) {
    return profileIndustry.trim();
  }
  return detectIndustryFromText(textHint) ?? 'Межотраслевой B2B-бизнес';
}

export interface DetectedItSystem {
  name: string;
  category: SystemCategory;
  purpose: string;
}

const IT_SYSTEM_PATTERNS: ReadonlyArray<{
  name: string;
  category: SystemCategory;
  purpose: string;
  patterns: RegExp[];
}> = [
  {
    name: '1С:Предприятие / ERP',
    category: 'ERP',
    purpose: 'Учёт, первичка и операционный контур',
    patterns: [
      /(?:^|[^а-яёa-z0-9])1[cс](?=$|[^а-яёa-z0-9])/i,
      /1[cс][\s:-]*(erp|ут|бухгалт|предприят|упп|документооборот)/i,
      /\berp\b/i,
    ],
  },
  {
    name: 'amoCRM',
    category: 'CRM',
    purpose: 'Ведение воронки продаж и лидов',
    patterns: [/\bamocrm\b/i, /амо\s*crm/i, /амосрм/i],
  },
  {
    name: 'Битрикс24',
    category: 'CRM',
    purpose: 'CRM, задачи и коммуникации с клиентами',
    patterns: [/битрикс\s*24/i, /\bbitrix\s*24\b/i, /\bbitrix\b/i],
  },
  {
    name: 'CRM (универсальная)',
    category: 'CRM',
    purpose: 'Учёт клиентов и сделок',
    patterns: [/\bcrm\b/i, /(?:^|[^а-яёa-z0-9])срм(?=$|[^а-яёa-z0-9])/i],
  },
  {
    name: 'Telegram',
    category: 'communication',
    purpose: 'Входящие заявки и коммуникации в мессенджере',
    patterns: [/\btelegram\b/i, /телеграм/i, /\btg\b/i],
  },
  {
    name: 'WhatsApp',
    category: 'communication',
    purpose: 'Переписка с клиентами в мессенджере',
    patterns: [/\bwhatsapp\b/i, /ватсап/i, /вотсап/i],
  },
  {
    name: 'Диадок / ЭДО',
    category: 'edo',
    purpose: 'Электронный документооборот с контрагентами',
    patterns: [/диадок/i, /\bdiadoc\b/i, /сбис/i, /(?:^|[^а-яёa-z0-9])эдо(?=$|[^а-яёa-z0-9])/i],
  },
  {
    name: 'МойСклад / WMS',
    category: 'ERP',
    purpose: 'Складской учёт и управление остатками',
    patterns: [/мойсклад/i, /мой\s+склад/i, /\bwms\b/i],
  },
  {
    name: 'Helpdesk / Тикет-система',
    category: 'helpdesk',
    purpose: 'Обработка клиентских тикетов и контроль SLA',
    patterns: [
      /\bhelpdesk\b/i,
      /\busedesk\b/i,
      /\bzendesk\b/i,
      /\bjira\s*service/i,
      /тикет-?систем/i,
    ],
  },
  {
    name: 'IP-телефония',
    category: 'telephony',
    purpose: 'Приём, запись и маршрутизация звонков',
    patterns: [/телефони/i, /\bmango\b/i, /\bsipuni\b/i, /\basterisk\b/i, /запис[иейь]\s+звонк/i],
  },
  {
    name: 'Excel / Google Таблицы',
    category: 'analytics',
    purpose: 'Ручной учёт, реестры и сводные таблицы',
    patterns: [/\bexcel\b/i, /эксел/i, /google\s*(sheets|таблиц)/i, /гугл\s*таблиц/i],
  },
  {
    name: 'Электронная почта',
    category: 'communication',
    purpose: 'Входящие письма, заявки и вложения документов',
    patterns: [/\bemail\b/i, /e-mail/i, /почт[аеуы]/i],
  },
  {
    name: 'Notion / Confluence',
    category: 'other',
    purpose: 'Хранение регламентов и внутренней базы знаний',
    patterns: [/\bnotion\b/i, /\bconfluence\b/i, /вики/i, /\bwiki\b/i],
  },
];

export function detectItSystemsFromText(text: string): DetectedItSystem[] {
  const found: DetectedItSystem[] = [];
  let hasNamedCrm = false;

  for (const item of IT_SYSTEM_PATTERNS) {
    if (item.name === 'CRM (универсальная)' && hasNamedCrm) {
      continue;
    }
    if (item.patterns.some((pattern) => pattern.test(text))) {
      if (item.name === 'amoCRM' || item.name === 'Битрикс24') {
        hasNamedCrm = true;
      }
      found.push({
        name: item.name,
        category: item.category,
        purpose: item.purpose,
      });
    }
  }

  return found;
}

export function detectEmployeeRangeFromText(text: string): EmployeeRange | null {
  const match = text.match(
    /(?:штат|команд[аеы]|сотрудник(?:ов|а)?|человек|персонал)[^\d]{0,18}(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?/i,
  );
  const reverseMatch = text.match(
    /(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?\s*(?:сотрудник(?:ов|а)?|человек|менеджер(?:ов|а)?|оператор(?:ов|а)?)/i,
  );

  // «40 сотрудников, 300 заявок» — the next number belongs to a different metric.
  const hit = reverseMatch ?? match;
  if (!hit) {
    return null;
  }

  const first = Number.parseInt(hit[1] ?? '', 10);
  const second = hit[2] ? Number.parseInt(hit[2], 10) : first;
  if (Number.isNaN(first)) {
    return null;
  }
  const avg = Math.round((first + (Number.isNaN(second) ? first : second)) / 2);

  if (avg <= 1) return '1';
  if (avg <= 10) return '2-10';
  if (avg <= 50) return '11-50';
  if (avg <= 200) return '51-200';
  if (avg <= 500) return '201-500';
  if (avg <= 1000) return '501-1000';
  return '1000+';
}

export interface ExtractedVolumeInfo {
  weeklyEstimate: number;
  displayText: string;
}

export function extractVolumeFromText(text: string): ExtractedVolumeInfo | null {
  const regex =
    /(?:~|около|примерно|более|до)?\s*(\d[\d\s]{0,6})\s*(?:[-–]\s*(\d[\d\s]{0,6}))?\s*(заяв[а-яё]*|лид[а-яё]*|тикет[а-яё]*|обращен[а-яё]*|накладн[а-яё]*|документ[а-яё]*|счет[а-яё]*|счёт[а-яё]*|ттн|звонк[а-яё]*|заказ[а-яё]*|рейс[а-яё]*|операц[а-яё]*)\s*(?:в|за)\s*(день|сутк[а-яё]*|недел[а-яё]*|месяц[а-яё]*)/i;

  const match = text.match(regex);
  if (!match) {
    return null;
  }

  const rawMin = Number.parseInt((match[1] ?? '').replace(/\s+/g, ''), 10);
  const rawMax = match[2] ? Number.parseInt(match[2].replace(/\s+/g, ''), 10) : rawMin;
  if (Number.isNaN(rawMin) || rawMin <= 0) {
    return null;
  }

  const avg = Math.round((rawMin + (Number.isNaN(rawMax) ? rawMin : rawMax)) / 2);
  const unitNoun = match[3] ?? 'операций';
  const period = (match[4] ?? 'неделю').toLowerCase();

  let weeklyEstimate = avg;
  let periodLabel = 'в неделю';
  if (period.startsWith('ден') || period.startsWith('сутк')) {
    weeklyEstimate = avg * 5;
    periodLabel = 'в день';
  } else if (period.startsWith('месяц')) {
    weeklyEstimate = Math.max(1, Math.round(avg / 4));
    periodLabel = 'в месяц';
  }

  const rangeLabel = match[2] ? `${rawMin}–${rawMax}` : `${rawMin}`;
  return {
    weeklyEstimate,
    displayText: `${rangeLabel} ${unitNoun} ${periodLabel} (~${weeklyEstimate} в неделю)`,
  };
}

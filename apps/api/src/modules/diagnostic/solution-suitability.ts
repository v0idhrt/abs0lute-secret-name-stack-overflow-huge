import type {
  AiSuitabilityAssessment,
  DiagnosticClassification,
  DiagnosticFact,
  DiagnosticSymptom,
  EmployeeRange,
  EstimatedBudgetRange,
  RequestType,
  RootCauseHypothesis,
  SolutionApproach,
} from '@app/shared';

export interface SuitabilityEvaluationInput {
  requestType: RequestType;
  rawQuery: string;
  primaryScenarioId: string;
  classification: DiagnosticClassification;
  symptoms: DiagnosticSymptom[];
  facts: DiagnosticFact[];
  hypotheses: RootCauseHypothesis[];
  slotValues: Record<string, string | string[] | number | boolean | null>;
  weeklyVolume: number | null;
  constraints: string[];
}

function getSlotString(
  slotValues: Record<string, string | string[] | number | boolean | null>,
  key: string,
): string | null {
  const val = slotValues[key];
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0) return val.join(', ');
  return null;
}

function getSlotArray(
  slotValues: Record<string, string | string[] | number | boolean | null>,
  key: string,
): string[] {
  const val = slotValues[key];
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.length > 0) return [val];
  return [];
}

function hasAnyKeyword(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((kw) => lower.includes(kw));
}

/**
 * Evaluates a confirmed business problem across all 10 SolutionApproach classes
 * without AI-hype bias: AI is recommended only when unstructured data, semantic
 * interpretation, OCR, speech, or fuzzy classification is genuinely required.
 */
export function assessAiSuitability(input: SuitabilityEvaluationInput): AiSuitabilityAssessment {
  const combinedText = [
    input.rawQuery,
    input.classification.processFamilyL1,
    input.classification.specificProcessL2,
    ...input.symptoms.map((s) => s.description),
    ...input.facts.map((f) => `${f.label}: ${f.value}`),
    ...input.hypotheses
      .filter((h) => h.confidence !== 'rejected')
      .map((h) => `${h.title} ${h.description}`),
  ]
    .join(' ')
    .toLowerCase();

  const inputDataStructure = getSlotString(input.slotValues, 'input_data_structure');
  const docFormatType = getSlotString(input.slotValues, 'document_format_type');
  const integrationGap = getSlotString(input.slotValues, 'system_integration_gap');
  const leadLossStage = getSlotString(input.slotValues, 'lead_loss_stage');
  const supportTicketNature = getSlotString(input.slotValues, 'support_ticket_nature');
  const underlyingPain = getSlotString(input.slotValues, 'underlying_pain_symptom');
  const qaChannelTypes = getSlotString(input.slotValues, 'qa_channel_types');
  const qaChecklistExists = getSlotString(input.slotValues, 'qa_checklist_exists');
  const kbSourceState = getSlotString(input.slotValues, 'kb_source_state');
  const kbDocsUpToDate = getSlotString(input.slotValues, 'kb_docs_up_to_date');
  const opsFailurePoint = getSlotString(input.slotValues, 'ops_failure_point');
  const itSystems = getSlotArray(input.slotValues, 'current_it_systems');

  const hasOnPremConstraint =
    input.constraints.some(
      (c) => c.toLowerCase().includes('152-фз') || c.includes('fz152_onprem'),
    ) || hasAnyKeyword(combinedText, ['152-фз', 'локальный контур', 'on-premise']);

  const userAskedForAi =
    input.requestType === 'knows_solution' &&
    hasAnyKeyword(input.rawQuery, ['ии', 'ai', 'llm', 'нейросет', 'chatgpt', 'бот', 'агент']);

  const isVeryLowVolume = input.weeklyVolume !== null && input.weeklyVolume < 15;
  const isHighVolume = input.weeklyVolume !== null && input.weeklyVolume >= 200;

  // 1. No clear pain or negligible volume -> no implementation needed
  if (underlyingPain === 'no_clear_pain_exploration') {
    return {
      recommendedApproach: 'no_implementation_needed',
      secondaryApproaches: ['process_optimization', 'organizational_change'],
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      rationale:
        'На текущем этапе не зафиксировано измеримое узкое место или финансовая потеря. Внедрение ИИ или нового ПО без подтверждённой операционной боли приведёт к лишним затратам без окупаемости.',
      simplerAlternative:
        'Провести 2-недельный хронометраж ключевых операций и вернуться к автоматизации после фиксации конкретной метрики потерь.',
      estimatedComplexity: 'low',
      suggestedNextStep:
        'Зафиксировать базовые замеры времени и стоимости ошибок по 1–2 приоритетным процессам до выбора ИТ-инструментов.',
    };
  }

  if (isVeryLowVolume && docFormatType !== 'unstructured_scans_pdf') {
    return {
      recommendedApproach: 'no_implementation_needed',
      secondaryApproaches: ['organizational_change', 'existing_software_config'],
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      rationale: `Текущий объём процесса (${input.weeklyVolume} операций/нед.) слишком мал для окупаемости ИИ-внедрения или заказной разработки. Проще и дешевле закрыть задачу регламентом, шаблоном или базовой настройкой текущего ПО.`,
      simplerAlternative:
        'Использовать чек-лист и стандартные шаблоны в текущих инструментах до роста нагрузки выше 30–50 операций в неделю.',
      estimatedComplexity: 'low',
      suggestedNextStep:
        'Стандартизовать регламент обработки вручную и пересмотреть целесообразность автоматизации при росте потока.',
    };
  }

  // 2. Organizational prerequisite blockers (missing scripts / outdated KB docs)
  if (
    (input.primaryScenarioId === 'sales_and_call_quality_control' &&
      (qaChecklistExists === 'no' || qaChecklistExists === 'unknown')) ||
    (input.primaryScenarioId === 'knowledge_and_onboarding_assistant' &&
      (kbDocsUpToDate === 'no' || kbDocsUpToDate === 'unknown'))
  ) {
    return {
      recommendedApproach: 'organizational_change',
      secondaryApproaches: ['process_optimization', 'combined_solution'],
      isAiNeeded: false,
      aiSuitabilityVerdict: 'optional_enhancement',
      rationale:
        'Сейчас отсутствует актуальная методологическая база (утверждённый чек-лист оценки или актуализированные регламенты). Запуск ИИ поверх несогласованных или устаревших документов приведёт к системным ошибкам.',
      simplerAlternative:
        'Сначала утвердить эталонный чек-лист / актуализировать регламенты в единой структуре (Notion/Confluence), и только после этого подключать ИИ-поиск или речевую аналитику.',
      estimatedComplexity: 'low',
      suggestedNextStep:
        'Провести ревизию регламентов/скриптов и зафиксировать 10–15 проверяемых критериев качества.',
    };
  }

  // 3. Explicit structured-data transfer / integration gap (Anti-Hype Guard!)
  const hasExplicitStructuredSignal =
    inputDataStructure === 'structured_fields' ||
    docFormatType === 'structured_xml_excel' ||
    supportTicketNature === 'order_status_and_tracking' ||
    underlyingPain === 'manual_copy_between_systems' ||
    leadLossStage === 'channel_to_crm_transfer';

  const hasStrongUnstructuredSignal =
    inputDataStructure === 'unstructured_free_text' ||
    docFormatType === 'unstructured_scans_pdf' ||
    docFormatType === 'mixed_edo_and_scans' ||
    supportTicketNature === 'unstructured_knowledge_qa' ||
    supportTicketNature === 'mixed_status_and_qa' ||
    underlyingPain === 'unstructured_docs_or_texts' ||
    leadLossStage === 'complex_qualification' ||
    qaChannelTypes === 'phone_calls_audio' ||
    qaChannelTypes === 'mixed_calls_and_chats' ||
    kbSourceState === 'large_unstructured_corpus' ||
    (!hasExplicitStructuredSignal &&
      hasAnyKeyword(combinedText, [
        'скан',
        'ocr',
        'ттн',
        'pdf',
        'неструктур',
        'разнородн',
        'аудио',
        'прослуш',
        'записи звонков',
        'база знаний',
        'свободный текст',
        'свободной форме',
      ]));

  // 3a. Structured data copy between channels/systems -> system_integration (NO AI!)
  if (
    !hasStrongUnstructuredSignal &&
    (hasExplicitStructuredSignal ||
      integrationGap === 'yes' ||
      input.classification.workType === 'data_entry_and_sync')
  ) {
    const antiHypeNote = userAskedForAi
      ? ' Несмотря на исходный запрос на ИИ-бота, для структурированного переноса полей LLM избыточен: он дороже в эксплуатации и создаёт риск ошибок/галлюцинаций там, где детерминированный коннектор работает со 100% точностью.'
      : '';

    const recommended: SolutionApproach =
      leadLossStage === 'manager_assignment_delay' || leadLossStage === 'follow_up_forgotten'
        ? 'existing_software_config'
        : 'system_integration';

    const secondaries: SolutionApproach[] =
      recommended === 'system_integration'
        ? ['existing_software_config', 'algorithmic_automation', 'process_optimization']
        : ['system_integration', 'organizational_change'];

    return {
      recommendedApproach: recommended,
      secondaryApproaches: secondaries,
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      rationale:
        recommended === 'system_integration'
          ? `Входные данные имеют предсказуемую структуру и передаются между уже используемыми системами. Детерминированная интеграция по API / вебхукам устранит ручной перенос и потерю заявок быстрее, дешевле и надёжнее.${antiHypeNote}`
          : `Основная причина потерь — отсутствие настроенных правил распределения, триггеров и контроля SLA в уже используемом ПО. Достаточно корректно настроить воронки, роли и автоуведомления без внедрения ИИ.${antiHypeNote}`,
      simplerAlternative:
        'Проверить встроенные коннекторы вашей CRM/ERP (amoCRM, Битрикс24, 1С) или no-code вебхуки перед написанием собственного сервиса интеграции.',
      estimatedComplexity: 'low',
      suggestedNextStep:
        'Составить карту полей (источник -> целевая система), проверить наличие API-ключей/вебхуков и настроить прямой обмен с уведомлением об ошибках.',
    };
  }

  // 3b. Existing software configuration / CRM / Helpdesk routing without unstructured bottleneck
  if (
    !hasStrongUnstructuredSignal &&
    (leadLossStage === 'manager_assignment_delay' ||
      leadLossStage === 'follow_up_forgotten' ||
      kbSourceState === 'structured_wiki_small' ||
      kbSourceState === 'scattered_chats_no_wiki')
  ) {
    const isWikiSetup =
      kbSourceState === 'structured_wiki_small' || kbSourceState === 'scattered_chats_no_wiki';
    return {
      recommendedApproach: isWikiSetup ? 'off_the_shelf_software' : 'existing_software_config',
      secondaryApproaches: ['process_optimization', 'organizational_change'],
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      rationale: isWikiSetup
        ? 'Для небольшого или разрозненного набора инструкций сначала эффективнее развернуть готовую структурированную базу знаний (Wiki/Notion/Confluence) с полнотекстовым поиском и тегами, без затрат на ИИ-инфраструктуру.'
        : 'Проблема закрывается настройкой встроенных механизмов уже используемой CRM/Helpdesk: автораспределением, SLA-таймерами и контролем задач без привлечения ИИ.',
      simplerAlternative:
        'Назначить владельца процесса и включить встроенные отчёты по просроченным задачам и времени первой реакции.',
      estimatedComplexity: 'low',
      suggestedNextStep: isWikiSetup
        ? 'Собрать топ-30 ключевых регламентов в единую Wiki-структуру с разграничением прав и поиском.'
        : 'Настроить правила автораспределения, обязательные поля и контроль SLA в текущей CRM/Helpdesk.',
    };
  }

  // 4. Genuine unstructured document / scan / ТТН / invoice reconciliation -> combined_solution (AI + deterministic ERP rules)
  if (
    input.primaryScenarioId === 'document_and_invoice_reconciliation' ||
    docFormatType === 'unstructured_scans_pdf' ||
    docFormatType === 'mixed_edo_and_scans' ||
    opsFailurePoint === 'paper_warehouse_docs'
  ) {
    const securityNote = hasOnPremConstraint
      ? ' С учётом требований 152-ФЗ необходимо использовать локально развёрнутые OCR/LLM-модели в закрытом контуре.'
      : '';

    return {
      recommendedApproach: 'combined_solution',
      secondaryApproaches: ['ai_solution', 'system_integration', 'process_optimization'],
      isAiNeeded: true,
      aiSuitabilityVerdict:
        docFormatType === 'unstructured_scans_pdf' ? 'core_requirement' : 'recommended',
      rationale: `Входящие документы поступают в разнородных неструктурированных форматах (сканы, PDF, ТТН, счета/договоры) и требуют сверки с учётной системой. Оптимальна комбинированная архитектура: OCR + ИИ-извлечение реквизитов и сопоставление номенклатуры, а затем детерминированная проверка сумм/НДС и загрузка в 1С/ERP по API.${securityNote}`,
      simplerAlternative:
        'Параллельно перевести ключевых регулярных поставщиков на структурированный ЭДО (Диадок/СБИС) — это снизит долю сканов и стоимость распознавания.',
      estimatedComplexity: hasOnPremConstraint || isHighVolume ? 'high' : 'medium',
      suggestedNextStep:
        'Собрать выборку из 30–50 реальных обезличенных документов разных контрагентов и провести пилотную оценку точности извлечения и сверки с 1С.',
    };
  }

  // 5. Genuine unstructured customer support / free-text triage / complex qualification -> combined_solution or ai_solution
  if (
    input.primaryScenarioId === 'customer_support_overload' ||
    supportTicketNature === 'unstructured_knowledge_qa' ||
    supportTicketNature === 'mixed_status_and_qa' ||
    leadLossStage === 'complex_qualification' ||
    underlyingPain === 'unstructured_docs_or_texts' ||
    underlyingPain === 'slow_customer_replies'
  ) {
    const needsIntegration =
      supportTicketNature === 'mixed_status_and_qa' ||
      integrationGap === 'yes' ||
      itSystems.length > 0;
    const securityNote = hasOnPremConstraint
      ? ' Из-за требований 152-ФЗ потребуется локальный контур или маскирование ПДн перед обращением к модели.'
      : '';

    return {
      recommendedApproach: needsIntegration ? 'combined_solution' : 'ai_solution',
      secondaryApproaches: needsIntegration
        ? ['ai_solution', 'existing_software_config', 'system_integration']
        : ['combined_solution', 'existing_software_config'],
      isAiNeeded: true,
      aiSuitabilityVerdict:
        inputDataStructure === 'unstructured_free_text' ||
        supportTicketNature === 'unstructured_knowledge_qa'
          ? 'core_requirement'
          : 'recommended',
      rationale: `Обращения приходят в свободной текстовой форме с разными формулировками и требуют смысловой классификации, извлечения параметров или поиска ответа по базе знаний. ${needsIntegration ? 'Комбинированное решение (Helpdesk/CRM-интеграция + ИИ-ассистент с проверкой фактов и эскалацией на оператора)' : 'Специализированное ИИ-решение с опорой на верифицированную базу знаний'} позволит стабилизировать SLA без пропорционального роста штата.${securityNote}`,
      simplerAlternative:
        'Начать с режима «копилот для оператора» (ИИ готовит черновик ответа, сотрудник подтверждает в 1 клик) + быстрые макросы для топ-10 частых вопросов.',
      estimatedComplexity: hasOnPremConstraint ? 'high' : 'medium',
      suggestedNextStep:
        'Выгрузить 200 последних обезличенных тикетов/обращений, выделить топ-10 тематик и запустить пилот в режиме подсказок оператору.',
    };
  }

  // 6. Sales & Call QA (audio transcription + semantic evaluation)
  if (input.primaryScenarioId === 'sales_and_call_quality_control') {
    const securityNote = hasOnPremConstraint
      ? ' С учётом 152-ФЗ записи звонков следует обрабатывать в российском или локальном контуре.'
      : '';
    return {
      recommendedApproach: 'combined_solution',
      secondaryApproaches: ['ai_solution', 'off_the_shelf_software'],
      isAiNeeded: true,
      aiSuitabilityVerdict: 'core_requirement',
      rationale: `Сплошной контроль аудиозаписей звонков и свободных переписок по чек-листу невозможен жёсткими правилами и требует распознавания речи (ASR) и семантической оценки LLM с выгрузкой оценок и флагов нарушений в CRM.${securityNote}`,
      simplerAlternative:
        'Рассмотреть готовые тиражные сервисы речевой аналитики с интеграцией под вашу IP-телефонию и CRM до запуска кастомной разработки.',
      estimatedComplexity: 'medium',
      suggestedNextStep:
        'Формализовать 8–12 бинарных критериев чек-листа и протестировать точность оценки на 50 исторических звонках.',
    };
  }

  // 7. Large unstructured knowledge base (RAG)
  if (
    input.primaryScenarioId === 'knowledge_and_onboarding_assistant' &&
    kbSourceState === 'large_unstructured_corpus'
  ) {
    return {
      recommendedApproach: 'ai_solution',
      secondaryApproaches: ['combined_solution', 'off_the_shelf_software'],
      isAiNeeded: true,
      aiSuitabilityVerdict: 'core_requirement',
      rationale:
        'Сотрудники ищут ответы по большому корпусу разнородных регламентов, PDF и техкарт. Семантический RAG-поиск с обязательными ссылками на пункты первоисточника радикально сократит время поиска и нагрузку на наставников.',
      simplerAlternative:
        'Выделить 20 самых востребованных инструкций в единый структурированный справочник и запустить RAG-поиск сначала на них.',
      estimatedComplexity: hasOnPremConstraint ? 'high' : 'medium',
      suggestedNextStep:
        'Инвентаризировать актуальные документы, настроить контроль версий и собрать 30 эталонных вопросов-ответов для проверки точности.',
    };
  }

  // 8. Warehouse & dispatch operations
  if (input.primaryScenarioId === 'warehouse_and_dispatch_ops') {
    if (opsFailurePoint === 'demand_forecasting_gap') {
      return {
        recommendedApproach: isHighVolume ? 'combined_solution' : 'algorithmic_automation',
        secondaryApproaches: ['off_the_shelf_software', 'ai_solution'],
        isAiNeeded: isHighVolume,
        aiSuitabilityVerdict: isHighVolume ? 'recommended' : 'optional_enhancement',
        rationale: isHighVolume
          ? 'При высоком объёме SKU и заказов оптимальна связка расчётных правил пополнения запасов (мин/макс, страховой запас) с ML-прогнозом сезонности и спроса.'
          : 'На текущем масштабе наибольший эффект даст детерминированный расчёт точек заказа, ABC/XYZ-классификация и автоматические оповещения о неснижаемом остатке без сложного ML.',
        simplerAlternative:
          'Внедрить формульный расчёт минимального остатка и автоматическое формирование черновика заказа поставщику в 1С/МойСклад.',
        estimatedComplexity: 'medium',
        suggestedNextStep:
          'Выгрузить историю продаж и остатков за 12 месяцев и проверить качество данных по номенклатуре.',
      };
    }

    if (itSystems.some((s) => s.includes('custom_other') || s.toLowerCase().includes('самопис'))) {
      return {
        recommendedApproach: 'custom_development',
        secondaryApproaches: ['system_integration', 'process_optimization'],
        isAiNeeded: false,
        aiSuitabilityVerdict: 'not_needed',
        rationale:
          'Узкое место находится в специфичном контуре с самописным ПО, где требуется надёжная детерминированная логика диспетчеризации и синхронизации остатков без привлечения ИИ.',
        simplerAlternative:
          'Оценить внедрение готового модуля WMS или шины обмена с 1С до старта заказной разработки.',
        estimatedComplexity: 'high',
        suggestedNextStep:
          'Описать целевую модель статусов заказа/остатков и API-контракты между складом и учётной системой.',
      };
    }

    return {
      recommendedApproach:
        opsFailurePoint === 'manual_dispatch_tables'
          ? 'algorithmic_automation'
          : 'system_integration',
      secondaryApproaches: [
        'off_the_shelf_software',
        'existing_software_config',
        'process_optimization',
      ],
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      rationale:
        'Складские расхождения, пересорт и ручная диспетчеризация в Excel решаются прямой синхронизацией остатков с 1С/WMS и алгоритмическими правилами распределения заказов — ИИ здесь не нужен.',
      simplerAlternative:
        'Использовать стандартный обмен 1С/МойСклад + терминалы сбора данных (ТСД) со штрихкодированием.',
      estimatedComplexity: 'medium',
      suggestedNextStep:
        'Провести аудит точек расхождения остатков и настроить автоматический обмен статусами приёмки и отгрузки.',
    };
  }

  // 9. Growth audit & general process optimization fallback
  if (integrationGap === 'yes') {
    return {
      recommendedApproach: 'system_integration',
      secondaryApproaches: ['process_optimization', 'algorithmic_automation'],
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      rationale:
        'Наибольший быстрый эффект даст устранение ручных переносов между разрозненными системами и Excel за счёт прямой интеграции и регламентации передачи данных.',
      simplerAlternative:
        'Начать с автоматизации одного самого массового обмена данными между ключевыми системами.',
      estimatedComplexity: 'low',
      suggestedNextStep:
        'Зафиксировать схему текущего процесса «как есть» и настроить автоматический обмен на самом загруженном стыке.',
    };
  }

  return {
    recommendedApproach: 'process_optimization',
    secondaryApproaches: ['organizational_change', 'existing_software_config'],
    isAiNeeded: false,
    aiSuitabilityVerdict: 'not_needed',
    rationale:
      'По подтверждённым фактам основная точка роста лежит в оптимизации самого бизнес-процесса, регламентов и прозрачных SLA, а не во внедрении ИИ.',
    simplerAlternative:
      'Упростить маршрут согласований и закрепить измеримые метрики времени цикла в текущих инструментах.',
    estimatedComplexity: 'low',
    suggestedNextStep:
      'Описать целевой процесс без лишних ручных шагов и проверить, какие этапы закрываются настройкой текущего ПО.',
  };
}

// Indicative project costs in RUB before scale, complexity and deployment adjustments.
const BASE_BUDGETS: Record<SolutionApproach, [number, number]> = {
  organizational_change: [30000, 100000],
  process_optimization: [60000, 180000],
  existing_software_config: [80000, 250000],
  off_the_shelf_software: [120000, 400000],
  algorithmic_automation: [160000, 500000],
  system_integration: [220000, 650000],
  ai_solution: [450000, 1400000],
  custom_development: [500000, 1800000],
  combined_solution: [650000, 2100000],
  no_implementation_needed: [0, 0],
};
const SCALE_FACTORS: Record<EmployeeRange, number> = {
  '1': 0.7,
  '2-10': 0.85,
  '11-50': 1,
  '51-200': 1.2,
  '51-250': 1.25,
  '251+': 1.45,
  '201-500': 1.45,
  '501-1000': 1.7,
  '1000+': 2,
};

export function estimateMarketBudgetRange(input: {
  approach: SolutionApproach;
  complexity: AiSuitabilityAssessment['estimatedComplexity'];
  employeeRange: EmployeeRange | null;
  systemsCount: number;
  hasOnPremConstraint: boolean;
}): EstimatedBudgetRange {
  const [min, max] = BASE_BUDGETS[input.approach];
  const complexity = { low: 0.75, medium: 1, high: 1.6 }[input.complexity];
  const scale = input.employeeRange ? SCALE_FACTORS[input.employeeRange] : 1;
  const factor =
    complexity * scale * (1 + 0.1 * input.systemsCount) * (input.hasOnPremConstraint ? 1.3 : 1);
  const minRub = Math.round((min * factor) / 1000) * 1000;
  const maxRub = Math.round((max * factor) / 1000) * 1000;
  const level = { low: 'низкая', medium: 'средняя', high: 'высокая' }[input.complexity];
  return {
    minRub,
    maxRub,
    formattedLabel: maxRub
      ? `${minRub.toLocaleString('ru-RU')}–${maxRub.toLocaleString('ru-RU')} ₽`
      : '0 ₽',
    breakdownHint: maxRub
      ? `Предварительная оценка. Сложность — ${level}, штат — ${input.employeeRange ?? 'не указан'}, систем — ${input.systemsCount}${input.hasOnPremConstraint ? ', локальное развёртывание' : ''}.`
      : 'Внедрение ПО пока не требуется.',
  };
}

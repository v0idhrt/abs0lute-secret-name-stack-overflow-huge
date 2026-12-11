import type {
  DiagnosticFunctionL0,
  DiagnosticQuestion,
  DiagnosticWorkType,
  RequestType,
} from '@app/shared';
import type { CommonModuleId } from './common-modules';

export interface ScenarioQuestionTemplate extends Omit<DiagnosticQuestion, 'scenarioId'> {
  priority: number;
  requiredForSufficiency: boolean;
}

export interface CandidateRootCauseTemplate {
  id: string;
  title: string;
  description: string;
  signalKeywords: string[];
  supportingSlots: Record<string, string[]>;
  contradictingSlots?: Record<string, string[]>;
  missingVerification: string;
}

export interface DiagnosticScenarioDefinition {
  id: string;
  title: string;
  activationRules: {
    requestTypes: RequestType[];
    keywords: string[];
    boostKeywords?: string[];
    baseWeight: number;
  };
  defaultClassification: {
    businessFunctionL0: DiagnosticFunctionL0;
    processFamilyL1: string;
    specificProcessL2: string;
    workType: DiagnosticWorkType;
    businessObject: string;
    assumedGoal: string;
  };
  candidateRootCauses: CandidateRootCauseTemplate[];
  requiredSlots: string[];
  attachedModules: CommonModuleId[];
  questions: ScenarioQuestionTemplate[];
  sufficiencyCriteria: {
    minRequiredSlotsCovered: number;
    maxTurns: number;
  };
}

export const DIAGNOSTIC_SCENARIOS: ReadonlyArray<DiagnosticScenarioDefinition> = [
  {
    id: 'lead_intake_and_crm_sync',
    title: 'Потеря и медленная обработка входящих заявок и лидов',
    activationRules: {
      requestTypes: ['knows_problem', 'knows_solution', 'seeks_growth'],
      keywords: [
        'лид',
        'заявк',
        'crm',
        'amocrm',
        'битрикс',
        'телеграм',
        'telegram',
        'whatsapp',
        'перенос',
        'воронк',
        'конверси',
        'клиент ждёт',
        'клиент ждет',
      ],
      boostKeywords: ['заявк', 'лид', 'crm', 'amocrm', 'битрикс', 'перенос'],
      baseWeight: 0.25,
    },
    defaultClassification: {
      businessFunctionL0: 'sales_and_marketing',
      processFamilyL1: 'Обработка входящих лидов и заявок',
      specificProcessL2: 'Приём, фиксация и распределение заявок из каналов в CRM',
      workType: 'data_entry_and_sync',
      businessObject: 'Входящая заявка / лид',
      assumedGoal:
        'Исключить потери заявок, убрать ручной перенос и сократить время первого ответа',
    },
    candidateRootCauses: [
      {
        id: 'rc_lead_manual_transfer',
        title: 'Разрыв интеграции между каналами обращений и CRM (ручной перенос)',
        description:
          'Заявки из мессенджеров, почты или форм сайта не попадают в CRM автоматически — менеджеры переносят поля вручную и часть лидов теряется.',
        signalKeywords: ['вручную', 'копир', 'перенос', 'телеграм', 'telegram', 'почт', 'crm'],
        supportingSlots: {
          system_integration_gap: ['yes'],
          input_data_structure: ['structured_fields', 'mixed_semi_structured'],
          lead_loss_stage: ['channel_to_crm_transfer'],
        },
        missingVerification: 'Подтвердить, переносятся ли заявки из каналов в CRM вручную',
      },
      {
        id: 'rc_lead_crm_routing_not_configured',
        title: 'Не настроены правила распределения, SLA и авто-триггеры в существующей CRM',
        description:
          'Заявки попадают в общий пул без автоматического назначения ответственного и контроля времени первой реакции.',
        signalKeywords: ['распредел', 'очеред', 'никто не бер', 'sla', 'менеджер'],
        supportingSlots: {
          lead_loss_stage: ['manager_assignment_delay', 'follow_up_forgotten'],
        },
        missingVerification: 'Уточнить, настроены ли в CRM автораспределение и контроль SLA',
      },
      {
        id: 'rc_lead_unstructured_qualification',
        title: 'Сложная первичная квалификация неструктурированных запросов клиентов',
        description:
          'Входящие обращения приходят в свободной форме с длинным описанием ТЗ или подбором номенклатуры, из-за чего менеджер долго разбирает суть.',
        signalKeywords: ['свободн', 'неструктур', 'тз', 'подбор', 'расчет', 'расчёт', 'сложн'],
        supportingSlots: {
          input_data_structure: ['unstructured_free_text'],
          lead_loss_stage: ['complex_qualification'],
        },
        missingVerification: 'Проверить, требуют ли входящие заявки семантического разбора текста',
      },
    ],
    requiredSlots: [
      'lead_loss_stage',
      'input_data_structure',
      'system_integration_gap',
      'process_volume',
      'current_it_systems',
    ],
    attachedModules: [
      'module_it_landscape',
      'module_scale_and_volume',
      'module_constraints_and_kpi',
    ],
    questions: [
      {
        id: 'q_lead_loss_stage',
        slotKey: 'lead_loss_stage',
        phase: 'knockout',
        moduleId: null,
        title:
          'На каком именно шаге обработки входящих заявок сейчас происходят главные потери или задержки?',
        rationale:
          'Отделяет технический разрыв между каналами и CRM от организационной проблемы с распределением или сложной квалификацией.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'channel_to_crm_transfer',
            label: 'При переносе заявки из мессенджеров / почты / сайта в CRM',
            description: 'Менеджеры копируют контакты и суть обращения руками',
          },
          {
            id: 'manager_assignment_delay',
            label: 'При распределении лида между менеджерами и контроле времени ответа',
            description: 'Заявки висят неразобранными, нет жёсткого SLA',
          },
          {
            id: 'complex_qualification',
            label: 'При разборе сложного свободного описания, подборе позиций и расчёте КП',
            description: 'Нужно вчитываться в неструктурированный текст или файлы клиента',
          },
          {
            id: 'follow_up_forgotten',
            label: 'На этапе дожима и повторных касаний после первого ответа',
            description: 'Сделки зависают в воронке без контроля задач',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 95,
        requiredForSufficiency: true,
      },
      {
        id: 'q_lead_input_structure',
        slotKey: 'input_data_structure',
        phase: 'knockout',
        moduleId: null,
        title: 'В каком виде приходят данные во входящих заявках?',
        rationale:
          'Критично для честной оценки необходимости ИИ: структурированные поля надёжнее переносить по API/вебхукам без LLM.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'structured_fields',
            label: 'Структурированные поля (имя, телефон, тема, заказ, ID из формы/бота)',
            description: 'Предсказуемый набор полей или шаблонное сообщение',
          },
          {
            id: 'mixed_semi_structured',
            label: 'Смешанный вид: контакты стандартные, но запрос клиента в свободной форме',
            description: 'Часть полей фиксирована, часть — короткий текст',
          },
          {
            id: 'unstructured_free_text',
            label: 'Полностью неструктурированные длинные тексты, переписки, голосовые или PDF/ТЗ',
            description: 'Требуется смысловое понимание и извлечение параметров',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 90,
        requiredForSufficiency: true,
      },
    ],
    sufficiencyCriteria: {
      minRequiredSlotsCovered: 4,
      maxTurns: 5,
    },
  },
  {
    id: 'customer_support_overload',
    title: 'Перегрузка первой линии поддержки и просадка SLA',
    activationRules: {
      requestTypes: ['knows_problem', 'knows_solution', 'seeks_growth'],
      keywords: [
        'поддержк',
        'саппорт',
        'тикет',
        'sla',
        'первая линия',
        'оператор',
        'чат с клиент',
        'типов',
        'helpdesk',
        'жалоб',
        'статус заказ',
      ],
      boostKeywords: ['поддержк', 'тикет', 'sla', 'первая линия', 'helpdesk'],
      baseWeight: 0.25,
    },
    defaultClassification: {
      businessFunctionL0: 'customer_support',
      processFamilyL1: 'Первая линия клиентской поддержки',
      specificProcessL2: 'Приём, классификация и ответы на обращения клиентов в чатах и тикетах',
      workType: 'classification_and_routing',
      businessObject: 'Тикет / обращение клиента',
      assumedGoal:
        'Снять нагрузку с первой линии и стабилизировать время ответа (SLA) без роста штата',
    },
    candidateRootCauses: [
      {
        id: 'rc_support_repetitive_unstructured_faq',
        title: 'Высокая доля повторяющихся обращений в свободной форме по базе знаний и правилам',
        description:
          'Операторы тратят основное время на однотипные вопросы, заданные клиентами разными словами, и вручную ищут ответы в инструкциях.',
        signalKeywords: ['типов', 'однотип', 'вопрос', 'база знаний', 'свободн', 'инструкц'],
        supportingSlots: {
          support_ticket_nature: ['unstructured_knowledge_qa', 'mixed_status_and_qa'],
          input_data_structure: ['unstructured_free_text', 'mixed_semi_structured'],
        },
        missingVerification: 'Оценить долю типовых вопросов, требующих поиска по базе знаний',
      },
      {
        id: 'rc_support_status_lookup_gap',
        title: 'Нет автоматической подтяжки статусов заказов/доставки из учётной системы',
        description:
          'Операторы вручную проверяют статус в 1С/CRM/складе по номеру заказа вместо автоматического ответа по API.',
        signalKeywords: ['статус', 'где заказ', 'доставк', '1с', 'вручную провер'],
        supportingSlots: {
          support_ticket_nature: ['order_status_and_tracking'],
          system_integration_gap: ['yes'],
        },
        missingVerification: 'Проверить, связана ли нагрузка с ручной проверкой статусов в ERP/CRM',
      },
      {
        id: 'rc_support_triage_routing_chaos',
        title: 'Отсутствие единой очереди тикетов, шаблонов и правил эскалации',
        description:
          'Обращения разбросаны по разным мессенджерам и почте без Helpdesk-маршрутизации и приоритетов SLA.',
        signalKeywords: ['разброс', 'helpdesk', 'эскалац', 'очеред', 'нет систем'],
        supportingSlots: {
          support_ticket_nature: ['complex_escalations'],
          input_data_structure: ['structured_fields'],
        },
        missingVerification: 'Проверить наличие единого Helpdesk и правил маршрутизации',
      },
    ],
    requiredSlots: [
      'support_ticket_nature',
      'input_data_structure',
      'process_volume',
      'current_it_systems',
    ],
    attachedModules: [
      'module_scale_and_volume',
      'module_it_landscape',
      'module_constraints_and_kpi',
    ],
    questions: [
      {
        id: 'q_support_ticket_nature',
        slotKey: 'support_ticket_nature',
        phase: 'knockout',
        moduleId: null,
        title: 'Какие обращения создают основную нагрузку на первую линию поддержки?',
        rationale:
          'Запросы статусов по номеру заказа решаются простой API-интеграцией, а сложные вопросы в свободной форме — ИИ-ассистентом с базой знаний.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'order_status_and_tracking',
            label: 'Простые запросы статусов заказов, оплат и доставки по номеру/ID',
            description: 'Ответ есть в ERP/CRM, но оператор проверяет его вручную',
          },
          {
            id: 'unstructured_knowledge_qa',
            label:
              'Вопросы клиентов в свободной форме по правилам, тарифам, возвратам и инструкциям',
            description: 'Клиенты формулируют по-разному, нужно искать ответ в базе знаний',
          },
          {
            id: 'mixed_status_and_qa',
            label: 'Комбинация: сложные текстовые обращения + проверка данных в учётных системах',
            description: 'Требуется понять суть текста и сверить статус/историю в CRM/ERP',
          },
          {
            id: 'complex_escalations',
            label: 'Нестандартные инциденты и жалобы, требующие передачи на 2-ю линию',
            description: 'Главная проблема — долгое определение ответственного и эскалация',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 95,
        requiredForSufficiency: true,
      },
      {
        id: 'q_support_input_structure',
        slotKey: 'input_data_structure',
        phase: 'knockout',
        moduleId: null,
        title: 'Насколько стандартизованы тексты обращений клиентов?',
        rationale:
          'Позволяет определить, достаточно ли шаблонов/правил или требуется семантический анализ текста.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'structured_fields',
            label: 'Преимущественно структурированные формы / кнопки / номера заказов',
          },
          {
            id: 'mixed_semi_structured',
            label: 'Часть по шаблону, часть в свободной переписке в чатах',
          },
          {
            id: 'unstructured_free_text',
            label: 'Свободный текст, длинные письма, скриншоты и вложения в разном формате',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 88,
        requiredForSufficiency: true,
      },
    ],
    sufficiencyCriteria: {
      minRequiredSlotsCovered: 4,
      maxTurns: 5,
    },
  },
  {
    id: 'document_and_invoice_reconciliation',
    title: 'Ручная обработка и сверка первичных документов, ТТН, счетов, договоров и ТЗ с 1С/ERP',
    activationRules: {
      requestTypes: ['knows_problem', 'knows_solution', 'seeks_growth'],
      keywords: [
        'накладн',
        'ттн',
        'упд',
        'счёт',
        'счет',
        'акт',
        'договор',
        'сверк',
        'первичк',
        'скан',
        'pdf',
        'ocr',
        '1с',
        'эдо',
        'диадок',
        'тз',
        'спецификац',
      ],
      boostKeywords: ['ттн', 'накладн', 'сверк', 'скан', 'первичк', 'упд', 'счет', 'счёт'],
      baseWeight: 0.25,
    },
    defaultClassification: {
      businessFunctionL0: 'finance_and_documents',
      processFamilyL1: 'Сверка и обработка первичных документов',
      specificProcessL2: 'Извлечение реквизитов и сверка накладных/ТТН/счетов/договоров с 1С / ERP',
      workType: 'document_processing_and_verification',
      businessObject: 'Транспортная накладная / счёт / акт / договор',
      assumedGoal:
        'Ускорить проверку и проведение документов в учётной системе и снизить риск ошибок',
    },
    candidateRootCauses: [
      {
        id: 'rc_doc_unstructured_scans',
        title:
          'Входящие документы приходят в виде разнородных сканов, PDF и фото без единого шаблона',
        description:
          'Контрагенты присылают ТТН, счета, спецификации и акты в нестандартизированных PDF/сканах, из-за чего бухгалтеры и операторы вручную перебивают позиции в 1С.',
        signalKeywords: ['скан', 'pdf', 'фото', 'разнород', 'нестандарт', 'бумаж', 'ручн'],
        supportingSlots: {
          document_format_type: ['unstructured_scans_pdf', 'mixed_edo_and_scans'],
          input_data_structure: ['unstructured_free_text', 'unstructured_scans'],
        },
        missingVerification: 'Уточнить формат входящих документов (XML/ЭДО против сканов/PDF)',
      },
      {
        id: 'rc_doc_edo_adoption_gap',
        title: 'Неполный перевод контрагентов на структурированный ЭДО (Диадок / СБИС)',
        description:
          'Значимая часть контрагентов всё ещё обменивается файлами по почте/мессенджерам вместо структурированного XML в ЭДО.',
        signalKeywords: ['эдо', 'диадок', 'сбис', 'почт', 'xml', 'контрагент'],
        supportingSlots: {
          document_format_type: ['structured_xml_excel', 'mixed_edo_and_scans'],
          system_integration_gap: ['yes'],
        },
        missingVerification: 'Оценить долю документов, которые можно перевести на ЭДО',
      },
      {
        id: 'rc_doc_manual_1c_matching',
        title: 'Ручная сверка номенклатуры, сумм и расхождений между документом и учётной системой',
        description:
          'Наименования позиций у поставщиков не совпадают с номенклатурой в 1С/ERP, поэтому требуется семантическое сопоставление и проверка расхождений.',
        signalKeywords: ['сверк', 'расхожд', 'номенклатур', '1с', 'erp', 'сопостав'],
        supportingSlots: {
          system_integration_gap: ['yes'],
          document_format_type: ['unstructured_scans_pdf', 'mixed_edo_and_scans'],
        },
        missingVerification: 'Проверить наличие расхождений в номенклатуре при сверке с 1С',
      },
    ],
    requiredSlots: [
      'document_format_type',
      'system_integration_gap',
      'process_volume',
      'current_it_systems',
      'document_bottleneck_detail',
      'supporting_spec_upload',
    ],
    attachedModules: [
      'module_scale_and_volume',
      'module_it_landscape',
      'module_constraints_and_kpi',
    ],
    questions: [
      {
        id: 'q_doc_format_type',
        slotKey: 'document_format_type',
        phase: 'knockout',
        moduleId: null,
        title: 'В каком формате чаще всего поступают документы для сверки и обработки?',
        rationale:
          'Для структурированных XML/Excel достаточно алгоритмической интеграции, тогда как разнородные сканы, PDF и договоры требуют OCR/ИИ + правил проверки.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'unstructured_scans_pdf',
            label: 'Сканы, фото, PDF и договоры в разной вёрстке (нет единого шаблона)',
            description: 'ТТН, счета, акты, спецификации от разных контрагентов',
          },
          {
            id: 'mixed_edo_and_scans',
            label: 'Смешанный поток: часть в ЭДО/Excel, но заметная доля в PDF и сканах',
            description: 'Нужна единая сверка разнородных источников с 1С/ERP',
          },
          {
            id: 'structured_xml_excel',
            label: 'Структурированные файлы (XML ЭДО, стандартные Excel/CSV таблицы)',
            description: 'Поля предсказуемы и имеют фиксированную структуру',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 96,
        requiredForSufficiency: true,
      },
      {
        id: 'q_doc_pain_details',
        slotKey: 'document_bottleneck_detail',
        phase: 'enrichment',
        moduleId: null,
        title:
          'Что именно занимает больше всего времени и приводит к ошибкам при проверке этих документов?',
        rationale:
          'Помогает отделить чисто технический ввод реквизитов от сложной смысловой проверки условий, номенклатуры или расхождений.',
        answerFormat: 'free_text',
        options: [],
        numberConfig: null,
        allowSkip: true,
        priority: 65,
        requiredForSufficiency: true,
      },
    ],
    sufficiencyCriteria: {
      minRequiredSlotsCovered: 6,
      maxTurns: 6,
    },
  },
  {
    id: 'sales_and_call_quality_control',
    title: 'Контроль качества звонков/чатов менеджеров и соблюдения регламентов продаж',
    activationRules: {
      requestTypes: ['knows_problem', 'knows_solution', 'seeks_growth'],
      keywords: [
        'звонк',
        'скрипт',
        'прослуш',
        'контроль качества',
        'отдел продаж',
        'роп',
        'менеджер',
        'аудио',
        'телефони',
        'запис',
      ],
      boostKeywords: ['звонк', 'скрипт', 'прослуш', 'контроль качества', 'роп'],
      baseWeight: 0.25,
    },
    defaultClassification: {
      businessFunctionL0: 'sales_and_marketing',
      processFamilyL1: 'Контроль качества продаж и коммуникаций',
      specificProcessL2: 'Аудит звонков и переписок менеджеров по чек-листу и скриптам',
      workType: 'quality_and_sla_monitoring',
      businessObject: 'Звонок / чат менеджера',
      assumedGoal:
        'Обеспечить сплошной контроль качества коммуникаций и рост конверсии без ручной прослушки',
    },
    candidateRootCauses: [
      {
        id: 'rc_qa_manual_sampling_blindspot',
        title: 'РОП физически успевает прослушать менее 5% звонков — 95% нарушений не видны',
        description:
          'Из-за большого объёма аудиозаписей и чатов контроль качества выборочный, сливы сделок обнаруживаются постфактум.',
        signalKeywords: ['прослуш', 'выбороч', 'роп', 'не успева', 'звонк', 'аудио'],
        supportingSlots: {
          qa_channel_types: ['phone_calls_audio', 'mixed_calls_and_chats'],
          qa_checklist_exists: ['yes'],
        },
        missingVerification: 'Подтвердить наличие записей звонков/чатов и чек-листа оценки',
      },
      {
        id: 'rc_qa_no_criteria_or_script',
        title: 'Нет формализованного скрипта и критериев качества разговора',
        description:
          'Даже при автоматической расшифровке система не сможет оценивать менеджеров без согласованного чек-листа и стандартов продаж.',
        signalKeywords: ['нет скрипт', 'нет регламент', 'хаос', 'критери'],
        supportingSlots: {
          qa_checklist_exists: ['no', 'unknown'],
        },
        missingVerification: 'Проверить, утверждён ли чек-лист оценки качества звонков',
      },
    ],
    requiredSlots: [
      'qa_channel_types',
      'qa_checklist_exists',
      'process_volume',
      'current_it_systems',
    ],
    attachedModules: [
      'module_scale_and_volume',
      'module_it_landscape',
      'module_constraints_and_kpi',
    ],
    questions: [
      {
        id: 'q_qa_channels',
        slotKey: 'qa_channel_types',
        phase: 'knockout',
        moduleId: null,
        title: 'Какие каналы коммуникаций менеджеров нужно контролировать?',
        rationale:
          'Анализ аудиозаписей звонков и свободных переписок относится к неструктурированным данным (требует ASR + LLM-анализ).',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'phone_calls_audio',
            label: 'Записи телефонных звонков (IP-телефония)',
          },
          {
            id: 'mixed_calls_and_chats',
            label: 'Звонки + переписки в мессенджерах / CRM-чатах',
          },
          {
            id: 'chats_only',
            label: 'Только текстовые чаты и письма',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 95,
        requiredForSufficiency: true,
      },
      {
        id: 'q_qa_checklist',
        slotKey: 'qa_checklist_exists',
        phase: 'knockout',
        moduleId: null,
        title:
          'Есть ли у вас уже утверждённый скрипт продаж и чек-лист критериев оценки менеджеров?',
        rationale:
          'Без формализованных критериев сначала нужна организационная работа над стандартом, а не запуск ИИ-оценки.',
        answerFormat: 'yes_no_unknown',
        options: [],
        numberConfig: null,
        allowSkip: false,
        priority: 88,
        requiredForSufficiency: true,
      },
    ],
    sufficiencyCriteria: {
      minRequiredSlotsCovered: 4,
      maxTurns: 5,
    },
  },
  {
    id: 'warehouse_and_dispatch_ops',
    title: 'Операционные сбои, ручная диспетчеризация, складские остатки и комплектация',
    activationRules: {
      requestTypes: ['knows_problem', 'knows_solution', 'seeks_growth'],
      keywords: [
        'склад',
        'инвентаризац',
        'остатк',
        'рейс',
        'диспетчер',
        'отгрузк',
        'комплектац',
        'пересорт',
        'wms',
        'логистик',
        'закупк',
        'дефицит',
      ],
      boostKeywords: [
        'склад',
        'инвентаризац',
        'остатк',
        'диспетчер',
        'комплектац',
        'рейс',
        'пересорт',
      ],
      baseWeight: 0.25,
    },
    defaultClassification: {
      businessFunctionL0: 'operations_and_logistics',
      processFamilyL1: 'Складская логистика и диспетчеризация',
      specificProcessL2: 'Контроль остатков, комплектация заказов и распределение рейсов',
      workType: 'process_orchestration',
      businessObject: 'Заказ / рейс / складская позиция',
      assumedGoal: 'Снизить ошибки комплектации и простои, синхронизировать остатки и отгрузки',
    },
    candidateRootCauses: [
      {
        id: 'rc_ops_inventory_sync_delay',
        title: 'Рассинхронизация остатков и статусов между складом, 1С и продажами',
        description:
          'Данные по наличию и отгрузкам обновляются вручную в таблицах с задержкой, что ведёт к пересорту и срыву сроков.',
        signalKeywords: ['остатк', 'рассинхр', 'таблиц', 'excel', 'пересорт', '1с'],
        supportingSlots: {
          system_integration_gap: ['yes'],
          ops_failure_point: ['inventory_desync', 'manual_dispatch_tables'],
        },
        missingVerification: 'Проверить задержку обновления остатков между складом и ERP',
      },
      {
        id: 'rc_ops_rules_and_planning',
        title: 'Ручное планирование маршрутов / закупок без алгоритмических порогов и правил',
        description:
          'Диспетчер или закупщик вручную сводит заявки и остатки в Excel вместо автоматического расчёта по правилам и прогнозу.',
        signalKeywords: ['маршрут', 'рейс', 'планир', 'закупк', 'дефицит', 'диспетчер'],
        supportingSlots: {
          ops_failure_point: ['demand_forecasting_gap', 'manual_dispatch_tables'],
        },
        missingVerification:
          'Уточнить, нужны ли жёсткие алгоритмы порогов или прогнозирование спроса',
      },
    ],
    requiredSlots: [
      'ops_failure_point',
      'system_integration_gap',
      'process_volume',
      'current_it_systems',
    ],
    attachedModules: [
      'module_it_landscape',
      'module_scale_and_volume',
      'module_constraints_and_kpi',
    ],
    questions: [
      {
        id: 'q_ops_failure_point',
        slotKey: 'ops_failure_point',
        phase: 'knockout',
        moduleId: null,
        title: 'Где в складских или диспетчерских операциях сейчас наибольшие потери?',
        rationale:
          'Рассинхронизация остатков лечится интеграцией и WMS/1С, а нестабильный спрос — алгоритмическим планированием или ML-прогнозом.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'inventory_desync',
            label: 'Неактуальные остатки, пересорт и расхождения между складом и 1С/продажами',
          },
          {
            id: 'manual_dispatch_tables',
            label: 'Ручная диспетчеризация рейсов и отгрузок в Excel и мессенджерах',
          },
          {
            id: 'demand_forecasting_gap',
            label: 'Ошибки планирования закупок: то дефицит ходовых позиций, то затоваривание',
          },
          {
            id: 'paper_warehouse_docs',
            label: 'Бумажный документооборот и ручной ввод накладных при приёмке/отгрузке',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 95,
        requiredForSufficiency: true,
      },
    ],
    sufficiencyCriteria: {
      minRequiredSlotsCovered: 4,
      maxTurns: 5,
    },
  },
  {
    id: 'knowledge_and_onboarding_assistant',
    title: 'Долгий поиск сотрудников по регламентам, прайсам, техкартам и онбординг',
    activationRules: {
      requestTypes: ['knows_problem', 'knows_solution', 'seeks_growth'],
      keywords: [
        'база знаний',
        'регламент',
        'инструкц',
        'онбординг',
        'новичок',
        'техкарт',
        'прайс',
        'документац',
        'обучени',
        'поиск по документ',
      ],
      boostKeywords: ['база знаний', 'регламент', 'онбординг', 'техкарт', 'инструкц'],
      baseWeight: 0.25,
    },
    defaultClassification: {
      businessFunctionL0: 'hr_and_knowledge',
      processFamilyL1: 'Внутренняя база знаний и онбординг сотрудников',
      specificProcessL2: 'Поиск ответов по корпоративным регламентам, инструкциям и прайсам',
      workType: 'search_and_consultation',
      businessObject: 'Регламент / инструкция / техкарта / прайс',
      assumedGoal: 'Сократить время поиска ответов сотрудниками и ускорить адаптацию новичков',
    },
    candidateRootCauses: [
      {
        id: 'rc_kb_fragmented_unstructured_docs',
        title:
          'Большой массив неструктурированных документов в PDF/Word/чатах без семантического поиска',
        description:
          'Сотрудники не могут быстро найти нужный пункт в сотнях страниц регламентов и отвлекают старших специалистов.',
        signalKeywords: ['pdf', 'word', 'сотн', 'не могут найти', 'отвлека', 'регламент'],
        supportingSlots: {
          kb_source_state: ['large_unstructured_corpus'],
          kb_docs_up_to_date: ['yes'],
        },
        missingVerification: 'Оценить объём и актуальность базы регламентов',
      },
      {
        id: 'rc_kb_outdated_or_missing_docs',
        title: 'Знания не зафиксированы в актуальных документах (живут «в головах» сотрудников)',
        description:
          'Внедрение RAG/ИИ-поиска по устаревшим или противоречивым файлам даст неверные ответы — сначала нужно навести порядок в базе знаний.',
        signalKeywords: ['устарел', 'нет документ', 'в головах', 'не обновл'],
        supportingSlots: {
          kb_docs_up_to_date: ['no', 'unknown'],
        },
        missingVerification: 'Проверить, актуализированы ли исходные регламенты',
      },
    ],
    requiredSlots: [
      'kb_source_state',
      'kb_docs_up_to_date',
      'scale_employee_range',
      'process_volume',
    ],
    attachedModules: ['module_scale_and_volume', 'module_constraints_and_kpi'],
    questions: [
      {
        id: 'q_kb_source_state',
        slotKey: 'kb_source_state',
        phase: 'knockout',
        moduleId: null,
        title: 'Где и в каком виде сейчас хранятся внутренние регламенты, инструкции и прайсы?',
        rationale:
          'Определяет, достаточно ли навести структуру в Notion/Confluence или нужен семантический RAG-поиск по большому корпусу PDF/DOCX.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'large_unstructured_corpus',
            label:
              'Десятки/сотни PDF, DOCX, техкарт и приказов в разных папках — сложно искать по смыслу',
          },
          {
            id: 'scattered_chats_no_wiki',
            label: 'Разрозненные сообщения в чатах и устаревшие файлы, нет единой вики',
          },
          {
            id: 'structured_wiki_small',
            label: 'Небольшой набор страниц в Notion / Confluence / Google Docs (до 30 документов)',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 95,
        requiredForSufficiency: true,
      },
      {
        id: 'q_kb_up_to_date',
        slotKey: 'kb_docs_up_to_date',
        phase: 'knockout',
        moduleId: null,
        title:
          'Поддерживаются ли эти регламенты и инструкции в актуальном состоянии (без противоречащих версий)?',
        rationale:
          'ИИ-ассистент на устаревших документах будет уверенно выдавать неверные инструкции — сначала требуется организационная ревизия.',
        answerFormat: 'yes_no_unknown',
        options: [],
        numberConfig: null,
        allowSkip: false,
        priority: 88,
        requiredForSufficiency: true,
      },
    ],
    sufficiencyCriteria: {
      minRequiredSlotsCovered: 4,
      maxTurns: 5,
    },
  },
  {
    id: 'solution_reality_check',
    title: 'Проверка целесообразности желаемого решения (анти-хайп деконструкция)',
    activationRules: {
      requestTypes: ['knows_solution'],
      keywords: [
        'хотим внедр',
        'хочу внедр',
        'нужен ии',
        'ии-бот',
        'ai-бот',
        'чат-бот',
        'chatgpt',
        'llm',
        'нейросет',
        'ии-агент',
        'внедрить бот',
        'внедрить ии',
      ],
      boostKeywords: ['хотим внедр', 'хочу внедр', 'ии-бот', 'чат-бот', 'нейросет', 'llm'],
      baseWeight: 0.45,
    },
    defaultClassification: {
      businessFunctionL0: 'cross_functional',
      processFamilyL1: 'Деконструкция идеи внедрения и проверка реальной боли',
      specificProcessL2: 'Оценка бизнес-задачи за запросом на внедрение ИИ/инструмента',
      workType: 'data_entry_and_sync',
      businessObject: 'Целевой процесс внедрения',
      assumedGoal:
        'Проверить, решит ли желаемый инструмент реальную проблему или есть более простой и надёжный путь',
    },
    candidateRootCauses: [
      {
        id: 'rc_sol_structured_integration_mistaken_for_ai',
        title:
          'Запрос на «ИИ-бота» закрывает задачу структурированного переноса/синхронизации данных',
        description:
          'Фактическая боль вызвана отсутствием прямой интеграции между системами (API/вебхуки) или недонастройкой текущего ПО — LLM здесь добавит лишнюю стоимость и риск галлюцинаций.',
        signalKeywords: [
          'перенос',
          'копир',
          'crm',
          'телеграм',
          'telegram',
          'таблиц',
          'форм',
          'api',
          'статус',
        ],
        supportingSlots: {
          input_data_structure: ['structured_fields'],
          system_integration_gap: ['yes'],
        },
        missingVerification:
          'Проверить структуру входных данных: фиксированные поля или свободный текст',
      },
      {
        id: 'rc_sol_genuine_unstructured_need',
        title:
          'Задача действительно требует обработки неструктурированного текста, сканов или голоса',
        description:
          'Входные данные не поддаются жёстким правилам, поэтому точечный ИИ-модуль в связке с базовой интеграцией оправдан.',
        signalKeywords: [
          'скан',
          'pdf',
          'голос',
          'звонк',
          'свободн',
          'база знаний',
          'договор',
          'ттн',
        ],
        supportingSlots: {
          input_data_structure: ['unstructured_free_text', 'unstructured_scans'],
        },
        missingVerification: 'Подтвердить объём неструктурированных данных и требования к точности',
      },
      {
        id: 'rc_sol_low_volume_or_process_gap',
        title:
          'Процесс не регламентирован или имеет слишком малый объём для окупаемости ИТ-внедрения',
        description:
          'Автоматизация хаотичного процесса или редких операций закрепит ошибки без возврата инвестиций.',
        signalKeywords: ['редко', 'нет регламент', 'хаос', 'иногда'],
        supportingSlots: {
          underlying_pain_symptom: ['no_clear_pain_exploration'],
        },
        missingVerification: 'Убедиться в достаточном объёме процесса и измеримой бизнес-боли',
      },
    ],
    requiredSlots: [
      'underlying_pain_symptom',
      'input_data_structure',
      'system_integration_gap',
      'process_volume',
      'current_it_systems',
    ],
    attachedModules: [
      'module_it_landscape',
      'module_scale_and_volume',
      'module_constraints_and_kpi',
    ],
    questions: [
      {
        id: 'q_sol_underlying_pain',
        slotKey: 'underlying_pain_symptom',
        phase: 'knockout',
        moduleId: null,
        title:
          'Если отложить конкретный инструмент в сторону: какую именно проблему или потерю в процессе вы хотите устранить?',
        rationale:
          'За запросом на ИИ-бота часто скрывается более простая проблема (разрыв интеграции или отсутствие SLA), которую дешевле решить иначе.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'manual_copy_between_systems',
            label: 'Сотрудники вручную переносят данные из чатов/почты/форм в CRM или 1С',
            description: 'Теряются заявки или тратится время на копирование полей',
          },
          {
            id: 'unstructured_docs_or_texts',
            label: 'Долго разбираем свободные тексты, сканы документов, ТЗ или записи звонков',
            description: 'Невозможно описать жёсткими правилами из-за разного формата',
          },
          {
            id: 'slow_customer_replies',
            label: 'Клиенты слишком долго ждут ответов на типовые и сложные вопросы',
            description: 'Перегружена поддержка или менеджеры продаж',
          },
          {
            id: 'no_clear_pain_exploration',
            label: 'Явных потерь пока нет — хотим протестировать ИИ на будущее',
            description: 'Экспериментальный интерес без жёсткого узкого места',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 97,
        requiredForSufficiency: true,
      },
      {
        id: 'q_sol_input_structure',
        slotKey: 'input_data_structure',
        phase: 'knockout',
        moduleId: null,
        title: 'С какими данными работает этот процесс на входе?',
        rationale:
          'Главный критерий матрицы необходимости ИИ: структурированные поля и таблицы не требуют нейросетей.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'structured_fields',
            label: 'Чёткие структурированные поля (контакты, суммы, статусы, таблицы, формы, ID)',
          },
          {
            id: 'mixed_semi_structured',
            label: 'Смешанные данные: часть полей стандартная, часть — короткий свободный текст',
          },
          {
            id: 'unstructured_free_text',
            label: 'Неструктурированный свободный текст, сканы PDF/ТТН, договоры или аудиозаписи',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 92,
        requiredForSufficiency: true,
      },
    ],
    sufficiencyCriteria: {
      minRequiredSlotsCovered: 4,
      maxTurns: 5,
    },
  },
  {
    id: 'growth_and_bottleneck_audit',
    title: 'Поиск точек роста и узких мест операционки',
    activationRules: {
      requestTypes: ['seeks_growth'],
      keywords: [
        'точки роста',
        'узкие места',
        'аудит',
        'оптимиз',
        'эффективност',
        'масштабир',
        'рутин',
        'ускор',
        'снизить издержк',
      ],
      boostKeywords: ['точки роста', 'узкие места', 'аудит', 'оптимиз'],
      baseWeight: 0.45,
    },
    defaultClassification: {
      businessFunctionL0: 'cross_functional',
      processFamilyL1: 'Операционная эффективность и поиск точек роста',
      specificProcessL2: 'Аудит операционных потерь и приоритизация зоны автоматизации',
      workType: 'process_orchestration',
      businessObject: 'Сквозной операционный процесс',
      assumedGoal:
        'Выявить наиболее дорогое узкое место и перевести его в конкретный измеримый проект',
    },
    candidateRootCauses: [
      {
        id: 'rc_growth_manual_data_bridges',
        title: 'Сотрудники работают «ручным мостом» между разрозненными системами и Excel',
        description:
          'Время команды уходит на дублирование данных, ручные сводки и пересылку статусов между отделами.',
        signalKeywords: ['excel', 'таблиц', 'вручную', 'перенос', 'сводк', 'рутин'],
        supportingSlots: {
          system_integration_gap: ['yes'],
          growth_focus_area: [
            'sales_funnel_speed',
            'backoffice_docs_and_finance',
            'operations_fulfillment',
          ],
        },
        missingVerification: 'Оценить долю ручного переноса данных между отделами',
      },
      {
        id: 'rc_growth_process_and_kpi_fragmentation',
        title: 'Отсутствие сквозной прозрачности, регламентов и измеримых SLA на стыках отделов',
        description:
          'Потери возникают на передаче задач между продажами, складом и бэк-офисом без единого владельца процесса.',
        signalKeywords: ['стык', 'отдел', 'регламент', 'непрозрач', 'ответствен'],
        supportingSlots: {
          system_integration_gap: ['no', 'unknown'],
        },
        missingVerification: 'Проверить наличие владельцев процесса и сквозных метрик',
      },
    ],
    requiredSlots: [
      'growth_focus_area',
      'system_integration_gap',
      'process_volume',
      'target_kpi_goal',
    ],
    attachedModules: [
      'module_it_landscape',
      'module_scale_and_volume',
      'module_constraints_and_kpi',
    ],
    questions: [
      {
        id: 'q_growth_focus_area',
        slotKey: 'growth_focus_area',
        phase: 'enrichment',
        moduleId: null,
        title:
          'В каком контуре бизнеса сейчас больше всего ручной рутины, задержек или потерь маржи?',
        rationale:
          'Позволяет сузить обзорный запрос до конкретного участка с максимальным экономическим эффектом.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'sales_funnel_speed',
            label: 'Продажи и обработка заявок (скорость реакции, CRM, контроль менеджеров)',
          },
          {
            id: 'support_and_retention',
            label: 'Клиентский сервис и поддержка (очереди, типовые вопросы, SLA)',
          },
          {
            id: 'backoffice_docs_and_finance',
            label: 'Документооборот, первичка, сверки с 1С и согласования',
          },
          {
            id: 'operations_fulfillment',
            label: 'Склад, логистика, диспетчеризация и исполнение заказов',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 96,
        requiredForSufficiency: true,
      },
      {
        id: 'q_growth_pain_text',
        slotKey: 'growth_bottleneck_description',
        phase: 'enrichment',
        moduleId: null,
        title:
          'Опишите в 1–2 предложениях, какая повторяющаяся рутина сильнее всего тормозит команду на этом участке?',
        rationale:
          'Свободный ответ фиксирует конкретные факты и симптомы для точной формулировки проблемы.',
        answerFormat: 'free_text',
        options: [],
        numberConfig: null,
        allowSkip: true,
        priority: 72,
        requiredForSufficiency: false,
      },
    ],
    sufficiencyCriteria: {
      minRequiredSlotsCovered: 4,
      maxTurns: 5,
    },
  },
  {
    id: 'universal_process',
    title: 'Диагностика нестандартного процесса',
    activationRules: { requestTypes: [], keywords: [], baseWeight: 0 },
    defaultClassification: {
      businessFunctionL0: 'cross_functional',
      processFamilyL1: 'Операционный процесс',
      specificProcessL2: 'Контроль отклонений и потерь на этапах процесса',
      workType: 'process_orchestration',
      businessObject: 'Операция',
      assumedGoal: 'Определить источник отклонений и измерить эффект на пилотном участке',
    },
    candidateRootCauses: [
      {
        id: 'rc_process_deviation',
        title: 'Отклонения процесса обнаруживаются с задержкой',
        description:
          'Необходимо проверить, в какой момент возникает отклонение и как оно фиксируется.',
        signalKeywords: ['сбой', 'брак', 'простой', 'отклонен'],
        supportingSlots: { system_integration_gap: ['yes'] },
        missingVerification: 'Сопоставить замеры штатного цикла и цикла с отклонением',
      },
    ],
    requiredSlots: [
      'process_volume',
      'system_integration_gap',
      'process_deviation',
      'target_kpi_goal',
    ],
    attachedModules: [
      'module_it_landscape',
      'module_scale_and_volume',
      'module_constraints_and_kpi',
    ],
    questions: [
      {
        id: 'q_process_deviation',
        slotKey: 'process_deviation',
        phase: 'enrichment',
        moduleId: null,
        title:
          'На каком этапе заметно отклонение и чем оно отличается от нормального хода процесса?',
        rationale: 'Это поможет эксперту выбрать контрольную точку для пилота.',
        answerFormat: 'free_text',
        options: [],
        numberConfig: null,
        allowSkip: true,
        priority: 85,
        requiredForSufficiency: true,
      },
    ],
    sufficiencyCriteria: { minRequiredSlotsCovered: 4, maxTurns: 5 },
  },
];

export const SCENARIOS_BY_ID: Record<string, DiagnosticScenarioDefinition> =
  DIAGNOSTIC_SCENARIOS.reduce(
    (acc, scenario) => {
      acc[scenario.id] = scenario;
      return acc;
    },
    {} as Record<string, DiagnosticScenarioDefinition>,
  );

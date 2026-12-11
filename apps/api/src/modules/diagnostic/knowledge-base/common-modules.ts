import type { DiagnosticQuestion } from '@app/shared';

export type CommonModuleId =
  | 'module_scale_and_volume'
  | 'module_it_landscape'
  | 'module_constraints_and_kpi';

export interface DiagnosticModuleQuestionTemplate extends Omit<DiagnosticQuestion, 'scenarioId'> {
  priority: number;
  requiredForSufficiency: boolean;
}

export interface DiagnosticCommonModule {
  id: CommonModuleId;
  title: string;
  description: string;
  slotKeys: string[];
  questions: DiagnosticModuleQuestionTemplate[];
}

export const COMMON_DIAGNOSTIC_MODULES: ReadonlyArray<DiagnosticCommonModule> = [
  {
    id: 'module_scale_and_volume',
    title: 'Масштаб компании и объём процесса',
    description:
      'Оценка штата и регулярного объёма операций в процессе (автоматически учитывает данные BusinessProfile).',
    slotKeys: ['scale_employee_range', 'process_volume'],
    questions: [
      {
        id: 'q_mod_scale_employees',
        slotKey: 'scale_employee_range',
        phase: 'enrichment',
        moduleId: 'module_scale_and_volume',
        title: 'Какой текущий масштаб компании по числу сотрудников?',
        rationale:
          'Масштаб команды влияет на выбор класса решения: от простой настройки ПО и регламента до выделенной интеграции.',
        answerFormat: 'single_choice',
        options: [
          { id: '1', label: '1 человек (соло / ИП)' },
          { id: '2-10', label: '2–10 сотрудников' },
          { id: '11-50', label: '11–50 сотрудников' },
          { id: '51-200', label: '51–200 сотрудников' },
          { id: '201-500', label: '201–500 сотрудников' },
          { id: '501-1000', label: '501–1000 сотрудников' },
          { id: '1000+', label: 'Более 1000 сотрудников' },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 60,
        requiredForSufficiency: true,
      },
      {
        id: 'q_mod_process_volume',
        slotKey: 'process_volume',
        phase: 'knockout',
        moduleId: 'module_scale_and_volume',
        title:
          'Сколько операций (заявок, тикетов, документов или заказов) проходит через процесс в неделю?',
        rationale:
          'Объём потока определяет окупаемость внедрения: при малом объёме сложная автоматизация или ИИ могут не окупиться.',
        answerFormat: 'number_or_range',
        options: [],
        numberConfig: {
          unit: 'операций в неделю',
          min: 1,
          max: 1_000_000,
          placeholder: 'Например: 150 или 100–300',
          allowRange: true,
        },
        allowSkip: false,
        priority: 75,
        requiredForSufficiency: true,
      },
    ],
  },
  {
    id: 'module_it_landscape',
    title: 'ИТ-ландшафт и разрывы между системами',
    description:
      'Выявление используемого ПО и ручных разрывов между системами (автоматически синхронизируется с BusinessSystem).',
    slotKeys: ['current_it_systems', 'system_integration_gap'],
    questions: [
      {
        id: 'q_mod_it_systems',
        slotKey: 'current_it_systems',
        phase: 'enrichment',
        moduleId: 'module_it_landscape',
        title: 'Какие ИТ-системы и каналы уже участвуют в этом процессе?',
        rationale:
          'Часто задача решается настройкой уже купленной CRM/ERP или прямой API-интеграцией без покупки новых инструментов.',
        answerFormat: 'multi_choice',
        options: [
          { id: '1c_erp', label: '1С:Предприятие / ERP' },
          { id: 'crm_amo_bitrix', label: 'amoCRM / Битрикс24 / другая CRM' },
          { id: 'messengers', label: 'Telegram / WhatsApp / мессенджеры' },
          { id: 'email_edo', label: 'Электронная почта / ЭДО (Диадок, СБИС)' },
          { id: 'helpdesk', label: 'Helpdesk / тикет-система' },
          { id: 'telephony', label: 'IP-телефония и записи звонков' },
          { id: 'excel_sheets', label: 'Excel / Google Таблицы' },
          { id: 'wms_warehouse', label: 'WMS / МойСклад / учёт склада' },
          { id: 'custom_other', label: 'Самописное ПО / другое' },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 70,
        requiredForSufficiency: true,
      },
      {
        id: 'q_mod_integration_gap',
        slotKey: 'system_integration_gap',
        phase: 'knockout',
        moduleId: 'module_it_landscape',
        title:
          'Приходится ли сотрудникам вручную переносить данные между системами (копировать из чатов/почты/файлов в CRM, 1С или таблицы)?',
        rationale:
          'Ручной перенос структурированных полей обычно устраняется интеграцией по API/вебхукам без привлечения ИИ.',
        answerFormat: 'yes_no_unknown',
        options: [],
        numberConfig: null,
        allowSkip: false,
        priority: 80,
        requiredForSufficiency: true,
      },
    ],
  },
  {
    id: 'module_constraints_and_kpi',
    title: 'Целевой результат, ограничения и материалы',
    description:
      'Сбор измеримого KPI, требований информационной безопасности (152-ФЗ), ограничений и прикреплённых ТЗ.',
    slotKeys: ['target_kpi_goal', 'implementation_constraints', 'supporting_spec_upload'],
    questions: [
      {
        id: 'q_mod_target_kpi',
        slotKey: 'target_kpi_goal',
        phase: 'enrichment',
        moduleId: 'module_constraints_and_kpi',
        title: 'Какой главный измеримый результат важнее всего получить в первую очередь?',
        rationale:
          'Фиксация целевого KPI позволяет отличить полезную автоматизацию от внедрения ради технологии.',
        answerFormat: 'single_choice',
        options: [
          {
            id: 'reduce_cycle_time',
            label: 'Сократить время реакции и цикла обработки',
            description: 'Убрать задержки в ответах клиентам или закрытии операций',
          },
          {
            id: 'reduce_manual_errors',
            label: 'Снизить ошибки, потери заявок и расхождения в данных',
            description: 'Убрать человеческий фактор при переносе и сверке',
          },
          {
            id: 'stabilize_sla_no_hiring',
            label: 'Удержать SLA и переварить рост объёма без раздувания штата',
            description: 'Снять рутинную нагрузку с текущих сотрудников',
          },
          {
            id: 'increase_conversion_margin',
            label: 'Повысить конверсию продаж или маржинальность процесса',
            description: 'Контроль качества работы команды и прозрачность потерь',
          },
        ],
        numberConfig: null,
        allowSkip: false,
        priority: 55,
        requiredForSufficiency: true,
      },
      {
        id: 'q_mod_constraints',
        slotKey: 'implementation_constraints',
        phase: 'enrichment',
        moduleId: 'module_constraints_and_kpi',
        title: 'Какие ограничения важно учесть при выборе решения?',
        rationale:
          'Ограничения по 152-ФЗ, срокам, бюджету и ИТ-ресурсу сразу отсекают неподходящие архитектурные подходы.',
        answerFormat: 'multi_choice',
        options: [
          {
            id: 'fz152_onprem',
            label: 'Требования 152-ФЗ / запрет на облачные LLM (нужен локальный контур)',
          },
          { id: 'tight_budget', label: 'Ограниченный бюджет — нужен быстрый окупаемый пилот' },
          { id: 'keep_core_erp', label: 'Нельзя менять базовую 1С / ERP / CRM' },
          { id: 'fast_launch', label: 'Нужен результат в горизонте 1–2 месяцев' },
          { id: 'no_internal_it', label: 'Нет собственной команды разработки' },
          { id: 'no_strict_constraints', label: 'Жёстких технических ограничений нет' },
        ],
        numberConfig: null,
        allowSkip: true,
        priority: 40,
        requiredForSufficiency: false,
      },
      {
        id: 'q_mod_spec_upload',
        slotKey: 'supporting_spec_upload',
        phase: 'enrichment',
        moduleId: 'module_constraints_and_kpi',
        title:
          'Если у вас есть ТЗ, регламент, шаблон документа или выгрузка — прикрепите файл для уточнения контекста (можно пропустить)',
        rationale:
          'Приложенные документы автоматически анализируются, чтобы точнее сформулировать карточку задачи без лишних вопросов.',
        answerFormat: 'file_upload',
        options: [],
        numberConfig: null,
        allowSkip: true,
        priority: 25,
        requiredForSufficiency: false,
      },
    ],
  },
];

export const COMMON_MODULES_BY_ID: Record<CommonModuleId, DiagnosticCommonModule> =
  COMMON_DIAGNOSTIC_MODULES.reduce(
    (acc, mod) => {
      acc[mod.id] = mod;
      return acc;
    },
    {} as Record<CommonModuleId, DiagnosticCommonModule>,
  );

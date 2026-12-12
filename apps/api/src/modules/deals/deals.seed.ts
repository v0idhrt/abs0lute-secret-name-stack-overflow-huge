import type {
  CollaborationProposalTzSnapshot,
  DeadlineChangeRecord,
  DealEfficiencyMetric,
  ProjectDeal,
  SafeDealOfferVersion,
} from '@app/shared';
import { computeFactualFinancialEvaluation, suggestMetricsForSolutionApproach } from '@app/shared';
import { projectDeals, type StoredProjectDeal } from './deals.schema';

export const DEMO_DEAL_CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000001';
export const DEMO_DEAL_CONTRACTOR_OWNER_USER_ID = '00000000-0000-4000-8000-000000000002';
export const DEMO_DEAL_CURATOR_USER_ID = '00000000-0000-4000-8000-000000000004';
export const DEMO_DEAL_CURATOR_NAME = 'Дмитрий Волков';
export const DEMO_DEAL_CUSTOMER_LABEL = 'АО «ЛогистикПром»';
export const DEMO_DEAL_CONTRACTOR_ID = 'contractor-demo-maria-kovaleva';
export const DEMO_DEAL_CONTRACTOR_NAME = 'Мария Ковалёва';
export const DEMO_DEAL_BUSINESS_PROFILE_ID = '00000000-0000-4000-8100-000000000001';
export const DEMO_SAFE_DEAL_METRICS_SUBMITTED_ID = 'deal-demo-safe-ocr-metrics';
export const DEMO_SAFE_DEAL_IN_PROGRESS_ID = 'deal-demo-safe-erp-integration';

function tzSnapshot(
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

function daysFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function evidence(
  id: string,
  kind: DealEfficiencyMetric['evidence'][number]['kind'],
  title: string,
  referenceOrSummary: string,
  submittedAt: string,
): DealEfficiencyMetric['evidence'][number] {
  return {
    id,
    kind,
    title,
    referenceOrSummary,
    submittedByRole: 'executor',
    submittedAt,
  };
}

function offerV1(input: {
  proposedByRole: SafeDealOfferVersion['proposedByRole'];
  scopeOfWork: string;
  costRub: number;
  paymentTerms: string;
  timelineDays: number;
  expectedDeliverables: string;
  acceptanceCriteria: string;
  observationWindowDays: number;
  createdAt: string;
}): SafeDealOfferVersion {
  return {
    version: 1,
    proposedByRole: input.proposedByRole,
    scopeOfWork: input.scopeOfWork,
    costRub: input.costRub,
    paymentTerms: input.paymentTerms,
    timelineDays: input.timelineDays,
    startCondition: 'После резервирования оплаты платформой и предоставления доступов.',
    expectedDeliverables: input.expectedDeliverables,
    acceptanceCriteria: input.acceptanceCriteria,
    milestones: [
      {
        id: 'milestone-1',
        title: 'Прототип и согласование данных',
        deliverable: 'Рабочий прототип на пилотной выборке и список уточнений.',
        dueDays: Math.max(7, Math.round(input.timelineDays * 0.4)),
        amountRub: Math.round(input.costRub * 0.4),
        status: 'accepted',
      },
      {
        id: 'milestone-2',
        title: 'Пилот и приёмка результата',
        deliverable: input.expectedDeliverables,
        dueDays: input.timelineDays,
        amountRub: input.costRub - Math.round(input.costRub * 0.4),
        status: 'pending',
      },
    ],
    changeManagementOrder:
      'Изменения объёма оформляются новой версией оффера и требуют подтверждения обеих сторон.',
    cancellationTerms:
      'Отмена до старта работ возвращает зарезервированную оплату заказчику; после старта оплачиваются принятые этапы.',
    refundTerms:
      'При непринятии результата куратор фиксирует причину и принимает решение о доработке или частичном возврате.',
    disputeResolutionOrder:
      'Спор рассматривает куратор платформы: изучает ТЗ, этапы, переписку и доказательства сторон.',
    platformCommissionLabel:
      'Комиссия платформы 5%, часть возвращается заказчику за подтверждённые метрики.',
    observationWindowDays: input.observationWindowDays,
    customerConfirmed: true,
    contractorConfirmed: true,
    curatorReviewed: true,
    createdAt: input.createdAt,
  };
}

const OCR_TZ = tzSnapshot(
  'OCR-обработка первичных учётных документов',
  'Распознавать счета, ТТН и УПД, сверять реквизиты с 1С и оставлять бухгалтеру только спорные документы.',
  [
    [
      'context',
      'Контекст',
      'Логистический оператор обрабатывает тысячи сканов первичных документов в месяц.',
    ],
    [
      'scope',
      'Объём работ',
      'OCR-конвейер, извлечение реквизитов, сверка с 1С, очередь исключений, логи качества.',
    ],
    [
      'metrics',
      'Метрики эффективности',
      'Доля документов без ручного ввода, время обработки документа, доля ошибок распознавания.',
    ],
    [
      'acceptance',
      'Критерии приёмки',
      'Точность извлечения не ниже 95%, ручной ввод сокращён минимум на 70%.',
    ],
  ],
);

const ERP_TZ = tzSnapshot(
  'Интеграция 1С:УТ и Битрикс24',
  'Настроить двусторонний обмен заказами и справочниками, убрать ручной перенос и потери позиций.',
  [
    [
      'context',
      'Контекст',
      'Заказы приходят из сайта и Битрикс24, менеджеры переносят их в 1С вручную.',
    ],
    [
      'scope',
      'Объём работ',
      'Маппинг справочников, обмен заказами и остатками, журнал расхождений.',
    ],
    [
      'acceptance',
      'Критерии приёмки',
      'Ручной перенос заказов сокращён минимум на 80%, расхождения видны в журнале.',
    ],
  ],
);

const METRICS_SUBMITTED_AT = '2026-11-18T12:00:00.000Z';

const OCR_METRICS: DealEfficiencyMetric[] = [
  {
    id: 'metric-ocr-no-manual',
    name: 'Доля документов, обработанных без ручного ввода',
    definition:
      'Процент входящих счетов, ТТН и УПД, корректно распознанных и сверенных без участия бухгалтера',
    unit: '%',
    baselineValue: 21,
    baselineUnknownNote: null,
    baselinePeriodLabel: '14 дней до запуска',
    dataSource: 'Логи OCR-конвейера и журнал 1С',
    calculationMethod: '(Документы без правок / Все обработанные документы) × 100%',
    targetValue: 70,
    responsibleParty: 'executor',
    observationWindowDays: 30,
    measuredAfterValue: 78,
    measuredAfterPeriodLabel: '30 дней после запуска',
    comparableConditionsNote: 'Сопоставимый объём 8 400 документов, те же типы ТТН и счетов.',
    achievedTarget: true,
    submittedByRole: 'executor',
    counterpartyConfirmed: false,
    counterpartyDisputeNote: null,
    curatorComment: null,
    validationStatus: 'declared',
    evidence: [
      evidence(
        'evidence-ocr-no-manual',
        'system_logs',
        'Логи OCR-конвейера за 30 дней',
        'Выгрузка обработанных документов и доля правок оператора.',
        METRICS_SUBMITTED_AT,
      ),
    ],
  },
  {
    id: 'metric-ocr-processing-time',
    name: 'Среднее время обработки одного документа',
    definition: 'Полный цикл от загрузки скана до сверки и фиксации статуса в 1С',
    unit: 'мин',
    baselineValue: 9.5,
    baselineUnknownNote: null,
    baselinePeriodLabel: '14 дней до запуска',
    dataSource: 'Таймстемпы OCR-конвейера и 1С',
    calculationMethod: 'Среднее время по сопоставимой выборке 500 документов до и после',
    targetValue: 3,
    responsibleParty: 'customer',
    observationWindowDays: 30,
    measuredAfterValue: 3.2,
    measuredAfterPeriodLabel: '30 дней после запуска',
    comparableConditionsNote: 'Те же категории документов и смены операторов.',
    achievedTarget: false,
    submittedByRole: 'executor',
    counterpartyConfirmed: false,
    counterpartyDisputeNote: null,
    curatorComment: null,
    validationStatus: 'declared',
    evidence: [
      evidence(
        'evidence-ocr-processing-time',
        'crm_export',
        'Выгрузка таймстемпов обработки',
        'Медианное время обработки по 500 документам после запуска.',
        METRICS_SUBMITTED_AT,
      ),
    ],
  },
  {
    id: 'metric-ocr-errors',
    name: 'Доля ошибок распознавания реквизитов',
    definition: 'Процент документов с ошибочно извлечёнными реквизитами, обнаруженными при сверке',
    unit: '%',
    baselineValue: 7.2,
    baselineUnknownNote: null,
    baselinePeriodLabel: '14 дней до запуска',
    dataSource: 'Журнал качества и выборочная проверка',
    calculationMethod: '(Документы с ошибкой / Все проверенные документы) × 100%',
    targetValue: 3,
    responsibleParty: 'executor',
    observationWindowDays: 30,
    measuredAfterValue: 2.1,
    measuredAfterPeriodLabel: '30 дней после запуска',
    comparableConditionsNote: 'Выборка 1 000 документов, проверка бухгалтером.',
    achievedTarget: true,
    submittedByRole: 'executor',
    counterpartyConfirmed: false,
    counterpartyDisputeNote: null,
    curatorComment: null,
    validationStatus: 'declared',
    evidence: [
      evidence(
        'evidence-ocr-errors',
        'measurement_protocol',
        'Протокол выборочной проверки',
        'Протокол проверки 1 000 документов с фиксацией ошибок реквизитов.',
        METRICS_SUBMITTED_AT,
      ),
    ],
  },
];

const ERP_METRIC_TEMPLATES = suggestMetricsForSolutionApproach('system_integration');
const ERP_BASELINE_VALUES = [38, 12];

const ERP_METRICS: DealEfficiencyMetric[] = ERP_METRIC_TEMPLATES.slice(0, 2).map(
  (template, index) => ({
    id: `metric-erp-baseline-${index + 1}`,
    name: template.name,
    definition: template.definition,
    unit: template.unit,
    baselineValue: ERP_BASELINE_VALUES[index] ?? null,
    baselineUnknownNote: null,
    baselinePeriodLabel: '14 дней до старта работ',
    dataSource: template.dataSource,
    calculationMethod: template.calculationMethod,
    targetValue: index === 0 ? 15 : 3,
    responsibleParty: template.responsibleParty,
    observationWindowDays: template.observationWindowDays,
    measuredAfterValue: null,
    measuredAfterPeriodLabel: null,
    comparableConditionsNote: null,
    achievedTarget: null,
    submittedByRole: null,
    counterpartyConfirmed: false,
    counterpartyDisputeNote: null,
    curatorComment: null,
    validationStatus: 'awaiting_measurement',
    evidence: [],
  }),
);

const OCR_DEADLINE_CHANGE: DeadlineChangeRecord = {
  id: 'deadline-demo-ocr-1',
  previousDeadlineAt: '2026-10-12T18:00:00.000Z',
  newDeadlineAt: '2026-10-19T18:00:00.000Z',
  reason: 'Заказчик позже предоставил доступ к историческим сканам и тестовому контуру 1С.',
  faultParty: 'customer',
  requestedByRole: 'customer',
  customerConfirmed: true,
  contractorConfirmed: true,
  curatorNote: 'Перенос по вине заказчика не влияет на транзакционную репутацию исполнителя.',
  createdAt: '2026-10-10T10:00:00.000Z',
};

export const DEMO_PROJECT_DEALS: ReadonlyArray<StoredProjectDeal> = [
  {
    id: DEMO_SAFE_DEAL_METRICS_SUBMITTED_ID,
    sessionId: '00000000-0000-4000-8000-000000000201',
    businessProfileId: DEMO_DEAL_BUSINESS_PROFILE_ID,
    customerUserId: DEMO_DEAL_CUSTOMER_USER_ID,
    customerDisplayLabel: DEMO_DEAL_CUSTOMER_LABEL,
    contractorId: DEMO_DEAL_CONTRACTOR_ID,
    contractorOwnerUserId: DEMO_DEAL_CONTRACTOR_OWNER_USER_ID,
    contractorName: DEMO_DEAL_CONTRACTOR_NAME,
    sourceOrderId: 'order-demo-ocr-primary-accounting',
    sourceProposalId: null,
    sourceBidId: null,
    threadId: null,
    projectTitle: 'OCR-обработка первичных учётных документов',
    recommendedApproach: 'ai_solution',
    agreedTzSnapshot: OCR_TZ,
    format: 'safe_deal',
    externalStatus: null,
    safeDealStatus: 'metrics_submitted',
    agreedCostRub: 180_000,
    agreedTimelineDays: 30,
    expectedResultSummary:
      'Сократить ручной ввод первичных документов и ускорить сверку реквизитов с 1С.',
    customerConfirmedAgreement: true,
    contractorConfirmedAgreement: true,
    curatorUserId: DEMO_DEAL_CURATOR_USER_ID,
    curatorName: DEMO_DEAL_CURATOR_NAME,
    paymentReservedAt: '2026-09-10T09:00:00.000Z',
    workStartedAt: '2026-09-12T09:00:00.000Z',
    initialDeadlineAt: '2026-10-12T18:00:00.000Z',
    currentDeadlineAt: '2026-10-19T18:00:00.000Z',
    deliveredAt: '2026-10-16T15:00:00.000Z',
    deliverySummaryNote:
      'Пилот запущен в production-контуре, подключена очередь исключений для бухгалтерии.',
    acceptedAt: '2026-10-18T11:00:00.000Z',
    contractorPaidOutAt: '2026-10-18T11:00:00.000Z',
    launchedInProductionAt: '2026-10-18T11:00:00.000Z',
    scheduledEfficiencyEvaluationAt: '2026-11-17T11:00:00.000Z',
    offerVersions: [
      offerV1({
        proposedByRole: 'customer',
        scopeOfWork:
          'OCR-конвейер для счетов, ТТН и УПД, сверка с 1С, очередь исключений, логи качества.',
        costRub: 180_000,
        paymentTerms: 'Оплата резервируется платформой и выплачивается после приёмки работ по ТЗ.',
        timelineDays: 30,
        expectedDeliverables:
          'Работающий OCR-конвейер в production и отчёт о качестве на исторической выборке.',
        acceptanceCriteria:
          'Точность извлечения ключевых реквизитов не ниже 95%, ручной ввод сокращён минимум на 70%.',
        observationWindowDays: 30,
        createdAt: '2026-09-08T10:00:00.000Z',
      }),
    ],
    deadlineHistory: [OCR_DEADLINE_CHANGE],
    disputes: [],
    metrics: OCR_METRICS,
    financialEvaluation: computeFactualFinancialEvaluation({
      actualDevelopmentCostRub: 180_000,
      additionalImplementationCostRub: 0,
      monthlyOperatingCostRub: 8_000,
      confirmedMonthlyMonetaryBenefitRub: 45_000,
    }),
    customerCommissionRebateEligible: false,
    customerCommissionRebateNote: null,
    portfolioCaseId: 'case-demo-safe-ocr-ttn',
    createdAt: '2026-09-08T10:00:00.000Z',
    updatedAt: METRICS_SUBMITTED_AT,
    hidden: {
      clientIndustry: 'Логистика и цепочки поставок',
      businessProblem:
        'Бухгалтерия вручную вводит реквизиты из сканов счетов, ТТН и УПД, закрытие месяца задерживается.',
      solutionType: 'Приложение с использованием ИИ',
      usedAi: true,
      servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      technologies: ['OCR / Компьютерное зрение', 'Python', 'FastAPI', '1С'],
      additionalImplementationCostRub: 0,
      hideClientName: false,
    },
  },
  {
    id: DEMO_SAFE_DEAL_IN_PROGRESS_ID,
    sessionId: '00000000-0000-4000-8000-000000000202',
    businessProfileId: DEMO_DEAL_BUSINESS_PROFILE_ID,
    customerUserId: DEMO_DEAL_CUSTOMER_USER_ID,
    customerDisplayLabel: DEMO_DEAL_CUSTOMER_LABEL,
    contractorId: DEMO_DEAL_CONTRACTOR_ID,
    contractorOwnerUserId: DEMO_DEAL_CONTRACTOR_OWNER_USER_ID,
    contractorName: DEMO_DEAL_CONTRACTOR_NAME,
    sourceOrderId: 'order-demo-erp-bitrix-integration',
    sourceProposalId: null,
    sourceBidId: null,
    threadId: null,
    projectTitle: 'Интеграция 1С:УТ и Битрикс24',
    recommendedApproach: 'system_integration',
    agreedTzSnapshot: ERP_TZ,
    format: 'safe_deal',
    externalStatus: null,
    safeDealStatus: 'in_progress',
    agreedCostRub: 420_000,
    agreedTimelineDays: 35,
    expectedResultSummary:
      'Убрать ручной перенос заказов между Битрикс24 и 1С:УТ и сократить потери позиций.',
    customerConfirmedAgreement: true,
    contractorConfirmedAgreement: true,
    curatorUserId: DEMO_DEAL_CURATOR_USER_ID,
    curatorName: DEMO_DEAL_CURATOR_NAME,
    paymentReservedAt: daysAgo(14),
    workStartedAt: daysAgo(14),
    initialDeadlineAt: daysFromNow(21),
    currentDeadlineAt: daysFromNow(21),
    deliveredAt: null,
    deliverySummaryNote: null,
    acceptedAt: null,
    contractorPaidOutAt: null,
    launchedInProductionAt: null,
    scheduledEfficiencyEvaluationAt: null,
    offerVersions: [
      offerV1({
        proposedByRole: 'customer',
        scopeOfWork:
          'Маппинг справочников, двусторонний обмен заказами и остатками, журнал расхождений.',
        costRub: 420_000,
        paymentTerms: 'Оплата резервируется платформой и выплачивается после приёмки работ по ТЗ.',
        timelineDays: 35,
        expectedDeliverables:
          'Работающая интеграция в production и журнал расхождений для операционной команды.',
        acceptanceCriteria:
          'Ручной перенос заказов сокращён минимум на 80%, расхождения справочников видны в журнале.',
        observationWindowDays: 14,
        createdAt: daysAgo(16),
      }),
    ],
    deadlineHistory: [],
    disputes: [],
    metrics: ERP_METRICS,
    financialEvaluation: null,
    customerCommissionRebateEligible: false,
    customerCommissionRebateNote: null,
    portfolioCaseId: null,
    createdAt: daysAgo(16),
    updatedAt: daysAgo(14),
    hidden: {
      clientIndustry: 'Логистика и цепочки поставок',
      businessProblem:
        'Менеджеры вручную переносят заказы из сайта и Битрикс24 в 1С:УТ, теряя позиции и задерживая отгрузки.',
      solutionType: 'Интеграция информационных систем',
      usedAi: false,
      servicesProvided: ['Интеграция информационных систем', 'Настройка программного обеспечения'],
      technologies: ['1С', 'Битрикс24', 'PostgreSQL'],
      additionalImplementationCostRub: 0,
      hideClientName: false,
    },
  },
];

export async function seedDeals(
  db: ReturnType<typeof import('@api/core/db').getDb>,
): Promise<void> {
  await db
    .insert(projectDeals)
    .values(
      DEMO_PROJECT_DEALS.map((deal) => ({
        id: deal.id,
        sessionId: deal.sessionId,
        businessProfileId: deal.businessProfileId,
        customerUserId: deal.customerUserId,
        contractorId: deal.contractorId,
        contractorOwnerUserId: deal.contractorOwnerUserId,
        details: deal,
        createdAt: new Date(deal.createdAt),
        updatedAt: new Date(deal.updatedAt),
      })),
    )
    .onConflictDoNothing();
}

export type { ProjectDeal };

import { z } from 'zod';
import { CustomerAgreementTermsSchema } from './collaboration';
import { type SolutionApproach, SolutionApproachSchema } from './diagnostic';
import { ChatAttachmentSchema, CollaborationProposalTzSnapshotSchema } from './matching';

/**
 * Deal Formats (Section 29): Off-platform external deal vs Platform Safe Deal with Curator.
 */
export const DealFormatSchema = z.enum(['external', 'safe_deal']);
export type DealFormat = z.infer<typeof DealFormatSchema>;

export const DEAL_FORMAT_LABELS: Record<DealFormat, string> = {
  external: 'Сделка вне платформы',
  safe_deal: 'Безопасная сделка через платформу',
};

/**
 * Safe Deal Statuses (Section 36).
 */
export const SafeDealStatusSchema = z.enum([
  'negotiating_terms',
  'terms_agreed',
  'awaiting_payment_reservation',
  'in_progress',
  'delivered',
  'under_acceptance',
  'returned_for_rework',
  'accepted',
  'completed',
  'awaiting_efficiency_evaluation',
  'metrics_submitted',
  'metrics_verified',
  'efficiency_evaluation_completed',
  'awaiting_customer_action',
  'cancelled',
  'disputed',
  'partially_completed',
  'efficiency_not_evaluated',
]);
export type SafeDealStatus = z.infer<typeof SafeDealStatusSchema>;

export const SAFE_DEAL_STATUS_LABELS: Record<SafeDealStatus, string> = {
  negotiating_terms: 'Согласование условий',
  terms_agreed: 'Условия согласованы',
  awaiting_payment_reservation: 'Ожидание резервирования оплаты',
  in_progress: 'Проект в работе',
  delivered: 'Результат передан заказчику',
  under_acceptance: 'Проект на приёмке',
  returned_for_rework: 'Возвращён на доработку',
  accepted: 'Работы приняты (расчёт с исполнителем)',
  completed: 'Работы завершены',
  awaiting_efficiency_evaluation: 'Ожидание оценки эффективности',
  metrics_submitted: 'Метрики предоставлены',
  metrics_verified: 'Метрики проверены куратором',
  efficiency_evaluation_completed: 'Оценка эффективности завершена',
  awaiting_customer_action: 'Ожидание действий заказчика',
  cancelled: 'Сделка отменена',
  disputed: 'Возник спор (подключён куратор)',
  partially_completed: 'Частичное выполнение',
  efficiency_not_evaluated: 'Эффективность не оценена (нет данных)',
};

/**
 * Simplified External Deal Statuses (Sections 30, 36).
 */
export const ExternalDealStatusSchema = z.enum([
  'pending_confirmation',
  'agreed',
  'in_progress',
  'completed_externally',
  'cancelled',
]);
export type ExternalDealStatus = z.infer<typeof ExternalDealStatusSchema>;

export const EXTERNAL_DEAL_STATUS_LABELS: Record<ExternalDealStatus, string> = {
  pending_confirmation: 'Ожидает подтверждения второй стороны',
  agreed: 'Договорённость зафиксирована (работа вне платформы)',
  in_progress: 'Выполняется напрямую вне платформы',
  completed_externally: 'Отмечен завершённым (без транзакционной репутации)',
  cancelled: 'Отменён',
};

/**
 * Efficiency Metrics Library & Validation (Sections 39–48).
 */
export const MetricValidationStatusSchema = z.enum([
  'awaiting_measurement',
  'declared',
  'confirmed_by_counterparty',
  'checked_by_curator',
  'needs_clarification',
  'disputed',
  'not_evaluated',
]);
export type MetricValidationStatus = z.infer<typeof MetricValidationStatusSchema>;

export const METRIC_VALIDATION_STATUS_LABELS: Record<MetricValidationStatus, string> = {
  awaiting_measurement: 'Ожидает периода замера',
  declared: 'Заявлено участником',
  confirmed_by_counterparty: 'Подтверждено второй стороной',
  checked_by_curator: 'Проверено куратором',
  needs_clarification: 'Требуются уточнения',
  disputed: 'Оспаривается',
  not_evaluated: 'Не оценено',
};

export const MetricEvidenceKindSchema = z.enum([
  'crm_export',
  'analytics_report',
  'usage_stats',
  'system_logs',
  'screenshot',
  'measurement_protocol',
  'financial_doc',
  'other',
]);
export type MetricEvidenceKind = z.infer<typeof MetricEvidenceKindSchema>;

export const METRIC_EVIDENCE_KIND_LABELS: Record<MetricEvidenceKind, string> = {
  crm_export: 'Выгрузка из CRM',
  analytics_report: 'Отчёт аналитической системы',
  usage_stats: 'Статистика использования ПО',
  system_logs: 'Логи работы решения',
  screenshot: 'Скриншоты статистики',
  measurement_protocol: 'Протокол фактических замеров',
  financial_doc: 'Финансовый документ',
  other: 'Иной подтверждающий материал',
};

export const MetricEvidenceItemSchema = z.object({
  id: z.string(),
  kind: MetricEvidenceKindSchema,
  title: z.string().min(2).max(200),
  referenceOrSummary: z.string().min(2).max(1000),
  submittedByRole: z.enum(['customer', 'executor']),
  materialId: z.string().uuid().optional(),
  submittedAt: z.string(),
});
export type MetricEvidenceItem = z.infer<typeof MetricEvidenceItemSchema>;

export const DealEfficiencyMetricSchema = z.object({
  id: z.string(),
  name: z.string().min(2).max(180),
  definition: z.string().min(2).max(500),
  unit: z.string().min(1).max(60),
  direction: z.enum(['increase', 'decrease']).optional(),
  measurementDate: z.string().date().optional(),
  baselineValue: z.number().nullable(),
  baselineUnknownNote: z.string().nullable(),
  baselinePeriodLabel: z.string(),
  dataSource: z.string(),
  calculationMethod: z.string(),
  targetValue: z.number().nullable(),
  responsibleParty: z.enum(['customer', 'executor']),
  observationWindowDays: z.number().int().positive(),
  measuredAfterValue: z.number().nullable(),
  measuredAfterPeriodLabel: z.string().nullable(),
  comparableConditionsNote: z.string().nullable(),
  achievedTarget: z.boolean().nullable(),
  submittedByRole: z.enum(['customer', 'executor']).nullable(),
  counterpartyConfirmed: z.boolean(),
  counterpartyDisputeNote: z.string().nullable(),
  curatorComment: z.string().nullable(),
  validationStatus: MetricValidationStatusSchema,
  evidence: z.array(MetricEvidenceItemSchema),
});
export type DealEfficiencyMetric = z.infer<typeof DealEfficiencyMetricSchema>;

export interface SuggestedMetricTemplate {
  name: string;
  definition: string;
  unit: string;
  dataSource: string;
  calculationMethod: string;
  responsibleParty: 'customer' | 'executor';
  observationWindowDays: number;
}

/**
 * Suggests 2–3 operational metrics by SolutionApproach (Section 41 & 43).
 * Never invents baselineValue — leaves it null until customer provides real baseline or schedules pre-measurement.
 */
export function suggestMetricsForSolutionApproach(
  approach: SolutionApproach,
): SuggestedMetricTemplate[] {
  switch (approach) {
    case 'system_integration':
    case 'existing_software_config':
      return [
        {
          name: 'Среднее время первого ответа / обработки заявки',
          definition:
            'Медианное время от поступления заявки до фиксации в учётной системе и ответа',
          unit: 'мин',
          dataSource: 'Выгрузка таймстемпов из CRM',
          calculationMethod: 'Разница created_at и first_processed_at за сопоставимые 14 дней',
          responsibleParty: 'customer',
          observationWindowDays: 14,
        },
        {
          name: 'Трудозатраты на ручной перенос данных',
          definition: 'Суммарное время сотрудников на ручное копирование записей между системами',
          unit: 'ч/нед',
          dataSource: 'Логи обмена API + замер операционистов',
          calculationMethod: 'Количество операций × среднее время ручной сверки',
          responsibleParty: 'customer',
          observationWindowDays: 14,
        },
        {
          name: 'Доля потерянных или ошибочных записей',
          definition: 'Процент заявок/накладных с расхождениями или без статуса обработки',
          unit: '%',
          dataSource: 'Журнал синхронизации и CRM',
          calculationMethod: '(Записи с ошибкой / Все входящие записи) × 100%',
          responsibleParty: 'executor',
          observationWindowDays: 14,
        },
      ];
    case 'ai_solution':
    case 'combined_solution':
      return [
        {
          name: 'Доля обращений/документов, обработанных без ручного участия',
          definition:
            'Процент входящих элементов, корректно закрытых или распознанных автоматически',
          unit: '%',
          dataSource: 'Логи ИИ-модуля и тикет-системы',
          calculationMethod: '(Автоматически закрытые без правок / Общий поток) × 100%',
          responsibleParty: 'executor',
          observationWindowDays: 21,
        },
        {
          name: 'Среднее время обработки одного обращения / документа',
          definition: 'Полный цикл обработки единицы потока до целевого статуса',
          unit: 'мин',
          dataSource: 'Выгрузка CRM / ЭДО',
          calculationMethod: 'Среднее время по сопоставимой выборке до и после запуска',
          responsibleParty: 'customer',
          observationWindowDays: 21,
        },
        {
          name: 'Доля ошибок или повторных эскалаций',
          definition: 'Процент случаев, потребовавших ручного пересмотра из-за ошибки модели',
          unit: '%',
          dataSource: 'Журнал контроля качества и логи',
          calculationMethod: '(Ошибочные срабатывания / Все обработанные) × 100%',
          responsibleParty: 'customer',
          observationWindowDays: 21,
        },
      ];
    default:
      return [
        {
          name: 'Продолжительность целевой бизнес-операции',
          definition: 'Время выполнения сквозного процесса от входа до результата',
          unit: 'мин',
          dataSource: 'Журнал операций / аналитический отчёт',
          calculationMethod: 'Замер на сопоставимом объёме операций до и после внедрения',
          responsibleParty: 'customer',
          observationWindowDays: 30,
        },
        {
          name: 'Количество ручных действий / ошибок на 100 операций',
          definition: 'Число ручных шагов и возвратов на переделку в процессе',
          unit: 'шт.',
          dataSource: 'Статистика ПО и протокол замера',
          calculationMethod: 'Нормированный показатель на 100 завершённых операций',
          responsibleParty: 'customer',
          observationWindowDays: 30,
        },
      ];
  }
}

export const DealMilestoneSchema = z.object({
  id: z.string(),
  title: z.string().min(2).max(160),
  deliverable: z.string().min(2).max(500),
  dueDays: z.number().int().positive(),
  amountRub: z.number().int().nonnegative(),
  status: z.enum(['pending', 'delivered', 'accepted']),
});
export type DealMilestone = z.infer<typeof DealMilestoneSchema>;

export const SafeDealOfferVersionSchema = z.object({
  version: z.number().int().positive(),
  proposedByRole: z.enum(['customer', 'executor']),
  scopeOfWork: z.string(),
  costRub: z.number().int().nonnegative(),
  paymentTerms: z.string(),
  timelineDays: z.number().int().positive(),
  startCondition: z.string(),
  expectedDeliverables: z.string(),
  acceptanceCriteria: z.string(),
  milestones: z.array(DealMilestoneSchema),
  changeManagementOrder: z.string(),
  cancellationTerms: z.string(),
  refundTerms: z.string(),
  disputeResolutionOrder: z.string(),
  platformCommissionLabel: z.string(),
  observationWindowDays: z.number().int().positive(),
  customerConfirmed: z.boolean(),
  contractorConfirmed: z.boolean(),
  curatorReviewed: z.boolean(),
  createdAt: z.string(),
});
export type SafeDealOfferVersion = z.infer<typeof SafeDealOfferVersionSchema>;

export const DelayFaultPartySchema = z.enum([
  'contractor',
  'customer',
  'mutual',
  'force_majeure',
  'unknown',
]);
export type DelayFaultParty = z.infer<typeof DelayFaultPartySchema>;

export const DELAY_FAULT_PARTY_LABELS: Record<DelayFaultParty, string> = {
  contractor: 'По вине исполнителя (влияет на транзакционную репутацию)',
  customer: 'По вине заказчика (доступы / обратная связь — без штрафа исполнителя)',
  mutual: 'Обоюдное согласованное изменение срока (без штрафа)',
  force_majeure: 'Внешние обстоятельства (без штрафа)',
  unknown: 'Ответственность сторон не установлена (без автоматического штрафа)',
};

export const DelayReasonCodeSchema = z.enum([
  'contractor_delay',
  'customer_delay',
  'agreed_scope_change',
  'funding_missing',
  'external_circumstances',
  'other',
]);
export type DelayReasonCode = z.infer<typeof DelayReasonCodeSchema>;

export const DELAY_REASON_CODE_LABELS: Record<DelayReasonCode, string> = {
  contractor_delay: 'Задержка исполнителя',
  customer_delay: 'Задержка заказчика',
  agreed_scope_change: 'Согласованное изменение требований',
  funding_missing: 'Отсутствие финансирования',
  external_circumstances: 'Внешние обстоятельства',
  other: 'Другое',
};

export const DeadlineChangeRecordSchema = z.object({
  id: z.string(),
  previousDeadlineAt: z.string(),
  newDeadlineAt: z.string(),
  reason: z.string(),
  delayReasonCode: DelayReasonCodeSchema.optional(),
  stageId: z.string().nullable().optional(),
  faultParty: DelayFaultPartySchema,
  requestedByRole: z.enum(['customer', 'executor', 'curator']),
  customerConfirmed: z.boolean(),
  contractorConfirmed: z.boolean(),
  curatorNote: z.string().nullable(),
  createdAt: z.string(),
});
export type DeadlineChangeRecord = z.infer<typeof DeadlineChangeRecordSchema>;

/**
 * FLOW 04: Stage, Dispute, Outcome, Financial Operation, Terms Change, Delay,
 * Termination, Closure, and Reputation Transfer contracts.
 */
export const DealStageStatusSchema = z.enum([
  'awaiting_start',
  'in_progress',
  'under_acceptance',
  'in_rework',
  'accepted',
  'partially_accepted',
  'suspended',
  'cancelled',
]);
export type DealStageStatus = z.infer<typeof DealStageStatusSchema>;

export const DEAL_STAGE_STATUS_LABELS: Record<DealStageStatus, string> = {
  awaiting_start: 'Ожидает начала',
  in_progress: 'В работе',
  under_acceptance: 'На приёмке',
  in_rework: 'На доработке',
  accepted: 'Принят',
  partially_accepted: 'Принят частично',
  suspended: 'Приостановлен',
  cancelled: 'Отменён',
};

export const StageFundingStatusSchema = z.enum([
  'unfunded',
  'reserved',
  'payout_processing',
  'paid_out',
  'refunded',
]);
export type StageFundingStatus = z.infer<typeof StageFundingStatusSchema>;

export const STAGE_FUNDING_STATUS_LABELS: Record<StageFundingStatus, string> = {
  unfunded: 'Ожидает резервирования оплаты',
  reserved: 'Оплата зарезервирована',
  payout_processing: 'Перечисление в обработке',
  paid_out: 'Оплата перечислена исполнителю',
  refunded: 'Средства возвращены заказчику',
};

export const AcceptanceCriterionVerdictSchema = z.enum([
  'fulfilled',
  'not_fulfilled',
  'cannot_verify',
]);
export type AcceptanceCriterionVerdict = z.infer<typeof AcceptanceCriterionVerdictSchema>;

export const ACCEPTANCE_CRITERION_VERDICT_LABELS: Record<AcceptanceCriterionVerdict, string> = {
  fulfilled: 'Выполнен',
  not_fulfilled: 'Не выполнен',
  cannot_verify: 'Не могу самостоятельно проверить',
};

export const TermsChangeReasonSchema = z.enum([
  'scope_clarification',
  'new_requirements',
  'technical_constraints',
  'schedule_shift',
  'budget_adjustment',
  'criteria_adjustment',
  'other',
]);
export type TermsChangeReason = z.infer<typeof TermsChangeReasonSchema>;

export const TERMS_CHANGE_REASON_LABELS: Record<TermsChangeReason, string> = {
  scope_clarification: 'Уточнение объёма работ',
  new_requirements: 'Новые требования заказчика',
  technical_constraints: 'Выявленные технические ограничения',
  schedule_shift: 'Сдвиг сроков',
  budget_adjustment: 'Корректировка бюджета',
  criteria_adjustment: 'Изменение критериев приёмки',
  other: 'Другое',
};

export const DisputeCategorySchema = z.enum([
  'tz_mismatch',
  'deadline_breach',
  'unjustified_acceptance_refusal',
  'obligation_breach',
  'unagreed_scope_change',
  'termination_cooperation',
  'financial_disagreement',
  'other',
]);
export type DisputeCategory = z.infer<typeof DisputeCategorySchema>;

export const DISPUTE_CATEGORY_LABELS: Record<DisputeCategory, string> = {
  tz_mismatch: 'Несоответствие результата ТЗ',
  deadline_breach: 'Нарушение сроков',
  unjustified_acceptance_refusal: 'Необоснованный отказ или задержка приёмки',
  obligation_breach: 'Невыполнение обязательств',
  unagreed_scope_change: 'Изменение требований без согласования',
  termination_cooperation: 'Прекращение сотрудничества',
  financial_disagreement: 'Финансовые разногласия',
  other: 'Другое',
};

export const DealDisputeStatusSchema = z.enum([
  'open',
  'under_review',
  'awaiting_agreement',
  'resolved',
]);
export type DealDisputeStatus = z.infer<typeof DealDisputeStatusSchema>;

export const DEAL_DISPUTE_STATUS_LABELS: Record<DealDisputeStatus, string> = {
  open: 'Открыт',
  under_review: 'На рассмотрении',
  awaiting_agreement: 'Ожидает согласования решения',
  resolved: 'Разрешён',
};

export const DisputeResolutionTypeSchema = z.enum([
  'continue_work',
  'rework',
  'change_terms',
  'full_acceptance_and_payout',
  'partial_acceptance_and_payout',
  'full_or_partial_refund',
  'terminate_cooperation',
]);
export type DisputeResolutionType = z.infer<typeof DisputeResolutionTypeSchema>;

export const DISPUTE_RESOLUTION_TYPE_LABELS: Record<DisputeResolutionType, string> = {
  continue_work: 'Продолжение работ',
  rework: 'Доработка',
  change_terms: 'Изменение условий',
  full_acceptance_and_payout: 'Полная приёмка и оплата',
  partial_acceptance_and_payout: 'Частичная приёмка и оплата',
  full_or_partial_refund: 'Полный или частичный возврат средств',
  terminate_cooperation: 'Прекращение сотрудничества',
};

export const DealOutcomeStatusSchema = z.enum(['completed', 'partially_completed', 'terminated']);
export type DealOutcomeStatus = z.infer<typeof DealOutcomeStatusSchema>;

export const DEAL_OUTCOME_STATUS_LABELS: Record<DealOutcomeStatus, string> = {
  completed: 'Завершена',
  partially_completed: 'Завершена частично',
  terminated: 'Прекращена',
};

export const FinancialOperationTypeSchema = z.enum([
  'reserve',
  'full_payout',
  'partial_payout',
  'full_refund',
  'partial_refund',
]);
export type FinancialOperationType = z.infer<typeof FinancialOperationTypeSchema>;

export const FINANCIAL_OPERATION_TYPE_LABELS: Record<FinancialOperationType, string> = {
  reserve: 'Резервирование средств',
  full_payout: 'Полное перечисление исполнителю',
  partial_payout: 'Частичное перечисление исполнителю',
  full_refund: 'Полный возврат заказчику',
  partial_refund: 'Частичный возврат заказчику',
};

export const FinancialOperationStatusSchema = z.enum([
  'pending',
  'processing',
  'completed',
  'failed',
]);
export type FinancialOperationStatus = z.infer<typeof FinancialOperationStatusSchema>;

export const FINANCIAL_OPERATION_STATUS_LABELS: Record<FinancialOperationStatus, string> = {
  pending: 'Ожидается',
  processing: 'Обрабатывается',
  completed: 'Выполнена',
  failed: 'Ошибка',
};

export const TerminationScenarioSchema = z.enum(['mutual_consent', 'via_dispute']);
export type TerminationScenario = z.infer<typeof TerminationScenarioSchema>;

export const TERMINATION_SCENARIO_LABELS: Record<TerminationScenario, string> = {
  mutual_consent: 'По взаимному согласию',
  via_dispute: 'Через процедуру разрешения спора',
};

export const CasePublicityControlSchema = z.enum([
  'draft_awaiting_customer_control',
  'public_with_client',
  'public_anonymous',
  'private_hidden',
]);
export type CasePublicityControl = z.infer<typeof CasePublicityControlSchema>;

export const CASE_PUBLICITY_CONTROL_LABELS: Record<CasePublicityControl, string> = {
  draft_awaiting_customer_control: 'Черновик (ожидает решения заказчика о публичности)',
  public_with_client: 'Публичный кейс с указанием заказчика',
  public_anonymous: 'Публичный кейс без раскрытия заказчика (NDA)',
  private_hidden: 'Скрыт заказчиком из публичного портфолио',
};

export const ReputationAcceptanceOutcomeSchema = z.enum([
  'full',
  'partial',
  'rejected',
  'cancelled',
]);
export type ReputationAcceptanceOutcome = z.infer<typeof ReputationAcceptanceOutcomeSchema>;

export const ReputationDelayResponsibilitySchema = z.enum([
  'executor',
  'customer',
  'both',
  'none',
  'undetermined',
]);
export type ReputationDelayResponsibility = z.infer<typeof ReputationDelayResponsibilitySchema>;

export const ReputationObligationBreachSchema = z.enum([
  'confirmed',
  'not_confirmed',
  'under_review',
]);
export type ReputationObligationBreach = z.infer<typeof ReputationObligationBreachSchema>;

export const DealAcceptanceCriterionSchema = z.object({
  id: z.string(),
  title: z.string().min(2).max(300),
  description: z.string().max(600).nullable().optional(),
  required: z.boolean().default(true),
});
export type DealAcceptanceCriterion = z.infer<typeof DealAcceptanceCriterionSchema>;

export const DealArtifactReferenceSchema = z.object({
  id: z.string(),
  kind: z.enum(['file', 'link']),
  title: z.string().min(1).max(200),
  urlOrReference: z.string().min(1).max(1000),
});
export type DealArtifactReference = z.infer<typeof DealArtifactReferenceSchema>;

export const DealStageSubmissionSchema = z.object({
  version: z.number().int().positive(),
  submittedAt: z.string(),
  description: z.string().min(4).max(3000),
  fulfilledCriteriaIds: z.array(z.string()),
  artifacts: z.array(DealArtifactReferenceSchema),
  usageInstructions: z.string().max(3000).nullable(),
  acceptanceDueAt: z.string(),
});
export type DealStageSubmission = z.infer<typeof DealStageSubmissionSchema>;

export const DealReworkRequestSchema = z.object({
  id: z.string(),
  iteration: z.number().int().positive(),
  reviewScope: z.enum(['initial_unified', 'recheck_fixes_regressions_hidden']),
  unfulfilledCriteriaIds: z.array(z.string()),
  remarks: z.string().min(2).max(3000),
  evidence: z.array(DealArtifactReferenceSchema),
  proposedFixDeadlineAt: z.string().nullable(),
  isFreeWithinAgreedTz: z.boolean(),
  escalatedToCurator: z.boolean(),
  createdAt: z.string(),
});
export type DealReworkRequest = z.infer<typeof DealReworkRequestSchema>;

export const DealStageSchema = z.object({
  id: z.string(),
  order: z.number().int().positive(),
  title: z.string().min(2).max(160),
  deliverable: z.string().min(2).max(500),
  dueDays: z.number().int().positive(),
  amountRub: z.number().int().nonnegative(),
  status: DealStageStatusSchema,
  fundingStatus: StageFundingStatusSchema,
  acceptanceCriteria: z.array(DealAcceptanceCriterionSchema),
  startedAt: z.string().nullable(),
  initialDeadlineAt: z.string().nullable(),
  currentDeadlineAt: z.string().nullable(),
  actualCompletedAt: z.string().nullable(),
  delayReason: DelayReasonCodeSchema.nullable(),
  delayFaultParty: DelayFaultPartySchema.nullable(),
  currentSubmissionVersion: z.number().int().nonnegative(),
  submissions: z.array(DealStageSubmissionSchema),
  reworkRequests: z.array(DealReworkRequestSchema),
  reworkIterationsCount: z.number().int().nonnegative(),
  escalatedToCurator: z.boolean(),
  latestCriteriaVerdicts: z.record(z.string(), AcceptanceCriterionVerdictSchema),
  acceptanceDueAt: z.string().nullable(),
  isOverdue: z.boolean(),
  isAcceptanceOverdue: z.boolean(),
  hasActiveDispute: z.boolean(),
  curatorHelpRequested: z.boolean(),
  curatorHelpNote: z.string().nullable(),
  unilateralAcceptanceNote: z.string().nullable(),
  usageInstructionsRequired: z.boolean().optional(),
});
export type DealStage = z.infer<typeof DealStageSchema>;

export const DealTermsChangeRequestSchema = z.object({
  id: z.string(),
  version: z.number().int().positive(),
  proposedByRole: z.enum(['customer', 'executor']),
  reasonCategory: TermsChangeReasonSchema,
  customReason: z.string().nullable(),
  description: z.string(),
  affectedStageIds: z.array(z.string()),
  previousCostRub: z.number().int().nonnegative(),
  newCostRub: z.number().int().nonnegative(),
  costDeltaRub: z.number().int(),
  previousTimelineDays: z.number().int().positive(),
  newTimelineDays: z.number().int().positive(),
  timelineDeltaDays: z.number().int(),
  updatedAcceptanceCriteria: z.string().nullable(),
  additionalReserveRequiredRub: z.number().int().nonnegative(),
  additionalReserveConfirmedAt: z.string().nullable(),
  curatorReviewed: z.boolean(),
  curatorApproved: z.boolean(),
  curatorComment: z.string().nullable(),
  customerConfirmed: z.boolean(),
  contractorConfirmed: z.boolean(),
  status: z.enum([
    'pending_curator',
    'awaiting_parties',
    'awaiting_additional_reserve',
    'applied',
    'rejected',
  ]),
  createdAt: z.string(),
  appliedAt: z.string().nullable(),
});
export type DealTermsChangeRequest = z.infer<typeof DealTermsChangeRequestSchema>;

export const DealDisputeRecordSchema = z.object({
  id: z.string(),
  openedByRole: z.enum(['customer', 'executor']),
  reason: z.string(),
  evidenceSummary: z.string(),
  status: DealDisputeStatusSchema,
  faultParty: DelayFaultPartySchema.nullable(),
  curatorDecision: z.string().nullable(),
  resolvedByCuratorName: z.string().nullable(),
  openedAt: z.string(),
  resolvedAt: z.string().nullable(),
  category: DisputeCategorySchema.optional(),
  stageId: z.string().nullable().optional(),
  relatedCriteriaIds: z.array(z.string()).optional(),
  relatedTermsNote: z.string().nullable().optional(),
  evidence: z.array(DealArtifactReferenceSchema).optional(),
  desiredResolution: z.string().nullable().optional(),
  disputedAmountRub: z.number().int().nonnegative().optional(),
  payoutSuspended: z.boolean().optional(),
  priorAcceptedStagesPreserved: z.boolean().optional(),
  resolutionType: DisputeResolutionTypeSchema.nullable().optional(),
  resolutionBasis: z.enum(['mutual_agreement', 'association_regulation']).nullable().optional(),
  regulationBasisNote: z.string().nullable().optional(),
  proposedResolutionSummary: z.string().nullable().optional(),
  proposedPayoutToContractorRub: z.number().int().nonnegative().nullable().optional(),
  proposedRefundToCustomerRub: z.number().int().nonnegative().nullable().optional(),
  customerAgreed: z.boolean().optional(),
  contractorAgreed: z.boolean().optional(),
  expertInvolved: z.boolean().optional(),
  expertNote: z.string().nullable().optional(),
});
export type DealDisputeRecord = z.infer<typeof DealDisputeRecordSchema>;

export const DealTerminationRecordSchema = z.object({
  id: z.string(),
  scenario: TerminationScenarioSchema,
  initiatedByRole: z.enum(['customer', 'executor', 'curator']),
  reason: z.string(),
  description: z.string(),
  completedWorkSummary: z.string(),
  proposedPayoutToContractorRub: z.number().int().nonnegative(),
  proposedRefundToCustomerRub: z.number().int().nonnegative(),
  evidence: z.array(DealArtifactReferenceSchema),
  customerConfirmed: z.boolean(),
  contractorConfirmed: z.boolean(),
  curatorApproved: z.boolean(),
  status: z.enum(['awaiting_counterparty', 'awaiting_curator', 'finalized', 'rejected']),
  acceptedDeliverablesSummary: z.string().nullable(),
  finalPayoutToContractorRub: z.number().int().nonnegative().nullable(),
  finalRefundToCustomerRub: z.number().int().nonnegative().nullable(),
  ipTransferTermsNote: z.string().nullable(),
  curatorComment: z.string().nullable(),
  createdAt: z.string(),
  finalizedAt: z.string().nullable(),
});
export type DealTerminationRecord = z.infer<typeof DealTerminationRecordSchema>;

export const DealFinancialOperationSchema = z.object({
  id: z.string(),
  type: FinancialOperationTypeSchema,
  status: FinancialOperationStatusSchema,
  stageId: z.string().nullable(),
  amountRub: z.number().int().nonnegative(),
  commissionNote: z.string(),
  isDemoOperation: z.boolean(),
  initiatedByRole: z.enum(['customer', 'executor', 'curator', 'system']),
  partnerReference: z.string().nullable(),
  failureReason: z.string().nullable(),
  createdAt: z.string(),
  partnerConfirmedAt: z.string().nullable(),
});
export type DealFinancialOperation = z.infer<typeof DealFinancialOperationSchema>;

export const DealClosureSummarySchema = z.object({
  outcome: DealOutcomeStatusSchema,
  closedAt: z.string(),
  plannedCostRub: z.number().int().nonnegative(),
  actualCostRub: z.number().int().nonnegative(),
  plannedTimelineDays: z.number().int().positive(),
  actualTimelineDays: z.number().int().positive(),
  acceptedResultsSummary: z.string(),
  completedStagesCount: z.number().int().nonnegative(),
  totalStagesCount: z.number().int().nonnegative(),
  confirmedViolationsCount: z.number().int().nonnegative(),
  delayReasons: z.array(DelayReasonCodeSchema),
  terminationReason: z.string().nullable(),
  totalPaidToContractorRub: z.number().int().nonnegative(),
  totalRefundedToCustomerRub: z.number().int().nonnegative(),
  finalFinancialState: z.string(),
  portfolioCaseDraftId: z.string().nullable(),
  casePublicityControl: CasePublicityControlSchema,
  casePublicityUpdatedAt: z.string().nullable(),
  transitionedToEfficiencyEvaluation: z.boolean(),
  payoutIndependentOfMetrics: z.boolean(),
});
export type DealClosureSummary = z.infer<typeof DealClosureSummarySchema>;

export const DealAttentionFlagsSchema = z.object({
  requiresCuratorAttention: z.boolean(),
  reasons: z.array(z.string()),
  isOverdue: z.boolean(),
  isAcceptanceOverdue: z.boolean(),
  hasActiveDispute: z.boolean(),
  hasReworkEscalation: z.boolean(),
  hasCuratorHelpRequest: z.boolean(),
  hasUnderfundedNextStage: z.boolean(),
  hasPendingTermsChange: z.boolean(),
  hasPendingTermination: z.boolean(),
});
export type DealAttentionFlags = z.infer<typeof DealAttentionFlagsSchema>;

export const DealReputationTransferSchema = z.object({
  countsInReputation: z.boolean(),
  acceptanceOutcome: ReputationAcceptanceOutcomeSchema.nullable(),
  delayResponsibility: ReputationDelayResponsibilitySchema,
  obligationBreachStatus: ReputationObligationBreachSchema,
  plannedTimelineDays: z.number().int().positive(),
  actualTimelineDays: z.number().int().positive().nullable(),
  plannedDeadlineAt: z.string().nullable(),
  actualCompletedAt: z.string().nullable(),
  cooperationOutcome: DealOutcomeStatusSchema.nullable(),
  lastSyncedAt: z.string().nullable(),
});
export type DealReputationTransfer = z.infer<typeof DealReputationTransferSchema>;

export const PostImplementationFinancialSummarySchema = z.object({
  actualDevelopmentCostRub: z.number().int().nonnegative(),
  additionalImplementationCostRub: z.number().int().nonnegative(),
  monthlyOperatingCostRub: z.number().int().nonnegative().nullable(),
  confirmedMonthlyMonetaryBenefitRub: z.number().int().nullable(),
  netMonthlyEffectRub: z.number().int().nullable(),
  estimatedPaybackMonths: z.number().positive().nullable(),
});
export type PostImplementationFinancialSummary = z.infer<
  typeof PostImplementationFinancialSummarySchema
>;

/**
 * Pure helper computing factual financial ROI when monetary data is known (Section 45).
 * Never equates saved hours to money automatically.
 */
export function computeFactualFinancialEvaluation(input: {
  actualDevelopmentCostRub: number;
  additionalImplementationCostRub?: number;
  monthlyOperatingCostRub?: number | null;
  confirmedMonthlyMonetaryBenefitRub?: number | null;
}): PostImplementationFinancialSummary {
  const additional = input.additionalImplementationCostRub ?? 0;
  const totalUpfront = input.actualDevelopmentCostRub + additional;
  const opex = input.monthlyOperatingCostRub ?? null;
  const benefit = input.confirmedMonthlyMonetaryBenefitRub ?? null;

  if (benefit === null) {
    return {
      actualDevelopmentCostRub: input.actualDevelopmentCostRub,
      additionalImplementationCostRub: additional,
      monthlyOperatingCostRub: opex,
      confirmedMonthlyMonetaryBenefitRub: null,
      netMonthlyEffectRub: null,
      estimatedPaybackMonths: null,
    };
  }

  const netMonthly = benefit - (opex ?? 0);
  const paybackMonths =
    netMonthly > 0 && totalUpfront > 0 ? Number((totalUpfront / netMonthly).toFixed(1)) : null;

  return {
    actualDevelopmentCostRub: input.actualDevelopmentCostRub,
    additionalImplementationCostRub: additional,
    monthlyOperatingCostRub: opex,
    confirmedMonthlyMonetaryBenefitRub: benefit,
    netMonthlyEffectRub: netMonthly,
    estimatedPaybackMonths: paybackMonths,
  };
}

export const CustomerDealAssessmentSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
});
export type CustomerDealAssessmentInput = z.infer<typeof CustomerDealAssessmentSchema>;

export const DealMaterialSchema = z.object({
  id: z.string().uuid(),
  purpose: z.enum(['work_material', 'delivery', 'rework', 'dispute', 'measurement']),
  note: z.string(),
  attachment: ChatAttachmentSchema.optional(),
  submittedBy: z.enum(['customer', 'executor', 'curator']),
  createdAt: z.string(),
});
export type DealMaterial = z.infer<typeof DealMaterialSchema>;

export const ProjectDealSchema = z.object({
  id: z.string(),
  sessionId: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  customerUserId: z.string().uuid(),
  customerOrganizationId: z.string().uuid().nullable().optional(),
  customerDisplayLabel: z.string(),
  contractorId: z.string(),
  contractorOwnerUserId: z.string().nullable(),
  contractorOrganizationId: z.string().uuid().nullable().optional(),
  contractorName: z.string(),
  sourceProjectId: z.string().uuid().nullable().optional(),
  isRepeatCollaboration: z.boolean().optional(),
  repeatCollaborationIndex: z.number().int().positive().optional(),
  previousDealId: z.string().nullable().optional(),
  sourceOrderId: z.string().nullable(),
  sourceProposalId: z.string().nullable(),
  sourceBidId: z.string().nullable(),
  sourceCommercialProposalId: z.string().nullable().optional(),
  sourceCommercialProposalVersion: z.number().int().positive().nullable().optional(),
  obligationUnitId: z.string().optional(),
  threadId: z.string().nullable(),
  projectTitle: z.string(),
  recommendedApproach: SolutionApproachSchema,
  agreedTzSnapshot: CollaborationProposalTzSnapshotSchema,
  format: DealFormatSchema,
  externalStatus: ExternalDealStatusSchema.nullable(),
  safeDealStatus: SafeDealStatusSchema.nullable(),
  agreedCostRub: z.number().int().nonnegative(),
  agreedTimelineDays: z.number().int().positive(),
  expectedResultSummary: z.string(),
  agreement: CustomerAgreementTermsSchema.optional(),
  materials: z.array(DealMaterialSchema).optional(),
  customerAssessment: CustomerDealAssessmentSchema.extend({ updatedAt: z.string() }).optional(),
  implementationAssessment: z
    .object({
      actualCostRub: z.number().int().nonnegative(),
      effectSummary: z.string(),
    })
    .optional(),
  agreedStartConditions: z.array(z.string()).optional(),
  additionalExpensesSummary: z.string().nullable().optional(),
  customerObligationsSummary: z.string().nullable().optional(),
  customerConfirmedAgreement: z.boolean(),
  contractorConfirmedAgreement: z.boolean(),
  curatorUserId: z.string().nullable(),
  curatorName: z.string().nullable(),
  paymentReservedAt: z.string().nullable(),
  workStartedAt: z.string().nullable(),
  initialDeadlineAt: z.string().nullable(),
  currentDeadlineAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  deliverySummaryNote: z.string().nullable(),
  acceptedAt: z.string().nullable(),
  contractorPaidOutAt: z.string().nullable(),
  launchedInProductionAt: z.string().nullable(),
  scheduledEfficiencyEvaluationAt: z.string().nullable(),
  offerVersions: z.array(SafeDealOfferVersionSchema),
  deadlineHistory: z.array(DeadlineChangeRecordSchema),
  disputes: z.array(DealDisputeRecordSchema),
  metrics: z.array(DealEfficiencyMetricSchema),
  financialEvaluation: PostImplementationFinancialSummarySchema.nullable(),
  customerCommissionRebateEligible: z.boolean(),
  customerCommissionRebateNote: z.string().nullable(),
  portfolioCaseId: z.string().nullable(),
  acceptancePeriodDays: z.number().int().min(1).max(60).optional(),
  stages: z.array(DealStageSchema).optional(),
  termsChangeRequests: z.array(DealTermsChangeRequestSchema).optional(),
  terminations: z.array(DealTerminationRecordSchema).optional(),
  financialOperations: z.array(DealFinancialOperationSchema).optional(),
  dealOutcome: DealOutcomeStatusSchema.nullable().optional(),
  closureSummary: DealClosureSummarySchema.nullable().optional(),
  attentionFlags: DealAttentionFlagsSchema.optional(),
  reputationTransfer: DealReputationTransferSchema.optional(),
  activeViolationIds: z.array(z.string()).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProjectDeal = z.infer<typeof ProjectDealSchema>;

/**
 * Request & Response DTOs for Deals & Curator APIs.
 */
export const CreateProjectDealRequestSchema = z.object({
  sessionId: z.string().uuid(),
  contractorId: z.string().trim().min(1),
  sourceProjectId: z.string().uuid().nullable().optional(),
  sourceOrderId: z.string().nullable().optional(),
  sourceProposalId: z.string().nullable().optional(),
  sourceBidId: z.string().nullable().optional(),
  sourceCommercialProposalId: z.string().nullable().optional(),
  sourceCommercialProposalVersion: z.number().int().positive().nullable().optional(),
  obligationUnitId: z.string().trim().min(1).max(160).optional(),
  threadId: z.string().nullable().optional(),
  format: DealFormatSchema,
  agreedCostRub: z.number().int().nonnegative(),
  agreedTimelineDays: z.number().int().positive(),
  expectedResultSummary: z.string().trim().min(4).max(2000),
  startCondition: z.string().trim().max(1500).optional(),
  agreedStartConditions: z.array(z.string().trim().min(1).max(300)).optional(),
  additionalExpensesSummary: z.string().trim().max(2000).nullable().optional(),
  customerObligationsSummary: z.string().trim().max(2000).nullable().optional(),
  scopeOfWork: z.string().trim().max(3000).optional(),
  paymentTerms: z.string().trim().max(1000).optional(),
  acceptanceCriteria: z.string().trim().max(2000).optional(),
  acceptancePeriodDays: z.number().int().min(1).max(60).optional(),
  observationWindowDays: z.number().int().min(7).max(365).optional(),
  milestones: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(160),
        deliverable: z.string().trim().min(2).max(500),
        dueDays: z.number().int().positive(),
        amountRub: z.number().int().nonnegative(),
        acceptanceCriteria: z.array(z.string().trim().min(2).max(300)).optional(),
        usageInstructionsRequired: z.boolean().optional(),
      }),
    )
    .optional(),
  metrics: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(180),
        definition: z.string().trim().min(2).max(500),
        unit: z.string().trim().min(1).max(60),
        direction: z.enum(['increase', 'decrease']).optional(),
        measurementDate: z.string().date().optional(),
        baselineValue: z.number().nullable().optional(),
        baselineUnknownNote: z.string().trim().max(500).nullable().optional(),
        baselinePeriodLabel: z.string().trim().max(120).optional(),
        dataSource: z.string().trim().min(2).max(200),
        calculationMethod: z.string().trim().min(2).max(400),
        targetValue: z.number().nullable().optional(),
        responsibleParty: z.enum(['customer', 'executor']),
        observationWindowDays: z.number().int().min(7).max(365),
      }),
    )
    .optional(),
});
export type CreateProjectDealRequest = z.infer<typeof CreateProjectDealRequestSchema>;

export const ProposeSafeDealOfferRevisionRequestSchema = z.object({
  scopeOfWork: z.string().trim().min(4).max(3000),
  costRub: z.number().int().nonnegative(),
  paymentTerms: z.string().trim().min(2).max(1000),
  timelineDays: z.number().int().positive(),
  acceptanceCriteria: z.string().trim().min(4).max(2000),
  observationWindowDays: z.number().int().min(7).max(365),
});
export type ProposeSafeDealOfferRevisionRequest = z.infer<
  typeof ProposeSafeDealOfferRevisionRequestSchema
>;

export const ConfirmDealTermsRequestSchema = z.object({
  action: z.enum(['confirm', 'cancel']),
});
export type ConfirmDealTermsRequest = z.infer<typeof ConfirmDealTermsRequestSchema>;

export const ReserveSafeDealPaymentRequestSchema = z.object({
  paymentReferenceHint: z.string().trim().max(120).optional(),
});
export type ReserveSafeDealPaymentRequest = z.infer<typeof ReserveSafeDealPaymentRequestSchema>;

export const RequestDeadlineChangeRequestSchema = z.object({
  addDays: z.number().int().min(1).max(180),
  reason: z.string().trim().min(4).max(1000),
  delayReasonCode: DelayReasonCodeSchema.optional(),
  stageId: z.string().trim().min(1).nullable().optional(),
  faultParty: DelayFaultPartySchema,
});
export type RequestDeadlineChangeRequest = z.infer<typeof RequestDeadlineChangeRequestSchema>;

export const DeliverDealWorkRequestSchema = z.object({
  deliverySummaryNote: z.string().trim().min(4).max(3000),
});
export type DeliverDealWorkRequest = z.infer<typeof DeliverDealWorkRequestSchema>;

export const CustomerReviewDeliveryRequestSchema = z.object({
  decision: z.enum(['accept', 'return_for_rework', 'open_dispute']),
  comment: z.string().trim().max(2000).optional(),
  launchedInProduction: z.boolean().default(true),
});
export type CustomerReviewDeliveryRequest = z.infer<typeof CustomerReviewDeliveryRequestSchema>;

export const SubmitEfficiencyMetricsRequestSchema = z.object({
  actualCostRub: z.number().int().nonnegative().optional(),
  effectSummary: z.string().trim().min(1).max(3000).optional(),
  measurements: z
    .array(
      z.object({
        metricId: z.string(),
        measuredAfterValue: z.number().nullable(),
        measuredAfterPeriodLabel: z.string().trim().min(2).max(120),
        comparableConditionsNote: z.string().trim().max(1000).nullable().optional(),
        evidenceKind: MetricEvidenceKindSchema.optional(),
        evidenceTitle: z.string().trim().max(200).optional(),
        materialId: z.string().uuid().optional(),
        evidenceSummary: z.string().trim().max(1000).optional(),
      }),
    )
    .min(1),
  monthlyOperatingCostRub: z.number().int().nonnegative().nullable().optional(),
  confirmedMonthlyMonetaryBenefitRub: z.number().int().nullable().optional(),
});
export type SubmitEfficiencyMetricsRequest = z.infer<typeof SubmitEfficiencyMetricsRequestSchema>;

export const CounterpartyConfirmMetricsRequestSchema = z.object({
  decision: z.enum(['confirm', 'dispute']),
  comment: z.string().trim().max(1500).optional(),
});
export type CounterpartyConfirmMetricsRequest = z.infer<
  typeof CounterpartyConfirmMetricsRequestSchema
>;

export const CuratorReviewDealCheckpointRequestSchema = z.object({
  action: z.enum([
    'approve_offer_and_plan',
    'record_delay_fault',
    'resolve_dispute',
    'mark_efficiency_not_evaluated',
    'record_violation',
    'revoke_violation',
  ]),
  faultParty: DelayFaultPartySchema.optional(),
  delayReasonCode: DelayReasonCodeSchema.optional(),
  stageId: z.string().trim().min(1).nullable().optional(),
  resolutionOutcome: z
    .enum(['accept_work', 'return_for_rework', 'partial_completion', 'cancel'])
    .optional(),
  violationId: z.string().trim().min(1).max(120).optional(),
  violationSeverity: z.enum(['blocking_restriction', 'ranking_warning']).optional(),
  publiclyDisclosable: z.boolean().optional(),
  comment: z.string().trim().min(2).max(2000),
});
export type CuratorReviewDealCheckpointRequest = z.infer<
  typeof CuratorReviewDealCheckpointRequestSchema
>;

/**
 * FLOW 04 Request DTOs.
 */
export const DealArtifactInputSchema = z.object({
  kind: z.enum(['file', 'link']),
  title: z.string().trim().min(1).max(200),
  urlOrReference: z.string().trim().min(1).max(1000),
});
export type DealArtifactInput = z.infer<typeof DealArtifactInputSchema>;

export const DeliverStageRequestSchema = z.object({
  description: z.string().trim().min(4).max(3000),
  fulfilledCriteriaIds: z.array(z.string().trim().min(1)).default([]),
  artifacts: z.array(DealArtifactInputSchema).default([]),
  usageInstructions: z.string().trim().max(3000).nullable().optional(),
});
export type DeliverStageRequest = z.infer<typeof DeliverStageRequestSchema>;

export const ReviewStageDeliveryRequestSchema = z.object({
  action: z.enum(['accept', 'return_for_rework', 'request_curator_help', 'open_dispute']),
  criteriaVerdicts: z.record(z.string(), AcceptanceCriterionVerdictSchema).default({}),
  unfulfilledCriteriaIds: z.array(z.string().trim().min(1)).optional(),
  remarks: z.string().trim().max(3000).optional(),
  evidence: z.array(DealArtifactInputSchema).default([]),
  proposedFixDays: z.number().int().min(1).max(180).nullable().optional(),
  launchedInProduction: z.boolean().default(true),
  disputeCategory: DisputeCategorySchema.optional(),
  desiredResolution: z.string().trim().max(2000).optional(),
});
export type ReviewStageDeliveryRequest = z.infer<typeof ReviewStageDeliveryRequestSchema>;

export const FundDealStageRequestSchema = z.object({
  paymentReferenceHint: z.string().trim().max(120).optional(),
});
export type FundDealStageRequest = z.infer<typeof FundDealStageRequestSchema>;

export const ProposeTermsChangeRequestSchema = z.object({
  reasonCategory: TermsChangeReasonSchema,
  customReason: z.string().trim().max(500).nullable().optional(),
  description: z.string().trim().min(4).max(3000),
  affectedStageIds: z.array(z.string().trim().min(1)).min(1),
  newCostRub: z.number().int().nonnegative(),
  newTimelineDays: z.number().int().positive(),
  updatedAcceptanceCriteria: z.string().trim().max(2000).nullable().optional(),
});
export type ProposeTermsChangeRequest = z.infer<typeof ProposeTermsChangeRequestSchema>;

export const RespondTermsChangeRequestSchema = z.object({
  action: z.enum([
    'curator_approve',
    'curator_reject',
    'confirm',
    'reject',
    'confirm_additional_reserve',
  ]),
  comment: z.string().trim().max(2000).optional(),
});
export type RespondTermsChangeRequest = z.infer<typeof RespondTermsChangeRequestSchema>;

export const OpenDealDisputeRequestSchema = z.object({
  category: DisputeCategorySchema,
  stageId: z.string().trim().min(1).nullable().optional(),
  description: z.string().trim().min(4).max(3000),
  relatedCriteriaIds: z.array(z.string().trim().min(1)).default([]),
  relatedTermsNote: z.string().trim().max(2000).nullable().optional(),
  evidence: z.array(DealArtifactInputSchema).default([]),
  desiredResolution: z.string().trim().min(4).max(2000),
});
export type OpenDealDisputeRequest = z.infer<typeof OpenDealDisputeRequestSchema>;

export const UpdateDealDisputeRequestSchema = z.object({
  action: z.enum([
    'start_review',
    'involve_expert',
    'propose_resolution',
    'party_confirm_agreement',
    'resolve_by_regulation',
  ]),
  resolutionType: DisputeResolutionTypeSchema.optional(),
  faultParty: DelayFaultPartySchema.nullable().optional(),
  payoutToContractorRub: z.number().int().nonnegative().nullable().optional(),
  refundToCustomerRub: z.number().int().nonnegative().nullable().optional(),
  regulationBasisNote: z.string().trim().max(2000).optional(),
  expertNote: z.string().trim().max(2000).optional(),
  comment: z.string().trim().min(2).max(2000),
});
export type UpdateDealDisputeRequest = z.infer<typeof UpdateDealDisputeRequestSchema>;

export const ProposeDealTerminationRequestSchema = z.object({
  scenario: TerminationScenarioSchema.default('mutual_consent'),
  reason: z.string().trim().min(4).max(500),
  description: z.string().trim().min(4).max(3000),
  completedWorkSummary: z.string().trim().min(2).max(2000),
  proposedPayoutToContractorRub: z.number().int().nonnegative(),
  proposedRefundToCustomerRub: z.number().int().nonnegative(),
  evidence: z.array(DealArtifactInputSchema).default([]),
});
export type ProposeDealTerminationRequest = z.infer<typeof ProposeDealTerminationRequestSchema>;

export const RespondDealTerminationRequestSchema = z.object({
  action: z.enum(['confirm', 'reject', 'curator_finalize']),
  acceptedDeliverablesSummary: z.string().trim().max(2000).optional(),
  finalPayoutToContractorRub: z.number().int().nonnegative().optional(),
  finalRefundToCustomerRub: z.number().int().nonnegative().optional(),
  ipTransferTermsNote: z.string().trim().max(2000).optional(),
  comment: z.string().trim().max(2000).optional(),
});
export type RespondDealTerminationRequest = z.infer<typeof RespondDealTerminationRequestSchema>;

export const ConfirmFinancialOperationRequestSchema = z.object({
  status: z.enum(['processing', 'completed', 'failed']),
  partnerReference: z.string().trim().max(200).optional(),
  failureReason: z.string().trim().max(1000).optional(),
});
export type ConfirmFinancialOperationRequest = z.infer<
  typeof ConfirmFinancialOperationRequestSchema
>;

export const CuratorUnilateralAcceptanceRequestSchema = z.object({
  regulationBasisNote: z.string().trim().min(4).max(2000),
  launchedInProduction: z.boolean().default(false),
});
export type CuratorUnilateralAcceptanceRequest = z.infer<
  typeof CuratorUnilateralAcceptanceRequestSchema
>;

export const UpdateCasePublicityRequestSchema = z.object({
  publicity: z.enum(['public_with_client', 'public_anonymous', 'private_hidden']),
});
export type UpdateCasePublicityRequest = z.infer<typeof UpdateCasePublicityRequestSchema>;

export const CuratorValidateMetricsRequestSchema = z.object({
  decision: z.enum(['checked_by_curator', 'needs_clarification', 'disputed', 'not_evaluated']),
  comment: z.string().trim().min(2).max(2000),
});
export type CuratorValidateMetricsRequest = z.infer<typeof CuratorValidateMetricsRequestSchema>;

export const ListProjectDealsResponseSchema = z.object({
  deals: z.array(ProjectDealSchema),
});
export type ListProjectDealsResponse = z.infer<typeof ListProjectDealsResponseSchema>;

export const FamiliarContractorHistorySummarySchema = z.object({
  contractorId: z.string(),
  contractorName: z.string(),
  contractorOrganizationId: z.string().uuid().nullable(),
  totalDealsCount: z.number().int().nonnegative(),
  completedDealsCount: z.number().int().nonnegative(),
  repeatDealsCount: z.number().int().nonnegative(),
  lastProjectSessionId: z.string().uuid(),
  lastProjectTitle: z.string(),
  lastDealId: z.string(),
  lastInteractionAt: z.string(),
});
export type FamiliarContractorHistorySummary = z.infer<
  typeof FamiliarContractorHistorySummarySchema
>;

export const ListCooperationHistoryResponseSchema = z.object({
  primaryDeals: z.array(ProjectDealSchema),
  repeatDeals: z.array(ProjectDealSchema),
  familiarContractors: z.array(FamiliarContractorHistorySummarySchema),
});
export type ListCooperationHistoryResponse = z.infer<typeof ListCooperationHistoryResponseSchema>;

export const CuratorWorkspaceResponseSchema = z.object({
  deals: z.array(ProjectDealSchema),
  openDisputesCount: z.number().int().nonnegative(),
  pendingMetricsValidationCount: z.number().int().nonnegative(),
  overdueDealsCount: z.number().int().nonnegative(),
  attentionDealsCount: z.number().int().nonnegative().optional(),
  attentionDealIds: z.array(z.string()).optional(),
});
export type CuratorWorkspaceResponse = z.infer<typeof CuratorWorkspaceResponseSchema>;

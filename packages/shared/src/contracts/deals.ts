import { z } from 'zod';
import { type SolutionApproach, SolutionApproachSchema } from './diagnostic';
import { CollaborationProposalTzSnapshotSchema } from './matching';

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
  submittedAt: z.string(),
});
export type MetricEvidenceItem = z.infer<typeof MetricEvidenceItemSchema>;

export const DealEfficiencyMetricSchema = z.object({
  id: z.string(),
  name: z.string().min(2).max(180),
  definition: z.string().min(2).max(500),
  unit: z.string().min(1).max(60),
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

export const DeadlineChangeRecordSchema = z.object({
  id: z.string(),
  previousDeadlineAt: z.string(),
  newDeadlineAt: z.string(),
  reason: z.string(),
  faultParty: DelayFaultPartySchema,
  requestedByRole: z.enum(['customer', 'executor', 'curator']),
  customerConfirmed: z.boolean(),
  contractorConfirmed: z.boolean(),
  curatorNote: z.string().nullable(),
  createdAt: z.string(),
});
export type DeadlineChangeRecord = z.infer<typeof DeadlineChangeRecordSchema>;

export const DealDisputeRecordSchema = z.object({
  id: z.string(),
  openedByRole: z.enum(['customer', 'executor']),
  reason: z.string(),
  evidenceSummary: z.string(),
  status: z.enum(['open', 'resolved']),
  faultParty: DelayFaultPartySchema.nullable(),
  curatorDecision: z.string().nullable(),
  resolvedByCuratorName: z.string().nullable(),
  openedAt: z.string(),
  resolvedAt: z.string().nullable(),
});
export type DealDisputeRecord = z.infer<typeof DealDisputeRecordSchema>;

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
  observationWindowDays: z.number().int().min(7).max(365).optional(),
  milestones: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(160),
        deliverable: z.string().trim().min(2).max(500),
        dueDays: z.number().int().positive(),
        amountRub: z.number().int().nonnegative(),
      }),
    )
    .optional(),
  metrics: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(180),
        definition: z.string().trim().min(2).max(500),
        unit: z.string().trim().min(1).max(60),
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
  measurements: z
    .array(
      z.object({
        metricId: z.string(),
        measuredAfterValue: z.number().nullable(),
        measuredAfterPeriodLabel: z.string().trim().min(2).max(120),
        comparableConditionsNote: z.string().trim().max(1000).nullable().optional(),
        evidenceKind: MetricEvidenceKindSchema.optional(),
        evidenceTitle: z.string().trim().max(200).optional(),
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
});
export type CuratorWorkspaceResponse = z.infer<typeof CuratorWorkspaceResponseSchema>;

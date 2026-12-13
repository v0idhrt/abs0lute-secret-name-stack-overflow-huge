import { z } from 'zod';
import { TransactionalReliabilityLevelSchema } from './contractor';
import {
  AllowedDealFormatSchema,
  CollaborationProposalSchema,
  ContractorVerificationStatusSchema,
  OrderBidSchema,
  OrderPublicationLifecycleSchema,
} from './matching';

/**
 * Deal Format shared across FLOW 02 & FLOW 03.
 */
export const CollaborationDealFormatSchema = z.enum(['external', 'safe_deal']);
export type CollaborationDealFormat = z.infer<typeof CollaborationDealFormatSchema>;

/**
 * Section 15, 21, 23, 37: Preliminary Safe Deal commission calculation (demo tariff clearly marked).
 */
export const SafeDealCommissionPreviewSchema = z.object({
  isDemoTariff: z.boolean(),
  tariffLabel: z.string(),
  worksCostRub: z.number().int().nonnegative(),
  customerCommissionPercent: z.number().nonnegative(),
  customerCommissionRub: z.number().int().nonnegative(),
  contractorCommissionPercent: z.number().nonnegative(),
  contractorCommissionRub: z.number().int().nonnegative(),
  customerTotalPayableRub: z.number().int().nonnegative(),
  reservationRequiredRub: z.number().int().nonnegative(),
  contractorNetPayoutRub: z.number().int().nonnegative(),
  metricsRebatePotentialRub: z.number().int().nonnegative(),
  commissionSplitSummary: z.string(),
  payoutTermsSummary: z.string(),
});
export type SafeDealCommissionPreview = z.infer<typeof SafeDealCommissionPreviewSchema>;

export function calculateSafeDealCommissionPreview(
  worksCostRub: number,
): SafeDealCommissionPreview {
  const normalizedCost = Math.max(0, Math.round(worksCostRub));
  const customerCommissionPercent = 5;
  const contractorCommissionPercent = 0;
  const customerCommissionRub = Math.round((normalizedCost * customerCommissionPercent) / 100);
  const contractorCommissionRub = 0;
  const metricsRebatePotentialRub = Math.round(normalizedCost * 0.02);

  return {
    isDemoTariff: true,
    tariffLabel:
      'Демонстрационный тариф сопровождения Ассоциации: 5% с заказчика (до 2% возвращается за подтверждённые метрики), 0% с исполнителя',
    worksCostRub: normalizedCost,
    customerCommissionPercent,
    customerCommissionRub,
    contractorCommissionPercent,
    contractorCommissionRub,
    customerTotalPayableRub: normalizedCost + customerCommissionRub,
    reservationRequiredRub: normalizedCost + customerCommissionRub,
    contractorNetPayoutRub: normalizedCost - contractorCommissionRub,
    metricsRebatePotentialRub,
    commissionSplitSummary:
      'Комиссия за сопровождение безопасной сделки (5%) оплачивается заказчиком сверх стоимости работ; удержания с исполнителя отсутствуют (0%).',
    payoutTermsSummary:
      'Средства перечисляются исполнителю после выполнения условий резервирования и приёмки согласованных этапов/результата работ по регламенту безопасной сделки.',
  };
}

/**
 * Sections 19, 20, 22, 35: Canonical content for Screen 12 (Customer) & Screen 13 (Contractor).
 */
export interface SafeDealSellingBenefit {
  id: string;
  title: string;
  description: string;
}

export const SAFE_DEAL_CUSTOMER_HEADLINE = 'Защитите бюджет и контролируйте результат внедрения';
export const SAFE_DEAL_CUSTOMER_SUBHEADLINE =
  'Проведите проект через безопасную сделку с сопровождением Ассоциации. Зафиксируйте условия сотрудничества, защитите оплату и получите поддержку куратора на ключевых этапах реализации.';

export const SAFE_DEAL_CUSTOMER_BENEFITS: ReadonlyArray<SafeDealSellingBenefit> = [
  {
    id: 'budget_protection',
    title: 'Защита бюджета',
    description:
      'Средства резервируются согласно условиям безопасной сделки и перечисляются исполнителю в соответствии с согласованным порядком приёмки (включая поэтапную оплату).',
  },
  {
    id: 'personal_curator',
    title: 'Персональный куратор',
    description:
      'Ассоциация назначает куратора, который сопровождает ключевые этапы проекта, контролирует соблюдение согласованных условий и помогает при возникновении проблем.',
  },
  {
    id: 'deadline_and_scope_control',
    title: 'Контроль сроков и обязательств',
    description:
      'До начала работ фиксируются стоимость, сроки, объём работ, результат и критерии приёмки. Существенные изменения требуют согласования обеих сторон.',
  },
  {
    id: 'dispute_assistance',
    title: 'Помощь при спорных ситуациях',
    description:
      'Куратор помогает установить обстоятельства спора, проверяет предоставленные материалы и обеспечивает рассмотрение ситуации по утверждённому регламенту.',
  },
  {
    id: 'measurable_result',
    title: 'Измеримый результат внедрения',
    description:
      'До начала реализации фиксируются исходные показатели и цели, а после внедрения оцениваются фактические результаты, экономический эффект и окупаемость.',
  },
  {
    id: 'efficiency_audit',
    title: 'Аудит эффективности внедрения',
    description:
      'После предоставления фактических метрик заказчик получает сравнение исходных, целевых и фактических показателей, оценку окупаемости и рекомендации по дальнейшему улучшению процесса.',
  },
];

export const SAFE_DEAL_CONTRACTOR_HEADLINE =
  'Защитите оплату и превратите проект в подтверждённый кейс';
export const SAFE_DEAL_CONTRACTOR_SUBHEADLINE =
  'Проводите проекты с защитой оплаты, сопровождением куратора и возможностью подтвердить профессиональный результат.';

export const SAFE_DEAL_CONTRACTOR_BENEFITS: ReadonlyArray<SafeDealSellingBenefit> = [
  {
    id: 'payment_protection',
    title: 'Защита оплаты',
    description:
      'Исполнитель приступает к работам после выполнения согласованных условий резервирования средств; оплата перечисляется согласно установленному порядку приёмки.',
  },
  {
    id: 'scope_protection',
    title: 'Защита согласованного объёма работ',
    description:
      'Изменения требований, стоимости и сроков фиксируются. Просрочки по вине заказчика или согласованные переносы не ухудшают репутацию исполнителя.',
  },
  {
    id: 'curator_support',
    title: 'Сопровождение куратора',
    description:
      'Куратор помогает при возникновении разногласий, проверяет обстоятельства спорных ситуаций и контролирует прохождение ключевых этапов.',
  },
  {
    id: 'verified_portfolio',
    title: 'Подтверждённое портфолио',
    description:
      'После завершения безопасной сделки автоматически формируется кейс, подтверждающий факт реализации, стоимость, сроки, приёмку и результаты внедрения.',
  },
  {
    id: 'verified_metrics',
    title: 'Верифицированные метрики',
    description:
      'Возможность подтвердить эффективность решения на основе показателей до и после внедрения (публичное отображение — с разрешения заказчика).',
  },
  {
    id: 'transactional_reputation',
    title: 'Транзакционная репутация',
    description:
      'Завершённые безопасные сделки формируют историю надёжности исполнителя и учитываются в интеллектуальном матчинге (сам факт оплаты комиссии позиции не повышает).',
  },
];

export interface DealFormatComparisonRow {
  criterion: string;
  safeDeal: string;
  externalDeal: string;
}

export const DEAL_FORMAT_COMPARISON_ROWS: ReadonlyArray<DealFormatComparisonRow> = [
  {
    criterion: 'Защита оплаты и резервирование',
    safeDeal: 'Защита оплаты согласно условиям резервирования и порядку приёмки',
    externalDeal: 'Самостоятельная оплата без защиты со стороны платформы',
  },
  {
    criterion: 'Сопровождение куратора Ассоциации',
    safeDeal: 'Персональный куратор на ключевых этапах сделки',
    externalDeal: 'Отсутствие куратора в рамках сделки',
  },
  {
    criterion: 'Критерии приёмки и изменения условий',
    safeDeal: 'Формализованные критерии приёмки, контроль сроков и фиксация изменений',
    externalDeal: 'Самостоятельное заключение договора и контроль реализации',
  },
  {
    criterion: 'Разрешение спорных ситуаций',
    safeDeal: 'Помощь куратора и разбор по утверждённому регламенту',
    externalDeal: 'Самостоятельное разрешение спорных ситуаций',
  },
  {
    criterion: 'Верификация метрик и аудит эффективности',
    safeDeal: 'Верификация метрик «до / после» + аудит эффективности внедрения',
    externalDeal: 'Отсутствие верифицированных платформой метрик и транзакционной репутации',
  },
  {
    criterion: 'Стоимость сопровождения',
    safeDeal: 'Прозрачная комиссия за сопровождение безопасной сделки',
    externalDeal: 'Без комиссии сопровождения сделки на платформе',
  },
];

/**
 * Sections 13–17, 31: Structured Commercial Proposal (КП) with versioning.
 */
export const ProposalStartConditionCodeSchema = z.enum([
  'after_terms_agreed',
  'after_payment_received',
  'after_access_and_materials',
  'after_safe_deal_reservation',
  'custom',
]);
export type ProposalStartConditionCode = z.infer<typeof ProposalStartConditionCodeSchema>;

export const PROPOSAL_START_CONDITION_LABELS: Record<ProposalStartConditionCode, string> = {
  after_terms_agreed: 'После согласования условий',
  after_payment_received: 'После получения оплаты',
  after_access_and_materials: 'После предоставления доступов и материалов',
  after_safe_deal_reservation: 'После резервирования средств для безопасной сделки',
  custom: 'Другое условие',
};

export const AdditionalExpensesStateSchema = z.enum(['none', 'specified', 'unknown']);
export type AdditionalExpensesState = z.infer<typeof AdditionalExpensesStateSchema>;

export const ADDITIONAL_EXPENSES_STATE_LABELS: Record<AdditionalExpensesState, string> = {
  none: 'Расходы отсутствуют',
  specified: 'Расходы указаны',
  unknown: 'Расходы пока неизвестны',
};

export const OneTimeExpenseItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  amountLabel: z.string().trim().min(1).max(160),
});
export type OneTimeExpenseItem = z.infer<typeof OneTimeExpenseItemSchema>;

export const RecurringExpenseItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  amountLabel: z.string().trim().min(1).max(160),
  periodicity: z.string().trim().min(1).max(120),
});
export type RecurringExpenseItem = z.infer<typeof RecurringExpenseItemSchema>;

export const CommercialProposalStatusSchema = z.enum([
  'sent',
  'changes_requested',
  'accepted',
  'rejected',
  'withdrawn',
  'superseded',
]);
export type CommercialProposalStatus = z.infer<typeof CommercialProposalStatusSchema>;

export const COMMERCIAL_PROPOSAL_STATUS_LABELS: Record<CommercialProposalStatus, string> = {
  sent: 'Отправлено',
  changes_requested: 'Требует изменений',
  accepted: 'Принято',
  rejected: 'Отклонено',
  withdrawn: 'Отозвано',
  superseded: 'Заменено новой версией',
};

const AgreementMeasurementSchema = z
  .object({
    name: z.string().trim().min(2).max(180),
    unit: z.string().trim().min(1).max(60),
    direction: z.enum(['increase', 'decrease']),
    baselineValue: z.number().nullable(),
    baselinePlan: z.string().trim().max(500).optional(),
    source: z.string().trim().min(2).max(200),
    method: z.string().trim().min(2).max(400),
    responsibleParty: z.enum(['customer', 'executor']),
    measurementDate: z.string().date(),
  })
  .refine((metric) => metric.baselineValue !== null || Boolean(metric.baselinePlan), {
    path: ['baselinePlan'],
    message: 'Укажите план исходного замера',
  });

export const SafeAgreementTermsSchema = z.object({
  format: z.literal('safe_deal'),
  startDate: z.string().date(),
  stagePlan: z.string().trim().min(1).max(3000),
  responsibility: z.string().trim().min(1).max(2000),
  acceptanceCriteria: z.string().trim().min(4).max(2000),
  payment: z.enum(['on_acceptance', 'by_stage']),
  changePolicy: z.string().trim().min(1).max(2000),
  cancellationPolicy: z.string().trim().min(1).max(2000),
  metrics: z.array(AgreementMeasurementSchema).min(2).max(3),
});
export const CustomerAgreementTermsSchema = z.discriminatedUnion('format', [
  z.object({ format: z.literal('external') }),
  SafeAgreementTermsSchema,
]);
export type CustomerAgreementTerms = z.infer<typeof CustomerAgreementTermsSchema>;

export const CommercialProposalVersionSchema = z.object({
  id: z.string(),
  proposalGroupId: z.string(),
  agreement: CustomerAgreementTermsSchema.optional(),
  proposedByRole: z.enum(['customer', 'executor']).optional(),
  version: z.number().int().positive(),
  sessionId: z.string().uuid(),
  threadId: z.string(),
  contractorId: z.string(),
  contractorName: z.string(),
  customerUserId: z.string().uuid(),
  tzVersion: z.number().int().positive(),
  isTzOutdated: z.boolean(),
  // 4 mandatory fields (Section 14)
  costRub: z.number().int().nonnegative(),
  timelineDays: z.number().int().positive(),
  deliverableSummary: z.string().min(3).max(3000),
  startConditions: z.array(ProposalStartConditionCodeSchema).min(1),
  customStartCondition: z.string().nullable(),
  // Expandable "Additional conditions" block (Section 14)
  proposedApproach: z.string().nullable(),
  additionalExpensesState: AdditionalExpensesStateSchema,
  oneTimeExpenses: z.array(OneTimeExpenseItemSchema),
  recurringExpenses: z.array(RecurringExpenseItemSchema),
  scopeLimitations: z.string().nullable(),
  customerObligations: z.string().nullable(),
  attachmentNames: z.array(z.string()),
  // Preliminary safe-deal calculation (Section 15)
  commissionPreview: SafeDealCommissionPreviewSchema,
  status: CommercialProposalStatusSchema,
  customerFeedback: z.string().nullable(),
  rejectionOrWithdrawReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CommercialProposalVersion = z.infer<typeof CommercialProposalVersionSchema>;

export const CreateCommercialProposalRequestSchema = z.object({
  agreement: CustomerAgreementTermsSchema.optional(),
  expectedVersion: z.number().int().nonnegative().optional(),
  costRub: z.number().int().nonnegative(),
  timelineDays: z.number().int().positive(),
  deliverableSummary: z.string().trim().min(3).max(3000),
  startConditions: z.array(ProposalStartConditionCodeSchema).min(1),
  customStartCondition: z.string().trim().max(500).nullable().optional(),
  proposedApproach: z.string().trim().max(2000).nullable().optional(),
  additionalExpensesState: AdditionalExpensesStateSchema.default('none'),
  oneTimeExpenses: z.array(OneTimeExpenseItemSchema).max(20).default([]),
  recurringExpenses: z.array(RecurringExpenseItemSchema).max(20).default([]),
  scopeLimitations: z.string().trim().max(2000).nullable().optional(),
  customerObligations: z.string().trim().max(2000).nullable().optional(),
  attachmentNames: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
});
export type CreateCommercialProposalRequest = z.infer<typeof CreateCommercialProposalRequestSchema>;

export const CustomerReviewCommercialProposalRequestSchema = z.object({
  action: z.enum(['accept', 'request_changes', 'reject']),
  comment: z.string().trim().max(2000).optional(),
});
export type CustomerReviewCommercialProposalRequest = z.infer<
  typeof CustomerReviewCommercialProposalRequestSchema
>;

export const WithdrawCommercialProposalRequestSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});
export type WithdrawCommercialProposalRequest = z.infer<
  typeof WithdrawCommercialProposalRequestSchema
>;

/**
 * Sections 30 & 32: Unified Interaction Statuses and Collaboration Lifecycle Statuses.
 */
export const InteractionUnifiedStatusSchema = z.enum([
  'sent',
  'discussing',
  'contractor_selected',
  'other_contractor_selected',
  'rejected',
  'withdrawn',
]);
export type InteractionUnifiedStatus = z.infer<typeof InteractionUnifiedStatusSchema>;

export const INTERACTION_UNIFIED_STATUS_LABELS: Record<InteractionUnifiedStatus, string> = {
  sent: 'Отправлено',
  discussing: 'Обсуждается',
  contractor_selected: 'Исполнитель выбран',
  other_contractor_selected: 'Выбран другой исполнитель',
  rejected: 'Отклонено',
  withdrawn: 'Отозвано',
};

export const CollaborationLifecycleStatusSchema = z.enum([
  'negotiating',
  'commercial_terms_accepted',
  'awaiting_format_confirmation',
  'collaboration_agreed',
  'safe_deal_onboarding',
  'external_collaboration_agreed',
  'in_progress',
  'cancelled',
]);
export type CollaborationLifecycleStatus = z.infer<typeof CollaborationLifecycleStatusSchema>;

export const COLLABORATION_LIFECYCLE_STATUS_LABELS: Record<CollaborationLifecycleStatus, string> = {
  negotiating: 'Переговоры',
  commercial_terms_accepted: 'Коммерческие условия приняты',
  awaiting_format_confirmation: 'Ожидает подтверждения формата сделки',
  collaboration_agreed: 'Условия сотрудничества согласованы',
  safe_deal_onboarding: 'Оформление безопасной сделки',
  external_collaboration_agreed: 'Внешнее сотрудничество согласовано',
  in_progress: 'В работе',
  cancelled: 'Отменено',
};

/**
 * Section 34: Next-action indicator (who acts next, what needs confirmation, why blocked).
 */
export const CollaborationNextActionHintSchema = z.object({
  awaitedParty: z.enum(['customer', 'executor', 'both', 'none']),
  summary: z.string(),
  whatToConfirm: z.string().nullable(),
  changedConditionsNote: z.string().nullable(),
  blockedReason: z.string().nullable(),
  requiresCustomerAttention: z.boolean(),
  requiresExecutorAttention: z.boolean(),
});
export type CollaborationNextActionHint = z.infer<typeof CollaborationNextActionHintSchema>;

/**
 * Sections 18–26: Format Negotiation & Bilateral Confirmation State.
 */
export const CollaborationFormatNegotiationSchema = z.object({
  threadId: z.string(),
  sessionId: z.string().uuid(),
  contractorId: z.string(),
  acceptedProposalVersionId: z.string().nullable(),
  acceptedProposalVersion: z.number().int().positive().nullable(),
  tzVersion: z.number().int().positive(),
  allowedDealFormat: AllowedDealFormatSchema,
  safeDealSuggestedByRole: z.enum(['customer', 'executor']).nullable(),
  selectedFormat: CollaborationDealFormatSchema.nullable(),
  customerConfirmedFormat: z.boolean(),
  contractorConfirmedFormat: z.boolean(),
  lifecycleStatus: CollaborationLifecycleStatusSchema,
  linkedDealId: z.string().nullable(),
  externalWorkStartedAt: z.string().nullable(),
  externalWorkCompletedAt: z.string().nullable(),
  externalCompletionRequestedBy: z.enum(['customer', 'executor']).nullable().optional(),
  cancellationReason: z.string().nullable(),
  updatedAt: z.string(),
});
export type CollaborationFormatNegotiation = z.infer<typeof CollaborationFormatNegotiationSchema>;

export const SuggestSafeDealInThreadRequestSchema = z.object({
  note: z.string().trim().max(1000).optional(),
});
export type SuggestSafeDealInThreadRequest = z.infer<typeof SuggestSafeDealInThreadRequestSchema>;

export const CustomerSelectCollaborationFormatRequestSchema = z.object({
  format: CollaborationDealFormatSchema,
  allowExternalOverride: z.boolean().default(false),
  note: z.string().trim().max(1000).optional(),
});
export type CustomerSelectCollaborationFormatRequest = z.infer<
  typeof CustomerSelectCollaborationFormatRequestSchema
>;

export const ContractorRespondCollaborationFormatRequestSchema = z.object({
  action: z.enum(['confirm', 'propose_other_format', 'return_to_negotiation', 'decline']),
  proposedFormat: CollaborationDealFormatSchema.optional(),
  note: z.string().trim().max(1000).optional(),
});
export type ContractorRespondCollaborationFormatRequest = z.infer<
  typeof ContractorRespondCollaborationFormatRequestSchema
>;

export const MarkExternalCollaborationMilestoneRequestSchema = z.object({
  milestone: z.enum(['work_started', 'work_completed', 'request_completion', 'confirm_completion']),
  note: z.string().trim().max(1000).optional(),
});
export type MarkExternalCollaborationMilestoneRequest = z.infer<
  typeof MarkExternalCollaborationMilestoneRequestSchema
>;

export const ReopenAgreementRequestSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
});
export const ResumeProjectSearchRequestSchema = z.object({
  reopenMarketplaceOrder: z.boolean().default(true),
  reason: z.string().trim().max(1000).optional(),
});
export type ResumeProjectSearchRequest = z.infer<typeof ResumeProjectSearchRequestSchema>;

/**
 * Section 36: StatusHistory audit trail.
 */
export const CollaborationStatusHistoryEntrySchema = z.object({
  id: z.string(),
  sessionId: z.string().uuid(),
  threadId: z.string().nullable(),
  contractorId: z.string().nullable(),
  actorUserId: z.string(),
  actorRole: z.enum(['customer', 'executor', 'curator', 'system']),
  actorName: z.string(),
  eventType: z.string(),
  summary: z.string(),
  tzVersion: z.number().int().positive().nullable(),
  proposalVersion: z.number().int().positive().nullable(),
  costRub: z.number().int().nonnegative().nullable(),
  timelineDays: z.number().int().positive().nullable(),
  dealFormat: CollaborationDealFormatSchema.nullable(),
  reason: z.string().nullable(),
  createdAt: z.string(),
});
export type CollaborationStatusHistoryEntry = z.infer<typeof CollaborationStatusHistoryEntrySchema>;

/**
 * Section 11 & 27 (Screen 08): Unified Customer Project Interaction Item («Предложения»).
 */
export const InteractionSourceKindSchema = z.enum(['marketplace_bid', 'personal_invitation']);
export type InteractionSourceKind = z.infer<typeof InteractionSourceKindSchema>;

export const INTERACTION_SOURCE_KIND_LABELS: Record<InteractionSourceKind, string> = {
  marketplace_bid: 'Отклик на бирже',
  personal_invitation: 'Персональное приглашение',
};

export const ProjectInteractionItemSchema = z.object({
  threadId: z.string(),
  sessionId: z.string().uuid(),
  contractorId: z.string(),
  contractorName: z.string(),
  contractorHeadline: z.string(),
  contractorVerificationStatus: ContractorVerificationStatusSchema,
  transactionalReliabilityLevel: TransactionalReliabilityLevelSchema,
  sources: z.array(InteractionSourceKindSchema).min(1),
  bid: OrderBidSchema.nullable(),
  invitation: CollaborationProposalSchema.nullable(),
  hasFullTzAccess: z.boolean(),
  unifiedStatus: InteractionUnifiedStatusSchema,
  terminationReason: z.string().nullable(),
  proposedCostLabel: z.string().nullable(),
  proposedTimelineLabel: z.string().nullable(),
  coverLetter: z.string().nullable(),
  attachedCaseIds: z.array(z.string()),
  activeCommercialProposal: CommercialProposalVersionSchema.nullable(),
  proposalVersions: z.array(CommercialProposalVersionSchema),
  formatNegotiation: CollaborationFormatNegotiationSchema,
  nextAction: CollaborationNextActionHintSchema,
  lastActivityAt: z.string(),
});
export type ProjectInteractionItem = z.infer<typeof ProjectInteractionItemSchema>;

export const ThreadCollaborationStateResponseSchema = z.object({
  threadId: z.string(),
  sessionId: z.string().uuid(),
  projectTitle: z.string(),
  contractorId: z.string(),
  contractorName: z.string(),
  customerDisplayLabel: z.string(),
  currentTzVersion: z.number().int().positive(),
  hasFullTzAccess: z.boolean(),
  allowedDealFormat: AllowedDealFormatSchema,
  activeProposal: CommercialProposalVersionSchema.nullable(),
  proposalVersions: z.array(CommercialProposalVersionSchema),
  formatNegotiation: CollaborationFormatNegotiationSchema,
  nextAction: CollaborationNextActionHintSchema,
  statusHistory: z.array(CollaborationStatusHistoryEntrySchema),
});
export type ThreadCollaborationStateResponse = z.infer<
  typeof ThreadCollaborationStateResponseSchema
>;

export const ProjectCollaborationOverviewResponseSchema = z.object({
  sessionId: z.string().uuid(),
  projectTitle: z.string(),
  currentTzVersion: z.number().int().positive(),
  allowedDealFormat: AllowedDealFormatSchema,
  publicationLifecycle: OrderPublicationLifecycleSchema,
  primaryContractorId: z.string().nullable(),
  activeDealId: z.string().nullable(),
  attentionCount: z.number().int().nonnegative(),
  interactions: z.array(ProjectInteractionItemSchema),
  statusHistory: z.array(CollaborationStatusHistoryEntrySchema),
});
export type ProjectCollaborationOverviewResponse = z.infer<
  typeof ProjectCollaborationOverviewResponseSchema
>;

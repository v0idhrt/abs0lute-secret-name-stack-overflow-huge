import { z } from 'zod';
import {
  BusinessDocumentSchema,
  BusinessProfileSchema,
  BusinessSystemSchema,
  INDUSTRY_DICTIONARY_OPTIONS,
} from './business-profile';
import {
  CONTRACTOR_SERVICE_OPTIONS,
  CONTRACTOR_SOLUTION_TYPE_OPTIONS,
  CONTRACTOR_TECH_STACK_OPTIONS,
} from './contractor';
import {
  AiSuitabilityAssessmentSchema,
  DesiredTimelineSchema,
  DiagnosticAnswerFormatSchema,
  DiagnosticBusinessTaskCardSchema,
  DiagnosticFactSchema,
  DiagnosticQuestionOptionSchema,
  DiagnosticTurnRecordSchema,
  ExpertReviewTriggerReasonSchema,
  ProblemConfirmationProposalSchema,
  RootCauseHypothesisSchema,
  SolutionApproachSchema,
  TechnicalSpecificationSchema,
  YesNoUnknownValueSchema,
} from './diagnostic';
import { BUSINESS_PROCESS_DICTIONARY_OPTIONS } from './reputation-matching';

/**
 * Canonical competency dictionary options reused for ExpertProfile (07.06).
 */
export const EXPERT_COMPETENCY_DICTIONARY_OPTIONS: ReadonlyArray<string> = Array.from(
  new Set([
    ...CONTRACTOR_SERVICE_OPTIONS,
    ...CONTRACTOR_SOLUTION_TYPE_OPTIONS,
    ...BUSINESS_PROCESS_DICTIONARY_OPTIONS,
  ]),
);

export const EXPERT_INDUSTRY_DICTIONARY_OPTIONS: ReadonlyArray<string> =
  INDUSTRY_DICTIONARY_OPTIONS;

export const EXPERT_TECHNOLOGY_DICTIONARY_OPTIONS: ReadonlyArray<string> =
  CONTRACTOR_TECH_STACK_OPTIONS;

/**
 * 07.01 — Inspection subject (Предмет проверки, Multiselect).
 */
export const ExpertInspectionSubjectSchema = z.enum([
  'problem_and_causes',
  'solution',
  'technical_feasibility',
  'economic_feasibility',
  'technical_spec',
  'other',
]);
export type ExpertInspectionSubject = z.infer<typeof ExpertInspectionSubjectSchema>;

export const EXPERT_INSPECTION_SUBJECT_LABELS: Record<ExpertInspectionSubject, string> = {
  problem_and_causes: 'Проблема и причины',
  solution: 'Подбор решения',
  technical_feasibility: 'Техническая осуществимость',
  economic_feasibility: 'Экономическая целесообразность',
  technical_spec: 'Формирование и проверка ТЗ',
  other: 'Другое',
};

/**
 * 07.01 — Origin stage from which customer opened FLOW 07.
 */
export const ExpertRequestOriginStageSchema = z.enum([
  'diagnostic',
  'technical_spec',
  'project_page',
]);
export type ExpertRequestOriginStage = z.infer<typeof ExpertRequestOriginStageSchema>;

export const EXPERT_REQUEST_ORIGIN_STAGE_LABELS: Record<ExpertRequestOriginStage, string> = {
  diagnostic: 'Диагностика и подтверждение проблемы',
  technical_spec: 'Формирование и проверка ТЗ',
  project_page: 'Страница проекта',
};

/**
 * 07.01 — Shared project materials checklist (Передаваемые материалы проекта).
 * Backend strictly gates 07.04 work card access by this checklist.
 */
export const ExpertSharedMaterialKeySchema = z.enum([
  'business_profile',
  'diagnostic_answers',
  'facts_and_hypotheses',
  'solution_and_economics',
  'technical_spec',
  'project_documents',
]);
export type ExpertSharedMaterialKey = z.infer<typeof ExpertSharedMaterialKeySchema>;

export const EXPERT_SHARED_MATERIAL_LABELS: Record<ExpertSharedMaterialKey, string> = {
  business_profile: 'Профиль бизнеса и используемые системы',
  diagnostic_answers: 'Ответы автоматизированной диагностики',
  facts_and_hypotheses: 'Установленные факты и гипотезы причин',
  solution_and_economics: 'Рекомендованное решение и экономическая оценка',
  technical_spec: 'Техническое задание (ТЗ)',
  project_documents: 'Загруженные документы проекта (S3)',
};

export const ALL_EXPERT_SHARED_MATERIAL_KEYS: ReadonlyArray<ExpertSharedMaterialKey> = [
  'business_profile',
  'diagnostic_answers',
  'facts_and_hypotheses',
  'solution_and_economics',
  'technical_spec',
  'project_documents',
];

/**
 * Section 5 — 9 primary statuses of an ExpertRequest.
 */
export const ExpertRequestStatusSchema = z.enum([
  'DRAFT',
  'SUBMITTED',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_FOR_CUSTOMER',
  'CONCLUSION_READY',
  'REVISION_REQUESTED',
  'COMPLETED',
  'CANCELLED',
]);
export type ExpertRequestStatus = z.infer<typeof ExpertRequestStatusSchema>;

export const EXPERT_REQUEST_STATUS_LABELS: Record<ExpertRequestStatus, string> = {
  DRAFT: 'Черновик заявки',
  SUBMITTED: 'Заявка отправлена',
  ASSIGNED: 'Назначен эксперт',
  IN_PROGRESS: 'Эксперт проводит проверку',
  WAITING_FOR_CUSTOMER: 'Запрошены дополнительные сведения',
  CONCLUSION_READY: 'Заключение опубликовано',
  REVISION_REQUESTED: 'Заказчик запросил уточнение',
  COMPLETED: 'Сопровождение завершено',
  CANCELLED: 'Заявка отменена',
};

export const ACTIVE_EXPERT_REQUEST_STATUSES: ReadonlyArray<ExpertRequestStatus> = [
  'DRAFT',
  'SUBMITTED',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_FOR_CUSTOMER',
  'CONCLUSION_READY',
  'REVISION_REQUESTED',
];

export function isExpertRequestActive(status: ExpertRequestStatus): boolean {
  return ACTIVE_EXPERT_REQUEST_STATUSES.includes(status);
}

/**
 * Section 5 — Three separate state axes stored independently from request status:
 * 1) Customer decision on recommendations
 * 2) Conclusion freshness relative to current project materials
 * 3) Service payment status (FLOW 09 integration point)
 */
export const ExpertCustomerDecisionStatusSchema = z.enum([
  'pending',
  'accepted',
  'rejected',
  'clarification_requested',
  'not_applicable',
]);
export type ExpertCustomerDecisionStatus = z.infer<typeof ExpertCustomerDecisionStatusSchema>;

export const EXPERT_CUSTOMER_DECISION_LABELS: Record<ExpertCustomerDecisionStatus, string> = {
  pending: 'Ожидает решения заказчика',
  accepted: 'Рекомендации приняты и применены',
  rejected: 'Рекомендации отклонены заказчиком',
  clarification_requested: 'Запрошено уточнение заключения',
  not_applicable: 'Заключение ещё не опубликовано',
};

export const ExpertConclusionFreshnessSchema = z.enum([
  'not_published',
  'actual',
  'outdated_project_changed',
  'superseded',
  'withdrawn',
]);
export type ExpertConclusionFreshness = z.infer<typeof ExpertConclusionFreshnessSchema>;

export const EXPERT_CONCLUSION_FRESHNESS_LABELS: Record<ExpertConclusionFreshness, string> = {
  not_published: 'Заключение ещё не сформировано',
  actual: 'Заключение актуально для текущей версии проекта',
  outdated_project_changed: 'Проект изменился после проверки (требуется актуализация)',
  superseded: 'Заменено новой версией заключения',
  withdrawn: 'Заключение отозвано экспертом',
};

export const ExpertPaymentStatusSchema = z.enum([
  'not_required_in_draft',
  'deposit_reserved',
  'paid',
  'refunded',
]);
export type ExpertPaymentStatus = z.infer<typeof ExpertPaymentStatusSchema>;

export const EXPERT_PAYMENT_STATUS_LABELS: Record<ExpertPaymentStatus, string> = {
  not_required_in_draft: 'Не зарезервировано (черновик)',
  deposit_reserved: 'Депозит зарезервирован (100% в зачёт эскроу пилота)',
  paid: 'Услуга оплачена',
  refunded: 'Возвращено при отмене',
};

export const ExpertServiceTermsSchema = z.object({
  tariffCode: z.string(),
  priceRub: z.number().int().nonnegative(),
  depositModel: z.literal('refundable_escrow_credit'),
  maxRevisions: z.number().int().positive(),
  slaHours: z.number().int().positive(),
  termsSummary: z.string(),
  termsAccepted: z.boolean(),
});
export type ExpertServiceTerms = z.infer<typeof ExpertServiceTermsSchema>;

export const DEFAULT_FLOW09_EXPERT_SERVICE_TERMS: Omit<ExpertServiceTerms, 'termsAccepted'> = {
  tariffCode: 'flow09_expert_support_mvp',
  priceRub: 5000,
  depositModel: 'refundable_escrow_credit',
  maxRevisions: 2,
  slaHours: 48,
  termsSummary:
    'Возвратный депозит 5 000 ₽ на 100% засчитывается в счёт эскроу безопасной сделки при выборе подрядчика (условия FLOW 09, до 2 уточнений, ориентировочный срок — 48 ч).',
};

/**
 * Universal material reference (S3 BusinessDocument and/or external link).
 */
export const ExpertMaterialRefSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().trim().min(1).max(240),
  documentId: z.string().uuid().nullable().optional(),
  fileName: z.string().max(240).nullable().optional(),
  url: z.string().trim().max(500).nullable().optional(),
});
export type ExpertMaterialRef = z.infer<typeof ExpertMaterialRefSchema>;

/**
 * 07.06 — ExpertProfile (Профиль эксперта).
 */
export const ExpertAvailabilitySchema = z.enum(['available', 'limited', 'unavailable']);
export type ExpertAvailability = z.infer<typeof ExpertAvailabilitySchema>;

export const EXPERT_AVAILABILITY_LABELS: Record<ExpertAvailability, string> = {
  available: 'Доступен для назначения',
  limited: 'Ограниченная загрузка',
  unavailable: 'Временно недоступен',
};

export const ExpertAdmissionStatusSchema = z.enum(['pending', 'admitted', 'suspended', 'revoked']);
export type ExpertAdmissionStatus = z.infer<typeof ExpertAdmissionStatusSchema>;

export const EXPERT_ADMISSION_STATUS_LABELS: Record<ExpertAdmissionStatus, string> = {
  pending: 'На рассмотрении Ассоциации',
  admitted: 'Допущен Ассоциацией',
  suspended: 'Допуск приостановлен',
  revoked: 'Допуск отозван',
};

export const ExpertProfileSchema = z.object({
  userId: z.string().uuid(),
  fullName: z.string(),
  email: z.string().email(),
  phone: z.string().nullable().optional(),
  headline: z.string().max(200),
  experienceDescription: z.string().min(10).max(4000),
  competencies: z.array(z.string().min(1).max(160)).min(1).max(40),
  industryExperience: z.array(z.string().min(1).max(160)).max(30),
  technologyExperience: z.array(z.string().min(1).max(160)).max(40),
  supportingMaterials: z.array(ExpertMaterialRefSchema).max(20),
  availability: ExpertAvailabilitySchema,
  admissionStatus: ExpertAdmissionStatusSchema,
  activeRequestsCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ExpertProfile = z.infer<typeof ExpertProfileSchema>;

export const ExpertPublicCardSchema = ExpertProfileSchema.pick({
  userId: true,
  fullName: true,
  headline: true,
  experienceDescription: true,
  competencies: true,
  industryExperience: true,
  technologyExperience: true,
  availability: true,
  admissionStatus: true,
  activeRequestsCount: true,
});
export type ExpertPublicCard = z.infer<typeof ExpertPublicCardSchema>;

export const UpdateMyExpertProfileRequestSchema = z.object({
  headline: z.string().trim().min(2).max(200).optional(),
  experienceDescription: z.string().trim().min(10).max(4000),
  competencies: z.array(z.string().trim().min(1).max(160)).min(1).max(40),
  industryExperience: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
  technologyExperience: z.array(z.string().trim().min(1).max(160)).max(40).default([]),
  supportingMaterials: z.array(ExpertMaterialRefSchema).max(20).default([]),
  availability: ExpertAvailabilitySchema,
});
export type UpdateMyExpertProfileRequest = z.infer<typeof UpdateMyExpertProfileRequestSchema>;

export const ManageExpertAdmissionRequestSchema = z.object({
  admissionStatus: ExpertAdmissionStatusSchema,
  availability: ExpertAvailabilitySchema.optional(),
  note: z.string().trim().max(1000).optional(),
});
export type ManageExpertAdmissionRequest = z.infer<typeof ManageExpertAdmissionRequestSchema>;

/**
 * 07.04 — Expert Work Card section review fields.
 */
export const ExpertSectionReviewTargetSchema = z.enum([
  'problem_and_causes',
  'facts_and_hypotheses',
  'solution',
  'economics',
  'technical_requirements',
  'technical_spec',
]);
export type ExpertSectionReviewTarget = z.infer<typeof ExpertSectionReviewTargetSchema>;

export const EXPERT_SECTION_REVIEW_TARGET_LABELS: Record<ExpertSectionReviewTarget, string> = {
  problem_and_causes: 'Проблема и причины',
  facts_and_hypotheses: 'Установленные факты и гипотезы',
  solution: 'Подбор решения и роль ИИ',
  economics: 'Экономическая оценка и сроки',
  technical_requirements: 'Технические требования и ограничения',
  technical_spec: 'Техническое задание в целом',
};

export const ExpertSectionReviewVerdictSchema = z.enum([
  'correct',
  'changes_required',
  'insufficient_data',
  'not_applicable',
]);
export type ExpertSectionReviewVerdict = z.infer<typeof ExpertSectionReviewVerdictSchema>;

export const EXPERT_SECTION_REVIEW_VERDICT_LABELS: Record<ExpertSectionReviewVerdict, string> = {
  correct: 'Корректно',
  changes_required: 'Требуется изменение',
  insufficient_data: 'Недостаточно данных',
  not_applicable: 'Не применимо',
};

export const ExpertSectionReviewSchema = z.object({
  section: ExpertSectionReviewTargetSchema,
  verdict: ExpertSectionReviewVerdictSchema,
  rationale: z.string().trim().min(3).max(2000),
  proposedChangeSummary: z.string().trim().max(2000).nullable().optional(),
  missingInformation: z.string().trim().max(2000).nullable().optional(),
  risksAndConstraints: z.string().trim().max(2000).nullable().optional(),
});
export type ExpertSectionReview = z.infer<typeof ExpertSectionReviewSchema>;

/**
 * 07.05 & Section 4 — Cascade Recalculation & Proposed Changes.
 */
export const ExpertCascadeTargetSchema = z.enum([
  'problem_or_causes',
  'solution',
  'economic_assumptions',
  'technical_requirements',
]);
export type ExpertCascadeTarget = z.infer<typeof ExpertCascadeTargetSchema>;

export const EXPERT_CASCADE_TARGET_LABELS: Record<ExpertCascadeTarget, string> = {
  problem_or_causes: 'Проблема или причины (пересмотр решения, экономики и ТЗ)',
  solution: 'Решение (пересмотр экономики и ТЗ)',
  economic_assumptions: 'Экономические предположения (пересмотр расчётов и зависимых требований)',
  technical_requirements: 'Технические требования (пересмотр ТЗ)',
};

export const ExpertRecalculatedDomainSchema = z.enum([
  'problem_and_causes',
  'solution',
  'economics',
  'technical_spec',
  'matching_invalidated',
]);
export type ExpertRecalculatedDomain = z.infer<typeof ExpertRecalculatedDomainSchema>;

export const EXPERT_RECALCULATED_DOMAIN_LABELS: Record<ExpertRecalculatedDomain, string> = {
  problem_and_causes: 'Формулировка проблемы и причин',
  solution: 'Класс решения и необходимость ИИ',
  economics: 'Экономические параметры и сроки',
  technical_spec: 'Техническое задание (новая версия)',
  matching_invalidated: 'Подбор подрядчиков помечен на пересчёт',
};

export const ExpertChangeCriticalitySchema = z.enum(['critical', 'major', 'minor']);
export type ExpertChangeCriticality = z.infer<typeof ExpertChangeCriticalitySchema>;

export const EXPERT_CHANGE_CRITICALITY_LABELS: Record<ExpertChangeCriticality, string> = {
  critical: 'Критично (блокирует корректное внедрение)',
  major: 'Существенно (влияет на ТЗ, бюджет или матчинг)',
  minor: 'Рекомендательно (улучшение точности)',
};

export const ExpertStructuredPatchSchema = z.object({
  confirmedProblem: z.string().trim().min(5).max(2000).optional(),
  rootCauses: z.array(z.string().trim().min(3).max(500)).min(1).max(10).optional(),
  expectedOutcome: z.string().trim().min(5).max(1000).optional(),
  recommendedApproach: SolutionApproachSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  addedConstraint: z.string().trim().min(3).max(500).optional(),
  technicalRequirementNote: z.string().trim().min(3).max(2000).optional(),
});
export type ExpertStructuredPatch = z.infer<typeof ExpertStructuredPatchSchema>;

export const ExpertProposedChangeSchema = z.object({
  id: z.string().min(1).max(120),
  targetSection: ExpertCascadeTargetSchema,
  originalValue: z.string().trim().min(1).max(2000),
  newValue: z.string().trim().min(1).max(2000),
  rationale: z.string().trim().min(3).max(2000),
  criticality: ExpertChangeCriticalitySchema,
  structuredPatch: ExpertStructuredPatchSchema.optional(),
});
export type ExpertProposedChange = z.infer<typeof ExpertProposedChangeSchema>;

/**
 * 07.05 — ExpertConclusion (Экспертное заключение).
 */
export const ExpertOverallResultSchema = z.enum([
  'materials_correct',
  'changes_required',
  'insufficient_data',
  'implementation_not_recommended',
]);
export type ExpertOverallResult = z.infer<typeof ExpertOverallResultSchema>;

export const EXPERT_OVERALL_RESULT_LABELS: Record<ExpertOverallResult, string> = {
  materials_correct: 'Материалы корректны',
  changes_required: 'Требуются изменения',
  insufficient_data: 'Недостаточно данных',
  implementation_not_recommended: 'Внедрение не рекомендуется',
};

export const ExpertConclusionPublicationStatusSchema = z.enum([
  'published',
  'superseded',
  'withdrawn',
]);
export type ExpertConclusionPublicationStatus = z.infer<
  typeof ExpertConclusionPublicationStatusSchema
>;

export const ExpertProjectSnapshotVersionSchema = z.object({
  sessionStatus: z.enum(['questioning', 'awaiting_confirmation', 'completed']),
  proposalRevision: z.number().int().nonnegative(),
  tzVersion: z.number().int().positive().nullable(),
  tzApprovedAt: z.string().nullable(),
  turnsCount: z.number().int().nonnegative(),
  capturedAt: z.string(),
});
export type ExpertProjectSnapshotVersion = z.infer<typeof ExpertProjectSnapshotVersionSchema>;

export const ExpertConclusionSchema = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  expertUserId: z.string().uuid(),
  expertName: z.string(),
  version: z.number().int().positive(),
  publicationStatus: ExpertConclusionPublicationStatusSchema,
  overallResult: ExpertOverallResultSchema,
  shortSummary: z.string(),
  reviewedSections: z.array(ExpertSectionReviewSchema).min(1),
  identifiedProblems: z.array(z.string()),
  proposedChanges: z.array(ExpertProposedChangeSchema),
  alternativeSolutions: z.array(z.string()),
  risksAndConstraints: z.array(z.string()),
  missingData: z.array(z.string()),
  nextActions: z.string(),
  additionalMaterials: z.array(ExpertMaterialRefSchema),
  reviewedSnapshotVersion: ExpertProjectSnapshotVersionSchema,
  freshness: ExpertConclusionFreshnessSchema,
  customerDecision: ExpertCustomerDecisionStatusSchema,
  customerDecisionNote: z.string().nullable(),
  appliedAt: z.string().nullable(),
  appliedResultTzVersion: z.number().int().positive().nullable(),
  recalculatedDomains: z.array(ExpertRecalculatedDomainSchema),
  addedToRagCaseId: z.string().nullable().optional(),
  publishedAt: z.string(),
  withdrawnAt: z.string().nullable(),
});
export type ExpertConclusion = z.infer<typeof ExpertConclusionSchema>;

/**
 * 07.02 & 07.04 — ExpertQuestion (Уточняющие вопросы с переиспользованием форматов диагностики).
 */
export const ExpertQuestionStatusSchema = z.enum(['open', 'answered', 'cancelled']);
export type ExpertQuestionStatus = z.infer<typeof ExpertQuestionStatusSchema>;

export const ExpertQuestionSchema = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  expertUserId: z.string().uuid(),
  expertName: z.string(),
  targetSection: ExpertSectionReviewTargetSchema,
  questionText: z.string().min(3).max(2000),
  answerFormat: DiagnosticAnswerFormatSchema,
  options: z.array(DiagnosticQuestionOptionSchema),
  answerDisplay: z.string().nullable(),
  answerText: z.string().nullable(),
  selectedOptionIds: z.array(z.string()),
  numberValue: z.number().nullable(),
  rangeMin: z.number().nullable(),
  rangeMax: z.number().nullable(),
  yesNoValue: YesNoUnknownValueSchema.nullable(),
  isUnknownAnswer: z.boolean(),
  attachments: z.array(ExpertMaterialRefSchema),
  status: ExpertQuestionStatusSchema,
  createdAt: z.string(),
  answeredAt: z.string().nullable(),
});
export type ExpertQuestion = z.infer<typeof ExpertQuestionSchema>;

/**
 * Messages inside an ExpertRequest (07.02 «Написать эксперту» & 07.08 «Сообщения»).
 */
export const ExpertMessageSenderRoleSchema = z.enum([
  'customer',
  'expert',
  'association',
  'system',
]);
export type ExpertMessageSenderRole = z.infer<typeof ExpertMessageSenderRoleSchema>;

export const ExpertRequestMessageSchema = z.object({
  id: z.string(),
  requestId: z.string().uuid(),
  senderUserId: z.string(),
  senderRole: ExpertMessageSenderRoleSchema,
  senderName: z.string(),
  body: z.string().min(1).max(4000),
  attachments: z.array(ExpertMaterialRefSchema),
  createdAt: z.string(),
});
export type ExpertRequestMessage = z.infer<typeof ExpertRequestMessageSchema>;

/**
 * Return stage hint when customer completes/applies expert recommendations (Section 2 & 9).
 */
export const ExpertReturnFlowStageSchema = z.enum([
  'diagnostic_questioning',
  'diagnostic_confirmation',
  'technical_spec_review',
  'contractor_matching',
]);
export type ExpertReturnFlowStage = z.infer<typeof ExpertReturnFlowStageSchema>;

export const EXPERT_RETURN_FLOW_STAGE_LABELS: Record<ExpertReturnFlowStage, string> = {
  diagnostic_questioning: 'Диагностика (уточняющие вопросы)',
  diagnostic_confirmation: 'Результаты диагностики и подтверждение проблемы',
  technical_spec_review: 'Проверка и утверждение обновлённого ТЗ',
  contractor_matching: 'Подбор подрядчиков',
};

/**
 * Full ExpertRequest DTO (07.01, 07.02, 07.03, 07.04).
 */
export const ExpertRequestSchema = z.object({
  id: z.string().uuid(),
  requestNumber: z.string(),
  sessionId: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  businessRequestId: z.string().uuid(),
  customerUserId: z.string().uuid(),
  customerCompanyName: z.string(),
  projectTitle: z.string(),
  industry: z.string(),
  originStage: ExpertRequestOriginStageSchema,
  aiTriggerReason: ExpertReviewTriggerReasonSchema.nullable(),
  inspectionSubjects: z.array(ExpertInspectionSubjectSchema).min(1),
  reason: z.string(),
  additionalQuestion: z.string().nullable(),
  additionalMaterials: z.array(ExpertMaterialRefSchema),
  sharedMaterialsChecklist: z.array(ExpertSharedMaterialKeySchema).min(1),
  dataTransferConsent: z.boolean(),
  serviceTerms: ExpertServiceTermsSchema,
  status: ExpertRequestStatusSchema,
  customerDecision: ExpertCustomerDecisionStatusSchema,
  conclusionFreshness: ExpertConclusionFreshnessSchema,
  paymentStatus: ExpertPaymentStatusSchema,
  assignedExpertUserId: z.string().uuid().nullable(),
  assignedExpert: ExpertPublicCardSchema.nullable(),
  dueDate: z.string().nullable(),
  conflictOfInterestConfirmed: z.boolean(),
  revisionsUsed: z.number().int().nonnegative(),
  unavailableNotice: z.string().nullable(),
  reassignmentReason: z.string().nullable(),
  shareConclusionWithContractors: z.boolean(),
  hasActiveConcludedDeal: z.boolean(),
  submittedSnapshotVersion: ExpertProjectSnapshotVersionSchema,
  currentProjectSnapshotVersion: ExpertProjectSnapshotVersionSchema,
  questions: z.array(ExpertQuestionSchema),
  conclusions: z.array(ExpertConclusionSchema),
  latestConclusion: ExpertConclusionSchema.nullable(),
  messages: z.array(ExpertRequestMessageSchema),
  recommendedReturnStage: ExpertReturnFlowStageSchema,
  submittedAt: z.string().nullable(),
  assignedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ExpertRequest = z.infer<typeof ExpertRequestSchema>;

/**
 * 07.03 — Queue summary row for Expert & Association staff.
 */
export const ExpertRequestQueueItemSchema = z.object({
  id: z.string().uuid(),
  requestNumber: z.string(),
  sessionId: z.string().uuid(),
  projectTitle: z.string(),
  customerCompanyName: z.string(),
  industry: z.string(),
  inspectionSubjects: z.array(ExpertInspectionSubjectSchema),
  reason: z.string(),
  status: ExpertRequestStatusSchema,
  conclusionFreshness: ExpertConclusionFreshnessSchema,
  assignedExpertUserId: z.string().uuid().nullable(),
  assignedExpertName: z.string().nullable(),
  openQuestionsCount: z.number().int().nonnegative(),
  unreadMessagesCount: z.number().int().nonnegative(),
  submittedAt: z.string().nullable(),
  dueDate: z.string().nullable(),
  updatedAt: z.string(),
});
export type ExpertRequestQueueItem = z.infer<typeof ExpertRequestQueueItemSchema>;

/**
 * 07.04 — Redacted project materials strictly gated by `sharedMaterialsChecklist`.
 */
export const ExpertAllowedProjectMaterialsSchema = z.object({
  permittedKeys: z.array(ExpertSharedMaterialKeySchema),
  redactedKeys: z.array(ExpertSharedMaterialKeySchema),
  aiMaterialsSummary: z.string(),
  businessProfile: z
    .object({
      profile: BusinessProfileSchema,
      systems: z.array(BusinessSystemSchema),
    })
    .nullable(),
  diagnosticAnswers: z
    .object({
      rawQuery: z.string(),
      turns: z.array(DiagnosticTurnRecordSchema),
    })
    .nullable(),
  factsAndHypotheses: z
    .object({
      facts: z.array(DiagnosticFactSchema),
      hypotheses: z.array(RootCauseHypothesisSchema),
      problemProposal: ProblemConfirmationProposalSchema.nullable(),
      taskCard: DiagnosticBusinessTaskCardSchema.nullable(),
    })
    .nullable(),
  solutionAndEconomics: z
    .object({
      aiAssessment: AiSuitabilityAssessmentSchema.nullable(),
      proposedSolution: SolutionApproachSchema.nullable(),
      desiredTimeline: DesiredTimelineSchema.nullable(),
      definedBudgetRub: z.number().int().nonnegative().nullable(),
      estimatedBudgetFormatted: z.string().nullable(),
    })
    .nullable(),
  technicalSpec: TechnicalSpecificationSchema.nullable(),
  projectDocuments: z.array(BusinessDocumentSchema).nullable(),
});
export type ExpertAllowedProjectMaterials = z.infer<typeof ExpertAllowedProjectMaterialsSchema>;

export const ExpertWorkCardResponseSchema = z.object({
  request: ExpertRequestSchema,
  allowedMaterials: ExpertAllowedProjectMaterialsSchema,
  sectionReviewsDraft: z.array(ExpertSectionReviewSchema),
});
export type ExpertWorkCardResponse = z.infer<typeof ExpertWorkCardResponseSchema>;

/**
 * Request & Response payloads for FLOW 07 HTTP endpoints.
 */
export const CreateOrUpdateExpertRequestInputSchema = z.object({
  sessionId: z.string().uuid(),
  originStage: ExpertRequestOriginStageSchema.default('project_page'),
  aiTriggerReason: ExpertReviewTriggerReasonSchema.nullable().optional(),
  inspectionSubjects: z.array(ExpertInspectionSubjectSchema).min(1),
  reason: z.string().trim().min(5).max(4000),
  additionalQuestion: z.string().trim().max(2000).nullable().optional(),
  additionalMaterials: z.array(ExpertMaterialRefSchema).max(15).default([]),
  sharedMaterialsChecklist: z.array(ExpertSharedMaterialKeySchema).min(1),
  dataTransferConsent: z.boolean(),
  acceptServiceTerms: z.boolean().default(true),
  submitImmediately: z.boolean().default(true),
});
export type CreateOrUpdateExpertRequestInput = z.infer<
  typeof CreateOrUpdateExpertRequestInputSchema
>;

export const CreateOrOpenExpertRequestResponseSchema = z.object({
  request: ExpertRequestSchema,
  reusedExistingActiveRequest: z.boolean(),
});
export type CreateOrOpenExpertRequestResponse = z.infer<
  typeof CreateOrOpenExpertRequestResponseSchema
>;

export const ListProjectExpertRequestsResponseSchema = z.object({
  activeRequest: ExpertRequestSchema.nullable(),
  history: z.array(ExpertRequestSchema),
  prefillSuggestion: z.object({
    recommendedBySystem: z.boolean(),
    aiTriggerReason: ExpertReviewTriggerReasonSchema.nullable(),
    suggestedReason: z.string(),
    suggestedSubjects: z.array(ExpertInspectionSubjectSchema),
    serviceTerms: ExpertServiceTermsSchema.omit({ termsAccepted: true }),
    hasActiveConcludedDeal: z.boolean(),
  }),
});
export type ListProjectExpertRequestsResponse = z.infer<
  typeof ListProjectExpertRequestsResponseSchema
>;

export const AddExpertRequestMaterialsInputSchema = z.object({
  materials: z.array(ExpertMaterialRefSchema).min(1).max(15),
  comment: z.string().trim().max(2000).optional(),
});
export type AddExpertRequestMaterialsInput = z.infer<typeof AddExpertRequestMaterialsInputSchema>;

export const AnswerExpertQuestionInputSchema = z.object({
  answerText: z.string().trim().max(2000).optional(),
  selectedOptionIds: z.array(z.string().min(1).max(120)).max(20).optional(),
  numberValue: z.number().optional(),
  rangeMin: z.number().optional(),
  rangeMax: z.number().optional(),
  yesNoValue: YesNoUnknownValueSchema.optional(),
  isUnknownAnswer: z.boolean().default(false),
  attachments: z.array(ExpertMaterialRefSchema).max(10).default([]),
});
export type AnswerExpertQuestionInput = z.infer<typeof AnswerExpertQuestionInputSchema>;

export const CreateExpertQuestionsInputSchema = z.object({
  questions: z
    .array(
      z.object({
        targetSection: ExpertSectionReviewTargetSchema,
        questionText: z.string().trim().min(3).max(2000),
        answerFormat: DiagnosticAnswerFormatSchema.default('free_text'),
        options: z.array(DiagnosticQuestionOptionSchema).max(20).default([]),
      }),
    )
    .min(1)
    .max(10),
});
export type CreateExpertQuestionsInput = z.infer<typeof CreateExpertQuestionsInputSchema>;

export const SaveExpertWorkDraftInputSchema = z.object({
  conflictOfInterestConfirmed: z.boolean().optional(),
  sectionReviewsDraft: z.array(ExpertSectionReviewSchema).max(12),
});
export type SaveExpertWorkDraftInput = z.infer<typeof SaveExpertWorkDraftInputSchema>;

export const PublishExpertConclusionInputSchema = z.object({
  overallResult: ExpertOverallResultSchema,
  shortSummary: z.string().trim().min(10).max(4000),
  reviewedSections: z.array(ExpertSectionReviewSchema).min(1).max(12),
  identifiedProblems: z.array(z.string().trim().min(2).max(1000)).max(20).default([]),
  proposedChanges: z.array(ExpertProposedChangeSchema).max(20).default([]),
  alternativeSolutions: z.array(z.string().trim().min(2).max(1000)).max(10).default([]),
  risksAndConstraints: z.array(z.string().trim().min(2).max(1000)).max(20).default([]),
  missingData: z.array(z.string().trim().min(2).max(1000)).max(20).default([]),
  nextActions: z.string().trim().min(5).max(3000),
  additionalMaterials: z.array(ExpertMaterialRefSchema).max(15).default([]),
});
export type PublishExpertConclusionInput = z.infer<typeof PublishExpertConclusionInputSchema>;

export const WithdrawExpertConclusionInputSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});
export type WithdrawExpertConclusionInput = z.infer<typeof WithdrawExpertConclusionInputSchema>;

export const ReturnExpertRequestToQueueInputSchema = z.object({
  reasonType: z.enum(['expert_declined', 'conflict_of_interest', 'reassignment_needed']),
  comment: z.string().trim().min(3).max(1000),
});
export type ReturnExpertRequestToQueueInput = z.infer<typeof ReturnExpertRequestToQueueInputSchema>;

export const AssignExpertRequestInputSchema = z.object({
  expertUserId: z.string().uuid(),
  dueDate: z.string().optional(),
  note: z.string().trim().max(1000).optional(),
});
export type AssignExpertRequestInput = z.infer<typeof AssignExpertRequestInputSchema>;

export const MarkExpertUnavailableInputSchema = z.object({
  notice: z
    .string()
    .trim()
    .min(5)
    .max(1000)
    .default(
      'В настоящий момент нет свободного профильного специалиста Ассоциации по выбранной тематике. Проект сохранён — вы можете продолжить основной флоу самостоятельно или обратиться позже.',
    ),
});
export type MarkExpertUnavailableInput = z.infer<typeof MarkExpertUnavailableInputSchema>;

export const CustomerConclusionDecisionInputSchema = z.object({
  decision: z.enum(['accept', 'reject', 'request_revision', 'complete']),
  note: z.string().trim().max(2000).optional(),
});
export type CustomerConclusionDecisionInput = z.infer<typeof CustomerConclusionDecisionInputSchema>;

export const CustomerConclusionDecisionResponseSchema = z.object({
  request: ExpertRequestSchema,
  recalculatedDomains: z.array(ExpertRecalculatedDomainSchema),
  returnStage: ExpertReturnFlowStageSchema,
  updatedTzVersion: z.number().int().positive().nullable(),
});
export type CustomerConclusionDecisionResponse = z.infer<
  typeof CustomerConclusionDecisionResponseSchema
>;

export const UpdateContractorConclusionSharingInputSchema = z.object({
  shareConclusionWithContractors: z.boolean(),
});
export type UpdateContractorConclusionSharingInput = z.infer<
  typeof UpdateContractorConclusionSharingInputSchema
>;

export const SendExpertMessageInputSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  attachments: z.array(ExpertMaterialRefSchema).max(10).default([]),
});
export type SendExpertMessageInput = z.infer<typeof SendExpertMessageInputSchema>;

export const CancelExpertRequestInputSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});
export type CancelExpertRequestInput = z.infer<typeof CancelExpertRequestInputSchema>;

export const ExpertQueueDueFilterSchema = z.enum(['all', 'overdue', 'due_48h', 'no_due_date']);
export type ExpertQueueDueFilter = z.infer<typeof ExpertQueueDueFilterSchema>;

export const ListExpertQueueQuerySchema = z.object({
  status: ExpertRequestStatusSchema.optional(),
  subject: ExpertInspectionSubjectSchema.optional(),
  dueFilter: ExpertQueueDueFilterSchema.optional(),
  expertUserId: z.string().optional(),
});
export type ListExpertQueueQuery = z.infer<typeof ListExpertQueueQuerySchema>;

export const ListExpertQueueResponseSchema = z.object({
  items: z.array(ExpertRequestQueueItemSchema),
  experts: z.array(ExpertProfileSchema),
});
export type ListExpertQueueResponse = z.infer<typeof ListExpertQueueResponseSchema>;

export const ExpertMessagesFeedItemSchema = z.object({
  requestId: z.string().uuid(),
  requestNumber: z.string(),
  projectTitle: z.string(),
  customerCompanyName: z.string(),
  status: ExpertRequestStatusSchema,
  lastMessage: ExpertRequestMessageSchema.nullable(),
  messagesCount: z.number().int().nonnegative(),
  openQuestionsCount: z.number().int().nonnegative(),
  updatedAt: z.string(),
});
export type ExpertMessagesFeedItem = z.infer<typeof ExpertMessagesFeedItemSchema>;

export const ExpertMessagesFeedResponseSchema = z.object({
  threads: z.array(ExpertMessagesFeedItemSchema),
});
export type ExpertMessagesFeedResponse = z.infer<typeof ExpertMessagesFeedResponseSchema>;

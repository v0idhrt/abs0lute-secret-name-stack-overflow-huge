import { z } from 'zod';
import {
  CustomerCompanyContextSchema,
  EmployeeRangeSchema,
  RequestTypeSchema,
  SystemCategorySchema,
  SystemUsageStatusSchema,
  UpdateCustomerCompanySchema,
} from './business-profile';

export const DiagnosticFunctionL0Schema = z.enum([
  'sales_and_marketing',
  'customer_support',
  'operations_and_logistics',
  'finance_and_documents',
  'procurement_and_supply',
  'hr_and_knowledge',
  'it_and_analytics',
  'cross_functional',
]);
export type DiagnosticFunctionL0 = z.infer<typeof DiagnosticFunctionL0Schema>;

export const DIAGNOSTIC_FUNCTION_L0_LABELS: Record<DiagnosticFunctionL0, string> = {
  sales_and_marketing: 'Продажи и маркетинг',
  customer_support: 'Клиентский сервис и поддержка',
  operations_and_logistics: 'Операции, склад и логистика',
  finance_and_documents: 'Финансы, бухгалтерия и документооборот',
  procurement_and_supply: 'Закупки и управление запасами',
  hr_and_knowledge: 'HR, обучение и база знаний',
  it_and_analytics: 'ИТ-интеграции и управленческая аналитика',
  cross_functional: 'Кросс-функциональные процессы и управление',
};

export const DiagnosticWorkTypeSchema = z.enum([
  'data_entry_and_sync',
  'classification_and_routing',
  'document_processing_and_verification',
  'search_and_consultation',
  'quality_and_sla_monitoring',
  'forecasting_and_planning',
  'content_and_offer_generation',
  'process_orchestration',
]);
export type DiagnosticWorkType = z.infer<typeof DiagnosticWorkTypeSchema>;

export const DIAGNOSTIC_WORK_TYPE_LABELS: Record<DiagnosticWorkType, string> = {
  data_entry_and_sync: 'Ручной ввод и перенос данных между системами',
  classification_and_routing: 'Классификация и маршрутизация обращений',
  document_processing_and_verification: 'Разбор, сверка и проверка документов / ТЗ',
  search_and_consultation: 'Поиск информации и ответы по базе знаний',
  quality_and_sla_monitoring: 'Контроль качества коммуникаций и соблюдения SLA',
  forecasting_and_planning: 'Прогнозирование спроса, запасов или загрузки',
  content_and_offer_generation: 'Подготовка КП, спецификаций и отчётов',
  process_orchestration: 'Оркестрация этапов процесса и согласований',
};

export const DiagnosticClassificationSchema = z.object({
  industry: z.string(),
  businessFunctionL0: DiagnosticFunctionL0Schema,
  processFamilyL1: z.string(),
  specificProcessL2: z.string(),
  workType: DiagnosticWorkTypeSchema,
  businessObject: z.string(),
  symptomSummary: z.array(z.string()),
  assumedGoal: z.string(),
  confidence: z.number().min(0).max(1),
});
export type DiagnosticClassification = z.infer<typeof DiagnosticClassificationSchema>;

export const DiagnosticAnswerFormatSchema = z.enum([
  'free_text',
  'single_choice',
  'multi_choice',
  'number_or_range',
  'yes_no_unknown',
  'file_upload',
]);
export type DiagnosticAnswerFormat = z.infer<typeof DiagnosticAnswerFormatSchema>;

export const YesNoUnknownValueSchema = z.enum(['yes', 'no', 'unknown']);
export type YesNoUnknownValue = z.infer<typeof YesNoUnknownValueSchema>;

export const DiagnosticQuestionOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
});
export type DiagnosticQuestionOption = z.infer<typeof DiagnosticQuestionOptionSchema>;

export const DiagnosticNumberConfigSchema = z.object({
  unit: z.string(),
  min: z.number().optional(),
  max: z.number().optional(),
  placeholder: z.string().optional(),
  allowRange: z.boolean(),
});
export type DiagnosticNumberConfig = z.infer<typeof DiagnosticNumberConfigSchema>;

export const DiagnosticQuestionPhaseSchema = z.enum(['knockout', 'enrichment']);
export type DiagnosticQuestionPhase = z.infer<typeof DiagnosticQuestionPhaseSchema>;

export const DIAGNOSTIC_QUESTION_PHASE_LABELS: Record<DiagnosticQuestionPhase, string> = {
  knockout: 'Фаза 1: Вопрос на отсев (фильтрация классов решений)',
  enrichment: 'Фаза 2: Детализация признаков ТЗ',
};

export const DiagnosticQuestionSchema = z.object({
  id: z.string(),
  slotKey: z.string(),
  scenarioId: z.string(),
  moduleId: z.string().nullable(),
  title: z.string(),
  rationale: z.string(),
  answerFormat: DiagnosticAnswerFormatSchema,
  options: z.array(DiagnosticQuestionOptionSchema),
  numberConfig: DiagnosticNumberConfigSchema.nullable(),
  allowSkip: z.boolean(),
  phase: DiagnosticQuestionPhaseSchema.optional(),
});
export type DiagnosticQuestion = z.infer<typeof DiagnosticQuestionSchema>;

export const DiagnosticFactSourceSchema = z.enum([
  'business_profile',
  'initial_query',
  'answer',
  'document',
  'website',
]);
export type DiagnosticFactSource = z.infer<typeof DiagnosticFactSourceSchema>;

export const DiagnosticSymptomSchema = z.object({
  id: z.string(),
  description: z.string(),
  source: DiagnosticFactSourceSchema,
});
export type DiagnosticSymptom = z.infer<typeof DiagnosticSymptomSchema>;

export const DiagnosticFactSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.string(),
  source: DiagnosticFactSourceSchema,
  confirmedByUser: z.boolean(),
});
export type DiagnosticFact = z.infer<typeof DiagnosticFactSchema>;

export const DiagnosticHypothesisConfidenceSchema = z.enum([
  'low',
  'medium',
  'high',
  'confirmed',
  'rejected',
]);
export type DiagnosticHypothesisConfidence = z.infer<typeof DiagnosticHypothesisConfidenceSchema>;

export const DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS: Record<
  DiagnosticHypothesisConfidence,
  string
> = {
  low: 'Низкая вероятность',
  medium: 'Средняя вероятность',
  high: 'Высокая вероятность',
  confirmed: 'Подтверждено фактами',
  rejected: 'Опровергнуто',
};

export const RootCauseHypothesisSchema = z.object({
  id: z.string(),
  scenarioId: z.string(),
  title: z.string(),
  description: z.string(),
  confidence: DiagnosticHypothesisConfidenceSchema,
  supportingFacts: z.array(z.string()),
  missingVerification: z.string().nullable(),
});
export type RootCauseHypothesis = z.infer<typeof RootCauseHypothesisSchema>;

export const ActiveScenarioSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  score: z.number().min(0).max(1),
  matchedReason: z.string(),
});
export type ActiveScenarioSummary = z.infer<typeof ActiveScenarioSummarySchema>;

export const DiagnosticTurnRecordSchema = z.object({
  id: z.string().uuid(),
  stepNumber: z.number().int().positive(),
  question: DiagnosticQuestionSchema,
  answerDisplay: z.string(),
  answeredFormat: DiagnosticAnswerFormatSchema,
  skipped: z.boolean(),
  attachedDocumentIds: z.array(z.string().uuid()),
  createdAt: z.string(),
});
export type DiagnosticTurnRecord = z.infer<typeof DiagnosticTurnRecordSchema>;

export const SolutionApproachSchema = z.enum([
  'organizational_change',
  'process_optimization',
  'existing_software_config',
  'off_the_shelf_software',
  'algorithmic_automation',
  'system_integration',
  'ai_solution',
  'custom_development',
  'combined_solution',
  'no_implementation_needed',
]);
export type SolutionApproach = z.infer<typeof SolutionApproachSchema>;

export const SOLUTION_APPROACH_LABELS: Record<SolutionApproach, string> = {
  organizational_change: 'Организационные изменения (регламенты, роли, SLA)',
  process_optimization: 'Оптимизация бизнес-процесса',
  existing_software_config: 'Настройка уже используемого ПО',
  off_the_shelf_software: 'Готовое тиражное программное решение',
  algorithmic_automation: 'Обычная алгоритмическая автоматизация (правила / скрипты)',
  system_integration: 'Интеграция систем по API / вебхукам',
  ai_solution: 'ИИ-решение (LLM / OCR / ML)',
  custom_development: 'Кастомная разработка',
  combined_solution: 'Комбинированное решение (интеграция / правила + точечный ИИ)',
  no_implementation_needed: 'Отсутствие необходимости во внедрении ПО',
};

export const AiSuitabilityVerdictSchema = z.enum([
  'not_needed',
  'optional_enhancement',
  'recommended',
  'core_requirement',
]);
export type AiSuitabilityVerdict = z.infer<typeof AiSuitabilityVerdictSchema>;

export const AI_SUITABILITY_VERDICT_LABELS: Record<AiSuitabilityVerdict, string> = {
  not_needed: 'ИИ не требуется — задача надёжнее и дешевле решается без ИИ',
  optional_enhancement: 'ИИ опционален — базовый эффект даст интеграция или настройка ПО',
  recommended: 'ИИ целесообразен в связке с базовой автоматизацией',
  core_requirement: 'ИИ необходим — работа с неструктурированными данными или семантикой',
};

export const DesiredTimelineSchema = z.enum([
  'asap_pilot_2_4_weeks',
  '1_2_months',
  '3_4_months',
  '6_plus_months',
  'not_defined',
]);
export type DesiredTimeline = z.infer<typeof DesiredTimelineSchema>;

export const DESIRED_TIMELINE_LABELS: Record<DesiredTimeline, string> = {
  asap_pilot_2_4_weeks: 'Быстрый пилот (2–4 недели)',
  '1_2_months': '1–2 месяца',
  '3_4_months': '3–4 месяца',
  '6_plus_months': 'От 6 месяцев (поэтапное внедрение)',
  not_defined: 'Пока не определён',
};

export const EstimatedBudgetRangeSchema = z.object({
  minRub: z.number().int().nonnegative(),
  maxRub: z.number().int().nonnegative(),
  formattedLabel: z.string(),
  breakdownHint: z.string(),
});
export type EstimatedBudgetRange = z.infer<typeof EstimatedBudgetRangeSchema>;

export const ProblemConfirmationProposalSchema = z.object({
  revision: z.number().int().positive(),
  problemTitle: z.string(),
  problemStatement: z.string(),
  affectedProcesses: z.array(z.string()),
  separatedSymptoms: z.array(z.string()),
  verifiedFacts: z.array(z.string()),
  primaryCauses: z.array(
    z.object({
      title: z.string(),
      confidence: DiagnosticHypothesisConfidenceSchema,
      evidence: z.string(),
    }),
  ),
  businessConsequences: z.array(z.string()),
  expectedOutcome: z.string(),
  correctionFeedbackHistory: z.array(z.string()),
  proposedSolution: SolutionApproachSchema.optional(),
  approachRationale: z.string().optional(),
  isAiNeeded: z.boolean().optional(),
  aiSuitabilityVerdict: AiSuitabilityVerdictSchema.optional(),
  estimatedBudgetRange: EstimatedBudgetRangeSchema.optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
});
export type ProblemConfirmationProposal = z.infer<typeof ProblemConfirmationProposalSchema>;

export const AiSuitabilityAssessmentSchema = z.object({
  recommendedApproach: SolutionApproachSchema,
  secondaryApproaches: z.array(SolutionApproachSchema),
  isAiNeeded: z.boolean(),
  aiSuitabilityVerdict: AiSuitabilityVerdictSchema,
  rationale: z.string(),
  simplerAlternative: z.string().nullable(),
  estimatedComplexity: z.enum(['low', 'medium', 'high']),
  suggestedNextStep: z.string(),
});
export type AiSuitabilityAssessment = z.infer<typeof AiSuitabilityAssessmentSchema>;

export const DiagnosticBusinessTaskCardSchema = z.object({
  originalUserQuery: z.string(),
  confirmedProblem: z.string(),
  affectedProcesses: z.array(z.string()),
  symptoms: z.array(z.string()),
  identifiedFacts: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      source: DiagnosticFactSourceSchema,
    }),
  ),
  rootCauses: z.array(
    z.object({
      cause: z.string(),
      confirmationLevel: DiagnosticHypothesisConfidenceSchema,
      evidence: z.string(),
    }),
  ),
  businessConsequences: z.array(z.string()),
  desiredOutcome: z.string(),
  knownConstraints: z.array(z.string()),
  missingInformation: z.array(z.string()),
});
export type DiagnosticBusinessTaskCard = z.infer<typeof DiagnosticBusinessTaskCardSchema>;

export const DetectedPainClusterSchema = z.object({
  id: z.string(),
  title: z.string(),
  fragment: z.string(),
  scenarioId: z.string(),
  businessFunctionL0: DiagnosticFunctionL0Schema,
  confidence: z.number().min(0).max(1),
});
export type DetectedPainCluster = z.infer<typeof DetectedPainClusterSchema>;

export const FocusMixedPainRequestSchema = z.object({
  primaryPainId: z.string().min(1).max(120),
  saveOthersAsDraftRequests: z.boolean().default(true),
});
export type FocusMixedPainRequest = z.infer<typeof FocusMixedPainRequestSchema>;

export const RagCoverageLevelSchema = z.enum(['strong', 'partial', 'none']);
export type RagCoverageLevel = z.infer<typeof RagCoverageLevelSchema>;

export const RAG_COVERAGE_LEVEL_LABELS: Record<RagCoverageLevel, string> = {
  strong: 'Найдены прямые прецеденты в базе RAG (проблема → решение)',
  partial: 'Найдены смежные кейсы в базе RAG (проблема → решение)',
  none: 'Нетиповой запрос (прямого кейса в RAG нет — включён универсальный разбор)',
};

export const RagCaseMatchSchema = z.object({
  id: z.string(),
  clusterTitle: z.string(),
  industry: z.string(),
  problemSummary: z.string(),
  rootCauseSummary: z.string(),
  solutionBlueprint: z.string(),
  recommendedApproach: SolutionApproachSchema,
  isAiNeeded: z.boolean(),
  expectedPilotKpi: z.string(),
  similarity: z.number().min(0).max(1),
});
export type RagCaseMatch = z.infer<typeof RagCaseMatchSchema>;

export const DiagnosticRagRetrievalSchema = z.object({
  coverage: RagCoverageLevelSchema,
  matches: z.array(RagCaseMatchSchema),
  expertReviewRecommended: z.boolean(),
  outOfRagFallbackReason: z.string().nullable(),
});
export type DiagnosticRagRetrieval = z.infer<typeof DiagnosticRagRetrievalSchema>;

export const ExpertReviewTriggerReasonSchema = z.enum([
  'manual',
  'out_of_rag',
  'high_complexity',
  'multiple_corrections',
]);
export type ExpertReviewTriggerReason = z.infer<typeof ExpertReviewTriggerReasonSchema>;

export const EXPERT_REVIEW_TRIGGER_LABELS: Record<ExpertReviewTriggerReason, string> = {
  manual: 'Запрошено заказчиком вручную',
  out_of_rag: 'Нетиповой кейс вне базы RAG (проблема → решение)',
  high_complexity: 'Высокая техническая или организационная сложность',
  multiple_corrections: 'Несколько итераций уточнения формулировки с ИИ',
};

export const ExpertReviewStatusSchema = z.enum(['pending', 'approved_by_expert']);
export type ExpertReviewStatus = z.infer<typeof ExpertReviewStatusSchema>;

export const ExpertReviewDepositModelSchema = z.enum(['refundable_escrow_credit']);
export type ExpertReviewDepositModel = z.infer<typeof ExpertReviewDepositModelSchema>;

export const ExpertReviewRecordSchema = z.object({
  status: ExpertReviewStatusSchema,
  triggerReason: ExpertReviewTriggerReasonSchema,
  depositModel: ExpertReviewDepositModelSchema,
  depositAmountRub: z.number().int().nonnegative(),
  customerComment: z.string().nullable(),
  expertName: z.string().nullable(),
  expertConclusion: z.string().nullable(),
  recommendedApproachOverride: SolutionApproachSchema.nullable(),
  addedToRagCaseId: z.string().nullable(),
  requestedAt: z.string(),
  resolvedAt: z.string().nullable(),
});
export type ExpertReviewRecord = z.infer<typeof ExpertReviewRecordSchema>;

export const RequestExpertReviewInputSchema = z.object({
  triggerReason: ExpertReviewTriggerReasonSchema.optional(),
  customerComment: z.string().trim().max(2000).optional(),
});
export type RequestExpertReviewInput = z.infer<typeof RequestExpertReviewInputSchema>;

export const ResolveExpertReviewInputSchema = z.object({
  expertName: z.string().trim().min(2).max(120).optional(),
  expertConclusion: z.string().trim().max(2000).optional(),
  recommendedApproachOverride: SolutionApproachSchema.optional(),
  customerNote: z.string().trim().max(2000).optional(),
});
export type ResolveExpertReviewInput = z.infer<typeof ResolveExpertReviewInputSchema>;

export const UpdateDiagnosticCustomerNoteRequestSchema = z.object({
  customerNote: z.string().trim().max(2000),
});
export type UpdateDiagnosticCustomerNoteRequest = z.infer<
  typeof UpdateDiagnosticCustomerNoteRequestSchema
>;

export const TechnicalSpecSectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
});
export type TechnicalSpecSection = z.infer<typeof TechnicalSpecSectionSchema>;

export const TechnicalSpecificationSchema = z.object({
  version: z.number().int().positive(),
  generatedAt: z.string(),
  approvedAt: z.string().nullable(),
  title: z.string(),
  executiveSummary: z.string(),
  sections: z.array(TechnicalSpecSectionSchema),
  recommendedApproach: SolutionApproachSchema,
  isAiNeeded: z.boolean(),
  estimatedBudgetRange: EstimatedBudgetRangeSchema,
  desiredTimeline: DesiredTimelineSchema,
  definedBudgetRub: z.number().int().nonnegative().nullable(),
  expertVerifiedTzVersion: z.number().int().positive().nullable().optional(),
  expertVerifiedConclusionId: z.string().nullable().optional(),
  expertVerifiedByName: z.string().nullable().optional(),
  expertVerifiedAt: z.string().nullable().optional(),
});
export type TechnicalSpecification = z.infer<typeof TechnicalSpecificationSchema>;

export function isExpertVerificationBadgeActive(
  spec: TechnicalSpecification | null | undefined,
): boolean {
  return Boolean(
    spec &&
      typeof spec.expertVerifiedTzVersion === 'number' &&
      spec.expertVerifiedTzVersion === spec.version,
  );
}

export const CustomerDiagnosticBriefSchema = UpdateCustomerCompanySchema.extend({
  industry: CustomerCompanyContextSchema.shape.industry.min(1),
  priority: z.string().trim().min(1).max(200),
  areas: CustomerCompanyContextSchema.shape.areas.min(1),
  system: z.enum(['Да', 'Нет', 'Не знаю']),
  software: CustomerCompanyContextSchema.shape.software,
  expected: z.string().trim().min(1).max(1500),
  additional: z.string().trim().max(1500),
});
export type CustomerDiagnosticBrief = z.infer<typeof CustomerDiagnosticBriefSchema>;

export const DiagnosisPairSchema = z.object({
  id: z.string().uuid(),
  problem: z.string().trim().min(1).max(4000),
  cause: z.string().trim().min(1).max(2000),
  target: z.string().trim().min(1).max(2000),
  solution: z.string().trim().min(1).max(4000),
  reason: z.string().trim().min(1).max(2000),
  aiNeeded: z.string().trim().min(1).max(120),
});
export type DiagnosisPair = z.infer<typeof DiagnosisPairSchema>;

const weeks = z.number().int().positive().max(520);
const rubles = z.number().int().nonnegative().max(1_000_000_000);
const DeadlineSchema = z.object({ weeksMin: weeks, weeksMax: weeks });
export const UpdateCustomerDiagnosticReviewSchema = UpdateCustomerCompanySchema.merge(
  DeadlineSchema.partial(),
).refine(
  (value) =>
    (value.weeksMin === undefined && value.weeksMax === undefined) ||
    (value.weeksMin !== undefined &&
      value.weeksMax !== undefined &&
      value.weeksMin <= value.weeksMax),
  { message: 'Укажите корректный диапазон сроков' },
);
export type UpdateCustomerDiagnosticReview = z.infer<typeof UpdateCustomerDiagnosticReviewSchema>;
export const CustomerDiagnosticEstimateSchema = DeadlineSchema.extend({
  priceMin: rubles,
  priceMax: rubles,
});
export type CustomerDiagnosticEstimate = z.infer<typeof CustomerDiagnosticEstimateSchema>;
export const CustomerTzDocumentSchema = z.object({
  context: z.string(),
  goal: z.string(),
  scope: z.string(),
  acceptance: z.string(),
  requirements: z.string(),
  deliverables: z.string(),
  timeline: z.string(),
  risks: z.string(),
  version: z.number().int().positive(),
  confirmed: z.boolean(),
  approvedVersion: z.number().int().positive().nullable(),
  notes: z.string(),
  budgetMin: rubles.nullable(),
  budgetMax: rubles.nullable(),
  weeksMin: weeks,
  weeksMax: weeks,
});
export type CustomerTzDocument = z.infer<typeof CustomerTzDocumentSchema>;

export const RefineCustomerDiagnosisSchema = z.object({
  pairIndex: z.number().int().nonnegative(),
  mode: z.enum(['solution', 'problem', 'target']),
  prompt: z.string().trim().min(1).max(1000),
  apply: z.boolean().optional(),
  previewToken: z.string().max(60000).optional(),
});
export type RefineCustomerDiagnosis = z.infer<typeof RefineCustomerDiagnosisSchema>;
const RefinementResultSchema = z.object({
  proposedPair: DiagnosisPairSchema,
  changes: z.array(z.string()),
});
export const CustomerRefinementEntrySchema = RefinementResultSchema.extend({
  prompt: z.string(),
  mode: RefineCustomerDiagnosisSchema.shape.mode,
  createdAt: z.string(),
});
export type CustomerRefinementEntry = z.infer<typeof CustomerRefinementEntrySchema>;

export const DiagnosticFinalResultSchema = z.object({
  completedAt: z.string(),
  taskCard: DiagnosticBusinessTaskCardSchema,
  aiAssessment: AiSuitabilityAssessmentSchema,
  customerNote: z.string().nullable().optional(),
  technicalSpec: TechnicalSpecificationSchema.nullable().optional(),
});
export type DiagnosticFinalResult = z.infer<typeof DiagnosticFinalResultSchema>;

export const DiagnosticSessionStatusSchema = z.enum([
  'questioning',
  'awaiting_confirmation',
  'completed',
]);
export type DiagnosticSessionStatus = z.infer<typeof DiagnosticSessionStatusSchema>;

export const DiagnosticSessionSchema = z.object({
  id: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  businessRequestId: z.string().uuid(),
  createdByUserId: z.string().uuid(),
  kbVersion: z.string(),
  requestType: RequestTypeSchema,
  rawQuery: z.string(),
  websiteUrl: z.string().nullable(),
  attachedDocumentIds: z.array(z.string().uuid()),
  status: DiagnosticSessionStatusSchema,
  sufficiencyScore: z.number().min(0).max(1),
  prepopulatedSlotKeys: z.array(z.string()),
  classification: DiagnosticClassificationSchema,
  activeScenarios: z.array(ActiveScenarioSummarySchema),
  symptoms: z.array(DiagnosticSymptomSchema),
  facts: z.array(DiagnosticFactSchema),
  hypotheses: z.array(RootCauseHypothesisSchema),
  turns: z.array(DiagnosticTurnRecordSchema),
  brief: CustomerDiagnosticBriefSchema.optional(),
  companyContext: CustomerCompanyContextSchema.optional(),
  diagnosisPairs: z.array(DiagnosisPairSchema).optional(),
  estimate: CustomerDiagnosticEstimateSchema.optional(),
  deadline: DeadlineSchema.nullable().optional(),
  tzDocument: CustomerTzDocumentSchema.nullable().optional(),
  refinementHistory: z.array(CustomerRefinementEntrySchema).optional(),
  currentQuestion: DiagnosticQuestionSchema.nullable(),
  problemProposal: ProblemConfirmationProposalSchema.nullable(),
  result: DiagnosticFinalResultSchema.nullable(),
  detectedPains: z.array(DetectedPainClusterSchema).optional(),
  focusedPainId: z.string().nullable().optional(),
  deferredRequestIds: z.array(z.string().uuid()).optional(),
  ragRetrieval: DiagnosticRagRetrievalSchema.optional(),
  expertReview: ExpertReviewRecordSchema.nullable().optional(),
  sourceProjectId: z.string().uuid().nullable().optional(),
  preselectedContractorId: z.string().nullable().optional(),
  isFastTrack: z.boolean().optional(),
  usePreviousContext: z.boolean().optional(),
  fastTrackTitle: z.string().nullable().optional(),
  substantialChangeDetected: z.boolean().optional(),
  substantialChangeReason: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DiagnosticSession = z.infer<typeof DiagnosticSessionSchema>;

export const RefineCustomerDiagnosisResponseSchema = RefinementResultSchema.extend({
  previewToken: z.string().optional(),
  session: DiagnosticSessionSchema.optional(),
});

export const DiagnosticSessionSummarySchema = z.object({
  id: z.string().uuid(),
  businessRequestId: z.string().uuid(),
  requestType: RequestTypeSchema,
  rawQuery: z.string(),
  status: DiagnosticSessionStatusSchema,
  sufficiencyScore: z.number().min(0).max(1),
  title: z.string().optional(),
  projectStatus: z.string().optional(),
  tzVersion: z.number().int().positive().nullable().optional(),
  budgetMin: rubles.nullable().optional(),
  budgetMax: rubles.nullable().optional(),
  chosenContractorId: z.string().nullable().optional(),
  dealId: z.string().nullable().optional(),
  tzApproved: z.boolean().optional(),
  tzApprovedAt: z.string().nullable().optional(),
  turnsCount: z.number().int().nonnegative(),
  businessFunctionL0: DiagnosticFunctionL0Schema,
  processFamilyL1: z.string(),
  confirmedProblem: z.string().nullable(),
  recommendedApproach: SolutionApproachSchema.nullable(),
  isAiNeeded: z.boolean().nullable(),
  ragCoverage: RagCoverageLevelSchema.optional(),
  expertReviewStatus: ExpertReviewStatusSchema.nullable().optional(),
  sourceProjectId: z.string().uuid().nullable().optional(),
  preselectedContractorId: z.string().nullable().optional(),
  isFastTrack: z.boolean().optional(),
  fastTrackTitle: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DiagnosticSessionSummary = z.infer<typeof DiagnosticSessionSummarySchema>;

export const StartDiagnosticSessionRequestSchema = z
  .object({
    businessRequestId: z.string().uuid().optional(),
    requestType: RequestTypeSchema,
    rawQuery: z.string().trim().max(4000).default(''),
    websiteUrl: z.string().trim().max(255).optional(),
    businessDescription: z.string().trim().max(2000).optional(),
    documentIds: z.array(z.string().uuid()).max(10).optional(),
  })
  .refine((value) => value.rawQuery.length >= 5 || Boolean(value.documentIds?.length), {
    path: ['rawQuery'],
    message: 'Опишите запрос или прикрепите ТЗ',
  });
export type StartDiagnosticSessionRequest = z.infer<typeof StartDiagnosticSessionRequestSchema>;

export const SubmitDiagnosticAnswerRequestSchema = z.object({
  questionId: z.string().min(1).max(120),
  answerFormat: DiagnosticAnswerFormatSchema,
  skipped: z.boolean().optional(),
  textValue: z.string().trim().max(2000).optional(),
  selectedOptionIds: z.array(z.string().min(1).max(120)).max(20).optional(),
  numberValue: z.number().optional(),
  rangeMin: z.number().optional(),
  rangeMax: z.number().optional(),
  yesNoValue: YesNoUnknownValueSchema.optional(),
  documentIds: z.array(z.string().uuid()).max(5).optional(),
});
export type SubmitDiagnosticAnswerRequest = z.infer<typeof SubmitDiagnosticAnswerRequestSchema>;

export const ConfirmDiagnosticProblemRequestSchema = z.object({
  decision: z.enum(['confirm', 'correct']),
  correctionNote: z.string().trim().max(2000).optional(),
  customerNote: z.string().trim().max(2000).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
});
export type ConfirmDiagnosticProblemRequest = z.infer<typeof ConfirmDiagnosticProblemRequestSchema>;

export const UpdateDiagnosticConfirmationDraftRequestSchema = z.object({
  companyName: z.string().trim().min(2).max(120).optional(),
  website: z.string().trim().max(255).nullable().optional(),
  industry: z.string().trim().max(160).nullable().optional(),
  businessDescription: z.string().trim().max(2000).nullable().optional(),
  activities: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
  employeeRange: EmployeeRangeSchema.nullable().optional(),
  systems: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        category: SystemCategorySchema,
        usageStatus: SystemUsageStatusSchema.default('active'),
      }),
    )
    .max(30)
    .optional(),
  problemStatement: z.string().trim().min(5).max(2000).optional(),
  primaryCauses: z.array(z.string().trim().min(3).max(500)).min(1).max(10).optional(),
  expectedOutcome: z.string().trim().min(5).max(1000).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
});
export type UpdateDiagnosticConfirmationDraftRequest = z.infer<
  typeof UpdateDiagnosticConfirmationDraftRequestSchema
>;

export const ApproveTechnicalSpecRequestSchema = z.object({
  version: z.number().int().positive().optional(),
  budgetMin: rubles.nullable().optional(),
  budgetMax: rubles.nullable().optional(),
  weeksMin: weeks.optional(),
  weeksMax: weeks.optional(),
  notes: z.string().trim().max(2000).optional(),
  customerNote: z.string().trim().max(2000).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
});
export type ApproveTechnicalSpecRequest = z.infer<typeof ApproveTechnicalSpecRequestSchema>;

export const ListDiagnosticSessionsResponseSchema = z.object({
  sessions: z.array(DiagnosticSessionSummarySchema),
});
export type ListDiagnosticSessionsResponse = z.infer<typeof ListDiagnosticSessionsResponseSchema>;

/**
 * FLOW 08 v2.0 — Repeat Collaboration (Fast-Track) Contracts (Section 1).
 */
export const FastTrackStartVariantSchema = z.enum([
  'existing_approved_project',
  'from_previous_project',
  'new_project',
]);
export type FastTrackStartVariant = z.infer<typeof FastTrackStartVariantSchema>;

export const FAST_TRACK_START_VARIANT_LABELS: Record<FastTrackStartVariant, string> = {
  existing_approved_project: 'Выбрать существующий проект с утверждённым ТЗ',
  from_previous_project: 'Создать проект на основе предыдущего',
  new_project: 'Создать новый проект',
};

export const InheritedProjectContextSummarySchema = z.object({
  sourceProjectId: z.string().uuid(),
  sourceProjectTitle: z.string(),
  businessContextInherited: z.boolean(),
  inheritedSystems: z.array(z.string()),
  inheritedTechnologies: z.array(z.string()),
  inheritedMaterialDocumentIds: z.array(z.string().uuid()),
});
export type InheritedProjectContextSummary = z.infer<typeof InheritedProjectContextSummarySchema>;

export const CreateFastTrackProjectRequestSchema = z.object({
  contractorId: z.string().trim().min(1),
  sourceProjectId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(3).max(200),
  taskDescription: z.string().trim().min(10).max(4000),
  documentIds: z.array(z.string().uuid()).max(10).optional(),
  usePreviousContext: z.boolean().default(false),
  uploadedTzText: z.string().trim().max(20000).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
  customerNote: z.string().trim().max(2000).optional(),
});
export type CreateFastTrackProjectRequest = z.infer<typeof CreateFastTrackProjectRequestSchema>;

export const CreateFastTrackProjectResponseSchema = z.object({
  session: DiagnosticSessionSchema,
  requiresClarification: z.boolean(),
  substantialChangeReason: z.string().nullable(),
  inheritedContext: InheritedProjectContextSummarySchema.nullable(),
});
export type CreateFastTrackProjectResponse = z.infer<typeof CreateFastTrackProjectResponseSchema>;

export const SubmitFastTrackClarificationRequestSchema = z.object({
  clarificationAnswer: z.string().trim().min(3).max(2000),
});
export type SubmitFastTrackClarificationRequest = z.infer<
  typeof SubmitFastTrackClarificationRequestSchema
>;

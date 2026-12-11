import { z } from 'zod';
import { RequestTypeSchema } from './business-profile';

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
});
export type ProblemConfirmationProposal = z.infer<typeof ProblemConfirmationProposalSchema>;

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

export const DiagnosticFinalResultSchema = z.object({
  completedAt: z.string(),
  taskCard: DiagnosticBusinessTaskCardSchema,
  aiAssessment: AiSuitabilityAssessmentSchema,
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
  currentQuestion: DiagnosticQuestionSchema.nullable(),
  problemProposal: ProblemConfirmationProposalSchema.nullable(),
  result: DiagnosticFinalResultSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DiagnosticSession = z.infer<typeof DiagnosticSessionSchema>;

export const DiagnosticSessionSummarySchema = z.object({
  id: z.string().uuid(),
  businessRequestId: z.string().uuid(),
  requestType: RequestTypeSchema,
  rawQuery: z.string(),
  status: DiagnosticSessionStatusSchema,
  sufficiencyScore: z.number().min(0).max(1),
  turnsCount: z.number().int().nonnegative(),
  businessFunctionL0: DiagnosticFunctionL0Schema,
  processFamilyL1: z.string(),
  confirmedProblem: z.string().nullable(),
  recommendedApproach: SolutionApproachSchema.nullable(),
  isAiNeeded: z.boolean().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DiagnosticSessionSummary = z.infer<typeof DiagnosticSessionSummarySchema>;

export const StartDiagnosticSessionRequestSchema = z.object({
  businessRequestId: z.string().uuid().optional(),
  requestType: RequestTypeSchema,
  rawQuery: z.string().trim().min(5).max(4000),
  websiteUrl: z.string().trim().max(255).optional(),
  documentIds: z.array(z.string().uuid()).max(10).optional(),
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
});
export type ConfirmDiagnosticProblemRequest = z.infer<typeof ConfirmDiagnosticProblemRequestSchema>;

export const ListDiagnosticSessionsResponseSchema = z.object({
  sessions: z.array(DiagnosticSessionSummarySchema),
});
export type ListDiagnosticSessionsResponse = z.infer<typeof ListDiagnosticSessionsResponseSchema>;

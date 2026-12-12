import { z } from 'zod';

/**
 * Core Matcher v2 Contracts — 1-to-1 TypeScript port of Guard1ann74/contractor-matching
 * (`matching.py`) enriched with 384d embeddings (`qwen/qwen3-embedding-4b` via Polza.ai)
 * and Top-K LLM rerank (`anthropic/claude-haiku-5.5` via Polza.ai).
 */

export const CORE_MATCHER_EMBEDDING_DIM = 384;
export const CORE_MATCHER_GENERIC_TAGS = ['lead', 'booking'] as const;

export const CoreBusinessSizeSchema = z.enum(['micro', 'small', 'medium', 'large']);
export type CoreBusinessSize = z.infer<typeof CoreBusinessSizeSchema>;

export const CoreEvidenceKindSchema = z.enum(['verified', 'verified_demo', 'declared']);
export type CoreEvidenceKind = z.infer<typeof CoreEvidenceKindSchema>;

export const CoreProcessIdSchema = z.enum([
  'lead_generation',
  'lead_intake',
  'lead_routing',
  'lead_processing',
  'customer_support',
  'order_sync',
  'document_ocr_edo',
  'inventory_wms',
  'finance_reconciliation',
  'analytics_bi',
  'hr_knowledge_base',
  'quality_sla',
]);
export type CoreProcessId = z.infer<typeof CoreProcessIdSchema>;

export const CORE_PROCESS_LABELS: Record<CoreProcessId, string> = {
  lead_generation: 'Привлечение обращений и лидогенерация',
  lead_intake: 'Приём и регистрация входящих заявок в CRM',
  lead_routing: 'Распределение заявок и назначение ответственных',
  lead_processing: 'Ускорение цикла обработки заявок',
  customer_support: 'Клиентский сервис и первая линия поддержки',
  order_sync: 'Синхронизация заказов между сайтом, CRM и 1С/ERP',
  document_ocr_edo: 'Распознавание первички (OCR) и автоматизация ЭДО',
  inventory_wms: 'Складской учёт, остатки и логистика (WMS/МойСклад)',
  finance_reconciliation: 'Финансовый учёт и автоматическая сверка',
  analytics_bi: 'Управленческая аналитика и BI-дашборды',
  hr_knowledge_base: 'Корпоративная база знаний и онбординг (HR/RAG)',
  quality_sla: 'Контроль качества коммуникаций и соблюдения SLA',
};

const INDUSTRY_CANONICAL_MAP: ReadonlyArray<{ code: string; patterns: ReadonlyArray<string> }> = [
  { code: 'food_service', patterns: ['food_service', 'horeca', 'кафе', 'ресторан', 'общепит'] },
  {
    code: 'retail',
    patterns: ['retail', 'розничн', 'e-commerce', 'ecommerce', 'интернет-магазин', 'маркетплейс'],
  },
  { code: 'wholesale', patterns: ['wholesale', 'оптов', 'b2b-торговл', 'дистрибуц'] },
  { code: 'manufacturing', patterns: ['manufacturing', 'производств', 'промышлен'] },
  { code: 'logistics', patterns: ['logistics', 'логистик', 'склад', 'транспорт', 'грузоперевоз'] },
  { code: 'construction', patterns: ['construction', 'строитель', 'недвижимост'] },
  { code: 'finance', patterns: ['finance', 'финанс', 'бухгалтер', 'консалтинг'] },
  { code: 'it_saas', patterns: ['it_saas', 'ит', 'saas', 'цифровые сервис'] },
  { code: 'healthcare', patterns: ['healthcare', 'медицин', 'клиник', 'фармацевт'] },
  { code: 'education', patterns: ['education', 'образован', 'edtech', 'школ'] },
  { code: 'agriculture', patterns: ['agriculture', 'агро', 'апк', 'сельск'] },
];

export function normalizeCanonicalIndustry(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const lower = raw.trim().toLowerCase().replaceAll('ё', 'е');
  for (const entry of INDUSTRY_CANONICAL_MAP) {
    if (entry.patterns.some((p) => lower.includes(p))) {
      return entry.code;
    }
  }
  return lower.replace(/[^a-zа-я0-9_]+/gi, '_');
}

const INTEGRATION_CANONICAL_MAP: ReadonlyArray<{ code: string; patterns: ReadonlyArray<string> }> =
  [
    { code: 'amocrm', patterns: ['amocrm', 'amo crm', 'амосрм'] },
    { code: 'bitrix24', patterns: ['bitrix24', 'битрикс24', 'битрикс'] },
    { code: '1c', patterns: ['1c', '1с', '1с:ут', '1с:erp', '1с:бух'] },
    { code: 'moysklad', patterns: ['moysklad', 'мойсклад', 'мой склад'] },
    { code: 'telegram', patterns: ['telegram', 'телеграм'] },
    { code: 'whatsapp', patterns: ['whatsapp', 'ватсап'] },
    { code: 'diadoc_edo', patterns: ['diadoc', 'диадок', 'сбис', 'эдо', 'упд'] },
    { code: 'postgresql', patterns: ['postgres', 'postgresql'] },
    { code: 'datalens_bi', patterns: ['datalens', 'power bi', 'bi-систем', 'bi'] },
    { code: 'helpdesk', patterns: ['helpdesk', 'хелпдеск', 'jivo', 'usedesk'] },
    { code: 'telephony', patterns: ['телефони', 'sip', 'mango', 'звонк'] },
    { code: 'marketplace_api', patterns: ['wildberries', 'ozon', 'маркетплейс'] },
    { code: 'ocr', patterns: ['ocr', 'распознаван'] },
    { code: 'llm_rag', patterns: ['llm', 'rag', 'gigachat', 'yandexgpt', 'claude', 'openai'] },
    { code: 'wms', patterns: ['wms'] },
  ];

export function normalizeCanonicalIntegration(raw: string): string {
  const lower = raw.trim().toLowerCase().replaceAll('ё', 'е');
  for (const entry of INTEGRATION_CANONICAL_MAP) {
    if (entry.patterns.some((p) => lower.includes(p))) {
      return entry.code;
    }
  }
  return lower.replace(/[^a-zа-я0-9_]+/gi, '_');
}

export function mapEmployeeRangeToBusinessSize(
  employeeRange: string | null | undefined,
): CoreBusinessSize | null {
  if (!employeeRange) return null;
  if (employeeRange === '1_10') return 'micro';
  if (employeeRange === '11_50') return 'small';
  if (employeeRange === '51_200') return 'medium';
  if (employeeRange === '201_500' || employeeRange === '500_plus') return 'large';
  if (
    employeeRange === 'micro' ||
    employeeRange === 'small' ||
    employeeRange === 'medium' ||
    employeeRange === 'large'
  ) {
    return employeeRange;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Input schemas for `recommend(business, task, contractors, cases, quotes)`
// ---------------------------------------------------------------------------

export const CoreMatcherBusinessSchema = z.object({
  industry: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  business_size: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  business_model: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  channels: z.array(z.string()).nullable().optional(),
  systems: z.array(z.string()).nullable().optional(),
  branch_count: z.number().positive().nullable().optional(),
  monthly_leads: z.number().positive().nullable().optional(),
});
export type CoreMatcherBusiness = z.infer<typeof CoreMatcherBusinessSchema>;

export const CoreMatcherTaskSchema = z.object({
  title: z.string().optional(),
  result: z.string().optional(),
  acceptance: z.string().optional(),
  process_id: z.string().nullable().optional(),
  tags: z.array(z.string()).nullable().optional(),
  solution_type: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  specializations: z.array(z.string()).nullable().optional(),
  required_integrations: z.array(z.string()).nullable().optional(),
  budget_rub: z.number().nonnegative().nullable().optional(),
  budget_hard: z.boolean().optional(),
  deadline_days: z.number().positive().nullable().optional(),
  deadline_hard: z.boolean().optional(),
  embedding: z.array(z.number()).nullable().optional(),
});
export type CoreMatcherTask = z.infer<typeof CoreMatcherTaskSchema>;

export const CoreMatcherContractorSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  industries: z.array(z.string()).nullable().optional(),
  specializations: z.array(z.string()).nullable().optional(),
  solution_types: z.array(z.string()).nullable().optional(),
  integrations: z.array(z.string()).nullable().optional(),
  available: z.boolean().nullable().optional(),
  lead_days: z.number().positive().nullable().optional(),
});
export type CoreMatcherContractor = z.infer<typeof CoreMatcherContractorSchema>;

export const CoreMatcherCaseSchema = z.object({
  id: z.string(),
  contractor: z.string(),
  title: z.string().optional(),
  text: z.string().optional(),
  outcome: z.string().optional(),
  process_id: z.string().nullable().optional(),
  tags: z.array(z.string()).nullable().optional(),
  solution_type: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  integrations: z.array(z.string()).nullable().optional(),
  evidence: z.string().nullable().optional(),
  industry: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  business_size: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  business_model: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  channels: z.array(z.string()).nullable().optional(),
  branch_count: z.number().positive().nullable().optional(),
  monthly_leads: z.number().positive().nullable().optional(),
  embedding: z.array(z.number()).nullable().optional(),
});
export type CoreMatcherCase = z.infer<typeof CoreMatcherCaseSchema>;

export const CoreMatcherQuoteSchema = z.object({
  price_rub: z.number().nonnegative().nullable().optional(),
  lead_days: z.number().positive().nullable().optional(),
});
export type CoreMatcherQuote = z.infer<typeof CoreMatcherQuoteSchema>;

// ---------------------------------------------------------------------------
// Output schemas of `recommend()` + Rerank analytics
// ---------------------------------------------------------------------------

export const CoreMatcherComponentGroupSchema = z.object({
  score: z.number().min(0).max(1).nullable(),
  coverage: z.number().min(0).max(1),
  weight: z.number().min(0).max(1),
  weights: z.record(z.string(), z.number()),
  values: z.record(z.string(), z.number().nullable()),
});
export type CoreMatcherComponentGroup = z.infer<typeof CoreMatcherComponentGroupSchema>;

export const CoreMatcherComponentsSchema = z.object({
  task_case: CoreMatcherComponentGroupSchema,
  task_contractor: CoreMatcherComponentGroupSchema,
  business_case: CoreMatcherComponentGroupSchema,
  business_contractor: CoreMatcherComponentGroupSchema,
});
export type CoreMatcherComponents = z.infer<typeof CoreMatcherComponentsSchema>;

export const CoreMatcherCheckSchema = z.object({
  field: z.enum(['integration', 'availability', 'budget', 'deadline']),
  status: z.enum(['match', 'conflict', 'unknown']),
  hard: z.boolean(),
  tool: z.string().optional(),
  actual: z.number().nullable().optional(),
  limit: z.number().nullable().optional(),
});
export type CoreMatcherCheck = z.infer<typeof CoreMatcherCheckSchema>;

export const CoreMatcherCandidateStatusSchema = z.enum([
  'compatible',
  'needs_confirmation',
  'excluded',
]);
export type CoreMatcherCandidateStatus = z.infer<typeof CoreMatcherCandidateStatusSchema>;

export const CoreMatcherCandidateResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  case_id: z.string(),
  case_title: z.string().nullable().optional(),
  similarity: z.number().min(0).max(1),
  coverage: z.number().min(0).max(1),
  verified: z.boolean(),
  process_match_only: z.boolean(),
  status: CoreMatcherCandidateStatusSchema,
  checks: z.array(CoreMatcherCheckSchema),
  components: CoreMatcherComponentsSchema,
});
export type CoreMatcherCandidateResult = z.infer<typeof CoreMatcherCandidateResultSchema>;

export const CoreMatcherRecommendOutputSchema = z.object({
  candidates: z.array(CoreMatcherCandidateResultSchema),
  excluded: z.array(CoreMatcherCandidateResultSchema),
});
export type CoreMatcherRecommendOutput = z.infer<typeof CoreMatcherRecommendOutputSchema>;

export const CoreMatcherRerankInfoSchema = z.object({
  applied: z.boolean(),
  provider: z.enum(['openai', 'mock']),
  model: z.string(),
  rerankScore: z.number().min(0).max(1).nullable(),
  rationale: z.string().nullable(),
});
export type CoreMatcherRerankInfo = z.infer<typeof CoreMatcherRerankInfoSchema>;

export const CoreMatcherCandidateAnalyticsSchema = z.object({
  similarity: z.number().min(0).max(1),
  coverage: z.number().min(0).max(1),
  matchedCaseId: z.string(),
  matchedCaseTitle: z.string().nullable(),
  verified: z.boolean(),
  processMatchOnly: z.boolean(),
  status: CoreMatcherCandidateStatusSchema,
  checks: z.array(CoreMatcherCheckSchema),
  components: CoreMatcherComponentsSchema,
  embeddingProvider: z.enum(['openai', 'deterministic', 'precomputed']),
  embeddingModel: z.string(),
  rerank: CoreMatcherRerankInfoSchema.nullable().optional(),
});
export type CoreMatcherCandidateAnalytics = z.infer<typeof CoreMatcherCandidateAnalyticsSchema>;

// ---------------------------------------------------------------------------
// Optional structured metadata stored on Cases & Contractors in DB / Seed
// ---------------------------------------------------------------------------

export const CoreMatcherCaseMetaSchema = z.object({
  processId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  solutionTypeCode: z.string().nullable().optional(),
  integrationCodes: z.array(z.string()).nullable().optional(),
  evidenceKind: CoreEvidenceKindSchema.optional(),
  industryCode: z.string().nullable().optional(),
  clientBusinessSize: CoreBusinessSizeSchema.nullable().optional(),
  clientBusinessModel: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .optional(),
  clientChannels: z.array(z.string()).nullable().optional(),
  clientBranchCount: z.number().positive().nullable().optional(),
  clientMonthlyLeads: z.number().positive().nullable().optional(),
  embedding384: z.array(z.number()).nullable().optional(),
});
export type CoreMatcherCaseMeta = z.infer<typeof CoreMatcherCaseMetaSchema>;

export const CoreMatcherContractorMetaSchema = z.object({
  industryCodes: z.array(z.string()).nullable().optional(),
  specializationCodes: z.array(z.string()).nullable().optional(),
  solutionTypeCodes: z.array(z.string()).nullable().optional(),
  integrationCodes: z.array(z.string()).nullable().optional(),
  availableTriState: z.boolean().nullable().optional(),
  typicalLeadDays: z.number().int().positive().nullable().optional(),
});
export type CoreMatcherContractorMeta = z.infer<typeof CoreMatcherContractorMetaSchema>;

// ---------------------------------------------------------------------------
// Demo Evaluation Endpoint Contract (`POST /api/v1/matching/evaluate-preview`)
// ---------------------------------------------------------------------------

export const DemoEvaluateMatchingRequestSchema = z.object({
  queryText: z.string().trim().min(5).max(3000).optional(),
  business: CoreMatcherBusinessSchema.default({}),
  task: CoreMatcherTaskSchema,
  quotes: z.record(z.string(), CoreMatcherQuoteSchema).optional(),
  limit: z.number().int().min(1).max(20).default(5),
  enableLlmRerank: z.boolean().default(true),
});
export type DemoEvaluateMatchingRequest = z.infer<typeof DemoEvaluateMatchingRequestSchema>;

export const DemoEvaluatedCandidateItemSchema = CoreMatcherCandidateResultSchema.extend({
  rerank: CoreMatcherRerankInfoSchema.nullable(),
});
export type DemoEvaluatedCandidateItem = z.infer<typeof DemoEvaluatedCandidateItemSchema>;

export const DemoEvaluateMatchingResponseSchema = z.object({
  embeddingProvider: z.enum(['openai', 'deterministic', 'precomputed']),
  embeddingModel: z.string(),
  embeddingDimension: z.number().int().positive(),
  embeddingLatencyMs: z.number().nonnegative(),
  rerankProvider: z.enum(['openai', 'mock', 'skipped']),
  rerankModel: z.string().nullable(),
  rerankLatencyMs: z.number().nonnegative(),
  totalContractorsEvaluated: z.number().int().nonnegative(),
  totalCasesEvaluated: z.number().int().nonnegative(),
  candidates: z.array(DemoEvaluatedCandidateItemSchema),
  excluded: z.array(CoreMatcherCandidateResultSchema),
});
export type DemoEvaluateMatchingResponse = z.infer<typeof DemoEvaluateMatchingResponseSchema>;

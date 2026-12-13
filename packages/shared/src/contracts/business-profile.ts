import { z } from 'zod';
import { AuthSessionResponseSchema } from './auth';

export const RequestTypeSchema = z.enum(['knows_problem', 'knows_solution', 'seeks_growth']);
export type RequestType = z.infer<typeof RequestTypeSchema>;

export const CustomerTrackSchema = RequestTypeSchema;
export type CustomerTrack = z.infer<typeof CustomerTrackSchema>;

export const LegacyCustomerTrackSchema = z.enum(['test_1', 'test_2', 'test_3']);
export type LegacyCustomerTrack = z.infer<typeof LegacyCustomerTrackSchema>;

const LEGACY_CUSTOMER_TRACK_MAP: Record<LegacyCustomerTrack, CustomerTrack> = {
  test_1: 'knows_problem',
  test_2: 'knows_solution',
  test_3: 'seeks_growth',
};

export function normalizeCustomerTrack(
  raw: unknown,
  fallback: CustomerTrack = 'knows_problem',
): CustomerTrack {
  const direct = CustomerTrackSchema.safeParse(raw);
  if (direct.success) {
    return direct.data;
  }
  const legacy = LegacyCustomerTrackSchema.safeParse(raw);
  if (legacy.success) {
    return LEGACY_CUSTOMER_TRACK_MAP[legacy.data];
  }
  return fallback;
}

export interface CustomerTrackOption {
  id: CustomerTrack;
  title: string;
  heroTitle: string;
  shortLabel: string;
  description: string;
  queryLabel: string;
  queryPlaceholder: string;
}

export const CUSTOMER_TRACK_OPTIONS: ReadonlyArray<CustomerTrackOption> = [
  {
    id: 'knows_problem',
    title: 'Знаю свою проблему, но не знаю решения.',
    heroTitle: 'Знаю свою проблему, но не знаю решения.',
    shortLabel: 'Знаю проблему',
    description:
      'Понимаю узкое место или симптом в процессе и хочу найти оптимальный способ его устранить.',
    queryLabel: 'Опишите ваш запрос в свободной форме',
    queryPlaceholder:
      'Например: менеджеры вручную переносят заявки из мессенджеров и сверяют накладные, из-за чего клиенты ждут ответа часами',
  },
  {
    id: 'knows_solution',
    title: 'Знаю свою проблему и знаю, какое решение хочу.',
    heroTitle: 'Знаю свою проблему и знаю, какое решение хочу.',
    shortLabel: 'Знаю желаемое решение',
    description:
      'Есть идея внедрить конкретный инструмент, интеграцию или ИИ — нужно проверить целесообразность и собрать ТЗ.',
    queryLabel: 'Опишите проблему и желаемое решение в свободной форме',
    queryPlaceholder:
      'Например: хотим внедрить ИИ-ассистента для первой линии поддержки и ответов по базе знаний',
  },
  {
    id: 'seeks_growth',
    title: 'Хочу найти точки роста и возможности оптимизации бизнеса.',
    heroTitle: 'Хочу найти точки роста и возможности оптимизации бизнеса.',
    shortLabel: 'Ищу точки роста',
    description:
      'Хочу провести диагностику процессов бизнеса и найти зоны оптимизации с измеримым экономическим эффектом.',
    queryLabel: 'Опишите бизнес-направления или запрос в свободной форме',
    queryPlaceholder:
      'Например: отдел B2B-продаж и складская логистика — хотим снизить рутину и ускорить обработку заказов',
  },
];

export const INITIAL_ANALYSIS_STEPS = [
  { id: 'request_received', label: 'Заявка получена.' },
  { id: 'analyzing_company', label: 'Анализируем информацию о компании.' },
  { id: 'studying_query', label: 'Изучаем первоначальный запрос.' },
  { id: 'identifying_processes', label: 'Определяем бизнес-процессы и симптомы.' },
  { id: 'forming_questions', label: 'Формируем уточняющие вопросы.' },
] as const;

export type InitialAnalysisStepId = (typeof INITIAL_ANALYSIS_STEPS)[number]['id'];

export const INDUSTRY_DICTIONARY_OPTIONS: ReadonlyArray<string> = [
  'Оптовая и розничная торговля / E-commerce',
  'Производство и промышленность',
  'Логистика, склад и транспорт',
  'Строительство и недвижимость',
  'Финансы, бухгалтерия и консалтинг',
  'ИТ, SaaS и цифровые сервисы',
  'Медицина и фармацевтика',
  'Образование и EdTech',
  'HoReCa и сфера услуг',
  'Агропромышленный сектор',
  'Другая отрасль',
];

export const LegalEntityTypeSchema = z.enum(['legal_entity', 'sole_proprietor', 'other']);
export type LegalEntityType = z.infer<typeof LegalEntityTypeSchema>;

const INN_WEIGHTS_10 = [2, 4, 10, 3, 5, 9, 4, 6, 8] as const;
const INN_WEIGHTS_12_1 = [7, 2, 4, 10, 3, 5, 9, 4, 6, 8] as const;
const INN_WEIGHTS_12_2 = [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8] as const;

const RUSSIAN_REGION_BY_CODE: Record<string, string> = {
  '02': 'Республика Башкортостан',
  '16': 'Республика Татарстан',
  '23': 'Краснодарский край',
  '24': 'Красноярский край',
  '25': 'Приморский край',
  '36': 'Воронежская область',
  '38': 'Иркутская область',
  '42': 'Кемеровская область',
  '47': 'Ленинградская область',
  '50': 'Московская область',
  '52': 'Нижегородская область',
  '54': 'Новосибирская область',
  '55': 'Омская область',
  '59': 'Пермский край',
  '61': 'Ростовская область',
  '63': 'Самарская область',
  '66': 'Свердловская область',
  '70': 'Томская область',
  '72': 'Тюменская область',
  '74': 'Челябинская область',
  '77': 'Москва',
  '78': 'Санкт-Петербург',
  '97': 'Москва',
  '99': 'Москва',
};

export interface ParsedRussianInn {
  valid: boolean;
  normalized: string;
  legalEntityType: 'legal_entity' | 'sole_proprietor' | null;
  legalLabel: 'ООО / Юрлицо' | 'ИП' | null;
  regionCode: string | null;
  regionName: string | null;
  error?: string;
}

function computeInnCheckDigit(digits: number[], weights: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += (digits[i] ?? 0) * (weights[i] ?? 0);
  }
  return (sum % 11) % 10;
}

/**
 * Pure offline validator & region/type decoder for 10-digit (legal entity / ООО)
 * and 12-digit (sole proprietor / ИП) Russian INNs. Makes zero network requests.
 */
export function parseRussianInn(rawInn: string): ParsedRussianInn {
  const normalized = rawInn.replace(/\s+/g, '');

  if (!/^\d+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      legalEntityType: null,
      legalLabel: null,
      regionCode: null,
      regionName: null,
      error: 'ИНН должен содержать только цифры (10 для ООО или 12 для ИП)',
    };
  }

  if (normalized.length !== 10 && normalized.length !== 12) {
    return {
      valid: false,
      normalized,
      legalEntityType: null,
      legalLabel: null,
      regionCode: null,
      regionName: null,
      error: 'ИНН должен состоять из 10 цифр (юрлицо / ООО) или 12 цифр (ИП)',
    };
  }

  if (/^0+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      legalEntityType: null,
      legalLabel: null,
      regionCode: null,
      regionName: null,
      error: 'Некорректный ИНН',
    };
  }

  const digits = Array.from(normalized, (ch) => Number(ch));
  const regionCode = normalized.slice(0, 2);
  const regionNum = Number(regionCode);
  const regionName =
    RUSSIAN_REGION_BY_CODE[regionCode] ??
    (regionNum >= 1 && regionNum <= 95 ? `Регион РФ (код ${regionCode})` : null);

  if (digits.length === 10) {
    const expected = computeInnCheckDigit(digits, INN_WEIGHTS_10);
    if (expected !== digits[9]) {
      return {
        valid: false,
        normalized,
        legalEntityType: null,
        legalLabel: null,
        regionCode: null,
        regionName: null,
        error: 'Контрольная сумма 10-значного ИНН не совпадает',
      };
    }

    return {
      valid: true,
      normalized,
      legalEntityType: 'legal_entity',
      legalLabel: 'ООО / Юрлицо',
      regionCode,
      regionName,
    };
  }

  const expected11 = computeInnCheckDigit(digits, INN_WEIGHTS_12_1);
  const expected12 = computeInnCheckDigit(digits, INN_WEIGHTS_12_2);
  if (expected11 !== digits[10] || expected12 !== digits[11]) {
    return {
      valid: false,
      normalized,
      legalEntityType: null,
      legalLabel: null,
      regionCode: null,
      regionName: null,
      error: 'Контрольная сумма 12-значного ИНН ИП не совпадает',
    };
  }

  return {
    valid: true,
    normalized,
    legalEntityType: 'sole_proprietor',
    legalLabel: 'ИП',
    regionCode,
    regionName,
  };
}

export const RussianInnSchema = z
  .string()
  .trim()
  .refine((val) => parseRussianInn(val).valid, {
    message: 'Некорректный ИНН (требуется валидный 10-значный ИНН юрлица или 12-значный ИНН ИП)',
  })
  .transform((val) => val.replace(/\s+/g, ''));

export const FieldSourceSchema = z.enum([
  'website',
  'web_search',
  'inn',
  'user_input',
  'diagnostic',
]);
export type FieldSource = z.infer<typeof FieldSourceSchema>;

export const FieldVerificationStatusSchema = z.enum(['unconfirmed', 'confirmed', 'corrected']);
export type FieldVerificationStatus = z.infer<typeof FieldVerificationStatusSchema>;

export const TrackedStringFieldSchema = z.object({
  value: z.string().nullable(),
  source: FieldSourceSchema,
  status: FieldVerificationStatusSchema,
  updatedAt: z.string(),
});
export type TrackedStringField = z.infer<typeof TrackedStringFieldSchema>;

export const TrackedStringListFieldSchema = z.object({
  value: z.array(z.string()),
  source: FieldSourceSchema,
  status: FieldVerificationStatusSchema,
  updatedAt: z.string(),
});
export type TrackedStringListField = z.infer<typeof TrackedStringListFieldSchema>;

export const BusinessModelSchema = z.enum(['B2B', 'B2C', 'B2G', 'B2B2C', 'other']);
export type BusinessModel = z.infer<typeof BusinessModelSchema>;

export const EmployeeRangeSchema = z.enum([
  '1',
  '2-10',
  '11-50',
  '51-200',
  '51-250',
  '251+',
  '201-500',
  '501-1000',
  '1000+',
]);
export type EmployeeRange = z.infer<typeof EmployeeRangeSchema>;

export const SystemCategorySchema = z.enum([
  'CRM',
  'ERP',
  'accounting',
  'ecommerce',
  'cms',
  'communication',
  'telephony',
  'helpdesk',
  'edo',
  'analytics',
  'hrm',
  'other',
]);
export type SystemCategory = z.infer<typeof SystemCategorySchema>;

export const SystemUsageStatusSchema = z.enum(['active', 'partial', 'planned']);
export type SystemUsageStatus = z.infer<typeof SystemUsageStatusSchema>;

export const RequestStatusSchema = z.enum([
  'draft',
  'diagnosing',
  'solution_matched',
  'in_pilot',
  'completed',
]);
export type RequestStatus = z.infer<typeof RequestStatusSchema>;

export const DeepSearchSummarySchema = z.object({
  ranAt: z.string(),
  sourcesChecked: z.array(z.string()),
  websitePagesRead: z.number().int().nonnegative(),
  searchSnippetsRead: z.number().int().nonnegative(),
  llmProvider: z.string(),
  notes: z.array(z.string()),
});
export type DeepSearchSummary = z.infer<typeof DeepSearchSummarySchema>;

export const BusinessProfileSchema = z.object({
  id: z.string().uuid(),
  ownerUserId: z.string().uuid(),
  organizationId: z.string().uuid().nullable().optional(),
  customerTrack: CustomerTrackSchema,
  companyName: z.string(),
  inn: z.string().nullable(),
  legalEntityType: LegalEntityTypeSchema.nullable(),
  website: z.string().nullable(),
  industry: TrackedStringFieldSchema,
  businessDescription: TrackedStringFieldSchema,
  businessModel: TrackedStringFieldSchema,
  activities: TrackedStringListFieldSchema,
  productsAndServices: TrackedStringListFieldSchema,
  clientCategories: TrackedStringListFieldSchema,
  geography: TrackedStringFieldSchema,
  employeeRange: EmployeeRangeSchema.nullable(),
  locationsCount: z.number().int().nonnegative().nullable(),
  lastDeepSearch: DeepSearchSummarySchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BusinessProfile = z.infer<typeof BusinessProfileSchema>;

export const BusinessMemberSchema = z.object({
  id: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  userId: z.string().uuid(),
  memberRole: z.enum(['owner', 'member']),
  position: z.string().nullable(),
  createdAt: z.string(),
});
export type BusinessMember = z.infer<typeof BusinessMemberSchema>;

export const BusinessSystemSchema = z.object({
  id: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  name: z.string().min(1).max(120),
  category: SystemCategorySchema,
  usageStatus: SystemUsageStatusSchema,
  purpose: z.string().max(240).nullable(),
  updatedAt: z.string(),
});
export type BusinessSystem = z.infer<typeof BusinessSystemSchema>;

export const BusinessRequestSchema = z.object({
  id: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  createdByUserId: z.string().uuid(),
  sourceProjectId: z.string().uuid().nullable().optional(),
  preselectedContractorId: z.string().nullable().optional(),
  rawQuery: z.string(),
  requestType: RequestTypeSchema,
  identifiedProblem: z.string().nullable(),
  rootCauses: z.string().nullable(),
  desiredOutcome: z.string().nullable(),
  diagnosticSummary: z.string().nullable(),
  recommendedSolution: z.string().nullable(),
  selectedSolution: z.string().nullable(),
  status: RequestStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BusinessRequest = z.infer<typeof BusinessRequestSchema>;

export const MAX_BUSINESS_DOCUMENT_BYTES = 10 * 1024 * 1024;

export const SUPPORTED_DOCUMENT_EXTENSIONS = [
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.pdf',
  '.docx',
  '.doc',
] as const;

export const SUPPORTED_DOCUMENT_ACCEPT =
  '.txt,.md,.csv,.json,.pdf,.docx,.doc,application/msword,text/plain,text/markdown,text/csv,application/json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const BusinessDocumentKindSchema = z.enum([
  'technical_spec',
  'process_doc',
  'spreadsheet_or_data',
  'other',
]);
export type BusinessDocumentKind = z.infer<typeof BusinessDocumentKindSchema>;

export const DocumentExtractionStatusSchema = z.enum(['extracted', 'truncated', 'binary_only']);
export type DocumentExtractionStatus = z.infer<typeof DocumentExtractionStatusSchema>;

export const BusinessDocumentSchema = z.object({
  id: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  businessRequestId: z.string().uuid().nullable(),
  uploadedByUserId: z.string().uuid(),
  kind: BusinessDocumentKindSchema,
  originalName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  storageBucket: z.string(),
  storageKey: z.string(),
  extractedTextPreview: z.string().nullable(),
  extractedCharCount: z.number().int().nonnegative(),
  extractionStatus: DocumentExtractionStatusSchema,
  createdAt: z.string(),
});
export type BusinessDocument = z.infer<typeof BusinessDocumentSchema>;

export const DeleteBusinessDocumentResponseSchema = z.object({
  deletedId: z.string().uuid(),
});
export type DeleteBusinessDocumentResponse = z.infer<typeof DeleteBusinessDocumentResponseSchema>;

export const InteractionHistoryItemSchema = z.object({
  id: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  userId: z.string().uuid(),
  businessRequestId: z.string().uuid().nullable(),
  actionType: z.enum([
    'onboarding_completed',
    'deep_search_enriched',
    'field_confirmed',
    'field_corrected',
    'adaptive_context_saved',
    'request_created',
    'document_uploaded',
    'document_deleted',
    'diagnostic_started',
    'diagnostic_answer_recorded',
    'diagnostic_problem_confirmed',
    'diagnostic_problem_corrected',
    'diagnostic_completed',
    'tz_approved',
    'collaboration_proposal_sent',
  ]),
  summary: z.string(),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type InteractionHistoryItem = z.infer<typeof InteractionHistoryItemSchema>;

export const BusinessWorkspaceResponseSchema = z.object({
  profile: BusinessProfileSchema.nullable(),
  member: BusinessMemberSchema.nullable(),
  systems: z.array(BusinessSystemSchema),
  documents: z.array(BusinessDocumentSchema),
  requests: z.array(BusinessRequestSchema),
  recentInteractions: z.array(InteractionHistoryItemSchema),
});
export type BusinessWorkspaceResponse = z.infer<typeof BusinessWorkspaceResponseSchema>;

export const CompleteCustomerOnboardingRequestSchema = z.object({
  customerTrack: CustomerTrackSchema,
  companyName: z.string().trim().min(2).max(120).optional(),
  inn: RussianInnSchema.optional(),
  website: z.string().trim().max(255).optional(),
  businessDescription: z.string().trim().max(2000).optional(),
  initialQuery: z.string().trim().max(4000).optional(),
  requestType: RequestTypeSchema.optional(),
});
export type CompleteCustomerOnboardingRequest = z.infer<
  typeof CompleteCustomerOnboardingRequestSchema
>;

export const EnrichBusinessProfileRequestSchema = z.object({
  companyName: z.string().trim().min(2).max(120).optional(),
  inn: RussianInnSchema.optional(),
  website: z.string().trim().max(255).optional(),
  descriptionHint: z.string().trim().max(1000).optional(),
});
export type EnrichBusinessProfileRequest = z.infer<typeof EnrichBusinessProfileRequestSchema>;

export const CrawlBriefSchema = z.object({
  problem: z.string().trim().max(4000).optional(),
  businessHint: z.string().trim().max(2000).optional(),
  document: z
    .object({
      filename: z.string().trim().min(1).max(255),
      excerpt: z.string().trim().max(1000).optional(),
    })
    .optional(),
});
export type CrawlBrief = z.infer<typeof CrawlBriefSchema>;

export const CrawlEnrichRequestSchema = EnrichBusinessProfileRequestSchema.extend({
  brief: CrawlBriefSchema.optional(),
});
export type CrawlEnrichRequest = z.infer<typeof CrawlEnrichRequestSchema>;

export const CrawlFieldKeySchema = z.enum([
  'company',
  'industry',
  'services',
  'software',
  'scale',
  'contacts',
]);
export type CrawlFieldKey = z.infer<typeof CrawlFieldKeySchema>;
export const CRAWL_FIELD_LABELS: Record<CrawlFieldKey, string> = {
  company: 'Компания',
  industry: 'Отрасль',
  services: 'Услуги',
  software: 'Стек',
  scale: 'Масштаб',
  contacts: 'Контакты',
};

export const CrawlPreviewBlockSchema = z.object({
  id: z.string().min(1).max(100),
  kind: z.enum([
    'nav',
    'hero',
    'heading',
    'paragraph',
    'link',
    'service',
    'stack',
    'contact',
    'jsonld',
  ]),
  text: z.string().min(1).max(240),
  href: z
    .string()
    .max(2048)
    .regex(/^https?:\/\//)
    .optional(),
  label: z.string().min(1).max(80).optional(),
  fieldKey: CrawlFieldKeySchema.optional(),
});
export type CrawlPreviewBlock = z.infer<typeof CrawlPreviewBlockSchema>;

export const MAX_CRAWL_SANITIZED_HTML_CHARS = 1_600_000;

export const CrawlRenderModeSchema = z.enum(['live_dom', 'synthesized_dom', 'brief_dom']);
export type CrawlRenderMode = z.infer<typeof CrawlRenderModeSchema>;

export const CrawlPreviewPageSchema = z.object({
  url: z.string().max(2048),
  path: z.string().min(1).max(2048),
  title: z.string().min(1).max(255),
  host: z.string().max(255),
  protocol: z.enum(['http', 'https', 'brief']),
  blocks: z.array(CrawlPreviewBlockSchema).max(24),
  themeHint: z.enum(['light', 'dark']).optional(),
  status: z.enum(['ok', 'blocked', 'fallback']),
  /**
   * Sanitized HTML+CSS mirror of the real page rendered inside
   * `<iframe sandbox="allow-same-origin" srcdoc={sanitizedHtml}>`.
   * Scripts, event handlers, framed content and CSP/frame metadata are removed,
   * relative asset URLs are absolute and external stylesheets are inlined.
   */
  sanitizedHtml: z.string().max(MAX_CRAWL_SANITIZED_HTML_CHARS).optional(),
  renderMode: CrawlRenderModeSchema.optional(),
});
export type CrawlPreviewPage = z.infer<typeof CrawlPreviewPageSchema>;

export const CrawlEvidenceItemSchema = z.object({
  id: z.string().min(1).max(100),
  fieldKey: CrawlFieldKeySchema,
  label: z.string().min(1).max(80),
  value: z.string().min(1).max(240),
  blockId: CrawlPreviewBlockSchema.shape.id,
  pagePath: CrawlPreviewPageSchema.shape.path,
  confidence: z.number().min(0).max(1),
});
export type CrawlEvidenceItem = z.infer<typeof CrawlEvidenceItemSchema>;

export const CrawlMirrorRequestSchema = z.object({
  url: z.string().trim().min(1).max(500),
});
export type CrawlMirrorRequest = z.infer<typeof CrawlMirrorRequestSchema>;

export const CrawlMirrorResponseSchema = z.object({
  page: CrawlPreviewPageSchema,
  evidence: z.array(CrawlEvidenceItemSchema),
});
export type CrawlMirrorResponse = z.infer<typeof CrawlMirrorResponseSchema>;

export const CrawlStreamPhaseSchema = z.enum(['connecting', 'scanning', 'extracting']);
export type CrawlStreamPhase = z.infer<typeof CrawlStreamPhaseSchema>;

export const CrawlStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status'), phase: CrawlStreamPhaseSchema }),
  z.object({ type: z.literal('page'), page: CrawlPreviewPageSchema }),
  z.object({ type: z.literal('evidence'), evidence: CrawlEvidenceItemSchema }),
  z.object({ type: z.literal('profile_ready'), workspace: BusinessWorkspaceResponseSchema }),
  z.object({
    type: z.literal('fallback'),
    reason: z.enum(['no_website', 'blocked', 'network_disabled']),
    page: CrawlPreviewPageSchema,
  }),
  z.object({ type: z.literal('done') }),
  z.object({
    type: z.literal('error'),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);
export type CrawlStreamEvent = z.infer<typeof CrawlStreamEventSchema>;

export const VerifiableScalarFieldNameSchema = z.enum([
  'industry',
  'businessDescription',
  'businessModel',
  'geography',
]);
export type VerifiableScalarFieldName = z.infer<typeof VerifiableScalarFieldNameSchema>;

export const VerifiableListFieldNameSchema = z.enum([
  'activities',
  'productsAndServices',
  'clientCategories',
]);
export type VerifiableListFieldName = z.infer<typeof VerifiableListFieldNameSchema>;

export const VerifyBusinessProfileFieldsRequestSchema = z.object({
  companyName: z.string().trim().min(2).max(120).optional(),
  customerTrack: CustomerTrackSchema.optional(),
  scalarUpdates: z
    .array(
      z.object({
        field: VerifiableScalarFieldNameSchema,
        action: z.enum(['confirm', 'correct']),
        value: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .optional(),
  listUpdates: z
    .array(
      z.object({
        field: VerifiableListFieldNameSchema,
        action: z.enum(['confirm', 'correct']),
        value: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
      }),
    )
    .optional(),
});
export type VerifyBusinessProfileFieldsRequest = z.infer<
  typeof VerifyBusinessProfileFieldsRequestSchema
>;

export const UpsertAdaptiveContextRequestSchema = z.object({
  employeeRange: EmployeeRangeSchema.nullable().optional(),
  locationsCount: z.number().int().nonnegative().max(100_000).nullable().optional(),
  representativePosition: z.string().trim().max(120).nullable().optional(),
  systems: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        category: SystemCategorySchema,
        usageStatus: SystemUsageStatusSchema,
        purpose: z.string().trim().max(240).optional(),
      }),
    )
    .max(30)
    .optional(),
});
export type UpsertAdaptiveContextRequest = z.infer<typeof UpsertAdaptiveContextRequestSchema>;

export const CreateBusinessRequestInputSchema = z.object({
  rawQuery: z.string().trim().min(3).max(2000),
  requestType: RequestTypeSchema,
  desiredOutcome: z.string().trim().max(500).optional(),
});
export type CreateBusinessRequestInput = z.infer<typeof CreateBusinessRequestInputSchema>;

export const PhoneOtpSessionSchema = AuthSessionResponseSchema.extend({
  businessProfile: BusinessProfileSchema.nullable(),
});
export const PhoneOtpVerificationSchema = z.discriminatedUnion('status', [
  PhoneOtpSessionSchema.extend({ status: z.literal('authenticated') }),
  z.object({
    status: z.literal('registration_required'),
    verificationToken: z.string().uuid(),
    phone: z.string(),
  }),
]);

export const CustomerCompanyContextSchema = z.object({
  company: z.string().trim().max(160),
  website: z.string().trim().max(255),
  industry: z.string().trim().max(160),
  business: z.string().trim().max(2000),
  scale: z.enum(['', 'До 10 человек', '11–50 человек', '51–250 человек', 'Более 250 человек']),
  software: z.string().trim().max(200),
  areas: z.array(z.string().trim().min(1).max(160)).max(20),
});
export type CustomerCompanyContext = z.infer<typeof CustomerCompanyContextSchema>;
export const UpdateCustomerCompanySchema = CustomerCompanyContextSchema.partial();

import { z } from 'zod';

/**
 * FLOW 09 — Партнёрская сеть и отраслевая экспертиза (MVP).
 * Вспомогательный механизм платформы для узкопрофильных и отраслевых бизнес-задач
 * за пределами собственной методологии диагностики. Организуется через куратора
 * без отдельного личного кабинета партнёра в MVP.
 */

// ---------------------------------------------------------------------------
// Раздел 2: Типы партнёров (допускается совмещение нескольких типов)
// ---------------------------------------------------------------------------

export const PartnerTypeSchema = z.enum(['industry_expert', 'niche_consultant', 'partner_company']);
export type PartnerType = z.infer<typeof PartnerTypeSchema>;

export const PARTNER_TYPE_LABELS: Record<PartnerType, string> = {
  industry_expert: 'Отраслевой эксперт',
  niche_consultant: 'Профильный консультант',
  partner_company: 'Компания-партнёр',
};

export const PARTNER_TYPE_DESCRIPTIONS: Record<PartnerType, string> = {
  industry_expert: 'Проводит углублённую диагностику бизнеса с учётом отраслевой специфики',
  niche_consultant: 'Помогает решить конкретную узкоспециализированную проблему',
  partner_company:
    'Обладает компетенциями и ресурсами для комплексной реализации специализированных решений',
};

// ---------------------------------------------------------------------------
// Раздел 3: Формирование партнёрской сети, верификация и бесплатное вступление
// ---------------------------------------------------------------------------

export const PartnerAcquisitionMechanismSchema = z.enum([
  'proactive_search',
  'case_driven_search',
  'self_application',
]);
export type PartnerAcquisitionMechanism = z.infer<typeof PartnerAcquisitionMechanismSchema>;

export const PARTNER_ACQUISITION_MECHANISM_LABELS: Record<PartnerAcquisitionMechanism, string> = {
  proactive_search: 'Проактивный поиск по востребованным отраслям',
  case_driven_search: 'Поиск эксперта под конкретный бизнес-кейс',
  self_application: 'Самостоятельное обращение с предложением о партнёрстве',
};

export const PartnerVerificationStatusSchema = z.enum([
  'applicant',
  'under_review',
  'active',
  'paused',
  'rejected',
  'archived',
]);
export type PartnerVerificationStatus = z.infer<typeof PartnerVerificationStatusSchema>;

export const PARTNER_VERIFICATION_STATUS_LABELS: Record<PartnerVerificationStatus, string> = {
  applicant: 'Заявка на партнёрство',
  under_review: 'На проверке компетенций и условий',
  active: 'Активен в партнёрской сети',
  paused: 'На паузе',
  rejected: 'Отклонён',
  archived: 'В архиве',
};

export const PartnerAvailabilitySchema = z.enum(['available', 'limited', 'busy', 'unavailable']);
export type PartnerAvailability = z.infer<typeof PartnerAvailabilitySchema>;

export const PARTNER_AVAILABILITY_LABELS: Record<PartnerAvailability, string> = {
  available: 'Доступен для новых кейсов',
  limited: 'Ограниченная загрузка',
  busy: 'Занят текущими проектами',
  unavailable: 'Временно недоступен',
};

export const PartnerVerificationChecklistSchema = z.object({
  competenciesChecked: z.boolean().default(false),
  experienceChecked: z.boolean().default(false),
  termsAgreed: z.boolean().default(false),
  verifiedByCuratorName: z.string().nullable().default(null),
  verifiedAt: z.string().nullable().default(null),
  verificationNotes: z.string().max(2000).nullable().default(null),
});
export type PartnerVerificationChecklist = z.infer<typeof PartnerVerificationChecklistSchema>;

// ---------------------------------------------------------------------------
// Раздел 6: Модели взаимодействия (приоритет сохранения кейса в экосистеме)
// ---------------------------------------------------------------------------

export const PartnerInteractionModelSchema = z.enum([
  'expert_involvement',
  'joint_delivery',
  'referral_transfer',
]);
export type PartnerInteractionModel = z.infer<typeof PartnerInteractionModelSchema>;

export const PARTNER_INTERACTION_MODEL_LABELS: Record<PartnerInteractionModel, string> = {
  expert_involvement: 'Экспертное подключение',
  joint_delivery: 'Совместная реализация',
  referral_transfer: 'Реферальная передача',
};

export const PARTNER_INTERACTION_MODEL_DESCRIPTIONS: Record<PartnerInteractionModel, string> = {
  expert_involvement:
    'Партнёр помогает провести отраслевую диагностику, дальнейшая работа остаётся на платформе',
  joint_delivery:
    'Партнёр участвует в разработке и реализации решения совместно с исполнителями платформы',
  referral_transfer: 'Партнёр самостоятельно принимает и реализует проект вне платформы',
};

export const PARTNER_INTERACTION_MODEL_ECOSYSTEM_PRIORITY: Record<
  PartnerInteractionModel,
  { priorityRank: number; keepsCaseInEcosystem: boolean }
> = {
  expert_involvement: { priorityRank: 1, keepsCaseInEcosystem: true },
  joint_delivery: { priorityRank: 2, keepsCaseInEcosystem: true },
  referral_transfer: { priorityRank: 3, keepsCaseInEcosystem: false },
};

// ---------------------------------------------------------------------------
// Раздел 8: Монетизация (конкретные комиссии и регламенты открыты в MVP)
// ---------------------------------------------------------------------------

export const PartnerMonetizationModelSchema = z.enum([
  'expert_service_fee',
  'platform_standard',
  'referral_fee',
  'open_to_agree',
]);
export type PartnerMonetizationModel = z.infer<typeof PartnerMonetizationModelSchema>;

export const PARTNER_MONETIZATION_MODEL_LABELS: Record<PartnerMonetizationModel, string> = {
  expert_service_fee: 'Вознаграждение от оплаченных экспертных услуг',
  platform_standard: 'Стандартная монетизация проекта через платформу',
  referral_fee: 'Реферальное вознаграждение за переданную сделку',
  open_to_agree: 'Индивидуальные условия (открытые комиссии)',
};

export const PartnerCommissionPolicyStatusSchema = z.enum([
  'open_mvp_individual',
  'agreed_individually',
  'settled',
]);
export type PartnerCommissionPolicyStatus = z.infer<typeof PartnerCommissionPolicyStatusSchema>;

export const PARTNER_COMMISSION_POLICY_STATUS_LABELS: Record<
  PartnerCommissionPolicyStatus,
  string
> = {
  open_mvp_individual: 'Индивидуальные условия (открыты на этапе MVP)',
  agreed_individually: 'Индивидуальные условия согласованы сторонами',
  settled: 'Взаиморасчёт зафиксирован',
};

// ---------------------------------------------------------------------------
// Раздел 4: Основной пользовательский сценарий (10 стадий жизненного цикла кейса)
// ---------------------------------------------------------------------------

export const PartnerCaseStageSchema = z.enum([
  'expertise_needed',
  'matching_existing_partner',
  'searching_new_partner',
  'anonymized_lead_sent',
  'terms_alignment',
  'partner_connected',
  'expert_diagnostics_in_progress',
  'returned_to_platform',
  'transferred_to_partner',
  'outcome_recorded',
]);
export type PartnerCaseStage = z.infer<typeof PartnerCaseStageSchema>;

export const PARTNER_CASE_STAGE_LABELS: Record<PartnerCaseStage, string> = {
  expertise_needed: 'Выявлена потребность в отраслевой экспертизе',
  matching_existing_partner: 'Подбор действующего партнёра',
  searching_new_partner: 'Поиск нового партнёра под кейс',
  anonymized_lead_sent: 'Передан обезличенный квалифицированный кейс',
  terms_alignment: 'Согласование условий с партнёром и заказчиком',
  partner_connected: 'Партнёр подключён к кейсу',
  expert_diagnostics_in_progress: 'Экспертная диагностика / совместная работа',
  returned_to_platform: 'Экспертная диагностика завершена, кейс возвращён на платформу',
  transferred_to_partner: 'Полная передача проекта партнёру',
  outcome_recorded: 'Результат сотрудничества зафиксирован',
};

export const PARTNER_CASE_STAGE_ORDER: Record<PartnerCaseStage, number> = {
  expertise_needed: 1,
  matching_existing_partner: 2,
  searching_new_partner: 2,
  anonymized_lead_sent: 3,
  terms_alignment: 4,
  partner_connected: 5,
  expert_diagnostics_in_progress: 6,
  returned_to_platform: 7,
  transferred_to_partner: 7,
  outcome_recorded: 8,
};

// ---------------------------------------------------------------------------
// Раздел 5: Квалифицированный обезличенный лид (8 полей) и согласие заказчика
// ---------------------------------------------------------------------------

export const QualifiedAnonymizedLeadBriefSchema = z.object({
  industry: z.string().trim().min(2).max(200),
  businessScale: z.string().trim().min(2).max(300),
  identifiedProblem: z.string().trim().min(5).max(2000),
  primaryDiagnosticSummary: z.string().trim().min(5).max(3000),
  customerGoals: z.string().trim().min(3).max(1500),
  budgetRange: z.string().trim().min(2).max(300),
  timelineExpectation: z.string().trim().min(2).max(300),
  requiredExpertise: z.string().trim().min(3).max(1500),
  sanitizedFromPii: z.boolean().default(true),
  redactedItemsCount: z.number().int().nonnegative().default(0),
  confidentialityNotice: z
    .string()
    .max(500)
    .default(
      'Обезличенный бриф: контактные данные и конфиденциальная информация заказчика передаются только после получения его явного согласия.',
    ),
});
export type QualifiedAnonymizedLeadBrief = z.infer<typeof QualifiedAnonymizedLeadBriefSchema>;

export const PartnerCustomerConsentStatusSchema = z.enum([
  'not_requested',
  'requested',
  'granted',
  'declined',
  'revoked',
]);
export type PartnerCustomerConsentStatus = z.infer<typeof PartnerCustomerConsentStatusSchema>;

export const PARTNER_CUSTOMER_CONSENT_STATUS_LABELS: Record<PartnerCustomerConsentStatus, string> =
  {
    not_requested: 'Согласие не запрашивалось',
    requested: 'Ожидает согласия заказчика на раскрытие контактов',
    granted: 'Согласие заказчика получено',
    declined: 'Заказчик отклонил передачу контактов',
    revoked: 'Согласие заказчика отозвано',
  };

export const PartnerRevealedCustomerContactsSchema = z.object({
  companyName: z.string().max(200),
  contactName: z.string().max(200),
  email: z.string().max(255).nullable(),
  phone: z.string().max(64).nullable(),
  companyWebsite: z.string().max(255).nullable(),
  sharedConfidentialNote: z.string().max(1500).nullable(),
  revealedAt: z.string(),
});
export type PartnerRevealedCustomerContacts = z.infer<typeof PartnerRevealedCustomerContactsSchema>;

// ---------------------------------------------------------------------------
// Раздел 7: Реестр партнёров (внутренняя база Ассоциации)
// ---------------------------------------------------------------------------

export const PartnerContactsSchema = z.object({
  contactPerson: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().max(64).nullable().default(null),
  telegram: z.string().trim().max(120).nullable().default(null),
  website: z.string().trim().max(255).nullable().default(null),
});
export type PartnerContacts = z.infer<typeof PartnerContactsSchema>;

export const PartnerCooperationTermsSchema = z.object({
  supportedModels: z.array(PartnerInteractionModelSchema).min(1).max(3),
  preferredMonetizationModel: PartnerMonetizationModelSchema.default('open_to_agree'),
  commissionPolicyStatus: PartnerCommissionPolicyStatusSchema.default('open_mvp_individual'),
  commercialTermsNote: z
    .string()
    .trim()
    .max(2000)
    .default('Условия вознаграждения и формат взаимодействия согласуются индивидуально по кейсу.'),
  ndaSigned: z.boolean().default(false),
});
export type PartnerCooperationTerms = z.infer<typeof PartnerCooperationTermsSchema>;

export const PartnerProfileSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string().min(2).max(200),
  organizationName: z.string().max(200).nullable(),
  partnerTypes: z.array(PartnerTypeSchema).min(1).max(3),
  acquisitionMechanism: PartnerAcquisitionMechanismSchema,
  sourceCaseId: z.string().uuid().nullable(),
  contacts: PartnerContactsSchema,
  industries: z.array(z.string().min(1).max(120)).min(1).max(25),
  specializations: z.array(z.string().min(1).max(160)).min(1).max(30),
  region: z.string().max(120).nullable(),
  experienceSummary: z.string().min(5).max(3000),
  confirmedCompetencies: z.array(z.string().min(1).max(200)).max(30),
  portfolioHighlights: z.array(z.string().min(1).max(400)).max(20),
  yearsOfExperience: z.number().int().min(0).max(80).nullable(),
  entryFeeFree: z.literal(true).default(true),
  verificationStatus: PartnerVerificationStatusSchema,
  verificationChecklist: PartnerVerificationChecklistSchema,
  cooperationTerms: PartnerCooperationTermsSchema,
  availability: PartnerAvailabilitySchema,
  availabilityNote: z.string().max(500).nullable(),
  curatorNotes: z.string().max(2000).nullable(),
  casesTransferredCount: z.number().int().nonnegative(),
  completedCasesCount: z.number().int().nonnegative(),
  returnedToPlatformCount: z.number().int().nonnegative(),
  latestFeedbackSummary: z.string().max(1000).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PartnerProfile = z.infer<typeof PartnerProfileSchema>;

// ---------------------------------------------------------------------------
// Разделы 4, 6, 8, 11: Партнёрский кейс, аудит, результат и отраслевой инсайт
// ---------------------------------------------------------------------------

export const PartnerExpertiseTriggerSchema = z.enum([
  'out_of_rag',
  'narrow_industry_specificity',
  'high_complexity',
  'customer_or_curator_request',
]);
export type PartnerExpertiseTrigger = z.infer<typeof PartnerExpertiseTriggerSchema>;

export const PARTNER_EXPERTISE_TRIGGER_LABELS: Record<PartnerExpertiseTrigger, string> = {
  out_of_rag: 'Задача выходит за пределы методологии / RAG диагностики',
  narrow_industry_specificity: 'Узкопрофильная отраслевая специфика',
  high_complexity: 'Высокая сложность или нестандартная архитектура',
  customer_or_curator_request: 'Инициатива куратора / запрос заказчика',
};

export const PartnerCaseMonetizationSchema = z.object({
  model: PartnerMonetizationModelSchema,
  commissionPolicyStatus: PartnerCommissionPolicyStatusSchema,
  agreedTermsNote: z.string().max(2000).nullable(),
  estimatedDealValueRub: z.number().int().nonnegative().nullable(),
  expectedRevenueNote: z.string().max(500).nullable(),
});
export type PartnerCaseMonetization = z.infer<typeof PartnerCaseMonetizationSchema>;

export const PartnerCaseOutcomeStatusSchema = z.enum([
  'diagnostic_completed_returned',
  'joint_delivery_active',
  'joint_delivery_completed',
  'referral_deal_closed',
  'partner_declined',
  'customer_declined',
  'no_suitable_partner',
]);
export type PartnerCaseOutcomeStatus = z.infer<typeof PartnerCaseOutcomeStatusSchema>;

export const PARTNER_CASE_OUTCOME_STATUS_LABELS: Record<PartnerCaseOutcomeStatus, string> = {
  diagnostic_completed_returned: 'Экспертная диагностика завершена, кейс возвращён на платформу',
  joint_delivery_active: 'Запущена совместная реализация с исполнителями платформы',
  joint_delivery_completed: 'Совместная реализация успешно завершена',
  referral_deal_closed: 'Реферальный проект передан и реализован партнёром',
  partner_declined: 'Партнёр отказался от кейса',
  customer_declined: 'Заказчик отказался от привлечения партнёра',
  no_suitable_partner: 'Подходящий партнёр не найден',
};

export const PartnerMethodologyInsightSchema = z.object({
  industry: z.string().trim().min(2).max(160),
  problemPattern: z.string().trim().min(5).max(1500),
  recommendedApproach: z.string().trim().min(5).max(1500),
  diagnosticTakeaways: z.string().trim().min(5).max(2000),
  confidentialityVerified: z.boolean().default(true),
  publishedToDiagnosticRag: z.boolean().default(false),
  ragCaseId: z.string().nullable().default(null),
});
export type PartnerMethodologyInsight = z.infer<typeof PartnerMethodologyInsightSchema>;

export const PartnerCaseOutcomeSchema = z.object({
  status: PartnerCaseOutcomeStatusSchema,
  summary: z.string().trim().min(5).max(3000),
  returnedToPlatform: z.boolean(),
  customerFeedback: z.string().max(1500).nullable(),
  partnerFeedback: z.string().max(1500).nullable(),
  curatorEvaluationNote: z.string().max(1500).nullable(),
  methodologyInsight: PartnerMethodologyInsightSchema.nullable(),
  recordedByCuratorName: z.string(),
  recordedAt: z.string(),
});
export type PartnerCaseOutcome = z.infer<typeof PartnerCaseOutcomeSchema>;

export const PartnerCaseAuditEntrySchema = z.object({
  id: z.string().uuid(),
  stage: PartnerCaseStageSchema,
  action: z.string().max(120),
  actorRole: z.enum(['curator', 'manager', 'customer', 'system']),
  actorName: z.string().max(160),
  note: z.string().max(1500),
  createdAt: z.string(),
});
export type PartnerCaseAuditEntry = z.infer<typeof PartnerCaseAuditEntrySchema>;

export const PartnerCaseSchema = z.object({
  id: z.string().uuid(),
  caseNumber: z.string(),
  diagnosticSessionId: z.string().uuid().nullable(),
  businessRequestId: z.string().uuid().nullable(),
  customerUserId: z.string().uuid().nullable(),
  projectTitle: z.string().min(2).max(240),
  expertiseTrigger: PartnerExpertiseTriggerSchema,
  expertiseReason: z.string().min(5).max(2000),
  stage: PartnerCaseStageSchema,
  partnerId: z.string().uuid().nullable(),
  partnerDisplayName: z.string().nullable(),
  partnerTypes: z.array(PartnerTypeSchema).default([]),
  searchMode: z.enum(['existing_partner', 'new_partner_search']).nullable(),
  newPartnerSearchBrief: z.string().max(2000).nullable(),
  leadBrief: QualifiedAnonymizedLeadBriefSchema,
  interactionModel: PartnerInteractionModelSchema.nullable(),
  keepsCaseInEcosystem: z.boolean(),
  ecosystemExitReason: z.string().max(1500).nullable(),
  monetization: PartnerCaseMonetizationSchema,
  customerConsentStatus: PartnerCustomerConsentStatusSchema,
  customerConsentRequestedAt: z.string().nullable(),
  customerConsentDecidedAt: z.string().nullable(),
  customerConsentNote: z.string().max(1500).nullable(),
  revealedCustomerContacts: PartnerRevealedCustomerContactsSchema.nullable(),
  leadSentAt: z.string().nullable(),
  partnerConnectedAt: z.string().nullable(),
  returnedToPlatformAt: z.string().nullable(),
  expertDiagnosticSummaryForPlatform: z.string().max(3000).nullable(),
  outcome: PartnerCaseOutcomeSchema.nullable(),
  auditLog: z.array(PartnerCaseAuditEntrySchema),
  assignedCuratorUserId: z.string().uuid().nullable(),
  assignedCuratorName: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PartnerCase = z.infer<typeof PartnerCaseSchema>;

export const PartnerCaseSummaryForPartnerSchema = z.object({
  id: z.string().uuid(),
  caseNumber: z.string(),
  projectTitle: z.string(),
  industry: z.string(),
  stage: PartnerCaseStageSchema,
  interactionModel: PartnerInteractionModelSchema.nullable(),
  outcomeStatus: PartnerCaseOutcomeStatusSchema.nullable(),
  returnedToPlatform: z.boolean(),
  feedbackSummary: z.string().nullable(),
  updatedAt: z.string(),
});
export type PartnerCaseSummaryForPartner = z.infer<typeof PartnerCaseSummaryForPartnerSchema>;

// ---------------------------------------------------------------------------
// Раздел 10: Явная граница MVP vs Post-MVP
// ---------------------------------------------------------------------------

export const PARTNER_NETWORK_MVP_BOUNDARY = {
  inMvp: [
    'Внутренний реестр партнёров Ассоциации с поддержкой 3 типов и их совмещения',
    'Три механизма привлечения (проактивный поиск, поиск под кейс, входящая заявка) с бесплатным вступлением',
    'Ручной поиск, проверка компетенций/опыта/условий и подбор партнёра куратором',
    'Передача обезличенного квалифицированного брифа (8 полей) и шлюз согласия заказчика на раскрытие контактов',
    'Три модели взаимодействия с приоритетом сохранения кейса внутри экосистемы и открытыми условиями монетизации',
    'Фиксация результата сотрудничества куратором и пополнение обезличенной отраслевой базы диагностики (RAG)',
  ],
  postMvp: [
    'Отдельный личный кабинет партнёра',
    'Автоматизированный скоринг и автоподбор партнёров',
    'Автоматическая маршрутизация лидов',
    'Аналитика и публичный числовой рейтинг партнёров',
    'Автоматизация реферальных выплат и биллинга комиссий',
  ],
} as const;

// ---------------------------------------------------------------------------
// API Request / Response Schemas
// ---------------------------------------------------------------------------

const UniquePartnerTypesSchema = z
  .array(PartnerTypeSchema)
  .min(1, 'Укажите минимум один тип партнёра')
  .max(3)
  .transform((items) => Array.from(new Set(items)));

export const SubmitPartnerApplicationInputSchema = z.object({
  displayName: z.string().trim().min(2).max(200),
  organizationName: z.string().trim().max(200).nullable().optional(),
  partnerTypes: UniquePartnerTypesSchema,
  contacts: PartnerContactsSchema,
  industries: z.array(z.string().trim().min(1).max(120)).min(1).max(25),
  specializations: z.array(z.string().trim().min(1).max(160)).min(1).max(30),
  region: z.string().trim().max(120).nullable().optional(),
  experienceSummary: z.string().trim().min(10).max(3000),
  portfolioHighlights: z.array(z.string().trim().min(1).max(400)).max(20).optional().default([]),
  yearsOfExperience: z.number().int().min(0).max(80).nullable().optional(),
  supportedModels: z
    .array(PartnerInteractionModelSchema)
    .min(1)
    .max(3)
    .optional()
    .default(['expert_involvement', 'joint_delivery']),
  commercialTermsNote: z.string().trim().max(2000).optional(),
  availability: PartnerAvailabilitySchema.optional().default('available'),
});
export type SubmitPartnerApplicationInput = z.infer<typeof SubmitPartnerApplicationInputSchema>;

export const SubmitPartnerApplicationResponseSchema = z.object({
  partnerId: z.string().uuid(),
  displayName: z.string(),
  verificationStatus: PartnerVerificationStatusSchema,
  entryFeeFree: z.literal(true),
  message: z.string(),
  createdAt: z.string(),
});
export type SubmitPartnerApplicationResponse = z.infer<
  typeof SubmitPartnerApplicationResponseSchema
>;

export const CreatePartnerInputSchema = z.object({
  displayName: z.string().trim().min(2).max(200),
  organizationName: z.string().trim().max(200).nullable().optional(),
  partnerTypes: UniquePartnerTypesSchema,
  acquisitionMechanism: PartnerAcquisitionMechanismSchema.default('proactive_search'),
  sourceCaseId: z.string().uuid().nullable().optional(),
  contacts: PartnerContactsSchema,
  industries: z.array(z.string().trim().min(1).max(120)).min(1).max(25),
  specializations: z.array(z.string().trim().min(1).max(160)).min(1).max(30),
  region: z.string().trim().max(120).nullable().optional(),
  experienceSummary: z.string().trim().min(5).max(3000),
  confirmedCompetencies: z.array(z.string().trim().min(1).max(200)).max(30).optional().default([]),
  portfolioHighlights: z.array(z.string().trim().min(1).max(400)).max(20).optional().default([]),
  yearsOfExperience: z.number().int().min(0).max(80).nullable().optional(),
  cooperationTerms: PartnerCooperationTermsSchema.optional(),
  availability: PartnerAvailabilitySchema.optional().default('available'),
  availabilityNote: z.string().trim().max(500).nullable().optional(),
  curatorNotes: z.string().trim().max(2000).nullable().optional(),
});
export type CreatePartnerInput = z.infer<typeof CreatePartnerInputSchema>;

export const UpdatePartnerInputSchema = z.object({
  displayName: z.string().trim().min(2).max(200).optional(),
  organizationName: z.string().trim().max(200).nullable().optional(),
  partnerTypes: UniquePartnerTypesSchema.optional(),
  contacts: PartnerContactsSchema.optional(),
  industries: z.array(z.string().trim().min(1).max(120)).min(1).max(25).optional(),
  specializations: z.array(z.string().trim().min(1).max(160)).min(1).max(30).optional(),
  region: z.string().trim().max(120).nullable().optional(),
  experienceSummary: z.string().trim().min(5).max(3000).optional(),
  confirmedCompetencies: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
  portfolioHighlights: z.array(z.string().trim().min(1).max(400)).max(20).optional(),
  yearsOfExperience: z.number().int().min(0).max(80).nullable().optional(),
  cooperationTerms: PartnerCooperationTermsSchema.optional(),
  availability: PartnerAvailabilitySchema.optional(),
  availabilityNote: z.string().trim().max(500).nullable().optional(),
  curatorNotes: z.string().trim().max(2000).nullable().optional(),
});
export type UpdatePartnerInput = z.infer<typeof UpdatePartnerInputSchema>;

export const VerifyPartnerInputSchema = z.object({
  targetStatus: PartnerVerificationStatusSchema,
  competenciesChecked: z.boolean(),
  experienceChecked: z.boolean(),
  termsAgreed: z.boolean(),
  confirmedCompetencies: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
  ndaSigned: z.boolean().optional(),
  commercialTermsNote: z.string().trim().max(2000).optional(),
  verificationNotes: z.string().trim().max(2000).nullable().optional(),
});
export type VerifyPartnerInput = z.infer<typeof VerifyPartnerInputSchema>;

export const ListPartnersQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  partnerType: PartnerTypeSchema.optional(),
  verificationStatus: PartnerVerificationStatusSchema.optional(),
  availability: PartnerAvailabilitySchema.optional(),
  acquisitionMechanism: PartnerAcquisitionMechanismSchema.optional(),
  industry: z.string().trim().max(120).optional(),
});
export type ListPartnersQuery = z.infer<typeof ListPartnersQuerySchema>;

export const ListPartnersResponseSchema = z.object({
  partners: z.array(PartnerProfileSchema),
  totalCount: z.number().int().nonnegative(),
});
export type ListPartnersResponse = z.infer<typeof ListPartnersResponseSchema>;

export const PartnerDetailResponseSchema = z.object({
  partner: PartnerProfileSchema,
  caseHistory: z.array(PartnerCaseSummaryForPartnerSchema),
});
export type PartnerDetailResponse = z.infer<typeof PartnerDetailResponseSchema>;

export const EligiblePartnerProjectSchema = z.object({
  sessionId: z.string().uuid(),
  businessRequestId: z.string().uuid(),
  customerUserId: z.string().uuid(),
  projectTitle: z.string(),
  industry: z.string(),
  sessionStatus: z.string(),
  ragCoverage: z.string().nullable(),
  estimatedComplexity: z.string().nullable(),
  suggestedTrigger: PartnerExpertiseTriggerSchema,
  existingPartnerCaseId: z.string().uuid().nullable(),
  existingPartnerCaseStage: PartnerCaseStageSchema.nullable(),
  updatedAt: z.string(),
});
export type EligiblePartnerProject = z.infer<typeof EligiblePartnerProjectSchema>;

export const ListEligiblePartnerProjectsResponseSchema = z.object({
  projects: z.array(EligiblePartnerProjectSchema),
});
export type ListEligiblePartnerProjectsResponse = z.infer<
  typeof ListEligiblePartnerProjectsResponseSchema
>;

export const CreatePartnerCaseInputSchema = z.object({
  diagnosticSessionId: z.string().uuid().nullable().optional(),
  projectTitle: z.string().trim().min(2).max(240).optional(),
  expertiseTrigger: PartnerExpertiseTriggerSchema.default('narrow_industry_specificity'),
  expertiseReason: z.string().trim().min(5).max(2000),
  leadBriefOverrides: QualifiedAnonymizedLeadBriefSchema.partial().optional(),
});
export type CreatePartnerCaseInput = z.infer<typeof CreatePartnerCaseInputSchema>;

export const ListPartnerCasesQuerySchema = z.object({
  stage: PartnerCaseStageSchema.optional(),
  interactionModel: PartnerInteractionModelSchema.optional(),
  partnerId: z.string().uuid().optional(),
  consentStatus: PartnerCustomerConsentStatusSchema.optional(),
});
export type ListPartnerCasesQuery = z.infer<typeof ListPartnerCasesQuerySchema>;

export const ListPartnerCasesResponseSchema = z.object({
  cases: z.array(PartnerCaseSchema),
  totalCount: z.number().int().nonnegative(),
});
export type ListPartnerCasesResponse = z.infer<typeof ListPartnerCasesResponseSchema>;

export const PartnerCaseDetailResponseSchema = z.object({
  partnerCase: PartnerCaseSchema,
  matchedPartner: PartnerProfileSchema.nullable(),
});
export type PartnerCaseDetailResponse = z.infer<typeof PartnerCaseDetailResponseSchema>;

export const UpdatePartnerLeadBriefInputSchema = z.object({
  industry: z.string().trim().min(2).max(200).optional(),
  businessScale: z.string().trim().min(2).max(300).optional(),
  identifiedProblem: z.string().trim().min(5).max(2000).optional(),
  primaryDiagnosticSummary: z.string().trim().min(5).max(3000).optional(),
  customerGoals: z.string().trim().min(3).max(1500).optional(),
  budgetRange: z.string().trim().min(2).max(300).optional(),
  timelineExpectation: z.string().trim().min(2).max(300).optional(),
  requiredExpertise: z.string().trim().min(3).max(1500).optional(),
});
export type UpdatePartnerLeadBriefInput = z.infer<typeof UpdatePartnerLeadBriefInputSchema>;

export const MatchPartnerToCaseInputSchema = z.object({
  mode: z.enum(['existing_partner', 'new_partner_search']),
  partnerId: z.string().uuid().nullable().optional(),
  searchBrief: z.string().trim().max(2000).nullable().optional(),
  curatorNote: z.string().trim().max(1500).optional(),
});
export type MatchPartnerToCaseInput = z.infer<typeof MatchPartnerToCaseInputSchema>;

export const SendAnonymizedLeadInputSchema = z.object({
  partnerId: z.string().uuid().optional(),
  deliveryChannelNote: z.string().trim().max(1000).optional(),
});
export type SendAnonymizedLeadInput = z.infer<typeof SendAnonymizedLeadInputSchema>;

export const AlignPartnerCaseTermsInputSchema = z.object({
  interactionModel: PartnerInteractionModelSchema,
  ecosystemExitReason: z.string().trim().max(1500).nullable().optional(),
  monetizationModel: PartnerMonetizationModelSchema.default('open_to_agree'),
  commissionPolicyStatus: PartnerCommissionPolicyStatusSchema.default('open_mvp_individual'),
  agreedTermsNote: z.string().trim().max(2000).nullable().optional(),
  estimatedDealValueRub: z.number().int().nonnegative().nullable().optional(),
  expectedRevenueNote: z.string().trim().max(500).nullable().optional(),
  requestCustomerConsent: z.boolean().default(true),
  curatorNote: z.string().trim().max(1500).optional(),
});
export type AlignPartnerCaseTermsInput = z.infer<typeof AlignPartnerCaseTermsInputSchema>;

export const DecidePartnerCustomerConsentInputSchema = z.object({
  decision: z.enum(['granted', 'declined', 'revoked']),
  sharedConfidentialNote: z.string().trim().max(1500).nullable().optional(),
  customerNote: z.string().trim().max(1500).nullable().optional(),
});
export type DecidePartnerCustomerConsentInput = z.infer<
  typeof DecidePartnerCustomerConsentInputSchema
>;

export const ConnectPartnerToCaseInputSchema = z.object({
  startDiagnosticsImmediately: z.boolean().default(false),
  curatorNote: z.string().trim().max(1500).optional(),
});
export type ConnectPartnerToCaseInput = z.infer<typeof ConnectPartnerToCaseInputSchema>;

export const TransitionPartnerCaseInputSchema = z.object({
  targetStage: z.enum([
    'expert_diagnostics_in_progress',
    'returned_to_platform',
    'transferred_to_partner',
  ]),
  expertDiagnosticSummaryForPlatform: z.string().trim().max(3000).nullable().optional(),
  curatorNote: z.string().trim().max(1500).optional(),
});
export type TransitionPartnerCaseInput = z.infer<typeof TransitionPartnerCaseInputSchema>;

export const RecordPartnerCaseOutcomeInputSchema = z.object({
  status: PartnerCaseOutcomeStatusSchema,
  summary: z.string().trim().min(5).max(3000),
  returnedToPlatform: z.boolean(),
  customerFeedback: z.string().trim().max(1500).nullable().optional(),
  partnerFeedback: z.string().trim().max(1500).nullable().optional(),
  curatorEvaluationNote: z.string().trim().max(1500).nullable().optional(),
  monetizationStatus: PartnerCommissionPolicyStatusSchema.optional(),
  methodologyInsight: z
    .object({
      industry: z.string().trim().min(2).max(160),
      problemPattern: z.string().trim().min(5).max(1500),
      recommendedApproach: z.string().trim().min(5).max(1500),
      diagnosticTakeaways: z.string().trim().min(5).max(2000),
      publishToDiagnosticRag: z.boolean().default(true),
    })
    .nullable()
    .optional(),
});
export type RecordPartnerCaseOutcomeInput = z.infer<typeof RecordPartnerCaseOutcomeInputSchema>;

export const CustomerProjectPartnerCaseSchema = z.object({
  id: z.string().uuid(),
  caseNumber: z.string(),
  diagnosticSessionId: z.string().uuid(),
  projectTitle: z.string(),
  stage: PartnerCaseStageSchema,
  expertiseReason: z.string(),
  partnerSummary: z
    .object({
      displayName: z.string(),
      organizationName: z.string().nullable(),
      partnerTypes: z.array(PartnerTypeSchema),
      industries: z.array(z.string()),
      specializations: z.array(z.string()),
      experienceSummary: z.string(),
    })
    .nullable(),
  interactionModel: PartnerInteractionModelSchema.nullable(),
  keepsCaseInEcosystem: z.boolean(),
  ecosystemExitReason: z.string().nullable(),
  leadBrief: QualifiedAnonymizedLeadBriefSchema,
  customerConsentStatus: PartnerCustomerConsentStatusSchema,
  customerConsentRequestedAt: z.string().nullable(),
  customerConsentDecidedAt: z.string().nullable(),
  customerConsentNote: z.string().max(1500).nullable(),
  contactsDisclosedToPartner: z.boolean(),
  expertDiagnosticSummaryForPlatform: z.string().nullable(),
  outcomeStatus: PartnerCaseOutcomeStatusSchema.nullable(),
  outcomeSummary: z.string().nullable(),
  updatedAt: z.string(),
});
export type CustomerProjectPartnerCase = z.infer<typeof CustomerProjectPartnerCaseSchema>;

export const CustomerProjectPartnerCaseResponseSchema = z.object({
  partnerCase: CustomerProjectPartnerCaseSchema.nullable(),
});
export type CustomerProjectPartnerCaseResponse = z.infer<
  typeof CustomerProjectPartnerCaseResponseSchema
>;

export const PartnerNetworkOverviewResponseSchema = z.object({
  partnersTotal: z.number().int().nonnegative(),
  activePartnersCount: z.number().int().nonnegative(),
  availablePartnersCount: z.number().int().nonnegative(),
  pendingApplicationsCount: z.number().int().nonnegative(),
  casesTotal: z.number().int().nonnegative(),
  activeCasesCount: z.number().int().nonnegative(),
  awaitingCustomerConsentCount: z.number().int().nonnegative(),
  returnedToPlatformCount: z.number().int().nonnegative(),
  referralTransfersCount: z.number().int().nonnegative(),
  publishedMethodologyInsightsCount: z.number().int().nonnegative(),
  mvpBoundary: z.object({
    inMvp: z.array(z.string()),
    postMvp: z.array(z.string()),
  }),
});
export type PartnerNetworkOverviewResponse = z.infer<typeof PartnerNetworkOverviewResponseSchema>;

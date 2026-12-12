import { z } from 'zod';
import { type SolutionApproach, SolutionApproachSchema } from './diagnostic';
import { CoreMatcherCaseMetaSchema } from './matching-v2';
import {
  CaseCompletionStatusSchema,
  ContractorAvailabilityInfoSchema,
  ContractorViolationRecordSchema,
  ObligationOutcomeRecordSchema,
  ReputationSnapshotSchema,
  VerifiedImplementationMetricPublicSchema,
} from './reputation-matching';

/**
 * Parameter 1: Organizational work format (independent of legal status, Section 6).
 */
export const ContractorOrganizationFormatSchema = z.enum(['individual', 'team', 'company']);
export type ContractorOrganizationFormat = z.infer<typeof ContractorOrganizationFormatSchema>;

export const CONTRACTOR_ORGANIZATION_FORMAT_LABELS: Record<ContractorOrganizationFormat, string> = {
  individual: 'Индивидуальный специалист',
  team: 'Команда специалистов',
  company: 'IT-компания или студия',
};

/**
 * Parameter 2: Legal status (independent of organizational work format, Section 6).
 */
export const ContractorLegalStatusSchema = z.enum([
  'self_employed',
  'sole_proprietor',
  'legal_entity',
  'individual_no_status',
]);
export type ContractorLegalStatus = z.infer<typeof ContractorLegalStatusSchema>;

export const CONTRACTOR_LEGAL_STATUS_LABELS: Record<ContractorLegalStatus, string> = {
  self_employed: 'Самозанятый (НПД)',
  sole_proprietor: 'Индивидуальный предприниматель (ИП)',
  legal_entity: 'Юридическое лицо (ООО / АО)',
  individual_no_status: 'Физическое лицо без специального статуса',
};

export const ContractorWorkFormatSchema = z.enum(['remote', 'onsite', 'hybrid']);
export type ContractorWorkFormat = z.infer<typeof ContractorWorkFormatSchema>;

export const CONTRACTOR_WORK_FORMAT_LABELS: Record<ContractorWorkFormat, string> = {
  remote: 'Удалённо',
  onsite: 'Очно',
  hybrid: 'Удалённо и очно',
};

/**
 * Structured Services Dictionary — what work the contractor performs (Section 8).
 */
export const CONTRACTOR_SERVICE_OPTIONS: ReadonlyArray<string> = [
  'Аудит и консалтинг',
  'Проектирование',
  'Разработка программного обеспечения',
  'Интеграция информационных систем',
  'Автоматизация бизнес-процессов',
  'Внедрение готовых продуктов',
  'Настройка программного обеспечения',
  'Разработка ИИ-решений',
  'Аналитика данных',
  'Техническая поддержка',
];

/**
 * Structured Solution Types Dictionary — what product/system the contractor builds (Section 8).
 */
export const CONTRACTOR_SOLUTION_TYPE_OPTIONS: ReadonlyArray<string> = [
  'CRM-система',
  'ERP-система',
  'Веб-приложение',
  'Мобильное приложение',
  'Приложение с использованием ИИ',
  'ИИ-ассистент',
  'Чат-бот',
  'RAG-система',
  'Аналитическая система',
  'BI-система',
  'Система автоматизации документооборота',
  'Интеграция информационных систем',
  'Система компьютерного зрения',
  'Система прогнозирования',
  'RPA-решение',
  'Внутренняя корпоративная система',
];

/**
 * Structured Technology & Systems Stack Dictionary (Section 8).
 */
export const CONTRACTOR_TECH_STACK_OPTIONS: ReadonlyArray<string> = [
  '1С',
  'Битрикс24',
  'amoCRM',
  'МойСклад',
  'ЭДО (Диадок / СБИС)',
  'PostgreSQL',
  'Python',
  'TypeScript / Node.js',
  'React',
  'FastAPI',
  'GigaChat / YandexGPT',
  'LLM / RAG',
  'OCR / Компьютерное зрение',
  'BI / DataLens / Power BI',
  'Telegram / WhatsApp API',
  'Docker / On-Premise (152-ФЗ)',
];

/**
 * Deterministic bridge mapping contractor services & solution types to diagnostic SolutionApproach.
 */
export function deriveSupportedApproachesFromProfile(
  services: ReadonlyArray<string>,
  solutionTypes: ReadonlyArray<string>,
): SolutionApproach[] {
  const joined = `${services.join(' ')} ${solutionTypes.join(' ')}`.toLowerCase();
  const result = new Set<SolutionApproach>();

  if (joined.includes('аудит') || joined.includes('консалтинг')) {
    result.add('process_optimization');
    result.add('organizational_change');
  }
  if (joined.includes('интеграц')) {
    result.add('system_integration');
  }
  if (joined.includes('настройк') || joined.includes('crm') || joined.includes('erp')) {
    result.add('existing_software_config');
  }
  if (joined.includes('внедрение готовых')) {
    result.add('off_the_shelf_software');
  }
  if (
    joined.includes('автоматизац') ||
    joined.includes('rpa') ||
    joined.includes('документооборот')
  ) {
    result.add('algorithmic_automation');
  }
  if (
    joined.includes('веб-прилож') ||
    joined.includes('мобильн') ||
    joined.includes('корпоративн') ||
    joined.includes('разработка программного') ||
    joined.includes('аналитическ') ||
    joined.includes('bi-систем')
  ) {
    result.add('custom_development');
  }
  if (
    joined.includes('ии') ||
    joined.includes('rag') ||
    joined.includes('чат-бот') ||
    joined.includes('компьютерного зрения') ||
    joined.includes('прогнозир')
  ) {
    result.add('ai_solution');
    result.add('combined_solution');
  }

  if (result.size === 0) {
    result.add('custom_development');
  }
  return Array.from(result);
}

export const DictionaryProposalKindSchema = z.enum([
  'service',
  'solution_type',
  'technology',
  'industry',
]);
export type DictionaryProposalKind = z.infer<typeof DictionaryProposalKindSchema>;

export const CustomDictionaryProposalSchema = z.object({
  id: z.string(),
  dictionaryKind: DictionaryProposalKindSchema,
  proposedValue: z.string().min(2).max(120),
  status: z.enum(['pending', 'approved', 'rejected']),
  createdAt: z.string(),
});
export type CustomDictionaryProposal = z.infer<typeof CustomDictionaryProposalSchema>;

/**
 * Manual Verification Lifecycle Status (Section 15).
 */
export const ContractorVerificationLifecycleStatusSchema = z.enum([
  'draft',
  'pending_review',
  'needs_clarification',
  'approved',
  'rejected',
  'suspended',
]);
export type ContractorVerificationLifecycleStatus = z.infer<
  typeof ContractorVerificationLifecycleStatusSchema
>;

export const CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS: Record<
  ContractorVerificationLifecycleStatus,
  string
> = {
  draft: 'Черновик (не отправлен на проверку)',
  pending_review: 'На проверке у менеджера',
  needs_clarification: 'Требуются уточнения',
  approved: 'Одобрено (допуск к заказам открыт)',
  rejected: 'Отклонено',
  suspended: 'Допуск приостановлен',
};

export const PayoutRequisitesSchema = z.object({
  bankName: z.string().trim().min(2).max(160),
  bik: z
    .string()
    .trim()
    .regex(/^\d{9}$/, 'БИК должен состоять из 9 цифр'),
  settlementAccount: z
    .string()
    .trim()
    .regex(/^\d{20}$/, 'Расчётный счёт состоит из 20 цифр'),
  correspondentAccount: z
    .string()
    .trim()
    .regex(/^\d{20}$/, 'Корреспондентский счёт состоит из 20 цифр'),
});
export type PayoutRequisites = z.infer<typeof PayoutRequisitesSchema>;

export const LegalEntityFinancialSummarySchema = z.object({
  reportingYear: z.number().int().min(2015).max(2035),
  revenueRub: z.number().int().nonnegative(),
  netProfitRub: z.number().int(),
  headcount: z.number().int().nonnegative().nullable(),
  revenueTrendLabel: z.string(),
  riskNotes: z.array(z.string()),
});
export type LegalEntityFinancialSummary = z.infer<typeof LegalEntityFinancialSummarySchema>;

export const FinancialDiscrepancyAlertSchema = z.object({
  hasDiscrepancy: z.boolean(),
  claimedPortfolioCostRub: z.number().int().nonnegative(),
  reportedRevenueRub: z.number().int().nonnegative().nullable(),
  ratio: z.number().nullable(),
  explanationHint: z.string(),
});
export type FinancialDiscrepancyAlert = z.infer<typeof FinancialDiscrepancyAlertSchema>;

/**
 * Pure helper detecting material discrepancy between claimed commercial case costs
 * on the current legal entity and official revenue (Section 13). Never auto-rejects.
 */
export function detectFinancialDiscrepancy(
  legalStatus: ContractorLegalStatus,
  currentInn: string | null,
  financialSummary: LegalEntityFinancialSummary | null,
  commercialCases: ReadonlyArray<{
    costRub: number | null;
    executionLegalEntityInn: string | null;
  }>,
): FinancialDiscrepancyAlert {
  const claimedOnCurrentEntity = commercialCases.reduce((sum, item) => {
    if (!item.costRub || item.costRub <= 0) {
      return sum;
    }
    const executedElsewhere =
      item.executionLegalEntityInn &&
      currentInn &&
      item.executionLegalEntityInn.trim() !== currentInn.trim();
    return executedElsewhere ? sum : sum + item.costRub;
  }, 0);

  if (legalStatus !== 'legal_entity' || !financialSummary) {
    return {
      hasDiscrepancy: false,
      claimedPortfolioCostRub: claimedOnCurrentEntity,
      reportedRevenueRub: financialSummary?.revenueRub ?? null,
      ratio: null,
      explanationHint:
        'Публичная бухгалтерская сверка применяется только к юридическим лицам при наличии отчётности.',
    };
  }

  const revenue = financialSummary.revenueRub;
  const ratio = revenue > 0 ? Number((claimedOnCurrentEntity / revenue).toFixed(2)) : null;
  const hasDiscrepancy =
    claimedOnCurrentEntity > 0 && (revenue === 0 || claimedOnCurrentEntity > revenue * 1.5);

  return {
    hasDiscrepancy,
    claimedPortfolioCostRub: claimedOnCurrentEntity,
    reportedRevenueRub: revenue,
    ratio,
    explanationHint: hasDiscrepancy
      ? `Сумма заявленных кейсов по текущему юрлицу (${claimedOnCurrentEntity.toLocaleString('ru-RU')} ₽) существенно превышает публичную выручку (${revenue.toLocaleString('ru-RU')} ₽). Проверьте комментарий исполнителя: возможен субподряд, смена юрлица или многолетний контракт.`
      : 'Существенных расхождений между заявленным портфолио и публичной выручкой не выявлено.',
  };
}

export const ContractorLegalProfileSchema = z.object({
  legalStatus: ContractorLegalStatusSchema,
  inn: z.string().nullable(),
  legalName: z.string().nullable(),
  ogrnOrOgrnip: z.string().nullable(),
  entityStatus: z.string().nullable(),
  registrationDate: z.string().nullable(),
  regionName: z.string().nullable(),
  representativeFullName: z.string().nullable(),
  representativePosition: z.string().nullable(),
  authorityConfirmed: z.boolean(),
  selfEmployedStatusConfirmed: z.boolean(),
  autoFilledByInn: z.boolean(),
  financialSummary: LegalEntityFinancialSummarySchema.nullable(),
  payoutRequisites: PayoutRequisitesSchema.nullable(),
  updatedAt: z.string().nullable(),
});
export type ContractorLegalProfile = z.infer<typeof ContractorLegalProfileSchema>;

export const ManagerVerificationDecisionRecordSchema = z.object({
  id: z.string(),
  decision: ContractorVerificationLifecycleStatusSchema,
  comment: z.string(),
  decidedByUserId: z.string(),
  decidedByName: z.string(),
  decidedAt: z.string(),
});
export type ManagerVerificationDecisionRecord = z.infer<
  typeof ManagerVerificationDecisionRecordSchema
>;

/**
 * Portfolio Case Entities & Supporting Confidential Documents (Sections 14, 16–22).
 */
export const CaseProjectKindSchema = z.enum(['commercial', 'non_commercial']);
export type CaseProjectKind = z.infer<typeof CaseProjectKindSchema>;

export const CaseOriginSchema = z.enum(['external', 'platform_safe_deal']);
export type CaseOrigin = z.infer<typeof CaseOriginSchema>;

export const NonCommercialSubtypeSchema = z.enum([
  'academic',
  'pet_project',
  'hackathon',
  'open_source',
  'own_product',
  'other',
]);
export type NonCommercialSubtype = z.infer<typeof NonCommercialSubtypeSchema>;

export const NON_COMMERCIAL_SUBTYPE_LABELS: Record<NonCommercialSubtype, string> = {
  academic: 'Учебный проект',
  pet_project: 'Пет-проект',
  hackathon: 'Хакатонный проект',
  open_source: 'Open-source разработка',
  own_product: 'Собственный продукт',
  other: 'Иной некоммерческий проект',
};

export const CaseVerificationStatusSchema = z.enum([
  'draft',
  'unverified',
  'pending_review',
  'needs_clarification',
  'partially_verified',
  'verified',
  'rejected',
]);
export type CaseVerificationStatus = z.infer<typeof CaseVerificationStatusSchema>;

export const CASE_VERIFICATION_STATUS_LABELS: Record<CaseVerificationStatus, string> = {
  draft: 'Черновик',
  unverified: 'Без документальной проверки',
  pending_review: 'Документы на проверке у менеджера',
  needs_clarification: 'Требуются уточнения по документам',
  partially_verified: 'Частично подтверждены отдельные факты',
  verified: 'Подтверждённый опыт',
  rejected: 'Документы отклонены',
};

export const SupportingDocumentKindSchema = z.enum([
  'contract_proof',
  'execution_or_payment_proof',
]);
export type SupportingDocumentKind = z.infer<typeof SupportingDocumentKindSchema>;

export const SUPPORTING_DOCUMENT_KIND_LABELS: Record<SupportingDocumentKind, string> = {
  contract_proof: 'Договор / заказ / спецификация (факт проекта)',
  execution_or_payment_proof: 'Акт приёмки / УПД / чек / платёж (факт выполнения)',
};

export const CaseSupportingDocumentSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  kind: SupportingDocumentKindSchema,
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string(),
  contractNumberHint: z.string().nullable(),
  redactedByContractor: z.boolean(),
  duplicateOfDocumentIds: z.array(z.string()),
  uploadedAt: z.string(),
});
export type CaseSupportingDocument = z.infer<typeof CaseSupportingDocumentSchema>;

export const DocumentAccessLogEntrySchema = z.object({
  id: z.string(),
  documentId: z.string(),
  caseId: z.string(),
  contractorId: z.string(),
  accessedByUserId: z.string(),
  accessedByName: z.string(),
  accessedByRole: z.enum(['executor', 'manager']),
  action: z.enum(['upload', 'view_metadata', 'download_content']),
  accessedAt: z.string(),
});
export type DocumentAccessLogEntry = z.infer<typeof DocumentAccessLogEntrySchema>;

export const CasePublicDisclosureScopeSchema = z.object({
  hideClientName: z.boolean(),
  hideProjectCost: z.boolean(),
  hideArchitectureDetails: z.boolean(),
  allowedResultSummary: z.string().nullable(),
});
export type CasePublicDisclosureScope = z.infer<typeof CasePublicDisclosureScopeSchema>;

export const SafeDealCaseMetricsBadgeSchema = z.object({
  safeDealId: z.string(),
  completedOnTime: z.boolean(),
  actualCostRub: z.number().int().nonnegative().nullable(),
  actualDurationDays: z.number().int().positive().nullable(),
  metricsStatus: z.enum([
    'awaiting_observation_window',
    'checked_by_curator',
    'not_evaluated',
    'disputed',
  ]),
  verifiedMetricsSummary: z.array(
    z.object({
      metricName: z.string(),
      unit: z.string(),
      beforeValueLabel: z.string(),
      afterValueLabel: z.string(),
      effectSummary: z.string(),
    }),
  ),
  evaluationPeriodLabel: z.string().nullable(),
});
export type SafeDealCaseMetricsBadge = z.infer<typeof SafeDealCaseMetricsBadgeSchema>;

export const ContractorPortfolioCaseSchema = z.object({
  id: z.string(),
  contractorId: z.string(),
  title: z.string().min(2).max(200),
  projectKind: CaseProjectKindSchema,
  nonCommercialSubtype: NonCommercialSubtypeSchema.nullable(),
  origin: CaseOriginSchema,
  clientName: z.string().nullable(),
  clientIndustry: z.string(),
  businessFunction: z.string().nullable(),
  businessProblem: z.string(),
  solutionType: z.string(),
  approach: SolutionApproachSchema,
  usedAi: z.boolean(),
  solutionDescription: z.string(),
  coreFunctionality: z.string().nullable(),
  servicesProvided: z.array(z.string()),
  technologies: z.array(z.string()),
  contractorRole: z.string(),
  contractorContribution: z.string(),
  periodLabel: z.string(),
  durationLabel: z.string().nullable(),
  resultDescription: z.string(),
  costRub: z.number().int().nonnegative().nullable(),
  executionLegalEntityName: z.string().nullable(),
  executionLegalEntityInn: z.string().nullable(),
  executionLegalEntityRelationNote: z.string().nullable(),
  mediaLinks: z.array(z.string()),
  isNda: z.boolean(),
  publicDisclosureScope: CasePublicDisclosureScopeSchema,
  verificationStatus: CaseVerificationStatusSchema,
  completionStatus: CaseCompletionStatusSchema.optional(),
  verifiedFacts: z.array(z.string()).optional(),
  managerReviewComment: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  supportingDocuments: z.array(CaseSupportingDocumentSchema),
  safeDealBadge: SafeDealCaseMetricsBadgeSchema.nullable(),
  matcherCaseMeta: CoreMatcherCaseMetaSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ContractorPortfolioCase = z.infer<typeof ContractorPortfolioCaseSchema>;

export const ContractorAchievementTypeSchema = z.enum([
  'award',
  'industry_prize',
  'hackathon_win',
  'certificate',
  'contest_win',
  'other',
]);
export type ContractorAchievementType = z.infer<typeof ContractorAchievementTypeSchema>;

export const CONTRACTOR_ACHIEVEMENT_TYPE_LABELS: Record<ContractorAchievementType, string> = {
  award: 'Профессиональная награда',
  industry_prize: 'Отраслевая премия',
  hackathon_win: 'Победа / приз на хакатоне',
  certificate: 'Профессиональный сертификат',
  contest_win: 'Победа в конкурсе',
  other: 'Профессиональное достижение',
};

export const ContractorAchievementSchema = z.object({
  id: z.string(),
  title: z.string().min(2).max(180),
  type: ContractorAchievementTypeSchema,
  organizer: z.string().min(2).max(160),
  year: z.number().int().min(2000).max(2035),
  resultOrPlace: z.string().min(1).max(120),
  contractorRole: z.string().min(2).max(160),
  proofUrl: z.string().nullable(),
  verified: z.boolean(),
});
export type ContractorAchievement = z.infer<typeof ContractorAchievementSchema>;

/**
 * Three-Contour Reputation System (Sections 50–57).
 */
export const TransactionalReliabilityLevelSchema = z.enum([
  'no_safe_deals',
  'forming',
  'verified_reliability',
  'high_reliability',
  'reduced_reliability',
]);
export type TransactionalReliabilityLevel = z.infer<typeof TransactionalReliabilityLevelSchema>;

export const TRANSACTIONAL_RELIABILITY_LABELS: Record<TransactionalReliabilityLevel, string> = {
  no_safe_deals: 'Нет истории безопасных сделок',
  forming: 'Транзакционная репутация формируется',
  verified_reliability: 'Подтверждённый уровень надёжности',
  high_reliability: 'Высокий уровень надёжности',
  reduced_reliability: 'Сниженная надёжность',
};

export const ProfessionalReputationSummarySchema = z.object({
  verifiedCommercialCasesCount: z.number().int().nonnegative(),
  verifiedNdaCasesCount: z.number().int().nonnegative(),
  nonCommercialCasesCount: z.number().int().nonnegative(),
  verifiedAchievementsCount: z.number().int().nonnegative(),
  score: z.number().min(0).max(100),
  summaryLabel: z.string(),
});
export type ProfessionalReputationSummary = z.infer<typeof ProfessionalReputationSummarySchema>;

export const TransactionalReputationSummarySchema = z.object({
  level: TransactionalReliabilityLevelSchema,
  totalSafeDealsCount: z.number().int().nonnegative(),
  completedSafeDealsCount: z.number().int().nonnegative(),
  completionRatePercent: z.number().min(0).max(100).nullable(),
  onTimeProjectsCount: z.number().int().nonnegative(),
  onTimeRatePercent: z.number().min(0).max(100).nullable(),
  contractorFaultDelaysCount: z.number().int().nonnegative(),
  justifiedClaimsCount: z.number().int().nonnegative(),
  verifiedMetricsProjectsCount: z.number().int().nonnegative(),
  achievedKpiProjectsCount: z.number().int().nonnegative(),
  rankingModifier: z.number().min(-25).max(25),
});
export type TransactionalReputationSummary = z.infer<typeof TransactionalReputationSummarySchema>;

export interface TransactionalStatsSeed {
  totalSafeDealsCount: number;
  completedSafeDealsCount: number;
  onTimeProjectsCount: number;
  contractorFaultDelaysCount: number;
  justifiedClaimsCount: number;
  verifiedMetricsProjectsCount: number;
  achievedKpiProjectsCount: number;
}

/**
 * Deterministic 3-contour reputation computation enforcing Section 52–57 rules:
 * - No safe deals => 'no_safe_deals' with rankingModifier = 0 (never penalizes Contractor B).
 * - Verified on-time safe deals + KPI metrics => positive modifier (Contractor A > B).
 * - Contractor-fault delays / justified claims => 'reduced_reliability' & negative modifier (B > C).
 * - Achievements carry less weight than verified commercial cases.
 * - One safe-deal case is counted once (never double-counted).
 */
export function computeContractorReputation(
  cases: ReadonlyArray<
    Pick<ContractorPortfolioCase, 'id' | 'projectKind' | 'isNda' | 'verificationStatus'>
  >,
  achievements: ReadonlyArray<Pick<ContractorAchievement, 'verified'>>,
  tx: TransactionalStatsSeed,
): {
  professional: ProfessionalReputationSummary;
  transactional: TransactionalReputationSummary;
} {
  const uniqueCases = Array.from(new Map(cases.map((item) => [item.id, item])).values());
  const verifiedCommercial = uniqueCases.filter(
    (item) => item.projectKind === 'commercial' && item.verificationStatus === 'verified',
  );
  const verifiedNdaCount = verifiedCommercial.filter((item) => item.isNda).length;
  const nonCommercialCount = uniqueCases.filter(
    (item) => item.projectKind === 'non_commercial',
  ).length;
  const verifiedAchievementsCount = achievements.filter((item) => item.verified).length;

  const casePoints = Math.min(82, verifiedCommercial.length * 16);
  const nonCommercialPoints = Math.min(8, nonCommercialCount * 3);
  const achievementPoints = Math.min(10, verifiedAchievementsCount * 3);
  const profScore = Math.min(100, casePoints + nonCommercialPoints + achievementPoints);

  const summaryLabel =
    verifiedCommercial.length >= 5
      ? `${verifiedCommercial.length} подтверждённых коммерческих кейсов`
      : verifiedCommercial.length > 0
        ? `${verifiedCommercial.length} подтвержд. комм. кейса`
        : nonCommercialCount > 0
          ? `Начинающий специалист (${nonCommercialCount} некомм. кейса)`
          : 'Портфолио формируется';

  const completionRatePercent =
    tx.totalSafeDealsCount > 0
      ? Math.round((tx.completedSafeDealsCount / tx.totalSafeDealsCount) * 100)
      : null;
  const onTimeRatePercent =
    tx.completedSafeDealsCount > 0
      ? Math.round((tx.onTimeProjectsCount / tx.completedSafeDealsCount) * 100)
      : null;

  let level: TransactionalReliabilityLevel = 'no_safe_deals';
  let rankingModifier = 0;

  if (tx.totalSafeDealsCount === 0) {
    level = 'no_safe_deals';
    rankingModifier = 0;
  } else {
    const delayRatio =
      tx.completedSafeDealsCount > 0
        ? tx.contractorFaultDelaysCount / tx.completedSafeDealsCount
        : tx.contractorFaultDelaysCount;

    if (tx.justifiedClaimsCount >= 2 || delayRatio >= 0.4 || tx.contractorFaultDelaysCount >= 2) {
      level = 'reduced_reliability';
      rankingModifier = -Math.min(
        18,
        tx.contractorFaultDelaysCount * 6 + tx.justifiedClaimsCount * 6,
      );
    } else if (tx.completedSafeDealsCount < 2) {
      level = 'forming';
      rankingModifier =
        tx.completedSafeDealsCount > 0 && tx.contractorFaultDelaysCount === 0 ? 3 : 0;
    } else if (
      tx.completedSafeDealsCount >= 4 &&
      (onTimeRatePercent ?? 0) >= 85 &&
      tx.verifiedMetricsProjectsCount >= 2 &&
      tx.justifiedClaimsCount === 0
    ) {
      level = 'high_reliability';
      rankingModifier = Math.min(
        15,
        8 + Math.min(4, tx.verifiedMetricsProjectsCount) + Math.min(3, tx.achievedKpiProjectsCount),
      );
    } else {
      level = 'verified_reliability';
      rankingModifier = Math.min(
        10,
        5 + Math.min(3, tx.verifiedMetricsProjectsCount) - tx.contractorFaultDelaysCount * 2,
      );
    }
  }

  return {
    professional: {
      verifiedCommercialCasesCount: verifiedCommercial.length,
      verifiedNdaCasesCount: verifiedNdaCount,
      nonCommercialCasesCount: nonCommercialCount,
      verifiedAchievementsCount,
      score: profScore,
      summaryLabel,
    },
    transactional: {
      level,
      totalSafeDealsCount: tx.totalSafeDealsCount,
      completedSafeDealsCount: tx.completedSafeDealsCount,
      completionRatePercent,
      onTimeProjectsCount: tx.onTimeProjectsCount,
      onTimeRatePercent,
      contractorFaultDelaysCount: tx.contractorFaultDelaysCount,
      justifiedClaimsCount: tx.justifiedClaimsCount,
      verifiedMetricsProjectsCount: tx.verifiedMetricsProjectsCount,
      achievedKpiProjectsCount: tx.achievedKpiProjectsCount,
      rankingModifier,
    },
  };
}

export const ContractorNotificationSettingsSchema = z.object({
  emailNotifications: z.boolean(),
  inviteNotifications: z.boolean(),
  deadlineReminders: z.boolean(),
  hideExactTeamSizePublicly: z.boolean(),
});
export type ContractorNotificationSettings = z.infer<typeof ContractorNotificationSettingsSchema>;

export const ContractorFullProfileSchema = z.object({
  id: z.string(),
  ownerUserId: z.string().nullable(),
  organizationId: z.string().uuid().nullable().optional(),
  displayName: z.string().min(2).max(160),
  headline: z.string().min(2).max(220),
  organizationFormat: ContractorOrganizationFormatSchema,
  shortDescription: z.string().max(1500),
  services: z.array(z.string()),
  solutionTypes: z.array(z.string()),
  technologies: z.array(z.string()),
  industries: z.array(z.string()),
  supportedApproaches: z.array(SolutionApproachSchema),
  teamSize: z.number().int().positive().nullable(),
  city: z.string(),
  workFormat: ContractorWorkFormatSchema,
  website: z.string().nullable(),
  githubUrl: z.string().nullable(),
  minBudgetRub: z.number().int().nonnegative().nullable(),
  typicalTimelineLabel: z.string(),
  typicalBudgetRangeLabel: z.string(),
  avatarUrl: z.string().nullable(),
  mentorReady: z.boolean(),
  verificationStatus: ContractorVerificationLifecycleStatusSchema,
  additionalInfoForManager: z.string().nullable(),
  verificationDecisionHistory: z.array(ManagerVerificationDecisionRecordSchema),
  legalProfile: ContractorLegalProfileSchema,
  financialDiscrepancyAlert: FinancialDiscrepancyAlertSchema,
  cases: z.array(ContractorPortfolioCaseSchema),
  achievements: z.array(ContractorAchievementSchema),
  customDictionaryProposals: z.array(CustomDictionaryProposalSchema),
  professionalReputation: ProfessionalReputationSummarySchema,
  transactionalReputation: TransactionalReputationSummarySchema,
  businessProcesses: z.array(z.string()).optional(),
  availability: ContractorAvailabilityInfoSchema.optional(),
  reputationSnapshot: ReputationSnapshotSchema.optional(),
  obligations: z.array(ObligationOutcomeRecordSchema).optional(),
  violations: z.array(ContractorViolationRecordSchema).optional(),
  implementationResults: z.array(VerifiedImplementationMetricPublicSchema).optional(),
  isDemoSyntheticData: z.boolean().optional(),
  settings: ContractorNotificationSettingsSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ContractorFullProfile = z.infer<typeof ContractorFullProfileSchema>;

/**
 * Request / Response DTOs for Contractor Self-Service & Manager Verification APIs.
 */
export const UpdateContractorBasicProfileRequestSchema = z.object({
  displayName: z.string().trim().min(2).max(160),
  headline: z.string().trim().min(2).max(220).optional(),
  organizationFormat: ContractorOrganizationFormatSchema,
  shortDescription: z.string().trim().min(2).max(1500),
  services: z.array(z.string().trim().min(1)).min(1),
  solutionTypes: z.array(z.string().trim().min(1)).min(1),
  technologies: z.array(z.string().trim().min(1)).min(1),
  industries: z.array(z.string().trim().min(1)).min(1),
  businessProcesses: z.array(z.string().trim().min(1)).optional(),
  teamSize: z.number().int().positive().nullable().optional(),
  city: z.string().trim().min(2).max(120),
  workFormat: ContractorWorkFormatSchema,
  website: z.string().trim().max(255).nullable().optional(),
  githubUrl: z.string().trim().max(255).nullable().optional(),
  minBudgetRub: z.number().int().nonnegative().nullable().optional(),
  typicalTimelineLabel: z.string().trim().max(120).optional(),
  mentorReady: z.boolean().optional(),
});
export type UpdateContractorBasicProfileRequest = z.infer<
  typeof UpdateContractorBasicProfileRequestSchema
>;

export const ProposeDictionaryValueRequestSchema = z.object({
  dictionaryKind: DictionaryProposalKindSchema,
  proposedValue: z.string().trim().min(2).max(120),
});
export type ProposeDictionaryValueRequest = z.infer<typeof ProposeDictionaryValueRequestSchema>;

export const InnLookupRequestSchema = z.object({
  inn: z.string().trim().min(10).max(12),
  legalStatus: ContractorLegalStatusSchema.optional(),
});
export type InnLookupRequest = z.infer<typeof InnLookupRequestSchema>;

export const InnLookupResponseSchema = z.object({
  valid: z.boolean(),
  normalizedInn: z.string(),
  detectedLegalStatus: ContractorLegalStatusSchema.nullable(),
  legalName: z.string().nullable(),
  ogrnOrOgrnip: z.string().nullable(),
  entityStatus: z.string().nullable(),
  registrationDate: z.string().nullable(),
  regionName: z.string().nullable(),
  financialSummary: LegalEntityFinancialSummarySchema.nullable(),
  errorMessage: z.string().nullable(),
});
export type InnLookupResponse = z.infer<typeof InnLookupResponseSchema>;

export const UpdateContractorLegalProfileRequestSchema = z.object({
  legalStatus: ContractorLegalStatusSchema,
  inn: z.string().trim().min(10).max(12).nullable().optional(),
  legalName: z.string().trim().max(220).nullable().optional(),
  ogrnOrOgrnip: z.string().trim().max(20).nullable().optional(),
  entityStatus: z.string().trim().max(120).nullable().optional(),
  registrationDate: z.string().trim().max(40).nullable().optional(),
  representativeFullName: z.string().trim().max(160).nullable().optional(),
  representativePosition: z.string().trim().max(120).nullable().optional(),
  authorityConfirmed: z.boolean().optional(),
  selfEmployedStatusConfirmed: z.boolean().optional(),
  payoutRequisites: PayoutRequisitesSchema.nullable().optional(),
});
export type UpdateContractorLegalProfileRequest = z.infer<
  typeof UpdateContractorLegalProfileRequestSchema
>;

export const SubmitContractorVerificationRequestSchema = z.object({
  additionalInfoForManager: z.string().trim().max(3000).nullable().optional(),
});
export type SubmitContractorVerificationRequest = z.infer<
  typeof SubmitContractorVerificationRequestSchema
>;

export const UpsertPortfolioCaseRequestSchema = z.object({
  title: z.string().trim().min(2).max(200),
  projectKind: CaseProjectKindSchema,
  nonCommercialSubtype: NonCommercialSubtypeSchema.nullable().optional(),
  clientName: z.string().trim().max(180).nullable().optional(),
  clientIndustry: z.string().trim().min(2).max(140),
  businessFunction: z.string().trim().max(140).nullable().optional(),
  businessProblem: z.string().trim().min(4).max(1500),
  solutionType: z.string().trim().min(2).max(140),
  approach: SolutionApproachSchema.optional(),
  usedAi: z.boolean().default(false),
  solutionDescription: z.string().trim().min(4).max(2000),
  coreFunctionality: z.string().trim().max(1500).nullable().optional(),
  servicesProvided: z.array(z.string().trim().min(1)).min(1),
  technologies: z.array(z.string().trim().min(1)).min(1),
  contractorRole: z.string().trim().min(2).max(180),
  contractorContribution: z.string().trim().min(4).max(1500),
  periodLabel: z.string().trim().min(2).max(100),
  durationLabel: z.string().trim().max(100).nullable().optional(),
  resultDescription: z.string().trim().min(4).max(1500),
  costRub: z.number().int().nonnegative().nullable().optional(),
  executionLegalEntityName: z.string().trim().max(200).nullable().optional(),
  executionLegalEntityInn: z.string().trim().max(12).nullable().optional(),
  executionLegalEntityRelationNote: z.string().trim().max(1000).nullable().optional(),
  mediaLinks: z.array(z.string().trim().min(1)).max(10).default([]),
  isNda: z.boolean().default(false),
  publicDisclosureScope: CasePublicDisclosureScopeSchema.optional(),
  completionStatus: CaseCompletionStatusSchema.optional(),
  submitForVerification: z.boolean().default(false),
});
export type UpsertPortfolioCaseRequest = z.infer<typeof UpsertPortfolioCaseRequestSchema>;

export const UploadCaseSupportingDocumentRequestSchema = z.object({
  kind: SupportingDocumentKindSchema,
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120).default('application/pdf'),
  contentBase64OrText: z.string().min(1).max(2_000_000),
  contractNumberHint: z.string().trim().max(120).nullable().optional(),
  redactedByContractor: z.boolean().default(true),
});
export type UploadCaseSupportingDocumentRequest = z.infer<
  typeof UploadCaseSupportingDocumentRequestSchema
>;

export const UpsertAchievementRequestSchema = z.object({
  title: z.string().trim().min(2).max(180),
  type: ContractorAchievementTypeSchema,
  organizer: z.string().trim().min(2).max(160),
  year: z.number().int().min(2000).max(2035),
  resultOrPlace: z.string().trim().min(1).max(120),
  contractorRole: z.string().trim().min(2).max(160),
  proofUrl: z.string().trim().max(500).nullable().optional(),
});
export type UpsertAchievementRequest = z.infer<typeof UpsertAchievementRequestSchema>;

export const UpdateContractorSettingsRequestSchema =
  ContractorNotificationSettingsSchema.partial().extend({
    email: z.string().trim().email().nullable().optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
  });
export type UpdateContractorSettingsRequest = z.infer<typeof UpdateContractorSettingsRequestSchema>;

/**
 * Manager Verification Cabinet DTOs (Sections 12–15, 18–19, 59).
 */
export const RelatedLegalEntitySummarySchema = z.object({
  inn: z.string(),
  legalName: z.string().nullable(),
  relationNotes: z.array(z.string()),
  caseIds: z.array(z.string()),
});
export type RelatedLegalEntitySummary = z.infer<typeof RelatedLegalEntitySummarySchema>;

export const ManagerVerificationQueueItemSchema = z.object({
  contractor: ContractorFullProfileSchema,
  relatedLegalEntities: z.array(RelatedLegalEntitySummarySchema),
  duplicateDocumentFlagsCount: z.number().int().nonnegative(),
  pendingCasesCount: z.number().int().nonnegative(),
});
export type ManagerVerificationQueueItem = z.infer<typeof ManagerVerificationQueueItemSchema>;

export const ManagerVerificationQueueResponseSchema = z.object({
  items: z.array(ManagerVerificationQueueItemSchema),
  recentDocumentAccessLog: z.array(DocumentAccessLogEntrySchema),
});
export type ManagerVerificationQueueResponse = z.infer<
  typeof ManagerVerificationQueueResponseSchema
>;

export const ManagerDecideContractorRequestSchema = z.object({
  decision: z.enum(['approved', 'needs_clarification', 'rejected', 'suspended']),
  comment: z.string().trim().min(2).max(2000),
});
export type ManagerDecideContractorRequest = z.infer<typeof ManagerDecideContractorRequestSchema>;

export const ManagerDecideCaseRequestSchema = z.object({
  decision: z.enum(['verified', 'partially_verified', 'needs_clarification', 'rejected']),
  comment: z.string().trim().min(2).max(2000),
  verifiedFacts: z.array(z.string().trim().min(1)).optional(),
  completionStatus: CaseCompletionStatusSchema.optional(),
});
export type ManagerDecideCaseRequest = z.infer<typeof ManagerDecideCaseRequestSchema>;

export const InspectConfidentialDocumentResponseSchema = z.object({
  document: CaseSupportingDocumentSchema,
  previewText: z.string(),
  presignedDownloadUrl: z.string().nullable(),
  accessLogEntry: DocumentAccessLogEntrySchema,
});
export type InspectConfidentialDocumentResponse = z.infer<
  typeof InspectConfidentialDocumentResponseSchema
>;

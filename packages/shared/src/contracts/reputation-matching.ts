import { z } from 'zod';
import { INDUSTRY_DICTIONARY_OPTIONS } from './business-profile';
import { CoreMatcherCandidateAnalyticsSchema } from './matching-v2';

export const FLOW06_POLICY_VERSION = 'flow06-v2.0';

/**
 * 1. Five Linked Versioned Dictionaries (Section 12).
 */
export const Flow06DictionaryKindSchema = z.enum([
  'service',
  'solution_type',
  'technology',
  'industry',
  'business_process',
]);
export type Flow06DictionaryKind = z.infer<typeof Flow06DictionaryKindSchema>;

export const Flow06DictionaryStatusSchema = z.enum(['ACTIVE', 'ARCHIVED']);
export type Flow06DictionaryStatus = z.infer<typeof Flow06DictionaryStatusSchema>;

export const Flow06DictionaryItemSchema = z.object({
  id: z.string(),
  kind: Flow06DictionaryKindSchema,
  name: z.string(),
  description: z.string().nullable(),
  parentId: z.string().nullable(),
  synonyms: z.array(z.string()),
  relatedItems: z.array(z.string()),
  status: Flow06DictionaryStatusSchema,
  version: z.number().int().positive(),
});
export type Flow06DictionaryItem = z.infer<typeof Flow06DictionaryItemSchema>;

export const BUSINESS_PROCESS_DICTIONARY_OPTIONS: ReadonlyArray<string> = [
  'Продажи и воронка лидов',
  'Обработка входящих заявок',
  'Клиентский сервис и поддержка',
  'Документооборот и первичная бухгалтерия',
  'Закупки и управление запасами',
  'Склад, операции и логистика',
  'Финансовый и управленческий учёт',
  'HR, онбординг и база знаний',
  'Контроль качества и соблюдения SLA',
  'ИТ-интеграции и корпоративная отчётность',
];

export const BUSINESS_PROCESS_SYNONYMS: Readonly<Record<string, ReadonlyArray<string>>> = {
  'Продажи и воронка лидов': ['продажи', 'лиды', 'воронка', 'отдел продаж', 'sales_and_marketing'],
  'Обработка входящих заявок': ['обработка заявок', 'заявки', 'обращения', 'маршрутизация лидов'],
  'Клиентский сервис и поддержка': [
    'поддержка',
    'саппорт',
    'тикеты',
    'helpdesk',
    'customer_support',
  ],
  'Документооборот и первичная бухгалтерия': [
    'документооборот',
    'эдо',
    'упд',
    'накладные',
    'первичка',
    'бухгалтерия',
    'finance_and_documents',
  ],
  'Закупки и управление запасами': ['закупки', 'снабжение', 'поставщики', 'procurement_and_supply'],
  'Склад, операции и логистика': [
    'склад',
    'логистика',
    'остатки',
    'отгрузки',
    'wms',
    'operations_and_logistics',
  ],
  'Финансовый и управленческий учёт': ['финансы', 'учёт', 'сверка', 'казначейство'],
  'HR, онбординг и база знаний': ['hr', 'кадры', 'обучение', 'база знаний', 'hr_and_knowledge'],
  'Контроль качества и соблюдения SLA': ['контроль качества', 'sla', 'звонки', 'скрипты', 'qa'],
  'ИТ-интеграции и корпоративная отчётность': [
    'интеграции',
    'аналитика',
    'отчётность',
    'дашборды',
    'it_and_analytics',
  ],
};

function normalizeTerm(value: string): string {
  return value
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replaceAll('1c', '1с')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim();
}

export function matchDictionaryTermOrSynonym(
  candidateText: string,
  dictionaryTerm: string,
): boolean {
  const haystack = normalizeTerm(candidateText);
  const needle = normalizeTerm(dictionaryTerm);
  if (!haystack || !needle) return false;
  if (haystack.includes(needle) || needle.includes(haystack)) return true;
  const processSynonyms = BUSINESS_PROCESS_SYNONYMS[dictionaryTerm] ?? [];
  for (const synonym of processSynonyms) {
    const normSyn = normalizeTerm(synonym);
    if (normSyn && (haystack.includes(normSyn) || normSyn.includes(haystack))) return true;
  }
  const needleStems = needle
    .split(' ')
    .filter((t) => t.length >= 4)
    .map((t) => t.slice(0, 5));
  if (needleStems.length === 0) return false;
  return needleStems.every((stem) => haystack.includes(stem));
}

export function listCanonicalIndustries(): ReadonlyArray<string> {
  return INDUSTRY_DICTIONARY_OPTIONS;
}

/**
 * 2. Contractor Availability Status (Section 7).
 */
export const ContractorAvailabilityStatusSchema = z.enum([
  'accepting_orders',
  'temporarily_busy',
  'available_from_date',
  'unspecified',
]);
export type ContractorAvailabilityStatus = z.infer<typeof ContractorAvailabilityStatusSchema>;

export const CONTRACTOR_AVAILABILITY_LABELS: Record<ContractorAvailabilityStatus, string> = {
  accepting_orders: 'Принимает заказы',
  temporarily_busy: 'Временно занят',
  available_from_date: 'Доступен с определённой даты',
  unspecified: 'Не указано',
};

export const ContractorAvailabilityInfoSchema = z.object({
  status: ContractorAvailabilityStatusSchema,
  availableFromDate: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type ContractorAvailabilityInfo = z.infer<typeof ContractorAvailabilityInfoSchema>;

export const UpdateContractorAvailabilityRequestSchema = z
  .object({
    status: ContractorAvailabilityStatusSchema,
    availableFromDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ожидается дата в формате YYYY-MM-DD')
      .nullable()
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (val.status === 'available_from_date' && !val.availableFromDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['availableFromDate'],
        message: 'При выборе статуса «Доступен с определённой даты» укажите дату доступности',
      });
    }
  });
export type UpdateContractorAvailabilityRequest = z.infer<
  typeof UpdateContractorAvailabilityRequestSchema
>;

/**
 * 3. Professional Reputation: Case Completion, Partial Verification & 3 Competency Evidence Levels (Section 4).
 */
export const CaseCompletionStatusSchema = z.enum([
  'completed',
  'in_progress_confirmed_participation',
]);
export type CaseCompletionStatus = z.infer<typeof CaseCompletionStatusSchema>;

export const CASE_COMPLETION_STATUS_LABELS: Record<CaseCompletionStatus, string> = {
  completed: 'Проект завершён',
  in_progress_confirmed_participation: 'Подтверждено участие (проект не завершён)',
};

export const CompetencyEvidenceLevelSchema = z.enum([
  'declared',
  'case_verified',
  'result_verified',
]);
export type CompetencyEvidenceLevel = z.infer<typeof CompetencyEvidenceLevelSchema>;

export const COMPETENCY_EVIDENCE_LEVEL_LABELS: Record<CompetencyEvidenceLevel, string> = {
  declared: 'Заявлено в профиле',
  case_verified: 'Подтверждено проверенным кейсом',
  result_verified: 'Подкреплено проверенным результатом внедрения',
};

export const CompetencyEvidenceItemSchema = z.object({
  name: z.string(),
  kind: z.enum(['service', 'solution_type', 'technology', 'business_process']),
  evidenceLevel: CompetencyEvidenceLevelSchema,
  supportingCaseIds: z.array(z.string()),
  supportingSafeDealIds: z.array(z.string()),
});
export type CompetencyEvidenceItem = z.infer<typeof CompetencyEvidenceItemSchema>;

/**
 * 4. Transactional Reputation X of Y, Violations, Canonical Obligation Unit & 7-State Implementation Results (Sections 5 & 6).
 */
export const ReputationFractionSchema = z.object({
  numerator: z.number().int().nonnegative(),
  denominator: z.number().int().nonnegative(),
  formatted: z.string(),
});
export type ReputationFraction = z.infer<typeof ReputationFractionSchema>;

export function buildReputationFraction(
  numerator: number,
  denominator: number,
): ReputationFraction {
  const safeDen = Math.max(0, Math.trunc(denominator));
  const safeNum = Math.max(0, Math.min(safeDen, Math.trunc(numerator)));
  return {
    numerator: safeNum,
    denominator: safeDen,
    formatted: safeDen === 0 ? 'Нет оценённых сделок' : `${safeNum} из ${safeDen}`,
  };
}

export const ImplementationEffectStateSchema = z.enum([
  'positive',
  'neutral',
  'negative',
  'not_measured_yet',
  'measured_unverified',
  'evaluation_not_due',
  'not_applicable',
]);
export type ImplementationEffectState = z.infer<typeof ImplementationEffectStateSchema>;

export const IMPLEMENTATION_EFFECT_STATE_LABELS: Record<ImplementationEffectState, string> = {
  positive: 'Положительный результат',
  neutral: 'Нейтральный результат (эффект отсутствует)',
  negative: 'Отрицательный результат',
  not_measured_yet: 'Результат ещё не измерялся',
  measured_unverified: 'Результат измерен, но не подтверждён',
  evaluation_not_due: 'Срок оценки ещё не наступил',
  not_applicable: 'Оценка неприменима',
};

export const VerifiedImplementationMetricPublicSchema = z.object({
  id: z.string(),
  safeDealId: z.string(),
  caseId: z.string().nullable(),
  metricName: z.string(),
  unit: z.string(),
  beforeValueLabel: z.string(),
  afterValueLabel: z.string(),
  actualChangeLabel: z.string(),
  agreedTargetLabel: z.string().nullable(),
  targetAchieved: z.boolean().nullable(),
  effectState: ImplementationEffectStateSchema,
  measurementPeriodLabel: z.string().nullable(),
  verificationStatusLabel: z.string(),
  contextNote: z.string().nullable(),
  isPubliclyDisclosed: z.boolean(),
});
export type VerifiedImplementationMetricPublic = z.infer<
  typeof VerifiedImplementationMetricPublicSchema
>;

export const ContractorViolationSeveritySchema = z.enum([
  'blocking_restriction',
  'ranking_warning',
  'revoked',
  'open_dispute',
]);
export type ContractorViolationSeverity = z.infer<typeof ContractorViolationSeveritySchema>;

export const CONTRACTOR_VIOLATION_SEVERITY_LABELS: Record<ContractorViolationSeverity, string> = {
  blocking_restriction: 'Ограничение доступа к новым сделкам и рекомендациям',
  ranking_warning: 'Подтверждённое нарушение (учитывается при сравнении)',
  revoked: 'Решение о нарушении отменено',
  open_dispute: 'Открытая или неподтверждённая претензия',
};

export const ContractorViolationRecordSchema = z.object({
  id: z.string(),
  dealId: z.string().nullable(),
  obligationUnitId: z.string().nullable(),
  severity: ContractorViolationSeveritySchema,
  publicSummary: z.string(),
  internalDetails: z.string().nullable(),
  blocksNewRecommendations: z.boolean(),
  blocksNewInvitations: z.boolean(),
  publiclyDisclosable: z.boolean(),
  decidedAt: z.string(),
  revokedAt: z.string().nullable(),
  version: z.number().int().positive(),
});
export type ContractorViolationRecord = z.infer<typeof ContractorViolationRecordSchema>;

export const PublicRiskWarningSchema = z.object({
  id: z.string(),
  summary: z.string(),
  decidedAt: z.string(),
});
export type PublicRiskWarning = z.infer<typeof PublicRiskWarningSchema>;

export const ObligationOutcomeRecordSchema = z.object({
  obligationUnitId: z.string(),
  dealIds: z.array(z.string()),
  counterpartyKey: z.string().nullable().optional(),
  isRepeatCollaboration: z.boolean().optional(),
  sourceProjectId: z.string().nullable().optional(),
  isCompletedSafeDeal: z.boolean(),
  acceptanceApplicable: z.boolean(),
  workAccepted: z.boolean().nullable(),
  deadlineAssessmentApplicable: z.boolean(),
  onTimeByContractor: z.boolean().nullable(),
  delayFaultParty: z
    .enum(['executor', 'customer', 'mutual', 'external_or_force_majeure', 'unknown'])
    .nullable(),
  hasOpenDispute: z.boolean(),
  metricsEvaluationApplicable: z.boolean(),
  metricsEvaluationDue: z.boolean(),
  hasVerifiedMetrics: z.boolean(),
  updatedAt: z.string(),
});
export type ObligationOutcomeRecord = z.infer<typeof ObligationOutcomeRecordSchema>;

export const NO_SAFE_DEAL_HISTORY_LABEL = 'История безопасных сделок на платформе пока отсутствует';

export const DEMO_SYNTHETIC_DATA_NOTICE =
  'Демонстрационные синтетические данные прототипа: показывают механику расчёта репутации и матчинга.';

export const Flow06ProfessionalReputationSnapshotSchema = z.object({
  verificationStatusLabel: z.string(),
  verifiedCompletedCommercialCasesCount: z.number().int().nonnegative(),
  verifiedIncompleteCommercialCasesCount: z.number().int().nonnegative(),
  partiallyVerifiedCasesCount: z.number().int().nonnegative(),
  unverifiedCommercialCasesCount: z.number().int().nonnegative(),
  nonCommercialCasesCount: z.number().int().nonnegative(),
  verifiedAwardsCount: z.number().int().nonnegative(),
  unverifiedAwardsCount: z.number().int().nonnegative(),
  confirmedCompetencies: z.array(CompetencyEvidenceItemSchema),
  declaredCompetencies: z.array(CompetencyEvidenceItemSchema),
});
export type Flow06ProfessionalReputationSnapshot = z.infer<
  typeof Flow06ProfessionalReputationSnapshotSchema
>;

export const Flow06TransactionalReputationSnapshotSchema = z.object({
  hasPlatformSafeDealHistory: z.boolean(),
  emptyHistoryLabel: z.string(),
  completedSafeDealsCount: z.number().int().nonnegative(),
  repeatSafeDealsCount: z.number().int().nonnegative().optional(),
  uniqueCounterpartiesSafeDealsCount: z.number().int().nonnegative().optional(),
  antiFraudExcludedRepeatPositiveCount: z.number().int().nonnegative().optional(),
  acceptedWorks: ReputationFractionSchema,
  onTimeWithoutContractorFault: ReputationFractionSchema,
  metricsVerifiedWhenDue: ReputationFractionSchema,
  confirmedViolationsCount: z.number().int().nonnegative(),
  assessedDealsForViolationsCount: z.number().int().nonnegative(),
  openDisputesCount: z.number().int().nonnegative(),
  uncertainOrNotApplicableCount: z.number().int().nonnegative(),
  publicRiskWarnings: z.array(PublicRiskWarningSchema),
  hasActiveBlockingRestriction: z.boolean(),
});
export type Flow06TransactionalReputationSnapshot = z.infer<
  typeof Flow06TransactionalReputationSnapshotSchema
>;

export const ReputationSnapshotSchema = z.object({
  contractorId: z.string(),
  professional: Flow06ProfessionalReputationSnapshotSchema,
  transactional: Flow06TransactionalReputationSnapshotSchema,
  verifiedImplementationResults: z.array(VerifiedImplementationMetricPublicSchema),
  totalVerifiedResultsCount: z.number().int().nonnegative(),
  hiddenByConfidentialityResultsCount: z.number().int().nonnegative(),
  incompletePublicResultsNotice: z.string().nullable(),
  isDemoSyntheticData: z.boolean(),
  demoDataNotice: z.string().nullable(),
  policyVersion: z.string(),
  calculatedAt: z.string(),
});
export type ReputationSnapshot = z.infer<typeof ReputationSnapshotSchema>;

export const OwnReputationSourceItemSchema = z.object({
  indicatorKey: z.string(),
  indicatorLabel: z.string(),
  formattedValue: z.string(),
  sourceFlow: z.enum(['FLOW_01', 'FLOW_03_04', 'FLOW_05', 'PROFILE']),
  sourceEntities: z.array(
    z.object({
      entityType: z.enum(['case', 'deal', 'achievement', 'violation', 'profile']),
      entityId: z.string(),
      title: z.string(),
      statusLabel: z.string(),
    }),
  ),
});
export type OwnReputationSourceItem = z.infer<typeof OwnReputationSourceItemSchema>;

export const OwnReputationDetailResponseSchema = z.object({
  snapshot: ReputationSnapshotSchema,
  sources: z.array(OwnReputationSourceItemSchema),
  confirmedFacts: z.array(
    z.object({
      caseId: z.string(),
      caseTitle: z.string(),
      verificationStatus: z.string(),
      completionStatus: CaseCompletionStatusSchema,
      facts: z.array(z.string()),
    }),
  ),
  missingOrUncertainItems: z.array(z.string()),
  activeRestrictions: z.array(ContractorViolationRecordSchema),
  appealAndCorrectionPaths: z.array(
    z.object({
      scope: z.enum(['professional_experience', 'safe_deal_facts', 'implementation_metrics']),
      label: z.string(),
      targetSection: z.string(),
      ruleNote: z.string(),
    }),
  ),
});
export type OwnReputationDetailResponse = z.infer<typeof OwnReputationDetailResponseSchema>;

/**
 * Pure deterministic computation of 3-level competency evidence & FLOW 06 ReputationSnapshot.
 * Enforces Sections 3, 4, 5, 6, 24 & 27.1:
 * - No single 0..100 score, no 1..5 stars, no percentages.
 * - Verified metric on a safe-deal case only upgrades competencies actually exercised in THAT case.
 * - Deduplicates cases by id and safe-deal obligations by canonical obligationUnitId.
 * - Customer-fault, mutual extensions, unknown fault, and open disputes never penalize contractor.
 * - 0 safe deals produces neutral emptyHistoryLabel.
 */
export interface ReputationComputationCaseInput {
  id: string;
  projectKind: 'commercial' | 'non_commercial';
  verificationStatus:
    | 'draft'
    | 'unverified'
    | 'pending_review'
    | 'needs_clarification'
    | 'partially_verified'
    | 'verified'
    | 'rejected';
  completionStatus?: CaseCompletionStatus;
  verifiedFacts?: ReadonlyArray<string>;
  servicesProvided: ReadonlyArray<string>;
  solutionType: string;
  technologies: ReadonlyArray<string>;
  businessFunction: string | null;
  hasVerifiedSafeDealResult: boolean;
  safeDealId: string | null;
}

export interface ComputeFlow06ReputationInput {
  contractorId: string;
  verificationStatusLabel: string;
  profileServices: ReadonlyArray<string>;
  profileSolutionTypes: ReadonlyArray<string>;
  profileTechnologies: ReadonlyArray<string>;
  cases: ReadonlyArray<ReputationComputationCaseInput>;
  achievements: ReadonlyArray<{ id: string; verified: boolean }>;
  obligations: ReadonlyArray<ObligationOutcomeRecord>;
  violations: ReadonlyArray<ContractorViolationRecord>;
  implementationResults: ReadonlyArray<VerifiedImplementationMetricPublic>;
  isDemoSyntheticData?: boolean;
  calculatedAt?: string;
}

export function deriveCompetencyEvidenceItems(
  input: Pick<
    ComputeFlow06ReputationInput,
    'profileServices' | 'profileSolutionTypes' | 'profileTechnologies' | 'cases'
  >,
): {
  confirmedCompetencies: CompetencyEvidenceItem[];
  declaredCompetencies: CompetencyEvidenceItem[];
} {
  type Entry = {
    name: string;
    kind: CompetencyEvidenceItem['kind'];
    level: CompetencyEvidenceLevel;
    cases: Set<string>;
    deals: Set<string>;
  };
  const map = new Map<string, Entry>();
  const levelRank: Record<CompetencyEvidenceLevel, number> = {
    declared: 0,
    case_verified: 1,
    result_verified: 2,
  };

  const register = (
    rawName: string,
    kind: CompetencyEvidenceItem['kind'],
    level: CompetencyEvidenceLevel,
    caseId?: string,
    safeDealId?: string | null,
  ) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const key = `${kind}:${normalizeTerm(trimmed)}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        name: trimmed,
        kind,
        level,
        cases: new Set(caseId ? [caseId] : []),
        deals: new Set(safeDealId ? [safeDealId] : []),
      });
      return;
    }
    if (levelRank[level] > levelRank[existing.level]) {
      existing.level = level;
    }
    if (caseId) existing.cases.add(caseId);
    if (safeDealId) existing.deals.add(safeDealId);
  };

  for (const s of input.profileServices) register(s, 'service', 'declared');
  for (const st of input.profileSolutionTypes) register(st, 'solution_type', 'declared');
  for (const t of input.profileTechnologies) register(t, 'technology', 'declared');

  const uniqueCases = Array.from(new Map(input.cases.map((c) => [c.id, c])).values());
  for (const c of uniqueCases) {
    if (c.verificationStatus === 'rejected' || c.verificationStatus === 'draft') continue;
    const isVerified = c.verificationStatus === 'verified';
    const isPartial = c.verificationStatus === 'partially_verified';
    const factsText = (c.verifiedFacts ?? []).join(' ');

    const levelForTerm = (term: string): CompetencyEvidenceLevel => {
      if (isVerified) {
        return c.hasVerifiedSafeDealResult ? 'result_verified' : 'case_verified';
      }
      if (isPartial && factsText && matchDictionaryTermOrSynonym(factsText, term)) {
        return 'case_verified';
      }
      return 'declared';
    };

    for (const s of c.servicesProvided) {
      const lvl = levelForTerm(s);
      register(s, 'service', lvl, lvl !== 'declared' ? c.id : undefined, c.safeDealId);
    }
    if (c.solutionType) {
      const lvl = levelForTerm(c.solutionType);
      register(
        c.solutionType,
        'solution_type',
        lvl,
        lvl !== 'declared' ? c.id : undefined,
        c.safeDealId,
      );
    }
    for (const t of c.technologies) {
      const lvl = levelForTerm(t);
      register(t, 'technology', lvl, lvl !== 'declared' ? c.id : undefined, c.safeDealId);
    }
    if (c.businessFunction) {
      const lvl = levelForTerm(c.businessFunction);
      register(
        c.businessFunction,
        'business_process',
        lvl,
        lvl !== 'declared' ? c.id : undefined,
        c.safeDealId,
      );
    }
  }

  const confirmedCompetencies: CompetencyEvidenceItem[] = [];
  const declaredCompetencies: CompetencyEvidenceItem[] = [];

  for (const entry of map.values()) {
    const item: CompetencyEvidenceItem = {
      name: entry.name,
      kind: entry.kind,
      evidenceLevel: entry.level,
      supportingCaseIds: Array.from(entry.cases),
      supportingSafeDealIds: Array.from(entry.deals),
    };
    if (entry.level === 'declared') {
      declaredCompetencies.push(item);
    } else {
      confirmedCompetencies.push(item);
    }
  }

  confirmedCompetencies.sort((a, b) => {
    const diff = levelRank[b.evidenceLevel] - levelRank[a.evidenceLevel];
    return diff !== 0 ? diff : a.name.localeCompare(b.name, 'ru');
  });
  declaredCompetencies.sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  return { confirmedCompetencies, declaredCompetencies };
}

export const MAX_CREDITED_POSITIVE_DEALS_PER_COUNTERPARTY = 2;

export function computeFlow06ReputationSnapshot(
  input: ComputeFlow06ReputationInput,
): ReputationSnapshot {
  const uniqueCases = Array.from(new Map(input.cases.map((c) => [c.id, c])).values());
  let verifiedCompletedCommercialCasesCount = 0;
  let verifiedIncompleteCommercialCasesCount = 0;
  let partiallyVerifiedCasesCount = 0;
  let unverifiedCommercialCasesCount = 0;
  let nonCommercialCasesCount = 0;

  for (const c of uniqueCases) {
    if (c.projectKind === 'non_commercial') {
      nonCommercialCasesCount++;
      continue;
    }
    const completion = c.completionStatus ?? 'completed';
    if (c.verificationStatus === 'verified') {
      if (completion === 'completed') verifiedCompletedCommercialCasesCount++;
      else verifiedIncompleteCommercialCasesCount++;
    } else if (c.verificationStatus === 'partially_verified') {
      partiallyVerifiedCasesCount++;
    } else if (c.verificationStatus !== 'rejected' && c.verificationStatus !== 'draft') {
      unverifiedCommercialCasesCount++;
    }
  }

  const uniqueAchievements = Array.from(new Map(input.achievements.map((a) => [a.id, a])).values());
  const verifiedAwardsCount = uniqueAchievements.filter((a) => a.verified).length;
  const unverifiedAwardsCount = uniqueAchievements.length - verifiedAwardsCount;

  const { confirmedCompetencies, declaredCompetencies } = deriveCompetencyEvidenceItems(input);

  // Deduplicate obligations by canonical obligationUnitId (Section 5.6)
  const obligationsByUnit = new Map<string, ObligationOutcomeRecord>();
  for (const ob of input.obligations) {
    const prev = obligationsByUnit.get(ob.obligationUnitId);
    if (!prev || ob.updatedAt >= prev.updatedAt) {
      obligationsByUnit.set(ob.obligationUnitId, ob);
    }
  }
  const uniqueObligations = Array.from(obligationsByUnit.values()).sort((a, b) =>
    a.updatedAt.localeCompare(b.updatedAt),
  );

  // FLOW 08 Section 1 + FLOW 06 Anti-Fraud Rule:
  // Separate repeat collaborations in history and cap positive reputation credit per same counterparty
  // to MAX_CREDITED_POSITIVE_DEALS_PER_COUNTERPARTY, while negative outcomes & violations are ALWAYS counted.
  const seenCounterparties = new Set<string>();
  const positiveCreditedByCounterparty = new Map<string, number>();
  let repeatSafeDealsCount = 0;
  let antiFraudExcludedRepeatPositiveCount = 0;

  const creditedObligations: ObligationOutcomeRecord[] = [];
  for (const ob of uniqueObligations) {
    const cpKey = ob.counterpartyKey?.trim() || null;
    const isRepeat =
      Boolean(ob.isRepeatCollaboration) || (cpKey !== null && seenCounterparties.has(cpKey));
    if (cpKey) {
      seenCounterparties.add(cpKey);
    }
    if (isRepeat && ob.isCompletedSafeDeal) {
      repeatSafeDealsCount++;
    }

    const hasContractorNegativeOutcome =
      (ob.acceptanceApplicable && ob.workAccepted === false) ||
      (ob.deadlineAssessmentApplicable &&
        ob.onTimeByContractor === false &&
        ob.delayFaultParty === 'executor') ||
      ob.hasOpenDispute;

    if (!cpKey || hasContractorNegativeOutcome) {
      creditedObligations.push(ob);
      if (cpKey && ob.isCompletedSafeDeal && !hasContractorNegativeOutcome) {
        positiveCreditedByCounterparty.set(
          cpKey,
          (positiveCreditedByCounterparty.get(cpKey) ?? 0) + 1,
        );
      }
      continue;
    }

    const alreadyCredited = positiveCreditedByCounterparty.get(cpKey) ?? 0;
    if (alreadyCredited >= MAX_CREDITED_POSITIVE_DEALS_PER_COUNTERPARTY) {
      antiFraudExcludedRepeatPositiveCount++;
      continue;
    }
    if (ob.isCompletedSafeDeal) {
      positiveCreditedByCounterparty.set(cpKey, alreadyCredited + 1);
    }
    creditedObligations.push(ob);
  }

  const completedSafeDealsCount = creditedObligations.filter((o) => o.isCompletedSafeDeal).length;
  const acceptancePool = creditedObligations.filter(
    (o) => o.acceptanceApplicable && o.workAccepted !== null,
  );
  const acceptedCount = acceptancePool.filter((o) => o.workAccepted === true).length;

  const deadlinePool = creditedObligations.filter(
    (o) =>
      o.deadlineAssessmentApplicable &&
      o.delayFaultParty !== 'unknown' &&
      o.onTimeByContractor !== null,
  );
  const onTimeWithoutFaultCount = deadlinePool.filter(
    (o) => o.onTimeByContractor === true || o.delayFaultParty !== 'executor',
  ).length;

  const metricsDuePool = creditedObligations.filter(
    (o) => o.metricsEvaluationApplicable && o.metricsEvaluationDue,
  );
  const metricsVerifiedCount = metricsDuePool.filter((o) => o.hasVerifiedMetrics).length;

  const uncertainOrNotApplicableCount = creditedObligations.filter(
    (o) =>
      !o.acceptanceApplicable ||
      o.workAccepted === null ||
      !o.deadlineAssessmentApplicable ||
      o.delayFaultParty === 'unknown',
  ).length;

  const uniqueViolations = Array.from(new Map(input.violations.map((v) => [v.id, v])).values());
  const activeViolations = uniqueViolations.filter((v) => !v.revokedAt && v.severity !== 'revoked');
  const confirmedViolations = activeViolations.filter(
    (v) => v.severity === 'blocking_restriction' || v.severity === 'ranking_warning',
  );
  const openDisputesFromViolations = activeViolations.filter(
    (v) => v.severity === 'open_dispute',
  ).length;
  const openDisputesFromObligations = uniqueObligations.filter((o) => o.hasOpenDispute).length;
  const openDisputesCount = Math.max(openDisputesFromViolations, openDisputesFromObligations);

  const violatedUnits = new Set(
    confirmedViolations.map((v) => v.obligationUnitId ?? v.dealId ?? v.id),
  );
  const hasActiveBlockingRestriction = confirmedViolations.some(
    (v) =>
      v.severity === 'blocking_restriction' || v.blocksNewRecommendations || v.blocksNewInvitations,
  );

  const publicRiskWarnings: PublicRiskWarning[] = confirmedViolations
    .filter((v) => v.publiclyDisclosable && v.severity === 'ranking_warning')
    .map((v) => ({
      id: v.id,
      summary: v.publicSummary,
      decidedAt: v.decidedAt,
    }));

  const hasPlatformSafeDealHistory = uniqueObligations.length > 0;
  const assessedDealsForViolationsCount = Math.max(
    completedSafeDealsCount,
    acceptancePool.length,
    deadlinePool.length,
  );

  const disclosedResults = input.implementationResults.filter((m) => m.isPubliclyDisclosed);
  const totalVerifiedResultsCount = input.implementationResults.length;
  const hiddenByConfidentialityResultsCount = Math.max(
    0,
    totalVerifiedResultsCount - disclosedResults.length,
  );
  const incompletePublicResultsNotice =
    hiddenByConfidentialityResultsCount > 0
      ? `Показано ${disclosedResults.length} из ${totalVerifiedResultsCount} проверенных результатов внедрений: часть показателей скрыта по условиям конфиденциальности (NDA) и не отражает полную выборку всех сделок.`
      : null;

  const isDemo = Boolean(input.isDemoSyntheticData);

  return {
    contractorId: input.contractorId,
    professional: {
      verificationStatusLabel: input.verificationStatusLabel,
      verifiedCompletedCommercialCasesCount,
      verifiedIncompleteCommercialCasesCount,
      partiallyVerifiedCasesCount,
      unverifiedCommercialCasesCount,
      nonCommercialCasesCount,
      verifiedAwardsCount,
      unverifiedAwardsCount,
      confirmedCompetencies,
      declaredCompetencies,
    },
    transactional: {
      hasPlatformSafeDealHistory,
      emptyHistoryLabel: NO_SAFE_DEAL_HISTORY_LABEL,
      completedSafeDealsCount,
      repeatSafeDealsCount,
      uniqueCounterpartiesSafeDealsCount: seenCounterparties.size,
      antiFraudExcludedRepeatPositiveCount,
      acceptedWorks: buildReputationFraction(acceptedCount, acceptancePool.length),
      onTimeWithoutContractorFault: buildReputationFraction(
        onTimeWithoutFaultCount,
        deadlinePool.length,
      ),
      metricsVerifiedWhenDue: buildReputationFraction(metricsVerifiedCount, metricsDuePool.length),
      confirmedViolationsCount: violatedUnits.size,
      assessedDealsForViolationsCount,
      openDisputesCount,
      uncertainOrNotApplicableCount,
      publicRiskWarnings,
      hasActiveBlockingRestriction,
    },
    verifiedImplementationResults: disclosedResults,
    totalVerifiedResultsCount,
    hiddenByConfidentialityResultsCount,
    incompletePublicResultsNotice,
    isDemoSyntheticData: isDemo,
    demoDataNotice: isDemo ? DEMO_SYNTHETIC_DATA_NOTICE : null,
    policyVersion: FLOW06_POLICY_VERSION,
    calculatedAt: input.calculatedAt ?? new Date().toISOString(),
  };
}

/**
 * 5. Intelligent Matching Engine Contracts (matching_runs & matching_candidates, Sections 10–11, 21–25).
 */
export const RequirementCriticalitySchema = z.enum(['MANDATORY', 'PREFERRED', 'UNDEFINED']);
export type RequirementCriticality = z.infer<typeof RequirementCriticalitySchema>;

export const MandatoryCheckStatusSchema = z.enum(['MATCH', 'MISMATCH', 'UNKNOWN']);
export type MandatoryCheckStatus = z.infer<typeof MandatoryCheckStatusSchema>;

export const MatchingRunStatusSchema = z.enum([
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'OUTDATED',
]);
export type MatchingRunStatus = z.infer<typeof MatchingRunStatusSchema>;

export const MATCHING_RUN_STATUS_LABELS: Record<MatchingRunStatus, string> = {
  PENDING: 'Ожидает запуска',
  PROCESSING: 'Выполняется подбор',
  COMPLETED: 'Подбор актуален',
  FAILED: 'Ошибка подбора',
  OUTDATED: 'Результат подбора устарел — рекомендуется обновить',
};

export const MatchingOutcomeSchema = z.enum(['MATCHES_FOUND', 'CONDITIONAL_ONLY', 'NO_MATCHES']);
export type MatchingOutcome = z.infer<typeof MatchingOutcomeSchema>;

export const MATCHING_OUTCOME_LABELS: Record<MatchingOutcome, string> = {
  MATCHES_FOUND: 'Найдены подходящие исполнители',
  CONDITIONAL_ONLY: 'Найдены кандидаты, требующие уточнения условий',
  NO_MATCHES: 'Подходящие кандидаты по обязательным условиям не найдены',
};

export const MatchingCandidateCategorySchema = z.enum([
  'HIGH_RELEVANCE',
  'SUITABLE',
  'NEEDS_CLARIFICATION',
  'INELIGIBLE',
  'NO_RELEVANT_EVIDENCE',
]);
export type MatchingCandidateCategory = z.infer<typeof MatchingCandidateCategorySchema>;

export const MATCHING_CANDIDATE_CATEGORY_LABELS: Record<MatchingCandidateCategory, string> = {
  HIGH_RELEVANCE: 'Высокая релевантность',
  SUITABLE: 'Подходящий исполнитель',
  NEEDS_CLARIFICATION: 'Требуется уточнение',
  INELIGIBLE: 'Не соответствует обязательным требованиям или допуску',
  NO_RELEVANT_EVIDENCE: 'Недостаточно оснований для рекомендации',
};

export const ExtractedRequirementKindSchema = z.enum([
  'service',
  'solution_type',
  'technology',
  'business_process',
  'integration',
  'industry',
  'budget',
  'start_date',
  'deadline',
  'work_format',
  'geography',
  'deal_format',
  'other',
]);
export type ExtractedRequirementKind = z.infer<typeof ExtractedRequirementKindSchema>;

export const ExtractedProjectRequirementSchema = z.object({
  id: z.string(),
  kind: ExtractedRequirementKindSchema,
  label: z.string(),
  value: z.string(),
  numericValue: z.number().nullable().optional(),
  criticality: RequirementCriticalitySchema,
  sourceSection: z.string(),
  extractedBy: z.enum(['structured_project', 'llm_extracted']),
});
export type ExtractedProjectRequirement = z.infer<typeof ExtractedProjectRequirementSchema>;

export const MandatoryRequirementCheckSchema = z.object({
  requirementId: z.string(),
  requirementLabel: z.string(),
  status: MandatoryCheckStatusSchema,
  detail: z.string(),
});
export type MandatoryRequirementCheck = z.infer<typeof MandatoryRequirementCheckSchema>;

export const PreferredRequirementMatchSchema = z.object({
  requirementId: z.string(),
  requirementLabel: z.string(),
  matched: z.boolean(),
  significance: z.enum(['high', 'normal']),
  detail: z.string(),
});
export type PreferredRequirementMatch = z.infer<typeof PreferredRequirementMatchSchema>;

export const MatchingEvidenceTypeSchema = z.enum([
  'analogous_verified_case',
  'transferable_verified_case',
  'partial_or_non_commercial_case',
  'verified_personal_contribution',
  'confirmed_competency',
  'declared_profile_competency',
  'verified_implementation_metric',
]);
export type MatchingEvidenceType = z.infer<typeof MatchingEvidenceTypeSchema>;

export const MatchingEvidenceItemSchema = z.object({
  id: z.string(),
  evidenceType: MatchingEvidenceTypeSchema,
  requirementId: z.string().nullable(),
  sourceEntityType: z.enum([
    'portfolio_case',
    'contractor_profile',
    'safe_deal_result',
    'achievement',
  ]),
  sourceEntityId: z.string(),
  sourceVersion: z.string(),
  verifiedField: z.string(),
  confirmationStatus: z.enum(['verified', 'partially_verified', 'declared']),
  matchKind: z.enum(['exact', 'transferable', 'adjacent']),
  applicabilityNote: z.string(),
  publicDisplayTitle: z.string(),
  caseId: z.string().nullable(),
});
export type MatchingEvidenceItem = z.infer<typeof MatchingEvidenceItemSchema>;

export const MatchingExplanationTypeSchema = z.enum([
  'analogous_verified_case',
  'transferable_verified_experience',
  'confirmed_personal_contribution',
  'declared_technologies_match',
  'confirmed_competencies_match',
  'relevant_verified_result',
  'condition_needs_clarification',
  'applicability_limitation',
]);
export type MatchingExplanationType = z.infer<typeof MatchingExplanationTypeSchema>;

export const MatchingExplanationItemSchema = z.object({
  type: MatchingExplanationTypeSchema,
  text: z.string(),
  evidenceIds: z.array(z.string()),
  caseId: z.string().nullable(),
  isDeclaredOnly: z.boolean(),
});
export type MatchingExplanationItem = z.infer<typeof MatchingExplanationItemSchema>;

export const MatchingRejectionSummarySchema = z.object({
  totalEvaluated: z.number().int().nonnegative(),
  ineligibleReasons: z.array(z.string()),
  unknownConditions: z.array(z.string()),
  suggestedActions: z.array(z.string()),
  hasContradictoryRequirements: z.boolean(),
  contradictionNote: z.string().nullable(),
});
export type MatchingRejectionSummary = z.infer<typeof MatchingRejectionSummarySchema>;

export const CandidateSourceVersionsSchema = z.object({
  contractorUpdatedAt: z.string(),
  verificationStatus: z.string(),
  casesFingerprint: z.string(),
  ndaDisclosureFingerprint: z.string(),
  risksFingerprint: z.string(),
});
export type CandidateSourceVersions = z.infer<typeof CandidateSourceVersionsSchema>;

export const MatchingCandidateSchema = z.object({
  id: z.string(),
  matchingRunId: z.string(),
  contractorId: z.string(),
  category: MatchingCandidateCategorySchema,
  rankPosition: z.number().int().positive().nullable(),
  baseRank: z.number().int().positive().nullable().optional(),
  hasRiskWarningSeparation: z.boolean(),
  mandatoryChecks: z.array(MandatoryRequirementCheckSchema),
  preferredMatches: z.array(PreferredRequirementMatchSchema),
  evidence: z.array(MatchingEvidenceItemSchema),
  explanations: z.array(MatchingExplanationItemSchema),
  missingInformation: z.array(z.string()),
  riskReference: z.array(PublicRiskWarningSchema),
  exclusionReasons: z.array(z.string()),
  sourceVersions: CandidateSourceVersionsSchema,
  coreMatcherAnalytics: CoreMatcherCandidateAnalyticsSchema.optional(),
  createdAt: z.string(),
});
export type MatchingCandidate = z.infer<typeof MatchingCandidateSchema>;

export const MatchingRunSchema = z.object({
  id: z.string(),
  projectId: z.string().uuid(),
  specificationVersionId: z.string(),
  specificationVersionNumber: z.number().int().positive(),
  initiatedBy: z.string(),
  requirements: z.array(ExtractedProjectRequirementSchema),
  policyVersion: z.string(),
  rotationKey: z.string(),
  status: MatchingRunStatusSchema,
  outcome: MatchingOutcomeSchema,
  rejectionSummary: MatchingRejectionSummarySchema.nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
  outdatedReason: z.string().nullable(),
  errorCode: z.string().nullable(),
});
export type MatchingRun = z.infer<typeof MatchingRunSchema>;

export const PublicPortfolioCaseDetailSchema = z.object({
  id: z.string(),
  contractorId: z.string(),
  contractorName: z.string(),
  title: z.string(),
  projectKind: z.enum(['commercial', 'non_commercial']),
  origin: z.enum(['external', 'platform_safe_deal']),
  industry: z.string().nullable(),
  businessProblem: z.string(),
  solutionDelivered: z.string(),
  businessProcesses: z.array(z.string()),
  servicesProvided: z.array(z.string()),
  solutionTypes: z.array(z.string()),
  technologies: z.array(z.string()),
  contractorRole: z.string(),
  personalContribution: z.string(),
  periodLabel: z.string(),
  completionStatus: CaseCompletionStatusSchema,
  completionNotice: z.string(),
  costLabel: z.string(),
  mediaLinks: z.array(z.string()),
  isNda: z.boolean(),
  ndaNotice: z.string().nullable(),
  verificationStatus: z.enum(['verified', 'partially_verified', 'declared']),
  verificationStatusLabel: z.string(),
  confirmedFacts: z.array(z.string()),
  verifiedResults: z.array(VerifiedImplementationMetricPublicSchema),
  projectRelevanceContext: z
    .object({
      sessionId: z.string().uuid(),
      projectTitle: z.string(),
      matchedAspects: z.array(z.string()),
      applicabilityNotes: z.array(z.string()),
    })
    .nullable(),
});
export type PublicPortfolioCaseDetail = z.infer<typeof PublicPortfolioCaseDetailSchema>;

export const ManualInviteCompatibilityResponseSchema = z.object({
  contractorId: z.string(),
  sessionId: z.string().uuid(),
  specificationVersion: z.number().int().positive(),
  isEligible: z.boolean(),
  isSelfConflict: z.boolean().optional(),
  blockingReasons: z.array(z.string()),
  warnings: z.array(z.string()),
  unknownConditions: z.array(z.string()),
});
export type ManualInviteCompatibilityResponse = z.infer<
  typeof ManualInviteCompatibilityResponseSchema
>;

/**
 * 6. Deterministic $0 64-dim Public Search Embedding & Neutral Catalogue Rotation Helpers.
 * Strictly call computePublicSearchEmbedding ONLY on sanitized public/anonymized fields (never raw NDA text).
 */
const SEARCH_CONCEPTS: ReadonlyArray<RegExp> = [
  /лид|заявк|воронк|продаж/,
  /crm|битрикс|bitrix|amocrm|амосрм/,
  /поддержк|тикет|саппорт|helpdesk/,
  /баз[аыеу] знани|онбординг|faq|hr|кадр/,
  /документ|счет|накладн|ттн|упд|первич|бухгалт/,
  /1с|erp|мойсклад/,
  /скан|pdf|ocr|распознаван|зрени/,
  /эдо|диадок|сбис|xml/,
  /склад|wms|остатк|инвентар|логистик|отгрузк/,
  /звонк|телефони|речев|голос/,
  /sla|контрол[ья] качеств|маршрут/,
  /дашборд|отчет|аналитик|\bbi\b|datalens/,
  /интеграц|webhook|вебхук|\bapi\b|синхрон|rpa/,
  /ии|llm|rag|ассистент|чат.?бот|gigachat|yandexgpt/,
  /веб.?прилож|мобильн|react|python|typescript|postgres/,
  /аудит|консалтинг|регламент|проектирован/,
];

export function computePublicSearchEmbedding(sanitizedPublicText: string): number[] {
  const normalized = normalizeTerm(sanitizedPublicText);
  const vector = Array<number>(64).fill(0);
  const chars = ` ${normalized} `;
  for (let i = 0; i + 2 < chars.length; i++) {
    let hash = 2166136261;
    for (let j = i; j < i + 3; j++) {
      hash = Math.imul(hash ^ chars.charCodeAt(j), 16777619);
    }
    const bucket = SEARCH_CONCEPTS.length + ((hash >>> 1) % (64 - SEARCH_CONCEPTS.length));
    vector[bucket] = (vector[bucket] ?? 0) + (hash & 1 ? 1 : -1);
  }
  const scale = Math.hypot(...vector) || 1;
  for (const [idx, pattern] of SEARCH_CONCEPTS.entries()) {
    if (pattern.test(normalized)) {
      vector[idx] = 1.6 * scale;
    }
  }
  const norm = Math.hypot(...vector);
  if (!norm) {
    vector[63] = 1;
    return vector;
  }
  return vector.map((v) => v / norm);
}

export function cosineSimilarity64(
  left: ReadonlyArray<number>,
  right: ReadonlyArray<number>,
): number {
  let dot = 0;
  let normL = 0;
  let normR = 0;
  const len = Math.min(left.length, right.length);
  for (let i = 0; i < len; i++) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    dot += l * r;
    normL += l * l;
    normR += r * r;
  }
  if (normL === 0 || normR === 0) return 0;
  return dot / (Math.sqrt(normL) * Math.sqrt(normR));
}

export function computeNeutralCatalogueRotationHash(
  contractorId: string,
  rotationSeed: string,
): string {
  const input = `${rotationSeed}::${contractorId}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619);
    h2 = Math.imul(h2 ^ (ch + i), 2246822519);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}:${contractorId}`;
}

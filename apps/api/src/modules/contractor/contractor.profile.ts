import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import {
  CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS,
  type ContractorCaseStudy,
  type ContractorFullProfile,
  type ContractorLegalProfile,
  type ContractorPortfolioCase,
  type ContractorSummary,
  type ContractorViolationRecord,
  computeContractorReputation,
  computeFlow06ReputationSnapshot,
  deriveSupportedApproachesFromProfile,
  detectFinancialDiscrepancy,
  type ExecutorUser,
  type InnLookupRequest,
  type InnLookupResponse,
  type ObligationOutcomeRecord,
  parseRussianInn,
  type ReputationSnapshot,
  type TransactionalStatsSeed,
  type UpdateContractorLegalProfileRequest,
  type UpsertPortfolioCaseRequest,
} from '@app/shared';

export interface ContractorRecord {
  profile: ContractorFullProfile;
  stats: TransactionalStatsSeed;
  achievedCaseIds: string[];
  caseDecisions: Array<{
    caseId: string;
    managerId: string;
    decision: string;
    comment: string;
    decidedAt: string;
  }>;
  processedEventKeys?: string[];
}

const DEFAULT_AVAILABILITY = {
  status: 'unspecified' as const,
  availableFromDate: null,
  updatedAt: null,
};

function deriveBusinessProcesses(profile: ContractorFullProfile): string[] {
  const fromCases = profile.cases
    .map((item) => item.businessFunction)
    .filter((value): value is string => Boolean(value?.trim()));
  return [...new Set(fromCases)];
}

function synthesizeObligationsFromStats(
  profile: ContractorFullProfile,
  stats: TransactionalStatsSeed,
  now: string,
): ObligationOutcomeRecord[] {
  const badgeCases = profile.cases.filter((item) => item.safeDealBadge);
  const obligations: ObligationOutcomeRecord[] = badgeCases.map((item) => {
    const badge = item.safeDealBadge;
    if (!badge) throw new AppError('SAFE_DEAL_BADGE_MISSING', 'Ошибка демо-данных', 500);
    const checked = badge.metricsStatus === 'checked_by_curator';
    const disputed = badge.metricsStatus === 'disputed';
    return {
      obligationUnitId: badge.safeDealId,
      dealIds: [badge.safeDealId],
      isCompletedSafeDeal: true,
      acceptanceApplicable: true,
      workAccepted: true,
      deadlineAssessmentApplicable: true,
      onTimeByContractor: badge.completedOnTime,
      delayFaultParty: badge.completedOnTime ? null : 'executor',
      hasOpenDispute: false,
      metricsEvaluationApplicable:
        checked || disputed || badge.metricsStatus === 'awaiting_observation_window',
      metricsEvaluationDue: checked || disputed,
      hasVerifiedMetrics: checked,
      updatedAt: item.updatedAt || now,
    };
  });

  const total = Math.max(stats.completedSafeDealsCount, obligations.length);
  for (let index = obligations.length; index < total; index += 1) {
    const onTime = index < stats.onTimeProjectsCount;
    const contractorFault =
      !onTime && index < stats.onTimeProjectsCount + stats.contractorFaultDelaysCount;
    const verifiedMetrics = index < stats.verifiedMetricsProjectsCount;
    obligations.push({
      obligationUnitId: `legacy-safe-deal-${profile.id}-${index + 1}`,
      dealIds: [],
      isCompletedSafeDeal: true,
      acceptanceApplicable: true,
      workAccepted: true,
      deadlineAssessmentApplicable: true,
      onTimeByContractor: onTime ? true : contractorFault ? false : null,
      delayFaultParty: onTime ? null : contractorFault ? 'executor' : 'unknown',
      hasOpenDispute: false,
      metricsEvaluationApplicable: verifiedMetrics,
      metricsEvaluationDue: verifiedMetrics,
      hasVerifiedMetrics: verifiedMetrics,
      updatedAt: now,
    });
  }

  return obligations;
}

function synthesizeViolationsFromStats(
  profile: ContractorFullProfile,
  obligations: ReadonlyArray<ObligationOutcomeRecord>,
  stats: TransactionalStatsSeed,
  now: string,
): ContractorViolationRecord[] {
  return Array.from({ length: stats.justifiedClaimsCount }, (_, index) => {
    const obligation = obligations[index % Math.max(1, obligations.length)];
    return {
      id: `legacy-violation-${profile.id}-${index + 1}`,
      dealId: obligation?.dealIds[0] ?? null,
      obligationUnitId: obligation?.obligationUnitId ?? null,
      severity: 'ranking_warning' as const,
      publicSummary: 'Подтверждённая претензия по итогам безопасной сделки',
      internalDetails: null,
      blocksNewRecommendations: false,
      blocksNewInvitations: false,
      publiclyDisclosable: true,
      decidedAt: now,
      revokedAt: null,
      version: 1,
    };
  });
}

function ensureFlow06State(record: ContractorRecord, now: string): void {
  const { profile, stats } = record;
  profile.availability ??= { ...DEFAULT_AVAILABILITY };
  profile.obligations ??= [];
  profile.violations ??= [];
  profile.implementationResults ??= [];
  profile.isDemoSyntheticData ??= false;
  if (!profile.businessProcesses?.length) {
    const derived = deriveBusinessProcesses(profile);
    if (derived.length) profile.businessProcesses = derived;
  }
  if (profile.obligations.length === 0 && stats.totalSafeDealsCount > 0) {
    profile.obligations = synthesizeObligationsFromStats(profile, stats, now);
    if (profile.violations.length === 0 && stats.justifiedClaimsCount > 0)
      profile.violations = synthesizeViolationsFromStats(profile, profile.obligations, stats, now);
  }
}

/**
 * FLOW 06 v2.0 (Section 6.2): verified implementation metrics never add automatic ranking
 * bonus points, so the legacy ranking modifier is recomputed without the metric-derived
 * increments while preserving the transaction-history part of the modifier.
 */
function legacyRankingModifier(
  transactional: ReturnType<typeof computeContractorReputation>['transactional'],
): number {
  switch (transactional.level) {
    case 'no_safe_deals':
      return 0;
    case 'reduced_reliability':
      return -Math.min(
        18,
        transactional.contractorFaultDelaysCount * 6 + transactional.justifiedClaimsCount * 6,
      );
    case 'forming':
      return transactional.completedSafeDealsCount > 0 &&
        transactional.contractorFaultDelaysCount === 0
        ? 3
        : 0;
    case 'high_reliability':
      return 8;
    case 'verified_reliability':
      return Math.max(-25, Math.min(10, 5 - transactional.contractorFaultDelaysCount * 2));
  }
}

export function buildReputationSnapshot(
  profile: ContractorFullProfile,
  calculatedAt = new Date().toISOString(),
): ReputationSnapshot {
  return computeFlow06ReputationSnapshot({
    contractorId: profile.id,
    verificationStatusLabel: CONTRACTOR_VERIFICATION_LIFECYCLE_LABELS[profile.verificationStatus],
    profileServices: profile.services,
    profileSolutionTypes: profile.solutionTypes,
    profileTechnologies: profile.technologies,
    cases: profile.cases.map((item) => ({
      id: item.id,
      projectKind: item.projectKind,
      verificationStatus: item.verificationStatus,
      completionStatus: item.completionStatus ?? 'completed',
      verifiedFacts: item.verifiedFacts ?? [],
      servicesProvided: item.servicesProvided,
      solutionType: item.solutionType,
      technologies: item.technologies,
      businessFunction: item.businessFunction,
      hasVerifiedSafeDealResult: item.safeDealBadge?.metricsStatus === 'checked_by_curator',
      safeDealId: item.safeDealBadge?.safeDealId ?? null,
    })),
    achievements: profile.achievements.map((item) => ({
      id: item.id,
      verified: item.verified,
    })),
    obligations: profile.obligations ?? [],
    violations: profile.violations ?? [],
    implementationResults: profile.implementationResults ?? [],
    isDemoSyntheticData: profile.isDemoSyntheticData ?? false,
    calculatedAt,
  });
}

export function refresh(record: ContractorRecord, now = new Date().toISOString()) {
  ensureFlow06State(record, now);
  const { profile, stats } = record;
  const reputation = computeContractorReputation(profile.cases, profile.achievements, stats);
  profile.professionalReputation = reputation.professional;
  profile.transactionalReputation = {
    ...reputation.transactional,
    rankingModifier: legacyRankingModifier(reputation.transactional),
  };
  profile.reputationSnapshot = buildReputationSnapshot(profile, now);
  const legal = profile.legalProfile;
  profile.financialDiscrepancyAlert = detectFinancialDiscrepancy(
    legal.legalStatus,
    legal.inn,
    legal.financialSummary,
    profile.cases.filter((c) => c.projectKind === 'commercial'),
  );
  profile.supportedApproaches = deriveSupportedApproachesFromProfile(
    profile.services,
    profile.solutionTypes,
  );
  profile.updatedAt = now;
}

export function draftProfile(
  id: string,
  displayName: string,
  user?: ExecutorUser,
  now = new Date().toISOString(),
): ContractorRecord {
  const stats: TransactionalStatsSeed = {
    totalSafeDealsCount: 0,
    completedSafeDealsCount: 0,
    onTimeProjectsCount: 0,
    contractorFaultDelaysCount: 0,
    justifiedClaimsCount: 0,
    verifiedMetricsProjectsCount: 0,
    achievedKpiProjectsCount: 0,
  };
  const reputation = computeContractorReputation([], [], stats);
  const intro = user?.executorProfile;
  const profile: ContractorFullProfile = {
    id,
    ownerUserId: user?.id ?? null,
    organizationId: null,
    displayName,
    headline: intro?.specialization ?? 'ИТ-специалист',
    organizationFormat: 'individual',
    shortDescription: intro?.bio ?? '',
    services: [],
    solutionTypes: [],
    technologies: intro?.skills.filter((skill) => skill !== 'ИТ') ?? [],
    industries: [],
    supportedApproaches: [],
    teamSize: null,
    city: '',
    workFormat: 'remote',
    website: null,
    githubUrl: null,
    minBudgetRub: null,
    typicalTimelineLabel: 'По согласованию',
    typicalBudgetRangeLabel: 'По согласованию',
    avatarUrl: null,
    mentorReady: intro?.mentorReady ?? false,
    verificationStatus: 'draft',
    additionalInfoForManager: null,
    verificationDecisionHistory: [],
    legalProfile: {
      legalStatus: 'individual_no_status',
      inn: null,
      legalName: null,
      ogrnOrOgrnip: null,
      entityStatus: null,
      registrationDate: null,
      regionName: null,
      representativeFullName: null,
      representativePosition: null,
      authorityConfirmed: false,
      selfEmployedStatusConfirmed: false,
      autoFilledByInn: false,
      financialSummary: null,
      payoutRequisites: null,
      updatedAt: null,
    },
    financialDiscrepancyAlert: detectFinancialDiscrepancy('individual_no_status', null, null, []),
    cases: [],
    achievements: [],
    customDictionaryProposals: [],
    professionalReputation: reputation.professional,
    transactionalReputation: reputation.transactional,
    businessProcesses: [],
    availability: { ...DEFAULT_AVAILABILITY },
    obligations: [],
    violations: [],
    implementationResults: [],
    isDemoSyntheticData: false,
    settings: {
      emailNotifications: true,
      inviteNotifications: true,
      deadlineReminders: true,
      hideExactTeamSizePublicly: false,
    },
    createdAt: now,
    updatedAt: now,
  };
  const record: ContractorRecord = { profile, stats, achievedCaseIds: [], caseDecisions: [] };
  refresh(record, now);
  return record;
}

// Offline registry fixtures. Never treat these data as a live FNS response.
export function lookupInn(input: InnLookupRequest, fullName: string): InnLookupResponse {
  const { valid, normalized, regionName, error } = parseRussianInn(input.inn);
  const company = normalized.length === 10;
  const status = company ? 'legal_entity' : (input.legalStatus ?? 'sole_proprietor');
  if (!valid || (input.legalStatus && company !== (input.legalStatus === 'legal_entity'))) {
    return {
      valid: false,
      normalizedInn: normalized,
      detectedLegalStatus: null,
      legalName: null,
      ogrnOrOgrnip: null,
      entityStatus: null,
      registrationDate: null,
      regionName: null,
      financialSummary: null,
      errorMessage: error ?? 'Длина ИНН не соответствует юридическому статусу',
    };
  }
  const ip = status === 'sole_proprietor';
  const number = Number(normalized.slice(-4));
  const mismatch = normalized === '7707083893';
  const prefix = (company ? '120' : '320') + normalized.slice(0, -1);
  const registryNumber = prefix + String((Number(prefix) % (company ? 11 : 13)) % 10);
  return {
    valid: true,
    normalizedInn: normalized,
    detectedLegalStatus: status,
    legalName: company
      ? mismatch
        ? 'ООО «ТехноВектор Групп»'
        : `ООО «Технологии ${normalized.slice(-4)}»`
      : ip
        ? `ИП ${fullName}`
        : fullName,
    ogrnOrOgrnip: company || ip ? registryNumber : null,
    entityStatus: company
      ? 'Действующее юридическое лицо'
      : ip
        ? 'Действующий ИП'
        : status === 'self_employed'
          ? 'Плательщик НПД'
          : 'Физическое лицо',
    registrationDate:
      status === 'individual_no_status'
        ? null
        : `2020-04-${String(1 + (number % 28)).padStart(2, '0')}`,
    regionName,
    financialSummary: company
      ? {
          reportingYear: 2025,
          revenueRub: mismatch ? 2400000 : 3000000 + number * 1000,
          netProfitRub: mismatch ? 148000 : 214000 + number * 40,
          headcount: mismatch ? 3 : 5 + (number % 35),
          revenueTrendLabel: mismatch ? 'Первый полный отчётный год' : 'Умеренный рост',
          riskNotes: mismatch ? ['Проверьте перенос договоров внутри группы компаний'] : [],
        }
      : null,
    errorMessage: null,
  };
}

export function setLegal(
  profile: ContractorFullProfile,
  input: UpdateContractorLegalProfileRequest,
  fullName: string,
  now = new Date().toISOString(),
) {
  const old = profile.legalProfile;
  const compatible =
    (input.legalStatus === 'legal_entity') === (old.legalStatus === 'legal_entity');
  const inn = input.inn === undefined ? (compatible ? old.inn : null) : input.inn;
  const registry = inn ? lookupInn({ inn, legalStatus: input.legalStatus }, fullName) : null;
  if (registry && !registry.valid)
    throw new AppError('INVALID_INN', registry.errorMessage ?? 'Некорректный ИНН', 400);
  const changed = old.legalStatus !== input.legalStatus || old.inn !== inn;
  const legal: ContractorLegalProfile = {
    ...old,
    ...input,
    inn,
    legalName: input.legalName ?? (changed ? (registry?.legalName ?? null) : old.legalName),
    ogrnOrOgrnip:
      input.ogrnOrOgrnip ?? (changed ? (registry?.ogrnOrOgrnip ?? null) : old.ogrnOrOgrnip),
    entityStatus:
      input.entityStatus ?? (changed ? (registry?.entityStatus ?? null) : old.entityStatus),
    registrationDate:
      input.registrationDate ??
      (changed ? (registry?.registrationDate ?? null) : old.registrationDate),
    payoutRequisites:
      input.payoutRequisites === undefined
        ? changed
          ? null
          : old.payoutRequisites
        : input.payoutRequisites,
    regionName: registry?.regionName ?? null,
    financialSummary: registry?.financialSummary ?? null,
    autoFilledByInn: !!registry,
    authorityConfirmed: input.authorityConfirmed ?? (!changed && old.authorityConfirmed),
    selfEmployedStatusConfirmed:
      input.selfEmployedStatusConfirmed ?? (!changed && old.selfEmployedStatusConfirmed),
    updatedAt: now,
  };
  profile.legalProfile = legal;
  if (changed && profile.verificationStatus === 'approved')
    profile.verificationStatus = 'pending_review';
}

export function portfolioCase(
  contractorId: string,
  input: UpsertPortfolioCaseRequest,
  old?: ContractorPortfolioCase,
  now = new Date().toISOString(),
): ContractorPortfolioCase {
  const { submitForVerification, ...data } = input;
  const commercial = data.projectKind === 'commercial';
  return {
    ...data,
    id: old?.id ?? randomUUID(),
    contractorId,
    origin: 'external',
    nonCommercialSubtype: commercial ? null : (data.nonCommercialSubtype ?? null),
    clientName: data.clientName ?? null,
    businessFunction: data.businessFunction ?? null,
    coreFunctionality: data.coreFunctionality ?? null,
    approach:
      data.approach ??
      deriveSupportedApproachesFromProfile(data.servicesProvided, [data.solutionType])[0] ??
      'custom_development',
    durationLabel: data.durationLabel ?? null,
    costRub: data.costRub ?? null,
    executionLegalEntityName: data.executionLegalEntityName ?? null,
    executionLegalEntityInn: data.executionLegalEntityInn || null,
    executionLegalEntityRelationNote: data.executionLegalEntityRelationNote ?? null,
    publicDisclosureScope: data.publicDisclosureScope ?? {
      hideClientName: data.isNda,
      hideProjectCost: data.isNda,
      hideArchitectureDetails: data.isNda,
      allowedResultSummary: null,
    },
    verificationStatus: commercial
      ? submitForVerification
        ? 'pending_review'
        : 'draft'
      : 'unverified',
    verifiedAt: null,
    managerReviewComment: null,
    safeDealBadge: null,
    completionStatus: data.completionStatus ?? old?.completionStatus ?? 'completed',
    verifiedFacts: commercial ? (old?.verifiedFacts ?? []) : [],
    supportingDocuments: old?.supportingDocuments ?? [],
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
  };
}

function publicCase(item: ContractorPortfolioCase, p: ContractorFullProfile): ContractorCaseStudy {
  const scope = item.publicDisclosureScope;
  const anonymous = item.isNda || scope.hideClientName;
  const client =
    anonymous && item.clientName
      ? new RegExp(item.clientName.replace(/[.*+?^${}()|{}[\]\\]/g, '\\$&'), 'giu')
      : null;
  const redact = (value: string) => (client ? value.replace(client, 'Заказчик') : value);
  const verificationLevel =
    item.verificationStatus === 'verified'
      ? ('verified' as const)
      : item.verificationStatus === 'partially_verified'
        ? ('partially_verified' as const)
        : ('declared' as const);
  const personalContribution = scope.hideArchitectureDetails
    ? `Роль: ${redact(item.contractorRole)}. Детали личного вклада скрыты по условиям конфиденциальности.`
    : redact(item.contractorContribution);
  const verifiedImplementationResults = (p.implementationResults ?? []).filter(
    (metric) => metric.caseId === item.id && metric.isPubliclyDisclosed,
  );
  return {
    id: item.id,
    title: anonymous
      ? redact(`${item.solutionType} · ${item.clientIndustry}${item.isNda ? ' (NDA)' : ''}`)
      : item.title,
    clientIndustry: redact(item.clientIndustry),
    problemSolved: redact(item.businessProblem),
    solutionDelivered: redact(
      scope.hideArchitectureDetails ? item.solutionType : item.solutionDescription,
    ),
    verifiedResultKpi: redact(
      scope.allowedResultSummary ?? (item.isNda ? 'Результат защищён NDA' : item.resultDescription),
    ),
    approach: item.approach,
    usedAi: item.usedAi,
    systemsInvolved: item.technologies.map(redact),
    timelineLabel: redact(item.durationLabel ?? item.periodLabel),
    budgetLabel:
      scope.hideProjectCost || item.costRub === null
        ? 'Не раскрывается'
        : `${item.costRub.toLocaleString('ru-RU')} ₽`,
    projectKind: item.projectKind,
    origin: item.origin,
    isNda: item.isNda,
    contractorRole: redact(item.contractorRole),
    personalContribution,
    businessProcesses: item.businessFunction ? [redact(item.businessFunction)] : [],
    servicesProvided: item.servicesProvided.map(redact),
    solutionTypes: [redact(item.solutionType)],
    completionStatus: item.completionStatus ?? 'completed',
    verificationLevel,
    verifiedFacts: (item.verifiedFacts ?? []).map(redact),
    hasVerifiedSafeDealMetrics: item.safeDealBadge?.metricsStatus === 'checked_by_curator',
    verifiedImplementationResults,
  };
}

export function publicSummary(p: ContractorFullProfile, preview = false): ContractorSummary {
  const cases: ContractorCaseStudy[] = [];
  const verifiedResultsSummary: string[] = [];
  for (const item of p.cases) {
    const commercial = item.projectKind === 'commercial';
    const verified = item.verificationStatus === 'verified';
    const partiallyVerified = item.verificationStatus === 'partially_verified';
    if (commercial && !verified && !partiallyVerified && !preview) continue;
    const result = publicCase(item, p);
    if (commercial) {
      if (verified) verifiedResultsSummary.push(result.verifiedResultKpi);
      else if (!partiallyVerified) result.title = `[Не подтверждено] ${result.title}`;
    }
    cases.push(result);
  }
  const team = p.organizationFormat === 'team';
  const company = p.organizationFormat === 'company';
  const snapshot = p.reputationSnapshot;
  return {
    id: p.id,
    name: p.displayName,
    headline: p.headline,
    organizationType: company ? 'studio' : team ? 'mentor_team' : 'specialist',
    organizationFormat: p.organizationFormat,
    description: p.shortDescription,
    city: p.city,
    workFormat: p.workFormat,
    competencies: [...new Set([...p.services, ...p.solutionTypes])],
    services: p.services,
    solutionTypes: p.solutionTypes,
    industries: p.industries,
    businessProcesses: p.businessProcesses ?? deriveBusinessProcesses(p),
    supportedApproaches: p.supportedApproaches,
    systemsStack: p.technologies,
    verifiedResultsSummary,
    reputationScore: Math.round(p.professionalReputation.score / 2) / 10,
    completedPilotsCount: p.transactionalReputation.completedSafeDealsCount,
    verificationStatus: company
      ? 'verified_company'
      : team
        ? 'mentor_curated_team'
        : 'verified_specialist',
    professionalReputation: p.professionalReputation,
    transactionalReputation: p.transactionalReputation,
    reputationSnapshot: snapshot,
    confirmedCompetencies: snapshot?.professional.confirmedCompetencies,
    declaredCompetencies: snapshot?.professional.declaredCompetencies,
    availability: p.availability,
    minBudgetRub: p.minBudgetRub,
    teamSize: p.settings.hideExactTeamSizePublicly ? null : p.teamSize,
    website: p.website,
    githubUrl: p.githubUrl,
    publicAchievements: p.achievements
      .filter((achievement) => achievement.verified)
      .map((achievement) => ({ ...achievement, proofUrl: null })),
    isDemoSyntheticData: p.isDemoSyntheticData ?? false,
    typicalBudgetRangeLabel: p.typicalBudgetRangeLabel,
    typicalTimelineLabel: p.typicalTimelineLabel,
    cases,
  };
}

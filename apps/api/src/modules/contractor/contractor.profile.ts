import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import {
  type ContractorCaseStudy,
  type ContractorFullProfile,
  type ContractorLegalProfile,
  type ContractorPortfolioCase,
  type ContractorSummary,
  computeContractorReputation,
  deriveSupportedApproachesFromProfile,
  detectFinancialDiscrepancy,
  type ExecutorUser,
  type InnLookupRequest,
  type InnLookupResponse,
  parseRussianInn,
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
}

export function refresh({ profile, stats }: ContractorRecord, now = new Date().toISOString()) {
  const reputation = computeContractorReputation(profile.cases, profile.achievements, stats);
  profile.professionalReputation = reputation.professional;
  profile.transactionalReputation = reputation.transactional;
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
    settings: {
      emailNotifications: true,
      inviteNotifications: true,
      deadlineReminders: true,
      hideExactTeamSizePublicly: false,
    },
    createdAt: now,
    updatedAt: now,
  };
  return { profile, stats, achievedCaseIds: [], caseDecisions: [] };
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
    supportingDocuments: old?.supportingDocuments ?? [],
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
  };
}

function publicCase(item: ContractorPortfolioCase): ContractorCaseStudy {
  const scope = item.publicDisclosureScope;
  const anonymous = item.isNda || scope.hideClientName;
  const client =
    anonymous && item.clientName
      ? new RegExp(item.clientName.replace(/[.*+?^$()|{}[\]\\]/g, '\\$&'), 'giu')
      : null;
  const redact = (value: string) => (client ? value.replace(client, 'Заказчик') : value);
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
    hasVerifiedSafeDealMetrics: item.safeDealBadge?.metricsStatus === 'checked_by_curator',
  };
}

export function publicSummary(p: ContractorFullProfile, preview = false): ContractorSummary {
  const cases: ContractorCaseStudy[] = [];
  const verifiedResultsSummary: string[] = [];
  for (const item of p.cases) {
    const commercial = item.projectKind === 'commercial';
    const verified = item.verificationStatus === 'verified';
    if (commercial && !verified && !preview) continue;
    const result = publicCase(item);
    if (commercial) {
      if (verified) verifiedResultsSummary.push(result.verifiedResultKpi);
      else result.title = `[Не подтверждено] ${result.title}`;
    }
    cases.push(result);
  }
  const team = p.organizationFormat === 'team';
  const company = p.organizationFormat === 'company';
  return {
    id: p.id,
    name: p.displayName,
    headline: p.headline,
    organizationType: company ? 'studio' : team ? 'mentor_team' : 'specialist',
    description: p.shortDescription,
    city: p.city,
    workFormat: p.workFormat,
    competencies: [...new Set([...p.services, ...p.solutionTypes])],
    services: p.services,
    solutionTypes: p.solutionTypes,
    industries: p.industries,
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
    typicalBudgetRangeLabel: p.typicalBudgetRangeLabel,
    typicalTimelineLabel: p.typicalTimelineLabel,
    cases,
  };
}

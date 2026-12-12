import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import {
  getDiagnosticProjectContextForPartner,
  listDiagnosticProjectsForPartnerNetwork,
  publishPartnerMethodologyInsightToRag,
  recordPartnerDiagnosticReturnToSession,
} from '@api/modules/diagnostic';
import {
  type AlignPartnerCaseTermsInput,
  type AuthUser,
  type ConnectPartnerToCaseInput,
  type CreatePartnerCaseInput,
  type CreatePartnerInput,
  type CustomerProjectPartnerCase,
  type CustomerProjectPartnerCaseResponse,
  type CustomerUser,
  type DecidePartnerCustomerConsentInput,
  type EligiblePartnerProject,
  type ListEligiblePartnerProjectsResponse,
  type ListPartnerCasesQuery,
  type ListPartnerCasesResponse,
  type ListPartnersQuery,
  type ListPartnersResponse,
  type MatchPartnerToCaseInput,
  PARTNER_NETWORK_MVP_BOUNDARY,
  type PartnerCase,
  type PartnerCaseAuditEntry,
  type PartnerCaseDetailResponse,
  type PartnerCaseOutcome,
  type PartnerCaseOutcomeStatus,
  type PartnerCaseStage,
  type PartnerCaseSummaryForPartner,
  type PartnerDetailResponse,
  type PartnerMethodologyInsight,
  type PartnerNetworkOverviewResponse,
  type PartnerProfile,
  type PartnerRevealedCustomerContacts,
  type QualifiedAnonymizedLeadBrief,
  QualifiedAnonymizedLeadBriefSchema,
  type RecordPartnerCaseOutcomeInput,
  type SendAnonymizedLeadInput,
  type SubmitPartnerApplicationInput,
  type SubmitPartnerApplicationResponse,
  type TransitionPartnerCaseInput,
  type UpdatePartnerInput,
  type UpdatePartnerLeadBriefInput,
  type VerifyPartnerInput,
} from '@app/shared';
import { getPartnerNetworkRepository } from './partner-network.repository';

const REDACTED_MARKER = '[скрыто до согласия заказчика]';
const DEFAULT_CONFIDENTIALITY_NOTICE =
  'Обезличенный бриф: контактные данные и конфиденциальная информация заказчика передаются только после получения его явного согласия.';
const DEFAULT_COMMERCIAL_TERMS_NOTE =
  'Условия вознаграждения и формат взаимодействия согласуются индивидуально по кейсу.';

const POSITIVE_COMPLETED_OUTCOMES = new Set<PartnerCaseOutcomeStatus>([
  'diagnostic_completed_returned',
  'joint_delivery_active',
  'joint_delivery_completed',
  'referral_deal_closed',
]);

function uniqueList<T>(items: readonly T[]): T[] {
  return Array.from(new Set(items));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizeTextFromPii(
  rawText: string,
  sensitiveIdentifiers: readonly string[] = [],
): { sanitized: string; redactedCount: number } {
  let text = rawText;
  let redactedCount = 0;

  const replaceWithCount = (pattern: RegExp) => {
    text = text.replace(pattern, () => {
      redactedCount += 1;
      return REDACTED_MARKER;
    });
  };

  // 1. Known customer identifiers first (longest first to avoid partial matches)
  const sortedIdentifiers = uniqueList(
    sensitiveIdentifiers.map((item) => item.trim()).filter((item) => item.length >= 3),
  ).sort((a, b) => b.length - a.length);

  for (const identifier of sortedIdentifiers) {
    replaceWithCount(new RegExp(escapeRegExp(identifier), 'gi'));
  }

  // 2. Email addresses
  replaceWithCount(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g);

  // 3. URLs and domains
  replaceWithCount(/https?:\/\/[^\s,;)]+/gi);
  replaceWithCount(/\bwww\.[^\s,;)]+/gi);
  replaceWithCount(
    /(?<![@\w.-])\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:ru|рф|com|net|org|io|site|su|pro|biz|tech|app|dev|kz|by)\b(?:\/[^\s,;)]*)?/gi,
  );

  // 4. Phone numbers (Russian and international formats)
  replaceWithCount(/(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/g);
  replaceWithCount(/\+\d{1,3}[\s(-]*\d{2,4}[\s)-]*\d{2,4}[\s-]*\d{2,4}(?:[\s-]*\d{2,4})?/g);

  // 5. Russian INN (10 or 12 digits, with optional "ИНН" label)
  replaceWithCount(/(?:ИНН\s*[:№#-]?\s*)?(?<!\d)\d{10}(?:\d{2})?(?!\d)/gi);

  return {
    sanitized: text.trim(),
    redactedCount,
  };
}

export function sanitizeLeadBrief(
  rawBrief: Omit<
    QualifiedAnonymizedLeadBrief,
    'sanitizedFromPii' | 'redactedItemsCount' | 'confidentialityNotice'
  > & { confidentialityNotice?: string },
  sensitiveIdentifiers: readonly string[] = [],
): QualifiedAnonymizedLeadBrief {
  const fields = {
    industry: sanitizeTextFromPii(rawBrief.industry, sensitiveIdentifiers),
    businessScale: sanitizeTextFromPii(rawBrief.businessScale, sensitiveIdentifiers),
    identifiedProblem: sanitizeTextFromPii(rawBrief.identifiedProblem, sensitiveIdentifiers),
    primaryDiagnosticSummary: sanitizeTextFromPii(
      rawBrief.primaryDiagnosticSummary,
      sensitiveIdentifiers,
    ),
    customerGoals: sanitizeTextFromPii(rawBrief.customerGoals, sensitiveIdentifiers),
    budgetRange: sanitizeTextFromPii(rawBrief.budgetRange, sensitiveIdentifiers),
    timelineExpectation: sanitizeTextFromPii(rawBrief.timelineExpectation, sensitiveIdentifiers),
    requiredExpertise: sanitizeTextFromPii(rawBrief.requiredExpertise, sensitiveIdentifiers),
  };

  const redactedItemsCount =
    fields.industry.redactedCount +
    fields.businessScale.redactedCount +
    fields.identifiedProblem.redactedCount +
    fields.primaryDiagnosticSummary.redactedCount +
    fields.customerGoals.redactedCount +
    fields.budgetRange.redactedCount +
    fields.timelineExpectation.redactedCount +
    fields.requiredExpertise.redactedCount;

  return {
    industry: fields.industry.sanitized.slice(0, 200),
    businessScale: fields.businessScale.sanitized.slice(0, 300),
    identifiedProblem: fields.identifiedProblem.sanitized.slice(0, 2000),
    primaryDiagnosticSummary: fields.primaryDiagnosticSummary.sanitized.slice(0, 3000),
    customerGoals: fields.customerGoals.sanitized.slice(0, 1500),
    budgetRange: fields.budgetRange.sanitized.slice(0, 300),
    timelineExpectation: fields.timelineExpectation.sanitized.slice(0, 300),
    requiredExpertise: fields.requiredExpertise.sanitized.slice(0, 1500),
    sanitizedFromPii: true,
    redactedItemsCount,
    confidentialityNotice: rawBrief.confidentialityNotice?.trim() || DEFAULT_CONFIDENTIALITY_NOTICE,
  };
}

async function requireCuratorOrManager(authHeader: string | undefined): Promise<AuthUser> {
  const user = await getCurrentUserFromHeader(authHeader);
  if (user.role !== 'curator' && user.role !== 'manager') {
    throw new AppError(
      'FORBIDDEN',
      'Доступ к управлению партнёрской сетью открыт только куратору или менеджеру Ассоциации',
      403,
    );
  }
  return user;
}

async function requireCustomer(authHeader: string | undefined): Promise<CustomerUser> {
  const user = await getCurrentUserFromHeader(authHeader);
  if (user.role !== 'customer') {
    throw new AppError('FORBIDDEN', 'Операция доступна только заказчику проекта', 403);
  }
  return user;
}

function makeAuditEntry(input: {
  stage: PartnerCaseStage;
  action: string;
  actorRole: PartnerCaseAuditEntry['actorRole'];
  actorName: string;
  note: string;
  createdAt?: string;
}): PartnerCaseAuditEntry {
  return {
    id: randomUUID(),
    stage: input.stage,
    action: input.action,
    actorRole: input.actorRole,
    actorName: input.actorName,
    note: input.note.trim().slice(0, 1500),
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}

function toCaseSummaryForPartner(partnerCase: PartnerCase): PartnerCaseSummaryForPartner {
  const feedbackParts = [
    partnerCase.outcome?.customerFeedback,
    partnerCase.outcome?.curatorEvaluationNote,
    partnerCase.outcome?.partnerFeedback,
  ].filter((item): item is string => Boolean(item?.trim()));

  return {
    id: partnerCase.id,
    caseNumber: partnerCase.caseNumber,
    projectTitle: partnerCase.projectTitle,
    industry: partnerCase.leadBrief.industry,
    stage: partnerCase.stage,
    interactionModel: partnerCase.interactionModel,
    outcomeStatus: partnerCase.outcome?.status ?? null,
    returnedToPlatform:
      partnerCase.stage === 'returned_to_platform' ||
      partnerCase.outcome?.returnedToPlatform === true,
    feedbackSummary: feedbackParts.length > 0 ? feedbackParts.join(' · ').slice(0, 1000) : null,
    updatedAt: partnerCase.updatedAt,
  };
}

function toCustomerProjectPartnerCase(
  partnerCase: PartnerCase,
  matchedPartner: PartnerProfile | null,
): CustomerProjectPartnerCase {
  return {
    id: partnerCase.id,
    caseNumber: partnerCase.caseNumber,
    diagnosticSessionId: partnerCase.diagnosticSessionId ?? partnerCase.id,
    projectTitle: partnerCase.projectTitle,
    stage: partnerCase.stage,
    expertiseReason: partnerCase.expertiseReason,
    partnerSummary: matchedPartner
      ? {
          displayName: matchedPartner.displayName,
          organizationName: matchedPartner.organizationName,
          partnerTypes: matchedPartner.partnerTypes,
          industries: matchedPartner.industries,
          specializations: matchedPartner.specializations,
          experienceSummary: matchedPartner.experienceSummary,
        }
      : null,
    interactionModel: partnerCase.interactionModel,
    keepsCaseInEcosystem: partnerCase.keepsCaseInEcosystem,
    ecosystemExitReason: partnerCase.ecosystemExitReason,
    leadBrief: partnerCase.leadBrief,
    customerConsentStatus: partnerCase.customerConsentStatus,
    customerConsentRequestedAt: partnerCase.customerConsentRequestedAt,
    customerConsentDecidedAt: partnerCase.customerConsentDecidedAt,
    customerConsentNote: partnerCase.customerConsentNote,
    contactsDisclosedToPartner:
      partnerCase.customerConsentStatus === 'granted' &&
      partnerCase.revealedCustomerContacts !== null,
    expertDiagnosticSummaryForPlatform: partnerCase.expertDiagnosticSummaryForPlatform,
    outcomeStatus: partnerCase.outcome?.status ?? null,
    outcomeSummary: partnerCase.outcome?.summary ?? null,
    updatedAt: partnerCase.updatedAt,
  };
}

async function generateNextCaseNumber(): Promise<string> {
  const existingCases = await getPartnerNetworkRepository().listCases();
  const year = new Date().getUTCFullYear();
  const prefix = `PN-${year}-`;
  let maxSeq = 0;
  for (const item of existingCases) {
    if (item.caseNumber.startsWith(prefix)) {
      const parsed = Number.parseInt(item.caseNumber.slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

async function hydrateCaseDetail(partnerCase: PartnerCase): Promise<PartnerCaseDetailResponse> {
  const matchedPartner = partnerCase.partnerId
    ? await getPartnerNetworkRepository().findPartnerById(partnerCase.partnerId)
    : null;
  return {
    partnerCase,
    matchedPartner,
  };
}

// ---------------------------------------------------------------------------
// Public application (Section 3 — self_application, no partner account in MVP)
// ---------------------------------------------------------------------------

export async function submitPartnerApplication(
  input: SubmitPartnerApplicationInput,
): Promise<SubmitPartnerApplicationResponse> {
  const nowIso = new Date().toISOString();
  const partnerTypes = uniqueList(input.partnerTypes);
  const supportedModels = uniqueList(input.supportedModels);

  const partner: PartnerProfile = {
    id: randomUUID(),
    displayName: input.displayName.trim(),
    organizationName: input.organizationName?.trim() || null,
    partnerTypes,
    acquisitionMechanism: 'self_application',
    sourceCaseId: null,
    contacts: {
      contactPerson: input.contacts.contactPerson.trim(),
      email: input.contacts.email.trim().toLowerCase(),
      phone: input.contacts.phone?.trim() || null,
      telegram: input.contacts.telegram?.trim() || null,
      website: input.contacts.website?.trim() || null,
    },
    industries: uniqueList(input.industries.map((item) => item.trim()).filter(Boolean)),
    specializations: uniqueList(input.specializations.map((item) => item.trim()).filter(Boolean)),
    region: input.region?.trim() || null,
    experienceSummary: input.experienceSummary.trim(),
    confirmedCompetencies: [],
    portfolioHighlights: uniqueList(
      input.portfolioHighlights.map((item) => item.trim()).filter(Boolean),
    ),
    yearsOfExperience: input.yearsOfExperience ?? null,
    entryFeeFree: true,
    verificationStatus: 'applicant',
    verificationChecklist: {
      competenciesChecked: false,
      experienceChecked: false,
      termsAgreed: false,
      verifiedByCuratorName: null,
      verifiedAt: null,
      verificationNotes: null,
    },
    cooperationTerms: {
      supportedModels,
      preferredMonetizationModel: 'open_to_agree',
      commissionPolicyStatus: 'open_mvp_individual',
      commercialTermsNote: input.commercialTermsNote?.trim() || DEFAULT_COMMERCIAL_TERMS_NOTE,
      ndaSigned: false,
    },
    availability: input.availability,
    availabilityNote: null,
    curatorNotes: null,
    casesTransferredCount: 0,
    completedCasesCount: 0,
    returnedToPlatformCount: 0,
    latestFeedbackSummary: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await getPartnerNetworkRepository().savePartner(partner);
  recordDomainEvent('partner-network', 'partner_application_submitted', 'ok');

  return {
    partnerId: partner.id,
    displayName: partner.displayName,
    verificationStatus: partner.verificationStatus,
    entryFeeFree: true,
    message:
      'Заявка на партнёрство принята (вступление бесплатно). Куратор Ассоциации проверит компетенции, опыт и согласует индивидуальные условия сотрудничества.',
    createdAt: nowIso,
  };
}

// ---------------------------------------------------------------------------
// Curator / Manager operations: Overview & Partner Registry
// ---------------------------------------------------------------------------

export async function getPartnerNetworkOverview(
  authHeader: string | undefined,
): Promise<PartnerNetworkOverviewResponse> {
  await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const [partners, cases] = await Promise.all([repository.listPartners(), repository.listCases()]);

  return {
    partnersTotal: partners.length,
    activePartnersCount: partners.filter((p) => p.verificationStatus === 'active').length,
    availablePartnersCount: partners.filter(
      (p) => p.verificationStatus === 'active' && p.availability === 'available',
    ).length,
    pendingApplicationsCount: partners.filter(
      (p) => p.verificationStatus === 'applicant' || p.verificationStatus === 'under_review',
    ).length,
    casesTotal: cases.length,
    activeCasesCount: cases.filter((c) => c.stage !== 'outcome_recorded').length,
    awaitingCustomerConsentCount: cases.filter((c) => c.customerConsentStatus === 'requested')
      .length,
    returnedToPlatformCount: cases.filter(
      (c) => c.stage === 'returned_to_platform' || c.outcome?.returnedToPlatform === true,
    ).length,
    referralTransfersCount: cases.filter(
      (c) => c.stage === 'transferred_to_partner' || c.interactionModel === 'referral_transfer',
    ).length,
    publishedMethodologyInsightsCount: cases.filter(
      (c) => c.outcome?.methodologyInsight?.publishedToDiagnosticRag === true,
    ).length,
    mvpBoundary: {
      inMvp: [...PARTNER_NETWORK_MVP_BOUNDARY.inMvp],
      postMvp: [...PARTNER_NETWORK_MVP_BOUNDARY.postMvp],
    },
  };
}

export async function listPartners(
  authHeader: string | undefined,
  query: ListPartnersQuery,
): Promise<ListPartnersResponse> {
  await requireCuratorOrManager(authHeader);
  const allPartners = await getPartnerNetworkRepository().listPartners();

  const normalizedSearch = query.search?.trim().toLowerCase();
  const normalizedIndustry = query.industry?.trim().toLowerCase();

  const filtered = allPartners.filter((partner) => {
    if (query.partnerType && !partner.partnerTypes.includes(query.partnerType)) {
      return false;
    }
    if (query.verificationStatus && partner.verificationStatus !== query.verificationStatus) {
      return false;
    }
    if (query.availability && partner.availability !== query.availability) {
      return false;
    }
    if (query.acquisitionMechanism && partner.acquisitionMechanism !== query.acquisitionMechanism) {
      return false;
    }
    if (normalizedIndustry) {
      const industryMatch =
        partner.industries.some((item) => item.toLowerCase().includes(normalizedIndustry)) ||
        partner.specializations.some((item) => item.toLowerCase().includes(normalizedIndustry));
      if (!industryMatch) {
        return false;
      }
    }
    if (normalizedSearch) {
      const haystack = [
        partner.displayName,
        partner.organizationName ?? '',
        partner.region ?? '',
        partner.experienceSummary,
        ...partner.industries,
        ...partner.specializations,
        ...partner.confirmedCompetencies,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(normalizedSearch)) {
        return false;
      }
    }
    return true;
  });

  return {
    partners: filtered,
    totalCount: filtered.length,
  };
}

export async function createPartner(
  authHeader: string | undefined,
  input: CreatePartnerInput,
): Promise<PartnerProfile> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();

  if (input.sourceCaseId) {
    const linkedCase = await repository.findCaseById(input.sourceCaseId);
    if (!linkedCase) {
      throw new AppError('PARTNER_CASE_NOT_FOUND', 'Связанный партнёрский кейс не найден', 404);
    }
  }

  const nowIso = new Date().toISOString();
  const partner: PartnerProfile = {
    id: randomUUID(),
    displayName: input.displayName.trim(),
    organizationName: input.organizationName?.trim() || null,
    partnerTypes: uniqueList(input.partnerTypes),
    acquisitionMechanism: input.acquisitionMechanism,
    sourceCaseId: input.sourceCaseId ?? null,
    contacts: {
      contactPerson: input.contacts.contactPerson.trim(),
      email: input.contacts.email.trim().toLowerCase(),
      phone: input.contacts.phone?.trim() || null,
      telegram: input.contacts.telegram?.trim() || null,
      website: input.contacts.website?.trim() || null,
    },
    industries: uniqueList(input.industries.map((item) => item.trim()).filter(Boolean)),
    specializations: uniqueList(input.specializations.map((item) => item.trim()).filter(Boolean)),
    region: input.region?.trim() || null,
    experienceSummary: input.experienceSummary.trim(),
    confirmedCompetencies: uniqueList(
      input.confirmedCompetencies.map((item) => item.trim()).filter(Boolean),
    ),
    portfolioHighlights: uniqueList(
      input.portfolioHighlights.map((item) => item.trim()).filter(Boolean),
    ),
    yearsOfExperience: input.yearsOfExperience ?? null,
    entryFeeFree: true,
    verificationStatus: 'under_review',
    verificationChecklist: {
      competenciesChecked: false,
      experienceChecked: false,
      termsAgreed: false,
      verifiedByCuratorName: null,
      verifiedAt: null,
      verificationNotes: `Добавлен куратором ${curator.fullName} (${input.acquisitionMechanism})`,
    },
    cooperationTerms: input.cooperationTerms
      ? {
          supportedModels: uniqueList(input.cooperationTerms.supportedModels),
          preferredMonetizationModel: input.cooperationTerms.preferredMonetizationModel,
          commissionPolicyStatus: input.cooperationTerms.commissionPolicyStatus,
          commercialTermsNote:
            input.cooperationTerms.commercialTermsNote.trim() || DEFAULT_COMMERCIAL_TERMS_NOTE,
          ndaSigned: input.cooperationTerms.ndaSigned,
        }
      : {
          supportedModels: ['expert_involvement', 'joint_delivery'],
          preferredMonetizationModel: 'open_to_agree',
          commissionPolicyStatus: 'open_mvp_individual',
          commercialTermsNote: DEFAULT_COMMERCIAL_TERMS_NOTE,
          ndaSigned: false,
        },
    availability: input.availability,
    availabilityNote: input.availabilityNote?.trim() || null,
    curatorNotes: input.curatorNotes?.trim() || null,
    casesTransferredCount: 0,
    completedCasesCount: 0,
    returnedToPlatformCount: 0,
    latestFeedbackSummary: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const saved = await repository.savePartner(partner);
  recordDomainEvent('partner-network', 'partner_created', input.acquisitionMechanism);
  return saved;
}

export async function getPartnerDetail(
  authHeader: string | undefined,
  partnerId: string,
): Promise<PartnerDetailResponse> {
  await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const partner = await repository.findPartnerById(partnerId);
  if (!partner) {
    throw new AppError('PARTNER_NOT_FOUND', 'Партнёр не найден в реестре', 404);
  }
  const cases = await repository.listCasesByPartnerId(partnerId);
  return {
    partner,
    caseHistory: cases.map(toCaseSummaryForPartner),
  };
}

export async function updatePartner(
  authHeader: string | undefined,
  partnerId: string,
  input: UpdatePartnerInput,
): Promise<PartnerProfile> {
  await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findPartnerById(partnerId);
  if (!existing) {
    throw new AppError('PARTNER_NOT_FOUND', 'Партнёр не найден в реестре', 404);
  }

  const updated: PartnerProfile = {
    ...existing,
    displayName: input.displayName?.trim() ?? existing.displayName,
    organizationName:
      input.organizationName !== undefined
        ? input.organizationName?.trim() || null
        : existing.organizationName,
    partnerTypes: input.partnerTypes ? uniqueList(input.partnerTypes) : existing.partnerTypes,
    contacts: input.contacts
      ? {
          contactPerson: input.contacts.contactPerson.trim(),
          email: input.contacts.email.trim().toLowerCase(),
          phone: input.contacts.phone?.trim() || null,
          telegram: input.contacts.telegram?.trim() || null,
          website: input.contacts.website?.trim() || null,
        }
      : existing.contacts,
    industries: input.industries
      ? uniqueList(input.industries.map((item) => item.trim()).filter(Boolean))
      : existing.industries,
    specializations: input.specializations
      ? uniqueList(input.specializations.map((item) => item.trim()).filter(Boolean))
      : existing.specializations,
    region: input.region !== undefined ? input.region?.trim() || null : existing.region,
    experienceSummary: input.experienceSummary?.trim() ?? existing.experienceSummary,
    confirmedCompetencies: input.confirmedCompetencies
      ? uniqueList(input.confirmedCompetencies.map((item) => item.trim()).filter(Boolean))
      : existing.confirmedCompetencies,
    portfolioHighlights: input.portfolioHighlights
      ? uniqueList(input.portfolioHighlights.map((item) => item.trim()).filter(Boolean))
      : existing.portfolioHighlights,
    yearsOfExperience:
      input.yearsOfExperience !== undefined ? input.yearsOfExperience : existing.yearsOfExperience,
    cooperationTerms: input.cooperationTerms
      ? {
          supportedModels: uniqueList(input.cooperationTerms.supportedModels),
          preferredMonetizationModel: input.cooperationTerms.preferredMonetizationModel,
          commissionPolicyStatus: input.cooperationTerms.commissionPolicyStatus,
          commercialTermsNote:
            input.cooperationTerms.commercialTermsNote.trim() || DEFAULT_COMMERCIAL_TERMS_NOTE,
          ndaSigned: input.cooperationTerms.ndaSigned,
        }
      : existing.cooperationTerms,
    availability: input.availability ?? existing.availability,
    availabilityNote:
      input.availabilityNote !== undefined
        ? input.availabilityNote?.trim() || null
        : existing.availabilityNote,
    curatorNotes:
      input.curatorNotes !== undefined ? input.curatorNotes?.trim() || null : existing.curatorNotes,
    entryFeeFree: true,
    updatedAt: new Date().toISOString(),
  };

  const saved = await repository.savePartner(updated);
  recordDomainEvent('partner-network', 'partner_updated', 'ok');
  return saved;
}

export async function verifyPartner(
  authHeader: string | undefined,
  partnerId: string,
  input: VerifyPartnerInput,
): Promise<PartnerProfile> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findPartnerById(partnerId);
  if (!existing) {
    throw new AppError('PARTNER_NOT_FOUND', 'Партнёр не найден в реестре', 404);
  }

  const allChecklistPassed =
    input.competenciesChecked && input.experienceChecked && input.termsAgreed;

  if (input.targetStatus === 'active' && !allChecklistPassed) {
    recordDomainEvent('partner-network', 'partner_verified', 'verification_incomplete');
    throw new AppError(
      'PARTNER_VERIFICATION_INCOMPLETE',
      'Перевод партнёра в статус «Активен» запрещён: необходимо подтвердить проверку компетенций, проверку опыта и согласование условий сотрудничества.',
      409,
    );
  }

  const nowIso = new Date().toISOString();
  const updated: PartnerProfile = {
    ...existing,
    entryFeeFree: true,
    verificationStatus: input.targetStatus,
    verificationChecklist: {
      competenciesChecked: input.competenciesChecked,
      experienceChecked: input.experienceChecked,
      termsAgreed: input.termsAgreed,
      verifiedByCuratorName: curator.fullName,
      verifiedAt: allChecklistPassed ? nowIso : existing.verificationChecklist.verifiedAt,
      verificationNotes:
        input.verificationNotes !== undefined
          ? input.verificationNotes?.trim() || null
          : existing.verificationChecklist.verificationNotes,
    },
    confirmedCompetencies: input.confirmedCompetencies
      ? uniqueList(input.confirmedCompetencies.map((item) => item.trim()).filter(Boolean))
      : existing.confirmedCompetencies,
    cooperationTerms: {
      ...existing.cooperationTerms,
      ndaSigned: input.ndaSigned ?? existing.cooperationTerms.ndaSigned,
      commercialTermsNote:
        input.commercialTermsNote !== undefined
          ? input.commercialTermsNote.trim() || DEFAULT_COMMERCIAL_TERMS_NOTE
          : existing.cooperationTerms.commercialTermsNote,
    },
    updatedAt: nowIso,
  };

  const saved = await repository.savePartner(updated);
  recordDomainEvent('partner-network', 'partner_verified', input.targetStatus);
  return saved;
}

// ---------------------------------------------------------------------------
// Curator / Manager operations: Eligible Diagnostic Projects & Cases
// ---------------------------------------------------------------------------

export async function listEligibleProjects(
  authHeader: string | undefined,
): Promise<ListEligiblePartnerProjectsResponse> {
  await requireCuratorOrManager(authHeader);
  const [diagnosticProjects, cases] = await Promise.all([
    listDiagnosticProjectsForPartnerNetwork(),
    getPartnerNetworkRepository().listCases(),
  ]);

  const caseBySessionId = new Map<string, PartnerCase>();
  for (const partnerCase of cases) {
    if (partnerCase.diagnosticSessionId && !caseBySessionId.has(partnerCase.diagnosticSessionId)) {
      caseBySessionId.set(partnerCase.diagnosticSessionId, partnerCase);
    }
  }

  const projects: EligiblePartnerProject[] = diagnosticProjects.map((project) => {
    const existingCase = caseBySessionId.get(project.sessionId) ?? null;
    return {
      sessionId: project.sessionId,
      businessRequestId: project.businessRequestId,
      customerUserId: project.customerUserId,
      projectTitle: project.projectTitle,
      industry: project.industry,
      sessionStatus: project.sessionStatus,
      ragCoverage: project.ragCoverage,
      estimatedComplexity: project.estimatedComplexity,
      suggestedTrigger: project.suggestedTrigger,
      existingPartnerCaseId: existingCase?.id ?? null,
      existingPartnerCaseStage: existingCase?.stage ?? null,
      updatedAt: project.updatedAt,
    };
  });

  return { projects };
}

export async function listPartnerCases(
  authHeader: string | undefined,
  query: ListPartnerCasesQuery,
): Promise<ListPartnerCasesResponse> {
  await requireCuratorOrManager(authHeader);
  const allCases = await getPartnerNetworkRepository().listCases();

  const filtered = allCases.filter((item) => {
    if (query.stage && item.stage !== query.stage) return false;
    if (query.interactionModel && item.interactionModel !== query.interactionModel) return false;
    if (query.partnerId && item.partnerId !== query.partnerId) return false;
    if (query.consentStatus && item.customerConsentStatus !== query.consentStatus) return false;
    return true;
  });

  return {
    cases: filtered,
    totalCount: filtered.length,
  };
}

export async function createPartnerCase(
  authHeader: string | undefined,
  input: CreatePartnerCaseInput,
): Promise<PartnerCaseDetailResponse> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const nowIso = new Date().toISOString();
  const overrides = input.leadBriefOverrides ?? {};

  let diagnosticSessionId: string | null = null;
  let businessRequestId: string | null = null;
  let customerUserId: string | null = null;
  let projectTitle: string;
  let expertiseTrigger = input.expertiseTrigger;
  let sensitiveIdentifiers: string[] = [];

  let draftBrief = {
    industry: overrides.industry?.trim() || 'Отрасль уточняется',
    businessScale:
      overrides.businessScale?.trim() || 'Масштаб бизнеса уточняется на этапе квалификации',
    identifiedProblem:
      overrides.identifiedProblem?.trim() || input.expertiseReason.trim().slice(0, 2000),
    primaryDiagnosticSummary:
      overrides.primaryDiagnosticSummary?.trim() ||
      `Первичная оценка куратора: ${input.expertiseReason.trim()}`.slice(0, 3000),
    customerGoals:
      overrides.customerGoals?.trim() ||
      'Провести отраслевую диагностику и определить оптимальное решение',
    budgetRange: overrides.budgetRange?.trim() || 'Бюджет уточняется на этапе согласования условий',
    timelineExpectation:
      overrides.timelineExpectation?.trim() || 'Сроки уточняются (ориентир 1–3 месяца)',
    requiredExpertise:
      overrides.requiredExpertise?.trim() ||
      'Узкопрофильная отраслевая экспертиза для диагностики и проработки решения',
  };

  if (input.diagnosticSessionId) {
    const context = await getDiagnosticProjectContextForPartner(input.diagnosticSessionId);
    if (!context) {
      throw new AppError('DIAGNOSTIC_SESSION_NOT_FOUND', 'Сессия диагностики не найдена', 404);
    }
    diagnosticSessionId = context.sessionId;
    businessRequestId = context.businessRequestId;
    customerUserId = context.customerUserId;
    projectTitle = input.projectTitle?.trim() || context.projectTitle;
    expertiseTrigger = input.expertiseTrigger ?? context.suggestedTrigger;
    sensitiveIdentifiers = context.sensitiveIdentifiers;

    draftBrief = {
      industry: overrides.industry?.trim() || context.draftBrief.industry,
      businessScale: overrides.businessScale?.trim() || context.draftBrief.businessScale,
      identifiedProblem:
        overrides.identifiedProblem?.trim() || context.draftBrief.identifiedProblem,
      primaryDiagnosticSummary:
        overrides.primaryDiagnosticSummary?.trim() || context.draftBrief.primaryDiagnosticSummary,
      customerGoals: overrides.customerGoals?.trim() || context.draftBrief.customerGoals,
      budgetRange: overrides.budgetRange?.trim() || context.draftBrief.budgetRange,
      timelineExpectation:
        overrides.timelineExpectation?.trim() || context.draftBrief.timelineExpectation,
      requiredExpertise:
        overrides.requiredExpertise?.trim() || context.draftBrief.requiredExpertise,
    };
  } else {
    projectTitle = input.projectTitle?.trim() || 'Отраслевой бизнес-кейс';
  }

  const sanitizedBrief = sanitizeLeadBrief(draftBrief, sensitiveIdentifiers);
  const briefValidation = QualifiedAnonymizedLeadBriefSchema.safeParse(sanitizedBrief);
  if (!briefValidation.success) {
    throw new AppError(
      'INCOMPLETE_LEAD_BRIEF',
      briefValidation.error.issues[0]?.message ?? 'Недостаточно данных для формирования брифа',
      400,
    );
  }

  const caseNumber = await generateNextCaseNumber();
  const partnerCase: PartnerCase = {
    id: randomUUID(),
    caseNumber,
    diagnosticSessionId,
    businessRequestId,
    customerUserId,
    projectTitle: projectTitle.slice(0, 240),
    expertiseTrigger,
    expertiseReason: input.expertiseReason.trim(),
    stage: 'expertise_needed',
    partnerId: null,
    partnerDisplayName: null,
    partnerTypes: [],
    searchMode: null,
    newPartnerSearchBrief: null,
    leadBrief: briefValidation.data,
    interactionModel: null,
    keepsCaseInEcosystem: true,
    ecosystemExitReason: null,
    monetization: {
      model: 'open_to_agree',
      commissionPolicyStatus: 'open_mvp_individual',
      agreedTermsNote: null,
      estimatedDealValueRub: null,
      expectedRevenueNote: null,
    },
    customerConsentStatus: 'not_requested',
    customerConsentRequestedAt: null,
    customerConsentDecidedAt: null,
    customerConsentNote: null,
    revealedCustomerContacts: null,
    leadSentAt: null,
    partnerConnectedAt: null,
    returnedToPlatformAt: null,
    expertDiagnosticSummaryForPlatform: null,
    outcome: null,
    auditLog: [
      makeAuditEntry({
        stage: 'expertise_needed',
        action: 'case_created',
        actorRole: curator.role === 'manager' ? 'manager' : 'curator',
        actorName: curator.fullName,
        note: `Зафиксирована потребность в отраслевой экспертизе (${expertiseTrigger}). Обезличенный бриф собран (скрыто PII-фрагментов: ${briefValidation.data.redactedItemsCount}).`,
        createdAt: nowIso,
      }),
    ],
    assignedCuratorUserId: curator.id,
    assignedCuratorName: curator.fullName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const saved = await repository.saveCase(partnerCase);
  recordDomainEvent('partner-network', 'partner_case_created', expertiseTrigger);
  return {
    partnerCase: saved,
    matchedPartner: null,
  };
}

export async function getPartnerCaseDetail(
  authHeader: string | undefined,
  caseId: string,
): Promise<PartnerCaseDetailResponse> {
  await requireCuratorOrManager(authHeader);
  const partnerCase = await getPartnerNetworkRepository().findCaseById(caseId);
  if (!partnerCase) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }
  return hydrateCaseDetail(partnerCase);
}

export async function updatePartnerCaseBrief(
  authHeader: string | undefined,
  caseId: string,
  input: UpdatePartnerLeadBriefInput,
): Promise<PartnerCaseDetailResponse> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findCaseById(caseId);
  if (!existing) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }

  const context = existing.diagnosticSessionId
    ? await getDiagnosticProjectContextForPartner(existing.diagnosticSessionId)
    : null;

  const merged = {
    industry: input.industry?.trim() ?? existing.leadBrief.industry,
    businessScale: input.businessScale?.trim() ?? existing.leadBrief.businessScale,
    identifiedProblem: input.identifiedProblem?.trim() ?? existing.leadBrief.identifiedProblem,
    primaryDiagnosticSummary:
      input.primaryDiagnosticSummary?.trim() ?? existing.leadBrief.primaryDiagnosticSummary,
    customerGoals: input.customerGoals?.trim() ?? existing.leadBrief.customerGoals,
    budgetRange: input.budgetRange?.trim() ?? existing.leadBrief.budgetRange,
    timelineExpectation:
      input.timelineExpectation?.trim() ?? existing.leadBrief.timelineExpectation,
    requiredExpertise: input.requiredExpertise?.trim() ?? existing.leadBrief.requiredExpertise,
    confidentialityNotice: existing.leadBrief.confidentialityNotice,
  };

  const sanitized = sanitizeLeadBrief(merged, context?.sensitiveIdentifiers ?? []);
  const validated = QualifiedAnonymizedLeadBriefSchema.safeParse(sanitized);
  if (!validated.success) {
    throw new AppError(
      'INCOMPLETE_LEAD_BRIEF',
      validated.error.issues[0]?.message ?? 'Некорректные поля обезличенного брифа',
      400,
    );
  }

  const nowIso = new Date().toISOString();
  const updated: PartnerCase = {
    ...existing,
    leadBrief: validated.data,
    auditLog: [
      ...existing.auditLog,
      makeAuditEntry({
        stage: existing.stage,
        action: 'brief_updated',
        actorRole: curator.role === 'manager' ? 'manager' : 'curator',
        actorName: curator.fullName,
        note: `Обновлён обезличенный квалифицированный бриф (автоматически скрыто PII-фрагментов: ${validated.data.redactedItemsCount}).`,
        createdAt: nowIso,
      }),
    ],
    updatedAt: nowIso,
  };

  const saved = await repository.saveCase(updated);
  recordDomainEvent('partner-network', 'partner_case_brief_updated', 'ok');
  return hydrateCaseDetail(saved);
}

export async function matchPartnerToCase(
  authHeader: string | undefined,
  caseId: string,
  input: MatchPartnerToCaseInput,
): Promise<PartnerCaseDetailResponse> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findCaseById(caseId);
  if (!existing) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }

  const nowIso = new Date().toISOString();

  if (input.mode === 'existing_partner') {
    if (!input.partnerId) {
      throw new AppError(
        'PARTNER_ID_REQUIRED',
        'Укажите идентификатор действующего партнёра из реестра',
        400,
      );
    }
    const partner = await repository.findPartnerById(input.partnerId);
    if (!partner) {
      throw new AppError('PARTNER_NOT_FOUND', 'Партнёр не найден в реестре', 404);
    }
    if (partner.verificationStatus !== 'active') {
      recordDomainEvent('partner-network', 'partner_case_matched', 'partner_not_active');
      throw new AppError(
        'PARTNER_NOT_ACTIVE',
        'К кейсу можно подобрать только проверенного активного партнёра (статус «Активен»).',
        409,
      );
    }

    const updated: PartnerCase = {
      ...existing,
      stage: 'matching_existing_partner',
      searchMode: 'existing_partner',
      partnerId: partner.id,
      partnerDisplayName: partner.displayName,
      partnerTypes: partner.partnerTypes,
      auditLog: [
        ...existing.auditLog,
        makeAuditEntry({
          stage: 'matching_existing_partner',
          action: 'partner_matched',
          actorRole: curator.role === 'manager' ? 'manager' : 'curator',
          actorName: curator.fullName,
          note:
            input.curatorNote?.trim() ||
            `Подобран действующий партнёр из реестра: ${partner.displayName}.`,
          createdAt: nowIso,
        }),
      ],
      updatedAt: nowIso,
    };

    const saved = await repository.saveCase(updated);
    recordDomainEvent('partner-network', 'partner_case_matched', 'existing_partner');
    return { partnerCase: saved, matchedPartner: partner };
  }

  const updated: PartnerCase = {
    ...existing,
    stage: 'searching_new_partner',
    searchMode: 'new_partner_search',
    newPartnerSearchBrief: input.searchBrief?.trim() || existing.newPartnerSearchBrief,
    partnerId: null,
    partnerDisplayName: null,
    partnerTypes: [],
    auditLog: [
      ...existing.auditLog,
      makeAuditEntry({
        stage: 'searching_new_partner',
        action: 'new_partner_search_started',
        actorRole: curator.role === 'manager' ? 'manager' : 'curator',
        actorName: curator.fullName,
        note:
          input.curatorNote?.trim() ||
          `Запущен поиск нового профильного партнёра под кейс${input.searchBrief?.trim() ? `: ${input.searchBrief.trim()}` : ''}.`,
        createdAt: nowIso,
      }),
    ],
    updatedAt: nowIso,
  };

  const saved = await repository.saveCase(updated);
  recordDomainEvent('partner-network', 'partner_case_matched', 'new_partner_search');
  return { partnerCase: saved, matchedPartner: null };
}

export async function sendAnonymizedLead(
  authHeader: string | undefined,
  caseId: string,
  input: SendAnonymizedLeadInput,
): Promise<PartnerCaseDetailResponse> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findCaseById(caseId);
  if (!existing) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }

  const targetPartnerId = input.partnerId ?? existing.partnerId;
  if (!targetPartnerId) {
    throw new AppError(
      'PARTNER_NOT_SELECTED',
      'Сначала подберите активного партнёра для передачи обезличенного кейса',
      409,
    );
  }

  const partner = await repository.findPartnerById(targetPartnerId);
  if (!partner) {
    throw new AppError('PARTNER_NOT_FOUND', 'Партнёр не найден в реестре', 404);
  }
  if (partner.verificationStatus !== 'active') {
    recordDomainEvent('partner-network', 'anonymized_lead_sent', 'partner_not_active');
    throw new AppError(
      'PARTNER_NOT_ACTIVE',
      'Обезличенный кейс можно передать только активному проверенному партнёру.',
      409,
    );
  }

  const context = existing.diagnosticSessionId
    ? await getDiagnosticProjectContextForPartner(existing.diagnosticSessionId)
    : null;
  const sanitizedBrief = sanitizeLeadBrief(existing.leadBrief, context?.sensitiveIdentifiers ?? []);
  const validatedBrief = QualifiedAnonymizedLeadBriefSchema.safeParse(sanitizedBrief);
  if (!validatedBrief.success) {
    throw new AppError(
      'INCOMPLETE_LEAD_BRIEF',
      'Для передачи обезличенного лида должны быть заполнены все 8 полей квалифицированного брифа.',
      400,
    );
  }

  const nowIso = new Date().toISOString();
  const shouldIncrementCounter = existing.leadSentAt === null || existing.partnerId !== partner.id;

  const updatedCase: PartnerCase = {
    ...existing,
    stage: 'anonymized_lead_sent',
    searchMode: 'existing_partner',
    partnerId: partner.id,
    partnerDisplayName: partner.displayName,
    partnerTypes: partner.partnerTypes,
    leadBrief: validatedBrief.data,
    // Strictly never reveal customer contacts during anonymized lead transfer
    revealedCustomerContacts:
      existing.customerConsentStatus === 'granted' ? existing.revealedCustomerContacts : null,
    leadSentAt: nowIso,
    auditLog: [
      ...existing.auditLog,
      makeAuditEntry({
        stage: 'anonymized_lead_sent',
        action: 'anonymized_lead_sent',
        actorRole: curator.role === 'manager' ? 'manager' : 'curator',
        actorName: curator.fullName,
        note:
          input.deliveryChannelNote?.trim() ||
          `Партнёру «${partner.displayName}» передан обезличенный квалифицированный бриф (8 полей) без раскрытия контактов заказчика.`,
        createdAt: nowIso,
      }),
    ],
    updatedAt: nowIso,
  };

  const savedCase = await repository.saveCase(updatedCase);

  let updatedPartner = partner;
  if (shouldIncrementCounter) {
    updatedPartner = await repository.savePartner({
      ...partner,
      casesTransferredCount: partner.casesTransferredCount + 1,
      updatedAt: nowIso,
    });
  }

  recordDomainEvent('partner-network', 'anonymized_lead_sent', 'ok');
  return {
    partnerCase: savedCase,
    matchedPartner: updatedPartner,
  };
}

export async function alignPartnerCaseTerms(
  authHeader: string | undefined,
  caseId: string,
  input: AlignPartnerCaseTermsInput,
): Promise<PartnerCaseDetailResponse> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findCaseById(caseId);
  if (!existing) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }
  if (!existing.partnerId) {
    throw new AppError(
      'PARTNER_NOT_SELECTED',
      'Для согласования условий необходимо сначала подобрать партнёра',
      409,
    );
  }

  const isReferral = input.interactionModel === 'referral_transfer';
  const trimmedExitReason = input.ecosystemExitReason?.trim() || null;

  if (isReferral && !trimmedExitReason) {
    recordDomainEvent('partner-network', 'partner_case_terms_aligned', 'missing_exit_reason');
    throw new AppError(
      'ECOSYSTEM_EXIT_REASON_REQUIRED',
      'Для модели «Реферальная передача» обязательно укажите обоснование выхода кейса из экосистемы платформы.',
      400,
    );
  }

  const nowIso = new Date().toISOString();
  const keepsCaseInEcosystem = !isReferral;

  let nextConsentStatus = existing.customerConsentStatus;
  let nextConsentRequestedAt = existing.customerConsentRequestedAt;
  if (input.requestCustomerConsent && existing.customerConsentStatus !== 'granted') {
    nextConsentStatus = 'requested';
    nextConsentRequestedAt = nowIso;
  }

  const updated: PartnerCase = {
    ...existing,
    stage: 'terms_alignment',
    interactionModel: input.interactionModel,
    keepsCaseInEcosystem,
    ecosystemExitReason: isReferral ? trimmedExitReason : trimmedExitReason,
    monetization: {
      model: input.monetizationModel,
      commissionPolicyStatus: input.commissionPolicyStatus,
      agreedTermsNote: input.agreedTermsNote?.trim() || null,
      estimatedDealValueRub: input.estimatedDealValueRub ?? null,
      expectedRevenueNote: input.expectedRevenueNote?.trim() || null,
    },
    customerConsentStatus: nextConsentStatus,
    customerConsentRequestedAt: nextConsentRequestedAt,
    auditLog: [
      ...existing.auditLog,
      makeAuditEntry({
        stage: 'terms_alignment',
        action: 'terms_aligned',
        actorRole: curator.role === 'manager' ? 'manager' : 'curator',
        actorName: curator.fullName,
        note:
          input.curatorNote?.trim() ||
          `Согласованы условия взаимодействия: модель «${input.interactionModel}», сохранение в экосистеме: ${keepsCaseInEcosystem ? 'да' : 'нет (реферальная передача)'}, монетизация: «${input.monetizationModel}» (${input.commissionPolicyStatus}).${input.requestCustomerConsent ? ' Запрошено согласие заказчика на раскрытие контактов.' : ''}`,
        createdAt: nowIso,
      }),
    ],
    updatedAt: nowIso,
  };

  const saved = await repository.saveCase(updated);
  recordDomainEvent('partner-network', 'partner_case_terms_aligned', input.interactionModel);
  return hydrateCaseDetail(saved);
}

export async function connectPartnerToCase(
  authHeader: string | undefined,
  caseId: string,
  input: ConnectPartnerToCaseInput,
): Promise<PartnerCaseDetailResponse> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findCaseById(caseId);
  if (!existing) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }
  if (!existing.partnerId) {
    throw new AppError(
      'PARTNER_NOT_SELECTED',
      'Невозможно подключить партнёра: партнёр не выбран',
      409,
    );
  }

  const partner = await repository.findPartnerById(existing.partnerId);
  if (!partner) {
    throw new AppError('PARTNER_NOT_FOUND', 'Партнёр не найден в реестре', 404);
  }
  if (partner.verificationStatus !== 'active') {
    throw new AppError(
      'PARTNER_NOT_ACTIVE',
      'Невозможно подключить партнёра: партнёр не находится в статусе «Активен»',
      409,
    );
  }

  // Hard consent gate invariant (Section 5)
  if (existing.customerConsentStatus !== 'granted') {
    recordDomainEvent('partner-network', 'partner_connected', 'consent_required');
    throw new AppError(
      'CUSTOMER_CONSENT_REQUIRED',
      'Подключение партнёра и раскрытие контактов заказчика невозможны без явного согласия заказчика.',
      409,
    );
  }

  const nowIso = new Date().toISOString();
  let revealedContacts = existing.revealedCustomerContacts;
  if (!revealedContacts && existing.diagnosticSessionId) {
    const context = await getDiagnosticProjectContextForPartner(existing.diagnosticSessionId);
    if (context) {
      revealedContacts = {
        ...context.customerContacts,
        sharedConfidentialNote: null,
        revealedAt: nowIso,
      };
    }
  }

  const nextStage: PartnerCaseStage = input.startDiagnosticsImmediately
    ? 'expert_diagnostics_in_progress'
    : 'partner_connected';

  const updated: PartnerCase = {
    ...existing,
    stage: nextStage,
    revealedCustomerContacts: revealedContacts,
    partnerConnectedAt: existing.partnerConnectedAt ?? nowIso,
    auditLog: [
      ...existing.auditLog,
      makeAuditEntry({
        stage: nextStage,
        action: 'partner_connected',
        actorRole: curator.role === 'manager' ? 'manager' : 'curator',
        actorName: curator.fullName,
        note:
          input.curatorNote?.trim() ||
          `Партнёр «${partner.displayName}» подключён к кейсу после получения согласия заказчика.${input.startDiagnosticsImmediately ? ' Запущена экспертная диагностика.' : ''}`,
        createdAt: nowIso,
      }),
    ],
    updatedAt: nowIso,
  };

  const saved = await repository.saveCase(updated);
  recordDomainEvent('partner-network', 'partner_connected', 'ok');
  return { partnerCase: saved, matchedPartner: partner };
}

export async function transitionPartnerCase(
  authHeader: string | undefined,
  caseId: string,
  input: TransitionPartnerCaseInput,
): Promise<PartnerCaseDetailResponse> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findCaseById(caseId);
  if (!existing) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }

  if (existing.customerConsentStatus !== 'granted' || !existing.partnerConnectedAt) {
    throw new AppError(
      'PARTNER_NOT_CONNECTED',
      'Переход стадии невозможен до получения согласия заказчика и подключения партнёра к кейсу.',
      409,
    );
  }

  const nowIso = new Date().toISOString();
  let returnedToPlatformAt = existing.returnedToPlatformAt;
  let expertDiagnosticSummaryForPlatform = existing.expertDiagnosticSummaryForPlatform;
  let keepsCaseInEcosystem = existing.keepsCaseInEcosystem;
  let shouldIncrementReturnedCount = false;

  if (input.targetStage === 'transferred_to_partner') {
    if (
      existing.interactionModel !== 'referral_transfer' ||
      !existing.ecosystemExitReason?.trim()
    ) {
      recordDomainEvent('partner-network', 'partner_case_transitioned', 'referral_not_aligned');
      throw new AppError(
        'REFERRAL_TRANSFER_NOT_ALIGNED',
        'Полная передача проекта партнёру разрешена только при согласованной модели «Реферальная передача» и указанном обосновании выхода из экосистемы.',
        409,
      );
    }
    keepsCaseInEcosystem = false;
  }

  if (input.targetStage === 'returned_to_platform') {
    const summary =
      input.expertDiagnosticSummaryForPlatform?.trim() ||
      existing.expertDiagnosticSummaryForPlatform ||
      'Отраслевая диагностика завершена партнёром; материалы и рекомендации возвращены на платформу.';
    expertDiagnosticSummaryForPlatform = summary;
    if (!existing.returnedToPlatformAt) {
      returnedToPlatformAt = nowIso;
      shouldIncrementReturnedCount = existing.outcome?.returnedToPlatform !== true;
    }

    if (existing.diagnosticSessionId) {
      await recordPartnerDiagnosticReturnToSession(existing.diagnosticSessionId, {
        caseNumber: existing.caseNumber,
        partnerDisplayName: existing.partnerDisplayName ?? 'Партнёр Ассоциации',
        summary,
      });
    }
  }

  const updated: PartnerCase = {
    ...existing,
    stage: input.targetStage,
    keepsCaseInEcosystem,
    returnedToPlatformAt,
    expertDiagnosticSummaryForPlatform,
    auditLog: [
      ...existing.auditLog,
      makeAuditEntry({
        stage: input.targetStage,
        action: 'stage_transitioned',
        actorRole: curator.role === 'manager' ? 'manager' : 'curator',
        actorName: curator.fullName,
        note:
          input.curatorNote?.trim() ||
          (input.targetStage === 'returned_to_platform'
            ? `Экспертная диагностика завершена, кейс возвращён на платформу. Итоги: ${expertDiagnosticSummaryForPlatform}`
            : input.targetStage === 'transferred_to_partner'
              ? 'Проект полностью передан партнёру по реферальной модели.'
              : 'Запущена углублённая отраслевая диагностика / совместная работа с партнёром.'),
        createdAt: nowIso,
      }),
    ],
    updatedAt: nowIso,
  };

  const saved = await repository.saveCase(updated);

  if (shouldIncrementReturnedCount && existing.partnerId) {
    const partner = await repository.findPartnerById(existing.partnerId);
    if (partner) {
      await repository.savePartner({
        ...partner,
        returnedToPlatformCount: partner.returnedToPlatformCount + 1,
        updatedAt: nowIso,
      });
    }
  }

  recordDomainEvent('partner-network', 'partner_case_transitioned', input.targetStage);
  return hydrateCaseDetail(saved);
}

export async function recordPartnerCaseOutcome(
  authHeader: string | undefined,
  caseId: string,
  input: RecordPartnerCaseOutcomeInput,
): Promise<PartnerCaseDetailResponse> {
  const curator = await requireCuratorOrManager(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findCaseById(caseId);
  if (!existing) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }

  const nowIso = new Date().toISOString();
  const context = existing.diagnosticSessionId
    ? await getDiagnosticProjectContextForPartner(existing.diagnosticSessionId)
    : null;
  const sensitiveIdentifiers = context?.sensitiveIdentifiers ?? [];

  let methodologyInsight: PartnerMethodologyInsight | null = null;
  if (input.methodologyInsight) {
    const cleanIndustry = sanitizeTextFromPii(
      input.methodologyInsight.industry,
      sensitiveIdentifiers,
    ).sanitized;
    const cleanProblemPattern = sanitizeTextFromPii(
      input.methodologyInsight.problemPattern,
      sensitiveIdentifiers,
    ).sanitized;
    const cleanRecommendedApproach = sanitizeTextFromPii(
      input.methodologyInsight.recommendedApproach,
      sensitiveIdentifiers,
    ).sanitized;
    const cleanDiagnosticTakeaways = sanitizeTextFromPii(
      input.methodologyInsight.diagnosticTakeaways,
      sensitiveIdentifiers,
    ).sanitized;

    let ragCaseId: string | null = null;
    if (input.methodologyInsight.publishToDiagnosticRag) {
      ragCaseId = await publishPartnerMethodologyInsightToRag({
        industry: cleanIndustry,
        problemPattern: cleanProblemPattern,
        recommendedApproach: cleanRecommendedApproach,
        diagnosticTakeaways: cleanDiagnosticTakeaways,
      });
      recordDomainEvent('partner-network', 'methodology_insight_published_rag', 'ok');
    }

    methodologyInsight = {
      industry: cleanIndustry,
      problemPattern: cleanProblemPattern,
      recommendedApproach: cleanRecommendedApproach,
      diagnosticTakeaways: cleanDiagnosticTakeaways,
      confidentialityVerified: true,
      publishedToDiagnosticRag: input.methodologyInsight.publishToDiagnosticRag,
      ragCaseId,
    };
  }

  const outcome: PartnerCaseOutcome = {
    status: input.status,
    summary: input.summary.trim(),
    returnedToPlatform: input.returnedToPlatform,
    customerFeedback: input.customerFeedback?.trim() || null,
    partnerFeedback: input.partnerFeedback?.trim() || null,
    curatorEvaluationNote: input.curatorEvaluationNote?.trim() || null,
    methodologyInsight,
    recordedByCuratorName: curator.fullName,
    recordedAt: nowIso,
  };

  let returnedToPlatformAt = existing.returnedToPlatformAt;
  let shouldIncrementReturnedCount = false;
  if (input.returnedToPlatform && !existing.returnedToPlatformAt) {
    returnedToPlatformAt = nowIso;
    shouldIncrementReturnedCount = existing.outcome?.returnedToPlatform !== true;
    if (existing.diagnosticSessionId) {
      await recordPartnerDiagnosticReturnToSession(existing.diagnosticSessionId, {
        caseNumber: existing.caseNumber,
        partnerDisplayName: existing.partnerDisplayName ?? 'Партнёр Ассоциации',
        summary: input.summary.trim(),
      });
    }
  }

  const shouldIncrementCompletedCount =
    existing.outcome === null && POSITIVE_COMPLETED_OUTCOMES.has(input.status);

  const updatedCase: PartnerCase = {
    ...existing,
    stage: 'outcome_recorded',
    returnedToPlatformAt,
    monetization: {
      ...existing.monetization,
      commissionPolicyStatus:
        input.monetizationStatus ?? existing.monetization.commissionPolicyStatus,
    },
    outcome,
    auditLog: [
      ...existing.auditLog,
      makeAuditEntry({
        stage: 'outcome_recorded',
        action: 'outcome_recorded',
        actorRole: curator.role === 'manager' ? 'manager' : 'curator',
        actorName: curator.fullName,
        note: `Зафиксирован результат сотрудничества (${input.status}): ${input.summary.trim()}${methodologyInsight?.ragCaseId ? ` · Отраслевой инсайт опубликован в RAG (${methodologyInsight.ragCaseId}).` : ''}`,
        createdAt: nowIso,
      }),
    ],
    updatedAt: nowIso,
  };

  const savedCase = await repository.saveCase(updatedCase);

  let updatedPartner: PartnerProfile | null = null;
  if (existing.partnerId) {
    const partner = await repository.findPartnerById(existing.partnerId);
    if (partner) {
      const feedbackSummary =
        [
          input.customerFeedback?.trim(),
          input.curatorEvaluationNote?.trim(),
          input.partnerFeedback?.trim(),
        ]
          .filter((item): item is string => Boolean(item))
          .join(' · ')
          .slice(0, 1000) || input.summary.trim().slice(0, 1000);

      updatedPartner = await repository.savePartner({
        ...partner,
        completedCasesCount: partner.completedCasesCount + (shouldIncrementCompletedCount ? 1 : 0),
        returnedToPlatformCount:
          partner.returnedToPlatformCount + (shouldIncrementReturnedCount ? 1 : 0),
        latestFeedbackSummary: feedbackSummary,
        updatedAt: nowIso,
      });
    }
  }

  recordDomainEvent('partner-network', 'partner_case_outcome_recorded', input.status);
  return {
    partnerCase: savedCase,
    matchedPartner: updatedPartner,
  };
}

// ---------------------------------------------------------------------------
// Customer operations: Project partner status & Customer Consent Gate
// ---------------------------------------------------------------------------

export async function getCustomerProjectPartnerCase(
  authHeader: string | undefined,
  sessionId: string,
): Promise<CustomerProjectPartnerCaseResponse> {
  const customer = await requireCustomer(authHeader);
  const context = await getDiagnosticProjectContextForPartner(sessionId);
  if (!context) {
    throw new AppError('DIAGNOSTIC_SESSION_NOT_FOUND', 'Сессия диагностики не найдена', 404);
  }
  if (context.customerUserId !== customer.id) {
    throw new AppError(
      'FORBIDDEN',
      'Доступ к информации о привлечении партнёра открыт только владельцу проекта',
      403,
    );
  }

  const repository = getPartnerNetworkRepository();
  const partnerCase = await repository.findCaseBySessionId(sessionId);
  if (!partnerCase) {
    return { partnerCase: null };
  }
  if (partnerCase.customerUserId && partnerCase.customerUserId !== customer.id) {
    throw new AppError('FORBIDDEN', 'Доступ к чужому партнёрскому кейсу запрещён', 403);
  }

  const matchedPartner = partnerCase.partnerId
    ? await repository.findPartnerById(partnerCase.partnerId)
    : null;

  return {
    partnerCase: toCustomerProjectPartnerCase(partnerCase, matchedPartner),
  };
}

export async function decideCustomerConsent(
  authHeader: string | undefined,
  caseId: string,
  input: DecidePartnerCustomerConsentInput,
): Promise<CustomerProjectPartnerCaseResponse> {
  const customer = await requireCustomer(authHeader);
  const repository = getPartnerNetworkRepository();
  const existing = await repository.findCaseById(caseId);
  if (!existing) {
    throw new AppError('PARTNER_CASE_NOT_FOUND', 'Партнёрский кейс не найден', 404);
  }
  if (!existing.customerUserId || existing.customerUserId !== customer.id) {
    throw new AppError(
      'FORBIDDEN',
      'Управлять согласием на раскрытие контактов может только заказчик данного проекта',
      403,
    );
  }

  const nowIso = new Date().toISOString();
  let revealedCustomerContacts: PartnerRevealedCustomerContacts | null = null;

  if (input.decision === 'granted') {
    const context = existing.diagnosticSessionId
      ? await getDiagnosticProjectContextForPartner(existing.diagnosticSessionId)
      : null;

    revealedCustomerContacts = {
      companyName:
        context?.customerContacts.companyName ||
        customer.customerProfile.companyName ||
        'Компания заказчика',
      contactName: context?.customerContacts.contactName || customer.fullName,
      email: context?.customerContacts.email ?? customer.email ?? null,
      phone: context?.customerContacts.phone ?? customer.phone ?? null,
      companyWebsite:
        context?.customerContacts.companyWebsite ?? customer.customerProfile.companyWebsite ?? null,
      sharedConfidentialNote: input.sharedConfidentialNote?.trim() || null,
      revealedAt: nowIso,
    };
  }

  const decisionNoteMap = {
    granted: 'Заказчик дал согласие на раскрытие контактов и подключение партнёра к кейсу.',
    declined: 'Заказчик отклонил передачу контактов партнёру; контактные данные скрыты.',
    revoked: 'Заказчик отозвал ранее выданное согласие; контактные данные очищены.',
  } as const;

  const updated: PartnerCase = {
    ...existing,
    customerConsentStatus: input.decision,
    customerConsentDecidedAt: nowIso,
    customerConsentNote: input.customerNote?.trim() || null,
    revealedCustomerContacts,
    auditLog: [
      ...existing.auditLog,
      makeAuditEntry({
        stage: existing.stage,
        action: `customer_consent_${input.decision}`,
        actorRole: 'customer',
        actorName: customer.fullName,
        note: `${decisionNoteMap[input.decision]}${input.customerNote?.trim() ? ` Комментарий: ${input.customerNote.trim()}` : ''}`,
        createdAt: nowIso,
      }),
    ],
    updatedAt: nowIso,
  };

  const saved = await repository.saveCase(updated);
  const matchedPartner = saved.partnerId ? await repository.findPartnerById(saved.partnerId) : null;
  recordDomainEvent('partner-network', 'customer_consent_decided', input.decision);

  return {
    partnerCase: toCustomerProjectPartnerCase(saved, matchedPartner),
  };
}

import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { emitMatchingInvalidation } from '@api/core/matching-invalidation';
import { recordDomainEvent } from '@api/core/metrics';
import { objectStorage } from '@api/core/storage';
import { findExecutorById, updateExecutorContacts } from '@api/modules/auth';
import {
  ensureOrganizationForContractorProfile,
  syncOrganizationDetails,
} from '@api/modules/organizations';
import {
  CASE_VERIFICATION_STATUS_LABELS,
  type ContractorFullProfile,
  type ContractorSummary,
  type CustomDictionaryProposal,
  type ExecutorUser,
  type InspectConfidentialDocumentResponse,
  type ManagerDecideCaseRequest,
  type ManagerDecideContractorRequest,
  type ManagerUser,
  type ManagerVerificationQueueResponse,
  type OwnReputationDetailResponse,
  type OwnReputationSourceItem,
  type ProposeDictionaryValueRequest,
  parseRussianInn,
  type RelatedLegalEntitySummary,
  type SubmitContractorVerificationRequest,
  type UpdateContractorAvailabilityRequest,
  type UpdateContractorBasicProfileRequest,
  type UpdateContractorLegalProfileRequest,
  type UpdateContractorSettingsRequest,
  type UploadCaseSupportingDocumentRequest,
  type UpsertAchievementRequest,
  type UpsertPortfolioCaseRequest,
} from '@app/shared';
import { accessEntry, prepareDocument, storageKey, storeDocument } from './contractor.documents';
import {
  buildReputationSnapshot,
  draftProfile,
  portfolioCase,
  publicSummary,
  setLegal,
} from './contractor.profile';
import { getContractorRepository, missingProfile } from './contractor.repository';

export async function listPublicVerifiedContractors(): Promise<ContractorSummary[]> {
  const profiles = await getContractorRepository().list();
  return profiles.filter((p) => p.verificationStatus === 'approved').map((p) => publicSummary(p));
}

export async function listAllContractorFullProfiles(): Promise<ContractorFullProfile[]> {
  return getContractorRepository().list();
}

export async function findPublicContractorById(
  contractorId: string,
): Promise<ContractorSummary | null> {
  const profile = await findContractorFullProfileById(contractorId);
  return profile?.verificationStatus === 'approved' ? publicSummary(profile) : null;
}

export async function findContractorFullProfileById(
  contractorId: string,
): Promise<ContractorFullProfile | null> {
  return getContractorRepository().find(contractorId);
}

export async function ownProfile(user: ExecutorUser) {
  const repo = getContractorRepository();
  const existing = await repo.byOwner(user.id);
  if (existing) return existing;
  const record = draftProfile(randomUUID(), user.fullName, user);
  const organization = await ensureOrganizationForContractorProfile({
    userId: user.id,
    fullName: user.fullName,
    phone: user.phone ?? null,
    contractorProfileId: record.profile.id,
    displayName: record.profile.displayName,
    legalName: record.profile.legalProfile.legalName,
    inn: record.profile.legalProfile.inn,
  });
  record.profile.organizationId = organization.id;
  const profile = await repo.provision(record);
  recordDomainEvent('contractor', 'provision', 'ok');
  return profile;
}

export async function findContractorFullProfileByOwnerUserId(
  userId: string,
): Promise<ContractorFullProfile | null> {
  const user = await findExecutorById(userId);
  return user ? ownProfile(user) : null;
}

async function editOwn<T>(user: ExecutorUser, edit: (p: ContractorFullProfile) => T) {
  const { id } = await ownProfile(user);
  return getContractorRepository().edit(id, ({ profile }) => edit(profile));
}

export async function updateBasic(user: ExecutorUser, input: UpdateContractorBasicProfileRequest) {
  const profile = await editOwn(user, (p) => {
    Object.assign(p, input);
    if (input.minBudgetRub !== undefined)
      p.typicalBudgetRangeLabel =
        input.minBudgetRub === null
          ? 'По согласованию'
          : `От ${input.minBudgetRub.toLocaleString('ru-RU')} ₽`;
    return p;
  });
  if (profile.organizationId) {
    await syncOrganizationDetails(profile.organizationId, {
      displayName: profile.displayName,
    });
  }
  await emitMatchingInvalidation({
    trigger: 'ContractorProfileUpdated',
    contractorId: profile.id,
    reason: 'Обновлён профиль исполнителя',
  });
  return profile;
}

export async function updateAvailability(
  user: ExecutorUser,
  input: UpdateContractorAvailabilityRequest,
) {
  const now = new Date().toISOString();
  const profile = await editOwn(user, (p) => {
    p.availability = {
      status: input.status,
      availableFromDate:
        input.status === 'available_from_date' ? (input.availableFromDate ?? null) : null,
      updatedAt: now,
    };
    return p;
  });
  await emitMatchingInvalidation({
    trigger: 'ContractorAvailabilityChanged',
    contractorId: profile.id,
    reason: 'Обновлён статус доступности исполнителя',
  });
  return profile;
}

export function proposeValue(user: ExecutorUser, input: ProposeDictionaryValueRequest) {
  return editOwn(user, (p) => {
    const proposal: CustomDictionaryProposal = {
      ...input,
      id: randomUUID(),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    p.customDictionaryProposals.push(proposal);
    return proposal;
  });
}

export async function updateLegal(user: ExecutorUser, input: UpdateContractorLegalProfileRequest) {
  let profile = await editOwn(user, (p) => {
    setLegal(p, input, user.fullName);
    return p;
  });
  if (profile.organizationId) {
    await syncOrganizationDetails(profile.organizationId, {
      displayName: profile.displayName,
      legalName: profile.legalProfile.legalName,
      inn: profile.legalProfile.inn,
    });
  } else {
    const organization = await ensureOrganizationForContractorProfile({
      userId: user.id,
      fullName: user.fullName,
      phone: user.phone ?? null,
      contractorProfileId: profile.id,
      displayName: profile.displayName,
      legalName: profile.legalProfile.legalName,
      inn: profile.legalProfile.inn,
    });
    profile = await getContractorRepository().edit(profile.id, ({ profile: p }) => {
      p.organizationId = organization.id;
      return p;
    });
  }
  await emitMatchingInvalidation({
    trigger: 'ContractorProfileUpdated',
    contractorId: profile.id,
    reason: 'Обновлены юридические данные исполнителя',
  });
  return profile;
}

export async function submitVerification(
  user: ExecutorUser,
  input: SubmitContractorVerificationRequest,
) {
  const profile = await editOwn(user, (p) => {
    p.verificationStatus = 'pending_review';
    if (input.additionalInfoForManager !== undefined)
      p.additionalInfoForManager = input.additionalInfoForManager;
    return p;
  });
  await emitMatchingInvalidation({
    trigger: 'ContractorVerified',
    contractorId: profile.id,
    reason: 'Исполнитель отправил профиль на верификацию',
  });
  return profile;
}

function requireCase(p: ContractorFullProfile, caseId: string) {
  const item = p.cases.find((item) => item.id === caseId);
  if (!item) throw new AppError('CASE_NOT_FOUND', 'Кейс не найден', 404);
  return item;
}

function externalCase(p: ContractorFullProfile, caseId: string) {
  const item = requireCase(p, caseId);
  if (item.origin !== 'external')
    throw new AppError(
      'SAFE_DEAL_CASE_LOCKED',
      'Кейс безопасной сделки обновляется платформой',
      409,
    );
  return item;
}

export async function saveCase(
  user: ExecutorUser,
  input: UpsertPortfolioCaseRequest,
  caseId?: string,
) {
  const result = await editOwn(user, (p) => {
    const old = caseId ? externalCase(p, caseId) : undefined;
    const item = portfolioCase(p.id, input, old);
    if (old) p.cases[p.cases.indexOf(old)] = item;
    else p.cases.push(item);
    return { item, contractorId: p.id };
  });
  await emitMatchingInvalidation({
    trigger: 'CaseVisibilityChanged',
    contractorId: result.contractorId,
    reason: 'Исполнитель сохранил кейс портфолио',
  });
  return result.item;
}

function normalizedHint(value: string | null) {
  return value?.toLocaleLowerCase('ru-RU').replace(/[№\s]/g, '');
}

export async function uploadDocument(
  user: ExecutorUser,
  caseId: string,
  input: UploadCaseSupportingDocumentRequest,
) {
  const profile = await ownProfile(user);
  externalCase(profile, caseId);
  const prepared = prepareDocument(caseId, input);
  const doc = prepared.document;
  const hint = normalizedHint(doc.contractNumberHint);
  const log = accessEntry(profile.id, doc, user, 'upload');
  await storeDocument(profile.id, prepared);
  try {
    return await getContractorRepository().edit(
      profile.id,
      ({ profile: p }, profiles) => {
        const item = externalCase(p, caseId);
        for (const other of profiles) {
          for (const candidate of other.cases) {
            if (candidate.id === caseId && other.id === p.id) continue;
            for (const prior of candidate.supportingDocuments) {
              if (
                prior.sha256 === doc.sha256 ||
                (hint && normalizedHint(prior.contractNumberHint) === hint)
              )
                doc.duplicateOfDocumentIds.push(prior.id);
            }
          }
        }
        item.supportingDocuments.push(doc);
        item.updatedAt = doc.uploadedAt;
        return doc;
      },
      log,
    );
  } catch (error) {
    await objectStorage
      .deleteObject(storageKey(profile.id, doc))
      .catch(() => recordDomainEvent('contractor', 'document_cleanup', 'error'));
    throw error;
  }
}

export function addAchievement(user: ExecutorUser, input: UpsertAchievementRequest) {
  return editOwn(user, (p) => {
    const achievement = {
      ...input,
      id: randomUUID(),
      proofUrl: input.proofUrl ?? null,
      verified: false,
    };
    p.achievements.push(achievement);
    return achievement;
  });
}

export async function settings(user: ExecutorUser, input: UpdateContractorSettingsRequest) {
  const { email, fullName, ...settings } = input;
  await updateExecutorContacts(user, fullName, email);
  return editOwn(user, (p) => {
    Object.assign(p.settings, settings);
    if (fullName && p.organizationFormat === 'individual' && p.displayName === user.fullName)
      p.displayName = fullName;
    return p;
  });
}

/**
 * FLOW 06 Screen 06.05: own reputation and availability view.
 * Shows the full snapshot, provenance of every indicator, confirmed facts, uncertainties,
 * active restrictions and the three standard correction paths (no separate rating disputes).
 */
export async function ownReputation(user: ExecutorUser): Promise<OwnReputationDetailResponse> {
  const profile = await ownProfile(user);
  const snapshot = profile.reputationSnapshot ?? buildReputationSnapshot(profile);
  const obligations = profile.obligations ?? [];
  const violations = profile.violations ?? [];
  const achievements = profile.achievements;

  const caseEntities = profile.cases.map((item) => ({
    entityType: 'case' as const,
    entityId: item.id,
    title: item.title,
    statusLabel: CASE_VERIFICATION_STATUS_LABELS[item.verificationStatus],
  }));
  const achievementEntities = achievements.map((item) => ({
    entityType: 'achievement' as const,
    entityId: item.id,
    title: item.title,
    statusLabel: item.verified ? 'Награда подтверждена' : 'Награда заявлена',
  }));
  const dealEntities = obligations.flatMap((obligation) =>
    obligation.dealIds.map((dealId) => ({
      entityType: 'deal' as const,
      entityId: dealId,
      title: `Безопасная сделка ${dealId}`,
      statusLabel: obligation.isCompletedSafeDeal ? 'Завершена' : 'В работе',
    })),
  );
  const activeViolations = violations.filter(
    (violation) => !violation.revokedAt && violation.severity !== 'revoked',
  );
  const violationEntities = activeViolations.map((violation) => ({
    entityType: 'violation' as const,
    entityId: violation.id,
    title: violation.publicSummary,
    statusLabel:
      violation.severity === 'blocking_restriction'
        ? 'Блокирующее ограничение'
        : violation.severity === 'open_dispute'
          ? 'Открытая претензия'
          : 'Подтверждённое нарушение',
  }));
  const metricEntities = (profile.implementationResults ?? []).map((metric) => ({
    entityType: 'deal' as const,
    entityId: metric.safeDealId,
    title: metric.metricName,
    statusLabel: metric.verificationStatusLabel,
  }));

  const sources: OwnReputationSourceItem[] = [
    {
      indicatorKey: 'professional_experience',
      indicatorLabel: 'Профессиональный опыт и кейсы',
      formattedValue: `${snapshot.professional.verifiedCompletedCommercialCasesCount} подтверждённых завершённых, ${snapshot.professional.partiallyVerifiedCasesCount} частично подтверждённых`,
      sourceFlow: 'FLOW_01',
      sourceEntities: [...caseEntities, ...achievementEntities],
    },
    {
      indicatorKey: 'safe_deal_acceptance',
      indicatorLabel: 'Приёмка работ в безопасных сделках',
      formattedValue: snapshot.transactional.acceptedWorks.formatted,
      sourceFlow: 'FLOW_03_04',
      sourceEntities: dealEntities,
    },
    {
      indicatorKey: 'safe_deal_deadlines',
      indicatorLabel: 'Сроки без вины исполнителя',
      formattedValue: snapshot.transactional.onTimeWithoutContractorFault.formatted,
      sourceFlow: 'FLOW_03_04',
      sourceEntities: dealEntities,
    },
    {
      indicatorKey: 'confirmed_violations',
      indicatorLabel: 'Подтверждённые нарушения',
      formattedValue: `${snapshot.transactional.confirmedViolationsCount} из ${snapshot.transactional.assessedDealsForViolationsCount}`,
      sourceFlow: 'FLOW_03_04',
      sourceEntities: violationEntities,
    },
    {
      indicatorKey: 'implementation_metrics',
      indicatorLabel: 'Проверенные результаты внедрений',
      formattedValue: snapshot.transactional.metricsVerifiedWhenDue.formatted,
      sourceFlow: 'FLOW_05',
      sourceEntities: metricEntities,
    },
  ];

  const confirmedFacts = profile.cases
    .filter(
      (item) =>
        item.verificationStatus === 'verified' || item.verificationStatus === 'partially_verified',
    )
    .map((item) => ({
      caseId: item.id,
      caseTitle: item.title,
      verificationStatus: CASE_VERIFICATION_STATUS_LABELS[item.verificationStatus],
      completionStatus: item.completionStatus ?? 'completed',
      facts: item.verifiedFacts ?? [],
    }));

  const uncertain = new Set<string>();
  for (const item of profile.cases) {
    if (
      item.verificationStatus === 'pending_review' ||
      item.verificationStatus === 'needs_clarification'
    )
      uncertain.add(`Кейс «${item.title}» ожидает проверки или уточнения менеджером`);
  }
  if (!profile.availability || profile.availability.status === 'unspecified')
    uncertain.add(
      'Статус доступности не указан — укажите его, чтобы персональный подбор учитывал срок старта',
    );
  for (const obligation of obligations) {
    if (obligation.hasOpenDispute)
      uncertain.add(
        `По обязательству «${obligation.obligationUnitId}» открыт спор: до решения куратора репутация не снижается`,
      );
    if (obligation.metricsEvaluationApplicable && !obligation.metricsEvaluationDue)
      uncertain.add(
        `Результаты по обязательству «${obligation.obligationUnitId}» ожидают периода оценки`,
      );
    if (obligation.delayFaultParty === 'unknown')
      uncertain.add(
        `По обязательству «${obligation.obligationUnitId}» ответственность за просрочку не установлена и не штрафует исполнителя`,
      );
  }

  return {
    snapshot,
    sources,
    confirmedFacts,
    missingOrUncertainItems: [...uncertain],
    activeRestrictions: activeViolations,
    appealAndCorrectionPaths: [
      {
        scope: 'professional_experience',
        label: 'Оспорить или уточнить профессиональный опыт',
        targetSection: 'Портфолио и кейсы',
        ruleNote:
          'Изменения и уточнения по кейсам, подтверждённым фактам и наградам рассматривает менеджер верификации.',
      },
      {
        scope: 'safe_deal_facts',
        label: 'Уточнить факты безопасной сделки',
        targetSection: 'Безопасные сделки',
        ruleNote:
          'Приёмку, сроки, распределение ответственности за просрочку и нарушения фиксирует куратор безопасных сделок.',
      },
      {
        scope: 'implementation_metrics',
        label: 'Скорректировать проверенные метрики',
        targetSection: 'Результаты внедрений',
        ruleNote:
          'Метрики проверяет куратор; при частичном скрытии по NDA интерфейс явно предупреждает о неполноте выборки.',
      },
    ],
  };
}

function relatedEntities(p: ContractorFullProfile) {
  const entities = new Map<string, RelatedLegalEntitySummary>();
  for (const item of p.cases) {
    const inn = item.executionLegalEntityInn;
    if (!inn || inn === p.legalProfile.inn) continue;
    const entity: RelatedLegalEntitySummary = entities.get(inn) ?? {
      inn,
      legalName: null,
      caseIds: [],
      relationNotes: [],
    };
    entity.legalName ??= item.executionLegalEntityName;
    const note = item.executionLegalEntityRelationNote;
    if (note && !entity.relationNotes.includes(note)) entity.relationNotes.push(note);
    entity.caseIds.push(item.id);
    entities.set(inn, entity);
  }
  return Array.from(entities.values());
}

export async function managerQueue(): Promise<ManagerVerificationQueueResponse> {
  const repo = getContractorRepository();
  const profiles = await repo.list();
  const items = profiles.map((contractor) => ({
    contractor,
    relatedLegalEntities: relatedEntities(contractor),
    duplicateDocumentFlagsCount: contractor.cases
      .flatMap((c) => c.supportingDocuments)
      .filter((d) => d.duplicateOfDocumentIds.length > 0).length,
    pendingCasesCount: contractor.cases.filter((c) => c.verificationStatus === 'pending_review')
      .length,
  }));
  const priority = (item: (typeof items)[number]) =>
    Number(item.contractor.verificationStatus === 'pending_review') * 2 +
    Number(item.pendingCasesCount > 0);
  items.sort((a, b) => priority(b) - priority(a));
  return { items, recentDocumentAccessLog: await repo.recent() };
}

export async function decideContractor(
  manager: ManagerUser,
  contractorId: string,
  input: ManagerDecideContractorRequest,
) {
  const profile = await getContractorRepository().edit(contractorId, ({ profile }) => {
    profile.verificationStatus = input.decision;
    profile.verificationDecisionHistory.push({
      ...input,
      id: randomUUID(),
      decidedByUserId: manager.id,
      decidedByName: manager.fullName,
      decidedAt: new Date().toISOString(),
    });
    return profile;
  });
  await emitMatchingInvalidation({
    trigger: 'ContractorVerified',
    contractorId,
    reason: `Решение по верификации исполнителя: ${input.decision}`,
  });
  return profile;
}

export async function decideCase(
  manager: ManagerUser,
  contractorId: string,
  caseId: string,
  input: ManagerDecideCaseRequest,
) {
  const item = await getContractorRepository().edit(contractorId, ({ profile, caseDecisions }) => {
    const item = externalCase(profile, caseId);
    const verified = input.decision === 'verified';
    if (verified && item.projectKind === 'commercial') {
      const kinds = new Set(item.supportingDocuments.map((doc) => doc.kind));
      if (!kinds.has('contract_proof') || !kinds.has('execution_or_payment_proof')) {
        throw new AppError(
          'MISSING_CASE_PROOFS',
          'Приложите договор и подтверждение выполнения или оплаты',
          409,
        );
      }
    }
    const now = new Date().toISOString();
    caseDecisions.push({ ...input, caseId, managerId: manager.id, decidedAt: now });
    item.verificationStatus = input.decision;
    item.verifiedAt = verified ? now : null;
    item.managerReviewComment = input.comment;
    item.updatedAt = now;
    item.completionStatus = input.completionStatus ?? item.completionStatus ?? 'completed';
    if (input.verifiedFacts) item.verifiedFacts = input.verifiedFacts;
    else if (input.decision === 'partially_verified') item.verifiedFacts = [];
    return item;
  });
  await emitMatchingInvalidation({
    trigger: 'CaseVerificationChanged',
    contractorId,
    reason: `Решение по кейсу: ${input.decision}`,
  });
  return item;
}

export async function inspectDocument(
  manager: ManagerUser,
  contractorId: string,
  caseId: string,
  documentId: string,
): Promise<InspectConfidentialDocumentResponse> {
  const profile = await findContractorFullProfileById(contractorId);
  if (!profile) throw missingProfile();
  const doc = requireCase(profile, caseId).supportingDocuments.find((d) => d.id === documentId);
  if (!doc) throw new AppError('DOCUMENT_NOT_FOUND', 'Документ не найден', 404);
  const key = storageKey(contractorId, doc);
  const stored = await objectStorage.getObject(key);
  if (!stored) throw new AppError('DOCUMENT_NOT_FOUND', 'Файл отсутствует в хранилище', 404);
  const metadata = accessEntry(contractorId, doc, manager, 'view_metadata');
  const accessLogEntry = accessEntry(contractorId, doc, manager, 'download_content');
  await getContractorRepository().log([metadata, accessLogEntry]);
  return {
    document: doc,
    previewText: new TextDecoder().decode(stored.body.subarray(0, 4096)),
    presignedDownloadUrl: objectStorage.createPresignedDownloadUrl(key, 300),
    accessLogEntry,
  };
}

export interface EnsureContractorProfileForRoleActivationInput {
  userId: string;
  fullName: string;
  phone?: string | null;
  displayName: string;
  specialization: string;
  skills: string[];
  bio?: string | null;
  city?: string | null;
  mentorReady?: boolean;
  inn?: string | null;
  preferredOrganizationId?: string | null;
}

/**
 * FLOW 08 Section 2: provisions a contractor profile in the initial unverified FLOW 01 state
 * (`verificationStatus: 'draft'`, never auto-approved) and links it to an Organization.
 */
export async function ensureContractorProfileForRoleActivation(
  input: EnsureContractorProfileForRoleActivationInput,
): Promise<ContractorFullProfile> {
  const repo = getContractorRepository();
  const trimmedInn = input.inn?.trim() || null;
  const parsedInn = trimmedInn ? parseRussianInn(trimmedInn) : null;
  if (parsedInn && !parsedInn.valid) {
    throw new AppError('INVALID_INN', parsedInn.error ?? 'Некорректный ИНН', 400);
  }

  let profile = await repo.byOwner(input.userId);
  if (!profile) {
    const displayName = input.displayName.trim() || input.fullName.trim();
    const record = draftProfile(randomUUID(), displayName);
    const p = record.profile;
    p.ownerUserId = input.userId;
    p.headline = input.specialization.trim();
    p.technologies = input.skills.map((skill) => skill.trim()).filter(Boolean);
    p.shortDescription = input.bio?.trim() ?? '';
    p.city = input.city?.trim() ?? '';
    p.mentorReady = input.mentorReady ?? false;
    p.verificationStatus = 'draft';

    if (parsedInn?.valid) {
      setLegal(
        p,
        {
          legalStatus:
            parsedInn.legalEntityType === 'legal_entity' ? 'legal_entity' : 'sole_proprietor',
          inn: parsedInn.normalized,
        },
        input.fullName,
      );
    }

    const organization = await ensureOrganizationForContractorProfile({
      userId: input.userId,
      fullName: input.fullName,
      phone: input.phone ?? null,
      contractorProfileId: p.id,
      displayName: p.displayName,
      legalName: p.legalProfile.legalName,
      inn: p.legalProfile.inn ?? parsedInn?.normalized ?? null,
      preferredOrganizationId: input.preferredOrganizationId ?? null,
    });
    p.organizationId = organization.id;
    profile = await repo.provision(record);
    recordDomainEvent('contractor', 'role_activation_provision', 'ok');
    return profile;
  }

  const organization = await ensureOrganizationForContractorProfile({
    userId: input.userId,
    fullName: input.fullName,
    phone: input.phone ?? null,
    contractorProfileId: profile.id,
    displayName: profile.displayName,
    legalName: profile.legalProfile.legalName,
    inn: profile.legalProfile.inn ?? parsedInn?.normalized ?? null,
    preferredOrganizationId: input.preferredOrganizationId ?? profile.organizationId ?? null,
  });

  if (profile.organizationId !== organization.id) {
    profile = await repo.edit(profile.id, ({ profile: p }) => {
      p.organizationId = organization.id;
      return p;
    });
  }

  return profile;
}

/**
 * FLOW 08 Section 2: checks whether the user's account carries an active restriction
 * (suspended contractor admission or active blocking violation) that MUST persist across role switches.
 */
export async function getUserAccountRestrictionStatus(
  userId: string,
): Promise<{ hasActiveRestriction: boolean; summary: string | null }> {
  const profile = await getContractorRepository().byOwner(userId);
  if (!profile) {
    return { hasActiveRestriction: false, summary: null };
  }

  if (profile.verificationStatus === 'suspended') {
    const latestSuspend = [...profile.verificationDecisionHistory]
      .reverse()
      .find((record) => record.decision === 'suspended');
    return {
      hasActiveRestriction: true,
      summary: latestSuspend?.comment || 'Допуск исполнителя приостановлен менеджером верификации',
    };
  }

  const activeBlockingViolation = (profile.violations ?? []).find(
    (violation) =>
      !violation.revokedAt &&
      violation.severity !== 'revoked' &&
      (violation.severity === 'blocking_restriction' ||
        violation.blocksNewInvitations ||
        violation.blocksNewRecommendations),
  );

  if (activeBlockingViolation) {
    return {
      hasActiveRestriction: true,
      summary: activeBlockingViolation.publicSummary,
    };
  }

  return { hasActiveRestriction: false, summary: null };
}

import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { objectStorage } from '@api/core/storage';
import { findExecutorById, updateExecutorContacts } from '@api/modules/auth';
import type {
  ContractorFullProfile,
  ContractorSummary,
  CustomDictionaryProposal,
  ExecutorUser,
  InspectConfidentialDocumentResponse,
  ManagerDecideCaseRequest,
  ManagerDecideContractorRequest,
  ManagerUser,
  ManagerVerificationQueueResponse,
  ProposeDictionaryValueRequest,
  RelatedLegalEntitySummary,
  SubmitContractorVerificationRequest,
  UpdateContractorBasicProfileRequest,
  UpdateContractorLegalProfileRequest,
  UpdateContractorSettingsRequest,
  UploadCaseSupportingDocumentRequest,
  UpsertAchievementRequest,
  UpsertPortfolioCaseRequest,
} from '@app/shared';
import { accessEntry, prepareDocument, storageKey, storeDocument } from './contractor.documents';
import { draftProfile, portfolioCase, publicSummary, setLegal } from './contractor.profile';
import { getContractorRepository, missingProfile } from './contractor.repository';

export async function listPublicVerifiedContractors(): Promise<ContractorSummary[]> {
  const profiles = await getContractorRepository().list();
  return profiles.filter((p) => p.verificationStatus === 'approved').map((p) => publicSummary(p));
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
  const profile = await repo.provision(draftProfile(randomUUID(), user.fullName, user));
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

export function updateBasic(user: ExecutorUser, input: UpdateContractorBasicProfileRequest) {
  return editOwn(user, (p) => {
    Object.assign(p, input);
    if (input.minBudgetRub !== undefined)
      p.typicalBudgetRangeLabel =
        input.minBudgetRub === null
          ? 'По согласованию'
          : `От ${input.minBudgetRub.toLocaleString('ru-RU')} ₽`;
    return p;
  });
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

export function updateLegal(user: ExecutorUser, input: UpdateContractorLegalProfileRequest) {
  return editOwn(user, (p) => {
    setLegal(p, input, user.fullName);
    return p;
  });
}

export function submitVerification(user: ExecutorUser, input: SubmitContractorVerificationRequest) {
  return editOwn(user, (p) => {
    p.verificationStatus = 'pending_review';
    if (input.additionalInfoForManager !== undefined)
      p.additionalInfoForManager = input.additionalInfoForManager;
    return p;
  });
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

export function saveCase(user: ExecutorUser, input: UpsertPortfolioCaseRequest, caseId?: string) {
  return editOwn(user, (p) => {
    const old = caseId ? externalCase(p, caseId) : undefined;
    const item = portfolioCase(p.id, input, old);
    if (old) p.cases[p.cases.indexOf(old)] = item;
    else p.cases.push(item);
    return item;
  });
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

export function decideContractor(
  manager: ManagerUser,
  contractorId: string,
  input: ManagerDecideContractorRequest,
) {
  return getContractorRepository().edit(contractorId, ({ profile }) => {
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
}

export function decideCase(
  manager: ManagerUser,
  contractorId: string,
  caseId: string,
  input: ManagerDecideCaseRequest,
) {
  return getContractorRepository().edit(contractorId, ({ profile, caseDecisions }) => {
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
    return item;
  });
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

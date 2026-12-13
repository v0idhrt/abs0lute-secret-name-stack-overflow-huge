import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { objectStorage } from '@api/core/storage';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import {
  ensureOrganizationForCustomerProfile,
  syncOrganizationDetails,
} from '@api/modules/organizations';
import {
  type AuthUser,
  type BusinessDocument,
  type BusinessDocumentKind,
  BusinessDocumentKindSchema,
  type BusinessProfile,
  type BusinessRequest,
  type BusinessWorkspaceResponse,
  type CompleteCustomerOnboardingRequest,
  type CrawlEnrichRequest,
  type CrawlMirrorRequest,
  type CrawlMirrorResponse,
  type CrawlStreamEvent,
  type CreateBusinessRequestInput,
  type CustomerCompanyContext,
  type DeleteBusinessDocumentResponse,
  type EmployeeRange,
  type EnrichBusinessProfileRequest,
  type InteractionHistoryItem,
  MAX_BUSINESS_DOCUMENT_BYTES,
  parseRussianInn,
  type RequestType,
  SUPPORTED_DOCUMENT_EXTENSIONS,
  type SystemCategory,
  type SystemUsageStatus,
  type TrackedStringField,
  type TrackedStringListField,
  type UpsertAdaptiveContextRequest,
  type VerifiableListFieldName,
  type VerifiableScalarFieldName,
  type VerifyBusinessProfileFieldsRequest,
} from '@app/shared';
import {
  type CreateInteractionRecordInput,
  getBusinessProfileRepository,
  type ReplaceSystemInput,
  type StoredBusinessDocument,
  type UpdateBusinessRequestPatch,
  type UpdateProfilePatch,
} from './business-profile.repository';
import {
  assertCrawlMirrorQuota,
  assertDeepSearchQuota,
  type DeepSearchOutput,
  runAgenticCompanyDeepSearch,
  runCrawlMirrorPage,
  validateSafePublicUrl,
} from './deep-search';
import { extractDocumentText } from './document-extractor';

type CustomerAuthUser = Extract<AuthUser, { role: 'customer' }>;

const SCALAR_FIELD_LABELS: Record<VerifiableScalarFieldName, string> = {
  industry: 'Отрасль',
  businessDescription: 'Описание деятельности',
  businessModel: 'Бизнес-модель',
  geography: 'География',
};

const LIST_FIELD_LABELS: Record<VerifiableListFieldName, string> = {
  activities: 'Направления деятельности',
  productsAndServices: 'Товары и услуги',
  clientCategories: 'Категории клиентов',
};

async function requireCustomer(authHeader: string | undefined): Promise<CustomerAuthUser> {
  const user = await getCurrentUserFromHeader(authHeader);
  if (user.role !== 'customer') {
    recordDomainEvent('business_profile', 'auth_guard', 'forbidden_role');
    throw new AppError(
      'FORBIDDEN_ROLE',
      'Доступ к профилю компании открыт только для заказчиков',
      403,
    );
  }
  return user;
}

function emptyScalarField(nowIso: string): TrackedStringField {
  return {
    value: null,
    source: 'user_input',
    status: 'unconfirmed',
    updatedAt: nowIso,
  };
}

function emptyListField(nowIso: string): TrackedStringListField {
  return {
    value: [],
    source: 'user_input',
    status: 'unconfirmed',
    updatedAt: nowIso,
  };
}

function mergeScalarField(
  existing: TrackedStringField,
  incoming: TrackedStringField,
): TrackedStringField {
  const isVerified = existing.status === 'confirmed' || existing.status === 'corrected';
  const hasExistingValue = existing.value !== null && existing.value.trim().length > 0;
  if (isVerified && hasExistingValue) {
    return existing;
  }
  if (incoming.value !== null && incoming.value.trim().length > 0) {
    return incoming;
  }
  return existing;
}

function mergeListField(
  existing: TrackedStringListField,
  incoming: TrackedStringListField,
): TrackedStringListField {
  const isVerified = existing.status === 'confirmed' || existing.status === 'corrected';
  if (isVerified && existing.value.length > 0) {
    return existing;
  }
  if (incoming.value.length > 0) {
    return incoming;
  }
  return existing;
}

function profileNotFoundError(): AppError {
  return new AppError(
    'BUSINESS_PROFILE_NOT_FOUND',
    'Профиль компании ещё не создан. Сначала завершите онбординг.',
    404,
  );
}

export async function getMyBusinessWorkspace(
  authHeader: string | undefined,
): Promise<BusinessWorkspaceResponse> {
  const user = await requireCustomer(authHeader);
  const workspace = await getBusinessProfileRepository().getWorkspaceByUserId(user.id);
  recordDomainEvent('business_profile', 'get_workspace', 'ok');
  return workspace;
}

export async function completeCustomerOnboarding(
  authHeader: string | undefined,
  input: CompleteCustomerOnboardingRequest,
): Promise<BusinessWorkspaceResponse> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const nowIso = new Date().toISOString();

  const existing = await repository.findProfileByOwnerUserId(user.id);
  const description = input.businessDescription?.trim();
  const normalizedWebsiteInput = input.website?.trim() || undefined;
  const normalizedInitialQuery = input.initialQuery?.trim() || undefined;
  const parsedInn = input.inn ? parseRussianInn(input.inn) : null;

  // Validate website SSRF before consuming user quota
  let validatedWebsiteUrl: URL | null = null;
  if (normalizedWebsiteInput) {
    validatedWebsiteUrl = await validateSafePublicUrl(normalizedWebsiteInput, {
      skipDnsLookup: true,
    });
  }

  const shouldRunDeepSearch = Boolean(
    input.inn || normalizedWebsiteInput || normalizedInitialQuery || description,
  );

  let deepSearch: DeepSearchOutput | null = null;
  if (shouldRunDeepSearch) {
    assertDeepSearchQuota(user.id);
    deepSearch = await runAgenticCompanyDeepSearch({
      companyName: input.companyName?.trim() || existing?.companyName,
      inn: input.inn ?? existing?.inn ?? undefined,
      website: validatedWebsiteUrl?.toString() ?? existing?.website ?? undefined,
      industry: existing?.industry.value ?? undefined,
      descriptionHint:
        [
          description,
          normalizedInitialQuery,
          existing?.businessDescription.value ?? user.customerProfile.businessDescription,
          existing?.industry.value,
          existing?.activities.value.join(', '),
        ]
          .filter(Boolean)
          .join('\n') || undefined,
    });
  }

  const resolvedCompanyName =
    input.companyName?.trim() ||
    existing?.companyName ||
    deepSearch?.companyName ||
    user.customerProfile.companyName?.trim() ||
    'Компания заказчика';

  const profile = await repository.upsertProfileWithOwner({
    ownerUserId: user.id,
    customerTrack: input.customerTrack,
    companyName: resolvedCompanyName,
    inn: parsedInn?.valid ? parsedInn.normalized : (existing?.inn ?? null),
    legalEntityType: parsedInn?.valid
      ? parsedInn.legalEntityType
      : (existing?.legalEntityType ?? null),
    website: validatedWebsiteUrl?.toString() ?? existing?.website ?? deepSearch?.website ?? null,
    industry: mergeScalarField(
      existing?.industry ?? emptyScalarField(nowIso),
      deepSearch?.industry ?? emptyScalarField(nowIso),
    ),
    businessDescription: description
      ? { value: description, source: 'user_input', status: 'confirmed', updatedAt: nowIso }
      : mergeScalarField(
          existing?.businessDescription ?? emptyScalarField(nowIso),
          deepSearch?.businessDescription ?? emptyScalarField(nowIso),
        ),
    businessModel: mergeScalarField(
      existing?.businessModel ?? emptyScalarField(nowIso),
      deepSearch?.businessModel ?? emptyScalarField(nowIso),
    ),
    activities: mergeListField(
      existing?.activities ?? emptyListField(nowIso),
      deepSearch?.activities ?? emptyListField(nowIso),
    ),
    productsAndServices: mergeListField(
      existing?.productsAndServices ?? emptyListField(nowIso),
      deepSearch?.productsAndServices ?? emptyListField(nowIso),
    ),
    clientCategories: mergeListField(
      existing?.clientCategories ?? emptyListField(nowIso),
      deepSearch?.clientCategories ?? emptyListField(nowIso),
    ),
    geography: mergeScalarField(
      existing?.geography ?? emptyScalarField(nowIso),
      deepSearch?.geography ?? emptyScalarField(nowIso),
    ),
    lastDeepSearch: deepSearch?.summary ?? existing?.lastDeepSearch ?? null,
    ownerPosition: user.customerProfile.position ?? null,
  });

  const organization = await ensureOrganizationForCustomerProfile({
    userId: user.id,
    fullName: user.fullName,
    phone: user.phone ?? null,
    businessProfileId: profile.id,
    companyName: profile.companyName,
    inn: profile.inn,
    position: user.customerProfile.position ?? null,
    preferredOrganizationId: profile.organizationId ?? null,
  });
  if (profile.organizationId !== organization.id) {
    await repository.updateProfile(profile.id, { organizationId: organization.id });
  }

  const interactions: CreateInteractionRecordInput[] = [
    {
      businessProfileId: profile.id,
      userId: user.id,
      actionType: 'onboarding_completed',
      summary: `Онбординг завершён (трек ${input.customerTrack}) для «${profile.companyName}»`,
      payload: {
        customerTrack: input.customerTrack,
        hasInn: Boolean(profile.inn),
        hasWebsite: Boolean(profile.website),
        deepSearchRan: Boolean(deepSearch),
      },
    },
  ];

  if (deepSearch) {
    interactions.push({
      businessProfileId: profile.id,
      userId: user.id,
      actionType: 'deep_search_enriched',
      summary: `Автосбор сформировал первичные гипотезы по источникам: ${deepSearch.summary.sourcesChecked.join(', ')}`,
      payload: {
        sourcesChecked: deepSearch.summary.sourcesChecked,
        websitePagesRead: deepSearch.summary.websitePagesRead,
        searchSnippetsRead: deepSearch.summary.searchSnippetsRead,
        llmProvider: deepSearch.summary.llmProvider,
      },
    });
  }

  if (normalizedInitialQuery) {
    const createdRequest = await repository.createRequest({
      businessProfileId: profile.id,
      createdByUserId: user.id,
      rawQuery: normalizedInitialQuery,
      requestType: input.requestType ?? input.customerTrack,
      desiredOutcome: null,
      status: 'draft',
    });

    interactions.push({
      businessProfileId: profile.id,
      userId: user.id,
      businessRequestId: createdRequest.id,
      actionType: 'request_created',
      summary: `Создано первичное обращение (${createdRequest.requestType})`,
      payload: {
        requestType: createdRequest.requestType,
      },
    });
  }

  await repository.appendInteractions(interactions);
  recordDomainEvent('business_profile', 'onboarding_complete', 'ok');
  return repository.getWorkspaceByUserId(user.id);
}

export async function enrichMyBusinessProfile(
  authHeader: string | undefined,
  input: EnrichBusinessProfileRequest,
  options?: EnrichmentObserver,
): Promise<BusinessWorkspaceResponse> {
  const run = await prepareBusinessProfileEnrichment(authHeader, input);
  return run(options);
}

/**
 * On-demand DOM mirror for the crawler stage: fetches any public customer URL
 * through the SSRF-safe pipeline and returns its sanitized HTML+CSS snapshot.
 */
export async function mirrorMyCrawlUrl(
  authHeader: string | undefined,
  input: CrawlMirrorRequest,
): Promise<CrawlMirrorResponse> {
  const user = await requireCustomer(authHeader);
  // Reject loopback/private/link-local targets before consuming the hourly quota.
  await validateSafePublicUrl(input.url, { skipDnsLookup: true });
  assertCrawlMirrorQuota(user.id);
  const mirrored = await runCrawlMirrorPage(input.url);
  recordDomainEvent(
    'business_profile',
    'crawl_mirror',
    mirrored.page.status === 'ok' ? 'ok' : mirrored.page.status,
  );
  return mirrored;
}

interface EnrichmentObserver {
  onProgress?: (event: CrawlStreamEvent) => void;
  signal?: AbortSignal;
}

// Preflight can return normal HTTP errors before the streaming response is committed.
export async function prepareBusinessProfileEnrichment(
  authHeader: string | undefined,
  input: CrawlEnrichRequest,
): Promise<(options?: EnrichmentObserver) => Promise<BusinessWorkspaceResponse>> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const existing = await repository.findProfileByOwnerUserId(user.id);

  if (!existing) {
    recordDomainEvent('business_profile', 'enrich', 'not_found');
    throw profileNotFoundError();
  }

  const effectiveInn = input.inn ?? existing.inn ?? undefined;
  const effectiveWebsiteInput =
    input.website !== undefined
      ? input.website.trim() || undefined
      : (existing.website ?? undefined);

  let validatedWebsiteUrl: URL | null = null;
  if (effectiveWebsiteInput) {
    validatedWebsiteUrl = await validateSafePublicUrl(effectiveWebsiteInput, {
      skipDnsLookup: true,
    });
  }

  assertDeepSearchQuota(user.id);

  return (options) =>
    runBusinessProfileEnrichment(
      {
        repository,
        user,
        existing,
        input,
        effectiveInn,
        validatedWebsiteUrl,
      },
      options,
    );
}

async function runBusinessProfileEnrichment(
  {
    repository,
    user,
    existing,
    input,
    effectiveInn,
    validatedWebsiteUrl,
  }: {
    repository: ReturnType<typeof getBusinessProfileRepository>;
    user: CustomerAuthUser;
    existing: BusinessProfile;
    input: CrawlEnrichRequest;
    effectiveInn?: string;
    validatedWebsiteUrl: URL | null;
  },
  options?: EnrichmentObserver,
): Promise<BusinessWorkspaceResponse> {
  const brief = input.brief;
  const deepSearch = await runAgenticCompanyDeepSearch(
    {
      companyName: input.companyName?.trim() || existing.companyName,
      inn: effectiveInn,
      website: validatedWebsiteUrl?.toString(),
      industry: existing.industry.value ?? undefined,
      descriptionHint:
        input.descriptionHint?.trim() || brief?.problem || brief?.businessHint || undefined,
    },
    options && {
      ...options,
      brief: {
        ...brief,
        problem: brief?.problem || input.descriptionHint,
        businessHint: brief?.businessHint || existing.businessDescription.value || undefined,
      },
    },
  );

  options?.signal?.throwIfAborted();
  // The crawl can outlive a user's edits. Merge with the fields available at write time.
  const current = await repository.findProfileByOwnerUserId(user.id);
  if (!current) throw profileNotFoundError();
  options?.signal?.throwIfAborted();

  const parsedInn = effectiveInn ? parseRussianInn(effectiveInn) : null;

  const patch: UpdateProfilePatch = {
    ...(input.companyName?.trim() ? { companyName: input.companyName.trim() } : {}),
    ...(parsedInn?.valid
      ? { inn: parsedInn.normalized, legalEntityType: parsedInn.legalEntityType }
      : {}),
    ...(input.website !== undefined ? { website: validatedWebsiteUrl?.toString() ?? null } : {}),
    industry: mergeScalarField(current.industry, deepSearch.industry),
    businessDescription: mergeScalarField(
      current.businessDescription,
      deepSearch.businessDescription,
    ),
    businessModel: mergeScalarField(current.businessModel, deepSearch.businessModel),
    activities: mergeListField(current.activities, deepSearch.activities),
    productsAndServices: mergeListField(
      current.productsAndServices,
      deepSearch.productsAndServices,
    ),
    clientCategories: mergeListField(current.clientCategories, deepSearch.clientCategories),
    geography: mergeScalarField(current.geography, deepSearch.geography),
    lastDeepSearch: deepSearch.summary,
  };

  const updatedProfile = await repository.updateProfile(current.id, patch);

  if (updatedProfile.organizationId) {
    await syncOrganizationDetails(updatedProfile.organizationId, {
      displayName: updatedProfile.companyName,
      inn: updatedProfile.inn,
    });
  } else {
    const org = await ensureOrganizationForCustomerProfile({
      userId: user.id,
      fullName: user.fullName,
      phone: user.phone ?? null,
      businessProfileId: updatedProfile.id,
      companyName: updatedProfile.companyName,
      inn: updatedProfile.inn,
      position: user.customerProfile.position ?? null,
    });
    await repository.updateProfile(updatedProfile.id, { organizationId: org.id });
  }

  await repository.appendInteractions([
    {
      businessProfileId: current.id,
      userId: user.id,
      actionType: 'deep_search_enriched',
      summary: `Обновлены неподтверждённые поля профиля (источники: ${deepSearch.summary.sourcesChecked.join(', ')})`,
      payload: {
        sourcesChecked: deepSearch.summary.sourcesChecked,
        websitePagesRead: deepSearch.summary.websitePagesRead,
        searchSnippetsRead: deepSearch.summary.searchSnippetsRead,
        llmProvider: deepSearch.summary.llmProvider,
      },
    },
  ]);

  const workspace = await repository.getWorkspaceByUserId(user.id);
  recordDomainEvent('business_profile', 'enrich', 'ok');
  options?.onProgress?.({ type: 'profile_ready', workspace });
  return workspace;
}

export async function verifyMyBusinessProfileFields(
  authHeader: string | undefined,
  input: VerifyBusinessProfileFieldsRequest,
): Promise<BusinessWorkspaceResponse> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const existing = await repository.findProfileByOwnerUserId(user.id);

  if (!existing) {
    recordDomainEvent('business_profile', 'verify_fields', 'not_found');
    throw profileNotFoundError();
  }

  const nowIso = new Date().toISOString();
  const patch: UpdateProfilePatch = {};
  const interactions: CreateInteractionRecordInput[] = [];

  if (input.companyName !== undefined && input.companyName !== existing.companyName) {
    patch.companyName = input.companyName;
    interactions.push({
      businessProfileId: existing.id,
      userId: user.id,
      actionType: 'field_corrected',
      summary: `Название компании обновлено на «${input.companyName}»`,
      payload: {
        field: 'companyName',
        previousValue: existing.companyName,
        nextValue: input.companyName,
      },
    });
  }

  if (input.customerTrack !== undefined && input.customerTrack !== existing.customerTrack) {
    patch.customerTrack = input.customerTrack;
    interactions.push({
      businessProfileId: existing.id,
      userId: user.id,
      actionType: 'field_corrected',
      summary: `Обновлён трек заказчика: ${input.customerTrack}`,
      payload: {
        field: 'customerTrack',
        previousValue: existing.customerTrack,
        nextValue: input.customerTrack,
      },
    });
  }

  for (const update of input.scalarUpdates ?? []) {
    const current = existing[update.field];
    const nextValue =
      update.value !== undefined
        ? update.value === null || update.value.trim() === ''
          ? null
          : update.value.trim()
        : current.value;
    const isCorrect = update.action === 'correct';
    const nextField: TrackedStringField = {
      value: nextValue,
      source: isCorrect ? 'user_input' : current.source,
      status: isCorrect ? 'corrected' : 'confirmed',
      updatedAt: nowIso,
    };

    patch[update.field] = nextField;
    interactions.push({
      businessProfileId: existing.id,
      userId: user.id,
      actionType: isCorrect ? 'field_corrected' : 'field_confirmed',
      summary: isCorrect
        ? `Исправлено поле «${SCALAR_FIELD_LABELS[update.field]}»`
        : `Подтверждено поле «${SCALAR_FIELD_LABELS[update.field]}»`,
      payload: {
        field: update.field,
        previousValue: current.value,
        nextValue,
      },
    });
  }

  for (const update of input.listUpdates ?? []) {
    const current = existing[update.field];
    const nextValue =
      update.value !== undefined
        ? Array.from(new Set(update.value.map((item) => item.trim()).filter(Boolean)))
        : current.value;
    const isCorrect = update.action === 'correct';
    const nextField: TrackedStringListField = {
      value: nextValue,
      source: isCorrect ? 'user_input' : current.source,
      status: isCorrect ? 'corrected' : 'confirmed',
      updatedAt: nowIso,
    };

    patch[update.field] = nextField;
    interactions.push({
      businessProfileId: existing.id,
      userId: user.id,
      actionType: isCorrect ? 'field_corrected' : 'field_confirmed',
      summary: isCorrect
        ? `Исправлено поле «${LIST_FIELD_LABELS[update.field]}»`
        : `Подтверждено поле «${LIST_FIELD_LABELS[update.field]}»`,
      payload: {
        field: update.field,
        previousValue: current.value,
        nextValue,
      },
    });
  }

  if (Object.keys(patch).length > 0) {
    const updatedProfile = await repository.updateProfile(existing.id, patch);
    if (patch.companyName && updatedProfile.organizationId) {
      await syncOrganizationDetails(updatedProfile.organizationId, {
        displayName: updatedProfile.companyName,
      });
    }
  }
  if (interactions.length > 0) {
    await repository.appendInteractions(interactions);
  }

  recordDomainEvent('business_profile', 'verify_fields', 'ok');
  return repository.getWorkspaceByUserId(user.id);
}

export async function upsertMyAdaptiveContext(
  authHeader: string | undefined,
  input: UpsertAdaptiveContextRequest,
): Promise<BusinessWorkspaceResponse> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const existing = await repository.findProfileByOwnerUserId(user.id);

  if (!existing) {
    recordDomainEvent('business_profile', 'adaptive_context', 'not_found');
    throw profileNotFoundError();
  }

  const patch: UpdateProfilePatch = {};
  if (input.employeeRange !== undefined) {
    patch.employeeRange = input.employeeRange;
  }
  if (input.locationsCount !== undefined) {
    patch.locationsCount = input.locationsCount;
  }
  if (Object.keys(patch).length > 0) {
    const updatedProfile = await repository.updateProfile(existing.id, patch);
    if (patch.companyName && updatedProfile.organizationId) {
      await syncOrganizationDetails(updatedProfile.organizationId, {
        displayName: updatedProfile.companyName,
      });
    }
  }

  if (input.representativePosition !== undefined) {
    const normalizedPosition = input.representativePosition?.trim() || null;
    await repository.updateMemberPosition(existing.id, user.id, normalizedPosition);
  }

  if (input.systems !== undefined) {
    await repository.replaceSystems(
      existing.id,
      input.systems.map((sys) => ({
        name: sys.name.trim(),
        category: sys.category,
        usageStatus: sys.usageStatus,
        purpose: sys.purpose?.trim() || null,
      })),
    );
  }

  await repository.appendInteractions([
    {
      businessProfileId: existing.id,
      userId: user.id,
      actionType: 'adaptive_context_saved',
      summary: 'Обновлён адаптивный контекст бизнеса (масштаб, роль, ИТ-системы)',
      payload: {
        employeeRange: input.employeeRange,
        locationsCount: input.locationsCount,
        representativePosition: input.representativePosition,
        systemsCount: input.systems?.length,
      },
    },
  ]);

  recordDomainEvent('business_profile', 'adaptive_context', 'ok');
  return repository.getWorkspaceByUserId(user.id);
}

export async function listMyBusinessRequests(
  authHeader: string | undefined,
): Promise<{ requests: BusinessRequest[] }> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const existing = await repository.findProfileByOwnerUserId(user.id);

  if (!existing) {
    recordDomainEvent('business_profile', 'list_requests', 'ok');
    return { requests: [] };
  }

  const requests = await repository.listRequestsByProfileId(existing.id);
  recordDomainEvent('business_profile', 'list_requests', 'ok');
  return { requests };
}

export async function createMyBusinessRequest(
  authHeader: string | undefined,
  input: CreateBusinessRequestInput,
): Promise<BusinessRequest> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const existing = await repository.findProfileByOwnerUserId(user.id);

  if (!existing) {
    recordDomainEvent('business_profile', 'create_request', 'not_found');
    throw profileNotFoundError();
  }

  const created = await repository.createRequest({
    businessProfileId: existing.id,
    createdByUserId: user.id,
    rawQuery: input.rawQuery.trim(),
    requestType: input.requestType,
    desiredOutcome: input.desiredOutcome?.trim() || null,
    status: 'draft',
  });

  await repository.appendInteractions([
    {
      businessProfileId: existing.id,
      userId: user.id,
      businessRequestId: created.id,
      actionType: 'request_created',
      summary: `Создано новое бизнес-обращение (${created.requestType})`,
      payload: {
        requestType: created.requestType,
        hasDesiredOutcome: Boolean(created.desiredOutcome),
      },
    },
  ]);

  recordDomainEvent('business_profile', 'create_request', 'ok');
  return created;
}

const DEFAULT_MIME_BY_EXTENSION: Record<(typeof SUPPORTED_DOCUMENT_EXTENSIONS)[number], string> = {
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeOriginalFilename(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? rawName;
  let withoutControl = '';
  for (let i = 0; i < base.length; i++) {
    const code = base.charCodeAt(i);
    if (code > 0x1f && code !== 0x7f) {
      withoutControl += base[i];
    }
  }
  const cleaned = withoutControl.trim().slice(0, 255);
  return cleaned || 'document.txt';
}

function getSupportedExtension(
  filename: string,
): (typeof SUPPORTED_DOCUMENT_EXTENSIONS)[number] | null {
  const dotIdx = filename.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === filename.length - 1) {
    return null;
  }
  const ext = filename.slice(dotIdx).toLowerCase();
  return (SUPPORTED_DOCUMENT_EXTENSIONS as readonly string[]).includes(ext)
    ? (ext as (typeof SUPPORTED_DOCUMENT_EXTENSIONS)[number])
    : null;
}

export interface UploadBusinessDocumentInput {
  file: File;
  kind?: string;
  businessRequestId?: string;
}

export interface DownloadedBusinessDocument {
  document: StoredBusinessDocument;
  body: Uint8Array;
  contentType: string;
}

export async function uploadMyBusinessDocument(
  authHeader: string | undefined,
  input: UploadBusinessDocumentInput,
): Promise<BusinessDocument> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const profile = await repository.findProfileByOwnerUserId(user.id);

  if (!profile) {
    recordDomainEvent('business_profile', 'upload_document', 'not_found');
    throw profileNotFoundError();
  }

  const originalName = sanitizeOriginalFilename(input.file.name || 'document');
  const extension = getSupportedExtension(originalName);
  if (!extension) {
    recordDomainEvent('business_profile', 'upload_document', 'unsupported_type');
    throw new AppError(
      'UNSUPPORTED_DOCUMENT_TYPE',
      `Неподдерживаемый тип документа. Разрешены: ${SUPPORTED_DOCUMENT_EXTENSIONS.join(', ')}`,
      400,
    );
  }

  if (input.file.size > MAX_BUSINESS_DOCUMENT_BYTES) {
    recordDomainEvent('business_profile', 'upload_document', 'too_large');
    throw new AppError(
      'DOCUMENT_TOO_LARGE',
      'Размер документа превышает максимально допустимые 10 МБ',
      400,
    );
  }

  let kind: BusinessDocumentKind = 'other';
  if (input.kind && input.kind.trim().length > 0) {
    const parsedKind = BusinessDocumentKindSchema.safeParse(input.kind.trim());
    if (!parsedKind.success) {
      throw new AppError('VALIDATION_ERROR', 'Некорректный тип документа (kind)', 400);
    }
    kind = parsedKind.data;
  }

  let resolvedRequestId: string | null = null;
  if (input.businessRequestId && input.businessRequestId.trim().length > 0) {
    const candidateId = input.businessRequestId.trim();
    if (!UUID_RE.test(candidateId)) {
      throw new AppError('VALIDATION_ERROR', 'Некорректный идентификатор обращения', 400);
    }
    const targetRequest = await repository.findRequestById(candidateId);
    if (!targetRequest || targetRequest.businessProfileId !== profile.id) {
      throw new AppError('BUSINESS_REQUEST_NOT_FOUND', 'Указанное обращение не найдено', 404);
    }
    resolvedRequestId = targetRequest.id;
  }

  const bytes = new Uint8Array(await input.file.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new AppError('EMPTY_DOCUMENT', 'Файл не содержит данных', 400);
  }
  if (bytes.byteLength > MAX_BUSINESS_DOCUMENT_BYTES) {
    recordDomainEvent('business_profile', 'upload_document', 'too_large');
    throw new AppError(
      'DOCUMENT_TOO_LARGE',
      'Размер документа превышает максимально допустимые 10 МБ',
      400,
    );
  }

  const mimeType =
    input.file.type && input.file.type.trim().length > 0
      ? input.file.type.trim()
      : DEFAULT_MIME_BY_EXTENSION[extension];

  const extraction = extractDocumentText(originalName, mimeType, bytes);
  const documentId = randomUUID();
  const storageKey = `business-profiles/${profile.id}/documents/${documentId}${extension}`;

  const putResult = await objectStorage.putObject({
    key: storageKey,
    body: bytes,
    contentType: mimeType,
  });

  let created: BusinessDocument;
  try {
    created = await repository.createDocument({
      id: documentId,
      businessProfileId: profile.id,
      businessRequestId: resolvedRequestId,
      uploadedByUserId: user.id,
      kind,
      originalName,
      mimeType,
      sizeBytes: putResult.sizeBytes,
      storageBucket: putResult.bucket,
      storageKey: putResult.key,
      extractedText: extraction.text,
      extractedCharCount: extraction.charCount,
      extractionStatus: extraction.status,
    });
  } catch (err) {
    await objectStorage.deleteObject(storageKey).catch(() => undefined);
    throw err;
  }

  await repository.appendInteractions([
    {
      businessProfileId: profile.id,
      userId: user.id,
      businessRequestId: resolvedRequestId,
      actionType: 'document_uploaded',
      summary: `Загружен документ «${created.originalName}» (${created.kind})`,
      payload: {
        documentId: created.id,
        originalName: created.originalName,
        kind: created.kind,
        sizeBytes: created.sizeBytes,
        extractionStatus: created.extractionStatus,
        extractedCharCount: created.extractedCharCount,
      },
    },
  ]);

  recordDomainEvent('business_profile', 'upload_document', 'ok');
  return created;
}

export async function downloadMyBusinessDocument(
  authHeader: string | undefined,
  documentId: string,
): Promise<DownloadedBusinessDocument> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const profile = await repository.findProfileByOwnerUserId(user.id);

  if (!profile) {
    recordDomainEvent('business_profile', 'download_document', 'not_found');
    throw profileNotFoundError();
  }

  const doc = await repository.findDocumentById(documentId);
  if (!doc || doc.businessProfileId !== profile.id) {
    recordDomainEvent('business_profile', 'download_document', 'not_found');
    throw new AppError('DOCUMENT_NOT_FOUND', 'Документ не найден', 404);
  }

  const stored = await objectStorage.getObject(doc.storageKey);
  if (!stored) {
    recordDomainEvent('business_profile', 'download_document', 'missing_object');
    throw new AppError(
      'DOCUMENT_CONTENT_MISSING',
      'Файл документа не найден в объектном хранилище',
      404,
    );
  }

  recordDomainEvent('business_profile', 'download_document', 'ok');
  return {
    document: doc,
    body: stored.body,
    contentType: doc.mimeType || stored.contentType,
  };
}

export async function deleteMyBusinessDocument(
  authHeader: string | undefined,
  documentId: string,
): Promise<DeleteBusinessDocumentResponse> {
  const user = await requireCustomer(authHeader);
  const repository = getBusinessProfileRepository();
  const profile = await repository.findProfileByOwnerUserId(user.id);

  if (!profile) {
    recordDomainEvent('business_profile', 'delete_document', 'not_found');
    throw profileNotFoundError();
  }

  const doc = await repository.findDocumentById(documentId);
  if (!doc || doc.businessProfileId !== profile.id) {
    recordDomainEvent('business_profile', 'delete_document', 'not_found');
    throw new AppError('DOCUMENT_NOT_FOUND', 'Документ не найден', 404);
  }

  await objectStorage.deleteObject(doc.storageKey);
  await repository.deleteDocument(doc.id);

  await repository.appendInteractions([
    {
      businessProfileId: profile.id,
      userId: user.id,
      businessRequestId: doc.businessRequestId,
      actionType: 'document_deleted',
      summary: `Удалён документ «${doc.originalName}»`,
      payload: {
        documentId: doc.id,
        originalName: doc.originalName,
        kind: doc.kind,
      },
    },
  ]);

  recordDomainEvent('business_profile', 'delete_document', 'ok');
  return { deletedId: doc.id };
}

export interface DiagnosticProfileDocument {
  id: string;
  businessProfileId: string;
  businessRequestId: string | null;
  kind: BusinessDocumentKind;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  extractedText: string | null;
  extractedCharCount: number;
  extractionStatus: BusinessDocument['extractionStatus'];
  createdAt: string;
}

/**
 * Public facade for the upcoming diagnostic module to consume uploaded customer ТЗ &
 * process documents across module boundaries without deep-importing internals.
 */
export async function listProfileDocumentsForDiagnostic(
  userId: string,
  businessRequestId?: string,
): Promise<DiagnosticProfileDocument[]> {
  const repository = getBusinessProfileRepository();
  const profile = await repository.findProfileByOwnerUserId(userId);
  if (!profile) {
    return [];
  }

  const docs = await repository.listDocumentsByProfileId(profile.id, businessRequestId);
  return docs.map((doc) => ({
    id: doc.id,
    businessProfileId: doc.businessProfileId,
    businessRequestId: doc.businessRequestId,
    kind: doc.kind,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    extractedText: doc.extractedText,
    extractedCharCount: doc.extractedCharCount,
    extractionStatus: doc.extractionStatus,
    createdAt: doc.createdAt,
  }));
}

export interface DiagnosticCustomerWorkspace {
  user: CustomerAuthUser;
  workspace: Omit<BusinessWorkspaceResponse, 'profile'> & { profile: BusinessProfile };
}

export async function getCustomerWorkspaceForDiagnostic(
  authHeader: string | undefined,
): Promise<DiagnosticCustomerWorkspace> {
  const user = await requireCustomer(authHeader);
  const workspace = await getBusinessProfileRepository().getWorkspaceByUserId(user.id);
  if (!workspace.profile) {
    throw profileNotFoundError();
  }
  return {
    user,
    workspace: {
      ...workspace,
      profile: workspace.profile,
    },
  };
}

export interface EnsureDiagnosticBusinessRequestInput {
  userId: string;
  profileId: string;
  businessRequestId?: string;
  sourceProjectId?: string | null;
  preselectedContractorId?: string | null;
  requestType: RequestType;
  rawQuery: string;
}

export async function ensureDiagnosticBusinessRequest(
  input: EnsureDiagnosticBusinessRequestInput,
): Promise<BusinessRequest> {
  const repository = getBusinessProfileRepository();

  if (input.businessRequestId) {
    const existing = await repository.findRequestById(input.businessRequestId);
    if (!existing || existing.businessProfileId !== input.profileId) {
      throw new AppError('BUSINESS_REQUEST_NOT_FOUND', 'Указанное обращение не найдено', 404);
    }
    const patch: UpdateBusinessRequestPatch = {
      status: 'diagnosing',
      ...(input.sourceProjectId !== undefined ? { sourceProjectId: input.sourceProjectId } : {}),
      ...(input.preselectedContractorId !== undefined
        ? { preselectedContractorId: input.preselectedContractorId }
        : {}),
    };
    const updated = await repository.updateRequest(existing.id, patch);
    return updated ?? { ...existing, ...patch };
  }

  return createDiagnosticRequest(input, 'diagnosing');
}

export function createDeferredDiagnosticRequest(
  input: Omit<EnsureDiagnosticBusinessRequestInput, 'businessRequestId'>,
): Promise<BusinessRequest> {
  return createDiagnosticRequest(input, 'draft');
}

async function createDiagnosticRequest(
  input: EnsureDiagnosticBusinessRequestInput,
  status: 'draft' | 'diagnosing',
): Promise<BusinessRequest> {
  const repository = getBusinessProfileRepository();
  const created = await repository.createRequest({
    businessProfileId: input.profileId,
    createdByUserId: input.userId,
    sourceProjectId: input.sourceProjectId ?? null,
    preselectedContractorId: input.preselectedContractorId ?? null,
    rawQuery: input.rawQuery,
    requestType: input.requestType,
    desiredOutcome: null,
    status,
  });

  await repository.appendInteractions([
    {
      businessProfileId: input.profileId,
      userId: input.userId,
      businessRequestId: created.id,
      actionType: 'request_created',
      summary:
        status === 'draft'
          ? 'Отложенная задача сохранена в черновики'
          : `Создано обращение для диагностики (${created.requestType})`,
      payload: {
        requestType: created.requestType,
        source: 'diagnostic',
      },
    },
  ]);

  return created;
}

export interface DiscoveredBusinessSystemInput {
  name: string;
  category: SystemCategory;
  usageStatus?: SystemUsageStatus;
  purpose?: string | null;
}

export async function applyStage6ProfileDraftEdits(
  userId: string,
  edits: {
    companyName?: string;
    website?: string | null;
    businessDescription?: string | null;
    industry?: string | null;
    activities?: string[];
    employeeRange?: EmployeeRange | null;
    systems?: DiscoveredBusinessSystemInput[];
  },
): Promise<BusinessProfile> {
  const repository = getBusinessProfileRepository();
  const { profile, systems } = await repository.getWorkspaceByUserId(userId);
  if (!profile) throw profileNotFoundError();

  const patch: UpdateProfilePatch = {};
  const confirmed = {
    source: 'user_input',
    status: 'confirmed',
    updatedAt: new Date().toISOString(),
  } as const;
  if (edits.companyName !== undefined) patch.companyName = edits.companyName.trim();
  if (edits.website !== undefined) {
    const website = edits.website?.trim();
    patch.website = website
      ? (await validateSafePublicUrl(website, { skipDnsLookup: true })).toString()
      : null;
  }
  for (const key of ['industry', 'businessDescription'] as const) {
    if (edits[key] !== undefined) patch[key] = { ...confirmed, value: edits[key]?.trim() || null };
  }
  if (edits.activities !== undefined) patch.activities = { ...confirmed, value: edits.activities };
  if (edits.employeeRange !== undefined) patch.employeeRange = edits.employeeRange;

  const updated = Object.keys(patch).length
    ? await repository.updateProfile(profile.id, patch)
    : profile;
  if (patch.companyName && updated.organizationId) {
    await syncOrganizationDetails(updated.organizationId, {
      displayName: updated.companyName,
    });
  }
  if (edits.systems !== undefined) {
    await repository.replaceSystems(
      profile.id,
      edits.systems.map((system) => ({
        ...system,
        usageStatus: system.usageStatus ?? 'active',
        purpose:
          system.purpose ?? systems.find((item) => item.name === system.name)?.purpose ?? null,
      })),
    );
  }
  return updated;
}

export type DiagnosticInteractionActionType = Extract<
  InteractionHistoryItem['actionType'],
  | 'diagnostic_started'
  | 'diagnostic_answer_recorded'
  | 'diagnostic_problem_confirmed'
  | 'diagnostic_problem_corrected'
  | 'tz_approved'
  | 'diagnostic_completed'
>;

export interface SyncDiagnosticOutcomeInput {
  userId: string;
  profileId: string;
  businessRequestId: string;
  actionType: DiagnosticInteractionActionType;
  summary: string;
  payload: Record<string, unknown>;
  requestPatch?: UpdateBusinessRequestPatch;
  discoveredEmployeeRange?: EmployeeRange | null;
  discoveredIndustry?: string | null;
  discoveredSystems?: DiscoveredBusinessSystemInput[];
  extraInteractions?: Array<{
    actionType: DiagnosticInteractionActionType;
    summary: string;
    payload: Record<string, unknown>;
  }>;
}

export async function syncDiagnosticOutcomeToBusinessProfile(
  input: SyncDiagnosticOutcomeInput,
): Promise<void> {
  const repository = getBusinessProfileRepository();
  const nowIso = new Date().toISOString();

  if (input.discoveredEmployeeRange || input.discoveredIndustry) {
    const profile = await repository.findProfileByOwnerUserId(input.userId);
    if (profile && profile.id === input.profileId) {
      const profilePatch: UpdateProfilePatch = {};

      if (input.discoveredEmployeeRange && !profile.employeeRange) {
        profilePatch.employeeRange = input.discoveredEmployeeRange;
      }

      if (input.discoveredIndustry && input.discoveredIndustry.trim().length > 0) {
        const currentIndustry = profile.industry;
        const canUpdateIndustry =
          !currentIndustry.value ||
          currentIndustry.value.trim().length === 0 ||
          currentIndustry.status === 'unconfirmed';
        if (canUpdateIndustry && currentIndustry.value !== input.discoveredIndustry.trim()) {
          profilePatch.industry = {
            value: input.discoveredIndustry.trim(),
            source: 'diagnostic',
            status: 'unconfirmed',
            updatedAt: nowIso,
          };
        }
      }

      if (Object.keys(profilePatch).length > 0) {
        await repository.updateProfile(profile.id, profilePatch);
      }
    }
  }

  if (input.discoveredSystems && input.discoveredSystems.length > 0) {
    const workspace = await repository.getWorkspaceByUserId(input.userId);
    if (workspace.profile && workspace.profile.id === input.profileId) {
      const existingByName = new Map(
        workspace.systems.map((sys) => [sys.name.trim().toLowerCase(), sys]),
      );
      const merged: ReplaceSystemInput[] = workspace.systems.map((sys) => ({
        name: sys.name,
        category: sys.category,
        usageStatus: sys.usageStatus,
        purpose: sys.purpose,
      }));

      let hasNewSystems = false;
      for (const candidate of input.discoveredSystems) {
        const normalizedName = candidate.name.trim();
        if (!normalizedName) continue;
        const key = normalizedName.toLowerCase();
        if (!existingByName.has(key) && merged.length < 30) {
          existingByName.set(key, {
            id: '',
            businessProfileId: input.profileId,
            name: normalizedName,
            category: candidate.category,
            usageStatus: candidate.usageStatus ?? 'active',
            purpose: candidate.purpose ?? null,
            updatedAt: nowIso,
          });
          merged.push({
            name: normalizedName,
            category: candidate.category,
            usageStatus: candidate.usageStatus ?? 'active',
            purpose: candidate.purpose ?? 'Выявлено в ходе диагностики',
          });
          hasNewSystems = true;
        }
      }

      if (hasNewSystems) {
        await repository.replaceSystems(input.profileId, merged);
      }
    }
  }

  if (input.requestPatch && Object.keys(input.requestPatch).length > 0) {
    await repository.updateRequest(input.businessRequestId, input.requestPatch);
  }

  const interactions: CreateInteractionRecordInput[] = [
    {
      businessProfileId: input.profileId,
      userId: input.userId,
      businessRequestId: input.businessRequestId,
      actionType: input.actionType,
      summary: input.summary,
      payload: input.payload,
    },
    ...(input.extraInteractions ?? []).map((extra) => ({
      businessProfileId: input.profileId,
      userId: input.userId,
      businessRequestId: input.businessRequestId,
      actionType: extra.actionType,
      summary: extra.summary,
      payload: extra.payload,
    })),
  ];

  await repository.appendInteractions(interactions);
}

export interface EnsureCustomerBusinessProfileForRoleActivationInput {
  userId: string;
  fullName: string;
  phone?: string | null;
  companyName: string;
  website?: string | null;
  businessDescription?: string | null;
  industry?: string | null;
  position?: string | null;
  inn?: string | null;
  preferredOrganizationId?: string | null;
}

/**
 * FLOW 08 Section 2: provisions or links a BusinessProfile & Organization when an existing
 * user activates the customer role from the role switcher without requiring full re-onboarding.
 */
export async function ensureCustomerBusinessProfileForRoleActivation(
  input: EnsureCustomerBusinessProfileForRoleActivationInput,
): Promise<BusinessProfile> {
  const repository = getBusinessProfileRepository();
  const nowIso = new Date().toISOString();

  const trimmedInn = input.inn?.trim() || null;
  const parsedInn = trimmedInn ? parseRussianInn(trimmedInn) : null;
  if (parsedInn && !parsedInn.valid) {
    throw new AppError('INVALID_INN', parsedInn.error ?? 'Некорректный ИНН', 400);
  }

  const trimmedWebsite = input.website?.trim() || null;
  let validatedWebsite: string | null = null;
  if (trimmedWebsite) {
    validatedWebsite = (
      await validateSafePublicUrl(trimmedWebsite, { skipDnsLookup: true })
    ).toString();
  }

  const existing = await repository.findProfileByOwnerUserId(input.userId);
  const companyName = input.companyName.trim() || existing?.companyName || 'Компания заказчика';
  const trimmedDescription = input.businessDescription?.trim() || null;
  const trimmedIndustry = input.industry?.trim() || null;
  const trimmedPosition = input.position?.trim() || null;

  let profile: BusinessProfile;
  if (existing) {
    const patch: UpdateProfilePatch = {};
    if (companyName !== existing.companyName) {
      patch.companyName = companyName;
    }
    if (parsedInn?.valid && parsedInn.normalized !== existing.inn) {
      patch.inn = parsedInn.normalized;
      patch.legalEntityType = parsedInn.legalEntityType;
    }
    if (validatedWebsite && !existing.website) {
      patch.website = validatedWebsite;
    }
    if (trimmedDescription && !existing.businessDescription.value) {
      patch.businessDescription = {
        value: trimmedDescription,
        source: 'user_input',
        status: 'confirmed',
        updatedAt: nowIso,
      };
    }
    if (trimmedIndustry && !existing.industry.value) {
      patch.industry = {
        value: trimmedIndustry,
        source: 'user_input',
        status: 'confirmed',
        updatedAt: nowIso,
      };
    }
    profile =
      Object.keys(patch).length > 0 ? await repository.updateProfile(existing.id, patch) : existing;
  } else {
    profile = await repository.upsertProfileWithOwner({
      ownerUserId: input.userId,
      organizationId: input.preferredOrganizationId ?? null,
      customerTrack: 'knows_problem',
      companyName,
      inn: parsedInn?.valid ? parsedInn.normalized : null,
      legalEntityType: parsedInn?.valid ? parsedInn.legalEntityType : null,
      website: validatedWebsite,
      industry: trimmedIndustry
        ? { value: trimmedIndustry, source: 'user_input', status: 'confirmed', updatedAt: nowIso }
        : emptyScalarField(nowIso),
      businessDescription: trimmedDescription
        ? {
            value: trimmedDescription,
            source: 'user_input',
            status: 'confirmed',
            updatedAt: nowIso,
          }
        : emptyScalarField(nowIso),
      businessModel: emptyScalarField(nowIso),
      activities: emptyListField(nowIso),
      productsAndServices: emptyListField(nowIso),
      clientCategories: emptyListField(nowIso),
      geography: emptyScalarField(nowIso),
      lastDeepSearch: null,
      ownerPosition: trimmedPosition,
    });
  }

  const organization = await ensureOrganizationForCustomerProfile({
    userId: input.userId,
    fullName: input.fullName,
    phone: input.phone ?? null,
    businessProfileId: profile.id,
    companyName: profile.companyName,
    inn: profile.inn ?? parsedInn?.normalized ?? null,
    position: trimmedPosition,
    preferredOrganizationId: input.preferredOrganizationId ?? profile.organizationId ?? null,
  });

  if (profile.organizationId !== organization.id) {
    profile = await repository.updateProfile(profile.id, { organizationId: organization.id });
  }

  recordDomainEvent('business_profile', 'role_activation_provision', 'ok');
  return profile;
}

const COMPANY_SCALE_RANGES: Record<Exclude<CustomerCompanyContext['scale'], ''>, EmployeeRange> = {
  'До 10 человек': '2-10',
  '11–50 человек': '11-50',
  '51–250 человек': '51-250',
  'Более 250 человек': '251+',
};

export function toCustomerCompanyScale(
  range: EmployeeRange | null,
): CustomerCompanyContext['scale'] {
  switch (range) {
    case null:
      return '';
    case '1':
    case '2-10':
      return 'До 10 человек';
    case '11-50':
      return '11–50 человек';
    case '51-200':
    case '51-250':
      return '51–250 человек';
    default:
      return 'Более 250 человек';
  }
}

export async function updateMyCustomerCompany(
  authHeader: string | undefined,
  input: Partial<CustomerCompanyContext>,
): Promise<BusinessWorkspaceResponse> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  await applyStage6ProfileDraftEdits(user.id, {
    companyName: input.company === undefined ? undefined : input.company || 'Компания заказчика',
    website: input.website,
    industry: input.industry,
    businessDescription: input.business,
    activities: input.areas,
    employeeRange:
      input.scale === undefined
        ? undefined
        : input.scale
          ? COMPANY_SCALE_RANGES[input.scale]
          : null,
    systems:
      input.software === undefined
        ? undefined
        : [
            ...new Set(
              input.software
                .split(/[,;\n]/)
                .map((name) => name.trim())
                .filter(Boolean),
            ),
          ]
            .slice(0, 30)
            .map((name) => {
              const existing = workspace.systems.find((item) => item.name === name);
              return {
                name,
                category: existing?.category ?? 'other',
                usageStatus: existing?.usageStatus,
              };
            }),
  });
  recordDomainEvent('business_profile', 'update_company', 'ok');
  return getMyBusinessWorkspace(authHeader);
}

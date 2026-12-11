import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import {
  type AuthUser,
  type BusinessRequest,
  type BusinessWorkspaceResponse,
  type CompleteCustomerOnboardingRequest,
  type CreateBusinessRequestInput,
  type EnrichBusinessProfileRequest,
  parseRussianInn,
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
  type UpdateProfilePatch,
} from './business-profile.repository';
import {
  assertDeepSearchQuota,
  type DeepSearchOutput,
  runAgenticCompanyDeepSearch,
  validateSafePublicUrl,
} from './deep-search';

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
    input.inn || normalizedWebsiteInput || normalizedInitialQuery,
  );

  let deepSearch: DeepSearchOutput | null = null;
  if (shouldRunDeepSearch) {
    assertDeepSearchQuota(user.id);
    deepSearch = await runAgenticCompanyDeepSearch({
      companyName: input.companyName?.trim() || undefined,
      inn: input.inn,
      website: validatedWebsiteUrl?.toString(),
      descriptionHint:
        normalizedInitialQuery ?? user.customerProfile.businessDescription ?? undefined,
    });
  }

  const resolvedCompanyName =
    input.companyName?.trim() ||
    deepSearch?.companyName ||
    user.customerProfile.companyName?.trim() ||
    'Компания заказчика';

  const profile = await repository.upsertProfileWithOwner({
    ownerUserId: user.id,
    customerTrack: input.customerTrack,
    companyName: resolvedCompanyName,
    inn: parsedInn?.valid ? parsedInn.normalized : null,
    legalEntityType: parsedInn?.valid ? parsedInn.legalEntityType : null,
    website: deepSearch?.website ?? validatedWebsiteUrl?.toString() ?? null,
    industry: deepSearch?.industry ?? emptyScalarField(nowIso),
    businessDescription: deepSearch?.businessDescription ?? emptyScalarField(nowIso),
    businessModel: deepSearch?.businessModel ?? emptyScalarField(nowIso),
    activities: deepSearch?.activities ?? emptyListField(nowIso),
    productsAndServices: deepSearch?.productsAndServices ?? emptyListField(nowIso),
    clientCategories: deepSearch?.clientCategories ?? emptyListField(nowIso),
    geography: deepSearch?.geography ?? emptyScalarField(nowIso),
    lastDeepSearch: deepSearch?.summary ?? null,
    ownerPosition: user.customerProfile.position ?? null,
  });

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
      requestType: input.requestType ?? 'knows_problem',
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
): Promise<BusinessWorkspaceResponse> {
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

  const deepSearch = await runAgenticCompanyDeepSearch({
    companyName: input.companyName?.trim() || existing.companyName,
    inn: effectiveInn,
    website: validatedWebsiteUrl?.toString(),
    descriptionHint: input.descriptionHint?.trim() || undefined,
  });

  const parsedInn = effectiveInn ? parseRussianInn(effectiveInn) : null;

  const patch: UpdateProfilePatch = {
    ...(input.companyName?.trim() ? { companyName: input.companyName.trim() } : {}),
    ...(parsedInn?.valid
      ? { inn: parsedInn.normalized, legalEntityType: parsedInn.legalEntityType }
      : {}),
    ...(input.website !== undefined ? { website: validatedWebsiteUrl?.toString() ?? null } : {}),
    industry: mergeScalarField(existing.industry, deepSearch.industry),
    businessDescription: mergeScalarField(
      existing.businessDescription,
      deepSearch.businessDescription,
    ),
    businessModel: mergeScalarField(existing.businessModel, deepSearch.businessModel),
    activities: mergeListField(existing.activities, deepSearch.activities),
    productsAndServices: mergeListField(
      existing.productsAndServices,
      deepSearch.productsAndServices,
    ),
    clientCategories: mergeListField(existing.clientCategories, deepSearch.clientCategories),
    geography: mergeScalarField(existing.geography, deepSearch.geography),
    lastDeepSearch: deepSearch.summary,
  };

  await repository.updateProfile(existing.id, patch);

  await repository.appendInteractions([
    {
      businessProfileId: existing.id,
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

  recordDomainEvent('business_profile', 'enrich', 'ok');
  return repository.getWorkspaceByUserId(user.id);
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
    await repository.updateProfile(existing.id, patch);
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
    await repository.updateProfile(existing.id, patch);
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

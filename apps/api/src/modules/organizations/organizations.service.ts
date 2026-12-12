import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import {
  type CounterpartyIdentity,
  evaluateCounterpartySelfConflict,
  type MyOrganizationContextItem,
  normalizeCounterpartyInn,
  type Organization,
  type OrganizationInvitation,
  type OrganizationMember,
  type OrganizationMemberRole,
  type SelfConflictCheckResult,
} from '@app/shared';
import {
  getOrganizationsRepository,
  type UpdateOrganizationPatch,
} from './organizations.repository';

export interface EnsureCustomerOrganizationInput {
  userId: string;
  fullName: string;
  phone?: string | null;
  businessProfileId: string;
  companyName: string;
  inn?: string | null;
  position?: string | null;
  preferredOrganizationId?: string | null;
}

export interface EnsureContractorOrganizationInput {
  userId: string;
  fullName: string;
  phone?: string | null;
  contractorProfileId: string;
  displayName: string;
  legalName?: string | null;
  inn?: string | null;
  position?: string | null;
  preferredOrganizationId?: string | null;
}

export interface CustomerCounterpartyLookupInput {
  userId: string;
  businessProfileId?: string | null;
  organizationId?: string | null;
  inn?: string | null;
}

export interface ContractorCounterpartyLookupInput {
  contractorId: string;
  ownerUserId?: string | null;
  organizationId?: string | null;
  inn?: string | null;
}

export interface CounterpartySelfDealingInput {
  customer: CustomerCounterpartyLookupInput;
  contractor: ContractorCounterpartyLookupInput;
}

export async function ensureOrganizationForCustomerProfile(
  input: EnsureCustomerOrganizationInput,
): Promise<Organization> {
  const repo = getOrganizationsRepository();
  const normalizedInn = normalizeCounterpartyInn(input.inn);
  const displayName = input.companyName.trim() || 'Компания заказчика';

  let candidate: Organization | null = null;

  if (input.preferredOrganizationId) {
    const preferred = await repo.findById(input.preferredOrganizationId);
    if (
      preferred &&
      (!preferred.customerProfileId || preferred.customerProfileId === input.businessProfileId)
    ) {
      candidate = preferred;
    }
  }

  if (!candidate) {
    candidate = await repo.findByCustomerProfileId(input.businessProfileId);
  }

  if (!candidate) {
    const contexts = await repo.listActiveContextsByUserId(input.userId);
    const matchingOwner = contexts.find(
      ({ organization, membership }) =>
        membership.role === 'owner' &&
        (!organization.customerProfileId ||
          organization.customerProfileId === input.businessProfileId) &&
        (!normalizedInn || !organization.inn || organization.inn === normalizedInn),
    );
    candidate = matchingOwner?.organization ?? null;
  }

  if (candidate) {
    const patch: UpdateOrganizationPatch = {
      customerProfileId: input.businessProfileId,
      displayName: displayName || candidate.displayName,
    };
    if (normalizedInn) {
      patch.inn = normalizedInn;
    }

    const updated = (await repo.updateOrganization(candidate.id, patch)) ?? candidate;
    const existingMember = await repo.findMember(updated.id, input.userId);
    if (existingMember?.status !== 'active') {
      await repo.upsertMember({
        organizationId: updated.id,
        userId: input.userId,
        fullName: input.fullName,
        phone: input.phone ?? null,
        role: existingMember?.role ?? 'owner',
        status: 'active',
        position: input.position ?? existingMember?.position ?? null,
      });
    } else if (input.position && !existingMember.position) {
      await repo.updateMember(existingMember.id, { position: input.position });
    }

    recordDomainEvent('organizations', 'ensure_customer_org', 'linked');
    return updated;
  }

  const created = await repo.createOrganization({
    displayName,
    legalName: null,
    inn: normalizedInn,
    createdByUserId: input.userId,
    customerProfileId: input.businessProfileId,
    contractorProfileId: null,
  });

  await repo.upsertMember({
    organizationId: created.id,
    userId: input.userId,
    fullName: input.fullName,
    phone: input.phone ?? null,
    role: 'owner',
    status: 'active',
    position: input.position ?? null,
  });

  recordDomainEvent('organizations', 'ensure_customer_org', 'created');
  return created;
}

export async function ensureOrganizationForContractorProfile(
  input: EnsureContractorOrganizationInput,
): Promise<Organization> {
  const repo = getOrganizationsRepository();
  const normalizedInn = normalizeCounterpartyInn(input.inn);
  const displayName = input.displayName.trim() || input.fullName.trim() || 'Исполнитель';

  let candidate: Organization | null = null;

  if (input.preferredOrganizationId) {
    const preferred = await repo.findById(input.preferredOrganizationId);
    if (
      preferred &&
      (!preferred.contractorProfileId ||
        preferred.contractorProfileId === input.contractorProfileId)
    ) {
      candidate = preferred;
    }
  }

  if (!candidate) {
    candidate = await repo.findByContractorProfileId(input.contractorProfileId);
  }

  if (!candidate) {
    const contexts = await repo.listActiveContextsByUserId(input.userId);
    // Reuse an existing owner organization when INN matches or when the org is not bound to a customer profile.
    const sameInnOwner = normalizedInn
      ? contexts.find(
          ({ organization, membership }) =>
            membership.role === 'owner' &&
            organization.inn === normalizedInn &&
            (!organization.contractorProfileId ||
              organization.contractorProfileId === input.contractorProfileId),
        )
      : undefined;

    const unboundOwner = contexts.find(
      ({ organization, membership }) =>
        membership.role === 'owner' &&
        !organization.customerProfileId &&
        (!organization.contractorProfileId ||
          organization.contractorProfileId === input.contractorProfileId),
    );

    candidate = sameInnOwner?.organization ?? unboundOwner?.organization ?? null;
  }

  if (candidate) {
    const patch: UpdateOrganizationPatch = {
      contractorProfileId: input.contractorProfileId,
      displayName: candidate.customerProfileId
        ? candidate.displayName
        : displayName || candidate.displayName,
    };
    if (input.legalName !== undefined && input.legalName !== null) {
      patch.legalName = input.legalName;
    }
    if (normalizedInn) {
      patch.inn = normalizedInn;
    }

    const updated = (await repo.updateOrganization(candidate.id, patch)) ?? candidate;
    const existingMember = await repo.findMember(updated.id, input.userId);
    if (existingMember?.status !== 'active') {
      await repo.upsertMember({
        organizationId: updated.id,
        userId: input.userId,
        fullName: input.fullName,
        phone: input.phone ?? null,
        role: existingMember?.role ?? 'owner',
        status: 'active',
        position: input.position ?? existingMember?.position ?? null,
      });
    }

    recordDomainEvent('organizations', 'ensure_contractor_org', 'linked');
    return updated;
  }

  const created = await repo.createOrganization({
    displayName,
    legalName: input.legalName ?? null,
    inn: normalizedInn,
    createdByUserId: input.userId,
    customerProfileId: null,
    contractorProfileId: input.contractorProfileId,
  });

  await repo.upsertMember({
    organizationId: created.id,
    userId: input.userId,
    fullName: input.fullName,
    phone: input.phone ?? null,
    role: 'owner',
    status: 'active',
    position: input.position ?? null,
  });

  recordDomainEvent('organizations', 'ensure_contractor_org', 'created');
  return created;
}

export async function syncOrganizationDetails(
  organizationId: string,
  patch: {
    displayName?: string;
    legalName?: string | null;
    inn?: string | null;
    customerProfileId?: string | null;
    contractorProfileId?: string | null;
  },
): Promise<void> {
  const repo = getOrganizationsRepository();
  const normalizedPatch: UpdateOrganizationPatch = {};

  if (patch.displayName !== undefined) {
    const trimmed = patch.displayName.trim();
    if (trimmed) {
      normalizedPatch.displayName = trimmed;
    }
  }
  if (patch.legalName !== undefined) {
    normalizedPatch.legalName = patch.legalName?.trim() || null;
  }
  if (patch.inn !== undefined) {
    normalizedPatch.inn = patch.inn === null ? null : normalizeCounterpartyInn(patch.inn);
  }
  if (patch.customerProfileId !== undefined) {
    normalizedPatch.customerProfileId = patch.customerProfileId;
  }
  if (patch.contractorProfileId !== undefined) {
    normalizedPatch.contractorProfileId = patch.contractorProfileId;
  }

  if (Object.keys(normalizedPatch).length === 0) {
    return;
  }

  await repo.updateOrganization(organizationId, normalizedPatch);
}

export async function listActiveOrganizationsForUser(
  userId: string,
): Promise<MyOrganizationContextItem[]> {
  return getOrganizationsRepository().listActiveContextsByUserId(userId);
}

export async function findOrganizationByCustomerProfileId(
  businessProfileId: string,
): Promise<Organization | null> {
  return getOrganizationsRepository().findByCustomerProfileId(businessProfileId);
}

export async function findOrganizationByContractorProfileId(
  contractorProfileId: string,
): Promise<Organization | null> {
  return getOrganizationsRepository().findByContractorProfileId(contractorProfileId);
}

export async function addOrganizationMember(input: {
  organizationId: string;
  userId: string;
  fullName: string;
  phone?: string | null;
  role: OrganizationMemberRole;
  position?: string | null;
}): Promise<OrganizationMember> {
  const repo = getOrganizationsRepository();
  const org = await repo.findById(input.organizationId);
  if (!org) {
    throw new AppError('ORGANIZATION_NOT_FOUND', 'Организация не найдена', 404);
  }
  const member = await repo.upsertMember({
    organizationId: input.organizationId,
    userId: input.userId,
    fullName: input.fullName,
    phone: input.phone ?? null,
    role: input.role,
    status: 'active',
    position: input.position ?? null,
  });
  recordDomainEvent('organizations', 'member_added', input.role);
  return member;
}

export async function revokeOrganizationMember(
  organizationId: string,
  userId: string,
): Promise<OrganizationMember | null> {
  const repo = getOrganizationsRepository();
  const existing = await repo.findMember(organizationId, userId);
  if (!existing) {
    return null;
  }
  const updated = await repo.updateMember(existing.id, {
    status: 'revoked',
    revokedAt: new Date(),
  });
  recordDomainEvent('organizations', 'member_revoked', 'ok');
  return updated;
}

export async function listOrganizationMembers(
  organizationId: string,
): Promise<OrganizationMember[]> {
  return getOrganizationsRepository().listMembersByOrganizationId(organizationId);
}

export async function createOrganizationInvitation(input: {
  organizationId: string;
  invitedByUserId: string;
  phone?: string | null;
  inviteToken?: string | null;
  role: OrganizationMemberRole;
  expiresAt: Date;
}): Promise<OrganizationInvitation> {
  const repo = getOrganizationsRepository();
  const org = await repo.findById(input.organizationId);
  if (!org) {
    throw new AppError('ORGANIZATION_NOT_FOUND', 'Организация не найдена', 404);
  }
  const invitation = await repo.createInvitation({
    organizationId: input.organizationId,
    invitedByUserId: input.invitedByUserId,
    phone: input.phone ?? null,
    inviteToken: input.inviteToken ?? null,
    role: input.role,
    status: 'invited',
    expiresAt: input.expiresAt,
  });
  recordDomainEvent('organizations', 'invitation_created', input.role);
  return invitation;
}

export async function listOrganizationInvitations(
  organizationId: string,
): Promise<OrganizationInvitation[]> {
  return getOrganizationsRepository().listInvitationsByOrganizationId(organizationId);
}

export async function resolveCounterpartyIdentityForCustomer(
  input: CustomerCounterpartyLookupInput,
): Promise<CounterpartyIdentity> {
  const repo = getOrganizationsRepository();

  let org: Organization | null = null;
  if (input.organizationId) {
    org = await repo.findById(input.organizationId);
  }
  if (!org && input.businessProfileId) {
    org = await repo.findByCustomerProfileId(input.businessProfileId);
  }
  if (!org) {
    const contexts = await repo.listActiveContextsByUserId(input.userId);
    const customerContext =
      contexts.find((ctx) => ctx.organization.customerProfileId !== null) ?? contexts[0];
    org = customerContext?.organization ?? null;
  }

  const activeMemberUserIds = new Set<string>([input.userId]);
  if (org) {
    const members = await repo.listActiveMembersByOrganizationId(org.id);
    for (const member of members) {
      activeMemberUserIds.add(member.userId);
    }
  }

  return {
    userId: input.userId,
    activeMemberUserIds: Array.from(activeMemberUserIds),
    organizationId: org?.id ?? input.organizationId ?? null,
    inn: normalizeCounterpartyInn(input.inn) ?? normalizeCounterpartyInn(org?.inn),
  };
}

export async function resolveCounterpartyIdentityForContractor(
  input: ContractorCounterpartyLookupInput,
): Promise<CounterpartyIdentity> {
  const repo = getOrganizationsRepository();

  let org: Organization | null = null;
  if (input.organizationId) {
    org = await repo.findById(input.organizationId);
  }
  if (!org && input.contractorId) {
    org = await repo.findByContractorProfileId(input.contractorId);
  }
  if (!org && input.ownerUserId) {
    const contexts = await repo.listActiveContextsByUserId(input.ownerUserId);
    const contractorContext =
      contexts.find((ctx) => ctx.organization.contractorProfileId === input.contractorId) ??
      contexts.find((ctx) => ctx.organization.contractorProfileId !== null) ??
      contexts[0];
    org = contractorContext?.organization ?? null;
  }

  const activeMemberUserIds = new Set<string>();
  if (input.ownerUserId) {
    activeMemberUserIds.add(input.ownerUserId);
  }
  if (org) {
    const members = await repo.listActiveMembersByOrganizationId(org.id);
    for (const member of members) {
      activeMemberUserIds.add(member.userId);
    }
  }

  return {
    userId: input.ownerUserId ?? null,
    activeMemberUserIds: Array.from(activeMemberUserIds),
    organizationId: org?.id ?? input.organizationId ?? null,
    inn: normalizeCounterpartyInn(input.inn) ?? normalizeCounterpartyInn(org?.inn),
  };
}

export async function checkCounterpartySelfDealing(
  input: CounterpartySelfDealingInput,
): Promise<SelfConflictCheckResult> {
  const [customerIdentity, contractorIdentity] = await Promise.all([
    resolveCounterpartyIdentityForCustomer(input.customer),
    resolveCounterpartyIdentityForContractor(input.contractor),
  ]);
  return evaluateCounterpartySelfConflict(customerIdentity, contractorIdentity);
}

export async function assertNoCounterpartySelfDealing(
  input: CounterpartySelfDealingInput,
): Promise<void> {
  const result = await checkCounterpartySelfDealing(input);
  if (result.hasConflict) {
    recordDomainEvent('organizations', 'self_dealing_blocked', result.reasons[0] ?? 'conflict');
    throw new AppError(
      'SELF_DEALING_FORBIDDEN',
      result.messages[0] ??
        'Запрещены приглашения и сделки с самим собой или собственной организацией',
      409,
    );
  }
}

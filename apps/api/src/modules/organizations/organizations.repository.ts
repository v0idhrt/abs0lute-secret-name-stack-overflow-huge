import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import type {
  MyOrganizationContextItem,
  Organization,
  OrganizationAccessStatus,
  OrganizationInvitation,
  OrganizationMember,
  OrganizationMemberRole,
} from '@app/shared';
import { and, desc, eq } from 'drizzle-orm';
import {
  type OrganizationInvitationRow,
  type OrganizationMemberRow,
  type OrganizationRow,
  organizationInvitations,
  organizationMembers,
  organizations,
} from './organizations.schema';
import { buildDemoOrganizationsSeed } from './organizations.seed';

export interface CreateOrganizationInput {
  id?: string;
  displayName: string;
  legalName?: string | null;
  inn?: string | null;
  createdByUserId: string;
  customerProfileId?: string | null;
  contractorProfileId?: string | null;
}

export interface UpdateOrganizationPatch {
  displayName?: string;
  legalName?: string | null;
  inn?: string | null;
  customerProfileId?: string | null;
  contractorProfileId?: string | null;
}

export interface UpsertOrganizationMemberInput {
  organizationId: string;
  userId: string;
  fullName: string;
  phone?: string | null;
  role: OrganizationMemberRole;
  status?: OrganizationAccessStatus;
  position?: string | null;
  joinedAt?: Date | null;
  revokedAt?: Date | null;
}

export interface UpdateOrganizationMemberPatch {
  fullName?: string;
  phone?: string | null;
  role?: OrganizationMemberRole;
  status?: OrganizationAccessStatus;
  position?: string | null;
  joinedAt?: Date | null;
  revokedAt?: Date | null;
}

export interface CreateOrganizationInvitationInput {
  organizationId: string;
  invitedByUserId: string;
  phone?: string | null;
  inviteToken?: string | null;
  role: OrganizationMemberRole;
  status?: OrganizationAccessStatus;
  expiresAt: Date;
}

export interface UpdateOrganizationInvitationPatch {
  status?: OrganizationAccessStatus;
  acceptedByUserId?: string | null;
  acceptedAt?: Date | null;
}

export interface OrganizationsRepository {
  findById(id: string): Promise<Organization | null>;
  findByCustomerProfileId(customerProfileId: string): Promise<Organization | null>;
  findByContractorProfileId(contractorProfileId: string): Promise<Organization | null>;
  findByInn(inn: string): Promise<Organization[]>;
  createOrganization(input: CreateOrganizationInput): Promise<Organization>;
  updateOrganization(id: string, patch: UpdateOrganizationPatch): Promise<Organization | null>;

  findMember(organizationId: string, userId: string): Promise<OrganizationMember | null>;
  listMembersByOrganizationId(organizationId: string): Promise<OrganizationMember[]>;
  listActiveMembersByOrganizationId(organizationId: string): Promise<OrganizationMember[]>;
  listActiveContextsByUserId(userId: string): Promise<MyOrganizationContextItem[]>;
  upsertMember(input: UpsertOrganizationMemberInput): Promise<OrganizationMember>;
  updateMember(
    memberId: string,
    patch: UpdateOrganizationMemberPatch,
  ): Promise<OrganizationMember | null>;

  findInvitationById(invitationId: string): Promise<OrganizationInvitation | null>;
  listInvitationsByOrganizationId(organizationId: string): Promise<OrganizationInvitation[]>;
  createInvitation(input: CreateOrganizationInvitationInput): Promise<OrganizationInvitation>;
  updateInvitation(
    invitationId: string,
    patch: UpdateOrganizationInvitationPatch,
  ): Promise<OrganizationInvitation | null>;
}

function mapOrganizationRow(row: OrganizationRow): Organization {
  return {
    id: row.id,
    displayName: row.displayName,
    legalName: row.legalName ?? null,
    inn: row.inn ?? null,
    createdByUserId: row.createdByUserId,
    customerProfileId: row.customerProfileId ?? null,
    contractorProfileId: row.contractorProfileId ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapMemberRow(row: OrganizationMemberRow): OrganizationMember {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    fullName: row.fullName,
    phone: row.phone ?? null,
    role: row.role,
    status: row.status,
    position: row.position ?? null,
    joinedAt: row.joinedAt ? row.joinedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapInvitationRow(row: OrganizationInvitationRow): OrganizationInvitation {
  return {
    id: row.id,
    organizationId: row.organizationId,
    invitedByUserId: row.invitedByUserId,
    phone: row.phone ?? null,
    inviteToken: row.inviteToken ?? null,
    role: row.role,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    acceptedByUserId: row.acceptedByUserId ?? null,
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class DrizzleOrganizationsRepository implements OrganizationsRepository {
  async findById(id: string): Promise<Organization | null> {
    const [row] = await getDb()
      .select()
      .from(organizations)
      .where(eq(organizations.id, id))
      .limit(1);
    return row ? mapOrganizationRow(row) : null;
  }

  async findByCustomerProfileId(customerProfileId: string): Promise<Organization | null> {
    const [row] = await getDb()
      .select()
      .from(organizations)
      .where(eq(organizations.customerProfileId, customerProfileId))
      .limit(1);
    return row ? mapOrganizationRow(row) : null;
  }

  async findByContractorProfileId(contractorProfileId: string): Promise<Organization | null> {
    const [row] = await getDb()
      .select()
      .from(organizations)
      .where(eq(organizations.contractorProfileId, contractorProfileId))
      .limit(1);
    return row ? mapOrganizationRow(row) : null;
  }

  async findByInn(inn: string): Promise<Organization[]> {
    const rows = await getDb().select().from(organizations).where(eq(organizations.inn, inn));
    return rows.map(mapOrganizationRow);
  }

  async createOrganization(input: CreateOrganizationInput): Promise<Organization> {
    const now = new Date();
    const [row] = await getDb()
      .insert(organizations)
      .values({
        ...(input.id ? { id: input.id } : {}),
        displayName: input.displayName,
        legalName: input.legalName ?? null,
        inn: input.inn ?? null,
        createdByUserId: input.createdByUserId,
        customerProfileId: input.customerProfileId ?? null,
        contractorProfileId: input.contractorProfileId ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to create organization');
    }

    return mapOrganizationRow(row);
  }

  async updateOrganization(
    id: string,
    patch: UpdateOrganizationPatch,
  ): Promise<Organization | null> {
    const [row] = await getDb()
      .update(organizations)
      .set({
        ...patch,
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, id))
      .returning();

    return row ? mapOrganizationRow(row) : null;
  }

  async findMember(organizationId: string, userId: string): Promise<OrganizationMember | null> {
    const [row] = await getDb()
      .select()
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, organizationId),
          eq(organizationMembers.userId, userId),
        ),
      )
      .limit(1);
    return row ? mapMemberRow(row) : null;
  }

  async listMembersByOrganizationId(organizationId: string): Promise<OrganizationMember[]> {
    const rows = await getDb()
      .select()
      .from(organizationMembers)
      .where(eq(organizationMembers.organizationId, organizationId))
      .orderBy(desc(organizationMembers.createdAt));
    return rows.map(mapMemberRow);
  }

  async listActiveMembersByOrganizationId(organizationId: string): Promise<OrganizationMember[]> {
    const rows = await getDb()
      .select()
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, organizationId),
          eq(organizationMembers.status, 'active'),
        ),
      );
    return rows.map(mapMemberRow);
  }

  async listActiveContextsByUserId(userId: string): Promise<MyOrganizationContextItem[]> {
    const rows = await getDb()
      .select({
        organization: organizations,
        membership: organizationMembers,
      })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
      .where(and(eq(organizationMembers.userId, userId), eq(organizationMembers.status, 'active')))
      .orderBy(desc(organizations.updatedAt));

    return rows.map((row) => ({
      organization: mapOrganizationRow(row.organization),
      membership: mapMemberRow(row.membership),
    }));
  }

  async upsertMember(input: UpsertOrganizationMemberInput): Promise<OrganizationMember> {
    const existing = await this.findMember(input.organizationId, input.userId);
    const now = new Date();
    const status = input.status ?? 'active';

    if (existing) {
      const [updated] = await getDb()
        .update(organizationMembers)
        .set({
          fullName: input.fullName,
          phone: input.phone !== undefined ? input.phone : existing.phone,
          role: input.role,
          status,
          position: input.position !== undefined ? input.position : existing.position,
          joinedAt:
            input.joinedAt !== undefined
              ? input.joinedAt
              : status === 'active'
                ? existing.joinedAt
                  ? new Date(existing.joinedAt)
                  : now
                : null,
          revokedAt:
            input.revokedAt !== undefined
              ? input.revokedAt
              : status === 'revoked'
                ? now
                : status === 'active'
                  ? null
                  : existing.revokedAt
                    ? new Date(existing.revokedAt)
                    : null,
        })
        .where(eq(organizationMembers.id, existing.id))
        .returning();

      if (!updated) {
        throw new Error('Failed to update organization member');
      }
      return mapMemberRow(updated);
    }

    const [created] = await getDb()
      .insert(organizationMembers)
      .values({
        organizationId: input.organizationId,
        userId: input.userId,
        fullName: input.fullName,
        phone: input.phone ?? null,
        role: input.role,
        status,
        position: input.position ?? null,
        joinedAt: input.joinedAt !== undefined ? input.joinedAt : status === 'active' ? now : null,
        revokedAt:
          input.revokedAt !== undefined ? input.revokedAt : status === 'revoked' ? now : null,
        createdAt: now,
      })
      .returning();

    if (!created) {
      throw new Error('Failed to create organization member');
    }

    return mapMemberRow(created);
  }

  async updateMember(
    memberId: string,
    patch: UpdateOrganizationMemberPatch,
  ): Promise<OrganizationMember | null> {
    const [row] = await getDb()
      .update(organizationMembers)
      .set(patch)
      .where(eq(organizationMembers.id, memberId))
      .returning();

    return row ? mapMemberRow(row) : null;
  }

  async findInvitationById(invitationId: string): Promise<OrganizationInvitation | null> {
    const [row] = await getDb()
      .select()
      .from(organizationInvitations)
      .where(eq(organizationInvitations.id, invitationId))
      .limit(1);
    return row ? mapInvitationRow(row) : null;
  }

  async listInvitationsByOrganizationId(organizationId: string): Promise<OrganizationInvitation[]> {
    const rows = await getDb()
      .select()
      .from(organizationInvitations)
      .where(eq(organizationInvitations.organizationId, organizationId))
      .orderBy(desc(organizationInvitations.createdAt));
    return rows.map(mapInvitationRow);
  }

  async createInvitation(
    input: CreateOrganizationInvitationInput,
  ): Promise<OrganizationInvitation> {
    const now = new Date();
    const [row] = await getDb()
      .insert(organizationInvitations)
      .values({
        organizationId: input.organizationId,
        invitedByUserId: input.invitedByUserId,
        phone: input.phone ?? null,
        inviteToken: input.inviteToken ?? null,
        role: input.role,
        status: input.status ?? 'invited',
        expiresAt: input.expiresAt,
        acceptedByUserId: null,
        acceptedAt: null,
        createdAt: now,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to create organization invitation');
    }

    return mapInvitationRow(row);
  }

  async updateInvitation(
    invitationId: string,
    patch: UpdateOrganizationInvitationPatch,
  ): Promise<OrganizationInvitation | null> {
    const [row] = await getDb()
      .update(organizationInvitations)
      .set(patch)
      .where(eq(organizationInvitations.id, invitationId))
      .returning();

    return row ? mapInvitationRow(row) : null;
  }
}

export class InMemoryOrganizationsRepository implements OrganizationsRepository {
  private readonly orgs = new Map<string, Organization>();
  private readonly members = new Map<string, OrganizationMember>();
  private readonly invitations = new Map<string, OrganizationInvitation>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.orgs.clear();
    this.members.clear();
    this.invitations.clear();

    const seed = buildDemoOrganizationsSeed();
    for (const org of seed.organizations) {
      this.orgs.set(org.id, {
        id: org.id,
        displayName: org.displayName,
        legalName: org.legalName ?? null,
        inn: org.inn ?? null,
        createdByUserId: org.createdByUserId,
        customerProfileId: org.customerProfileId ?? null,
        contractorProfileId: org.contractorProfileId ?? null,
        createdAt: org.createdAt.toISOString(),
        updatedAt: org.updatedAt.toISOString(),
      });
    }

    for (const member of seed.members) {
      this.members.set(member.id, {
        id: member.id,
        organizationId: member.organizationId,
        userId: member.userId,
        fullName: member.fullName,
        phone: member.phone ?? null,
        role: member.role ?? 'owner',
        status: member.status ?? 'active',
        position: member.position ?? null,
        joinedAt: member.joinedAt ? member.joinedAt.toISOString() : null,
        revokedAt: member.revokedAt ? member.revokedAt.toISOString() : null,
        createdAt: member.createdAt.toISOString(),
      });
    }

    for (const inv of seed.invitations) {
      this.invitations.set(inv.id, {
        id: inv.id,
        organizationId: inv.organizationId,
        invitedByUserId: inv.invitedByUserId,
        phone: inv.phone ?? null,
        inviteToken: inv.inviteToken ?? null,
        role: inv.role,
        status: inv.status ?? 'invited',
        expiresAt: inv.expiresAt.toISOString(),
        acceptedByUserId: inv.acceptedByUserId ?? null,
        acceptedAt: inv.acceptedAt ? inv.acceptedAt.toISOString() : null,
        createdAt: inv.createdAt.toISOString(),
      });
    }
  }

  async findById(id: string): Promise<Organization | null> {
    const org = this.orgs.get(id);
    return org ? structuredClone(org) : null;
  }

  async findByCustomerProfileId(customerProfileId: string): Promise<Organization | null> {
    for (const org of this.orgs.values()) {
      if (org.customerProfileId === customerProfileId) {
        return structuredClone(org);
      }
    }
    return null;
  }

  async findByContractorProfileId(contractorProfileId: string): Promise<Organization | null> {
    for (const org of this.orgs.values()) {
      if (org.contractorProfileId === contractorProfileId) {
        return structuredClone(org);
      }
    }
    return null;
  }

  async findByInn(inn: string): Promise<Organization[]> {
    const matched: Organization[] = [];
    for (const org of this.orgs.values()) {
      if (org.inn === inn) {
        matched.push(structuredClone(org));
      }
    }
    return matched;
  }

  async createOrganization(input: CreateOrganizationInput): Promise<Organization> {
    const nowIso = new Date().toISOString();
    const org: Organization = {
      id: input.id ?? randomUUID(),
      displayName: input.displayName,
      legalName: input.legalName ?? null,
      inn: input.inn ?? null,
      createdByUserId: input.createdByUserId,
      customerProfileId: input.customerProfileId ?? null,
      contractorProfileId: input.contractorProfileId ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.orgs.set(org.id, structuredClone(org));
    return structuredClone(org);
  }

  async updateOrganization(
    id: string,
    patch: UpdateOrganizationPatch,
  ): Promise<Organization | null> {
    const existing = this.orgs.get(id);
    if (!existing) {
      return null;
    }

    const updated: Organization = {
      ...existing,
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(patch.legalName !== undefined ? { legalName: patch.legalName } : {}),
      ...(patch.inn !== undefined ? { inn: patch.inn } : {}),
      ...(patch.customerProfileId !== undefined
        ? { customerProfileId: patch.customerProfileId }
        : {}),
      ...(patch.contractorProfileId !== undefined
        ? { contractorProfileId: patch.contractorProfileId }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.orgs.set(id, structuredClone(updated));
    return structuredClone(updated);
  }

  async findMember(organizationId: string, userId: string): Promise<OrganizationMember | null> {
    for (const member of this.members.values()) {
      if (member.organizationId === organizationId && member.userId === userId) {
        return structuredClone(member);
      }
    }
    return null;
  }

  async listMembersByOrganizationId(organizationId: string): Promise<OrganizationMember[]> {
    const list: OrganizationMember[] = [];
    for (const member of this.members.values()) {
      if (member.organizationId === organizationId) {
        list.push(structuredClone(member));
      }
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listActiveMembersByOrganizationId(organizationId: string): Promise<OrganizationMember[]> {
    const list: OrganizationMember[] = [];
    for (const member of this.members.values()) {
      if (member.organizationId === organizationId && member.status === 'active') {
        list.push(structuredClone(member));
      }
    }
    return list;
  }

  async listActiveContextsByUserId(userId: string): Promise<MyOrganizationContextItem[]> {
    const items: MyOrganizationContextItem[] = [];
    for (const member of this.members.values()) {
      if (member.userId === userId && member.status === 'active') {
        const org = this.orgs.get(member.organizationId);
        if (org) {
          items.push({
            organization: structuredClone(org),
            membership: structuredClone(member),
          });
        }
      }
    }
    return items.sort((a, b) => b.organization.updatedAt.localeCompare(a.organization.updatedAt));
  }

  async upsertMember(input: UpsertOrganizationMemberInput): Promise<OrganizationMember> {
    const existing = await this.findMember(input.organizationId, input.userId);
    const nowIso = new Date().toISOString();
    const status = input.status ?? 'active';

    if (existing) {
      const updated: OrganizationMember = {
        ...existing,
        fullName: input.fullName,
        phone: input.phone !== undefined ? input.phone : existing.phone,
        role: input.role,
        status,
        position: input.position !== undefined ? input.position : existing.position,
        joinedAt:
          input.joinedAt !== undefined
            ? input.joinedAt
              ? input.joinedAt.toISOString()
              : null
            : status === 'active'
              ? (existing.joinedAt ?? nowIso)
              : existing.joinedAt,
        revokedAt:
          input.revokedAt !== undefined
            ? input.revokedAt
              ? input.revokedAt.toISOString()
              : null
            : status === 'revoked'
              ? nowIso
              : status === 'active'
                ? null
                : (existing.revokedAt ?? null),
      };
      this.members.set(existing.id, structuredClone(updated));
      return structuredClone(updated);
    }

    const created: OrganizationMember = {
      id: randomUUID(),
      organizationId: input.organizationId,
      userId: input.userId,
      fullName: input.fullName,
      phone: input.phone ?? null,
      role: input.role,
      status,
      position: input.position ?? null,
      joinedAt:
        input.joinedAt !== undefined
          ? input.joinedAt
            ? input.joinedAt.toISOString()
            : null
          : status === 'active'
            ? nowIso
            : null,
      revokedAt:
        input.revokedAt !== undefined
          ? input.revokedAt
            ? input.revokedAt.toISOString()
            : null
          : status === 'revoked'
            ? nowIso
            : null,
      createdAt: nowIso,
    };
    this.members.set(created.id, structuredClone(created));
    return structuredClone(created);
  }

  async updateMember(
    memberId: string,
    patch: UpdateOrganizationMemberPatch,
  ): Promise<OrganizationMember | null> {
    const existing = this.members.get(memberId);
    if (!existing) {
      return null;
    }

    const updated: OrganizationMember = {
      ...existing,
      ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
      ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
      ...(patch.role !== undefined ? { role: patch.role } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.position !== undefined ? { position: patch.position } : {}),
      ...(patch.joinedAt !== undefined
        ? { joinedAt: patch.joinedAt ? patch.joinedAt.toISOString() : null }
        : {}),
      ...(patch.revokedAt !== undefined
        ? { revokedAt: patch.revokedAt ? patch.revokedAt.toISOString() : null }
        : {}),
    };
    this.members.set(memberId, structuredClone(updated));
    return structuredClone(updated);
  }

  async findInvitationById(invitationId: string): Promise<OrganizationInvitation | null> {
    const inv = this.invitations.get(invitationId);
    return inv ? structuredClone(inv) : null;
  }

  async listInvitationsByOrganizationId(organizationId: string): Promise<OrganizationInvitation[]> {
    const list: OrganizationInvitation[] = [];
    for (const inv of this.invitations.values()) {
      if (inv.organizationId === organizationId) {
        list.push(structuredClone(inv));
      }
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createInvitation(
    input: CreateOrganizationInvitationInput,
  ): Promise<OrganizationInvitation> {
    const nowIso = new Date().toISOString();
    const invitation: OrganizationInvitation = {
      id: randomUUID(),
      organizationId: input.organizationId,
      invitedByUserId: input.invitedByUserId,
      phone: input.phone ?? null,
      inviteToken: input.inviteToken ?? null,
      role: input.role,
      status: input.status ?? 'invited',
      expiresAt: input.expiresAt.toISOString(),
      acceptedByUserId: null,
      acceptedAt: null,
      createdAt: nowIso,
    };
    this.invitations.set(invitation.id, structuredClone(invitation));
    return structuredClone(invitation);
  }

  async updateInvitation(
    invitationId: string,
    patch: UpdateOrganizationInvitationPatch,
  ): Promise<OrganizationInvitation | null> {
    const existing = this.invitations.get(invitationId);
    if (!existing) {
      return null;
    }

    const updated: OrganizationInvitation = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.acceptedByUserId !== undefined ? { acceptedByUserId: patch.acceptedByUserId } : {}),
      ...(patch.acceptedAt !== undefined
        ? { acceptedAt: patch.acceptedAt ? patch.acceptedAt.toISOString() : null }
        : {}),
    };
    this.invitations.set(invitationId, structuredClone(updated));
    return structuredClone(updated);
  }
}

const inMemoryOrganizationsRepository = new InMemoryOrganizationsRepository();
let drizzleOrganizationsRepository: DrizzleOrganizationsRepository | null = null;

export function getOrganizationsRepository(): OrganizationsRepository {
  if (!config.DATABASE_URL) {
    return inMemoryOrganizationsRepository;
  }
  if (!drizzleOrganizationsRepository) {
    drizzleOrganizationsRepository = new DrizzleOrganizationsRepository();
  }
  return drizzleOrganizationsRepository;
}

export function resetOrganizationsRepository(): void {
  inMemoryOrganizationsRepository.reset();
}

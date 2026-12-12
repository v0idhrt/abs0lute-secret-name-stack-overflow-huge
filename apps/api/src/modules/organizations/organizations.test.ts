import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { type AppError, handleError } from '@api/core/errors';
import {
  CONTRACTOR_ORG_ROLE_PERMISSIONS,
  CUSTOMER_ORG_ROLE_PERMISSIONS,
  hasContractorOrgPermission,
  hasCustomerOrgPermission,
  ListMyOrganizationsResponseSchema,
} from '@app/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { sign } from 'hono/jwt';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addOrganizationMember,
  assertNoCounterpartySelfDealing,
  checkCounterpartySelfDealing,
  createOrganizationInvitation,
  DEMO_CONTRACTOR_MARIA_ORGANIZATION_ID,
  DEMO_CUSTOMER_ORGANIZATION_ID,
  ensureOrganizationForContractorProfile,
  ensureOrganizationForCustomerProfile,
  findOrganizationByContractorProfileId,
  findOrganizationByCustomerProfileId,
  listActiveOrganizationsForUser,
  listOrganizationInvitations,
  listOrganizationMembers,
  organizationsRoutes,
  resetOrganizationsRepository,
  resolveCounterpartyIdentityForContractor,
  resolveCounterpartyIdentityForCustomer,
  revokeOrganizationMember,
  syncOrganizationDetails,
} from './index';

const DEMO_CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000001';
const DEMO_EXECUTOR_USER_ID = '00000000-0000-4000-8000-000000000002';

function createTestOrgApp() {
  const app = new OpenAPIHono();
  app.onError(handleError);
  app.route('/api/v1/organizations', organizationsRoutes);
  return app;
}

async function signTestToken(userId: string, role = 'customer') {
  return sign(
    {
      sub: userId,
      role,
      email: 'test@example.ru',
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
    config.JWT_SECRET,
    'HS256',
  );
}

describe('organizations module (FLOW 08)', () => {
  beforeEach(() => {
    resetOrganizationsRepository();
  });

  it('pre-seeds demo organizations for customer and contractors and exposes GET /me', async () => {
    const app = createTestOrgApp();

    const unauth = await app.request('/api/v1/organizations/me');
    expect(unauth.status).toBe(401);

    const badToken = await app.request('/api/v1/organizations/me', {
      headers: { authorization: 'Bearer invalid-token' },
    });
    expect(badToken.status).toBe(401);

    const token = await signTestToken(DEMO_CUSTOMER_USER_ID, 'customer');
    const res = await app.request('/api/v1/organizations/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);

    const body = ListMyOrganizationsResponseSchema.parse(await res.json());
    expect(body.activeOrganizationId).toBe(DEMO_CUSTOMER_ORGANIZATION_ID);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.organization).toMatchObject({
      id: DEMO_CUSTOMER_ORGANIZATION_ID,
      displayName: 'АО «ЛогистикПром»',
      inn: '7707083893',
    });
    expect(body.items[0]?.membership).toMatchObject({
      userId: DEMO_CUSTOMER_USER_ID,
      role: 'owner',
      status: 'active',
    });

    const mariaOrgs = await listActiveOrganizationsForUser(DEMO_EXECUTOR_USER_ID);
    expect(mariaOrgs).toHaveLength(1);
    expect(mariaOrgs[0]?.organization.id).toBe(DEMO_CONTRACTOR_MARIA_ORGANIZATION_ID);
  });

  it('stores organizations, members, and invitations independently from profiles and syncs details', async () => {
    const ownerUserId = randomUUID();
    const managerUserId = randomUUID();
    const observerUserId = randomUUID();
    const businessProfileId = randomUUID();

    const org = await ensureOrganizationForCustomerProfile({
      userId: ownerUserId,
      fullName: 'Ольга Смирнова',
      phone: '+79990001122',
      businessProfileId,
      companyName: 'ООО «Северная Логистика»',
      inn: '7707 0838 93',
      position: 'Генеральный директор',
    });

    expect(org.displayName).toBe('ООО «Северная Логистика»');
    expect(org.inn).toBe('7707083893');
    expect(org.customerProfileId).toBe(businessProfileId);
    expect(org.contractorProfileId).toBeNull();

    expect((await findOrganizationByCustomerProfileId(businessProfileId))?.id).toBe(org.id);

    await syncOrganizationDetails(org.id, {
      displayName: 'ООО «Северная Логистика Плюс»',
      legalName: 'Общество с ограниченной ответственностью «Северная Логистика Плюс»',
    });

    const updated = await findOrganizationByCustomerProfileId(businessProfileId);
    expect(updated?.displayName).toBe('ООО «Северная Логистика Плюс»');
    expect(updated?.legalName).toContain('Северная Логистика Плюс');

    await addOrganizationMember({
      organizationId: org.id,
      userId: managerUserId,
      fullName: 'Дмитрий Менеджер',
      role: 'manager',
      position: 'Руководитель проектов',
    });
    await addOrganizationMember({
      organizationId: org.id,
      userId: observerUserId,
      fullName: 'Светлана Наблюдатель',
      role: 'observer',
      position: 'Финансовый контролёр',
    });

    const members = await listOrganizationMembers(org.id);
    expect(members).toHaveLength(3);
    expect(members.map((m) => m.role).sort()).toEqual(['manager', 'observer', 'owner']);

    const invitation = await createOrganizationInvitation({
      organizationId: org.id,
      invitedByUserId: ownerUserId,
      phone: '+79995556677',
      inviteToken: 'inv-token-123',
      role: 'manager',
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    expect(invitation.status).toBe('invited');
    expect(await listOrganizationInvitations(org.id)).toHaveLength(1);

    // Revoking an active member removes them from listActiveOrganizationsForUser
    await revokeOrganizationMember(org.id, observerUserId);
    expect(await listActiveOrganizationsForUser(observerUserId)).toHaveLength(0);
    expect(await listActiveOrganizationsForUser(managerUserId)).toHaveLength(1);
  });

  it('enforces FLOW 08 Section 3 permission matrices for owner, manager, and observer on both sides', () => {
    // Customer-side permissions
    expect(CUSTOMER_ORG_ROLE_PERMISSIONS.owner).toContain('financial_commitments');
    expect(hasCustomerOrgPermission('owner', 'manage_team')).toBe(true);
    expect(hasCustomerOrgPermission('owner', 'edit_organization_details')).toBe(true);
    expect(hasCustomerOrgPermission('manager', 'approve_tz')).toBe(true);
    expect(hasCustomerOrgPermission('manager', 'negotiate')).toBe(true);
    expect(hasCustomerOrgPermission('manager', 'financial_commitments')).toBe(false);
    expect(hasCustomerOrgPermission('manager', 'manage_team')).toBe(false);
    expect(hasCustomerOrgPermission('observer', 'view_projects')).toBe(true);
    expect(hasCustomerOrgPermission('observer', 'create_projects')).toBe(false);
    expect(hasCustomerOrgPermission('observer', 'approve_tz')).toBe(false);

    // Contractor-side permissions
    expect(CONTRACTOR_ORG_ROLE_PERMISSIONS.owner).toContain('confirm_deal_terms');
    expect(hasContractorOrgPermission('owner', 'edit_legal_details')).toBe(true);
    expect(hasContractorOrgPermission('owner', 'publish_and_edit_portfolio')).toBe(true);
    expect(hasContractorOrgPermission('manager', 'submit_marketplace_bids')).toBe(true);
    expect(hasContractorOrgPermission('manager', 'deliver_work_for_acceptance')).toBe(true);
    expect(hasContractorOrgPermission('manager', 'create_case_drafts')).toBe(true);
    expect(hasContractorOrgPermission('manager', 'confirm_deal_terms')).toBe(false);
    expect(hasContractorOrgPermission('manager', 'edit_legal_details')).toBe(false);
    expect(hasContractorOrgPermission('observer', 'view_projects_and_messages')).toBe(true);
    expect(hasContractorOrgPermission('observer', 'submit_marketplace_bids')).toBe(false);
  });

  it('blocks self-dealing by user_id, overlapping organization member, organization_id, and INN', async () => {
    // 1) Same user_id across separate organizations (e.g. dual-role user without shared org)
    const dualUserId = randomUUID();
    const customerProfileId = randomUUID();
    const contractorProfileId = `contractor-${randomUUID()}`;

    const customerOrg = await ensureOrganizationForCustomerProfile({
      userId: dualUserId,
      fullName: 'Андрей Универсальный',
      businessProfileId: customerProfileId,
      companyName: 'ООО «Заказчик Альфа»',
      inn: '7710140679',
    });
    const contractorOrg = await ensureOrganizationForContractorProfile({
      userId: dualUserId,
      fullName: 'Андрей Универсальный',
      contractorProfileId,
      displayName: 'ИП Универсальный',
      inn: '500100732259',
    });
    expect(customerOrg.id).not.toBe(contractorOrg.id);
    expect((await findOrganizationByContractorProfileId(contractorProfileId))?.id).toBe(
      contractorOrg.id,
    );

    const sameUserCheck = await checkCounterpartySelfDealing({
      customer: { userId: dualUserId, businessProfileId: customerProfileId },
      contractor: { contractorId: contractorProfileId, ownerUserId: dualUserId },
    });
    expect(sameUserCheck.hasConflict).toBe(true);
    expect(sameUserCheck.reasons).toContain('same_user_id');

    await expect(
      assertNoCounterpartySelfDealing({
        customer: { userId: dualUserId, businessProfileId: customerProfileId },
        contractor: { contractorId: contractorProfileId, ownerUserId: dualUserId },
      }),
    ).rejects.toMatchObject({
      code: 'SELF_DEALING_FORBIDDEN',
      statusCode: 409,
    } satisfies Partial<AppError>);

    // 2) Overlapping active organization member (different primary owners, shared active member)
    const custOwnerId = randomUUID();
    const contrOwnerId = randomUUID();
    const sharedMemberId = randomUUID();
    const custProfile2 = randomUUID();
    const contrProfile2 = `contractor-${randomUUID()}`;

    const custOrg2 = await ensureOrganizationForCustomerProfile({
      userId: custOwnerId,
      fullName: 'Владелец Заказчика',
      businessProfileId: custProfile2,
      companyName: 'ООО «Покупатель»',
      inn: '7812014560',
    });
    const contrOrg2 = await ensureOrganizationForContractorProfile({
      userId: contrOwnerId,
      fullName: 'Владелец Подрядчика',
      contractorProfileId: contrProfile2,
      displayName: 'ООО «Исполнитель»',
      inn: '7707049388',
    });

    await addOrganizationMember({
      organizationId: custOrg2.id,
      userId: sharedMemberId,
      fullName: 'Общий Сотрудник',
      role: 'manager',
    });
    await addOrganizationMember({
      organizationId: contrOrg2.id,
      userId: sharedMemberId,
      fullName: 'Общий Сотрудник',
      role: 'observer',
    });

    const overlapCheck = await checkCounterpartySelfDealing({
      customer: { userId: custOwnerId, businessProfileId: custProfile2 },
      contractor: { contractorId: contrProfile2, ownerUserId: contrOwnerId },
    });
    expect(overlapCheck.hasConflict).toBe(true);
    expect(overlapCheck.reasons).toEqual(['overlapping_organization_member']);

    // Once revoked from contractor org, the two unrelated orgs have no conflict
    await revokeOrganizationMember(contrOrg2.id, sharedMemberId);
    const afterRevokeCheck = await checkCounterpartySelfDealing({
      customer: { userId: custOwnerId, businessProfileId: custProfile2 },
      contractor: { contractorId: contrProfile2, ownerUserId: contrOwnerId },
    });
    expect(afterRevokeCheck.hasConflict).toBe(false);
    await expect(
      assertNoCounterpartySelfDealing({
        customer: { userId: custOwnerId, businessProfileId: custProfile2 },
        contractor: { contractorId: contrProfile2, ownerUserId: contrOwnerId },
      }),
    ).resolves.toBeUndefined();

    // 3) Same organization_id (shared org linked to both customer & contractor profiles via preferredOrganizationId)
    const sharedOrgUser = randomUUID();
    const otherRepresentative = randomUUID();
    const sharedCustProfile = randomUUID();
    const sharedContrProfile = `contractor-${randomUUID()}`;

    const linkedOrg = await ensureOrganizationForCustomerProfile({
      userId: sharedOrgUser,
      fullName: 'Директор',
      businessProfileId: sharedCustProfile,
      companyName: 'ООО «Единая Компания»',
      inn: '7736207543',
    });
    const sameOrg = await ensureOrganizationForContractorProfile({
      userId: sharedOrgUser,
      fullName: 'Директор',
      contractorProfileId: sharedContrProfile,
      displayName: 'ООО «Единая Компания»',
      inn: '7736207543',
      preferredOrganizationId: linkedOrg.id,
    });
    expect(sameOrg.id).toBe(linkedOrg.id);

    const sameOrgCheck = await checkCounterpartySelfDealing({
      customer: { userId: otherRepresentative, organizationId: linkedOrg.id },
      contractor: { contractorId: sharedContrProfile },
    });
    expect(sameOrgCheck.hasConflict).toBe(true);
    expect(sameOrgCheck.reasons).toContain('same_organization_id');
    expect(sameOrgCheck.reasons).toContain('same_inn');

    // 4) Same normalized INN across completely separate users & organizations
    const innUserA = randomUUID();
    const innUserB = randomUUID();
    const innCustProfile = randomUUID();
    const innContrProfile = `contractor-${randomUUID()}`;

    await ensureOrganizationForCustomerProfile({
      userId: innUserA,
      fullName: 'Представитель А',
      businessProfileId: innCustProfile,
      companyName: 'ООО «Холдинг А»',
      inn: '7707-0838-93',
    });
    await ensureOrganizationForContractorProfile({
      userId: innUserB,
      fullName: 'Представитель Б',
      contractorProfileId: innContrProfile,
      displayName: 'ООО «Холдинг А — ИТ»',
      inn: '7707083893',
    });

    const resolvedCustomer = await resolveCounterpartyIdentityForCustomer({
      userId: innUserA,
      businessProfileId: innCustProfile,
    });
    const resolvedContractor = await resolveCounterpartyIdentityForContractor({
      contractorId: innContrProfile,
      ownerUserId: innUserB,
    });
    expect(resolvedCustomer.inn).toBe('7707083893');
    expect(resolvedContractor.inn).toBe('7707083893');

    const sameInnCheck = await checkCounterpartySelfDealing({
      customer: { userId: innUserA, businessProfileId: innCustProfile },
      contractor: { contractorId: innContrProfile, ownerUserId: innUserB },
    });
    expect(sameInnCheck.hasConflict).toBe(true);
    expect(sameInnCheck.reasons).toEqual(['same_inn']);
  });
});

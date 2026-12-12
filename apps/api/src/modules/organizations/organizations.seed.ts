import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import {
  type NewOrganizationInvitationRow,
  type NewOrganizationMemberRow,
  type NewOrganizationRow,
  organizationInvitations,
  organizationMembers,
  organizations,
} from './organizations.schema';

export const DEMO_CUSTOMER_ORGANIZATION_ID = '00000000-0000-4000-8200-000000000001';
export const DEMO_CONTRACTOR_MARIA_ORGANIZATION_ID = '00000000-0000-4000-8200-000000000002';
export const DEMO_CONTRACTOR_RANK_A_ORGANIZATION_ID = '00000000-0000-4000-8200-000000000003';
export const DEMO_CONTRACTOR_RANK_B_ORGANIZATION_ID = '00000000-0000-4000-8200-000000000004';
export const DEMO_CONTRACTOR_RANK_C_ORGANIZATION_ID = '00000000-0000-4000-8200-000000000005';
export const DEMO_CONTRACTOR_PENDING_ORGANIZATION_ID = '00000000-0000-4000-8200-000000000006';
export const DEMO_CONTRACTOR_YOUNG_ORGANIZATION_ID = '00000000-0000-4000-8200-000000000007';

const DEMO_CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000001';
const DEMO_EXECUTOR_USER_ID = '00000000-0000-4000-8000-000000000002';
const DEMO_BUSINESS_PROFILE_ID = '00000000-0000-4000-8100-000000000001';

export interface DemoOrganizationsSeedBundle {
  organizations: Array<NewOrganizationRow & { id: string; createdAt: Date; updatedAt: Date }>;
  members: Array<NewOrganizationMemberRow & { id: string; createdAt: Date }>;
  invitations: Array<NewOrganizationInvitationRow & { id: string; createdAt: Date }>;
}

export function buildDemoOrganizationsSeed(
  referenceDate = new Date('2026-04-01T09:00:00.000Z'),
): DemoOrganizationsSeedBundle {
  const seedOrgs: DemoOrganizationsSeedBundle['organizations'] = [
    {
      id: DEMO_CUSTOMER_ORGANIZATION_ID,
      displayName: 'АО «ЛогистикПром»',
      legalName: 'АО «ЛогистикПром»',
      inn: '7707083893',
      createdByUserId: DEMO_CUSTOMER_USER_ID,
      customerProfileId: DEMO_BUSINESS_PROFILE_ID,
      contractorProfileId: null,
      createdAt: referenceDate,
      updatedAt: referenceDate,
    },
    {
      id: DEMO_CONTRACTOR_MARIA_ORGANIZATION_ID,
      displayName: 'Мария Ковалёва',
      legalName: 'Мария Ковалёва',
      inn: '500100732259',
      createdByUserId: DEMO_EXECUTOR_USER_ID,
      customerProfileId: null,
      contractorProfileId: 'contractor-demo-maria-kovaleva',
      createdAt: referenceDate,
      updatedAt: referenceDate,
    },
    {
      id: DEMO_CONTRACTOR_RANK_A_ORGANIZATION_ID,
      displayName: 'ИТ-студия «Импульс Автоматизация»',
      legalName: 'ИТ-студия «Импульс Автоматизация»',
      inn: '7710140679',
      createdByUserId: '00000000-0000-4000-8299-000000000003',
      customerProfileId: null,
      contractorProfileId: 'contractor-rank-a-safe-leader',
      createdAt: referenceDate,
      updatedAt: referenceDate,
    },
    {
      id: DEMO_CONTRACTOR_RANK_B_ORGANIZATION_ID,
      displayName: 'Интегратор «Системный Контур»',
      legalName: 'Интегратор «Системный Контур»',
      inn: '7812014560',
      createdByUserId: '00000000-0000-4000-8299-000000000004',
      customerProfileId: null,
      contractorProfileId: 'contractor-rank-b-proven-external',
      createdAt: referenceDate,
      updatedAt: referenceDate,
    },
    {
      id: DEMO_CONTRACTOR_RANK_C_ORGANIZATION_ID,
      displayName: 'Студия «БетаСофт»',
      legalName: 'Студия «БетаСофт»',
      inn: '7707049388',
      createdByUserId: '00000000-0000-4000-8299-000000000005',
      customerProfileId: null,
      contractorProfileId: 'contractor-rank-c-delayed',
      createdAt: referenceDate,
      updatedAt: referenceDate,
    },
    {
      id: DEMO_CONTRACTOR_PENDING_ORGANIZATION_ID,
      displayName: 'ООО «ТехноВектор Групп»',
      legalName: 'ООО «ТехноВектор Групп»',
      inn: '7707083893',
      createdByUserId: '00000000-0000-4000-8299-000000000006',
      customerProfileId: null,
      contractorProfileId: 'contractor-pending-fin-mismatch',
      createdAt: referenceDate,
      updatedAt: referenceDate,
    },
    {
      id: DEMO_CONTRACTOR_YOUNG_ORGANIZATION_ID,
      displayName: 'Артём Лебедев',
      legalName: 'Артём Лебедев',
      inn: '770123456703',
      createdByUserId: '00000000-0000-4000-8299-000000000007',
      customerProfileId: null,
      contractorProfileId: 'contractor-young-specialist',
      createdAt: referenceDate,
      updatedAt: referenceDate,
    },
  ];

  const seedMembers: DemoOrganizationsSeedBundle['members'] = [
    {
      id: '00000000-0000-4000-8210-000000000001',
      organizationId: DEMO_CUSTOMER_ORGANIZATION_ID,
      userId: DEMO_CUSTOMER_USER_ID,
      fullName: 'Алексей Смирнов',
      phone: null,
      role: 'owner',
      status: 'active',
      position: 'Операционный директор (COO)',
      joinedAt: referenceDate,
      revokedAt: null,
      createdAt: referenceDate,
    },
    {
      id: '00000000-0000-4000-8210-000000000002',
      organizationId: DEMO_CONTRACTOR_MARIA_ORGANIZATION_ID,
      userId: DEMO_EXECUTOR_USER_ID,
      fullName: 'Мария Ковалёва',
      phone: null,
      role: 'owner',
      status: 'active',
      position: 'ML / LLM-инженер',
      joinedAt: referenceDate,
      revokedAt: null,
      createdAt: referenceDate,
    },
    {
      id: '00000000-0000-4000-8210-000000000003',
      organizationId: DEMO_CONTRACTOR_RANK_A_ORGANIZATION_ID,
      userId: '00000000-0000-4000-8299-000000000003',
      fullName: 'Руководитель ИТ-студии «Импульс Автоматизация»',
      phone: null,
      role: 'owner',
      status: 'active',
      position: 'Генеральный директор',
      joinedAt: referenceDate,
      revokedAt: null,
      createdAt: referenceDate,
    },
    {
      id: '00000000-0000-4000-8210-000000000004',
      organizationId: DEMO_CONTRACTOR_RANK_B_ORGANIZATION_ID,
      userId: '00000000-0000-4000-8299-000000000004',
      fullName: 'Руководитель «Системный Контур»',
      phone: null,
      role: 'owner',
      status: 'active',
      position: 'Директор по внедрению',
      joinedAt: referenceDate,
      revokedAt: null,
      createdAt: referenceDate,
    },
    {
      id: '00000000-0000-4000-8210-000000000005',
      organizationId: DEMO_CONTRACTOR_RANK_C_ORGANIZATION_ID,
      userId: '00000000-0000-4000-8299-000000000005',
      fullName: 'Руководитель «БетаСофт»',
      phone: null,
      role: 'owner',
      status: 'active',
      position: 'Управляющий партнёр',
      joinedAt: referenceDate,
      revokedAt: null,
      createdAt: referenceDate,
    },
    {
      id: '00000000-0000-4000-8210-000000000006',
      organizationId: DEMO_CONTRACTOR_PENDING_ORGANIZATION_ID,
      userId: '00000000-0000-4000-8299-000000000006',
      fullName: 'Руководитель «ТехноВектор Групп»',
      phone: null,
      role: 'owner',
      status: 'active',
      position: 'Директор',
      joinedAt: referenceDate,
      revokedAt: null,
      createdAt: referenceDate,
    },
    {
      id: '00000000-0000-4000-8210-000000000007',
      organizationId: DEMO_CONTRACTOR_YOUNG_ORGANIZATION_ID,
      userId: '00000000-0000-4000-8299-000000000007',
      fullName: 'Артём Лебедев',
      phone: null,
      role: 'owner',
      status: 'active',
      position: 'Разработчик',
      joinedAt: referenceDate,
      revokedAt: null,
      createdAt: referenceDate,
    },
  ];

  return {
    organizations: seedOrgs,
    members: seedMembers,
    invitations: [],
  };
}

export async function seedOrganizations(db?: PostgresJsDatabase): Promise<void> {
  const targetDb = db ?? (config.DATABASE_URL ? getDb() : null);
  if (!targetDb) {
    return;
  }

  const bundle = buildDemoOrganizationsSeed();

  for (const org of bundle.organizations) {
    await targetDb
      .insert(organizations)
      .values(org)
      .onConflictDoNothing({ target: organizations.id });
  }

  for (const member of bundle.members) {
    await targetDb
      .insert(organizationMembers)
      .values(member)
      .onConflictDoNothing({ target: organizationMembers.id });
  }

  for (const invitation of bundle.invitations) {
    await targetDb
      .insert(organizationInvitations)
      .values(invitation)
      .onConflictDoNothing({ target: organizationInvitations.id });
  }

  console.info('[db:seed] Ensured demo organizations and memberships.');
}

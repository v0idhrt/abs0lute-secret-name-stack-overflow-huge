import { z } from 'zod';

/**
 * FLOW 08 v2.0 — Organizations, Organization Members, Invitations,
 * Corporate Role Permission Matrices (Section 3 & 4) & Counterparty Self-Dealing Guard (Section 2).
 */

export const OrganizationMemberRoleSchema = z.enum(['owner', 'manager', 'observer']);
export type OrganizationMemberRole = z.infer<typeof OrganizationMemberRoleSchema>;

export const ORGANIZATION_MEMBER_ROLE_LABELS: Record<OrganizationMemberRole, string> = {
  owner: 'Владелец',
  manager: 'Менеджер',
  observer: 'Наблюдатель',
};

export const OrganizationAccessStatusSchema = z.enum([
  'invited',
  'active',
  'revoked',
  'cancelled',
  'expired',
]);
export type OrganizationAccessStatus = z.infer<typeof OrganizationAccessStatusSchema>;

export const ORGANIZATION_ACCESS_STATUS_LABELS: Record<OrganizationAccessStatus, string> = {
  invited: 'Приглашён',
  active: 'Активен',
  revoked: 'Доступ отозван',
  cancelled: 'Приглашение отменено',
  expired: 'Приглашение истекло',
};

export const CustomerOrgPermissionSchema = z.enum([
  'view_projects',
  'create_projects',
  'negotiate',
  'approve_tz',
  'financial_commitments',
  'manage_team',
  'edit_organization_details',
]);
export type CustomerOrgPermission = z.infer<typeof CustomerOrgPermissionSchema>;

export const CUSTOMER_ORG_ROLE_PERMISSIONS: Record<
  OrganizationMemberRole,
  ReadonlyArray<CustomerOrgPermission>
> = {
  owner: [
    'view_projects',
    'create_projects',
    'negotiate',
    'approve_tz',
    'financial_commitments',
    'manage_team',
    'edit_organization_details',
  ],
  manager: ['view_projects', 'create_projects', 'negotiate', 'approve_tz'],
  observer: ['view_projects'],
};

export function hasCustomerOrgPermission(
  role: OrganizationMemberRole,
  permission: CustomerOrgPermission,
): boolean {
  return CUSTOMER_ORG_ROLE_PERMISSIONS[role].includes(permission);
}

export const ContractorOrgPermissionSchema = z.enum([
  'view_projects_and_messages',
  'submit_marketplace_bids',
  'negotiate_and_send_proposals',
  'deliver_work_for_acceptance',
  'create_case_drafts',
  'publish_and_edit_portfolio',
  'confirm_deal_terms',
  'edit_legal_details',
  'manage_team',
]);
export type ContractorOrgPermission = z.infer<typeof ContractorOrgPermissionSchema>;

export const CONTRACTOR_ORG_ROLE_PERMISSIONS: Record<
  OrganizationMemberRole,
  ReadonlyArray<ContractorOrgPermission>
> = {
  owner: [
    'view_projects_and_messages',
    'submit_marketplace_bids',
    'negotiate_and_send_proposals',
    'deliver_work_for_acceptance',
    'create_case_drafts',
    'publish_and_edit_portfolio',
    'confirm_deal_terms',
    'edit_legal_details',
    'manage_team',
  ],
  manager: [
    'view_projects_and_messages',
    'submit_marketplace_bids',
    'negotiate_and_send_proposals',
    'deliver_work_for_acceptance',
    'create_case_drafts',
  ],
  observer: ['view_projects_and_messages'],
};

export function hasContractorOrgPermission(
  role: OrganizationMemberRole,
  permission: ContractorOrgPermission,
): boolean {
  return CONTRACTOR_ORG_ROLE_PERMISSIONS[role].includes(permission);
}

export const OrganizationSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string().min(2).max(200),
  legalName: z.string().max(240).nullable(),
  inn: z.string().max(16).nullable(),
  createdByUserId: z.string().uuid(),
  customerProfileId: z.string().uuid().nullable().optional(),
  contractorProfileId: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const OrganizationMemberSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
  fullName: z.string(),
  phone: z.string().nullable(),
  role: OrganizationMemberRoleSchema,
  status: OrganizationAccessStatusSchema,
  position: z.string().nullable(),
  joinedAt: z.string().nullable(),
  revokedAt: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type OrganizationMember = z.infer<typeof OrganizationMemberSchema>;

export const OrganizationInvitationSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  invitedByUserId: z.string().uuid(),
  phone: z.string().nullable(),
  inviteToken: z.string().nullable(),
  role: OrganizationMemberRoleSchema,
  status: OrganizationAccessStatusSchema,
  expiresAt: z.string(),
  acceptedByUserId: z.string().uuid().nullable(),
  acceptedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type OrganizationInvitation = z.infer<typeof OrganizationInvitationSchema>;

export const MyOrganizationContextItemSchema = z.object({
  organization: OrganizationSchema,
  membership: OrganizationMemberSchema,
});
export type MyOrganizationContextItem = z.infer<typeof MyOrganizationContextItemSchema>;

export const ListMyOrganizationsResponseSchema = z.object({
  activeOrganizationId: z.string().uuid().nullable(),
  items: z.array(MyOrganizationContextItemSchema),
});
export type ListMyOrganizationsResponse = z.infer<typeof ListMyOrganizationsResponseSchema>;

/**
 * Self-Dealing Guard (FLOW 08 Section 2):
 * Invitations, marketplace bids, proposals, and deals with oneself or one's own organization
 * are strictly prohibited. Checked by user_id (including active organization members),
 * organization_id, and normalized INN when present on both sides.
 */
export const SelfConflictReasonCodeSchema = z.enum([
  'same_user_id',
  'overlapping_organization_member',
  'same_organization_id',
  'same_inn',
]);
export type SelfConflictReasonCode = z.infer<typeof SelfConflictReasonCodeSchema>;

export const SELF_CONFLICT_REASON_LABELS: Record<SelfConflictReasonCode, string> = {
  same_user_id:
    'Нельзя отправлять приглашения, откликаться или заключать сделки с собственным аккаунтом',
  overlapping_organization_member:
    'Нельзя заключать сделку или отправлять приглашение организации, в которой вы состоите',
  same_organization_id:
    'Нельзя отправлять приглашения, откликаться или заключать сделки с собственной организацией',
  same_inn: 'Совпадает ИНН заказчика и исполнителя — сделки внутри одной организации запрещены',
};

export const SelfConflictCheckResultSchema = z.object({
  hasConflict: z.boolean(),
  reasons: z.array(SelfConflictReasonCodeSchema),
  messages: z.array(z.string()),
});
export type SelfConflictCheckResult = z.infer<typeof SelfConflictCheckResultSchema>;

export interface CounterpartyIdentity {
  userId?: string | null;
  activeMemberUserIds?: ReadonlyArray<string>;
  organizationId?: string | null;
  inn?: string | null;
}

export function normalizeCounterpartyInn(rawInn: string | null | undefined): string | null {
  if (!rawInn) return null;
  const digits = rawInn.replace(/\D+/g, '');
  if (digits.length !== 10 && digits.length !== 12) {
    return null;
  }
  return digits;
}

export function evaluateCounterpartySelfConflict(
  customer: CounterpartyIdentity,
  contractor: CounterpartyIdentity,
): SelfConflictCheckResult {
  const reasons: SelfConflictReasonCode[] = [];
  const pushReason = (code: SelfConflictReasonCode) => {
    if (!reasons.includes(code)) {
      reasons.push(code);
    }
  };

  const customerPrimaryUser = customer.userId?.trim() || null;
  const contractorPrimaryUser = contractor.userId?.trim() || null;

  if (
    customerPrimaryUser &&
    contractorPrimaryUser &&
    customerPrimaryUser === contractorPrimaryUser
  ) {
    pushReason('same_user_id');
  }

  const customerUsers = new Set<string>(
    [customerPrimaryUser, ...(customer.activeMemberUserIds ?? [])]
      .map((id) => id?.trim() ?? '')
      .filter(Boolean),
  );
  const contractorUsers = new Set<string>(
    [contractorPrimaryUser, ...(contractor.activeMemberUserIds ?? [])]
      .map((id) => id?.trim() ?? '')
      .filter(Boolean),
  );

  for (const uid of customerUsers) {
    if (contractorUsers.has(uid)) {
      if (uid === customerPrimaryUser && uid === contractorPrimaryUser) {
        pushReason('same_user_id');
      } else {
        pushReason('overlapping_organization_member');
      }
    }
  }

  const customerOrgId = customer.organizationId?.trim() || null;
  const contractorOrgId = contractor.organizationId?.trim() || null;
  if (customerOrgId && contractorOrgId && customerOrgId === contractorOrgId) {
    pushReason('same_organization_id');
  }

  const customerInn = normalizeCounterpartyInn(customer.inn);
  const contractorInn = normalizeCounterpartyInn(contractor.inn);
  if (customerInn && contractorInn && customerInn === contractorInn) {
    pushReason('same_inn');
  }

  return {
    hasConflict: reasons.length > 0,
    reasons,
    messages: reasons.map((code) => SELF_CONFLICT_REASON_LABELS[code]),
  };
}

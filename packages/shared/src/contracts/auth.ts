import { z } from 'zod';

export const UserRoleSchema = z.enum(['customer', 'executor', 'manager', 'curator', 'expert']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  customer: 'Заказчик',
  executor: 'Исполнитель',
  manager: 'Менеджер верификации',
  curator: 'Куратор безопасных сделок',
  expert: 'Профильный эксперт Ассоциации',
};

export const ExperienceLevelSchema = z.enum(['junior', 'middle', 'senior', 'studio']);
export type ExperienceLevel = z.infer<typeof ExperienceLevelSchema>;

export const CustomerPreferencesSchema = z.object({
  notificationsMuted: z.boolean(),
  prefillCompany: z.boolean(),
  favoriteContractorIds: z.array(z.string().min(1).max(160)).max(2000),
  readNotificationIds: z.array(z.string().min(1).max(160)).max(10000),
});
export type CustomerPreferences = z.infer<typeof CustomerPreferencesSchema>;
export const DEFAULT_CUSTOMER_PREFERENCES: CustomerPreferences = {
  notificationsMuted: false,
  prefillCompany: true,
  favoriteContractorIds: [],
  readNotificationIds: [],
};

export const UpdateCustomerAccountRequestSchema = CustomerPreferencesSchema.partial().extend({
  fullName: z.string().trim().min(2).max(120).optional(),
  position: z.string().trim().max(120).nullable().optional(),
  email: z.union([z.string().trim().email().max(254), z.literal(''), z.null()]).optional(),
});
export type UpdateCustomerAccountRequest = z.infer<typeof UpdateCustomerAccountRequestSchema>;

export const CustomerProfileSchema = z.object({
  companyName: z.string().min(2).max(120),
  companyWebsite: z.string().max(255).nullable(),
  businessDescription: z.string().max(500).nullable(),
  position: z.string().max(120).nullable(),
  industry: z.string().max(120).nullable(),
  businessGoal: z.string().max(500).nullable(),
  preferences: CustomerPreferencesSchema.optional(),
  contactEmail: z.string().email().nullable().optional(),
});
export type CustomerProfile = z.infer<typeof CustomerProfileSchema>;

export const ExecutorProfileSchema = z.object({
  specialization: z.string().min(2).max(120),
  experienceLevel: ExperienceLevelSchema,
  skills: z.array(z.string().min(1).max(50)).min(1).max(20),
  mentorReady: z.boolean(),
  bio: z.string().max(500).nullable(),
  verifiedCasesCount: z.number().int().nonnegative(),
});
export type ExecutorProfile = z.infer<typeof ExecutorProfileSchema>;

export const SwitchableAccountRoleSchema = z.enum(['customer', 'executor']);
export type SwitchableAccountRole = z.infer<typeof SwitchableAccountRoleSchema>;

const BaseUserFields = {
  id: z.string().uuid(),
  email: z.string().email(),
  phone: z.string().nullable().optional(),
  fullName: z.string().min(2).max(120),
  isDemo: z.boolean(),
  availableRoles: z.array(SwitchableAccountRoleSchema).optional(),
  hasCustomerProfile: z.boolean().optional(),
  hasExecutorProfile: z.boolean().optional(),
  activeOrganizationId: z.string().nullable().optional(),
  hasActiveAccountRestriction: z.boolean().optional(),
  accountRestrictionSummary: z.string().nullable().optional(),
  createdAt: z.string(),
};

export const CustomerUserSchema = z.object({
  ...BaseUserFields,
  role: z.literal('customer'),
  customerProfile: CustomerProfileSchema,
});
export type CustomerUser = z.infer<typeof CustomerUserSchema>;

export const ExecutorUserSchema = z.object({
  ...BaseUserFields,
  role: z.literal('executor'),
  executorProfile: ExecutorProfileSchema,
});
export type ExecutorUser = z.infer<typeof ExecutorUserSchema>;

export const ManagerUserSchema = z.object({
  ...BaseUserFields,
  role: z.literal('manager'),
});
export type ManagerUser = z.infer<typeof ManagerUserSchema>;

export const CuratorUserSchema = z.object({
  ...BaseUserFields,
  role: z.literal('curator'),
});
export type CuratorUser = z.infer<typeof CuratorUserSchema>;

export const ExpertUserSchema = z.object({
  ...BaseUserFields,
  role: z.literal('expert'),
});
export type ExpertUser = z.infer<typeof ExpertUserSchema>;

export const AuthUserSchema = z.discriminatedUnion('role', [
  CustomerUserSchema,
  ExecutorUserSchema,
  ManagerUserSchema,
  CuratorUserSchema,
  ExpertUserSchema,
]);
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const RegisterCustomerRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  companyName: z.string().trim().min(2).max(120),
  companyWebsite: z.string().trim().max(255).optional(),
  businessDescription: z.string().trim().max(500).optional(),
  position: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(120).optional(),
  businessGoal: z.string().trim().max(500).optional(),
});
export type RegisterCustomerRequest = z.infer<typeof RegisterCustomerRequestSchema>;

export const RegisterExecutorRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  specialization: z.string().trim().min(2).max(120),
  experienceLevel: ExperienceLevelSchema,
  skills: z.array(z.string().trim().min(1).max(50)).min(1).max(20),
  mentorReady: z.boolean().optional(),
  bio: z.string().trim().max(500).optional(),
});
export type RegisterExecutorRequest = z.infer<typeof RegisterExecutorRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthSessionResponseSchema = z.object({
  token: z.string().min(1),
  expiresAt: z.string(),
  refreshToken: z.string().min(32),
  refreshExpiresAt: z.string(),
  user: AuthUserSchema,
});
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

export const RefreshAuthSessionRequestSchema = z.object({
  refreshToken: z.string().trim().min(16).max(512),
});
export type RefreshAuthSessionRequest = z.infer<typeof RefreshAuthSessionRequestSchema>;

export const LogoutAuthSessionRequestSchema = z.object({
  refreshToken: z.string().trim().min(16).max(512).optional(),
});
export type LogoutAuthSessionRequest = z.infer<typeof LogoutAuthSessionRequestSchema>;

export const LogoutAuthSessionResponseSchema = z.object({
  revoked: z.boolean(),
});
export type LogoutAuthSessionResponse = z.infer<typeof LogoutAuthSessionResponseSchema>;

export const DemoAccountPreviewSchema = z.object({
  role: UserRoleSchema,
  email: z.string().email(),
  demoPassword: z.string().min(1),
  fullName: z.string(),
  headline: z.string(),
  organizationOrTrack: z.string(),
});
export type DemoAccountPreview = z.infer<typeof DemoAccountPreviewSchema>;

export const DemoAccountsResponseSchema = z.object({
  accounts: z.array(DemoAccountPreviewSchema),
});
export type DemoAccountsResponse = z.infer<typeof DemoAccountsResponseSchema>;

/**
 * Normalizes Russian and international phone numbers to E.164-like canonical format (+7XXXXXXXXXX or +XXXXXXXXXXX).
 */
export function normalizePhoneNumber(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const digits = trimmed.replace(/\D+/g, '');
  if (digits.length === 10 && digits.startsWith('9')) {
    return `+7${digits}`;
  }
  if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
    return `+7${digits.slice(1)}`;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }
  return null;
}

export const PhoneNumberSchema = z
  .string()
  .trim()
  .refine((value) => normalizePhoneNumber(value) !== null, {
    message: 'Введите корректный номер телефона (например, +7 999 123-45-67)',
  })
  .transform((value) => normalizePhoneNumber(value) ?? value);

export const SendCustomerPhoneCodeRequestSchema = z.object({
  phone: PhoneNumberSchema,
  fullName: z.string().trim().min(2).max(120),
});
export type SendCustomerPhoneCodeRequest = z.infer<typeof SendCustomerPhoneCodeRequestSchema>;

export const SendCustomerPhoneCodeResponseSchema = z.object({
  normalizedPhone: z.string(),
  isExistingAccount: z.boolean(),
  expiresInSeconds: z.number().int().positive(),
  devCode: z.string().optional(),
});
export type SendCustomerPhoneCodeResponse = z.infer<typeof SendCustomerPhoneCodeResponseSchema>;

export const VerifyCustomerPhoneCodeRequestSchema = z.object({
  phone: PhoneNumberSchema,
  fullName: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'Введите код подтверждения из 4–6 цифр'),
  companyName: z.string().trim().min(2).max(120).optional(),
  companyWebsite: z.string().trim().max(255).optional(),
  businessDescription: z.string().trim().max(500).optional(),
});
export type VerifyCustomerPhoneCodeRequest = z.infer<typeof VerifyCustomerPhoneCodeRequestSchema>;

export const CustomerPhoneVerifyResponseSchema = AuthSessionResponseSchema.extend({
  reusedExistingAccount: z.boolean(),
});
export type CustomerPhoneVerifyResponse = z.infer<typeof CustomerPhoneVerifyResponseSchema>;

export const SendExecutorPhoneCodeRequestSchema = z.object({
  phone: PhoneNumberSchema,
  fullName: z.string().trim().min(2).max(120),
});
export type SendExecutorPhoneCodeRequest = z.infer<typeof SendExecutorPhoneCodeRequestSchema>;

export const SendExecutorPhoneCodeResponseSchema = SendCustomerPhoneCodeResponseSchema;
export type SendExecutorPhoneCodeResponse = z.infer<typeof SendExecutorPhoneCodeResponseSchema>;

export const VerifyExecutorPhoneCodeRequestSchema = z.object({
  phone: PhoneNumberSchema,
  fullName: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'Введите код подтверждения из 4–6 цифр'),
  personalDataConsent: z.boolean().refine((value) => value === true, {
    message: 'Необходимо согласие на обработку персональных данных',
  }),
  email: z.string().trim().email('Введите корректный email').optional(),
});
export type VerifyExecutorPhoneCodeRequest = z.infer<typeof VerifyExecutorPhoneCodeRequestSchema>;

export const ExecutorPhoneVerifyResponseSchema = AuthSessionResponseSchema.extend({
  reusedExistingAccount: z.boolean(),
});
export type ExecutorPhoneVerifyResponse = z.infer<typeof ExecutorPhoneVerifyResponseSchema>;

/**
 * FLOW 08 v2.0 — Role Switching & Initial Second-Profile Onboarding (Section 2).
 */
export const SwitchAccountRoleRequestSchema = z.object({
  targetRole: SwitchableAccountRoleSchema,
});
export type SwitchAccountRoleRequest = z.infer<typeof SwitchAccountRoleRequestSchema>;

export const ActivateCustomerRoleRequestSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  companyWebsite: z.string().trim().max(255).optional(),
  businessDescription: z.string().trim().max(500).optional(),
  position: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(120).optional(),
  businessGoal: z.string().trim().max(500).optional(),
  inn: z.string().trim().max(16).optional(),
});
export type ActivateCustomerRoleRequest = z.infer<typeof ActivateCustomerRoleRequestSchema>;

export const ActivateExecutorRoleRequestSchema = z.object({
  specialization: z.string().trim().min(2).max(120),
  experienceLevel: ExperienceLevelSchema,
  skills: z.array(z.string().trim().min(1).max(50)).min(1).max(20),
  mentorReady: z.boolean().optional(),
  bio: z.string().trim().max(500).optional(),
  displayName: z.string().trim().min(2).max(160).optional(),
  city: z.string().trim().min(2).max(120).optional(),
  inn: z.string().trim().max(16).optional(),
});
export type ActivateExecutorRoleRequest = z.infer<typeof ActivateExecutorRoleRequestSchema>;

export const RequestPhoneOtpSchema = z.object({
  phone: PhoneNumberSchema.refine((value) => /^\+7\d{10}$/.test(value)),
  role: SwitchableAccountRoleSchema,
});
export type RequestPhoneOtp = z.infer<typeof RequestPhoneOtpSchema>;

export const PhoneOtpChallengeSchema = z.object({
  requestId: z.string().uuid(),
  phone: z.string(),
  retryAfterSeconds: z.number().int(),
  expiresAt: z.string().datetime(),
  existingUser: z.boolean(),
  devCode: z.string().optional(),
});
export const VerifyPhoneOtpSchema = RequestPhoneOtpSchema.extend({
  code: z.string().regex(/^\d{4}$/),
});
export type VerifyPhoneOtp = z.infer<typeof VerifyPhoneOtpSchema>;
export const CompletePhoneRegistrationSchema = z.object({
  role: SwitchableAccountRoleSchema,
  verificationToken: z.string().uuid(),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).optional(),
});
export type CompletePhoneRegistration = z.infer<typeof CompletePhoneRegistrationSchema>;

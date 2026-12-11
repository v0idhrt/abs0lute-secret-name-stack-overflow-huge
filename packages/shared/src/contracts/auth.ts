import { z } from 'zod';

export const UserRoleSchema = z.enum(['customer', 'executor']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const ExperienceLevelSchema = z.enum(['junior', 'middle', 'senior', 'studio']);
export type ExperienceLevel = z.infer<typeof ExperienceLevelSchema>;

export const CustomerProfileSchema = z.object({
  companyName: z.string().min(2).max(120),
  companyWebsite: z.string().max(255).nullable(),
  businessDescription: z.string().max(500).nullable(),
  position: z.string().max(120).nullable(),
  industry: z.string().max(120).nullable(),
  businessGoal: z.string().max(500).nullable(),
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

const BaseUserFields = {
  id: z.string().uuid(),
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  isDemo: z.boolean(),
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

export const AuthUserSchema = z.discriminatedUnion('role', [
  CustomerUserSchema,
  ExecutorUserSchema,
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
  user: AuthUserSchema,
});
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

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

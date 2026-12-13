import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import {
  ensureCustomerBusinessProfileForRoleActivation,
  getCustomerWorkspaceSnapshotByUserId,
} from '@api/modules/business-profile';
import {
  ensureContractorProfileForRoleActivation,
  getUserAccountRestrictionStatus,
} from '@api/modules/contractor';
import { listActiveOrganizationsForUser } from '@api/modules/organizations';
import {
  type ActivateCustomerRoleRequest,
  type ActivateExecutorRoleRequest,
  type AuthSessionResponse,
  type AuthUser,
  type CompletePhoneRegistration,
  type CustomerPhoneVerifyResponse,
  type CustomerProfile,
  DEFAULT_CUSTOMER_PREFERENCES,
  type DemoAccountsResponse,
  type ExecutorPhoneVerifyResponse,
  type ExecutorProfile,
  type ExecutorUser,
  type ExpertUser,
  type LoginRequest,
  type LogoutAuthSessionRequest,
  type LogoutAuthSessionResponse,
  normalizeCounterpartyInn,
  type RefreshAuthSessionRequest,
  type RegisterCustomerRequest,
  type RegisterExecutorRequest,
  type RequestPhoneOtp,
  type SendCustomerPhoneCodeRequest,
  type SendCustomerPhoneCodeResponse,
  type SendExecutorPhoneCodeRequest,
  type SendExecutorPhoneCodeResponse,
  type SwitchAccountRoleRequest,
  type SwitchableAccountRole,
  type UpdateCustomerAccountRequest,
  type UserRole,
  type VerifyCustomerPhoneCodeRequest,
  type VerifyExecutorPhoneCodeRequest,
  type VerifyPhoneOtp,
} from '@app/shared';
import {
  generateRefreshToken,
  hashPassword,
  hashRefreshToken,
  issueAccessToken,
  REFRESH_TOKEN_TTL_MS,
  verifyAccessToken,
  verifyPassword,
} from './auth.crypto';
import { getAuthRepository, type StoredAuthUser } from './auth.repository';
import { getDemoAccountsPreview, isDemoPhoneForRole, normalizeEmail } from './auth.seed';
import { consumePhoneCode, issuePhoneCode, PHONE_CODE_TTL_SECONDS } from './phone-codes';

import {
  consumePhoneOtp,
  consumePhoneRegistration,
  getPhoneRegistration,
  issuePhoneOtp,
  issuePhoneRegistration,
} from './phone-otp';

function isSwitchableAccount(user: StoredAuthUser): boolean {
  return user.role === 'customer' || user.role === 'executor';
}

function resolveEffectiveRole(user: StoredAuthUser, activeRoleOverride?: UserRole): UserRole {
  if (activeRoleOverride === 'customer' && user.customerProfile !== null) {
    return 'customer';
  }
  if (activeRoleOverride === 'executor' && user.executorProfile !== null) {
    return 'executor';
  }
  return user.role;
}

async function toAuthUser(user: StoredAuthUser, activeRoleOverride?: UserRole): Promise<AuthUser> {
  const hasCustomerProfile = user.customerProfile !== null;
  const hasExecutorProfile = user.executorProfile !== null;
  const availableRoles: SwitchableAccountRole[] = [];
  if (hasCustomerProfile) availableRoles.push('customer');
  if (hasExecutorProfile) availableRoles.push('executor');

  const effectiveRole = resolveEffectiveRole(user, activeRoleOverride);

  const [activeOrganizations, restriction] = await Promise.all([
    listActiveOrganizationsForUser(user.id),
    getUserAccountRestrictionStatus(user.id),
  ]);

  const matchedOrganization =
    effectiveRole === 'customer'
      ? (activeOrganizations.find((ctx) => ctx.organization.customerProfileId !== null) ??
        activeOrganizations[0])
      : effectiveRole === 'executor'
        ? (activeOrganizations.find((ctx) => ctx.organization.contractorProfileId !== null) ??
          activeOrganizations[0])
        : activeOrganizations[0];

  const base = {
    id: user.id,
    email: user.email,
    phone: user.phone ?? null,
    fullName: user.fullName,
    isDemo: user.isDemo,
    availableRoles,
    hasCustomerProfile,
    hasExecutorProfile,
    activeOrganizationId: matchedOrganization?.organization.id ?? null,
    hasActiveAccountRestriction: restriction.hasActiveRestriction,
    accountRestrictionSummary: restriction.summary,
    createdAt: user.createdAt.toISOString(),
  };

  if (effectiveRole === 'customer') {
    if (!user.customerProfile) {
      throw new AppError('USER_PROFILE_MISSING', 'Профиль пользователя повреждён', 500);
    }
    return {
      ...base,
      role: 'customer',
      customerProfile: {
        ...user.customerProfile,
        preferences: user.customerProfile.preferences ?? DEFAULT_CUSTOMER_PREFERENCES,
        contactEmail:
          user.customerProfile.contactEmail === undefined
            ? user.email.endsWith('@customer.local')
              ? null
              : user.email
            : user.customerProfile.contactEmail,
      },
    };
  }

  if (effectiveRole === 'executor') {
    if (!user.executorProfile) {
      throw new AppError('USER_PROFILE_MISSING', 'Профиль пользователя повреждён', 500);
    }
    return { ...base, role: 'executor', executorProfile: user.executorProfile };
  }

  if (effectiveRole === 'manager') {
    return { ...base, role: 'manager' };
  }

  if (effectiveRole === 'expert') {
    return { ...base, role: 'expert' };
  }

  return { ...base, role: 'curator' };
}

interface IssuedRefreshToken {
  refreshToken: string;
  refreshExpiresAt: string;
}

async function issueRefreshToken(
  userId: string,
  activeRole: UserRole,
): Promise<IssuedRefreshToken> {
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  await getAuthRepository().createRefreshToken({
    id: randomUUID(),
    userId,
    tokenHash: hashRefreshToken(refreshToken),
    activeRole,
    expiresAt,
  });
  return { refreshToken, refreshExpiresAt: expiresAt.toISOString() };
}

async function createSession(
  user: StoredAuthUser,
  activeRoleOverride?: UserRole,
): Promise<AuthSessionResponse> {
  const effectiveRole = resolveEffectiveRole(user, activeRoleOverride);
  const { token, expiresAt } = await issueAccessToken({
    id: user.id,
    role: effectiveRole,
    email: user.email,
  });
  const refresh = await issueRefreshToken(user.id, effectiveRole);
  return {
    token,
    expiresAt,
    ...refresh,
    user: await toAuthUser(user, effectiveRole),
  };
}

function invalidRefreshToken(): AppError {
  return new AppError('INVALID_REFRESH_TOKEN', 'Сессия истекла, войдите повторно', 401);
}

export async function refreshSession(
  input: RefreshAuthSessionRequest,
): Promise<AuthSessionResponse> {
  const repository = getAuthRepository();
  const stored = await repository.findRefreshTokenByHash(hashRefreshToken(input.refreshToken));

  if (!stored) {
    recordDomainEvent('auth', 'refresh_session', 'invalid');
    throw invalidRefreshToken();
  }

  // Reuse of an already rotated / revoked token is a strong signal of theft:
  // invalidate every refresh token of the user and force a fresh login.
  if (stored.revokedAt !== null) {
    await repository.revokeAllUserRefreshTokens(stored.userId);
    recordDomainEvent('auth', 'refresh_session', 'reuse_detected');
    throw invalidRefreshToken();
  }

  if (stored.expiresAt.getTime() <= Date.now()) {
    await repository.revokeRefreshTokenByHash(stored.tokenHash);
    recordDomainEvent('auth', 'refresh_session', 'expired');
    throw invalidRefreshToken();
  }

  const user = await repository.findById(stored.userId);
  if (!user) {
    await repository.revokeRefreshTokenByHash(stored.tokenHash);
    recordDomainEvent('auth', 'refresh_session', 'user_missing');
    throw invalidRefreshToken();
  }

  const effectiveRole = resolveEffectiveRole(user, stored.activeRole);
  const authUser = await toAuthUser(user, effectiveRole);

  const nextRefreshToken = generateRefreshToken();
  const nextExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  await repository.rotateRefreshToken({
    currentTokenId: stored.id,
    next: {
      id: randomUUID(),
      userId: user.id,
      tokenHash: hashRefreshToken(nextRefreshToken),
      activeRole: effectiveRole,
      expiresAt: nextExpiresAt,
    },
  });

  const { token, expiresAt } = await issueAccessToken({
    id: user.id,
    role: effectiveRole,
    email: user.email,
  });

  recordDomainEvent('auth', 'refresh_session', 'success');
  return {
    token,
    expiresAt,
    refreshToken: nextRefreshToken,
    refreshExpiresAt: nextExpiresAt.toISOString(),
    user: authUser,
  };
}

export async function logoutSession(
  input: LogoutAuthSessionRequest,
): Promise<LogoutAuthSessionResponse> {
  const rawToken = input.refreshToken?.trim();
  if (rawToken) {
    await getAuthRepository().revokeRefreshTokenByHash(hashRefreshToken(rawToken));
  }
  recordDomainEvent('auth', 'logout', 'success');
  return { revoked: true };
}

async function loginAs(expectedRole: UserRole, input: LoginRequest): Promise<AuthSessionResponse> {
  const action = `login_${expectedRole}`;
  const repository = getAuthRepository();
  const user = await repository.findByEmail(input.email);

  if (!user || !verifyPassword(input.password, user.passwordHash)) {
    recordDomainEvent('auth', action, 'invalid_credentials');
    throw new AppError('INVALID_CREDENTIALS', 'Неверный email или пароль', 401);
  }

  let activeUser = user;
  if (user.role !== expectedRole) {
    const canSwitchToCustomer =
      expectedRole === 'customer' && isSwitchableAccount(user) && user.customerProfile !== null;
    const canSwitchToExecutor =
      expectedRole === 'executor' && isSwitchableAccount(user) && user.executorProfile !== null;

    if (canSwitchToCustomer || canSwitchToExecutor) {
      activeUser = await repository.updateRolesAndProfiles(user.id, { role: expectedRole });
    } else {
      recordDomainEvent('auth', action, 'role_mismatch');
      throw new AppError(
        'ROLE_MISMATCH',
        user.role === 'executor' && expectedRole === 'customer'
          ? 'Этот аккаунт зарегистрирован как исполнитель. Войдите в аккаунт исполнителя и включите роль заказчика в переключателе профиля.'
          : user.role === 'customer' && expectedRole === 'executor'
            ? 'Этот аккаунт зарегистрирован как заказчик. Войдите в аккаунт заказчика и включите роль исполнителя в переключателе профиля.'
            : user.role === 'executor'
              ? 'Этот аккаунт зарегистрирован как исполнитель. Используйте вход для исполнителей.'
              : user.role !== 'customer'
                ? 'Этот аккаунт зарегистрирован для другой роли.'
                : 'Этот аккаунт зарегистрирован как заказчик. Используйте вход для заказчиков.',
        403,
      );
    }
  }

  const session = await createSession(activeUser, expectedRole);
  recordDomainEvent('auth', action, 'ok');
  return session;
}

function unauthorized(): AppError {
  return new AppError('UNAUTHORIZED', 'Требуется авторизация', 401);
}

export function listDemoAccounts(): DemoAccountsResponse {
  return { accounts: getDemoAccountsPreview() };
}

export async function registerCustomer(
  input: RegisterCustomerRequest,
): Promise<AuthSessionResponse> {
  const repository = getAuthRepository();
  const email = normalizeEmail(input.email);
  const existing = await repository.findByEmail(email);

  if (existing) {
    recordDomainEvent('auth', 'register_customer', 'email_exists');
    throw new AppError(
      'EMAIL_ALREADY_EXISTS',
      'Пользователь с таким email уже зарегистрирован',
      409,
    );
  }

  const user = await repository.create({
    email,
    passwordHash: hashPassword(input.password),
    role: 'customer',
    fullName: input.fullName.trim(),
    customerProfile: {
      companyName: input.companyName.trim(),
      companyWebsite: input.companyWebsite?.trim() || null,
      businessDescription: input.businessDescription?.trim() || null,
      position: input.position?.trim() || null,
      industry: input.industry?.trim() || null,
      businessGoal: input.businessGoal?.trim() || null,
    },
    executorProfile: null,
  });

  const session = await createSession(user);
  recordDomainEvent('auth', 'register_customer', 'ok');
  return session;
}

export async function registerExecutor(
  input: RegisterExecutorRequest,
): Promise<AuthSessionResponse> {
  const repository = getAuthRepository();
  const email = normalizeEmail(input.email);
  const existing = await repository.findByEmail(email);

  if (existing) {
    recordDomainEvent('auth', 'register_executor', 'email_exists');
    throw new AppError(
      'EMAIL_ALREADY_EXISTS',
      'Пользователь с таким email уже зарегистрирован',
      409,
    );
  }

  const user = await repository.create({
    email,
    passwordHash: hashPassword(input.password),
    role: 'executor',
    fullName: input.fullName.trim(),
    customerProfile: null,
    executorProfile: {
      specialization: input.specialization.trim(),
      experienceLevel: input.experienceLevel,
      skills: input.skills,
      mentorReady: input.mentorReady ?? false,
      bio: input.bio?.trim() || null,
      verifiedCasesCount: 0,
    },
  });

  const session = await createSession(user);
  recordDomainEvent('auth', 'register_executor', 'ok');
  return session;
}

export async function loginCustomer(input: LoginRequest): Promise<AuthSessionResponse> {
  return loginAs('customer', input);
}

export async function loginExecutor(input: LoginRequest): Promise<AuthSessionResponse> {
  return loginAs('executor', input);
}

async function resolveAuthenticatedTokenAndUser(
  authHeader: string | undefined,
): Promise<{ user: StoredAuthUser; tokenRole: UserRole }> {
  if (!authHeader) {
    throw unauthorized();
  }

  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1];
  if (!token) {
    throw unauthorized();
  }

  try {
    const payload = await verifyAccessToken(token);
    const user = await getAuthRepository().findById(payload.sub);
    if (!user) {
      throw unauthorized();
    }
    return { user, tokenRole: payload.role };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw unauthorized();
  }
}

export async function getCurrentUserFromHeader(authHeader: string | undefined): Promise<AuthUser> {
  try {
    const { user, tokenRole } = await resolveAuthenticatedTokenAndUser(authHeader);
    const authUser = await toAuthUser(user, tokenRole);
    recordDomainEvent('auth', 'me', 'ok');
    return authUser;
  } catch (error) {
    recordDomainEvent('auth', 'me', 'unauthorized');
    if (error instanceof AppError) {
      throw error;
    }
    throw unauthorized();
  }
}

async function findCustomerByPhone(phone: string) {
  const user = await getAuthRepository().findByPhone(phone);
  if (!user) return null;
  if (user.role === 'customer') return user;
  if (isSwitchableAccount(user)) {
    return user.customerProfile !== null ? user : null;
  }
  recordDomainEvent('auth', 'customer_phone', 'role_mismatch');
  throw new AppError('ROLE_MISMATCH', 'Этот номер телефона привязан к аккаунту другой роли', 403);
}

export async function sendCustomerPhoneCode(
  input: SendCustomerPhoneCodeRequest,
): Promise<SendCustomerPhoneCodeResponse> {
  const existing = await resolveOtpUser({ phone: input.phone, role: 'customer' });
  const devCode = await issuePhoneCode(input.phone);
  recordDomainEvent('auth', 'customer_phone_code_sent', 'ok');
  return {
    normalizedPhone: input.phone,
    isExistingAccount: existing !== null,
    expiresInSeconds: PHONE_CODE_TTL_SECONDS,
    ...(devCode !== undefined ? { devCode } : {}),
  };
}

export async function verifyCustomerPhoneCode(
  input: VerifyCustomerPhoneCodeRequest,
): Promise<CustomerPhoneVerifyResponse> {
  const existing = await resolveOtpUser({ phone: input.phone, role: 'customer' });
  await consumePhoneCode(input.phone, input.code);
  const repository = getAuthRepository();
  const defaultCustomerProfile: CustomerProfile = {
    companyName: input.companyName?.trim() || 'Компания заказчика',
    companyWebsite: input.companyWebsite?.trim() || null,
    businessDescription: input.businessDescription?.trim() || null,
    position: null,
    industry: null,
    businessGoal: null,
  };

  let user: StoredAuthUser;
  let reusedExistingAccount = false;

  if (existing) {
    reusedExistingAccount = true;
    const customerProfile = existing.customerProfile ?? defaultCustomerProfile;
    if (!existing.customerProfile) {
      await ensureCustomerBusinessProfileForRoleActivation({
        userId: existing.id,
        fullName: existing.fullName,
        phone: existing.phone,
        companyName: customerProfile.companyName,
        website: customerProfile.companyWebsite,
        businessDescription: customerProfile.businessDescription,
      });
    }
    user =
      existing.role === 'customer' && existing.customerProfile
        ? existing
        : await repository.updateRolesAndProfiles(existing.id, {
            role: 'customer',
            customerProfile,
          });
  } else {
    const existingByPhone = await repository.findByPhone(input.phone);
    if (existingByPhone && isSwitchableAccount(existingByPhone)) {
      reusedExistingAccount = true;
      const customerProfile = existingByPhone.customerProfile ?? defaultCustomerProfile;
      await ensureCustomerBusinessProfileForRoleActivation({
        userId: existingByPhone.id,
        fullName: existingByPhone.fullName,
        phone: existingByPhone.phone,
        companyName: customerProfile.companyName,
        website: customerProfile.companyWebsite,
        businessDescription: customerProfile.businessDescription,
      });
      user = await repository.updateRolesAndProfiles(existingByPhone.id, {
        role: 'customer',
        customerProfile,
      });
    } else {
      user = await repository.create({
        phone: input.phone,
        email: `phone-${input.phone.replace(/\D+/g, '')}-${randomUUID().slice(0, 8)}@customer.local`,
        passwordHash: hashPassword(randomUUID()),
        role: 'customer',
        fullName: input.fullName.trim(),
        customerProfile: defaultCustomerProfile,
      });
    }
  }

  const session = await createSession(user, 'customer');
  recordDomainEvent(
    'auth',
    reusedExistingAccount ? 'customer_phone_login' : 'customer_phone_registered',
    'ok',
  );
  return { ...session, reusedExistingAccount };
}

export { resetPhoneVerificationCodesForTests } from './phone-codes';

export function loginManager(input: LoginRequest) {
  return loginAs('manager', input);
}
export function loginCurator(input: LoginRequest) {
  return loginAs('curator', input);
}
export function loginExpert(input: LoginRequest) {
  return loginAs('expert', input);
}

export async function findExpertById(id: string): Promise<ExpertUser | null> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return null;
  const stored = await getAuthRepository().findById(id);
  if (stored?.role !== 'expert') return null;
  const user = await toAuthUser(stored);
  return user.role === 'expert' ? user : null;
}

export async function listExpertUsers(): Promise<ExpertUser[]> {
  const rows = await getAuthRepository().listByRole('expert');
  const experts: ExpertUser[] = [];
  for (const row of rows) {
    const user = await toAuthUser(row);
    if (user.role === 'expert') {
      experts.push(user);
    }
  }
  return experts;
}

export interface CustomerContactInfo {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  companyName: string | null;
  companyWebsite: string | null;
}

export async function findCustomerContactById(id: string): Promise<CustomerContactInfo | null> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return null;
  const stored = await getAuthRepository().findById(id);
  if (!stored) return null;
  return {
    id: stored.id,
    fullName: stored.fullName,
    email: stored.email,
    phone: stored.phone ?? null,
    companyName: stored.customerProfile?.companyName ?? null,
    companyWebsite: stored.customerProfile?.companyWebsite ?? null,
  };
}

export async function findExecutorById(id: string): Promise<ExecutorUser | null> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return null;
  const stored = await getAuthRepository().findById(id);
  if (!stored?.executorProfile) return null;
  const user = await toAuthUser(stored, 'executor');
  return user.role === 'executor' ? user : null;
}

async function findExecutorByPhone(phone: string) {
  const user = await getAuthRepository().findByPhone(phone);
  if (!user) return null;
  if (user.role === 'executor') return user;
  if (isSwitchableAccount(user)) {
    return user.executorProfile !== null ? user : null;
  }
  recordDomainEvent('auth', 'executor_phone', 'role_mismatch');
  throw new AppError('ROLE_MISMATCH', 'Этот номер телефона привязан к аккаунту другой роли', 403);
}

export async function sendExecutorPhoneCode(
  input: SendExecutorPhoneCodeRequest,
): Promise<SendExecutorPhoneCodeResponse> {
  const existing = await resolveOtpUser({ phone: input.phone, role: 'executor' });
  const devCode = await issuePhoneCode(`executor:${input.phone}`);
  recordDomainEvent('auth', 'executor_phone_code_sent', 'ok');
  return {
    normalizedPhone: input.phone,
    isExistingAccount: existing !== null,
    expiresInSeconds: PHONE_CODE_TTL_SECONDS,
    ...(devCode !== undefined ? { devCode } : {}),
  };
}

async function ensureAvailableEmail(email: string, userId?: string) {
  const existing = await getAuthRepository().findByEmail(email);
  if (existing && existing.id !== userId) {
    recordDomainEvent('auth', 'executor_email', 'email_exists');
    throw new AppError(
      'EMAIL_ALREADY_EXISTS',
      'Пользователь с таким email уже зарегистрирован',
      409,
    );
  }
}

export async function verifyExecutorPhoneCode(
  input: VerifyExecutorPhoneCodeRequest,
): Promise<ExecutorPhoneVerifyResponse> {
  const existing = await resolveOtpUser({ phone: input.phone, role: 'executor' });
  await consumePhoneCode(`executor:${input.phone}`, input.code);
  const repository = getAuthRepository();
  const defaultExecutorProfile: ExecutorProfile = {
    specialization: 'ИТ-специалист',
    experienceLevel: 'junior',
    skills: ['ИТ'],
    mentorReady: false,
    bio: null,
    verifiedCasesCount: 0,
  };

  if (existing) {
    const executorProfile = existing.executorProfile ?? defaultExecutorProfile;
    if (!existing.executorProfile) {
      await ensureContractorProfileForRoleActivation({
        userId: existing.id,
        fullName: existing.fullName,
        phone: existing.phone,
        displayName: existing.fullName,
        specialization: executorProfile.specialization,
        skills: executorProfile.skills,
        bio: executorProfile.bio,
        city: null,
        mentorReady: executorProfile.mentorReady,
        inn: null,
        preferredOrganizationId: null,
      });
    }
    const activeExecutor =
      existing.role === 'executor' && existing.executorProfile
        ? existing
        : await repository.updateRolesAndProfiles(existing.id, {
            role: 'executor',
            executorProfile,
          });
    recordDomainEvent('auth', 'executor_phone_login', 'ok');
    return { ...(await createSession(activeExecutor, 'executor')), reusedExistingAccount: true };
  }

  const existingByPhone = await repository.findByPhone(input.phone);
  if (existingByPhone && isSwitchableAccount(existingByPhone)) {
    if (input.email) {
      await ensureAvailableEmail(normalizeEmail(input.email), existingByPhone.id);
    }
    const executorProfile = existingByPhone.executorProfile ?? defaultExecutorProfile;
    await ensureContractorProfileForRoleActivation({
      userId: existingByPhone.id,
      fullName: existingByPhone.fullName,
      phone: existingByPhone.phone,
      displayName: input.fullName.trim() || existingByPhone.fullName,
      specialization: executorProfile.specialization,
      skills: executorProfile.skills,
      bio: executorProfile.bio,
      city: null,
      mentorReady: executorProfile.mentorReady,
      inn: null,
      preferredOrganizationId: null,
    });
    const activeExecutor = await repository.updateRolesAndProfiles(existingByPhone.id, {
      role: 'executor',
      executorProfile,
    });
    recordDomainEvent('auth', 'executor_phone_login', 'ok');
    return { ...(await createSession(activeExecutor, 'executor')), reusedExistingAccount: true };
  }

  const email = input.email
    ? normalizeEmail(input.email)
    : `phone-${input.phone.slice(1)}-${randomUUID()}@executor.local`;
  await ensureAvailableEmail(email);
  const user = await repository.create({
    role: 'executor',
    phone: input.phone,
    email,
    passwordHash: hashPassword(randomUUID()),
    fullName: input.fullName,
    executorProfile: defaultExecutorProfile,
  });
  recordDomainEvent('auth', 'executor_phone_registered', 'ok');
  return { ...(await createSession(user)), reusedExistingAccount: false };
}

export async function updateExecutorContacts(
  user: ExecutorUser,
  fullName?: string,
  email?: string | null,
) {
  if (fullName === undefined && email === undefined) return;
  const nextEmail =
    email === null && user.phone
      ? `phone-${user.phone.slice(1)}-${randomUUID()}@executor.local`
      : email
        ? normalizeEmail(email)
        : user.email;
  if (user.isDemo && nextEmail !== user.email)
    throw new AppError('DEMO_EMAIL_FIXED', 'Нельзя изменить адрес входа демо-аккаунта', 409);
  await ensureAvailableEmail(nextEmail, user.id);
  await getAuthRepository().updateContacts(user.id, fullName ?? user.fullName, nextEmail);
  recordDomainEvent('auth', 'executor_contacts', 'ok');
}

export async function switchAccountRole(
  authHeader: string | undefined,
  input: SwitchAccountRoleRequest,
): Promise<AuthSessionResponse> {
  const { user } = await resolveAuthenticatedTokenAndUser(authHeader);

  if (!isSwitchableAccount(user)) {
    recordDomainEvent('auth', 'switch_role', 'forbidden_staff');
    throw new AppError(
      'ROLE_SWITCH_FORBIDDEN',
      'Переключение ролей Заказчик / Исполнитель недоступно для служебных аккаунтов',
      403,
    );
  }

  if (input.targetRole === 'customer' && !user.customerProfile) {
    recordDomainEvent('auth', 'switch_role', 'onboarding_required');
    throw new AppError(
      'ROLE_PROFILE_ONBOARDING_REQUIRED',
      'Для переключения на роль заказчика сначала заполните профиль компании',
      409,
    );
  }

  if (input.targetRole === 'executor' && !user.executorProfile) {
    recordDomainEvent('auth', 'switch_role', 'onboarding_required');
    throw new AppError(
      'ROLE_PROFILE_ONBOARDING_REQUIRED',
      'Для переключения на роль исполнителя сначала заполните профиль исполнителя',
      409,
    );
  }

  const updated =
    user.role === input.targetRole
      ? user
      : await getAuthRepository().updateRolesAndProfiles(user.id, { role: input.targetRole });

  const session = await createSession(updated, input.targetRole);
  recordDomainEvent('auth', 'switch_role', input.targetRole);
  return session;
}

export async function activateCustomerRole(
  authHeader: string | undefined,
  input: ActivateCustomerRoleRequest,
): Promise<AuthSessionResponse> {
  const { user } = await resolveAuthenticatedTokenAndUser(authHeader);

  if (!isSwitchableAccount(user)) {
    recordDomainEvent('auth', 'activate_customer_role', 'forbidden_staff');
    throw new AppError(
      'ROLE_SWITCH_FORBIDDEN',
      'Активация роли заказчика недоступна для служебных аккаунтов',
      403,
    );
  }

  const customerProfile: CustomerProfile = user.customerProfile ?? {
    companyName: input.companyName.trim(),
    companyWebsite: input.companyWebsite?.trim() || null,
    businessDescription: input.businessDescription?.trim() || null,
    position: input.position?.trim() || null,
    industry: input.industry?.trim() || null,
    businessGoal: input.businessGoal?.trim() || null,
  };

  const normalizedInn = normalizeCounterpartyInn(input.inn);
  const existingOrganizations = await listActiveOrganizationsForUser(user.id);
  const matchingOrg = normalizedInn
    ? existingOrganizations.find((ctx) => ctx.organization.inn === normalizedInn)
    : undefined;

  await ensureCustomerBusinessProfileForRoleActivation({
    userId: user.id,
    fullName: user.fullName,
    phone: user.phone,
    companyName: customerProfile.companyName,
    website: customerProfile.companyWebsite,
    businessDescription: customerProfile.businessDescription,
    industry: customerProfile.industry,
    position: customerProfile.position,
    inn: input.inn?.trim() || null,
    preferredOrganizationId: matchingOrg?.organization.id ?? null,
  });

  const updated = await getAuthRepository().updateRolesAndProfiles(user.id, {
    role: 'customer',
    customerProfile,
  });

  const session = await createSession(updated, 'customer');
  recordDomainEvent('auth', 'activate_customer_role', 'ok');
  return session;
}

export async function activateExecutorRole(
  authHeader: string | undefined,
  input: ActivateExecutorRoleRequest,
): Promise<AuthSessionResponse> {
  const { user } = await resolveAuthenticatedTokenAndUser(authHeader);

  if (!isSwitchableAccount(user)) {
    recordDomainEvent('auth', 'activate_executor_role', 'forbidden_staff');
    throw new AppError(
      'ROLE_SWITCH_FORBIDDEN',
      'Активация роли исполнителя недоступна для служебных аккаунтов',
      403,
    );
  }

  const executorProfile: ExecutorProfile = user.executorProfile ?? {
    specialization: input.specialization.trim(),
    experienceLevel: input.experienceLevel,
    skills: input.skills.map((skill) => skill.trim()).filter(Boolean),
    mentorReady: input.mentorReady ?? false,
    bio: input.bio?.trim() || null,
    verifiedCasesCount: 0,
  };

  const normalizedInn = normalizeCounterpartyInn(input.inn);
  const existingOrganizations = await listActiveOrganizationsForUser(user.id);
  const matchingOrg = normalizedInn
    ? existingOrganizations.find((ctx) => ctx.organization.inn === normalizedInn)
    : undefined;

  await ensureContractorProfileForRoleActivation({
    userId: user.id,
    fullName: user.fullName,
    phone: user.phone,
    displayName: input.displayName?.trim() || user.fullName,
    specialization: executorProfile.specialization,
    skills: executorProfile.skills,
    bio: executorProfile.bio,
    city: input.city?.trim() || null,
    mentorReady: executorProfile.mentorReady,
    inn: input.inn?.trim() || null,
    preferredOrganizationId: matchingOrg?.organization.id ?? null,
  });

  const updated = await getAuthRepository().updateRolesAndProfiles(user.id, {
    role: 'executor',
    executorProfile,
  });

  const session = await createSession(updated, 'executor');
  recordDomainEvent('auth', 'activate_executor_role', 'ok');
  return session;
}

function assertDevOtpAllowed(
  { phone, role }: RequestPhoneOtp,
  existing: StoredAuthUser | null,
): void {
  if (
    config.NODE_ENV === 'production' &&
    !config.OTP_DEV_FALLBACK &&
    !(existing?.isDemo && isDemoPhoneForRole(phone, role))
  ) {
    const demoPhone = role === 'executor' ? '+7 900 000-00-01' : '+7 900 000-00-00';
    throw new AppError(
      'SMS_UNAVAILABLE',
      `Вход по SMS временно недоступен. Для демонстрации используйте демо-номер ${demoPhone} (код 1234).`,
      503,
    );
  }
}

async function resolveOtpUser(input: RequestPhoneOtp): Promise<StoredAuthUser | null> {
  if (
    config.NODE_ENV === 'production' &&
    !config.OTP_DEV_FALLBACK &&
    !isDemoPhoneForRole(input.phone, input.role)
  ) {
    assertDevOtpAllowed(input, null);
  }
  const existing =
    input.role === 'customer'
      ? await findCustomerByPhone(input.phone)
      : await findExecutorByPhone(input.phone);
  assertDevOtpAllowed(input, existing);
  return existing;
}

export async function requestPhoneOtp(input: RequestPhoneOtp) {
  const existing = await resolveOtpUser(input);
  const challenge = await issuePhoneOtp(input.phone, input.role);
  recordDomainEvent('auth', 'otp_request', 'ok');
  return { ...challenge, existingUser: existing !== null };
}

async function phoneOtpSession(user: StoredAuthUser, role: SwitchableAccountRole) {
  const businessProfile =
    role === 'customer' && user.customerProfile
      ? ((await getCustomerWorkspaceSnapshotByUserId(user.id))?.profile ??
        (await ensureCustomerBusinessProfileForRoleActivation({
          userId: user.id,
          fullName: user.fullName,
          phone: user.phone,
          companyName: user.customerProfile.companyName,
          website: user.customerProfile.companyWebsite,
          position: user.customerProfile.position,
          industry: user.customerProfile.industry,
          businessDescription: user.customerProfile.businessDescription,
        })))
      : null;
  return { ...(await createSession(user, role)), businessProfile };
}

export async function verifyPhoneOtp(input: VerifyPhoneOtp) {
  const existing = await resolveOtpUser(input);
  const challenge = await consumePhoneOtp(input.phone, input.role, input.code);
  if (!existing) {
    recordDomainEvent('auth', 'otp_verify', 'registration_required');
    return {
      status: 'registration_required' as const,
      phone: input.phone,
      verificationToken: await issuePhoneRegistration(challenge),
    };
  }
  const session = await phoneOtpSession(existing, input.role);
  recordDomainEvent('auth', 'otp_verify', 'authenticated');
  return { status: 'authenticated' as const, ...session };
}

export async function completePhoneRegistration(input: CompletePhoneRegistration) {
  const phone = await getPhoneRegistration(input.verificationToken, input.role);
  assertDevOtpAllowed({ phone, role: input.role }, null);
  const repository = getAuthRepository();
  const existingByPhone = await repository.findByPhone(phone);

  if (existingByPhone) {
    const canActivateCustomer =
      input.role === 'customer' &&
      isSwitchableAccount(existingByPhone) &&
      existingByPhone.customerProfile === null;
    const canActivateExecutor =
      input.role === 'executor' &&
      isSwitchableAccount(existingByPhone) &&
      existingByPhone.executorProfile === null;

    if (!canActivateCustomer && !canActivateExecutor) {
      throw new AppError('PHONE_ALREADY_EXISTS', 'Номер телефона уже зарегистрирован', 409);
    }

    if (input.email) {
      await ensureAvailableEmail(normalizeEmail(input.email), existingByPhone.id);
    }

    await consumePhoneRegistration(input.verificationToken, input.role);

    if (canActivateCustomer) {
      const customerProfile: CustomerProfile = {
        companyName: 'Компания заказчика',
        companyWebsite: null,
        businessDescription: null,
        position: null,
        industry: null,
        businessGoal: null,
      };
      await ensureCustomerBusinessProfileForRoleActivation({
        userId: existingByPhone.id,
        fullName: existingByPhone.fullName,
        phone: existingByPhone.phone,
        companyName: customerProfile.companyName,
      });
      const updated = await repository.updateRolesAndProfiles(existingByPhone.id, {
        role: 'customer',
        customerProfile,
      });
      const session = await phoneOtpSession(updated, 'customer');
      recordDomainEvent('auth', 'otp_complete_registration', 'activated_customer_role');
      return session;
    }

    const executorProfile: ExecutorProfile = {
      specialization: 'ИТ-специалист',
      experienceLevel: 'junior',
      skills: ['ИТ'],
      mentorReady: false,
      bio: null,
      verifiedCasesCount: 0,
    };
    await ensureContractorProfileForRoleActivation({
      userId: existingByPhone.id,
      fullName: existingByPhone.fullName,
      phone: existingByPhone.phone,
      displayName: input.fullName.trim() || existingByPhone.fullName,
      specialization: executorProfile.specialization,
      skills: executorProfile.skills,
      bio: executorProfile.bio,
      city: null,
      mentorReady: executorProfile.mentorReady,
      inn: null,
      preferredOrganizationId: null,
    });
    const updated = await repository.updateRolesAndProfiles(existingByPhone.id, {
      role: 'executor',
      executorProfile,
    });
    const session = await phoneOtpSession(updated, 'executor');
    recordDomainEvent('auth', 'otp_complete_registration', 'activated_executor_role');
    return session;
  }

  const email = normalizeEmail(
    input.email ?? `phone-${phone.slice(1)}-${randomUUID()}@${input.role}.local`,
  );
  await ensureAvailableEmail(email);
  await consumePhoneRegistration(input.verificationToken, input.role);
  const user = await repository.create({
    role: input.role,
    phone,
    email,
    passwordHash: hashPassword(randomUUID()),
    fullName: input.fullName,
    customerProfile:
      input.role === 'customer'
        ? {
            companyName: 'Компания заказчика',
            companyWebsite: null,
            businessDescription: null,
            position: null,
            industry: null,
            businessGoal: null,
          }
        : null,
    executorProfile:
      input.role === 'executor'
        ? {
            specialization: 'ИТ-специалист',
            experienceLevel: 'junior',
            skills: ['ИТ'],
            mentorReady: false,
            bio: null,
            verifiedCasesCount: 0,
          }
        : null,
  });
  const session = await phoneOtpSession(user, input.role);
  recordDomainEvent('auth', 'otp_complete_registration', 'ok');
  return session;
}

export async function updateMyCustomerAccount(
  authHeader: string | undefined,
  input: UpdateCustomerAccountRequest,
) {
  const { user, tokenRole } = await resolveAuthenticatedTokenAndUser(authHeader);
  if (resolveEffectiveRole(user, tokenRole) !== 'customer' || !user.customerProfile) {
    throw new AppError('FORBIDDEN_ROLE', 'Доступно только заказчику', 403);
  }
  const { fullName, email, position, ...preferences } = input;
  const normalizedEmail = email ? normalizeEmail(email) : undefined;
  if (normalizedEmail) await ensureAvailableEmail(normalizedEmail, user.id);
  const updated = await getAuthRepository().patchCustomerAccount(user.id, {
    fullName,
    email: normalizedEmail,
    fields: {
      ...(position !== undefined ? { position: position || null } : {}),
      ...(email !== undefined ? { contactEmail: normalizedEmail ?? null } : {}),
    },
    preferences,
  });
  recordDomainEvent('auth', 'customer_account_updated', 'ok');
  return toAuthUser(updated, 'customer');
}

export async function appendMyReadNotificationIds(authHeader: string | undefined, ids: string[]) {
  const { user, tokenRole } = await resolveAuthenticatedTokenAndUser(authHeader);
  if (resolveEffectiveRole(user, tokenRole) !== 'customer' || !user.customerProfile) {
    throw new AppError('FORBIDDEN_ROLE', 'Доступно только заказчику', 403);
  }
  await getAuthRepository().appendReadNotificationIds(user.id, ids);
}

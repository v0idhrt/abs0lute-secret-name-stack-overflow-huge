import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import type {
  AuthSessionResponse,
  AuthUser,
  CustomerPhoneVerifyResponse,
  DemoAccountsResponse,
  ExecutorPhoneVerifyResponse,
  ExecutorUser,
  ExpertUser,
  LoginRequest,
  RegisterCustomerRequest,
  RegisterExecutorRequest,
  SendCustomerPhoneCodeRequest,
  SendCustomerPhoneCodeResponse,
  SendExecutorPhoneCodeRequest,
  SendExecutorPhoneCodeResponse,
  UserRole,
  VerifyCustomerPhoneCodeRequest,
  VerifyExecutorPhoneCodeRequest,
} from '@app/shared';
import { hashPassword, issueAccessToken, verifyAccessToken, verifyPassword } from './auth.crypto';
import { getAuthRepository, type StoredAuthUser } from './auth.repository';
import { getDemoAccountsPreview, normalizeEmail } from './auth.seed';
import { consumePhoneCode, issuePhoneCode, PHONE_CODE_TTL_SECONDS } from './phone-codes';

function toAuthUser(user: StoredAuthUser): AuthUser {
  const base = {
    id: user.id,
    email: user.email,
    phone: user.phone ?? null,
    fullName: user.fullName,
    isDemo: user.isDemo,
    createdAt: user.createdAt.toISOString(),
  };

  if (user.role === 'customer') {
    if (!user.customerProfile) {
      throw new AppError('USER_PROFILE_MISSING', 'Профиль пользователя повреждён', 500);
    }
    return { ...base, role: 'customer', customerProfile: user.customerProfile };
  }

  if (user.role === 'executor') {
    if (!user.executorProfile) {
      throw new AppError('USER_PROFILE_MISSING', 'Профиль пользователя повреждён', 500);
    }
    return { ...base, role: 'executor', executorProfile: user.executorProfile };
  }

  if (user.role === 'manager') {
    return { ...base, role: 'manager' };
  }

  if (user.role === 'expert') {
    return { ...base, role: 'expert' };
  }

  return { ...base, role: 'curator' };
}

async function createSession(user: StoredAuthUser): Promise<AuthSessionResponse> {
  const { token, expiresAt } = await issueAccessToken(user);
  return {
    token,
    expiresAt,
    user: toAuthUser(user),
  };
}

async function loginAs(expectedRole: UserRole, input: LoginRequest): Promise<AuthSessionResponse> {
  const action = `login_${expectedRole}`;
  const user = await getAuthRepository().findByEmail(input.email);

  if (!user || !verifyPassword(input.password, user.passwordHash)) {
    recordDomainEvent('auth', action, 'invalid_credentials');
    throw new AppError('INVALID_CREDENTIALS', 'Неверный email или пароль', 401);
  }

  if (user.role !== expectedRole) {
    recordDomainEvent('auth', action, 'role_mismatch');
    throw new AppError(
      'ROLE_MISMATCH',
      user.role === 'executor'
        ? 'Этот аккаунт зарегистрирован как исполнитель. Используйте вход для исполнителей.'
        : user.role !== 'customer'
          ? 'Этот аккаунт зарегистрирован для другой роли.'
          : 'Этот аккаунт зарегистрирован как заказчик. Используйте вход для заказчиков.',
      403,
    );
  }

  const session = await createSession(user);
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

export async function getCurrentUserFromHeader(authHeader: string | undefined): Promise<AuthUser> {
  if (!authHeader) {
    recordDomainEvent('auth', 'me', 'unauthorized');
    throw unauthorized();
  }

  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1];
  if (!token) {
    recordDomainEvent('auth', 'me', 'unauthorized');
    throw unauthorized();
  }

  try {
    const payload = await verifyAccessToken(token);
    const user = await getAuthRepository().findById(payload.sub);
    if (!user) {
      recordDomainEvent('auth', 'me', 'unauthorized');
      throw unauthorized();
    }
    const authUser = toAuthUser(user);
    recordDomainEvent('auth', 'me', 'ok');
    return authUser;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    recordDomainEvent('auth', 'me', 'unauthorized');
    throw unauthorized();
  }
}

async function findCustomerByPhone(phone: string) {
  const user = await getAuthRepository().findByPhone(phone);
  if (user && user.role !== 'customer') {
    recordDomainEvent('auth', 'customer_phone', 'role_mismatch');
    throw new AppError('ROLE_MISMATCH', 'Этот номер телефона привязан к аккаунту другой роли', 403);
  }
  return user;
}

export async function sendCustomerPhoneCode(
  input: SendCustomerPhoneCodeRequest,
): Promise<SendCustomerPhoneCodeResponse> {
  const existing = await findCustomerByPhone(input.phone);
  const devCode = issuePhoneCode(input.phone);
  recordDomainEvent('auth', 'customer_phone_code_sent', 'ok');
  return {
    normalizedPhone: input.phone,
    isExistingAccount: existing !== null,
    expiresInSeconds: PHONE_CODE_TTL_SECONDS,
    devCode,
  };
}

export async function verifyCustomerPhoneCode(
  input: VerifyCustomerPhoneCodeRequest,
): Promise<CustomerPhoneVerifyResponse> {
  consumePhoneCode(input.phone, input.code);
  const existing = await findCustomerByPhone(input.phone);
  const user =
    existing ??
    (await getAuthRepository().create({
      phone: input.phone,
      email: `phone-${input.phone.replace(/\D+/g, '')}-${randomUUID().slice(0, 8)}@customer.local`,
      passwordHash: hashPassword(randomUUID()),
      role: 'customer',
      fullName: input.fullName.trim(),
      customerProfile: {
        companyName: input.companyName?.trim() || 'Компания заказчика',
        companyWebsite: input.companyWebsite?.trim() || null,
        businessDescription: input.businessDescription?.trim() || null,
        position: null,
        industry: null,
        businessGoal: null,
      },
    }));
  const session = await createSession(user);
  recordDomainEvent('auth', existing ? 'customer_phone_login' : 'customer_phone_registered', 'ok');
  return { ...session, reusedExistingAccount: existing !== null };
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
  const user = toAuthUser(stored);
  return user.role === 'expert' ? user : null;
}

export async function listExpertUsers(): Promise<ExpertUser[]> {
  const rows = await getAuthRepository().listByRole('expert');
  const experts: ExpertUser[] = [];
  for (const row of rows) {
    const user = toAuthUser(row);
    if (user.role === 'expert') {
      experts.push(user);
    }
  }
  return experts;
}

export async function findExecutorById(id: string): Promise<ExecutorUser | null> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return null;
  const stored = await getAuthRepository().findById(id);
  if (stored?.role !== 'executor') return null;
  const user = toAuthUser(stored);
  return user.role === 'executor' ? user : null;
}

async function findExecutorByPhone(phone: string) {
  const user = await getAuthRepository().findByPhone(phone);
  if (user && user.role !== 'executor') {
    recordDomainEvent('auth', 'executor_phone', 'role_mismatch');
    throw new AppError('ROLE_MISMATCH', 'Этот номер телефона привязан к аккаунту другой роли', 403);
  }
  return user;
}

export async function sendExecutorPhoneCode(
  input: SendExecutorPhoneCodeRequest,
): Promise<SendExecutorPhoneCodeResponse> {
  const existing = await findExecutorByPhone(input.phone);
  const devCode = issuePhoneCode(`executor:${input.phone}`);
  recordDomainEvent('auth', 'executor_phone_code_sent', 'ok');
  return {
    normalizedPhone: input.phone,
    isExistingAccount: existing !== null,
    expiresInSeconds: PHONE_CODE_TTL_SECONDS,
    devCode,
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
  const existing = await findExecutorByPhone(input.phone);
  consumePhoneCode(`executor:${input.phone}`, input.code);
  if (existing) {
    recordDomainEvent('auth', 'executor_phone_login', 'ok');
    return { ...(await createSession(existing)), reusedExistingAccount: true };
  }
  const email = input.email
    ? normalizeEmail(input.email)
    : `phone-${input.phone.slice(1)}-${randomUUID()}@executor.local`;
  await ensureAvailableEmail(email);
  const user = await getAuthRepository().create({
    role: 'executor',
    phone: input.phone,
    email,
    passwordHash: hashPassword(randomUUID()),
    fullName: input.fullName,
    executorProfile: {
      specialization: 'ИТ-специалист',
      experienceLevel: 'junior',
      skills: ['ИТ'],
      mentorReady: false,
      bio: null,
      verifiedCasesCount: 0,
    },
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

import { createApp } from '@api/app';
import { config, loadConfig } from '@api/core/config';
import {
  findExecutorById,
  findExpertById,
  listExpertUsers,
  resetAuthRepository,
} from '@api/modules/auth';
import { resetBusinessProfileRepository } from '@api/modules/business-profile';
import {
  findContractorFullProfileByOwnerUserId,
  findPublicContractorById,
  recordSafeDealPenaltyOnContractor,
  resetContractorRepository,
} from '@api/modules/contractor';
import { resetOrganizationsRepository } from '@api/modules/organizations';
import {
  AuthSessionResponseSchema,
  AuthUserSchema,
  ContractorFullProfileSchema,
  CustomerPhoneVerifyResponseSchema,
  DemoAccountsResponseSchema,
  ExecutorPhoneVerifyResponseSchema,
  PhoneOtpChallengeSchema,
  PhoneOtpSessionSchema,
  PhoneOtpVerificationSchema,
  SendCustomerPhoneCodeResponseSchema,
} from '@app/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { getAuthRepository } from './auth.repository';

const DEMO_CUSTOMER = {
  email: 'customer@demo.platform.ru',
  password: 'CustomerDemo2026!',
};

const DEMO_EXECUTOR = {
  email: 'executor@demo.platform.ru',
  password: 'ExecutorDemo2026!',
};

const DEMO_EXPERT_1 = {
  id: '00000000-0000-4000-8000-000000000005',
  email: 'expert@demo.platform.ru',
  password: 'ExpertDemo2026!',
  fullName: 'Игорь Белов',
};

const DEMO_EXPERT_2 = {
  id: '00000000-0000-4000-8000-000000000006',
  email: 'expert2@demo.platform.ru',
  password: 'Expert2Demo2026!',
  fullName: 'Наталья Громова',
};

async function requestJson(
  app: ReturnType<typeof createApp>,
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (options.token) {
    headers.authorization = `Bearer ${options.token}`;
  }

  return app.request(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

async function login(
  app: ReturnType<typeof createApp>,
  role: 'customer' | 'executor' | 'manager' | 'curator' | 'expert',
  email: string,
  password: string,
) {
  return requestJson(app, `/api/v1/auth/login/${role}`, {
    method: 'POST',
    body: { email, password },
  });
}

describe('auth module', () => {
  const app = createApp();

  beforeEach(() => {
    resetAuthRepository();
    resetOrganizationsRepository();
    resetBusinessProfileRepository();
    resetContractorRepository();
  });

  const identity = { phone: '8 (999) 123-45-67', fullName: 'Иван Иванов' };
  const phonePath = '/api/v1/auth/customer/phone/';
  const send = () => requestJson(app, `${phonePath}send-code`, { method: 'POST', body: identity });
  const verify = (code = '123456', overrides = {}) =>
    requestJson(app, `${phonePath}verify-code`, {
      method: 'POST',
      body: { ...identity, phone: '+79991234567', code, ...overrides },
    });

  it('normalizes a phone, registers once and reuses the customer without overwriting the profile', async () => {
    const sent = SendCustomerPhoneCodeResponseSchema.parse(await (await send()).json());
    expect(sent).toEqual({
      normalizedPhone: '+79991234567',
      isExistingAccount: false,
      expiresInSeconds: 600,
      devCode: '123456',
    });
    const first = CustomerPhoneVerifyResponseSchema.parse(
      await (
        await verify('123456', { companyName: 'Компания А', businessDescription: 'Логистика' })
      ).json(),
    );
    expect(first.reusedExistingAccount).toBe(false);
    expect(first.user).toMatchObject({
      role: 'customer',
      phone: sent.normalizedPhone,
      customerProfile: { companyName: 'Компания А', businessDescription: 'Логистика' },
    });
    expect(first.user.email).toMatch(/^phone-79991234567-[\da-f]{8}@customer\.local$/);
    expect((await verify()).status).toBe(400);
    expect(await (await send()).json()).toMatchObject({ isExistingAccount: true });
    const second = CustomerPhoneVerifyResponseSchema.parse(
      await (await verify('123456', { fullName: 'Другое Имя' })).json(),
    );
    expect(second.reusedExistingAccount).toBe(true);
    expect(second.user).toEqual(first.user);
    const me = await requestJson(app, '/api/v1/auth/me', { token: second.token });
    expect(await me.json()).toEqual(first.user);
  });

  it('rejects missing, expired, exhausted and reset codes, and allows a fifth valid attempt', async () => {
    expect(await (await verify()).json()).toMatchObject({
      error: { code: 'INVALID_VERIFICATION_CODE' },
    });
    await send();
    for (let i = 0; i < 5; i++) expect((await verify('000000')).status).toBe(400);
    expect((await verify()).status).toBe(400);
    await send();
    const now = Date.now;
    try {
      Date.now = () => now() + 600000;
      expect((await verify()).status).toBe(400);
    } finally {
      Date.now = now;
    }
    await send();
    resetAuthRepository();
    expect((await verify()).status).toBe(400);
    await send();
    for (let i = 0; i < 4; i++) expect((await verify('000000')).status).toBe(400);
    expect((await verify()).status).toBe(200);
  });

  it('rejects invalid phone numbers and seamlessly activates customer role on an existing executor phone', async () => {
    expect(
      (
        await requestJson(app, `${phonePath}send-code`, {
          method: 'POST',
          body: { ...identity, phone: '12' },
        })
      ).status,
    ).toBe(400);
    await send();
    const existingExecutor = await getAuthRepository().create({
      role: 'executor',
      email: 'other@example.ru',
      passwordHash: 'unused',
      phone: '+79991234567',
      fullName: 'Другой Пользователь',
      executorProfile: {
        specialization: 'Интегратор',
        experienceLevel: 'middle',
        skills: ['1С'],
        mentorReady: false,
        bio: null,
        verifiedCasesCount: 0,
      },
    });
    const sent = await send();
    expect(sent.status).toBe(200);
    expect(await sent.json()).toMatchObject({ isExistingAccount: false });
    const verified = await verify();
    expect(verified.status).toBe(200);
    const session = CustomerPhoneVerifyResponseSchema.parse(await verified.json());
    expect(session.reusedExistingAccount).toBe(true);
    expect(session.user).toMatchObject({
      id: existingExecutor.id,
      role: 'customer',
      hasCustomerProfile: true,
      hasExecutorProfile: true,
    });
  });

  it.each(['manager', 'curator'] as const)(
    'authenticates %s and checks role and password',
    async (role) => {
      const email = `${role}@demo.platform.ru`;
      const password = role === 'manager' ? 'ManagerDemo2026!' : 'CuratorDemo2026!';
      const response = await login(app, role, email, password);
      expect(response.status).toBe(200);
      const { user, token } = AuthSessionResponseSchema.parse(await response.json());
      expect(user.role).toBe(role);
      expect(await (await requestJson(app, '/api/v1/auth/me', { token })).json()).toEqual(user);
      expect((await login(app, role, email, 'wrongpassword')).status).toBe(401);
      expect((await login(app, role, DEMO_EXECUTOR.email, DEMO_EXECUTOR.password)).status).toBe(
        403,
      );
    },
  );

  const executorPhone = (step: string, extra = {}) =>
    requestJson(app, `/api/v1/auth/executor/phone/${step}`, {
      method: 'POST',
      body: { ...identity, code: '123456', personalDataConsent: true, ...extra },
    });

  it('registers by OTP, consumes the code and reuses the original executor', async () => {
    expect(await (await executorPhone('send-code')).json()).toMatchObject({
      isExistingAccount: false,
    });
    expect((await executorPhone('verify-code', { personalDataConsent: false })).status).toBe(400);
    const first = ExecutorPhoneVerifyResponseSchema.parse(
      await (await executorPhone('verify-code', { email: 'NAME@example.org' })).json(),
    );
    expect(first).toMatchObject({
      reusedExistingAccount: false,
      user: { role: 'executor', email: 'name@example.org', phone: '+79991234567' },
    });
    expect((await executorPhone('verify-code')).status).toBe(400);
    expect(await (await executorPhone('send-code')).json()).toMatchObject({
      isExistingAccount: true,
    });
    expect(
      await (await executorPhone('verify-code', { fullName: 'Другое имя' })).json(),
    ).toMatchObject({ user: first.user, reusedExistingAccount: true });
    expect((await send()).status).toBe(200);
  });

  it('rejects duplicate email and seamlessly activates executor role on an existing customer phone', async () => {
    await executorPhone('send-code');
    expect((await executorPhone('verify-code', { email: DEMO_CUSTOMER.email })).status).toBe(409);
    await send();
    const customerRes = await verify();
    expect(customerRes.status).toBe(200);
    const customerSession = CustomerPhoneVerifyResponseSchema.parse(await customerRes.json());

    const executorSend = await executorPhone('send-code');
    expect(executorSend.status).toBe(200);
    expect(await executorSend.json()).toMatchObject({ isExistingAccount: false });

    const executorVerify = await executorPhone('verify-code');
    expect(executorVerify.status).toBe(200);
    const executorSession = ExecutorPhoneVerifyResponseSchema.parse(await executorVerify.json());
    expect(executorSession.reusedExistingAccount).toBe(true);
    expect(executorSession.user).toMatchObject({
      id: customerSession.user.id,
      role: 'executor',
      hasCustomerProfile: true,
      hasExecutorProfile: true,
    });
  });
  it.each(['manager', 'curator', 'expert'] as const)(
    'rejects a %s phone on both OTP paths',
    async (role) => {
      await send();
      await executorPhone('send-code');
      await getAuthRepository().create({
        role,
        phone: '+79991234567',
        email: 'staff@example.org',
        passwordHash: 'unused',
        fullName: 'Дежурный сотрудник',
      });
      for (const response of [
        await verify(),
        await send(),
        await executorPhone('verify-code'),
        await executorPhone('send-code'),
      ]) {
        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({ error: { code: 'ROLE_MISMATCH' } });
      }
    },
  );

  it('lists all six demo accounts including two Association experts matching the shared contract', async () => {
    const res = await requestJson(app, '/api/v1/auth/demo-accounts');
    expect(res.status).toBe(200);

    const body = DemoAccountsResponseSchema.parse(await res.json());
    expect(body.accounts).toHaveLength(6);
    expect(body.accounts.map((account) => account.role)).toEqual([
      'customer',
      'executor',
      'manager',
      'curator',
      'expert',
      'expert',
    ]);
    expect(body.accounts[0]?.email).toBe(DEMO_CUSTOMER.email);
    expect(body.accounts[1]?.email).toBe(DEMO_EXECUTOR.email);
    expect(body.accounts[4]).toMatchObject({
      role: 'expert',
      email: DEMO_EXPERT_1.email,
      demoPassword: DEMO_EXPERT_1.password,
      fullName: DEMO_EXPERT_1.fullName,
    });
    expect(body.accounts[5]).toMatchObject({
      role: 'expert',
      email: DEMO_EXPERT_2.email,
      demoPassword: DEMO_EXPERT_2.password,
      fullName: DEMO_EXPERT_2.fullName,
    });
  });

  it('logs in both Association demo experts, resolves /me, enforces ROLE_MISMATCH, and exposes read facades without open registration', async () => {
    for (const demoExpert of [DEMO_EXPERT_1, DEMO_EXPERT_2]) {
      const loginRes = await login(app, 'expert', demoExpert.email, demoExpert.password);
      expect(loginRes.status).toBe(200);

      const session = AuthSessionResponseSchema.parse(await loginRes.json());
      expect(session.user).toMatchObject({
        id: demoExpert.id,
        role: 'expert',
        email: demoExpert.email,
        fullName: demoExpert.fullName,
        isDemo: true,
      });

      const meRes = await requestJson(app, '/api/v1/auth/me', { token: session.token });
      expect(meRes.status).toBe(200);
      expect(AuthUserSchema.parse(await meRes.json())).toEqual(session.user);
    }

    // Wrong password -> 401 INVALID_CREDENTIALS
    const badPassword = await login(app, 'expert', DEMO_EXPERT_1.email, 'WrongPassword!');
    expect(badPassword.status).toBe(401);
    expect(await badPassword.json()).toMatchObject({ error: { code: 'INVALID_CREDENTIALS' } });

    // Non-expert calling /login/expert -> 403 ROLE_MISMATCH
    const customerAsExpert = await login(
      app,
      'expert',
      DEMO_CUSTOMER.email,
      DEMO_CUSTOMER.password,
    );
    expect(customerAsExpert.status).toBe(403);
    expect(await customerAsExpert.json()).toMatchObject({ error: { code: 'ROLE_MISMATCH' } });

    // Expert calling /login/customer and /login/executor -> 403 ROLE_MISMATCH
    for (const wrongRole of ['customer', 'executor'] as const) {
      const wrongRoleRes = await login(app, wrongRole, DEMO_EXPERT_1.email, DEMO_EXPERT_1.password);
      expect(wrongRoleRes.status).toBe(403);
      expect(await wrongRoleRes.json()).toMatchObject({ error: { code: 'ROLE_MISMATCH' } });
    }

    // No public /register/expert endpoint (FLOW 07 Section 07.06)
    const registerExpertRes = await requestJson(app, '/api/v1/auth/register/expert', {
      method: 'POST',
      body: { email: 'self@expert.ru', password: 'Password123!', fullName: 'Самозванец' },
    });
    expect(registerExpertRes.status).toBe(404);

    // Public read facades for expert module
    const experts = await listExpertUsers();
    expect(experts).toHaveLength(2);
    expect(experts.map((expert) => expert.email).sort()).toEqual(
      [DEMO_EXPERT_1.email, DEMO_EXPERT_2.email].sort(),
    );
    expect(await findExpertById(DEMO_EXPERT_1.id)).toMatchObject({
      id: DEMO_EXPERT_1.id,
      role: 'expert',
      email: DEMO_EXPERT_1.email,
    });
    expect(await findExpertById('00000000-0000-4000-8000-000000000001')).toBeNull();
    expect(await findExpertById('not-a-uuid')).toBeNull();
  });

  it('logs in the demo customer', async () => {
    const res = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);
    expect(res.status).toBe(200);

    const session = AuthSessionResponseSchema.parse(await res.json());
    expect(session.token).not.toHaveLength(0);
    expect(new Date(session.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(session.user.role).toBe('customer');
    if (session.user.role === 'customer') {
      expect(session.user.customerProfile.companyName).toBe('АО «ЛогистикПром»');
      expect(session.user.isDemo).toBe(true);
    }
  });

  it('logs in the demo executor', async () => {
    const res = await login(app, 'executor', DEMO_EXECUTOR.email, DEMO_EXECUTOR.password);
    expect(res.status).toBe(200);

    const session = AuthSessionResponseSchema.parse(await res.json());
    expect(session.user.role).toBe('executor');
    if (session.user.role === 'executor') {
      expect(session.user.executorProfile.skills).toContain('LLM / RAG');
      expect(session.user.executorProfile.verifiedCasesCount).toBe(3);
    }
  });

  it('rejects login through the wrong role endpoint with 403 ROLE_MISMATCH', async () => {
    const res = await login(app, 'executor', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);
    expect(res.status).toBe(403);

    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ROLE_MISMATCH');
  });

  it('rejects a wrong password with 401 INVALID_CREDENTIALS', async () => {
    const res = await login(app, 'customer', DEMO_CUSTOMER.email, 'wrong-password');
    expect(res.status).toBe(401);

    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('registers a customer and rejects a duplicate email', async () => {
    const payload = {
      email: 'novyi.zakazchik@example.com',
      password: 'CustomerPass2026!',
      fullName: 'Иван Петров',
      companyName: 'ООО «Северный путь»',
      position: 'Руководитель цифровизации',
      industry: 'Ритейл',
      businessGoal: 'Автоматизировать обработку обращений клиентов.',
    };

    const res = await requestJson(app, '/api/v1/auth/register/customer', {
      method: 'POST',
      body: payload,
    });
    expect(res.status).toBe(201);

    const session = AuthSessionResponseSchema.parse(await res.json());
    expect(session.user.role).toBe('customer');
    if (session.user.role === 'customer') {
      expect(session.user.customerProfile.industry).toBe('Ритейл');
      expect(session.user.isDemo).toBe(false);
    }

    const duplicate = await requestJson(app, '/api/v1/auth/register/customer', {
      method: 'POST',
      body: payload,
    });
    expect(duplicate.status).toBe(409);

    const duplicateBody = (await duplicate.json()) as { error: { code: string } };
    expect(duplicateBody.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('registers a customer with minimal onboarding fields (BusinessProfile principle)', async () => {
    const res = await requestJson(app, '/api/v1/auth/register/customer', {
      method: 'POST',
      body: {
        email: 'minimal.customer@example.com',
        password: 'CustomerPass2026!',
        fullName: 'Ольга Лебедева',
        companyName: 'ООО «Альфа»',
      },
    });
    expect(res.status).toBe(201);

    const session = AuthSessionResponseSchema.parse(await res.json());
    expect(session.user.role).toBe('customer');
    if (session.user.role === 'customer') {
      expect(session.user.customerProfile.companyName).toBe('ООО «Альфа»');
      expect(session.user.customerProfile.companyWebsite).toBeNull();
      expect(session.user.customerProfile.businessDescription).toBeNull();
      expect(session.user.customerProfile.position).toBeNull();
      expect(session.user.customerProfile.industry).toBeNull();
      expect(session.user.customerProfile.businessGoal).toBeNull();
    }
  });

  it('registers an executor with default profile flags', async () => {
    const res = await requestJson(app, '/api/v1/auth/register/executor', {
      method: 'POST',
      body: {
        email: 'novyi.ispolnitel@example.com',
        password: 'ExecutorPass2026!',
        fullName: 'Павел Орлов',
        specialization: 'Data Engineer',
        experienceLevel: 'senior',
        skills: ['Python', 'Airflow'],
      },
    });
    expect(res.status).toBe(201);

    const session = AuthSessionResponseSchema.parse(await res.json());
    expect(session.user.role).toBe('executor');
    if (session.user.role === 'executor') {
      expect(session.user.executorProfile.mentorReady).toBe(false);
      expect(session.user.executorProfile.bio).toBeNull();
      expect(session.user.executorProfile.verifiedCasesCount).toBe(0);
    }
  });

  it('returns the current user for a valid Bearer token', async () => {
    const loginRes = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);
    const session = AuthSessionResponseSchema.parse(await loginRes.json());

    const res = await requestJson(app, '/api/v1/auth/me', { token: session.token });
    expect(res.status).toBe(200);
    const user = AuthUserSchema.parse(await res.json());
    expect(user.id).toBe(session.user.id);
    expect(user.email).toBe(DEMO_CUSTOMER.email);
  });

  it('rejects missing or invalid Bearer tokens with 401 UNAUTHORIZED', async () => {
    const missing = await requestJson(app, '/api/v1/auth/me');
    expect(missing.status).toBe(401);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('UNAUTHORIZED');

    const invalid = await requestJson(app, '/api/v1/auth/me', { token: 'not-a-jwt' });
    expect(invalid.status).toBe(401);
    expect(((await invalid.json()) as { error: { code: string } }).error.code).toBe('UNAUTHORIZED');
  });

  it('formats validation failures as 400 VALIDATION_ERROR', async () => {
    const res = await requestJson(app, '/api/v1/auth/register/customer', {
      method: 'POST',
      body: { email: 'not-an-email' },
    });
    expect(res.status).toBe(400);

    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message.length).toBeGreaterThan(0);
  });

  it('publishes auth endpoints in the OpenAPI document', async () => {
    const res = await requestJson(app, '/api/openapi.json');
    expect(res.status).toBe(200);

    const spec = (await res.json()) as { paths: Record<string, unknown> };
    expect(spec.paths['/api/v1/auth/demo-accounts']).toBeDefined();
    expect(spec.paths['/api/v1/auth/register/customer']).toBeDefined();
    expect(spec.paths['/api/v1/auth/register/executor']).toBeDefined();
    expect(spec.paths['/api/v1/auth/login/customer']).toBeDefined();
    expect(spec.paths['/api/v1/auth/login/executor']).toBeDefined();
    expect(spec.paths['/api/v1/auth/login/manager']).toBeDefined();
    expect(spec.paths['/api/v1/auth/login/curator']).toBeDefined();
    expect(spec.paths['/api/v1/auth/login/expert']).toBeDefined();
    expect(spec.paths['/api/v1/auth/register/expert']).toBeUndefined();
    expect(spec.paths['/api/v1/auth/executor/phone/send-code']).toBeDefined();
    expect(spec.paths['/api/v1/auth/executor/phone/verify-code']).toBeDefined();
    expect(spec.paths['/api/v1/auth/me']).toBeDefined();
    expect(spec.paths['/api/v1/auth/switch-role']).toBeDefined();
    expect(spec.paths['/api/v1/auth/activate-role/customer']).toBeDefined();
    expect(spec.paths['/api/v1/auth/activate-role/executor']).toBeDefined();
  });

  it('requires profile onboarding (409) before switching role and blocks staff accounts (403)', async () => {
    const customerLogin = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);
    const customerSession = AuthSessionResponseSchema.parse(await customerLogin.json());

    expect(customerSession.user.hasCustomerProfile).toBe(true);
    expect(customerSession.user.hasExecutorProfile).toBe(false);
    expect(customerSession.user.availableRoles).toEqual(['customer']);
    expect(customerSession.user.activeOrganizationId).toBeTruthy();

    // Switching to executor without executorProfile -> 409 ROLE_PROFILE_ONBOARDING_REQUIRED
    const switchRes = await requestJson(app, '/api/v1/auth/switch-role', {
      method: 'POST',
      token: customerSession.token,
      body: { targetRole: 'executor' },
    });
    expect(switchRes.status).toBe(409);
    expect(await switchRes.json()).toMatchObject({
      error: { code: 'ROLE_PROFILE_ONBOARDING_REQUIRED' },
    });

    // Staff account (manager) cannot switch or activate customer/executor roles -> 403
    const managerLogin = await login(
      app,
      'manager',
      'manager@demo.platform.ru',
      'ManagerDemo2026!',
    );
    const managerSession = AuthSessionResponseSchema.parse(await managerLogin.json());

    const staffSwitch = await requestJson(app, '/api/v1/auth/switch-role', {
      method: 'POST',
      token: managerSession.token,
      body: { targetRole: 'customer' },
    });
    expect(staffSwitch.status).toBe(403);
    expect(await staffSwitch.json()).toMatchObject({
      error: { code: 'ROLE_SWITCH_FORBIDDEN' },
    });

    const staffActivate = await requestJson(app, '/api/v1/auth/activate-role/customer', {
      method: 'POST',
      token: managerSession.token,
      body: { companyName: 'ООО «Тест»' },
    });
    expect(staffActivate.status).toBe(403);
  });

  it('activates executor role from customer with unverified FLOW 01 status, switches roles freely, and keeps findExecutorById & listByRole working', async () => {
    const customerReg = await requestJson(app, '/api/v1/auth/register/customer', {
      method: 'POST',
      body: {
        email: 'dual.role@example.ru',
        password: 'DualRolePass2026!',
        fullName: 'Сергей Двойной',
        companyName: 'ООО «Двойная Роль»',
      },
    });
    expect(customerReg.status).toBe(201);
    const initialSession = AuthSessionResponseSchema.parse(await customerReg.json());

    // Activate executor role
    const activateRes = await requestJson(app, '/api/v1/auth/activate-role/executor', {
      method: 'POST',
      token: initialSession.token,
      body: {
        specialization: 'Интегратор 1С и CRM',
        experienceLevel: 'senior',
        skills: ['1С', 'Битрикс24', 'REST API'],
        bio: 'Внедряю интеграции для торговых компаний.',
        city: 'Москва',
        inn: '7710140679',
      },
    });
    expect(activateRes.status).toBe(201);

    const executorSession = AuthSessionResponseSchema.parse(await activateRes.json());
    expect(executorSession.user.role).toBe('executor');
    expect(executorSession.user.hasCustomerProfile).toBe(true);
    expect(executorSession.user.hasExecutorProfile).toBe(true);
    expect(executorSession.user.availableRoles).toEqual(['customer', 'executor']);
    expect(executorSession.user.activeOrganizationId).toBeTruthy();
    if (executorSession.user.role === 'executor') {
      expect(executorSession.user.executorProfile.verifiedCasesCount).toBe(0);
    }

    // ContractorProfile is provisioned in unverified FLOW 01 initial status ('draft', NOT 'approved')
    const contractorProfile = await findContractorFullProfileByOwnerUserId(executorSession.user.id);
    expect(contractorProfile).not.toBeNull();
    expect(contractorProfile?.verificationStatus).toBe('draft');
    expect(contractorProfile?.organizationId).toBeTruthy();
    expect(await findPublicContractorById(contractorProfile?.id ?? '')).toBeNull();

    // Switch back to customer
    const backToCustomerRes = await requestJson(app, '/api/v1/auth/switch-role', {
      method: 'POST',
      token: executorSession.token,
      body: { targetRole: 'customer' },
    });
    expect(backToCustomerRes.status).toBe(200);
    const customerSession = AuthSessionResponseSchema.parse(await backToCustomerRes.json());
    expect(customerSession.user.role).toBe('customer');
    expect(customerSession.user.availableRoles).toEqual(['customer', 'executor']);

    // /me respects the switched JWT role
    const meCustomerRes = await requestJson(app, '/api/v1/auth/me', {
      token: customerSession.token,
    });
    expect(meCustomerRes.status).toBe(200);
    expect(AuthUserSchema.parse(await meCustomerRes.json()).role).toBe('customer');

    // CRITICAL FLOW 08 invariant: findExecutorById & listByRole('executor') STILL find the user
    // even when active role is switched to 'customer'!
    const executorFacade = await findExecutorById(customerSession.user.id);
    expect(executorFacade).not.toBeNull();
    expect(executorFacade?.role).toBe('executor');
    expect(executorFacade?.id).toBe(customerSession.user.id);

    const allExecutors = await getAuthRepository().listByRole('executor');
    expect(allExecutors.some((u) => u.id === customerSession.user.id)).toBe(true);

    // Direct email login into either role works seamlessly once both profiles exist
    const directExecutorLogin = await login(
      app,
      'executor',
      'dual.role@example.ru',
      'DualRolePass2026!',
    );
    expect(directExecutorLogin.status).toBe(200);
    expect(AuthSessionResponseSchema.parse(await directExecutorLogin.json()).user.role).toBe(
      'executor',
    );
  });

  it('activates customer role from executor and preserves active account restrictions across role switches', async () => {
    const executorLogin = await login(app, 'executor', DEMO_EXECUTOR.email, DEMO_EXECUTOR.password);
    const executorSession = AuthSessionResponseSchema.parse(await executorLogin.json());
    expect(executorSession.user.hasActiveAccountRestriction).toBe(false);

    // Record a blocking violation on Maria's contractor profile
    const mariaContractor = await findContractorFullProfileByOwnerUserId(executorSession.user.id);
    expect(mariaContractor).not.toBeNull();
    await recordSafeDealPenaltyOnContractor({
      contractorId: mariaContractor?.id ?? '',
      eventKey: 'test-restriction-persist-1',
      violationDecision: {
        id: 'viol-blocking-test',
        dealId: 'deal-test-1',
        obligationUnitId: 'deal-test-1',
        severity: 'blocking_restriction',
        publicSummary: 'Временное ограничение на новые сделки по решению куратора',
        internalDetails: 'Нарушение обязательств по этапу',
        blocksNewRecommendations: true,
        blocksNewInvitations: true,
        publiclyDisclosable: true,
        decidedAt: new Date().toISOString(),
        revokedAt: null,
        version: 1,
      },
    });

    // Activate customer role on the restricted account
    const activateCustomerRes = await requestJson(app, '/api/v1/auth/activate-role/customer', {
      method: 'POST',
      token: executorSession.token,
      body: {
        companyName: 'ИП Ковалёва — Заказчик',
        industry: 'ИТ, SaaS и цифровые сервисы',
        inn: '500100732259',
      },
    });
    expect(activateCustomerRes.status).toBe(201);

    const customerSession = AuthSessionResponseSchema.parse(await activateCustomerRes.json());
    expect(customerSession.user.role).toBe('customer');
    expect(customerSession.user.availableRoles).toEqual(['customer', 'executor']);
    // Account restriction MUST NOT be lifted by switching to customer role
    expect(customerSession.user.hasActiveAccountRestriction).toBe(true);
    expect(customerSession.user.accountRestrictionSummary).toContain(
      'Временное ограничение на новые сделки',
    );

    // /me in customer mode still reports the active restriction
    const meRes = await requestJson(app, '/api/v1/auth/me', { token: customerSession.token });
    expect(meRes.status).toBe(200);
    const meUser = AuthUserSchema.parse(await meRes.json());
    expect(meUser.role).toBe('customer');
    expect(meUser.hasActiveAccountRestriction).toBe(true);

    // Switching back to executor keeps the restriction and both profiles intact
    const backToExecutorRes = await requestJson(app, '/api/v1/auth/switch-role', {
      method: 'POST',
      token: customerSession.token,
      body: { targetRole: 'executor' },
    });
    expect(backToExecutorRes.status).toBe(200);
    const backExecutorSession = AuthSessionResponseSchema.parse(await backToExecutorRes.json());
    expect(backExecutorSession.user.role).toBe('executor');
    expect(backExecutorSession.user.hasActiveAccountRestriction).toBe(true);
  });

  it('persists manager suspension across role switches and supports dual-role phone OTP login', async () => {
    // Register customer by phone, then activate executor role
    await send();
    const customerOtp = CustomerPhoneVerifyResponseSchema.parse(
      await (await verify('123456', { companyName: 'ООО «Телефонный Бизнес»' })).json(),
    );

    const activateExecRes = await requestJson(app, '/api/v1/auth/activate-role/executor', {
      method: 'POST',
      token: customerOtp.token,
      body: {
        specialization: 'Backend-разработчик',
        experienceLevel: 'middle',
        skills: ['TypeScript', 'PostgreSQL'],
      },
    });
    expect(activateExecRes.status).toBe(201);
    const execSession = AuthSessionResponseSchema.parse(await activateExecRes.json());
    const contractor = await findContractorFullProfileByOwnerUserId(execSession.user.id);
    expect(contractor).not.toBeNull();

    // Manager suspends the contractor profile
    const managerLogin = await login(
      app,
      'manager',
      'manager@demo.platform.ru',
      'ManagerDemo2026!',
    );
    const managerSession = AuthSessionResponseSchema.parse(await managerLogin.json());
    const suspendRes = await requestJson(
      app,
      `/api/v1/contractor/manager/applications/${contractor?.id}/decide`,
      {
        method: 'POST',
        token: managerSession.token,
        body: {
          decision: 'suspended',
          comment: 'Приостановка допуска на время проверки документов',
        },
      },
    );
    expect(suspendRes.status).toBe(200);

    // Switch back to customer via phone OTP — works for dual-role account and preserves suspension restriction
    const sendAgain = await send();
    expect(sendAgain.status).toBe(200);
    const phoneCustomerRelogin = CustomerPhoneVerifyResponseSchema.parse(
      await (await verify('123456')).json(),
    );
    expect(phoneCustomerRelogin.reusedExistingAccount).toBe(true);
    expect(phoneCustomerRelogin.user.role).toBe('customer');
    expect(phoneCustomerRelogin.user.hasActiveAccountRestriction).toBe(true);
    expect(phoneCustomerRelogin.user.accountRestrictionSummary).toContain(
      'Приостановка допуска на время проверки документов',
    );
  });
});

it('registers a customer only after verifying the PoDelu OTP', async () => {
  const app = createApp();
  const phone = '8 (999) 123-45-90';
  const role = 'customer';
  const send = () =>
    requestJson(app, '/api/v1/auth/otp/request', { method: 'POST', body: { phone, role } });
  const issued = await send();
  expect(issued.status).toBe(200);
  const challenge = PhoneOtpChallengeSchema.parse(await issued.json());
  expect(challenge).toMatchObject({
    phone: '+79991234590',
    existingUser: false,
    retryAfterSeconds: 30,
  });
  expect((await send()).status).toBe(429);

  const verify = () =>
    requestJson(app, '/api/v1/auth/otp/verify', {
      method: 'POST',
      body: { phone, role, code: challenge.devCode },
    });
  const verified = await verify();
  expect(verified.status).toBe(200);
  const registration = PhoneOtpVerificationSchema.parse(await verified.json());
  if (registration.status !== 'registration_required') throw new Error('Expected registration');
  expect(registration.status).toBe('registration_required');
  expect((await verify()).status).toBe(400);
  const complete = () =>
    requestJson(app, '/api/v1/auth/otp/complete-registration', {
      method: 'POST',
      body: { role, verificationToken: registration.verificationToken, fullName: 'Анна Сергеева' },
    });
  const completed = await complete();
  expect(completed.status).toBe(200);
  const session = PhoneOtpSessionSchema.parse(await completed.json());
  expect(session.businessProfile?.organizationId).toBeTruthy();
  expect((await complete()).status).toBe(400);

  const patch = await requestJson(app, '/api/v1/auth/me', {
    method: 'PATCH',
    token: session.token,
    body: {
      fullName: 'Анна Волкова',
      position: 'Директор',
      email: 'anna@example.com',
      notificationsMuted: true,
    },
  });
  expect(patch.status).toBe(200);
  const me = await requestJson(app, '/api/v1/auth/me', { token: session.token });
  expect(await me.json()).toMatchObject({
    fullName: 'Анна Волкова',
    customerProfile: {
      position: 'Директор',
      preferences: { notificationsMuted: true, prefillCompany: true },
    },
  });
});

it('logs the seeded demo executor in through the PoDelu OTP gate', async () => {
  const app = createApp();
  const phone = '+79000000001';
  const role = 'executor';
  const issued = await requestJson(app, '/api/v1/auth/otp/request', {
    method: 'POST',
    body: { phone, role },
  });
  expect(issued.status).toBe(200);
  const challenge = PhoneOtpChallengeSchema.parse(await issued.json());
  expect(challenge).toMatchObject({ existingUser: true, devCode: '1234' });

  const verified = await requestJson(app, '/api/v1/auth/otp/verify', {
    method: 'POST',
    body: { phone, role, code: '1234' },
  });
  expect(verified.status).toBe(200);
  const session = PhoneOtpSessionSchema.parse(await verified.json());
  expect(session.user).toMatchObject({ role: 'executor', phone });

  const profile = await requestJson(app, '/api/v1/contractor/me', { token: session.token });
  expect(profile.status).toBe(200);
  const body = ContractorFullProfileSchema.parse(await profile.json());
  expect(body).toMatchObject({
    id: 'contractor-demo-maria-kovaleva',
    ownerUserId: session.user.id,
    verificationStatus: 'approved',
  });
  expect(body.cases.length).toBeGreaterThan(0);
});

it('allows repeated demo OTP login in production while blocking non-demo phones when OTP_DEV_FALLBACK is false', async () => {
  const originalEnv = config.NODE_ENV;
  const originalFallback = config.OTP_DEV_FALLBACK;
  config.NODE_ENV = 'production';
  config.OTP_DEV_FALLBACK = false;
  try {
    resetAuthRepository();
    const app = createApp();

    // Demo customer and demo executor can log in back-to-back without hitting a 30s cooldown,
    // and devCode is omitted when OTP_DEV_FALLBACK=false in production.
    for (const { phone, role } of [
      { phone: '+79000000000', role: 'customer' },
      { phone: '+79000000000', role: 'customer' },
      { phone: '+79000000001', role: 'executor' },
      { phone: '+79000000001', role: 'executor' },
    ] as const) {
      const issued = await requestJson(app, '/api/v1/auth/otp/request', {
        method: 'POST',
        body: { phone, role },
      });
      expect(issued.status).toBe(200);
      const challenge = PhoneOtpChallengeSchema.parse(await issued.json());
      expect(challenge).toMatchObject({ existingUser: true });
      expect(challenge.devCode).toBeUndefined();

      const verified = await requestJson(app, '/api/v1/auth/otp/verify', {
        method: 'POST',
        body: { phone, role, code: '1234' },
      });
      expect(verified.status).toBe(200);
      const session = PhoneOtpSessionSchema.parse(await verified.json());
      expect(session.user.role).toBe(role);
    }

    // Non-demo phone numbers in production receive 503 SMS_UNAVAILABLE when OTP_DEV_FALLBACK=false.
    const blockedCustomer = await requestJson(app, '/api/v1/auth/otp/request', {
      method: 'POST',
      body: { phone: '+79995556677', role: 'customer' },
    });
    expect(blockedCustomer.status).toBe(503);
    expect(await blockedCustomer.json()).toMatchObject({
      error: {
        code: 'SMS_UNAVAILABLE',
        message: expect.stringContaining('+7 900 000-00-00'),
      },
    });

    const blockedExecutor = await requestJson(app, '/api/v1/auth/otp/request', {
      method: 'POST',
      body: { phone: '+79995556678', role: 'executor' },
    });
    expect(blockedExecutor.status).toBe(503);
    expect(await blockedExecutor.json()).toMatchObject({
      error: {
        code: 'SMS_UNAVAILABLE',
        message: expect.stringContaining('+7 900 000-00-01'),
      },
    });
  } finally {
    config.NODE_ENV = originalEnv;
    config.OTP_DEV_FALLBACK = originalFallback;
  }
});

it('registers a brand-new non-demo phone end-to-end in production when OTP_DEV_FALLBACK is true', async () => {
  expect(loadConfig({ OTP_DEV_FALLBACK: 'false' }).OTP_DEV_FALLBACK).toBe(false);
  expect(loadConfig({}).OTP_DEV_FALLBACK).toBe(true);

  const originalEnv = config.NODE_ENV;
  const originalFallback = config.OTP_DEV_FALLBACK;
  config.NODE_ENV = 'production';
  config.OTP_DEV_FALLBACK = true;
  try {
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetOrganizationsRepository();
    const app = createApp();
    const phone = '+79991112233';

    const issued = await requestJson(app, '/api/v1/auth/otp/request', {
      method: 'POST',
      body: { phone, role: 'customer' },
    });
    expect(issued.status).toBe(200);
    const challenge = PhoneOtpChallengeSchema.parse(await issued.json());
    expect(challenge.existingUser).toBe(false);
    expect(challenge.devCode).toMatch(/^\d{4}$/);

    const verified = await requestJson(app, '/api/v1/auth/otp/verify', {
      method: 'POST',
      body: { phone, role: 'customer', code: challenge.devCode },
    });
    expect(verified.status).toBe(200);
    const verification = PhoneOtpVerificationSchema.parse(await verified.json());
    expect(verification.status).toBe('registration_required');
    if (verification.status !== 'registration_required') throw new Error('Expected registration');

    const completed = await requestJson(app, '/api/v1/auth/otp/complete-registration', {
      method: 'POST',
      body: {
        role: 'customer',
        verificationToken: verification.verificationToken,
        fullName: 'Новый Заказчик',
      },
    });
    expect(completed.status).toBe(200);
    const session = PhoneOtpSessionSchema.parse(await completed.json());
    expect(session.user).toMatchObject({
      role: 'customer',
      phone,
      fullName: 'Новый Заказчик',
      isDemo: false,
      hasCustomerProfile: true,
    });
  } finally {
    config.NODE_ENV = originalEnv;
    config.OTP_DEV_FALLBACK = originalFallback;
  }
});

it('activates executor role on an existing customer phone via PoDelu OTP without 403 or 409', async () => {
  resetAuthRepository();
  resetBusinessProfileRepository();
  resetContractorRepository();
  resetOrganizationsRepository();
  const app = createApp();
  const phone = '+79992223344';

  // Step 1: Register as customer via OTP.
  const cReq = PhoneOtpChallengeSchema.parse(
    await (
      await requestJson(app, '/api/v1/auth/otp/request', {
        method: 'POST',
        body: { phone, role: 'customer' },
      })
    ).json(),
  );
  const cVerify = PhoneOtpVerificationSchema.parse(
    await (
      await requestJson(app, '/api/v1/auth/otp/verify', {
        method: 'POST',
        body: { phone, role: 'customer', code: cReq.devCode },
      })
    ).json(),
  );
  if (cVerify.status !== 'registration_required') throw new Error('Expected registration_required');
  const cDone = await requestJson(app, '/api/v1/auth/otp/complete-registration', {
    method: 'POST',
    body: {
      role: 'customer',
      verificationToken: cVerify.verificationToken,
      fullName: 'Анна Двухролевая',
    },
  });
  expect(cDone.status).toBe(200);
  const customerSession = PhoneOtpSessionSchema.parse(await cDone.json());

  // Step 2: Same phone enters executor OTP flow — no 403 ROLE_MISMATCH, no 409 PHONE_ALREADY_EXISTS.
  const eReqRes = await requestJson(app, '/api/v1/auth/otp/request', {
    method: 'POST',
    body: { phone, role: 'executor' },
  });
  expect(eReqRes.status).toBe(200);
  const eReq = PhoneOtpChallengeSchema.parse(await eReqRes.json());
  expect(eReq.existingUser).toBe(false);

  const eVerifyRes = await requestJson(app, '/api/v1/auth/otp/verify', {
    method: 'POST',
    body: { phone, role: 'executor', code: eReq.devCode },
  });
  expect(eVerifyRes.status).toBe(200);
  const eVerify = PhoneOtpVerificationSchema.parse(await eVerifyRes.json());
  expect(eVerify.status).toBe('registration_required');
  if (eVerify.status !== 'registration_required') throw new Error('Expected registration_required');

  const eDoneRes = await requestJson(app, '/api/v1/auth/otp/complete-registration', {
    method: 'POST',
    body: {
      role: 'executor',
      verificationToken: eVerify.verificationToken,
      fullName: 'Анна Двухролевая',
    },
  });
  expect(eDoneRes.status).toBe(200);
  const executorSession = PhoneOtpSessionSchema.parse(await eDoneRes.json());
  expect(executorSession.user).toMatchObject({
    id: customerSession.user.id,
    role: 'executor',
    phone,
    hasCustomerProfile: true,
    hasExecutorProfile: true,
    availableRoles: ['customer', 'executor'],
  });

  // Draft ContractorProfile was automatically created for the activated executor role.
  const contractorProfile = await findContractorFullProfileByOwnerUserId(customerSession.user.id);
  expect(contractorProfile).not.toBeNull();
  expect(contractorProfile?.verificationStatus).toBe('draft');
});

describe('access JWT + rotating refresh tokens', () => {
  const app = createApp();

  beforeEach(() => {
    resetAuthRepository();
    resetOrganizationsRepository();
    resetBusinessProfileRepository();
    resetContractorRepository();
  });

  async function otpSession(phone: string, role: 'customer' | 'executor' = 'customer') {
    const issued = await requestJson(app, '/api/v1/auth/otp/request', {
      method: 'POST',
      body: { phone, role },
    });
    expect(issued.status).toBe(200);
    const challenge = PhoneOtpChallengeSchema.parse(await issued.json());
    const verified = await requestJson(app, '/api/v1/auth/otp/verify', {
      method: 'POST',
      body: { phone, role, code: challenge.devCode ?? '1234' },
    });
    expect(verified.status).toBe(200);
    return verified;
  }

  it('issues a refresh token for OTP login and OTP registration', async () => {
    const loginVerification = PhoneOtpVerificationSchema.parse(
      await (await otpSession('+79000000000')).json(),
    );
    if (loginVerification.status !== 'authenticated') throw new Error('Expected authenticated');
    expect(loginVerification.refreshToken).toHaveLength(43);
    expect(new Date(loginVerification.refreshExpiresAt).getTime()).toBeGreaterThan(Date.now());

    const registrationPhone = '+79991230001';
    const registrationVerification = PhoneOtpVerificationSchema.parse(
      await (await otpSession(registrationPhone)).json(),
    );
    if (registrationVerification.status !== 'registration_required') {
      throw new Error('Expected registration_required');
    }
    const completed = await requestJson(app, '/api/v1/auth/otp/complete-registration', {
      method: 'POST',
      body: {
        role: 'customer',
        verificationToken: registrationVerification.verificationToken,
        fullName: 'Регина Ротация',
      },
    });
    expect(completed.status).toBe(200);
    const session = PhoneOtpSessionSchema.parse(await completed.json());
    expect(session.refreshToken).toHaveLength(43);
    expect(new Date(session.refreshExpiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it.each([
    ['customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password],
    ['executor', DEMO_EXECUTOR.email, DEMO_EXECUTOR.password],
    ['manager', 'manager@demo.platform.ru', 'ManagerDemo2026!'],
    ['curator', 'curator@demo.platform.ru', 'CuratorDemo2026!'],
    ['expert', DEMO_EXPERT_1.email, DEMO_EXPERT_1.password],
  ] as const)('issues a refresh token on %s login', async (role, email, password) => {
    const response = await login(app, role, email, password);
    expect(response.status).toBe(200);
    const session = AuthSessionResponseSchema.parse(await response.json());
    expect(session.refreshToken).toHaveLength(43);
    expect(new Date(session.refreshExpiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('rotates the refresh token and rejects reuse of an already rotated token', async () => {
    const loginRes = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);
    const session = AuthSessionResponseSchema.parse(await loginRes.json());

    const refreshedRes = await requestJson(app, '/api/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: session.refreshToken },
    });
    expect(refreshedRes.status).toBe(200);
    const refreshed = AuthSessionResponseSchema.parse(await refreshedRes.json());
    expect(refreshed.token).not.toHaveLength(0);
    expect(refreshed.refreshToken).not.toBe(session.refreshToken);
    expect(new Date(refreshed.refreshExpiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(refreshed.user).toEqual(session.user);

    const meRes = await requestJson(app, '/api/v1/auth/me', { token: refreshed.token });
    expect(meRes.status).toBe(200);
    expect(AuthUserSchema.parse(await meRes.json()).id).toBe(session.user.id);

    const replayRes = await requestJson(app, '/api/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: session.refreshToken },
    });
    expect(replayRes.status).toBe(401);
    expect(await replayRes.json()).toMatchObject({
      error: { code: 'INVALID_REFRESH_TOKEN' },
    });

    // Reuse detection revoked the whole chain, including the freshly rotated token.
    const afterReuseRes = await requestJson(app, '/api/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: refreshed.refreshToken },
    });
    expect(afterReuseRes.status).toBe(401);
    expect(await afterReuseRes.json()).toMatchObject({
      error: { code: 'INVALID_REFRESH_TOKEN' },
    });
  });

  it('preserves the switched activeRole across refresh for a dual-role account', async () => {
    const registration = await requestJson(app, '/api/v1/auth/register/customer', {
      method: 'POST',
      body: {
        email: 'refresh.dual@example.ru',
        password: 'DualRefresh2026!',
        fullName: 'Дарья Двойная',
        companyName: 'ООО «Ротация»',
      },
    });
    expect(registration.status).toBe(201);
    const customerSession = AuthSessionResponseSchema.parse(await registration.json());

    const activation = await requestJson(app, '/api/v1/auth/activate-role/executor', {
      method: 'POST',
      token: customerSession.token,
      body: {
        specialization: 'Интегратор',
        experienceLevel: 'middle',
        skills: ['TypeScript'],
      },
    });
    expect(activation.status).toBe(201);
    const executorSession = AuthSessionResponseSchema.parse(await activation.json());
    expect(executorSession.user.role).toBe('executor');

    const rotatedExecutor = AuthSessionResponseSchema.parse(
      await (
        await requestJson(app, '/api/v1/auth/refresh', {
          method: 'POST',
          body: { refreshToken: executorSession.refreshToken },
        })
      ).json(),
    );
    expect(rotatedExecutor.user.role).toBe('executor');
    const meExecutor = await requestJson(app, '/api/v1/auth/me', {
      token: rotatedExecutor.token,
    });
    expect(AuthUserSchema.parse(await meExecutor.json()).role).toBe('executor');

    const switched = await requestJson(app, '/api/v1/auth/switch-role', {
      method: 'POST',
      token: rotatedExecutor.token,
      body: { targetRole: 'customer' },
    });
    expect(switched.status).toBe(200);
    const customerAgain = AuthSessionResponseSchema.parse(await switched.json());
    expect(customerAgain.user.role).toBe('customer');

    const rotatedCustomer = AuthSessionResponseSchema.parse(
      await (
        await requestJson(app, '/api/v1/auth/refresh', {
          method: 'POST',
          body: { refreshToken: customerAgain.refreshToken },
        })
      ).json(),
    );
    expect(rotatedCustomer.user.role).toBe('customer');
    const meCustomer = await requestJson(app, '/api/v1/auth/me', {
      token: rotatedCustomer.token,
    });
    expect(AuthUserSchema.parse(await meCustomer.json()).role).toBe('customer');
  });

  it('revokes the refresh token on logout so the next refresh fails with 401', async () => {
    const loginRes = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);
    const session = AuthSessionResponseSchema.parse(await loginRes.json());

    const logoutRes = await requestJson(app, '/api/v1/auth/logout', {
      method: 'POST',
      body: { refreshToken: session.refreshToken },
    });
    expect(logoutRes.status).toBe(200);
    expect(await logoutRes.json()).toEqual({ revoked: true });

    const refreshRes = await requestJson(app, '/api/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: session.refreshToken },
    });
    expect(refreshRes.status).toBe(401);
    expect(await refreshRes.json()).toMatchObject({
      error: { code: 'INVALID_REFRESH_TOKEN' },
    });

    // Logout stays idempotent for unknown or already revoked tokens.
    const secondLogout = await requestJson(app, '/api/v1/auth/logout', {
      method: 'POST',
      body: { refreshToken: session.refreshToken },
    });
    expect(secondLogout.status).toBe(200);
    expect(await secondLogout.json()).toEqual({ revoked: true });
  });

  it('rejects expired refresh tokens with 401 INVALID_REFRESH_TOKEN', async () => {
    const loginRes = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);
    const session = AuthSessionResponseSchema.parse(await loginRes.json());

    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 31 * 24 * 60 * 60 * 1000;
      const refreshRes = await requestJson(app, '/api/v1/auth/refresh', {
        method: 'POST',
        body: { refreshToken: session.refreshToken },
      });
      expect(refreshRes.status).toBe(401);
      expect(await refreshRes.json()).toMatchObject({
        error: { code: 'INVALID_REFRESH_TOKEN' },
      });
    } finally {
      Date.now = realNow;
    }
  });

  it('publishes refresh and logout endpoints in the OpenAPI document', async () => {
    const res = await requestJson(app, '/api/openapi.json');
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { paths: Record<string, unknown> };
    expect(spec.paths['/api/v1/auth/refresh']).toBeDefined();
    expect(spec.paths['/api/v1/auth/logout']).toBeDefined();
  });
});

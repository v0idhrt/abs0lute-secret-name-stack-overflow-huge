import { createApp } from '@api/app';
import { resetAuthRepository } from '@api/modules/auth';
import { AuthSessionResponseSchema, AuthUserSchema, DemoAccountsResponseSchema } from '@app/shared';
import { beforeEach, describe, expect, it } from 'vitest';

const DEMO_CUSTOMER = {
  email: 'customer@demo.platform.ru',
  password: 'CustomerDemo2026!',
};

const DEMO_EXECUTOR = {
  email: 'executor@demo.platform.ru',
  password: 'ExecutorDemo2026!',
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
  role: 'customer' | 'executor',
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
  });

  it('lists the two demo accounts matching the shared contract', async () => {
    const res = await requestJson(app, '/api/v1/auth/demo-accounts');
    expect(res.status).toBe(200);

    const body = DemoAccountsResponseSchema.parse(await res.json());
    expect(body.accounts).toHaveLength(2);
    expect(body.accounts.map((account) => account.role)).toEqual(['customer', 'executor']);
    expect(body.accounts[0]?.email).toBe(DEMO_CUSTOMER.email);
    expect(body.accounts[1]?.email).toBe(DEMO_EXECUTOR.email);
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
    expect(spec.paths['/api/v1/auth/me']).toBeDefined();
  });
});

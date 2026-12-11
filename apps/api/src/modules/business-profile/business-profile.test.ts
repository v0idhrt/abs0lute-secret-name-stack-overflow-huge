import { deflateRawSync, deflateSync } from 'node:zlib';
import { createApp } from '@api/app';
import { config } from '@api/core/config';
import { resetAuthRepository } from '@api/modules/auth';
import {
  listProfileDocumentsForDiagnostic,
  resetBusinessProfileRepository,
  resetDeepSearchQuotaForTests,
  runAgenticCompanyDeepSearch,
  validateSafePublicUrl,
} from '@api/modules/business-profile';
import {
  AuthSessionResponseSchema,
  BusinessDocumentSchema,
  BusinessRequestSchema,
  BusinessWorkspaceResponseSchema,
  DeleteBusinessDocumentResponseSchema,
  MAX_BUSINESS_DOCUMENT_BYTES,
} from '@app/shared';
import { beforeEach, describe, expect, it } from 'vitest';

const DEMO_CUSTOMER = {
  email: 'customer@demo.platform.ru',
  password: 'CustomerDemo2026!',
};

const DEMO_EXECUTOR = {
  email: 'executor@demo.platform.ru',
  password: 'ExecutorDemo2026!',
};

const VALID_INN_10 = '7707083893'; // Москва, ООО/Юрлицо
const VALID_INN_12 = '500100732259'; // Московская область, ИП
const INVALID_INN_10 = '7707083894';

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
  const res = await requestJson(app, `/api/v1/auth/login/${role}`, {
    method: 'POST',
    body: { email, password },
  });
  expect(res.status).toBe(200);
  return AuthSessionResponseSchema.parse(await res.json());
}

async function registerCustomer(
  app: ReturnType<typeof createApp>,
  email: string,
  companyName = 'Компания заказчика',
) {
  const res = await requestJson(app, '/api/v1/auth/register/customer', {
    method: 'POST',
    body: {
      email,
      password: 'CustomerPass2026!',
      fullName: 'Тестовый Заказчик',
      companyName,
    },
  });
  expect(res.status).toBe(201);
  return AuthSessionResponseSchema.parse(await res.json());
}

describe('business-profile module', () => {
  const app = createApp();

  beforeEach(() => {
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetDeepSearchQuotaForTests();
  });

  it('blocks anonymous access to all business-profile endpoints with 401 UNAUTHORIZED (anti-scraping)', async () => {
    const endpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/v1/business-profile/me' },
      {
        method: 'POST',
        path: '/api/v1/business-profile/onboarding/complete',
        body: { customerTrack: 'knows_problem', inn: VALID_INN_10 },
      },
      {
        method: 'POST',
        path: '/api/v1/business-profile/me/enrich',
        body: { inn: VALID_INN_10 },
      },
      {
        method: 'PATCH',
        path: '/api/v1/business-profile/me/verify',
        body: { scalarUpdates: [] },
      },
      {
        method: 'PATCH',
        path: '/api/v1/business-profile/me/adaptive-context',
        body: { employeeRange: '11-50' },
      },
      { method: 'GET', path: '/api/v1/business-profile/requests' },
      {
        method: 'POST',
        path: '/api/v1/business-profile/requests',
        body: { rawQuery: 'Нужна автоматизация заявок', requestType: 'knows_problem' },
      },
    ];

    for (const ep of endpoints) {
      const res = await requestJson(app, ep.path, { method: ep.method, body: ep.body });
      expect(res.status).toBe(401);
      const json = (await res.json()) as { error: { code: string } };
      expect(json.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('rejects executor accounts with 403 FORBIDDEN_ROLE', async () => {
    const executorSession = await login(
      app,
      'executor',
      DEMO_EXECUTOR.email,
      DEMO_EXECUTOR.password,
    );

    const meRes = await requestJson(app, '/api/v1/business-profile/me', {
      token: executorSession.token,
    });
    expect(meRes.status).toBe(403);
    expect(((await meRes.json()) as { error: { code: string } }).error.code).toBe('FORBIDDEN_ROLE');

    const onboardRes = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: executorSession.token,
      body: { customerTrack: 'knows_problem', inn: VALID_INN_10 },
    });
    expect(onboardRes.status).toBe(403);
    expect(((await onboardRes.json()) as { error: { code: string } }).error.code).toBe(
      'FORBIDDEN_ROLE',
    );
  });

  it('returns the pre-seeded demo workspace for customer@demo.platform.ru', async () => {
    const session = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);

    const res = await requestJson(app, '/api/v1/business-profile/me', { token: session.token });
    expect(res.status).toBe(200);

    const workspace = BusinessWorkspaceResponseSchema.parse(await res.json());
    expect(workspace.profile).not.toBeNull();
    expect(workspace.profile?.companyName).toBe('АО «ЛогистикПром»');
    expect(workspace.profile?.customerTrack).toBe('knows_problem');
    expect(workspace.profile?.inn).toBe(VALID_INN_10);
    expect(workspace.profile?.legalEntityType).toBe('legal_entity');
    expect(workspace.profile?.employeeRange).toBe('201-500');
    expect(workspace.profile?.locationsCount).toBe(6);
    expect(workspace.profile?.industry.status).toBe('confirmed');
    expect(workspace.profile?.activities.status).toBe('unconfirmed');
    expect(workspace.profile?.geography.source).toBe('inn');

    expect(workspace.member?.memberRole).toBe('owner');
    expect(workspace.member?.position).toBe('Операционный директор (COO)');

    expect(workspace.systems).toHaveLength(2);
    expect(workspace.systems.map((s) => s.name)).toEqual(
      expect.arrayContaining(['1С:Предприятие ERP', 'Контур.Диадок']),
    );

    expect(workspace.requests).toHaveLength(1);
    expect(workspace.requests[0]?.requestType).toBe('knows_problem');
    expect(workspace.requests[0]?.status).toBe('diagnosing');
    expect(workspace.recentInteractions.length).toBeGreaterThanOrEqual(2);
  });

  it('completes onboarding with valid 10-digit & 12-digit INNs, rejects invalid INN, and creates initial request', async () => {
    const customer1 = await registerCustomer(app, 'inn10@example.com');

    // Invalid INN checksum -> 400 VALIDATION_ERROR
    const invalidRes = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: customer1.token,
      body: {
        customerTrack: 'knows_solution',
        inn: INVALID_INN_10,
      },
    });
    expect(invalidRes.status).toBe(400);
    expect(((await invalidRes.json()) as { error: { code: string } }).error.code).toBe(
      'VALIDATION_ERROR',
    );

    // Valid 10-digit INN + initialQuery
    const res10 = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: customer1.token,
      body: {
        customerTrack: 'knows_solution',
        inn: VALID_INN_10,
        initialQuery:
          'Нужно автоматизировать сверку складских и транспортных накладных в логистике.',
      },
    });
    expect(res10.status).toBe(200);

    const ws10 = BusinessWorkspaceResponseSchema.parse(await res10.json());
    expect(ws10.profile?.customerTrack).toBe('knows_solution');
    expect(ws10.profile?.inn).toBe(VALID_INN_10);
    expect(ws10.profile?.legalEntityType).toBe('legal_entity');
    expect(ws10.profile?.geography.value).toBe('Москва');
    expect(ws10.profile?.geography.source).toBe('inn');
    expect(ws10.profile?.geography.status).toBe('unconfirmed');
    expect(ws10.profile?.industry.value).toBe('Логистика и цепочки поставок');
    expect(ws10.profile?.industry.status).toBe('unconfirmed');
    expect(ws10.requests).toHaveLength(1);
    expect(ws10.requests[0]?.requestType).toBe('knows_solution');
    expect(ws10.requests[0]?.rawQuery).toContain('складских и транспортных накладных');

    // Valid 12-digit sole proprietor INN
    const customer2 = await registerCustomer(app, 'inn12@example.com');
    const res12 = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: customer2.token,
      body: {
        customerTrack: 'seeks_growth',
        inn: VALID_INN_12,
      },
    });
    expect(res12.status).toBe(200);

    const ws12 = BusinessWorkspaceResponseSchema.parse(await res12.json());
    expect(ws12.profile?.inn).toBe(VALID_INN_12);
    expect(ws12.profile?.legalEntityType).toBe('sole_proprietor');
    expect(ws12.profile?.geography.value).toBe('Московская область');
    expect(ws12.profile?.geography.source).toBe('inn');
    expect(ws12.requests).toHaveLength(0);
  });

  it('enforces tenant isolation when two different customers enter the same INN', async () => {
    const tenantA = await registerCustomer(app, 'tenant-a@example.com', 'Компания А');
    const tenantB = await registerCustomer(app, 'tenant-b@example.com', 'Компания Б');

    const resA = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: tenantA.token,
      body: {
        customerTrack: 'knows_problem',
        companyName: 'Филиал А',
        inn: VALID_INN_10,
        initialQuery: 'Секретная задача клиента А по складской логистике',
      },
    });
    expect(resA.status).toBe(200);
    const wsA = BusinessWorkspaceResponseSchema.parse(await resA.json());

    const resB = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: tenantB.token,
      body: {
        customerTrack: 'knows_solution',
        companyName: 'Филиал Б',
        inn: VALID_INN_10,
        initialQuery: 'Секретная задача клиента Б по онлайн-ритейлу',
      },
    });
    expect(resB.status).toBe(200);
    const wsB = BusinessWorkspaceResponseSchema.parse(await resB.json());

    expect(wsA.profile?.id).not.toBe(wsB.profile?.id);
    expect(wsA.profile?.ownerUserId).toBe(tenantA.user.id);
    expect(wsB.profile?.ownerUserId).toBe(tenantB.user.id);

    const reqsARes = await requestJson(app, '/api/v1/business-profile/requests', {
      token: tenantA.token,
    });
    const reqsBRes = await requestJson(app, '/api/v1/business-profile/requests', {
      token: tenantB.token,
    });
    const reqsA = ((await reqsARes.json()) as { requests: Array<{ rawQuery: string }> }).requests;
    const reqsB = ((await reqsBRes.json()) as { requests: Array<{ rawQuery: string }> }).requests;

    expect(reqsA).toHaveLength(1);
    expect(reqsA[0]?.rawQuery).toContain('клиента А');
    expect(reqsB).toHaveLength(1);
    expect(reqsB[0]?.rawQuery).toContain('клиента Б');
  });

  it('blocks SSRF attempts targeting loopback, cloud metadata, and private networks with 400 UNSAFE_WEBSITE_URL', async () => {
    const customer = await registerCustomer(app, 'ssrf@example.com');

    const unsafeUrls = [
      'http://127.0.0.1:8080',
      'http://169.254.169.254/latest/meta-data',
      'http://localhost:3000/api/v1/system/diagnostics',
      'http://10.0.0.5/admin',
      'http://192.168.1.1',
      'http://[::1]:8080',
      'http://postgres:5432',
      'ftp://example.com',
    ];

    for (const website of unsafeUrls) {
      const res = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
        method: 'POST',
        token: customer.token,
        body: {
          customerTrack: 'knows_problem',
          website,
        },
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('UNSAFE_WEBSITE_URL');
    }

    await expect(
      validateSafePublicUrl('http://172.16.0.10', { skipDnsLookup: true }),
    ).rejects.toThrow();
    const okUrl = await validateSafePublicUrl('example.ru', { skipDnsLookup: true });
    expect(okUrl.toString()).toBe('https://example.ru/');
  });

  it('extracts multi-page facts in runAgenticCompanyDeepSearch using mocked fetchImpl', async () => {
    const mainHtml = `
      <!doctype html>
      <html>
        <head>
          <title>СеверСклад — 3PL логистика и фулфилмент</title>
          <meta name="description" content="Складская логистика, кросс-докинг и доставка грузов для B2B-клиентов по России." />
          <script type="application/ld+json">
            {"@context":"https://schema.org","@type":"Organization","name":"ООО «СеверСклад»","address":{"addressLocality":"Санкт-Петербург"}}
          </script>
        </head>
        <body>
          <h1>Складская логистика нового поколения</h1>
          <h2>Ответственное хранение</h2>
          <a href="/about">О компании</a>
          <a href="/services">Услуги</a>
          <a href="https://external.example.org/about">Внешняя ссылка</a>
        </body>
      </html>
    `;

    const aboutHtml = `
      <!doctype html>
      <html>
        <head><title>О компании СеверСклад</title></head>
        <body>
          <h2>Магистральные перевозки для торговых сетей</h2>
          <p>Работаем с федеральным ритейлом и B2B-дистрибьюторами с 2018 года.</p>
        </body>
      </html>
    `;

    const servicesHtml = `
      <!doctype html>
      <html>
        <head><title>Услуги СеверСклад</title></head>
        <body>
          <h2>Кросс-докинг и комплектация паллет</h2>
        </body>
      </html>
    `;

    const visited: string[] = [];
    const mockFetch = async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      visited.push(url);

      if (url === 'https://seversklad.example.ru/' || url === 'https://seversklad.example.ru') {
        return new Response(mainHtml, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      if (url === 'https://seversklad.example.ru/about') {
        return new Response(aboutHtml, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      if (url === 'https://seversklad.example.ru/services') {
        return new Response(servicesHtml, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('', { status: 404 });
    };

    const result = await runAgenticCompanyDeepSearch(
      {
        website: 'seversklad.example.ru',
        inn: VALID_INN_10,
      },
      { fetchImpl: mockFetch, enableNetwork: true },
    );

    expect(result.companyName).toBe('ООО «СеверСклад»');
    expect(result.summary.websitePagesRead).toBe(3);
    expect(visited).toContain('https://seversklad.example.ru/about');
    expect(visited).toContain('https://seversklad.example.ru/services');
    expect(visited).not.toContain('https://external.example.org/about');
    expect(result.industry.value).toBe('Логистика и цепочки поставок');
    expect(result.industry.source).toBe('website');
    expect(result.industry.status).toBe('unconfirmed');
    expect(result.businessDescription.value).toContain('Складская логистика');
    expect(result.businessDescription.source).toBe('website');
    expect(result.geography.value).toBe('Санкт-Петербург');
    expect(result.activities.value.length).toBeGreaterThan(0);
  });

  it('enforces per-user Deep-Search hourly rate limit with 429 DEEP_SEARCH_RATE_LIMITED', async () => {
    const customer = await registerCustomer(app, 'ratelimit@example.com');
    const otherCustomer = await registerCustomer(app, 'other@example.com');

    // First call completes onboarding and consumes 1 Deep-Search quota unit
    const first = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: customer.token,
      body: {
        customerTrack: 'knows_problem',
        inn: VALID_INN_10,
      },
    });
    expect(first.status).toBe(200);

    // Remaining calls up to DEEP_SEARCH_MAX_PER_HOUR succeed
    for (let i = 1; i < config.DEEP_SEARCH_MAX_PER_HOUR; i++) {
      const enrichRes = await requestJson(app, '/api/v1/business-profile/me/enrich', {
        method: 'POST',
        token: customer.token,
        body: { descriptionHint: `Уточнение №${i}` },
      });
      expect(enrichRes.status).toBe(200);
    }

    // Exceeding quota returns 429 DEEP_SEARCH_RATE_LIMITED
    const blocked = await requestJson(app, '/api/v1/business-profile/me/enrich', {
      method: 'POST',
      token: customer.token,
      body: { descriptionHint: 'Сверх лимита' },
    });
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe(
      'DEEP_SEARCH_RATE_LIMITED',
    );

    // A different user still has their own independent quota
    const otherRes = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: otherCustomer.token,
      body: {
        customerTrack: 'knows_solution',
        inn: VALID_INN_10,
      },
    });
    expect(otherRes.status).toBe(200);
  });

  it('verifies & corrects fields, preserves verified fields on re-enrich, and records InteractionHistory', async () => {
    const customer = await registerCustomer(app, 'verify@example.com');

    await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: customer.token,
      body: {
        customerTrack: 'knows_problem',
        inn: VALID_INN_10,
        initialQuery: 'Производство металлоконструкций на заказ',
      },
    });

    const verifyRes = await requestJson(app, '/api/v1/business-profile/me/verify', {
      method: 'PATCH',
      token: customer.token,
      body: {
        companyName: 'ООО «СтальПроф»',
        scalarUpdates: [
          { field: 'industry', action: 'confirm' },
          { field: 'geography', action: 'correct', value: 'Москва и ЦФО' },
        ],
        listUpdates: [
          {
            field: 'productsAndServices',
            action: 'correct',
            value: ['Каркасные металлоконструкции', 'Лазерная резка металла'],
          },
        ],
      },
    });
    expect(verifyRes.status).toBe(200);

    const verifiedWs = BusinessWorkspaceResponseSchema.parse(await verifyRes.json());
    expect(verifiedWs.profile?.companyName).toBe('ООО «СтальПроф»');
    expect(verifiedWs.profile?.industry.status).toBe('confirmed');
    expect(verifiedWs.profile?.geography.status).toBe('corrected');
    expect(verifiedWs.profile?.geography.value).toBe('Москва и ЦФО');
    expect(verifiedWs.profile?.geography.source).toBe('user_input');
    expect(verifiedWs.profile?.productsAndServices.status).toBe('corrected');
    expect(verifiedWs.profile?.productsAndServices.value).toEqual([
      'Каркасные металлоконструкции',
      'Лазерная резка металла',
    ]);

    const actionTypes = verifiedWs.recentInteractions.map((item) => item.actionType);
    expect(actionTypes).toContain('field_confirmed');
    expect(actionTypes).toContain('field_corrected');

    // Re-enrich should preserve verified geography & industry while refreshing unconfirmed fields
    const enrichRes = await requestJson(app, '/api/v1/business-profile/me/enrich', {
      method: 'POST',
      token: customer.token,
      body: {
        descriptionHint: 'Логистический оператор и доставка грузов',
      },
    });
    expect(enrichRes.status).toBe(200);
    const enrichedWs = BusinessWorkspaceResponseSchema.parse(await enrichRes.json());
    expect(enrichedWs.profile?.industry.value).toBe('Производство и промышленность');
    expect(enrichedWs.profile?.industry.status).toBe('confirmed');
    expect(enrichedWs.profile?.geography.value).toBe('Москва и ЦФО');
    expect(enrichedWs.profile?.geography.status).toBe('corrected');
  });

  it('updates adaptive context and creates additional business requests', async () => {
    const customer = await registerCustomer(app, 'adaptive@example.com');

    // Onboarding without INN/website/query should not consume Deep-Search quota
    const onboardRes = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: customer.token,
      body: {
        customerTrack: 'seeks_growth',
        companyName: 'ООО «Вектор Ритейл»',
      },
    });
    expect(onboardRes.status).toBe(200);
    const initialWs = BusinessWorkspaceResponseSchema.parse(await onboardRes.json());
    expect(initialWs.profile?.lastDeepSearch).toBeNull();

    const adaptiveRes = await requestJson(app, '/api/v1/business-profile/me/adaptive-context', {
      method: 'PATCH',
      token: customer.token,
      body: {
        employeeRange: '51-200',
        locationsCount: 4,
        representativePosition: 'Директор по развитию',
        systems: [
          {
            name: 'Битрикс24',
            category: 'CRM',
            usageStatus: 'active',
            purpose: 'Ведение воронки продаж',
          },
          {
            name: '1С:Бухгалтерия',
            category: 'accounting',
            usageStatus: 'partial',
          },
        ],
      },
    });
    expect(adaptiveRes.status).toBe(200);
    const adaptiveWs = BusinessWorkspaceResponseSchema.parse(await adaptiveRes.json());
    expect(adaptiveWs.profile?.employeeRange).toBe('51-200');
    expect(adaptiveWs.profile?.locationsCount).toBe(4);
    expect(adaptiveWs.member?.position).toBe('Директор по развитию');
    expect(adaptiveWs.systems).toHaveLength(2);
    expect(adaptiveWs.recentInteractions.map((i) => i.actionType)).toContain(
      'adaptive_context_saved',
    );

    const createReqRes = await requestJson(app, '/api/v1/business-profile/requests', {
      method: 'POST',
      token: customer.token,
      body: {
        rawQuery: 'Хотим найти точки роста маржинальности в онлайн-канале',
        requestType: 'seeks_growth',
        desiredOutcome: 'Увеличить повторные покупки на 15%',
      },
    });
    expect(createReqRes.status).toBe(201);
    const createdReq = BusinessRequestSchema.parse(await createReqRes.json());
    expect(createdReq.requestType).toBe('seeks_growth');
    expect(createdReq.desiredOutcome).toBe('Увеличить повторные покупки на 15%');
    expect(createdReq.status).toBe('draft');

    const listReqRes = await requestJson(app, '/api/v1/business-profile/requests', {
      token: customer.token,
    });
    expect(listReqRes.status).toBe(200);
    const listed = (await listReqRes.json()) as { requests: unknown[] };
    expect(listed.requests).toHaveLength(1);
  });

  it('uploads .md, .txt, .docx, and .pdf documents, extracts text, serves byte-for-byte downloads, enforces limits/isolation, and deletes cleanly', async () => {
    const customer = await registerCustomer(app, 'docs-owner@example.com', 'ООО «ДокументПром»');
    const otherCustomer = await registerCustomer(
      app,
      'docs-other@example.com',
      'ООО «ЧужаяКомпания»',
    );

    const onboardRes = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: customer.token,
      body: {
        customerTrack: 'knows_solution',
        companyName: 'ООО «ДокументПром»',
        initialQuery: 'Нужно внедрить OCR для счетов и накладных',
      },
    });
    expect(onboardRes.status).toBe(200);
    const initialWs = BusinessWorkspaceResponseSchema.parse(await onboardRes.json());
    const requestId = initialWs.requests[0]?.id;
    expect(requestId).toBeDefined();

    await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token: otherCustomer.token,
      body: {
        customerTrack: 'knows_problem',
        companyName: 'ООО «ЧужаяКомпания»',
      },
    });

    async function uploadDoc(
      token: string,
      filename: string,
      content: Uint8Array | string,
      mimeType: string,
      fields: { kind?: string; businessRequestId?: string } = {},
    ) {
      const form = new FormData();
      const rawBytes =
        typeof content === 'string'
          ? new Uint8Array(Buffer.from(content, 'utf8'))
          : new Uint8Array(content);
      form.append('file', new File([rawBytes], filename, { type: mimeType }));
      if (fields.kind) {
        form.append('kind', fields.kind);
      }
      if (fields.businessRequestId) {
        form.append('businessRequestId', fields.businessRequestId);
      }
      return app.request('/api/v1/business-profile/documents', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: form,
      });
    }

    // Helper: minimal valid ZIP (.docx) with DEFLATE-compressed word/document.xml
    function buildMinimalDocx(documentXml: string): Uint8Array {
      const entryName = Buffer.from('word/document.xml', 'utf8');
      const uncompressed = Buffer.from(documentXml, 'utf8');
      const compressed = deflateRawSync(uncompressed);

      const localHeader = Buffer.alloc(30 + entryName.length);
      localHeader.writeUInt32LE(0x04034b50, 0); // signature
      localHeader.writeUInt16LE(20, 4); // version needed
      localHeader.writeUInt16LE(0, 6); // flags
      localHeader.writeUInt16LE(8, 8); // compression method: deflate
      localHeader.writeUInt32LE(compressed.length, 18);
      localHeader.writeUInt32LE(uncompressed.length, 22);
      localHeader.writeUInt16LE(entryName.length, 26);
      entryName.copy(localHeader, 30);

      const centralDirOffset = localHeader.length + compressed.length;
      const centralHeader = Buffer.alloc(46 + entryName.length);
      centralHeader.writeUInt32LE(0x02014b50, 0); // signature
      centralHeader.writeUInt16LE(20, 4);
      centralHeader.writeUInt16LE(20, 6);
      centralHeader.writeUInt16LE(8, 10); // deflate
      centralHeader.writeUInt32LE(compressed.length, 20);
      centralHeader.writeUInt32LE(uncompressed.length, 24);
      centralHeader.writeUInt16LE(entryName.length, 28);
      centralHeader.writeUInt32LE(0, 42); // local header offset
      entryName.copy(centralHeader, 46);

      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(1, 8);
      eocd.writeUInt16LE(1, 10);
      eocd.writeUInt32LE(centralHeader.length, 12);
      eocd.writeUInt32LE(centralDirOffset, 16);

      return new Uint8Array(Buffer.concat([localHeader, compressed, centralHeader, eocd]));
    }

    // Helper: minimal valid PDF with FlateDecode text stream
    function buildMinimalTextPdf(textLine: string): Uint8Array {
      const contentStream = Buffer.from(`BT /F1 12 Tf 72 720 Td (${textLine}) Tj ET`, 'latin1');
      const compressed = deflateSync(contentStream);
      const header = Buffer.from(
        `%PDF-1.4\n1 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
        'latin1',
      );
      const footer = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
      return new Uint8Array(Buffer.concat([header, compressed, footer]));
    }

    // 1. Upload .md linked to businessRequestId
    const mdContent = '# ТЗ на OCR\n\nТребуется интеграция с 1С и выгрузка реестра накладных.';
    const mdRes = await uploadDoc(customer.token, 'ТЗ_интеграция.md', mdContent, 'text/markdown', {
      kind: 'technical_spec',
      businessRequestId: requestId,
    });
    expect(mdRes.status).toBe(201);
    const mdDoc = BusinessDocumentSchema.parse(await mdRes.json());
    expect(mdDoc.kind).toBe('technical_spec');
    expect(mdDoc.businessRequestId).toBe(requestId);
    expect(mdDoc.extractionStatus).toBe('extracted');
    expect(mdDoc.extractedTextPreview).toContain('Требуется интеграция с 1С');

    // 2. Upload .txt
    const txtRes = await uploadDoc(
      customer.token,
      'notes.txt',
      'SLA ответа менеджера: не более 15 минут',
      'text/plain',
      { kind: 'process_doc' },
    );
    expect(txtRes.status).toBe(201);
    const txtDoc = BusinessDocumentSchema.parse(await txtRes.json());
    expect(txtDoc.extractionStatus).toBe('extracted');
    expect(txtDoc.extractedTextPreview).toContain('SLA ответа менеджера');

    // 3. Upload .docx and verify XML extraction
    const docxBytes = buildMinimalDocx(
      '<?xml version="1.0" encoding="UTF-8"?><w:document><w:body><w:p><w:r><w:t>Регламент обработки заявок</w:t></w:r></w:p><w:p><w:r><w:t>Этап 2: проверка &amp; согласование</w:t></w:r></w:p></w:body></w:document>',
    );
    const docxRes = await uploadDoc(
      customer.token,
      'reglament.docx',
      docxBytes,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      { kind: 'process_doc' },
    );
    expect(docxRes.status).toBe(201);
    const docxDoc = BusinessDocumentSchema.parse(await docxRes.json());
    expect(docxDoc.extractionStatus).toBe('extracted');
    expect(docxDoc.extractedTextPreview).toContain('Регламент обработки заявок');
    expect(docxDoc.extractedTextPreview).toContain('проверка & согласование');

    // 4. Upload text .pdf and scanned/binary-only .pdf
    const pdfBytes = buildMinimalTextPdf('OCR Pilot Specification 2026');
    const pdfRes = await uploadDoc(customer.token, 'spec.pdf', pdfBytes, 'application/pdf', {
      kind: 'technical_spec',
    });
    expect(pdfRes.status).toBe(201);
    const pdfDoc = BusinessDocumentSchema.parse(await pdfRes.json());
    expect(pdfDoc.extractionStatus).toBe('extracted');
    expect(pdfDoc.extractedTextPreview).toContain('OCR Pilot Specification 2026');

    const scannedPdfBytes = new Uint8Array(
      Buffer.from('%PDF-1.4\n%scanned-image-only\n%%EOF', 'latin1'),
    );
    const scannedRes = await uploadDoc(
      customer.token,
      'scan.pdf',
      scannedPdfBytes,
      'application/pdf',
    );
    expect(scannedRes.status).toBe(201);
    const scannedDoc = BusinessDocumentSchema.parse(await scannedRes.json());
    expect(scannedDoc.extractionStatus).toBe('binary_only');
    expect(scannedDoc.extractedTextPreview).toBeNull();
    expect(scannedDoc.extractedCharCount).toBe(0);

    // 5. Verify documents appear in GET /me and diagnostic facade
    const meRes = await requestJson(app, '/api/v1/business-profile/me', { token: customer.token });
    expect(meRes.status).toBe(200);
    const workspace = BusinessWorkspaceResponseSchema.parse(await meRes.json());
    expect(workspace.documents).toHaveLength(5);
    expect(workspace.recentInteractions.map((item) => item.actionType)).toContain(
      'document_uploaded',
    );

    const diagDocsAll = await listProfileDocumentsForDiagnostic(customer.user.id);
    expect(diagDocsAll).toHaveLength(5);
    const diagDocsForReq = await listProfileDocumentsForDiagnostic(customer.user.id, requestId);
    expect(diagDocsForReq).toHaveLength(1);
    expect(diagDocsForReq[0]?.extractedText).toContain('Требуется интеграция с 1С');

    // 6. Byte-for-byte download & RFC 5987 Content-Disposition
    const downloadMdRes = await app.request(
      `/api/v1/business-profile/documents/${mdDoc.id}/download`,
      {
        headers: { authorization: `Bearer ${customer.token}` },
      },
    );
    expect(downloadMdRes.status).toBe(200);
    expect(downloadMdRes.headers.get('content-disposition')).toContain("filename*=UTF-8''");
    expect(await downloadMdRes.text()).toBe(mdContent);

    const downloadDocxRes = await app.request(
      `/api/v1/business-profile/documents/${docxDoc.id}/download`,
      {
        headers: { authorization: `Bearer ${customer.token}` },
      },
    );
    expect(downloadDocxRes.status).toBe(200);
    const downloadedDocxBytes = new Uint8Array(await downloadDocxRes.arrayBuffer());
    expect(Buffer.compare(Buffer.from(downloadedDocxBytes), Buffer.from(docxBytes))).toBe(0);

    // 7. Reject unsupported file extension & oversized file (> 10 MB)
    const badExtRes = await uploadDoc(
      customer.token,
      'malware.exe',
      'MZ...',
      'application/octet-stream',
    );
    expect(badExtRes.status).toBe(400);
    expect(((await badExtRes.json()) as { error: { code: string } }).error.code).toBe(
      'UNSUPPORTED_DOCUMENT_TYPE',
    );

    const oversized = new Uint8Array(MAX_BUSINESS_DOCUMENT_BYTES + 1);
    oversized.fill(0x41);
    const bigRes = await uploadDoc(customer.token, 'huge.txt', oversized, 'text/plain');
    expect(bigRes.status).toBe(400);
    expect(((await bigRes.json()) as { error: { code: string } }).error.code).toBe(
      'DOCUMENT_TOO_LARGE',
    );

    // 8. Cross-user tenant isolation on download & delete -> 404 DOCUMENT_NOT_FOUND
    const crossDownload = await app.request(
      `/api/v1/business-profile/documents/${mdDoc.id}/download`,
      {
        headers: { authorization: `Bearer ${otherCustomer.token}` },
      },
    );
    expect(crossDownload.status).toBe(404);
    expect(((await crossDownload.json()) as { error: { code: string } }).error.code).toBe(
      'DOCUMENT_NOT_FOUND',
    );

    const crossDelete = await app.request(`/api/v1/business-profile/documents/${mdDoc.id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${otherCustomer.token}` },
    });
    expect(crossDelete.status).toBe(404);

    // 9. Owner deletes document cleanly
    const deleteRes = await app.request(`/api/v1/business-profile/documents/${mdDoc.id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${customer.token}` },
    });
    expect(deleteRes.status).toBe(200);
    const deletedBody = DeleteBusinessDocumentResponseSchema.parse(await deleteRes.json());
    expect(deletedBody.deletedId).toBe(mdDoc.id);

    const afterDeleteDownload = await app.request(
      `/api/v1/business-profile/documents/${mdDoc.id}/download`,
      {
        headers: { authorization: `Bearer ${customer.token}` },
      },
    );
    expect(afterDeleteDownload.status).toBe(404);

    const afterDeleteMe = await requestJson(app, '/api/v1/business-profile/me', {
      token: customer.token,
    });
    const afterDeleteWs = BusinessWorkspaceResponseSchema.parse(await afterDeleteMe.json());
    expect(afterDeleteWs.documents).toHaveLength(4);
    expect(afterDeleteWs.recentInteractions.map((item) => item.actionType)).toContain(
      'document_deleted',
    );
  });

  it('publishes business-profile endpoints in the OpenAPI document', async () => {
    const res = await requestJson(app, '/api/openapi.json');
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { paths: Record<string, unknown> };
    expect(spec.paths['/api/v1/business-profile/me']).toBeDefined();
    expect(spec.paths['/api/v1/business-profile/onboarding/complete']).toBeDefined();
    expect(spec.paths['/api/v1/business-profile/me/enrich']).toBeDefined();
    expect(spec.paths['/api/v1/business-profile/me/verify']).toBeDefined();
    expect(spec.paths['/api/v1/business-profile/me/adaptive-context']).toBeDefined();
    expect(spec.paths['/api/v1/business-profile/requests']).toBeDefined();
    expect(spec.paths['/api/v1/business-profile/documents']).toBeDefined();
    expect(spec.paths['/api/v1/business-profile/documents/{documentId}/download']).toBeDefined();
    expect(spec.paths['/api/v1/business-profile/documents/{documentId}']).toBeDefined();
  });
});

import { handleError } from '@api/core/errors';
import { authRoutes, resetAuthRepository } from '@api/modules/auth';
import {
  businessProfileRoutes,
  resetBusinessProfileRepository,
} from '@api/modules/business-profile';
import { contractorRoutes, resetContractorRepository } from '@api/modules/contractor';
import { dealsRoutes, resetDealsRepository } from '@api/modules/deals';
import { diagnosticRoutes, resetDiagnosticRepository } from '@api/modules/diagnostic';
import { DEMO_CONTRACTOR_ID, matchingRoutes, resetMatchingRepository } from '@api/modules/matching';
import {
  AuthSessionResponseSchema,
  CommercialProposalVersionSchema,
  ContractorFullProfileSchema,
  type DiagnosticSession,
  DiagnosticSessionSchema,
  MarketplaceOrderSchema,
  OrderBidSchema,
  ProjectCollaborationOverviewResponseSchema,
  ProjectDealSchema,
  ThreadCollaborationStateResponseSchema,
} from '@app/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { beforeEach, describe, expect, it } from 'vitest';
import { collaborationRoutes, resetCollaborationRepository } from './index';

const ERP_CONTRACTOR_ID = 'contractor-erp-crm-integration';

function createTestApp() {
  const base = new OpenAPIHono();
  base.onError(handleError);
  return base
    .route('/api/v1/auth', authRoutes)
    .route('/api/v1/business-profile', businessProfileRoutes)
    .route('/api/v1/contractor', contractorRoutes)
    .route('/api/v1/diagnostic', diagnosticRoutes)
    .route('/api/v1/matching', matchingRoutes)
    .route('/api/v1/deals', dealsRoutes)
    .route('/api/v1/collaboration', collaborationRoutes);
}

type TestApp = ReturnType<typeof createTestApp>;

async function requestJson(
  app: TestApp,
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

async function responseErrorCode(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

async function registerCustomerWithProfile(app: TestApp, email: string, companyName: string) {
  const regRes = await requestJson(app, '/api/v1/auth/register/customer', {
    method: 'POST',
    body: {
      email,
      password: 'CustomerPass2026!',
      fullName: 'Тестовый Заказчик',
      companyName,
    },
  });
  expect(regRes.status).toBe(201);
  const auth = AuthSessionResponseSchema.parse(await regRes.json());

  const onboardRes = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
    method: 'POST',
    token: auth.token,
    body: { customerTrack: 'knows_problem', companyName },
  });
  expect(onboardRes.status).toBe(200);
  return auth;
}

async function confirmDiagnosticSession(
  app: TestApp,
  token: string,
  sessionId: string,
): Promise<DiagnosticSession> {
  const confirmRes = await requestJson(app, `/api/v1/diagnostic/sessions/${sessionId}/confirm`, {
    method: 'POST',
    token,
    body: {
      decision: 'confirm',
      customerNote: 'Готовы начать пилот в течение месяца.',
      desiredTimeline: 'asap_pilot_2_4_weeks',
      definedBudgetRub: 650_000,
    },
  });
  expect(confirmRes.status).toBe(200);
  return DiagnosticSessionSchema.parse(await confirmRes.json());
}

async function completeDiagnosticSession(
  app: TestApp,
  token: string,
  rawQuery: string,
): Promise<DiagnosticSession> {
  const startRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
    method: 'POST',
    token,
    body: { requestType: 'knows_problem', rawQuery },
  });
  expect(startRes.status).toBe(201);
  let session = DiagnosticSessionSchema.parse(await startRes.json());

  while (session.status === 'questioning' && session.currentQuestion) {
    const question = session.currentQuestion;
    const body: Record<string, unknown> = {
      questionId: question.id,
      answerFormat: question.answerFormat,
    };
    switch (question.answerFormat) {
      case 'single_choice':
        body.selectedOptionIds = [
          question.slotKey === 'document_format_type'
            ? 'unstructured_scans_pdf'
            : (question.options[0]?.id ?? ''),
        ];
        break;
      case 'yes_no_unknown':
        body.yesNoValue = 'yes';
        break;
      case 'number_or_range':
        body.rangeMin = 500;
        body.rangeMax = 800;
        break;
      case 'multi_choice':
        body.selectedOptionIds =
          question.slotKey === 'current_it_systems'
            ? ['1c_erp', 'email_edo']
            : [question.options[0]?.id ?? ''];
        break;
      case 'free_text':
        body.textValue =
          'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С, рейсы закрываются с задержкой.';
        break;
      case 'file_upload':
        body.skipped = true;
        break;
    }
    const answerRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/answers`, {
      method: 'POST',
      token,
      body,
    });
    expect(answerRes.status).toBe(200);
    session = DiagnosticSessionSchema.parse(await answerRes.json());
  }

  expect(session.status).toBe('awaiting_confirmation');
  return confirmDiagnosticSession(app, token, session.id);
}

async function loginDemoExecutor(app: TestApp) {
  const res = await requestJson(app, '/api/v1/auth/login/executor', {
    method: 'POST',
    body: { email: 'executor@demo.platform.ru', password: 'ExecutorDemo2026!' },
  });
  expect(res.status).toBe(200);
  return AuthSessionResponseSchema.parse(await res.json());
}

async function loginManager(app: TestApp) {
  const res = await requestJson(app, '/api/v1/auth/login/manager', {
    method: 'POST',
    body: { email: 'manager@demo.platform.ru', password: 'ManagerDemo2026!' },
  });
  expect(res.status).toBe(200);
  return AuthSessionResponseSchema.parse(await res.json());
}

async function registerVerifiedExecutor(app: TestApp, email: string) {
  const regRes = await requestJson(app, '/api/v1/auth/register/executor', {
    method: 'POST',
    body: {
      email,
      password: 'ExecutorPass2026!',
      fullName: 'Второй Исполнитель',
      specialization: 'Интегратор 1С',
      experienceLevel: 'middle',
      skills: ['1С', 'Битрикс24', 'Python'],
      mentorReady: false,
    },
  });
  expect(regRes.status).toBe(201);
  const auth = AuthSessionResponseSchema.parse(await regRes.json());

  const meRes = await requestJson(app, '/api/v1/contractor/me', { token: auth.token });
  expect(meRes.status).toBe(200);
  const profile = ContractorFullProfileSchema.parse(await meRes.json());

  const manager = await loginManager(app);
  const approveRes = await requestJson(
    app,
    `/api/v1/contractor/manager/applications/${profile.id}/decide`,
    {
      method: 'POST',
      token: manager.token,
      body: {
        decision: 'approved',
        comment: 'Документы проверены, профиль допущен к откликам.',
      },
    },
  );
  expect(approveRes.status).toBe(200);
  return { ...auth, contractorId: profile.id };
}

async function publishOrder(
  app: TestApp,
  token: string,
  sessionId: string,
  allowedDealFormat?: 'any' | 'safe_deal_only',
) {
  const res = await requestJson(app, `/api/v1/matching/projects/${sessionId}/marketplace`, {
    method: 'POST',
    token,
    body: {
      hideCompanyName: false,
      hideWebsite: false,
      allowedDealFormat,
      solutionType: 'Интеграция информационных систем',
      requiredServices: ['Интеграция информационных систем'],
      technologies: ['1С', 'Битрикс24'],
      customerNote: 'Готовы выделить ответственного за данные.',
    },
  });
  expect(res.status).toBe(201);
  return MarketplaceOrderSchema.parse(await res.json());
}

async function sendPersonalInvitations(
  app: TestApp,
  token: string,
  sessionId: string,
  contractorIds: string[],
) {
  const res = await requestJson(app, `/api/v1/matching/projects/${sessionId}/proposals`, {
    method: 'POST',
    token,
    body: {
      contractorIds,
      coverLetter: 'Приглашаем обсудить пилот и коммерческие условия.',
    },
  });
  expect(res.status).toBe(201);
}

async function submitBid(app: TestApp, token: string, orderId: string) {
  const res = await requestJson(app, `/api/v1/matching/marketplace/orders/${orderId}/bids`, {
    method: 'POST',
    token,
    body: {
      mode: 'estimate',
      proposedCostRub: 180_000,
      costType: 'fixed',
      proposedTimelineDays: 30,
      proposedTimelineLabel: '30 дней',
      coverLetter: 'Готова выполнить пилот с приёмкой по метрикам.',
      attachedCaseIds: [],
    },
  });
  expect(res.status).toBe(201);
  return OrderBidSchema.parse(await res.json());
}

async function createProposal(
  app: TestApp,
  token: string,
  threadId: string,
  overrides: Record<string, unknown> = {},
) {
  const res = await requestJson(app, `/api/v1/collaboration/threads/${threadId}/proposals`, {
    method: 'POST',
    token,
    body: {
      costRub: 180_000,
      timelineDays: 30,
      deliverableSummary:
        'OCR-конвейер для накладных, сверка с 1С и очередь исключений для бухгалтерии.',
      startConditions: ['after_payment_received'],
      proposedApproach: 'OCR + правила сверки, без генеративных моделей на критичном контуре.',
      additionalExpensesState: 'specified',
      oneTimeExpenses: [{ title: 'Настройка тестового контура 1С', amountLabel: '15 000 ₽' }],
      recurringExpenses: [
        { title: 'Хостинг OCR-сервиса', amountLabel: '3 000 ₽', periodicity: 'в месяц' },
      ],
      scopeLimitations: 'Исторические сканы ниже 200 dpi обрабатываются в ручном режиме.',
      customerObligations:
        'Предоставить доступ к тестовому контуру 1С и выборку сканов за 3 месяца.',
      attachmentNames: ['План пилота.pdf'],
      ...overrides,
    },
  });
  expect(res.status).toBe(201);
  return CommercialProposalVersionSchema.parse(await res.json());
}

async function reviewProposal(
  app: TestApp,
  token: string,
  proposalId: string,
  body: { action: 'accept' | 'request_changes' | 'reject'; comment?: string },
) {
  return requestJson(app, `/api/v1/collaboration/proposals/${proposalId}/review`, {
    method: 'POST',
    token,
    body,
  });
}

async function getOverview(app: TestApp, token: string, sessionId: string) {
  const res = await requestJson(app, `/api/v1/collaboration/projects/${sessionId}`, { token });
  expect(res.status).toBe(200);
  return ProjectCollaborationOverviewResponseSchema.parse(await res.json());
}

async function getThreadState(app: TestApp, token: string, threadId: string) {
  const res = await requestJson(app, `/api/v1/collaboration/threads/${threadId}`, { token });
  expect(res.status).toBe(200);
  return ThreadCollaborationStateResponseSchema.parse(await res.json());
}

describe('collaboration module', () => {
  const app = createTestApp();

  beforeEach(() => {
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetDiagnosticRepository();
    resetContractorRepository();
    resetMatchingRepository();
    resetDealsRepository();
    resetCollaborationRepository();
  });

  it('versions proposals, blocks stale versions and runs the safe-deal bilateral flow with a primary contractor', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'collaboration-safe@example.ru',
      'ООО Согласование Сделки',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const executor = await loginDemoExecutor(app);
    const secondExecutor = await registerVerifiedExecutor(app, 'collaboration-second@example.ru');

    await sendPersonalInvitations(app, customer.token, session.id, [
      DEMO_CONTRACTOR_ID,
      ERP_CONTRACTOR_ID,
    ]);
    const order = await publishOrder(app, customer.token, session.id);
    const bid = await submitBid(app, executor.token, order.id);
    const secondBid = await submitBid(app, secondExecutor.token, order.id);

    const overview = await getOverview(app, customer.token, session.id);
    const primaryCard = overview.interactions.find(
      (item) => item.contractorId === DEMO_CONTRACTOR_ID,
    );
    expect(primaryCard).toBeDefined();
    expect(primaryCard?.sources).toEqual(
      expect.arrayContaining(['marketplace_bid', 'personal_invitation']),
    );
    expect(primaryCard?.bid?.id).toBe(bid.id);
    expect(overview.attentionCount).toBeGreaterThanOrEqual(1);

    const v1 = await createProposal(app, executor.token, bid.threadId);
    expect(v1.version).toBe(1);
    expect(v1.status).toBe('sent');
    expect(v1.additionalExpensesState).toBe('specified');
    expect(v1.oneTimeExpenses).toHaveLength(1);
    expect(v1.recurringExpenses).toHaveLength(1);
    expect(v1.commissionPreview.customerCommissionRub).toBe(9_000);
    expect(v1.commissionPreview.reservationRequiredRub).toBe(189_000);

    const v2 = await createProposal(app, executor.token, bid.threadId, {
      costRub: 195_000,
      timelineDays: 35,
      startConditions: ['after_access_and_materials', 'custom'],
      customStartCondition: 'После согласования регламента доступа к историческим сканам.',
    });
    expect(v2.version).toBe(2);

    const afterVersions = await getThreadState(app, customer.token, bid.threadId);
    expect(afterVersions.proposalVersions).toHaveLength(2);
    expect(afterVersions.proposalVersions[0]?.status).toBe('superseded');
    expect(afterVersions.proposalVersions[1]?.status).toBe('sent');
    expect(afterVersions.activeProposal?.id).toBe(v2.id);

    const staleReview = await reviewProposal(app, customer.token, v1.id, { action: 'accept' });
    expect(staleReview.status).toBe(409);
    expect(await responseErrorCode(staleReview)).toBe('PROPOSAL_VERSION_OUTDATED');

    const acceptV2 = await reviewProposal(app, customer.token, v2.id, {
      action: 'accept',
      comment: 'Условия принимаем, запускаем оформление безопасной сделки.',
    });
    expect(acceptV2.status).toBe(200);
    const acceptedState = ThreadCollaborationStateResponseSchema.parse(await acceptV2.json());
    expect(acceptedState.activeProposal?.status).toBe('accepted');
    expect(acceptedState.formatNegotiation.lifecycleStatus).toBe('commercial_terms_accepted');
    expect(acceptedState.nextAction.awaitedParty).toBe('customer');
    expect(acceptedState.statusHistory.length).toBeGreaterThanOrEqual(3);

    const suggested = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/suggest-safe-deal`,
      {
        method: 'POST',
        token: customer.token,
        body: { note: 'Готовы провести пилот через безопасную сделку.' },
      },
    );
    expect(suggested.status).toBe(200);
    expect(
      ThreadCollaborationStateResponseSchema.parse(await suggested.json()).formatNegotiation
        .safeDealSuggestedByRole,
    ).toBe('customer');

    const selectRes = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/select-format`,
      {
        method: 'POST',
        token: customer.token,
        body: { format: 'safe_deal' },
      },
    );
    expect(selectRes.status).toBe(200);
    const selected = ThreadCollaborationStateResponseSchema.parse(await selectRes.json());
    expect(selected.formatNegotiation.lifecycleStatus).toBe('awaiting_format_confirmation');
    expect(selected.formatNegotiation.customerConfirmedFormat).toBe(true);
    expect(selected.formatNegotiation.contractorConfirmedFormat).toBe(false);

    const confirmRes = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/confirm-format`,
      {
        method: 'POST',
        token: executor.token,
        body: { action: 'confirm', note: 'Подтверждаю безопасную сделку и условия КП.' },
      },
    );
    expect(confirmRes.status).toBe(200);
    const confirmed = ThreadCollaborationStateResponseSchema.parse(await confirmRes.json());
    expect(confirmed.formatNegotiation.lifecycleStatus).toBe('safe_deal_onboarding');
    expect(confirmed.formatNegotiation.contractorConfirmedFormat).toBe(true);
    expect(confirmed.formatNegotiation.linkedDealId).not.toBeNull();
    const dealId = confirmed.formatNegotiation.linkedDealId;
    expect(dealId).not.toBeNull();

    const dealsRes = await requestJson(app, `/api/v1/deals?sessionId=${session.id}`, {
      token: customer.token,
    });
    expect(dealsRes.status).toBe(200);
    const deals = (await dealsRes.json()) as { deals: unknown[] };
    const deal = ProjectDealSchema.parse(
      deals.deals.find((item) => (item as { id: string }).id === dealId),
    );
    expect(deal.format).toBe('safe_deal');
    expect(deal.safeDealStatus).toBe('awaiting_payment_reservation');
    expect(deal.customerConfirmedAgreement).toBe(true);
    expect(deal.contractorConfirmedAgreement).toBe(true);
    expect(deal.sourceCommercialProposalId).toBe(v2.id);
    expect(deal.sourceCommercialProposalVersion).toBe(2);
    expect(deal.agreedCostRub).toBe(195_000);
    expect(deal.agreedTimelineDays).toBe(35);
    expect(deal.agreedStartConditions).toEqual(
      expect.arrayContaining([
        'После предоставления доступов и материалов',
        'После согласования регламента доступа к историческим сканам.',
      ]),
    );
    expect(deal.additionalExpensesSummary).toContain('Настройка тестового контура 1С');
    expect(deal.customerObligationsSummary).toContain('тестовому контуру 1С');
    expect(deal.offerVersions[0]?.customerConfirmed).toBe(true);
    expect(deal.offerVersions[0]?.contractorConfirmed).toBe(true);
    expect(deal.offerVersions[0]?.costRub).toBe(195_000);
    expect(deal.offerVersions[0]?.startCondition).toContain(
      'После предоставления доступов и материалов',
    );

    const marketplaceRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace`,
      { token: customer.token },
    );
    expect(marketplaceRes.status).toBe(200);
    const marketplace = (await marketplaceRes.json()) as {
      order: { id: string; status: string; publicationLifecycle?: string } | null;
      bids: Array<{ id: string; status: string }>;
      threads: Array<{ id: string }>;
    };
    expect(marketplace.order?.status).toBe('closed');
    expect(marketplace.bids.find((item) => item.id === secondBid.id)?.status).toBe(
      'other_contractor_selected',
    );

    const afterDealOverview = await getOverview(app, customer.token, session.id);
    expect(afterDealOverview.primaryContractorId).toBe(DEMO_CONTRACTOR_ID);
    expect(afterDealOverview.activeDealId).toBe(dealId);
    expect(afterDealOverview.publicationLifecycle).toBe('closed');
    expect(
      afterDealOverview.interactions.find((item) => item.contractorId === DEMO_CONTRACTOR_ID)
        ?.unifiedStatus,
    ).toBe('contractor_selected');
    expect(
      afterDealOverview.interactions.find((item) => item.contractorId === ERP_CONTRACTOR_ID)
        ?.unifiedStatus,
    ).toBe('other_contractor_selected');

    const secondProposal = await createProposal(app, secondExecutor.token, secondBid.threadId);
    const blockedSecond = await reviewProposal(app, customer.token, secondProposal.id, {
      action: 'accept',
    });
    expect(blockedSecond.status).toBe(409);
    expect(await responseErrorCode(blockedSecond)).toBe('PRIMARY_CONTRACTOR_ALREADY_SELECTED');
  });

  it('blocks a proposal created against an outdated TZ and rejects proposals from an unverified contractor', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'collaboration-tz@example.ru',
      'ООО Устаревшее ТЗ',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const executor = await loginDemoExecutor(app);
    await sendPersonalInvitations(app, customer.token, session.id, [DEMO_CONTRACTOR_ID]);
    const order = await publishOrder(app, customer.token, session.id);
    const bid = await submitBid(app, executor.token, order.id);
    const proposal = await createProposal(app, executor.token, bid.threadId);

    const reopenRes = await requestJson(
      app,
      `/api/v1/diagnostic/sessions/${session.id}/reopen-confirmation`,
      { method: 'POST', token: customer.token },
    );
    expect(reopenRes.status).toBe(200);
    const renewed = await confirmDiagnosticSession(app, customer.token, session.id);
    expect(renewed.result?.technicalSpec?.version ?? 1).toBeGreaterThan(1);

    const outdatedReview = await reviewProposal(app, customer.token, proposal.id, {
      action: 'accept',
    });
    expect(outdatedReview.status).toBe(409);
    expect(await responseErrorCode(outdatedReview)).toBe('PROPOSAL_TZ_OUTDATED');

    const manager = await loginManager(app);
    const suspendRes = await requestJson(
      app,
      `/api/v1/contractor/manager/applications/${DEMO_CONTRACTOR_ID}/decide`,
      {
        method: 'POST',
        token: manager.token,
        body: {
          decision: 'suspended',
          comment: 'Приостановлена верификация до повторной проверки документов.',
        },
      },
    );
    expect(suspendRes.status).toBe(200);

    const blockedCreate = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/proposals`,
      {
        method: 'POST',
        token: executor.token,
        body: {
          costRub: 180_000,
          timelineDays: 30,
          deliverableSummary: 'OCR-конвейер и сверка с 1С.',
          startConditions: ['after_terms_agreed'],
        },
      },
    );
    expect(blockedCreate.status).toBe(403);
    expect(await responseErrorCode(blockedCreate)).toBe('CONTRACTOR_NOT_VERIFIED');
  });

  it('enforces safe_deal_only and marks external collaboration milestones without transactional reputation', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'collaboration-external@example.ru',
      'ООО Внешняя Сделка',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const executor = await loginDemoExecutor(app);
    await sendPersonalInvitations(app, customer.token, session.id, [DEMO_CONTRACTOR_ID]);
    const order = await publishOrder(app, customer.token, session.id, 'safe_deal_only');
    const bid = await submitBid(app, executor.token, order.id);
    const proposal = await createProposal(app, executor.token, bid.threadId);

    const acceptRes = await reviewProposal(app, customer.token, proposal.id, { action: 'accept' });
    expect(acceptRes.status).toBe(200);

    const restricted = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/select-format`,
      {
        method: 'POST',
        token: customer.token,
        body: { format: 'external' },
      },
    );
    expect(restricted.status).toBe(409);
    expect(await responseErrorCode(restricted)).toBe('SAFE_DEAL_ONLY_RESTRICTION');

    const override = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/select-format`,
      {
        method: 'POST',
        token: customer.token,
        body: {
          format: 'external',
          allowExternalOverride: true,
          note: 'Заказчик осознанно снял ограничение безопасной сделки.',
        },
      },
    );
    expect(override.status).toBe(200);
    const overridden = ThreadCollaborationStateResponseSchema.parse(await override.json());
    expect(overridden.formatNegotiation.allowedDealFormat).toBe('any');
    expect(overridden.formatNegotiation.selectedFormat).toBe('external');

    const beforeReputation = await requestJson(app, `/api/v1/contractor/me`, {
      token: executor.token,
    });
    expect(beforeReputation.status).toBe(200);
    const reputationBefore = ContractorFullProfileSchema.parse(
      await beforeReputation.json(),
    ).transactionalReputation;

    const confirmRes = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/confirm-format`,
      {
        method: 'POST',
        token: executor.token,
        body: { action: 'confirm' },
      },
    );
    expect(confirmRes.status).toBe(200);
    const confirmed = ThreadCollaborationStateResponseSchema.parse(await confirmRes.json());
    expect(confirmed.formatNegotiation.lifecycleStatus).toBe('external_collaboration_agreed');
    expect(confirmed.formatNegotiation.linkedDealId).not.toBeNull();

    const dealsRes = await requestJson(app, `/api/v1/deals?sessionId=${session.id}`, {
      token: customer.token,
    });
    const deals = (await dealsRes.json()) as { deals: unknown[] };
    const deal = ProjectDealSchema.parse(
      deals.deals.find(
        (item) => (item as { id: string }).id === confirmed.formatNegotiation.linkedDealId,
      ),
    );
    expect(deal.format).toBe('external');
    expect(deal.externalStatus).toBe('agreed');
    expect(deal.safeDealStatus).toBeNull();

    const started = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/external-milestone`,
      {
        method: 'POST',
        token: executor.token,
        body: { milestone: 'work_started', note: 'Приступили к работам по договору.' },
      },
    );
    expect(started.status).toBe(200);
    const startedState = ThreadCollaborationStateResponseSchema.parse(await started.json());
    expect(startedState.formatNegotiation.lifecycleStatus).toBe('in_progress');
    expect(startedState.formatNegotiation.externalWorkStartedAt).not.toBeNull();

    const completed = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/external-milestone`,
      {
        method: 'POST',
        token: customer.token,
        body: { milestone: 'work_completed' },
      },
    );
    expect(completed.status).toBe(200);
    const completedState = ThreadCollaborationStateResponseSchema.parse(await completed.json());
    expect(completedState.formatNegotiation.externalWorkCompletedAt).not.toBeNull();

    const afterReputation = await requestJson(app, `/api/v1/contractor/me`, {
      token: executor.token,
    });
    const reputationAfter = ContractorFullProfileSchema.parse(
      await afterReputation.json(),
    ).transactionalReputation;
    expect(reputationAfter.totalSafeDealsCount).toBe(reputationBefore.totalSafeDealsCount);
    expect(reputationAfter.completedSafeDealsCount).toBe(reputationBefore.completedSafeDealsCount);
  });

  it('cancels an unstarted deal and resumes the project search for other candidates', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'collaboration-resume@example.ru',
      'ООО Возобновление Поиска',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const executor = await loginDemoExecutor(app);
    const secondExecutor = await registerVerifiedExecutor(
      app,
      'collaboration-resume-second@example.ru',
    );
    await sendPersonalInvitations(app, customer.token, session.id, [DEMO_CONTRACTOR_ID]);
    const order = await publishOrder(app, customer.token, session.id);
    const bid = await submitBid(app, executor.token, order.id);
    const secondBid = await submitBid(app, secondExecutor.token, order.id);

    const proposal = await createProposal(app, executor.token, bid.threadId);
    const acceptRes = await reviewProposal(app, customer.token, proposal.id, { action: 'accept' });
    expect(acceptRes.status).toBe(200);
    const selectRes = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/select-format`,
      {
        method: 'POST',
        token: customer.token,
        body: { format: 'safe_deal' },
      },
    );
    expect(selectRes.status).toBe(200);
    const confirmRes = await requestJson(
      app,
      `/api/v1/collaboration/threads/${bid.threadId}/confirm-format`,
      {
        method: 'POST',
        token: executor.token,
        body: { action: 'confirm' },
      },
    );
    expect(confirmRes.status).toBe(200);
    const confirmed = ThreadCollaborationStateResponseSchema.parse(await confirmRes.json());
    const dealId = confirmed.formatNegotiation.linkedDealId;
    expect(dealId).not.toBeNull();

    const overviewBefore = await getOverview(app, customer.token, session.id);
    expect(overviewBefore.primaryContractorId).toBe(DEMO_CONTRACTOR_ID);
    expect(overviewBefore.activeDealId).toBe(dealId);

    const resumeRes = await requestJson(
      app,
      `/api/v1/collaboration/projects/${session.id}/resume-search`,
      {
        method: 'POST',
        token: customer.token,
        body: {
          reopenMarketplaceOrder: true,
          reason: 'Исполнитель перестал отвечать до старта работ.',
        },
      },
    );
    expect(resumeRes.status).toBe(200);
    const resumed = ProjectCollaborationOverviewResponseSchema.parse(await resumeRes.json());
    expect(resumed.primaryContractorId).toBeNull();
    expect(resumed.activeDealId).toBeNull();
    expect(resumed.publicationLifecycle).toBe('published');
    const primaryAfterResume = resumed.interactions.find(
      (item) => item.contractorId === DEMO_CONTRACTOR_ID,
    );
    expect(primaryAfterResume?.formatNegotiation.lifecycleStatus).toBe('cancelled');
    expect(primaryAfterResume?.formatNegotiation.cancellationReason).toContain('перестал отвечать');

    const dealsRes = await requestJson(app, `/api/v1/deals?sessionId=${session.id}`, {
      token: customer.token,
    });
    const deals = (await dealsRes.json()) as { deals: unknown[] };
    const cancelledDeal = ProjectDealSchema.parse(
      deals.deals.find((item) => (item as { id: string }).id === dealId),
    );
    expect(cancelledDeal.safeDealStatus).toBe('cancelled');

    const marketplaceRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace`,
      { token: customer.token },
    );
    const marketplace = (await marketplaceRes.json()) as {
      order: { status: string; publicationLifecycle?: string } | null;
      bids: Array<{ id: string; status: string }>;
    };
    expect(marketplace.order?.status).toBe('open');
    expect(marketplace.bids.find((item) => item.id === secondBid.id)?.status).toBe('in_discussion');
  });
});

import { handleError } from '@api/core/errors';
import { authRoutes, resetAuthRepository } from '@api/modules/auth';
import {
  businessProfileRoutes,
  resetBusinessProfileRepository,
} from '@api/modules/business-profile';
import { diagnosticRoutes, resetDiagnosticRepository } from '@api/modules/diagnostic';
import {
  AuthSessionResponseSchema,
  ContractorProfileDetailResponseSchema,
  type DiagnosticSession,
  DiagnosticSessionSchema,
  ExecutorProposalInboxItemSchema,
  ListCollaborationProposalsResponseSchema,
  ListExecutorProposalsResponseSchema,
  ListMarketplaceOrdersResponseSchema,
  ListMyBidsResponseSchema,
  ListOrderChatThreadsResponseSchema,
  MarketplaceOrderSchema,
  OrderBidSchema,
  ProjectMatchingResponseSchema,
  SendCollaborationProposalsResponseSchema,
} from '@app/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { beforeEach, describe, expect, it } from 'vitest';
import { evaluateContractorForRanking, matchingRoutes, resetMatchingRepository } from './index';
import { DEFAULT_CONTRACTORS, DEMO_INCOMING_PROPOSAL_ID } from './matching.seed';

const ERP_CONTRACTOR_ID = 'contractor-erp-crm-integration';
const AI_CONTRACTOR_ID = 'contractor-applied-ai-lab';

function createTestApp() {
  const base = new OpenAPIHono();
  base.onError(handleError);
  return base
    .route('/api/v1/auth', authRoutes)
    .route('/api/v1/business-profile', businessProfileRoutes)
    .route('/api/v1/diagnostic', diagnosticRoutes)
    .route('/api/v1/matching', matchingRoutes);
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
    body: {
      customerTrack: 'knows_problem',
      companyName,
    },
  });
  expect(onboardRes.status).toBe(200);

  return auth;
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

  const confirmRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/confirm`, {
    method: 'POST',
    token,
    body: {
      decision: 'confirm',
      customerNote: 'Готовы начать пилот в течение месяца, нужен доступ к 1С и ЭДО.',
      desiredTimeline: 'asap_pilot_2_4_weeks',
      definedBudgetRub: 650_000,
    },
  });
  expect(confirmRes.status).toBe(200);
  const completed = DiagnosticSessionSchema.parse(await confirmRes.json());
  expect(completed.status).toBe('completed');
  expect(completed.result).not.toBeNull();
  return completed;
}

async function registerExecutor(app: TestApp, email: string) {
  const res = await requestJson(app, '/api/v1/auth/register/executor', {
    method: 'POST',
    body: {
      email,
      password: 'ExecutorPass2026!',
      fullName: 'Новый Исполнитель',
      specialization: 'Интегратор 1С',
      experienceLevel: 'middle',
      skills: ['1С', 'Битрикс24', 'Python'],
      mentorReady: false,
    },
  });
  expect(res.status).toBe(201);
  return AuthSessionResponseSchema.parse(await res.json());
}

async function loginDemoExecutor(app: TestApp) {
  const res = await requestJson(app, '/api/v1/auth/login/executor', {
    method: 'POST',
    body: {
      email: 'executor@demo.platform.ru',
      password: 'ExecutorDemo2026!',
    },
  });
  expect(res.status).toBe(200);
  return AuthSessionResponseSchema.parse(await res.json());
}

function transactionalReputation(
  level:
    | 'no_safe_deals'
    | 'forming'
    | 'verified_reliability'
    | 'high_reliability'
    | 'reduced_reliability',
  rankingModifier: number,
) {
  return {
    level,
    totalSafeDealsCount: level === 'no_safe_deals' ? 0 : 6,
    completedSafeDealsCount: level === 'no_safe_deals' ? 0 : 5,
    completionRatePercent: level === 'no_safe_deals' ? null : 83,
    onTimeProjectsCount: level === 'no_safe_deals' ? 0 : 5,
    onTimeRatePercent: level === 'no_safe_deals' ? null : 100,
    contractorFaultDelaysCount: level === 'reduced_reliability' ? 2 : 0,
    justifiedClaimsCount: level === 'reduced_reliability' ? 1 : 0,
    verifiedMetricsProjectsCount: level === 'no_safe_deals' ? 0 : 3,
    achievedKpiProjectsCount: level === 'no_safe_deals' ? 0 : 2,
    rankingModifier,
  };
}

describe('matching module', () => {
  const app = createTestApp();

  beforeEach(() => {
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetDiagnosticRepository();
    resetMatchingRepository();
  });

  it('enforces auth (401) and blocks matching until the diagnostic session is completed (409)', async () => {
    const anon = await requestJson(
      app,
      '/api/v1/matching/projects/00000000-0000-4000-8000-000000000099',
    );
    expect(anon.status).toBe(401);

    const customer = await registerCustomerWithProfile(
      app,
      'matching-early@example.ru',
      'ООО Ранняя Стадия',
    );
    const startRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      token: customer.token,
      body: {
        requestType: 'knows_problem',
        rawQuery: 'Менеджеры вручную копируют заказы из Telegram в amoCRM и теряют лиды',
      },
    });
    expect(startRes.status).toBe(201);
    const session = DiagnosticSessionSchema.parse(await startRes.json());

    const earlyMatching = await requestJson(app, `/api/v1/matching/projects/${session.id}`, {
      token: customer.token,
    });
    expect(earlyMatching.status).toBe(409);
    const earlyBody = (await earlyMatching.json()) as { error: { code: string } };
    expect(earlyBody.error.code).toBe('DIAGNOSTIC_NOT_COMPLETED');

    const earlyProposals = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/proposals`,
      {
        method: 'POST',
        token: customer.token,
        body: { contractorIds: [ERP_CONTRACTOR_ID] },
      },
    );
    expect(earlyProposals.status).toBe(409);
  });

  it('ranks contractors with relevance arguments, exposes profiles, and tracks collaboration proposals', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-full@example.ru',
      'ООО Логистик Скан',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С, задерживает закрытие рейсов',
    );

    const matchingRes = await requestJson(app, `/api/v1/matching/projects/${session.id}`, {
      token: customer.token,
    });
    expect(matchingRes.status).toBe(200);
    const matching = ProjectMatchingResponseSchema.parse(await matchingRes.json());

    expect(matching.sessionId).toBe(session.id);
    expect(matching.businessRequestId).toBe(session.businessRequestId);
    expect(matching.approvedTz.sections.length).toBeGreaterThan(0);
    expect(matching.approvedTz.definedBudgetRub).toBe(650_000);
    expect(matching.customerNote).toContain('пилот');
    expect(matching.desiredTimeline).toBe('asap_pilot_2_4_weeks');
    expect(matching.recommendedContractors.length).toBeGreaterThanOrEqual(
      DEFAULT_CONTRACTORS.length,
    );
    const recommendedIds = new Set(
      matching.recommendedContractors.map((item) => item.contractor.id),
    );
    for (const contractor of DEFAULT_CONTRACTORS) {
      expect(recommendedIds.has(contractor.id)).toBe(true);
    }
    expect(matching.proposals).toHaveLength(0);

    const scores = matching.recommendedContractors.map((item) => item.relevanceScore);
    expect(scores).toEqual([...scores].sort((left, right) => right - left));
    for (const item of matching.recommendedContractors) {
      expect(item.relevanceScore).toBeGreaterThanOrEqual(0);
      expect(item.relevanceScore).toBeLessThanOrEqual(100);
      expect(item.matchArguments.length).toBeGreaterThanOrEqual(2);
      expect(item.existingProposalId).toBeNull();
      expect(item.relevantCases.length).toBeGreaterThan(0);
    }
    for (const contractor of DEFAULT_CONTRACTORS) {
      const item = matching.recommendedContractors.find(
        (entry) => entry.contractor.id === contractor.id,
      );
      expect(item?.relevanceScore).toBeGreaterThan(0);
    }

    const erpMatch = matching.recommendedContractors.find(
      (item) => item.contractor.id === ERP_CONTRACTOR_ID,
    );
    expect(erpMatch).toBeDefined();
    expect(erpMatch?.matchArguments.join(' ')).toContain('1С');

    const profileRes = await requestJson(
      app,
      `/api/v1/matching/contractors/${ERP_CONTRACTOR_ID}?sessionId=${session.id}`,
      { token: customer.token },
    );
    expect(profileRes.status).toBe(200);
    const profile = ContractorProfileDetailResponseSchema.parse(await profileRes.json());
    expect(profile.contractor.id).toBe(ERP_CONTRACTOR_ID);
    expect(profile.relevanceScore).toBe(erpMatch?.relevanceScore ?? null);
    expect(profile.matchArguments.length).toBeGreaterThan(0);

    const genericProfileRes = await requestJson(
      app,
      `/api/v1/matching/contractors/${ERP_CONTRACTOR_ID}`,
      { token: customer.token },
    );
    expect(genericProfileRes.status).toBe(200);
    const genericProfile = ContractorProfileDetailResponseSchema.parse(
      await genericProfileRes.json(),
    );
    expect(genericProfile.relevanceScore).toBeNull();
    expect(genericProfile.matchArguments.length).toBeGreaterThan(0);

    const missingContractor = await requestJson(
      app,
      '/api/v1/matching/contractors/contractor-does-not-exist',
      { token: customer.token },
    );
    expect(missingContractor.status).toBe(404);

    const sendRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/proposals`, {
      method: 'POST',
      token: customer.token,
      body: {
        contractorIds: [ERP_CONTRACTOR_ID, AI_CONTRACTOR_ID, ERP_CONTRACTOR_ID],
        coverLetter:
          'Здравствуйте! Хотим обсудить пилот по сверке сканов и закрытию рейсов. Готовы выделить ответственного за данные.',
        desiredTimeline: 'asap_pilot_2_4_weeks',
        definedBudgetRub: 700_000,
      },
    });
    expect(sendRes.status).toBe(201);
    const sent = SendCollaborationProposalsResponseSchema.parse(await sendRes.json());
    expect(sent.createdProposals).toHaveLength(2);
    expect(sent.allProposals).toHaveLength(2);
    expect(sent.allProposals.map((proposal) => proposal.contractorId).sort()).toEqual(
      [ERP_CONTRACTOR_ID, AI_CONTRACTOR_ID].sort(),
    );
    for (const proposal of sent.createdProposals) {
      expect(proposal.status).toBe('sent');
      expect(proposal.approvedTzSnapshot.sections.length).toBeGreaterThan(0);
      expect(proposal.customerNote).toContain('пилот');
      expect(proposal.desiredTimeline).toBe('asap_pilot_2_4_weeks');
      expect(proposal.definedBudgetRub).toBe(700_000);
      expect(proposal.budgetLabel).toBe('700 000 ₽');
      expect(proposal.coverLetter).toContain('Готовы выделить ответственного');
    }

    const listRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/proposals`, {
      token: customer.token,
    });
    expect(listRes.status).toBe(200);
    const listed = ListCollaborationProposalsResponseSchema.parse(await listRes.json());
    expect(listed.proposals).toHaveLength(2);

    // Idempotent re-send updates existing proposals instead of duplicating them.
    const resendRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/proposals`, {
      method: 'POST',
      token: customer.token,
      body: {
        contractorIds: [ERP_CONTRACTOR_ID, AI_CONTRACTOR_ID],
        coverLetter: 'Обновлённое сопроводительное письмо после уточнения бюджета.',
        desiredTimeline: '1_2_months',
        definedBudgetRub: 800_000,
      },
    });
    expect(resendRes.status).toBe(201);
    const resent = SendCollaborationProposalsResponseSchema.parse(await resendRes.json());
    expect(resent.createdProposals).toHaveLength(0);
    expect(resent.allProposals).toHaveLength(2);
    for (const proposal of resent.allProposals) {
      expect(proposal.coverLetter).toContain('Обновлённое сопроводительное письмо');
      expect(proposal.desiredTimeline).toBe('1_2_months');
      expect(proposal.definedBudgetRub).toBe(800_000);
      expect(proposal.budgetLabel).toBe('800 000 ₽');
    }

    const matchingAfterResend = await requestJson(app, `/api/v1/matching/projects/${session.id}`, {
      token: customer.token,
    });
    expect(matchingAfterResend.status).toBe(200);
    const refreshed = ProjectMatchingResponseSchema.parse(await matchingAfterResend.json());
    const refreshedProposal = refreshed.recommendedContractors.find(
      (item) => item.contractor.id === ERP_CONTRACTOR_ID,
    );
    expect(refreshedProposal?.existingProposalId).toBeTruthy();
    expect(refreshedProposal?.existingProposalStatus).toBe('sent');

    const invalidContractor = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/proposals`,
      {
        method: 'POST',
        token: customer.token,
        body: { contractorIds: [ERP_CONTRACTOR_ID, 'contractor-missing'] },
      },
    );
    expect(invalidContractor.status).toBe(404);
    const invalidBody = (await invalidContractor.json()) as { error: { code: string } };
    expect(invalidBody.error.code).toBe('CONTRACTOR_NOT_FOUND');
  });

  it('ranks equally relevant contractors А > Б > В with zero penalty for no safe deals', () => {
    const base = DEFAULT_CONTRACTORS.find((contractor) => contractor.id === ERP_CONTRACTOR_ID);
    expect(base).toBeDefined();
    if (!base) {
      return;
    }

    const context = {
      recommendedApproach: 'system_integration' as const,
      secondaryApproaches: [],
      isAiNeeded: false,
      industry: 'B2B-торговля',
      stackSignals: ['1С', 'Битрикс24'],
    };

    const contractorA = {
      ...base,
      id: 'rank-a',
      transactionalReputation: transactionalReputation('high_reliability', 15),
    };
    const contractorB = {
      ...base,
      id: 'rank-b',
      transactionalReputation: transactionalReputation('no_safe_deals', 0),
    };
    const contractorC = {
      ...base,
      id: 'rank-c',
      transactionalReputation: transactionalReputation('reduced_reliability', -12),
    };
    const contractorWithoutHistory = {
      ...base,
      id: 'rank-no-history',
      transactionalReputation: undefined,
    };

    const scoreA = evaluateContractorForRanking(contractorA, context);
    const scoreB = evaluateContractorForRanking(contractorB, context);
    const scoreC = evaluateContractorForRanking(contractorC, context);
    const scoreNoHistory = evaluateContractorForRanking(contractorWithoutHistory, context);

    expect(scoreA.relevanceScore).toBeGreaterThan(scoreB.relevanceScore);
    expect(scoreB.relevanceScore).toBe(scoreNoHistory.relevanceScore);
    expect(scoreC.relevanceScore).toBeLessThan(scoreB.relevanceScore);
    expect(scoreA.matchArguments.join(' ')).toContain('Безопасные сделки');
    expect(scoreC.matchArguments.join(' ')).toContain('Сниженная надёжность');

    const irrelevant = {
      ...base,
      id: 'rank-irrelevant',
      supportedApproaches: ['organizational_change' as const],
      industries: ['Медицина'],
      competencies: ['Клинические регламенты'],
      services: ['Аудит и консалтинг'],
      systemsStack: ['Медицинская CRM'],
      cases: [],
      professionalReputation: {
        verifiedCommercialCasesCount: 20,
        verifiedNdaCasesCount: 20,
        nonCommercialCasesCount: 0,
        verifiedAchievementsCount: 20,
        score: 100,
        summaryLabel: '20 подтверждённых кейсов',
      },
      transactionalReputation: transactionalReputation('high_reliability', 15),
    };
    const irrelevantScore = evaluateContractorForRanking(irrelevant, context);
    expect(irrelevantScore.relevanceScore).toBe(0);
  });

  it('publishes an anonymized marketplace order, gates unverified bids, and runs clarify → estimate → select → chat', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-marketplace@example.ru',
      'ООО Скрытая Логистика',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную переносит заказы из Битрикс24 в 1С и теряет позиции',
    );

    const publishRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace`,
      {
        method: 'POST',
        token: customer.token,
        body: {
          hideCompanyName: true,
          hideWebsite: true,
          solutionType: 'Интеграция информационных систем',
          requiredServices: ['Интеграция информационных систем'],
          technologies: ['1С', 'Битрикс24'],
          customerNote: 'Готовы выделить ответственного за данные.',
        },
      },
    );
    expect(publishRes.status).toBe(201);
    const order = MarketplaceOrderSchema.parse(await publishRes.json());
    expect(order.status).toBe('open');
    expect(order.disclosure.hideCompanyName).toBe(true);
    expect(order.disclosure.hideWebsite).toBe(true);
    expect(order.publicCompanyLabel).toContain('Компания из отрасли');
    expect(order.companyWebsite).toBeNull();
    expect(order.bidsCount).toBe(0);
    expect(order.businessProblem).not.toContain(session.rawQuery);
    expect(order.approvedTzSnapshot.sections.length).toBeGreaterThan(0);

    const newExecutor = await registerExecutor(app, 'matching-new-executor@example.ru');
    const unverifiedOrdersRes = await requestJson(app, '/api/v1/matching/marketplace/orders', {
      token: newExecutor.token,
    });
    expect(unverifiedOrdersRes.status).toBe(200);
    const unverifiedList = ListMarketplaceOrdersResponseSchema.parse(
      await unverifiedOrdersRes.json(),
    );
    expect(unverifiedList.canSubmitBid).toBe(false);
    expect(unverifiedList.bidBlockedReason).toBe(
      'Отправка откликов доступна после прохождения верификации менеджером',
    );
    expect(unverifiedList.orders.some((item) => item.id === order.id)).toBe(true);

    const blockedBidRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${order.id}/bids`,
      {
        method: 'POST',
        token: newExecutor.token,
        body: { mode: 'estimate', proposedCostRub: 500_000, costType: 'fixed' },
      },
    );
    expect(blockedBidRes.status).toBe(403);
    const blockedBody = (await blockedBidRes.json()) as { error: { code: string } };
    expect(blockedBody.error.code).toBe('CONTRACTOR_NOT_VERIFIED');

    const demoExecutor = await loginDemoExecutor(app);
    const marketplaceRes = await requestJson(
      app,
      '/api/v1/matching/marketplace/orders?industry=%D0%9B%D0%BE%D0%B3%D0%B8%D1%81%D1%82%D0%B8%D0%BA%D0%B0',
      { token: demoExecutor.token },
    );
    expect(marketplaceRes.status).toBe(200);
    const marketplace = ListMarketplaceOrdersResponseSchema.parse(await marketplaceRes.json());
    expect(marketplace.canSubmitBid).toBe(true);
    expect(marketplace.bidBlockedReason).toBeNull();

    const clarifyRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${order.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: {
          mode: 'clarify_before_estimate',
          clarificationQuestions:
            'Уточните, пожалуйста, контур 1С и доступные тестовые заказы для интеграции.',
          coverLetter: 'Готова обсудить пилот и предложить план интеграции.',
          attachedCaseIds: [],
        },
      },
    );
    expect(clarifyRes.status).toBe(201);
    const clarifyBid = OrderBidSchema.parse(await clarifyRes.json());
    expect(clarifyBid.mode).toBe('clarify_before_estimate');
    expect(clarifyBid.status).toBe('in_discussion');
    expect(clarifyBid.proposedCostRub).toBeNull();
    expect(clarifyBid.threadId.length).toBeGreaterThan(0);

    const executorThreadsRes = await requestJson(app, '/api/v1/matching/threads', {
      token: demoExecutor.token,
    });
    expect(executorThreadsRes.status).toBe(200);
    const executorThreads = ListOrderChatThreadsResponseSchema.parse(
      await executorThreadsRes.json(),
    );
    const bidThread = executorThreads.threads.find((thread) => thread.id === clarifyBid.threadId);
    expect(bidThread).toBeDefined();
    expect(bidThread?.messages.some((message) => message.body.includes('контур 1С'))).toBe(true);

    const estimateRes = await requestJson(app, `/api/v1/matching/bids/${clarifyBid.id}/estimate`, {
      method: 'PATCH',
      token: demoExecutor.token,
      body: {
        proposedCostRub: 690_000,
        costType: 'fixed',
        proposedTimelineDays: 35,
        proposedTimelineLabel: '5 недель',
        coverLetter: 'Уточнила оценку после ответов по контуру 1С.',
      },
    });
    expect(estimateRes.status).toBe(200);
    const estimatedBid = OrderBidSchema.parse(await estimateRes.json());
    expect(estimatedBid.status).toBe('under_review');
    expect(estimatedBid.proposedCostRub).toBe(690_000);
    expect(estimatedBid.costType).toBe('fixed');

    const customerMarketplaceRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace`,
      { token: customer.token },
    );
    expect(customerMarketplaceRes.status).toBe(200);
    const customerMarketplace = (await customerMarketplaceRes.json()) as {
      order: { id: string; status: string; bidsCount: number } | null;
      bids: Array<{ id: string }>;
      threads: Array<{ id: string }>;
    };
    expect(customerMarketplace.order?.id).toBe(order.id);
    expect(customerMarketplace.bids.map((bid) => bid.id)).toContain(estimatedBid.id);
    expect(customerMarketplace.threads.map((thread) => thread.id)).toContain(estimatedBid.threadId);

    const decideRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/bids/${estimatedBid.id}/decide`,
      {
        method: 'POST',
        token: customer.token,
        body: {
          decision: 'selected',
          message: 'Готовы стартовать. Пришлите, пожалуйста, план работ и доступы.',
        },
      },
    );
    expect(decideRes.status).toBe(200);
    const selectedBid = OrderBidSchema.parse(await decideRes.json());
    expect(selectedBid.status).toBe('selected');

    const marketplaceAfterDecisionRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace`,
      { token: customer.token },
    );
    const marketplaceAfterDecision = (await marketplaceAfterDecisionRes.json()) as {
      order: { status: string } | null;
    };
    expect(marketplaceAfterDecision.order?.status).toBe('contractor_selected');

    const threadMessageRes = await requestJson(
      app,
      `/api/v1/matching/threads/${estimatedBid.threadId}/messages`,
      {
        method: 'POST',
        token: customer.token,
        body: { body: 'Доступы передадим ответственному инженеру завтра утром.' },
      },
    );
    expect(threadMessageRes.status).toBe(201);

    const myBidsRes = await requestJson(app, '/api/v1/matching/executor/bids', {
      token: demoExecutor.token,
    });
    expect(myBidsRes.status).toBe(200);
    const myBids = ListMyBidsResponseSchema.parse(await myBidsRes.json());
    expect(myBids.bids.map((bid) => bid.id)).toContain(estimatedBid.id);

    const proposalsRes = await requestJson(app, '/api/v1/matching/executor/proposals', {
      token: demoExecutor.token,
    });
    expect(proposalsRes.status).toBe(200);
    const proposals = ListExecutorProposalsResponseSchema.parse(await proposalsRes.json());
    const seededProposal = proposals.proposals.find(
      (item) => item.proposal.id === DEMO_INCOMING_PROPOSAL_ID,
    );
    expect(seededProposal).toBeDefined();
    expect(seededProposal?.publicCompanyLabel).toBe('АО «ЛогистикПром»');

    const respondRes = await requestJson(
      app,
      `/api/v1/matching/executor/proposals/${DEMO_INCOMING_PROPOSAL_ID}/respond`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: {
          action: 'discuss',
          message: 'Готова обсудить пилот и уточнить объём исторических сканов.',
        },
      },
    );
    expect(respondRes.status).toBe(200);
    const responded = ExecutorProposalInboxItemSchema.parse(await respondRes.json());
    expect(responded.proposal.status).toBe('interested');
    expect(responded.contractorResponseNote).toContain('Готова обсудить пилот');

    const customerBidsRes = await requestJson(app, '/api/v1/matching/executor/bids', {
      token: customer.token,
    });
    expect(customerBidsRes.status).toBe(403);
  });
});

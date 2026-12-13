import { handleError } from '@api/core/errors';
import { emitMatchingInvalidation } from '@api/core/matching-invalidation';
import { authRoutes, resetAuthRepository } from '@api/modules/auth';
import {
  businessProfileRoutes,
  resetBusinessProfileRepository,
} from '@api/modules/business-profile';
import * as contractorModule from '@api/modules/contractor';
import { diagnosticRoutes, resetDiagnosticRepository } from '@api/modules/diagnostic';
import {
  AuthSessionResponseSchema,
  CollaborationProposalSchema,
  type ContractorFullProfile,
  ContractorProfileDetailResponseSchema,
  type ContractorSummary,
  CustomerProjectMarketplaceStateSchema,
  CustomerRecommendationsSchema,
  computeFlow06ReputationSnapshot,
  computeNeutralCatalogueRotationHash,
  type DiagnosticSession,
  DiagnosticSessionSchema,
  ExecutorProposalInboxItemSchema,
  ListCollaborationProposalsResponseSchema,
  ListContractorCatalogueResponseSchema,
  ListExecutorProposalsResponseSchema,
  ListMarketplaceOrdersResponseSchema,
  ListMyBidsResponseSchema,
  ListOrderChatThreadsResponseSchema,
  ListPublicContractorCasesResponseSchema,
  ManualInviteCompatibilityResponseSchema,
  MarketplaceOrderSchema,
  MatchingRunDetailResponseSchema,
  OrderBidSchema,
  OrderChatThreadSchema,
  ProjectMatchingResponseSchema,
  PublicPortfolioCaseDetailSchema,
  ReputationSnapshotSchema,
  SendCollaborationProposalsResponseSchema,
} from '@app/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildEngineContractorRecord,
  evaluateContractorForRanking,
  matchingRoutes,
  reprojectCandidateWithLiveNda,
  resetMatchingRepository,
  runIntelligentMatchingEngine,
} from './index';
import { getMatchingRepository } from './matching.repository';
import {
  DEFAULT_CONTRACTORS,
  DEMO_CONTRACTOR_ID,
  DEMO_INCOMING_PROPOSAL_ID,
} from './matching.seed';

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

async function registerCustomerWithProfile(
  app: TestApp,
  email: string,
  companyName: string,
  inn?: string,
) {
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
      ...(inn ? { inn } : {}),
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

  afterEach(() => vi.restoreAllMocks());

  it('uses eligible catalogue profiles for zero matches in both modes and reuses the calculation', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-recommendations-fallback@example.ru',
      'ООО Резерв',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const projectUrl = `/api/v1/matching/projects/${session.id}`;
    const draft = await requestJson(app, `${projectUrl}/recommendations?withHistory=false`, {
      token: customer.token,
    });
    expect(draft.status).toBe(409);
    expect(await draft.json()).toMatchObject({ error: { code: 'TZ_NOT_APPROVED' } });
    const approval = await requestJson(
      app,
      `/api/v1/diagnostic/sessions/${session.id}/approve-tz`,
      {
        method: 'POST',
        token: customer.token,
        body: { version: session.result?.technicalSpec?.version },
      },
    );
    expect(approval.status).toBe(200);
    const otherCustomer = await registerCustomerWithProfile(
      app,
      'matching-recommendations-other@example.ru',
      'ООО Другая компания',
    );
    const otherProject = await requestJson(app, `${projectUrl}/recommendations?withHistory=true`, {
      token: otherCustomer.token,
    });
    expect(otherProject.status).toBe(404);
    const executor = await loginDemoExecutor(app);
    const fullDemo = await contractorModule.findContractorFullProfileById(DEMO_CONTRACTOR_ID);
    expect(fullDemo).not.toBeNull();
    if (!fullDemo) throw new Error('Missing seeded demo executor');

    const publicFields = {
      headline: 'Радиотелеметрия',
      description: 'Команда разрабатывает системы сбора показаний датчиков.',
      competencies: [],
      services: ['Радиотелеметрия'],
      industries: [],
      businessProcesses: [],
      solutionTypes: [],
      systemsStack: [],
      supportedApproaches: [],
      cases: [],
      matcherProfileMeta: undefined,
      minBudgetRub: 100_000,
    } satisfies Partial<ContractorSummary>;
    const unrelatedDemo = makeSyntheticContractor('alternate-demo', {
      ...publicFields,
      isDemoSyntheticData: true,
    }).summary;
    const expensiveDemo = makeSyntheticContractor('out-of-budget-demo', {
      ...publicFields,
      minBudgetRub: 900_000,
    }).summary;
    const busyDemo = makeSyntheticContractor('busy-demo', {
      ...publicFields,
      availability: {
        status: 'temporarily_busy',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    }).summary;
    const real = makeSyntheticContractor('new-approved-team', {
      ...publicFields,
      isDemoSyntheticData: false,
      supportedApproaches: session.result ? [session.result.aiAssessment.recommendedApproach] : [],
    }).summary;
    vi.spyOn(contractorModule, 'listAllContractorFullProfiles').mockResolvedValue([
      {
        ...fullDemo,
        headline: publicFields.headline,
        services: publicFields.services,
        solutionTypes: [],
        technologies: [],
        industries: [],
        businessProcesses: [],
        supportedApproaches: [],
        minBudgetRub: publicFields.minBudgetRub,
        cases: [],
        reputationSnapshot: undefined,
      },
    ]);
    const repository = getMatchingRepository();
    let catalogue = [unrelatedDemo, expensiveDemo, busyDemo];
    vi.spyOn(repository, 'listContractors').mockImplementation(async () => catalogue);
    const save = vi.spyOn(repository, 'saveMatchingRunWithCandidates');
    const embeddings = vi.spyOn(repository, 'listCaseEmbeddings');
    const fetchRecommendations = async (withHistory: boolean) => {
      const res = await requestJson(
        app,
        `${projectUrl}/recommendations?withHistory=${withHistory}`,
        {
          token: customer.token,
        },
      );
      expect(res.status).toBe(200);
      const dto = CustomerRecommendationsSchema.parse(await res.json());
      expect(dto.withHistory).toBe(withHistory);
      return dto;
    };

    const [history, base] = await Promise.all([
      fetchRecommendations(true),
      fetchRecommendations(false),
    ]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(embeddings).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].outcome).toBe('NO_MATCHES');
    for (const dto of [history, base]) {
      expect(dto.contractors.map((profile) => profile.id)).toEqual([
        DEMO_CONTRACTOR_ID,
        unrelatedDemo.id,
      ]);
      for (const profile of dto.contractors) {
        expect(profile).toMatchObject({
          demo: true,
          verified: false,
          verifiedCases: [],
          compatibility: 0,
          score: 0,
        });
        expect(profile.reasons.join(' ')).toContain('Запасной вариант');
      }
    }
    expect(await fetchRecommendations(false)).toEqual(base);
    expect(save).toHaveBeenCalledTimes(1);

    catalogue = [...catalogue, real];
    for (const withHistory of [true, false]) {
      const dto = await fetchRecommendations(withHistory);
      expect(dto.contractors[0]).toMatchObject({ id: real.id, demo: false, verifiedCases: [] });
      expect(dto.contractors[0]?.compatibility).toBeGreaterThan(0);
    }
    expect(save).toHaveBeenCalledTimes(2);

    const invite = await requestJson(app, `${projectUrl}/proposals`, {
      method: 'POST',
      token: customer.token,
      body: { contractorIds: [DEMO_CONTRACTOR_ID] },
    });
    expect(invite.status).toBe(201);
    const sent = SendCollaborationProposalsResponseSchema.parse(await invite.json())
      .createdProposals[0];
    expect(sent?.contractorId).toBe(DEMO_CONTRACTOR_ID);
    for (const withHistory of [true, false]) {
      const dto = await fetchRecommendations(withHistory);
      expect(dto.contractors.map((profile) => profile.id)).toEqual([
        real.id,
        unrelatedDemo.id,
        DEMO_CONTRACTOR_ID,
      ]);
      expect(dto.contractors[2]?.reasons.join(' ')).toContain('Приглашение: Отправлено');
    }

    const decline = await requestJson(
      app,
      `/api/v1/matching/executor/proposals/${sent?.id}/respond`,
      {
        method: 'POST',
        token: executor.token,
        body: { action: 'decline', reason: 'Нет свободной команды для проекта' },
      },
    );
    expect(decline.status).toBe(200);
    for (const withHistory of [true, false]) {
      const dto = await fetchRecommendations(withHistory);
      expect(dto.contractors.map((profile) => profile.id)).toEqual([real.id, unrelatedDemo.id]);
    }

    // A restricted catalogue still yields examples, never a bypass around a hard constraint.
    catalogue = [expensiveDemo, busyDemo];
    for (const withHistory of [true, false]) {
      const dto = await fetchRecommendations(withHistory);
      expect(dto.contractors).toEqual([]);
      expect(dto.examples).toHaveLength(3);
      expect(dto.examples?.every((example) => !('id' in example))).toBe(true);
    }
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

    for (const withHistory of [true, false]) {
      const path = `/api/v1/matching/projects/${session.id}/recommendations?withHistory=${withHistory}`;
      expect((await requestJson(app, path)).status).toBe(401);
      expect((await requestJson(app, path, { token: customer.token })).status).toBe(409);
    }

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
    expect(estimatedBid.priceOption).toBe('exact');
    expect(estimatedBid.timelineOption).toBe('days');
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

  it('пересчитывает порядок откликов при смене цены внутри категории FLOW 06', async () => {
    const { token } = await registerCustomerWithProfile(app, 'bid-score@example.ru', 'ООО Сверка');
    const session = await completeDiagnosticSession(
      app,
      token,
      'Логистическая компания вручную переносит заказы из Битрикс24 в 1С и теряет позиции',
    );
    const path = `/api/v1/matching/projects/${session.id}`;
    const publish = await requestJson(app, `${path}/marketplace`, {
      token,
      method: 'POST',
      body: { technologies: [], definedBudgetRub: 650000, budgetConfirmed: true },
    });
    const order = MarketplaceOrderSchema.parse(await publish.json());
    const initial = await requestJson(app, `${path}/matching`, {
      token,
      method: 'POST',
      body: { forceRecalculate: true },
    });
    const run = MatchingRunDetailResponseSchema.parse(await initial.json());
    const eligible = run.candidates.filter(
      (c) =>
        c.rankPosition &&
        !c.hasRiskWarningSeparation &&
        c.coreMatcherAnalytics &&
        c.coreMatcherAnalytics.status !== 'excluded',
    );
    const first = eligible.find((c) =>
      eligible.some((other) => other !== c && other.category === c.category),
    );
    const second = eligible.find((c) => c !== first && c.category === first?.category);
    if (!first || !second) throw new Error('Нужны два кандидата одной категории');
    const repo = getMatchingRepository();
    async function saveBid(contractorId: string, cost: number) {
      const now = new Date().toISOString();
      await repo.saveOrderBid(
        OrderBidSchema.parse({
          id: `bid-${contractorId}`,
          orderId: order.id,
          sessionId: session.id,
          orderTitle: order.title,
          contractorId,
          contractorOwnerUserId: null,
          contractorName: contractorId,
          contractorHeadline: 'Интеграции',
          contractorVerificationStatus: 'verified_company',
          transactionalReliabilityLevel: 'no_safe_deals',
          mode: 'estimate',
          priceOption: 'exact',
          proposedCostRub: cost,
          costType: 'fixed',
          proposedTimelineDays: 10,
          proposedTimelineLabel: null,
          coverLetter: null,
          clarificationQuestions: null,
          attachedCaseIds: [],
          status: 'sent',
          threadId: 'test-thread',
          createdAt: now,
          updatedAt: now,
        }),
      );
    }
    for (const [higher, lower] of [
      [first, second],
      [second, first],
    ] as const) {
      await saveBid(higher.contractorId, 700000);
      await saveBid(lower.contractorId, 500000);
      const response = await requestJson(app, `${path}/marketplace`, { token });
      const { bids } = CustomerProjectMarketplaceStateSchema.parse(await response.json());
      expect(bids.map((b) => b.contractorId)).toEqual([lower.contractorId, higher.contractorId]);
      const saved = await repo.findLatestMatchingRunByProjectId(session.id);
      expect(
        saved?.candidates.find((c) => c.contractorId === higher.contractorId)?.coreMatcherAnalytics
          ?.checks,
      ).toContainEqual({
        field: 'budget',
        status: 'conflict',
        actual: 700000,
        limit: 650000,
        hard: true,
      });
    }
  });

  it('browses and filters the general contractor catalogue with guest read-only access and optional session relevance', async () => {
    const anonRes = await requestJson(app, '/api/v1/matching/contractors');
    expect(anonRes.status).toBe(200);
    const anonCatalogue = ListContractorCatalogueResponseSchema.parse(await anonRes.json());
    expect(anonCatalogue.contractors.length).toBeGreaterThanOrEqual(DEFAULT_CONTRACTORS.length);
    expect(anonCatalogue.appliedSortBy).toBe('neutral_rotation');
    expect(anonCatalogue.rotationSeed).toBeTruthy();

    const customer = await registerCustomerWithProfile(
      app,
      'matching-catalogue@example.ru',
      'ООО Каталог Тест',
    );
    const demoExecutor = await loginDemoExecutor(app);

    const allRes = await requestJson(app, '/api/v1/matching/contractors', {
      token: customer.token,
    });
    expect(allRes.status).toBe(200);
    const allCatalogue = ListContractorCatalogueResponseSchema.parse(await allRes.json());
    expect(allCatalogue.contractors.length).toBeGreaterThanOrEqual(DEFAULT_CONTRACTORS.length);
    expect(allCatalogue.contractors.every((item) => item.relevanceScore > 0)).toBe(true);
    expect(allCatalogue.contractors.every((item) => item.existingProposalId === null)).toBe(true);

    const executorCatalogueRes = await requestJson(
      app,
      '/api/v1/matching/contractors?q=OCR&workFormat=remote',
      { token: demoExecutor.token },
    );
    expect(executorCatalogueRes.status).toBe(200);
    const executorCatalogue = ListContractorCatalogueResponseSchema.parse(
      await executorCatalogueRes.json(),
    );
    expect(
      executorCatalogue.contractors.some((item) => item.contractor.id === DEMO_CONTRACTOR_ID),
    ).toBe(true);

    const filteredRes = await requestJson(
      app,
      '/api/v1/matching/contractors?q=%D0%9A%D0%BE%D0%BD%D1%82%D1%83%D1%80&technology=1%D0%A1&industry=%D0%9B%D0%BE%D0%B3%D0%B8%D1%81%D1%82%D0%B8%D0%BA%D0%B0',
      { token: customer.token },
    );
    expect(filteredRes.status).toBe(200);
    const filtered = ListContractorCatalogueResponseSchema.parse(await filteredRes.json());
    expect(filtered.contractors.length).toBeGreaterThanOrEqual(1);
    expect(filtered.contractors.some((item) => item.contractor.id === ERP_CONTRACTOR_ID)).toBe(
      true,
    );

    const emptyRes = await requestJson(
      app,
      '/api/v1/matching/contractors?q=НесуществующийСтек9999',
      { token: customer.token },
    );
    expect(emptyRes.status).toBe(200);
    const empty = ListContractorCatalogueResponseSchema.parse(await emptyRes.json());
    expect(empty.contractors).toHaveLength(0);

    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    await requestJson(app, `/api/v1/matching/projects/${session.id}/proposals`, {
      method: 'POST',
      token: customer.token,
      body: { contractorIds: [ERP_CONTRACTOR_ID] },
    });

    const sessionCatalogueRes = await requestJson(
      app,
      `/api/v1/matching/contractors?sessionId=${session.id}&solutionType=system_integration`,
      { token: customer.token },
    );
    expect(sessionCatalogueRes.status).toBe(200);
    const sessionCatalogue = ListContractorCatalogueResponseSchema.parse(
      await sessionCatalogueRes.json(),
    );
    const erpItem = sessionCatalogue.contractors.find(
      (item) => item.contractor.id === ERP_CONTRACTOR_ID,
    );
    expect(erpItem).toBeDefined();
    expect(erpItem?.existingProposalId).toBeTruthy();
    expect(erpItem?.existingProposalStatus).toBe('sent');
    expect(erpItem?.matchArguments.join(' ')).toContain('1С');
  });

  it('enforces brief_only_until_granted confidentiality and grants/revokes full ТЗ access per contractor', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-confidential@example.ru',
      'ООО Закрытый Контур',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );

    const publishRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace`,
      {
        method: 'POST',
        token: customer.token,
        body: {
          title: 'Закрытый пилот сверки первички',
          hideCompanyName: true,
          hideWebsite: true,
          allowTechnologiesDisclosure: false,
          fullTzAccessMode: 'brief_only_until_granted',
          allowedDealFormat: 'safe_deal_only',
          budgetMode: 'range',
          budgetMinRub: 400_000,
          budgetMaxRub: 750_000,
          budgetConfirmed: true,
          timelineMode: 'duration_days',
          durationDays: 30,
          timelineConfirmed: true,
          technologies: ['1С', 'ЭДО', 'Python'],
        },
      },
    );
    expect(publishRes.status).toBe(201);
    const published = MarketplaceOrderSchema.parse(await publishRes.json());
    expect(published.title).toBe('Закрытый пилот сверки первички');
    expect(published.budgetLabel).toBe('от 400 000 до 750 000 ₽');
    expect(published.desiredTimelineLabel).toBe('30 дн.');
    expect(published.allowedDealFormat).toBe('safe_deal_only');
    expect(published.publicationLifecycle).toBe('published');
    expect(published.hasFullTzAccess).toBe(true);
    expect(published.approvedTzSnapshot.sections.length).toBeGreaterThan(1);
    expect(published.shortBrief?.technologies).toEqual([]);
    expect(published.shortBrief?.keyRequirements.length).toBeGreaterThan(0);

    const demoExecutor = await loginDemoExecutor(app);

    const listRes = await requestJson(
      app,
      '/api/v1/matching/marketplace/orders?allowedDealFormat=safe_deal_only&q=%D0%97%D0%B0%D0%BA%D1%80%D1%8B%D1%82%D1%8B%D0%B9&publishedWithinDays=1',
      { token: demoExecutor.token },
    );
    expect(listRes.status).toBe(200);
    const listed = ListMarketplaceOrdersResponseSchema.parse(await listRes.json());
    const redactedFromList = listed.orders.find((item) => item.id === published.id);
    expect(redactedFromList).toBeDefined();
    expect(redactedFromList?.hasFullTzAccess).toBe(false);
    expect(redactedFromList?.technologies).toEqual([]);
    expect(redactedFromList?.approvedTzSnapshot.sections).toHaveLength(1);
    expect(redactedFromList?.approvedTzSnapshot.sections[0]?.id).toBe('short-brief');
    expect(redactedFromList?.approvedTzSnapshot.sections[0]?.title).toBe('Краткий бриф проекта');

    const detailBeforeRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${published.id}`,
      { token: demoExecutor.token },
    );
    expect(detailBeforeRes.status).toBe(200);
    const detailBefore = MarketplaceOrderSchema.parse(await detailBeforeRes.json());
    expect(detailBefore.hasFullTzAccess).toBe(false);
    expect(detailBefore.approvedTzSnapshot.sections).toHaveLength(1);
    expect(detailBefore.technologies).toEqual([]);

    const grantRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/tz-access`, {
      method: 'POST',
      token: customer.token,
      body: { contractorId: DEMO_CONTRACTOR_ID, granted: true },
    });
    expect(grantRes.status).toBe(200);
    const grantState = CustomerProjectMarketplaceStateSchema.parse(await grantRes.json());
    expect(grantState.order?.disclosure.grantedContractorIds).toContain(DEMO_CONTRACTOR_ID);

    const detailAfterRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${published.id}`,
      { token: demoExecutor.token },
    );
    expect(detailAfterRes.status).toBe(200);
    const detailAfter = MarketplaceOrderSchema.parse(await detailAfterRes.json());
    expect(detailAfter.hasFullTzAccess).toBe(true);
    expect(detailAfter.approvedTzSnapshot.sections.length).toBeGreaterThan(1);
    expect(detailAfter.technologies).toContain('1С');

    const revokeRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/tz-access`, {
      method: 'POST',
      token: customer.token,
      body: { contractorId: DEMO_CONTRACTOR_ID, granted: false },
    });
    expect(revokeRes.status).toBe(200);
    const revokeState = CustomerProjectMarketplaceStateSchema.parse(await revokeRes.json());
    expect(revokeState.order?.disclosure.grantedContractorIds).not.toContain(DEMO_CONTRACTOR_ID);

    const detailRevokedRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${published.id}`,
      { token: demoExecutor.token },
    );
    expect(detailRevokedRes.status).toBe(200);
    const detailRevoked = MarketplaceOrderSchema.parse(await detailRevokedRes.json());
    expect(detailRevoked.hasFullTzAccess).toBe(false);
    expect(detailRevoked.approvedTzSnapshot.sections).toHaveLength(1);
  });

  it('enforces order publication lifecycle (draft -> publish -> pause -> resume -> close)', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-lifecycle@example.ru',
      'ООО Жизненный Цикл',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const demoExecutor = await loginDemoExecutor(app);

    const draftRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/marketplace`, {
      method: 'POST',
      token: customer.token,
      body: {
        hideCompanyName: false,
        hideWebsite: false,
        saveAsDraft: true,
        budgetMode: 'negotiable',
        timelineMode: 'negotiable',
      },
    });
    expect(draftRes.status).toBe(201);
    const draftOrder = MarketplaceOrderSchema.parse(await draftRes.json());
    expect(draftOrder.status).toBe('draft');
    expect(draftOrder.publicationLifecycle).toBe('draft');
    expect(draftOrder.budgetLabel).toBe('Обсуждается');
    expect(draftOrder.desiredTimelineLabel).toBe('Обсуждается');

    const boardWhileDraftRes = await requestJson(app, '/api/v1/matching/marketplace/orders', {
      token: demoExecutor.token,
    });
    const boardWhileDraft = ListMarketplaceOrdersResponseSchema.parse(
      await boardWhileDraftRes.json(),
    );
    expect(boardWhileDraft.orders.some((item) => item.id === draftOrder.id)).toBe(false);

    const bidOnDraftRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${draftOrder.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: { mode: 'estimate', priceOption: 'negotiable', timelineOption: 'negotiable' },
      },
    );
    expect(bidOnDraftRes.status).toBe(409);

    const publishRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace/lifecycle`,
      {
        method: 'POST',
        token: customer.token,
        body: { action: 'publish' },
      },
    );
    expect(publishRes.status).toBe(200);
    expect(MarketplaceOrderSchema.parse(await publishRes.json()).publicationLifecycle).toBe(
      'published',
    );

    const pauseRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace/lifecycle`,
      {
        method: 'POST',
        token: customer.token,
        body: { action: 'pause' },
      },
    );
    expect(pauseRes.status).toBe(200);
    const pausedOrder = MarketplaceOrderSchema.parse(await pauseRes.json());
    expect(pausedOrder.status).toBe('paused');
    expect(pausedOrder.publicationLifecycle).toBe('paused');

    const boardWhilePausedRes = await requestJson(app, '/api/v1/matching/marketplace/orders', {
      token: demoExecutor.token,
    });
    const boardWhilePaused = ListMarketplaceOrdersResponseSchema.parse(
      await boardWhilePausedRes.json(),
    );
    expect(boardWhilePaused.orders.some((item) => item.id === draftOrder.id)).toBe(false);

    const bidOnPausedRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${draftOrder.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: { mode: 'estimate', priceOption: 'negotiable', timelineOption: 'negotiable' },
      },
    );
    expect(bidOnPausedRes.status).toBe(409);
    const pausedBidError = (await bidOnPausedRes.json()) as { error: { code: string } };
    expect(pausedBidError.error.code).toBe('ORDER_NOT_OPEN');

    const resumeRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace/lifecycle`,
      {
        method: 'POST',
        token: customer.token,
        body: { action: 'resume' },
      },
    );
    expect(resumeRes.status).toBe(200);
    const resumedOrder = MarketplaceOrderSchema.parse(await resumeRes.json());
    expect(resumedOrder.status).toBe('open');
    expect(resumedOrder.publicationLifecycle).toBe('published');

    const bidAfterResumeRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${draftOrder.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: { mode: 'estimate', priceOption: 'negotiable', timelineOption: 'negotiable' },
      },
    );
    expect(bidAfterResumeRes.status).toBe(201);

    const closeRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace/lifecycle`,
      {
        method: 'POST',
        token: customer.token,
        body: { action: 'close' },
      },
    );
    expect(closeRes.status).toBe(200);
    expect(MarketplaceOrderSchema.parse(await closeRes.json()).status).toBe('closed');

    const resumeClosedRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/marketplace/lifecycle`,
      {
        method: 'POST',
        token: customer.token,
        body: { action: 'resume' },
      },
    );
    expect(resumeClosedRes.status).toBe(409);
  });

  it('supports priceOption range/negotiable bids and tracks demoResponseQuota excluding personal invitation responses', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-quota@example.ru',
      'ООО Квота Тест',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const orderRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/marketplace`, {
      method: 'POST',
      token: customer.token,
      body: { hideCompanyName: false, hideWebsite: false },
    });
    expect(orderRes.status).toBe(201);
    const order = MarketplaceOrderSchema.parse(await orderRes.json());

    const demoExecutor = await loginDemoExecutor(app);

    const initialBoardRes = await requestJson(app, '/api/v1/matching/marketplace/orders', {
      token: demoExecutor.token,
    });
    const initialBoard = ListMarketplaceOrdersResponseSchema.parse(await initialBoardRes.json());
    expect(initialBoard.demoResponseQuota).toBeDefined();
    expect(initialBoard.demoResponseQuota?.totalSlots).toBe(10);
    expect(initialBoard.demoResponseQuota?.usedSlots).toBe(0);
    expect(initialBoard.demoResponseQuota?.remainingSlots).toBe(10);

    // Responding to a personal invitation must NOT consume the marketplace response quota.
    const respondInvitationRes = await requestJson(
      app,
      `/api/v1/matching/executor/proposals/${DEMO_INCOMING_PROPOSAL_ID}/respond`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: {
          action: 'decline',
          reason: 'Сейчас загружена текущим проектом',
        },
      },
    );
    expect(respondInvitationRes.status).toBe(200);
    const declinedItem = ExecutorProposalInboxItemSchema.parse(await respondInvitationRes.json());
    expect(declinedItem.proposal.status).toBe('declined');
    expect(declinedItem.proposal.terminationReason).toBe('Сейчас загружена текущим проектом');

    const afterInvitationBoardRes = await requestJson(app, '/api/v1/matching/marketplace/orders', {
      token: demoExecutor.token,
    });
    const afterInvitationBoard = ListMarketplaceOrdersResponseSchema.parse(
      await afterInvitationBoardRes.json(),
    );
    expect(afterInvitationBoard.demoResponseQuota?.usedSlots).toBe(0);
    expect(afterInvitationBoard.demoResponseQuota?.remainingSlots).toBe(10);

    // Invalid range (min > max) returns 400.
    const invalidRangeRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${order.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: {
          mode: 'estimate',
          priceOption: 'range',
          proposedCostMinRub: 800_000,
          proposedCostMaxRub: 500_000,
        },
      },
    );
    expect(invalidRangeRes.status).toBe(400);

    // Valid range bid with negotiable timeline.
    const rangeBidRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${order.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: {
          mode: 'estimate',
          priceOption: 'range',
          proposedCostMinRub: 480_000,
          proposedCostMaxRub: 680_000,
          timelineOption: 'negotiable',
          coverLetter: 'Предварительная вилка зависит от формата архивных сканов.',
        },
      },
    );
    expect(rangeBidRes.status).toBe(201);
    const rangeBid = OrderBidSchema.parse(await rangeBidRes.json());
    expect(rangeBid.priceOption).toBe('range');
    expect(rangeBid.proposedCostRub).toBe(480_000);
    expect(rangeBid.proposedCostMinRub).toBe(480_000);
    expect(rangeBid.proposedCostMaxRub).toBe(680_000);
    expect(rangeBid.costType).toBe('preliminary');
    expect(rangeBid.timelineOption).toBe('negotiable');
    expect(rangeBid.proposedTimelineLabel).toBe('Требуется обсуждение');

    const afterBidBoardRes = await requestJson(app, '/api/v1/matching/marketplace/orders', {
      token: demoExecutor.token,
    });
    const afterBidBoard = ListMarketplaceOrdersResponseSchema.parse(await afterBidBoardRes.json());
    expect(afterBidBoard.demoResponseQuota?.usedSlots).toBe(1);
    expect(afterBidBoard.demoResponseQuota?.remainingSlots).toBe(9);

    // Exhaust the remaining 9 slots across 9 orders and verify the 11th bid gets 409 RESPONSE_QUOTA_EXCEEDED.
    for (let index = 0; index < 9; index += 1) {
      const extraSession = await completeDiagnosticSession(
        app,
        customer.token,
        `Логистическая компания вручную сверяет сканы накладных #${index}`,
      );
      const extraOrderRes = await requestJson(
        app,
        `/api/v1/matching/projects/${extraSession.id}/marketplace`,
        {
          method: 'POST',
          token: customer.token,
          body: { hideCompanyName: false, hideWebsite: false },
        },
      );
      const extraOrder = MarketplaceOrderSchema.parse(await extraOrderRes.json());
      const extraBidRes = await requestJson(
        app,
        `/api/v1/matching/marketplace/orders/${extraOrder.id}/bids`,
        {
          method: 'POST',
          token: demoExecutor.token,
          body: {
            mode: 'estimate',
            priceOption: 'negotiable',
            timelineOption: 'negotiable',
          },
        },
      );
      expect(extraBidRes.status).toBe(201);
    }

    const overflowSession = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных сверх квоты',
    );
    const overflowOrderRes = await requestJson(
      app,
      `/api/v1/matching/projects/${overflowSession.id}/marketplace`,
      {
        method: 'POST',
        token: customer.token,
        body: { hideCompanyName: false, hideWebsite: false },
      },
    );
    const overflowOrder = MarketplaceOrderSchema.parse(await overflowOrderRes.json());
    const overflowBidRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${overflowOrder.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: {
          mode: 'estimate',
          priceOption: 'negotiable',
          timelineOption: 'negotiable',
        },
      },
    );
    expect(overflowBidRes.status).toBe(409);
    const overflowError = (await overflowBidRes.json()) as { error: { code: string } };
    expect(overflowError.error.code).toBe('RESPONSE_QUOTA_EXCEEDED');
  });

  it('merges bid and personal invitation into a single chat thread per (sessionId, contractorId), supports attachments and proposal withdrawal', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-unified-chat@example.ru',
      'ООО Единый Чат',
    );
    const demoExecutor = await loginDemoExecutor(app);

    // Direction 1: Bid FIRST -> Personal invitation SECOND
    const sessionA = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const orderARes = await requestJson(
      app,
      `/api/v1/matching/projects/${sessionA.id}/marketplace`,
      {
        method: 'POST',
        token: customer.token,
        body: { hideCompanyName: false, hideWebsite: false },
      },
    );
    const orderA = MarketplaceOrderSchema.parse(await orderARes.json());

    const bidARes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${orderA.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: {
          mode: 'estimate',
          priceOption: 'exact',
          proposedCostRub: 550_000,
          costType: 'fixed',
          timelineOption: 'days',
          proposedTimelineDays: 25,
          coverLetter: 'Откликнулась на бирже, готова обсудить детали.',
        },
      },
    );
    expect(bidARes.status).toBe(201);
    const bidA = OrderBidSchema.parse(await bidARes.json());

    const inviteARes = await requestJson(
      app,
      `/api/v1/matching/projects/${sessionA.id}/proposals`,
      {
        method: 'POST',
        token: customer.token,
        body: {
          contractorIds: [DEMO_CONTRACTOR_ID],
          coverLetter: 'Отправляем также персональное приглашение в рамках безопасной сделки.',
          allowedDealFormat: 'safe_deal_only',
          grantFullTzAccess: true,
        },
      },
    );
    expect(inviteARes.status).toBe(201);
    const sentA = SendCollaborationProposalsResponseSchema.parse(await inviteARes.json());
    const proposalA = sentA.createdProposals[0];
    expect(proposalA).toBeDefined();
    expect(proposalA?.allowedDealFormat).toBe('safe_deal_only');
    expect(proposalA?.grantFullTzAccess).toBe(true);

    const executorInboxRes = await requestJson(app, '/api/v1/matching/executor/proposals', {
      token: demoExecutor.token,
    });
    const executorInbox = ListExecutorProposalsResponseSchema.parse(await executorInboxRes.json());
    const inboxItemA = executorInbox.proposals.find((item) => item.proposal.id === proposalA?.id);
    expect(inboxItemA?.threadId).toBe(bidA.threadId);

    const threadsRes = await requestJson(app, '/api/v1/matching/threads', {
      token: customer.token,
    });
    const threads = ListOrderChatThreadsResponseSchema.parse(await threadsRes.json());
    const pairThreadsA = threads.threads.filter(
      (thread) => thread.sessionId === sessionA.id && thread.contractorId === DEMO_CONTRACTOR_ID,
    );
    expect(pairThreadsA).toHaveLength(1);
    expect(pairThreadsA[0]?.id).toBe(bidA.threadId);
    expect(pairThreadsA[0]?.bidId).toBe(bidA.id);
    expect(pairThreadsA[0]?.proposalId).toBe(proposalA?.id);
    expect(pairThreadsA[0]?.messages.some((msg) => msg.isSystem === true)).toBe(true);

    // Attachments on thread messages
    const msgWithAttachmentsRes = await requestJson(
      app,
      `/api/v1/matching/threads/${bidA.threadId}/messages`,
      {
        method: 'POST',
        token: customer.token,
        body: {
          body: 'Прикладываю схему интеграции и пример ТТН.',
          attachmentNames: ['integration-scheme.pdf', 'ttn-sample.png'],
        },
      },
    );
    expect(msgWithAttachmentsRes.status).toBe(201);
    const updatedThread = OrderChatThreadSchema.parse(await msgWithAttachmentsRes.json());
    const lastMessage = updatedThread.messages[updatedThread.messages.length - 1];
    expect(lastMessage?.attachmentNames).toEqual(['integration-scheme.pdf', 'ttn-sample.png']);

    // Customer withdraws personal invitation
    const withdrawRes = await requestJson(
      app,
      `/api/v1/matching/projects/${sessionA.id}/proposals/${proposalA?.id}/withdraw`,
      {
        method: 'POST',
        token: customer.token,
        body: { reason: 'Пересматриваем формат пилота' },
      },
    );
    expect(withdrawRes.status).toBe(200);
    const withdrawn = CollaborationProposalSchema.parse(await withdrawRes.json());
    expect(withdrawn.status).toBe('withdrawn');
    expect(withdrawn.terminationReason).toBe('Пересматриваем формат пилота');

    const threadsAfterWithdrawRes = await requestJson(app, '/api/v1/matching/threads', {
      token: customer.token,
    });
    const threadsAfterWithdraw = ListOrderChatThreadsResponseSchema.parse(
      await threadsAfterWithdrawRes.json(),
    );
    const threadA = threadsAfterWithdraw.threads.find((item) => item.id === bidA.threadId);
    expect(
      threadA?.messages.some(
        (msg) => msg.isSystem === true && msg.body.includes('Пересматриваем формат пилота'),
      ),
    ).toBe(true);

    const respondWithdrawnRes = await requestJson(
      app,
      `/api/v1/matching/executor/proposals/${proposalA?.id}/respond`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: { action: 'discuss', message: 'Попробую ответить после отзыва' },
      },
    );
    expect(respondWithdrawnRes.status).toBe(409);

    // Direction 2: Personal invitation FIRST -> Marketplace bid SECOND
    const sessionB = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН для второго пилота',
    );
    const inviteBRes = await requestJson(
      app,
      `/api/v1/matching/projects/${sessionB.id}/proposals`,
      {
        method: 'POST',
        token: customer.token,
        body: { contractorIds: [DEMO_CONTRACTOR_ID], coverLetter: 'Приглашаем в проект Б.' },
      },
    );
    expect(inviteBRes.status).toBe(201);
    const sentB = SendCollaborationProposalsResponseSchema.parse(await inviteBRes.json());
    const proposalB = sentB.createdProposals[0];

    const orderBRes = await requestJson(
      app,
      `/api/v1/matching/projects/${sessionB.id}/marketplace`,
      {
        method: 'POST',
        token: customer.token,
        body: { hideCompanyName: false, hideWebsite: false },
      },
    );
    const orderB = MarketplaceOrderSchema.parse(await orderBRes.json());

    const bidBRes = await requestJson(
      app,
      `/api/v1/matching/marketplace/orders/${orderB.id}/bids`,
      {
        method: 'POST',
        token: demoExecutor.token,
        body: {
          mode: 'estimate',
          priceOption: 'negotiable',
          timelineOption: 'negotiable',
          coverLetter: 'Также направила отклик на бирже.',
        },
      },
    );
    expect(bidBRes.status).toBe(201);
    const bidB = OrderBidSchema.parse(await bidBRes.json());

    const threadsBRes = await requestJson(app, '/api/v1/matching/threads', {
      token: demoExecutor.token,
    });
    const threadsB = ListOrderChatThreadsResponseSchema.parse(await threadsBRes.json());
    const pairThreadsB = threadsB.threads.filter(
      (thread) => thread.sessionId === sessionB.id && thread.contractorId === DEMO_CONTRACTOR_ID,
    );
    expect(pairThreadsB).toHaveLength(1);
    expect(pairThreadsB[0]?.id).toBe(bidB.threadId);
    expect(pairThreadsB[0]?.proposalId).toBe(proposalB?.id);
    expect(pairThreadsB[0]?.bidId).toBe(bidB.id);
    expect(
      pairThreadsB[0]?.messages.some(
        (msg) => msg.isSystem === true && msg.body.includes('переписка объединена'),
      ),
    ).toBe(true);
  });

  // -------------------------------------------------------------------------
  // FLOW 06 v2.0 Acceptance Matrix Tests (Section 32)
  // -------------------------------------------------------------------------

  function buildTestProjectContext(overrides?: {
    definedBudgetRub?: number | null;
    knownConstraints?: string[];
    desiredTimeline?: 'asap_pilot_2_4_weeks' | '1_2_months' | 'not_defined';
    isAiNeeded?: boolean;
    recommendedApproach?: 'ai_solution' | 'system_integration';
    confirmedProblem?: string;
    affectedProcesses?: string[];
    systems?: Array<{ name: string; category: string }>;
  }) {
    const sessionId = '00000000-0000-4000-8000-000000000901';
    const isAiNeeded = overrides?.isAiNeeded ?? true;
    const recommendedApproach = overrides?.recommendedApproach ?? 'ai_solution';
    const definedBudgetRub =
      overrides?.definedBudgetRub !== undefined ? overrides.definedBudgetRub : 600_000;
    const desiredTimeline = overrides?.desiredTimeline ?? '1_2_months';
    const knownConstraints = overrides?.knownConstraints ?? [];
    const confirmedProblem =
      overrides?.confirmedProblem ??
      'Логистическая компания вручную распознаёт сканы ТТН и счетов и переносит реквизиты в 1С и ЭДО';
    const affectedProcesses = overrides?.affectedProcesses ?? [
      'Документооборот и первичная бухгалтерия',
      'Склад, операции и логистика',
    ];
    const approvedTz = {
      version: 1,
      generatedAt: '2026-12-01T10:00:00.000Z',
      approvedAt: '2026-12-01T10:05:00.000Z',
      title: 'OCR-распознавание ТТН и интеграция с 1С и ЭДО',
      executiveSummary: confirmedProblem,
      sections: [
        { id: 'problem', title: 'Подтверждённая проблема', content: confirmedProblem },
        {
          id: 'constraints',
          title: 'Ограничения',
          content:
            knownConstraints.length > 0 ? knownConstraints.join('; ') : 'Без жёстких ограничений',
        },
      ],
      recommendedApproach,
      isAiNeeded,
      estimatedBudgetRange: {
        minRub: 300_000,
        maxRub: 800_000,
        formattedLabel: '300 000 – 800 000 ₽',
        breakdownHint: 'Оценка пилота',
      },
      desiredTimeline,
      definedBudgetRub,
    };
    const result = {
      completedAt: '2026-12-01T10:05:00.000Z',
      taskCard: {
        originalUserQuery: confirmedProblem,
        confirmedProblem,
        affectedProcesses,
        symptoms: ['Ручной ввод сканов ТТН'],
        businessConsequences: ['Задержка закрытия рейсов'],
        desiredOutcome: 'Сократить ручной ввод ТТН и счетов в 1С на 75%',
        identifiedFacts: [],
        rootCauses: [],
        knownConstraints,
        missingInformation: [],
      },
      aiAssessment: {
        recommendedApproach,
        secondaryApproaches: ['combined_solution' as const],
        isAiNeeded,
        aiSuitabilityVerdict: isAiNeeded ? ('recommended' as const) : ('not_needed' as const),
        rationale: 'Требуется извлечение реквизитов из сканов PDF и интеграция с 1С.',
        simplerAlternative: null,
        estimatedComplexity: 'medium' as const,
        suggestedNextStep: 'Запустить пилот на размеченной выборке',
      },
      customerNote: null,
      technicalSpec: approvedTz,
    };
    const session = {
      id: sessionId,
      businessProfileId: '00000000-0000-4000-8000-000000000902',
      businessRequestId: '00000000-0000-4000-8000-000000000903',
      requestType: 'knows_problem' as const,
      rawQuery: confirmedProblem,
      status: 'completed' as const,
      classification: {
        industry: 'Логистика и грузоперевозки',
        businessFunctionL0: 'finance_and_documents' as const,
        processFamilyL1: 'Документооборот',
        specificProcessL2: 'Обработка ТТН и счетов',
        workType: 'document_processing_and_verification' as const,
        businessObject: 'ТТН и счета',
        symptomSummary: ['Ручной ввод сканов'],
        assumedGoal: 'Автоматизация распознавания',
        confidence: 0.9,
      },
      facts: [],
      answers: [],
      currentQuestion: null,
      problemProposal: null,
      result,
      createdAt: '2026-12-01T09:50:00.000Z',
      updatedAt: '2026-12-01T10:05:00.000Z',
    } as unknown as DiagnosticSession;

    return {
      session,
      result,
      approvedTz,
      industry: 'Логистика и грузоперевозки',
      systems: overrides?.systems ?? [
        { name: '1С', category: 'erp' },
        { name: 'ЭДО', category: 'edo' },
        { name: 'OCR', category: 'ai' },
      ],
      existingOrder: null,
      existingProposals: [],
      initiatedBy: 'test-customer-1',
      rotationKey: 'stable-seed-2026',
    };
  }

  function makeSyntheticContractor(
    id: string,
    overrides: Partial<ContractorSummary>,
    fullProfileOverrides?: Partial<ContractorFullProfile>,
  ) {
    const base = structuredClone(DEFAULT_CONTRACTORS[0]);
    if (!base) {
      throw new Error('Missing seed contractor');
    }
    const summary: ContractorSummary = {
      ...base,
      id,
      name: overrides.name ?? `Подрядчик ${id}`,
      reputationSnapshot: undefined,
      confirmedCompetencies: undefined,
      declaredCompetencies: undefined,
      ...overrides,
    };
    const fullProfile: ContractorFullProfile | null = fullProfileOverrides
      ? ({
          id,
          ownerUserId: null,
          displayName: summary.name,
          headline: summary.headline,
          organizationFormat: summary.organizationFormat ?? 'company',
          shortDescription: summary.description,
          services: summary.services,
          solutionTypes: summary.solutionTypes ?? [],
          technologies: summary.systemsStack,
          industries: summary.industries,
          businessProcesses: summary.businessProcesses ?? [],
          supportedApproaches: summary.supportedApproaches,
          teamSize: 10,
          city: summary.city,
          workFormat: summary.workFormat ?? 'remote',
          website: null,
          githubUrl: null,
          minBudgetRub: summary.minBudgetRub ?? 200_000,
          typicalTimelineLabel: summary.typicalTimelineLabel,
          typicalBudgetRangeLabel: summary.typicalBudgetRangeLabel,
          avatarUrl: null,
          mentorReady: false,
          verificationStatus: 'approved',
          additionalInfoForManager: null,
          verificationDecisionHistory: [],
          legalProfile: {
            legalStatus: 'legal_entity',
            inn: '7707083893',
            legalName: summary.name,
            ogrnOrOgrnip: null,
            entityStatus: 'Действующее',
            registrationDate: null,
            regionName: 'Москва',
            representativeFullName: null,
            representativePosition: null,
            authorityConfirmed: true,
            selfEmployedStatusConfirmed: false,
            autoFilledByInn: false,
            financialSummary: null,
            payoutRequisites: null,
            updatedAt: '2026-12-01T10:00:00.000Z',
          },
          financialDiscrepancyAlert: {
            hasDiscrepancy: false,
            claimedPortfolioCostRub: 0,
            reportedRevenueRub: null,
            ratio: null,
            explanationHint: '',
          },
          cases: [],
          achievements: [],
          customDictionaryProposals: [],
          professionalReputation: summary.professionalReputation ?? {
            verifiedCommercialCasesCount: 1,
            verifiedNdaCasesCount: 0,
            nonCommercialCasesCount: 0,
            verifiedAchievementsCount: 0,
            score: 50,
            summaryLabel: '1 кейс',
          },
          transactionalReputation: summary.transactionalReputation ?? {
            level: 'no_safe_deals',
            totalSafeDealsCount: 0,
            completedSafeDealsCount: 0,
            completionRatePercent: null,
            onTimeProjectsCount: 0,
            onTimeRatePercent: null,
            contractorFaultDelaysCount: 0,
            justifiedClaimsCount: 0,
            verifiedMetricsProjectsCount: 0,
            achievedKpiProjectsCount: 0,
            rankingModifier: 0,
          },
          availability: summary.availability ?? {
            status: 'accepting_orders',
            availableFromDate: null,
            updatedAt: '2026-12-01T10:00:00.000Z',
          },
          obligations: [],
          violations: [],
          implementationResults: [],
          settings: {
            emailNotifications: true,
            inviteNotifications: true,
            deadlineReminders: true,
            hideExactTeamSizePublicly: false,
          },
          createdAt: '2026-11-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
          ...fullProfileOverrides,
        } as ContractorFullProfile)
      : null;

    return buildEngineContractorRecord(summary, fullProfile);
  }

  it('FLOW 06 #1 & #2: strong newcomer with 0 safe deals & 1 exact verified case takes #1 over veteran with many irrelevant deals/cases', async () => {
    const project = buildTestProjectContext();

    const newcomer = makeSyntheticContractor('newcomer-exact', {
      name: 'Новый Инженер (0 сделок)',
      organizationType: 'specialist',
      organizationFormat: 'individual',
      services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      solutionTypes: ['Приложение с использованием ИИ', 'Система автоматизации документооборота'],
      industries: ['Логистика и грузоперевозки'],
      businessProcesses: ['Документооборот и первичная бухгалтерия', 'Склад, операции и логистика'],
      supportedApproaches: ['ai_solution', 'combined_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО', 'Python'],
      minBudgetRub: 200_000,
      availability: {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      cases: [
        {
          id: 'case-newcomer-1',
          title: 'OCR-распознавание сканов ТТН и сверка с 1С и ЭДО',
          clientIndustry: 'Логистика и грузоперевозки',
          problemSolved: 'Ручной ввод сканов ТТН и счетов в 1С замедлял закрытие рейсов.',
          solutionDelivered: 'Разработал OCR-модуль и коннектор сверки с 1С и ЭДО.',
          verifiedResultKpi: 'Ручной ввод сокращён на 84%',
          approach: 'ai_solution',
          usedAi: true,
          systemsInvolved: ['OCR', '1С', 'ЭДО', 'Python'],
          timelineLabel: '4 недели',
          budgetLabel: '400 000 ₽',
          projectKind: 'commercial',
          origin: 'external',
          contractorRole: 'Ведущий разработчик OCR',
          personalContribution:
            'Лично реализовал OCR-конвейер распознавания ТТН и двустороннюю интеграцию с 1С и ЭДО.',
          businessProcesses: [
            'Документооборот и первичная бухгалтерия',
            'Склад, операции и логистика',
          ],
          servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
          completionStatus: 'completed',
          verificationLevel: 'verified',
        },
      ],
    });

    const irrelevantCases = Array.from({ length: 12 }, (_, idx) => ({
      id: `irrelevant-case-${idx + 1}`,
      title: `Корпоративный сайт и лендинг для ресторана #${idx + 1}`,
      clientIndustry: 'HoReCa и рестораны',
      problemSolved: 'Нужен современный промо-сайт и онлайн-меню для гостей.',
      solutionDelivered: 'Сверстали сайт на Tilda и настроили бронирование столиков.',
      verifiedResultKpi: 'Конверсия бронирований выросла',
      approach: 'custom_development' as const,
      usedAi: false,
      systemsInvolved: ['React', 'WordPress'],
      timelineLabel: '3 недели',
      budgetLabel: '250 000 ₽',
      projectKind: 'commercial' as const,
      origin: 'platform_safe_deal' as const,
      contractorRole: 'Веб-студия',
      personalContribution: 'Дизайн и вёрстка промо-сайта.',
      businessProcesses: ['Продажи и воронка лидов'],
      servicesProvided: ['Разработка программного обеспечения'],
      completionStatus: 'completed' as const,
      verificationLevel: 'verified' as const,
    }));

    const veteranIrrelevant = makeSyntheticContractor(
      'veteran-irrelevant',
      {
        name: 'Крупная Веб-Студия (12 нерелевантных кейсов)',
        services: ['Разработка программного обеспечения'],
        solutionTypes: ['Веб-приложение'],
        industries: ['HoReCa и рестораны'],
        businessProcesses: ['Продажи и воронка лидов'],
        supportedApproaches: ['custom_development'],
        systemsStack: ['React', 'WordPress'],
        minBudgetRub: 150_000,
        availability: {
          status: 'accepting_orders',
          availableFromDate: null,
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
        cases: irrelevantCases,
      },
      {
        obligations: Array.from({ length: 10 }, (_, idx) => ({
          obligationUnitId: `ob-vet-${idx + 1}`,
          dealIds: [`deal-vet-${idx + 1}`],
          isCompletedSafeDeal: true,
          acceptanceApplicable: true,
          workAccepted: true,
          deadlineAssessmentApplicable: true,
          onTimeByContractor: true,
          delayFaultParty: null,
          hasOpenDispute: false,
          metricsEvaluationApplicable: true,
          metricsEvaluationDue: true,
          hasVerifiedMetrics: true,
          updatedAt: '2026-11-25T10:00:00.000Z',
        })),
      },
    );

    const output = await runIntelligentMatchingEngine({
      ...project,
      contractors: [veteranIrrelevant, newcomer],
    });

    expect(output.run.outcome).toBe('MATCHES_FOUND');
    expect(output.topRecommendations).toHaveLength(1);
    expect(output.topRecommendations[0]?.contractor.id).toBe('newcomer-exact');
    expect(output.topRecommendations[0]?.category).toBe('HIGH_RELEVANCE');
    expect(output.topRecommendations[0]?.rankPosition).toBe(1);
    expect(output.topRecommendations[0]?.matchArguments.join(' ')).not.toMatch(/из 5|%/);

    const vetCandidate = output.candidates.find((c) => c.contractorId === 'veteran-irrelevant');
    expect(vetCandidate?.category).toBe('NO_RELEVANT_EVIDENCE');
    expect(vetCandidate?.rankPosition).toBeNull();
  });

  it('FLOW 06 #3: module developer with matching personal contribution beats General Contractor with coordination-only contribution', async () => {
    const project = buildTestProjectContext();

    const moduleDev = makeSyntheticContractor('module-dev', {
      name: 'Разработчик OCR-модуля',
      services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      industries: ['Логистика и грузоперевозки'],
      businessProcesses: ['Документооборот и первичная бухгалтерия'],
      supportedApproaches: ['ai_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО', 'Python'],
      minBudgetRub: 200_000,
      availability: {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      cases: [
        {
          id: 'case-mod-dev',
          title: 'OCR-модуль распознавания ТТН и сверки с 1С',
          clientIndustry: 'Логистика и грузоперевозки',
          problemSolved: 'Ручная обработка сканов ТТН и счетов в 1С.',
          solutionDelivered: 'OCR-пайплайн и интеграция с 1С и ЭДО.',
          verifiedResultKpi: 'Точность 97,8%',
          approach: 'ai_solution',
          usedAi: true,
          systemsInvolved: ['OCR', '1С', 'ЭДО', 'Python'],
          timelineLabel: '4 недели',
          budgetLabel: '350 000 ₽',
          projectKind: 'commercial',
          origin: 'external',
          contractorRole: 'Разработчик отдельного модуля',
          personalContribution:
            'Лично реализовал OCR-модуль извлечения полей ТТН и коннектор автоматической сверки с 1С и ЭДО.',
          businessProcesses: ['Документооборот и первичная бухгалтерия'],
          completionStatus: 'completed',
          verificationLevel: 'verified',
        },
      ],
    });

    const generalContractor = makeSyntheticContractor('general-contractor', {
      name: 'Генподрядчик «Общая Координация»',
      services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      industries: ['Логистика и грузоперевозки'],
      businessProcesses: ['Документооборот и первичная бухгалтерия'],
      supportedApproaches: ['ai_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО', 'Python'],
      minBudgetRub: 200_000,
      availability: {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      cases: [
        {
          id: 'case-gen-contractor',
          title: 'OCR-модуль распознавания ТТН и сверки с 1С (генподряд)',
          clientIndustry: 'Логистика и грузоперевозки',
          problemSolved: 'Ручная обработка сканов ТТН и счетов в 1С.',
          solutionDelivered: 'OCR-пайплайн и интеграция с 1С и ЭДО.',
          verifiedResultKpi: 'Точность 97,8%',
          approach: 'ai_solution',
          usedAi: true,
          systemsInvolved: ['OCR', '1С', 'ЭДО', 'Python'],
          timelineLabel: '4 недели',
          budgetLabel: '1 200 000 ₽',
          projectKind: 'commercial',
          origin: 'external',
          contractorRole: 'Генподрядчик',
          personalContribution:
            'Только общая координация субподрядчиков и управление договором без непосредственной разработки.',
          businessProcesses: ['Документооборот и первичная бухгалтерия'],
          completionStatus: 'completed',
          verificationLevel: 'verified',
        },
      ],
    });

    const output = await runIntelligentMatchingEngine({
      ...project,
      contractors: [generalContractor, moduleDev],
    });

    expect(output.topRecommendations[0]?.contractor.id).toBe('module-dev');
    expect(output.topRecommendations[0]?.category).toBe('HIGH_RELEVANCE');
    const gcCandidate = output.candidates.find((c) => c.contractorId === 'general-contractor');
    expect(gcCandidate?.category).not.toBe('HIGH_RELEVANCE');
    expect(gcCandidate?.explanations.some((e) => e.type === 'applicability_limitation')).toBe(true);
  });

  it('FLOW 06 #4: mandatory MISMATCH excludes candidate (INELIGIBLE), mandatory UNKNOWN places in NEEDS_CLARIFICATION, and NO_MATCHES never pads', async () => {
    const project = buildTestProjectContext({
      definedBudgetRub: 400_000,
      knownConstraints: ['Обязательный старт немедленно в течение 2 недель'],
    });

    const baseCase = {
      id: 'case-shared-ocr',
      title: 'OCR-разбор ТТН и счетов в 1С',
      clientIndustry: 'Логистика и грузоперевозки',
      problemSolved: 'Ручной ввод сканов ТТН в 1С.',
      solutionDelivered: 'OCR-конвейер с интеграцией 1С и ЭДО.',
      verifiedResultKpi: 'Ручной ввод сокращён на 80%',
      approach: 'ai_solution' as const,
      usedAi: true,
      systemsInvolved: ['OCR', '1С', 'ЭДО'],
      timelineLabel: '4 недели',
      budgetLabel: '350 000 ₽',
      projectKind: 'commercial' as const,
      origin: 'external' as const,
      contractorRole: 'ML-инженер',
      personalContribution: 'Разработка OCR-конвейера и интеграции с 1С и ЭДО.',
      businessProcesses: ['Документооборот и первичная бухгалтерия'],
      completionStatus: 'completed' as const,
      verificationLevel: 'verified' as const,
    };

    const tooExpensive = makeSyntheticContractor('too-expensive', {
      minBudgetRub: 950_000,
      availability: {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      supportedApproaches: ['ai_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО'],
      cases: [baseCase],
    });
    const busyContractor = makeSyntheticContractor('busy-contractor', {
      minBudgetRub: 200_000,
      availability: {
        status: 'temporarily_busy',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      supportedApproaches: ['ai_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО'],
      cases: [baseCase],
    });
    const unknownBudget = makeSyntheticContractor('unknown-budget', {
      minBudgetRub: null,
      availability: {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      supportedApproaches: ['ai_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО'],
      cases: [baseCase],
    });

    const output = await runIntelligentMatchingEngine({
      ...project,
      contractors: [tooExpensive, busyContractor, unknownBudget],
    });

    expect(output.run.outcome).toBe('CONDITIONAL_ONLY');
    expect(output.topRecommendations).toHaveLength(0);
    expect(output.conditionalCandidates).toHaveLength(1);
    expect(output.conditionalCandidates[0]?.contractor.id).toBe('unknown-budget');
    expect(output.conditionalCandidates[0]?.category).toBe('NEEDS_CLARIFICATION');
    expect(output.conditionalCandidates[0]?.budgetNeedsClarification).toBe(true);
    expect(output.conditionalCandidates[0]?.missingInformation?.join(' ')).toContain(
      'Минимальный бюджет',
    );

    expect(output.candidates.find((c) => c.contractorId === 'too-expensive')?.category).toBe(
      'INELIGIBLE',
    );
    expect(output.candidates.find((c) => c.contractorId === 'busy-contractor')?.category).toBe(
      'INELIGIBLE',
    );

    // Pure NO_MATCHES case: only ineligible contractors -> never pad!
    const noMatchOutput = await runIntelligentMatchingEngine({
      ...project,
      contractors: [tooExpensive, busyContractor],
    });
    expect(noMatchOutput.run.outcome).toBe('NO_MATCHES');
    expect(noMatchOutput.topRecommendations).toHaveLength(0);
    expect(noMatchOutput.conditionalCandidates).toHaveLength(0);
    expect(noMatchOutput.run.rejectionSummary?.ineligibleReasons.length).toBeGreaterThanOrEqual(1);
    expect(noMatchOutput.run.rejectionSummary?.suggestedActions.length).toBeGreaterThanOrEqual(1);

    // Contradictory ТЗ: budget 15 000 RUB for AI OCR project -> never issues false HIGH_RELEVANCE
    const contradictoryProject = buildTestProjectContext({ definedBudgetRub: 15_000 });
    const cheapMatch = makeSyntheticContractor('cheap-match', {
      minBudgetRub: 10_000,
      availability: {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      supportedApproaches: ['ai_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО'],
      cases: [baseCase],
    });
    const contraOutput = await runIntelligentMatchingEngine({
      ...contradictoryProject,
      contractors: [cheapMatch],
    });
    expect(contraOutput.run.rejectionSummary?.hasContradictoryRequirements).toBe(true);
    expect(contraOutput.topRecommendations).toHaveLength(0);
    expect(contraOutput.conditionalCandidates[0]?.category).toBe('NEEDS_CLARIFICATION');
  });

  it('FLOW 06 #5: verified FLOW 05 metric gives ZERO automatic rank boost over equally matching verified external case', async () => {
    const sharedCase = {
      id: 'case-equal-ocr',
      title: 'OCR-распознавание сканов ТТН и сверка с 1С и ЭДО',
      clientIndustry: 'Логистика и грузоперевозки',
      problemSolved: 'Ручной ввод сканов ТТН и счетов в 1С замедлял закрытие рейсов.',
      solutionDelivered: 'OCR-модуль и интеграция с 1С и ЭДО.',
      verifiedResultKpi: 'Ручной ввод сокращён на 82%',
      approach: 'ai_solution' as const,
      usedAi: true,
      systemsInvolved: ['OCR', '1С', 'ЭДО', 'Python'],
      timelineLabel: '4 недели',
      budgetLabel: '400 000 ₽',
      projectKind: 'commercial' as const,
      contractorRole: 'Ведущий разработчик OCR',
      personalContribution:
        'Лично реализовал OCR-конвейер распознавания ТТН и интеграцию с 1С и ЭДО.',
      businessProcesses: ['Документооборот и первичная бухгалтерия'],
      servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      completionStatus: 'completed' as const,
      verificationLevel: 'verified' as const,
    };

    const withMetric = makeSyntheticContractor('cand-with-metric', {
      services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      industries: ['Логистика и грузоперевозки'],
      businessProcesses: ['Документооборот и первичная бухгалтерия'],
      supportedApproaches: ['ai_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО', 'Python'],
      minBudgetRub: 200_000,
      availability: {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      cases: [
        {
          ...sharedCase,
          id: 'case-equal-metric',
          origin: 'platform_safe_deal',
          hasVerifiedSafeDealMetrics: true,
          verifiedImplementationResults: [
            {
              id: 'metric-flow05-1',
              safeDealId: 'deal-1',
              caseId: 'case-equal-metric',
              metricName: 'Сокращение ручного ввода ТТН',
              unit: '%',
              beforeValueLabel: '100%',
              afterValueLabel: '18%',
              actualChangeLabel: '-82%',
              agreedTargetLabel: '-70%',
              targetAchieved: true,
              effectState: 'positive',
              measurementPeriodLabel: '30 дней',
              verificationStatusLabel: 'Проверено куратором',
              contextNote: null,
              isPubliclyDisclosed: true,
            },
          ],
        },
      ],
    });

    const externalNoMetric = makeSyntheticContractor('cand-external-no-metric', {
      services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      industries: ['Логистика и грузоперевозки'],
      businessProcesses: ['Документооборот и первичная бухгалтерия'],
      supportedApproaches: ['ai_solution'],
      systemsStack: ['OCR', '1С', 'ЭДО', 'Python'],
      minBudgetRub: 200_000,
      availability: {
        status: 'accepting_orders',
        availableFromDate: null,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      cases: [{ ...sharedCase, id: 'case-equal-ext', origin: 'external' }],
    });

    // Find a rotationKey where externalNoMetric hashes BEFORE withMetric
    let seedFavoringExternal = '';
    for (let i = 0; i < 200; i += 1) {
      const candidateSeed = `seed-${i}`;
      const hExt = computeNeutralCatalogueRotationHash('cand-external-no-metric', candidateSeed);
      const hMet = computeNeutralCatalogueRotationHash('cand-with-metric', candidateSeed);
      if (hExt < hMet) {
        seedFavoringExternal = candidateSeed;
        break;
      }
    }
    expect(seedFavoringExternal).not.toBe('');

    const project = buildTestProjectContext();
    const output = await runIntelligentMatchingEngine({
      ...project,
      rotationKey: seedFavoringExternal,
      contractors: [withMetric, externalNoMetric],
    });

    expect(output.topRecommendations).toHaveLength(2);
    // Because verified metric gives ZERO automatic boost, neutral rotationKey decides the tie!
    expect(output.topRecommendations[0]?.contractor.id).toBe('cand-external-no-metric');
    expect(output.topRecommendations[1]?.contractor.id).toBe('cand-with-metric');
    // Still shows verified metric in explanation for customer transparency
    expect(
      output.topRecommendations[1]?.explanations?.some(
        (e) => e.type === 'relevant_verified_result',
      ),
    ).toBe(true);
  });

  it('FLOW 06 #6: non-blocking violation separates into riskSeparatedCandidates, open dispute does not penalize, blocking restriction excludes', async () => {
    const project = buildTestProjectContext();
    const verifiedCase = {
      id: 'case-risk-test',
      title: 'OCR-распознавание сканов ТТН и сверка с 1С и ЭДО',
      clientIndustry: 'Логистика и грузоперевозки',
      problemSolved: 'Ручной ввод сканов ТТН и счетов в 1С.',
      solutionDelivered: 'OCR-модуль и интеграция с 1С и ЭДО.',
      verifiedResultKpi: 'Ручной ввод сокращён на 82%',
      approach: 'ai_solution' as const,
      usedAi: true,
      systemsInvolved: ['OCR', '1С', 'ЭДО', 'Python'],
      timelineLabel: '4 недели',
      budgetLabel: '400 000 ₽',
      projectKind: 'commercial' as const,
      origin: 'external' as const,
      contractorRole: 'ML-инженер',
      personalContribution: 'Реализовал OCR-конвейер ТТН и интеграцию с 1С и ЭДО.',
      businessProcesses: ['Документооборот и первичная бухгалтерия'],
      completionStatus: 'completed' as const,
      verificationLevel: 'verified' as const,
    };

    const fullCase = {
      id: 'case-risk-full',
      contractorId: 'placeholder',
      title: verifiedCase.title,
      projectKind: 'commercial' as const,
      nonCommercialSubtype: null,
      origin: 'external' as const,
      clientName: 'ООО Логистика',
      clientIndustry: verifiedCase.clientIndustry,
      businessFunction: 'Документооборот и первичная бухгалтерия',
      businessProblem: verifiedCase.problemSolved,
      solutionType: 'Приложение с использованием ИИ',
      approach: 'ai_solution' as const,
      usedAi: true,
      solutionDescription: verifiedCase.solutionDelivered,
      coreFunctionality: null,
      servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      technologies: verifiedCase.systemsInvolved,
      contractorRole: verifiedCase.contractorRole,
      contractorContribution: verifiedCase.personalContribution,
      periodLabel: '2026',
      durationLabel: '4 недели',
      resultDescription: verifiedCase.verifiedResultKpi,
      costRub: 400_000,
      executionLegalEntityName: null,
      executionLegalEntityInn: null,
      executionLegalEntityRelationNote: null,
      mediaLinks: [],
      isNda: false,
      publicDisclosureScope: {
        hideClientName: false,
        hideProjectCost: false,
        hideArchitectureDetails: false,
        allowedResultSummary: null,
      },
      verificationStatus: 'verified' as const,
      completionStatus: 'completed' as const,
      verifiedFacts: ['Подтверждён акт выполненных работ'],
      managerReviewComment: null,
      verifiedAt: '2026-11-20T10:00:00.000Z',
      supportingDocuments: [],
      safeDealBadge: null,
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-20T10:00:00.000Z',
    };

    const openDisputeContractor = makeSyntheticContractor(
      'open-dispute-clean',
      {
        services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        industries: ['Логистика и грузоперевозки'],
        supportedApproaches: ['ai_solution'],
        systemsStack: ['OCR', '1С', 'ЭДО', 'Python'],
        minBudgetRub: 200_000,
      },
      {
        cases: [{ ...fullCase, id: 'case-open-dispute', contractorId: 'open-dispute-clean' }],
        violations: [
          {
            id: 'viol-open-1',
            dealId: 'deal-open-1',
            obligationUnitId: 'ob-open-1',
            severity: 'open_dispute',
            publicSummary: 'Открытый спор по этапу (на рассмотрении)',
            internalDetails: null,
            blocksNewRecommendations: false,
            blocksNewInvitations: false,
            publiclyDisclosable: false,
            decidedAt: '2026-12-01T10:00:00.000Z',
            revokedAt: null,
            version: 1,
          },
        ],
      },
    );

    const riskWarningContractor = makeSyntheticContractor(
      'risk-warning-separated',
      {
        services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        industries: ['Логистика и грузоперевозки'],
        supportedApproaches: ['ai_solution'],
        systemsStack: ['OCR', '1С', 'ЭДО', 'Python'],
        minBudgetRub: 200_000,
      },
      {
        cases: [
          { ...fullCase, id: 'case-risk-1', contractorId: 'risk-warning-separated' },
          { ...fullCase, id: 'case-risk-2', contractorId: 'risk-warning-separated' },
          { ...fullCase, id: 'case-risk-3', contractorId: 'risk-warning-separated' },
        ],
        violations: [
          {
            id: 'viol-warn-1',
            dealId: 'deal-warn-1',
            obligationUnitId: 'ob-warn-1',
            severity: 'ranking_warning',
            publicSummary: 'Подтверждённая просрочка этапа по вине исполнителя в безопасной сделке',
            internalDetails: 'Внутренние детали куратора (не публичные)',
            blocksNewRecommendations: false,
            blocksNewInvitations: false,
            publiclyDisclosable: true,
            decidedAt: '2026-11-28T10:00:00.000Z',
            revokedAt: null,
            version: 1,
          },
        ],
      },
    );

    const blockedContractor = makeSyntheticContractor(
      'blocked-excluded',
      {
        services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        industries: ['Логистика и грузоперевозки'],
        supportedApproaches: ['ai_solution'],
        systemsStack: ['OCR', '1С', 'ЭДО', 'Python'],
        minBudgetRub: 200_000,
      },
      {
        cases: [{ ...fullCase, id: 'case-blocked-1', contractorId: 'blocked-excluded' }],
        violations: [
          {
            id: 'viol-block-1',
            dealId: 'deal-block-1',
            obligationUnitId: 'ob-block-1',
            severity: 'blocking_restriction',
            publicSummary: 'Блокировка доступа к новым сделкам',
            internalDetails: null,
            blocksNewRecommendations: true,
            blocksNewInvitations: true,
            publiclyDisclosable: false,
            decidedAt: '2026-11-29T10:00:00.000Z',
            revokedAt: null,
            version: 1,
          },
        ],
      },
    );

    const output = await runIntelligentMatchingEngine({
      ...project,
      contractors: [blockedContractor, riskWarningContractor, openDisputeContractor],
    });

    // Open dispute stays in clean Top recommendations!
    expect(output.topRecommendations).toHaveLength(1);
    expect(output.topRecommendations[0]?.contractor.id).toBe('open-dispute-clean');
    expect(output.topRecommendations[0]?.hasRiskWarningSeparation).toBe(false);

    // Confirmed ranking_warning separated even though it had 3 cases!
    expect(output.riskSeparatedCandidates).toHaveLength(1);
    expect(output.riskSeparatedCandidates[0]?.contractor.id).toBe('risk-warning-separated');
    expect(output.riskSeparatedCandidates[0]?.hasRiskWarningSeparation).toBe(true);
    expect(output.riskSeparatedCandidates[0]?.riskWarnings?.[0]?.summary).toContain('просрочка');

    // Blocking restriction excluded at admission gate!
    const blockedCand = output.candidates.find((c) => c.contractorId === 'blocked-excluded');
    expect(blockedCand?.category).toBe('INELIGIBLE');
  });

  it('FLOW 06 #7: OUTDATED invalidation & live NDA redaction prevent private client/architecture/metric leaks', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-flow06-invalidation@example.ru',
      'ООО Актуальность и NDA',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );

    const runRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/matching`, {
      method: 'POST',
      token: customer.token,
      body: { forceRecalculate: true, rotationSeed: 'test-seed-7' },
    });
    expect(runRes.status).toBe(201);
    const createdRun = MatchingRunDetailResponseSchema.parse(await runRes.json());
    expect(createdRun.run.status).toBe('COMPLETED');
    expect(createdRun.topRecommendations.length).toBeGreaterThan(0);
    const withAnalytics = [
      ...createdRun.topRecommendations,
      ...createdRun.otherSuitableCandidates,
      ...createdRun.conditionalCandidates,
    ].find((item) => item.coreMatcherAnalytics);
    expect(withAnalytics?.coreMatcherAnalytics?.matchedCaseId).toBeTruthy();
    expect(
      withAnalytics?.contractor.cases.every((item) => !item.matcherCaseMeta?.embedding384),
    ).toBe(true);

    // Emit invalidation event on this session -> run must transition to OUTDATED!
    await emitMatchingInvalidation({
      trigger: 'SpecificationVersionChanged',
      sessionId: session.id,
      reason: 'Обновлена версия утверждённого ТЗ (v2)',
    });

    const latestRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/matching/latest`,
      { token: customer.token },
    );
    expect(latestRes.status).toBe(200);
    const latestRun = MatchingRunDetailResponseSchema.parse(await latestRes.json());
    expect(latestRun.run.id).toBe(createdRun.run.id);
    expect(
      latestRun.candidates.find((c) => c.contractorId === withAnalytics?.contractor.id)
        ?.coreMatcherAnalytics,
    ).toEqual(withAnalytics?.coreMatcherAnalytics);
    expect(latestRun.run.status).toBe('OUTDATED');
    expect(latestRun.run.outdatedReason).toContain('v2');

    // GET /runs/{runId} also reflects OUTDATED
    const byIdRes = await requestJson(app, `/api/v1/matching/runs/${createdRun.run.id}`, {
      token: customer.token,
    });
    expect(byIdRes.status).toBe(200);
    const byIdRun = MatchingRunDetailResponseSchema.parse(await byIdRes.json());
    expect(byIdRun.run.status).toBe('OUTDATED');

    // Live NDA redaction check: even if a historical candidate contained client name or metric,
    // revoking NDA immediately strips client name, hidden architecture, and hidden metrics!
    const secretClient = 'ООО СекретныйКлиентГазТранс999';
    const secretArchitecture = 'ПроприетарныйАлгоритмШифрованияXYZ';
    const ndaCaseBase = {
      id: 'case-nda-1',
      contractorId: 'contractor-nda-live',
      title: `OCR-система для ${secretClient}`,
      projectKind: 'commercial' as const,
      nonCommercialSubtype: null,
      origin: 'platform_safe_deal' as const,
      clientName: secretClient,
      clientIndustry: 'Логистика и грузоперевозки',
      businessFunction: 'Документооборот и первичная бухгалтерия',
      businessProblem: `В ${secretClient} вручную разбирали сканы ТТН и счета в 1С.`,
      solutionType: 'Приложение с использованием ИИ',
      approach: 'ai_solution' as const,
      usedAi: true,
      solutionDescription: `Использовали ${secretArchitecture} для OCR и интеграции 1С/ЭДО.`,
      coreFunctionality: null,
      servicesProvided: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
      technologies: ['OCR', '1С', 'ЭДО'],
      contractorRole: 'Ведущий разработчик OCR',
      contractorContribution: `Разработал ${secretArchitecture} для ${secretClient} (OCR + 1С).`,
      periodLabel: '2026',
      durationLabel: '4 недели',
      resultDescription: 'Ручной ввод снижен на 80%',
      costRub: 900_000,
      executionLegalEntityName: null,
      executionLegalEntityInn: null,
      executionLegalEntityRelationNote: null,
      mediaLinks: [],
      isNda: false,
      publicDisclosureScope: {
        hideClientName: false,
        hideProjectCost: false,
        hideArchitectureDetails: false,
        allowedResultSummary: null,
      },
      verificationStatus: 'verified' as const,
      completionStatus: 'completed' as const,
      verifiedFacts: [`Подтверждено внедрение для ${secretClient}`],
      managerReviewComment: null,
      verifiedAt: '2026-11-20T10:00:00.000Z',
      supportingDocuments: [],
      safeDealBadge: {
        safeDealId: 'deal-nda-1',
        completedOnTime: true,
        actualCostRub: 900_000,
        actualDurationDays: 28,
        metricsStatus: 'checked_by_curator' as const,
        verifiedMetricsSummary: [],
        evaluationPeriodLabel: '30 дней',
      },
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-20T10:00:00.000Z',
    };
    const ndaMetricBase = {
      id: 'metric-nda-1',
      safeDealId: 'deal-nda-1',
      caseId: 'case-nda-1',
      metricName: 'Секретный KPI выручки',
      unit: '%',
      beforeValueLabel: '10',
      afterValueLabel: '20',
      actualChangeLabel: '+100%',
      agreedTargetLabel: null,
      targetAchieved: true,
      effectState: 'positive' as const,
      measurementPeriodLabel: '30 дней',
      verificationStatusLabel: 'Проверено куратором',
      contextNote: null,
      isPubliclyDisclosed: true,
    };
    const ndaFullProfileBase = {
      id: 'contractor-nda-live',
      cases: [ndaCaseBase],
      implementationResults: [ndaMetricBase],
    };

    const beforeRevoke = makeSyntheticContractor(
      'contractor-nda-live',
      {
        services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        industries: ['Логистика и грузоперевозки'],
        supportedApproaches: ['ai_solution'],
        systemsStack: ['OCR', '1С', 'ЭДО'],
        minBudgetRub: 200_000,
      },
      ndaFullProfileBase,
    );

    const project = buildTestProjectContext();
    const runBefore = await runIntelligentMatchingEngine({
      ...project,
      contractors: [beforeRevoke],
    });
    const storedCandidate = runBefore.candidates[0];
    expect(storedCandidate).toBeDefined();
    if (!storedCandidate) {
      return;
    }

    // Now contractor revokes disclosure (turns on NDA, hides client, cost, architecture, and metric)
    const afterRevoke = makeSyntheticContractor(
      'contractor-nda-live',
      {
        services: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
        industries: ['Логистика и грузоперевозки'],
        supportedApproaches: ['ai_solution'],
        systemsStack: ['OCR', '1С', 'ЭДО'],
        minBudgetRub: 200_000,
      },
      {
        ...ndaFullProfileBase,
        cases: [
          {
            ...ndaCaseBase,
            isNda: true,
            publicDisclosureScope: {
              hideClientName: true,
              hideProjectCost: true,
              hideArchitectureDetails: true,
              allowedResultSummary: 'Результат подтверждён в рамках NDA',
            },
          },
        ],
        implementationResults: [
          {
            ...ndaMetricBase,
            isPubliclyDisclosed: false,
          },
        ],
      },
    );

    const reprojected = reprojectCandidateWithLiveNda(storedCandidate, afterRevoke);
    const serialized = JSON.stringify({
      summary: afterRevoke.summary,
      reputation: afterRevoke.reputationSnapshot,
      candidate: reprojected,
    });
    expect(serialized).not.toContain(secretClient);
    expect(serialized).not.toContain(secretArchitecture);
    expect(serialized).not.toContain('Секретный KPI выручки');
    expect(afterRevoke.summary.cases[0]?.budgetLabel).toBe('Не раскрывается');
    expect(afterRevoke.reputationSnapshot.hiddenByConfidentialityResultsCount).toBe(1);
    expect(afterRevoke.reputationSnapshot.incompletePublicResultsNotice).toBeTruthy();
  });

  it('FLOW 06 #8: guest read-only catalogue/profile/cases/reputation, OR/AND filters, neutral rotation pagination, and manual invite compatibility', async () => {
    // 1. Guest read-only endpoints (NO Authorization header)
    const page1Res = await requestJson(
      app,
      '/api/v1/matching/contractors?rotationSeed=guest-seed-42&page=1&pageSize=3',
    );
    expect(page1Res.status).toBe(200);
    const page1 = ListContractorCatalogueResponseSchema.parse(await page1Res.json());
    expect(page1.contractors).toHaveLength(3);
    expect(page1.totalCount).toBeGreaterThanOrEqual(DEFAULT_CONTRACTORS.length);
    expect(page1.rotationSeed).toBe('guest-seed-42');
    expect(page1.appliedSortBy).toBe('neutral_rotation');
    for (const item of page1.contractors) {
      expect(item.matchArguments.join(' ')).not.toContain('из 5');
    }

    const page2Res = await requestJson(
      app,
      '/api/v1/matching/contractors?rotationSeed=guest-seed-42&page=2&pageSize=3',
    );
    expect(page2Res.status).toBe(200);
    const page2 = ListContractorCatalogueResponseSchema.parse(await page2Res.json());
    expect(page2.contractors.length).toBeGreaterThan(0);
    const page1Ids = new Set(page1.contractors.map((c) => c.contractor.id));
    for (const item of page2.contractors) {
      expect(page1Ids.has(item.contractor.id)).toBe(false);
    }

    // 2. OR within multiselect (technologies=OCR,BI) AND across groups (organizationFormats=individual,company)
    const multiRes = await requestJson(
      app,
      '/api/v1/matching/contractors?technologies=OCR,BI&organizationFormats=individual,company',
    );
    expect(multiRes.status).toBe(200);
    const multi = ListContractorCatalogueResponseSchema.parse(await multiRes.json());
    const multiIds = new Set(multi.contractors.map((c) => c.contractor.id));
    expect(multiIds.has(AI_CONTRACTOR_ID)).toBe(true); // OCR + company
    expect(multiIds.has(DEMO_CONTRACTOR_ID)).toBe(true); // OCR + individual
    expect(multiIds.has('contractor-b2b-portal-analytics')).toBe(true); // BI + company

    // 3. Budget filter excludes minBudgetRub > projectBudgetRub (600_000 > 200_000)
    const budgetRes = await requestJson(
      app,
      '/api/v1/matching/contractors?projectBudgetRub=200000',
    );
    expect(budgetRes.status).toBe(200);
    const budgetFiltered = ListContractorCatalogueResponseSchema.parse(await budgetRes.json());
    expect(
      budgetFiltered.contractors.some((c) => c.contractor.id === 'contractor-b2b-portal-analytics'),
    ).toBe(false);
    expect(budgetFiltered.contractors.some((c) => c.contractor.id === DEMO_CONTRACTOR_ID)).toBe(
      true,
    );

    // 4. Guest read-only profile, cases, case detail, reputation
    const guestProfileRes = await requestJson(
      app,
      `/api/v1/matching/contractors/${DEMO_CONTRACTOR_ID}`,
    );
    expect(guestProfileRes.status).toBe(200);
    const guestProfile = ContractorProfileDetailResponseSchema.parse(await guestProfileRes.json());
    expect(guestProfile.reputationSnapshot?.contractorId).toBe(DEMO_CONTRACTOR_ID);

    const guestCasesRes = await requestJson(
      app,
      `/api/v1/matching/contractors/${DEMO_CONTRACTOR_ID}/cases`,
    );
    expect(guestCasesRes.status).toBe(200);
    const guestCases = ListPublicContractorCasesResponseSchema.parse(await guestCasesRes.json());
    expect(guestCases.cases.length).toBeGreaterThan(0);

    const firstCaseId = guestCases.cases[0]?.id;
    expect(firstCaseId).toBeTruthy();
    if (!firstCaseId) {
      return;
    }
    const caseDetailRes = await requestJson(app, `/api/v1/matching/cases/${firstCaseId}`);
    expect(caseDetailRes.status).toBe(200);
    const caseDetail = PublicPortfolioCaseDetailSchema.parse(await caseDetailRes.json());
    expect(caseDetail.id).toBe(firstCaseId);
    expect(caseDetail.personalContribution.length).toBeGreaterThan(0);

    const repRes = await requestJson(
      app,
      `/api/v1/matching/contractors/${DEMO_CONTRACTOR_ID}/reputation`,
    );
    expect(repRes.status).toBe(200);
    const rep = ReputationSnapshotSchema.parse(await repRes.json());
    expect(rep.contractorId).toBe(DEMO_CONTRACTOR_ID);

    // 5. Manual invite compatibility endpoint warns when minBudgetRub exceeds project budget
    const customer = await registerCustomerWithProfile(
      app,
      'matching-compat@example.ru',
      'ООО Проверка Совместимости',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );

    // completeDiagnosticSession sets definedBudgetRub = 650_000, contractor-b2b-portal-analytics has 600_000 (ok)
    const compatOkRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/contractors/${DEMO_CONTRACTOR_ID}/compatibility`,
      { token: customer.token },
    );
    expect(compatOkRes.status).toBe(200);
    const compatOk = ManualInviteCompatibilityResponseSchema.parse(await compatOkRes.json());
    expect(compatOk.isEligible).toBe(true);
    expect(compatOk.blockingReasons).toHaveLength(0);

    // Verify pure FLOW 06 reputation snapshot has neutral 0-safe-deals label
    const zeroSnap = computeFlow06ReputationSnapshot({
      contractorId: 'check-zero',
      verificationStatusLabel: 'Одобрено',
      profileServices: ['Разработка ИИ-решений'],
      profileSolutionTypes: [],
      profileTechnologies: ['Python'],
      cases: [],
      achievements: [],
      obligations: [],
      violations: [],
      implementationResults: [],
    });
    expect(zeroSnap.transactional.hasPlatformSafeDealHistory).toBe(false);
    expect(zeroSnap.transactional.emptyHistoryLabel).toContain('отсутствует');
  });

  it('blocks self-dealing with the same INN on compatibility, invite and marketplace bid (FLOW 08 Section 2)', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'matching-self-dealing@example.ru',
      'ООО Совпадающий ИНН',
      '500100732259',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );

    const compatibilityRes = await requestJson(
      app,
      `/api/v1/matching/projects/${session.id}/contractors/${DEMO_CONTRACTOR_ID}/compatibility`,
      { token: customer.token },
    );
    expect(compatibilityRes.status).toBe(200);
    const compatibility = ManualInviteCompatibilityResponseSchema.parse(
      await compatibilityRes.json(),
    );
    expect(compatibility.isEligible).toBe(false);
    expect(compatibility.isSelfConflict).toBe(true);
    expect(compatibility.blockingReasons.join(' ')).toContain('ИНН');

    const inviteRes = await requestJson(app, `/api/v1/matching/projects/${session.id}/proposals`, {
      method: 'POST',
      token: customer.token,
      body: { contractorIds: [DEMO_CONTRACTOR_ID] },
    });
    expect(inviteRes.status).toBe(409);
    expect(((await inviteRes.json()) as { error: { code: string } }).error.code).toBe(
      'SELF_DEALING_FORBIDDEN',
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
          technologies: ['1С'],
          customerNote: 'Готовы выделить ответственного за данные.',
        },
      },
    );
    expect(publishRes.status).toBe(201);
    const order = MarketplaceOrderSchema.parse(await publishRes.json());

    const executor = await loginDemoExecutor(app);
    const bidRes = await requestJson(app, `/api/v1/matching/marketplace/orders/${order.id}/bids`, {
      method: 'POST',
      token: executor.token,
      body: { mode: 'estimate', proposedCostRub: 500_000, costType: 'fixed' },
    });
    expect(bidRes.status).toBe(409);
    expect(((await bidRes.json()) as { error: { code: string } }).error.code).toBe(
      'SELF_DEALING_FORBIDDEN',
    );
  });
});

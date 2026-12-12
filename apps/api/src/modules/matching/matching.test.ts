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
  ListCollaborationProposalsResponseSchema,
  ProjectMatchingResponseSchema,
  SendCollaborationProposalsResponseSchema,
} from '@app/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { beforeEach, describe, expect, it } from 'vitest';
import { matchingRoutes, resetMatchingRepository } from './index';
import { DEFAULT_CONTRACTORS } from './matching.seed';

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
    expect(matching.recommendedContractors).toHaveLength(DEFAULT_CONTRACTORS.length);
    expect(matching.proposals).toHaveLength(0);

    const scores = matching.recommendedContractors.map((item) => item.relevanceScore);
    expect(scores).toEqual([...scores].sort((left, right) => right - left));
    for (const item of matching.recommendedContractors) {
      expect(item.relevanceScore).toBeGreaterThan(0);
      expect(item.relevanceScore).toBeLessThanOrEqual(100);
      expect(item.matchArguments.length).toBeGreaterThanOrEqual(2);
      expect(item.existingProposalId).toBeNull();
      expect(item.relevantCases.length).toBeGreaterThan(0);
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
});

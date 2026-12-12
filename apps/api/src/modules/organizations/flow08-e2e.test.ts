import { createApp } from '@api/app';
import { resetAuthRepository } from '@api/modules/auth';
import { resetBusinessProfileRepository } from '@api/modules/business-profile';
import { resetContractorRepository } from '@api/modules/contractor';
import { resetDealsRepository } from '@api/modules/deals';
import { resetDiagnosticRepository } from '@api/modules/diagnostic';
import { DEMO_CONTRACTOR_ID, resetMatchingRepository } from '@api/modules/matching';
import {
  AuthSessionResponseSchema,
  ContractorFullProfileSchema,
  CreateFastTrackProjectResponseSchema,
  computeFlow06ReputationSnapshot,
  DiagnosticSessionSchema,
  LaunchFastTrackCollaborationResponseSchema,
  ListCooperationHistoryResponseSchema,
  ListMyOrganizationsResponseSchema,
  MAX_CREDITED_POSITIVE_DEALS_PER_COUNTERPARTY,
  type ObligationOutcomeRecord,
} from '@app/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetOrganizationsRepository } from './index';

describe('FLOW 08 end-to-end integration across auth, organizations, diagnostic, matching, and deals', () => {
  const app = createApp();

  beforeEach(() => {
    resetOrganizationsRepository();
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetContractorRepository();
    resetDiagnosticRepository();
    resetMatchingRepository();
    resetDealsRepository();
  });

  it('supports dual-role switching in one account, exposes /api/v1/organizations/me, and blocks self-dealing even after manager approves own contractor profile', async () => {
    const registerRes = await app.request('/api/v1/auth/register/customer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'dual-owner@flow08.demo.ru',
        password: 'DualOwnerPassword2026!',
        fullName: 'Илья Двухролевой',
        companyName: 'ООО «АльфаАвтоматика»',
        industry: 'Логистика и цепочки поставок',
      }),
    });
    expect(registerRes.status).toBe(201);
    const customerSession = AuthSessionResponseSchema.parse(await registerRes.json());
    expect(customerSession.user.role).toBe('customer');
    expect(customerSession.user.hasCustomerProfile).toBe(true);
    expect(customerSession.user.hasExecutorProfile).toBe(false);

    const onboardRes = await app.request('/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${customerSession.token}`,
      },
      body: JSON.stringify({
        customerTrack: 'knows_problem',
        companyName: 'ООО «АльфаАвтоматика»',
      }),
    });
    expect(onboardRes.status).toBe(200);

    // Premature switch before filling second profile returns 409 ROLE_PROFILE_ONBOARDING_REQUIRED
    const prematureSwitchRes = await app.request('/api/v1/auth/switch-role', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${customerSession.token}`,
      },
      body: JSON.stringify({ targetRole: 'executor' }),
    });
    expect(prematureSwitchRes.status).toBe(409);
    const prematureBody = (await prematureSwitchRes.json()) as { error: { code: string } };
    expect(prematureBody.error.code).toBe('ROLE_PROFILE_ONBOARDING_REQUIRED');

    // Activate second profile (executor) -> starts unverified ('draft') per FLOW 01
    const activateExecRes = await app.request('/api/v1/auth/activate-role/executor', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${customerSession.token}`,
      },
      body: JSON.stringify({
        specialization: 'Интеграция 1С и CRM',
        experienceLevel: 'senior',
        skills: ['Python', '1С', 'REST API'],
        displayName: 'Студия Ильи Двухролевого',
        city: 'Москва',
        inn: '7707083893',
      }),
    });
    expect(activateExecRes.status).toBe(201);
    const executorSession = AuthSessionResponseSchema.parse(await activateExecRes.json());
    expect(executorSession.user.role).toBe('executor');
    expect(executorSession.user.availableRoles).toEqual(['customer', 'executor']);

    // Check own contractor profile inherits FLOW 01 unverified ('draft') status
    const meContractorRes = await app.request('/api/v1/contractor/me', {
      headers: { authorization: `Bearer ${executorSession.token}` },
    });
    expect(meContractorRes.status).toBe(200);
    const ownContractor = ContractorFullProfileSchema.parse(await meContractorRes.json());
    expect(ownContractor.verificationStatus).toBe('draft');
    expect(ownContractor.organizationId).toBeTruthy();

    // Check /api/v1/organizations/me is wired into AppType and returns user's organizations
    const myOrgsRes = await app.request('/api/v1/organizations/me', {
      headers: { authorization: `Bearer ${executorSession.token}` },
    });
    expect(myOrgsRes.status).toBe(200);
    const myOrgs = ListMyOrganizationsResponseSchema.parse(await myOrgsRes.json());
    expect(myOrgs.items.length).toBeGreaterThanOrEqual(1);

    // Manager approves this contractor profile so we test that self-dealing guard (not just unverified check) blocks self-invitation
    const managerLoginRes = await app.request('/api/v1/auth/login/manager', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'manager@demo.platform.ru',
        password: 'ManagerDemo2026!',
      }),
    });
    expect(managerLoginRes.status).toBe(200);
    const managerSession = AuthSessionResponseSchema.parse(await managerLoginRes.json());

    const approveRes = await app.request(
      `/api/v1/contractor/manager/applications/${ownContractor.id}/decide`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${managerSession.token}`,
        },
        body: JSON.stringify({
          decision: 'approved',
          comment: 'Профиль подтверждён менеджером для проверки анти-самоторговли',
        }),
      },
    );
    expect(approveRes.status).toBe(200);

    // Switch back to customer role via POST /api/v1/auth/switch-role
    const switchToCustomerRes = await app.request('/api/v1/auth/switch-role', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${executorSession.token}`,
      },
      body: JSON.stringify({ targetRole: 'customer' }),
    });
    expect(switchToCustomerRes.status).toBe(200);
    const switchedCustomerSession = AuthSessionResponseSchema.parse(
      await switchToCustomerRes.json(),
    );
    expect(switchedCustomerSession.user.role).toBe('customer');

    // Attempt Fast-Track project with own contractor profile -> blocked with 409 SELF_DEALING_FORBIDDEN
    const selfFastTrackRes = await app.request('/api/v1/diagnostic/fast-track', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${switchedCustomerSession.token}`,
      },
      body: JSON.stringify({
        contractorId: ownContractor.id,
        title: 'Попытка заказать проект у самого себя',
        taskDescription:
          'Интеграция CRM и 1С для автоматической передачи заказов между складом и отделом продаж.',
        usePreviousContext: false,
      }),
    });
    expect(selfFastTrackRes.status).toBe(409);
    const selfFastTrackBody = (await selfFastTrackRes.json()) as { error: { code: string } };
    expect(selfFastTrackBody.error.code).toBe('SELF_DEALING_FORBIDDEN');
  });

  it('runs complete Fast-Track repeat collaboration into FLOW 02, separates repeat deals in cooperation history, and enforces FLOW 06 repeat-deal anti-fraud', async () => {
    const customerLoginRes = await app.request('/api/v1/auth/login/customer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'customer@demo.platform.ru',
        password: 'CustomerDemo2026!',
      }),
    });
    expect(customerLoginRes.status).toBe(200);
    const customerSession = AuthSessionResponseSchema.parse(await customerLoginRes.json());
    const authHeaders = {
      'content-type': 'application/json',
      authorization: `Bearer ${customerSession.token}`,
    };

    // 1. Create first Fast-Track project with familiar approved contractor
    const ft1Res = await app.request('/api/v1/diagnostic/fast-track', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        contractorId: DEMO_CONTRACTOR_ID,
        title: 'Пилот распознавания транспортных накладных',
        taskDescription:
          'Автоматизировать извлечение номеров ТТН, сумм и реквизитов из PDF-сканов транспортных накладных с передачей в 1С и проверкой оператором исключений.',
        uploadedTzText:
          '1. Цель: сократить время ввода ТТН с 12 до 2 минут. 2. Интеграция: 1С + ЭДО. 3. Приёмка на выборке 500 накладных.',
        usePreviousContext: false,
      }),
    });
    expect(ft1Res.status).toBe(201);
    const ft1 = CreateFastTrackProjectResponseSchema.parse(await ft1Res.json());
    expect(ft1.requiresClarification).toBe(false);
    expect(ft1.session.isFastTrack).toBe(true);
    expect(ft1.session.preselectedContractorId).toBe(DEMO_CONTRACTOR_ID);

    // Launching FLOW 02 before TZ approval must be rejected with 409 TZ_APPROVAL_REQUIRED
    const unapprovedLaunchRes = await app.request(
      `/api/v1/matching/projects/${ft1.session.id}/fast-track-launch`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      },
    );
    expect(unapprovedLaunchRes.status).toBe(409);
    const unapprovedBody = (await unapprovedLaunchRes.json()) as { error: { code: string } };
    expect(unapprovedBody.error.code).toBe('TZ_APPROVAL_REQUIRED');

    // Approve actualized TZ
    const approveTz1Res = await app.request(
      `/api/v1/diagnostic/sessions/${ft1.session.id}/approve-tz`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          desiredTimeline: '1_2_months',
          definedBudgetRub: 450_000,
          customerNote: 'Готовы стартовать пилот на архиве за квартал',
        }),
      },
    );
    expect(approveTz1Res.status).toBe(200);
    const approvedSession1 = DiagnosticSessionSchema.parse(await approveTz1Res.json());
    expect(approvedSession1.result?.technicalSpec?.approvedAt).toBeTruthy();

    // Launch into FLOW 02 without running matching
    const launch1Res = await app.request(
      `/api/v1/matching/projects/${ft1.session.id}/fast-track-launch`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          coverLetter: 'Приглашаем на Fast-Track пилот по ТТН',
        }),
      },
    );
    expect(launch1Res.status).toBe(201);
    const launch1 = LaunchFastTrackCollaborationResponseSchema.parse(await launch1Res.json());
    expect(launch1.contractorId).toBe(DEMO_CONTRACTOR_ID);
    expect(launch1.threadId).toBeTruthy();

    // Create 2nd Fast-Track project based on 1st project (usePreviousContext: true) -> verify old budget is NOT carried over
    const ft2Res = await app.request('/api/v1/diagnostic/fast-track', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        contractorId: DEMO_CONTRACTOR_ID,
        sourceProjectId: ft1.session.id,
        title: 'Этап 2: сверка актов расхождений по ТТН',
        taskDescription:
          'Расширить модуль распознавания ТТН автоматической сверкой актов расхождений ТОРГ-2 с карточками приёмки склада в 1С.',
        uploadedTzText:
          '1. Сверка ТОРГ-2 и ТТН в 1С. 2. Уведомление претензионного отдела о расхождениях.',
        usePreviousContext: true,
      }),
    });
    expect(ft2Res.status).toBe(201);
    const ft2 = CreateFastTrackProjectResponseSchema.parse(await ft2Res.json());
    expect(ft2.session.sourceProjectId).toBe(ft1.session.id);
    expect(ft2.inheritedContext?.businessContextInherited).toBe(true);
    // Old price (450_000) must NOT carry over automatically
    expect(ft2.session.result?.technicalSpec?.definedBudgetRub).toBeNull();

    const approveTz2Res = await app.request(
      `/api/v1/diagnostic/sessions/${ft2.session.id}/approve-tz`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          desiredTimeline: 'asap_pilot_2_4_weeks',
          definedBudgetRub: 280_000,
        }),
      },
    );
    expect(approveTz2Res.status).toBe(200);

    // Create Deal 1 and Deal 2 (repeat deal) between the same customer and contractor
    const deal1Res = await app.request('/api/v1/deals', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionId: ft1.session.id,
        contractorId: DEMO_CONTRACTOR_ID,
        sourceProposalId: launch1.proposal.id,
        threadId: launch1.threadId,
        format: 'external',
        agreedCostRub: 450_000,
        agreedTimelineDays: 30,
        expectedResultSummary: 'Пилот распознавания ТТН',
      }),
    });
    expect(deal1Res.status).toBe(201);

    const deal2Res = await app.request('/api/v1/deals', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionId: ft2.session.id,
        contractorId: DEMO_CONTRACTOR_ID,
        format: 'external',
        agreedCostRub: 280_000,
        agreedTimelineDays: 20,
        expectedResultSummary: 'Сверка актов ТОРГ-2 на базе первого проекта',
      }),
    });
    expect(deal2Res.status).toBe(201);

    // Verify GET /api/v1/deals/cooperation-history separates primaryDeals and repeatDeals
    const historyRes = await app.request('/api/v1/deals/cooperation-history', {
      headers: { authorization: `Bearer ${customerSession.token}` },
    });
    expect(historyRes.status).toBe(200);
    const history = ListCooperationHistoryResponseSchema.parse(await historyRes.json());
    expect(history.repeatDeals.some((d) => d.sessionId === ft2.session.id)).toBe(true);
    const repeatDeal = history.repeatDeals.find((d) => d.sessionId === ft2.session.id);
    expect(repeatDeal?.isRepeatCollaboration).toBe(true);
    expect(repeatDeal?.sourceProjectId).toBe(ft1.session.id);
    expect(
      history.familiarContractors.some((item) => item.contractorId === DEMO_CONTRACTOR_ID),
    ).toBe(true);

    // Verify FLOW 06 repeat-deal anti-fraud cap: >2 positive deals with same counterpartyKey do not inflate positive numerators, while negative outcome always counts
    const sameCounterparty = 'org:00000000-0000-4000-8800-000000000001';
    const obligations: ObligationOutcomeRecord[] = [1, 2, 3].map((idx) => ({
      obligationUnitId: `ob-pos-${idx}`,
      dealIds: [`deal-pos-${idx}`],
      counterpartyKey: sameCounterparty,
      isRepeatCollaboration: idx > 1,
      isCompletedSafeDeal: true,
      acceptanceApplicable: true,
      workAccepted: true,
      deadlineAssessmentApplicable: true,
      onTimeByContractor: true,
      delayFaultParty: null,
      hasOpenDispute: false,
      metricsEvaluationApplicable: false,
      metricsEvaluationDue: false,
      hasVerifiedMetrics: false,
      updatedAt: `2026-06-0${idx}T10:00:00.000Z`,
    }));
    obligations.push({
      obligationUnitId: 'ob-neg-4',
      dealIds: ['deal-neg-4'],
      counterpartyKey: sameCounterparty,
      isRepeatCollaboration: true,
      isCompletedSafeDeal: true,
      acceptanceApplicable: true,
      workAccepted: true,
      deadlineAssessmentApplicable: true,
      onTimeByContractor: false,
      delayFaultParty: 'executor',
      hasOpenDispute: false,
      metricsEvaluationApplicable: false,
      metricsEvaluationDue: false,
      hasVerifiedMetrics: false,
      updatedAt: '2026-06-04T10:00:00.000Z',
    });

    const rep = computeFlow06ReputationSnapshot({
      contractorId: DEMO_CONTRACTOR_ID,
      verificationStatusLabel: 'Верифицирован',
      profileServices: [],
      profileSolutionTypes: [],
      profileTechnologies: [],
      cases: [],
      achievements: [],
      obligations,
      violations: [],
      implementationResults: [],
    });

    expect(MAX_CREDITED_POSITIVE_DEALS_PER_COUNTERPARTY).toBe(2);
    expect(rep.transactional.repeatSafeDealsCount).toBe(3);
    expect(rep.transactional.antiFraudExcludedRepeatPositiveCount).toBe(1);
    // 2 positive + 1 negative deal included = 3 assessed deals, 2 on time without fault
    expect(rep.transactional.completedSafeDealsCount).toBe(3);
    expect(rep.transactional.onTimeWithoutContractorFault.formatted).toBe('2 из 3');
  });
});

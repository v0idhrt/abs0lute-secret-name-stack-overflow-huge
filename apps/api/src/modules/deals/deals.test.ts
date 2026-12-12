import { handleError } from '@api/core/errors';
import { authRoutes, resetAuthRepository } from '@api/modules/auth';
import {
  businessProfileRoutes,
  resetBusinessProfileRepository,
} from '@api/modules/business-profile';
import { findContractorFullProfileById, resetContractorRepository } from '@api/modules/contractor';
import { diagnosticRoutes, resetDiagnosticRepository } from '@api/modules/diagnostic';
import { matchingRoutes, resetMatchingRepository } from '@api/modules/matching';
import {
  AuthSessionResponseSchema,
  type AuthUser,
  type DiagnosticSession,
  DiagnosticSessionSchema,
  ListCooperationHistoryResponseSchema,
  ProjectDealSchema,
} from '@app/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEMO_DEAL_CONTRACTOR_ID,
  DEMO_DEAL_CURATOR_USER_ID,
  DEMO_SAFE_DEAL_METRICS_SUBMITTED_ID,
} from './deals.seed';
import {
  curatorReviewDealCheckpoint,
  curatorValidateMetrics,
  getCuratorWorkspace,
} from './deals.service';
import { dealsRoutes, resetDealsRepository } from './index';

function createTestApp() {
  const base = new OpenAPIHono();
  base.onError(handleError);
  return base
    .route('/api/v1/auth', authRoutes)
    .route('/api/v1/business-profile', businessProfileRoutes)
    .route('/api/v1/diagnostic', diagnosticRoutes)
    .route('/api/v1/matching', matchingRoutes)
    .route('/api/v1/deals', dealsRoutes);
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
    body: { customerTrack: 'knows_problem', companyName, ...(inn ? { inn } : {}) },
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
      customerNote: 'Готовы начать пилот в течение месяца.',
      desiredTimeline: 'asap_pilot_2_4_weeks',
      definedBudgetRub: 650_000,
    },
  });
  expect(confirmRes.status).toBe(200);
  return DiagnosticSessionSchema.parse(await confirmRes.json());
}

async function loginDemoExecutor(app: TestApp) {
  const res = await requestJson(app, '/api/v1/auth/login/executor', {
    method: 'POST',
    body: { email: 'executor@demo.platform.ru', password: 'ExecutorDemo2026!' },
  });
  expect(res.status).toBe(200);
  return AuthSessionResponseSchema.parse(await res.json());
}

const curatorUser: AuthUser = {
  id: DEMO_DEAL_CURATOR_USER_ID,
  email: 'curator@demo.platform.ru',
  phone: null,
  fullName: 'Дмитрий Волков',
  isDemo: true,
  createdAt: new Date(0).toISOString(),
  role: 'curator',
};

async function createDealViaApi(
  app: TestApp,
  token: string,
  sessionId: string,
  input: {
    format: 'external' | 'safe_deal';
    agreedCostRub?: number;
    agreedTimelineDays?: number;
    observationWindowDays?: number;
    obligationUnitId?: string;
  },
) {
  const res = await requestJson(app, '/api/v1/deals', {
    method: 'POST',
    token,
    body: {
      sessionId,
      contractorId: DEMO_DEAL_CONTRACTOR_ID,
      format: input.format,
      agreedCostRub: input.agreedCostRub ?? 180_000,
      agreedTimelineDays: input.agreedTimelineDays ?? 30,
      expectedResultSummary:
        'Автоматизировать обработку первичных документов и сократить ручной ввод.',
      observationWindowDays: input.observationWindowDays ?? 30,
      ...(input.obligationUnitId ? { obligationUnitId: input.obligationUnitId } : {}),
    },
  });
  expect(res.status).toBe(201);
  return ProjectDealSchema.parse(await res.json());
}

async function driveSafeDealToAcceptance(
  app: TestApp,
  customerToken: string,
  executorToken: string,
  sessionId: string,
  input: {
    agreedCostRub?: number;
    agreedTimelineDays?: number;
    obligationUnitId?: string;
  } = {},
) {
  const deal = await createDealViaApi(app, customerToken, sessionId, {
    format: 'safe_deal',
    ...input,
  });
  for (const token of [customerToken, executorToken]) {
    const confirm = await requestJson(app, `/api/v1/deals/${deal.id}/confirm-terms`, {
      method: 'POST',
      token,
      body: { action: 'confirm' },
    });
    expect(confirm.status).toBe(200);
  }
  for (const [path, token] of [
    ['reserve-payment', customerToken],
    ['deliver', executorToken],
  ] as const) {
    const response = await requestJson(app, `/api/v1/deals/${deal.id}/${path}`, {
      method: 'POST',
      token,
      body:
        path === 'reserve-payment'
          ? { paymentReferenceHint: 'escrow-demo' }
          : { deliverySummaryNote: 'Результат передан заказчику.' },
    });
    expect(response.status).toBe(200);
  }
  const accept = await requestJson(app, `/api/v1/deals/${deal.id}/review-delivery`, {
    method: 'POST',
    token: customerToken,
    body: { decision: 'accept', launchedInProduction: true },
  });
  expect(accept.status).toBe(200);
  return ProjectDealSchema.parse(await accept.json());
}

describe('deals module', () => {
  const app = createTestApp();

  beforeEach(() => {
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetDiagnosticRepository();
    resetMatchingRepository();
    resetDealsRepository();
    resetContractorRepository();
  });

  it('completes an external deal without touching transactional reputation or portfolio cases', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'deals-external@example.ru',
      'ООО Внешняя Сделка',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const deal = await createDealViaApi(app, customer.token, session.id, {
      format: 'external',
    });
    expect(deal.externalStatus).toBe('pending_confirmation');
    expect(deal.safeDealStatus).toBeNull();
    expect(deal.curatorUserId).toBeNull();
    expect(deal.metrics).toHaveLength(0);
    expect(deal.offerVersions).toHaveLength(0);

    const executor = await loginDemoExecutor(app);
    const customerConfirm = await requestJson(app, `/api/v1/deals/${deal.id}/confirm-terms`, {
      method: 'POST',
      token: customer.token,
      body: { action: 'confirm' },
    });
    expect(customerConfirm.status).toBe(200);
    expect(ProjectDealSchema.parse(await customerConfirm.json()).externalStatus).toBe(
      'pending_confirmation',
    );

    const executorConfirm = await requestJson(app, `/api/v1/deals/${deal.id}/confirm-terms`, {
      method: 'POST',
      token: executor.token,
      body: { action: 'confirm' },
    });
    expect(executorConfirm.status).toBe(200);
    expect(ProjectDealSchema.parse(await executorConfirm.json()).externalStatus).toBe('agreed');

    const deliverRes = await requestJson(app, `/api/v1/deals/${deal.id}/deliver`, {
      method: 'POST',
      token: executor.token,
      body: { deliverySummaryNote: 'Результат передан и проверен на стороне заказчика.' },
    });
    expect(deliverRes.status).toBe(200);
    expect(ProjectDealSchema.parse(await deliverRes.json()).externalStatus).toBe(
      'completed_externally',
    );

    const acceptRes = await requestJson(app, `/api/v1/deals/${deal.id}/review-delivery`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'accept', launchedInProduction: true },
    });
    expect(acceptRes.status).toBe(200);
    const accepted = ProjectDealSchema.parse(await acceptRes.json());
    expect(accepted.externalStatus).toBe('completed_externally');
    expect(accepted.safeDealStatus).toBeNull();
    expect(accepted.contractorPaidOutAt).toBeNull();
    expect(accepted.portfolioCaseId).toBeNull();

    const contractor = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    expect(contractor?.cases.some((item) => item.safeDealBadge?.safeDealId === deal.id)).toBe(
      false,
    );

    const forbiddenQueue = await requestJson(app, '/api/v1/deals/curator/queue', {
      token: customer.token,
    });
    expect(forbiddenQueue.status).toBe(403);
  });

  it('runs a safe deal from offer v1 through immediate payout, metrics and curator ROI validation', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'deals-safe@example.ru',
      'ООО Безопасная Сделка',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const executor = await loginDemoExecutor(app);
    let deal = await createDealViaApi(app, customer.token, session.id, {
      format: 'safe_deal',
      agreedCostRub: 180_000,
      agreedTimelineDays: 30,
    });

    expect(deal.safeDealStatus).toBe('negotiating_terms');
    expect(deal.obligationUnitId).toBe(deal.id);
    expect(deal.curatorUserId).toBe(DEMO_DEAL_CURATOR_USER_ID);
    expect(deal.offerVersions).toHaveLength(1);
    expect(deal.offerVersions[0]?.version).toBe(1);
    expect(deal.metrics.length).toBeGreaterThanOrEqual(2);
    expect(deal.metrics.length).toBeLessThanOrEqual(3);
    for (const metric of deal.metrics) {
      expect(metric.baselineValue).toBeNull();
      expect(metric.baselineUnknownNote).toContain('стартовый замер');
    }

    await requestJson(app, `/api/v1/deals/${deal.id}/confirm-terms`, {
      method: 'POST',
      token: customer.token,
      body: { action: 'confirm' },
    });
    const executorConfirm = await requestJson(app, `/api/v1/deals/${deal.id}/confirm-terms`, {
      method: 'POST',
      token: executor.token,
      body: { action: 'confirm' },
    });
    expect(ProjectDealSchema.parse(await executorConfirm.json()).safeDealStatus).toBe(
      'awaiting_payment_reservation',
    );

    const revisionRes = await requestJson(app, `/api/v1/deals/${deal.id}/offer-revisions`, {
      method: 'POST',
      token: executor.token,
      body: {
        scopeOfWork: 'OCR-конвейер, сверка с 1С и очередь исключений для бухгалтерии.',
        costRub: 180_000,
        paymentTerms: 'Оплата после приёмки работ по ТЗ.',
        timelineDays: 35,
        acceptanceCriteria: 'Точность извлечения не ниже 95%, ручной ввод сокращён минимум на 70%.',
        observationWindowDays: 30,
      },
    });
    expect(revisionRes.status).toBe(201);
    deal = ProjectDealSchema.parse(await revisionRes.json());
    expect(deal.offerVersions).toHaveLength(2);
    expect(deal.offerVersions[1]?.version).toBe(2);
    expect(deal.offerVersions[1]?.customerConfirmed).toBe(false);
    expect(deal.offerVersions[1]?.contractorConfirmed).toBe(true);
    expect(deal.safeDealStatus).toBe('negotiating_terms');

    await requestJson(app, `/api/v1/deals/${deal.id}/confirm-terms`, {
      method: 'POST',
      token: customer.token,
      body: { action: 'confirm' },
    });

    const reserveRes = await requestJson(app, `/api/v1/deals/${deal.id}/reserve-payment`, {
      method: 'POST',
      token: customer.token,
      body: { paymentReferenceHint: 'escrow-demo' },
    });
    expect(reserveRes.status).toBe(200);
    deal = ProjectDealSchema.parse(await reserveRes.json());
    expect(deal.safeDealStatus).toBe('in_progress');
    expect(deal.paymentReservedAt).not.toBeNull();
    expect(deal.initialDeadlineAt).not.toBeNull();
    expect(deal.currentDeadlineAt).not.toBeNull();

    const previousDeadline = deal.currentDeadlineAt;
    const deadlineRes = await requestJson(app, `/api/v1/deals/${deal.id}/deadline-changes`, {
      method: 'POST',
      token: customer.token,
      body: {
        addDays: 7,
        reason: 'Заказчик позже предоставил доступы к историческим сканам.',
        faultParty: 'customer',
      },
    });
    expect(deadlineRes.status).toBe(200);
    deal = ProjectDealSchema.parse(await deadlineRes.json());
    expect(deal.deadlineHistory).toHaveLength(1);
    expect(deal.deadlineHistory[0]?.faultParty).toBe('customer');
    expect(new Date(deal.currentDeadlineAt ?? 0).getTime()).toBeGreaterThan(
      new Date(previousDeadline ?? 0).getTime(),
    );

    const deliverRes = await requestJson(app, `/api/v1/deals/${deal.id}/deliver`, {
      method: 'POST',
      token: executor.token,
      body: { deliverySummaryNote: 'Пилот запущен, переданы логи и регламент эксплуатации.' },
    });
    expect(deliverRes.status).toBe(200);
    expect(ProjectDealSchema.parse(await deliverRes.json()).safeDealStatus).toBe(
      'under_acceptance',
    );

    const acceptRes = await requestJson(app, `/api/v1/deals/${deal.id}/review-delivery`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'accept', launchedInProduction: true },
    });
    expect(acceptRes.status).toBe(200);
    deal = ProjectDealSchema.parse(await acceptRes.json());
    expect(deal.safeDealStatus).toBe('awaiting_efficiency_evaluation');
    expect(deal.acceptedAt).not.toBeNull();
    expect(deal.contractorPaidOutAt).not.toBeNull();
    expect(deal.portfolioCaseId).not.toBeNull();
    expect(deal.scheduledEfficiencyEvaluationAt).not.toBeNull();

    const submittedAt = new Date().toISOString();
    const metricsSubmitRes = await requestJson(app, `/api/v1/deals/${deal.id}/metrics/submit`, {
      method: 'POST',
      token: executor.token,
      body: {
        measurements: deal.metrics.map((metric, index) => ({
          metricId: metric.id,
          measuredAfterValue: index === 0 ? 85 : index === 1 ? 3.2 : 2.1,
          measuredAfterPeriodLabel: '30 дней после запуска',
          comparableConditionsNote: 'Сопоставимый объём документов.',
          evidenceKind: 'system_logs',
          evidenceTitle: `Логи замера ${index + 1} (${submittedAt})`,
          evidenceSummary: 'Выгрузка логов и протокол проверки выборки.',
        })),
        monthlyOperatingCostRub: 8_000,
        confirmedMonthlyMonetaryBenefitRub: 45_000,
      },
    });
    expect(metricsSubmitRes.status).toBe(200);
    deal = ProjectDealSchema.parse(await metricsSubmitRes.json());
    expect(deal.safeDealStatus).toBe('metrics_submitted');
    expect(deal.financialEvaluation?.netMonthlyEffectRub).toBe(37_000);
    expect(deal.financialEvaluation?.estimatedPaybackMonths).toBe(4.9);
    expect(deal.metrics.every((metric) => metric.validationStatus === 'declared')).toBe(true);
    expect(deal.metrics.every((metric) => metric.evidence.length > 0)).toBe(true);

    const metricsConfirmRes = await requestJson(app, `/api/v1/deals/${deal.id}/metrics/confirm`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'confirm' },
    });
    expect(metricsConfirmRes.status).toBe(200);
    deal = ProjectDealSchema.parse(await metricsConfirmRes.json());
    expect(
      deal.metrics.every((metric) => metric.validationStatus === 'confirmed_by_counterparty'),
    ).toBe(true);
    expect(deal.customerCommissionRebateEligible).toBe(false);

    deal = await curatorValidateMetrics(curatorUser, deal.id, {
      decision: 'checked_by_curator',
      comment: 'Периоды сопоставимы, доказательства достаточны.',
    });
    expect(deal.safeDealStatus).toBe('efficiency_evaluation_completed');
    expect(deal.customerCommissionRebateEligible).toBe(true);
    expect(deal.metrics.every((metric) => metric.validationStatus === 'checked_by_curator')).toBe(
      true,
    );

    const contractor = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    const safeDealCase = contractor?.cases.find(
      (item) => item.safeDealBadge?.safeDealId === deal.id,
    );
    expect(safeDealCase?.safeDealBadge?.metricsStatus).toBe('checked_by_curator');

    const workspace = await getCuratorWorkspace(curatorUser);
    expect(workspace.deals.length).toBeGreaterThanOrEqual(2);
    expect(workspace.pendingMetricsValidationCount).toBeGreaterThanOrEqual(0);
  });

  it('grants the commission rebate on a negative effect and keeps not-evaluated metrics neutral', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'deals-negative@example.ru',
      'ООО Отрицательный Эффект',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const executor = await loginDemoExecutor(app);
    let deal = await createDealViaApi(app, customer.token, session.id, {
      format: 'safe_deal',
      agreedCostRub: 180_000,
    });

    deal = await curatorValidateMetrics(curatorUser, deal.id, {
      decision: 'checked_by_curator',
      comment: 'Проверка без замеров недопустима.',
    }).catch((error) => {
      expect(error).toMatchObject({ code: 'MISSING_METRIC_EVIDENCE' });
      return deal;
    });

    await requestJson(app, `/api/v1/deals/${deal.id}/deliver`, {
      method: 'POST',
      token: executor.token,
      body: { deliverySummaryNote: 'Пилот запущен, переданы регламенты и логи.' },
    });
    await requestJson(app, `/api/v1/deals/${deal.id}/review-delivery`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'accept', launchedInProduction: true },
    });

    const measurements = deal.metrics.map((metric, index) => ({
      metricId: metric.id,
      measuredAfterValue: index === 0 ? 18 : index === 1 ? 9 : 7,
      measuredAfterPeriodLabel: '30 дней после запуска',
      evidenceKind: 'analytics_report' as const,
      evidenceTitle: `Отчёт ${index + 1}`,
      evidenceSummary: 'Выгрузка показывает отсутствие положительного денежного эффекта.',
    }));
    const submitRes = await requestJson(app, `/api/v1/deals/${deal.id}/metrics/submit`, {
      method: 'POST',
      token: executor.token,
      body: {
        measurements,
        monthlyOperatingCostRub: 8_000,
        confirmedMonthlyMonetaryBenefitRub: 0,
      },
    });
    expect(submitRes.status).toBe(200);
    deal = ProjectDealSchema.parse(await submitRes.json());
    expect(deal.financialEvaluation?.netMonthlyEffectRub).toBe(-8_000);
    expect(deal.financialEvaluation?.estimatedPaybackMonths).toBeNull();

    await requestJson(app, `/api/v1/deals/${deal.id}/metrics/confirm`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'confirm' },
    });

    deal = await curatorValidateMetrics(curatorUser, deal.id, {
      decision: 'checked_by_curator',
      comment: 'Эффект отрицательный, но данные подтверждены и достаточны.',
    });
    expect(deal.customerCommissionRebateEligible).toBe(true);
    expect(deal.safeDealStatus).toBe('efficiency_evaluation_completed');

    const notEvaluatedDeal = await createDealViaApi(app, customer.token, session.id, {
      format: 'safe_deal',
      agreedCostRub: 120_000,
    });
    const before = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    const notEvaluated = await curatorReviewDealCheckpoint(curatorUser, notEvaluatedDeal.id, {
      action: 'mark_efficiency_not_evaluated',
      comment: 'Заказчик не предоставил данные за период наблюдения.',
    });
    expect(notEvaluated.safeDealStatus).toBe('efficiency_not_evaluated');
    expect(
      notEvaluated.metrics.every((metric) => metric.validationStatus === 'not_evaluated'),
    ).toBe(true);
    const after = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    expect(after?.transactionalReputation.contractorFaultDelaysCount).toBe(
      before?.transactionalReputation.contractorFaultDelaysCount,
    );
  });

  it('attributes deadline faults to the contractor only when the curator records contractor fault', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'deals-fault@example.ru',
      'ООО Распределение Вины',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const deal = await createDealViaApi(app, customer.token, session.id, {
      format: 'safe_deal',
    });

    const before = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    const beforeDelays = before?.transactionalReputation.contractorFaultDelaysCount ?? 0;

    await curatorReviewDealCheckpoint(curatorUser, deal.id, {
      action: 'record_delay_fault',
      faultParty: 'customer',
      comment: 'Заказчик задержал доступы к тестовому контуру 1С.',
    });
    const afterCustomerFault = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    expect(afterCustomerFault?.transactionalReputation.contractorFaultDelaysCount).toBe(
      beforeDelays,
    );

    await curatorReviewDealCheckpoint(curatorUser, deal.id, {
      action: 'record_delay_fault',
      faultParty: 'contractor',
      comment: 'Исполнитель передал результат позже согласованного срока без уважительной причины.',
    });
    const afterContractorFault = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    expect(afterContractorFault?.transactionalReputation.contractorFaultDelaysCount).toBe(
      beforeDelays + 1,
    );
  });

  it('validates the seeded metrics-submitted deal with 180k/45k/8k ROI and grants the rebate', async () => {
    const customer = await loginCustomer(app);
    const listRes = await requestJson(app, '/api/v1/deals', { token: customer.token });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      deals: Array<{ id: string; financialEvaluation: { estimatedPaybackMonths: number } }>;
    };
    const seeded = listed.deals.find((item) => item.id === DEMO_SAFE_DEAL_METRICS_SUBMITTED_ID);
    expect(seeded).toBeDefined();
    expect(seeded?.financialEvaluation.estimatedPaybackMonths).toBe(4.9);

    const validated = await curatorValidateMetrics(
      curatorUser,
      DEMO_SAFE_DEAL_METRICS_SUBMITTED_ID,
      {
        decision: 'checked_by_curator',
        comment: 'Метрики и доказательства проверены, эффект подтверждён.',
      },
    );
    expect(validated.safeDealStatus).toBe('efficiency_evaluation_completed');
    expect(validated.customerCommissionRebateEligible).toBe(true);
    expect(validated.financialEvaluation?.netMonthlyEffectRub).toBe(37_000);
    expect(validated.financialEvaluation?.estimatedPaybackMonths).toBe(4.9);
  });

  it('records and revokes a ranking warning through the curator checkpoint', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'deals-violation@example.ru',
      'ООО Нарушение SLA',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const executor = await loginDemoExecutor(app);
    const deal = await driveSafeDealToAcceptance(app, customer.token, executor.token, session.id);

    const before = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    const beforeViolations =
      before?.reputationSnapshot?.transactional.confirmedViolationsCount ?? 0;
    expect(before?.obligations?.some((item) => item.obligationUnitId === deal.id)).toBe(true);

    await curatorReviewDealCheckpoint(curatorUser, deal.id, {
      action: 'record_violation',
      violationSeverity: 'ranking_warning',
      publiclyDisclosable: true,
      comment: 'Подтверждена просрочка по критичному этапу безопасной сделки.',
    });
    const after = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    const violation = after?.violations?.find((item) => item.dealId === deal.id);
    expect(violation).toMatchObject({
      severity: 'ranking_warning',
      publiclyDisclosable: true,
      obligationUnitId: deal.id,
    });
    expect(after?.reputationSnapshot?.transactional.confirmedViolationsCount).toBe(
      beforeViolations + 1,
    );
    expect(after?.reputationSnapshot?.transactional.publicRiskWarnings).toHaveLength(1);

    await curatorReviewDealCheckpoint(curatorUser, deal.id, {
      action: 'revoke_violation',
      violationId: violation?.id ?? '',
      comment: 'Нарушение отменено после пересмотра доказательств.',
    });
    const revoked = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    expect(revoked?.violations?.find((item) => item.id === violation?.id)).toMatchObject({
      severity: 'revoked',
      revokedAt: expect.any(String),
    });
    expect(revoked?.reputationSnapshot?.transactional.confirmedViolationsCount).toBe(
      beforeViolations,
    );
    expect(revoked?.reputationSnapshot?.transactional.publicRiskWarnings).toHaveLength(0);
  });

  it('groups stage deals by obligationUnitId and keeps unknown faults and open disputes neutral', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'deals-stages@example.ru',
      'ООО Этапные Сделки',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const executor = await loginDemoExecutor(app);
    const before = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    const beforeCompleted = before?.reputationSnapshot?.transactional.completedSafeDealsCount ?? 0;
    const beforeDelays = before?.transactionalReputation.contractorFaultDelaysCount ?? 0;

    const first = await driveSafeDealToAcceptance(app, customer.token, executor.token, session.id, {
      obligationUnitId: 'unit-stages',
    });
    const second = await driveSafeDealToAcceptance(
      app,
      customer.token,
      executor.token,
      session.id,
      { obligationUnitId: 'unit-stages' },
    );
    expect(first.obligationUnitId).toBe('unit-stages');
    expect(second.obligationUnitId).toBe('unit-stages');

    const grouped = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    const obligation = grouped?.obligations?.find(
      (item) => item.obligationUnitId === 'unit-stages',
    );
    expect(obligation?.dealIds.sort()).toEqual([first.id, second.id].sort());
    expect(grouped?.reputationSnapshot?.transactional.completedSafeDealsCount).toBe(
      beforeCompleted + 1,
    );

    await curatorReviewDealCheckpoint(curatorUser, first.id, {
      action: 'record_delay_fault',
      faultParty: 'unknown',
      comment: 'Ответственность сторон за задержку не установлена.',
    });
    const unknown = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    expect(
      unknown?.obligations?.find((item) => item.obligationUnitId === 'unit-stages')
        ?.delayFaultParty,
    ).toBe('unknown');
    expect(unknown?.transactionalReputation.contractorFaultDelaysCount).toBe(beforeDelays);

    const dispute = await requestJson(app, `/api/v1/deals/${second.id}/review-delivery`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'open_dispute', comment: 'Заказчик оспаривает часть результата.' },
    });
    expect(dispute.status).toBe(200);
    const disputed = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    expect(disputed?.reputationSnapshot?.transactional.openDisputesCount).toBe(1);
    expect(disputed?.transactionalReputation.contractorFaultDelaysCount).toBe(beforeDelays);
    expect(disputed?.reputationSnapshot?.transactional.acceptedWorks.numerator).toBe(
      (before?.reputationSnapshot?.transactional.acceptedWorks.numerator ?? 0) + 1,
    );
  });

  it('marks repeat deals, splits cooperation history by primary/repeat, and feeds FLOW 06 anti-fraud context', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'deals-repeat@example.ru',
      'ООО Повторная Сделка',
    );
    const executor = await loginDemoExecutor(app);
    const firstSession = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const firstDeal = await driveSafeDealToAcceptance(
      app,
      customer.token,
      executor.token,
      firstSession.id,
      {
        obligationUnitId: 'repeat-unit-1',
      },
    );
    expect(firstDeal.isRepeatCollaboration).toBe(false);
    expect(firstDeal.repeatCollaborationIndex).toBe(1);
    expect(firstDeal.previousDealId).toBeNull();

    const secondSession = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );
    const secondDeal = await driveSafeDealToAcceptance(
      app,
      customer.token,
      executor.token,
      secondSession.id,
      {
        obligationUnitId: 'repeat-unit-2',
      },
    );
    expect(secondDeal.isRepeatCollaboration).toBe(true);
    expect(secondDeal.repeatCollaborationIndex).toBe(2);
    expect(secondDeal.previousDealId).toBe(firstDeal.id);
    expect(secondDeal.sourceProjectId).toBeNull();

    const historyRes = await requestJson(app, '/api/v1/deals/cooperation-history', {
      token: customer.token,
    });
    expect(historyRes.status).toBe(200);
    const history = ListCooperationHistoryResponseSchema.parse(await historyRes.json());
    expect(history.primaryDeals.map((deal) => deal.id)).toEqual([firstDeal.id]);
    expect(history.repeatDeals.map((deal) => deal.id)).toEqual([secondDeal.id]);
    expect(history.familiarContractors).toHaveLength(1);
    expect(history.familiarContractors[0]).toMatchObject({
      contractorId: DEMO_DEAL_CONTRACTOR_ID,
      totalDealsCount: 2,
      completedDealsCount: 2,
      repeatDealsCount: 1,
      lastDealId: secondDeal.id,
      lastProjectSessionId: secondSession.id,
    });

    const executorHistoryRes = await requestJson(app, '/api/v1/deals/cooperation-history', {
      token: executor.token,
    });
    expect(executorHistoryRes.status).toBe(200);
    const executorHistory = ListCooperationHistoryResponseSchema.parse(
      await executorHistoryRes.json(),
    );
    expect(executorHistory.repeatDeals.map((deal) => deal.id)).toEqual([secondDeal.id]);
    expect(executorHistory.familiarContractors).toEqual([]);

    const contractor = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
    const repeatObligation = contractor?.obligations?.find(
      (obligation) => obligation.obligationUnitId === 'repeat-unit-2',
    );
    expect(repeatObligation).toMatchObject({
      counterpartyKey: secondDeal.customerOrganizationId
        ? `org:${secondDeal.customerOrganizationId}`
        : `profile:${secondDeal.businessProfileId}`,
      isRepeatCollaboration: true,
    });
  });

  it('forbids creating a deal with a contractor that shares the customer INN', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'deals-self-dealing@example.ru',
      'ООО Совпадающий ИНН Сделки',
      '500100732259',
    );
    const session = await completeDiagnosticSession(
      app,
      customer.token,
      'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С',
    );

    const res = await requestJson(app, '/api/v1/deals', {
      method: 'POST',
      token: customer.token,
      body: {
        sessionId: session.id,
        contractorId: DEMO_DEAL_CONTRACTOR_ID,
        format: 'external',
        agreedCostRub: 180_000,
        agreedTimelineDays: 30,
        expectedResultSummary: 'Автоматизировать обработку первичных документов.',
      },
    });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'SELF_DEALING_FORBIDDEN',
    );
  });
});

async function loginCustomer(app: TestApp) {
  const res = await requestJson(app, '/api/v1/auth/login/customer', {
    method: 'POST',
    body: { email: 'customer@demo.platform.ru', password: 'CustomerDemo2026!' },
  });
  expect(res.status).toBe(200);
  return AuthSessionResponseSchema.parse(await res.json());
}

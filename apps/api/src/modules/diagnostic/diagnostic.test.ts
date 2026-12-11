import { createApp } from '@api/app';
import { resetAuthRepository } from '@api/modules/auth';
import {
  resetBusinessProfileRepository,
  resetDeepSearchQuotaForTests,
} from '@api/modules/business-profile';
import { resetDiagnosticRepository } from '@api/modules/diagnostic';
import {
  AuthSessionResponseSchema,
  BusinessDocumentSchema,
  BusinessWorkspaceResponseSchema,
  type DiagnosticSession,
  DiagnosticSessionSchema,
  ListDiagnosticSessionsResponseSchema,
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

async function registerCustomerWithProfile(
  app: ReturnType<typeof createApp>,
  email: string,
  companyName: string,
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
    },
  });
  expect(onboardRes.status).toBe(200);

  return auth;
}

async function uploadTextDocument(
  app: ReturnType<typeof createApp>,
  token: string,
  fileName: string,
  content: string,
  kind: 'technical_spec' | 'process_doc' = 'technical_spec',
) {
  const form = new FormData();
  form.append('file', new File([content], fileName, { type: 'text/plain' }));
  form.append('kind', kind);

  const res = await app.request('/api/v1/business-profile/documents', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  expect(res.status).toBe(201);
  return BusinessDocumentSchema.parse(await res.json());
}

describe('diagnostic module', () => {
  const app = createApp();

  beforeEach(() => {
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetDeepSearchQuotaForTests();
    resetDiagnosticRepository();
  });

  it('enforces auth (401), customer role (403), profile existence (404), SSRF guard (400), and cross-tenant isolation (404)', async () => {
    const fakeId = '00000000-0000-4000-8000-000000000099';

    // 401 anonymous
    const anonList = await requestJson(app, '/api/v1/diagnostic/sessions');
    expect(anonList.status).toBe(401);
    const anonStart = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      body: { requestType: 'knows_problem', rawQuery: 'Теряем заявки из мессенджеров' },
    });
    expect(anonStart.status).toBe(401);

    // 403 executor
    const executor = await login(app, 'executor', DEMO_EXECUTOR.email, DEMO_EXECUTOR.password);
    const execStart = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      token: executor.token,
      body: { requestType: 'knows_problem', rawQuery: 'Теряем заявки из мессенджеров' },
    });
    expect(execStart.status).toBe(403);

    // 404 customer without business profile
    const regNoProfile = await requestJson(app, '/api/v1/auth/register/customer', {
      method: 'POST',
      body: {
        email: 'no-profile@example.ru',
        password: 'CustomerPass2026!',
        fullName: 'Без Профиля',
        companyName: 'ООО Новая',
      },
    });
    const noProfileAuth = AuthSessionResponseSchema.parse(await regNoProfile.json());
    const noProfileRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
      token: noProfileAuth.token,
    });
    expect(noProfileRes.status).toBe(404);

    // SSRF guard on websiteUrl
    const customerA = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);
    const ssrfRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      token: customerA.token,
      body: {
        requestType: 'knows_problem',
        rawQuery: 'Менеджеры долго обрабатывают входящие заявки в CRM',
        websiteUrl: 'http://127.0.0.1:8080/internal',
      },
    });
    expect(ssrfRes.status).toBe(400);

    // Cross-tenant isolation
    const startA = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      token: customerA.token,
      body: {
        requestType: 'knows_problem',
        rawQuery: 'Менеджеры вручную копируют заявки из Telegram в amoCRM и теряют лиды',
      },
    });
    expect(startA.status).toBe(201);
    const sessionA = DiagnosticSessionSchema.parse(await startA.json());

    const customerB = await registerCustomerWithProfile(
      app,
      'tenant-b@example.ru',
      'ООО Другая Компания',
    );

    const getOther = await requestJson(app, `/api/v1/diagnostic/sessions/${sessionA.id}`, {
      token: customerB.token,
    });
    expect(getOther.status).toBe(404);

    const answerOther = await requestJson(
      app,
      `/api/v1/diagnostic/sessions/${sessionA.id}/answers`,
      {
        method: 'POST',
        token: customerB.token,
        body: {
          questionId: sessionA.currentQuestion?.id ?? 'q_unknown',
          answerFormat: sessionA.currentQuestion?.answerFormat ?? 'single_choice',
          selectedOptionIds: ['channel_to_crm_transfer'],
        },
      },
    );
    expect(answerOther.status).toBe(404);

    const confirmOther = await requestJson(
      app,
      `/api/v1/diagnostic/sessions/${sessionA.id}/confirm`,
      {
        method: 'POST',
        token: customerB.token,
        body: { decision: 'confirm' },
      },
    );
    expect(confirmOther.status).toBe(404);

    // Non-existent session id
    const notFoundGet = await requestJson(app, `/api/v1/diagnostic/sessions/${fakeId}`, {
      token: customerA.token,
    });
    expect(notFoundGet.status).toBe(404);
  });

  it('pre-populates slots from BusinessProfile + BusinessSystem + uploaded S3 ТЗ document and NEVER re-asks known facts', async () => {
    const customer = await login(app, 'customer', DEMO_CUSTOMER.email, DEMO_CUSTOMER.password);

    // Ensure profile has employeeRange and IT systems set
    const adaptiveRes = await requestJson(app, '/api/v1/business-profile/me/adaptive-context', {
      method: 'PATCH',
      token: customer.token,
      body: {
        employeeRange: '51-200',
        locationsCount: 3,
        systems: [
          { name: '1С:ERP', category: 'ERP', usageStatus: 'active', purpose: 'Учёт и первичка' },
          { name: 'Диадок', category: 'edo', usageStatus: 'active', purpose: 'ЭДО' },
        ],
      },
    });
    expect(adaptiveRes.status).toBe(200);

    // Upload an S3 ТЗ document mentioning volume and 152-ФЗ
    const tzDoc = await uploadTextDocument(
      app,
      customer.token,
      'tz-reconciliation.txt',
      'Техническое задание: сверка накладных ТТН и счетов от перевозчиков с 1С ERP. Поток около 1200 накладных в неделю. Действуют строгие требования 152-ФЗ и локальный контур.',
    );

    const startRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      token: customer.token,
      body: {
        requestType: 'knows_problem',
        rawQuery:
          'Бухгалтерия тратит слишком много времени на ручную сверку сканов ТТН и счетов с 1С',
        documentIds: [tzDoc.id],
      },
    });
    expect(startRes.status).toBe(201);
    let session = DiagnosticSessionSchema.parse(await startRes.json());

    // Pre-populated slots from BusinessProfile, BusinessSystem, and S3 document
    expect(session.prepopulatedSlotKeys).toContain('scale_employee_range');
    expect(session.prepopulatedSlotKeys).toContain('current_it_systems');
    expect(session.prepopulatedSlotKeys).toContain('supporting_spec_upload');
    expect(session.prepopulatedSlotKeys).toContain('process_volume');
    expect(session.attachedDocumentIds).toEqual([tzDoc.id]);
    expect(session.facts.some((f) => f.source === 'business_profile')).toBe(true);
    expect(session.facts.some((f) => f.source === 'document')).toBe(true);
    expect(session.result).toBeNull();

    const askedSlotKeys: string[] = [];
    while (session.status === 'questioning' && session.currentQuestion) {
      const q = session.currentQuestion;
      askedSlotKeys.push(q.slotKey);

      const payload: Record<string, unknown> = {
        questionId: q.id,
        answerFormat: q.answerFormat,
      };

      if (q.answerFormat === 'single_choice') {
        payload.selectedOptionIds = [q.options[0]?.id ?? 'unstructured_scans_pdf'];
      } else if (q.answerFormat === 'yes_no_unknown') {
        payload.yesNoValue = 'yes';
      } else if (q.answerFormat === 'free_text') {
        payload.textValue = 'Поставщики присылают разные сканы и фото ТТН, позиции не бьются с 1С.';
      } else if (q.answerFormat === 'number_or_range') {
        payload.numberValue = 1200;
      } else if (q.answerFormat === 'multi_choice') {
        payload.selectedOptionIds = [q.options[0]?.id ?? '1c_erp'];
      } else if (q.answerFormat === 'file_upload') {
        payload.skipped = true;
      }

      const ansRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/answers`, {
        method: 'POST',
        token: customer.token,
        body: payload,
      });
      expect(ansRes.status).toBe(200);
      session = DiagnosticSessionSchema.parse(await ansRes.json());
      expect(session.result).toBeNull();
    }

    // Must NEVER re-ask already known slots!
    expect(askedSlotKeys).not.toContain('scale_employee_range');
    expect(askedSlotKeys).not.toContain('current_it_systems');
    expect(askedSlotKeys).not.toContain('supporting_spec_upload');
    expect(askedSlotKeys).not.toContain('process_volume');
    expect(session.status).toBe('awaiting_confirmation');
    expect(session.result).toBeNull();
  });

  it('exercises all 6 answer formats, enforces Problem Confirmation Gate (correct -> confirm), produces 10-block taskCard, and syncs BusinessProfile/Request/History', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'full-flow@example.ru',
      'ООО Скан-Документ Логистика',
    );

    // Upload a doc to attach during the file_upload turn
    const sampleDoc = await uploadTextDocument(
      app,
      customer.token,
      'sample-invoice-reglament.txt',
      'Регламент сверки транспортных накладных ТТН и счетов с 1С УТ. Ошибки ведут к задержке закрытия рейсов.',
      'process_doc',
    );

    const startRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      token: customer.token,
      body: {
        requestType: 'knows_problem',
        rawQuery:
          'Задерживаем закрытие рейсов из-за ручной сверки сканов накладных ТТН и счетов от контрагентов',
      },
    });
    expect(startRes.status).toBe(201);
    let session = DiagnosticSessionSchema.parse(await startRes.json());

    expect(session.status).toBe('questioning');
    expect(session.result).toBeNull();
    expect(session.symptoms.length).toBeGreaterThan(0);
    expect(session.hypotheses.length).toBeGreaterThan(0);

    // Calling confirm too early must return 409
    const earlyConfirm = await requestJson(
      app,
      `/api/v1/diagnostic/sessions/${session.id}/confirm`,
      {
        method: 'POST',
        token: customer.token,
        body: { decision: 'confirm' },
      },
    );
    expect(earlyConfirm.status).toBe(409);

    const formatsAnswered = new Set<string>();
    while (session.status === 'questioning' && session.currentQuestion) {
      const q = session.currentQuestion;
      formatsAnswered.add(q.answerFormat);

      const body: Record<string, unknown> = {
        questionId: q.id,
        answerFormat: q.answerFormat,
      };

      switch (q.answerFormat) {
        case 'single_choice':
          body.selectedOptionIds = [
            q.slotKey === 'document_format_type'
              ? 'unstructured_scans_pdf'
              : (q.options[0]?.id ?? ''),
          ];
          break;
        case 'yes_no_unknown':
          body.yesNoValue = 'yes';
          break;
        case 'number_or_range':
          body.rangeMin = 600;
          body.rangeMax = 900;
          break;
        case 'multi_choice':
          body.selectedOptionIds =
            q.slotKey === 'current_it_systems' ? ['1c_erp', 'email_edo'] : [q.options[0]?.id ?? ''];
          break;
        case 'free_text':
          body.textValue =
            'Бухгалтеры сверяют номенклатуру из разнородных PDF-сканов вручную и часто ошибаются в суммах НДС.';
          break;
        case 'file_upload':
          body.documentIds = [sampleDoc.id];
          break;
      }

      const ansRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/answers`, {
        method: 'POST',
        token: customer.token,
        body,
      });
      expect(ansRes.status).toBe(200);
      session = DiagnosticSessionSchema.parse(await ansRes.json());
      // Strict gate invariant: result is ALWAYS null until confirmed
      expect(session.result).toBeNull();
    }

    // Verify all 6 answer formats were reached and accepted cleanly
    expect(formatsAnswered.has('single_choice')).toBe(true);
    expect(formatsAnswered.has('yes_no_unknown')).toBe(true);
    expect(formatsAnswered.has('number_or_range')).toBe(true);
    expect(formatsAnswered.has('multi_choice')).toBe(true);
    expect(formatsAnswered.has('free_text')).toBe(true);
    expect(formatsAnswered.has('file_upload')).toBe(true);

    expect(session.status).toBe('awaiting_confirmation');
    expect(session.currentQuestion).toBeNull();
    expect(session.problemProposal).not.toBeNull();
    expect(session.problemProposal?.revision).toBe(1);
    expect(session.result).toBeNull();

    // Test decision: 'correct'
    const correctionText =
      'Важно подчеркнуть, что основная потеря — штрафы за просрочку закрытия актов и ручной разбор сканов ТТН';
    const correctRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/confirm`, {
      method: 'POST',
      token: customer.token,
      body: {
        decision: 'correct',
        correctionNote: correctionText,
      },
    });
    expect(correctRes.status).toBe(200);
    session = DiagnosticSessionSchema.parse(await correctRes.json());
    expect(session.status).toBe('awaiting_confirmation');
    expect(session.problemProposal?.revision).toBe(2);
    expect(session.problemProposal?.correctionFeedbackHistory).toContain(correctionText);
    expect(session.result).toBeNull();

    // Test decision: 'confirm'
    const confirmRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/confirm`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'confirm' },
    });
    expect(confirmRes.status).toBe(200);
    session = DiagnosticSessionSchema.parse(await confirmRes.json());
    expect(session.status).toBe('completed');
    expect(session.currentQuestion).toBeNull();
    expect(session.result).not.toBeNull();
    if (!session.result) {
      throw new Error('Expected completed diagnostic result');
    }

    // Verify all 10 blocks of taskCard
    const taskCard = session.result.taskCard;
    expect(taskCard.originalUserQuery.length).toBeGreaterThan(5);
    expect(taskCard.confirmedProblem.length).toBeGreaterThan(10);
    expect(taskCard.affectedProcesses.length).toBe(3);
    expect(taskCard.symptoms.length).toBeGreaterThan(0);
    expect(taskCard.identifiedFacts.length).toBeGreaterThan(0);
    expect(taskCard.rootCauses.length).toBeGreaterThan(0);
    expect(taskCard.businessConsequences.length).toBeGreaterThan(0);
    expect(taskCard.desiredOutcome.length).toBeGreaterThan(5);
    expect(taskCard.knownConstraints.length).toBeGreaterThan(0);
    expect(taskCard.missingInformation.length).toBeGreaterThan(0);

    // Case B (Unstructured scanned ТТН/invoices -> AI IS genuinely needed!)
    const aiAssessment = session.result.aiAssessment;
    expect(aiAssessment.isAiNeeded).toBe(true);
    expect(['combined_solution', 'ai_solution']).toContain(aiAssessment.recommendedApproach);
    expect(aiAssessment.simplerAlternative).not.toBeNull();

    // Verify BusinessProfile / BusinessRequest / BusinessSystem / InteractionHistory sync
    const wsRes = await requestJson(app, '/api/v1/business-profile/me', {
      token: customer.token,
    });
    expect(wsRes.status).toBe(200);
    const workspace = BusinessWorkspaceResponseSchema.parse(await wsRes.json());

    const linkedRequest = workspace.requests.find((r) => r.id === session.businessRequestId);
    expect(linkedRequest).toBeDefined();
    expect(linkedRequest?.status).toBe('solution_matched');
    expect(linkedRequest?.identifiedProblem).toBeTruthy();
    expect(linkedRequest?.rootCauses).toBeTruthy();
    expect(linkedRequest?.desiredOutcome).toBeTruthy();
    expect(linkedRequest?.diagnosticSummary).toBeTruthy();
    expect(linkedRequest?.recommendedSolution).toBeTruthy();

    // Newly discovered IT systems synced to BusinessSystem
    expect(workspace.systems.length).toBeGreaterThanOrEqual(2);

    // Interaction history contains full diagnostic trail
    const actionTypes = workspace.recentInteractions.map((i) => i.actionType);
    expect(actionTypes).toContain('diagnostic_started');
    expect(actionTypes).toContain('diagnostic_answer_recorded');
    expect(actionTypes).toContain('diagnostic_problem_corrected');
    expect(actionTypes).toContain('diagnostic_problem_confirmed');
    expect(actionTypes).toContain('diagnostic_completed');

    // List sessions endpoint returns completed summary
    const listRes = await requestJson(
      app,
      `/api/v1/diagnostic/sessions?businessRequestId=${session.businessRequestId}`,
      { token: customer.token },
    );
    expect(listRes.status).toBe(200);
    const listed = ListDiagnosticSessionsResponseSchema.parse(await listRes.json());
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]?.status).toBe('completed');
    expect(listed.sessions[0]?.isAiNeeded).toBe(true);
    expect(listed.sessions[0]?.recommendedApproach).toBe(aiAssessment.recommendedApproach);
  });

  it('anti-hype AI-Necessity Matrix: recommends non-AI system_integration for structured Telegram -> amoCRM lead copy even under knows_solution "хотим ИИ-бота"', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'antihype@example.ru',
      'ООО Прямые Продажи',
    );

    const startRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      token: customer.token,
      body: {
        requestType: 'knows_solution',
        rawQuery:
          'Хотим внедрить ИИ-бота для переноса структурированных заявок с формы и Telegram в amoCRM',
      },
    });
    expect(startRes.status).toBe(201);
    let session: DiagnosticSession = DiagnosticSessionSchema.parse(await startRes.json());

    while (session.status === 'questioning' && session.currentQuestion) {
      const q = session.currentQuestion;
      const body: Record<string, unknown> = {
        questionId: q.id,
        answerFormat: q.answerFormat,
      };

      if (q.slotKey === 'underlying_pain_symptom') {
        body.selectedOptionIds = ['manual_copy_between_systems'];
      } else if (q.slotKey === 'lead_loss_stage') {
        body.selectedOptionIds = ['channel_to_crm_transfer'];
      } else if (q.slotKey === 'input_data_structure') {
        body.selectedOptionIds = ['structured_fields'];
      } else if (q.slotKey === 'system_integration_gap') {
        body.yesNoValue = 'yes';
      } else if (q.slotKey === 'process_volume') {
        body.numberValue = 250;
      } else if (q.slotKey === 'current_it_systems') {
        body.selectedOptionIds = ['crm_amo_bitrix', 'messengers'];
      } else if (q.answerFormat === 'single_choice') {
        body.selectedOptionIds = [q.options[0]?.id ?? ''];
      } else if (q.answerFormat === 'multi_choice') {
        body.selectedOptionIds = [q.options[0]?.id ?? ''];
      } else if (q.answerFormat === 'yes_no_unknown') {
        body.yesNoValue = 'yes';
      } else if (q.answerFormat === 'number_or_range') {
        body.numberValue = 250;
      } else {
        body.skipped = true;
      }

      const ansRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/answers`, {
        method: 'POST',
        token: customer.token,
        body,
      });
      expect(ansRes.status).toBe(200);
      session = DiagnosticSessionSchema.parse(await ansRes.json());
      expect(session.result).toBeNull();
    }

    expect(session.status).toBe('awaiting_confirmation');

    const confirmRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/confirm`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'confirm' },
    });
    expect(confirmRes.status).toBe(200);
    session = DiagnosticSessionSchema.parse(await confirmRes.json());

    expect(session.status).toBe('completed');
    expect(session.result).not.toBeNull();
    if (!session.result) {
      throw new Error('Expected completed diagnostic result');
    }

    const assessment = session.result.aiAssessment;
    expect(assessment.isAiNeeded).toBe(false);
    expect(assessment.aiSuitabilityVerdict).toBe('not_needed');
    expect(['system_integration', 'existing_software_config', 'algorithmic_automation']).toContain(
      assessment.recommendedApproach,
    );
  });

  it('anti-hype AI-Necessity Matrix: recommends no_implementation_needed when volume is tiny or no real pain exists', async () => {
    const customer = await registerCustomerWithProfile(
      app,
      'low-volume@example.ru',
      'ИП Малый Поток',
    );

    const startRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
      method: 'POST',
      token: customer.token,
      body: {
        requestType: 'knows_solution',
        rawQuery: 'Хочу внедрить ChatGPT-ассистента просто попробовать на будущее',
      },
    });
    expect(startRes.status).toBe(201);
    let session = DiagnosticSessionSchema.parse(await startRes.json());

    while (session.status === 'questioning' && session.currentQuestion) {
      const q = session.currentQuestion;
      const body: Record<string, unknown> = {
        questionId: q.id,
        answerFormat: q.answerFormat,
      };

      if (q.slotKey === 'underlying_pain_symptom') {
        body.selectedOptionIds = ['no_clear_pain_exploration'];
      } else if (q.slotKey === 'input_data_structure') {
        body.selectedOptionIds = ['structured_fields'];
      } else if (q.slotKey === 'system_integration_gap') {
        body.yesNoValue = 'no';
      } else if (q.slotKey === 'process_volume') {
        body.numberValue = 5;
      } else if (q.slotKey === 'current_it_systems') {
        body.selectedOptionIds = ['excel_sheets'];
      } else if (q.answerFormat === 'single_choice') {
        body.selectedOptionIds = [q.options[0]?.id ?? ''];
      } else if (q.answerFormat === 'yes_no_unknown') {
        body.yesNoValue = 'no';
      } else {
        body.skipped = true;
      }

      const ansRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/answers`, {
        method: 'POST',
        token: customer.token,
        body,
      });
      expect(ansRes.status).toBe(200);
      session = DiagnosticSessionSchema.parse(await ansRes.json());
    }

    const confirmRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/confirm`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'confirm' },
    });
    expect(confirmRes.status).toBe(200);
    session = DiagnosticSessionSchema.parse(await confirmRes.json());

    expect(session.result?.aiAssessment.isAiNeeded).toBe(false);
    expect(session.result?.aiAssessment.recommendedApproach).toBe('no_implementation_needed');
  });
});

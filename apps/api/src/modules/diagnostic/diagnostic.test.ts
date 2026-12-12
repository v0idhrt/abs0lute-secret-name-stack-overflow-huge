import { createApp } from '@api/app';
import {
  type MatchingInvalidationSignal,
  subscribeMatchingInvalidation,
} from '@api/core/matching-invalidation';
import { resetAuthRepository } from '@api/modules/auth';
import {
  resetBusinessProfileRepository,
  resetDeepSearchQuotaForTests,
} from '@api/modules/business-profile';
import {
  applyExpertConclusionToDiagnosticSession,
  resetDiagnosticRepository,
} from '@api/modules/diagnostic';
import { DEMO_CONTRACTOR_ID, resetMatchingRepository } from '@api/modules/matching';
import {
  AuthSessionResponseSchema,
  BusinessDocumentSchema,
  BusinessWorkspaceResponseSchema,
  CreateFastTrackProjectResponseSchema,
  type DiagnosticSession,
  DiagnosticSessionSchema,
  isExpertVerificationBadgeActive,
  LaunchFastTrackCollaborationResponseSchema,
  ListDiagnosticSessionsResponseSchema,
} from '@app/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { detectPainClusters } from './diagnostic.engine';
import { computeDeterministicRagEmbedding, RAG_SEED_CASES } from './knowledge-base/rag-cases';
import { estimateMarketBudgetRange } from './solution-suitability';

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
    resetMatchingRepository();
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
  const base = '/api/v1/diagnostic/sessions';
  const novel =
    'Вакуумная печь спекания керамики теряет температуру при обжиге деталей ООО УникальныйЗаказчик';
  const invoices = 'Бухгалтер вручную вводит сканы PDF счетов и накладных в 1С';
  const leads = 'Теряем заявки и лиды при ручном переносе из Telegram в amoCRM';

  async function start(token: string, rawQuery: string, requestType = 'knows_problem') {
    const res = await requestJson(app, base, {
      token,
      method: 'POST',
      body: { rawQuery, requestType },
    });
    expect(res.status).toBe(201);
    return DiagnosticSessionSchema.parse(await res.json());
  }

  async function change(token: string, id: string, path: string, body: unknown) {
    const res = await requestJson(app, `${base}/${id}/${path}`, {
      token,
      method: path === 'note' || path === 'confirmation-draft' ? 'PATCH' : 'POST',
      body,
    });
    expect(res.status).toBe(200);
    return DiagnosticSessionSchema.parse(await res.json());
  }

  async function answerAll(token: string, initial: DiagnosticSession, volume = 100) {
    let session = initial;
    while (session.currentQuestion) {
      expect(session.turns.length).toBeLessThan(10);
      const q = session.currentQuestion;
      const values = {
        single_choice: { selectedOptionIds: [q.options[0]?.id] },
        multi_choice: { selectedOptionIds: [q.options[0]?.id] },
        number_or_range: { numberValue: volume },
        yes_no_unknown: { yesNoValue: 'no' },
        free_text: { textValue: 'Повторяющиеся ошибки на этапе проверки результата' },
        file_upload: { skipped: true },
      };
      session = await change(token, session.id, 'answers', {
        questionId: q.id,
        answerFormat: q.answerFormat,
        ...values[q.answerFormat],
      });
    }
    expect(session.status).toBe('awaiting_confirmation');
    return session;
  }

  async function workspaceFor(token: string) {
    return BusinessWorkspaceResponseSchema.parse(
      await (await requestJson(app, '/api/v1/business-profile/me', { token })).json(),
    );
  }

  it('combines Stage 3 descriptions and existing fields without asking for known facts again', async () => {
    const { token } = await registerCustomerWithProfile(app, 'context@example.ru', 'ООО Контекст');
    const businessDescription =
      'Логистика, 40 сотрудников, используем amoCRM. Вручную переносим заявки, возникают ошибки.';
    const onboard = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token,
      body: { customerTrack: 'knows_problem', businessDescription, initialQuery: leads },
    });
    const workspace = BusinessWorkspaceResponseSchema.parse(await onboard.json());
    expect(workspace.profile?.companyName).toBe('ООО Контекст');
    expect(workspace.profile?.businessDescription).toMatchObject({
      value: businessDescription,
      source: 'user_input',
      status: 'confirmed',
    });
    const response = await requestJson(app, base, {
      method: 'POST',
      token,
      body: {
        rawQuery: leads,
        requestType: 'knows_problem',
        businessDescription: 'Обрабатываем 350 заявок в неделю через Битрикс24.',
        businessRequestId: workspace.requests[0]?.id,
      },
    });
    const initial = DiagnosticSessionSchema.parse(await response.json());
    const known = [
      'business_industry',
      'scale_employee_range',
      'current_it_systems',
      'process_volume',
    ];
    for (const key of known) expect(initial.prepopulatedSlotKeys).toContain(key);
    expect(initial.facts.find((f) => f.key === 'process_volume')?.value).toContain('350');
    expect(initial.facts.find((f) => f.key === 'current_it_systems')?.value).toContain('Битрикс24');
    expect(initial.symptoms.some((s) => s.source === 'business_profile')).toBe(true);
    const draft = await answerAll(token, initial);
    expect(draft.turns.some((turn) => known.includes(turn.question.slotKey))).toBe(false);
    expect((await workspaceFor(token)).profile?.employeeRange).toBe('11-50');
    expect(draft.problemProposal).toMatchObject({
      desiredTimeline: '1_2_months',
      definedBudgetRub: null,
    });
    const corrected = await change(token, draft.id, 'confirm', {
      decision: 'correct',
      correctionNote: 'Нужен локальный контур по 152-ФЗ',
    });
    expect(corrected.problemProposal?.revision).toBe(2);
    expect(corrected.problemProposal?.estimatedBudgetRange?.maxRub).toBeGreaterThan(
      draft.problemProposal?.estimatedBudgetRange?.maxRub ?? 0,
    );
    expect(corrected.problemProposal?.approachRationale).toBeTruthy();
  });

  it('recalculates both blocks, generates read-only specifications and keeps approval scoped to one version', async () => {
    const { token } = await registerCustomerWithProfile(app, 'spec@example.ru', 'ООО Спецификация');
    const draft = await answerAll(token, await start(token, invoices));
    const { id } = draft;
    const first = draft.problemProposal;
    expect(first?.proposedSolution).toBeTruthy();
    expect(first?.aiSuitabilityVerdict).toBeTruthy();
    expect(typeof first?.isAiNeeded).toBe('boolean');
    const edits = {
      companyName: 'ООО Новый контур',
      website: 'https://example.org',
      industry: 'Логистика',
      businessDescription: 'Перевозка грузов',
      employeeRange: '1000+',
      activities: ['Грузоперевозки'],
      systems: [
        { name: 'Моя ERP', category: 'ERP' },
        { name: 'Воронка', category: 'CRM' },
      ],
      problemStatement: 'Счета теряются при приёме груза',
      primaryCauses: ['Не определён ответственный'],
      expectedOutcome: 'Сократить время сверки до часа',
      desiredTimeline: '3_4_months',
      definedBudgetRub: 700000,
    };
    const updated = await change(token, id, 'confirmation-draft', edits);
    expect(updated.status).toBe('awaiting_confirmation');
    expect(updated.result).toBeNull();
    expect(updated.problemProposal).toMatchObject({
      revision: 2,
      problemStatement: edits.problemStatement,
      primaryCauses: [{ title: edits.primaryCauses[0] }],
      expectedOutcome: edits.expectedOutcome,
      desiredTimeline: edits.desiredTimeline,
      definedBudgetRub: 700000,
    });
    expect(updated.problemProposal?.estimatedBudgetRange?.maxRub).toBeGreaterThan(
      first?.estimatedBudgetRange?.maxRub ?? 0,
    );
    expect(updated.facts.find((f) => f.key === 'current_it_systems')?.value).toBe(
      'Моя ERP, Воронка',
    );
    const workspace = await workspaceFor(token);
    expect(workspace.profile).toMatchObject({
      companyName: edits.companyName,
      employeeRange: '1000+',
      industry: { value: edits.industry, status: 'confirmed' },
      businessDescription: { value: edits.businessDescription },
      activities: { value: edits.activities },
      website: 'https://example.org/',
    });
    expect(workspace.systems).toHaveLength(2);
    expect(workspace.systems.every((item) => item.usageStatus === 'active')).toBe(true);
    const refreshed = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
      method: 'POST',
      token,
      body: { customerTrack: 'knows_problem', initialQuery: 'Нужна новая сверка документов' },
    });
    const refreshedProfile = BusinessWorkspaceResponseSchema.parse(await refreshed.json()).profile;
    expect(refreshedProfile?.industry).toEqual(workspace.profile?.industry);
    expect(refreshedProfile?.businessDescription).toEqual(workspace.profile?.businessDescription);
    expect(refreshedProfile?.activities).toEqual(workspace.profile?.activities);
    const completed = await change(token, id, 'confirm', {
      decision: 'confirm',
      desiredTimeline: '6_plus_months',
      definedBudgetRub: null,
    });
    const spec = completed.result?.technicalSpec;
    expect(spec).toMatchObject({
      version: 1,
      approvedAt: null,
      recommendedApproach: updated.problemProposal?.proposedSolution,
      isAiNeeded: updated.problemProposal?.isAiNeeded,
      estimatedBudgetRange: updated.problemProposal?.estimatedBudgetRange,
      desiredTimeline: '6_plus_months',
      definedBudgetRub: null,
    });
    expect(spec?.sections).toHaveLength(7);
    expect(spec?.sections.every((section) => section.content.length > 0)).toBe(true);
    const text = spec?.sections.map((section) => section.content).join(' ');
    for (const value of [
      edits.companyName,
      edits.problemStatement,
      edits.primaryCauses[0],
      edits.expectedOutcome,
      'Моя ERP',
    ])
      expect(text).toContain(value);
    const approved = await change(token, id, 'approve-tz', {
      customerNote: 'Позвонить утром',
      desiredTimeline: '1_2_months',
      definedBudgetRub: 0,
      sections: [],
      title: 'Заменить ТЗ',
    });
    expect(approved.result?.technicalSpec?.approvedAt).toBeTruthy();
    expect(approved.result?.technicalSpec?.sections.slice(0, 6)).toEqual(
      spec?.sections.slice(0, 6),
    );
    expect(approved.result?.technicalSpec).toMatchObject({
      title: spec?.title,
      definedBudgetRub: 0,
      desiredTimeline: '1_2_months',
    });
    expect(approved.result?.customerNote).toBe('Позвонить утром');
    const after = await workspaceFor(token);
    expect(after.requests.find((item) => item.id === draft.businessRequestId)?.status).toBe(
      'solution_matched',
    );
    expect(after.recentInteractions.some((i) => i.actionType === 'tz_approved')).toBe(true);
    expect(
      (
        await requestJson(app, `${base}/${id}/confirmation-draft`, {
          token,
          method: 'PATCH',
          body: { companyName: 'Лишние правки' },
        })
      ).status,
    ).toBe(409);
    const reopened = await change(token, id, 'reopen-confirmation', undefined);
    expect(reopened.status).toBe('awaiting_confirmation');
    expect(reopened.result).toBeNull();
    expect(reopened.problemProposal).toEqual(approved.problemProposal);
    const second = await change(token, id, 'confirmation-draft', {
      systems: [],
      employeeRange: null,
      website: null,
      definedBudgetRub: null,
      expectedOutcome: 'Сверять за пять минут',
    });
    expect(second.problemProposal?.revision).toBe(3);
    expect(second.problemProposal?.problemStatement).toBe(edits.problemStatement);
    expect(second.facts.some((f) => f.key === 'current_it_systems')).toBe(false);
    expect((await workspaceFor(token)).systems).toHaveLength(0);
    const regenerated = await change(token, id, 'confirm', { decision: 'confirm' });
    expect(regenerated.result?.technicalSpec).toMatchObject({
      version: 2,
      approvedAt: null,
      definedBudgetRub: null,
      desiredTimeline: '1_2_months',
    });
    expect(regenerated.result?.technicalSpec?.executiveSummary).toContain('Сверять за пять минут');
    expect(regenerated.result?.customerNote).toBe('Позвонить утром');
  });

  it('changes the approach and AI verdict when the user replaces scans with structured input', async () => {
    const { token } = await registerCustomerWithProfile(
      app,
      'recalculation@example.ru',
      'ООО Сверка',
    );
    const draft = await answerAll(token, await start(token, invoices));
    expect(draft.problemProposal?.isAiNeeded).toBe(true);
    const revised = await change(token, draft.id, 'confirmation-draft', {
      problemStatement: 'Переносим поля из XML по API в учётную систему',
      primaryCauses: ['Нет прямого обмена между системами'],
    });
    expect(revised.problemProposal).toMatchObject({
      proposedSolution: 'system_integration',
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
    });
    expect(revised.problemProposal?.approachRationale).not.toBe(
      draft.problemProposal?.approachRationale,
    );
    const done = await change(token, draft.id, 'confirm', { decision: 'confirm' });
    expect(done.result?.technicalSpec).toMatchObject({
      recommendedApproach: 'system_integration',
      isAiNeeded: false,
    });
  });

  it('validates ownership, stage and profile edits before modifying a draft', async () => {
    const { token } = await registerCustomerWithProfile(app, 'guard@example.ru', 'ООО Проверка');
    const other = await registerCustomerWithProfile(app, 'unrelated@example.ru', 'ООО Другая');
    const executor = await login(app, 'executor', DEMO_EXECUTOR.email, DEMO_EXECUTOR.password);
    const session = await start(token, invoices);
    for (const path of ['confirmation-draft', 'approve-tz', 'reopen-confirmation']) {
      const method = path === 'confirmation-draft' ? 'PATCH' : 'POST';
      const endpoint = `${base}/${session.id}/${path}`;
      const body = { companyName: 'Изменено' };
      for (const [bearer, status] of [
        [undefined, 401],
        [executor.token, 403],
        [other.token, 404],
        [token, 409],
      ] as const) {
        expect((await requestJson(app, endpoint, { method, token: bearer, body })).status).toBe(
          status,
        );
      }
    }
    await answerAll(token, session);
    for (const body of [
      { website: 'http://127.0.0.1', companyName: 'Изменено' },
      { definedBudgetRub: -1 },
    ]) {
      expect(
        (
          await requestJson(app, `${base}/${session.id}/confirmation-draft`, {
            token,
            method: 'PATCH',
            body,
          })
        ).status,
      ).toBe(400);
    }
    expect((await workspaceFor(token)).profile?.companyName).toBe('ООО Проверка');
  });

  it('adjusts the RUB estimate for each independent cost driver', () => {
    const baseInput = {
      approach: 'system_integration',
      complexity: 'medium',
      employeeRange: '11-50',
      systemsCount: 1,
      hasOnPremConstraint: false,
    } as const;
    const baseline = estimateMarketBudgetRange(baseInput);
    for (const update of [
      { approach: 'combined_solution' },
      { complexity: 'high' },
      { employeeRange: '501-1000' },
      { systemsCount: 4 },
      { hasOnPremConstraint: true },
    ] as const) {
      const estimate = estimateMarketBudgetRange({ ...baseInput, ...update });
      expect(estimate.minRub).toBeGreaterThan(baseline.minRub);
      expect(estimate.maxRub).toBeGreaterThan(estimate.minRub);
      expect(estimate.formattedLabel).toContain('₽');
    }
  });

  it('orders knockout before enrichment, retaining detail for low-volume unstructured scans', async () => {
    const { token } = await registerCustomerWithProfile(app, 'phases@example.ru', 'Фазы');
    const session = await answerAll(token, await start(token, invoices), 5);
    // The initial request already names 1С, so the IT systems question is skipped.
    expect(session.prepopulatedSlotKeys).toContain('current_it_systems');
    expect(session.turns.some((t) => t.question.slotKey === 'current_it_systems')).toBe(false);
    expect(session.turns.map((t) => t.question.phase)).toEqual([
      'knockout',
      'knockout',
      'knockout',
      'enrichment',
      'enrichment',
    ]);
    expect(session.turns.slice(0, 3).map((t) => t.question.slotKey)).toEqual([
      'document_format_type',
      'system_integration_gap',
      'process_volume',
    ]);
    const small = await answerAll(token, await start(token, novel), 14);
    expect(small.turns.at(-1)?.question.slotKey).toBe('process_volume');
    expect(small.turns.every((turn) => turn.question.phase === 'knockout')).toBe(true);
    expect(small.problemProposal).not.toBeNull();

    const trial = await start(
      token,
      'Хочу внедрить ChatGPT-ассистента просто попробовать на будущее',
      'knows_solution',
    );
    expect(trial.currentQuestion?.slotKey).toBe('underlying_pain_symptom');
    const early = await change(token, trial.id, 'answers', {
      questionId: trial.currentQuestion?.id,
      answerFormat: 'single_choice',
      selectedOptionIds: ['no_clear_pain_exploration'],
    });
    expect(early.status).toBe('awaiting_confirmation');
    expect(early.currentQuestion).toBeNull();
    expect(early.turns).toHaveLength(1);
  });

  it('distinguishes clauses from lists of tools and groups repeated problems', () => {
    for (const separator of [
      ';',
      '\n',
      '. ',
      ', а также ',
      ', а ещё ',
      ', а еще ',
      ' плюс ',
      ' кроме того ',
      ' вдобавок ',
      ' и ещё ',
      ' и еще ',
    ]) {
      const pains = detectPainClusters('knows_problem', [leads, invoices, leads].join(separator));
      expect(pains.map((pain) => pain.scenarioId)).toEqual([
        'lead_intake_and_crm_sync',
        'document_and_invoice_reconciliation',
      ]);
    }
    expect(
      detectPainClusters('knows_problem', 'Нужна сверка счетов из 1С, CRM и Excel'),
    ).toHaveLength(1);
  });

  it('focuses a mixed request and saves each remaining pain once as an owned draft', async () => {
    const { token } = await registerCustomerWithProfile(
      app,
      'focus@example.ru',
      'Смешанный запрос',
    );
    const rawQuery = `${leads}; ${invoices}, а ещё на складе расходятся остатки WMS`;
    const session = await start(token, rawQuery);
    expect(session.detectedPains).toHaveLength(3);
    const invalid = await requestJson(app, `${base}/${session.id}/focus-pain`, {
      method: 'POST',
      token,
      body: { primaryPainId: 'missing' },
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    const pain = session.detectedPains?.find(
      (p) => p.scenarioId === 'document_and_invoice_reconciliation',
    );
    expect(pain?.fragment).toBe(invoices);
    const primaryPainId = pain?.id;
    const first = await change(token, session.id, 'focus-pain', {
      primaryPainId,
      saveOthersAsDraftRequests: false,
    });
    expect(first.focusedPainId).toBe(primaryPainId);
    expect(first.classification.businessFunctionL0).toBe('finance_and_documents');
    expect(first.currentQuestion?.slotKey).toBe('document_format_type');
    expect(first.activeScenarios[0]?.id).toBe(pain?.scenarioId);
    expect(first.hypotheses.every((h) => h.scenarioId === pain?.scenarioId)).toBe(true);
    expect(first.ragRetrieval?.matches[0]?.id).toBe('invoice-ocr');
    expect(first.deferredRequestIds).toEqual([]);
    const second = await change(token, session.id, 'focus-pain', { primaryPainId });
    const repeated = await change(token, session.id, 'focus-pain', { primaryPainId });
    expect(repeated.deferredRequestIds).toEqual(second.deferredRequestIds);
    expect(repeated.deferredRequestIds).toHaveLength(2);
    const workspace = BusinessWorkspaceResponseSchema.parse(
      await (await requestJson(app, '/api/v1/business-profile/me', { token })).json(),
    );
    const drafts = workspace.requests.filter((r) => r.status === 'draft');
    expect(drafts.map((r) => r.id).sort()).toEqual(second.deferredRequestIds?.sort());
    expect(drafts.map((r) => r.rawQuery)).toEqual(
      expect.arrayContaining([leads, 'на складе расходятся остатки WMS']),
    );
    const proposal = await answerAll(token, repeated);
    const completed = await change(token, proposal.id, 'confirm', { decision: 'confirm' });
    expect(completed.result?.taskCard.originalUserQuery).toBe(invoices);
    expect(completed.rawQuery).toBe(rawQuery);
  });

  it('retrieves both integration and AI cases with normalized deterministic vectors', async () => {
    const { token } = await registerCustomerWithProfile(app, 'matches@example.ru', 'Совпадения');
    expect(RAG_SEED_CASES.length).toBeGreaterThanOrEqual(12);
    for (const query of [leads, invoices, novel]) {
      const vector = computeDeterministicRagEmbedding(query);
      expect(vector).toHaveLength(64);
      expect(Math.hypot(...vector)).toBeCloseTo(1);
      expect(computeDeterministicRagEmbedding(query)).toEqual(vector);
    }
    for (const [query, id, ai] of [
      [leads, 'lead-sync', false],
      [invoices, 'invoice-ocr', true],
      ['Ответы поддержки на типовые тикеты по базе знаний Confluence', 'support-rag', true],
      ['Счета и УПД из ЭДО Диадок в XML надо переносить в 1С', 'edo', false],
    ] as const) {
      const session = await start(token, query);
      expect(session.detectedPains?.length).toBeLessThanOrEqual(1);
      expect(['strong', 'partial']).toContain(session.ragRetrieval?.coverage);
      expect(session.ragRetrieval?.matches[0]).toMatchObject({ id, isAiNeeded: ai });
      expect(session.ragRetrieval?.expertReviewRecommended).toBe(false);
    }
  });

  it('persists notes through confirmation, clearing and review of an existing task card', async () => {
    const { token } = await registerCustomerWithProfile(app, 'notes@example.ru', 'Примечание');
    const proposal = await answerAll(token, await start(token, leads));
    const id = proposal.id;
    const confirmed = await change(token, id, 'confirm', {
      decision: 'confirm',
      customerNote: '  Без простоя  ',
    });
    expect(confirmed.result?.customerNote).toBe('Без простоя');
    const patched = await change(token, id, 'note', { customerNote: '  Вечерний запуск ' });
    expect(patched.result?.customerNote).toBe('Вечерний запуск');
    const cleared = await change(token, id, 'note', { customerNote: '  ' });
    expect(cleared.result?.customerNote).toBeNull();
    const pending = await change(token, id, 'expert-review', { triggerReason: 'manual' });
    expect(pending.expertReview?.triggerReason).toBe('manual');
    const reviewed = await change(token, id, 'expert-review/resolve', {
      recommendedApproachOverride: 'ai_solution',
      customerNote: 'Пилот',
      expertName: 'Архитектор',
    });
    expect(reviewed.result?.completedAt).toBe(confirmed.result?.completedAt);
    expect(reviewed.result?.aiAssessment).toMatchObject({
      recommendedApproach: 'ai_solution',
      isAiNeeded: true,
    });
    expect(reviewed.result?.technicalSpec).toMatchObject({
      version: 2,
      approvedAt: null,
      recommendedApproach: 'ai_solution',
      isAiNeeded: true,
    });
    expect(reviewed.result?.customerNote).toBe('Пилот');
    expect(reviewed.expertReview?.addedToRagCaseId).toBeNull();
  });

  it('recommends review after repeated corrections and binds a request to its revision', async () => {
    const { token } = await registerCustomerWithProfile(app, 'corrections@example.ru', 'Уточнения');
    const { id } = await answerAll(token, await start(token, leads));
    await change(token, id, 'expert-review', {});
    for (const correctionNote of ['Теряются заявки в CRM', 'Теряются лиды в CRM из Telegram']) {
      const revised = await change(token, id, 'confirm', { decision: 'correct', correctionNote });
      expect(revised.expertReview).toBeNull();
    }
    const noReview = await requestJson(app, `${base}/${id}/expert-review/resolve`, {
      method: 'POST',
      token,
      body: {},
    });
    expect(noReview.status).toBe(409);
    const pending = await change(token, id, 'expert-review', {});
    expect(pending.expertReview?.triggerReason).toBe('multiple_corrections');
  });

  it('resolves an out-of-catalog proposal, syncs the outcome and shares only an anonymized case', async () => {
    const { token } = await registerCustomerWithProfile(app, 'review@example.ru', 'Экспертиза');
    const initial = await start(token, novel);
    const id = initial.id;
    expect(initial.ragRetrieval).toMatchObject({
      coverage: 'none',
      matches: [],
      expertReviewRecommended: true,
    });
    expect(initial.ragRetrieval?.outOfRagFallbackReason).toContain('4.1');
    expect(initial.currentQuestion?.scenarioId).toBe('universal_process');
    for (const path of ['expert-review', 'expert-review/resolve']) {
      const response = await requestJson(app, `${base}/${id}/${path}`, {
        method: 'POST',
        token,
        body: {},
      });
      expect(response.status).toBe(409);
    }
    const proposal = await answerAll(token, initial);
    expect(proposal.ragRetrieval?.coverage).toBe('none');
    await change(token, id, 'note', { customerNote: 'СекретноеПримечание' });
    const pending = await change(token, id, 'expert-review', {
      customerComment: '  СекретныйКомментарий  ',
    });
    expect(pending.result).toBeNull();
    expect(pending.expertReview).toMatchObject({
      status: 'pending',
      triggerReason: 'out_of_rag',
      depositModel: 'refundable_escrow_credit',
      depositAmountRub: 5000,
      customerComment: 'СекретныйКомментарий',
    });
    const resolved = await change(token, id, 'expert-review/resolve', {
      recommendedApproachOverride: 'custom_development',
    });
    expect(resolved.status).toBe('completed');
    expect(resolved.result?.customerNote).toBe('СекретноеПримечание');
    expect(resolved.result?.aiAssessment).toMatchObject({
      recommendedApproach: 'custom_development',
      isAiNeeded: false,
    });
    const caseId = resolved.expertReview?.addedToRagCaseId;
    expect(caseId).toBeTruthy();
    const retry = await change(token, id, 'expert-review/resolve', {});
    expect(retry.expertReview).toEqual(resolved.expertReview);
    expect(resolved.expertReview).toMatchObject({
      status: 'approved_by_expert',
      expertName: 'Дежурный тех. архитектор платформы',
    });
    expect(resolved.expertReview?.expertConclusion).toBeTruthy();
    expect(resolved.expertReview?.resolvedAt).toBeTruthy();
    expect(resolved.ragRetrieval?.coverage).toBe('strong');
    expect(resolved.ragRetrieval?.matches[0]?.id).toBe(caseId);
    const summaries = ListDiagnosticSessionsResponseSchema.parse(
      await (await requestJson(app, base, { token })).json(),
    );
    expect(summaries.sessions[0]).toMatchObject({
      id,
      ragCoverage: 'strong',
      expertReviewStatus: 'approved_by_expert',
    });
    const ws = BusinessWorkspaceResponseSchema.parse(
      await (await requestJson(app, '/api/v1/business-profile/me', { token })).json(),
    );
    expect(ws.requests.find((r) => r.id === initial.businessRequestId)?.status).toBe(
      'solution_matched',
    );
    expect(
      ws.recentInteractions.some(
        (i) => i.actionType === 'diagnostic_completed' && i.summary.includes('эксперт'),
      ),
    ).toBe(true);
    const other = await registerCustomerWithProfile(
      app,
      'review-other@example.ru',
      'Другая компания',
    );
    const next = await start(other.token, novel);
    expect(next.ragRetrieval?.matches[0]).toMatchObject({
      id: caseId,
      recommendedApproach: 'custom_development',
    });
    expect(JSON.stringify(next.ragRetrieval)).not.toMatch(/УникальныйЗаказчик|Секретн/);
    const denied = await requestJson(app, `${base}/${id}/note`, {
      token: other.token,
      method: 'PATCH',
      body: { customerNote: 'подмена' },
    });
    expect(denied.status).toBe(404);
    resetDiagnosticRepository();
    expect((await start(token, novel)).ragRetrieval?.coverage).toBe('none');
  });

  it('executes FLOW 07 cascade recalculation across all four target sections with matching invalidation', async () => {
    const { token } = await registerCustomerWithProfile(
      app,
      'cascade@example.ru',
      'ООО «КаскадЛогистика»',
    );
    const proposal = await answerAll(token, await start(token, invoices));
    const completed = await change(token, proposal.id, 'confirm', { decision: 'confirm' });
    expect(completed.result?.technicalSpec?.version).toBe(1);
    expect(completed.result?.aiAssessment.isAiNeeded).toBe(true);
    const initialBudgetMax = completed.result?.technicalSpec?.estimatedBudgetRange.maxRub ?? 0;

    const signals: MatchingInvalidationSignal[] = [];
    const unsubscribe = subscribeMatchingInvalidation((signal) => {
      signals.push(signal);
    });

    try {
      // 1) problem_or_causes -> problem/causes + solution re-evaluated via assessAiSuitability + economics + TZ (v2, unapproved)
      const step1 = await applyExpertConclusionToDiagnosticSession({
        sessionId: completed.id,
        conclusionId: '10000000-0000-4000-8000-000000000001',
        expertName: 'Игорь Белов',
        overallResult: 'changes_required',
        shortSummary:
          'Поставщики уже передают счета и УПД в структурированном XML по ЭДО — OCR не нужен, достаточно API-интеграции с 1С.',
        proposedChanges: [
          {
            id: 'chg-problem-1',
            targetSection: 'problem_or_causes',
            originalValue: completed.result?.taskCard.confirmedProblem ?? 'Сканы счетов',
            newValue:
              'Входящие счета и УПД приходят в структурированном XML из ЭДО, требуется прямая синхронизация с 1С без ручного переноса',
            rationale: 'Проверены выгрузки ЭДО Диадок: 98% документов уже в XML.',
            criticality: 'critical',
            structuredPatch: {
              confirmedProblem:
                'Входящие счета и УПД приходят в структурированном XML из ЭДО, требуется прямая синхронизация с 1С без ручного переноса',
              rootCauses: ['Отсутствует прямой API-коннектор обмена XML между ЭДО и 1С'],
              expectedOutcome: 'Автоматический обмен XML-документами с 1С без ручного ввода',
            },
          },
        ],
        markTzAsExpertVerified: true,
      });

      expect(step1.recalculatedDomains).toEqual([
        'problem_and_causes',
        'solution',
        'economics',
        'technical_spec',
        'matching_invalidated',
      ]);
      expect(step1.updatedTzVersion).toBe(2);
      expect(step1.returnStage).toBe('technical_spec_review');
      expect(step1.session.result?.taskCard.confirmedProblem).toContain('структурированном XML');
      expect(step1.session.result?.taskCard.rootCauses[0]?.cause).toContain('API-коннектор');
      expect(step1.session.problemProposal?.primaryCauses[0]?.title).toContain('API-коннектор');
      expect(step1.session.result?.aiAssessment).toMatchObject({
        recommendedApproach: 'system_integration',
        isAiNeeded: false,
      });
      expect(step1.session.problemProposal?.proposedSolution).toBe('system_integration');
      expect(step1.session.result?.technicalSpec).toMatchObject({
        version: 2,
        approvedAt: null,
        recommendedApproach: 'system_integration',
        isAiNeeded: false,
        expertVerifiedTzVersion: 2,
        expertVerifiedByName: 'Игорь Белов',
      });
      expect(step1.session.result?.technicalSpec?.estimatedBudgetRange.maxRub).toBeLessThan(
        initialBudgetMax,
      );
      expect(
        signals.some(
          (s) => s.trigger === 'SpecificationVersionChanged' && s.sessionId === completed.id,
        ),
      ).toBe(true);

      // 2) solution -> solution + economics + TZ (v3, unapproved)
      signals.length = 0;
      const step2 = await applyExpertConclusionToDiagnosticSession({
        sessionId: completed.id,
        conclusionId: '10000000-0000-4000-8000-000000000002',
        expertName: 'Игорь Белов',
        overallResult: 'changes_required',
        shortSummary:
          'Для нестандартных приложений к договорам требуется специализированное ИИ-извлечение.',
        proposedChanges: [
          {
            id: 'chg-solution-1',
            targetSection: 'solution',
            originalValue: 'system_integration',
            newValue: 'Переход к ai_solution для семантического разбора приложений',
            rationale: 'Приложения содержат свободный текст спецификаций.',
            criticality: 'major',
            structuredPatch: {
              recommendedApproach: 'ai_solution',
            },
          },
        ],
        markTzAsExpertVerified: true,
      });

      expect(step2.recalculatedDomains).toEqual([
        'solution',
        'economics',
        'technical_spec',
        'matching_invalidated',
      ]);
      expect(step2.updatedTzVersion).toBe(3);
      expect(step2.session.result?.aiAssessment).toMatchObject({
        recommendedApproach: 'ai_solution',
        isAiNeeded: true,
      });
      expect(step2.session.problemProposal?.proposedSolution).toBe('ai_solution');
      expect(step2.session.result?.technicalSpec).toMatchObject({
        version: 3,
        approvedAt: null,
        recommendedApproach: 'ai_solution',
        isAiNeeded: true,
        expertVerifiedTzVersion: 3,
      });
      expect(step2.session.result?.technicalSpec?.estimatedBudgetRange.minRub).toBeGreaterThan(
        step1.session.result?.technicalSpec?.estimatedBudgetRange.minRub ?? 0,
      );
      expect(signals).toHaveLength(1);
      expect(signals[0]?.trigger).toBe('SpecificationVersionChanged');

      // 3) economic_assumptions -> budget/timeline + recalculated economics + dependent TZ requirements (v4)
      signals.length = 0;
      const step3 = await applyExpertConclusionToDiagnosticSession({
        sessionId: completed.id,
        conclusionId: '10000000-0000-4000-8000-000000000003',
        expertName: 'Наталья Громова',
        overallResult: 'changes_required',
        shortSummary: 'Скорректированы бюджет и горизонт окупаемости пилота.',
        proposedChanges: [
          {
            id: 'chg-econ-1',
            targetSection: 'economic_assumptions',
            originalValue: '1–2 месяца, бюджет не указан',
            newValue: 'Поэтапный запуск за 3–4 месяца с ограничением бюджета 750 000 ₽',
            rationale: 'Учтён период интеграции и тестирования на реальных документах.',
            criticality: 'major',
            structuredPatch: {
              definedBudgetRub: 750000,
              desiredTimeline: '3_4_months',
            },
          },
        ],
        markTzAsExpertVerified: true,
      });

      expect(step3.recalculatedDomains).toEqual([
        'economics',
        'technical_spec',
        'matching_invalidated',
      ]);
      expect(step3.updatedTzVersion).toBe(4);
      expect(step3.session.result?.technicalSpec).toMatchObject({
        version: 4,
        approvedAt: null,
        definedBudgetRub: 750000,
        desiredTimeline: '3_4_months',
        expertVerifiedTzVersion: 4,
      });
      expect(step3.session.problemProposal).toMatchObject({
        definedBudgetRub: 750000,
        desiredTimeline: '3_4_months',
      });
      const econTimelineSection = step3.session.result?.technicalSpec?.sections.find(
        (s) => s.id === 'timeline_budget',
      );
      expect(econTimelineSection?.content).toContain('3–4 месяца');
      expect(econTimelineSection?.content).toContain('750');
      const econRequirementsSection = step3.session.result?.technicalSpec?.sections.find(
        (s) => s.id === 'requirements',
      );
      expect(econRequirementsSection?.content).toContain('750 000');
      expect(signals).toHaveLength(1);

      // 4) technical_requirements -> constraints & functional requirements + TZ (v5)
      signals.length = 0;
      const step4 = await applyExpertConclusionToDiagnosticSession({
        sessionId: completed.id,
        conclusionId: '10000000-0000-4000-8000-000000000004',
        expertName: 'Игорь Белов',
        overallResult: 'changes_required',
        shortSummary: 'Добавлены требования 152-ФЗ и аудита обращений к 1С.',
        proposedChanges: [
          {
            id: 'chg-tech-1',
            targetSection: 'technical_requirements',
            originalValue: 'Без специальных ограничений ИБ',
            newValue: 'Локальный контур 152-ФЗ и журнал аудита API 1С',
            rationale: 'Документы содержат ПДн и финансовые реквизиты.',
            criticality: 'critical',
            structuredPatch: {
              addedConstraint: 'Развёртывание в закрытом контуре 152-ФЗ (on-premise)',
              technicalRequirementNote:
                'Обязательное логирование всех обращений к API 1С и ролевой доступ',
            },
          },
        ],
        markTzAsExpertVerified: true,
      });

      expect(step4.recalculatedDomains).toEqual(['technical_spec', 'matching_invalidated']);
      expect(step4.updatedTzVersion).toBe(5);
      expect(step4.session.result?.taskCard.knownConstraints).toEqual(
        expect.arrayContaining([
          'Развёртывание в закрытом контуре 152-ФЗ (on-premise)',
          'Обязательное логирование всех обращений к API 1С и ролевой доступ',
        ]),
      );
      const integrationsSection = step4.session.result?.technicalSpec?.sections.find(
        (s) => s.id === 'integrations',
      );
      const requirementsSection = step4.session.result?.technicalSpec?.sections.find(
        (s) => s.id === 'requirements',
      );
      expect(integrationsSection?.content).toContain('152-ФЗ');
      expect(requirementsSection?.content).toContain('логирование всех обращений к API 1С');
      expect(step4.session.result?.technicalSpec).toMatchObject({
        version: 5,
        approvedAt: null,
        expertVerifiedTzVersion: 5,
      });
      expect(signals).toHaveLength(1);
    } finally {
      unsubscribe();
    }
  });

  it('tracks version-scoped expert verification badge across materials_correct, customer approve-tz, and reopen+confirm, plus out_of_rag flywheel', async () => {
    const { token } = await registerCustomerWithProfile(
      app,
      'badge@example.ru',
      'ООО «ВерификацияТЗ»',
    );
    const proposal = await answerAll(token, await start(token, leads));
    const confirmed = await change(token, proposal.id, 'confirm', { decision: 'confirm' });
    expect(confirmed.result?.technicalSpec?.version).toBe(1);
    expect(isExpertVerificationBadgeActive(confirmed.result?.technicalSpec)).toBe(false);

    // Approve v1 first, then apply materials_correct with empty proposedChanges:
    // version stays 1, approvedAt is preserved, no matching invalidation, badge activates on v1!
    const approvedV1 = await change(token, confirmed.id, 'approve-tz', {
      customerNote: 'Стартуем на текущем стеке',
    });
    const approvedAtV1 = approvedV1.result?.technicalSpec?.approvedAt;
    expect(approvedAtV1).toBeTruthy();

    const signals: MatchingInvalidationSignal[] = [];
    const unsubscribe = subscribeMatchingInvalidation((signal) => {
      signals.push(signal);
    });
    try {
      const verifiedV1 = await applyExpertConclusionToDiagnosticSession({
        sessionId: confirmed.id,
        conclusionId: '20000000-0000-4000-8000-000000000001',
        expertName: 'Игорь Белов',
        overallResult: 'materials_correct',
        shortSummary: 'Постановка задачи, интеграция и ТЗ полностью корректны.',
        proposedChanges: [],
        markTzAsExpertVerified: true,
      });

      expect(verifiedV1.recalculatedDomains).toEqual([]);
      expect(verifiedV1.updatedTzVersion).toBe(1);
      expect(verifiedV1.returnStage).toBe('contractor_matching');
      expect(signals).toHaveLength(0);
      expect(verifiedV1.session.result?.technicalSpec).toMatchObject({
        version: 1,
        approvedAt: approvedAtV1,
        expertVerifiedTzVersion: 1,
        expertVerifiedConclusionId: '20000000-0000-4000-8000-000000000001',
        expertVerifiedByName: 'Игорь Белов',
      });
      expect(isExpertVerificationBadgeActive(verifiedV1.session.result?.technicalSpec)).toBe(true);
    } finally {
      unsubscribe();
    }

    // Apply a substantive expert change -> new TZ v2 (unapproved) gets verified badge for v2
    const verifiedV2 = await applyExpertConclusionToDiagnosticSession({
      sessionId: confirmed.id,
      conclusionId: '20000000-0000-4000-8000-000000000002',
      expertName: 'Наталья Громова',
      overallResult: 'changes_required',
      shortSummary: 'Уточнено ограничение по SLA обработки заявок.',
      proposedChanges: [
        {
          id: 'chg-badge-v2',
          targetSection: 'technical_requirements',
          originalValue: 'Без SLA',
          newValue: 'SLA доставки заявки в CRM не более 30 секунд',
          rationale: 'Критично для конверсии лидов.',
          criticality: 'major',
          structuredPatch: {
            addedConstraint: 'SLA доставки заявки в CRM не более 30 секунд',
          },
        },
      ],
      markTzAsExpertVerified: true,
    });
    expect(verifiedV2.session.result?.technicalSpec).toMatchObject({
      version: 2,
      approvedAt: null,
      expertVerifiedTzVersion: 2,
      expertVerifiedConclusionId: '20000000-0000-4000-8000-000000000002',
      expertVerifiedByName: 'Наталья Громова',
    });
    expect(isExpertVerificationBadgeActive(verifiedV2.session.result?.technicalSpec)).toBe(true);

    // Customer approves verified v2 via POST /approve-tz -> badge MUST remain active on v2!
    const approvedV2 = await change(token, confirmed.id, 'approve-tz', {
      customerNote: 'Утверждаю проверенную экспертом v2',
    });
    expect(approvedV2.result?.technicalSpec).toMatchObject({
      version: 2,
      expertVerifiedTzVersion: 2,
      expertVerifiedConclusionId: '20000000-0000-4000-8000-000000000002',
      expertVerifiedByName: 'Наталья Громова',
    });
    expect(approvedV2.result?.technicalSpec?.approvedAt).toBeTruthy();
    expect(approvedV2.result?.technicalSpec?.expertVerifiedAt).toBe(
      verifiedV2.session.result?.technicalSpec?.expertVerifiedAt,
    );
    expect(isExpertVerificationBadgeActive(approvedV2.result?.technicalSpec)).toBe(true);

    // Customer reopens confirmation, edits requirements, and re-confirms -> new TZ v3 automatically drops badge!
    const reopened = await change(token, confirmed.id, 'reopen-confirmation', {});
    expect(reopened.status).toBe('awaiting_confirmation');
    expect(reopened.result).toBeNull();

    const editedDraftRes = await requestJson(app, `${base}/${confirmed.id}/confirmation-draft`, {
      method: 'PATCH',
      token,
      body: {
        expectedOutcome: 'Сократить время обработки входящих заявок с 2 часов до 5 минут',
      },
    });
    expect(editedDraftRes.status).toBe(200);

    const reconfirmedV3 = await change(token, confirmed.id, 'confirm', { decision: 'confirm' });
    expect(reconfirmedV3.result?.technicalSpec).toMatchObject({
      version: 3,
      approvedAt: null,
      expertVerifiedTzVersion: null,
      expertVerifiedConclusionId: null,
      expertVerifiedByName: null,
      expertVerifiedAt: null,
    });
    expect(isExpertVerificationBadgeActive(reconfirmedV3.result?.technicalSpec)).toBe(false);

    // Out-of-RAG flywheel via applyExpertConclusionToDiagnosticSession
    const novelProposal = await answerAll(token, await start(token, novel));
    expect(novelProposal.ragRetrieval?.coverage).toBe('none');
    const novelConfirmed = await change(token, novelProposal.id, 'confirm', {
      decision: 'confirm',
    });
    const novelExpertResult = await applyExpertConclusionToDiagnosticSession({
      sessionId: novelConfirmed.id,
      conclusionId: '20000000-0000-4000-8000-000000000003',
      expertName: 'Игорь Белов',
      overallResult: 'materials_correct',
      shortSummary: 'Нетиповой производственный кейс проверен и пригоден для пилота.',
      proposedChanges: [],
      markTzAsExpertVerified: true,
    });
    expect(novelExpertResult.addedToRagCaseId).toBeTruthy();
    expect(novelExpertResult.session.ragRetrieval?.coverage).toBe('strong');
    expect(isExpertVerificationBadgeActive(novelExpertResult.session.result?.technicalSpec)).toBe(
      true,
    );
  });

  it('creates a repeat-collaboration Fast-Track project without inheriting old prices or timelines and launches FLOW 02 after TZ approval', async () => {
    const { token } = await registerCustomerWithProfile(
      app,
      'fast-track-repeat@example.ru',
      'ООО Повторный Проект',
    );

    const sourceDraft = await answerAll(token, await start(token, invoices));
    await change(token, sourceDraft.id, 'confirmation-draft', {
      systems: [
        { name: '1С', category: 'ERP' },
        { name: 'CRM', category: 'CRM' },
      ],
    });
    const source = await change(token, sourceDraft.id, 'confirm', {
      decision: 'confirm',
      desiredTimeline: '6_plus_months',
      definedBudgetRub: 999_999,
    });
    const sourceApproved = await change(token, source.id, 'approve-tz', {});
    expect(sourceApproved.result?.technicalSpec?.approvedAt).toBeTruthy();

    const taskDescription =
      'Нужно автоматизировать сверку сканов счетов и накладных с 1С, сократить ручной ввод документов не менее чем на 60% в месяц и снизить количество ошибок.';
    const createRes = await requestJson(app, '/api/v1/diagnostic/fast-track', {
      method: 'POST',
      token,
      body: {
        contractorId: DEMO_CONTRACTOR_ID,
        sourceProjectId: source.id,
        title: 'Повторная автоматизация сверки документов',
        taskDescription,
        usePreviousContext: true,
        desiredTimeline: '1_2_months',
        definedBudgetRub: 250_000,
      },
    });
    expect(createRes.status).toBe(201);
    const created = CreateFastTrackProjectResponseSchema.parse(await createRes.json());
    expect(created.requiresClarification).toBe(false);
    expect(created.substantialChangeReason).toBeNull();
    expect(created.inheritedContext).toMatchObject({
      sourceProjectId: source.id,
      businessContextInherited: true,
      inheritedSystems: ['1С', 'CRM'],
    });
    expect(created.session).toMatchObject({
      isFastTrack: true,
      sourceProjectId: source.id,
      preselectedContractorId: DEMO_CONTRACTOR_ID,
      usePreviousContext: true,
      status: 'completed',
    });
    const spec = created.session.result?.technicalSpec;
    expect(spec).toMatchObject({
      title: 'Повторная автоматизация сверки документов',
      approvedAt: null,
      desiredTimeline: '1_2_months',
      definedBudgetRub: 250_000,
    });
    expect(spec?.desiredTimeline).not.toBe(source.result?.technicalSpec?.desiredTimeline);
    expect(spec?.definedBudgetRub).not.toBe(source.result?.technicalSpec?.definedBudgetRub);
    const specText = spec?.sections.map((section) => section.content).join(' ') ?? '';
    expect(specText).toContain('1С');
    expect(specText).toContain('CRM');

    const launchEarly = await requestJson(
      app,
      `/api/v1/matching/projects/${created.session.id}/fast-track-launch`,
      {
        method: 'POST',
        token,
        body: { contractorId: DEMO_CONTRACTOR_ID },
      },
    );
    expect(launchEarly.status).toBe(409);
    expect(((await launchEarly.json()) as { error: { code: string } }).error.code).toBe(
      'TZ_APPROVAL_REQUIRED',
    );

    const approved = await change(token, created.session.id, 'approve-tz', {});
    expect(approved.result?.technicalSpec?.approvedAt).toBeTruthy();

    const launchRes = await requestJson(
      app,
      `/api/v1/matching/projects/${created.session.id}/fast-track-launch`,
      {
        method: 'POST',
        token,
        body: { contractorId: DEMO_CONTRACTOR_ID },
      },
    );
    expect(launchRes.status).toBe(201);
    const launched = LaunchFastTrackCollaborationResponseSchema.parse(await launchRes.json());
    expect(launched).toMatchObject({
      sessionId: created.session.id,
      contractorId: DEMO_CONTRACTOR_ID,
    });
    expect(launched.threadId.length).toBeGreaterThan(0);
    expect(launched.proposal.contractorId).toBe(DEMO_CONTRACTOR_ID);
  });

  it('asks one targeted clarification when a Fast-Track task substantially changes the functional contour', async () => {
    const { token } = await registerCustomerWithProfile(
      app,
      'fast-track-clarify@example.ru',
      'ООО Смена Контура',
    );
    const sourceDraft = await answerAll(token, await start(token, invoices));
    const source = await change(token, sourceDraft.id, 'confirm', { decision: 'confirm' });

    const createRes = await requestJson(app, '/api/v1/diagnostic/fast-track', {
      method: 'POST',
      token,
      body: {
        contractorId: DEMO_CONTRACTOR_ID,
        sourceProjectId: source.id,
        title: 'Новый контур продаж',
        taskDescription: leads,
        usePreviousContext: true,
      },
    });
    expect(createRes.status).toBe(201);
    const created = CreateFastTrackProjectResponseSchema.parse(await createRes.json());
    expect(created.requiresClarification).toBe(true);
    expect(created.substantialChangeReason).toBeTruthy();
    expect(created.session.status).toBe('questioning');
    expect(created.session.result).toBeNull();
    expect(created.session.currentQuestion).toMatchObject({
      id: 'fast_track_substantial_clarification',
      answerFormat: 'free_text',
    });

    const clarified = await change(token, created.session.id, 'fast-track-clarify', {
      clarificationAnswer:
        'Нужно автоматизировать обработку заявок из Telegram в amoCRM, целевой результат — сократить потери лидов на 50% в месяц.',
    });
    expect(clarified.status).toBe('completed');
    expect(clarified.currentQuestion).toBeNull();
    expect(clarified.result?.technicalSpec?.approvedAt).toBeNull();
    expect(clarified.result?.technicalSpec?.title).toBe('Новый контур продаж');
  });
});

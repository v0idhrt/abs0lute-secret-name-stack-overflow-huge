import { createApp } from '@api/app';
import { resetAuthRepository } from '@api/modules/auth';
import { resetBusinessProfileRepository } from '@api/modules/business-profile';
import { resetContractorRepository } from '@api/modules/contractor';
import { resetDealsRepository } from '@api/modules/deals';
import { resetDiagnosticRepository } from '@api/modules/diagnostic';
import { resetMatchingRepository } from '@api/modules/matching';
import {
  AuthSessionResponseSchema,
  CreateOrOpenExpertRequestResponseSchema,
  CustomerConclusionDecisionResponseSchema,
  type DiagnosticSession,
  DiagnosticSessionSchema,
  ExpertMessagesFeedResponseSchema,
  ExpertProfileSchema,
  ExpertRequestSchema,
  ExpertWorkCardResponseSchema,
  isExpertVerificationBadgeActive,
  ListExpertQueueResponseSchema,
  ListProjectExpertRequestsResponseSchema,
  ProjectDealSchema,
} from '@app/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { getSharedExpertConclusionForContractor, resetExpertRepository } from './index';

type TestApp = ReturnType<typeof createApp>;

const EXPERT_1 = {
  id: '00000000-0000-4000-8000-000000000005',
  email: 'expert@demo.platform.ru',
  password: 'ExpertDemo2026!',
};

const EXPERT_2 = {
  id: '00000000-0000-4000-8000-000000000006',
  email: 'expert2@demo.platform.ru',
  password: 'Expert2Demo2026!',
};

const MANAGER = {
  email: 'manager@demo.platform.ru',
  password: 'ManagerDemo2026!',
};

const EXECUTOR = {
  email: 'executor@demo.platform.ru',
  password: 'ExecutorDemo2026!',
};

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

async function loginRole(
  app: TestApp,
  role: 'customer' | 'executor' | 'manager' | 'curator' | 'expert',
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

async function registerCustomerAndCompleteDiagnostic(
  app: TestApp,
  email: string,
): Promise<{ token: string; session: DiagnosticSession }> {
  const regRes = await requestJson(app, '/api/v1/auth/register/customer', {
    method: 'POST',
    body: {
      email,
      password: 'CustomerPass2026!',
      fullName: 'Павел Заказчиков',
      companyName: 'ООО «ТехноСклад»',
    },
  });
  expect(regRes.status).toBe(201);
  const auth = AuthSessionResponseSchema.parse(await regRes.json());

  const onboardRes = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
    method: 'POST',
    token: auth.token,
    body: {
      customerTrack: 'knows_problem',
      companyName: 'ООО «ТехноСклад»',
    },
  });
  expect(onboardRes.status).toBe(200);

  const startRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
    method: 'POST',
    token: auth.token,
    body: {
      requestType: 'knows_problem',
      rawQuery:
        'Менеджеры вручную переносят заявки из почты в 1С и CRM, из-за чего теряются заказы и срываются сроки отгрузки.',
    },
  });
  expect(startRes.status).toBe(201);
  let session = DiagnosticSessionSchema.parse(await startRes.json());

  let safety = 0;
  while (session.status === 'questioning' && session.currentQuestion && safety < 12) {
    safety += 1;
    const q = session.currentQuestion;
    const ansRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/answers`, {
      method: 'POST',
      token: auth.token,
      body: {
        questionId: q.id,
        answerFormat: q.answerFormat,
        ...(q.answerFormat === 'single_choice' && q.options?.[0]
          ? { selectedOptionIds: [q.options[0].id] }
          : q.answerFormat === 'multi_choice' && q.options?.[0]
            ? { selectedOptionIds: [q.options[0].id] }
            : q.answerFormat === 'yes_no_unknown'
              ? { yesNoValue: 'yes' }
              : q.answerFormat === 'number_or_range'
                ? { numberValue: 250 }
                : { textValue: 'Используем 1С и Битрикс24, около 250 заявок в неделю' }),
      },
    });
    expect(ansRes.status).toBe(200);
    session = DiagnosticSessionSchema.parse(await ansRes.json());
  }

  expect(session.status).toBe('awaiting_confirmation');
  const confirmRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/confirm`, {
    method: 'POST',
    token: auth.token,
    body: {
      decision: 'confirm',
      desiredTimeline: '1_2_months',
      definedBudgetRub: 350_000,
    },
  });
  expect(confirmRes.status).toBe(200);
  session = DiagnosticSessionSchema.parse(await confirmRes.json());
  return { token: auth.token, session };
}

describe('expert module (FLOW 07 — Экспертное сопровождение)', () => {
  const app = createApp();

  beforeEach(() => {
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetDiagnosticRepository();
    resetContractorRepository();
    resetMatchingRepository();
    resetDealsRepository();
    resetExpertRepository();
  });

  it('runs the full FLOW 07 lifecycle: draft -> submit -> single-active reuse -> RBAC work card -> conflict of interest & reassignment -> questions ("unknown") -> versioned conclusion & withdrawal -> cascade apply & TZ badge invalidation', async () => {
    const { token: customerToken, session } = await registerCustomerAndCompleteDiagnostic(
      app,
      'flow07-lifecycle@test.local',
    );
    const manager = await loginRole(app, 'manager', MANAGER.email, MANAGER.password);
    const expert1 = await loginRole(app, 'expert', EXPERT_1.email, EXPERT_1.password);
    const expert2 = await loginRole(app, 'expert', EXPERT_2.email, EXPERT_2.password);
    const executor = await loginRole(app, 'executor', EXECUTOR.email, EXECUTOR.password);

    // 1. Prefill suggestion for project (07.01)
    const prefillRes = await requestJson(app, `/api/v1/expert/projects/${session.id}/requests`, {
      token: customerToken,
    });
    expect(prefillRes.status).toBe(200);
    const prefill = ListProjectExpertRequestsResponseSchema.parse(await prefillRes.json());
    expect(prefill.activeRequest).toBeNull();
    expect(prefill.prefillSuggestion.serviceTerms.priceRub).toBe(5000);

    // 2. Save DRAFT first
    const draftRes = await requestJson(app, '/api/v1/expert/requests', {
      method: 'POST',
      token: customerToken,
      body: {
        sessionId: session.id,
        originStage: 'technical_spec',
        inspectionSubjects: ['solution', 'technical_spec'],
        reason:
          'Нужна независимая проверка архитектуры интеграции 1С и CRM перед подбором подрядчика.',
        additionalQuestion: 'Достаточно ли обычной интеграции API без LLM?',
        sharedMaterialsChecklist: [
          'business_profile',
          'facts_and_hypotheses',
          'solution_and_economics',
        ],
        dataTransferConsent: false,
        acceptServiceTerms: false,
        submitImmediately: false,
      },
    });
    expect(draftRes.status).toBe(200);
    const draftPayload = CreateOrOpenExpertRequestResponseSchema.parse(await draftRes.json());
    expect(draftPayload.request.status).toBe('DRAFT');
    expect(draftPayload.request.paymentStatus).toBe('not_required_in_draft');

    // 3. Submit the draft -> SUBMITTED + deposit_reserved
    const submitRes = await requestJson(app, '/api/v1/expert/requests', {
      method: 'POST',
      token: customerToken,
      body: {
        sessionId: session.id,
        originStage: 'technical_spec',
        inspectionSubjects: ['solution', 'technical_spec'],
        reason:
          'Нужна независимая проверка архитектуры интеграции 1С и CRM перед подбором подрядчика.',
        additionalQuestion: 'Достаточно ли обычной интеграции API без LLM?',
        sharedMaterialsChecklist: [
          'business_profile',
          'facts_and_hypotheses',
          'solution_and_economics',
        ],
        dataTransferConsent: true,
        acceptServiceTerms: true,
        submitImmediately: true,
      },
    });
    expect(submitRes.status).toBe(200);
    const submitted = CreateOrOpenExpertRequestResponseSchema.parse(await submitRes.json());
    expect(submitted.request.id).toBe(draftPayload.request.id);
    expect(submitted.request.status).toBe('SUBMITTED');
    expect(submitted.request.paymentStatus).toBe('deposit_reserved');

    // 4. Repeat request while active -> opens existing active request without creating a duplicate
    const repeatRes = await requestJson(app, '/api/v1/expert/requests', {
      method: 'POST',
      token: customerToken,
      body: {
        sessionId: session.id,
        inspectionSubjects: ['economic_feasibility'],
        reason: 'Повторное нажатие кнопки обращения к эксперту',
        sharedMaterialsChecklist: ['business_profile'],
        dataTransferConsent: true,
        acceptServiceTerms: true,
        submitImmediately: true,
      },
    });
    expect(repeatRes.status).toBe(200);
    const repeated = CreateOrOpenExpertRequestResponseSchema.parse(await repeatRes.json());
    expect(repeated.reusedExistingActiveRequest).toBe(true);
    expect(repeated.request.id).toBe(submitted.request.id);

    const requestId = submitted.request.id;

    // Contractors never get direct access to expert requests
    const contractorAttempt = await requestJson(app, `/api/v1/expert/requests/${requestId}`, {
      token: executor.token,
    });
    expect(contractorAttempt.status).toBe(403);

    // 5. Association staff sees unassigned request in 07.03 queue & assigns Expert 1
    const queueRes = await requestJson(app, '/api/v1/expert/queue?expertUserId=unassigned', {
      token: manager.token,
    });
    expect(queueRes.status).toBe(200);
    const queue = ListExpertQueueResponseSchema.parse(await queueRes.json());
    expect(queue.items.some((item) => item.id === requestId)).toBe(true);

    const assign1Res = await requestJson(app, `/api/v1/expert/requests/${requestId}/assign`, {
      method: 'POST',
      token: manager.token,
      body: { expertUserId: EXPERT_1.id, note: 'Назначаем архитектора интеграций' },
    });
    expect(assign1Res.status).toBe(200);
    expect(ExpertRequestSchema.parse(await assign1Res.json()).status).toBe('ASSIGNED');

    // 6. Expert 1 opens 07.04 Work Card: strict redaction of unpermitted materials!
    const workCard1Res = await requestJson(app, `/api/v1/expert/requests/${requestId}/work-card`, {
      token: expert1.token,
    });
    expect(workCard1Res.status).toBe(200);
    const workCard1 = ExpertWorkCardResponseSchema.parse(await workCard1Res.json());
    expect(workCard1.allowedMaterials.businessProfile).not.toBeNull();
    expect(workCard1.allowedMaterials.factsAndHypotheses).not.toBeNull();
    expect(workCard1.allowedMaterials.solutionAndEconomics).not.toBeNull();
    // Excluded from sharedMaterialsChecklist -> must be null & in redactedKeys
    expect(workCard1.allowedMaterials.diagnosticAnswers).toBeNull();
    expect(workCard1.allowedMaterials.technicalSpec).toBeNull();
    expect(workCard1.allowedMaterials.projectDocuments).toBeNull();
    expect(workCard1.allowedMaterials.redactedKeys).toEqual(
      expect.arrayContaining(['diagnostic_answers', 'technical_spec', 'project_documents']),
    );
    expect(workCard1.allowedMaterials.aiMaterialsSummary.length).toBeGreaterThan(15);

    // 7. Expert 1 reports conflict of interest -> returned to queue & loses access immediately!
    const returnRes = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/return-to-queue`,
      {
        method: 'POST',
        token: expert1.token,
        body: {
          reasonType: 'conflict_of_interest',
          comment: 'Аффилирован с одним из потенциальных подрядчиков заказчика',
        },
      },
    );
    expect(returnRes.status).toBe(200);
    expect(ExpertRequestSchema.parse(await returnRes.json()).status).toBe('SUBMITTED');

    const revokedAccessRes = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/work-card`,
      { token: expert1.token },
    );
    expect(revokedAccessRes.status).toBe(403);

    // 8. Association assigns Expert 2 -> Expert 2 confirms absence of conflict of interest -> IN_PROGRESS
    const assign2Res = await requestJson(app, `/api/v1/expert/requests/${requestId}/assign`, {
      method: 'POST',
      token: manager.token,
      body: { expertUserId: EXPERT_2.id },
    });
    expect(assign2Res.status).toBe(200);

    const draftWorkRes = await requestJson(app, `/api/v1/expert/requests/${requestId}/work-draft`, {
      method: 'PUT',
      token: expert2.token,
      body: {
        conflictOfInterestConfirmed: true,
        sectionReviewsDraft: [
          {
            section: 'solution',
            verdict: 'changes_required',
            rationale: 'Для структурированных заявок надёжнее прямая API-интеграция без LLM.',
            proposedChangeSummary: 'Заменить подход на system_integration',
          },
        ],
      },
    });
    expect(draftWorkRes.status).toBe(200);
    expect(ExpertWorkCardResponseSchema.parse(await draftWorkRes.json()).request.status).toBe(
      'IN_PROGRESS',
    );

    // 9. Expert 2 requests additional info using diagnostic question formats -> WAITING_FOR_CUSTOMER
    const askRes = await requestJson(app, `/api/v1/expert/requests/${requestId}/questions`, {
      method: 'POST',
      token: expert2.token,
      body: {
        questions: [
          {
            targetSection: 'technical_requirements',
            questionText: 'Какая редакция 1С используется на складе?',
            answerFormat: 'single_choice',
            options: [
              { id: 'ut11', label: '1С:Управление торговлей 11' },
              { id: 'unf', label: '1С:УНФ' },
            ],
          },
          {
            targetSection: 'economics',
            questionText: 'Какова текущая стоимость часа простоя отгрузки?',
            answerFormat: 'number_or_range',
          },
        ],
      },
    });
    expect(askRes.status).toBe(200);
    const waitingReq = ExpertRequestSchema.parse(await askRes.json());
    expect(waitingReq.status).toBe('WAITING_FOR_CUSTOMER');
    expect(waitingReq.questions).toHaveLength(2);

    // Customer answers question 1 with option & question 2 with "Не знаю ответа" (isUnknownAnswer: true)
    const [q1, q2] = waitingReq.questions;
    if (!q1 || !q2) {
      throw new Error('Expected two open expert questions');
    }

    const ans1Res = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/questions/${q1.id}/answer`,
      {
        method: 'POST',
        token: customerToken,
        body: { selectedOptionIds: ['ut11'] },
      },
    );
    expect(ans1Res.status).toBe(200);

    const ans2Res = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/questions/${q2.id}/answer`,
      {
        method: 'POST',
        token: customerToken,
        body: { isUnknownAnswer: true },
      },
    );
    expect(ans2Res.status).toBe(200);
    const backInProgress = ExpertRequestSchema.parse(await ans2Res.json());
    expect(backInProgress.status).toBe('IN_PROGRESS');
    expect(backInProgress.questions.find((item) => item.id === q2.id)?.isUnknownAnswer).toBe(true);

    // Customer writes a message & expert sees it in /api/v1/expert/messages
    const msgRes = await requestJson(app, `/api/v1/expert/requests/${requestId}/messages`, {
      method: 'POST',
      token: customerToken,
      body: { body: 'Ответил на оба вопроса, ждём ваше заключение.' },
    });
    expect(msgRes.status).toBe(201);

    const feedRes = await requestJson(app, '/api/v1/expert/messages', { token: expert2.token });
    expect(feedRes.status).toBe(200);
    const feed = ExpertMessagesFeedResponseSchema.parse(await feedRes.json());
    expect(feed.threads.some((t) => t.requestId === requestId)).toBe(true);

    // 10. Expert 2 publishes erroneous conclusion v1, withdraws it, then publishes v2 -> revision -> v3
    const baseConclusionPayload = {
      overallResult: 'changes_required' as const,
      shortSummary:
        'Для переноса структурированных заявок между почтой, Битрикс24 и 1С:УТ 11 ИИ не требуется — рекомендуется детерминированная API-интеграция с очередью повторов.',
      reviewedSections: [
        {
          section: 'solution' as const,
          verdict: 'changes_required' as const,
          rationale: 'ИИ создаст лишние галлюцинации и расходы на структурированном обмене.',
          proposedChangeSummary: 'Перейти на интеграцию систем по API / вебхукам',
        },
        {
          section: 'technical_requirements' as const,
          verdict: 'changes_required' as const,
          rationale: 'Нужна идемпотентность обмена с 1С:УТ 11.',
          proposedChangeSummary: 'Добавить требование дедупликации заказов по внешнему ключу',
        },
      ],
      identifiedProblems: ['Избыточное усложнение архитектуры'],
      proposedChanges: [
        {
          id: 'chg-solution-1',
          targetSection: 'solution' as const,
          originalValue: 'Текущий подход из автодиагностики',
          newValue: 'Интеграция систем по API / вебхукам (без ИИ)',
          rationale: 'Надёжнее, дешевле в эксплуатации и быстрее запускается на пилоте.',
          criticality: 'major' as const,
          structuredPatch: {
            recommendedApproach: 'system_integration' as const,
          },
        },
        {
          id: 'chg-tech-1',
          targetSection: 'technical_requirements' as const,
          originalValue: 'Базовые требования',
          newValue: 'Обеспечить идемпотентный обмен с 1С:УТ 11 и журнал ошибок синхронизации.',
          rationale: 'Защита от дублей накладных при повторной доставке вебхуков.',
          criticality: 'critical' as const,
          structuredPatch: {
            addedConstraint:
              'Идемпотентный обмен с 1С:УТ 11 по внешнему идентификатору заявки и журнал ошибок.',
          },
        },
      ],
      alternativeSolutions: ['Готовый коннектор Битрикс24 ↔ 1С:УТ 11'],
      risksAndConstraints: ['Проверить доступность REST/OData в конфигурации 1С:УТ 11'],
      missingData: ['Точная стоимость часа простоя склада (зафиксировано как неизвестно)'],
      nextActions:
        'Применить рекомендации, утвердить обновлённую версию ТЗ и перейти к подбору интеграторов.',
    };

    const pub1Res = await requestJson(app, `/api/v1/expert/requests/${requestId}/conclusions`, {
      method: 'POST',
      token: expert2.token,
      body: baseConclusionPayload,
    });
    expect(pub1Res.status).toBe(200);
    const reqWithV1 = ExpertRequestSchema.parse(await pub1Res.json());
    expect(reqWithV1.status).toBe('CONCLUSION_READY');
    const v1Id = reqWithV1.latestConclusion?.id;
    if (!v1Id) {
      throw new Error('Expected published conclusion v1');
    }

    // Withdraw erroneous v1
    const withdrawRes = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/conclusions/${v1Id}/withdraw`,
      {
        method: 'POST',
        token: expert2.token,
        body: { reason: 'Уточняю формулировку ограничений по 1С:УТ 11' },
      },
    );
    expect(withdrawRes.status).toBe(200);
    expect(ExpertRequestSchema.parse(await withdrawRes.json()).status).toBe('IN_PROGRESS');

    // Publish v2
    const pub2Res = await requestJson(app, `/api/v1/expert/requests/${requestId}/conclusions`, {
      method: 'POST',
      token: expert2.token,
      body: baseConclusionPayload,
    });
    expect(pub2Res.status).toBe(200);
    expect(ExpertRequestSchema.parse(await pub2Res.json()).latestConclusion?.version).toBe(2);

    // Customer requests clarification (REVISION_REQUESTED) -> Expert publishes v3 (v2 superseded)
    const revReqRes = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/conclusion-decision`,
      {
        method: 'POST',
        token: customerToken,
        body: {
          decision: 'request_revision',
          note: 'Уточните ориентир бюджета под интеграцию без ИИ.',
        },
      },
    );
    expect(revReqRes.status).toBe(200);
    expect(
      CustomerConclusionDecisionResponseSchema.parse(await revReqRes.json()).request.status,
    ).toBe('REVISION_REQUESTED');

    const pub3Res = await requestJson(app, `/api/v1/expert/requests/${requestId}/conclusions`, {
      method: 'POST',
      token: expert2.token,
      body: baseConclusionPayload,
    });
    expect(pub3Res.status).toBe(200);
    const reqWithV3 = ExpertRequestSchema.parse(await pub3Res.json());
    expect(reqWithV3.latestConclusion?.version).toBe(3);
    expect(reqWithV3.conclusions.find((c) => c.version === 2)?.publicationStatus).toBe(
      'superseded',
    );

    // Contractor confidentiality before and after customer opt-in
    expect(
      await getSharedExpertConclusionForContractor(`Bearer ${executor.token}`, session.id),
    ).toBeNull();
    const shareRes = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/contractor-sharing`,
      {
        method: 'PATCH',
        token: customerToken,
        body: { shareConclusionWithContractors: true },
      },
    );
    expect(shareRes.status).toBe(200);
    expect(
      (await getSharedExpertConclusionForContractor(`Bearer ${executor.token}`, session.id))
        ?.conclusion.version,
    ).toBe(3);

    // 11. Customer accepts recommendations -> cascade recalculation + new TZ version + verified badge
    const prevTzVersion = session.result?.technicalSpec?.version ?? 1;
    const acceptRes = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/conclusion-decision`,
      {
        method: 'POST',
        token: customerToken,
        body: { decision: 'accept' },
      },
    );
    expect(acceptRes.status).toBe(200);
    const accepted = CustomerConclusionDecisionResponseSchema.parse(await acceptRes.json());
    expect(accepted.request.status).toBe('COMPLETED');
    expect(accepted.request.customerDecision).toBe('accepted');
    expect(accepted.request.paymentStatus).toBe('paid');
    expect(accepted.recalculatedDomains).toEqual(
      expect.arrayContaining(['solution', 'economics', 'technical_spec', 'matching_invalidated']),
    );
    expect(accepted.updatedTzVersion).toBe(prevTzVersion + 1);

    // Duplicate application is prevented (409)
    const duplicateAcceptRes = await requestJson(
      app,
      `/api/v1/expert/requests/${requestId}/conclusion-decision`,
      {
        method: 'POST',
        token: customerToken,
        body: { decision: 'accept' },
      },
    );
    expect(duplicateAcceptRes.status).toBe(409);

    // Verify DiagnosticSession TZ has "Проверено экспертом" badge active on current version,
    // preserves it when customer approves TZ, and automatically drops it when TZ changes!
    const updatedSessionRes = await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}`, {
      token: customerToken,
    });
    const updatedSession = DiagnosticSessionSchema.parse(await updatedSessionRes.json());
    expect(updatedSession.result?.aiAssessment.recommendedApproach).toBe('system_integration');
    expect(updatedSession.result?.aiAssessment.isAiNeeded).toBe(false);
    expect(updatedSession.result?.technicalSpec?.approvedAt).toBeNull();
    expect(isExpertVerificationBadgeActive(updatedSession.result?.technicalSpec)).toBe(true);

    // Customer approves the verified TZ -> badge remains active!
    const approveTzRes = await requestJson(
      app,
      `/api/v1/diagnostic/sessions/${session.id}/approve-tz`,
      {
        method: 'POST',
        token: customerToken,
        body: { customerNote: 'Утверждаем проверенное экспертом ТЗ' },
      },
    );
    expect(approveTzRes.status).toBe(200);
    const approvedSession = DiagnosticSessionSchema.parse(await approveTzRes.json());
    expect(approvedSession.result?.technicalSpec?.approvedAt).not.toBeNull();
    expect(isExpertVerificationBadgeActive(approvedSession.result?.technicalSpec)).toBe(true);

    // Customer modifies TZ requirements -> new TZ version is generated and badge automatically deactivates!
    await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/reopen-confirmation`, {
      method: 'POST',
      token: customerToken,
    });
    const reconfirmRes = await requestJson(
      app,
      `/api/v1/diagnostic/sessions/${session.id}/confirm`,
      {
        method: 'POST',
        token: customerToken,
        body: { decision: 'confirm', definedBudgetRub: 420_000 },
      },
    );
    expect(reconfirmRes.status).toBe(200);
    const modifiedSession = DiagnosticSessionSchema.parse(await reconfirmRes.json());
    expect(modifiedSession.result?.technicalSpec?.version).toBeGreaterThan(
      approvedSession.result?.technicalSpec?.version ?? 0,
    );
    expect(isExpertVerificationBadgeActive(modifiedSession.result?.technicalSpec)).toBe(false);
  });

  it('enforces FLOW 07 non-standard guardrails: outdated conclusion when project changed, deal-already-concluded block, unavailable notice, cancellation refund, and 07.06 profile/admission', async () => {
    const { token: customerToken, session } = await registerCustomerAndCompleteDiagnostic(
      app,
      'flow07-guardrails@test.local',
    );
    const manager = await loginRole(app, 'manager', MANAGER.email, MANAGER.password);
    const expert1 = await loginRole(app, 'expert', EXPERT_1.email, EXPERT_1.password);
    const expert2 = await loginRole(app, 'expert', EXPERT_2.email, EXPERT_2.password);

    // 07.06 Expert updates own profile
    const updateProfileRes = await requestJson(app, '/api/v1/expert/me/profile', {
      method: 'PUT',
      token: expert1.token,
      body: {
        headline: 'Ведущий архитектор интеграций Ассоциации',
        experienceDescription: '12 лет проектирования корпоративных интеграций 1С, CRM и ERP.',
        competencies: ['Интеграция информационных систем', 'Аудит и консалтинг'],
        industryExperience: ['Логистика, склад и транспорт'],
        technologyExperience: ['1С', 'PostgreSQL'],
        supportingMaterials: [
          { id: 'cert-1', label: 'Сертификат архитектора 1С', url: 'https://example.com/cert' },
        ],
        availability: 'unavailable',
      },
    });
    expect(updateProfileRes.status).toBe(200);
    expect(ExpertProfileSchema.parse(await updateProfileRes.json()).availability).toBe(
      'unavailable',
    );

    // Association suspends Expert 2 -> now NO expert is available!
    const suspendRes = await requestJson(app, `/api/v1/expert/profiles/${EXPERT_2.id}/admission`, {
      method: 'PATCH',
      token: manager.token,
      body: { admissionStatus: 'suspended', note: 'Отпуск' },
    });
    expect(suspendRes.status).toBe(200);

    // Submitting a request when no expert is available surfaces unavailableNotice & allows cancellation with refund
    const unavailReqRes = await requestJson(app, '/api/v1/expert/requests', {
      method: 'POST',
      token: customerToken,
      body: {
        sessionId: session.id,
        inspectionSubjects: ['technical_spec'],
        reason: 'Проверка перед публикацией',
        sharedMaterialsChecklist: ['technical_spec'],
        dataTransferConsent: true,
        acceptServiceTerms: true,
        submitImmediately: true,
      },
    });
    expect(unavailReqRes.status).toBe(200);
    const unavailReq = CreateOrOpenExpertRequestResponseSchema.parse(
      await unavailReqRes.json(),
    ).request;
    expect(unavailReq.unavailableNotice).toBeTruthy();

    const cancelRes = await requestJson(app, `/api/v1/expert/requests/${unavailReq.id}/cancel`, {
      method: 'POST',
      token: customerToken,
      body: { reason: 'Продолжим самостоятельно' },
    });
    expect(cancelRes.status).toBe(200);
    const cancelled = ExpertRequestSchema.parse(await cancelRes.json());
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.paymentStatus).toBe('refunded');

    // Re-admit Expert 2 & create a sequential 2nd request on the same project
    await requestJson(app, `/api/v1/expert/profiles/${EXPERT_2.id}/admission`, {
      method: 'PATCH',
      token: manager.token,
      body: { admissionStatus: 'admitted', availability: 'available' },
    });

    const req2Res = await requestJson(app, '/api/v1/expert/requests', {
      method: 'POST',
      token: customerToken,
      body: {
        sessionId: session.id,
        inspectionSubjects: ['technical_spec'],
        reason: 'Повторная заявка после появления эксперта',
        sharedMaterialsChecklist: ['technical_spec', 'solution_and_economics'],
        dataTransferConsent: true,
        acceptServiceTerms: true,
        submitImmediately: true,
      },
    });
    const req2 = CreateOrOpenExpertRequestResponseSchema.parse(await req2Res.json()).request;
    expect(req2.id).not.toBe(unavailReq.id);

    await requestJson(app, `/api/v1/expert/requests/${req2.id}/assign`, {
      method: 'POST',
      token: manager.token,
      body: { expertUserId: EXPERT_2.id },
    });
    await requestJson(app, `/api/v1/expert/requests/${req2.id}/work-draft`, {
      method: 'PUT',
      token: expert2.token,
      body: { conflictOfInterestConfirmed: true, sectionReviewsDraft: [] },
    });
    await requestJson(app, `/api/v1/expert/requests/${req2.id}/conclusions`, {
      method: 'POST',
      token: expert2.token,
      body: {
        overallResult: 'materials_correct',
        shortSummary: 'ТЗ составлено корректно.',
        reviewedSections: [
          {
            section: 'technical_spec',
            verdict: 'correct',
            rationale: 'Все требования консистентны.',
          },
        ],
        nextActions: 'Утверждать ТЗ и переходить к подбору.',
      },
    });

    // Project changes while conclusion is waiting -> freshness becomes outdated_project_changed & accept returns 409
    await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/reopen-confirmation`, {
      method: 'POST',
      token: customerToken,
    });
    await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/confirm`, {
      method: 'POST',
      token: customerToken,
      body: { decision: 'confirm', definedBudgetRub: 500_000 },
    });

    const staleCheckRes = await requestJson(app, `/api/v1/expert/requests/${req2.id}`, {
      token: customerToken,
    });
    expect(ExpertRequestSchema.parse(await staleCheckRes.json()).conclusionFreshness).toBe(
      'outdated_project_changed',
    );

    const staleAcceptRes = await requestJson(
      app,
      `/api/v1/expert/requests/${req2.id}/conclusion-decision`,
      {
        method: 'POST',
        token: customerToken,
        body: { decision: 'accept' },
      },
    );
    expect(staleAcceptRes.status).toBe(409);

    // Expert publishes refreshed v2 on current snapshot, then customer concludes a deal BEFORE accepting -> 409 DEAL_ALREADY_CONCLUDED
    await requestJson(app, `/api/v1/expert/requests/${req2.id}/conclusions`, {
      method: 'POST',
      token: expert2.token,
      body: {
        overallResult: 'materials_correct',
        shortSummary: 'Актуализированная версия ТЗ проверена.',
        reviewedSections: [
          {
            section: 'technical_spec',
            verdict: 'correct',
            rationale: 'Соответствует обновлённому бюджету.',
          },
        ],
        nextActions: 'Можно запускать сделку.',
      },
    });

    // Approve TZ and create + agree a Safe Deal on this session
    await requestJson(app, `/api/v1/diagnostic/sessions/${session.id}/approve-tz`, {
      method: 'POST',
      token: customerToken,
      body: {},
    });
    const createDealRes = await requestJson(app, '/api/v1/deals', {
      method: 'POST',
      token: customerToken,
      body: {
        sessionId: session.id,
        contractorId: 'contractor-demo-maria-kovaleva',
        format: 'safe_deal',
        agreedCostRub: 250_000,
        agreedTimelineDays: 30,
        expectedResultSummary: 'Интеграция 1С и CRM',
        observationWindowDays: 30,
      },
    });
    expect(createDealRes.status).toBe(201);
    const deal = ProjectDealSchema.parse(await createDealRes.json());
    const executor = await loginRole(app, 'executor', EXECUTOR.email, EXECUTOR.password);
    const agreeCustomerRes = await requestJson(app, `/api/v1/deals/${deal.id}/confirm-terms`, {
      method: 'POST',
      token: customerToken,
      body: { action: 'confirm' },
    });
    expect(agreeCustomerRes.status).toBe(200);
    const agreeRes = await requestJson(app, `/api/v1/deals/${deal.id}/confirm-terms`, {
      method: 'POST',
      token: executor.token,
      body: { action: 'confirm' },
    });
    expect(agreeRes.status).toBe(200);

    const dealBlockedAcceptRes = await requestJson(
      app,
      `/api/v1/expert/requests/${req2.id}/conclusion-decision`,
      {
        method: 'POST',
        token: customerToken,
        body: { decision: 'accept' },
      },
    );
    expect(dealBlockedAcceptRes.status).toBe(409);

    // Rejecting recommendations remains allowed and closes request cleanly
    const rejectRes = await requestJson(
      app,
      `/api/v1/expert/requests/${req2.id}/conclusion-decision`,
      {
        method: 'POST',
        token: customerToken,
        body: { decision: 'reject', note: 'Сделка уже согласована, оставляем текущие условия' },
      },
    );
    expect(rejectRes.status).toBe(200);
    expect(
      CustomerConclusionDecisionResponseSchema.parse(await rejectRes.json()).request
        .customerDecision,
    ).toBe('rejected');
  });
});

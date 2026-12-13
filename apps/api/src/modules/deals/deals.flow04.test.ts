import { handleError } from '@api/core/errors';
import { authRoutes, resetAuthRepository } from '@api/modules/auth';
import {
  businessProfileRoutes,
  resetBusinessProfileRepository,
} from '@api/modules/business-profile';
import { findContractorFullProfileById, resetContractorRepository } from '@api/modules/contractor';
import { diagnosticRoutes, resetDiagnosticRepository } from '@api/modules/diagnostic';
import { resetMatchingRepository } from '@api/modules/matching';
import { resetOrganizationsRepository } from '@api/modules/organizations';
import {
  AuthSessionResponseSchema,
  type CreateProjectDealRequest,
  CuratorWorkspaceResponseSchema,
  DiagnosticSessionSchema,
  type ProjectDeal,
  ProjectDealSchema,
} from '@app/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_DEAL_CONTRACTOR_ID } from './deals.seed';
import { dealsRoutes, resetDealsRepository } from './index';

const app = new OpenAPIHono()
  .onError(handleError)
  .route('/api/v1/auth', authRoutes)
  .route('/api/v1/business-profile', businessProfileRoutes)
  .route('/api/v1/diagnostic', diagnosticRoutes)
  .route('/api/v1/deals', dealsRoutes);

async function request(path: string, token?: string, body?: unknown, status = 200) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (token) headers.set('authorization', `Bearer ${token}`);
  const response = await app.request(`/api/v1/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const json: unknown = await response.json();
  expect(response.status, `${path}: ${JSON.stringify(json)}`).toBe(status);
  return json;
}

async function login(role: 'executor' | 'curator', password: string) {
  const session = await request(`auth/login/${role}`, undefined, {
    email: `${role}@demo.platform.ru`,
    password,
  });
  return AuthSessionResponseSchema.parse(session).token;
}

async function createCustomerProject() {
  const companyName = 'ООО Тест приёмки';
  const { token } = AuthSessionResponseSchema.parse(
    await request(
      'auth/register/customer',
      undefined,
      {
        email: 'flow04@example.ru',
        password: 'CustomerPass2026!',
        fullName: 'Анна Петрова',
        companyName,
      },
      201,
    ),
  );
  await request('business-profile/onboarding/complete', token, {
    customerTrack: 'knows_problem',
    companyName,
  });
  const rawQuery = 'Логистическая компания вручную сверяет сканы накладных ТТН и счета из 1С';
  let session = DiagnosticSessionSchema.parse(
    await request(
      'diagnostic/sessions',
      token,
      {
        requestType: 'knows_problem',
        rawQuery,
      },
      201,
    ),
  );
  const path = `diagnostic/sessions/${session.id}`;
  while (session.status === 'questioning' && session.currentQuestion) {
    const { id, slotKey, answerFormat, options } = session.currentQuestion;
    const answers = {
      single_choice: {
        selectedOptionIds: [
          slotKey === 'document_format_type' ? 'unstructured_scans_pdf' : options[0]?.id,
        ],
      },
      multi_choice: {
        selectedOptionIds:
          slotKey === 'current_it_systems' ? ['1c_erp', 'email_edo'] : [options[0]?.id],
      },
      yes_no_unknown: { yesNoValue: 'yes' },
      number_or_range: { rangeMin: 500, rangeMax: 800 },
      free_text: { textValue: rawQuery },
      file_upload: { skipped: true },
    };
    session = DiagnosticSessionSchema.parse(
      await request(`${path}/answers`, token, {
        questionId: id,
        answerFormat,
        ...answers[answerFormat],
      }),
    );
  }
  expect(session.status).toBe('awaiting_confirmation');
  await request(`${path}/confirm`, token, {
    decision: 'confirm',
    desiredTimeline: 'asap_pilot_2_4_weeks',
    definedBudgetRub: 650_000,
  });
  return { token, sessionId: session.id };
}

const pilot = {
  title: 'Пилот',
  deliverable: 'Рабочий модуль импорта',
  dueDays: 10,
  amountRub: 60_000,
};
const rollout = {
  title: 'Запуск',
  deliverable: 'Интеграция с 1С',
  dueDays: 20,
  amountRub: 120_000,
};
const artifact = { kind: 'link', title: 'Демо', urlOrReference: 'https://example.org/demo' };
const instructions = 'Откройте раздел импорта и загрузите файл.';
const regulationBasisNote = 'Пункт 4 регламента Ассоциации и платёжного партнёра';
const dispute = {
  category: 'tz_mismatch',
  description: 'Не согласован формат выгрузки',
  desiredResolution: 'Проверить результат по ТЗ',
  evidence: [artifact],
};

function stage(deal: ProjectDeal, index = 0) {
  const item = deal.stages?.[index];
  if (!item) throw new Error(`Не найден этап ${index + 1}`);
  return item;
}

async function profile() {
  const contractor = await findContractorFullProfileById(DEMO_DEAL_CONTRACTOR_ID);
  if (!contractor) throw new Error('Профиль исполнителя отсутствует');
  return contractor;
}

function curatorActions(curator: string, id: string) {
  const curatorPath = `deals/curator/deals/${id}`;
  async function queue() {
    return CuratorWorkspaceResponseSchema.parse(await request('deals/curator/queue', curator));
  }
  async function checkpoint(body: Record<string, unknown>) {
    return ProjectDealSchema.parse(
      await request(`${curatorPath}/checkpoint`, curator, {
        comment: 'Решение куратора по результатам проверки',
        ...body,
      }),
    );
  }
  async function settle(current: ProjectDeal) {
    const processing =
      current.financialOperations?.filter((op) => op.status === 'processing') ?? [];
    expect(processing.length).toBeGreaterThan(0);
    let result = current;
    for (const op of processing) {
      expect(result.closureSummary).toBeNull();
      result = ProjectDealSchema.parse(
        await request(`deals/${id}/financial-operations/${op.id}/confirm`, curator, {
          status: 'completed',
        }),
      );
      expect(result.financialOperations?.find((item) => item.id === op.id)).toMatchObject({
        status: 'completed',
        partnerConfirmedAt: expect.any(String),
      });
    }
    return result;
  }
  return { curatorPath, queue, checkpoint, settle };
}

async function startDeal(
  milestones: NonNullable<CreateProjectDealRequest['milestones']> = [pilot],
  offer: Partial<
    Pick<CreateProjectDealRequest, 'expectedResultSummary' | 'acceptanceCriteria'>
  > = {},
) {
  const { token: customer, sessionId } = await createCustomerProject();
  const executor = await login('executor', 'ExecutorDemo2026!');
  const curator = await login('curator', 'CuratorDemo2026!');
  const created = ProjectDealSchema.parse(
    await request(
      'deals',
      customer,
      {
        sessionId,
        contractorId: DEMO_DEAL_CONTRACTOR_ID,
        format: 'safe_deal',
        agreedCostRub: milestones.reduce((sum, item) => sum + item.amountRub, 0),
        agreedTimelineDays: milestones.reduce((sum, item) => sum + item.dueDays, 0),
        expectedResultSummary: 'Автоматическая обработка накладных',
        ...offer,
        acceptancePeriodDays: 1,
        milestones,
      },
      201,
    ),
  );
  const path = `deals/${created.id}`;
  async function post(token: string, action: string, body: unknown, status = 200) {
    return ProjectDealSchema.parse(await request(`${path}/${action}`, token, body, status));
  }
  async function reject(
    token: string,
    action: string,
    body: unknown,
    status: number,
    code: string,
  ) {
    expect(await request(`${path}/${action}`, token, body, status)).toMatchObject({
      error: { code },
    });
  }
  for (const token of [customer, executor]) {
    await post(token, 'confirm-terms', { action: 'confirm' });
  }
  const deal = await post(customer, 'reserve-payment', {});
  expect(stage(deal)).toMatchObject({ status: 'in_progress', fundingStatus: 'reserved' });

  function deliver(index = 0) {
    const item = stage(deal, index);
    return post(executor, `stages/${item.id}/deliver`, {
      description: 'Модуль протестирован, демо доступно по ссылке',
      fulfilledCriteriaIds: item.acceptanceCriteria.map((c) => c.id),
      artifacts: [artifact],
      usageInstructions: instructions,
    });
  }
  function accept(index = 0, launchedInProduction = false) {
    return post(customer, `stages/${stage(deal, index).id}/review`, {
      action: 'accept',
      launchedInProduction,
    });
  }
  function fundNext() {
    return post(customer, `stages/${stage(deal, 1).id}/fund`, {});
  }
  return {
    customer,
    executor,
    curator,
    deal,
    post,
    reject,
    deliver,
    accept,
    fundNext,
    ...curatorActions(curator, deal.id),
  };
}

describe('FLOW 04 — приёмка, споры и закрытие безопасной сделки', () => {
  beforeEach(() => {
    resetAuthRepository();
    resetOrganizationsRepository();
    resetBusinessProfileRepository();
    resetDiagnosticRepository();
    resetMatchingRepository();
    resetDealsRepository();
    resetContractorRepository();
  });
  afterEach(() => vi.useRealTimers());

  it('§2, 3, 10, 12–14: сдача по ТЗ, резерв следующего этапа, выплаты, FLOW 05 и публичность', async () => {
    const { deal, customer, executor, post, reject, deliver, accept, fundNext, settle } =
      await startDeal([{ ...pilot, usageInstructionsRequired: true }, rollout]);
    const first = stage(deal);
    expect(first.usageInstructionsRequired).toBe(true);
    await reject(
      executor,
      `stages/${first.id}/deliver`,
      { description: 'Модуль готов' },
      400,
      'USAGE_INSTRUCTIONS_REQUIRED',
    );
    const submitted = stage(await deliver());
    expect(submitted).toMatchObject({
      status: 'under_acceptance',
      currentSubmissionVersion: 1,
      acceptanceDueAt: expect.any(String),
      submissions: [
        {
          version: 1,
          usageInstructions: instructions,
          artifacts: [artifact],
          fulfilledCriteriaIds: first.acceptanceCriteria.map((c) => c.id),
        },
      ],
    });
    const waiting = await accept();
    expect(stage(waiting).status).toBe('accepted');
    expect(waiting.financialOperations).toContainEqual(
      expect.objectContaining({
        type: 'full_payout',
        stageId: first.id,
        status: 'processing',
        amountRub: pilot.amountRub,
      }),
    );
    expect(stage(waiting, 1)).toMatchObject({
      status: 'awaiting_start',
      fundingStatus: 'unfunded',
      currentDeadlineAt: null,
    });
    expect(waiting.attentionFlags?.hasUnderfundedNextStage).toBe(true);
    const funded = await fundNext();
    expect(stage(funded, 1)).toMatchObject({
      status: 'in_progress',
      currentDeadlineAt: expect.any(String),
    });
    expect(funded.attentionFlags?.hasUnderfundedNextStage).toBe(false);
    await deliver(1);
    const accepted = await accept(1, true);
    expect(
      accepted.financialOperations?.filter(
        (op) => op.type === 'full_payout' && op.status === 'processing',
      ),
    ).toHaveLength(2);
    const closed = await settle(accepted);
    expect(closed.safeDealStatus).toBe('awaiting_efficiency_evaluation');
    expect(closed.closureSummary).toMatchObject({
      outcome: 'completed',
      completedStagesCount: 2,
      totalPaidToContractorRub: 180_000,
      transitionedToEfficiencyEvaluation: true,
      payoutIndependentOfMetrics: true,
      portfolioCaseDraftId: expect.any(String),
      casePublicityControl: 'draft_awaiting_customer_control',
    });
    async function changePublicity(publicity: string) {
      const changed = await post(customer, 'case-publicity', { publicity });
      expect(changed.closureSummary?.casePublicityControl).toBe(publicity);
      const item = (await profile()).cases.find(
        (c) => c.id === closed.closureSummary?.portfolioCaseDraftId,
      );
      if (!item) throw new Error('Черновик кейса не создан');
      return item;
    }
    for (const publicity of ['public_with_client', 'public_anonymous']) {
      const hidden = await changePublicity('private_hidden');
      expect(hidden).toMatchObject({
        isNda: true,
        clientName: null,
        publicDisclosureScope: {
          hideClientName: true,
          hideProjectCost: true,
          hideArchitectureDetails: true,
          allowedResultSummary: expect.stringMatching(/^Кейс скрыт заказчиком/),
        },
      });
      const anonymous = publicity === 'public_anonymous';
      expect(await changePublicity(publicity)).toMatchObject({
        isNda: anonymous,
        clientName: anonymous ? null : deal.customerDisplayLabel,
        publicDisclosureScope: {
          hideClientName: anonymous,
          hideProjectCost: false,
          hideArchitectureDetails: false,
          allowedResultSummary: (hidden.resultDescription || hidden.solutionDescription).slice(
            0,
            280,
          ),
        },
      });
    }
  });

  it('§2, 13: явный отказ от инструкции имеет приоритет, оплата без внедрения не запускает FLOW 05', async () => {
    const { deal, post, executor, accept, settle } = await startDeal([
      {
        ...pilot,
        deliverable: 'Руководство пользователя',
        usageInstructionsRequired: false,
      },
    ]);
    expect(stage(deal).usageInstructionsRequired).toBe(false);
    await post(executor, `stages/${stage(deal).id}/deliver`, { description: 'Готов к проверке' });
    const closed = await settle(await accept(0, false));
    expect(closed).toMatchObject({
      safeDealStatus: 'completed',
      launchedInProductionAt: null,
      closureSummary: {
        outcome: 'completed',
        transitionedToEfficiencyEvaluation: false,
        totalPaidToContractorRub: pilot.amountRub,
        payoutIndependentOfMetrics: true,
      },
    });
  });

  it('§2: условие из текста результата или критериев действует только на соответствующий этап', async () => {
    const { deal, executor, reject } = await startDeal([
      { ...pilot, deliverable: 'Документация по эксплуатации модуля' },
      { ...rollout, acceptanceCriteria: ['Приложено руководство пользователя'] },
      pilot,
    ]);
    expect(deal.stages?.map((item) => item.usageInstructionsRequired)).toEqual([true, true, false]);
    await reject(
      executor,
      `stages/${stage(deal).id}/deliver`,
      {
        description: 'Передача модуля',
        usageInstructions: '   ',
      },
      400,
      'USAGE_INSTRUCTIONS_REQUIRED',
    );
  });

  it.each([
    { expectedResultSummary: 'Модуль импорта и инструкция по использованию' },
    { acceptanceCriteria: 'Передана эксплуатационная документация' },
  ])(
    '§2: требование оффера распространяется на все этапы без явного исключения (%o)',
    async (offer) => {
      const { deal } = await startDeal(
        [pilot, { ...rollout, usageInstructionsRequired: false }],
        offer,
      );
      expect(deal.stages?.map((item) => item.usageInstructionsRequired)).toEqual([true, false]);
    },
  );

  it('§3–4: помощь куратора и три итерации доработки с эскалацией со второй', async () => {
    const { deal, customer, post, reject, deliver, accept, queue } = await startDeal();
    const first = stage(deal);
    const path = `stages/${first.id}/review`;
    const criterion = first.acceptanceCriteria[0];
    if (!criterion) throw new Error('Нет критериев приёмки');
    await deliver();
    const help = await post(customer, path, {
      action: 'request_curator_help',
      criteriaVerdicts: { [criterion.id]: 'cannot_verify' },
    });
    expect(help.attentionFlags?.hasCuratorHelpRequest).toBe(true);
    expect(stage(help).latestCriteriaVerdicts[criterion.id]).toBe('cannot_verify');
    expect((await queue()).attentionDealIds).toContain(deal.id);
    await reject(customer, path, { action: 'return_for_rework' }, 400, 'REWORK_REMARKS_REQUIRED');
    for (const iteration of [1, 2, 3]) {
      const rework = await post(customer, path, {
        action: 'return_for_rework',
        remarks: 'Исправить сверку сумм',
        proposedFixDays: 2,
        criteriaVerdicts: { [criterion.id]: 'not_fulfilled' },
        evidence: [artifact],
      });
      expect(stage(rework).status).toBe('in_rework');
      expect(stage(rework).reworkRequests.at(-1)).toMatchObject({
        iteration,
        escalatedToCurator: iteration >= 2,
        isFreeWithinAgreedTz: true,
        unfulfilledCriteriaIds: [criterion.id],
        reviewScope: iteration === 1 ? 'initial_unified' : 'recheck_fixes_regressions_hidden',
      });
      expect(rework.attentionFlags?.hasReworkEscalation).toBe(iteration >= 2);
      expect(rework.attentionFlags?.hasCuratorHelpRequest).toBe(false);
      const submitted = stage(await deliver());
      expect(submitted.currentSubmissionVersion).toBe(iteration + 1);
      expect(submitted.submissions).toHaveLength(iteration + 1);
    }
    const accepted = await accept();
    expect(stage(accepted).status).toBe('accepted');
    expect(accepted.attentionFlags?.hasReworkEscalation).toBe(false);
  });

  it('§5: оффер меняется только после всех согласований и однократного резерва разницы', async () => {
    const { deal, customer, executor, curator, post, reject } = await startDeal();
    const change = {
      reasonCategory: 'other',
      description: 'Дополнительная выгрузка данных',
      affectedStageIds: [stage(deal).id],
      newCostRub: 75_000,
      newTimelineDays: 13,
      updatedAcceptanceCriteria: 'Выгрузка в CSV работает',
    };
    await reject(customer, 'terms-changes', change, 400, 'CUSTOM_REASON_REQUIRED');
    const proposed = await post(
      customer,
      'terms-changes',
      { ...change, customReason: 'Обновление регламента' },
      201,
    );
    const path = `terms-changes/${proposed.termsChangeRequests?.[0]?.id}/respond`;
    const reserve = { action: 'confirm_additional_reserve' };
    await reject(customer, path, reserve, 409, 'TERMS_CHANGE_NOT_READY_FOR_RESERVE');
    const approved = await post(curator, path, { action: 'curator_approve' });
    await reject(customer, path, reserve, 409, 'TERMS_CHANGE_NOT_READY_FOR_RESERVE');
    const confirmed = await post(executor, path, { action: 'confirm' });
    expect(confirmed.termsChangeRequests?.[0]).toMatchObject({
      status: 'awaiting_additional_reserve',
      additionalReserveRequiredRub: 15_000,
    });
    for (const pending of [proposed, approved, confirmed]) {
      expect(pending.agreedCostRub).toBe(deal.agreedCostRub);
      expect(pending.agreedTimelineDays).toBe(deal.agreedTimelineDays);
      expect(pending.offerVersions).toEqual(deal.offerVersions);
      expect(pending.financialOperations).toEqual(deal.financialOperations);
    }
    const applied = await post(customer, path, reserve);
    expect(applied.termsChangeRequests?.[0]).toMatchObject({
      status: 'applied',
      additionalReserveConfirmedAt: expect.any(String),
    });
    expect(applied).toMatchObject({ agreedCostRub: 75_000, agreedTimelineDays: 13 });
    expect(applied.offerVersions.at(-1)).toMatchObject({
      version: 2,
      costRub: 75_000,
      timelineDays: 13,
    });
    expect(stage(applied)).toMatchObject({
      amountRub: 75_000,
      dueDays: 13,
      acceptanceCriteria: [{ title: change.updatedAcceptanceCriteria }],
    });
    expect(applied.financialOperations?.at(-1)).toMatchObject({
      type: 'reserve',
      amountRub: 15_000,
      status: 'completed',
    });
    expect(applied.deadlineHistory.at(-1)).toMatchObject({
      delayReasonCode: 'agreed_scope_change',
      faultParty: 'mutual',
    });
    expect((await profile()).transactionalReputation.contractorFaultDelaysCount).toBe(0);
    await reject(customer, path, reserve, 409, 'ADDITIONAL_RESERVE_ALREADY_CONFIRMED');
  });

  it('§7–8: спор исполнителя не затрагивает оплаченный этап, решение принимают обе стороны', async () => {
    const { deal, customer, executor, curator, post, reject, deliver, accept, fundNext, settle } =
      await startDeal([pilot, rollout]);
    await deliver();
    await settle(await accept());
    await fundNext();
    await reject(
      customer,
      'disputes',
      { ...dispute, stageId: stage(deal).id },
      409,
      'ACCEPTED_STAGE_PROTECTED',
    );
    const opened = await post(
      executor,
      'disputes',
      { ...dispute, stageId: stage(deal, 1).id },
      201,
    );
    expect(stage(opened)).toMatchObject({ status: 'accepted', fundingStatus: 'paid_out' });
    expect(stage(opened, 1).status).toBe('suspended');
    expect(opened.disputes[0]).toMatchObject({
      openedByRole: 'executor',
      status: 'open',
      payoutSuspended: true,
    });
    expect(opened.reputationTransfer?.obligationBreachStatus).toBe('under_review');
    expect((await profile()).transactionalReputation.justifiedClaimsCount).toBe(0);
    const path = `disputes/${opened.disputes[0]?.id}/action`;
    const review = await post(curator, path, {
      action: 'start_review',
      comment: 'Проверка результата',
    });
    expect(review.disputes[0]?.status).toBe('under_review');
    const expert = await post(curator, path, {
      action: 'involve_expert',
      comment: 'Эксперт проверил интеграцию',
    });
    expect(expert.disputes[0]?.expertInvolved).toBe(true);
    const proposed = await post(curator, path, {
      action: 'propose_resolution',
      resolutionType: 'full_acceptance_and_payout',
      comment: 'Результат соответствует ТЗ',
    });
    expect(proposed.disputes[0]?.status).toBe('awaiting_agreement');
    const agree = { action: 'party_confirm_agreement', comment: 'Подтверждаю' };
    const first = await post(customer, path, agree);
    expect(first.disputes[0]).toMatchObject({
      customerAgreed: true,
      contractorAgreed: false,
      status: 'awaiting_agreement',
    });
    const resolved = await post(executor, path, agree);
    expect(resolved.disputes[0]).toMatchObject({
      status: 'resolved',
      resolutionBasis: 'mutual_agreement',
    });
    expect(stage(resolved, 1).status).toBe('accepted');
    const closed = await settle(resolved);
    expect(closed).toMatchObject({
      safeDealStatus: 'completed',
      launchedInProductionAt: null,
      closureSummary: {
        transitionedToEfficiencyEvaluation: false,
        totalPaidToContractorRub: 180_000,
      },
    });
  });

  it.each([true, false])(
    '§8, 10, 12: частичная приёмка первого этапа, следующий зарезервирован = %s',
    async (funded) => {
      const { deal, customer, curator, post, reject, fundNext, settle, deliver, accept } =
        await startDeal([pilot, rollout]);
      if (funded) {
        expect(stage(await fundNext(), 1)).toMatchObject({
          status: 'awaiting_start',
          currentDeadlineAt: null,
        });
      }
      const opened = await post(customer, 'disputes', { ...dispute, stageId: stage(deal).id }, 201);
      const path = `disputes/${opened.disputes[0]?.id}/action`;
      const decision = {
        action: 'resolve_by_regulation',
        resolutionType: 'partial_acceptance_and_payout',
        payoutToContractorRub: 40_000,
        refundToCustomerRub: 20_000,
        comment: 'Принята часть функций',
      };
      await reject(curator, path, decision, 400, 'REGULATION_BASIS_REQUIRED');
      const result = await post(curator, path, { ...decision, regulationBasisNote });
      expect(result.disputes[0]).toMatchObject({
        status: 'resolved',
        resolutionBasis: 'association_regulation',
        regulationBasisNote,
      });
      expect(stage(result).status).toBe('partially_accepted');
      expect(result.dealOutcome).toBeNull();
      expect(result.safeDealStatus).toBe(funded ? 'in_progress' : 'awaiting_payment_reservation');
      expect(stage(result, 1)).toMatchObject({
        status: funded ? 'in_progress' : 'awaiting_start',
        currentDeadlineAt: funded ? expect.any(String) : null,
      });
      expect(result.attentionFlags?.hasUnderfundedNextStage).toBe(!funded);
      expect(result.financialOperations?.slice(-2)).toMatchObject([
        { type: 'partial_payout', amountRub: 40_000 },
        { type: 'partial_refund', amountRub: 20_000 },
      ]);
      expect((await settle(result)).closureSummary).toBeNull();
      if (!funded) await fundNext();
      await deliver(1);
      const closed = await settle(await accept(1));
      expect(closed.closureSummary).toMatchObject({
        outcome: 'partially_completed',
        totalPaidToContractorRub: 160_000,
        totalRefundedToCustomerRub: 20_000,
      });
    },
  );

  it('§9, 12–14: прекращение по согласию сторон сохраняет оплаченный этап и права', async () => {
    const { customer, executor, curator, post, reject, deliver, accept, fundNext, settle } =
      await startDeal([pilot, rollout]);
    await deliver();
    await settle(await accept());
    await fundNext();
    const reason = 'Заказчик приостановил внедрение';
    const proposed = await post(
      executor,
      'terminations',
      {
        scenario: 'mutual_consent',
        reason,
        description: 'Завершаем проект после пилота',
        completedWorkSummary: pilot.deliverable,
        proposedPayoutToContractorRub: 0,
        proposedRefundToCustomerRub: rollout.amountRub,
      },
      201,
    );
    const path = `terminations/${proposed.terminations?.[0]?.id}/respond`;
    const ipTransferTermsNote = 'Исходники пилота переданы заказчику после оплаты.';
    const finalize = { action: 'curator_finalize', ipTransferTermsNote };
    await reject(curator, path, finalize, 409, 'MUTUAL_CONSENT_REQUIRED');
    const confirmed = await post(customer, path, { action: 'confirm' });
    expect(confirmed.terminations?.[0]?.status).toBe('awaiting_curator');
    expect(confirmed.attentionFlags?.hasPendingTermination).toBe(true);
    const finalized = await post(curator, path, finalize);
    expect(finalized.terminations?.[0]).toMatchObject({
      status: 'finalized',
      acceptedDeliverablesSummary: pilot.deliverable,
      ipTransferTermsNote,
    });
    expect(finalized.financialOperations?.at(-1)).toMatchObject({
      type: 'full_refund',
      status: 'processing',
    });
    const closed = await settle(finalized);
    expect(closed.stages?.map((item) => item.status)).toEqual(['accepted', 'cancelled']);
    expect(closed.closureSummary).toMatchObject({
      outcome: 'partially_completed',
      completedStagesCount: 1,
      terminationReason: reason,
      totalPaidToContractorRub: pilot.amountRub,
      totalRefundedToCustomerRub: rollout.amountRub,
    });
  });

  it('§6, 11, 15: куратор может принять этап только после истечения срока, задержка заказчика нейтральна', async () => {
    const { deal, curator, curatorPath, deliver } = await startDeal();
    const submitted = stage(await deliver());
    const path = `${curatorPath}/stages/${submitted.id}/unilateral-acceptance`;
    expect(await request(path, curator, { regulationBasisNote }, 409)).toMatchObject({
      error: { code: 'ACCEPTANCE_NOT_OVERDUE' },
    });
    if (!submitted.acceptanceDueAt) throw new Error('Нет срока приёмки');
    vi.setSystemTime(Date.parse(submitted.acceptanceDueAt) + 1);
    // The original session expires before the acceptance deadline.
    const nextSession = await login('curator', 'CuratorDemo2026!');
    const { queue, checkpoint, settle } = curatorActions(nextSession, deal.id);
    const workspace = await queue();
    expect(workspace.attentionDealIds).toContain(deal.id);
    const overdue = workspace.deals.find((item) => item.id === deal.id);
    expect(overdue?.attentionFlags?.isAcceptanceOverdue).toBe(true);
    expect(overdue?.stages?.[0]?.isAcceptanceOverdue).toBe(true);
    const before = (await profile()).transactionalReputation.contractorFaultDelaysCount;
    const delayed = await checkpoint({
      action: 'record_delay_fault',
      stageId: submitted.id,
      faultParty: 'customer',
      delayReasonCode: 'customer_delay',
    });
    expect(delayed.reputationTransfer?.delayResponsibility).toBe('customer');
    expect(stage(delayed).delayFaultParty).toBe('customer');
    const accepted = ProjectDealSchema.parse(
      await request(path, nextSession, { regulationBasisNote }),
    );
    expect(stage(accepted)).toMatchObject({
      status: 'accepted',
      isAcceptanceOverdue: false,
      unilateralAcceptanceNote: expect.stringContaining(regulationBasisNote),
    });
    const closed = await settle(accepted);
    expect(closed.closureSummary?.delayReasons).toContain('customer_delay');
    expect(closed.reputationTransfer?.delayResponsibility).toBe('customer');
    expect((await profile()).transactionalReputation.contractorFaultDelaysCount).toBe(before);
  });

  it('§6, 8, 13, 15: отмена последнего нарушения пересчитывает FLOW 06 даже после спора по вине исполнителя', async () => {
    const { deal, customer, curator, post, checkpoint, settle } = await startDeal();
    const opened = await post(customer, 'disputes', { ...dispute, stageId: stage(deal).id }, 201);
    const record = { action: 'record_violation', violationId: 'missing-export' };
    const revoke = { action: 'revoke_violation', violationId: record.violationId };
    const recorded = await checkpoint(record);
    expect(recorded.activeViolationIds).toEqual([record.violationId]);
    expect(recorded.reputationTransfer?.obligationBreachStatus).toBe('confirmed');
    expect((await checkpoint(record)).activeViolationIds).toEqual([record.violationId]);
    const resolved = await post(curator, `disputes/${opened.disputes[0]?.id}/action`, {
      action: 'resolve_by_regulation',
      resolutionType: 'partial_acceptance_and_payout',
      faultParty: 'contractor',
      regulationBasisNote,
      comment: 'Один из форматов не поддерживается',
    });
    expect(resolved.dealOutcome).toBe('partially_completed');
    const closed = await settle(resolved);
    expect(closed.closureSummary?.confirmedViolationsCount).toBe(1);
    const second = await checkpoint({ ...record, violationId: 'missing-logs' });
    expect(second.closureSummary?.confirmedViolationsCount).toBe(2);
    const remaining = await checkpoint(revoke);
    expect(remaining.activeViolationIds).toEqual(['missing-logs']);
    expect(remaining.closureSummary?.confirmedViolationsCount).toBe(1);
    expect(remaining.reputationTransfer?.obligationBreachStatus).toBe('confirmed');
    const revoked = await checkpoint({ ...revoke, violationId: 'missing-logs' });
    expect(revoked.activeViolationIds).toEqual([]);
    expect(revoked.closureSummary?.confirmedViolationsCount).toBe(0);
    expect(revoked.disputes[0]).toMatchObject({ status: 'resolved', faultParty: 'contractor' });
    expect(revoked.reputationTransfer?.obligationBreachStatus).toBe('not_confirmed');
    expect((await profile()).reputationSnapshot?.transactional.confirmedViolationsCount).toBe(0);
  });

  it('§15: при открытом споре отмена нарушения возвращает статус under_review', async () => {
    const { deal, customer, post, checkpoint, queue } = await startDeal();
    await post(customer, 'disputes', { ...dispute, stageId: stage(deal).id }, 201);
    const recorded = await checkpoint({ action: 'record_violation' });
    const violationId = recorded.activeViolationIds?.[0];
    expect(violationId).toBeTruthy();
    const revoked = await checkpoint({ action: 'revoke_violation', violationId });
    expect(revoked.reputationTransfer?.obligationBreachStatus).toBe('under_review');
    const refreshed = (await queue()).deals.find((item) => item.id === deal.id);
    expect(refreshed?.activeViolationIds).toEqual([]);
    expect(refreshed?.reputationTransfer?.obligationBreachStatus).toBe('under_review');
  });

  it('reserve-payment на многоэтапной сделке не сбрасывает принятый этап 1 и запускает следующий этап', async () => {
    const { customer, post, deliver, accept, settle } = await startDeal([pilot, rollout]);
    await deliver();
    const paidFirst = await settle(await accept());
    expect(stage(paidFirst, 0)).toMatchObject({ status: 'accepted', fundingStatus: 'paid_out' });
    expect(stage(paidFirst, 1)).toMatchObject({
      status: 'awaiting_start',
      fundingStatus: 'unfunded',
    });

    const reservedNext = await post(customer, 'reserve-payment', {
      paymentReferenceHint: 'escrow-stage-2',
    });
    expect(stage(reservedNext, 0)).toMatchObject({ status: 'accepted', fundingStatus: 'paid_out' });
    expect(stage(reservedNext, 1)).toMatchObject({
      status: 'in_progress',
      fundingStatus: 'reserved',
    });
  });
});

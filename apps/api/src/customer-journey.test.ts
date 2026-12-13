import { createApp } from '@api/app';
import { llmGateway } from '@api/core/llm';
import {
  AuthSessionResponseSchema,
  BusinessDocumentSchema,
  CommercialProposalVersionSchema,
  CustomerNotificationsSchema,
  CustomerRecommendationsSchema,
  DealMaterialSchema,
  DiagnosticSessionSchema,
  ListContractorCatalogueResponseSchema,
  ListDiagnosticSessionsResponseSchema,
  MarketplaceOrderSchema,
  OrderBidSchema,
  OrderChatThreadSchema,
  PhoneOtpChallengeSchema,
  PhoneOtpVerificationSchema,
  ProjectDealSchema,
  RefineCustomerDiagnosisResponseSchema,
  SendCollaborationProposalsResponseSchema,
  ThreadCollaborationStateResponseSchema,
} from '@app/shared';
import { expect, it, vi } from 'vitest';

it('runs the PoDelu customer journey from phone login to accepted work and measured results', async () => {
  const app = createApp();
  async function request(
    path: string,
    options: { token?: string; body?: unknown; status?: number; method?: string } = {},
  ) {
    const headers = new Headers();
    if (options.token) headers.set('authorization', `Bearer ${options.token}`);
    const multipart = options.body instanceof FormData;
    if (options.body !== undefined && !multipart) headers.set('content-type', 'application/json');
    const response = await app.request(`/api/v1/${path}`, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      body: multipart ? (options.body as FormData) : JSON.stringify(options.body),
      headers,
    });
    expect(response.status, `${path} ${response.ok ? '' : await response.clone().text()}`).toBe(
      options.status ?? 200,
    );
    return response;
  }

  const identity = { phone: '8 (900) 000-00-00', role: 'customer' };
  const issue = PhoneOtpChallengeSchema.parse(
    await (await request('auth/otp/request', { body: identity })).json(),
  );
  expect(issue).toMatchObject({ phone: '+79000000000', devCode: '1234', existingUser: true });
  const login = PhoneOtpVerificationSchema.parse(
    await (
      await request('auth/otp/verify', {
        body: { ...identity, code: issue.devCode },
      })
    ).json(),
  );
  if (login.status !== 'authenticated') throw new Error('Demo customer was not seeded');
  expect(login.user.isDemo).toBe(true);
  const token = login.token;
  const customer = (path: string, body?: unknown, status = 200, method?: string) =>
    request(path, { token, body, status, method });
  const executor = AuthSessionResponseSchema.parse(
    await (
      await request('auth/login/executor', {
        body: { email: 'executor@demo.platform.ru', password: 'ExecutorDemo2026!' },
      })
    ).json(),
  ).token;

  const curator = AuthSessionResponseSchema.parse(
    await (
      await request('auth/login/curator', {
        body: { email: 'curator@demo.platform.ru', password: 'CuratorDemo2026!' },
      })
    ).json(),
  ).token;

  const catalog = ListContractorCatalogueResponseSchema.parse(
    await (await request('matching/contractors')).json(),
  );
  expect(catalog.contractors.length).toBeGreaterThanOrEqual(30);
  const favorite = catalog.contractors[0]?.contractor.id;
  expect(favorite).toBeTruthy();
  await customer(
    'auth/me',
    { favoriteContractorIds: [favorite], prefillCompany: false },
    200,
    'PATCH',
  );
  const favorites = ListContractorCatalogueResponseSchema.parse(
    await (await customer('matching/contractors?favoriteOnly=true')).json(),
  );
  expect(favorites.contractors.map(({ contractor }) => contractor.id)).toEqual([favorite]);

  const attachment = new FormData();
  attachment.set(
    'file',
    new File(['Теряем заявки из мессенджеров и не успеваем заносить их в CRM.'], 'brief.txt'),
  );
  attachment.set('kind', 'technical_spec');
  const uploaded = BusinessDocumentSchema.parse(
    await (await customer('business-profile/documents', attachment, 201)).json(),
  );
  expect(uploaded.extractionStatus).toBe('extracted');
  expect(
    await (await customer(`business-profile/documents/${uploaded.id}/download`)).text(),
  ).toContain('Теряем заявки');

  const started = DiagnosticSessionSchema.parse(
    await (
      await customer(
        'diagnostic/sessions',
        {
          requestType: 'knows_problem',
          documentIds: [uploaded.id],
          businessDescription: 'Оптовая продажа запчастей',
        },
        201,
      )
    ).json(),
  );
  const diagnostic = `diagnostic/sessions/${started.id}`;
  const project = `matching/projects/${started.id}`;
  const record = DiagnosticSessionSchema.parse(
    await (
      await customer(`${diagnostic}/brief`, {
        industry: 'Торговля',
        priority: 'Каждый день',
        areas: ['Продажи', 'Аналитика'],
        system: 'Да',
        software: 'amoCRM',
        expected: 'Сократить время ответа на заявки до 15 минут',
        additional: 'Отчёты сводятся вручную',
        company: 'ООО АвтоТест',
        scale: '51–250 человек',
      })
    ).json(),
  );
  expect(record.diagnosisPairs?.length).toBeGreaterThanOrEqual(2);
  expect(record.companyContext?.company).toBe('ООО АвтоТест');
  await customer(`${project}/recommendations`, undefined, 409);
  const generate = () => customer(`${diagnostic}/generate-tz`, {});
  // Keep generation in flight while the same customer retries from another tab.
  const complete = llmGateway.complete.bind(llmGateway);
  const calls = vi.spyOn(llmGateway, 'complete').mockImplementation(async (request) => {
    if (request.operation === 'diagnostic.customer_generate_tz') {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return complete(request);
  });
  const [first, duplicate] = await Promise.all([generate(), generate()]).finally(() => {
    calls.mockRestore();
  });
  const generated = DiagnosticSessionSchema.parse(await first.json());
  expect(DiagnosticSessionSchema.parse(await duplicate.json())).toEqual(generated);
  expect(generated.tzDocument).toMatchObject({
    version: 1,
    confirmed: true,
    approvedVersion: null,
  });

  const approval = {
    version: 1,
    notes: 'Пилот для одного отдела',
    budgetMin: 350000,
    budgetMax: 540000,
    weeksMin: 6,
    weeksMax: 9,
  };
  await customer(`${diagnostic}/approve-tz`, approval);
  const firstOrder = MarketplaceOrderSchema.parse(
    await (
      await customer(
        `${project}/marketplace`,
        {
          hideCompanyName: true,
          hideWebsite: true,
        },
        201,
      )
    ).json(),
  );
  expect(firstOrder).toMatchObject({
    budgetMinRub: 350000,
    budgetMaxRub: 540000,
    durationDays: 63,
  });
  await customer(`${diagnostic}/approve-tz`, approval);
  const sameApproval = MarketplaceOrderSchema.parse(
    await (await customer(`${project}/marketplace/lifecycle`, { action: 'resume' })).json(),
  );
  expect(sameApproval.publicationLifecycle).toBe('published');
  await customer(`${diagnostic}/approve-tz`, { ...approval, notes: 'Пилот для двух отделов' });
  await customer(`${project}/marketplace/lifecycle`, { action: 'resume' }, 409);

  const question = { pairIndex: 0, mode: 'solution', prompt: 'Предложить вариант без ИИ' };
  const preview = RefineCustomerDiagnosisResponseSchema.parse(
    await (await customer(`${diagnostic}/refine`, { ...question, apply: false })).json(),
  );
  const unchanged = DiagnosticSessionSchema.parse(await (await customer(diagnostic)).json());
  expect(unchanged.tzDocument?.approvedVersion).toBe(1);
  const updated = RefineCustomerDiagnosisResponseSchema.parse(
    await (
      await customer(`${diagnostic}/refine`, {
        ...question,
        previewToken: preview.previewToken,
        apply: true,
      })
    ).json(),
  );
  expect(updated.session?.diagnosisPairs?.[0]).toEqual(preview.proposedPair);
  expect(updated.session?.tzDocument).toMatchObject({
    version: 1,
    confirmed: false,
    approvedVersion: null,
  });
  expect(updated.session?.refinementHistory).toHaveLength(1);
  await customer(
    `${diagnostic}/refine`,
    { ...question, previewToken: preview.previewToken, apply: true },
    409,
  );
  await customer(`${project}/marketplace/lifecycle`, { action: 'resume' }, 409);
  const newTz = DiagnosticSessionSchema.parse(await (await generate()).json());
  expect(newTz.tzDocument?.version).toBe(2);
  await customer(`${diagnostic}/approve-tz`, approval, 409);
  await customer(`${diagnostic}/approve-tz`, { ...approval, version: 2 });

  const match = async (withHistory: boolean) =>
    CustomerRecommendationsSchema.parse(
      await (await customer(`${project}/recommendations?withHistory=${withHistory}`)).json(),
    );
  const base = await match(false);
  const history = await match(true);
  expect(base.tzVersion).toBe(2);
  expect(base.contractors.length).toBeGreaterThan(0);
  expect(history.contractors.map(({ id }) => id).sort()).toEqual(
    base.contractors.map(({ id }) => id).sort(),
  );
  expect(base.contractors.map((item) => item.baseRank)).toEqual(
    base.contractors.map((item) => item.baseRank).sort((a, b) => a - b),
  );

  const order = MarketplaceOrderSchema.parse(
    await (
      await customer(
        `${project}/marketplace`,
        {
          hideCompanyName: true,
          hideWebsite: true,
        },
        201,
      )
    ).json(),
  );
  expect(order.approvedTzSnapshot.version).toBe(2);
  const seeProjects = async () =>
    ListDiagnosticSessionsResponseSchema.parse(
      await (await customer('diagnostic/sessions')).json(),
    ).sessions.find((session) => session.id === started.id);
  expect(await seeProjects()).toMatchObject({ projectStatus: 'На бирже', tzVersion: 2 });
  const bid = OrderBidSchema.parse(
    await (
      await request(`matching/marketplace/orders/${order.id}/bids`, {
        token: executor,
        body: {
          mode: 'estimate',
          proposedCostRub: 480000,
          costType: 'fixed',
          proposedTimelineDays: 42,
          coverLetter: 'Готовы провести пилот',
          attachedCaseIds: [],
        },
        status: 201,
      })
    ).json(),
  );
  const invitation = SendCollaborationProposalsResponseSchema.parse(
    await (
      await customer(
        `${project}/proposals`,
        {
          contractorIds: [bid.contractorId, 'unavailable-contractor'],
          coverLetter: 'Приглашаем на пилот',
          tzVersion: 2,
          tzSnapshot: order.approvedTzSnapshot,
          notes: approval.notes,
        },
        201,
      )
    ).json(),
  );
  expect(invitation.failed).toMatchObject([{ contractorId: 'unavailable-contractor' }]);
  expect(invitation.createdProposals[0]?.statusHistory).toMatchObject([
    { status: 'sent', tzVersion: 2 },
  ]);
  const decide = `${project}/bids/${bid.id}/decide`;
  expect(
    OrderBidSchema.parse(await (await customer(decide, { decision: 'in_review' })).json()).status,
  ).toBe('under_review');
  expect(
    OrderBidSchema.parse(
      await (await customer(decide, { decision: 'selected' })).json(),
    ).statusHistory?.map((item) => item.status),
  ).toEqual(['sent', 'under_review', 'selected']);
  expect(await seeProjects()).toMatchObject({
    projectStatus: 'Исполнитель выбран',
    chosenContractorId: bid.contractorId,
  });

  const threadPath = `matching/threads/${bid.threadId}`;
  const chat = new FormData();
  chat.set('body', 'Материалы к пилоту');
  chat.set('file', new File(['Пилот отдела продаж'], 'details.txt'));
  const thread = OrderChatThreadSchema.parse(
    await (await request(`${threadPath}/attachments`, { token: executor, body: chat })).json(),
  );
  const sentFile = thread.messages.at(-1)?.attachment;
  expect(sentFile?.name).toBe('details.txt');
  expect(await (await customer(`${threadPath}/attachments/${sentFile?.id}`)).text()).toBe(
    'Пилот отдела продаж',
  );
  const notices = CustomerNotificationsSchema.parse(
    await (await customer('matching/notifications')).json(),
  );
  const unread = notices.notifications.find(
    (item) => item.kind === 'chat' && item.threadId === bid.threadId && !item.read,
  );
  if (!unread) throw new Error('Missing chat notification');
  const marked = CustomerNotificationsSchema.parse(
    await (await customer('matching/notifications/read', { ids: [unread.id] })).json(),
  );
  expect(marked.notifications.find((item) => item.id === unread.id)?.read).toBe(true);

  const metric = {
    name: 'Время ответа',
    unit: 'мин',
    direction: 'decrease',
    baselineValue: 30,
    source: 'Отчёт CRM до пилота',
    method: 'Медиана времени ответа',
    responsibleParty: 'customer',
    measurementDate: '2030-04-20',
  };
  const offer = CommercialProposalVersionSchema.parse(
    await (
      await customer(
        `collaboration/threads/${bid.threadId}/proposals`,
        {
          costRub: 480000,
          timelineDays: 42,
          deliverableSummary: 'Пилот маршрутизации заявок',
          startConditions: ['after_safe_deal_reservation'],
          expectedVersion: 0,
          agreement: {
            format: 'safe_deal',
            startDate: '2030-03-01',
            stagePlan: 'Настройка CRM и приёмка на пилоте',
            responsibility: 'Предоставление доступа и настройка CRM',
            acceptanceCriteria: 'Заявки автоматически маршрутизируются',
            payment: 'on_acceptance',
            changePolicy: 'Согласование в переписке',
            cancellationPolicy: 'По соглашению участников',
            metrics: [metric, { ...metric, name: 'Число ручных действий', unit: 'шт' }],
          },
        },
        201,
      )
    ).json(),
  );
  const state = ThreadCollaborationStateResponseSchema.parse(
    await (
      await request(`collaboration/proposals/${offer.id}/review`, {
        token: executor,
        body: { action: 'accept' },
      })
    ).json(),
  );
  const dealPath = `deals/${state.formatNegotiation.linkedDealId}`;
  const reserved = ProjectDealSchema.parse(
    await (await customer(`${dealPath}/reserve-payment`, {})).json(),
  );
  expect(reserved.agreement?.format).toBe('safe_deal');
  const stage = reserved.stages?.[0];
  if (!stage) throw new Error('Missing work stage');
  await request(`${dealPath}/stages/${stage.id}/deliver`, {
    token: executor,
    body: {
      description: 'Маршрутизация настроена, проверена на тестовых заявках.',
      fulfilledCriteriaIds: stage.acceptanceCriteria.map(({ id }) => id),
      artifacts: [{ kind: 'link', title: 'Отчёт', urlOrReference: 'https://example.com/report' }],
      usageInstructions: 'Перенесите настройки в производственный контур.',
    },
  });
  let accepted = ProjectDealSchema.parse(
    await (await customer(`${dealPath}/stages/${stage.id}/review`, { action: 'accept' })).json(),
  );
  for (const operation of accepted.financialOperations?.filter(
    (item) => item.status === 'processing',
  ) ?? []) {
    accepted = ProjectDealSchema.parse(
      await (
        await request(`${dealPath}/financial-operations/${operation.id}/confirm`, {
          token: curator,
          body: { status: 'completed' },
        })
      ).json(),
    );
  }
  expect(accepted.closureSummary).toBeTruthy();
  const assessment = ProjectDealSchema.parse(
    await (await customer(`${dealPath}/assessment`, { rating: 5, comment: 'Пилот принят' })).json(),
  );
  expect(assessment.customerAssessment?.rating).toBe(5);
  const evidence = new FormData();
  evidence.set('file', new File(['12 минут'], 'metrics.txt'));
  evidence.set('purpose', 'measurement');
  const material = DealMaterialSchema.parse(
    await (await customer(`${dealPath}/materials`, evidence, 201)).json(),
  );
  expect(await (await customer(`${dealPath}/materials/${material.id}`)).text()).toBe('12 минут');
  await customer(`${dealPath}/metrics/submit`, {
    actualCostRub: 480000,
    effectSummary: 'Время обработки уменьшилось',
    measurements: reserved.metrics.map(({ id }) => ({
      metricId: id,
      measuredAfterValue: 12,
      measuredAfterPeriodLabel: 'Апрель 2030',
      evidenceKind: 'crm_export',
      materialId: material.id,
      evidenceTitle: 'Отчёт по пилоту',
      evidenceSummary: 'Показатели из CRM',
    })),
  });
  const measured = ProjectDealSchema.parse(
    await (
      await request(`${dealPath}/metrics/confirm`, {
        token: executor,
        body: { decision: 'confirm' },
      })
    ).json(),
  );
  expect(measured.metrics.every((item) => item.counterpartyConfirmed)).toBe(true);
  const verified = ProjectDealSchema.parse(
    await (
      await request(`deals/curator/deals/${measured.id}/validate-metrics`, {
        token: curator,
        body: {
          decision: 'checked_by_curator',
          comment: 'Проверен отчёт CRM и сопоставимость замеров',
        },
      })
    ).json(),
  );
  expect(verified.metrics.every((item) => item.validationStatus === 'checked_by_curator')).toBe(
    true,
  );
  const published = ProjectDealSchema.parse(
    await (
      await customer(`${dealPath}/case-publicity`, {
        publicity: 'public_anonymous',
      })
    ).json(),
  );
  expect(published.closureSummary?.casePublicityControl).toBe('public_anonymous');
});

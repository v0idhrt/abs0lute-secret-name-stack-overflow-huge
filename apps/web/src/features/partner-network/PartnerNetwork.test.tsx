import {
  type CustomerProjectPartnerCase,
  type EligiblePartnerProject,
  PARTNER_NETWORK_MVP_BOUNDARY,
  type PartnerCase,
  type PartnerNetworkOverviewResponse,
  type PartnerProfile,
  type SubmitPartnerApplicationResponse,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import {
  CuratorPartnerNetworkPanel,
  CustomerProjectPartnerSection,
  PublicPartnershipProposalPanel,
} from './index';

const NOW = '2026-12-12T10:00:00.000Z';
const CURATOR_TOKEN = 'curator-test-token';
const CUSTOMER_TOKEN = 'customer-test-token';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_ID = '33333333-3333-4333-8333-333333333333';
const PARTNER_APPLICANT_ID = '44444444-4444-4444-8444-444444444444';
const PARTNER_ACTIVE_ID = '55555555-5555-4555-8555-555555555555';
const CASE_ID = '66666666-6666-4666-8666-666666666666';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithQuery(node: ReactNode) {
  const queryClient = createQueryClient();
  return render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);
}

function makePartner(overrides: Partial<PartnerProfile> = {}): PartnerProfile {
  return {
    id: PARTNER_ACTIVE_ID,
    displayName: 'Игорь Смирнов — Фарм-эксперт',
    organizationName: 'ООО «ФармЛогистика Консалтинг»',
    partnerTypes: ['industry_expert', 'niche_consultant'],
    acquisitionMechanism: 'proactive_search',
    sourceCaseId: null,
    contacts: {
      contactPerson: 'Игорь Смирнов',
      email: 'smirnov@pharm-consult.ru',
      phone: '+7 999 111-22-33',
      telegram: '@pharmsmirnov',
      website: 'https://pharm-consult.ru',
    },
    industries: ['Фармацевтика', 'Холодовая логистика'],
    specializations: ['Маркировка Честный ЗНАК', 'GDP-аудит'],
    region: 'Москва',
    experienceSummary: '12 лет внедрения систем прослеживаемости и валидации фарм-складов.',
    confirmedCompetencies: ['Честный ЗНАК', 'GDP'],
    portfolioHighlights: ['Аудит 4 распределительных фарм-центров'],
    yearsOfExperience: 12,
    entryFeeFree: true,
    verificationStatus: 'active',
    verificationChecklist: {
      competenciesChecked: true,
      experienceChecked: true,
      termsAgreed: true,
      verifiedByCuratorName: 'Дмитрий Волков',
      verifiedAt: NOW,
      verificationNotes: 'Проверен по кейсам',
    },
    cooperationTerms: {
      supportedModels: ['expert_involvement', 'joint_delivery'],
      preferredMonetizationModel: 'open_to_agree',
      commissionPolicyStatus: 'open_mvp_individual',
      commercialTermsNote: 'Индивидуальное согласование по кейсу.',
      ndaSigned: true,
    },
    availability: 'available',
    availabilityNote: 'Готов брать 1–2 кейса в месяц',
    curatorNotes: 'Надёжный отраслевой партнёр',
    casesTransferredCount: 2,
    completedCasesCount: 1,
    returnedToPlatformCount: 1,
    latestFeedbackSummary: 'Заказчик высоко оценил глубину аудита.',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makePartnerCase(overrides: Partial<PartnerCase> = {}): PartnerCase {
  return {
    id: CASE_ID,
    caseNumber: 'PN-2026-0001',
    diagnosticSessionId: SESSION_ID,
    businessRequestId: REQUEST_ID,
    customerUserId: CUSTOMER_ID,
    projectTitle: 'Валидация холодовой цепи и маркировки',
    expertiseTrigger: 'narrow_industry_specificity',
    expertiseReason: 'Требуется отраслевой аудит GDP и интеграции с Честным ЗНАКом.',
    stage: 'expertise_needed',
    partnerId: null,
    partnerDisplayName: null,
    partnerTypes: [],
    searchMode: null,
    newPartnerSearchBrief: null,
    leadBrief: {
      industry: 'Фармацевтика',
      businessScale: '51–200 сотрудников, 3 склада',
      identifiedProblem: 'Потери партий при нарушении температурного режима и ручной сверке.',
      primaryDiagnosticSummary: 'Выявлены узкие места в интеграции датчиков и учётной системы.',
      customerGoals: 'Сократить списания на 30% и автоматизировать контроль партий.',
      budgetRange: '800 тыс. – 1.5 млн ₽',
      timelineExpectation: '2–3 месяца',
      requiredExpertise: 'Отраслевой эксперт по GDP и маркировке Честный ЗНАК',
      sanitizedFromPii: true,
      redactedItemsCount: 2,
      confidentialityNotice:
        'Обезличенный бриф: контактные данные и конфиденциальная информация заказчика передаются только после получения его явного согласия.',
    },
    interactionModel: null,
    keepsCaseInEcosystem: true,
    ecosystemExitReason: null,
    monetization: {
      model: 'open_to_agree',
      commissionPolicyStatus: 'open_mvp_individual',
      agreedTermsNote: null,
      estimatedDealValueRub: null,
      expectedRevenueNote: null,
    },
    customerConsentStatus: 'not_requested',
    customerConsentRequestedAt: null,
    customerConsentDecidedAt: null,
    customerConsentNote: null,
    revealedCustomerContacts: null,
    leadSentAt: null,
    partnerConnectedAt: null,
    returnedToPlatformAt: null,
    expertDiagnosticSummaryForPlatform: null,
    outcome: null,
    auditLog: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        stage: 'expertise_needed',
        action: 'case_created',
        actorRole: 'curator',
        actorName: 'Дмитрий Волков',
        note: 'Зафиксирована потребность в отраслевой экспертизе.',
        createdAt: NOW,
      },
    ],
    assignedCuratorUserId: '88888888-8888-4888-8888-888888888888',
    assignedCuratorName: 'Дмитрий Волков',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeCustomerProjectCase(
  overrides: Partial<CustomerProjectPartnerCase> = {},
): CustomerProjectPartnerCase {
  const baseCase = makePartnerCase();
  return {
    id: CASE_ID,
    caseNumber: baseCase.caseNumber,
    diagnosticSessionId: SESSION_ID,
    projectTitle: baseCase.projectTitle,
    stage: 'terms_alignment',
    expertiseReason: baseCase.expertiseReason,
    partnerSummary: {
      displayName: 'Игорь Смирнов — Фарм-эксперт',
      organizationName: 'ООО «ФармЛогистика Консалтинг»',
      partnerTypes: ['industry_expert', 'niche_consultant'],
      industries: ['Фармацевтика', 'Холодовая логистика'],
      specializations: ['Маркировка Честный ЗНАК', 'GDP-аудит'],
      experienceSummary: '12 лет внедрения систем прослеживаемости и валидации фарм-складов.',
    },
    interactionModel: 'expert_involvement',
    keepsCaseInEcosystem: true,
    ecosystemExitReason: null,
    leadBrief: baseCase.leadBrief,
    customerConsentStatus: 'requested',
    customerConsentRequestedAt: NOW,
    customerConsentDecidedAt: null,
    customerConsentNote: null,
    contactsDisclosedToPartner: false,
    expertDiagnosticSummaryForPlatform: null,
    outcomeStatus: null,
    outcomeSummary: null,
    updatedAt: NOW,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('FLOW 09 Partner Network Frontend', () => {
  it('submits public partnership proposal with 2 combined partner types and shows free-entry confirmation', async () => {
    const capturedPayloads: Array<Record<string, unknown>> = [];
    const responseFixture: SubmitPartnerApplicationResponse = {
      partnerId: PARTNER_APPLICANT_ID,
      displayName: 'АгроТех Экспертиза',
      verificationStatus: 'applicant',
      entryFeeFree: true,
      message:
        'Заявка на партнёрство принята (вступление бесплатно). Куратор Ассоциации проверит компетенции, опыт и согласует индивидуальные условия сотрудничества.',
      createdAt: NOW,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/v1/partner-network/applications') && init?.method === 'POST') {
        capturedPayloads.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return jsonResponse(responseFixture, 201);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQuery(<PublicPartnershipProposalPanel />);

    expect(screen.getByText(/Бесплатное вступление в MVP/i)).toBeTruthy();
    expect(screen.getByText(/Через куратора · без ЛК партнёра/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Название компании или ФИО специалиста/i), {
      target: { value: 'АгроТех Экспертиза' },
    });
    fireEvent.change(screen.getByLabelText(/Организация/i), {
      target: { value: 'ООО «АгроТех»' },
    });
    // industry_expert is checked by default; add partner_company so 2 types are combined
    fireEvent.click(screen.getByLabelText(/Компания-партнёр/i));

    fireEvent.change(screen.getByLabelText(/Контактное лицо/i), {
      target: { value: 'Елена Морозова' },
    });
    fireEvent.change(screen.getByLabelText(/Email/i), {
      target: { value: 'morozova@agrotech.ru' },
    });
    fireEvent.change(screen.getByLabelText(/Телефон/i), {
      target: { value: '+7 999 555-44-33' },
    });
    fireEvent.change(screen.getByLabelText(/Отрасли \(через запятую\)/i), {
      target: { value: 'Агропром, Пищевое производство' },
    });
    fireEvent.change(screen.getByLabelText(/Специализации \(через запятую\)/i), {
      target: { value: 'Точное земледелие, MES' },
    });
    fireEvent.change(screen.getByLabelText(/Опыт и ключевые кейсы/i), {
      target: {
        value: 'Реализовали 8 проектов автоматизации агрохолдингов и учёта урожая в РФ.',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Отправить предложение о партнёрстве/i }));

    await waitFor(() => {
      expect(screen.getByText(/Заявка на партнёрство принята на проверку куратором/i)).toBeTruthy();
    });

    expect(screen.getByText(PARTNER_APPLICANT_ID)).toBeTruthy();
    expect(screen.getByText(/Бесплатное вступление \(MVP\)/i)).toBeTruthy();
    expect(capturedPayloads).toHaveLength(1);
    expect(capturedPayloads[0]?.partnerTypes).toEqual(['industry_expert', 'partner_company']);
    expect(capturedPayloads[0]?.industries).toEqual(['Агропром', 'Пищевое производство']);
    expect(capturedPayloads[0]?.specializations).toEqual(['Точное земледелие', 'MES']);
  });

  it('renders customer project partner section, supports granting and revoking consent, and renders nothing when partnerCase is null', async () => {
    let currentCase: CustomerProjectPartnerCase = makeCustomerProjectCase();
    const consentCalls: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes(`/api/v1/partner-network/projects/${SESSION_ID}/case`)) {
        return jsonResponse({ partnerCase: currentCase });
      }
      if (
        url.includes(`/api/v1/partner-network/cases/${CASE_ID}/customer-consent`) &&
        init?.method === 'POST'
      ) {
        const payload = JSON.parse(String(init.body)) as {
          decision: 'granted' | 'declined' | 'revoked';
          customerNote?: string;
          sharedConfidentialNote?: string;
        };
        consentCalls.push(payload);
        currentCase = {
          ...currentCase,
          customerConsentStatus: payload.decision,
          customerConsentDecidedAt: NOW,
          customerConsentNote: payload.customerNote ?? null,
          contactsDisclosedToPartner: payload.decision === 'granted',
        };
        return jsonResponse({ partnerCase: currentCase });
      }
      return jsonResponse({ partnerCase: null });
    });

    renderWithQuery(
      <CustomerProjectPartnerSection token={CUSTOMER_TOKEN} sessionId={SESSION_ID} />,
    );

    await waitFor(() => {
      expect(screen.getByText(/PN-2026-0001/)).toBeTruthy();
    });

    // Brief & partner summary visible
    expect(screen.getByText(/Игорь Смирнов — Фарм-эксперт/)).toBeTruthy();
    expect(
      screen.getByText(/Потери партий при нарушении температурного режима и ручной сверке/),
    ).toBeTruthy();

    // Grant consent
    fireEvent.change(screen.getByLabelText(/Примечание для куратора/i), {
      target: { value: 'Готовы к созвону в четверг' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Согласовать передачу контактов партнёру/i }),
    );

    await waitFor(() => {
      expect(screen.getByText(/Контакты открыты партнёру/i)).toBeTruthy();
    });

    // Revoke consent
    fireEvent.click(screen.getByRole('button', { name: /Отозвать согласие/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/Согласие заказчика отозвано/i).length).toBeGreaterThan(0);
    });

    expect(consentCalls.map((item) => item.decision)).toEqual(['granted', 'revoked']);

    // Verify null case renders nothing
    cleanup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse({ partnerCase: null }));

    const { container } = renderWithQuery(
      <CustomerProjectPartnerSection token={CUSTOMER_TOKEN} sessionId={SESSION_ID} />,
    );

    await waitFor(() => {
      expect(container.firstChild).toBeNull();
    });
  });

  it('runs curator workflow: overview & MVP boundary, registry filtering & verification, case matching, anonymized lead, terms alignment, and outcome with RAG insight', async () => {
    const applicantPartner = makePartner({
      id: PARTNER_APPLICANT_ID,
      displayName: 'Кандидат ПрофКонсалт',
      organizationName: 'ИП ПрофКонсалт',
      verificationStatus: 'applicant',
      verificationChecklist: {
        competenciesChecked: false,
        experienceChecked: false,
        termsAgreed: false,
        verifiedByCuratorName: null,
        verifiedAt: null,
        verificationNotes: null,
      },
      cooperationTerms: {
        supportedModels: ['expert_involvement'],
        preferredMonetizationModel: 'open_to_agree',
        commissionPolicyStatus: 'open_mvp_individual',
        commercialTermsNote: 'Открытые условия',
        ndaSigned: false,
      },
      casesTransferredCount: 0,
      completedCasesCount: 0,
      returnedToPlatformCount: 0,
    });
    const activePartner = makePartner();

    let partnersState: PartnerProfile[] = [applicantPartner, activePartner];
    let caseState: PartnerCase = makePartnerCase();

    const overviewFixture: PartnerNetworkOverviewResponse = {
      partnersTotal: 2,
      activePartnersCount: 1,
      availablePartnersCount: 1,
      pendingApplicationsCount: 1,
      casesTotal: 1,
      activeCasesCount: 1,
      awaitingCustomerConsentCount: 0,
      returnedToPlatformCount: 0,
      referralTransfersCount: 0,
      publishedMethodologyInsightsCount: 0,
      mvpBoundary: {
        inMvp: [...PARTNER_NETWORK_MVP_BOUNDARY.inMvp],
        postMvp: [...PARTNER_NETWORK_MVP_BOUNDARY.postMvp],
      },
    };

    const eligibleProjects: EligiblePartnerProject[] = [
      {
        sessionId: SESSION_ID,
        businessRequestId: REQUEST_ID,
        customerUserId: CUSTOMER_ID,
        projectTitle: 'Валидация холодовой цепи и маркировки',
        industry: 'Фармацевтика',
        sessionStatus: 'completed',
        ragCoverage: 'out_of_rag',
        estimatedComplexity: 'high',
        suggestedTrigger: 'out_of_rag',
        existingPartnerCaseId: CASE_ID,
        existingPartnerCaseStage: 'expertise_needed',
        updatedAt: NOW,
      },
    ];

    const verifyPayloads: Array<Record<string, unknown>> = [];
    const matchPayloads: Array<Record<string, unknown>> = [];
    const sendLeadPayloads: Array<Record<string, unknown>> = [];
    const alignPayloads: Array<Record<string, unknown>> = [];
    const outcomePayloads: Array<Record<string, unknown>> = [];
    const registrySearchQueries: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const rawUrl =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const parsed = new URL(rawUrl, 'http://localhost');
      const path = parsed.pathname;
      const method = init?.method ?? 'GET';

      if (path === '/api/v1/partner-network/overview' && method === 'GET') {
        return jsonResponse(overviewFixture);
      }

      if (path === '/api/v1/partner-network/partners' && method === 'GET') {
        const search = parsed.searchParams.get('search') ?? '';
        const status = parsed.searchParams.get('verificationStatus') ?? '';
        if (search) registrySearchQueries.push(search);
        const filtered = partnersState.filter((item) => {
          if (status && item.verificationStatus !== status) return false;
          if (search && !item.displayName.toLowerCase().includes(search.toLowerCase())) {
            return false;
          }
          return true;
        });
        return jsonResponse({ partners: filtered, totalCount: filtered.length });
      }

      if (path === `/api/v1/partner-network/partners/${PARTNER_APPLICANT_ID}` && method === 'GET') {
        const partner = partnersState.find((item) => item.id === PARTNER_APPLICANT_ID);
        return jsonResponse({ partner, caseHistory: [] });
      }

      if (
        path === `/api/v1/partner-network/partners/${PARTNER_APPLICANT_ID}/verify` &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        verifyPayloads.push(body);
        partnersState = partnersState.map((item) =>
          item.id === PARTNER_APPLICANT_ID
            ? {
                ...item,
                verificationStatus: 'active',
                verificationChecklist: {
                  ...item.verificationChecklist,
                  competenciesChecked: true,
                  experienceChecked: true,
                  termsAgreed: true,
                },
                updatedAt: '2026-12-12T10:05:00.000Z',
              }
            : item,
        );
        return jsonResponse(partnersState.find((item) => item.id === PARTNER_APPLICANT_ID));
      }

      if (path === '/api/v1/partner-network/eligible-projects' && method === 'GET') {
        return jsonResponse({ projects: eligibleProjects });
      }

      if (path === '/api/v1/partner-network/cases' && method === 'GET') {
        return jsonResponse({ cases: [caseState], totalCount: 1 });
      }

      if (path === `/api/v1/partner-network/cases/${CASE_ID}` && method === 'GET') {
        const matchedPartner = caseState.partnerId
          ? (partnersState.find((item) => item.id === caseState.partnerId) ?? null)
          : null;
        return jsonResponse({ partnerCase: caseState, matchedPartner });
      }

      if (path === `/api/v1/partner-network/cases/${CASE_ID}/match-partner` && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        matchPayloads.push(body);
        caseState = {
          ...caseState,
          stage: 'matching_existing_partner',
          searchMode: 'existing_partner',
          partnerId: PARTNER_ACTIVE_ID,
          partnerDisplayName: activePartner.displayName,
          partnerTypes: activePartner.partnerTypes,
          updatedAt: '2026-12-12T10:10:00.000Z',
        };
        return jsonResponse({ partnerCase: caseState, matchedPartner: activePartner });
      }

      if (
        path === `/api/v1/partner-network/cases/${CASE_ID}/send-anonymized-lead` &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        sendLeadPayloads.push(body);
        caseState = {
          ...caseState,
          stage: 'anonymized_lead_sent',
          leadSentAt: NOW,
          updatedAt: '2026-12-12T10:15:00.000Z',
        };
        return jsonResponse({ partnerCase: caseState, matchedPartner: activePartner });
      }

      if (path === `/api/v1/partner-network/cases/${CASE_ID}/align-terms` && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        alignPayloads.push(body);
        caseState = {
          ...caseState,
          stage: 'terms_alignment',
          interactionModel: 'expert_involvement',
          keepsCaseInEcosystem: true,
          customerConsentStatus: 'requested',
          customerConsentRequestedAt: NOW,
          updatedAt: '2026-12-12T10:20:00.000Z',
        };
        return jsonResponse({ partnerCase: caseState, matchedPartner: activePartner });
      }

      if (path === `/api/v1/partner-network/cases/${CASE_ID}/record-outcome` && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        outcomePayloads.push(body);
        caseState = {
          ...caseState,
          stage: 'outcome_recorded',
          outcome: {
            status: 'diagnostic_completed_returned',
            summary: String(body.summary ?? ''),
            returnedToPlatform: true,
            customerFeedback: null,
            partnerFeedback: null,
            curatorEvaluationNote: null,
            methodologyInsight: {
              industry: 'Фармацевтика',
              problemPattern: 'Нет единого контура контроля температурного режима',
              recommendedApproach: 'Интеграция IoT-датчиков с WMS и алертами',
              diagnosticTakeaways: 'Запрашивать регламент валидации GDP на шаге 3',
              confidentialityVerified: true,
              publishedToDiagnosticRag: true,
              ragCaseId: 'rag-pharm-001',
            },
            recordedByCuratorName: 'Дмитрий Волков',
            recordedAt: NOW,
          },
          updatedAt: '2026-12-12T10:30:00.000Z',
        };
        return jsonResponse({ partnerCase: caseState, matchedPartner: activePartner });
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: `Unhandled ${path}` } }, 404);
    });

    renderWithQuery(<CuratorPartnerNetworkPanel token={CURATOR_TOKEN} />);

    // Overview & MVP boundary rendered
    await waitFor(() => {
      expect(screen.getByText(/Граница MVP и Post-MVP партнёрской сети/i)).toBeTruthy();
    });
    expect(screen.getByText(/Отдельный личный кабинет партнёра/i)).toBeTruthy();

    // Filter registry and open applicant partner
    fireEvent.change(screen.getByLabelText(/Поиск по имени, отрасли, компетенциям/i), {
      target: { value: 'Кандидат' },
    });

    await waitFor(() => {
      expect(registrySearchQueries).toContain('Кандидат');
    });

    await waitFor(() => {
      expect(screen.getByText('Кандидат ПрофКонсалт')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Открыть карточку и верификацию/i }));

    await waitFor(() => {
      expect(screen.getByRole('form', { name: /Верификация партнёра куратором/i })).toBeTruthy();
    });

    const verifyForm = screen.getByRole('form', { name: /Верификация партнёра куратором/i });
    fireEvent.click(within(verifyForm).getByLabelText(/Компетенции проверены/i));
    fireEvent.click(within(verifyForm).getByLabelText(/Опыт и портфолио проверены/i));
    fireEvent.click(within(verifyForm).getByLabelText(/Условия сотрудничества согласованы/i));
    fireEvent.click(
      within(verifyForm).getByRole('button', { name: /Применить решение верификации/i }),
    );

    await waitFor(() => {
      expect(verifyPayloads.length).toBe(1);
    });
    expect(verifyPayloads[0]).toMatchObject({
      targetStatus: 'active',
      competenciesChecked: true,
      experienceChecked: true,
      termsAgreed: true,
    });

    // Switch to Cases tab
    fireEvent.click(screen.getByRole('button', { name: /Кейсы отраслевой экспертизы/i }));

    await waitFor(() => {
      expect(screen.getByText(/PN-2026-0001/)).toBeTruthy();
    });

    // Open case detail
    fireEvent.click(screen.getByRole('button', { name: /PN-2026-0001/i }));

    await waitFor(() => {
      expect(screen.getByRole('form', { name: /Подбор партнёра к кейсу/i })).toBeTruthy();
    });

    // 1. Match active partner
    const matchForm = screen.getByRole('form', { name: /Подбор партнёра к кейсу/i });
    fireEvent.change(within(matchForm).getByRole('combobox', { name: /Активный партнёр/i }), {
      target: { value: PARTNER_ACTIVE_ID },
    });
    fireEvent.click(
      within(matchForm).getByRole('button', { name: /Подобрать действующего партнёра/i }),
    );

    await waitFor(() => {
      expect(matchPayloads.length).toBe(1);
    });
    expect(matchPayloads[0]).toMatchObject({
      mode: 'existing_partner',
      partnerId: PARTNER_ACTIVE_ID,
    });

    // 2. Send anonymized lead
    const sendLeadForm = screen.getByRole('form', {
      name: /Передача обезличенного квалифицированного кейса/i,
    });
    fireEvent.click(
      within(sendLeadForm).getByRole('button', { name: /Передать обезличенный кейс партнёру/i }),
    );

    await waitFor(() => {
      expect(sendLeadPayloads.length).toBe(1);
    });

    // 3. Align terms
    const alignForm = screen.getByRole('form', {
      name: /Согласование модели взаимодействия и условий/i,
    });
    fireEvent.click(
      within(alignForm).getByRole('button', { name: /Сохранить модель и условия взаимодействия/i }),
    );

    await waitFor(() => {
      expect(alignPayloads.length).toBe(1);
    });
    expect(alignPayloads[0]).toMatchObject({
      interactionModel: 'expert_involvement',
      requestCustomerConsent: true,
    });

    // 4. Record outcome with anonymized RAG insight
    const outcomeForm = screen.getByRole('form', {
      name: /Фиксация результата сотрудничества/i,
    });
    fireEvent.change(within(outcomeForm).getByLabelText(/Резюме результата сотрудничества/i), {
      target: { value: 'Отраслевая диагностика завершена, кейс возвращён на платформу.' },
    });
    fireEvent.click(
      within(outcomeForm).getByLabelText(
        /Добавить обезличенный отраслевой инсайт для методологии диагностики/i,
      ),
    );
    fireEvent.change(within(outcomeForm).getByLabelText(/Обезличенный паттерн проблемы/i), {
      target: { value: 'Нет единого контура контроля температурного режима' },
    });
    fireEvent.change(within(outcomeForm).getByLabelText(/Рекомендованный подход/i), {
      target: { value: 'Интеграция IoT-датчиков с WMS и алертами' },
    });
    fireEvent.change(within(outcomeForm).getByLabelText(/Выводы для методологии диагностики/i), {
      target: { value: 'Запрашивать регламент валидации GDP на шаге 3' },
    });
    fireEvent.click(
      within(outcomeForm).getByRole('button', { name: /Зафиксировать результат кейса/i }),
    );

    await waitFor(() => {
      expect(outcomePayloads.length).toBe(1);
    });
    expect(outcomePayloads[0]).toMatchObject({
      status: 'diagnostic_completed_returned',
      returnedToPlatform: true,
      methodologyInsight: {
        industry: 'Фармацевтика',
        publishToDiagnosticRag: true,
      },
    });
    await waitFor(() => {
      expect(screen.getByText(/rag-pharm-001/)).toBeTruthy();
    });
  });
});

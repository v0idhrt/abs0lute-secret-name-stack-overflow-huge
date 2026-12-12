import { createApp } from '@api/app';
import { resetAuthRepository } from '@api/modules/auth';
import { resetBusinessProfileRepository } from '@api/modules/business-profile';
import { resetDiagnosticRepository, searchDiagnosticRagByQuery } from '@api/modules/diagnostic';
import {
  AuthSessionResponseSchema,
  CustomerProjectPartnerCaseResponseSchema,
  type DiagnosticSession,
  DiagnosticSessionSchema,
  ListEligiblePartnerProjectsResponseSchema,
  ListPartnerCasesResponseSchema,
  ListPartnersResponseSchema,
  PartnerCaseDetailResponseSchema,
  PartnerDetailResponseSchema,
  PartnerNetworkOverviewResponseSchema,
  PartnerProfileSchema,
  SubmitPartnerApplicationResponseSchema,
} from '@app/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetPartnerNetworkRepository } from './index';
import {
  DEMO_PARTNER_AGRO_EXPERT_ID,
  DEMO_PARTNER_METAL_APPLICANT_ID,
  DEMO_PARTNER_PHARMA_COMPANY_ID,
} from './partner-network.seed';

type TestApp = ReturnType<typeof createApp>;

const CURATOR = {
  email: 'curator@demo.platform.ru',
  password: 'CuratorDemo2026!',
};

const MANAGER = {
  email: 'manager@demo.platform.ru',
  password: 'ManagerDemo2026!',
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

async function registerCustomerWithDiagnosticSession(
  app: TestApp,
  input: {
    email: string;
    fullName: string;
    companyName: string;
    companyWebsite?: string;
    inn?: string;
    rawQuery: string;
  },
): Promise<{ token: string; userId: string; session: DiagnosticSession }> {
  const regRes = await requestJson(app, '/api/v1/auth/register/customer', {
    method: 'POST',
    body: {
      email: input.email,
      password: 'CustomerPass2026!',
      fullName: input.fullName,
      companyName: input.companyName,
      companyWebsite: input.companyWebsite,
    },
  });
  expect(regRes.status).toBe(201);
  const auth = AuthSessionResponseSchema.parse(await regRes.json());

  const onboardRes = await requestJson(app, '/api/v1/business-profile/onboarding/complete', {
    method: 'POST',
    token: auth.token,
    body: {
      customerTrack: 'knows_problem',
      companyName: input.companyName,
      website: input.companyWebsite,
      inn: input.inn,
    },
  });
  expect(onboardRes.status).toBe(200);

  const startRes = await requestJson(app, '/api/v1/diagnostic/sessions', {
    method: 'POST',
    token: auth.token,
    body: {
      requestType: 'knows_problem',
      rawQuery: input.rawQuery,
      websiteUrl: input.companyWebsite,
    },
  });
  expect(startRes.status).toBe(201);
  const session = DiagnosticSessionSchema.parse(await startRes.json());

  return { token: auth.token, userId: auth.user.id, session };
}

describe('FLOW 09 — Partner Network & Industry Expertise API', () => {
  beforeEach(() => {
    resetAuthRepository();
    resetBusinessProfileRepository();
    resetDiagnosticRepository();
    resetPartnerNetworkRepository();
  });

  it('handles public self-application without auth, blocks incomplete verification (409), and activates with all 3 checks', async () => {
    const app = createApp();

    // 1. Public self-application without Bearer token
    const appRes = await requestJson(app, '/api/v1/partner-network/applications', {
      method: 'POST',
      body: {
        displayName: 'Ирина Морозова — Эксперт по маркировке Честный ЗНАК в лёгкой промышленности',
        organizationName: 'ИП Морозова И.В.',
        partnerTypes: ['industry_expert', 'niche_consultant', 'industry_expert'],
        contacts: {
          contactPerson: 'Ирина Морозова',
          email: 'morozova@legprom-expert.ru',
          phone: '+7 (903) 555-22-11',
          telegram: '@morozova_cz',
        },
        industries: ['Лёгкая промышленность', 'Оптовая и розничная торговля / E-commerce'],
        specializations: ['Маркировка Честный ЗНАК', 'Складская прослеживаемость швейных партий'],
        region: 'Иваново и ЦФО',
        experienceSummary:
          '12 лет сопровождаю швейные фабрики по маркировке, перемаркировке и интеграции ТСД с 1С.',
        portfolioHighlights: [
          'Швейная фабрика (300 чел.): запуск поэкземплярного учёта за 6 недель',
        ],
        yearsOfExperience: 12,
        supportedModels: ['expert_involvement', 'joint_delivery'],
      },
    });
    expect(appRes.status).toBe(201);
    const submitted = SubmitPartnerApplicationResponseSchema.parse(await appRes.json());
    expect(submitted.verificationStatus).toBe('applicant');
    expect(submitted.entryFeeFree).toBe(true);

    // 2. Curator checks overview (3 seeded partners + 1 new applicant = 4 total, 2 pending)
    const curator = await loginRole(app, 'curator', CURATOR.email, CURATOR.password);
    const overviewRes = await requestJson(app, '/api/v1/partner-network/overview', {
      token: curator.token,
    });
    expect(overviewRes.status).toBe(200);
    const overview = PartnerNetworkOverviewResponseSchema.parse(await overviewRes.json());
    expect(overview.partnersTotal).toBe(4);
    expect(overview.activePartnersCount).toBe(2);
    expect(overview.pendingApplicationsCount).toBe(2);
    expect(overview.mvpBoundary.postMvp.length).toBeGreaterThan(0);

    // 3. Curator tries to activate without completing all 3 checklist items -> 409
    const failVerifyRes = await requestJson(
      app,
      `/api/v1/partner-network/partners/${submitted.partnerId}/verify`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          targetStatus: 'active',
          competenciesChecked: true,
          experienceChecked: true,
          termsAgreed: false,
          verificationNotes: 'Условия ещё не согласованы',
        },
      },
    );
    expect(failVerifyRes.status).toBe(409);
    const failBody = (await failVerifyRes.json()) as { error: { code: string } };
    expect(failBody.error.code).toBe('PARTNER_VERIFICATION_INCOMPLETE');

    // 4. Curator verifies all 3 items and activates partner
    const okVerifyRes = await requestJson(
      app,
      `/api/v1/partner-network/partners/${submitted.partnerId}/verify`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          targetStatus: 'active',
          competenciesChecked: true,
          experienceChecked: true,
          termsAgreed: true,
          confirmedCompetencies: ['Маркировка Честный ЗНАК', 'Внедрение ТСД в швейном цехе'],
          ndaSigned: true,
          verificationNotes: 'Все 3 пункта проверены, бесплатное вступление в MVP подтверждено.',
        },
      },
    );
    expect(okVerifyRes.status).toBe(200);
    const verified = PartnerProfileSchema.parse(await okVerifyRes.json());
    expect(verified.verificationStatus).toBe('active');
    expect(verified.entryFeeFree).toBe(true);
    expect(verified.partnerTypes).toEqual(['industry_expert', 'niche_consultant']);
    expect(verified.verificationChecklist.verifiedByCuratorName).toBe('Дмитрий Волков');
    expect(verified.verificationChecklist.verifiedAt).not.toBeNull();
    expect(verified.cooperationTerms.ndaSigned).toBe(true);
  });

  it('supports proactive & case-driven partner creation, combined types, updates, and registry filtering', async () => {
    const app = createApp();
    const curator = await loginRole(app, 'curator', CURATOR.email, CURATOR.password);

    // Create standalone case first so we can link a case-driven partner to it
    const caseRes = await requestJson(app, '/api/v1/partner-network/cases', {
      method: 'POST',
      token: curator.token,
      body: {
        projectTitle: 'Автоматизация планирования горнодобывающих смен',
        expertiseTrigger: 'narrow_industry_specificity',
        expertiseReason: 'Требуется отраслевой эксперт по диспетчеризации карьерной техники.',
      },
    });
    expect(caseRes.status).toBe(201);
    const createdCase = PartnerCaseDetailResponseSchema.parse(await caseRes.json());

    // Start new partner search mode on case
    const searchModeRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${createdCase.partnerCase.id}/match-partner`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          mode: 'new_partner_search',
          searchBrief: 'Нужен профильный консультант по MES и карьерной диспетчеризации',
        },
      },
    );
    expect(searchModeRes.status).toBe(200);
    const inSearch = PartnerCaseDetailResponseSchema.parse(await searchModeRes.json());
    expect(inSearch.partnerCase.stage).toBe('searching_new_partner');
    expect(inSearch.partnerCase.searchMode).toBe('new_partner_search');

    // Create partner via case_driven_search with all 3 combined partner types
    const createPartnerRes = await requestJson(app, '/api/v1/partner-network/partners', {
      method: 'POST',
      token: curator.token,
      body: {
        displayName: 'ГеоЦифра Консалтинг',
        organizationName: 'ООО «ГеоЦифра»',
        partnerTypes: ['industry_expert', 'niche_consultant', 'partner_company'],
        acquisitionMechanism: 'case_driven_search',
        sourceCaseId: createdCase.partnerCase.id,
        contacts: {
          contactPerson: 'Сергей Громов',
          email: 'gromov@geocifra.demo.ru',
          phone: '+7 (391) 200-44-10',
        },
        industries: ['Горнодобывающая отрасль', 'Производство и промышленность'],
        specializations: ['Диспетчеризация карьерной техники', 'Промышленная телеметрия'],
        experienceSummary: 'Команда экспертов и интеграторов промышленных решений для ГОК.',
      },
    });
    expect(createPartnerRes.status).toBe(201);
    const newPartner = PartnerProfileSchema.parse(await createPartnerRes.json());
    expect(newPartner.acquisitionMechanism).toBe('case_driven_search');
    expect(newPartner.sourceCaseId).toBe(createdCase.partnerCase.id);
    expect(newPartner.partnerTypes).toHaveLength(3);
    expect(newPartner.entryFeeFree).toBe(true);

    // Update partner availability & notes
    const patchRes = await requestJson(app, `/api/v1/partner-network/partners/${newPartner.id}`, {
      method: 'PATCH',
      token: curator.token,
      body: {
        availability: 'limited',
        availabilityNote: 'Свободен со следующего понедельника',
        curatorNotes: 'Проведено вводное интервью по кейсу ГОК',
      },
    });
    expect(patchRes.status).toBe(200);
    const updatedPartner = PartnerProfileSchema.parse(await patchRes.json());
    expect(updatedPartner.availability).toBe('limited');
    expect(updatedPartner.curatorNotes).toBe('Проведено вводное интервью по кейсу ГОК');

    // Filter registry by partnerType, acquisitionMechanism, industry, and search
    const filterByTypeRes = await requestJson(
      app,
      '/api/v1/partner-network/partners?partnerType=partner_company&acquisitionMechanism=case_driven_search',
      { token: curator.token },
    );
    expect(filterByTypeRes.status).toBe(200);
    const byType = ListPartnersResponseSchema.parse(await filterByTypeRes.json());
    expect(byType.partners.some((p) => p.id === newPartner.id)).toBe(true);
    expect(byType.partners.some((p) => p.id === DEMO_PARTNER_PHARMA_COMPANY_ID)).toBe(true);
    expect(byType.partners.some((p) => p.id === DEMO_PARTNER_AGRO_EXPERT_ID)).toBe(false);

    const filterBySearchRes = await requestJson(
      app,
      '/api/v1/partner-network/partners?industry=%D0%B3%D0%BE%D1%80%D0%BD%D0%BE&search=%D0%BA%D0%B0%D1%80%D1%8C%D0%B5%D1%80',
      { token: curator.token },
    );
    expect(filterBySearchRes.status).toBe(200);
    const bySearch = ListPartnersResponseSchema.parse(await filterBySearchRes.json());
    expect(bySearch.totalCount).toBe(1);
    expect(bySearch.partners[0]?.id).toBe(newPartner.id);
  });

  it('runs Branch 1 E2E: eligible project -> PII-sanitized brief -> anonymized lead -> consent gate -> expert_involvement -> returned_to_platform -> RAG insight', async () => {
    const app = createApp();
    const curator = await loginRole(app, 'curator', CURATOR.email, CURATOR.password);

    // 1. Customer registers and starts an out-of-RAG diagnostic session containing raw PII in the query
    const customer = await registerCustomerWithDiagnosticSession(app, {
      email: 'director@ural-ceramic.ru',
      fullName: 'Олег Тихонов',
      companyName: 'ООО «УралКерамикаПром»',
      companyWebsite: 'https://ural-ceramic.ru',
      inn: '7707083893',
      rawQuery:
        'В ООО «УралКерамикаПром» (ИНН 7707083893, сайт https://ural-ceramic.ru) при обжиге технической керамики в туннельных печах возникают термические трещины; писать на director@ural-ceramic.ru или +7 (912) 777-88-99.',
    });

    // 2. Curator sees the project in eligible-projects
    const eligibleRes = await requestJson(app, '/api/v1/partner-network/eligible-projects', {
      token: curator.token,
    });
    expect(eligibleRes.status).toBe(200);
    const eligible = ListEligiblePartnerProjectsResponseSchema.parse(await eligibleRes.json());
    const foundProject = eligible.projects.find((p) => p.sessionId === customer.session.id);
    expect(foundProject).toBeDefined();
    expect(foundProject?.existingPartnerCaseId).toBeNull();

    // 3. Curator creates partner case from diagnostic session -> automatic PII sanitization
    const createCaseRes = await requestJson(app, '/api/v1/partner-network/cases', {
      method: 'POST',
      token: curator.token,
      body: {
        diagnosticSessionId: customer.session.id,
        expertiseTrigger: 'out_of_rag',
        expertiseReason:
          'Узкоспециализированный технологический процесс обжига керамики выходит за пределы типовой базы диагностики.',
      },
    });
    expect(createCaseRes.status).toBe(201);
    const created = PartnerCaseDetailResponseSchema.parse(await createCaseRes.json());
    const caseId = created.partnerCase.id;
    const briefText = JSON.stringify(created.partnerCase.leadBrief);
    expect(created.partnerCase.leadBrief.sanitizedFromPii).toBe(true);
    expect(created.partnerCase.leadBrief.redactedItemsCount).toBeGreaterThan(0);
    expect(briefText).not.toContain('7707083893');
    expect(briefText).not.toContain('director@ural-ceramic.ru');
    expect(briefText).not.toContain('777-88-99');
    expect(briefText).not.toContain('УралКерамикаПром');
    expect(briefText).not.toContain('ural-ceramic.ru');
    expect(briefText).toContain('[скрыто до согласия заказчика]');
    expect(created.partnerCase.revealedCustomerContacts).toBeNull();

    // 4. Manual brief update also re-sanitizes PII
    const briefPatchRes = await requestJson(app, `/api/v1/partner-network/cases/${caseId}/brief`, {
      method: 'PATCH',
      token: curator.token,
      body: {
        requiredExpertise:
          'Эксперт по туннельным печам обжига; контактное лицо Олег Тихонов (7707083893, boss@ural-ceramic.ru)',
      },
    });
    expect(briefPatchRes.status).toBe(200);
    const patchedBrief = PartnerCaseDetailResponseSchema.parse(await briefPatchRes.json());
    expect(patchedBrief.partnerCase.leadBrief.requiredExpertise).not.toContain('Олег Тихонов');
    expect(patchedBrief.partnerCase.leadBrief.requiredExpertise).not.toContain('7707083893');
    expect(patchedBrief.partnerCase.leadBrief.requiredExpertise).not.toContain(
      'boss@ural-ceramic.ru',
    );

    // 5. Reject matching unverified applicant partner -> 409 PARTNER_NOT_ACTIVE
    const matchApplicantRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/match-partner`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          mode: 'existing_partner',
          partnerId: DEMO_PARTNER_METAL_APPLICANT_ID,
        },
      },
    );
    expect(matchApplicantRes.status).toBe(409);

    // 6. Match active partner & send anonymized lead (contacts MUST remain null)
    const matchRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/match-partner`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          mode: 'existing_partner',
          partnerId: DEMO_PARTNER_AGRO_EXPERT_ID,
          curatorNote:
            'Подобран активный отраслевой эксперт с опытом производственной диагностики.',
        },
      },
    );
    expect(matchRes.status).toBe(200);

    const leadRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/send-anonymized-lead`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          deliveryChannelNote: 'Обезличенный бриф передан партнёру в защищённом чате Ассоциации.',
        },
      },
    );
    expect(leadRes.status).toBe(200);
    const afterLead = PartnerCaseDetailResponseSchema.parse(await leadRes.json());
    expect(afterLead.partnerCase.stage).toBe('anonymized_lead_sent');
    expect(afterLead.partnerCase.revealedCustomerContacts).toBeNull();
    expect(afterLead.matchedPartner?.casesTransferredCount).toBe(3);

    // 7. Align terms (priority model: expert_involvement) & request customer consent
    const alignRes = await requestJson(app, `/api/v1/partner-network/cases/${caseId}/align-terms`, {
      method: 'POST',
      token: curator.token,
      body: {
        interactionModel: 'expert_involvement',
        monetizationModel: 'expert_service_fee',
        commissionPolicyStatus: 'open_mvp_individual',
        agreedTermsNote: 'Индивидуальное вознаграждение за 2-недельную отраслевую диагностику.',
        requestCustomerConsent: true,
      },
    });
    expect(alignRes.status).toBe(200);
    const aligned = PartnerCaseDetailResponseSchema.parse(await alignRes.json());
    expect(aligned.partnerCase.stage).toBe('terms_alignment');
    expect(aligned.partnerCase.keepsCaseInEcosystem).toBe(true);
    expect(aligned.partnerCase.customerConsentStatus).toBe('requested');

    // 8. Attempting to connect partner BEFORE customer consent -> 409 CUSTOMER_CONSENT_REQUIRED
    const blockedConnectRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/connect-partner`,
      {
        method: 'POST',
        token: curator.token,
        body: { startDiagnosticsImmediately: true },
      },
    );
    expect(blockedConnectRes.status).toBe(409);
    const blockedBody = (await blockedConnectRes.json()) as { error: { code: string } };
    expect(blockedBody.error.code).toBe('CUSTOMER_CONSENT_REQUIRED');

    // 9. Customer sees partner case in their project view (contacts not yet disclosed)
    const customerViewRes = await requestJson(
      app,
      `/api/v1/partner-network/projects/${customer.session.id}/case`,
      { token: customer.token },
    );
    expect(customerViewRes.status).toBe(200);
    const customerView = CustomerProjectPartnerCaseResponseSchema.parse(
      await customerViewRes.json(),
    );
    expect(customerView.partnerCase?.id).toBe(caseId);
    expect(customerView.partnerCase?.customerConsentStatus).toBe('requested');
    expect(customerView.partnerCase?.contactsDisclosedToPartner).toBe(false);
    expect(customerView.partnerCase?.partnerSummary?.displayName).toContain('Виктор Соловьёв');

    // 10. Customer grants consent -> contacts disclosed
    const consentRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/customer-consent`,
      {
        method: 'POST',
        token: customer.token,
        body: {
          decision: 'granted',
          sharedConfidentialNote:
            'Готовы предоставить логи термопар за последние 3 месяца под NDA.',
          customerNote: 'Согласен на подключение эксперта для диагностики.',
        },
      },
    );
    expect(consentRes.status).toBe(200);
    const afterConsent = CustomerProjectPartnerCaseResponseSchema.parse(await consentRes.json());
    expect(afterConsent.partnerCase?.customerConsentStatus).toBe('granted');
    expect(afterConsent.partnerCase?.contactsDisclosedToPartner).toBe(true);

    // 11. Curator connects partner -> sees revealedCustomerContacts
    const connectRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/connect-partner`,
      {
        method: 'POST',
        token: curator.token,
        body: { startDiagnosticsImmediately: true },
      },
    );
    expect(connectRes.status).toBe(200);
    const connected = PartnerCaseDetailResponseSchema.parse(await connectRes.json());
    expect(connected.partnerCase.stage).toBe('expert_diagnostics_in_progress');
    expect(connected.partnerCase.revealedCustomerContacts?.companyName).toBe(
      'ООО «УралКерамикаПром»',
    );
    expect(connected.partnerCase.revealedCustomerContacts?.email).toBe('director@ural-ceramic.ru');
    expect(connected.partnerCase.revealedCustomerContacts?.sharedConfidentialNote).toContain(
      'термопар',
    );

    // 12. Transition to returned_to_platform -> updates DiagnosticSession via partner-bridge
    const returnRes = await requestJson(app, `/api/v1/partner-network/cases/${caseId}/transition`, {
      method: 'POST',
      token: curator.token,
      body: {
        targetStage: 'returned_to_platform',
        expertDiagnosticSummaryForPlatform:
          'Выявлен дисбаланс температурного градиента в зоне охлаждения туннельной печи; сформированы требования на телеметрию и систему алертов для реализации на платформе.',
      },
    });
    expect(returnRes.status).toBe(200);
    const returned = PartnerCaseDetailResponseSchema.parse(await returnRes.json());
    expect(returned.partnerCase.stage).toBe('returned_to_platform');
    expect(returned.partnerCase.returnedToPlatformAt).not.toBeNull();
    expect(returned.matchedPartner?.returnedToPlatformCount).toBe(3);

    // Verify diagnostic session received the return summary
    const diagSessionRes = await requestJson(
      app,
      `/api/v1/diagnostic/sessions/${customer.session.id}`,
      { token: customer.token },
    );
    expect(diagSessionRes.status).toBe(200);
    const updatedDiag = DiagnosticSessionSchema.parse(await diagSessionRes.json());
    expect(
      updatedDiag.facts.some(
        (fact) =>
          fact.key === 'partner_expert_diagnostic_return' &&
          fact.value.includes('температурного градиента'),
      ),
    ).toBe(true);

    // 13. Record outcome + publish anonymized methodology insight to RAG
    const outcomeRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/record-outcome`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          status: 'diagnostic_completed_returned',
          summary:
            'Отраслевая диагностика завершена, ТЗ возвращено на платформу для подбора подрядчика телеметрии.',
          returnedToPlatform: true,
          customerFeedback:
            'Эксперт быстро локализовал причину брака и составил понятный план пилота.',
          partnerFeedback: 'Кейс хорошо квалифицирован, заказчик вовлечён.',
          monetizationStatus: 'agreed_individually',
          methodologyInsight: {
            industry: 'Производство технической керамики',
            problemPattern:
              'Термические трещины при обжиге в туннельных печах из-за градиента в зоне охлаждения (ООО «УралКерамикаПром», director@ural-ceramic.ru)',
            recommendedApproach:
              'Сбор телеметрии термопар по API и контроль кривой охлаждения с алертами оператору смены',
            diagnosticTakeaways:
              'Перед внедрением ИИ проверять стабильность кривых охлаждения и калибровку термопар на одном участке',
            publishToDiagnosticRag: true,
          },
        },
      },
    );
    expect(outcomeRes.status).toBe(200);
    const recorded = PartnerCaseDetailResponseSchema.parse(await outcomeRes.json());
    expect(recorded.partnerCase.stage).toBe('outcome_recorded');
    expect(recorded.partnerCase.outcome?.methodologyInsight?.publishedToDiagnosticRag).toBe(true);
    const ragCaseId = recorded.partnerCase.outcome?.methodologyInsight?.ragCaseId;
    expect(ragCaseId).toBeTruthy();
    expect(recorded.partnerCase.outcome?.methodologyInsight?.problemPattern).not.toContain(
      'УралКерамикаПром',
    );
    expect(recorded.partnerCase.outcome?.methodologyInsight?.problemPattern).not.toContain(
      'director@ural-ceramic.ru',
    );
    expect(recorded.matchedPartner?.completedCasesCount).toBe(3);
    expect(recorded.matchedPartner?.returnedToPlatformCount).toBe(3);

    // Verify published insight is retrievable in diagnostic RAG
    const ragMatches = await searchDiagnosticRagByQuery(
      'Термические трещины при обжиге технической керамики в туннельных печах в зоне охлаждения',
    );
    expect(ragMatches.some((match) => match.id === ragCaseId)).toBe(true);
  });

  it('runs Branch 2 (referral_transfer exception), requires ecosystemExitReason, and updates partner counters', async () => {
    const app = createApp();
    const curator = await loginRole(app, 'curator', CURATOR.email, CURATOR.password);
    const customer = await registerCustomerWithDiagnosticSession(app, {
      email: 'pharma-ops@coldchain.demo.ru',
      fullName: 'Марина Лебедева',
      companyName: 'ООО «ФармХолодЛогистик»',
      rawQuery:
        'Нужна валидация 8 GDP-складов и сертификация контура МДЛП для специализированной фармдистрибуции.',
    });

    const createRes = await requestJson(app, '/api/v1/partner-network/cases', {
      method: 'POST',
      token: curator.token,
      body: {
        diagnosticSessionId: customer.session.id,
        expertiseTrigger: 'high_complexity',
        expertiseReason: 'Требуется лицензированный фарм-интегратор для валидации GDP-складов.',
      },
    });
    expect(createRes.status).toBe(201);
    const caseId = PartnerCaseDetailResponseSchema.parse(await createRes.json()).partnerCase.id;

    // Match & send anonymized lead to partner company
    await requestJson(app, `/api/v1/partner-network/cases/${caseId}/send-anonymized-lead`, {
      method: 'POST',
      token: curator.token,
      body: { partnerId: DEMO_PARTNER_PHARMA_COMPANY_ID },
    });

    // Referral transfer WITHOUT ecosystemExitReason -> 400 ECOSYSTEM_EXIT_REASON_REQUIRED
    const missingReasonRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/align-terms`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          interactionModel: 'referral_transfer',
          monetizationModel: 'referral_fee',
          commissionPolicyStatus: 'open_mvp_individual',
          requestCustomerConsent: true,
        },
      },
    );
    expect(missingReasonRes.status).toBe(400);
    const missingBody = (await missingReasonRes.json()) as { error: { code: string } };
    expect(missingBody.error.code).toBe('ECOSYSTEM_EXIT_REASON_REQUIRED');

    // Referral transfer WITH ecosystemExitReason -> succeeds
    const alignOkRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/align-terms`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          interactionModel: 'referral_transfer',
          ecosystemExitReason:
            'Проект требует обязательной фармацевтической лицензии и очной валидации GDP-оборудования вне профиля подрядчиков платформы.',
          monetizationModel: 'referral_fee',
          commissionPolicyStatus: 'agreed_individually',
          agreedTermsNote: 'Реферальное вознаграждение согласовано индивидуально в рамках MVP.',
          estimatedDealValueRub: 4_500_000,
          requestCustomerConsent: true,
        },
      },
    );
    expect(alignOkRes.status).toBe(200);
    const aligned = PartnerCaseDetailResponseSchema.parse(await alignOkRes.json());
    expect(aligned.partnerCase.keepsCaseInEcosystem).toBe(false);
    expect(aligned.partnerCase.ecosystemExitReason).toContain('GDP-оборудования');

    // Customer grants consent -> curator connects -> transitions to transferred_to_partner
    await requestJson(app, `/api/v1/partner-network/cases/${caseId}/customer-consent`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'granted' },
    });
    await requestJson(app, `/api/v1/partner-network/cases/${caseId}/connect-partner`, {
      method: 'POST',
      token: curator.token,
      body: { startDiagnosticsImmediately: false },
    });
    const transferRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/transition`,
      {
        method: 'POST',
        token: curator.token,
        body: { targetStage: 'transferred_to_partner' },
      },
    );
    expect(transferRes.status).toBe(200);
    expect(PartnerCaseDetailResponseSchema.parse(await transferRes.json()).partnerCase.stage).toBe(
      'transferred_to_partner',
    );

    // Record outcome & verify partner card history and counters
    const outcomeRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/record-outcome`,
      {
        method: 'POST',
        token: curator.token,
        body: {
          status: 'referral_deal_closed',
          summary: 'Партнёр заключил договор валидации GDP-складов напрямую с заказчиком.',
          returnedToPlatform: false,
          customerFeedback: 'Партнёр полностью закрыл регуляторную задачу.',
          monetizationStatus: 'settled',
        },
      },
    );
    expect(outcomeRes.status).toBe(200);

    const partnerDetailRes = await requestJson(
      app,
      `/api/v1/partner-network/partners/${DEMO_PARTNER_PHARMA_COMPANY_ID}`,
      { token: curator.token },
    );
    expect(partnerDetailRes.status).toBe(200);
    const partnerDetail = PartnerDetailResponseSchema.parse(await partnerDetailRes.json());
    expect(partnerDetail.partner.casesTransferredCount).toBe(2);
    expect(partnerDetail.partner.completedCasesCount).toBe(2);
    expect(partnerDetail.partner.latestFeedbackSummary).toContain('регуляторную задачу');
    expect(partnerDetail.caseHistory.some((item) => item.id === caseId)).toBe(true);
  });

  it('clears revealedCustomerContacts on consent revocation/decline and enforces strict RBAC', async () => {
    const app = createApp();
    const curator = await loginRole(app, 'curator', CURATOR.email, CURATOR.password);
    const manager = await loginRole(app, 'manager', MANAGER.email, MANAGER.password);

    const owner = await registerCustomerWithDiagnosticSession(app, {
      email: 'owner@privacy-test.ru',
      fullName: 'Анна Петрова',
      companyName: 'ООО «ПриватТех»',
      rawQuery: 'Нестандартная оптимизация химического реактора с контролем примесей.',
    });
    const otherCustomer = await registerCustomerWithDiagnosticSession(app, {
      email: 'stranger@other-biz.ru',
      fullName: 'Иван Посторонний',
      companyName: 'ООО «ЧужаяКомпания»',
      rawQuery: 'Учёт заказов в интернет-магазине.',
    });

    // Manager is allowed to read overview & create cases
    const mgrOverview = await requestJson(app, '/api/v1/partner-network/overview', {
      token: manager.token,
    });
    expect(mgrOverview.status).toBe(200);

    const createRes = await requestJson(app, '/api/v1/partner-network/cases', {
      method: 'POST',
      token: curator.token,
      body: {
        diagnosticSessionId: owner.session.id,
        expertiseTrigger: 'out_of_rag',
        expertiseReason: 'Узкая химико-технологическая специфика.',
      },
    });
    const caseId = PartnerCaseDetailResponseSchema.parse(await createRes.json()).partnerCase.id;

    await requestJson(app, `/api/v1/partner-network/cases/${caseId}/send-anonymized-lead`, {
      method: 'POST',
      token: curator.token,
      body: { partnerId: DEMO_PARTNER_AGRO_EXPERT_ID },
    });

    // Owner grants consent -> contacts populated
    await requestJson(app, `/api/v1/partner-network/cases/${caseId}/customer-consent`, {
      method: 'POST',
      token: owner.token,
      body: { decision: 'granted' },
    });
    const afterGrant = PartnerCaseDetailResponseSchema.parse(
      await (
        await requestJson(app, `/api/v1/partner-network/cases/${caseId}`, {
          token: curator.token,
        })
      ).json(),
    );
    expect(afterGrant.partnerCase.revealedCustomerContacts?.email).toBe('owner@privacy-test.ru');

    // Owner revokes consent -> revealedCustomerContacts cleared to null!
    const revokeRes = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/customer-consent`,
      {
        method: 'POST',
        token: owner.token,
        body: { decision: 'revoked', customerNote: 'Передумали раскрывать контакты на этом этапе' },
      },
    );
    expect(revokeRes.status).toBe(200);
    const revokedView = CustomerProjectPartnerCaseResponseSchema.parse(await revokeRes.json());
    expect(revokedView.partnerCase?.customerConsentStatus).toBe('revoked');
    expect(revokedView.partnerCase?.contactsDisclosedToPartner).toBe(false);

    const afterRevoke = PartnerCaseDetailResponseSchema.parse(
      await (
        await requestJson(app, `/api/v1/partner-network/cases/${caseId}`, {
          token: curator.token,
        })
      ).json(),
    );
    expect(afterRevoke.partnerCase.revealedCustomerContacts).toBeNull();

    // Connect is blocked again after revocation
    const connectAfterRevoke = await requestJson(
      app,
      `/api/v1/partner-network/cases/${caseId}/connect-partner`,
      {
        method: 'POST',
        token: curator.token,
        body: {},
      },
    );
    expect(connectAfterRevoke.status).toBe(409);

    // RBAC checks
    // 1. Unauthenticated -> 401
    expect((await requestJson(app, '/api/v1/partner-network/overview')).status).toBe(401);
    // 2. Customer cannot call curator endpoints -> 403
    expect(
      (await requestJson(app, '/api/v1/partner-network/overview', { token: owner.token })).status,
    ).toBe(403);
    expect(
      (await requestJson(app, '/api/v1/partner-network/partners', { token: owner.token })).status,
    ).toBe(403);
    expect(
      (await requestJson(app, '/api/v1/partner-network/cases', { token: owner.token })).status,
    ).toBe(403);
    // 3. Another customer cannot inspect or decide consent on owner's project/case -> 403
    expect(
      (
        await requestJson(app, `/api/v1/partner-network/projects/${owner.session.id}/case`, {
          token: otherCustomer.token,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await requestJson(app, `/api/v1/partner-network/cases/${caseId}/customer-consent`, {
          method: 'POST',
          token: otherCustomer.token,
          body: { decision: 'granted' },
        })
      ).status,
    ).toBe(403);

    // 4. List cases with filter
    const listCasesRes = await requestJson(
      app,
      '/api/v1/partner-network/cases?consentStatus=revoked',
      { token: curator.token },
    );
    expect(listCasesRes.status).toBe(200);
    const listedCases = ListPartnerCasesResponseSchema.parse(await listCasesRes.json());
    expect(listedCases.totalCount).toBe(1);
    expect(listedCases.cases[0]?.id).toBe(caseId);
  });
});

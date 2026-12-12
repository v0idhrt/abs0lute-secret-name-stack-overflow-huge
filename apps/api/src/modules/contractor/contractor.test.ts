import { createHash } from 'node:crypto';
import { handleError } from '@api/core/errors';
import { objectStorage, resetInMemoryObjectStorageForTests } from '@api/core/storage';
import { authRoutes, resetAuthRepository } from '@api/modules/auth';
import {
  AuthSessionResponseSchema,
  CaseSupportingDocumentSchema,
  ContractorAchievementSchema,
  ContractorFullProfileSchema,
  ContractorPortfolioCaseSchema,
  ContractorSummarySchema,
  type ContractorViolationRecord,
  CustomDictionaryProposalSchema,
  ExecutorPhoneVerifyResponseSchema,
  InnLookupResponseSchema,
  InspectConfidentialDocumentResponseSchema,
  ManagerVerificationQueueResponseSchema,
  OwnReputationDetailResponseSchema,
  SendExecutorPhoneCodeResponseSchema,
} from '@app/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  contractorRoutes,
  findContractorFullProfileById,
  findContractorFullProfileByOwnerUserId,
  findPublicContractorById,
  listPublicVerifiedContractors,
  type RecordSafeDealAcceptedInput,
  recordSafeDealAcceptedOnContractor,
  recordSafeDealPenaltyOnContractor,
  recordSafeDealVerifiedMetricsOnContractor,
  resetContractorRepository,
} from './index';

const app = new OpenAPIHono()
  .onError(handleError)
  .route('/api/v1/auth', authRoutes)
  .route('/api/v1/contractor', contractorRoutes);
async function request(
  token: string,
  path: string,
  body?: unknown,
  status = 200,
  method = body === undefined ? 'GET' : 'POST',
): Promise<unknown> {
  const response = await app.request(
    `/api/v1${path.startsWith('/auth/') ? '' : '/contractor'}${path}`,
    {
      method,
      headers: {
        'content-type': 'application/json',
        authorization: token ? `Bearer ${token}` : '',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  const result = await response.json();
  expect(response.status, JSON.stringify(result)).toBe(status);
  return result;
}
async function demo(role: 'manager' | 'executor' | 'curator') {
  const password = {
    manager: 'ManagerDemo2026!',
    executor: 'ExecutorDemo2026!',
    curator: 'CuratorDemo2026!',
  }[role];
  return AuthSessionResponseSchema.parse(
    await request('', `/auth/login/${role}`, { email: `${role}@demo.platform.ru`, password }),
  ).token;
}
async function register() {
  const user = { phone: '+79991112233', fullName: 'Ольга Демина' };
  const { devCode } = SendExecutorPhoneCodeResponseSchema.parse(
    await request('', '/auth/executor/phone/send-code', user),
  );
  return ExecutorPhoneVerifyResponseSchema.parse(
    await request('', '/auth/executor/phone/verify-code', {
      ...user,
      code: devCode,
      personalDataConsent: true,
    }),
  );
}
const project = {
  title: 'Внутренний проект АльфаСекрет',
  projectKind: 'commercial',
  clientName: 'АльфаСекрет',
  clientIndustry: 'Транспорт',
  businessProblem: 'АЛЬФАСЕКРЕТ теряет входящие заявки',
  solutionType: 'CRM-система',
  solutionDescription: 'Закрытая архитектура микросервисов',
  servicesProvided: ['Интеграция информационных систем'],
  technologies: ['Python'],
  contractorRole: 'Инженер',
  contractorContribution: 'Разработала интеграцию',
  periodLabel: '2025',
  resultDescription: 'Секретные метрики',
  costRub: 18000000,
  isNda: true,
  publicDisclosureScope: {
    hideClientName: true,
    hideArchitectureDetails: true,
    hideProjectCost: true,
    allowedResultSummary: 'Потери сократились на 40%',
  },
  submitForVerification: true,
};
const contract = {
  kind: 'contract_proof',
  fileName: 'secret.pdf',
  contentBase64OrText: 'Договор № 22 с подписью',
  contractNumberHint: '№ ТВ-22',
};
const verify = { decision: 'verified', comment: 'Оба документа проверены' };
const privateNote = 'Смена юридического лица в марте';
function expectRedacted(data: unknown) {
  const json = JSON.stringify(data);
  for (const value of [
    'АльфаСекрет',
    'Закрытая архитектура',
    'Секретные метрики',
    '18000000',
    'secret.pdf',
    'supportingDocuments',
    'additionalInfoForManager',
    privateNote,
    'sha256',
    'managerReviewComment',
    'legalProfile',
    'ownerUserId',
    'presignedDownloadUrl',
    'contractor-verification/',
  ])
    expect(json.toLowerCase()).not.toContain(value.toLowerCase());
}
describe('contractor', () => {
  beforeEach(() => {
    resetAuthRepository();
    resetInMemoryObjectStorageForTests();
    resetContractorRepository();
  });

  it('provisions a single draft under concurrent requests and rechecks legal status independently of the INN', async () => {
    const { user, token } = await register();
    const [first, second] = await Promise.all([
      findContractorFullProfileByOwnerUserId(user.id),
      request(token, '/me'),
    ]);
    const draft = ContractorFullProfileSchema.parse(first);
    expect(second).toEqual(draft);
    const inn = '500100732259';
    await request(token, '/me/legal', { legalStatus: 'self_employed', inn }, 200, 'PUT');
    await request(token, '/me/verification/submit', {});
    const manager = await demo('manager');
    await request(manager, `/manager/applications/${draft.id}/decide`, {
      decision: 'approved',
      comment: 'Самозанятость подтверждена',
    });
    expect(
      await request(
        token,
        '/me/legal',
        { legalStatus: 'self_employed', inn, representativePosition: 'Руководитель' },
        200,
        'PUT',
      ),
    ).toMatchObject({ verificationStatus: 'approved' });
    expect(
      await request(token, '/me/legal', { legalStatus: 'sole_proprietor', inn }, 200, 'PUT'),
    ).toMatchObject({
      verificationStatus: 'pending_review',
      legalProfile: { inn, ogrnOrOgrnip: expect.stringMatching(/^\d{15}$/) },
    });
    expect(await findPublicContractorById(draft.id)).toBeNull();
  });

  it('registers, verifies an NDA project with private evidence, and rechecks changed legal identity', async () => {
    const { user, token } = await register();
    expect(user.email).toMatch(/@executor\.local$/);
    const draft = ContractorFullProfileSchema.parse(await request(token, '/me'));
    const id = draft.id;
    expect(draft).toMatchObject({ verificationStatus: 'draft', ownerUserId: user.id, cases: [] });
    expect(await findContractorFullProfileByOwnerUserId(user.id)).toEqual(draft);
    expect(
      await findContractorFullProfileByOwnerUserId('00000000-0000-4000-8000-000000000003'),
    ).toBeNull();
    const basic = ContractorFullProfileSchema.parse(
      await request(
        token,
        '/me/basic',
        {
          displayName: 'Команда интеграции',
          organizationFormat: 'team',
          shortDescription: 'CRM для перевозчиков',
          services: project.servicesProvided,
          solutionTypes: [project.solutionType],
          technologies: ['Python'],
          industries: ['Транспорт'],
          city: 'Москва',
          workFormat: 'hybrid',
        },
        200,
        'PUT',
      ),
    );
    expect(basic.supportedApproaches).toContain('system_integration');
    const proposed = CustomDictionaryProposalSchema.parse(
      await request(
        token,
        '/me/dictionary-proposals',
        { dictionaryKind: 'technology', proposedValue: 'Новая СУБД' },
        201,
      ),
    );
    expect(proposed.status).toBe('pending');
    const legal = { inn: '7707083893', legalStatus: 'legal_entity' };
    const bad = { ...legal, inn: '7707083894' };
    expect(
      InnLookupResponseSchema.parse(await request(token, '/me/legal/inn-lookup', bad)),
    ).toMatchObject({ valid: false, errorMessage: expect.any(String) });
    await request(token, '/me/legal', bad, 400, 'PUT');
    expect(
      InnLookupResponseSchema.parse(await request(token, '/me/legal/inn-lookup', legal)),
    ).toMatchObject({
      valid: true,
      regionName: 'Москва',
      financialSummary: { revenueRub: 2400000 },
    });
    expect(await request(token, '/me/legal', legal, 200, 'PUT')).toMatchObject({
      organizationFormat: 'team',
      legalProfile: { autoFilledByInn: true, ...legal },
    });
    const item = ContractorPortfolioCaseSchema.parse(
      await request(token, '/me/cases', project, 201),
    );
    expect(item.verificationStatus).toBe('pending_review');
    const path = `/me/cases/${item.id}/documents`;
    const proof = CaseSupportingDocumentSchema.parse(await request(token, path, contract, 201));
    expect(proof.sha256).toBe(
      createHash('sha256').update(contract.contentBase64OrText).digest('hex'),
    );
    const key = `contractor-verification/${id}/${item.id}/${proof.id}`;
    expect((await objectStorage.headObject(key)).exists).toBe(true);
    const act = {
      kind: 'execution_or_payment_proof',
      fileName: 'act.txt',
      contentBase64OrText: 'Подписанный акт',
    };
    await request(token, path, act, 201);
    const second = ContractorPortfolioCaseSchema.parse(
      await request(
        token,
        '/me/cases',
        {
          ...project,
          title: 'Другой проект',
          executionLegalEntityInn: '7736207543',
          executionLegalEntityName: 'ООО Группа',
          executionLegalEntityRelationNote: 'Дочернее общество',
        },
        201,
      ),
    );
    const secondPath = `/me/cases/${second.id}/documents`;
    const duplicate = CaseSupportingDocumentSchema.parse(
      await request(
        token,
        secondPath,
        {
          ...contract,
          contractNumberHint: null,
          contentBase64OrText: Buffer.from(contract.contentBase64OrText).toString('base64'),
        },
        201,
      ),
    );
    expect(duplicate.duplicateOfDocumentIds).toEqual([proof.id]);
    const pending = ContractorFullProfileSchema.parse(
      await request(token, '/me/verification/submit', { additionalInfoForManager: privateNote }),
    );
    expect(pending.financialDiscrepancyAlert).toMatchObject({
      hasDiscrepancy: true,
      claimedPortfolioCostRub: 18000000,
      reportedRevenueRub: 2400000,
    });
    expect(pending.customDictionaryProposals).toEqual([proposed]);
    expect(await findPublicContractorById(id)).toBeNull();
    const preview = ContractorSummarySchema.parse(await request(token, '/me/public-preview'));
    expect(preview.cases[0]).toMatchObject({
      isNda: true,
      verifiedResultKpi: project.publicDisclosureScope.allowedResultSummary,
    });
    expectRedacted(preview);
    const manager = await demo('manager');
    const decide = (caseId: string) => `/manager/cases/${id}/${caseId}/decide`;
    expect(await request(manager, decide(second.id), verify, 409)).toMatchObject({
      error: { code: 'MISSING_CASE_PROOFS' },
    });
    const inspect = `/manager/documents/${id}/${item.id}/${proof.id}`;
    await request(token, inspect, undefined, 403);
    const inspected = InspectConfidentialDocumentResponseSchema.parse(
      await request(manager, inspect),
    );
    expect(inspected.previewText).toEqual(contract.contentBase64OrText);
    const queue = ManagerVerificationQueueResponseSchema.parse(
      await request(manager, '/manager/applications'),
    );
    expect(queue.items.find((i) => i.contractor.id === id)).toMatchObject({
      relatedLegalEntities: [{ inn: '7736207543', caseIds: [second.id] }],
      duplicateDocumentFlagsCount: 1,
      pendingCasesCount: 2,
    });
    expect(
      queue.recentDocumentAccessLog.filter((l) => l.documentId === proof.id).map((l) => l.action),
    ).toEqual(['download_content', 'view_metadata', 'upload']);
    expect(
      await request(manager, `/manager/applications/${id}/decide`, {
        decision: 'approved',
        comment: 'Проверено',
      }),
    ).toMatchObject({
      verificationStatus: 'approved',
      verificationDecisionHistory: [{ decision: 'approved' }],
    });
    expect((await findPublicContractorById(id))?.cases).toEqual([]);
    expect(await request(manager, decide(item.id), verify)).toMatchObject({
      verificationStatus: 'verified',
      verifiedAt: expect.any(String),
    });
    const summary = ContractorSummarySchema.parse(
      (await listPublicVerifiedContractors()).find((p) => p.id === id),
    );
    expect(summary).toMatchObject({
      professionalReputation: { verifiedCommercialCasesCount: 1, verifiedNdaCasesCount: 1 },
      transactionalReputation: { level: 'no_safe_deals' },
      cases: [{ isNda: true }],
      workFormat: 'hybrid',
    });
    expectRedacted(summary);
    expect(
      await request(token, '/me/legal', { ...legal, inn: '7736207543' }, 200, 'PUT'),
    ).toMatchObject({ verificationStatus: 'pending_review' });
    expect(await findPublicContractorById(id)).toBeNull();
  });

  it('seeds A, B, C, Maria, the young specialist and readable pending proofs', async () => {
    const all = (await listPublicVerifiedContractors()).map((p) =>
      ContractorSummarySchema.parse(p),
    );
    expect(all).toHaveLength(5);
    const ranks = all
      .filter((p) => p.id.startsWith('contractor-rank'))
      .sort((a, b) => a.id.localeCompare(b.id));
    expect(ranks.map((p) => p.transactionalReputation?.level)).toEqual([
      'high_reliability',
      'no_safe_deals',
      'reduced_reliability',
    ]);
    expect(ranks.map((p) => p.professionalReputation?.verifiedCommercialCasesCount)).toEqual([
      5, 5, 5,
    ]);
    expect(
      all.find((p) => p.id === 'contractor-young-specialist')?.professionalReputation,
    ).toMatchObject({ verifiedCommercialCasesCount: 2, nonCommercialCasesCount: 2 });
    const maria = ContractorFullProfileSchema.parse(await request(await demo('executor'), '/me'));
    expect(maria.professionalReputation).toMatchObject({
      verifiedCommercialCasesCount: 2,
      verifiedNdaCasesCount: 1,
      verifiedAchievementsCount: 1,
    });
    const manager = await demo('manager');
    const queue = ManagerVerificationQueueResponseSchema.parse(
      await request(manager, '/manager/applications'),
    );
    const pending = queue.items.find(
      (i) => i.contractor.id === 'contractor-pending-fin-mismatch',
    )?.contractor;
    expect(pending?.financialDiscrepancyAlert.hasDiscrepancy).toBe(true);
    const docs = pending?.cases[0]?.supportingDocuments ?? [];
    expect(docs).toHaveLength(2);
    for (const doc of docs) {
      const inspected = InspectConfidentialDocumentResponseSchema.parse(
        await request(manager, `/manager/documents/${pending?.id}/${doc.caseId}/${doc.id}`),
      );
      expect(inspected.previewText).toContain('ТехноВектор');
    }
  });

  it('keeps accounts isolated and supports self-service without commercial cases', async () => {
    const { token } = await register();
    const curator = await demo('curator');
    await request('', '/me', undefined, 401);
    await request(curator, '/manager/applications', undefined, 403);
    await request(curator, '/me', undefined, 403);
    await request(token, '/manager/applications', undefined, 403);
    await request(token, '/me/cases/technovector-crm/documents', contract, 404);
    await request(token, '/me/basic', {}, 400, 'PUT');
    for (const legalStatus of ['sole_proprietor', 'self_employed']) {
      const lookup = InnLookupResponseSchema.parse(
        await request(token, '/me/legal/inn-lookup', { inn: '500100732259', legalStatus }),
      );
      expect(lookup).toMatchObject({
        valid: true,
        detectedLegalStatus: legalStatus,
        financialSummary: null,
      });
    }
    const item = ContractorPortfolioCaseSchema.parse(
      await request(
        token,
        '/me/cases',
        {
          ...project,
          projectKind: 'non_commercial',
          isNda: false,
          nonCommercialSubtype: 'pet_project',
        },
        201,
      ),
    );
    expect(item.verificationStatus).toBe('unverified');
    const updated = ContractorPortfolioCaseSchema.parse(
      await request(
        token,
        `/me/cases/${item.id}`,
        { ...project, submitForVerification: false },
        200,
        'PUT',
      ),
    );
    expect(updated).toMatchObject({ id: item.id, verificationStatus: 'draft' });
    const achievement = ContractorAchievementSchema.parse(
      await request(
        token,
        '/me/achievements',
        {
          title: 'Финал хакатона',
          type: 'hackathon_win',
          organizer: 'Клуб',
          year: 2025,
          resultOrPlace: '2',
          contractorRole: 'Инженер',
          verified: true,
        },
        201,
      ),
    );
    expect(achievement.verified).toBe(false);
    expect(
      await request(
        token,
        '/me/settings',
        { emailNotifications: false, fullName: 'Ирина Смирнова', email: 'name@example.org' },
        200,
        'PATCH',
      ),
    ).toMatchObject({ settings: { emailNotifications: false }, achievements: [achievement] });
    expect(await request(token, '/auth/me')).toMatchObject({
      fullName: 'Ирина Смирнова',
      email: 'name@example.org',
    });
    const first = CaseSupportingDocumentSchema.parse(
      await request(token, `/me/cases/${item.id}/documents`, contract, 201),
    );
    const other = await demo('executor');
    const second = ContractorPortfolioCaseSchema.parse(
      await request(other, '/me/cases', project, 201),
    );
    expect(
      await request(
        other,
        `/me/cases/${second.id}/documents`,
        { ...contract, contentBase64OrText: 'Скан другого файла', contractNumberHint: 'тв-22' },
        201,
      ),
    ).toMatchObject({ duplicateOfDocumentIds: [first.id] });
  });

  it('counts a safe deal once, protects the case and applies metrics and penalties', async () => {
    const { token } = await register();
    const profile = ContractorFullProfileSchema.parse(await request(token, '/me'));
    const contractorId = profile.id;
    const input: RecordSafeDealAcceptedInput = {
      contractorId,
      safeDealId: 's1',
      projectTitle: 'Разработка CRM',
      clientName: null,
      clientIndustry: 'Транспорт',
      businessProblem: project.businessProblem,
      solutionType: project.solutionType,
      approach: 'system_integration',
      usedAi: false,
      solutionDescription: project.solutionDescription,
      servicesProvided: project.servicesProvided,
      technologies: project.technologies,
      actualCostRub: 600000,
      actualDurationDays: 15,
      completedOnTime: true,
    };
    const { caseId } = await recordSafeDealAcceptedOnContractor(input);
    expect(await recordSafeDealAcceptedOnContractor(input)).toEqual({ caseId });
    expect((await findContractorFullProfileById(contractorId))?.cases).toMatchObject([
      {
        id: caseId,
        verificationStatus: 'verified',
        origin: 'platform_safe_deal',
        safeDealBadge: { metricsStatus: 'awaiting_observation_window' },
      },
    ]);
    await request(token, `/me/cases/${caseId}`, project, 409, 'PUT');
    const metrics = {
      contractorId,
      safeDealId: 's1',
      metricsStatus: 'checked_by_curator' as const,
      verifiedMetricsSummary: [
        {
          metricName: 'Ответ',
          unit: 'мин',
          beforeValueLabel: '10',
          afterValueLabel: '3',
          effectSummary: 'Быстрее на 70%',
        },
      ],
      achievedKpi: true,
      evaluationPeriodLabel: 'Месяц',
    };
    await recordSafeDealVerifiedMetricsOnContractor(metrics);
    await recordSafeDealVerifiedMetricsOnContractor(metrics);
    await recordSafeDealPenaltyOnContractor({
      contractorId,
      contractorFaultDelaysDelta: 2,
      justifiedClaimsDelta: 1,
    });
    const result = ContractorFullProfileSchema.parse(
      await findContractorFullProfileById(contractorId),
    );
    expect(result.transactionalReputation).toMatchObject({
      totalSafeDealsCount: 1,
      completedSafeDealsCount: 1,
      onTimeProjectsCount: 1,
      contractorFaultDelaysCount: 2,
      justifiedClaimsCount: 1,
      verifiedMetricsProjectsCount: 1,
      achievedKpiProjectsCount: 1,
      level: 'reduced_reliability',
    });
    expect(result.cases[0]?.resultDescription).toContain('Быстрее на 70%');
    expect(result.professionalReputation.verifiedCommercialCasesCount).toBe(1);
  });

  it('updates availability status and validates available_from_date', async () => {
    const { token } = await register();
    await request(token, '/me/availability', { status: 'available_from_date' }, 400, 'PATCH');
    const fromDate = ContractorFullProfileSchema.parse(
      await request(
        token,
        '/me/availability',
        { status: 'available_from_date', availableFromDate: '2026-06-15' },
        200,
        'PATCH',
      ),
    );
    expect(fromDate.availability).toEqual({
      status: 'available_from_date',
      availableFromDate: '2026-06-15',
      updatedAt: expect.any(String),
    });
    const accepting = ContractorFullProfileSchema.parse(
      await request(token, '/me/availability', { status: 'accepting_orders' }, 200, 'PATCH'),
    );
    expect(accepting.availability).toEqual({
      status: 'accepting_orders',
      availableFromDate: null,
      updatedAt: expect.any(String),
    });
  });

  it('returns own reputation Screen 06.05 with sources, X-of-Y fractions and evidence levels', async () => {
    const { token } = await register();
    const draft = ContractorFullProfileSchema.parse(await request(token, '/me'));
    await request(
      token,
      '/me/basic',
      {
        displayName: 'Интегратор Никита',
        organizationFormat: 'individual',
        shortDescription: 'Интеграции CRM и учётных систем',
        services: ['Интеграция информационных систем', 'Аналитика данных'],
        solutionTypes: ['CRM-система'],
        technologies: ['Python'],
        industries: ['Логистика'],
        city: 'Москва',
        workFormat: 'remote',
      },
      200,
      'PUT',
    );
    await recordSafeDealAcceptedOnContractor({
      contractorId: draft.id,
      safeDealId: 'rep-safe-1',
      obligationUnitId: 'rep-unit-1',
      eventKey: 'rep-accept-1',
      projectTitle: 'Интеграция CRM и 1С',
      clientName: null,
      clientIndustry: 'Логистика',
      businessProblem: 'Заказы вводились дважды',
      solutionType: 'CRM-система',
      approach: 'system_integration',
      usedAi: false,
      solutionDescription: 'Двусторонний обмен сделками и остатками',
      servicesProvided: ['Интеграция информационных систем'],
      technologies: ['Python'],
      actualCostRub: 200000,
      actualDurationDays: 20,
      completedOnTime: true,
      metricsEvaluationApplicable: true,
      metricsEvaluationDue: true,
    });
    await recordSafeDealVerifiedMetricsOnContractor({
      contractorId: draft.id,
      safeDealId: 'rep-safe-1',
      obligationUnitId: 'rep-unit-1',
      eventKey: 'rep-metrics-1',
      metricsStatus: 'checked_by_curator',
      verifiedMetricsSummary: [
        {
          metricName: 'Время обработки заявки',
          unit: 'мин',
          beforeValueLabel: '20',
          afterValueLabel: '5',
          effectSummary: 'Быстрее на 75%',
          targetAchieved: true,
          effectState: 'positive',
        },
      ],
      achievedKpi: true,
      evaluationPeriodLabel: '30 дней',
    });

    const own = OwnReputationDetailResponseSchema.parse(await request(token, '/me/reputation'));
    expect(own.snapshot.transactional.acceptedWorks.formatted).toBe('1 из 1');
    expect(own.snapshot.transactional.metricsVerifiedWhenDue.formatted).toBe('1 из 1');
    expect(own.sources.map((source) => source.sourceFlow)).toEqual(
      expect.arrayContaining(['FLOW_01', 'FLOW_03_04', 'FLOW_05']),
    );
    expect(own.appealAndCorrectionPaths).toHaveLength(3);
    expect(own.confirmedFacts[0]).toMatchObject({
      caseTitle: 'Интеграция CRM и 1С',
      completionStatus: 'completed',
    });
    const integration = own.snapshot.professional.confirmedCompetencies.find(
      (item) => item.name === 'Интеграция информационных систем',
    );
    expect(integration?.evidenceLevel).toBe('result_verified');
    // A verified safe-deal metric upgrades only competencies exercised in that case.
    expect(own.snapshot.professional.declaredCompetencies.map((item) => item.name)).toContain(
      'Аналитика данных',
    );
  });

  it('verifies cases partially and keeps incomplete projects out of completed commercials', async () => {
    const { token } = await register();
    const draft = ContractorFullProfileSchema.parse(await request(token, '/me'));
    const id = draft.id;
    await request(
      token,
      '/me/legal',
      { legalStatus: 'self_employed', inn: '500100732259' },
      200,
      'PUT',
    );
    await request(token, '/me/verification/submit', {});
    const manager = await demo('manager');
    await request(manager, `/manager/applications/${id}/decide`, {
      decision: 'approved',
      comment: 'Профиль проверен',
    });

    const openProject = {
      ...project,
      title: 'Открытый проект без NDA',
      clientName: 'ООО Открытый',
      businessProblem: 'Заявки терялись в почте',
      solutionDescription: 'Открытая архитектура интеграции',
      resultDescription: 'Результат подтверждён заказчиком',
      costRub: 120000,
      isNda: false,
      publicDisclosureScope: {
        hideClientName: false,
        hideArchitectureDetails: false,
        hideProjectCost: false,
        allowedResultSummary: null,
      },
    };
    const partial = ContractorPortfolioCaseSchema.parse(
      await request(token, '/me/cases', project, 201),
    );
    const incomplete = ContractorPortfolioCaseSchema.parse(
      await request(token, '/me/cases', openProject, 201),
    );
    for (const item of [partial, incomplete]) {
      const path = `/me/cases/${item.id}/documents`;
      await request(token, path, contract, 201);
      await request(
        token,
        path,
        { kind: 'execution_or_payment_proof', fileName: 'act.txt', contentBase64OrText: 'Акт' },
        201,
      );
    }
    const partialFacts = ['Подтверждено участие в интеграции 1С и CRM по акту этапа 1'];
    expect(
      await request(manager, `/manager/cases/${id}/${partial.id}/decide`, {
        decision: 'partially_verified',
        comment: 'Подтверждён только акт этапа 1',
        verifiedFacts: partialFacts,
      }),
    ).toMatchObject({
      verificationStatus: 'partially_verified',
      completionStatus: 'completed',
      verifiedFacts: partialFacts,
    });
    expect(
      await request(manager, `/manager/cases/${id}/${incomplete.id}/decide`, {
        decision: 'verified',
        comment: 'Участие подтверждено, проект продолжается',
        completionStatus: 'in_progress_confirmed_participation',
      }),
    ).toMatchObject({
      verificationStatus: 'verified',
      completionStatus: 'in_progress_confirmed_participation',
    });

    const summary = ContractorSummarySchema.parse(await findPublicContractorById(id));
    const partialCase = summary.cases.find((item) => item.id === partial.id);
    const incompleteCase = summary.cases.find((item) => item.id === incomplete.id);
    expect(partialCase).toMatchObject({
      verificationLevel: 'partially_verified',
      completionStatus: 'completed',
      verifiedFacts: partialFacts,
    });
    expect(partialCase?.personalContribution).toContain('Детали личного вклада скрыты');
    expect(incompleteCase).toMatchObject({
      verificationLevel: 'verified',
      completionStatus: 'in_progress_confirmed_participation',
    });
    expect(summary.reputationSnapshot?.professional).toMatchObject({
      verifiedCompletedCommercialCasesCount: 0,
      partiallyVerifiedCasesCount: 1,
      verifiedIncompleteCommercialCasesCount: 1,
    });
    expectRedacted(summary);
  });

  it('merges stage deals by obligationUnitId and deduplicates repeated event keys', async () => {
    const { token } = await register();
    const profile = ContractorFullProfileSchema.parse(await request(token, '/me'));
    const contractorId = profile.id;
    const base: Omit<RecordSafeDealAcceptedInput, 'safeDealId'> = {
      contractorId,
      projectTitle: 'Этапный проект',
      clientName: null,
      clientIndustry: 'Логистика',
      businessProblem: 'Нужна интеграция этапами',
      solutionType: 'CRM-система',
      approach: 'system_integration',
      usedAi: false,
      solutionDescription: 'Интеграция по этапам',
      servicesProvided: ['Интеграция информационных систем'],
      technologies: ['Python'],
      actualCostRub: 300000,
      actualDurationDays: 20,
      completedOnTime: true,
    };
    await recordSafeDealAcceptedOnContractor({
      ...base,
      safeDealId: 'stage-1',
      obligationUnitId: 'unit-a',
      eventKey: 'accept-stage-1',
    });
    await recordSafeDealAcceptedOnContractor({
      ...base,
      safeDealId: 'stage-2',
      obligationUnitId: 'unit-a',
      eventKey: 'accept-stage-2',
    });
    // Duplicate delivery of the same event never double-counts the obligation.
    await recordSafeDealAcceptedOnContractor({
      ...base,
      safeDealId: 'stage-2',
      obligationUnitId: 'unit-a',
      eventKey: 'accept-stage-2',
    });
    let stored = ContractorFullProfileSchema.parse(
      await findContractorFullProfileById(contractorId),
    );
    expect(stored.reputationSnapshot?.transactional.completedSafeDealsCount).toBe(1);
    expect(stored.transactionalReputation.totalSafeDealsCount).toBe(1);
    expect(stored.obligations).toHaveLength(1);
    expect(stored.obligations?.[0]?.dealIds).toEqual(['stage-1', 'stage-2']);

    // Distinct canonical units on the same project are independent obligations.
    await recordSafeDealAcceptedOnContractor({
      ...base,
      safeDealId: 'independent-1',
      obligationUnitId: 'unit-b',
      eventKey: 'accept-b',
    });
    await recordSafeDealAcceptedOnContractor({
      ...base,
      safeDealId: 'independent-2',
      obligationUnitId: 'unit-c',
      eventKey: 'accept-c',
    });
    stored = ContractorFullProfileSchema.parse(await findContractorFullProfileById(contractorId));
    expect(stored.reputationSnapshot?.transactional.completedSafeDealsCount).toBe(3);
    expect(stored.obligations).toHaveLength(3);
  });

  it('keeps customer, unknown and disputed delays neutral and revokes violations', async () => {
    const { token } = await register();
    const { id } = ContractorFullProfileSchema.parse(await request(token, '/me'));
    const base: Omit<RecordSafeDealAcceptedInput, 'safeDealId'> = {
      contractorId: id,
      projectTitle: 'Сделка со сроком',
      clientName: null,
      clientIndustry: 'Логистика',
      businessProblem: 'Сроки зависят от доступов',
      solutionType: 'CRM-система',
      approach: 'system_integration',
      usedAi: false,
      solutionDescription: 'Интеграция с доступами заказчика',
      servicesProvided: ['Интеграция информационных систем'],
      technologies: ['Python'],
      actualCostRub: 100000,
      actualDurationDays: 30,
      completedOnTime: false,
    };
    await recordSafeDealAcceptedOnContractor({
      ...base,
      safeDealId: 'late-customer',
      obligationUnitId: 'late-customer',
      eventKey: 'late-customer',
      delayFaultParty: 'customer',
    });
    await recordSafeDealAcceptedOnContractor({
      ...base,
      safeDealId: 'late-unknown',
      obligationUnitId: 'late-unknown',
      eventKey: 'late-unknown',
      delayFaultParty: 'unknown',
    });
    await recordSafeDealAcceptedOnContractor({
      ...base,
      safeDealId: 'late-mutual',
      obligationUnitId: 'late-mutual',
      eventKey: 'late-mutual',
      delayFaultParty: 'mutual',
    });
    let stored = ContractorFullProfileSchema.parse(await findContractorFullProfileById(id));
    expect(stored.reputationSnapshot?.transactional.onTimeWithoutContractorFault).toMatchObject({
      numerator: 2,
      denominator: 2,
    });
    expect(stored.reputationSnapshot?.transactional.uncertainOrNotApplicableCount).toBe(1);
    expect(stored.transactionalReputation.contractorFaultDelaysCount).toBe(0);

    await recordSafeDealPenaltyOnContractor({
      contractorId: id,
      safeDealId: 'late-customer',
      obligationUnitId: 'late-customer',
      eventKey: 'dispute-open-1',
      hasOpenDispute: true,
    });
    stored = ContractorFullProfileSchema.parse(await findContractorFullProfileById(id));
    expect(stored.reputationSnapshot?.transactional.openDisputesCount).toBe(1);
    expect(stored.transactionalReputation.contractorFaultDelaysCount).toBe(0);

    const violation: ContractorViolationRecord = {
      id: 'violation-test-1',
      dealId: 'late-customer',
      obligationUnitId: 'late-customer',
      severity: 'ranking_warning',
      publicSummary: 'Подтверждённая просрочка по этапу',
      internalDetails: null,
      blocksNewRecommendations: false,
      blocksNewInvitations: false,
      publiclyDisclosable: true,
      decidedAt: new Date().toISOString(),
      revokedAt: null,
      version: 1,
    };
    await recordSafeDealPenaltyOnContractor({
      contractorId: id,
      safeDealId: 'late-customer',
      obligationUnitId: 'late-customer',
      eventKey: 'violation-1',
      violationDecision: violation,
    });
    stored = ContractorFullProfileSchema.parse(await findContractorFullProfileById(id));
    expect(stored.reputationSnapshot?.transactional.confirmedViolationsCount).toBe(1);
    expect(stored.reputationSnapshot?.transactional.publicRiskWarnings).toHaveLength(1);

    await recordSafeDealPenaltyOnContractor({
      contractorId: id,
      safeDealId: 'late-customer',
      obligationUnitId: 'late-customer',
      eventKey: 'violation-revoke-1',
      revokeViolationId: violation.id,
    });
    stored = ContractorFullProfileSchema.parse(await findContractorFullProfileById(id));
    expect(stored.reputationSnapshot?.transactional.confirmedViolationsCount).toBe(0);
    expect(stored.reputationSnapshot?.transactional.publicRiskWarnings).toHaveLength(0);
    expect(stored.violations?.find((item) => item.id === violation.id)?.severity).toBe('revoked');
  });

  it('marks synthetic demo profiles and demonstrates the strong newcomer scenario', async () => {
    const all = await listPublicVerifiedContractors();
    expect(all.every((item) => item.isDemoSyntheticData === true)).toBe(true);
    const newcomer = all.find((item) => item.id === 'contractor-young-specialist');
    expect(newcomer?.availability?.status).toBe('accepting_orders');
    expect(newcomer?.reputationSnapshot?.transactional.hasPlatformSafeDealHistory).toBe(false);
    expect(newcomer?.reputationSnapshot?.professional.partiallyVerifiedCasesCount).toBe(1);
    expect(newcomer?.reputationSnapshot?.professional.verifiedIncompleteCommercialCasesCount).toBe(
      1,
    );
    expect(
      newcomer?.cases.some((item) => item.personalContribution?.includes('лично реализовал')),
    ).toBe(true);
    const delayed = all.find((item) => item.id === 'contractor-rank-c-delayed');
    expect(delayed?.reputationSnapshot?.transactional.publicRiskWarnings).toHaveLength(1);
    expect(delayed?.reputationSnapshot?.hiddenByConfidentialityResultsCount).toBe(1);
    expect(delayed?.reputationSnapshot?.incompletePublicResultsNotice).toContain('NDA');
  });
});

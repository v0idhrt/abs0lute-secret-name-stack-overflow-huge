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
  CustomDictionaryProposalSchema,
  ExecutorPhoneVerifyResponseSchema,
  InnLookupResponseSchema,
  InspectConfidentialDocumentResponseSchema,
  ManagerVerificationQueueResponseSchema,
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
    ).toMatchObject({ verifiedCommercialCasesCount: 0, nonCommercialCasesCount: 2 });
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
});

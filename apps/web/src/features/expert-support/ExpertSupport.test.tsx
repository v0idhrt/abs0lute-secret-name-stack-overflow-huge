import {
  ALL_EXPERT_SHARED_MATERIAL_KEYS,
  type BusinessDocument,
  type BusinessProfile,
  DEFAULT_FLOW09_EXPERT_SERVICE_TERMS,
  type DiagnosticFinalResult,
  type DiagnosticSession,
  type ExpertConclusion,
  type ExpertQuestion,
  type ExpertRequest,
  type ListProjectExpertRequestsResponse,
  type TechnicalSpecification,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { DiagnosticWorkspacePanel } from '@/features/diagnostic';
import { CustomerExpertSupportSection } from './CustomerExpertSupportSection';

const NOW_ISO = '2026-12-12T10:00:00.000Z';
const TOKEN = 'expert-support-test-token';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const EXPERT_USER_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REQUEST_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const EXPERT_REQUEST_ID = '33333333-3333-4333-8333-333333333333';
const DOC_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const QUESTION_1_ID = '44444444-4444-4444-8444-444444444444';
const QUESTION_2_ID = '55555555-5555-4555-8555-555555555555';
const CONCLUSION_1_ID = '66666666-6666-4666-8666-666666666666';
const CONCLUSION_2_ID = '77777777-7777-4777-8777-777777777777';

const businessProfile: BusinessProfile = {
  id: PROFILE_ID,
  ownerUserId: USER_ID,
  customerTrack: 'knows_problem',
  companyName: 'ООО «СеверСнаб»',
  inn: '7707083893',
  legalEntityType: 'legal_entity',
  website: 'https://seversnab.ru',
  industry: {
    value: 'Логистика и цепочки поставок',
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  businessDescription: {
    value: 'Складская обработка и отгрузка промышленного оборудования',
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  businessModel: { value: 'B2B', source: 'website', status: 'confirmed', updatedAt: NOW_ISO },
  activities: {
    value: ['Складская логистика'],
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  productsAndServices: {
    value: ['Ответственное хранение'],
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  clientCategories: {
    value: ['Промышленные предприятия'],
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  geography: { value: 'Санкт-Петербург', source: 'inn', status: 'confirmed', updatedAt: NOW_ISO },
  employeeRange: '51-200',
  locationsCount: 2,
  lastDeepSearch: null,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

const existingDoc: BusinessDocument = {
  id: DOC_ID,
  businessProfileId: PROFILE_ID,
  businessRequestId: REQUEST_ID,
  uploadedByUserId: USER_ID,
  kind: 'technical_spec',
  originalName: 'warehouse-architecture.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 4096,
  storageBucket: 'platform-docs',
  storageKey: 'business-documents/warehouse-architecture.pdf',
  extractedTextPreview: 'Архитектура обмена WMS и 1С',
  extractedCharCount: 27,
  extractionStatus: 'extracted',
  createdAt: NOW_ISO,
};

function makePrefillSuggestion(): ListProjectExpertRequestsResponse['prefillSuggestion'] {
  return {
    recommendedBySystem: true,
    aiTriggerReason: 'out_of_rag',
    suggestedReason:
      'Автоматическая диагностика не нашла типовой прецедент для задачи компании «ООО «СеверСнаб»».',
    suggestedSubjects: ['problem_and_causes', 'solution', 'technical_spec'],
    serviceTerms: DEFAULT_FLOW09_EXPERT_SERVICE_TERMS,
    hasActiveConcludedDeal: false,
  };
}

function makeBaseExpertRequest(overrides?: Partial<ExpertRequest>): ExpertRequest {
  return {
    id: EXPERT_REQUEST_ID,
    requestNumber: 'EXP-2026-0007',
    sessionId: SESSION_ID,
    businessProfileId: PROFILE_ID,
    businessRequestId: REQUEST_ID,
    customerUserId: USER_ID,
    customerCompanyName: businessProfile.companyName,
    projectTitle: 'Автоматизация сверки отгрузок WMS и 1С',
    industry: 'Логистика и цепочки поставок',
    originStage: 'technical_spec',
    aiTriggerReason: 'out_of_rag',
    inspectionSubjects: ['solution', 'technical_spec'],
    reason: 'Проверить техническую реализуемость интеграции WMS и 1С без лишнего ИИ',
    additionalQuestion: 'Нужен ли OCR-модуль на текущем этапе?',
    additionalMaterials: [
      {
        id: DOC_ID,
        label: existingDoc.originalName,
        documentId: DOC_ID,
        fileName: existingDoc.originalName,
        url: null,
      },
    ],
    sharedMaterialsChecklist: [...ALL_EXPERT_SHARED_MATERIAL_KEYS],
    dataTransferConsent: true,
    serviceTerms: { ...DEFAULT_FLOW09_EXPERT_SERVICE_TERMS, termsAccepted: true },
    status: 'WAITING_FOR_CUSTOMER',
    customerDecision: 'not_applicable',
    conclusionFreshness: 'not_published',
    paymentStatus: 'deposit_reserved',
    assignedExpertUserId: EXPERT_USER_ID,
    assignedExpert: {
      userId: EXPERT_USER_ID,
      fullName: 'Алексей Орлов',
      headline: 'Архитектор корпоративных интеграций и 1С/WMS',
      experienceDescription: '14 лет проектирования ERP/WMS-интеграций и аудита ТЗ.',
      competencies: ['Интеграция систем', 'Аудит ТЗ'],
      industryExperience: ['Логистика и цепочки поставок'],
      technologyExperience: ['1С', 'REST API'],
      availability: 'available',
      admissionStatus: 'admitted',
      activeRequestsCount: 2,
    },
    dueDate: '2026-12-14T10:00:00.000Z',
    conflictOfInterestConfirmed: true,
    revisionsUsed: 0,
    unavailableNotice: null,
    reassignmentReason: null,
    shareConclusionWithContractors: false,
    hasActiveConcludedDeal: false,
    submittedSnapshotVersion: {
      sessionStatus: 'completed',
      proposalRevision: 1,
      tzVersion: 1,
      tzApprovedAt: null,
      turnsCount: 3,
      capturedAt: NOW_ISO,
    },
    currentProjectSnapshotVersion: {
      sessionStatus: 'completed',
      proposalRevision: 1,
      tzVersion: 1,
      tzApprovedAt: null,
      turnsCount: 3,
      capturedAt: NOW_ISO,
    },
    questions: [],
    conclusions: [],
    latestConclusion: null,
    messages: [],
    recommendedReturnStage: 'technical_spec_review',
    submittedAt: NOW_ISO,
    assignedAt: NOW_ISO,
    completedAt: null,
    cancelledAt: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeTechnicalSpec(overrides?: Partial<TechnicalSpecification>): TechnicalSpecification {
  return {
    version: 1,
    generatedAt: NOW_ISO,
    approvedAt: null,
    title: 'Автоматизация сверки отгрузок WMS и 1С',
    executiveSummary: 'Настройка обмена отгрузками между WMS и 1С по REST API без ручной сверки.',
    sections: [
      { id: 'scope', title: 'Объём работ', content: 'Двусторонний обмен накладными WMS ↔ 1С.' },
    ],
    recommendedApproach: 'system_integration',
    isAiNeeded: false,
    estimatedBudgetRange: {
      minRub: 250000,
      maxRub: 400000,
      formattedLabel: '250–400 тыс. ₽',
      breakdownHint: 'Интеграция и тестирование',
    },
    desiredTimeline: '1_2_months',
    definedBudgetRub: 350000,
    expertVerifiedTzVersion: null,
    expertVerifiedConclusionId: null,
    expertVerifiedByName: null,
    expertVerifiedAt: null,
    ...overrides,
  };
}

function makeDiagnosticResult(
  specOverrides?: Partial<TechnicalSpecification>,
): DiagnosticFinalResult {
  return {
    completedAt: NOW_ISO,
    taskCard: {
      originalUserQuery: 'Автоматизировать сверку отгрузок между WMS и 1С',
      confirmedProblem: 'Ручная сверка накладных между WMS и 1С приводит к задержке отгрузок.',
      affectedProcesses: ['Склад и логистика'],
      symptoms: ['Расхождения остатков'],
      identifiedFacts: [{ label: 'Объём', value: '300 накладных/день', source: 'answer' }],
      rootCauses: [
        {
          cause: 'Нет автоматической шины обмена между WMS и 1С',
          confirmationLevel: 'confirmed',
          evidence: 'Выгрузки переносятся вручную в CSV',
        },
      ],
      businessConsequences: ['Простой транспорта'],
      desiredOutcome: 'Автоматическая синхронизация за 5 минут',
      knownConstraints: ['Сохранить 1С:УТ 11'],
      missingInformation: [],
    },
    aiAssessment: {
      recommendedApproach: 'system_integration',
      secondaryApproaches: ['algorithmic_automation'],
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      rationale: 'Обмен структурированный, достаточно интеграции по API.',
      simplerAlternative: 'Типовой коннектор обмена 1С ↔ WMS.',
      estimatedComplexity: 'medium',
      suggestedNextStep: 'Утвердить ТЗ и перейти к подбору подрядчиков.',
    },
    customerNote: null,
    technicalSpec: makeTechnicalSpec(specOverrides),
  };
}

function makeCompletedSession(specOverrides?: Partial<TechnicalSpecification>): DiagnosticSession {
  return {
    id: SESSION_ID,
    businessProfileId: PROFILE_ID,
    businessRequestId: REQUEST_ID,
    createdByUserId: USER_ID,
    kbVersion: 'v1',
    requestType: 'knows_problem',
    rawQuery: 'Автоматизировать сверку отгрузок между WMS и 1С',
    websiteUrl: 'https://seversnab.ru',
    attachedDocumentIds: [DOC_ID],
    status: 'completed',
    sufficiencyScore: 1,
    prepopulatedSlotKeys: ['industry'],
    classification: {
      industry: 'Логистика и цепочки поставок',
      businessFunctionL0: 'operations_and_logistics',
      processFamilyL1: 'Складская логистика',
      specificProcessL2: 'Сверка отгрузок WMS и 1С',
      workType: 'data_entry_and_sync',
      businessObject: 'Товарная накладная',
      symptomSummary: ['Расхождения остатков'],
      assumedGoal: 'Убрать ручную сверку',
      confidence: 0.9,
    },
    activeScenarios: [],
    symptoms: [],
    facts: [],
    hypotheses: [],
    turns: [],
    currentQuestion: null,
    problemProposal: null,
    result: makeDiagnosticResult(specOverrides),
    ragRetrieval: {
      coverage: 'none',
      matches: [],
      expertReviewRecommended: true,
      outOfRagFallbackReason: 'Нестандартная связка WMS и 1С.',
    },
    expertReview: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function renderWithQueryClient(ui: ReactElement) {
  const client = createQueryClient(false);
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}

describe('Customer Expert Support (FLOW 07 — Screens 07.01, 07.02, 07.05)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('07.01: renders auto-prefilled form with checklist, S3 materials and FLOW 09 terms, then submits request', async () => {
    let state: ListProjectExpertRequestsResponse = {
      activeRequest: null,
      history: [],
      prefillSuggestion: makePrefillSuggestion(),
    };
    const capturedPayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith(`/api/v1/expert/projects/${SESSION_ID}/requests`) && method === 'GET') {
        return jsonResponse(state);
      }

      if (url.endsWith('/api/v1/expert/requests') && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        capturedPayloads.push(body);
        const created = makeBaseExpertRequest({
          status: body.submitImmediately ? 'SUBMITTED' : 'DRAFT',
          paymentStatus: body.submitImmediately ? 'deposit_reserved' : 'not_required_in_draft',
          inspectionSubjects: body.inspectionSubjects,
          reason: body.reason,
          additionalQuestion: body.additionalQuestion ?? null,
          additionalMaterials: body.additionalMaterials ?? [],
          sharedMaterialsChecklist: body.sharedMaterialsChecklist,
          dataTransferConsent: body.dataTransferConsent,
          assignedExpert: null,
          assignedExpertUserId: null,
        });
        state = { ...state, activeRequest: created };
        return jsonResponse({ request: created, reusedExistingActiveRequest: false });
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerExpertSupportSection
        token={TOKEN}
        sessionId={SESSION_ID}
        businessRequestId={REQUEST_ID}
        projectTitle="Автоматизация сверки отгрузок WMS и 1С"
        companyName={businessProfile.companyName}
        industry="Логистика и цепочки поставок"
        originStage="diagnostic"
        documents={[existingDoc]}
      />,
    );

    const form = await screen.findByRole('form', { name: 'Заявка на экспертное сопровождение' });
    const formScope = within(form);

    // Auto-prefilled context & AI recommendation
    expect(formScope.getByText('ООО «СеверСнаб»')).toBeInTheDocument();
    expect(formScope.getByText(/Рекомендация ИИ:/)).toBeInTheDocument();
    expect(formScope.getByLabelText('Причина обращения *')).toHaveValue(
      makePrefillSuggestion().suggestedReason,
    );
    expect(formScope.getByLabelText('Проблема и причины')).toBeChecked();
    expect(formScope.getByLabelText('Формирование и проверка ТЗ')).toBeChecked();

    // Checklist of shared materials is pre-checked and editable
    const profileMaterialCheckbox = formScope.getByLabelText(
      'Профиль бизнеса и используемые системы',
    );
    expect(profileMaterialCheckbox).toBeChecked();

    // Select existing S3 document and add a custom link
    fireEvent.click(formScope.getByLabelText(/warehouse-architecture\.pdf/));
    fireEvent.change(formScope.getByLabelText('Название / описание'), {
      target: { value: 'Схема интеграции в Miro' },
    });
    fireEvent.change(formScope.getByLabelText('Ссылка (необязательно)'), {
      target: { value: 'https://miro.com/app/board/123' },
    });
    fireEvent.click(formScope.getByRole('button', { name: 'Добавить материал' }));
    expect(formScope.getByText(/Схема интеграции в Miro/)).toBeInTheDocument();

    // Submitting without consent shows validation alert
    fireEvent.click(formScope.getByRole('button', { name: 'Отправить заявку' }));
    expect(formScope.getByRole('alert')).toHaveTextContent(
      /Подтвердите согласие на передачу выбранных материалов/,
    );
    expect(capturedPayloads).toHaveLength(0);

    // Save draft first
    fireEvent.click(formScope.getByRole('button', { name: 'Сохранить черновик' }));
    await waitFor(() => {
      expect(capturedPayloads).toHaveLength(1);
    });
    expect(capturedPayloads[0]).toEqual(
      expect.objectContaining({
        sessionId: SESSION_ID,
        originStage: 'diagnostic',
        submitImmediately: false,
      }),
    );

    // Accept FLOW 09 terms & data transfer consent, then submit
    fireEvent.click(
      formScope.getByLabelText('Подтверждаю стоимость и условия оказания услуги (FLOW 09)'),
    );
    fireEvent.click(
      formScope.getByLabelText(/Даю согласие на передачу выбранных материалов проекта/),
    );
    fireEvent.click(formScope.getByRole('button', { name: 'Отправить заявку' }));

    // Transitions directly to 07.02 card
    expect(await screen.findByText('Экран 07.02 — Заявка EXP-2026-0007')).toBeInTheDocument();
    expect(capturedPayloads[1]).toEqual(
      expect.objectContaining({
        sessionId: SESSION_ID,
        submitImmediately: true,
        dataTransferConsent: true,
        acceptServiceTerms: true,
        sharedMaterialsChecklist: [...ALL_EXPERT_SHARED_MATERIAL_KEYS],
      }),
    );
  });

  it('07.02: answers clarifying questions (including "Не знаю ответа"), sends message and toggles contractor sharing', async () => {
    const q1: ExpertQuestion = {
      id: QUESTION_1_ID,
      requestId: EXPERT_REQUEST_ID,
      expertUserId: EXPERT_USER_ID,
      expertName: 'Алексей Орлов',
      targetSection: 'technical_requirements',
      questionText: 'Какая версия API поддерживается вашей WMS?',
      answerFormat: 'single_choice',
      options: [
        { id: 'rest_v2', label: 'REST API v2 (JSON)' },
        { id: 'soap_xml', label: 'SOAP / XML-файлы' },
      ],
      answerDisplay: null,
      answerText: null,
      selectedOptionIds: [],
      numberValue: null,
      rangeMin: null,
      rangeMax: null,
      yesNoValue: null,
      isUnknownAnswer: false,
      attachments: [],
      status: 'open',
      createdAt: NOW_ISO,
      answeredAt: null,
    };

    const q2: ExpertQuestion = {
      id: QUESTION_2_ID,
      requestId: EXPERT_REQUEST_ID,
      expertUserId: EXPERT_USER_ID,
      expertName: 'Алексей Орлов',
      targetSection: 'economics',
      questionText: 'Какова точная стоимость простоя одной машины в час?',
      answerFormat: 'number_or_range',
      options: [],
      answerDisplay: null,
      answerText: null,
      selectedOptionIds: [],
      numberValue: null,
      rangeMin: null,
      rangeMax: null,
      yesNoValue: null,
      isUnknownAnswer: false,
      attachments: [],
      status: 'open',
      createdAt: NOW_ISO,
      answeredAt: null,
    };

    let currentRequest = makeBaseExpertRequest({ questions: [q1, q2] });
    const answerPayloads: Array<{ questionId: string; body: unknown }> = [];
    const messagePayloads: unknown[] = [];
    const sharingPayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith(`/api/v1/expert/projects/${SESSION_ID}/requests`) && method === 'GET') {
        return jsonResponse({
          activeRequest: currentRequest,
          history: [],
          prefillSuggestion: makePrefillSuggestion(),
        });
      }

      if (url.includes(`/questions/${QUESTION_1_ID}/answer`) && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        answerPayloads.push({ questionId: QUESTION_1_ID, body });
        currentRequest = {
          ...currentRequest,
          questions: currentRequest.questions.map((item) =>
            item.id === QUESTION_1_ID
              ? {
                  ...item,
                  status: 'answered',
                  answerDisplay: 'REST API v2 (JSON)',
                  selectedOptionIds: body.selectedOptionIds ?? [],
                  answeredAt: NOW_ISO,
                }
              : item,
          ),
        };
        return jsonResponse(currentRequest);
      }

      if (url.includes(`/questions/${QUESTION_2_ID}/answer`) && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        answerPayloads.push({ questionId: QUESTION_2_ID, body });
        currentRequest = {
          ...currentRequest,
          status: 'IN_PROGRESS',
          questions: currentRequest.questions.map((item) =>
            item.id === QUESTION_2_ID
              ? {
                  ...item,
                  status: 'answered',
                  answerDisplay: 'Не знаю ответа (неизвестно)',
                  isUnknownAnswer: true,
                  answeredAt: NOW_ISO,
                }
              : item,
          ),
        };
        return jsonResponse(currentRequest);
      }

      if (
        url.endsWith(`/api/v1/expert/requests/${EXPERT_REQUEST_ID}/messages`) &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body));
        messagePayloads.push(body);
        const createdMessage = {
          id: 'msg-1',
          requestId: EXPERT_REQUEST_ID,
          senderUserId: USER_ID,
          senderRole: 'customer' as const,
          senderName: 'Иван Петров',
          body: body.body,
          attachments: [],
          createdAt: NOW_ISO,
        };
        currentRequest = {
          ...currentRequest,
          messages: [...currentRequest.messages, createdMessage],
        };
        return jsonResponse(createdMessage, 201);
      }

      if (
        url.endsWith(`/api/v1/expert/requests/${EXPERT_REQUEST_ID}/contractor-sharing`) &&
        method === 'PATCH'
      ) {
        const body = JSON.parse(String(init?.body));
        sharingPayloads.push(body);
        currentRequest = {
          ...currentRequest,
          shareConclusionWithContractors: body.shareConclusionWithContractors,
        };
        return jsonResponse(currentRequest);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerExpertSupportSection
        token={TOKEN}
        sessionId={SESSION_ID}
        businessRequestId={REQUEST_ID}
        projectTitle={currentRequest.projectTitle}
        companyName={businessProfile.companyName}
        industry={currentRequest.industry}
        originStage="project_page"
        documents={[existingDoc]}
      />,
    );

    expect(await screen.findByText('Экран 07.02 — Заявка EXP-2026-0007')).toBeInTheDocument();
    expect(screen.getByText('Алексей Орлов')).toBeInTheDocument();

    // Answer Q1 with single_choice
    const q1Form = screen.getByRole('form', {
      name: `Уточняющий вопрос: ${q1.questionText}`,
    });
    fireEvent.click(within(q1Form).getByLabelText('REST API v2 (JSON)'));
    fireEvent.click(within(q1Form).getByRole('button', { name: 'Отправить ответ' }));
    expect(await screen.findByText('REST API v2 (JSON)')).toBeInTheDocument();

    // Answer Q2 with "Не знаю ответа"
    const q2Form = screen.getByRole('form', {
      name: `Уточняющий вопрос: ${q2.questionText}`,
    });
    fireEvent.click(within(q2Form).getByRole('button', { name: 'Не знаю ответа' }));
    expect(await screen.findByText('Зафиксировано: заказчик не знает ответа')).toBeInTheDocument();

    expect(answerPayloads).toEqual([
      {
        questionId: QUESTION_1_ID,
        body: expect.objectContaining({
          selectedOptionIds: ['rest_v2'],
          isUnknownAnswer: false,
        }),
      },
      {
        questionId: QUESTION_2_ID,
        body: expect.objectContaining({
          isUnknownAnswer: true,
        }),
      },
    ]);

    // Send a message to the expert
    fireEvent.change(screen.getByLabelText('Написать эксперту'), {
      target: { value: 'Доступ к тестовому стенду WMS можем выдать завтра' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить сообщение' }));
    expect(
      await screen.findByText('Доступ к тестовому стенду WMS можем выдать завтра'),
    ).toBeInTheDocument();
    expect(messagePayloads).toEqual([
      { body: 'Доступ к тестовому стенду WMS можем выдать завтра', attachments: [] },
    ]);

    // Toggle contractor sharing
    const sharingCheckbox = screen.getByLabelText(
      /Разрешить передачу полного заключения подрядчикам/,
    );
    expect(sharingCheckbox).not.toBeChecked();
    fireEvent.click(sharingCheckbox);
    await waitFor(() => {
      expect(sharingCheckbox).toBeChecked();
    });
    expect(sharingPayloads).toEqual([{ shareConclusionWithContractors: true }]);
  });

  it('07.05 + TZ versioned badge: applies recommendations, returns to TZ with "Проверено экспертом", and invalidates badge when TZ version increases', async () => {
    const supersededConclusion: ExpertConclusion = {
      id: CONCLUSION_1_ID,
      requestId: EXPERT_REQUEST_ID,
      expertUserId: EXPERT_USER_ID,
      expertName: 'Алексей Орлов',
      version: 1,
      publicationStatus: 'superseded',
      overallResult: 'insufficient_data',
      shortSummary: 'Предварительная версия заключения до получения данных по API WMS.',
      reviewedSections: [
        {
          section: 'technical_spec',
          verdict: 'insufficient_data',
          rationale: 'Не была указана версия API WMS.',
        },
      ],
      identifiedProblems: [],
      proposedChanges: [],
      alternativeSolutions: [],
      risksAndConstraints: [],
      missingData: ['Версия API WMS'],
      nextActions: 'Уточнить версию API.',
      additionalMaterials: [],
      reviewedSnapshotVersion: {
        sessionStatus: 'completed',
        proposalRevision: 1,
        tzVersion: 1,
        tzApprovedAt: null,
        turnsCount: 3,
        capturedAt: NOW_ISO,
      },
      freshness: 'superseded',
      customerDecision: 'clarification_requested',
      customerDecisionNote: 'Уточнили REST API v2',
      appliedAt: null,
      appliedResultTzVersion: null,
      recalculatedDomains: [],
      publishedAt: NOW_ISO,
      withdrawnAt: null,
    };

    const latestConclusion: ExpertConclusion = {
      id: CONCLUSION_2_ID,
      requestId: EXPERT_REQUEST_ID,
      expertUserId: EXPERT_USER_ID,
      expertName: 'Алексей Орлов',
      version: 2,
      publicationStatus: 'published',
      overallResult: 'changes_required',
      shortSummary:
        'ИИ не нужен: задача надёжно решается шиной обмена WMS ↔ 1С с очередью повторной доставки.',
      reviewedSections: [
        {
          section: 'solution',
          verdict: 'changes_required',
          rationale: 'Убрать OCR и зафиксировать детерминированный обмен JSON.',
          proposedChangeSummary: 'Интеграция по REST API v2 с идемпотентными вебхуками',
        },
      ],
      identifiedProblems: ['Не описана обработка дублей накладных при повторной отправке'],
      proposedChanges: [
        {
          id: 'chg-1',
          targetSection: 'technical_requirements',
          originalValue: 'Синхронная передача CSV-выгрузок',
          newValue: 'Очередь сообщений + REST API v2 с идемпотентностью по номеру накладной',
          rationale: 'Исключает потерю накладных при перезапуске 1С.',
          criticality: 'critical',
        },
      ],
      alternativeSolutions: ['Готовый модуль обмена 1С:WMS'],
      risksAndConstraints: ['Необходимо согласовать окно обновлений 1С'],
      missingData: ['Максимальный пиковый поток в высокий сезон'],
      nextActions: 'Применить изменения в ТЗ и перейти к подбору интеграторов 1С.',
      additionalMaterials: [],
      reviewedSnapshotVersion: {
        sessionStatus: 'completed',
        proposalRevision: 1,
        tzVersion: 1,
        tzApprovedAt: null,
        turnsCount: 3,
        capturedAt: NOW_ISO,
      },
      freshness: 'actual',
      customerDecision: 'pending',
      customerDecisionNote: null,
      appliedAt: null,
      appliedResultTzVersion: null,
      recalculatedDomains: [],
      publishedAt: NOW_ISO,
      withdrawnAt: null,
    };

    let session = makeCompletedSession({ version: 1, expertVerifiedTzVersion: null });
    let expertRequest = makeBaseExpertRequest({
      status: 'CONCLUSION_READY',
      customerDecision: 'pending',
      conclusionFreshness: 'actual',
      conclusions: [latestConclusion, supersededConclusion],
      latestConclusion,
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/diagnostic/sessions') && method === 'GET') {
        return jsonResponse({ sessions: [] });
      }
      if (url.endsWith(`/api/v1/diagnostic/sessions/${SESSION_ID}`) && method === 'GET') {
        return jsonResponse(session);
      }
      if (url.endsWith(`/api/v1/expert/projects/${SESSION_ID}/requests`) && method === 'GET') {
        return jsonResponse({
          activeRequest: expertRequest.status === 'COMPLETED' ? null : expertRequest,
          history: expertRequest.status === 'COMPLETED' ? [expertRequest] : [],
          prefillSuggestion: makePrefillSuggestion(),
        });
      }
      if (
        url.endsWith(`/api/v1/expert/requests/${EXPERT_REQUEST_ID}/conclusion-decision`) &&
        method === 'POST'
      ) {
        const appliedConclusion: ExpertConclusion = {
          ...latestConclusion,
          customerDecision: 'accepted',
          appliedAt: NOW_ISO,
          appliedResultTzVersion: 2,
          recalculatedDomains: ['technical_spec', 'matching_invalidated'],
        };
        expertRequest = {
          ...expertRequest,
          status: 'COMPLETED',
          customerDecision: 'accepted',
          paymentStatus: 'paid',
          conclusions: [appliedConclusion, supersededConclusion],
          latestConclusion: appliedConclusion,
        };
        session = makeCompletedSession({
          version: 2,
          expertVerifiedTzVersion: 2,
          expertVerifiedConclusionId: CONCLUSION_2_ID,
          expertVerifiedByName: 'Алексей Орлов',
          expertVerifiedAt: NOW_ISO,
        });
        return jsonResponse({
          request: expertRequest,
          recalculatedDomains: ['technical_spec', 'matching_invalidated'],
          returnStage: 'technical_spec_review',
          updatedTzVersion: 2,
        });
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const { client } = renderWithQueryClient(
      <DiagnosticWorkspacePanel
        token={TOKEN}
        profile={businessProfile}
        requests={[]}
        documents={[existingDoc]}
        initialActiveSessionId={SESSION_ID}
      />,
    );

    // Initially on Stage 7 TZ v1 without expert badge
    expect(await screen.findByText('Версия ТЗ v1')).toBeInTheDocument();
    expect(screen.queryByText(/Проверено экспертом/)).not.toBeInTheDocument();

    // Open active FLOW 07 request from TZ screen
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Открыть активную заявку экспертного сопровождения (FLOW 07)',
      }),
    );

    // Inspect 07.05 conclusion & version history
    const conclusionRegion = await screen.findByRole('region', { name: 'Экспертное заключение' });
    const conclusionScope = within(conclusionRegion);
    expect(conclusionScope.getByText('Требуются изменения')).toBeInTheDocument();
    expect(
      conclusionScope.getByText(
        'Очередь сообщений + REST API v2 с идемпотентностью по номеру накладной',
      ),
    ).toBeInTheDocument();

    // Switch to superseded v1 and back to v2
    fireEvent.click(conclusionScope.getByRole('button', { name: /v1 \(Заменено новой версией\)/ }));
    expect(
      conclusionScope.getByText(
        'Предварительная версия заключения до получения данных по API WMS.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(conclusionScope.getByRole('button', { name: /v2 \(Опубликовано\)/ }));

    // Apply recommendations -> returns to Stage 7 TZ v2 with versioned badge "Проверено экспертом"
    fireEvent.click(conclusionScope.getByRole('button', { name: 'Применить рекомендации' }));

    expect(await screen.findByText('Версия ТЗ v2')).toBeInTheDocument();
    const tzArticle = within(screen.getByRole('region', { name: 'Техническое задание' })).getByRole(
      'article',
    );
    expect(
      within(tzArticle).getByText('Проверено экспертом (v2 · Алексей Орлов)'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Готовность к подбору подрядчиков' })).getByText(
        'Проверено экспертом (v2 · Алексей Орлов)',
      ),
    ).toBeInTheDocument();

    // Simulate subsequent TZ edit incrementing version v2 -> v3 while expertVerifiedTzVersion remains 2
    session = makeCompletedSession({
      version: 3,
      expertVerifiedTzVersion: 2,
      expertVerifiedConclusionId: CONCLUSION_2_ID,
      expertVerifiedByName: 'Алексей Орлов',
      expertVerifiedAt: NOW_ISO,
    });
    await client.invalidateQueries({ queryKey: ['diagnostic', 'session', TOKEN, SESSION_ID] });

    expect(await screen.findByText('Версия ТЗ v3')).toBeInTheDocument();
    expect(screen.queryByText('Проверено экспертом (v2 · Алексей Орлов)')).not.toBeInTheDocument();
    expect(
      screen.getAllByText(
        'ТЗ изменено после проверки экспертом (проверялась v2, текущая v3) — отметка не действует до повторной проверки',
      ).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('07.05: blocks apply on active concluded deal or outdated conclusion and supports requesting revision', async () => {
    const conclusion: ExpertConclusion = {
      id: CONCLUSION_2_ID,
      requestId: EXPERT_REQUEST_ID,
      expertUserId: EXPERT_USER_ID,
      expertName: 'Алексей Орлов',
      version: 1,
      publicationStatus: 'published',
      overallResult: 'changes_required',
      shortSummary: 'Требуется уточнить интеграционный контур.',
      reviewedSections: [
        {
          section: 'technical_spec',
          verdict: 'changes_required',
          rationale: 'Нужно зафиксировать протокол обмена.',
        },
      ],
      identifiedProblems: ['Не указан SLA обмена'],
      proposedChanges: [],
      alternativeSolutions: [],
      risksAndConstraints: [],
      missingData: [],
      nextActions: 'Согласовать изменения через FLOW 02–04.',
      additionalMaterials: [],
      reviewedSnapshotVersion: {
        sessionStatus: 'completed',
        proposalRevision: 1,
        tzVersion: 1,
        tzApprovedAt: NOW_ISO,
        turnsCount: 3,
        capturedAt: NOW_ISO,
      },
      freshness: 'outdated_project_changed',
      customerDecision: 'pending',
      customerDecisionNote: null,
      appliedAt: null,
      appliedResultTzVersion: null,
      recalculatedDomains: [],
      publishedAt: NOW_ISO,
      withdrawnAt: null,
    };

    let expertRequest = makeBaseExpertRequest({
      status: 'CONCLUSION_READY',
      customerDecision: 'pending',
      conclusionFreshness: 'outdated_project_changed',
      hasActiveConcludedDeal: true,
      conclusions: [conclusion],
      latestConclusion: conclusion,
    });
    const decisionPayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith(`/api/v1/expert/projects/${SESSION_ID}/requests`) && method === 'GET') {
        return jsonResponse({
          activeRequest: expertRequest,
          history: [],
          prefillSuggestion: makePrefillSuggestion(),
        });
      }
      if (
        url.endsWith(`/api/v1/expert/requests/${EXPERT_REQUEST_ID}/conclusion-decision`) &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body));
        decisionPayloads.push(body);
        expertRequest = {
          ...expertRequest,
          status: 'REVISION_REQUESTED',
          customerDecision: 'clarification_requested',
          revisionsUsed: 1,
        };
        return jsonResponse({
          request: expertRequest,
          recalculatedDomains: [],
          returnStage: 'technical_spec_review',
          updatedTzVersion: null,
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerExpertSupportSection
        token={TOKEN}
        sessionId={SESSION_ID}
        businessRequestId={REQUEST_ID}
        projectTitle={expertRequest.projectTitle}
        companyName={businessProfile.companyName}
        industry={expertRequest.industry}
        originStage="project_page"
        documents={[existingDoc]}
      />,
    );

    const conclusionRegion = await screen.findByRole('region', { name: 'Экспертное заключение' });
    const scope = within(conclusionRegion);

    expect(
      scope.getByText(/По проекту уже заключена сделка — изменения вносятся через FLOW 02–04/),
    ).toBeInTheDocument();
    expect(scope.getByText(/проект изменился после проверки экспертом/i)).toBeInTheDocument();
    expect(scope.getByRole('button', { name: 'Применить рекомендации' })).toBeDisabled();

    fireEvent.click(scope.getByRole('button', { name: /Запросить уточнение/ }));
    fireEvent.change(scope.getByLabelText(/Комментарий к запросу уточнения/), {
      target: { value: 'Обновили ТЗ, проверьте актуальную версию' },
    });
    fireEvent.click(scope.getByRole('button', { name: 'Отправить запрос на уточнение' }));

    await waitFor(() => {
      expect(decisionPayloads).toEqual([
        {
          decision: 'request_revision',
          note: 'Обновили ТЗ, проверьте актуальную версию',
        },
      ]);
    });
  });
});

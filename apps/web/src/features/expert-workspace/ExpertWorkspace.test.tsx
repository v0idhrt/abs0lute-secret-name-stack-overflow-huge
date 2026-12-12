import type {
  ExpertMessagesFeedResponse,
  ExpertProfile,
  ExpertRequest,
  ExpertRequestQueueItem,
  ExpertUser,
  ListExpertQueueResponse,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { AssociationExpertSupportPanel } from './AssociationExpertSupportPanel';
import { ExpertWorkspace } from './ExpertWorkspace';

const at = '2026-12-12T10:00:00.000Z';
const EXPERT_ID = '00000000-0000-4000-8000-000000000005';
const EXPERT_2_ID = '00000000-0000-4000-8000-000000000006';
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';
const REQUEST_2_ID = '33333333-3333-4333-8333-333333333333';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';
const PROFILE_ID = '55555555-5555-4555-8555-555555555555';
const BUSINESS_REQUEST_ID = '66666666-6666-4666-8666-666666666666';
const CONCLUSION_ID = '77777777-7777-4777-8777-777777777777';

const expertUser: ExpertUser = {
  role: 'expert',
  id: EXPERT_ID,
  fullName: 'Игорь Белов',
  email: 'expert@demo.platform.ru',
  isDemo: true,
  createdAt: at,
};

const expertProfile: ExpertProfile = {
  userId: EXPERT_ID,
  fullName: 'Игорь Белов',
  email: 'expert@demo.platform.ru',
  phone: null,
  headline: 'Эксперт по интеграциям и ИИ-решениям',
  experienceDescription:
    'Более 15 лет проектирую интеграции учётных систем и ИИ-сервисы для документооборота.',
  competencies: ['Интеграция информационных систем', 'Разработка ИИ-решений'],
  industryExperience: ['Логистика, склад и транспорт'],
  technologyExperience: ['1С', 'Python'],
  supportingMaterials: [],
  availability: 'available',
  admissionStatus: 'admitted',
  activeRequestsCount: 1,
  createdAt: at,
  updatedAt: at,
};

const expertProfile2: ExpertProfile = {
  ...expertProfile,
  userId: EXPERT_2_ID,
  fullName: 'Наталья Громова',
  email: 'expert2@demo.platform.ru',
  headline: 'Эксперт по автоматизации торговли',
  competencies: ['Аудит и консалтинг'],
  industryExperience: ['Оптовая и розничная торговля / E-commerce'],
  technologyExperience: ['МойСклад'],
  admissionStatus: 'pending',
  activeRequestsCount: 0,
};

const queueItem: ExpertRequestQueueItem = {
  id: REQUEST_ID,
  requestNumber: 'EXP-2026-0001',
  sessionId: SESSION_ID,
  projectTitle: 'Автоматизация первичной документации',
  customerCompanyName: 'ООО «Вектор»',
  industry: 'Логистика, склад и транспорт',
  inspectionSubjects: ['technical_spec'],
  reason: 'Проверить корректность требований к интеграции 1С и OCR',
  status: 'ASSIGNED',
  conclusionFreshness: 'not_published',
  assignedExpertUserId: EXPERT_ID,
  assignedExpertName: 'Игорь Белов',
  openQuestionsCount: 0,
  unreadMessagesCount: 0,
  submittedAt: at,
  dueDate: '2026-12-20T10:00:00.000Z',
  updatedAt: at,
};

const unassignedQueueItem: ExpertRequestQueueItem = {
  ...queueItem,
  id: REQUEST_2_ID,
  requestNumber: 'EXP-2026-0002',
  projectTitle: 'Аудит складского учёта',
  status: 'SUBMITTED',
  assignedExpertUserId: null,
  assignedExpertName: null,
  dueDate: null,
};

const serviceTerms = {
  tariffCode: 'flow09_expert_support_mvp',
  priceRub: 5000,
  depositModel: 'refundable_escrow_credit' as const,
  maxRevisions: 2,
  slaHours: 48,
  termsSummary: 'Возвратный депозит 5000 ₽ засчитывается в эскроу.',
  termsAccepted: true,
};

const snapshot = {
  sessionStatus: 'completed' as const,
  proposalRevision: 2,
  tzVersion: 2,
  tzApprovedAt: at,
  turnsCount: 5,
  capturedAt: at,
};

function buildRequest(overrides: Partial<ExpertRequest> = {}): ExpertRequest {
  return {
    id: REQUEST_ID,
    requestNumber: 'EXP-2026-0001',
    sessionId: SESSION_ID,
    businessProfileId: PROFILE_ID,
    businessRequestId: BUSINESS_REQUEST_ID,
    customerUserId: CUSTOMER_ID,
    customerCompanyName: 'ООО «Вектор»',
    projectTitle: 'Автоматизация первичной документации',
    industry: 'Логистика, склад и транспорт',
    originStage: 'project_page',
    aiTriggerReason: null,
    inspectionSubjects: ['technical_spec'],
    reason: 'Проверить корректность требований к интеграции 1С и OCR',
    additionalQuestion: null,
    additionalMaterials: [],
    sharedMaterialsChecklist: ['business_profile', 'technical_spec'],
    dataTransferConsent: true,
    serviceTerms,
    status: 'ASSIGNED',
    customerDecision: 'pending',
    conclusionFreshness: 'not_published',
    paymentStatus: 'deposit_reserved',
    assignedExpertUserId: EXPERT_ID,
    assignedExpert: expertProfile,
    dueDate: '2026-12-20T10:00:00.000Z',
    conflictOfInterestConfirmed: false,
    revisionsUsed: 0,
    unavailableNotice: null,
    reassignmentReason: null,
    shareConclusionWithContractors: false,
    hasActiveConcludedDeal: false,
    submittedSnapshotVersion: snapshot,
    currentProjectSnapshotVersion: snapshot,
    questions: [],
    conclusions: [],
    latestConclusion: null,
    messages: [],
    recommendedReturnStage: 'technical_spec_review',
    submittedAt: at,
    assignedAt: at,
    completedAt: null,
    cancelledAt: null,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

const businessProfile = {
  id: PROFILE_ID,
  ownerUserId: CUSTOMER_ID,
  customerTrack: 'knows_problem' as const,
  companyName: 'ООО «Вектор»',
  inn: '7707083893',
  legalEntityType: 'legal_entity' as const,
  website: 'https://vector.demo.ru',
  industry: { value: 'Логистика', source: 'website', status: 'confirmed', updatedAt: at },
  businessDescription: {
    value: 'Складская логистика',
    source: 'website',
    status: 'confirmed',
    updatedAt: at,
  },
  businessModel: { value: 'B2B', source: 'website', status: 'confirmed', updatedAt: at },
  activities: { value: [], source: 'website', status: 'confirmed', updatedAt: at },
  productsAndServices: { value: [], source: 'website', status: 'confirmed', updatedAt: at },
  clientCategories: { value: [], source: 'website', status: 'confirmed', updatedAt: at },
  geography: { value: 'Москва', source: 'inn', status: 'confirmed', updatedAt: at },
  employeeRange: null,
  locationsCount: 3,
  lastDeepSearch: null,
  createdAt: at,
  updatedAt: at,
};

const technicalSpec = {
  version: 2,
  generatedAt: at,
  approvedAt: at,
  title: 'ТЗ на интеграцию 1С и OCR',
  executiveSummary: 'Автоматизировать первичную документацию.',
  sections: [],
  recommendedApproach: 'combined_solution' as const,
  isAiNeeded: true,
  estimatedBudgetRange: {
    minRub: 300000,
    maxRub: 600000,
    formattedLabel: '300 000–600 000 ₽',
    breakdownHint: 'Интеграция и OCR',
  },
  desiredTimeline: '1_2_months' as const,
  definedBudgetRub: 500000,
  expertVerifiedTzVersion: null,
};

function buildWorkCard(request = buildRequest()) {
  return {
    request,
    allowedMaterials: {
      permittedKeys: ['business_profile', 'technical_spec'] as const,
      redactedKeys: [
        'diagnostic_answers',
        'facts_and_hypotheses',
        'solution_and_economics',
        'project_documents',
      ] as const,
      aiMaterialsSummary:
        'ИИ-резюме: заказчик автоматизирует первичную документацию, нужна интеграция 1С и OCR.',
      businessProfile: { profile: businessProfile, systems: [] },
      diagnosticAnswers: null,
      factsAndHypotheses: null,
      solutionAndEconomics: null,
      technicalSpec,
      projectDocuments: null,
    },
    sectionReviewsDraft: [],
  };
}

const messagesFeed: ExpertMessagesFeedResponse = {
  threads: [
    {
      requestId: REQUEST_ID,
      requestNumber: 'EXP-2026-0001',
      projectTitle: 'Автоматизация первичной документации',
      customerCompanyName: 'ООО «Вектор»',
      status: 'ASSIGNED',
      lastMessage: {
        id: 'msg-1',
        requestId: REQUEST_ID,
        senderUserId: CUSTOMER_ID,
        senderRole: 'customer',
        senderName: 'Анна Смирнова',
        body: 'Добрый день! Прикладываю уточнения по ТЗ.',
        attachments: [],
        createdAt: at,
      },
      messagesCount: 2,
      openQuestionsCount: 0,
      updatedAt: at,
    },
  ],
};

const requestWithMessages = buildRequest({
  messages: [
    {
      id: 'msg-1',
      requestId: REQUEST_ID,
      senderUserId: CUSTOMER_ID,
      senderRole: 'customer',
      senderName: 'Анна Смирнова',
      body: 'Добрый день! Прикладываю уточнения по ТЗ.',
      attachments: [],
      createdAt: at,
    },
    {
      id: 'msg-2',
      requestId: REQUEST_ID,
      senderUserId: EXPERT_ID,
      senderRole: 'expert',
      senderName: 'Игорь Белов',
      body: 'Спасибо, изучу материалы.',
      attachments: [],
      createdAt: at,
    },
  ],
});

const conclusion = {
  id: CONCLUSION_ID,
  requestId: REQUEST_ID,
  expertUserId: EXPERT_ID,
  expertName: 'Игорь Белов',
  version: 1,
  publicationStatus: 'published' as const,
  overallResult: 'changes_required' as const,
  shortSummary: 'Требуется уточнить требования к OCR и ограничения по персональным данным.',
  reviewedSections: [
    {
      section: 'technical_spec' as const,
      verdict: 'changes_required' as const,
      rationale: 'Не описаны требования к обработке персональных данных.',
    },
  ],
  identifiedProblems: ['Не описаны требования к персональным данным'],
  proposedChanges: [],
  alternativeSolutions: [],
  risksAndConstraints: [],
  missingData: [],
  nextActions: 'Дополнить ТЗ разделом о персональных данных.',
  additionalMaterials: [],
  reviewedSnapshotVersion: snapshot,
  freshness: 'actual' as const,
  customerDecision: 'pending' as const,
  customerDecisionNote: null,
  appliedAt: null,
  appliedResultTzVersion: null,
  recalculatedDomains: [],
  addedToRagCaseId: null,
  publishedAt: at,
  withdrawnAt: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function requestUrl(input: RequestInfo | URL) {
  return input instanceof Request ? input.url : String(input);
}

function renderWorkspace() {
  render(
    <QueryClientProvider client={createQueryClient(false)}>
      <ExpertWorkspace user={expertUser} token="expert-token" onLogout={() => undefined} />
    </QueryClientProvider>,
  );
}

describe('Кабинет эксперта Ассоциации', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('показывает очередь 07.03, рабочую карточку 07.04 и публикует заключение 07.05', async () => {
    const draftPayloads: unknown[] = [];
    const questionPayloads: unknown[] = [];
    const conclusionPayloads: unknown[] = [];
    let currentWorkCard = buildWorkCard();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = requestUrl(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith('/api/v1/expert/queue')) {
        const queue: ListExpertQueueResponse = { items: [queueItem], experts: [expertProfile] };
        return jsonResponse(queue);
      }
      if (method === 'GET' && url.endsWith(`/requests/${REQUEST_ID}/work-card`)) {
        return jsonResponse(currentWorkCard);
      }
      if (method === 'PUT' && url.endsWith(`/requests/${REQUEST_ID}/work-draft`)) {
        const body = JSON.parse(String(init?.body));
        draftPayloads.push(body);
        currentWorkCard = {
          ...currentWorkCard,
          request: {
            ...currentWorkCard.request,
            conflictOfInterestConfirmed:
              body.conflictOfInterestConfirmed ??
              currentWorkCard.request.conflictOfInterestConfirmed,
          },
          sectionReviewsDraft: body.sectionReviewsDraft,
        };
        return jsonResponse(currentWorkCard);
      }
      if (method === 'POST' && url.endsWith(`/requests/${REQUEST_ID}/questions`)) {
        const body = JSON.parse(String(init?.body));
        questionPayloads.push(body);
        const request: ExpertRequest = {
          ...currentWorkCard.request,
          status: 'WAITING_FOR_CUSTOMER',
          questions: [
            {
              id: '99999999-9999-4999-8999-999999999999',
              requestId: REQUEST_ID,
              expertUserId: EXPERT_ID,
              expertName: 'Игорь Белов',
              targetSection: 'technical_spec',
              questionText: body.questions[0].questionText,
              answerFormat: 'free_text',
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
              createdAt: at,
              answeredAt: null,
            },
          ],
        };
        currentWorkCard = { ...currentWorkCard, request };
        return jsonResponse(request);
      }
      if (method === 'POST' && url.endsWith(`/requests/${REQUEST_ID}/conclusions`)) {
        const body = JSON.parse(String(init?.body));
        conclusionPayloads.push(body);
        const request: ExpertRequest = {
          ...currentWorkCard.request,
          status: 'CONCLUSION_READY',
          conclusions: [conclusion],
          latestConclusion: conclusion,
        };
        currentWorkCard = { ...currentWorkCard, request };
        return jsonResponse(request);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWorkspace();

    expect(await screen.findByText('07.03 — Очередь экспертных заявок')).toBeInTheDocument();
    expect(
      (await screen.findAllByText('Автоматизация первичной документации')).length,
    ).toBeGreaterThan(0);

    expect(
      await screen.findByText(/ИИ-резюме: заказчик автоматизирует первичную документацию/),
    ).toBeInTheDocument();
    expect(screen.getByText('ТЗ «ТЗ на интеграцию 1С и OCR» · версия 2')).toBeInTheDocument();
    expect(screen.getAllByText('Ответы автоматизированной диагностики').length).toBeGreaterThan(0);
    expect(screen.getByText('Разделы, не переданные заказчиком')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Подтверждаю отсутствие конфликта интересов'));

    const reviewRegion = screen.getByRole('region', { name: 'Проверка разделов материалов' });
    fireEvent.change(within(reviewRegion).getByLabelText('Обоснование проверки'), {
      target: { value: 'Требования корректны, но не хватает раздела о персональных данных.' },
    });
    fireEvent.click(within(reviewRegion).getByText('Добавить проверку раздела'));
    expect(
      within(reviewRegion).getByText(
        'Требования корректны, но не хватает раздела о персональных данных.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText('Сохранить черновик'));
    await waitFor(() =>
      expect(draftPayloads).toEqual([
        {
          conflictOfInterestConfirmed: true,
          sectionReviewsDraft: [
            {
              section: 'problem_and_causes',
              verdict: 'correct',
              rationale: 'Требования корректны, но не хватает раздела о персональных данных.',
            },
          ],
        },
      ]),
    );

    const questionsRegion = screen.getByRole('region', { name: 'Запрос дополнительных сведений' });
    fireEvent.change(within(questionsRegion).getByLabelText('Текст вопроса'), {
      target: { value: 'Какие персональные данные обрабатываются в документах?' },
    });
    fireEvent.click(within(questionsRegion).getByText('Отправить вопрос заказчику'));
    await waitFor(() =>
      expect(questionPayloads).toEqual([
        {
          questions: [
            {
              targetSection: 'technical_spec',
              questionText: 'Какие персональные данные обрабатываются в документах?',
              answerFormat: 'free_text',
              options: [],
            },
          ],
        },
      ]),
    );

    const conclusionRegion = screen.getByRole('region', {
      name: 'Формирование экспертного заключения',
    });
    fireEvent.click(
      within(conclusionRegion).getByText('Использовать проверенные разделы из рабочей области'),
    );
    fireEvent.change(within(conclusionRegion).getByLabelText('Краткое резюме'), {
      target: { value: 'Требуется уточнить требования к OCR и персональным данным.' },
    });
    fireEvent.click(within(conclusionRegion).getByText('Сформировать / Опубликовать заключение'));
    await waitFor(() => {
      expect(conclusionPayloads).toHaveLength(1);
      const payload = conclusionPayloads[0] as {
        overallResult: string;
        shortSummary: string;
        reviewedSections: unknown[];
      };
      expect(payload.overallResult).toBe('materials_correct');
      expect(payload.shortSummary).toBe(
        'Требуется уточнить требования к OCR и персональным данным.',
      );
      expect(payload.reviewedSections).toHaveLength(1);
    });
  });

  it('показывает переписку и сохраняет профиль эксперта 07.06', async () => {
    const messagePayloads: unknown[] = [];
    const profilePayloads: unknown[] = [];
    let profile = expertProfile;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = requestUrl(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.endsWith('/api/v1/expert/queue')) {
        return jsonResponse({ items: [queueItem], experts: [expertProfile] });
      }
      if (method === 'GET' && url.endsWith(`/requests/${REQUEST_ID}/work-card`)) {
        return jsonResponse(buildWorkCard());
      }
      if (method === 'GET' && url.endsWith('/api/v1/expert/messages')) {
        return jsonResponse(messagesFeed);
      }
      if (method === 'GET' && url.endsWith(`/requests/${REQUEST_ID}`)) {
        return jsonResponse(requestWithMessages);
      }
      if (method === 'POST' && url.endsWith(`/requests/${REQUEST_ID}/messages`)) {
        messagePayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse(
          {
            id: 'msg-3',
            requestId: REQUEST_ID,
            senderUserId: EXPERT_ID,
            senderRole: 'expert',
            senderName: 'Игорь Белов',
            body: 'Уточню требования к OCR.',
            attachments: [],
            createdAt: at,
          },
          201,
        );
      }
      if (method === 'GET' && url.endsWith('/api/v1/expert/me/profile')) {
        return jsonResponse(profile);
      }
      if (method === 'PUT' && url.endsWith('/api/v1/expert/me/profile')) {
        const body = JSON.parse(String(init?.body));
        profilePayloads.push(body);
        profile = { ...profile, ...body, updatedAt: at };
        return jsonResponse(profile);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWorkspace();

    fireEvent.click(await screen.findByRole('button', { name: 'Сообщения' }));
    expect(
      await screen.findByText('Добрый день! Прикладываю уточнения по ТЗ.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Спасибо, изучу материалы.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Сообщение заказчику'), {
      target: { value: 'Уточню требования к OCR.' },
    });
    fireEvent.click(screen.getByText('Отправить сообщение'));
    await waitFor(() =>
      expect(messagePayloads).toEqual([{ body: 'Уточню требования к OCR.', attachments: [] }]),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Профиль' }));
    expect(await screen.findByText('07.06 — Профиль эксперта')).toBeInTheDocument();
    expect(screen.getByText('Допущен Ассоциацией')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Описание профессионального опыта'), {
      target: { value: 'Обновлённое описание опыта эксперта по интеграциям.' },
    });
    fireEvent.change(screen.getByLabelText('Доступность'), {
      target: { value: 'limited' },
    });
    fireEvent.click(screen.getByText('Сохранить профиль'));
    await waitFor(() => {
      expect(profilePayloads).toHaveLength(1);
      const payload = profilePayloads[0] as {
        experienceDescription: string;
        availability: string;
        competencies: string[];
      };
      expect(payload.experienceDescription).toBe(
        'Обновлённое описание опыта эксперта по интеграциям.',
      );
      expect(payload.availability).toBe('limited');
      expect(payload.competencies).toEqual(expertProfile.competencies);
    });
  });
});

describe('Панель сотрудника Ассоциации', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('фильтрует нераспределённые заявки, назначает эксперта и меняет статус допуска', async () => {
    const queueUrls: string[] = [];
    const assignPayloads: unknown[] = [];
    const admissionPayloads: unknown[] = [];
    const admissionUrls: string[] = [];
    const profiles = [expertProfile, expertProfile2];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = requestUrl(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'GET' && url.includes('/api/v1/expert/queue')) {
        queueUrls.push(url);
        const unassignedOnly = url.includes('expertUserId=unassigned');
        return jsonResponse({
          items: unassignedOnly ? [unassignedQueueItem] : [unassignedQueueItem, queueItem],
          experts: profiles,
        });
      }
      if (method === 'GET' && url.endsWith('/api/v1/expert/profiles')) {
        return jsonResponse(profiles);
      }
      if (method === 'GET' && url.endsWith(`/requests/${REQUEST_2_ID}`)) {
        return jsonResponse(
          buildRequest({
            id: REQUEST_2_ID,
            requestNumber: 'EXP-2026-0002',
            projectTitle: 'Аудит складского учёта',
            status: 'SUBMITTED',
            assignedExpertUserId: null,
            assignedExpert: null,
            dueDate: null,
          }),
        );
      }
      if (method === 'GET' && url.endsWith(`/requests/${REQUEST_ID}`)) {
        return jsonResponse(buildRequest());
      }
      if (method === 'POST' && url.endsWith(`/requests/${REQUEST_2_ID}/assign`)) {
        assignPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse(
          buildRequest({
            id: REQUEST_2_ID,
            requestNumber: 'EXP-2026-0002',
            projectTitle: 'Аудит складского учёта',
            status: 'ASSIGNED',
            dueDate: '2026-12-25T10:00:00.000Z',
          }),
        );
      }
      if (method === 'PATCH' && url.includes('/admission')) {
        admissionUrls.push(url);
        admissionPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({ ...expertProfile, admissionStatus: 'suspended' });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <AssociationExpertSupportPanel token="staff-token" />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Экспертное сопровождение (FLOW 07)')).toBeInTheDocument();
    expect((await screen.findAllByText('Не распределена')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Эксперт'), {
      target: { value: 'unassigned' },
    });
    await waitFor(() =>
      expect(queueUrls.some((url) => url.includes('expertUserId=unassigned'))).toBe(true),
    );

    const card = await screen.findByRole('region', { name: 'Заявка экспертного сопровождения' });
    fireEvent.change(within(card).getByLabelText('Допущенный эксперт'), {
      target: { value: EXPERT_ID },
    });
    fireEvent.change(within(card).getByLabelText('Срок выполнения (YYYY-MM-DD)'), {
      target: { value: '2026-12-25' },
    });
    fireEvent.click(within(card).getByRole('button', { name: 'Назначить эксперта' }));
    await waitFor(() =>
      expect(assignPayloads).toEqual([{ expertUserId: EXPERT_ID, dueDate: '2026-12-25' }]),
    );

    const admissionSection = screen.getByRole('region', {
      name: 'Управление допуском экспертов',
    });
    const pendingRow = within(admissionSection)
      .getByText(/expert2@demo\.platform\.ru/)
      .closest('li');
    expect(pendingRow).not.toBeNull();
    const row = within(pendingRow as HTMLElement);
    fireEvent.change(row.getByLabelText('Статус допуска'), {
      target: { value: 'suspended' },
    });
    fireEvent.click(row.getByText('Сохранить допуск'));
    await waitFor(() => {
      expect(admissionPayloads).toEqual([{ admissionStatus: 'suspended' }]);
      expect(admissionUrls.some((url) => url.includes(`/profiles/${EXPERT_2_ID}/admission`))).toBe(
        true,
      );
    });
  });
});

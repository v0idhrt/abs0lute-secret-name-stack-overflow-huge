import type {
  BusinessDocument,
  BusinessProfile,
  BusinessRequest,
  BusinessWorkspaceResponse,
  ConfirmDiagnosticProblemRequest,
  CustomerUser,
  DiagnosticFinalResult,
  DiagnosticQuestion,
  DiagnosticSession,
  DiagnosticSessionSummary,
  ExpertReviewRecord,
  ProblemConfirmationProposal,
  StartDiagnosticSessionRequest,
  SubmitDiagnosticAnswerRequest,
  TechnicalSpecification,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import {
  CustomerBusinessWorkspace,
  clearOnboardingDraft,
  saveOnboardingDraft,
  setPendingOnboardingFile,
} from '@/features/customer-onboarding';
import { DiagnosticResultCard } from './DiagnosticResultCard';
import { DiagnosticWorkspacePanel } from './DiagnosticWorkspacePanel';

const NOW_ISO = '2026-12-11T12:00:00.000Z';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROFILE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REQUEST_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const EXISTING_DOC_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const UPLOADED_DOC_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SESSION_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const TOKEN = 'diagnostic-test-jwt-token';

const customerUser: CustomerUser = {
  id: USER_ID,
  email: 'director@logistik.ru',
  fullName: 'Иван Петров',
  isDemo: false,
  createdAt: NOW_ISO,
  role: 'customer',
  customerProfile: {
    companyName: 'ООО «ЛогистикПро»',
    companyWebsite: 'https://logistik.ru',
    businessDescription: null,
    position: 'Операционный директор',
    industry: 'Логистика и цепочки поставок',
    businessGoal: null,
  },
};

const businessProfile: BusinessProfile = {
  id: PROFILE_ID,
  ownerUserId: USER_ID,
  customerTrack: 'knows_problem',
  companyName: 'ООО «ЛогистикПро»',
  inn: '7707083893',
  legalEntityType: 'legal_entity',
  website: 'https://logistik.ru',
  industry: {
    value: 'Логистика и цепочки поставок',
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  businessDescription: {
    value: 'B2B-перевозки и складская обработка грузов по РФ',
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  businessModel: {
    value: 'B2B',
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  activities: {
    value: ['Складская логистика', 'Магистральные перевозки'],
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  productsAndServices: {
    value: ['Доставка сборных грузов', 'Ответственное хранение'],
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  clientCategories: {
    value: ['Производители', 'Дистрибьюторы'],
    source: 'website',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  geography: {
    value: 'Москва',
    source: 'inn',
    status: 'confirmed',
    updatedAt: NOW_ISO,
  },
  employeeRange: '51-200',
  locationsCount: 3,
  lastDeepSearch: null,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

const businessRequest: BusinessRequest = {
  id: REQUEST_ID,
  businessProfileId: PROFILE_ID,
  createdByUserId: USER_ID,
  rawQuery:
    'Менеджеры вручную переносят заявки из Telegram и почты в Bitrix24, клиенты ждут часами',
  requestType: 'knows_problem',
  identifiedProblem: null,
  rootCauses: null,
  desiredOutcome: null,
  diagnosticSummary: null,
  recommendedSolution: null,
  selectedSolution: null,
  status: 'draft',
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

const existingDoc: BusinessDocument = {
  id: EXISTING_DOC_ID,
  businessProfileId: PROFILE_ID,
  businessRequestId: REQUEST_ID,
  uploadedByUserId: USER_ID,
  kind: 'technical_spec',
  originalName: 'crm-intake-spec.md',
  mimeType: 'text/markdown',
  sizeBytes: 3072,
  storageBucket: 'platform-docs',
  storageKey: 'business-documents/crm-intake-spec.md',
  extractedTextPreview:
    'Входящие заявки приходят в Telegram и на почту, затем переносятся в Bitrix24',
  extractedCharCount: 77,
  extractionStatus: 'extracted',
  createdAt: NOW_ISO,
};

const uploadedQuestionDoc: BusinessDocument = {
  id: UPLOADED_DOC_ID,
  businessProfileId: PROFILE_ID,
  businessRequestId: REQUEST_ID,
  uploadedByUserId: USER_ID,
  kind: 'process_doc',
  originalName: 'sla-report.csv',
  mimeType: 'text/csv',
  sizeBytes: 1536,
  storageBucket: 'platform-docs',
  storageKey: 'business-documents/sla-report.csv',
  extractedTextPreview: 'channel,avg_response_min\ntelegram,195\nemail,240',
  extractedCharCount: 48,
  extractionStatus: 'extracted',
  createdAt: NOW_ISO,
};

const Q_SINGLE_CHOICE: DiagnosticQuestion = {
  id: 'q-channel-structure',
  slotKey: 'input_structure',
  scenarioId: 'lead_intake_and_crm_sync',
  moduleId: null,
  title: 'В каком виде приходят входящие заявки от клиентов?',
  rationale: 'Понять, требуется ли семантический разбор (ИИ) или достаточно интеграции по API.',
  answerFormat: 'single_choice',
  options: [
    {
      id: 'structured_forms',
      label: 'По шаблону / веб-форме с фиксированными полями',
      description: 'Есть чёткая структура без свободного текста',
    },
    {
      id: 'unstructured_free_text',
      label: 'Свободный текст, голосовые и сканы в мессенджерах',
    },
  ],
  numberConfig: null,
  allowSkip: false,
};

const Q_NUMBER_RANGE: DiagnosticQuestion = {
  id: 'q-daily-volume',
  slotKey: 'daily_volume',
  scenarioId: 'lead_intake_and_crm_sync',
  moduleId: 'module_scale_and_volume',
  title: 'Сколько входящих заявок поступает в день?',
  rationale: 'Оценить масштаб процесса и окупаемость автоматизации.',
  answerFormat: 'number_or_range',
  options: [],
  numberConfig: {
    unit: 'заявок/день',
    min: 1,
    max: 10000,
    placeholder: 'Например: 120',
    allowRange: true,
  },
  allowSkip: true,
};

const Q_YES_NO: DiagnosticQuestion = {
  id: 'q-api-available',
  slotKey: 'crm_api_access',
  scenarioId: 'lead_intake_and_crm_sync',
  moduleId: 'module_it_landscape',
  title: 'Есть ли у вашей CRM (Bitrix24) открытый API или вебхуки для автосоздания сделок?',
  rationale: 'Проверить возможность прямой интеграции без ИИ.',
  answerFormat: 'yes_no_unknown',
  options: [],
  numberConfig: null,
  allowSkip: false,
};

const Q_FILE_UPLOAD: DiagnosticQuestion = {
  id: 'q-sla-export',
  slotKey: 'sla_evidence',
  scenarioId: 'lead_intake_and_crm_sync',
  moduleId: 'module_constraints_and_kpi',
  title: 'Прикрепите выгрузку по времени ответа или регламент обработки заявок',
  rationale: 'Зафиксировать текущие метрики SLA и подтвердить потери времени.',
  answerFormat: 'file_upload',
  options: [],
  numberConfig: null,
  allowSkip: true,
};

function makeBaseSession(overrides?: Partial<DiagnosticSession>): DiagnosticSession {
  return {
    id: SESSION_ID,
    businessProfileId: PROFILE_ID,
    businessRequestId: REQUEST_ID,
    createdByUserId: USER_ID,
    kbVersion: 'v1',
    requestType: 'knows_problem',
    rawQuery: businessRequest.rawQuery,
    websiteUrl: 'https://logistik.ru',
    attachedDocumentIds: [EXISTING_DOC_ID],
    status: 'questioning',
    sufficiencyScore: 0.35,
    prepopulatedSlotKeys: ['industry', 'employee_range', 'it_systems'],
    classification: {
      industry: 'Логистика и цепочки поставок',
      businessFunctionL0: 'sales_and_marketing',
      processFamilyL1: 'Обработка входящих лидов',
      specificProcessL2: 'Приём и квалификация заявок из мессенджеров/почты в CRM',
      workType: 'data_entry_and_sync',
      businessObject: 'Входящая заявка / лид',
      symptomSummary: ['Клиент ждёт ответа более 3 часов'],
      assumedGoal: 'Убрать ручной перенос заявок и сократить время первого ответа до 15 минут',
      confidence: 0.86,
    },
    activeScenarios: [
      {
        id: 'lead_intake_and_crm_sync',
        title: 'Потеря и медленная обработка входящих заявок',
        score: 0.92,
        matchedReason: 'Упомянуты ручной перенос заявок из Telegram/почты в CRM и задержки ответа',
      },
    ],
    symptoms: [
      {
        id: 'sym-1',
        description: 'Клиенты ждут первичного ответа менеджера более 3 часов',
        source: 'initial_query',
      },
    ],
    facts: [
      {
        key: 'employee_range',
        label: 'Масштаб компании',
        value: '51-200 сотрудников',
        source: 'business_profile',
        confirmedByUser: true,
      },
      {
        key: 'crm_system',
        label: 'Используемая CRM',
        value: 'Bitrix24',
        source: 'document',
        confirmedByUser: false,
      },
    ],
    hypotheses: [
      {
        id: 'hyp-no-integration',
        scenarioId: 'lead_intake_and_crm_sync',
        title: 'Отсутствует автоматическая интеграция каналов с CRM',
        description: 'Заявки дублируются руками из-за отсутствия вебхуков и коннекторов.',
        confidence: 'high',
        supportingFacts: ['crm_system'],
        missingVerification: 'Проверить структурированность заявок и доступность API Bitrix24',
      },
    ],
    turns: [],
    currentQuestion: Q_SINGLE_CHOICE,
    problemProposal: null,
    result: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeNonAiResult(): DiagnosticFinalResult {
  return {
    completedAt: NOW_ISO,
    taskCard: {
      originalUserQuery: businessRequest.rawQuery,
      confirmedProblem:
        'Отсутствие автоматической передачи структурированных заявок из Telegram и почты в Bitrix24 создаёт ручное узкое место на этапе регистрации лидов.',
      affectedProcesses: [
        'Продажи и маркетинг → Обработка входящих лидов → Приём заявок из мессенджеров/почты в CRM',
      ],
      symptoms: ['Клиенты ждут первичного ответа менеджера более 3 часов'],
      identifiedFacts: [
        { label: 'Масштаб компании', value: '51-200 сотрудников', source: 'business_profile' },
        { label: 'Объём потока', value: '80–150 заявок/день', source: 'answer' },
        { label: 'Выгрузка SLA', value: 'sla-report.csv (195–240 мин)', source: 'document' },
      ],
      rootCauses: [
        {
          cause: 'Отсутствует интеграция Telegram/почты с Bitrix24 по вебхукам и API',
          confirmationLevel: 'confirmed',
          evidence:
            'Заявки приходят по шаблону, API Bitrix24 доступен, перенос выполняется вручную.',
        },
      ],
      businessConsequences: [
        'Потеря конверсии горячих B2B-клиентов из-за задержки ответа > 3 часов',
        'Загрузка менеджеров рутинным копированием вместо переговоров',
      ],
      desiredOutcome:
        'Автоматическая регистрация 100% заявок в Bitrix24 и время первого ответа < 15 минут',
      knownConstraints: ['Сохранить текущий контур Bitrix24 без смены CRM'],
      missingInformation: ['Список ответственных менеджеров по регионам для правил маршрутизации'],
    },
    aiAssessment: {
      recommendedApproach: 'system_integration',
      secondaryApproaches: ['existing_software_config', 'algorithmic_automation'],
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      rationale:
        'Входящие заявки приходят по структурированному шаблону, а у Bitrix24 есть готовый REST API и коннекторы открытых линий. Внедрение ИИ здесь избыточно и дороже в поддержке.',
      simplerAlternative:
        'Подключить штатные открытые линии Bitrix24 для Telegram/Email и настроить вебхук-автораспределение сделок.',
      estimatedComplexity: 'low',
      suggestedNextStep:
        'Настроить интеграцию Telegram + почты с Bitrix24 и замерить сокращение SLA на 2-недельном пилоте.',
    },
  };
}

function makeAiCombinedResult(): DiagnosticFinalResult {
  return {
    completedAt: NOW_ISO,
    taskCard: {
      originalUserQuery: 'Сверка разноформатных PDF-накладных и сканов ТТН с 1С',
      confirmedProblem:
        'Ручной разбор неструктурированных сканов ТТН и договоров с разными шаблонами контрагентов тормозит закрытие рейсов в 1С.',
      affectedProcesses: ['Финансы и документооборот → Сверка первичных документов и ТТН'],
      symptoms: ['Закрытие рейсов задерживается на 3–5 дней'],
      identifiedFacts: [
        { label: 'Объём документов', value: '450 комплектов ТТН в день', source: 'answer' },
      ],
      rootCauses: [
        {
          cause: 'Неструктурированные сканы и вариативные форматы от 120+ перевозчиков',
          confirmationLevel: 'confirmed',
          evidence: 'Шаблоны не фиксированы, регулярные выражения ломаются на новых бланках.',
        },
      ],
      businessConsequences: ['Кассовые разрывы и штрафы за задержку первички'],
      desiredOutcome: 'Сократить время сверки комплекта ТТН с 12 минут до 1 минуты',
      knownConstraints: ['Обработка персональных данных в контуре РФ (152-ФЗ)'],
      missingInformation: ['Доля рукописных правок на отгрузочных документах'],
    },
    aiAssessment: {
      recommendedApproach: 'combined_solution',
      secondaryApproaches: ['system_integration', 'ai_solution'],
      isAiNeeded: true,
      aiSuitabilityVerdict: 'recommended',
      rationale:
        'Требуется OCR + LLM-извлечение реквизитов из неструктурированных сканов в связке с детерминированной сверкой сумм и номенклатуры в 1С по API.',
      simplerAlternative:
        'Перевести ключевых контрагентов на ЭДО (Диадок/СБИС) для снижения доли сканов, а OCR+ИИ применять только для остатка бумажных ТТН.',
      estimatedComplexity: 'medium',
      suggestedNextStep:
        'Собрать выборку из 50 реальных сканов ТТН для пилотной оценки точности распознавания.',
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function renderWithQueryClient(ui: React.ReactElement) {
  const client = createQueryClient(false);
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('DiagnosticEngine UI', () => {
  afterEach(() => {
    cleanup();
    clearOnboardingDraft();
    vi.restoreAllMocks();
  });

  it('opens the draft session directly after profile collection and S3 upload, keeping the answer across profile toggles', async () => {
    saveOnboardingDraft({
      customerTrack: 'knows_problem',
      requestType: 'knows_problem',
      companyName: businessProfile.companyName,
      inn: '',
      website: 'https://logistik.ru',
      initialQuery: `  ${businessRequest.rawQuery}  `,
    });
    setPendingOnboardingFile(
      new File(['ТЗ'], existingDoc.originalName, { type: existingDoc.mimeType }),
    );
    let workspace: BusinessWorkspaceResponse = {
      profile: null,
      member: null,
      systems: [],
      documents: [],
      requests: [],
      recentInteractions: [],
    };
    const writes: string[] = [];
    const starts: StartDiagnosticSessionRequest[] = [];
    const uploadedFor: FormDataEntryValue[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/business-profile/me')) return jsonResponse(workspace);
      if (url.endsWith('/business-profile/onboarding/complete')) {
        writes.push('complete');
        workspace = { ...workspace, profile: businessProfile, requests: [businessRequest] };
        return jsonResponse(workspace);
      }
      if (url.endsWith('/business-profile/documents')) {
        writes.push('upload');
        if (init?.body instanceof FormData)
          uploadedFor.push(...init.body.getAll('businessRequestId'));
        workspace = { ...workspace, documents: [existingDoc] };
        return jsonResponse(existingDoc, 201);
      }
      if (url.endsWith('/diagnostic/sessions') && init?.method === 'POST') {
        writes.push('start');
        starts.push(JSON.parse(String(init.body)));
        return jsonResponse(makeBaseSession(), 201);
      }
      if (url.endsWith('/diagnostic/sessions')) return jsonResponse({ sessions: [] });
      return jsonResponse({}, 404);
    });
    renderWithQueryClient(
      <CustomerBusinessWorkspace user={customerUser} token={TOKEN} onLogout={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Перейти к анализу' }));
    expect(
      await screen.findByRole('region', { name: 'Этап 4. Первоначальный анализ' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(Q_SINGLE_CHOICE.title, {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(writes).toEqual(['complete', 'upload', 'start']);
    expect(uploadedFor).toEqual([REQUEST_ID]);
    expect(starts).toEqual([
      expect.objectContaining({
        requestType: 'knows_problem',
        rawQuery: businessRequest.rawQuery,
        websiteUrl: 'https://logistik.ru',
        documentIds: [EXISTING_DOC_ID],
      }),
    ]);
    const context = screen.getByRole('region', {
      name: 'Параллельно собранный контекст компании (Deep-Search)',
    });
    for (const text of [
      businessProfile.companyName,
      'Логистика и цепочки поставок',
      'Москва',
      'https://logistik.ru',
      existingDoc.originalName,
    ]) {
      expect(context).toHaveTextContent(text);
    }
    expect(screen.queryByRole('region', { name: 'Обзор профиля бизнеса' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Запустить AI-диагностику' }),
    ).not.toBeInTheDocument();
    const choice = screen.getByRole('radio', { name: /По шаблону/ });
    fireEvent.click(choice);
    fireEvent.click(
      screen.getByRole('button', { name: 'Открыть полный профиль компании и документы (S3)' }),
    );
    expect(
      screen.getByRole('region', { name: 'Документы и ТЗ (S3-хранилище)' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Сфокусироваться только на воронке диагностики' }),
    );
    expect(screen.getByRole('radio', { name: /По шаблону/ })).toBeChecked();
  });

  it('focuses a mixed request, saves deferred drafts and shows phase changes and RAG coverage', async () => {
    const session = makeBaseSession({
      currentQuestion: { ...Q_SINGLE_CHOICE, phase: 'knockout' },
      detectedPains: [
        {
          id: 'leads',
          title: 'Потеря лидов',
          fragment: 'Пропускаем заявки',
          scenarioId: 'crm',
          businessFunctionL0: 'sales_and_marketing',
          confidence: 0.9,
        },
        {
          id: 'sync',
          title: 'Двойной ввод',
          fragment: 'Копируем вручную',
          scenarioId: 'sync',
          businessFunctionL0: 'sales_and_marketing',
          confidence: 0.8,
        },
      ],
      ragRetrieval: {
        coverage: 'none',
        matches: [],
        expertReviewRecommended: true,
        outOfRagFallbackReason: 'Нет близкого сценария в базе.',
      },
    });
    const payloads: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/diagnostic/sessions')) return jsonResponse({ sessions: [] });
      if (url.endsWith(`/diagnostic/sessions/${SESSION_ID}`)) return jsonResponse(session);
      if (url.endsWith(`/${SESSION_ID}/focus-pain`) && init?.method === 'POST') {
        payloads.push(JSON.parse(String(init.body)));
        return jsonResponse(
          makeBaseSession({
            focusedPainId: 'sync',
            deferredRequestIds: [REQUEST_ID],
            currentQuestion: { ...Q_NUMBER_RANGE, phase: 'enrichment' },
            ragRetrieval: {
              coverage: 'strong',
              expertReviewRecommended: false,
              outOfRagFallbackReason: null,
              matches: [
                {
                  id: 'crm',
                  clusterTitle: 'Синхронизация CRM',
                  industry: 'Логистика',
                  similarity: 0.873,
                  problemSummary: 'Повторный ввод',
                  rootCauseSummary: 'Нет связи',
                  solutionBlueprint: 'Связать системы',
                  recommendedApproach: 'system_integration',
                  isAiNeeded: false,
                  expectedPilotKpi: 'Минус 30 минут в день',
                },
              ],
            },
          }),
        );
      }
      return jsonResponse({}, 404);
    });
    const client = createQueryClient(false);
    client.setQueryData(['business-profile', 'me', TOKEN], {});
    const panel = (id: string | null) => (
      <QueryClientProvider client={client}>
        <DiagnosticWorkspacePanel
          token={TOKEN}
          profile={businessProfile}
          documents={[]}
          requests={[]}
          initialActiveSessionId={id}
        />
      </QueryClientProvider>
    );
    const view = render(panel(null));
    view.rerender(panel(SESSION_ID));
    const focus = within(await screen.findByRole('region', { name: 'Декомпозиция смеси болей' }));
    expect(focus.getByRole('radio', { name: /Потеря лидов/ })).toBeChecked();
    expect(
      focus.getByRole('checkbox', { name: 'Сохранить остальные боли в черновики обращений' }),
    ).toBeChecked();
    expect(screen.getByText(/Фаза 1: Вопрос на отсев/)).toBeInTheDocument();
    expect(screen.getByText(/Проблемы нет в RAG.*4.1/)).toBeInTheDocument();
    expect(screen.getByText('Нет близкого сценария в базе.')).toBeInTheDocument();
    fireEvent.click(focus.getByRole('radio', { name: /Двойной ввод/ }));
    fireEvent.click(focus.getByRole('button', { name: 'Сфокусироваться на выбранной задаче' }));
    expect(
      await screen.findByText(/остальные задачи сохранены в черновики обращений \(1\)/),
    ).toBeInTheDocument();
    expect(payloads).toEqual([{ primaryPainId: 'sync', saveOthersAsDraftRequests: true }]);
    expect(client.getQueryState(['business-profile', 'me', TOKEN])?.isInvalidated).toBe(true);
    expect(screen.getByText(/Фаза 2: Детализация признаков ТЗ/)).toBeInTheDocument();
    const rag = screen.getByRole('region', { name: 'База прецедентов RAG (проблема → решение)' });
    for (const text of [
      'Найдены прямые прецеденты',
      'Синхронизация CRM',
      '87%',
      'Без ИИ',
      'Повторный ввод → Связать системы',
      'Интеграция систем',
      'Минус 30 минут в день',
    ])
      expect(rag).toHaveTextContent(text);
  });

  it('не повторяет вопрос, ответ на который получен до диагностики', async () => {
    const session = makeBaseSession({ prepopulatedSlotKeys: [Q_SINGLE_CHOICE.slotKey] });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      jsonResponse(getRequestUrl(input).endsWith('/sessions') ? { sessions: [] } : session),
    );
    renderWithQueryClient(
      <DiagnosticWorkspacePanel
        token={TOKEN}
        profile={businessProfile}
        requests={[]}
        documents={[]}
        initialActiveSessionId={SESSION_ID}
      />,
    );
    expect(await screen.findByText('Этап 5. Интеллектуальная диагностика')).toBeInTheDocument();
    expect(screen.getByText(/известные факты повторно не запрашиваются/)).toBeInTheDocument();
    expect(screen.queryByText(Q_SINGLE_CHOICE.title)).not.toBeInTheDocument();
  });

  it('пересчитывает результат после правок, возвращает из ТЗ к диагностике и утверждает новую версию', async () => {
    const estimatedBudgetRange = {
      minRub: 100000,
      maxRub: 200000,
      formattedLabel: '100–200 тыс. ₽',
      breakdownHint: 'Интеграция и запуск',
    };
    const initial: ProblemConfirmationProposal = {
      revision: 1,
      problemTitle: 'Обработка заявок',
      problemStatement: 'Заявки обрабатывают вручную',
      affectedProcesses: [],
      separatedSymptoms: [],
      verifiedFacts: ['Пять филиалов'],
      primaryCauses: [{ title: 'Нет связи с CRM', confidence: 'high', evidence: 'Интервью' }],
      businessConsequences: [],
      expectedOutcome: 'Ускорить обработку',
      correctionFeedbackHistory: [],
      proposedSolution: 'system_integration',
      approachRationale: 'Достаточно интеграции',
      isAiNeeded: false,
      aiSuitabilityVerdict: 'not_needed',
      estimatedBudgetRange,
    };
    const terms = { desiredTimeline: '3_4_months', definedBudgetRub: 350000 } as const;
    const revised: ProblemConfirmationProposal = {
      ...initial,
      ...terms,
      revision: 2,
      problemStatement: 'Требуется разбор свободного текста',
      primaryCauses: [{ title: 'Разные шаблоны', confidence: 'high', evidence: 'Обращения' }],
      expectedOutcome: 'Распознавать письма',
      proposedSolution: 'combined_solution',
      approachRationale: 'Письма приходят в свободной форме',
      isAiNeeded: true,
      aiSuitabilityVerdict: 'recommended',
      estimatedBudgetRange: {
        ...estimatedBudgetRange,
        minRub: 300000,
        maxRub: 400000,
        formattedLabel: '300–400 тыс. ₽',
      },
    };
    const spec: TechnicalSpecification = {
      ...terms,
      version: 1,
      generatedAt: NOW_ISO,
      approvedAt: null,
      title: 'Разбор писем',
      executiveSummary: 'Автоматизировать входящие заявки',
      sections: [
        { id: 'requirements', title: 'Требования', content: 'Извлекать адрес доставки' },
        { id: 'test', title: 'Приёмка', content: 'Точность выше 95%' },
      ],
      recommendedApproach: 'combined_solution',
      isAiNeeded: true,
      estimatedBudgetRange: revised.estimatedBudgetRange ?? estimatedBudgetRange,
    };
    const awaiting = makeBaseSession({
      status: 'awaiting_confirmation',
      currentQuestion: null,
      problemProposal: initial,
    });
    const calls: unknown[] = [];
    let version = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/diagnostic/sessions')) return jsonResponse({ sessions: [] });
      if (url.endsWith(`/diagnostic/sessions/${SESSION_ID}`)) return jsonResponse(awaiting);
      if (url.includes(`/expert/projects/${SESSION_ID}/requests`)) return jsonResponse({}, 404);
      if (url.includes(`/partner-network/projects/${SESSION_ID}/case`))
        return jsonResponse({ partnerCase: null });
      if (url.endsWith(`/matching/projects/${SESSION_ID}`))
        return jsonResponse({
          sessionId: SESSION_ID,
          projectTitle: 'Проект разбора писем',
          approvedTz: { ...spec, version, approvedAt: NOW_ISO },
          ...terms,
          estimatedBudgetRange: spec.estimatedBudgetRange,
          recommendedContractors: [
            {
              contractor: {
                id: 'studio',
                name: 'Интегратор',
                headline: 'Внедрение CRM',
                city: 'Казань',
                organizationType: 'studio',
                description: 'Интеграции',
                competencies: ['CRM'],
                services: ['Внедрение'],
                systemsStack: ['1С'],
                verifiedResultsSummary: [],
                verificationStatus: 'verified_company',
                reputationScore: 5,
                completedPilotsCount: 1,
              },
              relevanceScore: 88,
              matchArguments: ['Опыт интеграций'],
              relevantCases: [],
            },
          ],
          proposals: [],
          customerNote: 'Только пилот',
        });
      const action = url.split('/').pop();
      const payload = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push([init?.method, action, payload]);
      if (action === 'confirmation-draft' || action === 'reopen-confirmation')
        return jsonResponse({ ...awaiting, problemProposal: revised });
      if (action === 'confirm') version++;
      if (action === 'confirm' || action === 'approve-tz')
        return jsonResponse({
          ...awaiting,
          status: 'completed',
          problemProposal: revised,
          result: {
            ...makeNonAiResult(),
            customerNote: payload.customerNote,
            technicalSpec: {
              ...spec,
              version,
              approvedAt: action === 'approve-tz' ? NOW_ISO : null,
            },
          },
        });
      return jsonResponse({}, 404);
    });
    const client = createQueryClient(false);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <DiagnosticWorkspacePanel
          token={TOKEN}
          profile={businessProfile}
          requests={[]}
          documents={[]}
          systems={[
            {
              id: EXISTING_DOC_ID,
              businessProfileId: PROFILE_ID,
              name: 'Старая система',
              category: 'CRM',
              usageStatus: 'partial',
              purpose: null,
              updatedAt: NOW_ISO,
            },
          ]}
          initialActiveSessionId={SESSION_ID}
        />
      </QueryClientProvider>,
    );
    const left = await screen.findByRole('region', { name: 'Профиль бизнеса' });
    expect(left).toHaveTextContent('Пять филиалов');
    expect(left).toHaveTextContent('Старая система');
    const right = screen.getByRole('region', { name: 'Результат диагностики' });
    expect(right).toHaveTextContent('100–200 тыс. ₽');
    fireEvent.click(screen.getByText(/Самостоятельно отредактировать/));
    const change = (label: string | RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    change('Название компании', 'Новая компания');
    change('Отрасль', 'Производство и промышленность');
    expect(screen.queryByLabelText('Своя отрасль')).not.toBeInTheDocument();
    change('Отрасль', 'Другая отрасль');
    change('Своя отрасль', 'Почтовая логистика');
    change(/Масштаб компании/, '201-500');
    fireEvent.click(screen.getByText('Удалить систему 1'));
    fireEvent.click(screen.getByText('Добавить систему'));
    change('Категория системы 1', 'ERP');
    change('Название системы 1', '1С');
    change('Выявленная проблема', revised.problemStatement);
    change(/Причины проблемы/, 'А');
    fireEvent.click(screen.getByText('Сохранить и пересчитать рекомендации'));
    expect(screen.getByRole('alert')).toHaveTextContent('Укажите от 1 до 10 причин');
    expect(calls).toHaveLength(0);
    change(/Причины проблемы/, 'Разные шаблоны');
    change('Желаемый результат', revised.expectedOutcome);
    change('Желаемый срок реализации', terms.desiredTimeline);
    change(/Целевой бюджет/, '350000');
    fireEvent.click(screen.getByText('Сохранить и пересчитать рекомендации'));
    expect(await screen.findByText('Редакция #2')).toBeInTheDocument();
    expect(calls[0]).toEqual([
      'PATCH',
      'confirmation-draft',
      {
        ...terms,
        companyName: 'Новая компания',
        industry: 'Почтовая логистика',
        employeeRange: '201-500',
        systems: [{ category: 'ERP', name: '1С', usageStatus: 'active' }],
        primaryCauses: ['Разные шаблоны'],
        problemStatement: revised.problemStatement,
        expectedOutcome: revised.expectedOutcome,
      },
    ]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['business-profile'] });
    for (const text of [
      'Комбинированное решение',
      'ИИ целесообразен',
      '300–400 тыс. ₽',
      'Письма приходят в свободной форме',
    ])
      expect(right).toHaveTextContent(text);
    fireEvent.click(screen.getByText('Подтвердить результат'));
    expect(await screen.findByText('Версия ТЗ v1')).toBeInTheDocument();
    const tz = screen.getByRole('region', { name: 'Техническое задание' });
    expect(tz).toHaveTextContent('Основной текст ТЗ напрямую не редактируется.');
    const article = within(tz).getByRole('article');
    expect(article).toHaveTextContent('Извлекать адрес доставки');
    expect(article).toHaveTextContent('Точность выше 95%');
    expect(article).toHaveTextContent('3–4 месяца');
    expect(article.querySelector('input,textarea,[contenteditable]')).toBeNull();
    fireEvent.click(screen.getByText(/Изменить существенные требования/));
    fireEvent.click(await screen.findByText('Подтвердить результат'));
    expect(await screen.findByText('Версия ТЗ v2')).toBeInTheDocument();
    change('Дополнительные примечания заказчика', '  Только пилот ');
    fireEvent.click(screen.getByText('Утвердить ТЗ и подобрать подрядчиков'));
    expect(await screen.findByText('Проект разбора писем')).toBeInTheDocument();
    expect(calls.slice(1)).toEqual([
      ['POST', 'confirm', { decision: 'confirm', ...terms }],
      ['POST', 'reopen-confirmation', undefined],
      ['POST', 'confirm', { decision: 'confirm', ...terms }],
      ['POST', 'approve-tz', { ...terms, customerNote: 'Только пилот' }],
    ]);
    fireEvent.click(screen.getByLabelText('Выбрать для предложения'));
    change(/Сопроводительное письмо/, 'Черновик письма');
    fireEvent.click(screen.getByText('Этап 7. Утверждённое ТЗ'));
    expect(
      screen.queryByRole('form', { name: 'Предложение сотрудничества' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Версия ТЗ v2')).toBeInTheDocument();
    expect(screen.getByText('Вернуться к результатам диагностики')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Этапы 8–9. Подбор подрядчиков и предложения'));
    expect(screen.getByRole('heading', { name: 'Этап 8. Подбор подрядчиков' })).toBeVisible();
    expect(screen.getByLabelText('Выбрать для предложения')).toBeChecked();
    expect(screen.getByLabelText(/Сопроводительное письмо/)).toHaveValue('Черновик письма');
  });

  it('saves and edits the customer note, then verifies the task with an expert and records a RAG case', async () => {
    const proposal = makeBaseSession({
      status: 'awaiting_confirmation',
      currentQuestion: null,
      problemProposal: {
        revision: 3,
        problemTitle: 'Перенос заявок',
        problemStatement: 'Нужна связь с CRM',
        affectedProcesses: [],
        separatedSymptoms: [],
        verifiedFacts: [],
        primaryCauses: [],
        businessConsequences: [],
        expectedOutcome: 'Сократить ручной труд',
        correctionFeedbackHistory: [],
      },
    });
    const result = makeNonAiResult();
    const review: ExpertReviewRecord = {
      status: 'pending',
      triggerReason: 'multiple_corrections',
      depositModel: 'refundable_escrow_credit',
      depositAmountRub: 5000,
      customerComment: 'Проверьте интеграцию',
      expertName: null,
      expertConclusion: null,
      recommendedApproachOverride: null,
      addedToRagCaseId: null,
      requestedAt: NOW_ISO,
      resolvedAt: null,
    };
    const calls: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/diagnostic/sessions')) return jsonResponse({ sessions: [] });
      if (url.endsWith(`/diagnostic/sessions/${SESSION_ID}`)) return jsonResponse(proposal);
      if (url.includes(`/expert/projects/${SESSION_ID}/requests`)) return jsonResponse({}, 404);
      const action = url.split(`/diagnostic/sessions/${SESSION_ID}/`)[1];
      const payload = JSON.parse(String(init?.body));
      calls.push([init?.method, action, payload]);
      const completed = { ...proposal, status: 'completed', result };
      switch (action) {
        case 'confirm':
        case 'note':
          result.customerNote = payload.customerNote;
          return jsonResponse(completed);
        case 'expert-review':
          return jsonResponse({ ...completed, expertReview: review });
        case 'expert-review/resolve':
          return jsonResponse({
            ...completed,
            expertReview: {
              ...review,
              status: 'approved_by_expert',
              expertName: 'Анна Смирнова',
              expertConclusion: payload.expertConclusion,
              addedToRagCaseId: 'case-13',
              resolvedAt: NOW_ISO,
            },
          });
        default:
          return jsonResponse({}, 404);
      }
    });
    renderWithQueryClient(
      <DiagnosticWorkspacePanel
        token={TOKEN}
        profile={businessProfile}
        requests={[]}
        documents={[]}
        initialActiveSessionId={SESSION_ID}
      />,
    );
    const note = await screen.findByLabelText('Примечание заказчика к ТЗ (необязательно)');
    expect(screen.getByText(/Рекомендуем проверку.*Несколько итераций/)).toBeInTheDocument();
    fireEvent.change(note, { target: { value: '  Начать с отдела продаж  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить результат' }));
    const editor = await screen.findByLabelText('Дополнительные примечания заказчика');
    expect(editor).toHaveValue('Начать с отдела продаж');
    fireEvent.change(editor, { target: { value: '  Пилот в Москве  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить примечание к ТЗ' }));
    await waitFor(() =>
      expect(screen.queryByText('Начать с отдела продаж')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Пилот в Москве', { selector: 'p' })).toBeInTheDocument();

    const expert = within(screen.getByRole('region', { name: 'Проверка ТЗ с тех. экспертом' }));
    expect(expert.getByText(/Депозит ревью/)).toBeInTheDocument();
    fireEvent.change(
      expert.getByLabelText('Комментарий или вопрос тех. эксперту (необязательно)'),
      { target: { value: 'Проверьте интеграцию' } },
    );
    fireEvent.click(expert.getByRole('button', { name: 'Отправить ТЗ тех. эксперту (шаг 4.1)' }));
    expect(await expert.findByText('Ожидается ответ тех. эксперта')).toBeInTheDocument();
    expect(expert.getByText('Проверьте интеграцию')).toBeInTheDocument();
    expect(expert.getByText(/^Несколько итераций/)).toBeInTheDocument();
    fireEvent.change(expert.getByLabelText('Заключение тех. эксперта'), {
      target: { value: 'API подходит' },
    });
    fireEvent.click(
      expert.getByRole('button', { name: 'Симулировать утверждение ТЗ тех. экспертом' }),
    );
    expect(await expert.findByText('ТЗ утверждено с тех. экспертом')).toBeInTheDocument();
    expect(expert.getByText('Анна Смирнова')).toBeInTheDocument();
    expect(expert.getByText('API подходит')).toBeInTheDocument();
    expect(expert.getByText('Кейс сохранён в базу RAG (case-13)')).toBeInTheDocument();
    const readiness = screen.getByRole('region', {
      name: 'Готовность к подбору подрядчиков',
    });
    expect(readiness).toHaveTextContent('Проверено тех. экспертом');
    expect(readiness).toHaveTextContent('Интеграция систем');
    expect(calls).toEqual([
      [
        'POST',
        'confirm',
        {
          decision: 'confirm',
          desiredTimeline: 'not_defined',
          definedBudgetRub: null,
          customerNote: 'Начать с отдела продаж',
        },
      ],
      ['PATCH', 'note', { customerNote: 'Пилот в Москве' }],
      ['POST', 'expert-review', { customerComment: 'Проверьте интеграцию' }],
      ['POST', 'expert-review/resolve', { expertConclusion: 'API подходит' }],
    ]);
  });

  it('starts diagnostic from a BusinessRequest with S3 documents, renders L0/L1/L2 + tri-split knowledge, answers 4 formats including S3 upload, enforces confirmation gate with correction, and renders 10-block non-AI task card', async () => {
    const workspace: BusinessWorkspaceResponse = {
      profile: businessProfile,
      member: {
        id: '12121212-1212-4121-8121-121212121212',
        businessProfileId: PROFILE_ID,
        userId: USER_ID,
        memberRole: 'owner',
        position: 'Операционный директор',
        createdAt: NOW_ISO,
      },
      systems: [],
      documents: [existingDoc],
      requests: [businessRequest],
      recentInteractions: [],
    };

    let currentSession: DiagnosticSession | null = null;
    let capturedStartPayload: StartDiagnosticSessionRequest | null = null;
    const capturedAnswers: SubmitDiagnosticAnswerRequest[] = [];
    const capturedConfirmPayloads: ConfirmDiagnosticProblemRequest[] = [];
    const capturedUpload: { formData: FormData | null } = { formData: null };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/business-profile/me') && method === 'GET') {
        return jsonResponse(workspace, 200);
      }

      if (
        url.includes('/api/v1/diagnostic/sessions') &&
        !url.includes(SESSION_ID) &&
        method === 'GET'
      ) {
        const summaries: DiagnosticSessionSummary[] = currentSession
          ? [
              {
                id: currentSession.id,
                businessRequestId: currentSession.businessRequestId,
                requestType: currentSession.requestType,
                rawQuery: currentSession.rawQuery,
                status: currentSession.status,
                sufficiencyScore: currentSession.sufficiencyScore,
                turnsCount: currentSession.turns.length,
                businessFunctionL0: currentSession.classification.businessFunctionL0,
                processFamilyL1: currentSession.classification.processFamilyL1,
                confirmedProblem: currentSession.result?.taskCard.confirmedProblem ?? null,
                recommendedApproach:
                  currentSession.result?.aiAssessment.recommendedApproach ?? null,
                isAiNeeded: currentSession.result?.aiAssessment.isAiNeeded ?? null,
                createdAt: currentSession.createdAt,
                updatedAt: currentSession.updatedAt,
              },
            ]
          : [];
        return jsonResponse({ sessions: summaries }, 200);
      }

      if (url.endsWith('/api/v1/diagnostic/sessions') && method === 'POST') {
        capturedStartPayload = JSON.parse(String(init?.body)) as StartDiagnosticSessionRequest;
        currentSession = makeBaseSession();
        return jsonResponse(currentSession, 201);
      }

      if (url.endsWith(`/api/v1/diagnostic/sessions/${SESSION_ID}`) && method === 'GET') {
        return jsonResponse(currentSession, 200);
      }

      if (url.endsWith('/api/v1/business-profile/documents') && method === 'POST') {
        capturedUpload.formData = init?.body instanceof FormData ? init.body : null;
        workspace.documents = [uploadedQuestionDoc, ...workspace.documents];
        return jsonResponse(uploadedQuestionDoc, 201);
      }

      if (url.endsWith(`/api/v1/diagnostic/sessions/${SESSION_ID}/answers`) && method === 'POST') {
        const payload = JSON.parse(String(init?.body)) as SubmitDiagnosticAnswerRequest;
        capturedAnswers.push(payload);

        if (payload.questionId === Q_SINGLE_CHOICE.id) {
          currentSession = makeBaseSession({
            sufficiencyScore: 0.55,
            currentQuestion: Q_NUMBER_RANGE,
            turns: [
              {
                id: '00000001-0000-4000-8000-000000000001',
                stepNumber: 1,
                question: Q_SINGLE_CHOICE,
                answerDisplay: 'По шаблону / веб-форме с фиксированными полями',
                answeredFormat: 'single_choice',
                skipped: false,
                attachedDocumentIds: [],
                createdAt: NOW_ISO,
              },
            ],
          });
          return jsonResponse(currentSession, 200);
        }

        if (payload.questionId === Q_NUMBER_RANGE.id) {
          currentSession = makeBaseSession({
            sufficiencyScore: 0.72,
            currentQuestion: Q_YES_NO,
            turns: [
              ...(currentSession?.turns ?? []),
              {
                id: '00000002-0000-4000-8000-000000000002',
                stepNumber: 2,
                question: Q_NUMBER_RANGE,
                answerDisplay: '80–150 заявок/день',
                answeredFormat: 'number_or_range',
                skipped: false,
                attachedDocumentIds: [],
                createdAt: NOW_ISO,
              },
            ],
          });
          return jsonResponse(currentSession, 200);
        }

        if (payload.questionId === Q_YES_NO.id) {
          currentSession = makeBaseSession({
            sufficiencyScore: 0.88,
            currentQuestion: Q_FILE_UPLOAD,
            turns: [
              ...(currentSession?.turns ?? []),
              {
                id: '00000003-0000-4000-8000-000000000003',
                stepNumber: 3,
                question: Q_YES_NO,
                answerDisplay: 'Да',
                answeredFormat: 'yes_no_unknown',
                skipped: false,
                attachedDocumentIds: [],
                createdAt: NOW_ISO,
              },
            ],
          });
          return jsonResponse(currentSession, 200);
        }

        if (payload.questionId === Q_FILE_UPLOAD.id) {
          currentSession = makeBaseSession({
            status: 'awaiting_confirmation',
            sufficiencyScore: 0.96,
            currentQuestion: null,
            result: null,
            problemProposal: {
              revision: 1,
              problemTitle: 'Ручной перенос структурированных заявок в Bitrix24',
              problemStatement:
                'Отсутствие автоматического переноса шаблонных заявок из Telegram и почты в Bitrix24.',
              affectedProcesses: ['Приём и квалификация заявок из мессенджеров/почты в CRM'],
              separatedSymptoms: ['Клиенты ждут первичного ответа менеджера более 3 часов'],
              verifiedFacts: ['80–150 заявок/день', 'Bitrix24 имеет открытый API'],
              primaryCauses: [
                {
                  title: 'Нет интеграции каналов с Bitrix24',
                  confidence: 'confirmed',
                  evidence: 'Заявки структурированы, но копируются менеджерами вручную.',
                },
              ],
              businessConsequences: ['Потеря горячих B2B-лидов'],
              expectedOutcome: 'Автоматическая регистрация заявок и ответ < 15 минут',
              correctionFeedbackHistory: [],
            },
            turns: [
              ...(currentSession?.turns ?? []),
              {
                id: '00000004-0000-4000-8000-000000000004',
                stepNumber: 4,
                question: Q_FILE_UPLOAD,
                answerDisplay: 'Загружен файл sla-report.csv',
                answeredFormat: 'file_upload',
                skipped: false,
                attachedDocumentIds: payload.documentIds ?? [],
                createdAt: NOW_ISO,
              },
            ],
          });
          return jsonResponse(currentSession, 200);
        }
      }

      if (url.endsWith(`/api/v1/diagnostic/sessions/${SESSION_ID}/confirm`) && method === 'POST') {
        const payload = JSON.parse(String(init?.body)) as ConfirmDiagnosticProblemRequest;
        capturedConfirmPayloads.push(payload);

        if (payload.decision === 'correct') {
          currentSession = makeBaseSession({
            status: 'awaiting_confirmation',
            sufficiencyScore: 0.98,
            currentQuestion: null,
            result: null,
            problemProposal: {
              revision: 2,
              problemTitle: 'Ручной перенос заявок и отсутствие автомаршрутизации в Bitrix24',
              problemStatement:
                'Отсутствие интеграции Telegram/почты с Bitrix24 и правил распределения лидов по менеджерам.',
              affectedProcesses: ['Приём и квалификация заявок из мессенджеров/почты в CRM'],
              separatedSymptoms: ['Клиенты ждут первичного ответа менеджера более 3 часов'],
              verifiedFacts: ['80–150 заявок/день', 'Bitrix24 имеет открытый API'],
              primaryCauses: [
                {
                  title: 'Нет интеграции каналов и автомаршрутизации в Bitrix24',
                  confidence: 'confirmed',
                  evidence: 'Подтверждено корректировкой заказчика и выгрузкой sla-report.csv.',
                },
              ],
              businessConsequences: ['Потеря горячих B2B-лидов'],
              expectedOutcome: 'Автоматическая регистрация и распределение заявок < 15 минут',
              correctionFeedbackHistory: [payload.correctionNote ?? ''],
            },
          });
          return jsonResponse(currentSession, 200);
        }

        currentSession = makeBaseSession({
          status: 'completed',
          sufficiencyScore: 1,
          currentQuestion: null,
          problemProposal: currentSession?.problemProposal ?? null,
          result: makeNonAiResult(),
        });
        return jsonResponse(currentSession, 200);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerBusinessWorkspace user={customerUser} token={TOKEN} onLogout={vi.fn()} />,
    );

    // 1. Trigger diagnostic directly from the BusinessRequest card
    const requestText = await screen.findByText(businessRequest.rawQuery);
    const requestItem = requestText.closest('li');
    expect(requestItem).not.toBeNull();
    fireEvent.click(
      within(requestItem as HTMLElement).getByRole('button', {
        name: 'Запустить AI-диагностику',
      }),
    );

    const diagSection = screen.getByRole('region', { name: 'AI-диагностика бизнес-задачи' });
    const diagScope = within(diagSection);

    // Pre-filled query and linked S3 document checkbox
    expect(diagScope.getByLabelText('Запрос для AI-диагностики')).toHaveValue(
      businessRequest.rawQuery,
    );
    const docCheckbox = diagScope.getByLabelText(/crm-intake-spec\.md/);
    expect(docCheckbox).toBeChecked();

    fireEvent.click(diagScope.getByRole('button', { name: 'Запустить AI-диагностику' }));

    // 2. Verify pre-population banner, L0/L1/L2 classification, and tri-split knowledge
    expect(
      await diagScope.findByText(
        /Учтены данные из профиля компании и документов \(3\) — известные факты повторно не запрашиваются/,
      ),
    ).toBeInTheDocument();

    const classificationRegion = diagScope.getByRole('region', {
      name: 'Текущая классификация задачи L0/L1/L2',
    });
    expect(within(classificationRegion).getByText('Продажи и маркетинг')).toBeInTheDocument();
    expect(within(classificationRegion).getByText('Обработка входящих лидов')).toBeInTheDocument();
    expect(
      within(classificationRegion).getByText(
        'Приём и квалификация заявок из мессенджеров/почты в CRM',
      ),
    ).toBeInTheDocument();

    expect(
      within(diagScope.getByRole('region', { name: 'Симптомы' })).getByText(
        'Клиенты ждут первичного ответа менеджера более 3 часов',
      ),
    ).toBeInTheDocument();
    expect(
      within(diagScope.getByRole('region', { name: 'Выявленные факты' })).getByText(
        /51-200 сотрудников/,
      ),
    ).toBeInTheDocument();
    expect(
      within(diagScope.getByRole('region', { name: 'Гипотезы причин' })).getByText(
        'Отсутствует автоматическая интеграция каналов с CRM',
      ),
    ).toBeInTheDocument();

    expect(capturedStartPayload).toEqual({
      businessRequestId: REQUEST_ID,
      requestType: 'knows_problem',
      rawQuery: businessRequest.rawQuery,
      websiteUrl: 'https://logistik.ru',
      documentIds: [EXISTING_DOC_ID],
    });

    // 3. Answer Format 1: single_choice
    fireEvent.click(diagScope.getByLabelText(/По шаблону \/ веб-форме с фиксированными полями/));
    fireEvent.change(diagScope.getByLabelText('Уточняющий комментарий (необязательно)'), {
      target: { value: 'Обязательные поля заполнены ботом' },
    });
    fireEvent.click(diagScope.getByRole('button', { name: 'Отправить ответ' }));

    // 4. Answer Format 2: number_or_range (range mode)
    expect(await diagScope.findByText(Q_NUMBER_RANGE.title)).toBeInTheDocument();
    fireEvent.click(diagScope.getByRole('button', { name: 'Диапазон (От — До)' }));
    fireEvent.change(diagScope.getByLabelText('От (заявок/день)'), { target: { value: '80' } });
    fireEvent.change(diagScope.getByLabelText('До (заявок/день)'), { target: { value: '150' } });
    fireEvent.click(diagScope.getByRole('button', { name: 'Отправить ответ' }));

    // 5. Answer Format 3: yes_no_unknown
    expect(await diagScope.findByText(Q_YES_NO.title)).toBeInTheDocument();
    fireEvent.click(diagScope.getByRole('button', { name: 'Да' }));
    fireEvent.click(diagScope.getByRole('button', { name: 'Отправить ответ' }));

    // 6. Answer Format 4: file_upload -> uploads to S3 then submits /answers
    expect(await diagScope.findByText(Q_FILE_UPLOAD.title)).toBeInTheDocument();
    const slaFile = new File(['channel,avg_response_min\ntelegram,195'], 'sla-report.csv', {
      type: 'text/csv',
    });
    fireEvent.change(
      diagScope.getByLabelText(
        'Загрузить файл в S3 (.txt, .md, .csv, .json, .pdf, .docx, до 10 МБ)',
      ),
      { target: { files: [slaFile] } },
    );
    fireEvent.change(
      diagScope.getByLabelText('Текстовый комментарий к материалам (необязательно)'),
      {
        target: { value: 'Выгрузка SLA за ноябрь' },
      },
    );
    fireEvent.click(diagScope.getByRole('button', { name: 'Отправить ответ' }));

    expect(
      await diagScope.findByText('Этап 6. Подтверждение результатов диагностики'),
    ).toBeInTheDocument();
    expect(diagScope.getByRole('region', { name: 'Профиль бизнеса' })).toHaveTextContent(
      businessProfile.companyName,
    );
    expect(diagScope.getByRole('region', { name: 'Результат диагностики' })).toHaveTextContent(
      'Ручной перенос структурированных заявок',
    );
    expect(
      diagScope.queryByRole('region', {
        name: 'Оценка необходимости ИИ и рекомендуемый класс решения',
      }),
    ).not.toBeInTheDocument();
    expect(
      diagScope.queryByRole('region', { name: 'Структурированная карточка бизнес-задачи' }),
    ).not.toBeInTheDocument();

    // Verify all 4 captured answer payloads + S3 upload
    expect(capturedUpload.formData?.get('businessRequestId')).toBe(REQUEST_ID);
    expect(capturedAnswers).toEqual([
      {
        questionId: Q_SINGLE_CHOICE.id,
        answerFormat: 'single_choice',
        selectedOptionIds: ['structured_forms'],
        textValue: 'Обязательные поля заполнены ботом',
      },
      {
        questionId: Q_NUMBER_RANGE.id,
        answerFormat: 'number_or_range',
        rangeMin: 80,
        rangeMax: 150,
      },
      {
        questionId: Q_YES_NO.id,
        answerFormat: 'yes_no_unknown',
        yesNoValue: 'yes',
      },
      {
        questionId: Q_FILE_UPLOAD.id,
        answerFormat: 'file_upload',
        documentIds: [UPLOADED_DOC_ID],
        textValue: 'Выгрузка SLA за ноябрь',
      },
    ]);

    // 8. Submit problem correction first (decision: 'correct')
    fireEvent.click(
      diagScope.getByRole('button', {
        name: 'Указать, что система определила неправильно (скорректировать с ИИ)',
      }),
    );
    fireEvent.change(diagScope.getByLabelText('Уточнение или корректировка проблемы'), {
      target: { value: 'Нужно также учесть отсутствие автомаршрутизации заявок по менеджерам' },
    });
    fireEvent.click(diagScope.getByRole('button', { name: 'Отправить корректировку' }));

    expect(await diagScope.findByText('Редакция #2')).toBeInTheDocument();
    expect(
      diagScope.getByText('Нужно также учесть отсутствие автомаршрутизации заявок по менеджерам'),
    ).toBeInTheDocument();

    // 9. Confirm problem (decision: 'confirm') -> reveals 10-block task card & honest non-AI verdict
    fireEvent.click(
      diagScope.getByRole('button', {
        name: 'Подтвердить результат',
      }),
    );

    const verdictSection = await diagScope.findByRole('region', {
      name: 'Оценка необходимости ИИ и рекомендуемый класс решения',
    });
    expect(
      within(verdictSection).getByText('ИИ не требуется (решается проще и надёжнее)'),
    ).toBeInTheDocument();
    expect(
      within(verdictSection).getByText(/Интеграция систем по API \/ вебхукам/),
    ).toBeInTheDocument();
    expect(
      within(verdictSection).getByText(
        /Подключить штатные открытые линии Bitrix24 для Telegram\/Email/,
      ),
    ).toBeInTheDocument();

    const taskCardSection = diagScope.getByRole('region', {
      name: 'Структурированная карточка бизнес-задачи',
    });
    const taskCardScope = within(taskCardSection);
    expect(taskCardScope.getByText('1. Первоначальный запрос пользователя')).toBeInTheDocument();
    expect(taskCardScope.getByText('2. Подтверждённая проблема')).toBeInTheDocument();
    expect(taskCardScope.getByText('3. Затронутые бизнес-процессы')).toBeInTheDocument();
    expect(taskCardScope.getByText('4. Симптомы')).toBeInTheDocument();
    expect(taskCardScope.getByText('5. Выявленные факты')).toBeInTheDocument();
    expect(
      taskCardScope.getByText('6. Возможные причины и степень их подтверждения'),
    ).toBeInTheDocument();
    expect(taskCardScope.getByText('7. Последствия для бизнеса')).toBeInTheDocument();
    expect(taskCardScope.getByText('8. Желаемый результат')).toBeInTheDocument();
    expect(taskCardScope.getByText('9. Известные ограничения')).toBeInTheDocument();
    expect(taskCardScope.getByText('10. Недостающая информация')).toBeInTheDocument();

    expect(capturedConfirmPayloads).toEqual([
      {
        decision: 'correct',
        correctionNote: 'Нужно также учесть отсутствие автомаршрутизации заявок по менеджерам',
      },
      {
        decision: 'confirm',
        desiredTimeline: 'not_defined',
        definedBudgetRub: null,
      },
    ]);
  });

  it('supports free_text, multi_choice, and skipping optional questions inside DiagnosticWorkspacePanel', async () => {
    const qFreeText: DiagnosticQuestion = {
      id: 'q-free',
      slotKey: 'pain_detail',
      scenarioId: 'growth_and_bottleneck_audit',
      moduleId: null,
      title: 'Опишите этап, где теряется больше всего времени',
      rationale: 'Уточнить конкретный участок процесса.',
      answerFormat: 'free_text',
      options: [],
      numberConfig: null,
      allowSkip: false,
    };

    const qMulti: DiagnosticQuestion = {
      id: 'q-multi',
      slotKey: 'channels',
      scenarioId: 'growth_and_bottleneck_audit',
      moduleId: null,
      title: 'Какие каналы коммуникации задействованы?',
      rationale: 'Учесть все точки входа.',
      answerFormat: 'multi_choice',
      options: [
        { id: 'telegram', label: 'Telegram' },
        { id: 'email', label: 'Электронная почта' },
        { id: 'phone', label: 'Телефония' },
      ],
      numberConfig: null,
      allowSkip: true,
    };

    const capturedAnswers: SubmitDiagnosticAnswerRequest[] = [];
    let activeSession = makeBaseSession({ currentQuestion: qFreeText });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/diagnostic/sessions') && method === 'GET') {
        return jsonResponse(
          {
            sessions: [
              {
                id: SESSION_ID,
                businessRequestId: REQUEST_ID,
                requestType: 'seeks_growth',
                rawQuery: 'Поиск узких мест на складе',
                status: 'questioning',
                sufficiencyScore: 0.4,
                turnsCount: 0,
                businessFunctionL0: 'operations_and_logistics',
                processFamilyL1: 'Складские операции',
                confirmedProblem: null,
                recommendedApproach: null,
                isAiNeeded: null,
                createdAt: NOW_ISO,
                updatedAt: NOW_ISO,
              },
            ],
          },
          200,
        );
      }

      if (url.endsWith(`/api/v1/diagnostic/sessions/${SESSION_ID}`) && method === 'GET') {
        return jsonResponse(activeSession, 200);
      }

      if (url.endsWith(`/api/v1/diagnostic/sessions/${SESSION_ID}/answers`) && method === 'POST') {
        const payload = JSON.parse(String(init?.body)) as SubmitDiagnosticAnswerRequest;
        capturedAnswers.push(payload);
        activeSession = makeBaseSession({
          currentQuestion: payload.questionId === qFreeText.id ? qMulti : Q_NUMBER_RANGE,
        });
        return jsonResponse(activeSession, 200);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <DiagnosticWorkspacePanel
        token={TOKEN}
        profile={businessProfile}
        requests={[businessRequest]}
        documents={[existingDoc]}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть сессию' }));

    // free_text answer
    expect(await screen.findByText(qFreeText.title)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ваш ответ'), {
      target: { value: 'Ручная сверка заказов перед отгрузкой занимает 2 часа в день' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить ответ' }));

    // multi_choice answer
    expect(await screen.findByText(qMulti.title)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Telegram'));
    fireEvent.click(screen.getByLabelText('Электронная почта'));
    fireEvent.click(screen.getByRole('button', { name: 'Отправить ответ' }));

    // skip optional number_or_range question
    expect(await screen.findByText(Q_NUMBER_RANGE.title)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить вопрос' }));

    await waitFor(() => {
      expect(capturedAnswers).toHaveLength(3);
    });

    expect(capturedAnswers).toEqual([
      {
        questionId: 'q-free',
        answerFormat: 'free_text',
        textValue: 'Ручная сверка заказов перед отгрузкой занимает 2 часа в день',
      },
      {
        questionId: 'q-multi',
        answerFormat: 'multi_choice',
        selectedOptionIds: ['telegram', 'email'],
      },
      {
        questionId: Q_NUMBER_RANGE.id,
        answerFormat: 'number_or_range',
        skipped: true,
      },
    ]);
  });

  it('renders honest AI-needed combined_solution verdict with all 10 task card sections', () => {
    render(<DiagnosticResultCard result={makeAiCombinedResult()} />);

    expect(screen.getByText('ИИ нужен')).toBeInTheDocument();
    expect(
      screen.getByText(/Комбинированное решение \(интеграция \/ правила \+ точечный ИИ\)/),
    ).toBeInTheDocument();
    expect(screen.getByText('Средняя сложность')).toBeInTheDocument();
    expect(
      screen.getByText(/Обработка персональных данных в контуре РФ \(152-ФЗ\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Доля рукописных правок на отгрузочных документах/),
    ).toBeInTheDocument();
  });
});

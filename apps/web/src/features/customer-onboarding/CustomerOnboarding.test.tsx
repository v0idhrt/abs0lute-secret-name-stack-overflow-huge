import {
  type AuthSessionResponse,
  type BusinessDocument,
  type BusinessRequest,
  type BusinessWorkspaceResponse,
  type CompleteCustomerOnboardingRequest,
  type CreateBusinessRequestInput,
  CUSTOMER_TRACK_OPTIONS,
  type CustomerUser,
  type DemoAccountsResponse,
  type DiagnosticSession,
  MAX_BUSINESS_DOCUMENT_BYTES,
  type StartDiagnosticSessionRequest,
  type VerifyBusinessProfileFieldsRequest,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { clearStoredAuthToken, getStoredAuthToken } from '@/features/auth';
import {
  clearPendingContractorInvite,
  savePendingContractorInvite,
} from '@/features/project-matching';
import { CustomerBusinessWorkspace } from './CustomerBusinessWorkspace';
import { CustomerGuestFlow } from './CustomerGuestFlow';
import {
  clearOnboardingDraft,
  getOnboardingDraft,
  getPendingOnboardingFile,
  saveOnboardingDraft,
} from './onboarding-draft-storage';

const NOW_ISO = '2026-12-11T10:00:00.000Z';

const customerUser: CustomerUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'olga@vector.ru',
  fullName: 'Ольга Соколова',
  isDemo: false,
  createdAt: NOW_ISO,
  role: 'customer',
  customerProfile: {
    companyName: 'ООО «Вектор»',
    companyWebsite: 'https://vector.ru',
    businessDescription: null,
    position: null,
    industry: null,
    businessGoal: null,
  },
};

const customerSession: AuthSessionResponse = {
  token: 'customer-onboarding-jwt-token',
  expiresAt: '2026-12-20T00:00:00.000Z',
  user: customerUser,
};

const demoAccountsPayload: DemoAccountsResponse = {
  accounts: [
    {
      role: 'customer',
      email: 'customer.demo@example.com',
      demoPassword: 'DemoCustomer123!',
      fullName: 'Анна Смирнова',
      headline: 'Демо-заказчик',
      organizationOrTrack: 'ООО «Вектор»',
    },
  ],
};

function makeEmptyWorkspace(): BusinessWorkspaceResponse {
  return {
    profile: null,
    member: null,
    systems: [],
    documents: [],
    requests: [],
    recentInteractions: [],
  };
}

function makeEnrichedWorkspace(
  overrides?: Partial<BusinessWorkspaceResponse>,
): BusinessWorkspaceResponse {
  return {
    profile: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ownerUserId: customerUser.id,
      customerTrack: 'knows_solution',
      companyName: 'ООО «Вектор»',
      inn: '7707083893',
      legalEntityType: 'legal_entity',
      website: 'https://vector.ru',
      industry: {
        value: 'Логистика и складской учёт',
        source: 'website',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      businessDescription: {
        value: 'Оператор складской логистики для B2B-клиентов',
        source: 'web_search',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      businessModel: {
        value: 'B2B',
        source: 'website',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      activities: {
        value: ['Складское хранение', 'Фулфилмент'],
        source: 'website',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      productsAndServices: {
        value: ['Ответственное хранение', 'Доставка по РФ'],
        source: 'web_search',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      clientCategories: {
        value: ['Интернет-магазины', 'Дистрибьюторы'],
        source: 'website',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      geography: {
        value: 'Москва',
        source: 'inn',
        status: 'unconfirmed',
        updatedAt: NOW_ISO,
      },
      employeeRange: null,
      locationsCount: null,
      lastDeepSearch: {
        ranAt: NOW_ISO,
        sourcesChecked: ['inn', 'website', 'web_search'],
        websitePagesRead: 2,
        searchSnippetsRead: 3,
        llmProvider: 'mock',
        notes: ['Гипотезы сформированы на основе ИНН и открытых страниц сайта'],
      },
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
    member: {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId: customerUser.id,
      memberRole: 'owner',
      position: null,
      createdAt: NOW_ISO,
    },
    systems: [],
    documents: [],
    requests: [],
    recentInteractions: [],
    ...overrides,
  };
}

function makeDiagnosticSession(overrides: Partial<DiagnosticSession>): DiagnosticSession {
  return {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    businessRequestId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    createdByUserId: customerUser.id,
    kbVersion: 'v1',
    requestType: 'knows_solution',
    rawQuery: 'Ускорить обработку заявок B2B',
    websiteUrl: 'https://vector.ru',
    attachedDocumentIds: [],
    status: 'questioning',
    sufficiencyScore: 0.2,
    prepopulatedSlotKeys: [],
    classification: {
      industry: 'Логистика и складской учёт',
      businessFunctionL0: 'sales_and_marketing',
      processFamilyL1: 'Обработка входящих заявок',
      specificProcessL2: 'Приём и квалификация заявок',
      workType: 'data_entry_and_sync',
      businessObject: 'Входящая заявка',
      symptomSummary: ['Клиенты ждут ответа'],
      assumedGoal: 'Ускорить обработку заявок',
      confidence: 0.5,
    },
    activeScenarios: [],
    symptoms: [],
    facts: [],
    hypotheses: [],
    turns: [],
    currentQuestion: null,
    problemProposal: null,
    result: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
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

describe('CustomerOnboarding', () => {
  afterEach(() => {
    cleanup();
    clearOnboardingDraft();
    clearPendingContractorInvite();
    clearStoredAuthToken();
    vi.restoreAllMocks();
  });

  it('renders 3 entry segments and enforces the Stage 1 gate (segment + query or ТЗ file) with zero network calls before Stage 2', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(<CustomerGuestFlow />);

    expect(
      screen.getByRole('heading', { name: 'Этап 1. Первоначальный запрос' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/2\. Телефон и код/)).toBeInTheDocument();
    expect(screen.getByText(/8–9\. Подрядчики/)).toBeInTheDocument();

    // All 3 segments are rendered and none is selected by default.
    for (const option of CUSTOMER_TRACK_OPTIONS) {
      expect(screen.getByText(option.title)).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: /но не знаю решения/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Gate: segment alone is not enough.
    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /какое решение хочу/ }));
    expect(screen.getByRole('button', { name: /какое решение хочу/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeDisabled();

    const solutionOption = CUSTOMER_TRACK_OPTIONS.find((item) => item.id === 'knows_solution');
    expect(solutionOption).toBeDefined();

    // Text query satisfies the gate.
    fireEvent.change(screen.getByLabelText(solutionOption?.queryLabel ?? ''), {
      target: { value: 'Внедрить ИИ-ассистента для обработки входящих заявок' },
    });
    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeEnabled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Whitespace-only text does not satisfy the gate.
    fireEvent.change(screen.getByLabelText(solutionOption?.queryLabel ?? ''), {
      target: { value: '   ' },
    });
    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeDisabled();

    // Attached ТЗ satisfies the gate and stays entirely offline.
    const tzFile = new File(['Требования к автоматизации обработки заявок'], 'tz-logistics.txt', {
      type: 'text/plain',
    });
    fireEvent.change(
      screen.getByLabelText('Прикрепить существующее ТЗ или документ (необязательно)'),
      { target: { files: [tzFile] } },
    );

    expect(screen.getByText(/tz-logistics\.txt/)).toBeInTheDocument();
    expect(getPendingOnboardingFile()).toBe(tzFile);
    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeEnabled();
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(
      screen.getByRole('heading', { name: 'Этап 2. Регистрация / авторизация' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Номер телефона')).toBeInTheDocument();
    expect(screen.getByLabelText('ФИО')).toBeInTheDocument();
    expect(screen.getByText(/tz-logistics\.txt/)).toBeInTheDocument();

    const businessProfileCalls = fetchSpy.mock.calls.filter(([input]) =>
      getRequestUrl(input).includes('/api/v1/business-profile'),
    );
    expect(businessProfileCalls).toHaveLength(0);
  });

  it('verifies a phone code for an existing account, keeps the Stage 1 draft, and runs Stage 3 → Stage 4 → Stage 5 automatically', async () => {
    let capturedSendPayload: { phone: string; fullName: string } | null = null;
    let capturedVerifyPayload: {
      phone: string;
      fullName: string;
      code: string;
      companyName?: string;
      companyWebsite?: string;
    } | null = null;
    let capturedOnboardingPayload: CompleteCustomerOnboardingRequest | null = null;
    let capturedStartPayload: StartDiagnosticSessionRequest | null = null;
    const capturedUpload: { formData: FormData | null } = { formData: null };

    const createdFirstRequest: BusinessRequest = {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      createdByUserId: customerUser.id,
      rawQuery: 'Ускорить обработку заявок B2B',
      requestType: 'knows_solution',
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

    const uploadedDoc: BusinessDocument = {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      businessRequestId: createdFirstRequest.id,
      uploadedByUserId: customerUser.id,
      kind: 'technical_spec',
      originalName: 'tz-logistics.txt',
      mimeType: 'text/plain',
      sizeBytes: 42,
      storageBucket: 'platform-docs',
      storageKey: 'business-documents/tz-logistics.txt',
      extractedTextPreview: 'Требования к автоматизации обработки заявок',
      extractedCharCount: 43,
      extractionStatus: 'extracted',
      createdAt: NOW_ISO,
    };

    const diagnosticSession = makeDiagnosticSession({
      businessRequestId: createdFirstRequest.id,
      attachedDocumentIds: [uploadedDoc.id],
      rawQuery: 'Ускорить обработку заявок B2B',
    });

    let currentWorkspace = makeEmptyWorkspace();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/auth/demo-accounts')) {
        return jsonResponse(demoAccountsPayload, 200);
      }

      if (url.endsWith('/api/v1/auth/customer/phone/send-code') && method === 'POST') {
        capturedSendPayload = JSON.parse(String(init?.body)) as {
          phone: string;
          fullName: string;
        };
        return jsonResponse(
          {
            normalizedPhone: '+79991234567',
            isExistingAccount: true,
            expiresInSeconds: 300,
            devCode: '123456',
          },
          200,
        );
      }

      if (url.endsWith('/api/v1/auth/customer/phone/verify-code') && method === 'POST') {
        capturedVerifyPayload = JSON.parse(String(init?.body)) as {
          phone: string;
          fullName: string;
          code: string;
          companyName?: string;
          companyWebsite?: string;
        };
        return jsonResponse({ ...customerSession, reusedExistingAccount: true }, 200);
      }

      if (url.endsWith('/api/v1/auth/me') && method === 'GET') {
        return jsonResponse(customerUser, 200);
      }

      if (url.endsWith('/api/v1/business-profile/me') && method === 'GET') {
        return jsonResponse(currentWorkspace, 200);
      }

      if (url.endsWith('/api/v1/business-profile/onboarding/complete') && method === 'POST') {
        capturedOnboardingPayload = JSON.parse(
          String(init?.body),
        ) as CompleteCustomerOnboardingRequest;
        currentWorkspace = makeEnrichedWorkspace({
          requests: [createdFirstRequest],
        });
        return jsonResponse(currentWorkspace, 200);
      }

      if (url.endsWith('/api/v1/business-profile/documents') && method === 'POST') {
        capturedUpload.formData = init?.body instanceof FormData ? init.body : null;
        currentWorkspace = {
          ...currentWorkspace,
          documents: [uploadedDoc],
        };
        return jsonResponse(uploadedDoc, 201);
      }

      if (url.endsWith('/api/v1/diagnostic/sessions') && method === 'GET') {
        return jsonResponse({ sessions: [] }, 200);
      }

      if (url.endsWith('/api/v1/diagnostic/sessions') && method === 'POST') {
        capturedStartPayload = JSON.parse(String(init?.body)) as StartDiagnosticSessionRequest;
        return jsonResponse(diagnosticSession, 201);
      }

      if (url.includes(`/api/v1/diagnostic/sessions/${diagnosticSession.id}`) && method === 'GET') {
        return jsonResponse(diagnosticSession, 200);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const guestView = renderWithQueryClient(<CustomerGuestFlow />);

    fireEvent.click(screen.getByRole('button', { name: /какое решение хочу/ }));
    const solutionOption = CUSTOMER_TRACK_OPTIONS.find((item) => item.id === 'knows_solution');
    fireEvent.change(screen.getByLabelText(solutionOption?.queryLabel ?? ''), {
      target: { value: 'Ускорить обработку заявок B2B' },
    });

    const tzFile = new File(['Требования к автоматизации обработки заявок'], 'tz-logistics.txt', {
      type: 'text/plain',
    });
    fireEvent.change(
      screen.getByLabelText('Прикрепить существующее ТЗ или документ (необязательно)'),
      { target: { files: [tzFile] } },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: '+7 999 123-45-67' },
    });
    fireEvent.change(screen.getByLabelText('ФИО'), {
      target: { value: 'Ольга Соколова' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Получить код на телефон' }));

    expect(
      await screen.findByText('Тестовый код подтверждения (прототип): 123456'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Найден существующий аккаунт — ваш текущий запрос будет сохранён в нём.'),
    ).toBeInTheDocument();
    expect(capturedSendPayload).toEqual({
      phone: '+79991234567',
      fullName: 'Ольга Соколова',
    });

    fireEvent.change(screen.getByLabelText('Код подтверждения'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить и продолжить' }));

    await waitFor(() => {
      expect(getStoredAuthToken()).toBe('customer-onboarding-jwt-token');
    });

    expect(capturedVerifyPayload).toEqual({
      phone: '+79991234567',
      fullName: 'Ольга Соколова',
      code: '123456',
    });

    // Draft and pending file survive the existing-account login for Stage 3.
    expect(getOnboardingDraft()).toEqual({
      customerTrack: 'knows_solution',
      companyName: '',
      inn: '',
      website: '',
      initialQuery: 'Ускорить обработку заявок B2B',
      requestType: 'knows_solution',
    });
    expect(getPendingOnboardingFile()).toBe(tzFile);

    guestView.unmount();

    renderWithQueryClient(
      <CustomerBusinessWorkspace
        user={customerUser}
        token="customer-onboarding-jwt-token"
        onLogout={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: 'Этап 3. Контекст бизнеса' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ускорить обработку заявок B2B')).toBeInTheDocument();
    expect(screen.getByText('tz-logistics.txt')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Ссылка на сайт компании (опционально)'), {
      target: { value: 'https://vector.ru' },
    });
    fireEvent.change(screen.getByLabelText('Описание бизнеса и дополнительная информация'), {
      target: { value: 'Оператор складской логистики B2B' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Перейти к анализу' }));

    expect(await screen.findByLabelText('Этап 4. Первоначальный анализ')).toBeInTheDocument();
    expect(screen.getByText('Заявка получена.')).toBeInTheDocument();
    expect(screen.getByText('Анализируем информацию о компании.')).toBeInTheDocument();
    expect(screen.getByText('Изучаем первоначальный запрос.')).toBeInTheDocument();
    expect(screen.getByText('Определяем бизнес-процессы и симптомы.')).toBeInTheDocument();
    expect(screen.getByText('Формируем уточняющие вопросы.')).toBeInTheDocument();

    // Stage 4 automatically transitions to Stage 5 diagnostics.
    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { name: 'AI-диагностика бизнес-задачи' }),
        ).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    expect(getOnboardingDraft()).toBeNull();
    expect(getPendingOnboardingFile()).toBeNull();

    expect(capturedOnboardingPayload).toEqual({
      customerTrack: 'knows_solution',
      companyName: 'ООО «Вектор»',
      website: 'https://vector.ru',
      businessDescription: 'Оператор складской логистики B2B',
      initialQuery: 'Ускорить обработку заявок B2B',
      requestType: 'knows_solution',
    });

    expect(capturedUpload.formData).not.toBeNull();
    expect(capturedUpload.formData?.get('kind')).toBe('technical_spec');
    expect(capturedUpload.formData?.get('businessRequestId')).toBe(createdFirstRequest.id);
    const uploadedEntry = capturedUpload.formData?.get('file');
    expect(uploadedEntry).toBeInstanceOf(File);
    expect((uploadedEntry as File).name).toBe('tz-logistics.txt');

    expect(capturedStartPayload).toEqual({
      businessRequestId: createdFirstRequest.id,
      requestType: 'knows_solution',
      rawQuery: 'Ускорить обработку заявок B2B',
      websiteUrl: 'https://vector.ru',
      businessDescription: 'Оператор складской логистики B2B',
      documentIds: [uploadedDoc.id],
    });

    const diagnosticCalls = fetchSpy.mock.calls.filter(([input]) =>
      getRequestUrl(input).includes('/api/v1/diagnostic/sessions'),
    );
    expect(diagnosticCalls.length).toBeGreaterThan(0);
  });

  it('pre-populates Stage 3 website and description from the saved company profile', async () => {
    saveOnboardingDraft({
      customerTrack: 'knows_solution',
      companyName: '',
      inn: '',
      website: '',
      initialQuery: 'Снизить нагрузку на первую линию поддержки',
      requestType: 'knows_solution',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/api/v1/business-profile/me') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makeEnrichedWorkspace(), 200);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerBusinessWorkspace
        user={customerUser}
        token="customer-onboarding-jwt-token"
        onLogout={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: 'Этап 3. Контекст бизнеса' }),
    ).toBeInTheDocument();

    const websiteInput = screen.getByLabelText('Ссылка на сайт компании (опционально)');
    const descriptionInput = screen.getByLabelText('Описание бизнеса и дополнительная информация');

    await waitFor(() => {
      expect(websiteInput).toHaveValue('https://vector.ru');
      expect(descriptionInput).toHaveValue('Оператор складской логистики для B2B-клиентов');
    });

    expect(screen.getByText(/Найден ранее сохранённый профиль компании/)).toBeInTheDocument();
  });

  it('normalizes legacy test_1/test_2/test_3 drafts in sessionStorage to the 3 entry scenarios', () => {
    window.sessionStorage.setItem(
      'platform.customer_onboarding.draft',
      JSON.stringify({
        customerTrack: 'test_3',
        companyName: 'ООО «Наследие»',
        inn: '',
        website: '',
        initialQuery: 'Поиск точек роста',
      }),
    );

    expect(getOnboardingDraft()).toEqual({
      customerTrack: 'seeks_growth',
      companyName: 'ООО «Наследие»',
      inn: '',
      website: '',
      initialQuery: 'Поиск точек роста',
      requestType: 'seeks_growth',
    });
  });

  it('displays unconfirmed Deep-Search fields with source badges, confirms a field, and creates a BusinessRequest', async () => {
    let workspaceState = makeEnrichedWorkspace();
    let capturedVerifyPayload: VerifyBusinessProfileFieldsRequest | null = null;
    let capturedRequestPayload: CreateBusinessRequestInput | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/business-profile/me') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(workspaceState, 200);
      }

      if (url.endsWith('/api/v1/business-profile/me/verify') && init?.method === 'PATCH') {
        capturedVerifyPayload = JSON.parse(String(init.body)) as VerifyBusinessProfileFieldsRequest;
        if (workspaceState.profile) {
          workspaceState = {
            ...workspaceState,
            profile: {
              ...workspaceState.profile,
              industry: {
                ...workspaceState.profile.industry,
                status: 'confirmed',
              },
            },
          };
        }
        return jsonResponse(workspaceState, 200);
      }

      if (url.endsWith('/api/v1/business-profile/requests') && init?.method === 'POST') {
        capturedRequestPayload = JSON.parse(String(init.body)) as CreateBusinessRequestInput;
        const createdRequest: BusinessRequest = {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          createdByUserId: customerUser.id,
          rawQuery: capturedRequestPayload.rawQuery,
          requestType: capturedRequestPayload.requestType,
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
        workspaceState = {
          ...workspaceState,
          requests: [createdRequest, ...workspaceState.requests],
        };
        return jsonResponse(createdRequest, 201);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerBusinessWorkspace
        user={customerUser}
        token="customer-onboarding-jwt-token"
        onLogout={vi.fn()}
      />,
    );

    expect(await screen.findByText('Логистика и складской учёт')).toBeInTheDocument();

    const industryItem = screen.getByText('Основная отрасль').closest('li');
    expect(industryItem).not.toBeNull();
    const industryScope = within(industryItem as HTMLElement);
    expect(industryScope.getByText('Источник: сайт')).toBeInTheDocument();
    expect(industryScope.getByText('Не подтверждено')).toBeInTheDocument();

    const geographyItem = screen.getByText('География').closest('li');
    expect(geographyItem).not.toBeNull();
    expect(within(geographyItem as HTMLElement).getByText('Источник: ИНН')).toBeInTheDocument();

    fireEvent.click(industryScope.getByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(industryScope.getByText('Подтверждено')).toBeInTheDocument();
    });
    expect(capturedVerifyPayload).toEqual({
      scalarUpdates: [{ field: 'industry', action: 'confirm' }],
    });

    fireEvent.change(screen.getByLabelText('Тип обращения'), {
      target: { value: 'seeks_growth' },
    });
    fireEvent.change(screen.getByLabelText('Описание обращения'), {
      target: { value: 'Найти точки роста маржинальности складских операций' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Добавить обращение' }));

    expect(
      await screen.findByText('Найти точки роста маржинальности складских операций'),
    ).toBeInTheDocument();
    expect(capturedRequestPayload).toEqual({
      requestType: 'seeks_growth',
      rawQuery: 'Найти точки роста маржинальности складских операций',
    });
  });

  it('manages S3 documents in workspace: rejects unsupported/oversized files, uploads, shows extracted preview, downloads, and deletes', async () => {
    const existingRequest: BusinessRequest = {
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      createdByUserId: customerUser.id,
      rawQuery: 'Автоматизировать приёмку на складе',
      requestType: 'knows_solution',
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

    let workspaceState = makeEnrichedWorkspace({
      requests: [existingRequest],
    });
    const capturedUpload: { formData: FormData | null } = { formData: null };
    let capturedDownloadAuthHeader: string | null = null;
    let capturedDeleteAuthHeader: string | null = null;
    let deletedDocId: string | null = null;

    const uploadedDoc: BusinessDocument = {
      id: '99999999-9999-4999-8999-999999999999',
      businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      businessRequestId: existingRequest.id,
      uploadedByUserId: customerUser.id,
      kind: 'process_doc',
      originalName: 'warehouse-reglament.md',
      mimeType: 'text/markdown',
      sizeBytes: 2048,
      storageBucket: 'platform-docs',
      storageKey: 'business-documents/warehouse-reglament.md',
      extractedTextPreview: '# Регламент приёмки\n1. Сканирование штрихкодов\n2. Сверка с 1С',
      extractedCharCount: 62,
      extractionStatus: 'extracted',
      createdAt: NOW_ISO,
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);

      if (url.endsWith('/api/v1/business-profile/me') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(workspaceState, 200);
      }

      if (url.endsWith('/api/v1/business-profile/documents') && init?.method === 'POST') {
        capturedUpload.formData = init.body instanceof FormData ? init.body : null;
        workspaceState = {
          ...workspaceState,
          documents: [uploadedDoc, ...workspaceState.documents],
        };
        return jsonResponse(uploadedDoc, 201);
      }

      if (
        url.endsWith(`/api/v1/business-profile/documents/${uploadedDoc.id}/download`) &&
        (!init?.method || init.method === 'GET')
      ) {
        capturedDownloadAuthHeader = new Headers(init?.headers).get('authorization');
        return new Response('# Регламент приёмки', {
          status: 200,
          headers: {
            'Content-Type': 'text/markdown',
            'Content-Disposition': 'attachment; filename="warehouse-reglament.md"',
          },
        });
      }

      if (
        url.endsWith(`/api/v1/business-profile/documents/${uploadedDoc.id}`) &&
        init?.method === 'DELETE'
      ) {
        capturedDeleteAuthHeader = new Headers(init.headers).get('authorization');
        deletedDocId = uploadedDoc.id;
        workspaceState = {
          ...workspaceState,
          documents: workspaceState.documents.filter((doc) => doc.id !== uploadedDoc.id),
        };
        return jsonResponse({ deletedId: uploadedDoc.id }, 200);
      }

      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerBusinessWorkspace
        user={customerUser}
        token="customer-onboarding-jwt-token"
        onLogout={vi.fn()}
      />,
    );

    expect(await screen.findByText('Документы и ТЗ (S3-хранилище)')).toBeInTheDocument();

    // Default requestType selector matches profile.customerTrack ('knows_solution')
    expect(screen.getByLabelText('Тип обращения')).toHaveValue('knows_solution');

    const docsSection = screen.getByRole('region', { name: 'Документы и ТЗ (S3-хранилище)' });
    const docsScope = within(docsSection);
    const fileInput = docsScope.getByLabelText('Файл документа или ТЗ');

    // Client-side rejection: unsupported extension
    const unsupportedFile = new File(['MZ...'], 'installer.exe', {
      type: 'application/octet-stream',
    });
    fireEvent.change(fileInput, { target: { files: [unsupportedFile] } });
    expect(docsScope.getByRole('alert')).toHaveTextContent('Неподдерживаемый формат файла');

    // Client-side rejection: oversized file (> 10 MB)
    const oversizedFile = new File(['x'], 'huge-spec.txt', { type: 'text/plain' });
    Object.defineProperty(oversizedFile, 'size', { value: MAX_BUSINESS_DOCUMENT_BYTES + 1 });
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });
    expect(docsScope.getByRole('alert')).toHaveTextContent('Размер файла превышает лимит 10 МБ');

    const uploadCallsBeforeValid = fetchSpy.mock.calls.filter(
      ([input, init]) =>
        getRequestUrl(input).endsWith('/api/v1/business-profile/documents') &&
        init?.method === 'POST',
    );
    expect(uploadCallsBeforeValid).toHaveLength(0);

    // Valid upload with kind + linked request
    const validFile = new File(['# Регламент приёмки'], 'warehouse-reglament.md', {
      type: 'text/markdown',
    });
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    fireEvent.change(docsScope.getByLabelText('Тип документа'), {
      target: { value: 'process_doc' },
    });
    fireEvent.change(docsScope.getByLabelText('Привязка к обращению (необязательно)'), {
      target: { value: existingRequest.id },
    });
    fireEvent.click(docsScope.getByRole('button', { name: 'Загрузить в S3' }));

    const docTitleEl = await docsScope.findByText('warehouse-reglament.md');
    const docListItem = docTitleEl.closest('li');
    expect(docListItem).not.toBeNull();
    const docItemScope = within(docListItem as HTMLElement);

    expect(docItemScope.getByText('Описание процесса / регламент')).toBeInTheDocument();
    expect(docItemScope.getByText('Текст извлечён (62 симв.)')).toBeInTheDocument();
    expect(docItemScope.getByText('2.0 КБ')).toBeInTheDocument();
    expect(
      docItemScope.getByText('Обращение: Автоматизировать приёмку на складе'),
    ).toBeInTheDocument();

    expect(capturedUpload.formData?.get('kind')).toBe('process_doc');
    expect(capturedUpload.formData?.get('businessRequestId')).toBe(existingRequest.id);

    // Collapsible extracted text preview
    fireEvent.click(docItemScope.getByText('Предпросмотр извлечённого текста'));
    expect(docItemScope.getByText(/Сканирование штрихкодов/)).toBeInTheDocument();

    // Authenticated download
    fireEvent.click(docItemScope.getByRole('button', { name: 'Скачать' }));
    await waitFor(() => {
      expect(capturedDownloadAuthHeader).toBe('Bearer customer-onboarding-jwt-token');
    });

    // Authenticated delete
    fireEvent.click(docItemScope.getByRole('button', { name: 'Удалить' }));
    await waitFor(() => {
      expect(deletedDocId).toBe(uploadedDoc.id);
      expect(docsScope.queryByText('warehouse-reglament.md')).not.toBeInTheDocument();
    });
    expect(capturedDeleteAuthHeader).toBe('Bearer customer-onboarding-jwt-token');
  });

  it('supports guest catalogue button, pending contractor notice, top-level customer catalogue tab, and Section 18.2 invite banner', async () => {
    const onSwitchToCatalogue = vi.fn();
    savePendingContractorInvite({
      contractorId: 'contractor-deferred',
      contractorName: 'Студия Выбранная',
    });

    const guestView = renderWithQueryClient(
      <CustomerGuestFlow onSwitchToCatalogue={onSwitchToCatalogue} />,
    );
    expect(
      screen.getByText(
        /Выбран исполнитель «Студия Выбранная» — войдите или создайте проект, чтобы отправить приглашение/,
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Каталог подрядчиков' }));
    expect(onSwitchToCatalogue).toHaveBeenCalledTimes(1);
    guestView.unmount();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/api/v1/business-profile/me')) {
        return jsonResponse(makeEnrichedWorkspace(), 200);
      }
      if (url.endsWith('/api/v1/diagnostic/sessions')) {
        return jsonResponse(
          {
            sessions: [
              {
                id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
                businessRequestId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
                requestType: 'knows_problem',
                rawQuery: 'Автоматизация заявок',
                status: 'completed',
                sufficiencyScore: 1,
                turnsCount: 4,
                businessFunctionL0: 'sales_and_marketing',
                processFamilyL1: 'Обработка заявок',
                confirmedProblem: 'Ускорить обработку заявок',
                recommendedApproach: 'system_integration',
                isAiNeeded: false,
                createdAt: NOW_ISO,
                updatedAt: NOW_ISO,
              },
            ],
          },
          200,
        );
      }
      if (url.includes('/api/v1/matching/contractors?')) {
        return jsonResponse({ contractors: [], totalCount: 0 }, 200);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithQueryClient(
      <CustomerBusinessWorkspace
        user={customerUser}
        token="customer-onboarding-jwt-token"
        onLogout={vi.fn()}
      />,
    );

    const banner = await screen.findByRole('status', { name: 'Отложенное приглашение подрядчика' });
    expect(banner).toHaveTextContent(
      'Вы хотели пригласить «Студия Выбранная» — перейти к отправке приглашения',
    );

    fireEvent.click(within(banner).getByRole('button', { name: 'Перейти к отправке приглашения' }));
    expect(
      await screen.findByRole('region', { name: 'Общий каталог подрядчиков' }),
    ).toBeInTheDocument();
  });
});

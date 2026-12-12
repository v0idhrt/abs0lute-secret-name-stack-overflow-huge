import type {
  BusinessDocument,
  CreateFastTrackProjectRequest,
  DiagnosticSession,
  DiagnosticSessionSummary,
  FamiliarContractorHistorySummary,
  LaunchFastTrackCollaborationRequest,
  ListCooperationHistoryResponse,
  ProjectDeal,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { CustomerCooperationHistorySection, FastTrackProjectModal } from './index';

const SOURCE_ID = '12345678-1234-4123-8123-123456789012';
const PRIMARY_DEAL_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REPEAT_DEAL_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const CONTRACTOR_ID = 'contractor-1';
const DOC_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const NOW_ISO = '2026-12-12T09:00:00.000Z';

function getRequestUrl(input: RequestInfo | URL): string {
  if (input instanceof Request) return input.url;
  if (input instanceof URL) return input.toString();
  return String(input);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeDeal(overrides: Record<string, unknown>): ProjectDeal {
  return {
    id: PRIMARY_DEAL_ID,
    sessionId: SOURCE_ID,
    contractorId: CONTRACTOR_ID,
    contractorName: 'Студия Знакомая',
    projectTitle: 'Старый проект',
    format: 'external',
    safeDealStatus: null,
    externalStatus: 'completed_externally',
    agreedCostRub: 150000,
    isRepeatCollaboration: false,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  } as unknown as ProjectDeal;
}

function makeFamiliarContractor(): FamiliarContractorHistorySummary {
  return {
    contractorId: CONTRACTOR_ID,
    contractorName: 'Студия Знакомая',
    contractorOrganizationId: null,
    totalDealsCount: 4,
    completedDealsCount: 3,
    repeatDealsCount: 2,
    lastProjectSessionId: SOURCE_ID,
    lastProjectTitle: 'Автоматизация заявок',
    lastDealId: REPEAT_DEAL_ID,
    lastInteractionAt: NOW_ISO,
  };
}

function makeSessionSummary(): DiagnosticSessionSummary {
  return {
    id: SOURCE_ID,
    businessRequestId: '99999999-9999-4999-8999-999999999999',
    requestType: 'knows_problem',
    rawQuery: 'Автоматизация заявок',
    status: 'completed',
    sufficiencyScore: 1,
    turnsCount: 4,
    businessFunctionL0: 'sales_and_marketing',
    processFamilyL1: 'Обработка заявок',
    confirmedProblem: 'Автоматизация заявок',
    recommendedApproach: 'system_integration',
    isAiNeeded: false,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };
}

function makeDocument(): BusinessDocument {
  return {
    id: DOC_ID,
    businessProfileId: 'aaaaaaaa-1111-4111-8111-111111111111',
    businessRequestId: null,
    uploadedByUserId: '11111111-1111-4111-8111-111111111111',
    kind: 'technical_spec',
    originalName: 'tz-old.txt',
    mimeType: 'text/plain',
    sizeBytes: 1024,
    storageBucket: 'documents',
    storageKey: 'tz-old.txt',
    extractedTextPreview: null,
    extractedCharCount: 0,
    extractionStatus: 'extracted',
    createdAt: NOW_ISO,
  };
}

function makeSession(overrides: Record<string, unknown> = {}): DiagnosticSession {
  return {
    id: SESSION_ID,
    status: 'completed',
    rawQuery: 'Новый Fast-Track проект',
    isFastTrack: true,
    sourceProjectId: SOURCE_ID,
    preselectedContractorId: CONTRACTOR_ID,
    currentQuestion: null,
    result: {
      technicalSpec: {
        title: 'Актуальное ТЗ',
        desiredTimeline: '3_4_months',
        sections: [{ id: 'scope', title: 'Объём работ', content: 'Интеграция CRM' }],
      },
    },
    ...overrides,
  } as unknown as DiagnosticSession;
}

const inheritedContext = {
  sourceProjectId: SOURCE_ID,
  sourceProjectTitle: 'Автоматизация заявок',
  businessContextInherited: true,
  inheritedSystems: ['Bitrix24'],
  inheritedTechnologies: ['REST'],
  inheritedMaterialDocumentIds: [DOC_ID],
};

function renderWithQueryClient(ui: ReactElement) {
  const client = createQueryClient(false);
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return client;
}

describe('Fast-Track «Предложить новый проект»', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('раздельно показывает знакомых подрядчиков, повторные и первичные сделки и открывает мастер', async () => {
    const history: ListCooperationHistoryResponse = {
      primaryDeals: [
        makeDeal({
          id: PRIMARY_DEAL_ID,
          projectTitle: 'Первичный проект',
          isRepeatCollaboration: false,
          sourceProjectId: null,
        }),
      ],
      repeatDeals: [
        makeDeal({
          id: REPEAT_DEAL_ID,
          projectTitle: 'Повторный проект',
          isRepeatCollaboration: true,
          repeatCollaborationIndex: 2,
          sourceProjectId: SOURCE_ID,
        }),
      ],
      familiarContractors: [makeFamiliarContractor()],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.includes('/api/v1/deals/cooperation-history')) {
        return jsonResponse(history);
      }
      return jsonResponse({}, 404);
    });

    renderWithQueryClient(
      <CustomerCooperationHistorySection
        token="test-token"
        sessions={[makeSessionSummary()]}
        documents={[makeDocument()]}
      />,
    );

    const familiar = await screen.findByRole('region', { name: 'Знакомые подрядчики' });
    expect(familiar).toHaveTextContent('Знакомые подрядчики (быстрый предвыбор Fast-Track)');
    expect(familiar).toHaveTextContent('Всего сделок: 4 · Завершено: 3 · Повторных: 2');
    expect(familiar).toHaveTextContent('Последний проект: Автоматизация заявок');

    const repeat = screen.getByRole('region', { name: 'Повторные сделки' });
    expect(repeat).toHaveTextContent('Повторный проект');
    expect(repeat).toHaveTextContent('Повторное сотрудничество #2');
    expect(repeat).toHaveTextContent(`Исходный проект: ${SOURCE_ID}`);

    const primary = screen.getByRole('region', { name: 'Первичные сделки' });
    expect(primary).toHaveTextContent('Первичный проект');
    expect(primary).not.toHaveTextContent('Повторное сотрудничество');

    fireEvent.click(within(familiar).getByRole('button', { name: 'Предложить новый проект' }));
    const dialog = await screen.findByRole('dialog', { name: 'Предложить новый проект' });
    expect(dialog).toHaveTextContent('Студия Знакомая');
  });

  it('поддерживает три варианта старта, контекст прошлого проекта, уточнение и обязательное утверждение ТЗ', async () => {
    const createBodies: CreateFastTrackProjectRequest[] = [];
    const clarifyBodies: { sessionId: string; clarificationAnswer?: string }[] = [];
    const approveBodies: { sessionId: string; definedBudgetRub?: number | null }[] = [];
    const launchBodies: { sessionId: string; body: LaunchFastTrackCollaborationRequest }[] = [];
    const onLaunched = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/diagnostic/fast-track') && method === 'POST') {
        createBodies.push(JSON.parse(String(init?.body)) as CreateFastTrackProjectRequest);
        return jsonResponse(
          {
            session: makeSession({
              status: 'questioning',
              result: null,
              currentQuestion: {
                id: 'fast_track_substantial_clarification',
                title: 'Что изменилось в новой задаче?',
              },
            }),
            requiresClarification: true,
            substantialChangeReason: 'Задача существенно отличается от исходного проекта.',
            inheritedContext,
          },
          201,
        );
      }

      if (url.includes('/fast-track-clarify') && method === 'POST') {
        const sessionId = url.split('/diagnostic/sessions/')[1]?.split('/')[0] ?? '';
        clarifyBodies.push({
          sessionId,
          ...(JSON.parse(String(init?.body)) as { clarificationAnswer?: string }),
        });
        return jsonResponse(makeSession());
      }

      if (url.includes('/approve-tz') && method === 'POST') {
        const sessionId = url.split('/diagnostic/sessions/')[1]?.split('/')[0] ?? '';
        approveBodies.push({
          sessionId,
          ...(JSON.parse(String(init?.body)) as { definedBudgetRub?: number | null }),
        });
        return jsonResponse(makeSession());
      }

      if (url.includes('/fast-track-launch') && method === 'POST') {
        const sessionId = url.split('/matching/projects/')[1]?.split('/')[0] ?? '';
        launchBodies.push({
          sessionId,
          body: JSON.parse(String(init?.body)) as LaunchFastTrackCollaborationRequest,
        });
        return jsonResponse(
          {
            proposal: { id: 'proposal-1' },
            threadId: 'thread-1',
            contractorId: CONTRACTOR_ID,
            sessionId,
          },
          201,
        );
      }

      return jsonResponse({}, 404);
    });

    renderWithQueryClient(
      <FastTrackProjectModal
        token="test-token"
        contractorId={CONTRACTOR_ID}
        contractorName="Студия Знакомая"
        defaultSourceProjectId={SOURCE_ID}
        sessions={[makeSessionSummary()]}
        documents={[makeDocument()]}
        onClose={vi.fn()}
        onLaunched={onLaunched}
      />,
    );

    expect(
      screen.getByRole('radio', { name: 'Выбрать существующий проект с утверждённым ТЗ' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: 'Создать проект на основе предыдущего' }),
    ).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Создать новый проект' })).toBeInTheDocument();

    const previousContextCheckbox = screen.getByRole('checkbox', {
      name: /Использовать контекст прошлого проекта/,
    });
    expect(previousContextCheckbox).toBeChecked();
    expect(
      screen.getByText(/Старые цены, сроки и обязательства не переносятся/),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Название нового проекта'), {
      target: { value: 'Новый этап интеграции' },
    });
    fireEvent.change(screen.getByLabelText('Описание задачи'), {
      target: { value: 'Добавить двустороннюю синхронизацию заявок с CRM.' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'tz-old.txt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать Fast-Track проект' }));

    const clarificationHeading = await screen.findByText('Точечное уточнение новой задачи');
    expect(clarificationHeading).toBeInTheDocument();
    expect(
      screen.getByText('Задача существенно отличается от исходного проекта.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Что изменилось в новой задаче?')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Ответ на уточняющий вопрос'), {
      target: { value: 'Нужна интеграция с новым складским модулем.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить уточнение и сформировать ТЗ' }));

    await screen.findByText('Утверждение актуального ТЗ обязательно');
    expect(
      screen.getByText(/На основе предыдущего проекта: Автоматизация заявок/),
    ).toBeInTheDocument();
    expect(screen.getByText('Объём работ')).toBeInTheDocument();
    expect(screen.getByText('Интеграция CRM')).toBeInTheDocument();

    const timeline = screen.getByLabelText('Желаемый срок') as HTMLSelectElement;
    expect(timeline.value).toBe('3_4_months');
    const budget = screen.getByLabelText('Новый бюджет заказчика, ₽') as HTMLInputElement;
    expect(budget.value).toBe('');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Утвердить актуальное ТЗ и оформить сотрудничество (FLOW 02)',
      }),
    );

    await waitFor(() => expect(onLaunched).toHaveBeenCalledTimes(1));
    expect(onLaunched).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      threadId: 'thread-1',
      contractorId: CONTRACTOR_ID,
    });

    expect(createBodies).toHaveLength(1);
    expect(createBodies[0]).toMatchObject({
      contractorId: CONTRACTOR_ID,
      sourceProjectId: SOURCE_ID,
      title: 'Новый этап интеграции',
      taskDescription: 'Добавить двустороннюю синхронизацию заявок с CRM.',
      documentIds: [DOC_ID],
      usePreviousContext: true,
    });
    expect(clarifyBodies).toEqual([
      { sessionId: SESSION_ID, clarificationAnswer: 'Нужна интеграция с новым складским модулем.' },
    ]);
    expect(approveBodies[0]).toMatchObject({ sessionId: SESSION_ID, definedBudgetRub: null });
    expect(launchBodies[0]).toMatchObject({
      sessionId: SESSION_ID,
      body: { contractorId: CONTRACTOR_ID, definedBudgetRub: null },
    });
  });

  it('запускает существующий утверждённый проект без повторной диагностики', async () => {
    const launchBodies: LaunchFastTrackCollaborationRequest[] = [];
    const onLaunched = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/fast-track-launch') && method === 'POST') {
        launchBodies.push(JSON.parse(String(init?.body)) as LaunchFastTrackCollaborationRequest);
        return jsonResponse(
          {
            proposal: { id: 'proposal-existing' },
            threadId: 'thread-existing',
            contractorId: CONTRACTOR_ID,
            sessionId: SOURCE_ID,
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    renderWithQueryClient(
      <FastTrackProjectModal
        token="test-token"
        contractorId={CONTRACTOR_ID}
        contractorName="Студия Знакомая"
        sessions={[makeSessionSummary()]}
        documents={[]}
        onClose={vi.fn()}
        onLaunched={onLaunched}
      />,
    );

    fireEvent.click(
      screen.getByRole('radio', { name: 'Выбрать существующий проект с утверждённым ТЗ' }),
    );
    fireEvent.change(screen.getByLabelText('Сопроводительное сообщение'), {
      target: { value: 'Продолжим сотрудничество' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Предложить сотрудничество по выбранному проекту' }),
    );

    await waitFor(() => expect(onLaunched).toHaveBeenCalledTimes(1));
    expect(launchBodies[0]).toMatchObject({
      contractorId: CONTRACTOR_ID,
      coverLetter: 'Продолжим сотрудничество',
    });
    expect(onLaunched).toHaveBeenCalledWith({
      sessionId: SOURCE_ID,
      threadId: 'thread-existing',
      contractorId: CONTRACTOR_ID,
    });
  });

  it('создаёт новый проект без исходного проекта и без контекста прошлого', async () => {
    const createBodies: CreateFastTrackProjectRequest[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/v1/diagnostic/fast-track') && method === 'POST') {
        createBodies.push(JSON.parse(String(init?.body)) as CreateFastTrackProjectRequest);
        return jsonResponse(
          {
            session: makeSession({ sourceProjectId: null }),
            requiresClarification: false,
            substantialChangeReason: null,
            inheritedContext: null,
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    renderWithQueryClient(
      <FastTrackProjectModal
        token="test-token"
        contractorId={CONTRACTOR_ID}
        contractorName="Студия Знакомая"
        sessions={[makeSessionSummary()]}
        documents={[]}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Создать новый проект' }));
    expect(screen.queryByLabelText('Исходный проект')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: /Использовать контекст прошлого проекта/ }),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Название нового проекта'), {
      target: { value: 'Новый проект' },
    });
    fireEvent.change(screen.getByLabelText('Описание задачи'), {
      target: { value: 'Собрать новый пилот по аналитике продаж.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Создать Fast-Track проект' }));

    await waitFor(() => expect(createBodies).toHaveLength(1));
    expect(createBodies[0]).toMatchObject({
      contractorId: CONTRACTOR_ID,
      sourceProjectId: null,
      usePreviousContext: false,
    });
  });

  it('показывает блокировку SELF_DEALING_FORBIDDEN при попытке предложить проект своей организации', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/v1/diagnostic/fast-track') && method === 'POST') {
        return jsonResponse(
          {
            error: {
              code: 'SELF_DEALING_FORBIDDEN',
              message: 'Нельзя предложить проект самому себе или своей организации',
            },
          },
          409,
        );
      }
      return jsonResponse({}, 404);
    });

    renderWithQueryClient(
      <FastTrackProjectModal
        token="test-token"
        contractorId={CONTRACTOR_ID}
        contractorName="Моя же организация"
        defaultSourceProjectId={SOURCE_ID}
        sessions={[makeSessionSummary()]}
        documents={[]}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('Название нового проекта'), {
      target: { value: 'Новый проект' },
    });
    fireEvent.change(screen.getByLabelText('Описание задачи'), {
      target: { value: 'Проверить блокировку самоторговли.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Создать Fast-Track проект' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('SELF_DEALING_FORBIDDEN');
    expect(alert).toHaveTextContent('Нельзя предложить проект самому себе или своей организации');
  });
});

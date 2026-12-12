import type {
  CollaborationProposal,
  MatchedContractorItem,
  ProjectMatchingResponse,
  SendCollaborationProposalsRequest,
} from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { ProjectMatchingWorkspace } from './index';

const sessionId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const requestId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sentAt = '2026-12-11T10:00:00.000Z';
const estimatedBudgetRange = {
  minRub: 100000,
  maxRub: 250000,
  formattedLabel: '100–250 тыс. ₽',
  breakdownHint: 'Интеграция и тестирование',
};

function match(id: string, name: string, relevanceScore: number): MatchedContractorItem {
  const study = {
    id: 'crm',
    title: 'Заявки в CRM',
    clientIndustry: 'Логистика',
    problemSolved: 'Дублирование записей',
    solutionDelivered: 'Настроили вебхуки',
    verifiedResultKpi: 'Ошибок на 20% меньше',
    approach: 'system_integration' as const,
    usedAi: false,
    systemsInvolved: ['Bitrix24'],
    timelineLabel: '5 недель',
    budgetLabel: '150 тыс. ₽',
  };
  return {
    contractor: {
      id,
      name,
      headline: 'Интегратор',
      city: 'Казань',
      description: 'Внедряем CRM',
      organizationType: 'studio',
      competencies: ['Автоматизация'],
      services: ['Интеграция API'],
      industries: ['Логистика'],
      supportedApproaches: ['system_integration'],
      systemsStack: ['Bitrix24'],
      verifiedResultsSummary: ['Ускорили приём заявок'],
      reputationScore: 4.8,
      completedPilotsCount: 12,
      verificationStatus: 'verified_company',
      typicalBudgetRangeLabel: 'от 100 тыс. ₽',
      typicalTimelineLabel: '1 месяц',
      cases: [
        study,
        { ...study, id: 'other', title: 'Дополнительный кейс', problemSolved: 'Потеря данных' },
      ],
    },
    relevanceScore,
    matchArguments: ['Есть опыт интеграции в логистике', 'Работает с вашей CRM'],
    relevantCases: [study],
    existingProposalId: null,
    existingProposalStatus: null,
  };
}

const project: ProjectMatchingResponse = {
  sessionId,
  businessRequestId: requestId,
  projectTitle: 'Автоматизация заявок',
  estimatedBudgetRange,
  customerNote: 'Начать с пилота',
  desiredTimeline: '1_2_months',
  definedBudgetRub: null,
  proposals: [],
  approvedTz: {
    version: 2,
    generatedAt: sentAt,
    approvedAt: sentAt,
    title: 'ТЗ по интеграции',
    executiveSummary: 'Синхронизация каналов',
    sections: [],
    recommendedApproach: 'system_integration',
    isAiNeeded: false,
    estimatedBudgetRange,
    desiredTimeline: '1_2_months',
    definedBudgetRub: null,
  },
  recommendedContractors: [match('second', 'Студия Б', 73), match('first', 'Студия А', 96)],
};

function renderProject() {
  const client = createQueryClient(false);
  render(
    <QueryClientProvider client={client}>
      <ProjectMatchingWorkspace token="test" sessionId={sessionId} />
    </QueryClientProvider>,
  );
  return client;
}

describe('Подбор подрядчиков и предложения', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('ранжирует карточки, показывает все кейсы и отправляет предложение выбранным подрядчикам', async () => {
    const requests: SendCollaborationProposalsRequest[] = [];
    let proposals: CollaborationProposal[] = [];
    const profileUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith(`/matching/projects/${sessionId}`))
        return Response.json({ ...project, proposals });
      if (url.includes('/matching/contractors/')) {
        profileUrls.push(url);
        return Response.json(project.recommendedContractors[1]);
      }
      if (url.endsWith(`/matching/projects/${sessionId}/proposals`) && init?.method === 'POST') {
        const body: SendCollaborationProposalsRequest = JSON.parse(String(init.body));
        requests.push(body);
        proposals = project.recommendedContractors.map(({ contractor: c }) => ({
          id: crypto.randomUUID(),
          sessionId,
          businessProfileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          businessRequestId: requestId,
          contractorId: c.id,
          contractorName: c.name,
          contractorHeadline: c.headline,
          contractorVerificationStatus: c.verificationStatus,
          status: 'sent',
          approvedTzSnapshot: project.approvedTz,
          customerNote: project.customerNote,
          desiredTimeline: '3_4_months',
          desiredTimelineLabel: '3–4 месяца',
          budgetLabel: '180 000 ₽',
          definedBudgetRub: 180000,
          coverLetter: body.coverLetter ?? null,
          sentAt,
          updatedAt: sentAt,
        }));
        return Response.json({ createdProposals: proposals, allProposals: proposals });
      }
      return Response.json({}, { status: 404 });
    });
    const client = renderProject();
    const cards = await screen.findAllByRole('article');
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(['Студия А', 'Студия Б']);
    expect(screen.getByText(/Утверждённое ТЗ v2/)).toHaveTextContent('1–2 месяца');
    const card = screen.getByRole('article', { name: 'Студия А' });
    for (const text of [
      'Интегратор',
      'Казань',
      'Внедряем CRM',
      'Автоматизация',
      'Интеграция API',
      'Bitrix24',
      'Заявки в CRM · Логистика',
      'Ускорили приём заявок',
      'Ошибок на 20% меньше',
      '4.8',
      'Завершено пилотов: 12',
      'Проверенная ИТ-компания',
      'Почему подходит для вашей задачи',
      'Есть опыт интеграции в логистике',
      'Работает с вашей CRM',
    ]) {
      expect(card).toHaveTextContent(text);
    }
    expect(card).not.toHaveTextContent('Дополнительный кейс');
    fireEvent.click(within(card).getByText('Открыть профиль и кейсы'));
    expect(await screen.findByText('Дополнительный кейс · Логистика')).toBeInTheDocument();
    expect(profileUrls[0]).toContain(`/contractors/first?sessionId=${sessionId}`);
    const profile = screen.getByRole('region', { name: 'Профиль подрядчика' });
    for (const text of [
      'Дублирование записей',
      'Настроили вебхуки',
      'Ошибок на 20% меньше',
      '5 недель',
      '150 тыс. ₽',
      'Потеря данных',
    ]) {
      expect(profile).toHaveTextContent(text);
    }
    fireEvent.click(within(profile).getByText('Выбрать подрядчика'));
    expect(within(card).getByRole('checkbox')).toBeChecked();
    fireEvent.click(
      within(screen.getByRole('article', { name: 'Студия Б' })).getByRole('checkbox'),
    );
    const form = screen.getByRole('form', { name: 'Предложение сотрудничества' });
    for (const text of [
      'Студия А, Студия Б',
      'ТЗ по интеграции · v2',
      'Начать с пилота',
      '100–250 тыс. ₽',
    ])
      expect(form).toHaveTextContent(text);
    fireEvent.change(within(form).getByLabelText('Желаемые сроки'), {
      target: { value: '3_4_months' },
    });
    fireEvent.change(within(form).getByLabelText(/Бюджет/), { target: { value: '180000' } });
    fireEvent.change(within(form).getByLabelText(/Сопроводительное письмо/), {
      target: { value: '  Ждём вашу оценку  ' },
    });
    fireEvent.click(
      within(form).getByText('Отправить предложение сотрудничества выбранным подрядчикам'),
    );
    expect(await screen.findByText('Предложения отправлены.')).toBeInTheDocument();
    expect(requests).toEqual([
      {
        contractorIds: ['first', 'second'],
        desiredTimeline: '3_4_months',
        definedBudgetRub: 180000,
        coverLetter: 'Ждём вашу оценку',
      },
    ]);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    const history = within(screen.getByRole('region', { name: 'Отправленные предложения' }));
    expect(history.getAllByText('Отправлено')).toHaveLength(2);
    expect(card).toHaveTextContent('Предложение отправлено');
    for (const row of history.getAllByRole('article')) {
      expect(row).toHaveTextContent('Проверенная ИТ-компания');
      expect(row).toHaveTextContent('ТЗ v2 · 3–4 месяца · 180 000 ₽');
      expect(row).toHaveTextContent('Ждём вашу оценку');
      expect(row.querySelector('time')).toHaveAttribute('dateTime', sentAt);
    }
    proposals = proposals.map((p) => ({
      ...p,
      status: p.contractorId === 'first' ? 'accepted' : 'viewed',
    }));
    await client.invalidateQueries();
    expect(await history.findByText('Предложение принято')).toBeInTheDocument();
    expect(history.getByText('Просмотрено подрядчиком')).toBeInTheDocument();
  });

  it('сохраняет выбор и текст письма после ошибки отправки', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) =>
      init?.method === 'POST'
        ? Response.json({ error: { message: 'Не удалось отправить' } }, { status: 500 })
        : Response.json(project),
    );
    renderProject();
    const card = await screen.findByRole('article', { name: 'Студия А' });
    fireEvent.click(within(card).getByRole('checkbox'));
    const letter = screen.getByLabelText(/Сопроводительное письмо/);
    fireEvent.change(letter, { target: { value: 'Письмо' } });
    fireEvent.click(screen.getByText(/Отправить предложение сотрудничества/));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось отправить');
    expect(letter).toHaveValue('Письмо');
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
  });
});

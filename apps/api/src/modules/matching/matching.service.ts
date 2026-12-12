import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { getCustomerWorkspaceForDiagnostic } from '@api/modules/business-profile';
import { getMyDiagnosticSession } from '@api/modules/diagnostic';
import {
  AI_SUITABILITY_VERDICT_LABELS,
  CONTRACTOR_VERIFICATION_LABELS,
  type CollaborationProposal,
  type CollaborationProposalTzSnapshot,
  type ContractorCaseStudy,
  type ContractorProfileDetailResponse,
  type ContractorSummary,
  DESIRED_TIMELINE_LABELS,
  type DesiredTimeline,
  type DiagnosticFinalResult,
  type DiagnosticSession,
  type EstimatedBudgetRange,
  type ListCollaborationProposalsResponse,
  type ProjectMatchingResponse,
  type SendCollaborationProposalsRequest,
  type SendCollaborationProposalsResponse,
  SOLUTION_APPROACH_LABELS,
  type SolutionApproach,
  type TechnicalSpecification,
  type TechnicalSpecSection,
} from '@app/shared';
import { getMatchingRepository } from './matching.repository';

interface MatchingContext {
  recommendedApproach: SolutionApproach;
  secondaryApproaches: SolutionApproach[];
  isAiNeeded: boolean;
  industry: string | null;
  stackSignals: string[];
}

interface ContractorEvaluation {
  relevanceScore: number;
  matchArguments: string[];
  relevantCases: ContractorCaseStudy[];
}

const SYSTEM_CATEGORY_ALIASES: Record<string, string[]> = {
  crm: ['crm', 'битрикс24', 'amocrm', 'amo crm'],
  erp: ['erp', '1с', 'мойсклад'],
  accounting: ['бухгалтерия', '1с'],
  edo: ['эдо', 'диадок', 'сбис', 'документооборот'],
  helpdesk: ['helpdesk', 'хелпдеск', 'поддержк', 'омниканальн'],
  telephony: ['телефони', 'ip-телефони', 'звонк'],
  ecommerce: ['ecommerce', 'интернет-магазин', 'маркетплейс', 'ритейл'],
  analytics: ['bi', 'аналитик', 'дашборд', 'отчетност'],
  communication: ['telegram', 'whatsapp', 'мессенджер', 'чат'],
  cms: ['cms', 'сайт'],
  hrm: ['hrm', 'hr', 'кадр'],
};

const COMPLEXITY_BUDGET_RUB: Record<'low' | 'medium' | 'high', [number, number]> = {
  low: [150_000, 400_000],
  medium: [400_000, 900_000],
  high: [900_000, 2_500_000],
};

const PRAGMATIC_APPROACHES: SolutionApproach[] = [
  'system_integration',
  'process_optimization',
  'existing_software_config',
  'algorithmic_automation',
  'off_the_shelf_software',
];

function formatRub(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim();
}

function tokenize(value: string): string[] {
  return normalize(value)
    .split(' ')
    .filter((token) => token.length >= 2);
}

function stem(token: string): string {
  return token.slice(0, Math.min(5, token.length));
}

function textMatches(left: string, right: string): boolean {
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  if (!normalizedLeft || !normalizedRight) {
    return false;
  }
  if (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft)) {
    return true;
  }
  const rightStems = new Set(tokenize(right).map(stem));
  return tokenize(left).some((token) => rightStems.has(stem(token)));
}

function buildBudgetRange(complexity: 'low' | 'medium' | 'high'): EstimatedBudgetRange {
  const [minRub, maxRub] = COMPLEXITY_BUDGET_RUB[complexity];
  return {
    minRub,
    maxRub,
    formattedLabel: `${formatRub(minRub)} – ${formatRub(maxRub)} ₽`,
    breakdownHint:
      'Оценка по сложности из диагностики: аналитика, разработка/настройка и запуск пилота. Уточняется после короткого созвона с подрядчиком.',
  };
}

function buildFallbackTechnicalSpec(
  session: DiagnosticSession,
  result: DiagnosticFinalResult,
): TechnicalSpecification {
  const { taskCard, aiAssessment } = result;
  const proposal = session.problemProposal;
  const sections: TechnicalSpecSection[] = [
    {
      id: 'context',
      title: 'Исходный запрос и контекст',
      content: taskCard.originalUserQuery,
    },
    {
      id: 'problem',
      title: 'Подтверждённая проблема',
      content: taskCard.confirmedProblem,
    },
    {
      id: 'processes',
      title: 'Затронутые процессы',
      content:
        taskCard.affectedProcesses.length > 0
          ? taskCard.affectedProcesses.join('; ')
          : 'Процессы уточняются на старте пилота',
    },
    {
      id: 'outcome',
      title: 'Ожидаемый результат',
      content: taskCard.desiredOutcome,
    },
    {
      id: 'facts',
      title: 'Подтверждённые факты',
      content:
        taskCard.identifiedFacts.length > 0
          ? taskCard.identifiedFacts.map((fact) => `${fact.label}: ${fact.value}`).join('\n')
          : 'Подтверждённые факты не зафиксированы',
    },
    {
      id: 'causes',
      title: 'Корневые причины',
      content:
        taskCard.rootCauses.length > 0
          ? taskCard.rootCauses
              .map((cause) => `${cause.cause} (${cause.confirmationLevel}): ${cause.evidence}`)
              .join('\n')
          : 'Корневые причины уточняются в рамках пилота',
    },
    {
      id: 'constraints',
      title: 'Ограничения',
      content:
        taskCard.knownConstraints.length > 0
          ? taskCard.knownConstraints.join('; ')
          : 'Жёсткие ограничения не заявлены',
    },
    {
      id: 'missing',
      title: 'Что уточнить с подрядчиком',
      content:
        taskCard.missingInformation.length > 0
          ? taskCard.missingInformation.join('; ')
          : 'Открытых вопросов нет',
    },
    {
      id: 'approach',
      title: 'Рекомендуемый подход',
      content: `${SOLUTION_APPROACH_LABELS[aiAssessment.recommendedApproach]}. ${aiAssessment.rationale}`,
    },
    {
      id: 'ai',
      title: 'Необходимость ИИ',
      content: `${AI_SUITABILITY_VERDICT_LABELS[aiAssessment.aiSuitabilityVerdict]}. ${
        aiAssessment.simplerAlternative ?? aiAssessment.suggestedNextStep
      }`,
    },
  ];

  return {
    version: 1,
    generatedAt: result.completedAt,
    approvedAt: result.completedAt,
    title: `Техническое задание: ${truncate(taskCard.confirmedProblem, 90)}`,
    executiveSummary: `${taskCard.confirmedProblem} Ожидаемый результат: ${taskCard.desiredOutcome}`,
    sections,
    recommendedApproach: aiAssessment.recommendedApproach,
    isAiNeeded: aiAssessment.isAiNeeded,
    estimatedBudgetRange:
      proposal?.estimatedBudgetRange ?? buildBudgetRange(aiAssessment.estimatedComplexity),
    desiredTimeline: proposal?.desiredTimeline ?? 'not_defined',
    definedBudgetRub: proposal?.definedBudgetRub ?? null,
  };
}

function buildApprovedTechnicalSpec(
  session: DiagnosticSession,
  result: DiagnosticFinalResult,
): TechnicalSpecification {
  return result.technicalSpec ?? buildFallbackTechnicalSpec(session, result);
}

function requireCompletedResult(session: DiagnosticSession): DiagnosticFinalResult {
  if (session.status !== 'completed' || !session.result) {
    throw new AppError(
      'DIAGNOSTIC_NOT_COMPLETED',
      'Подбор подрядчиков доступен после завершения диагностики и формирования ТЗ',
      409,
    );
  }
  return session.result;
}

function buildMatchingContext(
  industryValue: string | null,
  systems: Array<{ name: string; category: string }>,
  session: DiagnosticSession,
  result: DiagnosticFinalResult,
  approvedTz: TechnicalSpecification,
): MatchingContext {
  const industry = industryValue?.trim() || session.classification.industry || null;
  const stackSignals = Array.from(
    new Set(
      [
        ...systems.map((system) => system.name),
        ...systems.map((system) => system.category),
        ...session.facts.map((fact) => fact.value),
      ]
        .map((signal) => signal.trim())
        .filter((signal) => signal.length > 0),
    ),
  );

  return {
    recommendedApproach: approvedTz.recommendedApproach,
    secondaryApproaches: result.aiAssessment.secondaryApproaches,
    isAiNeeded: approvedTz.isAiNeeded,
    industry,
    stackSignals,
  };
}

function contractorText(contractor: ContractorSummary): string {
  return [
    contractor.systemsStack.join(' '),
    contractor.competencies.join(' '),
    contractor.services.join(' '),
    ...contractor.cases.map(
      (caseStudy) => `${caseStudy.systemsInvolved.join(' ')} ${caseStudy.solutionDelivered}`,
    ),
  ].join(' ');
}

function matchedSystemSignals(contractor: ContractorSummary, signals: string[]): string[] {
  const haystack = contractorText(contractor);
  const matched: string[] = [];

  for (const signal of signals) {
    const candidates = [signal, ...(SYSTEM_CATEGORY_ALIASES[signal.toLowerCase()] ?? [])];
    if (
      candidates.some((candidate) => textMatches(candidate, haystack)) &&
      !matched.includes(signal)
    ) {
      matched.push(signal);
    }
  }

  return matched;
}

function findIndustryCase(
  contractor: ContractorSummary,
  industry: string | null,
): ContractorCaseStudy | null {
  if (!industry) {
    return null;
  }
  return (
    contractor.cases.find((caseStudy) => textMatches(caseStudy.clientIndustry, industry)) ?? null
  );
}

function isPragmaticContractor(contractor: ContractorSummary): boolean {
  const hasPragmaticApproach = contractor.supportedApproaches.some((approach) =>
    PRAGMATIC_APPROACHES.includes(approach),
  );
  return hasPragmaticApproach && !contractor.supportedApproaches.includes('ai_solution');
}

function pickRelevantCases(
  contractor: ContractorSummary,
  context: MatchingContext,
): ContractorCaseStudy[] {
  const scored = contractor.cases
    .map((caseStudy) => {
      let score = 0;
      if (caseStudy.approach === context.recommendedApproach) {
        score += 4;
      } else if (context.secondaryApproaches.includes(caseStudy.approach)) {
        score += 2;
      }
      if (context.industry && textMatches(caseStudy.clientIndustry, context.industry)) {
        score += 3;
      }
      if (
        context.stackSignals.some((signal) =>
          [signal, ...(SYSTEM_CATEGORY_ALIASES[signal.toLowerCase()] ?? [])].some((candidate) =>
            textMatches(candidate, caseStudy.systemsInvolved.join(' ')),
          ),
        )
      ) {
        score += 2;
      }
      if (context.isAiNeeded && caseStudy.usedAi) {
        score += 2;
      }
      return { caseStudy, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score);

  return scored.slice(0, 3).map((entry) => entry.caseStudy);
}

function evaluateContractor(
  contractor: ContractorSummary,
  context: MatchingContext,
): ContractorEvaluation {
  let score = 0;
  const args: string[] = [];

  if (contractor.supportedApproaches.includes(context.recommendedApproach)) {
    score += 38;
    args.push(
      `Профильный опыт по рекомендуемому подходу «${
        SOLUTION_APPROACH_LABELS[context.recommendedApproach]
      }» — это ядро утверждённого ТЗ.`,
    );
  } else {
    const matchedSecondary = context.secondaryApproaches.find((approach) =>
      contractor.supportedApproaches.includes(approach),
    );
    if (matchedSecondary) {
      score += 16;
      args.push(
        `Закрывает запасной подход «${SOLUTION_APPROACH_LABELS[matchedSecondary]}», если основной вариант окажется сложнее.`,
      );
    }
  }

  const aiCapable =
    contractor.supportedApproaches.includes('ai_solution') ||
    contractor.supportedApproaches.includes('combined_solution') ||
    contractor.cases.some((caseStudy) => caseStudy.usedAi);

  if (context.isAiNeeded && aiCapable) {
    score += 16;
    const aiCase = contractor.cases.find((caseStudy) => caseStudy.usedAi) ?? contractor.cases[0];
    if (aiCase) {
      args.push(`Есть подтверждённый ИИ-опыт: «${aiCase.title}» — ${aiCase.verifiedResultKpi}.`);
    }
  } else if (!context.isAiNeeded && isPragmaticContractor(contractor)) {
    score += 16;
    args.push(
      'По ТЗ ИИ не требуется — команда решает задачу интеграцией и настройкой процессов без лишних затрат на ИИ.',
    );
  }

  const industryCase = findIndustryCase(contractor, context.industry);
  const industryMatched =
    !!context.industry &&
    (contractor.industries.some((industry) => textMatches(industry, context.industry ?? '')) ||
      !!industryCase);
  if (industryMatched) {
    score += 14;
    if (industryCase) {
      args.push(
        `Отраслевой опыт «${industryCase.clientIndustry}»: кейс «${industryCase.title}» — ${industryCase.verifiedResultKpi}.`,
      );
    } else {
      args.push(
        `Уже работает с отраслью «${context.industry}», поэтому быстрее поймёт контекст вашего процесса.`,
      );
    }
  }

  const systemHits = matchedSystemSignals(contractor, context.stackSignals);
  if (systemHits.length > 0) {
    score += 10;
    args.push(
      `Уже работала с ${systemHits.slice(0, 3).join(', ')} — интеграция с вашим стеком пройдёт быстрее.`,
    );
  }

  const relevantCases = pickRelevantCases(contractor, context);
  score += contractor.reputationScore >= 4.8 ? 3 : 1;
  if (relevantCases.length > 0) {
    score += 3;
  }

  if (args.length < 2) {
    args.push(`Ключевые компетенции: ${contractor.competencies.slice(0, 4).join(', ')}.`);
  }
  if (args.length < 2) {
    args.push(`Подтверждённые результаты: ${contractor.verifiedResultsSummary[0]}.`);
  }
  args.push(
    `Статус «${CONTRACTOR_VERIFICATION_LABELS[contractor.verificationStatus]}», рейтинг ${
      contractor.reputationScore
    } из 5, ${contractor.completedPilotsCount} завершённых пилотов.`,
  );

  return {
    relevanceScore: Math.min(100, Math.round(score)),
    matchArguments: args.slice(0, 4),
    relevantCases: relevantCases.length > 0 ? relevantCases : contractor.cases.slice(0, 2),
  };
}

function genericMatchArguments(contractor: ContractorSummary): string[] {
  const args = [
    `Специализация: ${contractor.headline}.`,
    `Ключевые компетенции: ${contractor.competencies.slice(0, 4).join(', ')}.`,
  ];
  const verifiedResult = contractor.verifiedResultsSummary[0];
  if (verifiedResult) {
    args.push(`Подтверждённый результат: ${verifiedResult}.`);
  }
  args.push(
    `Статус «${CONTRACTOR_VERIFICATION_LABELS[contractor.verificationStatus]}», рейтинг ${
      contractor.reputationScore
    } из 5, ${contractor.completedPilotsCount} завершённых пилотов.`,
  );
  return args.slice(0, 4);
}

function projectTitleFor(result: DiagnosticFinalResult): string {
  return truncate(result.taskCard.confirmedProblem, 120) || 'Проект автоматизации';
}

function contractorNotFoundError(): AppError {
  return new AppError('CONTRACTOR_NOT_FOUND', 'Подрядчик не найден', 404);
}

export async function getProjectMatching(
  authHeader: string | undefined,
  sessionId: string,
): Promise<ProjectMatchingResponse> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const context = buildMatchingContext(
    workspace.profile.industry.value,
    workspace.systems,
    session,
    result,
    approvedTz,
  );

  const repository = getMatchingRepository();
  const [contractors, proposals] = await Promise.all([
    repository.listContractors(),
    repository.listProposalsBySessionId(workspace.profile.id, session.id),
  ]);

  const proposalsByContractorId = new Map(
    proposals.map((proposal) => [proposal.contractorId, proposal]),
  );

  const recommendedContractors = contractors
    .map((contractor) => {
      const evaluation = evaluateContractor(contractor, context);
      const existingProposal = proposalsByContractorId.get(contractor.id) ?? null;
      return {
        contractor,
        relevanceScore: evaluation.relevanceScore,
        matchArguments: evaluation.matchArguments,
        relevantCases: evaluation.relevantCases,
        existingProposalId: existingProposal?.id ?? null,
        existingProposalStatus: existingProposal?.status ?? null,
      };
    })
    .sort(
      (left, right) =>
        right.relevanceScore - left.relevanceScore ||
        right.contractor.reputationScore - left.contractor.reputationScore,
    );

  recordDomainEvent('matching', 'get_project_matching', 'ok');

  return {
    sessionId: session.id,
    businessRequestId: session.businessRequestId,
    projectTitle: projectTitleFor(result),
    approvedTz,
    customerNote: result.customerNote ?? null,
    desiredTimeline: approvedTz.desiredTimeline,
    estimatedBudgetRange: approvedTz.estimatedBudgetRange,
    definedBudgetRub: approvedTz.definedBudgetRub,
    recommendedContractors,
    proposals,
  };
}

export async function getContractorProfile(
  authHeader: string | undefined,
  contractorId: string,
  sessionId?: string,
): Promise<ContractorProfileDetailResponse> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const repository = getMatchingRepository();
  const contractor = await repository.findContractorById(contractorId);
  if (!contractor) {
    throw contractorNotFoundError();
  }

  if (!sessionId) {
    recordDomainEvent('matching', 'get_contractor_profile', 'ok');
    return {
      contractor,
      relevanceScore: null,
      matchArguments: genericMatchArguments(contractor),
    };
  }

  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const context = buildMatchingContext(
    workspace.profile.industry.value,
    workspace.systems,
    session,
    result,
    approvedTz,
  );
  const evaluation = evaluateContractor(contractor, context);

  recordDomainEvent('matching', 'get_contractor_profile', 'ok');

  return {
    contractor,
    relevanceScore: evaluation.relevanceScore,
    matchArguments: evaluation.matchArguments,
  };
}

function buildTzSnapshot(approvedTz: TechnicalSpecification): CollaborationProposalTzSnapshot {
  return {
    title: approvedTz.title,
    version: approvedTz.version,
    executiveSummary: approvedTz.executiveSummary,
    sections: approvedTz.sections,
  };
}

function buildBudgetLabel(definedBudgetRub: number | null, fallbackLabel: string): string {
  return definedBudgetRub !== null ? `${formatRub(definedBudgetRub)} ₽` : fallbackLabel;
}

export async function sendCollaborationProposals(
  authHeader: string | undefined,
  sessionId: string,
  input: SendCollaborationProposalsRequest,
): Promise<SendCollaborationProposalsResponse> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const repository = getMatchingRepository();

  const contractorIds = Array.from(new Set(input.contractorIds));
  const contractors = await repository.listContractors();
  const contractorsById = new Map(contractors.map((contractor) => [contractor.id, contractor]));
  const selectedContractors = contractorIds.map((contractorId) => {
    const contractor = contractorsById.get(contractorId);
    if (!contractor) {
      throw contractorNotFoundError();
    }
    return contractor;
  });

  const desiredTimeline: DesiredTimeline = input.desiredTimeline ?? approvedTz.desiredTimeline;
  const definedBudgetRub =
    input.definedBudgetRub !== undefined ? input.definedBudgetRub : approvedTz.definedBudgetRub;
  const budgetLabel = buildBudgetLabel(
    definedBudgetRub,
    approvedTz.estimatedBudgetRange.formattedLabel,
  );
  const approvedTzSnapshot = buildTzSnapshot(approvedTz);
  const customerNote = result.customerNote ?? null;
  const coverLetter = input.coverLetter?.trim() || null;
  const createdProposals: CollaborationProposal[] = [];

  for (const contractor of selectedContractors) {
    const existing = await repository.findProposalBySessionAndContractor(
      workspace.profile.id,
      session.id,
      contractor.id,
    );

    if (existing) {
      await repository.updateProposal(existing.id, {
        approvedTzSnapshot,
        customerNote,
        desiredTimeline,
        desiredTimelineLabel: DESIRED_TIMELINE_LABELS[desiredTimeline],
        budgetLabel,
        definedBudgetRub,
        coverLetter,
      });
      continue;
    }

    const created = await repository.createProposal({
      sessionId: session.id,
      businessProfileId: workspace.profile.id,
      businessRequestId: session.businessRequestId,
      createdByUserId: user.id,
      contractorId: contractor.id,
      contractorName: contractor.name,
      contractorHeadline: contractor.headline,
      contractorVerificationStatus: contractor.verificationStatus,
      status: 'sent',
      approvedTzSnapshot,
      customerNote,
      desiredTimeline,
      desiredTimelineLabel: DESIRED_TIMELINE_LABELS[desiredTimeline],
      budgetLabel,
      definedBudgetRub,
      coverLetter,
    });
    createdProposals.push(created);
  }

  const allProposals = await repository.listProposalsBySessionId(workspace.profile.id, session.id);

  recordDomainEvent('matching', 'send_proposals', 'ok');

  return { createdProposals, allProposals };
}

export async function listCollaborationProposals(
  authHeader: string | undefined,
  sessionId: string,
): Promise<ListCollaborationProposalsResponse> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const proposals = await getMatchingRepository().listProposalsBySessionId(
    workspace.profile.id,
    session.id,
  );
  recordDomainEvent('matching', 'list_proposals', 'ok');
  return { proposals };
}

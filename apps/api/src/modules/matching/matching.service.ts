import { randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { getCurrentUserFromHeader } from '@api/modules/auth';
import { getCustomerWorkspaceForDiagnostic } from '@api/modules/business-profile';
import {
  findContractorFullProfileByOwnerUserId,
  findPublicContractorById,
  listPublicVerifiedContractors,
} from '@api/modules/contractor';
import { getMyDiagnosticSession } from '@api/modules/diagnostic';
import {
  AI_SUITABILITY_VERDICT_LABELS,
  type AuthUser,
  CONTRACTOR_VERIFICATION_LABELS,
  type CollaborationProposal,
  type CollaborationProposalTzSnapshot,
  type ContractorCaseStudy,
  type ContractorProfileDetailResponse,
  type ContractorSummary,
  type ContractorVerificationLifecycleStatus,
  type ContractorVerificationStatus,
  type CustomerDecideBidRequest,
  type CustomerProjectMarketplaceState,
  DESIRED_TIMELINE_LABELS,
  type DesiredTimeline,
  type DiagnosticFinalResult,
  type DiagnosticSession,
  type EstimatedBudgetRange,
  type ExecutorProposalInboxItem,
  type ListCollaborationProposalsResponse,
  type ListExecutorProposalsResponse,
  type ListMarketplaceOrdersResponse,
  type ListMyBidsResponse,
  type ListOrderChatThreadsResponse,
  type MarketplaceOrder,
  type MarketplaceOrdersFilterQuery,
  type OrderBid,
  type OrderChatMessage,
  type OrderChatThread,
  type ProjectMatchingResponse,
  type PublishMarketplaceOrderRequest,
  type RespondCollaborationProposalRequest,
  type SendCollaborationProposalsRequest,
  type SendCollaborationProposalsResponse,
  type SendOrderChatMessageRequest,
  SOLUTION_APPROACH_LABELS,
  type SolutionApproach,
  type SubmitOrderBidRequest,
  type TechnicalSpecification,
  type TechnicalSpecSection,
  TRANSACTIONAL_RELIABILITY_LABELS,
  type TransactionalReliabilityLevel,
  type UpdateOrderBidEstimateRequest,
} from '@app/shared';
import {
  getMatchingRepository,
  type StoredOrderChatThread,
  toPublicThread,
} from './matching.repository';
import type { ExecutorProposalInboxMetadata } from './matching.schema';
import { DEMO_CONTRACTOR_OWNER_USER_IDS, DEMO_CUSTOMER_USER_ID } from './matching.seed';

export interface MatchingContext {
  recommendedApproach: SolutionApproach;
  secondaryApproaches: SolutionApproach[];
  isAiNeeded: boolean;
  industry: string | null;
  stackSignals: string[];
}

export interface ContractorEvaluation {
  relevanceScore: number;
  matchArguments: string[];
  relevantCases: ContractorCaseStudy[];
}

export interface ResolvedExecutor {
  contractorId: string;
  ownerUserId: string;
  displayName: string;
  headline: string;
  city: string | null;
  lifecycleStatus: ContractorVerificationLifecycleStatus;
  summaryVerificationStatus: ContractorVerificationStatus;
  transactionalReliabilityLevel: TransactionalReliabilityLevel;
  isApproved: boolean;
  summary: ContractorSummary | null;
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

const BID_BLOCKED_REASON = 'Отправка откликов доступна после прохождения верификации менеджером';

const APPROACH_SERVICE_MAP: Record<SolutionApproach, string[]> = {
  organizational_change: ['Аудит и консалтинг'],
  process_optimization: ['Аудит и консалтинг', 'Автоматизация бизнес-процессов'],
  existing_software_config: ['Настройка программного обеспечения'],
  off_the_shelf_software: ['Внедрение готовых продуктов'],
  algorithmic_automation: ['Автоматизация бизнес-процессов', 'Интеграция информационных систем'],
  system_integration: ['Интеграция информационных систем'],
  ai_solution: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
  custom_development: ['Разработка программного обеспечения'],
  combined_solution: ['Разработка ИИ-решений', 'Интеграция информационных систем'],
  no_implementation_needed: ['Аудит и консалтинг'],
};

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

function professionalReputationArguments(contractor: ContractorSummary): string[] {
  const reputation = contractor.professionalReputation;
  if (!reputation) {
    return contractor.verifiedResultsSummary.slice(0, 1);
  }
  const args: string[] = [];
  if (reputation.verifiedCommercialCasesCount > 0) {
    const nda =
      reputation.verifiedNdaCasesCount > 0
        ? `, из них ${reputation.verifiedNdaCasesCount} под NDA`
        : '';
    args.push(
      `Профессиональная репутация: ${reputation.verifiedCommercialCasesCount} подтверждённых коммерческих кейсов${nda}.`,
    );
  }
  if (reputation.verifiedAchievementsCount > 0) {
    args.push(
      `Подтверждённые профессиональные достижения: ${reputation.verifiedAchievementsCount}.`,
    );
  }
  return args;
}

function transactionalReputationArgument(contractor: ContractorSummary): string | null {
  const reputation = contractor.transactionalReputation;
  if (!reputation) {
    return null;
  }
  switch (reputation.level) {
    case 'high_reliability':
    case 'verified_reliability':
      return `Безопасные сделки: ${reputation.completedSafeDealsCount} завершено, ${
        reputation.onTimeRatePercent ?? 0
      }% в срок${
        reputation.verifiedMetricsProjectsCount > 0
          ? `, ${reputation.verifiedMetricsProjectsCount} с проверенными метриками`
          : ''
      }.`;
    case 'forming':
      return `Транзакционная репутация формируется: ${reputation.completedSafeDealsCount} завершённых безопасных сделок, ${
        TRANSACTIONAL_RELIABILITY_LABELS[reputation.level]
      }.`;
    case 'reduced_reliability':
      return `Уровень «${TRANSACTIONAL_RELIABILITY_LABELS[reputation.level]}»: ${reputation.contractorFaultDelaysCount} задержек по вине исполнителя, ${reputation.justifiedClaimsCount} обоснованных претензий.`;
    default:
      return null;
  }
}

/**
 * Three-contour relevance (Sections 50–58):
 * 1. Competence gate: approach, AI, industry, stack and relevant cases.
 *    A high reputation never compensates for zero competence relevance.
 * 2. Professional reputation: verified commercial/NDA cases and achievements.
 * 3. Transactional reputation modifier: only among equally relevant contractors.
 */
export function evaluateContractorForRanking(
  contractor: ContractorSummary,
  context: MatchingContext,
): ContractorEvaluation {
  let competenceScore = 0;
  const args: string[] = [];

  const primaryApproachMatch = contractor.supportedApproaches.includes(context.recommendedApproach);
  const matchedSecondary = context.secondaryApproaches.find((approach) =>
    contractor.supportedApproaches.includes(approach),
  );

  if (primaryApproachMatch) {
    competenceScore += 38;
    args.push(
      `Профильный опыт по рекомендуемому подходу «${
        SOLUTION_APPROACH_LABELS[context.recommendedApproach]
      }» — это ядро утверждённого ТЗ.`,
    );
  } else if (matchedSecondary) {
    competenceScore += 16;
    args.push(
      `Закрывает запасной подход «${SOLUTION_APPROACH_LABELS[matchedSecondary]}», если основной вариант окажется сложнее.`,
    );
  }

  const aiCapable =
    contractor.supportedApproaches.includes('ai_solution') ||
    contractor.supportedApproaches.includes('combined_solution') ||
    contractor.cases.some((caseStudy) => caseStudy.usedAi);

  const aiOrPragmaticSignal = context.isAiNeeded ? aiCapable : isPragmaticContractor(contractor);
  if (aiOrPragmaticSignal) {
    competenceScore += 16;
    if (context.isAiNeeded) {
      const aiCase = contractor.cases.find((caseStudy) => caseStudy.usedAi) ?? contractor.cases[0];
      if (aiCase) {
        args.push(`Есть подтверждённый ИИ-опыт: «${aiCase.title}» — ${aiCase.verifiedResultKpi}.`);
      }
    } else {
      args.push(
        'По ТЗ ИИ не требуется — команда решает задачу интеграцией и настройкой процессов без лишних затрат на ИИ.',
      );
    }
  }

  const industryCase = findIndustryCase(contractor, context.industry);
  const industryMatched =
    !!context.industry &&
    (contractor.industries.some((industry) => textMatches(industry, context.industry ?? '')) ||
      !!industryCase);
  if (industryMatched) {
    competenceScore += 14;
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
    competenceScore += 10;
    args.push(
      `Уже работала с ${systemHits.slice(0, 3).join(', ')} — интеграция с вашим стеком пройдёт быстрее.`,
    );
  }

  const relevantCases = pickRelevantCases(contractor, context);
  if (relevantCases.length > 0) {
    competenceScore += 3;
  }

  const hasCompetence =
    primaryApproachMatch ||
    Boolean(matchedSecondary) ||
    aiOrPragmaticSignal ||
    industryMatched ||
    systemHits.length > 0 ||
    relevantCases.length > 0;

  if (!hasCompetence) {
    args.push(
      'Ключевые компетенции не совпадают с утверждённым подходом и стеком проекта — высокая репутация не компенсирует отсутствие релевантности.',
    );
    return {
      relevanceScore: 0,
      matchArguments: args.slice(0, 4),
      relevantCases: contractor.cases.slice(0, 2),
    };
  }

  const professional = contractor.professionalReputation;
  const professionalBonus = professional
    ? Math.min(10, Math.round(professional.score / 10))
    : Math.min(6, contractor.cases.length * 2 + (contractor.reputationScore >= 4.8 ? 1 : 0));

  const transactionalModifier = contractor.transactionalReputation?.rankingModifier ?? 0;
  const transactionalArgument = transactionalReputationArgument(contractor);
  if (transactionalArgument) {
    args.push(transactionalArgument);
  }
  args.push(...professionalReputationArguments(contractor));

  args.push(
    `Статус «${CONTRACTOR_VERIFICATION_LABELS[contractor.verificationStatus]}», рейтинг ${
      contractor.reputationScore
    } из 5, ${contractor.completedPilotsCount} завершённых пилотов.`,
  );

  const relevanceScore = Math.max(
    1,
    Math.min(100, Math.round(competenceScore + professionalBonus + transactionalModifier)),
  );

  return {
    relevanceScore,
    matchArguments: args.slice(0, 6),
    relevantCases: relevantCases.length > 0 ? relevantCases : contractor.cases.slice(0, 2),
  };
}

const evaluateContractor = evaluateContractorForRanking;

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

function mapOrganizationVerification(
  contractor: Awaited<ReturnType<typeof findContractorFullProfileByOwnerUserId>>,
): ContractorVerificationStatus {
  if (!contractor) {
    return 'verified_specialist';
  }
  if (contractor.organizationFormat === 'company') {
    return 'verified_company';
  }
  if (contractor.organizationFormat === 'team') {
    return 'mentor_curated_team';
  }
  return 'verified_specialist';
}

export async function resolveExecutorContext(user: AuthUser): Promise<ResolvedExecutor> {
  if (user.role !== 'executor') {
    throw new AppError(
      'EXECUTOR_ONLY',
      'Раздел заказов исполнителя доступен только аккаунтам исполнителей',
      403,
    );
  }

  const fullProfile = await findContractorFullProfileByOwnerUserId(user.id);
  if (fullProfile) {
    const summary = await getMatchingRepository().findContractorById(fullProfile.id);
    return {
      contractorId: fullProfile.id,
      ownerUserId: user.id,
      displayName: fullProfile.displayName,
      headline: fullProfile.headline,
      city: fullProfile.city,
      lifecycleStatus: fullProfile.verificationStatus,
      summaryVerificationStatus: mapOrganizationVerification(fullProfile),
      transactionalReliabilityLevel: fullProfile.transactionalReputation.level,
      isApproved: fullProfile.verificationStatus === 'approved',
      summary,
    };
  }

  const demoContractorEntry = Object.entries(DEMO_CONTRACTOR_OWNER_USER_IDS).find(
    ([, ownerUserId]) => ownerUserId === user.id,
  );
  if (demoContractorEntry) {
    const [contractorId] = demoContractorEntry;
    const summary = await getMatchingRepository().findContractorById(contractorId);
    if (summary) {
      return {
        contractorId,
        ownerUserId: user.id,
        displayName: summary.name,
        headline: summary.headline,
        city: summary.city,
        lifecycleStatus: 'approved',
        summaryVerificationStatus: summary.verificationStatus,
        transactionalReliabilityLevel: summary.transactionalReputation?.level ?? 'no_safe_deals',
        isApproved: true,
        summary,
      };
    }
  }

  return {
    contractorId: `contractor-user-${user.id}`,
    ownerUserId: user.id,
    displayName: user.fullName,
    headline: 'Профиль исполнителя формируется: заполните компетенции и пройдите верификацию',
    city: null,
    lifecycleStatus: 'draft',
    summaryVerificationStatus: 'verified_specialist',
    transactionalReliabilityLevel: 'no_safe_deals',
    isApproved: false,
    summary: null,
  };
}

async function requireExecutor(authHeader: string | undefined): Promise<{
  user: AuthUser;
  executor: ResolvedExecutor;
}> {
  const user = await getCurrentUserFromHeader(authHeader);
  const executor = await resolveExecutorContext(user);
  return { user, executor };
}

async function requireAnyRole(
  authHeader: string | undefined,
  allowed: Array<AuthUser['role']>,
): Promise<AuthUser> {
  const user = await getCurrentUserFromHeader(authHeader);
  if (!allowed.includes(user.role)) {
    throw new AppError('FORBIDDEN_ROLE', 'Недостаточно прав для этого действия', 403);
  }
  return user;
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
  const [catalogue, publicContractors, proposals] = await Promise.all([
    repository.listContractors(),
    listPublicVerifiedContractors(),
    repository.listProposalsBySessionId(workspace.profile.id, session.id),
  ]);

  const contractorsById = new Map<string, ContractorSummary>();
  for (const contractor of catalogue) {
    contractorsById.set(contractor.id, contractor);
  }
  for (const contractor of publicContractors) {
    contractorsById.set(contractor.id, contractor);
  }
  const contractors = Array.from(contractorsById.values());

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

export async function findContractorSummaryById(
  contractorId: string,
): Promise<ContractorSummary | null> {
  const repository = getMatchingRepository();
  const local = await repository.findContractorById(contractorId);
  if (local) {
    return local;
  }
  return findPublicContractorById(contractorId);
}

export function getContractorOwnerUserId(contractorId: string): string | null {
  return DEMO_CONTRACTOR_OWNER_USER_IDS[contractorId] ?? null;
}

export interface ExecutorProposalDealContext {
  businessProfileId: string;
  customerUserId: string;
  customerDisplayLabel: string;
  projectTitle: string;
  approvedTzSnapshot: CollaborationProposalTzSnapshot;
  recommendedApproach: SolutionApproach;
  industry: string;
  businessProblem: string;
}

export async function findMarketplaceOrderBySessionId(
  sessionId: string,
): Promise<MarketplaceOrder | null> {
  return getMatchingRepository().findMarketplaceOrderBySessionId(sessionId);
}

export async function findProposalDealContextForExecutor(
  sessionId: string,
  contractorId: string,
  proposalId?: string | null,
): Promise<ExecutorProposalDealContext | null> {
  const repository = getMatchingRepository();
  const proposals = await repository.listProposalsByContractorId(contractorId);
  const proposal =
    (proposalId ? proposals.find((item) => item.id === proposalId) : null) ??
    proposals.find((item) => item.sessionId === sessionId) ??
    null;
  if (!proposal) {
    return null;
  }
  const metadata = await repository.findExecutorProposalInboxByProposalId(proposal.id);
  const thread = await repository.findOrderThreadByProposalId(proposal.id);
  return {
    businessProfileId: proposal.businessProfileId,
    customerUserId: thread?.customerUserId ?? DEMO_CUSTOMER_USER_ID,
    customerDisplayLabel: metadata?.publicCompanyLabel ?? 'Заказчик платформы',
    projectTitle: proposal.approvedTzSnapshot.title,
    approvedTzSnapshot: proposal.approvedTzSnapshot,
    recommendedApproach: 'custom_development',
    industry: metadata?.industry ?? 'Не указана',
    businessProblem: metadata?.businessProblem ?? proposal.approvedTzSnapshot.executiveSummary,
  };
}

export async function getContractorProfile(
  authHeader: string | undefined,
  contractorId: string,
  sessionId?: string,
): Promise<ContractorProfileDetailResponse> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const repository = getMatchingRepository();
  const contractor =
    (await repository.findContractorById(contractorId)) ??
    (await findPublicContractorById(contractorId));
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
  const [catalogue, publicContractors] = await Promise.all([
    repository.listContractors(),
    listPublicVerifiedContractors(),
  ]);
  const contractorsById = new Map<string, ContractorSummary>();
  for (const contractor of catalogue) {
    contractorsById.set(contractor.id, contractor);
  }
  for (const contractor of publicContractors) {
    contractorsById.set(contractor.id, contractor);
  }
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

// ---------------------------------------------------------------------------
// Order Board, bids, executor inbox and order-bound negotiations (Sections 25–28)
// ---------------------------------------------------------------------------

function orderNotFoundError(): AppError {
  return new AppError('ORDER_NOT_FOUND', 'Заказ не найден на бирже', 404);
}

function bidNotFoundError(): AppError {
  return new AppError('BID_NOT_FOUND', 'Отклик исполнителя не найден', 404);
}

function threadNotFoundError(): AppError {
  return new AppError('THREAD_NOT_FOUND', 'Переписка по заказу не найдена', 404);
}

function buildChatMessage(input: {
  threadId: string;
  senderUserId: string;
  senderRole: OrderChatMessage['senderRole'];
  senderName: string;
  body: string;
  createdAt: string;
}): OrderChatMessage {
  return {
    id: `message-${randomUUID()}`,
    threadId: input.threadId,
    senderUserId: input.senderUserId,
    senderRole: input.senderRole,
    senderName: input.senderName,
    body: input.body,
    createdAt: input.createdAt,
  };
}

function buildThread(input: {
  sessionId: string;
  orderId: string | null;
  proposalId: string | null;
  bidId: string | null;
  dealId: string | null;
  projectTitle: string;
  customerUserId: string;
  customerDisplayLabel: string;
  contractorId: string;
  contractorName: string;
  contractorOwnerUserId: string | null;
  contextKind: OrderChatThread['contextKind'];
  messages: OrderChatMessage[];
}): StoredOrderChatThread {
  const nowIso = new Date().toISOString();
  return {
    id: `thread-${randomUUID()}`,
    sessionId: input.sessionId,
    orderId: input.orderId,
    proposalId: input.proposalId,
    bidId: input.bidId,
    dealId: input.dealId,
    projectTitle: input.projectTitle,
    customerUserId: input.customerUserId,
    customerDisplayLabel: input.customerDisplayLabel,
    contractorId: input.contractorId,
    contractorName: input.contractorName,
    contractorOwnerUserId: input.contractorOwnerUserId,
    contextKind: input.contextKind,
    messages: input.messages,
    updatedAt: nowIso,
  };
}

function appendThreadMessage(
  thread: StoredOrderChatThread,
  message: OrderChatMessage,
): StoredOrderChatThread {
  return {
    ...thread,
    messages: [...thread.messages, message],
    updatedAt: message.createdAt,
  };
}

function resolveOrderBudget(order: MarketplaceOrder): number {
  return order.definedBudgetRub ?? order.estimatedBudgetRange.maxRub;
}

function matchesFilter(order: MarketplaceOrder, filter: MarketplaceOrdersFilterQuery): boolean {
  if (filter.industry && !textMatches(order.industry, filter.industry)) {
    return false;
  }
  if (filter.solutionType && !textMatches(order.solutionType, filter.solutionType)) {
    return false;
  }
  if (
    filter.service &&
    !order.requiredServices.some((service) => textMatches(service, filter.service ?? ''))
  ) {
    return false;
  }
  if (
    filter.technology &&
    !order.technologies.some((technology) => textMatches(technology, filter.technology ?? ''))
  ) {
    return false;
  }
  const budget = resolveOrderBudget(order);
  if (filter.minBudgetRub !== undefined && budget < filter.minBudgetRub) {
    return false;
  }
  if (filter.maxBudgetRub !== undefined && budget > filter.maxBudgetRub) {
    return false;
  }
  if (filter.desiredTimeline && order.desiredTimeline !== filter.desiredTimeline) {
    return false;
  }
  return true;
}

function deriveOrderServices(approach: SolutionApproach, provided: string[] | undefined): string[] {
  if (provided && provided.length > 0) {
    return provided;
  }
  return APPROACH_SERVICE_MAP[approach] ?? ['Интеграция информационных систем'];
}

function deriveOrderTechnologies(
  provided: string[] | undefined,
  systems: Array<{ name: string }>,
): string[] {
  if (provided && provided.length > 0) {
    return provided;
  }
  const names = Array.from(new Set(systems.map((system) => system.name))).filter(Boolean);
  return names.slice(0, 6);
}

export async function getExecutorMarketplaceOrders(
  authHeader: string | undefined,
  filter: MarketplaceOrdersFilterQuery,
): Promise<ListMarketplaceOrdersResponse> {
  const { executor } = await requireExecutor(authHeader);
  const orders = (await getMatchingRepository().listMarketplaceOrders())
    .filter((order) => order.status === 'open' || order.status === 'in_negotiation')
    .filter((order) => matchesFilter(order, filter))
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));

  recordDomainEvent(
    'matching',
    'list_marketplace_orders',
    executor.isApproved ? 'ok' : 'unverified',
  );

  return {
    orders,
    canSubmitBid: executor.isApproved,
    bidBlockedReason: executor.isApproved ? null : BID_BLOCKED_REASON,
  };
}

export async function getMarketplaceOrder(
  authHeader: string | undefined,
  orderId: string,
): Promise<MarketplaceOrder> {
  const user = await requireAnyRole(authHeader, ['customer', 'executor', 'curator']);
  const order = await getMatchingRepository().findMarketplaceOrderById(orderId);
  if (!order) {
    throw orderNotFoundError();
  }
  if (user.role === 'customer' && order.createdByUserId !== user.id) {
    throw new AppError('ORDER_ACCESS_DENIED', 'Заказ принадлежит другому заказчику', 403);
  }
  recordDomainEvent('matching', 'get_marketplace_order', 'ok');
  return order;
}

export async function getCustomerProjectMarketplace(
  authHeader: string | undefined,
  sessionId: string,
): Promise<CustomerProjectMarketplaceState> {
  const { user } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const repository = getMatchingRepository();
  const order = await repository.findMarketplaceOrderBySessionId(session.id);
  const bids = order
    ? await repository.listOrderBidsByOrderId(order.id)
    : await repository.listOrderBidsBySessionId(session.id);
  const allThreads = await repository.listOrderThreads();
  const threads = allThreads
    .filter((thread) => thread.customerUserId === user.id && thread.sessionId === session.id)
    .map(toPublicThread);

  recordDomainEvent('matching', 'get_customer_marketplace', 'ok');

  return { order, bids, threads };
}

export async function publishMarketplaceOrder(
  authHeader: string | undefined,
  sessionId: string,
  input: PublishMarketplaceOrderRequest,
): Promise<MarketplaceOrder> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const repository = getMatchingRepository();
  const existing = await repository.findMarketplaceOrderBySessionId(session.id);
  const nowIso = new Date().toISOString();

  const industry =
    workspace.profile.industry.value ?? session.classification.industry ?? 'Не указана';
  const publicCompanyLabel = input.hideCompanyName
    ? `Компания из отрасли «${industry}»`
    : workspace.profile.companyName;
  const desiredTimeline = input.desiredTimeline ?? approvedTz.desiredTimeline;
  const definedBudgetRub =
    input.definedBudgetRub !== undefined ? input.definedBudgetRub : approvedTz.definedBudgetRub;
  const requiredServices = deriveOrderServices(
    approvedTz.recommendedApproach,
    input.requiredServices,
  );
  const technologies = deriveOrderTechnologies(input.technologies, workspace.systems);
  const customerNote =
    input.customerNote === undefined ? (result.customerNote ?? null) : input.customerNote;

  const order: MarketplaceOrder = {
    id: existing?.id ?? `order-${randomUUID()}`,
    sessionId: session.id,
    businessProfileId: workspace.profile.id,
    businessRequestId: session.businessRequestId,
    createdByUserId: user.id,
    title: projectTitleFor(result),
    publicCompanyLabel,
    companyWebsite: input.hideWebsite ? null : workspace.profile.website,
    industry,
    businessProblem: result.taskCard.confirmedProblem,
    proposedSolutionSummary: approvedTz.executiveSummary,
    recommendedApproach: approvedTz.recommendedApproach,
    isAiNeeded: approvedTz.isAiNeeded,
    solutionType:
      input.solutionType?.trim() || SOLUTION_APPROACH_LABELS[approvedTz.recommendedApproach],
    requiredServices,
    technologies,
    approvedTzSnapshot: buildTzSnapshot(approvedTz),
    customerNote,
    desiredTimeline,
    desiredTimelineLabel: DESIRED_TIMELINE_LABELS[desiredTimeline],
    budgetLabel: buildBudgetLabel(definedBudgetRub, approvedTz.estimatedBudgetRange.formattedLabel),
    definedBudgetRub,
    estimatedBudgetRange: approvedTz.estimatedBudgetRange,
    disclosure: {
      hideCompanyName: input.hideCompanyName,
      hideWebsite: input.hideWebsite,
      publicCompanyLabel,
    },
    status:
      existing && (existing.status === 'contractor_selected' || existing.status === 'closed')
        ? existing.status
        : 'open',
    bidsCount: existing?.bidsCount ?? 0,
    publishedAt: existing?.publishedAt ?? nowIso,
    updatedAt: nowIso,
  };

  const saved = await repository.saveMarketplaceOrder(order);
  recordDomainEvent('matching', 'publish_marketplace_order', 'ok');
  return saved;
}

export async function submitOrderBid(
  authHeader: string | undefined,
  orderId: string,
  input: SubmitOrderBidRequest,
): Promise<OrderBid> {
  const { user, executor } = await requireExecutor(authHeader);
  const repository = getMatchingRepository();
  const order = await repository.findMarketplaceOrderById(orderId);
  if (!order) {
    throw orderNotFoundError();
  }
  if (order.status !== 'open' && order.status !== 'in_negotiation') {
    throw new AppError('ORDER_NOT_OPEN', 'Заказ уже не принимает новые отклики', 409);
  }
  if (!executor.isApproved && executor.lifecycleStatus !== 'approved') {
    recordDomainEvent('matching', 'submit_bid', 'unverified');
    throw new AppError(
      'CONTRACTOR_NOT_VERIFIED',
      'Отправка откликов доступна после прохождения верификации менеджером',
      403,
    );
  }

  const existingBids = await repository.listOrderBidsByOrderId(order.id);
  const duplicate = existingBids.find(
    (bid) =>
      bid.contractorId === executor.contractorId &&
      bid.status !== 'withdrawn' &&
      bid.status !== 'rejected',
  );
  if (duplicate) {
    throw new AppError(
      'BID_ALREADY_EXISTS',
      'По этому заказу уже есть активный отклик исполнителя',
      409,
    );
  }

  if (input.mode === 'estimate') {
    if (input.proposedCostRub === null || input.proposedCostRub === undefined || !input.costType) {
      throw new AppError(
        'BID_ESTIMATE_REQUIRED',
        'Для прямой оценки укажите стоимость и тип стоимости',
        400,
      );
    }
  }

  const nowIso = new Date().toISOString();
  const thread = buildThread({
    sessionId: order.sessionId,
    orderId: order.id,
    proposalId: null,
    bidId: null,
    dealId: null,
    projectTitle: order.title,
    customerUserId: order.createdByUserId,
    customerDisplayLabel: order.publicCompanyLabel,
    contractorId: executor.contractorId,
    contractorName: executor.displayName,
    contractorOwnerUserId: executor.ownerUserId,
    contextKind: 'marketplace_bid',
    messages: [],
  });

  const initialMessages: OrderChatMessage[] = [];
  if (input.mode === 'clarify_before_estimate' && input.clarificationQuestions) {
    initialMessages.push(
      buildChatMessage({
        threadId: thread.id,
        senderUserId: user.id,
        senderRole: 'executor',
        senderName: user.fullName,
        body: input.clarificationQuestions,
        createdAt: nowIso,
      }),
    );
  }
  if (input.coverLetter) {
    initialMessages.push(
      buildChatMessage({
        threadId: thread.id,
        senderUserId: user.id,
        senderRole: 'executor',
        senderName: user.fullName,
        body: input.coverLetter,
        createdAt: nowIso,
      }),
    );
  }
  const savedThread = await repository.saveOrderThread({
    ...thread,
    messages: initialMessages,
    updatedAt: nowIso,
  });

  const bid: OrderBid = {
    id: `bid-${randomUUID()}`,
    orderId: order.id,
    sessionId: order.sessionId,
    orderTitle: order.title,
    contractorId: executor.contractorId,
    contractorOwnerUserId: executor.ownerUserId,
    contractorName: executor.displayName,
    contractorHeadline: executor.headline,
    contractorVerificationStatus: executor.summaryVerificationStatus,
    transactionalReliabilityLevel: executor.transactionalReliabilityLevel,
    mode: input.mode,
    proposedCostRub: input.proposedCostRub ?? null,
    costType: input.costType ?? null,
    proposedTimelineDays: input.proposedTimelineDays ?? null,
    proposedTimelineLabel: input.proposedTimelineLabel ?? null,
    coverLetter: input.coverLetter ?? null,
    clarificationQuestions: input.clarificationQuestions ?? null,
    attachedCaseIds: input.attachedCaseIds,
    status: input.mode === 'clarify_before_estimate' ? 'in_discussion' : 'sent',
    threadId: savedThread.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const savedBid = await repository.saveOrderBid(bid);
  if (!savedThread.bidId) {
    await repository.saveOrderThread({ ...savedThread, bidId: savedBid.id });
  }
  await repository.saveMarketplaceOrder({
    ...order,
    bidsCount: existingBids.length + 1,
    status: order.status === 'open' ? 'in_negotiation' : order.status,
    updatedAt: nowIso,
  });

  recordDomainEvent('matching', 'submit_bid', input.mode);
  return savedBid;
}

export async function updateOrderBidEstimate(
  authHeader: string | undefined,
  bidId: string,
  input: UpdateOrderBidEstimateRequest,
): Promise<OrderBid> {
  const { executor } = await requireExecutor(authHeader);
  const repository = getMatchingRepository();
  const bid = await repository.findOrderBidById(bidId);
  if (!bid) {
    throw bidNotFoundError();
  }
  if (bid.contractorId !== executor.contractorId) {
    throw new AppError('BID_NOT_OWNED', 'Этот отклик принадлежит другому исполнителю', 403);
  }
  if (bid.status === 'withdrawn' || bid.status === 'selected') {
    throw new AppError('BID_NOT_EDITABLE', 'Отклик уже нельзя изменить', 409);
  }

  const updated: OrderBid = {
    ...bid,
    proposedCostRub: input.proposedCostRub,
    costType: input.costType,
    proposedTimelineDays: input.proposedTimelineDays ?? bid.proposedTimelineDays,
    proposedTimelineLabel: input.proposedTimelineLabel,
    coverLetter: input.coverLetter ?? bid.coverLetter,
    status: 'under_review',
    updatedAt: new Date().toISOString(),
  };
  const saved = await repository.saveOrderBid(updated);
  recordDomainEvent('matching', 'update_bid_estimate', 'ok');
  return saved;
}

export async function withdrawOrderBid(
  authHeader: string | undefined,
  bidId: string,
): Promise<OrderBid> {
  const { executor } = await requireExecutor(authHeader);
  const repository = getMatchingRepository();
  const bid = await repository.findOrderBidById(bidId);
  if (!bid) {
    throw bidNotFoundError();
  }
  if (bid.contractorId !== executor.contractorId) {
    throw new AppError('BID_NOT_OWNED', 'Этот отклик принадлежит другому исполнителю', 403);
  }
  const saved = await repository.saveOrderBid({
    ...bid,
    status: 'withdrawn',
    updatedAt: new Date().toISOString(),
  });
  recordDomainEvent('matching', 'withdraw_bid', 'ok');
  return saved;
}

export async function listMyOrderBids(authHeader: string | undefined): Promise<ListMyBidsResponse> {
  const { executor } = await requireExecutor(authHeader);
  const bids = await getMatchingRepository().listOrderBidsByContractorId(executor.contractorId);
  recordDomainEvent('matching', 'list_my_bids', 'ok');
  return { bids };
}

async function ensureExecutorInboxItem(
  proposal: CollaborationProposal,
  executor: ResolvedExecutor,
): Promise<{ metadata: ExecutorProposalInboxMetadata; thread: StoredOrderChatThread }> {
  const repository = getMatchingRepository();
  let metadata = await repository.findExecutorProposalInboxByProposalId(proposal.id);
  let thread = await repository.findOrderThreadByProposalId(proposal.id);

  if (!metadata) {
    const threadId = thread?.id ?? `thread-${randomUUID()}`;
    metadata = {
      proposalId: proposal.id,
      contractorId: proposal.contractorId,
      publicCompanyLabel: 'Заказчик платформы',
      industry: 'Не указана',
      businessProblem: proposal.approvedTzSnapshot.executiveSummary,
      proposedCostRub: proposal.definedBudgetRub,
      proposedTimelineLabel: proposal.desiredTimelineLabel,
      contractorResponseNote: null,
      threadId,
    };
    metadata = await repository.saveExecutorProposalInbox(metadata);
    if (!thread) {
      thread = await repository.saveOrderThread(
        buildThread({
          sessionId: proposal.sessionId,
          orderId: null,
          proposalId: proposal.id,
          bidId: null,
          dealId: null,
          projectTitle: proposal.approvedTzSnapshot.title,
          customerUserId: DEMO_CUSTOMER_USER_ID,
          customerDisplayLabel: metadata.publicCompanyLabel,
          contractorId: proposal.contractorId,
          contractorName: proposal.contractorName,
          contractorOwnerUserId: executor.ownerUserId,
          contextKind: 'collaboration_proposal',
          messages: [],
        }),
      );
    }
  }

  if (!thread) {
    thread = await repository.saveOrderThread(
      buildThread({
        sessionId: proposal.sessionId,
        orderId: null,
        proposalId: proposal.id,
        bidId: null,
        dealId: null,
        projectTitle: proposal.approvedTzSnapshot.title,
        customerUserId: DEMO_CUSTOMER_USER_ID,
        customerDisplayLabel: metadata.publicCompanyLabel,
        contractorId: proposal.contractorId,
        contractorName: proposal.contractorName,
        contractorOwnerUserId: executor.ownerUserId,
        contextKind: 'collaboration_proposal',
        messages: [],
      }),
    );
  }

  return { metadata, thread };
}

function toExecutorProposalInboxItem(
  proposal: CollaborationProposal,
  metadata: ExecutorProposalInboxMetadata,
): ExecutorProposalInboxItem {
  return {
    proposal,
    publicCompanyLabel: metadata.publicCompanyLabel,
    industry: metadata.industry,
    businessProblem: metadata.businessProblem,
    proposedCostRub: metadata.proposedCostRub,
    proposedTimelineLabel: metadata.proposedTimelineLabel,
    contractorResponseNote: metadata.contractorResponseNote,
    threadId: metadata.threadId,
  };
}

export async function listExecutorProposals(
  authHeader: string | undefined,
): Promise<ListExecutorProposalsResponse> {
  const { executor } = await requireExecutor(authHeader);
  const repository = getMatchingRepository();
  const proposals = await repository.listProposalsByContractorId(executor.contractorId);
  const items: ExecutorProposalInboxItem[] = [];

  for (const proposal of proposals) {
    const { metadata } = await ensureExecutorInboxItem(proposal, executor);
    items.push(toExecutorProposalInboxItem(proposal, metadata));
  }

  items.sort((left, right) => right.proposal.updatedAt.localeCompare(left.proposal.updatedAt));
  recordDomainEvent('matching', 'list_executor_proposals', 'ok');
  return { proposals: items };
}

export async function respondToCollaborationProposal(
  authHeader: string | undefined,
  proposalId: string,
  input: RespondCollaborationProposalRequest,
): Promise<ExecutorProposalInboxItem> {
  const { user, executor } = await requireExecutor(authHeader);
  const repository = getMatchingRepository();
  const proposals = await repository.listProposalsByContractorId(executor.contractorId);
  const proposal = proposals.find((item) => item.id === proposalId);
  if (!proposal) {
    throw new AppError('PROPOSAL_NOT_FOUND', 'Предложение сотрудничества не найдено', 404);
  }

  const { metadata, thread } = await ensureExecutorInboxItem(proposal, executor);
  const nowIso = new Date().toISOString();
  const messageParts: string[] = [];
  if (input.message) {
    messageParts.push(input.message);
  }
  if (input.action === 'counter_offer') {
    if (input.proposedCostRub !== null && input.proposedCostRub !== undefined) {
      messageParts.push(`Предлагаемая стоимость: ${formatRub(input.proposedCostRub)} ₽.`);
    }
    if (input.proposedTimelineLabel) {
      messageParts.push(`Предлагаемый срок: ${input.proposedTimelineLabel}.`);
    }
  }

  let updatedThread = thread;
  if (messageParts.length > 0) {
    updatedThread = appendThreadMessage(
      thread,
      buildChatMessage({
        threadId: thread.id,
        senderUserId: user.id,
        senderRole: 'executor',
        senderName: user.fullName,
        body: messageParts.join(' '),
        createdAt: nowIso,
      }),
    );
    await repository.saveOrderThread(updatedThread);
  }

  const nextStatus = input.action === 'decline' ? 'declined' : 'interested';
  const updatedProposal = await repository.updateProposal(proposal.id, { status: nextStatus });
  const updatedMetadata = await repository.saveExecutorProposalInbox({
    ...metadata,
    contractorResponseNote: messageParts.length > 0 ? messageParts.join(' ') : null,
    proposedCostRub:
      input.action === 'counter_offer' && input.proposedCostRub !== undefined
        ? input.proposedCostRub
        : metadata.proposedCostRub,
    proposedTimelineLabel:
      input.action === 'counter_offer' && input.proposedTimelineLabel !== undefined
        ? input.proposedTimelineLabel
        : metadata.proposedTimelineLabel,
  });

  recordDomainEvent('matching', 'respond_proposal', input.action);
  return toExecutorProposalInboxItem(updatedProposal, updatedMetadata);
}

export async function decideOrderBid(
  authHeader: string | undefined,
  sessionId: string,
  bidId: string,
  input: CustomerDecideBidRequest,
): Promise<OrderBid> {
  const user = await requireAnyRole(authHeader, ['customer']);
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  if (session.businessProfileId !== workspace.profile.id) {
    throw new AppError('SESSION_ACCESS_DENIED', 'Сессия принадлежит другому заказчику', 403);
  }

  const repository = getMatchingRepository();
  const bid = await repository.findOrderBidById(bidId);
  if (!bid || bid.sessionId !== session.id) {
    throw bidNotFoundError();
  }
  const order = await repository.findMarketplaceOrderById(bid.orderId);
  if (!order || order.createdByUserId !== user.id) {
    throw orderNotFoundError();
  }

  const nowIso = new Date().toISOString();
  const savedBid = await repository.saveOrderBid({
    ...bid,
    status: input.decision,
    updatedAt: nowIso,
  });

  if (input.decision === 'selected') {
    await repository.saveMarketplaceOrder({
      ...order,
      status: 'contractor_selected',
      updatedAt: nowIso,
    });
  } else if (input.decision === 'in_discussion' && order.status === 'open') {
    await repository.saveMarketplaceOrder({
      ...order,
      status: 'in_negotiation',
      updatedAt: nowIso,
    });
  }

  if (input.message?.trim()) {
    const thread = await repository.findOrderThreadByBidId(bid.id);
    if (thread) {
      await repository.saveOrderThread(
        appendThreadMessage(
          thread,
          buildChatMessage({
            threadId: thread.id,
            senderUserId: user.id,
            senderRole: 'customer',
            senderName: user.fullName,
            body: input.message.trim(),
            createdAt: nowIso,
          }),
        ),
      );
    }
  }

  recordDomainEvent('matching', 'decide_bid', input.decision);
  return savedBid;
}

export async function listOrderThreads(
  authHeader: string | undefined,
): Promise<ListOrderChatThreadsResponse> {
  const user = await requireAnyRole(authHeader, ['customer', 'executor', 'curator']);
  const repository = getMatchingRepository();
  const allThreads = await repository.listOrderThreads();

  let threads: StoredOrderChatThread[];
  if (user.role === 'customer') {
    threads = allThreads.filter((thread) => thread.customerUserId === user.id);
  } else if (user.role === 'curator') {
    threads = allThreads;
  } else {
    const executor = await resolveExecutorContext(user);
    threads = allThreads.filter(
      (thread) =>
        thread.contractorOwnerUserId === user.id ||
        (thread.contractorOwnerUserId === null && thread.contractorId === executor.contractorId),
    );
  }

  recordDomainEvent('matching', 'list_threads', 'ok');
  return {
    threads: threads
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map(toPublicThread),
  };
}

function canAccessThread(
  thread: StoredOrderChatThread,
  user: AuthUser,
  executor: ResolvedExecutor | null,
): boolean {
  if (user.role === 'curator') {
    return true;
  }
  if (user.role === 'customer') {
    return thread.customerUserId === user.id;
  }
  if (user.role === 'executor' && executor) {
    return (
      thread.contractorOwnerUserId === user.id ||
      (thread.contractorOwnerUserId === null && thread.contractorId === executor.contractorId)
    );
  }
  return false;
}

export async function sendOrderThreadMessage(
  authHeader: string | undefined,
  threadId: string,
  input: SendOrderChatMessageRequest,
): Promise<OrderChatThread> {
  const user = await requireAnyRole(authHeader, ['customer', 'executor', 'curator']);
  const repository = getMatchingRepository();
  const thread = await repository.findOrderThreadById(threadId);
  if (!thread) {
    throw threadNotFoundError();
  }
  const executor = user.role === 'executor' ? await resolveExecutorContext(user) : null;
  if (!canAccessThread(thread, user, executor)) {
    throw new AppError('THREAD_ACCESS_DENIED', 'Нет доступа к этой переписке', 403);
  }

  const senderRole: OrderChatMessage['senderRole'] =
    user.role === 'customer' ? 'customer' : user.role === 'curator' ? 'curator' : 'executor';
  const updated = appendThreadMessage(
    thread,
    buildChatMessage({
      threadId: thread.id,
      senderUserId: user.id,
      senderRole,
      senderName: user.fullName,
      body: input.body,
      createdAt: new Date().toISOString(),
    }),
  );
  const saved = await repository.saveOrderThread(updated);
  recordDomainEvent('matching', 'send_thread_message', senderRole);
  return toPublicThread(saved);
}

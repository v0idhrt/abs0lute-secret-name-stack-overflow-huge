import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import { emitMatchingInvalidation } from '@api/core/matching-invalidation';
import { recordDomainEvent } from '@api/core/metrics';
import { objectStorage } from '@api/core/storage';
import {
  downloadCustomerAttachment,
  putCustomerAttachment,
} from '@api/core/storage/customer-attachment';
import { appendMyReadNotificationIds, getCurrentUserFromHeader } from '@api/modules/auth';
import {
  getCustomerWorkspaceForDiagnostic,
  getCustomerWorkspaceSnapshotByUserId,
} from '@api/modules/business-profile';
import { listProjectCollaborationEvents } from '@api/modules/collaboration';
import {
  findContractorFullProfileById,
  findContractorFullProfileByOwnerUserId,
  findPublicContractorById,
  listAllContractorFullProfiles,
  listPublicVerifiedContractors,
} from '@api/modules/contractor';
import { listProjectDeals } from '@api/modules/deals';
import {
  findDiagnosticSessionTzInfo,
  getMyDiagnosticSession,
  listMyDiagnosticSessions,
} from '@api/modules/diagnostic';
import {
  assertNoCounterpartySelfDealing,
  checkCounterpartySelfDealing,
} from '@api/modules/organizations';
import {
  AI_SUITABILITY_VERDICT_LABELS,
  type AllowedDealFormat,
  type AuthUser,
  type CatalogueSortBy,
  COLLABORATION_PROPOSAL_STATUS_LABELS,
  CONTRACTOR_AVAILABILITY_LABELS,
  CONTRACTOR_ORGANIZATION_FORMAT_LABELS,
  CONTRACTOR_VERIFICATION_LABELS,
  CONTRACTOR_WORK_FORMAT_LABELS,
  CORE_MATCHER_EMBEDDING_DIM,
  type CollaborationProposal,
  type CollaborationProposalTzSnapshot,
  type ContractorCaseStudy,
  type ContractorCatalogueQuery,
  type ContractorFullProfile,
  type ContractorProfileDetailResponse,
  type ContractorSummary,
  type ContractorVerificationLifecycleStatus,
  type ContractorVerificationStatus,
  type CustomerDecideBidRequest,
  type CustomerNotification,
  type CustomerProjectMarketplaceState,
  computeNeutralCatalogueRotationHash,
  DEFAULT_CUSTOMER_PREFERENCES,
  DESIRED_TIMELINE_LABELS,
  type DemoEvaluateMatchingRequest,
  type DemoEvaluateMatchingResponse,
  type DemoResponseQuota,
  type DesiredTimeline,
  type DiagnosticFinalResult,
  type DiagnosticSession,
  type EstimatedBudgetRange,
  EXTERNAL_DEAL_STATUS_LABELS,
  type ExecutorProposalInboxItem,
  type FullTzAccessMode,
  type GrantFullTzAccessRequest,
  type LaunchFastTrackCollaborationRequest,
  type LaunchFastTrackCollaborationResponse,
  type ListCollaborationProposalsResponse,
  type ListContractorCatalogueResponse,
  type ListExecutorProposalsResponse,
  type ListMarketplaceOrdersResponse,
  type ListMyBidsResponse,
  type ListOrderChatThreadsResponse,
  type ListPublicContractorCasesResponse,
  type ManualInviteCompatibilityResponse,
  type MarketplaceOrder,
  type MarketplaceOrdersFilterQuery,
  type MatchedContractorItem,
  type MatchingCandidate,
  type MatchingRun,
  type MatchingRunDetailResponse,
  matchDictionaryTermOrSynonym,
  ORDER_BID_STATUS_LABELS,
  type OrderBid,
  type OrderBidCostType,
  type OrderBudgetMode,
  type OrderChatMessage,
  type OrderChatThread,
  type OrderPublicationLifecycle,
  type OrderTimelineMode,
  type ProjectMatchingResponse,
  type ProjectShortBrief,
  type PublicPortfolioCaseDetail,
  type PublishMarketplaceOrderRequest,
  type ReputationSnapshot,
  type RespondCollaborationProposalRequest,
  SAFE_DEAL_STATUS_LABELS,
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
  type TriggerProjectMatchingRequest,
  type UpdateMarketplaceOrderLifecycleRequest,
  type UpdateOrderBidEstimateRequest,
  type WithdrawCollaborationProposalRequest,
} from '@app/shared';
import { hasContractorFullTzAccess } from './collaboration-bridge';
import { activeBid, evaluateCatalogue, rankingScore } from './core-matcher-bridge';
import {
  buildEngineContractorRecord,
  buildMatchedContractorItemFromCandidate,
  buildPublicPortfolioCaseDetail,
  buildSanitizedContractorPublicText,
  checkManualInviteCompatibility,
  detectMatchingRunStaleness,
  type EngineContractorRecord,
  reprojectCandidateWithLiveNda,
  runIntelligentMatchingEngine,
} from './matching.engine';
import {
  getMatchingRepository,
  type MatchingRunWithCandidates,
  type StoredOrderChatThread,
  toPublicThread,
} from './matching.repository';
import type { ExecutorProposalInboxMetadata } from './matching.schema';
import {
  DEFAULT_CONTRACTORS,
  DEMO_CONTRACTOR_OWNER_USER_IDS,
  DEMO_CUSTOMER_USER_ID,
} from './matching.seed';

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
const DEMO_RESPONSE_QUOTA_TOTAL = 10;
const DEMO_RESPONSE_QUOTA_LABEL =
  'Базовый пакет исполнителя: 10 откликов (ответы на приглашения бесплатны)';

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

function queryMatchesHaystack(haystack: string, query: string): boolean {
  const normalizedHaystack = normalize(haystack);
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) {
    return true;
  }
  if (normalizedHaystack.includes(normalizedQuery)) {
    return true;
  }
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) {
    return true;
  }
  const haystackTokens = tokenize(haystack);
  return queryTokens.every((token) => {
    if (normalizedHaystack.includes(token)) {
      return true;
    }
    if (/\d/.test(token) || token.length < 4) {
      return false;
    }
    const prefixLen = Math.min(Math.max(4, token.length - 2), 8);
    const prefix = token.slice(0, prefixLen);
    return haystackTokens.some((hToken) => hToken.startsWith(prefix));
  });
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

function genericMatchArguments(contractor: ContractorSummary): string[] {
  const args = [
    `Специализация: ${contractor.headline}.`,
    `Ключевые компетенции: ${contractor.competencies.slice(0, 4).join(', ')}.`,
  ];
  const snapshot = contractor.reputationSnapshot;
  if (snapshot) {
    const verifiedCases = snapshot.professional.verifiedCompletedCommercialCasesCount;
    if (verifiedCases > 0) {
      args.push(`Подтверждённых завершённых коммерческих кейсов: ${verifiedCases}.`);
    }
    if (snapshot.transactional.hasPlatformSafeDealHistory) {
      args.push(
        `Безопасные сделки: ${snapshot.transactional.completedSafeDealsCount} завершено, работы приняты — ${snapshot.transactional.acceptedWorks.formatted}.`,
      );
    } else {
      args.push(snapshot.transactional.emptyHistoryLabel);
    }
  } else {
    const verifiedResult = contractor.verifiedResultsSummary[0];
    if (verifiedResult) {
      args.push(`Подтверждённый результат: ${verifiedResult}.`);
    }
  }
  const availabilityStatus = contractor.availability?.status ?? 'unspecified';
  args.push(
    `Статус «${CONTRACTOR_VERIFICATION_LABELS[contractor.verificationStatus]}», доступность: ${CONTRACTOR_AVAILABILITY_LABELS[availabilityStatus]}.`,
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

function placeholderSummaryFromFullProfile(profile: ContractorFullProfile): ContractorSummary {
  const company = profile.organizationFormat === 'company';
  const team = profile.organizationFormat === 'team';
  return {
    id: profile.id,
    name: profile.displayName,
    headline: profile.headline,
    organizationType: company ? 'studio' : team ? 'mentor_team' : 'specialist',
    organizationFormat: profile.organizationFormat,
    description: profile.shortDescription,
    city: profile.city,
    workFormat: profile.workFormat,
    competencies: Array.from(new Set([...profile.services, ...profile.solutionTypes])),
    services: profile.services,
    solutionTypes: profile.solutionTypes,
    industries: profile.industries,
    businessProcesses: profile.businessProcesses ?? [],
    supportedApproaches: profile.supportedApproaches,
    systemsStack: profile.technologies,
    verifiedResultsSummary: [],
    reputationScore: Math.round(profile.professionalReputation.score / 2) / 10,
    completedPilotsCount: profile.transactionalReputation.completedSafeDealsCount,
    verificationStatus: company
      ? 'verified_company'
      : team
        ? 'mentor_curated_team'
        : 'verified_specialist',
    professionalReputation: profile.professionalReputation,
    transactionalReputation: profile.transactionalReputation,
    availability: profile.availability,
    minBudgetRub: profile.minBudgetRub,
    typicalBudgetRangeLabel: profile.typicalBudgetRangeLabel,
    typicalTimelineLabel: profile.typicalTimelineLabel,
    cases: [],
  };
}

async function loadMergedEngineContractors(): Promise<EngineContractorRecord[]> {
  const repository = getMatchingRepository();
  const [seedCatalogue, publicContractors, fullProfiles] = await Promise.all([
    repository.listContractors(),
    listPublicVerifiedContractors(),
    listAllContractorFullProfiles(),
  ]);

  const fullById = new Map(fullProfiles.map((profile) => [profile.id, profile]));
  const summaryById = new Map<string, ContractorSummary>();
  for (const contractor of seedCatalogue) {
    summaryById.set(contractor.id, contractor);
  }
  for (const contractor of publicContractors) {
    summaryById.set(contractor.id, contractor);
  }

  const allIds = new Set<string>([...summaryById.keys(), ...fullById.keys()]);
  const records: EngineContractorRecord[] = [];
  for (const id of allIds) {
    const fullProfile = fullById.get(id) ?? null;
    const baseSummary =
      summaryById.get(id) ?? (fullProfile ? placeholderSummaryFromFullProfile(fullProfile) : null);
    if (!baseSummary) {
      continue;
    }
    records.push(buildEngineContractorRecord(baseSummary, fullProfile));
  }
  return records;
}

function isPubliclyAdmittedContractor(record: EngineContractorRecord): boolean {
  return (
    record.lifecycleStatus === 'approved' &&
    !record.reputationSnapshot.transactional.hasActiveBlockingRestriction
  );
}

function splitMultiParam(single?: string, multi?: string): string[] {
  const raw: string[] = [];
  if (single?.trim()) {
    raw.push(single.trim());
  }
  if (multi?.trim()) {
    for (const part of multi.split(',')) {
      const trimmed = part.trim();
      if (trimmed) {
        raw.push(trimmed);
      }
    }
  }
  return Array.from(new Set(raw));
}

function resolveOrganizationFormat(
  contractor: ContractorSummary,
): 'individual' | 'team' | 'company' {
  if (contractor.organizationFormat) {
    return contractor.organizationFormat;
  }
  if (contractor.organizationType === 'studio') {
    return 'company';
  }
  if (contractor.organizationType === 'mentor_team') {
    return 'team';
  }
  return 'individual';
}

function computeCatalogueQueryScore(contractor: ContractorSummary, query: string): number {
  const normQ = normalize(query);
  if (!normQ) {
    return 0;
  }
  const titleText = `${contractor.name} ${contractor.headline}`;
  const skillsText = [
    ...contractor.services,
    ...(contractor.solutionTypes ?? []),
    ...contractor.competencies,
    ...contractor.systemsStack,
    ...(contractor.businessProcesses ?? []),
  ].join(' ');
  const casesText = contractor.cases
    .map(
      (c) => `${c.title} ${c.problemSolved} ${c.solutionDelivered} ${c.systemsInvolved.join(' ')}`,
    )
    .join(' ');
  const tokens = tokenize(query);
  let score = 0;
  if (normalize(titleText).includes(normQ)) score += 40;
  if (normalize(skillsText).includes(normQ)) score += 30;
  if (normalize(casesText).includes(normQ)) score += 20;
  for (const token of tokens) {
    if (normalize(titleText).includes(token)) score += 8;
    if (normalize(skillsText).includes(token)) score += 6;
    if (normalize(casesText).includes(token)) score += 4;
  }
  return score;
}

function matchesContractorCatalogueQuery(
  record: EngineContractorRecord,
  query: ContractorCatalogueQuery,
): { matched: boolean; budgetNeedsClarification: boolean; queryScore: number } {
  const contractor = record.summary;
  const snapshot = record.reputationSnapshot;
  if (
    query.skill &&
    !contractor.competencies.some((skill) => textMatches(skill, query.skill ?? ''))
  ) {
    return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
  }
  const lead = contractor.matcherProfileMeta?.typicalLeadDays;
  if (query.weeks !== undefined && (!lead || lead > query.weeks * 7)) {
    return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
  }

  let queryScore = 0;
  if (query.q?.trim()) {
    const haystack = buildSanitizedContractorPublicText(contractor);
    if (!queryMatchesHaystack(haystack, query.q)) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
    queryScore = computeCatalogueQueryScore(contractor, query.q);
  }

  const industries = splitMultiParam(query.industry, query.industries);
  if (industries.length > 0) {
    const industryMatched = industries.some(
      (ind) =>
        contractor.industries.some((value) => textMatches(value, ind)) ||
        contractor.cases.some((caseStudy) => textMatches(caseStudy.clientIndustry, ind)),
    );
    if (!industryMatched) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  const services = splitMultiParam(query.service, query.services);
  if (services.length > 0) {
    const serviceMatched = services.some(
      (srv) =>
        contractor.services.some(
          (value) => textMatches(value, srv) || matchDictionaryTermOrSynonym(value, srv),
        ) ||
        contractor.competencies.some(
          (value) => textMatches(value, srv) || matchDictionaryTermOrSynonym(value, srv),
        ) ||
        contractor.cases.some((c) =>
          (c.servicesProvided ?? []).some(
            (value) => textMatches(value, srv) || matchDictionaryTermOrSynonym(value, srv),
          ),
        ),
    );
    if (!serviceMatched) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  const solutionTypes = splitMultiParam(query.solutionType, query.solutionTypes);
  if (solutionTypes.length > 0) {
    const solutionCandidates = [
      ...(contractor.solutionTypes ?? []),
      ...contractor.supportedApproaches,
      ...contractor.supportedApproaches.map((approach) => SOLUTION_APPROACH_LABELS[approach]),
      ...contractor.cases.flatMap((c) => c.solutionTypes ?? []),
    ];
    const solutionMatched = solutionTypes.some((st) =>
      solutionCandidates.some(
        (candidate) => textMatches(candidate, st) || matchDictionaryTermOrSynonym(candidate, st),
      ),
    );
    if (!solutionMatched) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  const technologies = splitMultiParam(query.technology, query.technologies);
  if (technologies.length > 0) {
    const techCandidates = [
      ...contractor.systemsStack,
      ...contractor.competencies,
      ...contractor.cases.flatMap((caseStudy) => caseStudy.systemsInvolved),
    ];
    const techMatched = technologies.some((tech) => {
      const aliases = [tech, ...(SYSTEM_CATEGORY_ALIASES[tech.toLowerCase()] ?? [])];
      return aliases.some((alias) =>
        techCandidates.some((candidate) => textMatches(candidate, alias)),
      );
    });
    if (!techMatched) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  const businessProcesses = splitMultiParam(undefined, query.businessProcesses);
  if (businessProcesses.length > 0) {
    const procCandidates = [
      ...(contractor.businessProcesses ?? []),
      ...contractor.cases.flatMap((c) => c.businessProcesses ?? []),
      ...contractor.cases.map((c) => `${c.problemSolved} ${c.solutionDelivered}`),
    ];
    const procMatched = businessProcesses.some((bp) =>
      procCandidates.some((candidate) => matchDictionaryTermOrSynonym(candidate, bp)),
    );
    if (!procMatched) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  const orgFormats = splitMultiParam(undefined, query.organizationFormats);
  if (orgFormats.length > 0) {
    const actualFormat = resolveOrganizationFormat(contractor);
    if (!orgFormats.includes(actualFormat)) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  const availabilityStatuses = splitMultiParam(undefined, query.availabilityStatuses);
  if (availabilityStatuses.length > 0) {
    const actualAvailability = contractor.availability?.status ?? 'unspecified';
    if (!availabilityStatuses.includes(actualAvailability)) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  if (query.workFormat) {
    const effectiveWorkFormat = contractor.workFormat ?? 'remote';
    if (effectiveWorkFormat !== query.workFormat) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  if (query.city?.trim()) {
    if (!textMatches(contractor.city, query.city)) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  let budgetNeedsClarification = false;
  if (query.projectBudgetRub !== undefined) {
    const minBudget = contractor.minBudgetRub ?? null;
    if (minBudget === null) {
      budgetNeedsClarification = true;
    } else if (minBudget > query.projectBudgetRub) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  if (query.hasVerifiedCases === true) {
    if (snapshot.professional.verifiedCompletedCommercialCasesCount === 0) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  if (query.hasSafeDeals === true) {
    if (snapshot.transactional.completedSafeDealsCount === 0) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  if (query.hasVerifiedMetrics === true) {
    if (
      snapshot.totalVerifiedResultsCount === 0 &&
      snapshot.verifiedImplementationResults.length === 0
    ) {
      return { matched: false, budgetNeedsClarification: false, queryScore: 0 };
    }
  }

  return { matched: true, budgetNeedsClarification, queryScore };
}

async function resolveOptionalUser(authHeader: string | undefined): Promise<AuthUser | null> {
  if (!authHeader?.trim()) {
    return null;
  }
  return getCurrentUserFromHeader(authHeader);
}

function projectRunWithLiveContractors(
  stored: MatchingRunWithCandidates,
  liveContractorsById: ReadonlyMap<string, EngineContractorRecord>,
  proposalsByContractorId: ReadonlyMap<string, CollaborationProposal>,
): MatchingRunDetailResponse {
  const projectedCandidates: MatchingCandidate[] = [];
  const cleanPrimary: Array<{ candidate: MatchingCandidate; contractor: EngineContractorRecord }> =
    [];
  const cleanConditional: Array<{
    candidate: MatchingCandidate;
    contractor: EngineContractorRecord;
  }> = [];
  const riskSeparated: Array<{ candidate: MatchingCandidate; contractor: EngineContractorRecord }> =
    [];

  for (const rawCandidate of stored.candidates) {
    const live = liveContractorsById.get(rawCandidate.contractorId) ?? null;
    const projected = reprojectCandidateWithLiveNda(rawCandidate, live);
    projectedCandidates.push(projected);

    if (!live || !isPubliclyAdmittedContractor(live)) {
      continue;
    }
    if (projected.category === 'INELIGIBLE' || projected.category === 'NO_RELEVANT_EVIDENCE') {
      continue;
    }

    if (projected.hasRiskWarningSeparation) {
      riskSeparated.push({ candidate: projected, contractor: live });
    } else if (projected.category === 'HIGH_RELEVANCE' || projected.category === 'SUITABLE') {
      cleanPrimary.push({ candidate: projected, contractor: live });
    } else if (projected.category === 'NEEDS_CLARIFICATION') {
      cleanConditional.push({ candidate: projected, contractor: live });
    }
  }

  const byRank = (a: { candidate: MatchingCandidate }, b: { candidate: MatchingCandidate }) =>
    (a.candidate.rankPosition ?? Number.MAX_SAFE_INTEGER) -
    (b.candidate.rankPosition ?? Number.MAX_SAFE_INTEGER);

  cleanPrimary.sort(byRank);
  cleanConditional.sort(byRank);
  riskSeparated.sort(byRank);

  const toItems = (
    list: Array<{ candidate: MatchingCandidate; contractor: EngineContractorRecord }>,
    startRank: number,
  ): MatchedContractorItem[] =>
    list.map(({ candidate, contractor }, idx) => {
      const monotonicScore = Math.max(1, 98 - (startRank + idx) * 2);
      return buildMatchedContractorItemFromCandidate(
        candidate,
        contractor,
        proposalsByContractorId.get(contractor.id) ?? null,
        monotonicScore,
      );
    });

  const topPool = cleanPrimary.slice(0, 3);
  const otherPool = cleanPrimary.slice(3);

  const topRecommendations = toItems(topPool, 0);
  const otherSuitableCandidates = toItems(otherPool, topPool.length);
  const conditionalCandidates = toItems(cleanConditional, cleanPrimary.length);
  const riskSeparatedCandidates = toItems(
    riskSeparated,
    cleanPrimary.length + cleanConditional.length,
  );

  return {
    run: stored.run,
    candidates: projectedCandidates,
    topRecommendations,
    otherSuitableCandidates,
    conditionalCandidates,
    riskSeparatedCandidates,
  };
}

async function excludeSelfDealingCandidates(
  candidates: MatchingCandidate[],
  customer: {
    userId: string;
    businessProfileId: string;
    organizationId: string | null;
    inn: string | null;
  },
): Promise<void> {
  await Promise.all(
    candidates.map(async (candidate) => {
      const profile = await findContractorFullProfileById(candidate.contractorId);
      const conflict = await checkCounterpartySelfDealing({
        customer,
        contractor: {
          contractorId: candidate.contractorId,
          ownerUserId: profile?.ownerUserId ?? getContractorOwnerUserId(candidate.contractorId),
          organizationId: profile?.organizationId ?? null,
          inn: profile?.legalProfile.inn ?? null,
        },
      });
      if (!conflict.hasConflict) {
        return;
      }
      candidate.category = 'INELIGIBLE';
      candidate.rankPosition = null;
      candidate.hasRiskWarningSeparation = false;
      candidate.exclusionReasons = [...conflict.messages, ...candidate.exclusionReasons];
    }),
  );
}

export async function evaluateMatchingPreview(
  request: DemoEvaluateMatchingRequest,
): Promise<DemoEvaluateMatchingResponse> {
  try {
    const { task } = request;
    if (
      task.embedding &&
      (task.embedding.length !== CORE_MATCHER_EMBEDDING_DIM || !task.embedding.some(Boolean))
    )
      throw new AppError('VALIDATION_ERROR', 'Ожидается ненулевой вектор из 384 чисел.');
    if (task.budget_hard && task.budget_rub == null)
      throw new AppError('VALIDATION_ERROR', 'Для budget_hard укажите budget_rub.');
    if (task.deadline_hard && task.deadline_days == null)
      throw new AppError('VALIDATION_ERROR', 'Для deadline_hard укажите deadline_days.');
    const result = await evaluateCatalogue(request, DEFAULT_CONTRACTORS);
    recordDomainEvent('matching', 'evaluate_preview', 'ok');
    return result;
  } catch (error) {
    recordDomainEvent('matching', 'evaluate_preview', 'error');
    throw error;
  }
}

export async function triggerProjectMatching(
  authHeader: string | undefined,
  sessionId: string,
  input: TriggerProjectMatchingRequest = {},
): Promise<MatchingRunDetailResponse> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const repository = getMatchingRepository();

  const [engineContractors, existingOrder, proposals, bids] = await Promise.all([
    loadMergedEngineContractors(),
    repository.findMarketplaceOrderBySessionId(session.id),
    repository.listProposalsBySessionId(workspace.profile.id, session.id),
    repository.listOrderBidsBySessionId(session.id),
  ]);
  const liveById = new Map(engineContractors.map((c) => [c.id, c]));
  const proposalsByContractorId = new Map(proposals.map((p) => [p.contractorId, p]));

  if (!input.forceRecalculate) {
    const existing = await repository.findLatestMatchingRunByProjectId(session.id);
    if (existing && existing.run.status === 'COMPLETED') {
      const staleReason = detectMatchingRunStaleness(
        existing.run,
        existing.candidates,
        approvedTz.version,
        liveById,
      );
      const quotesChanged = [...bids, ...proposals].some(
        (quote) => Date.parse(quote.updatedAt) > Date.parse(existing.run.createdAt),
      );
      if (!staleReason && !quotesChanged) {
        recordDomainEvent('matching', 'trigger_project_matching', 'cached');
        return projectRunWithLiveContractors(existing, liveById, proposalsByContractorId);
      }
      await repository.markMatchingRunOutdatedById(
        existing.run.id,
        staleReason ?? 'Изменились условия откликов.',
      );
    }
  }

  const rotationKey = input.rotationSeed?.trim() || randomUUID();
  const output = await runIntelligentMatchingEngine({
    profile: workspace.profile,
    bids,
    caseEmbeddings: await repository.listCaseEmbeddings(),
    session,
    result,
    approvedTz,
    industry: workspace.profile.industry.value,
    systems: workspace.systems,
    existingOrder,
    existingProposals: proposals,
    contractors: engineContractors,
    initiatedBy: user.id,
    rotationKey,
  });

  await excludeSelfDealingCandidates(output.candidates, {
    userId: user.id,
    businessProfileId: workspace.profile.id,
    organizationId: workspace.profile.organizationId ?? null,
    inn: workspace.profile.inn,
  });

  const saved = await repository.saveMatchingRunWithCandidates(output.run, output.candidates);
  recordDomainEvent('matching', 'trigger_project_matching', 'ok');
  return projectRunWithLiveContractors(saved, liveById, proposalsByContractorId);
}

export async function getLatestProjectMatchingRun(
  authHeader: string | undefined,
  sessionId: string,
): Promise<MatchingRunDetailResponse> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const repository = getMatchingRepository();

  const existing = await repository.findLatestMatchingRunByProjectId(session.id);
  if (!existing) {
    return triggerProjectMatching(authHeader, sessionId, {});
  }

  const [engineContractors, proposals] = await Promise.all([
    loadMergedEngineContractors(),
    repository.listProposalsBySessionId(workspace.profile.id, session.id),
  ]);
  const liveById = new Map(engineContractors.map((c) => [c.id, c]));
  const proposalsByContractorId = new Map(proposals.map((p) => [p.contractorId, p]));

  let currentRun: MatchingRun = existing.run;
  if (currentRun.status === 'COMPLETED') {
    const staleReason = detectMatchingRunStaleness(
      currentRun,
      existing.candidates,
      approvedTz.version,
      liveById,
    );
    if (staleReason) {
      currentRun = (await repository.markMatchingRunOutdatedById(currentRun.id, staleReason)) ?? {
        ...currentRun,
        status: 'OUTDATED',
        outdatedReason: staleReason,
      };
    }
  }

  recordDomainEvent('matching', 'get_latest_matching_run', 'ok');
  return projectRunWithLiveContractors(
    { run: currentRun, candidates: existing.candidates },
    liveById,
    proposalsByContractorId,
  );
}

export async function getMatchingRunById(
  authHeader: string | undefined,
  runId: string,
): Promise<MatchingRunDetailResponse> {
  const user = await requireAnyRole(authHeader, ['customer', 'curator', 'manager']);
  const repository = getMatchingRepository();
  const stored = await repository.findMatchingRunById(runId);
  if (!stored) {
    throw new AppError('MATCHING_RUN_NOT_FOUND', 'Запуск подбора подрядчиков не найден', 404);
  }

  let currentTzVersion = stored.run.specificationVersionNumber;
  let proposalsByContractorId = new Map<string, CollaborationProposal>();

  if (user.role === 'customer') {
    const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
    const session = await getMyDiagnosticSession(authHeader, stored.run.projectId);
    if (session.businessProfileId !== workspace.profile.id) {
      throw new AppError(
        'SESSION_ACCESS_DENIED',
        'Запуск подбора принадлежит другому заказчику',
        403,
      );
    }
    if (session.result) {
      currentTzVersion = buildApprovedTechnicalSpec(session, session.result).version;
    }
    const proposals = await repository.listProposalsBySessionId(workspace.profile.id, session.id);
    proposalsByContractorId = new Map(proposals.map((p) => [p.contractorId, p]));
  }

  const engineContractors = await loadMergedEngineContractors();
  const liveById = new Map(engineContractors.map((c) => [c.id, c]));

  let currentRun: MatchingRun = stored.run;
  if (currentRun.status === 'COMPLETED') {
    const staleReason = detectMatchingRunStaleness(
      currentRun,
      stored.candidates,
      currentTzVersion,
      liveById,
    );
    if (staleReason) {
      currentRun = (await repository.markMatchingRunOutdatedById(currentRun.id, staleReason)) ?? {
        ...currentRun,
        status: 'OUTDATED',
        outdatedReason: staleReason,
      };
    }
  }

  recordDomainEvent('matching', 'get_matching_run', 'ok');
  return projectRunWithLiveContractors(
    { run: currentRun, candidates: stored.candidates },
    liveById,
    proposalsByContractorId,
  );
}

export async function listContractorCatalogue(
  authHeader: string | undefined,
  query: ContractorCatalogueQuery,
): Promise<ListContractorCatalogueResponse> {
  const user = await resolveOptionalUser(authHeader);
  const allRecords = await loadMergedEngineContractors();
  if (query.favoriteOnly && user?.role !== 'customer') {
    throw new AppError('FORBIDDEN_ROLE', 'Избранное доступно заказчикам', 403);
  }
  const favorites =
    user?.role === 'customer' ? user.customerProfile.preferences?.favoriteContractorIds : undefined;
  const admittedRecords = allRecords.filter(
    (record) =>
      isPubliclyAdmittedContractor(record) &&
      (!query.favoriteOnly || favorites?.includes(record.id)),
  );

  const matchedEntries = admittedRecords
    .map((record) => ({
      record,
      filterResult: matchesContractorCatalogueQuery(record, query),
    }))
    .filter((entry) => entry.filterResult.matched);

  const sessionItemsByContractorId = new Map<string, MatchedContractorItem>();
  let hasSessionContext = false;

  if (query.sessionId && user?.role === 'customer') {
    try {
      const runDetail = await getLatestProjectMatchingRun(authHeader, query.sessionId);
      const allSessionItems = [
        ...runDetail.topRecommendations,
        ...runDetail.otherSuitableCandidates,
        ...runDetail.conditionalCandidates,
        ...runDetail.riskSeparatedCandidates,
      ];
      for (const item of allSessionItems) {
        sessionItemsByContractorId.set(item.contractor.id, item);
      }
      hasSessionContext = true;
    } catch {
      // Non-owner or incomplete diagnostic session: fall back to general catalogue
    }
  }

  const rotationSeed = query.rotationSeed?.trim() || new Date().toISOString().slice(0, 10);
  const hasSearchQuery = Boolean(query.q?.trim());
  const appliedSortBy: CatalogueSortBy =
    query.sortBy ?? (hasSearchQuery || hasSessionContext ? 'relevance' : 'neutral_rotation');

  const unsortedEntries = matchedEntries.map(({ record, filterResult }) => {
    const sessionItem = sessionItemsByContractorId.get(record.id);
    if (sessionItem) {
      return {
        item: {
          ...sessionItem,
          budgetNeedsClarification:
            filterResult.budgetNeedsClarification || sessionItem.budgetNeedsClarification,
        },
        queryScore: filterResult.queryScore,
        rotationHash: computeNeutralCatalogueRotationHash(record.id, rotationSeed),
      };
    }
    const baseItem: MatchedContractorItem = {
      contractor: record.summary,
      relevanceScore: hasSearchQuery ? Math.max(1, Math.min(100, filterResult.queryScore)) : 50,
      matchArguments: genericMatchArguments(record.summary),
      relevantCases: record.summary.cases.slice(0, 3),
      budgetNeedsClarification: filterResult.budgetNeedsClarification,
      riskWarnings: record.reputationSnapshot.transactional.publicRiskWarnings,
      hasRiskWarningSeparation:
        record.reputationSnapshot.transactional.publicRiskWarnings.length > 0,
      existingProposalId: null,
      existingProposalStatus: null,
    };
    return {
      item: baseItem,
      queryScore: filterResult.queryScore,
      rotationHash: computeNeutralCatalogueRotationHash(record.id, rotationSeed),
    };
  });

  unsortedEntries.sort((left, right) => {
    if (appliedSortBy === 'name') {
      return left.item.contractor.name.localeCompare(right.item.contractor.name, 'ru');
    }
    if (appliedSortBy === 'neutral_rotation') {
      return left.rotationHash.localeCompare(right.rotationHash);
    }
    // 'relevance'
    if (hasSessionContext) {
      const leftRank = left.item.rankPosition ?? Number.MAX_SAFE_INTEGER;
      const rightRank = right.item.rankPosition ?? Number.MAX_SAFE_INTEGER;
      if (leftRank !== rightRank) {
        return leftRank - rightRank;
      }
      if (left.item.relevanceScore !== right.item.relevanceScore) {
        return right.item.relevanceScore - left.item.relevanceScore;
      }
    }
    if (hasSearchQuery && left.queryScore !== right.queryScore) {
      return right.queryScore - left.queryScore;
    }
    return left.rotationHash.localeCompare(right.rotationHash);
  });

  const totalCount = unsortedEntries.length;
  let finalEntries = unsortedEntries;
  if (query.page !== undefined || query.pageSize !== undefined) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const start = (page - 1) * pageSize;
    finalEntries = unsortedEntries.slice(start, start + pageSize);
  }

  recordDomainEvent('matching', 'list_contractor_catalogue', 'ok');
  return {
    contractors: finalEntries.map((entry) => entry.item),
    totalCount,
    rotationSeed,
    appliedSortBy,
  };
}

export async function getProjectMatching(
  authHeader: string | undefined,
  sessionId: string,
): Promise<ProjectMatchingResponse> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const repository = getMatchingRepository();

  const [runDetail, proposals] = await Promise.all([
    getLatestProjectMatchingRun(authHeader, sessionId),
    repository.listProposalsBySessionId(workspace.profile.id, session.id),
  ]);

  const recommendedContractors = [
    ...runDetail.topRecommendations,
    ...runDetail.otherSuitableCandidates,
    ...runDetail.conditionalCandidates,
    ...runDetail.riskSeparatedCandidates,
  ];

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
    latestMatchingRun: runDetail.run,
    topRecommendations: runDetail.topRecommendations,
    otherSuitableCandidates: runDetail.otherSuitableCandidates,
    conditionalCandidates: runDetail.conditionalCandidates,
    riskSeparatedCandidates: runDetail.riskSeparatedCandidates,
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

async function findEngineContractorById(
  contractorId: string,
): Promise<EngineContractorRecord | null> {
  const repository = getMatchingRepository();
  const [localSummary, fullProfile, publicSummary] = await Promise.all([
    repository.findContractorById(contractorId),
    findContractorFullProfileById(contractorId),
    findPublicContractorById(contractorId),
  ]);
  const baseSummary =
    publicSummary ??
    localSummary ??
    (fullProfile ? placeholderSummaryFromFullProfile(fullProfile) : null);
  if (!baseSummary) {
    return null;
  }
  return buildEngineContractorRecord(baseSummary, fullProfile);
}

export async function getContractorProfile(
  authHeader: string | undefined,
  contractorId: string,
  sessionId?: string,
): Promise<ContractorProfileDetailResponse> {
  const user = await resolveOptionalUser(authHeader);
  const record = await findEngineContractorById(contractorId);
  if (!record || !isPubliclyAdmittedContractor(record)) {
    throw contractorNotFoundError();
  }

  if (!sessionId || user?.role !== 'customer') {
    recordDomainEvent('matching', 'get_contractor_profile', 'ok');
    return {
      contractor: record.summary,
      relevanceScore: null,
      matchArguments: genericMatchArguments(record.summary),
      reputationSnapshot: record.reputationSnapshot,
      projectCandidate: null,
      compatibility: null,
    };
  }

  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const repository = getMatchingRepository();
  const [runDetail, existingOrder] = await Promise.all([
    getLatestProjectMatchingRun(authHeader, sessionId),
    repository.findMarketplaceOrderBySessionId(session.id),
  ]);

  const allItems = [
    ...runDetail.topRecommendations,
    ...runDetail.otherSuitableCandidates,
    ...runDetail.conditionalCandidates,
    ...runDetail.riskSeparatedCandidates,
  ];
  const matchedItem = allItems.find((item) => item.contractor.id === contractorId) ?? null;
  const projectCandidate =
    runDetail.candidates.find((c) => c.contractorId === contractorId) ?? null;
  const compatibility = await checkManualInviteCompatibility({
    contractor: record,
    session,
    result,
    approvedTz,
    industry: workspace.profile.industry.value,
    systems: workspace.systems,
    existingOrder,
  });

  recordDomainEvent('matching', 'get_contractor_profile', 'ok');

  return {
    contractor: record.summary,
    relevanceScore: matchedItem?.relevanceScore ?? 0,
    matchArguments:
      matchedItem?.matchArguments ??
      (projectCandidate && projectCandidate.explanations.length > 0
        ? projectCandidate.explanations.map((e) => e.text)
        : genericMatchArguments(record.summary)),
    reputationSnapshot: record.reputationSnapshot,
    projectCandidate,
    compatibility,
  };
}

export async function listPublicContractorCases(
  authHeader: string | undefined,
  contractorId: string,
): Promise<ListPublicContractorCasesResponse> {
  await resolveOptionalUser(authHeader);
  const record = await findEngineContractorById(contractorId);
  if (!record || !isPubliclyAdmittedContractor(record)) {
    throw contractorNotFoundError();
  }

  const cases: PublicPortfolioCaseDetail[] = [];
  for (const summaryCase of record.summary.cases) {
    const detail = buildPublicPortfolioCaseDetail(record, summaryCase.id, null);
    if (detail) {
      cases.push(detail);
    }
  }

  recordDomainEvent('matching', 'list_public_contractor_cases', 'ok');
  return {
    contractorId: record.id,
    contractorName: record.summary.name,
    cases,
  };
}

export async function getPublicCaseDetail(
  authHeader: string | undefined,
  caseId: string,
  sessionId?: string,
): Promise<PublicPortfolioCaseDetail> {
  const user = await resolveOptionalUser(authHeader);
  const allRecords = await loadMergedEngineContractors();
  const admitted = allRecords.filter(isPubliclyAdmittedContractor);

  let owner: EngineContractorRecord | null = null;
  for (const record of admitted) {
    if (
      record.summary.cases.some((c) => c.id === caseId) ||
      record.fullProfile?.cases.some(
        (c) =>
          c.id === caseId &&
          c.verificationStatus !== 'draft' &&
          c.verificationStatus !== 'rejected',
      )
    ) {
      owner = record;
      break;
    }
  }

  if (!owner) {
    throw new AppError('CASE_NOT_FOUND', 'Публичный кейс не найден', 404);
  }

  let projectRelevanceContext: PublicPortfolioCaseDetail['projectRelevanceContext'] = null;
  if (sessionId && user?.role === 'customer') {
    try {
      const session = await getMyDiagnosticSession(authHeader, sessionId);
      if (session.status === 'completed' && session.result) {
        const runDetail = await getLatestProjectMatchingRun(authHeader, sessionId);
        const candidate = runDetail.candidates.find((c) => c.contractorId === owner.id);
        const matchingEv = (candidate?.evidence ?? []).filter((e) => e.caseId === caseId);
        const matchingExplanations = (candidate?.explanations ?? []).filter(
          (e) => e.caseId === caseId,
        );
        projectRelevanceContext = {
          sessionId: session.id,
          projectTitle: projectTitleFor(session.result),
          matchedAspects: matchingEv.map((e) => e.applicabilityNote),
          applicabilityNotes: matchingExplanations.map((e) => e.text),
        };
      }
    } catch {
      projectRelevanceContext = null;
    }
  }

  const detail = buildPublicPortfolioCaseDetail(owner, caseId, projectRelevanceContext);
  if (!detail) {
    throw new AppError('CASE_NOT_FOUND', 'Публичный кейс не найден', 404);
  }

  recordDomainEvent('matching', 'get_public_case_detail', 'ok');
  return detail;
}

export async function getPublicContractorReputation(
  authHeader: string | undefined,
  contractorId: string,
): Promise<ReputationSnapshot> {
  await resolveOptionalUser(authHeader);
  const record = await findEngineContractorById(contractorId);
  if (!record || !isPubliclyAdmittedContractor(record)) {
    throw contractorNotFoundError();
  }
  recordDomainEvent('matching', 'get_public_contractor_reputation', 'ok');
  return record.reputationSnapshot;
}

export async function getManualInviteCompatibility(
  authHeader: string | undefined,
  sessionId: string,
  contractorId: string,
): Promise<ManualInviteCompatibilityResponse> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const result = requireCompletedResult(session);
  const approvedTz = buildApprovedTechnicalSpec(session, result);
  const record = await findEngineContractorById(contractorId);
  if (!record) {
    throw contractorNotFoundError();
  }
  const existingOrder = await getMatchingRepository().findMarketplaceOrderBySessionId(session.id);

  const compatibility = await checkManualInviteCompatibility({
    contractor: record,
    session,
    result,
    approvedTz,
    industry: workspace.profile.industry.value,
    systems: workspace.systems,
    existingOrder,
  });

  const contractorProfile = await findContractorFullProfileById(contractorId);
  const conflict = await checkCounterpartySelfDealing({
    customer: {
      userId: user.id,
      businessProfileId: workspace.profile.id,
      organizationId: workspace.profile.organizationId ?? null,
      inn: workspace.profile.inn,
    },
    contractor: {
      contractorId,
      ownerUserId: contractorProfile?.ownerUserId ?? getContractorOwnerUserId(contractorId),
      organizationId: contractorProfile?.organizationId ?? null,
      inn: contractorProfile?.legalProfile.inn ?? null,
    },
  });
  if (conflict.hasConflict) {
    compatibility.isEligible = false;
    compatibility.isSelfConflict = true;
    compatibility.blockingReasons = [...conflict.messages, ...compatibility.blockingReasons];
  }

  recordDomainEvent('matching', 'check_manual_invite_compatibility', 'ok');
  return compatibility;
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

async function resolveContractorOwnerUserId(contractorId: string): Promise<string | null> {
  const fullProfile = await findContractorFullProfileById(contractorId);
  return fullProfile?.ownerUserId ?? getContractorOwnerUserId(contractorId);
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

  if (
    (input.tzVersion !== undefined && input.tzVersion !== approvedTz.version) ||
    (input.tzSnapshot && input.tzSnapshot.version !== approvedTz.version)
  ) {
    throw new AppError(
      'STALE_TZ_VERSION',
      'ТЗ изменилось. Проверьте актуальную версию перед отправкой',
      409,
    );
  }

  const contractorIds = [...new Set(input.contractorIds)];
  const [engineContractors, existingOrder] = await Promise.all([
    loadMergedEngineContractors(),
    repository.findMarketplaceOrderBySessionId(session.id),
  ]);
  if (session.tzDocument && existingOrder?.status === 'contractor_selected') {
    throw new AppError('PRIMARY_CONTRACTOR_ALREADY_SELECTED', 'Исполнитель уже выбран', 409);
  }
  const engineById = new Map(engineContractors.map((record) => [record.id, record]));
  const selectedContractors: ContractorSummary[] = [];
  const failed: NonNullable<SendCollaborationProposalsResponse['failed']> = [];
  for (const contractorId of contractorIds) {
    try {
      const record = engineById.get(contractorId);
      if (!record) throw contractorNotFoundError();
      if (record.lifecycleStatus !== 'approved') {
        throw new AppError(
          'CONTRACTOR_NOT_ELIGIBLE',
          'Профиль исполнителя не верифицирован или приостановлен',
          409,
        );
      }
      if (record.reputationSnapshot.transactional.hasActiveBlockingRestriction) {
        throw new AppError(
          'CONTRACTOR_RESTRICTED',
          'У исполнителя действует ограничение на получение приглашений',
          409,
        );
      }
      const profile = await findContractorFullProfileById(contractorId);
      await assertNoCounterpartySelfDealing({
        customer: {
          userId: user.id,
          businessProfileId: workspace.profile.id,
          organizationId: workspace.profile.organizationId ?? null,
          inn: workspace.profile.inn,
        },
        contractor: {
          contractorId,
          ownerUserId: profile?.ownerUserId ?? getContractorOwnerUserId(contractorId),
          organizationId: profile?.organizationId ?? null,
          inn: profile?.legalProfile.inn ?? null,
        },
      });
      selectedContractors.push(record.summary);
    } catch (error) {
      if (
        !session.tzDocument ||
        contractorIds.length === 1 ||
        !(error instanceof AppError) ||
        error.statusCode >= 500
      )
        throw error;
      failed.push({ contractorId, code: error.code, message: error.message });
    }
  }

  const industry =
    workspace.profile.industry.value ?? session.classification.industry ?? 'Не указана';
  const publicCompanyLabel = existingOrder?.publicCompanyLabel ?? workspace.profile.companyName;

  const desiredTimeline: DesiredTimeline = input.desiredTimeline ?? approvedTz.desiredTimeline;
  const definedBudgetRub =
    input.definedBudgetRub !== undefined ? input.definedBudgetRub : approvedTz.definedBudgetRub;
  const budgetLabel = buildBudgetLabel(
    definedBudgetRub,
    approvedTz.estimatedBudgetRange.formattedLabel,
  );
  const approvedTzSnapshot = buildTzSnapshot(approvedTz);
  const customerNote =
    input.notes === undefined ? (result.customerNote ?? null) : input.notes || null;
  const coverLetter = input.coverLetter?.trim() || null;
  const createdProposals: CollaborationProposal[] = [];
  const nowIso = new Date().toISOString();

  for (const contractor of selectedContractors) {
    const existing = await repository.findProposalBySessionAndContractor(
      workspace.profile.id,
      session.id,
      contractor.id,
    );
    const allowedDealFormat: AllowedDealFormat =
      input.allowedDealFormat ??
      existing?.allowedDealFormat ??
      existingOrder?.allowedDealFormat ??
      'any';
    const grantFullTzAccess = input.grantFullTzAccess ?? existing?.grantFullTzAccess ?? true;

    let savedProposal: CollaborationProposal;
    if (existing) {
      savedProposal = await repository.updateProposal(existing.id, {
        ...(existing.status === 'withdrawn'
          ? { status: 'sent' as const, terminationReason: null }
          : {}),
        approvedTzSnapshot,
        customerNote,
        desiredTimeline,
        desiredTimelineLabel: DESIRED_TIMELINE_LABELS[desiredTimeline],
        budgetLabel,
        definedBudgetRub,
        coverLetter,
        allowedDealFormat,
        grantFullTzAccess,
      });
    } else {
      savedProposal = await repository.createProposal({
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
        allowedDealFormat,
        grantFullTzAccess,
        terminationReason: null,
      });
      createdProposals.push(savedProposal);
    }

    const contractorOwnerUserId = await resolveContractorOwnerUserId(contractor.id);
    const existingThread =
      (await repository.findOrderThreadBySessionAndContractor(session.id, contractor.id)) ??
      (await repository.findOrderThreadByProposalId(savedProposal.id));

    let unifiedThread: StoredOrderChatThread;
    if (existingThread) {
      const nextMessages = [...existingThread.messages];
      nextMessages.push(
        buildSystemMessage(
          existingThread.id,
          existing
            ? 'Заказчик обновил условия персонального приглашения по проекту.'
            : 'Заказчик направил персональное приглашение к сотрудничеству по проекту.',
          nowIso,
        ),
      );
      if (coverLetter && (!existing || existing.coverLetter !== coverLetter)) {
        nextMessages.push(
          buildChatMessage({
            threadId: existingThread.id,
            senderUserId: user.id,
            senderRole: 'customer',
            senderName: user.fullName,
            body: coverLetter,
            createdAt: nowIso,
          }),
        );
      }
      unifiedThread = await repository.saveOrderThread({
        ...existingThread,
        orderId: existingThread.orderId ?? existingOrder?.id ?? null,
        proposalId: savedProposal.id,
        contractorOwnerUserId: existingThread.contractorOwnerUserId ?? contractorOwnerUserId,
        messages: nextMessages,
        updatedAt: nowIso,
      });
    } else {
      const newThread = buildThread({
        sessionId: session.id,
        orderId: existingOrder?.id ?? null,
        proposalId: savedProposal.id,
        bidId: null,
        dealId: null,
        projectTitle: existingOrder?.title ?? projectTitleFor(result),
        customerUserId: user.id,
        customerDisplayLabel: publicCompanyLabel,
        contractorId: contractor.id,
        contractorName: contractor.name,
        contractorOwnerUserId,
        contextKind: 'collaboration_proposal',
        messages: [],
      });
      const initialMessages: OrderChatMessage[] = [
        buildSystemMessage(
          newThread.id,
          'Заказчик направил персональное приглашение к сотрудничеству по проекту.',
          nowIso,
        ),
      ];
      if (coverLetter) {
        initialMessages.push(
          buildChatMessage({
            threadId: newThread.id,
            senderUserId: user.id,
            senderRole: 'customer',
            senderName: user.fullName,
            body: coverLetter,
            createdAt: nowIso,
          }),
        );
      }
      unifiedThread = await repository.saveOrderThread({
        ...newThread,
        messages: initialMessages,
        updatedAt: nowIso,
      });
    }

    const existingInbox = await repository.findExecutorProposalInboxByProposalId(savedProposal.id);
    await repository.saveExecutorProposalInbox({
      proposalId: savedProposal.id,
      contractorId: contractor.id,
      publicCompanyLabel: existingInbox?.publicCompanyLabel ?? publicCompanyLabel,
      industry: existingInbox?.industry ?? industry,
      businessProblem: existingInbox?.businessProblem ?? result.taskCard.confirmedProblem,
      proposedCostRub: existingInbox?.proposedCostRub ?? definedBudgetRub,
      proposedTimelineLabel:
        existingInbox?.proposedTimelineLabel ?? DESIRED_TIMELINE_LABELS[desiredTimeline],
      contractorResponseNote: existingInbox?.contractorResponseNote ?? null,
      threadId: unifiedThread.id,
      allowedDealFormat,
      grantFullTzAccess,
      terminationReason: savedProposal.terminationReason ?? null,
    });
  }

  const allProposals = await repository.listProposalsBySessionId(workspace.profile.id, session.id);

  recordDomainEvent('matching', 'send_proposals', failed.length ? 'partial' : 'ok');
  return { createdProposals, allProposals, ...(failed.length ? { failed } : {}) };
}

export async function launchFastTrackCollaboration(
  authHeader: string | undefined,
  sessionId: string,
  input: LaunchFastTrackCollaborationRequest,
): Promise<LaunchFastTrackCollaborationResponse> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);

  if (!session.result?.technicalSpec?.approvedAt) {
    throw new AppError(
      'TZ_APPROVAL_REQUIRED',
      'Утверждение актуального ТЗ обязательно перед переходом к сотрудничеству',
      409,
    );
  }

  const contractorId = input.contractorId?.trim() || session.preselectedContractorId || null;
  if (!contractorId) {
    throw new AppError(
      'CONTRACTOR_ID_REQUIRED',
      'Не выбран исполнитель для Fast-Track запуска',
      400,
    );
  }

  const contractor = await findContractorFullProfileById(contractorId);
  if (!contractor) {
    throw contractorNotFoundError();
  }
  if (contractor.verificationStatus !== 'approved') {
    throw new AppError('CONTRACTOR_NOT_ELIGIBLE', 'Допуск исполнителя не подтверждён', 409);
  }
  const restricted =
    contractor.reputationSnapshot?.transactional.hasActiveBlockingRestriction === true ||
    (contractor.violations ?? []).some(
      (violation) =>
        !violation.revokedAt &&
        (violation.severity === 'blocking_restriction' || violation.blocksNewInvitations),
    );
  if (restricted) {
    throw new AppError(
      'CONTRACTOR_RESTRICTED',
      'У исполнителя действует блокирующее ограничение на новые приглашения и сделки',
      409,
    );
  }
  await assertNoCounterpartySelfDealing({
    customer: {
      userId: user.id,
      businessProfileId: workspace.profile.id,
      organizationId: workspace.profile.organizationId ?? null,
      inn: workspace.profile.inn,
    },
    contractor: {
      contractorId: contractor.id,
      ownerUserId: contractor.ownerUserId ?? null,
      organizationId: contractor.organizationId ?? null,
      inn: contractor.legalProfile.inn,
    },
  });

  const { createdProposals, allProposals } = await sendCollaborationProposals(
    authHeader,
    sessionId,
    {
      contractorIds: [contractorId],
      coverLetter: input.coverLetter,
      desiredTimeline: input.desiredTimeline,
      definedBudgetRub: input.definedBudgetRub,
      allowedDealFormat: input.allowedDealFormat,
      grantFullTzAccess: input.grantFullTzAccess,
    },
  );

  const proposal =
    createdProposals.find((item) => item.contractorId === contractorId) ??
    allProposals.find((item) => item.contractorId === contractorId);
  if (!proposal) {
    throw new AppError(
      'PROPOSAL_NOT_FOUND',
      'Не удалось создать приглашение к сотрудничеству',
      404,
    );
  }
  const thread = await getMatchingRepository().findOrderThreadBySessionAndContractor(
    session.id,
    contractorId,
  );
  if (!thread) {
    throw new AppError('THREAD_NOT_FOUND', 'Переговорный тред FLOW 02 не найден', 404);
  }

  recordDomainEvent('matching', 'fast_track_launch', 'ok');
  return {
    proposal,
    threadId: thread.id,
    contractorId,
    sessionId: session.id,
  };
}

export async function withdrawCollaborationProposal(
  authHeader: string | undefined,
  sessionId: string,
  proposalId: string,
  input: WithdrawCollaborationProposalRequest,
): Promise<CollaborationProposal> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  if (session.businessProfileId !== workspace.profile.id) {
    throw new AppError('SESSION_ACCESS_DENIED', 'Сессия принадлежит другому заказчику', 403);
  }

  const repository = getMatchingRepository();
  const proposal = await repository.findProposalById(proposalId);
  if (
    !proposal ||
    proposal.sessionId !== session.id ||
    proposal.businessProfileId !== workspace.profile.id
  ) {
    throw new AppError('PROPOSAL_NOT_FOUND', 'Предложение сотрудничества не найдено', 404);
  }
  if (proposal.status === 'accepted') {
    throw new AppError(
      'PROPOSAL_NOT_WITHDRAWABLE',
      'Принятое приглашение нельзя отозвать напрямую',
      409,
    );
  }

  const reason = input.reason?.trim();
  const terminationReason = reason || 'Отозвано заказчиком';
  const updated = await repository.updateProposal(proposal.id, {
    status: 'withdrawn',
    terminationReason,
  });

  const thread =
    (await repository.findOrderThreadBySessionAndContractor(session.id, proposal.contractorId)) ??
    (await repository.findOrderThreadByProposalId(proposal.id));
  if (thread) {
    const nowIso = new Date().toISOString();
    const sysBody = reason
      ? `Заказчик отозвал персональное приглашение. Причина: ${reason}`
      : 'Заказчик отозвал персональное приглашение.';
    await repository.saveOrderThread(
      appendThreadMessage(thread, buildSystemMessage(thread.id, sysBody, nowIso)),
    );
  }

  recordDomainEvent('matching', 'withdraw_proposal', 'ok');
  return updated;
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
  isSystem?: boolean;
  attachmentNames?: string[];
  attachment?: OrderChatMessage['attachment'];
  createdAt: string;
}): OrderChatMessage {
  return {
    id: `message-${randomUUID()}`,
    threadId: input.threadId,
    senderUserId: input.senderUserId,
    senderRole: input.senderRole,
    senderName: input.senderName,
    body: input.body,
    ...(input.isSystem !== undefined ? { isSystem: input.isSystem } : {}),
    ...(input.attachmentNames && input.attachmentNames.length > 0
      ? { attachmentNames: input.attachmentNames }
      : {}),
    ...(input.attachment ? { attachment: input.attachment } : {}),
    createdAt: input.createdAt,
  };
}

function buildSystemMessage(threadId: string, body: string, createdAt: string): OrderChatMessage {
  return buildChatMessage({
    threadId,
    senderUserId: 'system',
    senderRole: 'system',
    senderName: 'Система сопровождения',
    body,
    isSystem: true,
    createdAt,
  });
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
  return (
    order.definedBudgetRub ??
    order.budgetMaxRub ??
    order.budgetMinRub ??
    order.estimatedBudgetRange.maxRub
  );
}

function isOrderOpenForMarketplace(order: MarketplaceOrder): boolean {
  const lifecycle = order.publicationLifecycle;
  if (lifecycle === 'draft' || lifecycle === 'paused' || lifecycle === 'closed') {
    return false;
  }
  return order.status === 'open' || order.status === 'in_negotiation';
}

function buildOrderShortBrief(input: {
  industry: string;
  publicCompanyLabel: string;
  businessProblem: string;
  solutionType: string;
  sections: TechnicalSpecSection[];
  budgetLabel: string;
  timelineLabel: string;
  technologies: string[];
  allowTechnologiesDisclosure: boolean;
}): ProjectShortBrief {
  return {
    industry: input.industry,
    anonymizedBusinessContext: input.publicCompanyLabel,
    problemSummary: input.businessProblem,
    solutionType: input.solutionType,
    keyRequirements: input.sections
      .map((section) => section.title.trim())
      .filter((title) => title.length > 0)
      .slice(0, 6),
    budgetSummary: input.budgetLabel,
    timelineSummary: input.timelineLabel,
    technologies: input.allowTechnologiesDisclosure ? input.technologies : [],
  };
}

function redactTzSnapshotToShortBrief(
  snapshot: CollaborationProposalTzSnapshot,
  proposedSolutionSummary: string,
): CollaborationProposalTzSnapshot {
  return {
    ...snapshot,
    sections: [
      {
        id: 'short-brief',
        title: 'Краткий бриф проекта',
        content: proposedSolutionSummary,
      },
    ],
  };
}

async function projectOrderForViewer(
  order: MarketplaceOrder,
  viewer: { role: AuthUser['role']; contractorId?: string },
): Promise<MarketplaceOrder> {
  const allowTechnologiesDisclosure = order.disclosure.allowTechnologiesDisclosure ?? true;
  const shortBrief =
    order.shortBrief ??
    buildOrderShortBrief({
      industry: order.industry,
      publicCompanyLabel: order.publicCompanyLabel,
      businessProblem: order.businessProblem,
      solutionType: order.solutionType,
      sections: order.approvedTzSnapshot.sections,
      budgetLabel: order.budgetLabel,
      timelineLabel: order.desiredTimelineLabel,
      technologies: order.technologies,
      allowTechnologiesDisclosure,
    });

  if (viewer.role !== 'executor' || !viewer.contractorId) {
    return {
      ...order,
      shortBrief,
      hasFullTzAccess: true,
    };
  }

  const fullAccess = await hasContractorFullTzAccess({
    businessProfileId: order.businessProfileId,
    sessionId: order.sessionId,
    contractorId: viewer.contractorId,
  });

  const scopedDisclosure = {
    ...order.disclosure,
    ...(order.disclosure.grantedContractorIds !== undefined
      ? {
          grantedContractorIds: order.disclosure.grantedContractorIds.includes(viewer.contractorId)
            ? [viewer.contractorId]
            : [],
        }
      : {}),
  };

  if (fullAccess) {
    return {
      ...order,
      disclosure: scopedDisclosure,
      shortBrief,
      hasFullTzAccess: true,
    };
  }

  return {
    ...order,
    technologies: allowTechnologiesDisclosure ? order.technologies : [],
    disclosure: scopedDisclosure,
    shortBrief: {
      ...shortBrief,
      technologies: allowTechnologiesDisclosure ? shortBrief.technologies : [],
    },
    approvedTzSnapshot: redactTzSnapshotToShortBrief(
      order.approvedTzSnapshot,
      order.proposedSolutionSummary,
    ),
    hasFullTzAccess: false,
  };
}

async function computeDemoResponseQuota(contractorId: string): Promise<DemoResponseQuota> {
  const bids = await getMatchingRepository().listOrderBidsByContractorId(contractorId);
  const usedSlots = bids.length;
  return {
    totalSlots: DEMO_RESPONSE_QUOTA_TOTAL,
    usedSlots,
    remainingSlots: Math.max(0, DEMO_RESPONSE_QUOTA_TOTAL - usedSlots),
    tariffLabel: DEMO_RESPONSE_QUOTA_LABEL,
  };
}

function matchesFilter(order: MarketplaceOrder, filter: MarketplaceOrdersFilterQuery): boolean {
  if (filter.q?.trim()) {
    const haystack = [
      order.title,
      order.businessProblem,
      order.proposedSolutionSummary,
      order.industry,
      order.solutionType,
      ...order.technologies,
    ].join(' ');
    if (!queryMatchesHaystack(haystack, filter.q)) {
      return false;
    }
  }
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
  if (filter.allowedDealFormat) {
    const orderFormat = order.allowedDealFormat ?? 'any';
    if (orderFormat !== filter.allowedDealFormat) {
      return false;
    }
  }
  if (filter.publishedWithinDays !== undefined) {
    const publishedMs = Date.parse(order.publishedAt);
    if (!Number.isNaN(publishedMs)) {
      const cutoffMs = Date.now() - filter.publishedWithinDays * 24 * 60 * 60 * 1000;
      if (publishedMs < cutoffMs) {
        return false;
      }
    }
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
  const openOrders = (await getMatchingRepository().listMarketplaceOrders()).filter((order) =>
    isOrderOpenForMarketplace(order),
  );
  const projectedOrders = await Promise.all(
    openOrders.map(async (order) =>
      (await isCurrentMarketplaceTz(order))
        ? projectOrderForViewer(order, { role: 'executor', contractorId: executor.contractorId })
        : null,
    ),
  );
  const orders = projectedOrders
    .filter((order): order is MarketplaceOrder => order !== null && matchesFilter(order, filter))
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));

  const demoResponseQuota = await computeDemoResponseQuota(executor.contractorId);
  const canSubmitBid = executor.isApproved && demoResponseQuota.remainingSlots > 0;
  const bidBlockedReason = !executor.isApproved
    ? BID_BLOCKED_REASON
    : demoResponseQuota.remainingSlots === 0
      ? `Исчерпан лимит откликов в демо-пакете (${demoResponseQuota.totalSlots} из ${demoResponseQuota.totalSlots})`
      : null;

  recordDomainEvent(
    'matching',
    'list_marketplace_orders',
    executor.isApproved ? 'ok' : 'unverified',
  );

  return {
    orders,
    canSubmitBid,
    bidBlockedReason,
    demoResponseQuota,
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
  const executor = user.role === 'executor' ? await resolveExecutorContext(user) : null;
  const projected = await projectOrderForViewer(order, {
    role: user.role,
    contractorId: executor?.contractorId,
  });
  recordDomainEvent('matching', 'get_marketplace_order', 'ok');
  return projected;
}

async function rankMarketplaceBids(
  authHeader: string | undefined,
  sessionId: string,
  bids: OrderBid[],
) {
  if (bids.length < 2) return bids;
  const run = await triggerProjectMatching(authHeader, sessionId);
  const ranks = new Map(
    run.candidates.map((c) => [c.contractorId, c.rankPosition ?? Number.MAX_SAFE_INTEGER]),
  );
  const rank = (bid: OrderBid) =>
    activeBid(bid) ? (ranks.get(bid.contractorId) ?? Number.MAX_SAFE_INTEGER) : Infinity;
  return [...bids].sort((a, b) => rank(a) - rank(b));
}

async function isCurrentMarketplaceTz(order: MarketplaceOrder): Promise<boolean> {
  if (!order.requiresCurrentTz) return true;
  const spec = await findDiagnosticSessionTzInfo(order.sessionId);
  return Boolean(
    spec?.approvedAt &&
      spec.tzVersion === order.approvedTzSnapshot.version &&
      (!order.tzApprovedAt || order.tzApprovedAt === spec.approvedAt),
  );
}

export async function getCustomerProjectMarketplace(
  authHeader: string | undefined,
  sessionId: string,
): Promise<CustomerProjectMarketplaceState> {
  const { user } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  const repository = getMatchingRepository();
  const rawOrder = await repository.findMarketplaceOrderBySessionId(session.id);
  const order = rawOrder
    ? await projectOrderForViewer(
        (await isCurrentMarketplaceTz(rawOrder))
          ? rawOrder
          : { ...rawOrder, publicationLifecycle: 'paused', status: 'paused' },
        { role: 'customer' },
      )
    : null;
  const bids = order
    ? await repository.listOrderBidsByOrderId(order.id)
    : await repository.listOrderBidsBySessionId(session.id);
  const allThreads = await repository.listOrderThreads();
  const threads = allThreads
    .filter((thread) => thread.customerUserId === user.id && thread.sessionId === session.id)
    .map(toPublicThread);

  recordDomainEvent('matching', 'get_customer_marketplace', 'ok');

  return { order, bids: await rankMarketplaceBids(authHeader, session.id, bids), threads };
}

function resolveMarketplaceOrderBudget(input: {
  budgetMode?: OrderBudgetMode;
  definedBudgetRub?: number | null;
  budgetMinRub?: number | null;
  budgetMaxRub?: number | null;
  existing: MarketplaceOrder | null;
  approvedTz: TechnicalSpecification;
}): {
  budgetMode: OrderBudgetMode;
  definedBudgetRub: number | null;
  budgetMinRub: number | null;
  budgetMaxRub: number | null;
  budgetLabel: string;
} {
  const mode: OrderBudgetMode =
    input.budgetMode ??
    input.existing?.budgetMode ??
    ((input.definedBudgetRub ?? input.approvedTz.definedBudgetRub) !== null ? 'exact' : 'range');

  if (mode === 'negotiable') {
    return {
      budgetMode: 'negotiable',
      definedBudgetRub: null,
      budgetMinRub: null,
      budgetMaxRub: null,
      budgetLabel: 'Обсуждается',
    };
  }

  if (mode === 'range') {
    const budgetMinRub =
      input.budgetMinRub !== undefined
        ? input.budgetMinRub
        : (input.existing?.budgetMinRub ?? input.approvedTz.estimatedBudgetRange.minRub);
    const budgetMaxRub =
      input.budgetMaxRub !== undefined
        ? input.budgetMaxRub
        : (input.existing?.budgetMaxRub ?? input.approvedTz.estimatedBudgetRange.maxRub);

    if (budgetMinRub !== null && budgetMaxRub !== null && budgetMinRub > budgetMaxRub) {
      throw new AppError(
        'INVALID_BUDGET_RANGE',
        'Минимальный бюджет не может превышать максимальный',
        400,
      );
    }

    let budgetLabel: string;
    if (budgetMinRub !== null && budgetMaxRub !== null) {
      budgetLabel = `от ${formatRub(budgetMinRub)} до ${formatRub(budgetMaxRub)} ₽`;
    } else if (budgetMinRub !== null) {
      budgetLabel = `от ${formatRub(budgetMinRub)} ₽`;
    } else if (budgetMaxRub !== null) {
      budgetLabel = `до ${formatRub(budgetMaxRub)} ₽`;
    } else {
      budgetLabel = input.approvedTz.estimatedBudgetRange.formattedLabel;
    }

    return {
      budgetMode: 'range',
      definedBudgetRub: input.definedBudgetRub !== undefined ? input.definedBudgetRub : null,
      budgetMinRub,
      budgetMaxRub,
      budgetLabel,
    };
  }

  const definedBudgetRub =
    input.definedBudgetRub !== undefined
      ? input.definedBudgetRub
      : (input.existing?.definedBudgetRub ?? input.approvedTz.definedBudgetRub);

  return {
    budgetMode: 'exact',
    definedBudgetRub,
    budgetMinRub: input.budgetMinRub ?? null,
    budgetMaxRub: input.budgetMaxRub ?? null,
    budgetLabel: buildBudgetLabel(
      definedBudgetRub,
      input.approvedTz.estimatedBudgetRange.formattedLabel,
    ),
  };
}

function resolveMarketplaceOrderTimeline(input: {
  timelineMode?: OrderTimelineMode;
  desiredTimeline: DesiredTimeline;
  targetDeadlineDate?: string | null;
  durationDays?: number | null;
  existing: MarketplaceOrder | null;
}): {
  timelineMode: OrderTimelineMode;
  targetDeadlineDate: string | null;
  durationDays: number | null;
  desiredTimelineLabel: string;
} {
  const timelineMode: OrderTimelineMode =
    input.timelineMode ?? input.existing?.timelineMode ?? 'preset';
  const targetDeadlineDate =
    input.targetDeadlineDate !== undefined
      ? input.targetDeadlineDate
      : (input.existing?.targetDeadlineDate ?? null);
  const durationDays =
    input.durationDays !== undefined ? input.durationDays : (input.existing?.durationDays ?? null);

  if (timelineMode === 'target_date' && targetDeadlineDate?.trim()) {
    return {
      timelineMode,
      targetDeadlineDate: targetDeadlineDate.trim(),
      durationDays: null,
      desiredTimelineLabel: `до ${targetDeadlineDate.trim()}`,
    };
  }

  if (timelineMode === 'duration_days' && durationDays) {
    return {
      timelineMode,
      targetDeadlineDate: null,
      durationDays,
      desiredTimelineLabel: `${durationDays} дн.`,
    };
  }

  if (timelineMode === 'negotiable') {
    return {
      timelineMode,
      targetDeadlineDate: null,
      durationDays: null,
      desiredTimelineLabel: 'Обсуждается',
    };
  }

  return {
    timelineMode,
    targetDeadlineDate,
    durationDays,
    desiredTimelineLabel: DESIRED_TIMELINE_LABELS[input.desiredTimeline],
  };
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

  const document = session.tzDocument;
  if (document) {
    const hasBudget = document.budgetMin !== null || document.budgetMax !== null;
    input = {
      ...input,
      budgetMode: input.budgetMode ?? (hasBudget ? 'range' : 'negotiable'),
      budgetMinRub: input.budgetMinRub === undefined ? document.budgetMin : input.budgetMinRub,
      budgetMaxRub: input.budgetMaxRub === undefined ? document.budgetMax : input.budgetMaxRub,
      timelineMode: input.timelineMode ?? 'duration_days',
      durationDays: input.durationDays ?? document.weeksMax * 7,
    };
  }
  const industry =
    workspace.profile.industry.value ?? session.classification.industry ?? 'Не указана';
  const publicCompanyLabel = input.hideCompanyName
    ? `Компания из отрасли «${industry}»`
    : workspace.profile.companyName;
  const desiredTimeline = input.desiredTimeline ?? approvedTz.desiredTimeline;
  const requiredServices = deriveOrderServices(
    approvedTz.recommendedApproach,
    input.requiredServices,
  );
  const technologies = deriveOrderTechnologies(input.technologies, workspace.systems);
  const customerNote =
    input.customerNote === undefined ? (result.customerNote ?? null) : input.customerNote;

  const allowTechnologiesDisclosure =
    input.allowTechnologiesDisclosure ?? existing?.disclosure.allowTechnologiesDisclosure ?? true;
  const fullTzAccessMode: FullTzAccessMode =
    input.fullTzAccessMode ?? existing?.disclosure.fullTzAccessMode ?? 'public_on_marketplace';
  const grantedContractorIds = existing?.disclosure.grantedContractorIds ?? [];
  const allowedDealFormat: AllowedDealFormat =
    input.allowedDealFormat ?? existing?.allowedDealFormat ?? 'any';

  const budget = resolveMarketplaceOrderBudget({
    budgetMode: input.budgetMode,
    definedBudgetRub: input.definedBudgetRub,
    budgetMinRub: input.budgetMinRub,
    budgetMaxRub: input.budgetMaxRub,
    existing,
    approvedTz,
  });
  const timeline = resolveMarketplaceOrderTimeline({
    timelineMode: input.timelineMode,
    desiredTimeline,
    targetDeadlineDate: input.targetDeadlineDate,
    durationDays: input.durationDays,
    existing,
  });

  const solutionType =
    input.solutionType?.trim() || SOLUTION_APPROACH_LABELS[approvedTz.recommendedApproach];
  const company = session.companyContext?.company || workspace.profile.companyName;
  const website = session.companyContext?.website || workspace.profile.website;
  const confidential = [
    input.hideCompanyName ? company : null,
    input.hideWebsite ? website : null,
    input.hideWebsite && website && URL.canParse(website) ? new URL(website).host : null,
  ].filter((value): value is string => Boolean(value));
  const publicText = (value: string) =>
    confidential.reduce((text, item) => text.replaceAll(item, '[скрыто]'), value);
  const snapshot = buildTzSnapshot(approvedTz);
  const approvedTzSnapshot = {
    title: publicText(snapshot.title),
    version: snapshot.version,
    executiveSummary: publicText(snapshot.executiveSummary),
    sections: snapshot.sections.map((section) => ({
      ...section,
      content:
        document && section.id === 'context' && (input.hideCompanyName || input.hideWebsite)
          ? [industry, session.companyContext?.scale].filter(Boolean).join(' · ')
          : publicText(section.content),
    })),
  };
  const shortBrief = buildOrderShortBrief({
    industry,
    publicCompanyLabel,
    businessProblem: publicText(result.taskCard.confirmedProblem),
    solutionType,
    sections: approvedTzSnapshot.sections,
    budgetLabel: budget.budgetLabel,
    timelineLabel: timeline.desiredTimelineLabel,
    technologies,
    allowTechnologiesDisclosure,
  });

  let nextStatus: MarketplaceOrder['status'];
  let nextLifecycle: OrderPublicationLifecycle;
  if (input.saveAsDraft === true) {
    nextStatus = 'draft';
    nextLifecycle = 'draft';
  } else if (
    existing &&
    (existing.status === 'contractor_selected' || existing.status === 'closed')
  ) {
    nextStatus = existing.status;
    nextLifecycle = existing.status === 'closed' ? 'closed' : 'paused';
  } else {
    nextStatus = 'open';
    nextLifecycle = 'published';
  }

  const order: MarketplaceOrder = {
    ...(document ? { requiresCurrentTz: true, tzApprovedAt: approvedTz.approvedAt } : {}),
    id: existing?.id ?? `order-${randomUUID()}`,
    sessionId: session.id,
    businessProfileId: workspace.profile.id,
    businessRequestId: session.businessRequestId,
    createdByUserId: user.id,
    title: publicText(input.title?.trim() || existing?.title || projectTitleFor(result)),
    publicCompanyLabel,
    companyWebsite: input.hideWebsite ? null : workspace.profile.website,
    industry,
    businessProblem: publicText(result.taskCard.confirmedProblem),
    proposedSolutionSummary: publicText(approvedTz.executiveSummary),
    recommendedApproach: approvedTz.recommendedApproach,
    isAiNeeded: approvedTz.isAiNeeded,
    solutionType,
    requiredServices,
    technologies,
    approvedTzSnapshot,
    customerNote,
    desiredTimeline,
    desiredTimelineLabel: timeline.desiredTimelineLabel,
    budgetLabel: budget.budgetLabel,
    definedBudgetRub: budget.definedBudgetRub,
    estimatedBudgetRange: approvedTz.estimatedBudgetRange,
    disclosure: {
      hideCompanyName: input.hideCompanyName,
      hideWebsite: input.hideWebsite,
      publicCompanyLabel,
      allowTechnologiesDisclosure,
      fullTzAccessMode,
      grantedContractorIds,
    },
    status: nextStatus,
    publicationLifecycle: nextLifecycle,
    allowedDealFormat,
    budgetMode: budget.budgetMode,
    budgetMinRub: budget.budgetMinRub,
    budgetMaxRub: budget.budgetMaxRub,
    budgetConfirmed: input.budgetConfirmed ?? existing?.budgetConfirmed ?? true,
    timelineMode: timeline.timelineMode,
    targetDeadlineDate: timeline.targetDeadlineDate,
    durationDays: timeline.durationDays,
    timelineConfirmed: input.timelineConfirmed ?? existing?.timelineConfirmed ?? true,
    shortBrief,
    hasFullTzAccess: true,
    attachedDocumentIds: input.attachedDocumentIds ?? existing?.attachedDocumentIds ?? [],
    bidsCount: existing?.bidsCount ?? 0,
    publishedAt: !existing || existing.status === 'draft' ? nowIso : existing.publishedAt,
    updatedAt: nowIso,
  };

  const saved = await repository.saveMarketplaceOrder(order);
  recordDomainEvent('matching', 'publish_marketplace_order', input.saveAsDraft ? 'draft' : 'ok');
  return saved;
}

export async function setContractorFullTzAccess(
  authHeader: string | undefined,
  sessionId: string,
  input: GrantFullTzAccessRequest,
): Promise<CustomerProjectMarketplaceState> {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  if (session.businessProfileId !== workspace.profile.id) {
    throw new AppError('SESSION_ACCESS_DENIED', 'Сессия принадлежит другому заказчику', 403);
  }

  const repository = getMatchingRepository();
  const nowIso = new Date().toISOString();
  let order = await repository.findMarketplaceOrderBySessionId(session.id);

  if (!order) {
    const result = requireCompletedResult(session);
    const approvedTz = buildApprovedTechnicalSpec(session, result);
    const industry =
      workspace.profile.industry.value ?? session.classification.industry ?? 'Не указана';
    const publicCompanyLabel = workspace.profile.companyName;
    const solutionType = SOLUTION_APPROACH_LABELS[approvedTz.recommendedApproach];
    const technologies = deriveOrderTechnologies(undefined, workspace.systems);
    const approvedTzSnapshot = buildTzSnapshot(approvedTz);
    const budgetLabel = buildBudgetLabel(
      approvedTz.definedBudgetRub,
      approvedTz.estimatedBudgetRange.formattedLabel,
    );
    const desiredTimelineLabel = DESIRED_TIMELINE_LABELS[approvedTz.desiredTimeline];

    order = {
      id: `order-${randomUUID()}`,
      sessionId: session.id,
      businessProfileId: workspace.profile.id,
      businessRequestId: session.businessRequestId,
      createdByUserId: user.id,
      title: projectTitleFor(result),
      publicCompanyLabel,
      companyWebsite: workspace.profile.website,
      industry,
      businessProblem: result.taskCard.confirmedProblem,
      proposedSolutionSummary: approvedTz.executiveSummary,
      recommendedApproach: approvedTz.recommendedApproach,
      isAiNeeded: approvedTz.isAiNeeded,
      solutionType,
      requiredServices: deriveOrderServices(approvedTz.recommendedApproach, undefined),
      technologies,
      approvedTzSnapshot,
      customerNote: result.customerNote ?? null,
      desiredTimeline: approvedTz.desiredTimeline,
      desiredTimelineLabel,
      budgetLabel,
      definedBudgetRub: approvedTz.definedBudgetRub,
      estimatedBudgetRange: approvedTz.estimatedBudgetRange,
      disclosure: {
        hideCompanyName: false,
        hideWebsite: false,
        publicCompanyLabel,
        allowTechnologiesDisclosure: true,
        fullTzAccessMode: 'brief_only_until_granted',
        grantedContractorIds: input.granted ? [input.contractorId] : [],
      },
      status: 'draft',
      publicationLifecycle: 'draft',
      allowedDealFormat: 'any',
      budgetMode: approvedTz.definedBudgetRub !== null ? 'exact' : 'range',
      budgetMinRub: null,
      budgetMaxRub: null,
      budgetConfirmed: true,
      timelineMode: 'preset',
      targetDeadlineDate: null,
      durationDays: null,
      timelineConfirmed: true,
      shortBrief: buildOrderShortBrief({
        industry,
        publicCompanyLabel,
        businessProblem: result.taskCard.confirmedProblem,
        solutionType,
        sections: approvedTzSnapshot.sections,
        budgetLabel,
        timelineLabel: desiredTimelineLabel,
        technologies,
        allowTechnologiesDisclosure: true,
      }),
      hasFullTzAccess: true,
      attachedDocumentIds: [],
      bidsCount: 0,
      publishedAt: nowIso,
      updatedAt: nowIso,
    };
  } else {
    const grantedSet = new Set(order.disclosure.grantedContractorIds ?? []);
    if (input.granted) {
      grantedSet.add(input.contractorId);
    } else {
      grantedSet.delete(input.contractorId);
    }
    order = {
      ...order,
      disclosure: {
        ...order.disclosure,
        grantedContractorIds: Array.from(grantedSet),
      },
      updatedAt: nowIso,
    };
  }

  const savedOrder = await repository.saveMarketplaceOrder(order);

  const proposal = await repository.findProposalBySessionAndContractor(
    workspace.profile.id,
    session.id,
    input.contractorId,
  );
  if (proposal) {
    await repository.updateProposal(proposal.id, { grantFullTzAccess: input.granted });
  }

  const thread = await repository.findOrderThreadBySessionAndContractor(
    session.id,
    input.contractorId,
  );
  if (thread) {
    const sysBody = input.granted
      ? 'Заказчик открыл доступ к полному техническому заданию по проекту.'
      : 'Заказчик отозвал доступ к полному техническому заданию по проекту.';
    await repository.saveOrderThread(
      appendThreadMessage(thread, buildSystemMessage(thread.id, sysBody, nowIso)),
    );
  }

  const bids = await repository.listOrderBidsByOrderId(savedOrder.id);
  const allThreads = await repository.listOrderThreads();
  const threads = allThreads
    .filter((item) => item.customerUserId === user.id && item.sessionId === session.id)
    .map(toPublicThread);

  recordDomainEvent('matching', 'set_tz_access', input.granted ? 'granted' : 'revoked');

  return {
    order: await projectOrderForViewer(savedOrder, { role: 'customer' }),
    bids: await rankMarketplaceBids(authHeader, session.id, bids),
    threads,
  };
}

export async function updateMarketplaceOrderLifecycle(
  authHeader: string | undefined,
  sessionId: string,
  input: UpdateMarketplaceOrderLifecycleRequest,
): Promise<MarketplaceOrder> {
  const { workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const session = await getMyDiagnosticSession(authHeader, sessionId);
  if (session.businessProfileId !== workspace.profile.id) {
    throw new AppError('SESSION_ACCESS_DENIED', 'Сессия принадлежит другому заказчику', 403);
  }

  const repository = getMatchingRepository();
  const order = await repository.findMarketplaceOrderBySessionId(session.id);
  if (!order) {
    throw orderNotFoundError();
  }

  if (order.status === 'closed' && input.action !== 'close') {
    throw new AppError(
      'INVALID_ORDER_TRANSITION',
      'Закрытый заказ нельзя вернуть в публикацию или приостановить',
      409,
    );
  }

  if (
    (input.action === 'resume' || input.action === 'publish') &&
    !(await isCurrentMarketplaceTz(order))
  ) {
    throw new AppError('STALE_TZ_VERSION', 'Опубликуйте актуальную версию ТЗ', 409);
  }

  const nowIso = new Date().toISOString();
  let nextStatus: MarketplaceOrder['status'] = order.status;
  let nextLifecycle: OrderPublicationLifecycle = order.publicationLifecycle ?? 'published';
  let publishedAt = order.publishedAt;

  switch (input.action) {
    case 'publish':
      nextStatus = 'open';
      nextLifecycle = 'published';
      if (order.status === 'draft') {
        publishedAt = nowIso;
      }
      break;
    case 'pause':
      nextStatus = 'paused';
      nextLifecycle = 'paused';
      break;
    case 'resume':
      nextStatus = 'open';
      nextLifecycle = 'published';
      break;
    case 'close':
      nextStatus = 'closed';
      nextLifecycle = 'closed';
      break;
  }

  const saved = await repository.saveMarketplaceOrder({
    ...order,
    status: nextStatus,
    publicationLifecycle: nextLifecycle,
    publishedAt,
    updatedAt: nowIso,
  });

  recordDomainEvent('matching', 'update_order_lifecycle', input.action);
  return projectOrderForViewer(saved, { role: 'customer' });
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
  const bidContractorProfile = await findContractorFullProfileById(executor.contractorId);
  const bidCustomerSnapshot = await getCustomerWorkspaceSnapshotByUserId(order.createdByUserId);
  await assertNoCounterpartySelfDealing({
    customer: {
      userId: order.createdByUserId,
      businessProfileId: order.businessProfileId,
      organizationId: bidCustomerSnapshot?.profile.organizationId ?? null,
      inn: bidCustomerSnapshot?.profile.inn ?? null,
    },
    contractor: {
      contractorId: executor.contractorId,
      ownerUserId: bidContractorProfile?.ownerUserId ?? user.id,
      organizationId: bidContractorProfile?.organizationId ?? null,
      inn: bidContractorProfile?.legalProfile.inn ?? null,
    },
  });
  if (!isOrderOpenForMarketplace(order) || !(await isCurrentMarketplaceTz(order))) {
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

  const quota = await computeDemoResponseQuota(executor.contractorId);
  if (quota.remainingSlots === 0) {
    recordDomainEvent('matching', 'submit_bid', 'quota_exceeded');
    throw new AppError(
      'RESPONSE_QUOTA_EXCEEDED',
      `Исчерпан лимит откликов в демо-пакете исполнителя (${quota.totalSlots} из ${quota.totalSlots})`,
      409,
    );
  }

  let resolvedProposedCostRub: number | null = input.proposedCostRub ?? null;
  let resolvedCostMinRub: number | null = input.proposedCostMinRub ?? null;
  let resolvedCostMaxRub: number | null = input.proposedCostMaxRub ?? null;
  let resolvedCostType: OrderBidCostType | null = input.costType ?? null;

  if (input.priceOption === 'range') {
    if (
      input.proposedCostMinRub === null ||
      input.proposedCostMinRub === undefined ||
      input.proposedCostMaxRub === null ||
      input.proposedCostMaxRub === undefined
    ) {
      throw new AppError(
        'BID_ESTIMATE_REQUIRED',
        'Для диапазона стоимости укажите минимальную и максимальную сумму',
        400,
      );
    }
    if (input.proposedCostMinRub > input.proposedCostMaxRub) {
      throw new AppError(
        'INVALID_BID_COST_RANGE',
        'Минимальная стоимость не может превышать максимальную',
        400,
      );
    }
    resolvedProposedCostRub = input.proposedCostMinRub;
    resolvedCostMinRub = input.proposedCostMinRub;
    resolvedCostMaxRub = input.proposedCostMaxRub;
    resolvedCostType = input.costType ?? 'preliminary';
  } else if (input.priceOption === 'negotiable') {
    resolvedProposedCostRub = null;
    resolvedCostMinRub = null;
    resolvedCostMaxRub = null;
    resolvedCostType = input.costType ?? null;
  } else if (input.mode === 'estimate') {
    if (input.proposedCostRub === null || input.proposedCostRub === undefined || !input.costType) {
      throw new AppError(
        'BID_ESTIMATE_REQUIRED',
        'Для прямой оценки укажите стоимость и тип стоимости',
        400,
      );
    }
  }

  const resolvedPriceOption =
    input.priceOption ?? (input.mode === 'clarify_before_estimate' ? 'negotiable' : 'exact');
  const resolvedTimelineOption =
    input.timelineOption ?? (input.proposedTimelineDays ? 'days' : undefined);
  const resolvedTimelineDays =
    input.timelineOption === 'negotiable' ? null : (input.proposedTimelineDays ?? null);
  const resolvedTimelineLabel =
    input.timelineOption === 'negotiable'
      ? (input.proposedTimelineLabel ?? 'Требуется обсуждение')
      : input.timelineOption === 'days' && input.proposedTimelineDays
        ? (input.proposedTimelineLabel ?? `${input.proposedTimelineDays} дн.`)
        : (input.proposedTimelineLabel ?? null);

  const nowIso = new Date().toISOString();
  const bidId = `bid-${randomUUID()}`;
  const existingProposal = await repository.findProposalBySessionAndContractor(
    order.businessProfileId,
    order.sessionId,
    executor.contractorId,
  );
  const existingThread = await repository.findOrderThreadBySessionAndContractor(
    order.sessionId,
    executor.contractorId,
  );

  const threadBase: StoredOrderChatThread =
    existingThread ??
    buildThread({
      sessionId: order.sessionId,
      orderId: order.id,
      proposalId: existingProposal?.id ?? null,
      bidId,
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

  const nextMessages = [...threadBase.messages];
  if (existingThread) {
    nextMessages.push(
      buildSystemMessage(
        threadBase.id,
        'Исполнитель также отправил отклик на заказ на бирже — переписка объединена в этом чате.',
        nowIso,
      ),
    );
  }
  if (input.mode === 'clarify_before_estimate' && input.clarificationQuestions) {
    nextMessages.push(
      buildChatMessage({
        threadId: threadBase.id,
        senderUserId: user.id,
        senderRole: 'executor',
        senderName: user.fullName,
        body: input.clarificationQuestions,
        createdAt: nowIso,
      }),
    );
  }
  if (input.coverLetter) {
    nextMessages.push(
      buildChatMessage({
        threadId: threadBase.id,
        senderUserId: user.id,
        senderRole: 'executor',
        senderName: user.fullName,
        body: input.coverLetter,
        createdAt: nowIso,
      }),
    );
  }
  const savedThread = await repository.saveOrderThread({
    ...threadBase,
    orderId: threadBase.orderId ?? order.id,
    proposalId: threadBase.proposalId ?? existingProposal?.id ?? null,
    bidId,
    contractorOwnerUserId: threadBase.contractorOwnerUserId ?? executor.ownerUserId,
    messages: nextMessages,
    updatedAt: nowIso,
  });

  const bid: OrderBid = {
    tzVersion: order.approvedTzSnapshot.version,
    id: bidId,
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
    priceOption: resolvedPriceOption,
    proposedCostRub: resolvedProposedCostRub,
    proposedCostMinRub: resolvedCostMinRub,
    proposedCostMaxRub: resolvedCostMaxRub,
    costType: resolvedCostType,
    timelineOption: resolvedTimelineOption,
    proposedTimelineDays: resolvedTimelineDays,
    proposedTimelineLabel: resolvedTimelineLabel,
    coverLetter: input.coverLetter ?? null,
    clarificationQuestions: input.clarificationQuestions ?? null,
    attachedCaseIds: input.attachedCaseIds,
    status: input.mode === 'clarify_before_estimate' ? 'in_discussion' : 'sent',
    terminationReason: null,
    threadId: savedThread.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const savedBid = await repository.saveOrderBid(bid);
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
    priceOption: 'exact',
    proposedCostMinRub: null,
    proposedCostMaxRub: null,
    timelineOption: input.proposedTimelineDays != null ? 'days' : bid.timelineOption,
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
  const nowIso = new Date().toISOString();
  const saved = await repository.saveOrderBid({
    ...bid,
    status: 'withdrawn',
    terminationReason: 'Отозвано исполнителем',
    updatedAt: nowIso,
  });
  const thread =
    (await repository.findOrderThreadById(bid.threadId)) ??
    (await repository.findOrderThreadBySessionAndContractor(bid.sessionId, bid.contractorId));
  if (thread) {
    await repository.saveOrderThread(
      appendThreadMessage(
        thread,
        buildSystemMessage(thread.id, 'Исполнитель отозвал свой отклик на заказ.', nowIso),
      ),
    );
  }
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
  let thread =
    (await repository.findOrderThreadBySessionAndContractor(
      proposal.sessionId,
      proposal.contractorId,
    )) ?? (await repository.findOrderThreadByProposalId(proposal.id));

  if (!thread) {
    const order = await repository.findMarketplaceOrderBySessionId(proposal.sessionId);
    thread = await repository.saveOrderThread(
      buildThread({
        sessionId: proposal.sessionId,
        orderId: order?.id ?? null,
        proposalId: proposal.id,
        bidId: null,
        dealId: null,
        projectTitle: order?.title ?? proposal.approvedTzSnapshot.title,
        customerUserId: order?.createdByUserId ?? DEMO_CUSTOMER_USER_ID,
        customerDisplayLabel:
          metadata?.publicCompanyLabel ?? order?.publicCompanyLabel ?? 'Заказчик платформы',
        contractorId: proposal.contractorId,
        contractorName: proposal.contractorName,
        contractorOwnerUserId: executor.ownerUserId,
        contextKind: 'collaboration_proposal',
        messages: [],
      }),
    );
  } else if (thread.proposalId !== proposal.id || !thread.contractorOwnerUserId) {
    thread = await repository.saveOrderThread({
      ...thread,
      proposalId: thread.proposalId ?? proposal.id,
      contractorOwnerUserId: thread.contractorOwnerUserId ?? executor.ownerUserId,
    });
  }

  if (!metadata) {
    metadata = {
      proposalId: proposal.id,
      contractorId: proposal.contractorId,
      publicCompanyLabel: thread.customerDisplayLabel || 'Заказчик платформы',
      industry: 'Не указана',
      businessProblem: proposal.approvedTzSnapshot.executiveSummary,
      proposedCostRub: proposal.definedBudgetRub,
      proposedTimelineLabel: proposal.desiredTimelineLabel,
      contractorResponseNote: null,
      threadId: thread.id,
      allowedDealFormat: proposal.allowedDealFormat,
      grantFullTzAccess: proposal.grantFullTzAccess,
      terminationReason: proposal.terminationReason ?? null,
    };
    metadata = await repository.saveExecutorProposalInbox(metadata);
  } else if (metadata.threadId !== thread.id) {
    metadata = await repository.saveExecutorProposalInbox({
      ...metadata,
      threadId: thread.id,
    });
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

async function projectProposalForExecutor(
  proposal: CollaborationProposal,
  contractorId: string,
): Promise<CollaborationProposal> {
  if (proposal.grantFullTzAccess !== false) {
    return proposal;
  }
  const hasAccess = await hasContractorFullTzAccess({
    businessProfileId: proposal.businessProfileId,
    sessionId: proposal.sessionId,
    contractorId,
  });
  if (hasAccess) {
    return proposal;
  }
  return {
    ...proposal,
    approvedTzSnapshot: redactTzSnapshotToShortBrief(
      proposal.approvedTzSnapshot,
      proposal.approvedTzSnapshot.executiveSummary,
    ),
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
    const projectedProposal = await projectProposalForExecutor(proposal, executor.contractorId);
    items.push(toExecutorProposalInboxItem(projectedProposal, metadata));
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
  if (proposal.status === 'withdrawn') {
    throw new AppError('PROPOSAL_WITHDRAWN', 'Приглашение было отозвано заказчиком', 409);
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
      updatedThread,
      buildChatMessage({
        threadId: updatedThread.id,
        senderUserId: user.id,
        senderRole: 'executor',
        senderName: user.fullName,
        body: messageParts.join(' '),
        createdAt: nowIso,
      }),
    );
  }

  const terminationReason =
    input.action === 'decline'
      ? input.reason?.trim() || input.message?.trim() || 'Отклонено исполнителем'
      : null;

  if (input.action === 'decline') {
    updatedThread = appendThreadMessage(
      updatedThread,
      buildSystemMessage(
        updatedThread.id,
        `Исполнитель отклонил приглашение. Причина: ${terminationReason}`,
        nowIso,
      ),
    );
  }

  if (updatedThread !== thread) {
    await repository.saveOrderThread(updatedThread);
  }

  const nextStatus = input.action === 'decline' ? 'declined' : 'interested';
  const updatedProposal = await repository.updateProposal(proposal.id, {
    status: nextStatus,
    ...(input.action === 'decline' ? { terminationReason } : { terminationReason: null }),
  });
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
    terminationReason: input.action === 'decline' ? terminationReason : null,
  });

  recordDomainEvent('matching', 'respond_proposal', input.action);
  if (input.action === 'decline') {
    await emitMatchingInvalidation({
      trigger: 'InvitationStatusChanged',
      sessionId: proposal.sessionId,
      contractorId: executor.contractorId,
      reason: `Исполнитель «${executor.displayName}» отклонил персональное приглашение — рекомендуется обновить подбор.`,
    });
  }
  const projectedProposal = await projectProposalForExecutor(
    updatedProposal,
    executor.contractorId,
  );
  return toExecutorProposalInboxItem(projectedProposal, updatedMetadata);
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

  const decision = input.decision === 'in_review' ? 'under_review' : input.decision;
  const nowIso = new Date().toISOString();
  if (bid.status === decision) return bid;
  if (
    !['sent', 'under_review', 'in_discussion'].includes(bid.status) ||
    (bid.tzVersion !== undefined && bid.tzVersion !== order.approvedTzSnapshot.version)
  ) {
    throw new AppError(
      'INVALID_BID_TRANSITION',
      'Отклик закрыт или относится к прошлой версии ТЗ',
      409,
    );
  }
  if (
    decision === 'selected' &&
    (!isOrderOpenForMarketplace(order) || !(await isCurrentMarketplaceTz(order)))
  ) {
    throw new AppError(
      'ORDER_NOT_OPEN',
      'Выбор исполнителя доступен для актуальной публикации',
      409,
    );
  }
  const terminationReason =
    decision === 'rejected'
      ? input.reason?.trim() || input.message?.trim() || 'Отклонено заказчиком'
      : (bid.terminationReason ?? null);
  const nextBid: OrderBid = { ...bid, status: decision, terminationReason, updatedAt: nowIso };
  const savedBid =
    decision === 'selected'
      ? await repository.selectOrderBid(nextBid, order.approvedTzSnapshot.version)
      : await repository.saveOrderBid(nextBid);

  if (decision === 'in_discussion' && order.status === 'open') {
    await repository.saveMarketplaceOrder({
      ...order,
      status: 'in_negotiation',
      updatedAt: nowIso,
    });
  }

  const thread =
    (await repository.findOrderThreadById(bid.threadId)) ??
    (await repository.findOrderThreadByBidId(bid.id)) ??
    (await repository.findOrderThreadBySessionAndContractor(bid.sessionId, bid.contractorId));
  if (thread && input.message?.trim()) {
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

  recordDomainEvent('matching', 'decide_bid', decision);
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

async function requireAccessibleThread(authHeader: string | undefined, threadId: string) {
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

  return { user, thread, repository };
}

export async function sendOrderThreadMessage(
  authHeader: string | undefined,
  threadId: string,
  input: SendOrderChatMessageRequest,
): Promise<OrderChatThread> {
  const { user, thread, repository } = await requireAccessibleThread(authHeader, threadId);
  const senderRole: OrderChatMessage['senderRole'] =
    user.role === 'customer' ? 'customer' : user.role === 'curator' ? 'curator' : 'executor';
  const saved = await repository.appendOrderThreadMessage(
    thread.id,
    buildChatMessage({
      threadId: thread.id,
      senderUserId: user.id,
      senderRole,
      senderName: user.fullName,
      body: input.body,
      attachmentNames: input.attachmentNames,
      attachment: input.attachment,
      createdAt: new Date().toISOString(),
    }),
  );
  recordDomainEvent('matching', 'send_thread_message', senderRole);
  return toPublicThread(saved);
}

export async function sendOrderThreadAttachment(
  authHeader: string | undefined,
  threadId: string,
  body: string,
  rawFile: unknown,
) {
  await requireAccessibleThread(authHeader, threadId);
  const { attachment, key } = await putCustomerAttachment(
    `order-threads/${threadId}`,
    rawFile,
    false,
  );
  try {
    return await sendOrderThreadMessage(authHeader, threadId, { body, attachment });
  } catch (error) {
    await objectStorage.deleteObject(key).catch(() => {});
    throw error;
  }
}

export async function downloadOrderThreadAttachment(
  authHeader: string | undefined,
  threadId: string,
  attachmentId: string,
) {
  const { thread } = await requireAccessibleThread(authHeader, threadId);
  const attachment = thread.messages.find(
    (item) => item.attachment?.id === attachmentId,
  )?.attachment;
  if (!attachment) throw new AppError('ATTACHMENT_NOT_FOUND', 'Файл не найден', 404);
  return downloadCustomerAttachment(`order-threads/${threadId}`, attachment);
}

export async function getCustomerRecommendations(
  authHeader: string | undefined,
  sessionId: string,
  withHistory: boolean,
) {
  const repository = getMatchingRepository();
  const current = await triggerProjectMatching(authHeader, sessionId);
  const run = current.candidates.some((candidate) => candidate.rankPosition && !candidate.baseRank)
    ? await triggerProjectMatching(authHeader, sessionId, {
        forceRecalculate: true,
        rotationSeed: current.run.rotationKey,
      })
    : current;
  const bids = await repository.listOrderBidsBySessionId(sessionId);
  const list = [
    ...run.topRecommendations,
    ...run.otherSuitableCandidates,
    ...run.conditionalCandidates,
    ...run.riskSeparatedCandidates,
  ];
  const candidates = new Map(
    run.candidates.map((candidate) => [candidate.contractorId, candidate]),
  );
  const contracts = list.map((item, index) => {
    const { contractor, coreMatcherAnalytics: analytics } = item;
    const candidate = candidates.get(contractor.id);
    const demo =
      contractor.isDemoSyntheticData ?? contractor.reputationSnapshot?.isDemoSyntheticData ?? false;
    const verifiedCases = contractor.cases
      .filter(
        (entry) =>
          !entry.isNda &&
          (entry.verificationLevel === 'verified' ||
            (!entry.verificationLevel && Boolean(entry.verifiedResultKpi))),
      )
      .map((entry) => ({
        ...entry,
        summary: entry.solutionDelivered,
        outcome: entry.verifiedResultKpi,
        demo,
      }));
    const details = [
      contractor.organizationFormat
        ? CONTRACTOR_ORGANIZATION_FORMAT_LABELS[contractor.organizationFormat]
        : null,
      contractor.workFormat ? CONTRACTOR_WORK_FORMAT_LABELS[contractor.workFormat] : null,
      contractor.city,
      ...contractor.industries,
    ]
      .filter(Boolean)
      .join(' · ');
    const results =
      contractor.reputationSnapshot?.verifiedImplementationResults
        .filter((result) => result.isPubliclyDisclosed)
        .map((metric) => ({
          ...metric,
          title: metric.metricName,
          summary:
            metric.contextNote ?? metric.measurementPeriodLabel ?? metric.verificationStatusLabel,
          outcome: `${metric.beforeValueLabel} → ${metric.afterValueLabel} ${metric.unit}`,
          delivery: metric.verificationStatusLabel,
          impact:
            metric.effectState === 'positive' ? 1 : metric.effectState === 'negative' ? -1 : 0,
          verified: true,
          demo,
        })) ?? [];
    const bid = bids.find((entry) => entry.contractorId === contractor.id && activeBid(entry));
    const price = bid?.proposedCostRub ?? bid?.proposedCostMaxRub ?? contractor.minBudgetRub;
    const days = bid?.proposedTimelineDays ?? contractor.matcherProfileMeta?.typicalLeadDays;
    const historyRank = candidate?.rankPosition ?? index + 1;
    const baseRank = candidate?.baseRank ?? historyRank;
    return {
      id: contractor.id,
      name: contractor.name,
      about: contractor.description,
      level:
        TRANSACTIONAL_RELIABILITY_LABELS[
          contractor.transactionalReputation?.level ?? 'no_safe_deals'
        ],
      directions: contractor.services,
      technologies: contractor.systemsStack,
      skills: contractor.competencies,
      details,
      profile: contractor,
      verified: true,
      compatibility: analytics ? Math.round(analytics.similarity * 100) : item.relevanceScore,
      score: analytics ? Math.round(rankingScore(analytics) * 100) : item.relevanceScore,
      baseRank,
      historyRank,
      historyAdjustment: baseRank - historyRank,
      reasons: item.matchArguments,
      verifiedCases,
      results,
      demo,
      quoteEstimate: price != null && days ? { price, weeks: Math.ceil(days / 7) } : undefined,
      industry: item.relevantCases[0]?.clientIndustry ?? contractor.industries[0] ?? null,
      kind: item.relevantCases[0]?.solutionTypes?.[0] ?? contractor.solutionTypes?.[0] ?? null,
    };
  });
  const rankKey = withHistory ? 'historyRank' : 'baseRank';
  recordDomainEvent('matching', 'customer_recommendations', 'ok');
  return {
    withHistory,
    tzVersion: run.run.specificationVersionNumber,
    contractors: contracts.sort((left, right) => left[rankKey] - right[rankKey]),
  };
}

export async function getCustomerProjectActivity(user: Extract<AuthUser, { role: 'customer' }>) {
  const repository = getMatchingRepository();
  const [allOrders, allBids, { deals }] = await Promise.all([
    repository.listMarketplaceOrders(),
    repository.listOrderBids(),
    listProjectDeals(user, {}),
  ]);
  const orders = allOrders.filter((order) => order.createdByUserId === user.id);
  const orderIds = new Set(orders.map((order) => order.id));
  return { orders, bids: allBids.filter((bid) => orderIds.has(bid.orderId)), deals };
}

async function buildCustomerNotifications(authHeader: string | undefined) {
  const { user, workspace } = await getCustomerWorkspaceForDiagnostic(authHeader);
  const repository = getMatchingRepository();
  const [{ sessions }, { bids, deals }, { threads }] = await Promise.all([
    listMyDiagnosticSessions(authHeader),
    getCustomerProjectActivity(user),
    listOrderThreads(authHeader),
  ]);
  const sessionIds = new Set(sessions.map((item) => item.id));
  const [proposalLists, eventLists] = await Promise.all([
    Promise.all(
      sessions.map((session) =>
        repository.listProposalsBySessionId(workspace.profile.id, session.id),
      ),
    ),
    Promise.all(sessions.map((session) => listProjectCollaborationEvents(session.id))),
  ]);
  const preferences = user.customerProfile.preferences ?? DEFAULT_CUSTOMER_PREFERENCES;
  const read = new Set(preferences.readNotificationIds);
  const notifications: CustomerNotification[] = [];
  const add = (key: string, event: Omit<CustomerNotification, 'id' | 'read'>) => {
    const id = createHash('sha256').update(`${event.kind}:${key}`).digest('hex');
    notifications.push({ ...event, id, read: read.has(id) });
  };
  const threadByProposal = new Map(threads.map((thread) => [thread.proposalId, thread]));
  for (const proposal of proposalLists.flat()) {
    for (const history of proposal.statusHistory ?? []) {
      if (history.status === 'sent' || history.status === 'withdrawn') continue;
      const at = new Date(history.at).toISOString();
      add([proposal.id, at, history.status, history.tzVersion].join(':'), {
        kind: 'invitation',
        sessionId: proposal.sessionId,
        threadId: threadByProposal.get(proposal.id)?.id ?? null,
        contractorId: proposal.contractorId,
        title: `${proposal.contractorName} · ${COLLABORATION_PROPOSAL_STATUS_LABELS[history.status]}`,
        detail: proposal.approvedTzSnapshot.title,
        createdAt: at,
      });
    }
  }
  for (const bid of bids) {
    const entries = (bid.statusHistory ?? []).filter(
      (entry, index) => index === 0 || entry.status === 'sent' || entry.status === 'withdrawn',
    );
    for (const entry of entries) {
      add(`${bid.id}:${entry.at}:${entry.status}`, {
        kind: 'reply',
        sessionId: bid.sessionId,
        threadId: bid.threadId,
        contractorId: bid.contractorId,
        title: `${bid.contractorName} · ${ORDER_BID_STATUS_LABELS[entry.status]}`,
        detail: bid.orderTitle,
        createdAt: entry.at,
      });
    }
  }
  for (const thread of threads) {
    for (const message of thread.messages) {
      if (message.senderRole !== 'executor' && message.senderRole !== 'curator') continue;
      add(message.id, {
        kind: 'chat',
        sessionId: thread.sessionId,
        threadId: thread.id,
        contractorId: thread.contractorId,
        title: `${message.senderName} · Новое сообщение`,
        detail: (message.body || message.attachment?.name || '').slice(0, 200),
        createdAt: message.createdAt,
      });
    }
  }
  for (const event of eventLists.flat()) {
    if (event.actorRole === 'customer') continue;
    add(event.id, {
      kind: 'agreement',
      sessionId: event.sessionId,
      threadId: event.threadId,
      contractorId: event.contractorId,
      title: 'Согласование условий',
      detail: event.summary,
      createdAt: event.createdAt,
    });
  }
  for (const deal of deals) {
    const status = deal.safeDealStatus
      ? SAFE_DEAL_STATUS_LABELS[deal.safeDealStatus]
      : deal.externalStatus
        ? EXTERNAL_DEAL_STATUS_LABELS[deal.externalStatus]
        : 'Сделка';
    add(`${deal.id}:${deal.updatedAt}`, {
      kind: 'deal',
      sessionId: deal.sessionId,
      threadId: deal.threadId,
      contractorId: deal.contractorId,
      title: `${deal.contractorName} · ${status}`,
      detail: deal.projectTitle,
      createdAt: deal.updatedAt,
    });
    if (deal.acceptedAt)
      add(`${deal.id}:${deal.acceptedAt}`, {
        kind: 'result',
        sessionId: deal.sessionId,
        threadId: deal.threadId,
        contractorId: deal.contractorId,
        title: 'Результат принят',
        detail: deal.projectTitle,
        createdAt: deal.acceptedAt,
      });
  }
  // Deal seeds can predate a persisted diagnostic session.
  const visible = notifications.filter(
    (item) => sessionIds.has(item.sessionId) || item.kind === 'deal' || item.kind === 'result',
  );
  return {
    preferences,
    notifications: visible.sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
  };
}

export async function getMyCustomerNotifications(authHeader: string | undefined) {
  const { preferences, notifications } = await buildCustomerNotifications(authHeader);
  return {
    notifications,
    notificationsMuted: preferences.notificationsMuted,
    unreadCount: notifications.filter((item) => !item.read).length,
  };
}

export async function markMyCustomerNotificationsRead(
  authHeader: string | undefined,
  ids: string[],
) {
  const { notifications } = await buildCustomerNotifications(authHeader);
  const visibleIds = new Set(notifications.map((item) => item.id));
  await appendMyReadNotificationIds(
    authHeader,
    ids.filter((id) => visibleIds.has(id)),
  );
  recordDomainEvent('matching', 'customer_notifications_read', 'ok');
  return getMyCustomerNotifications(authHeader);
}

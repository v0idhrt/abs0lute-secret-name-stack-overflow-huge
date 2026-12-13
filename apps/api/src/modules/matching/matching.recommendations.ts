import {
  COLLABORATION_PROPOSAL_STATUS_LABELS,
  CONTRACTOR_ORGANIZATION_FORMAT_LABELS,
  CONTRACTOR_WORK_FORMAT_LABELS,
  type CollaborationProposal,
  type CustomerRecommendationsSchema,
  computeNeutralCatalogueRotationHash,
  MATCHING_EXAMPLES,
  type OrderBid,
  TRANSACTIONAL_RELIABILITY_LABELS,
} from '@app/shared';
import { assess } from './core-matcher';
import {
  activeBid,
  bidQuote,
  mapContractor,
  projectQuery,
  rankingScore,
} from './core-matcher-bridge';
import {
  buildMatchedContractorItemFromCandidate,
  type EngineContractorRecord,
  type ProjectMatchingEngineInput,
  reprojectCandidateWithLiveNda,
} from './matching.engine';
import type { MatchingRunWithCandidates } from './matching.repository';
import { DEMO_CONTRACTOR_OWNER_USER_IDS } from './matching.seed';

export function buildCustomerRecommendations({
  stored,
  liveById,
  proposalsByContractorId,
  bids,
  engineInput,
  withHistory,
}: {
  stored: MatchingRunWithCandidates;
  liveById: ReadonlyMap<string, EngineContractorRecord>;
  proposalsByContractorId: ReadonlyMap<string, CollaborationProposal>;
  bids: OrderBid[];
  engineInput: ProjectMatchingEngineInput;
  withHistory: boolean;
}): ReturnType<typeof CustomerRecommendationsSchema.parse> {
  const { task } = projectQuery(engineInput, '');
  const activeBids = new Map(bids.filter(activeBid).map((bid) => [bid.contractorId, bid]));
  const fitRequirementIds = new Set(
    stored.run.requirements
      .filter(
        (requirement) => requirement.criticality === 'PREFERRED' && requirement.kind !== 'deadline',
      )
      .map((requirement) => requirement.id),
  );

  const eligible = stored.candidates.flatMap((raw) => {
    const live = liveById.get(raw.contractorId);
    if (
      live?.lifecycleStatus !== 'approved' ||
      live.reputationSnapshot.transactional.hasActiveBlockingRestriction ||
      raw.category === 'INELIGIBLE' ||
      raw.mandatoryChecks.some((check) => check.status === 'MISMATCH')
    ) {
      return [];
    }

    const proposal = proposalsByContractorId.get(live.id) ?? null;
    if (proposal?.status === 'declined' || proposal?.status === 'other_contractor_selected') {
      return [];
    }

    // Core matcher only checks contractors with a matching case. Check constraints for every profile.
    const bid = activeBids.get(live.id);
    const quote = bid ? bidQuote(bid) : { price_rub: live.summary.minBudgetRub };
    const checks = assess(task, mapContractor(live.summary), quote);
    if (checks.some((check) => check.hard && check.status === 'conflict')) return [];

    const candidate = reprojectCandidateWithLiveNda(raw, live);
    const fallback = candidate.category === 'NO_RELEVANT_EVIDENCE';
    const demo = Boolean(
      live.summary.isDemoSyntheticData || live.reputationSnapshot.isDemoSyntheticData,
    );
    const invited = proposal !== null && proposal.status !== 'withdrawn';
    const matched = candidate.preferredMatches.filter(
      (match) => match.matched && fitRequirementIds.has(match.requirementId),
    );
    const compatibility = fitRequirementIds.size
      ? Math.round((100 * matched.length) / fitRequirementIds.size)
      : 0;
    const item = buildMatchedContractorItemFromCandidate(candidate, live, proposal, compatibility);
    const reasons = fallback
      ? [
          'Запасной вариант. Релевантность для проекта и возможность выполнения ТЗ требуют уточнения.',
          ...matched.slice(0, 2).map((match) => match.detail),
          `Специализация: ${live.summary.headline}.`,
          ...candidate.missingInformation.slice(0, 2),
        ]
      : [...item.matchArguments];
    reasons.push(...candidate.riskReference.map((warning) => warning.summary));
    if (invited && proposal) {
      reasons.push(`Приглашение: ${COLLABORATION_PROPOSAL_STATUS_LABELS[proposal.status]}.`);
    }
    if (demo)
      reasons.unshift('Демо-профиль. Портфолио и результаты используются для демонстрации.');

    return [
      {
        item,
        candidate,
        demo,
        fallback,
        invited,
        compatibility,
        reasons,
        rotation: computeNeutralCatalogueRotationHash(live.id, stored.run.rotationKey),
        demoInbox: demo && Object.hasOwn(DEMO_CONTRACTOR_OWNER_USER_IDS, live.id),
      },
    ];
  });

  type Entry = (typeof eligible)[number];
  const compare = (a: Entry, b: Entry, history: boolean) =>
    Number(a.candidate.hasRiskWarningSeparation) - Number(b.candidate.hasRiskWarningSeparation) ||
    Number(a.invited) - Number(b.invited) ||
    Number(a.fallback) - Number(b.fallback) ||
    Number(a.demo) - Number(b.demo) ||
    (history ? (a.candidate.rankPosition ?? 0) : (a.candidate.baseRank ?? 0)) -
      (history ? (b.candidate.rankPosition ?? 0) : (b.candidate.baseRank ?? 0)) ||
    b.compatibility - a.compatibility ||
    Number(b.demoInbox) - Number(a.demoInbox) ||
    a.rotation.localeCompare(b.rotation);

  const matching = eligible.filter((entry) => !entry.fallback);
  const fresh = matching.filter(
    (entry) => !entry.invited && !entry.candidate.hasRiskWarningSeparation,
  );
  const fallbackCount = Math.max(0, 3 - fresh.length);
  const fallback = eligible
    .filter((entry) => entry.fallback)
    .sort((a, b) => compare(a, b, false))
    .slice(0, fallbackCount);
  const selected = [...matching, ...fallback];
  const baseOrder = [...selected].sort((a, b) => compare(a, b, false));
  const historyOrder = selected.sort((a, b) => compare(a, b, true));
  const rankById = (order: Entry[]) =>
    new Map(order.map((entry, index) => [entry.item.contractor.id, index + 1]));
  const baseRanks = rankById(baseOrder);
  const historyRanks = rankById(historyOrder);

  const contractors = (withHistory ? historyOrder : baseOrder).map((entry, index) => {
    const { item, demo, compatibility, reasons } = entry;
    const { contractor, coreMatcherAnalytics: analytics } = item;
    const bid = activeBids.get(contractor.id);
    const baseRank = baseRanks.get(contractor.id) ?? index + 1;
    const historyRank = historyRanks.get(contractor.id) ?? index + 1;
    const verifiedCases = contractor.cases
      .filter((entry) => !entry.isNda && entry.verificationLevel === 'verified')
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
          verified: !demo,
          demo,
        })) ?? [];
    const price = bid?.proposedCostRub ?? bid?.proposedCostMaxRub ?? contractor.minBudgetRub;
    const days = bid?.proposedTimelineDays ?? contractor.matcherProfileMeta?.typicalLeadDays;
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
      verified: !demo,
      compatibility: analytics ? Math.round(analytics.similarity * 100) : compatibility,
      score: analytics ? Math.round(rankingScore(analytics) * 100) : compatibility,
      baseRank,
      historyRank,
      historyAdjustment: baseRank - historyRank,
      reasons,
      verifiedCases,
      results,
      demo,
      quoteEstimate: price != null && days ? { price, weeks: Math.ceil(days / 7) } : undefined,
      industry: item.relevantCases[0]?.clientIndustry ?? contractor.industries[0] ?? null,
      kind: item.relevantCases[0]?.solutionTypes?.[0] ?? contractor.solutionTypes?.[0] ?? null,
    };
  });
  return {
    withHistory,
    tzVersion: stored.run.specificationVersionNumber,
    contractors,
    ...(selected.some((entry) => !entry.invited) ? {} : { examples: [...MATCHING_EXAMPLES] }),
  };
}

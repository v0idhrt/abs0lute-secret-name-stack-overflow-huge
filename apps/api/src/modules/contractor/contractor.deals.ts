import { AppError } from '@api/core/errors';
import { recordDomainEvent } from '@api/core/metrics';
import { portfolioCase } from './contractor.profile';
import { getContractorRepository } from './contractor.repository';
import type {
  RecordSafeDealAcceptedInput,
  RecordSafeDealPenaltyInput,
  RecordSafeDealVerifiedMetricsInput,
} from './index';

export async function recordSafeDealAcceptedOnContractor(
  input: RecordSafeDealAcceptedInput,
): Promise<{ caseId: string }> {
  const result = await getContractorRepository().edit(input.contractorId, ({ profile, stats }) => {
    const old = profile.cases.find((c) => c.safeDealBadge?.safeDealId === input.safeDealId);
    const now = new Date().toISOString();
    const item = portfolioCase(
      profile.id,
      {
        title: input.projectTitle.slice(0, 200),
        projectKind: 'commercial',
        clientName: input.clientName,
        clientIndustry: input.clientIndustry,
        businessProblem: input.businessProblem,
        solutionType: input.solutionType,
        approach: input.approach,
        usedAi: input.usedAi,
        solutionDescription: input.solutionDescription,
        servicesProvided: input.servicesProvided,
        technologies: input.technologies,
        contractorRole: 'Исполнитель безопасной сделки',
        contractorContribution: input.solutionDescription,
        periodLabel: old?.periodLabel ?? now.slice(0, 10),
        durationLabel: `${input.actualDurationDays} дн.`,
        resultDescription:
          old?.resultDescription ?? 'Заказчик принял работы. Ожидается оценка эффективности.',
        costRub: input.actualCostRub,
        mediaLinks: [],
        isNda: input.hideClientName ?? false,
        submitForVerification: false,
      },
      old,
      now,
    );
    item.origin = 'platform_safe_deal';
    item.verificationStatus = 'verified';
    item.verifiedAt = old?.verifiedAt ?? now;
    item.safeDealBadge = {
      safeDealId: input.safeDealId,
      completedOnTime: input.completedOnTime,
      actualCostRub: input.actualCostRub,
      actualDurationDays: input.actualDurationDays,
      metricsStatus: old?.safeDealBadge?.metricsStatus ?? 'awaiting_observation_window',
      verifiedMetricsSummary: old?.safeDealBadge?.verifiedMetricsSummary ?? [],
      evaluationPeriodLabel: old?.safeDealBadge?.evaluationPeriodLabel ?? null,
    };
    if (old) {
      profile.cases[profile.cases.indexOf(old)] = item;
      stats.onTimeProjectsCount +=
        Number(input.completedOnTime) - Number(old.safeDealBadge?.completedOnTime);
    } else {
      profile.cases.push(item);
      stats.totalSafeDealsCount++;
      stats.completedSafeDealsCount++;
      if (input.completedOnTime) stats.onTimeProjectsCount++;
      stats.contractorFaultDelaysCount += input.contractorFaultDelayCount ?? 0;
    }
    return { caseId: item.id };
  });
  recordDomainEvent('contractor', 'safe_deal_accepted', 'ok');
  return result;
}

export async function recordSafeDealVerifiedMetricsOnContractor(
  input: RecordSafeDealVerifiedMetricsInput,
): Promise<void> {
  await getContractorRepository().edit(input.contractorId, (record) => {
    const item = record.profile.cases.find((c) => c.safeDealBadge?.safeDealId === input.safeDealId);
    if (!item?.safeDealBadge)
      throw new AppError('SAFE_DEAL_CASE_NOT_FOUND', 'Кейс безопасной сделки не найден', 404);
    const badge = item.safeDealBadge;
    const checked = input.metricsStatus === 'checked_by_curator';
    record.stats.verifiedMetricsProjectsCount +=
      Number(checked) - Number(badge.metricsStatus === 'checked_by_curator');
    const achieved = new Set(record.achievedCaseIds);
    if (checked && input.achievedKpi) achieved.add(item.id);
    else achieved.delete(item.id);
    record.achievedCaseIds = [...achieved];
    record.stats.achievedKpiProjectsCount = achieved.size;
    badge.metricsStatus = input.metricsStatus;
    badge.evaluationPeriodLabel = input.evaluationPeriodLabel;
    badge.verifiedMetricsSummary = input.verifiedMetricsSummary;
    item.resultDescription = checked
      ? input.verifiedMetricsSummary
          .map(
            (m) =>
              `${m.metricName}: ${m.beforeValueLabel} → ${m.afterValueLabel} ${m.unit}. ${m.effectSummary}`,
          )
          .join(' ') || 'Метрики проверены куратором'
      : input.metricsStatus === 'disputed'
        ? 'Оценка эффективности оспаривается'
        : 'Эффективность не оценивалась';
    item.updatedAt = new Date().toISOString();
  });
  recordDomainEvent('contractor', 'safe_deal_metrics', input.metricsStatus);
}

export async function recordSafeDealPenaltyOnContractor(
  input: RecordSafeDealPenaltyInput,
): Promise<void> {
  await getContractorRepository().edit(input.contractorId, ({ stats }) => {
    stats.contractorFaultDelaysCount += input.contractorFaultDelaysDelta ?? 0;
    stats.justifiedClaimsCount += input.justifiedClaimsDelta ?? 0;
  });
  recordDomainEvent('contractor', 'safe_deal_penalty', 'ok');
}

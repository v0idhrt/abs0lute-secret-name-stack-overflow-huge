import { AppError } from '@api/core/errors';
import { emitMatchingInvalidation } from '@api/core/matching-invalidation';
import { recordDomainEvent } from '@api/core/metrics';
import type {
  ContractorFullProfile,
  ContractorPortfolioCase,
  ContractorViolationRecord,
  ImplementationEffectState,
  ObligationOutcomeRecord,
  VerifiedImplementationMetricPublic,
} from '@app/shared';
import type { ContractorRecord } from './contractor.profile';
import { portfolioCase } from './contractor.profile';
import { getContractorRepository } from './contractor.repository';
import type {
  RecordSafeDealAcceptedInput,
  RecordSafeDealPenaltyInput,
  RecordSafeDealVerifiedMetricsInput,
  UpdateSafeDealCasePublicityInput,
} from './index';

type DelayFaultParty = NonNullable<ObligationOutcomeRecord['delayFaultParty']>;

function isEventProcessed(record: ContractorRecord, eventKey?: string): boolean {
  return Boolean(eventKey && record.processedEventKeys?.includes(eventKey));
}

function markEventProcessed(record: ContractorRecord, eventKey?: string): void {
  if (!eventKey) return;
  record.processedEventKeys = [...new Set([...(record.processedEventKeys ?? []), eventKey])];
}

function unique(values: ReadonlyArray<string>): string[] {
  return [...new Set(values)];
}

function findObligation(
  profile: ContractorFullProfile,
  obligationUnitId: string,
): ObligationOutcomeRecord | undefined {
  return (profile.obligations ?? []).find(
    (obligation) => obligation.obligationUnitId === obligationUnitId,
  );
}

function upsertObligation(profile: ContractorFullProfile, next: ObligationOutcomeRecord): void {
  profile.obligations ??= [];
  const index = profile.obligations.findIndex(
    (obligation) => obligation.obligationUnitId === next.obligationUnitId,
  );
  if (index >= 0) profile.obligations[index] = next;
  else profile.obligations.push(next);
}

function resolveDelayFaultParty(input: {
  completedOnTime: boolean;
  delayFaultParty?: DelayFaultParty;
}): ObligationOutcomeRecord['delayFaultParty'] {
  if (input.completedOnTime) return null;
  return input.delayFaultParty ?? 'executor';
}

function buildImplementationResults(
  input: RecordSafeDealVerifiedMetricsInput,
  item: ContractorPortfolioCase,
): VerifiedImplementationMetricPublic[] {
  const disclosedByDefault = !(item.isNda || item.publicDisclosureScope.hideClientName);
  return input.verifiedMetricsSummary.map((metric, index) => {
    const effectState: ImplementationEffectState =
      metric.effectState ??
      (metric.targetAchieved === true
        ? 'positive'
        : metric.targetAchieved === false
          ? 'negative'
          : 'neutral');
    return {
      id: `${input.safeDealId}-metric-${index + 1}`,
      safeDealId: input.safeDealId,
      caseId: item.id,
      metricName: metric.metricName,
      unit: metric.unit,
      beforeValueLabel: metric.beforeValueLabel,
      afterValueLabel: metric.afterValueLabel,
      actualChangeLabel: `${metric.beforeValueLabel} → ${metric.afterValueLabel} ${metric.unit}`,
      agreedTargetLabel: metric.agreedTargetLabel ?? null,
      targetAchieved: metric.targetAchieved ?? null,
      effectState,
      measurementPeriodLabel: input.evaluationPeriodLabel,
      verificationStatusLabel: 'Проверено куратором',
      contextNote: metric.contextNote ?? null,
      isPubliclyDisclosed: metric.isPubliclyDisclosed ?? disclosedByDefault,
    };
  });
}

function mergeViolation(
  violations: ReadonlyArray<ContractorViolationRecord>,
  incoming: ContractorViolationRecord,
): ContractorViolationRecord[] {
  const index = violations.findIndex((violation) => violation.id === incoming.id);
  if (index < 0) return [...violations, incoming];
  const next = [...violations];
  const previous = violations[index];
  next[index] = {
    ...previous,
    ...incoming,
    version: Math.max(previous?.version ?? 1, incoming.version),
  };
  return next;
}

export async function recordSafeDealAcceptedOnContractor(
  input: RecordSafeDealAcceptedInput,
): Promise<{ caseId: string }> {
  const obligationUnitId = input.obligationUnitId ?? input.safeDealId;
  const result = await getContractorRepository().edit(input.contractorId, (record) => {
    const { profile, stats } = record;
    profile.obligations ??= [];
    profile.violations ??= [];
    profile.implementationResults ??= [];

    const old = profile.cases.find((c) => c.safeDealBadge?.safeDealId === input.safeDealId);
    if (isEventProcessed(record, input.eventKey)) return { caseId: old?.id ?? '' };

    const now = new Date().toISOString();
    const existingObligation = findObligation(profile, obligationUnitId);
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
    item.completionStatus = 'completed';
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
      // Stage deals that share one canonical obligation unit never inflate the
      // completed-safe-deal counters (FLOW 06 Sections 5.6 & 27.1).
      if (!existingObligation) {
        stats.totalSafeDealsCount++;
        stats.completedSafeDealsCount++;
        if (input.completedOnTime) stats.onTimeProjectsCount++;
        stats.contractorFaultDelaysCount += input.contractorFaultDelayCount ?? 0;
      }
    }

    const delayFaultParty = resolveDelayFaultParty(input);
    upsertObligation(profile, {
      obligationUnitId,
      dealIds: unique([...(existingObligation?.dealIds ?? []), input.safeDealId]),
      counterpartyKey: input.counterpartyKey ?? existingObligation?.counterpartyKey ?? null,
      isRepeatCollaboration:
        input.isRepeatCollaboration ?? existingObligation?.isRepeatCollaboration ?? false,
      sourceProjectId: input.sourceProjectId ?? existingObligation?.sourceProjectId ?? null,
      isCompletedSafeDeal: true,
      acceptanceApplicable: true,
      workAccepted: true,
      deadlineAssessmentApplicable: true,
      onTimeByContractor: delayFaultParty === 'unknown' ? null : input.completedOnTime,
      delayFaultParty,
      hasOpenDispute: existingObligation?.hasOpenDispute ?? false,
      metricsEvaluationApplicable:
        input.metricsEvaluationApplicable ??
        existingObligation?.metricsEvaluationApplicable ??
        true,
      metricsEvaluationDue:
        input.metricsEvaluationDue ?? existingObligation?.metricsEvaluationDue ?? false,
      hasVerifiedMetrics: existingObligation?.hasVerifiedMetrics ?? false,
      updatedAt: now,
    });

    markEventProcessed(record, input.eventKey);
    return { caseId: item.id };
  });
  recordDomainEvent('contractor', 'safe_deal_accepted', 'ok');
  await emitMatchingInvalidation({
    trigger: 'DealAcceptanceFinalized',
    contractorId: input.contractorId,
    reason: `Приняты работы по безопасной сделке ${input.safeDealId}`,
  });
  return result;
}

export async function recordSafeDealVerifiedMetricsOnContractor(
  input: RecordSafeDealVerifiedMetricsInput,
): Promise<void> {
  const obligationUnitId = input.obligationUnitId ?? input.safeDealId;
  const checked = input.metricsStatus === 'checked_by_curator';

  await getContractorRepository().edit(input.contractorId, (record) => {
    if (isEventProcessed(record, input.eventKey)) return;
    const { profile, stats } = record;
    profile.obligations ??= [];
    profile.implementationResults ??= [];

    const item = profile.cases.find((c) => c.safeDealBadge?.safeDealId === input.safeDealId);
    if (!item?.safeDealBadge)
      throw new AppError('SAFE_DEAL_CASE_NOT_FOUND', 'Кейс безопасной сделки не найден', 404);

    const badge = item.safeDealBadge;
    stats.verifiedMetricsProjectsCount +=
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
    const now = new Date().toISOString();
    item.updatedAt = now;

    const existing = findObligation(profile, obligationUnitId);
    upsertObligation(profile, {
      obligationUnitId,
      dealIds: unique([...(existing?.dealIds ?? []), input.safeDealId]),
      isCompletedSafeDeal: existing?.isCompletedSafeDeal ?? true,
      acceptanceApplicable: existing?.acceptanceApplicable ?? true,
      workAccepted: existing?.workAccepted ?? true,
      deadlineAssessmentApplicable: existing?.deadlineAssessmentApplicable ?? false,
      onTimeByContractor: existing?.onTimeByContractor ?? null,
      delayFaultParty: existing?.delayFaultParty ?? null,
      hasOpenDispute: existing?.hasOpenDispute ?? false,
      metricsEvaluationApplicable: true,
      metricsEvaluationDue: true,
      hasVerifiedMetrics: checked,
      updatedAt: now,
    });

    const retained = (profile.implementationResults ?? []).filter(
      (result) => result.safeDealId !== input.safeDealId,
    );
    profile.implementationResults = checked
      ? [...retained, ...buildImplementationResults(input, item)]
      : retained;

    markEventProcessed(record, input.eventKey);
  });
  recordDomainEvent('contractor', 'safe_deal_metrics', input.metricsStatus);
  await emitMatchingInvalidation({
    trigger: checked ? 'MetricVerificationCompleted' : 'MetricVerificationRevoked',
    contractorId: input.contractorId,
    reason: checked
      ? 'Метрики безопасной сделки проверены куратором'
      : 'Проверенные метрики безопасной сделки сняты или оспорены',
  });
}

export async function recordSafeDealPenaltyOnContractor(
  input: RecordSafeDealPenaltyInput,
): Promise<void> {
  let violationFinalized = false;
  let violationRevoked = false;
  let deadlineOutcomeRecorded = false;

  await getContractorRepository().edit(input.contractorId, (record) => {
    if (isEventProcessed(record, input.eventKey)) return;
    const { profile, stats } = record;
    profile.obligations ??= [];
    profile.violations ??= [];

    stats.contractorFaultDelaysCount += input.contractorFaultDelaysDelta ?? 0;
    stats.justifiedClaimsCount += input.justifiedClaimsDelta ?? 0;

    const obligationUnitId = input.obligationUnitId ?? input.safeDealId;
    const shouldTouchObligation =
      Boolean(obligationUnitId) &&
      (input.hasOpenDispute !== undefined ||
        input.delayFaultParty !== undefined ||
        input.workAccepted !== undefined ||
        input.acceptanceApplicable !== undefined ||
        input.isCompletedSafeDeal !== undefined ||
        (input.contractorFaultDelaysDelta ?? 0) > 0);
    if (obligationUnitId && shouldTouchObligation) {
      const now = new Date().toISOString();
      const existing = findObligation(profile, obligationUnitId);
      const dealIds = unique([
        ...(existing?.dealIds ?? []),
        ...(input.safeDealId ? [input.safeDealId] : []),
      ]);
      const mappedFault = input.delayFaultParty;
      const contractorFault = (input.contractorFaultDelaysDelta ?? 0) > 0;
      const delayFaultParty = contractorFault
        ? 'executor'
        : (mappedFault ?? existing?.delayFaultParty ?? null);
      const onTimeByContractor = contractorFault
        ? false
        : mappedFault === 'unknown'
          ? null
          : mappedFault
            ? (existing?.onTimeByContractor ?? false)
            : (existing?.onTimeByContractor ?? null);
      upsertObligation(profile, {
        obligationUnitId,
        dealIds,
        isCompletedSafeDeal: input.isCompletedSafeDeal ?? existing?.isCompletedSafeDeal ?? false,
        acceptanceApplicable: input.acceptanceApplicable ?? existing?.acceptanceApplicable ?? true,
        workAccepted:
          input.workAccepted !== undefined ? input.workAccepted : (existing?.workAccepted ?? null),
        deadlineAssessmentApplicable:
          existing?.deadlineAssessmentApplicable ?? Boolean(mappedFault || contractorFault),
        onTimeByContractor,
        delayFaultParty,
        hasOpenDispute: input.hasOpenDispute ?? existing?.hasOpenDispute ?? false,
        metricsEvaluationApplicable: existing?.metricsEvaluationApplicable ?? false,
        metricsEvaluationDue: existing?.metricsEvaluationDue ?? false,
        hasVerifiedMetrics: existing?.hasVerifiedMetrics ?? false,
        updatedAt: now,
      });
      if (
        input.hasOpenDispute !== undefined ||
        input.workAccepted !== undefined ||
        mappedFault ||
        contractorFault
      )
        deadlineOutcomeRecorded = true;
    }

    if (input.violationDecision) {
      profile.violations = mergeViolation(profile.violations, input.violationDecision);
      violationFinalized = true;
    }

    if (input.revokeViolationId) {
      const now = new Date().toISOString();
      const violation = profile.violations.find(
        (item) => item.id === input.revokeViolationId && item.dealId === input.safeDealId,
      );
      if (!violation)
        throw new AppError('VIOLATION_NOT_FOUND', 'Подтверждённое нарушение не найдено', 404);
      violation.severity = 'revoked';
      violation.revokedAt = now;
      violation.blocksNewRecommendations = false;
      violation.blocksNewInvitations = false;
      violation.version += 1;
      violationRevoked = true;
    }

    markEventProcessed(record, input.eventKey);
  });

  recordDomainEvent('contractor', 'safe_deal_penalty', 'ok');
  if (deadlineOutcomeRecorded)
    await emitMatchingInvalidation({
      trigger: 'DealDeadlineOutcomeRecorded',
      contractorId: input.contractorId,
      reason: 'Обновлён исход срока безопасной сделки',
    });
  if (violationFinalized)
    await emitMatchingInvalidation({
      trigger: 'ViolationDecisionFinalized',
      contractorId: input.contractorId,
      reason: 'Зафиксировано подтверждённое нарушение',
    });
  if (violationRevoked)
    await emitMatchingInvalidation({
      trigger: 'ViolationDecisionRevoked',
      contractorId: input.contractorId,
      reason: 'Решение о нарушении отменено',
    });
}

export async function updateSafeDealCasePublicityOnContractor(
  input: UpdateSafeDealCasePublicityInput,
): Promise<{ caseId: string | null }> {
  let updatedCaseId: string | null = null;
  await getContractorRepository().edit(input.contractorId, (record) => {
    const item = record.profile.cases.find((c) => c.safeDealBadge?.safeDealId === input.safeDealId);
    if (!item) return;
    updatedCaseId = item.id;
    const hideClient = input.publicity !== 'public_with_client';
    const isPrivate = input.publicity === 'private_hidden';
    const currentSummary = item.publicDisclosureScope.allowedResultSummary;
    item.isNda = hideClient;
    item.clientName = input.publicity === 'public_with_client' ? input.clientName : null;
    item.publicDisclosureScope = {
      ...item.publicDisclosureScope,
      hideClientName: hideClient,
      hideProjectCost: isPrivate,
      hideArchitectureDetails: isPrivate,
      allowedResultSummary: isPrivate
        ? 'Кейс скрыт заказчиком из публичного портфолио (факт сделки учтён в репутации).'
        : currentSummary?.startsWith('Кейс скрыт заказчиком')
          ? (item.resultDescription || item.solutionDescription).slice(0, 280)
          : currentSummary,
    };
    item.updatedAt = new Date().toISOString();
  });
  recordDomainEvent('contractor', 'safe_deal_case_publicity', input.publicity);
  return { caseId: updatedCaseId };
}

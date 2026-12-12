import {
  CASE_COMPLETION_STATUS_LABELS,
  COMPETENCY_EVIDENCE_LEVEL_LABELS,
  CONTRACTOR_AVAILABILITY_LABELS,
  CONTRACTOR_ORGANIZATION_FORMAT_LABELS,
  CONTRACTOR_ORGANIZATION_LABELS,
  CONTRACTOR_VERIFICATION_LABELS,
  CONTRACTOR_WORK_FORMAT_LABELS,
  type CompetencyEvidenceItem,
  type ContractorCaseStudy,
  type ContractorSummary,
  DEMO_SYNTHETIC_DATA_NOTICE,
  MATCHING_CANDIDATE_CATEGORY_LABELS,
  NO_SAFE_DEAL_HISTORY_LABEL,
  type ReputationSnapshot,
  SOLUTION_APPROACH_LABELS,
  TRANSACTIONAL_RELIABILITY_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { PortfolioCaseDetail, VerifiedMetricList } from './PortfolioCaseDetail';
import { useContractorProfile } from './use-project-matching';

export const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700 disabled:opacity-50';
export const PANEL = 'min-w-0 space-y-3 rounded border border-slate-700 p-4 text-sm wrap-anywhere';
export const BADGE = 'inline-block rounded border border-slate-600 px-2 py-1 text-xs';

export function formatAvailabilityLabel(contractor: ContractorSummary): string | null {
  if (!contractor.availability) return null;
  const base = CONTRACTOR_AVAILABILITY_LABELS[contractor.availability.status];
  if (
    contractor.availability.status === 'available_from_date' &&
    contractor.availability.availableFromDate
  ) {
    return `${base}: ${contractor.availability.availableFromDate}`;
  }
  return base;
}

function CompetencyBadges({
  items,
  heading,
}: {
  items: ReadonlyArray<CompetencyEvidenceItem>;
  heading: string;
}) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-slate-300">{heading}</p>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <li key={`${item.kind}-${item.name}`} className={BADGE}>
            <span>{item.name}</span> ·{' '}
            <span className="text-slate-300">
              {COMPETENCY_EVIDENCE_LEVEL_LABELS[item.evidenceLevel]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TransactionalReputationSummaryBlock({
  contractor,
  snapshot,
}: {
  contractor: ContractorSummary;
  snapshot?: ReputationSnapshot | null;
}) {
  const trSnapshot = snapshot?.transactional ?? contractor.reputationSnapshot?.transactional;

  if (trSnapshot) {
    if (!trSnapshot.hasPlatformSafeDealHistory && trSnapshot.completedSafeDealsCount === 0) {
      return (
        <p className="text-slate-300">
          {trSnapshot.emptyHistoryLabel || NO_SAFE_DEAL_HISTORY_LABEL}
        </p>
      );
    }
    return (
      <div className="space-y-1">
        <p>Завершено безопасных сделок: {trSnapshot.completedSafeDealsCount}</p>
        <p>Работы приняты: {trSnapshot.acceptedWorks.formatted}</p>
        <p>
          Без просрочек по вине исполнителя: {trSnapshot.onTimeWithoutContractorFault.formatted}
        </p>
        <p>Подтверждённые нарушения: {trSnapshot.confirmedViolationsCount}</p>
        <p>Проверены результаты внедрений: {trSnapshot.metricsVerifiedWhenDue.formatted}</p>
        {trSnapshot.openDisputesCount > 0 && (
          <p className="text-xs text-slate-400">
            Открытых споров (не снижают показатели до решения): {trSnapshot.openDisputesCount}
          </p>
        )}
        {trSnapshot.publicRiskWarnings.length > 0 && (
          <div className="space-y-1 rounded border border-slate-600 bg-slate-950 p-2 text-xs">
            <p className="font-medium text-slate-100">Разрешённое предупреждение о риске</p>
            <ul className="list-disc pl-5 text-slate-200">
              {trSnapshot.publicRiskWarnings.map((warning) => (
                <li key={warning.id}>{warning.summary}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  const legacy = contractor.transactionalReputation;
  if (!legacy || (legacy.completedSafeDealsCount === 0 && legacy.totalSafeDealsCount === 0)) {
    return <p className="text-slate-300">{NO_SAFE_DEAL_HISTORY_LABEL}</p>;
  }

  const denominator = Math.max(legacy.completedSafeDealsCount, legacy.totalSafeDealsCount);
  return (
    <div className="space-y-1">
      <span className={BADGE}>{TRANSACTIONAL_RELIABILITY_LABELS[legacy.level]}</span>
      <p>Завершено безопасных сделок: {legacy.completedSafeDealsCount}</p>
      <p>
        Без просрочек по вине исполнителя: {legacy.onTimeProjectsCount} из {denominator}
      </p>
      <p>
        Проверены результаты внедрений: {legacy.verifiedMetricsProjectsCount} из {denominator}
      </p>
      <p>Подтверждённые нарушения: {legacy.justifiedClaimsCount}</p>
    </div>
  );
}

export function ContractorInfo({
  contractor: c,
  reputationSnapshot,
  budgetNeedsClarification,
}: {
  contractor: ContractorSummary;
  reputationSnapshot?: ReputationSnapshot | null;
  budgetNeedsClarification?: boolean;
}) {
  const snapshot = reputationSnapshot ?? c.reputationSnapshot ?? null;
  const prof = snapshot?.professional ?? null;
  const availabilityLabel = formatAvailabilityLabel(c);
  const orgLabel = c.organizationFormat
    ? CONTRACTOR_ORGANIZATION_FORMAT_LABELS[c.organizationFormat]
    : CONTRACTOR_ORGANIZATION_LABELS[c.organizationType];
  const isDemo = Boolean(snapshot?.isDemoSyntheticData ?? c.isDemoSyntheticData);
  const demoNotice = snapshot?.demoDataNotice ?? (isDemo ? DEMO_SYNTHETIC_DATA_NOTICE : null);
  const confirmedCompetencies = prof?.confirmedCompetencies ?? c.confirmedCompetencies ?? [];
  const declaredCompetencies = prof?.declaredCompetencies ?? c.declaredCompetencies ?? [];

  return (
    <>
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h5 className="font-medium text-slate-100">{c.name}</h5>
          <span className={BADGE}>
            {prof?.verificationStatusLabel ?? CONTRACTOR_VERIFICATION_LABELS[c.verificationStatus]}
          </span>
          {availabilityLabel && <span className={BADGE}>{availabilityLabel}</span>}
          {c.workFormat && (
            <span className={BADGE}>{CONTRACTOR_WORK_FORMAT_LABELS[c.workFormat]}</span>
          )}
          {isDemo && <span className={BADGE}>Демо-данные прототипа</span>}
        </div>
        <p>{c.headline}</p>
        <p className="text-slate-400">
          {c.city} · {orgLabel}
        </p>
        <p>{c.description}</p>
        <p className="text-xs text-slate-300">
          {c.minBudgetRub !== undefined && c.minBudgetRub !== null
            ? `Минимальный бюджет: от ${c.minBudgetRub.toLocaleString('ru-RU')} ₽`
            : `Бюджет: ${c.typicalBudgetRangeLabel}`}
          {c.typicalTimelineLabel ? ` · Типовые сроки: ${c.typicalTimelineLabel}` : ''}
        </p>
        {budgetNeedsClarification && (
          <p className="text-xs text-slate-300">Минимальный бюджет требует уточнения</p>
        )}
        {demoNotice && (
          <p className="rounded border border-slate-700 bg-slate-950 p-2 text-xs text-slate-400">
            {demoNotice}
          </p>
        )}
      </header>

      <div className="space-y-1">
        <h6 className="font-medium">Компетенции и услуги</h6>
        <p>{c.competencies.join(', ')}</p>
        <p>{c.services.join(', ')}</p>
        <p>Системы: {c.systemsStack.join(', ') || 'Не указаны'}</p>
        {confirmedCompetencies.length > 0 && (
          <CompetencyBadges
            items={confirmedCompetencies.slice(0, 6)}
            heading="Подтверждённые компетенции"
          />
        )}
        {declaredCompetencies.length > 0 && (
          <CompetencyBadges
            items={declaredCompetencies.slice(0, 4)}
            heading="Заявленные компетенции"
          />
        )}
      </div>

      <div className="space-y-1">
        <h6 className="font-medium">Профессиональная репутация и проверка</h6>
        {prof ? (
          <div className="space-y-0.5 text-xs text-slate-200">
            <p>
              Проверенных завершённых коммерческих кейсов:{' '}
              {prof.verifiedCompletedCommercialCasesCount}
            </p>
            {prof.verifiedIncompleteCommercialCasesCount > 0 && (
              <p>
                Подтверждено участие в незавершённых проектах:{' '}
                {prof.verifiedIncompleteCommercialCasesCount}
              </p>
            )}
            {prof.partiallyVerifiedCasesCount > 0 && (
              <p>Частично проверенных кейсов: {prof.partiallyVerifiedCasesCount}</p>
            )}
            {prof.nonCommercialCasesCount > 0 && (
              <p>Некоммерческих проектов: {prof.nonCommercialCasesCount}</p>
            )}
            {prof.verifiedAwardsCount > 0 && (
              <p>Подтверждённых наград и достижений: {prof.verifiedAwardsCount}</p>
            )}
          </div>
        ) : (
          <div className="space-y-0.5">
            <p>Завершено пилотов: {c.completedPilotsCount}</p>
            {c.professionalReputation && (
              <p>Профессиональная репутация: {c.professionalReputation.summaryLabel}</p>
            )}
          </div>
        )}
      </div>

      <div className="space-y-1">
        <h6 className="font-medium">Транзакционная репутация (безопасные сделки)</h6>
        <TransactionalReputationSummaryBlock contractor={c} snapshot={snapshot} />
      </div>
    </>
  );
}

export interface ContractorProfileProps {
  token?: string | null;
  sessionId?: string | null;
  contractorId: string;
  initialCaseId?: string | null;
  selected?: boolean;
  disabled?: boolean;
  actionLabel?: string;
  onSelect?: () => void;
  onFastTrackPropose?: () => void;
  onClose: () => void;
}

/**
 * Screen 06.03 — Public Contractor Profile (unified Overview, Cases, Reputation, Awards)
 * with embedded Screen 06.04 Case Detail inspection. Works for both guests and customers.
 */
export function ContractorProfile({
  token,
  sessionId,
  contractorId,
  initialCaseId = null,
  selected = false,
  disabled = false,
  actionLabel,
  onSelect,
  onFastTrackPropose,
  onClose,
}: ContractorProfileProps) {
  const { data, isPending, error } = useContractorProfile(token, contractorId, sessionId);
  const [openCaseId, setOpenCaseId] = useState<string | null>(initialCaseId);
  const contractor = data?.contractor;
  const snapshot = data?.reputationSnapshot ?? contractor?.reputationSnapshot ?? null;
  const candidate = data?.projectCandidate ?? null;
  const compatibility = data?.compatibility ?? null;

  const findCaseById = (caseId: string): ContractorCaseStudy | null =>
    contractor?.cases.find((item) => item.id === caseId) ?? null;

  const resolvedActionLabel = actionLabel ?? (selected ? 'Снять выбор' : 'Выбрать подрядчика');

  return (
    <section aria-label="Профиль подрядчика" className={`${PANEL} bg-slate-900/70`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <p className="text-xs text-slate-400">Экран 06.03 · Публичный профиль исполнителя</p>
        <button type="button" className={BUTTON} onClick={onClose}>
          Закрыть
        </button>
      </header>

      {isPending && <p role="status">Загрузка профиля…</p>}
      {error && <p role="alert">{error.message}</p>}

      {contractor && (
        <div className="space-y-5">
          {/* Block 1: Обзор */}
          <section aria-label="Обзор исполнителя" className="space-y-3">
            <h5 className="font-medium text-slate-100">Обзор</h5>
            <ContractorInfo contractor={contractor} reputationSnapshot={snapshot} />
            <div className="space-y-1 text-xs text-slate-300">
              <p>Отрасли: {contractor.industries.join(', ') || 'Не указаны'}</p>
              {contractor.businessProcesses && contractor.businessProcesses.length > 0 && (
                <p>Бизнес-процессы: {contractor.businessProcesses.join(', ')}</p>
              )}
              <p>
                Решения:{' '}
                {contractor.supportedApproaches
                  .map((key) => SOLUTION_APPROACH_LABELS[key])
                  .join(', ')}
              </p>
              <p>
                Типовой проект: {contractor.typicalTimelineLabel} ·{' '}
                {contractor.typicalBudgetRangeLabel}
              </p>
              {contractor.teamSize && <p>Размер команды: {contractor.teamSize} чел.</p>}
              {contractor.website && <p>Сайт: {contractor.website}</p>}
              {contractor.githubUrl && <p>GitHub: {contractor.githubUrl}</p>}
              {contractor.verifiedResultsSummary.length > 0 && (
                <p>{contractor.verifiedResultsSummary.join(' · ')}</p>
              )}
            </div>

            {sessionId && (candidate || (data?.matchArguments.length ?? 0) > 0) && (
              <div className="space-y-2 rounded border border-slate-700 bg-slate-950 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-slate-100">Контекст соответствия вашему проекту</p>
                  {candidate && (
                    <span className={BADGE}>
                      {MATCHING_CANDIDATE_CATEGORY_LABELS[candidate.category]}
                    </span>
                  )}
                </div>
                {candidate && candidate.explanations.length > 0 ? (
                  <ul className="list-disc space-y-1 pl-5 text-slate-200">
                    {candidate.explanations.map((exp) => (
                      <li key={`${exp.type}-${exp.text}`}>
                        {exp.text}{' '}
                        {exp.isDeclaredOnly && <span className="text-slate-400">[заявлено]</span>}
                        {exp.caseId && (
                          <>
                            {' '}
                            <button
                              type="button"
                              className="underline underline-offset-4 hover:text-white"
                              onClick={() => setOpenCaseId(exp.caseId)}
                            >
                              Открыть кейс
                            </button>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ul className="list-disc space-y-1 pl-5 text-slate-200">
                    {(data?.matchArguments ?? []).map((arg) => (
                      <li key={arg}>{arg}</li>
                    ))}
                  </ul>
                )}
                {compatibility && compatibility.warnings.length > 0 && (
                  <div role="alert" className="rounded border border-slate-600 bg-slate-900 p-2">
                    <p className="font-medium text-slate-100">Предупреждения о совместимости</p>
                    <ul className="list-disc pl-5">
                      {compatibility.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Block 2: Кейсы */}
          <section
            aria-label="Кейсы исполнителя"
            className="space-y-3 border-t border-slate-800 pt-3"
          >
            <h5 className="font-medium text-slate-100">Все кейсы ({contractor.cases.length})</h5>
            {contractor.cases.length === 0 && (
              <p className="text-slate-400">Кейсы пока не добавлены.</p>
            )}
            {contractor.cases.map((item) => (
              <div key={item.id} className="space-y-2 border-t border-slate-700 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h6 className="font-medium text-slate-100">
                    {item.title} · {item.clientIndustry}
                  </h6>
                  <button
                    type="button"
                    className={BUTTON}
                    aria-expanded={openCaseId === item.id}
                    onClick={() =>
                      setOpenCaseId((current) => (current === item.id ? null : item.id))
                    }
                  >
                    Подробнее о кейсе
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.projectKind && (
                    <span className={BADGE}>
                      {item.projectKind === 'commercial' ? 'Коммерческий' : 'Некоммерческий'}
                    </span>
                  )}
                  {item.origin === 'platform_safe_deal' && (
                    <span className={BADGE}>Безопасная сделка</span>
                  )}
                  {item.completionStatus && (
                    <span className={BADGE}>
                      {CASE_COMPLETION_STATUS_LABELS[item.completionStatus]}
                    </span>
                  )}
                  {item.verificationLevel === 'partially_verified' && (
                    <span className={BADGE}>Частично проверен</span>
                  )}
                  {item.hasVerifiedSafeDealMetrics && (
                    <span className={BADGE}>Проверенные метрики</span>
                  )}
                  {item.isNda && <span className={BADGE}>NDA</span>}
                </div>
                <p>Задача: {item.problemSolved}</p>
                <p>Решение: {item.solutionDelivered}</p>
                <p>
                  {SOLUTION_APPROACH_LABELS[item.approach]} · {item.usedAi ? 'С ИИ' : 'Без ИИ'} ·{' '}
                  {item.systemsInvolved.join(', ')}
                </p>
                <p>Подтверждённый результат: {item.verifiedResultKpi}</p>
                <p>
                  {item.timelineLabel} · {item.budgetLabel}
                </p>
                {openCaseId === item.id && (
                  <PortfolioCaseDetail
                    token={token}
                    caseId={item.id}
                    sessionId={sessionId}
                    fallbackCase={item}
                    contractorName={contractor.name}
                    onClose={() => setOpenCaseId(null)}
                  />
                )}
              </div>
            ))}
            {openCaseId && !findCaseById(openCaseId) && (
              <PortfolioCaseDetail
                token={token}
                caseId={openCaseId}
                sessionId={sessionId}
                contractorName={contractor.name}
                onClose={() => setOpenCaseId(null)}
              />
            )}
          </section>

          {/* Block 3: Репутация */}
          <section
            aria-label="Репутация исполнителя"
            className="space-y-3 border-t border-slate-800 pt-3"
          >
            <h5 className="font-medium text-slate-100">Репутация и проверенные результаты</h5>
            {snapshot ? (
              <div className="space-y-3">
                <CompetencyBadges
                  items={snapshot.professional.confirmedCompetencies}
                  heading="Подтверждённые компетенции (3 уровня доказательности)"
                />
                <CompetencyBadges
                  items={snapshot.professional.declaredCompetencies}
                  heading="Заявленные в профиле компетенции"
                />
                <div className="space-y-1 rounded border border-slate-800 bg-slate-950 p-3 text-xs">
                  <p className="font-medium text-slate-100">
                    Транзакционные показатели безопасных сделок
                  </p>
                  <TransactionalReputationSummaryBlock
                    contractor={contractor}
                    snapshot={snapshot}
                  />
                </div>
                {snapshot.incompletePublicResultsNotice && (
                  <p
                    role="note"
                    className="rounded border border-slate-600 bg-slate-950 p-2 text-xs text-slate-200"
                  >
                    {snapshot.incompletePublicResultsNotice}
                  </p>
                )}
                {snapshot.verifiedImplementationResults.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-300">
                      Публично раскрытые результаты внедрений (FLOW 05)
                    </p>
                    <VerifiedMetricList metrics={snapshot.verifiedImplementationResults} />
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Публично раскрытых результатов внедрений по безопасным сделкам пока нет.
                  </p>
                )}
              </div>
            ) : (
              <TransactionalReputationSummaryBlock contractor={contractor} />
            )}
          </section>

          {/* Block 4: Награды */}
          <section
            aria-label="Награды и достижения"
            className="space-y-2 border-t border-slate-800 pt-3"
          >
            <h5 className="font-medium text-slate-100">Награды и достижения</h5>
            {contractor.publicAchievements && contractor.publicAchievements.length > 0 ? (
              <ul className="space-y-2 text-xs">
                {contractor.publicAchievements.map((ach) => (
                  <li key={ach.id} className="rounded border border-slate-800 bg-slate-950 p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-slate-100">{ach.title}</strong>
                      <span className={BADGE}>{ach.verified ? 'Подтверждено' : 'Заявлено'}</span>
                      {ach.year && <span className="text-slate-400">{ach.year}</span>}
                    </div>
                    <p className="text-slate-300">
                      {ach.organizer} · {ach.resultOrPlace}
                      {ach.contractorRole ? ` (${ach.contractorRole})` : ''}
                    </p>
                    {ach.proofUrl && (
                      <a
                        href={ach.proofUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-4 hover:text-white"
                      >
                        Подтверждение
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400">
                Публичных наград и сертификатов пока не указано.
              </p>
            )}
          </section>

          {onSelect && (
            <button type="button" className={BUTTON} disabled={disabled} onClick={onSelect}>
              {resolvedActionLabel}
            </button>
          )}

          {onFastTrackPropose && (
            <button
              type="button"
              className={BUTTON}
              disabled={disabled}
              onClick={onFastTrackPropose}
            >
              Предложить новый проект (Fast-Track)
            </button>
          )}
        </div>
      )}
    </section>
  );
}

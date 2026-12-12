import {
  CASE_COMPLETION_STATUS_LABELS,
  type ContractorCaseStudy,
  IMPLEMENTATION_EFFECT_STATE_LABELS,
  type PublicPortfolioCaseDetail,
  SOLUTION_APPROACH_LABELS,
  type VerifiedImplementationMetricPublic,
} from '@app/shared';
import { usePublicCaseDetail } from './use-project-matching';

const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700 disabled:opacity-50';
const PANEL = 'min-w-0 space-y-3 rounded border border-slate-700 p-4 text-sm wrap-anywhere';
const BADGE = 'inline-block rounded border border-slate-600 px-2 py-1 text-xs';

const VERIFICATION_LEVEL_LABELS: Record<'verified' | 'partially_verified' | 'declared', string> = {
  verified: 'Подтверждённый кейс',
  partially_verified: 'Частично подтверждённый кейс',
  declared: 'Заявленный кейс',
};

export function VerifiedMetricList({
  metrics,
}: {
  metrics: ReadonlyArray<VerifiedImplementationMetricPublic>;
}) {
  if (metrics.length === 0) return null;
  return (
    <ul className="space-y-2">
      {metrics.map((metric) => (
        <li
          key={metric.id}
          className="space-y-1 rounded border border-slate-800 bg-slate-950 p-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-sm text-slate-100">
              {metric.metricName} ({metric.unit})
            </strong>
            <span className={BADGE}>{IMPLEMENTATION_EFFECT_STATE_LABELS[metric.effectState]}</span>
            <span className={BADGE}>
              {metric.targetAchieved === true
                ? 'Целевой показатель достигнут'
                : metric.targetAchieved === false
                  ? 'Целевой показатель не достигнут'
                  : 'Целевое значение не оценивалось'}
            </span>
            <span className={BADGE}>{metric.verificationStatusLabel}</span>
          </div>
          <p className="text-slate-200">
            До: {metric.beforeValueLabel} → После: {metric.afterValueLabel} (
            {metric.actualChangeLabel})
          </p>
          {metric.agreedTargetLabel && (
            <p className="text-slate-400">Согласованный ориентир: {metric.agreedTargetLabel}</p>
          )}
          {metric.measurementPeriodLabel && (
            <p className="text-slate-400">Период замера: {metric.measurementPeriodLabel}</p>
          )}
          {metric.contextNote && <p className="text-slate-300">Контекст: {metric.contextNote}</p>}
        </li>
      ))}
    </ul>
  );
}

function buildFallbackDetail(
  fallbackCase: ContractorCaseStudy,
  contractorName?: string,
): PublicPortfolioCaseDetail {
  const completionStatus = fallbackCase.completionStatus ?? 'completed';
  const verificationStatus = fallbackCase.verificationLevel ?? 'declared';
  return {
    id: fallbackCase.id,
    contractorId: '',
    contractorName: contractorName ?? 'Исполнитель',
    title: fallbackCase.title,
    projectKind: fallbackCase.projectKind ?? 'commercial',
    origin: fallbackCase.origin ?? 'external',
    industry: fallbackCase.clientIndustry || null,
    businessProblem: fallbackCase.problemSolved,
    solutionDelivered: fallbackCase.solutionDelivered,
    businessProcesses: fallbackCase.businessProcesses ?? [],
    servicesProvided: fallbackCase.servicesProvided ?? [],
    solutionTypes: fallbackCase.solutionTypes ?? [SOLUTION_APPROACH_LABELS[fallbackCase.approach]],
    technologies: fallbackCase.systemsInvolved,
    contractorRole: fallbackCase.contractorRole ?? 'Исполнитель проекта',
    personalContribution: fallbackCase.personalContribution ?? fallbackCase.solutionDelivered,
    periodLabel: fallbackCase.timelineLabel,
    completionStatus,
    completionNotice:
      completionStatus === 'in_progress_confirmed_participation'
        ? 'Подтверждено только участие исполнителя; проект не завершён.'
        : 'Проект завершён.',
    costLabel: fallbackCase.budgetLabel,
    mediaLinks: [],
    isNda: Boolean(fallbackCase.isNda),
    ndaNotice: fallbackCase.isNda
      ? 'Часть сведений о клиенте и коммерческих параметрах скрыта по условиям NDA.'
      : null,
    verificationStatus,
    verificationStatusLabel: VERIFICATION_LEVEL_LABELS[verificationStatus],
    confirmedFacts: fallbackCase.verifiedFacts ?? [],
    verifiedResults: fallbackCase.verifiedImplementationResults ?? [],
    projectRelevanceContext: null,
  };
}

export interface PortfolioCaseDetailProps {
  token?: string | null;
  caseId: string;
  sessionId?: string | null;
  fallbackCase?: ContractorCaseStudy | null;
  contractorName?: string;
  onClose: () => void;
}

/**
 * Screen 06.04 — Detailed Portfolio Case Card (guest & customer read-only).
 */
export function PortfolioCaseDetail({
  token,
  caseId,
  sessionId,
  fallbackCase,
  contractorName,
  onClose,
}: PortfolioCaseDetailProps) {
  const query = usePublicCaseDetail(token, caseId, sessionId);
  const detail =
    query.data ?? (fallbackCase ? buildFallbackDetail(fallbackCase, contractorName) : null);

  return (
    <section
      aria-label={detail ? `Карточка кейса: ${detail.title}` : 'Карточка кейса'}
      className={`${PANEL} bg-slate-950`}
    >
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="space-y-1">
          <p className="text-xs text-slate-400">Экран 06.04 · Карточка кейса портфолио</p>
          <h6 className="text-base font-medium text-slate-100">
            {detail?.title ?? 'Загрузка кейса…'}
          </h6>
          {detail?.contractorName && (
            <p className="text-xs text-slate-400">Исполнитель: {detail.contractorName}</p>
          )}
        </div>
        <button type="button" className={BUTTON} onClick={onClose}>
          Закрыть кейс
        </button>
      </header>

      {query.isPending && !detail && <p role="status">Загрузка подробной карточки кейса…</p>}
      {query.error && !detail && <p role="alert">{query.error.message}</p>}
      {!query.isPending && !query.error && !detail && (
        <p role="status">Подробная информация о кейсе недоступна.</p>
      )}

      {detail && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <span className={BADGE}>
              {detail.projectKind === 'commercial'
                ? 'Коммерческий проект'
                : 'Некоммерческий проект'}
            </span>
            <span className={BADGE}>
              {detail.origin === 'platform_safe_deal'
                ? 'Безопасная сделка на платформе'
                : 'Внешний кейс'}
            </span>
            <span className={BADGE}>{detail.verificationStatusLabel}</span>
            <span className={BADGE}>{CASE_COMPLETION_STATUS_LABELS[detail.completionStatus]}</span>
            {detail.isNda && <span className={BADGE}>NDA</span>}
          </div>

          {detail.completionStatus === 'in_progress_confirmed_participation' ? (
            <p
              role="status"
              className="rounded border border-slate-600 bg-slate-900 p-2 text-xs text-slate-200"
            >
              Важно о завершённости: {detail.completionNotice}
            </p>
          ) : (
            detail.completionNotice && (
              <p className="text-xs text-slate-400">{detail.completionNotice}</p>
            )
          )}

          {detail.isNda && detail.ndaNotice && (
            <p
              role="note"
              className="rounded border border-slate-700 bg-slate-900 p-2 text-xs text-slate-300"
            >
              Конфиденциальность (NDA): {detail.ndaNotice}
            </p>
          )}

          {detail.projectRelevanceContext && (
            <div className="space-y-1 rounded border border-slate-700 bg-slate-900 p-3 text-xs">
              <p className="font-medium text-slate-100">
                Связь с проектом «{detail.projectRelevanceContext.projectTitle}»
              </p>
              {detail.projectRelevanceContext.matchedAspects.length > 0 && (
                <ul className="list-disc pl-5 text-slate-200">
                  {detail.projectRelevanceContext.matchedAspects.map((aspect) => (
                    <li key={aspect}>{aspect}</li>
                  ))}
                </ul>
              )}
              {detail.projectRelevanceContext.applicabilityNotes.length > 0 && (
                <ul className="list-disc pl-5 text-slate-300">
                  {detail.projectRelevanceContext.applicabilityNotes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="space-y-1">
            <p>
              <strong>Бизнес-задача:</strong> {detail.businessProblem}
            </p>
            <p>
              <strong>Реализованное решение:</strong> {detail.solutionDelivered}
            </p>
            <p>
              <strong>Роль исполнителя:</strong> {detail.contractorRole}
            </p>
            <p>
              <strong>Личный вклад:</strong> {detail.personalContribution}
            </p>
          </div>

          <dl className="grid gap-2 text-xs sm:grid-cols-2">
            {detail.industry && (
              <div className="rounded border border-slate-800 p-2">
                <dt className="text-slate-400">Отрасль</dt>
                <dd className="text-slate-100">{detail.industry}</dd>
              </div>
            )}
            <div className="rounded border border-slate-800 p-2">
              <dt className="text-slate-400">Срок и стоимость</dt>
              <dd className="text-slate-100">
                {detail.periodLabel} · {detail.costLabel}
              </dd>
            </div>
            {detail.servicesProvided.length > 0 && (
              <div className="rounded border border-slate-800 p-2">
                <dt className="text-slate-400">Услуги</dt>
                <dd className="text-slate-100">{detail.servicesProvided.join(', ')}</dd>
              </div>
            )}
            {detail.solutionTypes.length > 0 && (
              <div className="rounded border border-slate-800 p-2">
                <dt className="text-slate-400">Типы решений</dt>
                <dd className="text-slate-100">{detail.solutionTypes.join(', ')}</dd>
              </div>
            )}
            {detail.technologies.length > 0 && (
              <div className="rounded border border-slate-800 p-2">
                <dt className="text-slate-400">Технологии</dt>
                <dd className="text-slate-100">{detail.technologies.join(', ')}</dd>
              </div>
            )}
            {detail.businessProcesses.length > 0 && (
              <div className="rounded border border-slate-800 p-2">
                <dt className="text-slate-400">Бизнес-процессы</dt>
                <dd className="text-slate-100">{detail.businessProcesses.join(', ')}</dd>
              </div>
            )}
          </dl>

          {detail.confirmedFacts.length > 0 && (
            <div className="space-y-1 rounded border border-slate-800 bg-slate-900/60 p-3 text-xs">
              <p className="font-medium text-slate-100">Подтверждённые факты проверки</p>
              <ul className="list-disc pl-5 text-slate-200">
                {detail.confirmedFacts.map((fact) => (
                  <li key={fact}>{fact}</li>
                ))}
              </ul>
            </div>
          )}

          {detail.verifiedResults.length > 0 ? (
            <div className="space-y-2">
              <p className="font-medium text-slate-100">
                Проверенные результаты внедрения (FLOW 05)
              </p>
              <VerifiedMetricList metrics={detail.verifiedResults} />
            </div>
          ) : (
            fallbackCase?.verifiedResultKpi && (
              <p className="text-xs text-slate-300">
                Заявленный / подтверждённый результат: {fallbackCase.verifiedResultKpi}
              </p>
            )
          )}

          {detail.mediaLinks.length > 0 && (
            <div className="text-xs">
              <p className="font-medium text-slate-300">Ссылки и материалы</p>
              <ul className="list-disc pl-5">
                {detail.mediaLinks.map((link) => (
                  <li key={link}>
                    <a
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-4 hover:text-white"
                    >
                      {link}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

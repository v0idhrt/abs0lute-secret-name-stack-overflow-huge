import {
  CONTRACTOR_ORGANIZATION_LABELS,
  CONTRACTOR_VERIFICATION_LABELS,
  type ContractorSummary,
  SOLUTION_APPROACH_LABELS,
  TRANSACTIONAL_RELIABILITY_LABELS,
} from '@app/shared';
import { useContractorProfile } from './use-project-matching';

export const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700 disabled:opacity-50';
export const PANEL = 'min-w-0 space-y-3 rounded border border-slate-700 p-4 text-sm wrap-anywhere';
export const BADGE = 'inline-block rounded border border-slate-600 px-2 py-1 text-xs';

export function ContractorInfo({ contractor: c }: { contractor: ContractorSummary }) {
  return (
    <>
      <header>
        <h5 className="font-medium">{c.name}</h5>
        <p>{c.headline}</p>
        <p className="text-slate-400">
          {c.city} · {CONTRACTOR_ORGANIZATION_LABELS[c.organizationType]}
        </p>
        <p>{c.description}</p>
      </header>
      <div>
        <h6 className="font-medium">Компетенции и услуги</h6>
        <p>{c.competencies.join(', ')}</p>
        <p>{c.services.join(', ')}</p>
        <p>Системы: {c.systemsStack.join(', ') || 'Не указаны'}</p>
      </div>
      <div>
        <h6 className="font-medium">Репутация и статус проверки</h6>
        <p>
          Рейтинг {c.reputationScore} из 5 · Завершено пилотов: {c.completedPilotsCount}
        </p>
        <span className={BADGE}>{CONTRACTOR_VERIFICATION_LABELS[c.verificationStatus]}</span>
      </div>
      <div>
        <h6 className="font-medium">Транзакционная надёжность и профессиональная репутация</h6>
        {c.transactionalReputation ? (
          <>
            <span className={BADGE}>
              {TRANSACTIONAL_RELIABILITY_LABELS[c.transactionalReputation.level]}
            </span>
            <p>Завершено безопасных сделок: {c.transactionalReputation.completedSafeDealsCount}</p>
            <p>
              В срок:{' '}
              {c.transactionalReputation.onTimeRatePercent === null
                ? c.transactionalReputation.onTimeProjectsCount
                : `${c.transactionalReputation.onTimeProjectsCount} (${c.transactionalReputation.onTimeRatePercent}%)`}
            </p>
            <p>
              С проверенными метриками: {c.transactionalReputation.verifiedMetricsProjectsCount}
            </p>
          </>
        ) : (
          <p>История безопасных сделок отсутствует.</p>
        )}
        {c.professionalReputation && (
          <p>
            Профессиональная репутация: {c.professionalReputation.summaryLabel} ·{' '}
            {c.professionalReputation.score}/100
          </p>
        )}
      </div>
    </>
  );
}

interface ProfileProps {
  token: string;
  sessionId: string;
  contractorId: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  onClose: () => void;
}

export function ContractorProfile({
  token,
  sessionId,
  contractorId,
  selected,
  disabled,
  onSelect,
  onClose,
}: ProfileProps) {
  const { data, isPending, error } = useContractorProfile(token, contractorId, sessionId);
  const contractor = data?.contractor;
  return (
    <section aria-label="Профиль подрядчика" className={PANEL}>
      <button type="button" className={BUTTON} onClick={onClose}>
        Закрыть
      </button>
      {isPending && <p role="status">Загрузка профиля…</p>}
      {error && <p role="alert">{error.message}</p>}
      {contractor && (
        <>
          <ContractorInfo contractor={contractor} />
          <p>Отрасли: {contractor.industries.join(', ')}</p>
          <p>
            Решения:{' '}
            {contractor.supportedApproaches.map((key) => SOLUTION_APPROACH_LABELS[key]).join(', ')}
          </p>
          <p>
            Типовой проект: {contractor.typicalTimelineLabel} · {contractor.typicalBudgetRangeLabel}
          </p>
          <p>{contractor.verifiedResultsSummary.join(' · ')}</p>
          <h5 className="font-medium">Все кейсы</h5>
          {contractor.cases.map((item) => (
            <div key={item.id} className="border-t border-slate-700 pt-2">
              <h6>
                {item.title} · {item.clientIndustry}
              </h6>
              <div className="flex flex-wrap gap-2">
                {item.origin === 'platform_safe_deal' && (
                  <span className={BADGE}>Безопасная сделка</span>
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
            </div>
          ))}
          <button type="button" className={BUTTON} disabled={disabled} onClick={onSelect}>
            {selected ? 'Снять выбор' : 'Выбрать подрядчика'}
          </button>
        </>
      )}
    </section>
  );
}

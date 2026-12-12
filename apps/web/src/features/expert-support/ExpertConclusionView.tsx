import {
  EXPERT_CASCADE_TARGET_LABELS,
  EXPERT_CHANGE_CRITICALITY_LABELS,
  EXPERT_CONCLUSION_FRESHNESS_LABELS,
  EXPERT_CUSTOMER_DECISION_LABELS,
  EXPERT_OVERALL_RESULT_LABELS,
  EXPERT_RECALCULATED_DOMAIN_LABELS,
  EXPERT_RETURN_FLOW_STAGE_LABELS,
  EXPERT_SECTION_REVIEW_TARGET_LABELS,
  EXPERT_SECTION_REVIEW_VERDICT_LABELS,
  type ExpertConclusion,
  type ExpertRequest,
  type ExpertReturnFlowStage,
} from '@app/shared';
import { useId, useState } from 'react';
import { useDecideExpertConclusion } from './use-expert-support';

const SECTION_CLASS = 'space-y-2 rounded border border-slate-800 bg-slate-900/50 p-3 text-xs';
const BADGE_CLASS =
  'inline-block rounded border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200';
const BUTTON_PRIMARY =
  'rounded border border-slate-500 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50';
const BUTTON_SECONDARY =
  'rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50';
const TEXTAREA_CLASS =
  'mt-1 block w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';

const PUBLICATION_STATUS_LABELS: Record<ExpertConclusion['publicationStatus'], string> = {
  published: 'Опубликовано',
  superseded: 'Заменено новой версией',
  withdrawn: 'Отозвано экспертом',
};

function formatDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleString('ru-RU');
}

export interface ExpertConclusionViewProps {
  token: string;
  sessionId: string;
  request: ExpertRequest;
  onReturnToMainFlow?: (returnStage: ExpertReturnFlowStage) => void;
}

function ConclusionDetails({
  conclusion,
  effectiveFreshness,
}: {
  conclusion: ExpertConclusion;
  effectiveFreshness: ExpertConclusion['freshness'];
}) {
  const snapshot = conclusion.reviewedSnapshotVersion;

  return (
    <div className="space-y-3">
      {/* Header summary */}
      <div className={SECTION_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={BADGE_CLASS}>Версия заключения v{conclusion.version}</span>
            <span className={BADGE_CLASS}>
              {EXPERT_OVERALL_RESULT_LABELS[conclusion.overallResult]}
            </span>
            <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300">
              {PUBLICATION_STATUS_LABELS[conclusion.publicationStatus]}
            </span>
          </div>
          <span className="text-[11px] text-slate-400">
            Эксперт: {conclusion.expertName} · {formatDateTime(conclusion.publishedAt)}
          </span>
        </div>

        <dl className="grid gap-2 border-t border-slate-800 pt-2 sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Актуальность заключения</dt>
            <dd className="font-medium text-slate-100">
              {EXPERT_CONCLUSION_FRESHNESS_LABELS[effectiveFreshness]}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Решение заказчика</dt>
            <dd className="font-medium text-slate-100">
              {EXPERT_CUSTOMER_DECISION_LABELS[conclusion.customerDecision]}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Версия проверенных материалов проекта</dt>
            <dd className="text-slate-200">
              Этап: {snapshot.sessionStatus} · Редакция проблемы #{snapshot.proposalRevision} ·{' '}
              {snapshot.tzVersion ? `ТЗ v${snapshot.tzVersion}` : 'ТЗ ещё не сформировано'} ·
              Ответов диагностики: {snapshot.turnsCount}
            </dd>
          </div>
        </dl>

        <div className="border-t border-slate-800 pt-2">
          <p className="font-medium text-slate-300">Краткое резюме</p>
          <p className="mt-1 whitespace-pre-wrap text-slate-100">{conclusion.shortSummary}</p>
        </div>

        {conclusion.customerDecisionNote && (
          <div className="border-t border-slate-800 pt-2">
            <p className="font-medium text-slate-300">Комментарий заказчика к решению</p>
            <p className="mt-0.5 whitespace-pre-wrap text-slate-200">
              {conclusion.customerDecisionNote}
            </p>
          </div>
        )}

        {conclusion.appliedAt && (
          <div className="space-y-1 rounded border border-emerald-700/60 bg-emerald-950/30 p-2.5 text-emerald-100">
            <p className="font-medium">
              Рекомендации применены ({formatDateTime(conclusion.appliedAt)})
              {conclusion.appliedResultTzVersion
                ? ` · Сформирована версия ТЗ v${conclusion.appliedResultTzVersion}`
                : ''}
            </p>
            {conclusion.recalculatedDomains.length > 0 && (
              <ul className="list-disc pl-4 text-[11px]">
                {conclusion.recalculatedDomains.map((domain) => (
                  <li key={domain}>{EXPERT_RECALCULATED_DOMAIN_LABELS[domain]}</li>
                ))}
              </ul>
            )}
            {conclusion.addedToRagCaseId && (
              <p className="text-[11px]">
                Обезличенный прецедент добавлен в базу RAG ({conclusion.addedToRagCaseId}).
              </p>
            )}
          </div>
        )}
      </div>

      {/* Проверенные разделы */}
      <section aria-label="Проверенные разделы" className={SECTION_CLASS}>
        <h5 className="font-semibold text-slate-100">
          Проверенные разделы ({conclusion.reviewedSections.length})
        </h5>
        <ul className="space-y-2">
          {conclusion.reviewedSections.map((section) => (
            <li
              key={section.section}
              className="space-y-1 rounded border border-slate-800 bg-slate-950/60 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-slate-100">
                  {EXPERT_SECTION_REVIEW_TARGET_LABELS[section.section]}
                </strong>
                <span className={BADGE_CLASS}>
                  {EXPERT_SECTION_REVIEW_VERDICT_LABELS[section.verdict]}
                </span>
              </div>
              <p className="text-slate-200">{section.rationale}</p>
              {section.proposedChangeSummary && (
                <p className="text-slate-300">
                  <span className="text-slate-400">Предлагаемое изменение:</span>{' '}
                  {section.proposedChangeSummary}
                </p>
              )}
              {section.missingInformation && (
                <p className="text-slate-300">
                  <span className="text-slate-400">Недостающие данные:</span>{' '}
                  {section.missingInformation}
                </p>
              )}
              {section.risksAndConstraints && (
                <p className="text-slate-300">
                  <span className="text-slate-400">Риски и ограничения:</span>{' '}
                  {section.risksAndConstraints}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Обнаруженные проблемы */}
      {conclusion.identifiedProblems.length > 0 && (
        <section aria-label="Обнаруженные проблемы" className={SECTION_CLASS}>
          <h5 className="font-semibold text-slate-100">Обнаруженные проблемы</h5>
          <ul className="list-disc space-y-1 pl-4 text-slate-200">
            {conclusion.identifiedProblems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Предлагаемые изменения */}
      {conclusion.proposedChanges.length > 0 && (
        <section aria-label="Предлагаемые изменения" className={SECTION_CLASS}>
          <h5 className="font-semibold text-slate-100">
            Предлагаемые изменения ({conclusion.proposedChanges.length})
          </h5>
          <ul className="space-y-2">
            {conclusion.proposedChanges.map((change) => (
              <li
                key={change.id}
                className="space-y-1.5 rounded border border-slate-700 bg-slate-950/70 p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-slate-100">
                    {EXPERT_CASCADE_TARGET_LABELS[change.targetSection]}
                  </strong>
                  <span className={BADGE_CLASS}>
                    {EXPERT_CHANGE_CRITICALITY_LABELS[change.criticality]}
                  </span>
                </div>
                <dl className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded border border-slate-800 bg-slate-900/60 p-2">
                    <dt className="text-[11px] text-slate-400">Исходное значение</dt>
                    <dd className="mt-0.5 text-slate-200">{change.originalValue}</dd>
                  </div>
                  <div className="rounded border border-slate-700 bg-slate-900 p-2">
                    <dt className="text-[11px] text-slate-400">Новое значение</dt>
                    <dd className="mt-0.5 font-medium text-slate-100">{change.newValue}</dd>
                  </div>
                </dl>
                <p className="text-slate-300">
                  <span className="text-slate-400">Обоснование:</span> {change.rationale}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Альтернативные решения */}
      {conclusion.alternativeSolutions.length > 0 && (
        <section aria-label="Альтернативные решения" className={SECTION_CLASS}>
          <h5 className="font-semibold text-slate-100">Альтернативные решения</h5>
          <ul className="list-disc space-y-1 pl-4 text-slate-200">
            {conclusion.alternativeSolutions.map((solution) => (
              <li key={solution}>{solution}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Риски и ограничения */}
      {conclusion.risksAndConstraints.length > 0 && (
        <section aria-label="Риски и ограничения" className={SECTION_CLASS}>
          <h5 className="font-semibold text-slate-100">Риски и ограничения</h5>
          <ul className="list-disc space-y-1 pl-4 text-slate-200">
            {conclusion.risksAndConstraints.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Недостающие данные */}
      {conclusion.missingData.length > 0 && (
        <section aria-label="Недостающие данные" className={SECTION_CLASS}>
          <h5 className="font-semibold text-slate-100">Недостающие данные</h5>
          <ul className="list-disc space-y-1 pl-4 text-slate-200">
            {conclusion.missingData.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Дальнейшие действия */}
      <section aria-label="Дальнейшие действия" className={SECTION_CLASS}>
        <h5 className="font-semibold text-slate-100">Дальнейшие действия</h5>
        <p className="whitespace-pre-wrap text-slate-200">{conclusion.nextActions}</p>
      </section>

      {/* Дополнительные материалы */}
      {conclusion.additionalMaterials.length > 0 && (
        <section aria-label="Дополнительные материалы заключения" className={SECTION_CLASS}>
          <h5 className="font-semibold text-slate-100">Дополнительные материалы</h5>
          <ul className="space-y-1 text-slate-200">
            {conclusion.additionalMaterials.map((material) => (
              <li key={material.id}>
                {material.label}
                {material.url ? ` — ${material.url}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function ExpertConclusionView({
  token,
  sessionId,
  request,
  onReturnToMainFlow,
}: ExpertConclusionViewProps) {
  const idPrefix = useId();
  const decisionMutation = useDecideExpertConclusion(token, sessionId);
  const [selectedConclusionId, setSelectedConclusionId] = useState<string | null>(null);
  const [showRevisionForm, setShowRevisionForm] = useState(false);
  const [decisionNote, setDecisionNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [decisionFeedback, setDecisionFeedback] = useState<string | null>(null);

  const conclusions = request.conclusions;
  const latest = request.latestConclusion ?? conclusions[0] ?? null;

  if (!latest) {
    return (
      <section
        aria-label="Экспертное заключение"
        className="rounded border border-slate-800 bg-slate-900/40 p-3 text-xs text-slate-400"
      >
        <h5 className="font-semibold text-slate-200">Экран 07.05 — Экспертное заключение</h5>
        <p className="mt-1">
          Заключение ещё не опубликовано. После завершения проверки экспертом оно появится здесь.
        </p>
      </section>
    );
  }

  const displayedConclusion =
    conclusions.find((item) => item.id === selectedConclusionId) ?? latest;
  const isViewingLatest = displayedConclusion.id === latest.id;
  const effectiveFreshness = isViewingLatest
    ? request.conclusionFreshness
    : displayedConclusion.freshness;

  const isConclusionActionable =
    isViewingLatest &&
    request.status === 'CONCLUSION_READY' &&
    displayedConclusion.publicationStatus === 'published' &&
    displayedConclusion.appliedAt === null;

  const isOutdated = effectiveFreshness === 'outdated_project_changed';
  const remainingRevisions = Math.max(0, request.serviceTerms.maxRevisions - request.revisionsUsed);

  const handleDecision = async (
    decision: 'accept' | 'reject' | 'request_revision' | 'complete',
  ) => {
    setLocalError(null);
    setDecisionFeedback(null);

    const trimmedNote = decisionNote.trim();
    if (decision === 'request_revision' && trimmedNote.length < 3) {
      setLocalError('Опишите, что именно нужно уточнить в заключении (минимум 3 символа)');
      return;
    }

    try {
      const response = await decisionMutation.mutateAsync({
        requestId: request.id,
        input: {
          decision,
          ...(trimmedNote.length > 0 ? { note: trimmedNote } : {}),
        },
      });
      setShowRevisionForm(false);
      setDecisionNote('');

      if (decision === 'accept') {
        setDecisionFeedback(
          response.updatedTzVersion
            ? `Рекомендации применены. Сформирована версия ТЗ v${response.updatedTzVersion}.`
            : 'Рекомендации эксперта применены к проекту.',
        );
        onReturnToMainFlow?.(response.returnStage);
      } else if (decision === 'reject') {
        setDecisionFeedback('Рекомендации отклонены. Проект остался без изменений.');
      } else if (decision === 'request_revision') {
        setDecisionFeedback('Запрос на уточнение заключения отправлен эксперту.');
      } else {
        setDecisionFeedback('Экспертное сопровождение завершено.');
      }
    } catch (error) {
      setLocalError(
        error instanceof Error ? error.message : 'Не удалось обработать решение по заключению',
      );
    }
  };

  return (
    <section
      aria-label="Экспертное заключение"
      className="space-y-3 rounded-md border border-slate-700 bg-slate-950/70 p-4 text-sm text-slate-200"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <h5 className="text-sm font-semibold text-slate-100">
          Экран 07.05 — Экспертное заключение
        </h5>
        {conclusions.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-400">История версий:</span>
            {conclusions.map((item) => {
              const active = item.id === displayedConclusion.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedConclusionId(item.id)}
                  className={`rounded border px-2 py-0.5 text-[11px] ${
                    active
                      ? 'border-slate-400 bg-slate-800 text-slate-100'
                      : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  v{item.version} ({PUBLICATION_STATUS_LABELS[item.publicationStatus]})
                </button>
              );
            })}
          </div>
        )}
      </header>

      {isOutdated && (
        <div
          role="alert"
          className="rounded border border-amber-700/70 bg-amber-950/40 px-3 py-2 text-xs text-amber-100"
        >
          <strong>Внимание:</strong> проект изменился после проверки экспертом. Текущее заключение
          устарело — прямое применение рекомендаций заблокировано до актуализации заключения.
        </div>
      )}

      {request.hasActiveConcludedDeal && (
        <div
          role="alert"
          className="rounded border border-amber-700/70 bg-amber-950/40 px-3 py-2 text-xs text-amber-100"
        >
          По проекту уже заключена сделка — изменения вносятся через FLOW 02–04.
        </div>
      )}

      {localError && (
        <p
          role="alert"
          className="rounded border border-rose-700/70 bg-rose-950/40 px-3 py-2 text-xs text-rose-100"
        >
          {localError}
        </p>
      )}
      {decisionFeedback && (
        <p
          role="status"
          className="rounded border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-slate-100"
        >
          {decisionFeedback}
        </p>
      )}

      <ConclusionDetails conclusion={displayedConclusion} effectiveFreshness={effectiveFreshness} />

      {isConclusionActionable && (
        <fieldset
          disabled={decisionMutation.isPending}
          className="space-y-3 rounded border border-slate-700 bg-slate-900/60 p-3 text-xs"
        >
          <legend className="px-1 font-medium text-slate-200">
            Решение заказчика по заключению
          </legend>

          {showRevisionForm && (
            <div className="space-y-2">
              <label htmlFor={`${idPrefix}-revision-note`} className="block text-slate-300">
                Комментарий к запросу уточнения (осталось уточнений: {remainingRevisions})
              </label>
              <textarea
                id={`${idPrefix}-revision-note`}
                rows={3}
                maxLength={2000}
                value={decisionNote}
                onChange={(event) => setDecisionNote(event.target.value)}
                placeholder="Укажите, какие пункты заключения требуют пояснения или пересмотра"
                className={TEXTAREA_CLASS}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleDecision('request_revision')}
                  className={BUTTON_PRIMARY}
                >
                  Отправить запрос на уточнение
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowRevisionForm(false);
                    setLocalError(null);
                  }}
                  className={BUTTON_SECONDARY}
                >
                  Скрыть форму уточнения
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isOutdated || request.hasActiveConcludedDeal}
              onClick={() => void handleDecision('accept')}
              className={BUTTON_PRIMARY}
            >
              Применить рекомендации
            </button>
            <button
              type="button"
              onClick={() => void handleDecision('reject')}
              className={BUTTON_SECONDARY}
            >
              Отклонить
            </button>
            <button
              type="button"
              disabled={remainingRevisions === 0}
              onClick={() => {
                setShowRevisionForm(true);
                setLocalError(null);
              }}
              className={BUTTON_SECONDARY}
            >
              Запросить уточнение
              {remainingRevisions > 0 ? ` (${remainingRevisions})` : ' (лимит исчерпан)'}
            </button>
            <button
              type="button"
              onClick={() => void handleDecision('complete')}
              className={BUTTON_SECONDARY}
            >
              Завершить сопровождение
            </button>
          </div>
        </fieldset>
      )}

      {!isConclusionActionable && onReturnToMainFlow && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => onReturnToMainFlow(request.recommendedReturnStage)}
            className={BUTTON_SECONDARY}
          >
            Вернуться к основному этапу (
            {EXPERT_RETURN_FLOW_STAGE_LABELS[request.recommendedReturnStage]})
          </button>
        </div>
      )}
    </section>
  );
}

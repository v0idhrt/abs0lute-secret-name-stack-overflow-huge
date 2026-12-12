import {
  type DetectedPainCluster,
  DIAGNOSTIC_FUNCTION_L0_LABELS,
  type DiagnosticRagRetrieval,
  EXPERT_REQUEST_STATUS_LABELS,
  EXPERT_REVIEW_TRIGGER_LABELS,
  type ExpertRequest,
  type ExpertReviewRecord,
  RAG_COVERAGE_LEVEL_LABELS,
  SOLUTION_APPROACH_LABELS,
} from '@app/shared';
import { type useDiagnosticApproval, usePainSelection } from './use-diagnostic';

const SECTION = 'space-y-3 rounded-md border border-slate-700 p-3 text-xs text-slate-300';
const BADGE = 'inline-block rounded border border-slate-600 px-2 py-1 text-slate-200';
const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 text-slate-100 hover:bg-slate-700 disabled:opacity-50';
const INPUT =
  'mt-1 block w-full rounded border border-slate-700 bg-slate-950 p-2 text-sm text-slate-100';
type Approval = ReturnType<typeof useDiagnosticApproval>;

export function MixedPains({
  token,
  sessionId,
  pains,
}: {
  token: string;
  sessionId: string;
  pains: DetectedPainCluster[];
}) {
  const selection = usePainSelection(token, sessionId, pains[0]?.id ?? '');
  return (
    <section aria-label="Декомпозиция смеси болей" className={SECTION}>
      <fieldset disabled={selection.isPending} className="space-y-2">
        <legend className="text-sm font-medium text-slate-100">
          Смесь болей. Выберите одну задачу для пилота
        </legend>
        {pains.map((pain) => (
          <label
            key={pain.id}
            className="flex items-start gap-2 rounded border border-slate-800 p-2"
          >
            <input
              type="radio"
              name="primaryPainId"
              value={pain.id}
              checked={selection.primaryPainId === pain.id}
              onChange={() => selection.setPrimaryPainId(pain.id)}
            />
            <span>
              <strong>{pain.title}</strong> ·{' '}
              {DIAGNOSTIC_FUNCTION_L0_LABELS[pain.businessFunctionL0]}
              <span className="block">{pain.fragment}</span>
            </span>
          </label>
        ))}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={selection.saveOthers}
            onChange={(e) => selection.setSaveOthers(e.target.checked)}
          />
          Сохранить остальные боли в черновики обращений
        </label>
        <button type="button" className={BUTTON} onClick={selection.submit}>
          Сфокусироваться на выбранной задаче
        </button>
      </fieldset>
      {selection.error && <p role="alert">{selection.error.message}</p>}
    </section>
  );
}

export function RagPrecedents({
  retrieval,
  onOpenExpertSupport,
}: {
  retrieval: DiagnosticRagRetrieval;
  onOpenExpertSupport?: () => void;
}) {
  return (
    <section aria-label="База прецедентов RAG (проблема → решение)" className={SECTION}>
      <h4 className="text-sm font-medium text-slate-100">
        База прецедентов RAG (проблема → решение)
      </h4>
      <p>{RAG_COVERAGE_LEVEL_LABELS[retrieval.coverage]}</p>
      {retrieval.coverage === 'none' && (
        <div className="space-y-2 border-l-2 border-slate-400 pl-3">
          <strong>Проблемы нет в RAG. Рекомендуем шаг 4.1 — Утв. ТЗ с тех. экспертом.</strong>
          {retrieval.outOfRagFallbackReason && <p>{retrieval.outOfRagFallbackReason}</p>}
          {onOpenExpertSupport && (
            <div>
              <button type="button" className={BUTTON} onClick={onOpenExpertSupport}>
                Открыть экспертное сопровождение (FLOW 07)
              </button>
            </div>
          )}
        </div>
      )}
      {retrieval.matches.length > 0 && (
        <ol className="space-y-2">
          {retrieval.matches.map((match) => (
            <li key={match.id} className="space-y-1 border-t border-slate-800 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <strong>{match.clusterTitle}</strong>
                <span>Сходство {Math.round(match.similarity * 100)}%</span>
                <span>{SOLUTION_APPROACH_LABELS[match.recommendedApproach]}</span>
                <span className={BADGE}>{match.isAiNeeded ? 'С ИИ' : 'Без ИИ'}</span>
              </div>
              <p>
                {match.problemSummary} → {match.solutionBlueprint}
              </p>
              <p>Ожидаемый KPI пилота: {match.expectedPilotKpi}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function CustomerNoteEditor({ approval }: { approval: Approval }) {
  return (
    <fieldset className="space-y-2" disabled={approval.isPending}>
      <label className="block">
        Дополнительные примечания заказчика
        <textarea
          className={INPUT}
          rows={2}
          maxLength={2000}
          value={approval.customerNote}
          onChange={(e) => approval.setNoteDraft(e.target.value)}
        />
      </label>
      <button className={BUTTON} type="button" onClick={approval.saveNote}>
        Сохранить примечание к ТЗ
      </button>
      {approval.noteError && <p role="alert">{approval.noteError.message}</p>}
    </fieldset>
  );
}

export function ExpertReviewSection({
  review,
  approval,
  isConfirming,
  ragCoverage,
  activeExpertRequest,
  onOpenExpertSupport,
}: {
  review: ExpertReviewRecord | null | undefined;
  approval: Approval;
  isConfirming: boolean;
  ragCoverage?: DiagnosticRagRetrieval['coverage'];
  activeExpertRequest?: ExpertRequest | null;
  onOpenExpertSupport?: () => void;
}) {
  const hasSubmittedFlow07 = Boolean(activeExpertRequest && activeExpertRequest.status !== 'DRAFT');
  const hasDraftFlow07 = activeExpertRequest?.status === 'DRAFT';

  return (
    <section aria-label="Проверка ТЗ с тех. экспертом" className={SECTION}>
      <h4 className="font-medium text-sm text-slate-100">Проверка ТЗ с тех. экспертом</h4>
      {(approval.recommendation || ragCoverage === 'none') && (
        <p className={BADGE}>
          Рекомендуем проверку.{' '}
          {EXPERT_REVIEW_TRIGGER_LABELS[approval.recommendation ?? 'out_of_rag']}
        </p>
      )}
      {onOpenExpertSupport && (
        <div className="space-y-2 rounded border border-slate-700 bg-slate-950/60 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-slate-100">Экспертное сопровождение (FLOW 07)</span>
            {activeExpertRequest && (
              <span className={BADGE}>
                {activeExpertRequest.requestNumber} ·{' '}
                {EXPERT_REQUEST_STATUS_LABELS[activeExpertRequest.status]}
              </span>
            )}
          </div>
          {hasDraftFlow07 && (
            <p className="text-slate-300">
              Сохранён черновик заявки {activeExpertRequest?.requestNumber} — можно продолжить
              оформление и отправить эксперту.
            </p>
          )}
          <button type="button" className={BUTTON} onClick={onOpenExpertSupport}>
            {hasSubmittedFlow07
              ? 'Открыть активную заявку экспертного сопровождения (FLOW 07)'
              : 'Обратиться к эксперту (FLOW 07)'}
          </button>
        </div>
      )}
      <p>
        Депозит ревью (5 000 ₽) на 100% засчитывается в счёт эскроу пилота при выборе исполнителя
      </p>
      {!review && (
        <fieldset className="space-y-2" disabled={approval.isPending || isConfirming}>
          <label className="block">
            Комментарий или вопрос тех. эксперту (необязательно)
            <textarea
              className={INPUT}
              rows={2}
              maxLength={2000}
              value={approval.comment}
              onChange={(e) => approval.setComment(e.target.value)}
            />
          </label>
          <button type="button" className={BUTTON} onClick={approval.requestReview}>
            Отправить ТЗ тех. эксперту (шаг 4.1)
          </button>
        </fieldset>
      )}
      {review?.status === 'pending' && (
        <>
          <span className={BADGE}>Ожидается ответ тех. эксперта</span>
          <p>{EXPERT_REVIEW_TRIGGER_LABELS[review.triggerReason]}</p>
          {review.customerComment && <p>{review.customerComment}</p>}
          <fieldset
            disabled={approval.isPending || isConfirming}
            className="space-y-2 rounded border border-slate-700 p-3"
          >
            <legend>[Схематично для прототипа] Ответ тех. эксперта</legend>
            <label className="block">
              Заключение тех. эксперта
              <textarea
                className={INPUT}
                rows={2}
                maxLength={2000}
                value={approval.conclusion}
                onChange={(e) => approval.setConclusion(e.target.value)}
              />
            </label>
            <button type="button" className={BUTTON} onClick={approval.resolveReview}>
              Симулировать утверждение ТЗ тех. экспертом
            </button>
          </fieldset>
        </>
      )}
      {review?.status === 'approved_by_expert' && (
        <div className="space-y-2">
          <strong className={BADGE}>ТЗ утверждено с тех. экспертом</strong>
          <p>{review.expertName}</p>
          <p>{review.expertConclusion}</p>
          {review.addedToRagCaseId && (
            <span className={BADGE}>Кейс сохранён в базу RAG ({review.addedToRagCaseId})</span>
          )}
        </div>
      )}
      {approval.reviewError && <p role="alert">{approval.reviewError.message}</p>}
    </section>
  );
}

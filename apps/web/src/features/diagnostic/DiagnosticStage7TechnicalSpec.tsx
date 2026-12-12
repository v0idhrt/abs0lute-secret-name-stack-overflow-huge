import {
  DESIRED_TIMELINE_LABELS,
  type DiagnosticFinalResult,
  type DiagnosticSession,
  SOLUTION_APPROACH_LABELS,
} from '@app/shared';
import { CustomerNoteEditor, ExpertReviewSection } from './DiagnosticPipeline';
import { DiagnosticResultCard } from './DiagnosticResultCard';
import type { useDiagnosticApproval } from './use-diagnostic';

const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 hover:bg-slate-700 disabled:opacity-50';

interface Props {
  result: DiagnosticFinalResult;
  review: DiagnosticSession['expertReview'];
  approval: ReturnType<typeof useDiagnosticApproval>;
}

export function DiagnosticStage7TechnicalSpec({ result, review, approval }: Props) {
  const spec = result.technicalSpec;
  const details = <DiagnosticResultCard result={result} reviewStatus={review?.status} />;
  return (
    <section
      aria-label="Техническое задание"
      className="space-y-4 text-sm text-slate-200 wrap-anywhere"
    >
      <h4 className="font-medium">Этап 7. Формирование технического задания</h4>
      <p>
        Основной текст ТЗ напрямую не редактируется. Для изменения требований вернитесь к
        диагностике и подтвердите результат ещё раз. Система сформирует новую версию ТЗ.
      </p>
      {spec ? (
        <article className="space-y-4 rounded border border-slate-700 p-4">
          <span className="inline-block rounded border border-slate-600 px-2 py-1 text-xs">
            Версия ТЗ v{spec.version}
          </span>
          <h5 className="font-semibold">{spec.title}</h5>
          <p className="whitespace-pre-wrap">{spec.executiveSummary}</p>
          {spec.sections.map((section) => (
            <section key={section.id}>
              <h6 className="font-medium">{section.title}</h6>
              <p className="whitespace-pre-wrap">{section.content}</p>
            </section>
          ))}
          <div className="space-y-2 border-t border-slate-700 pt-3">
            <p>Рекомендуемое решение: {SOLUTION_APPROACH_LABELS[spec.recommendedApproach]}</p>
            <p>Необходимость ИИ: {spec.isAiNeeded ? 'Да' : 'Нет'}</p>
            <p>Рыночная стоимость: {spec.estimatedBudgetRange.formattedLabel}</p>
            {spec.definedBudgetRub !== null && (
              <p>Бюджет заказчика: {spec.definedBudgetRub.toLocaleString('ru-RU')} ₽</p>
            )}
            <p>Желаемый срок реализации: {DESIRED_TIMELINE_LABELS[spec.desiredTimeline]}</p>
          </div>
        </article>
      ) : (
        details
      )}
      <CustomerNoteEditor approval={approval} />
      {approval.specError && <p role="alert">{approval.specError.message}</p>}
      <fieldset className="flex flex-wrap gap-2" disabled={approval.isPending}>
        <button type="button" className={BUTTON} onClick={approval.reopen}>
          {spec?.approvedAt
            ? 'Вернуться к результатам диагностики'
            : 'Изменить существенные требования (вернуться к результатам диагностики)'}
        </button>
        {!spec?.approvedAt && (
          <button type="button" className={BUTTON} onClick={approval.approve}>
            Утвердить ТЗ и подобрать подрядчиков
          </button>
        )}
      </fieldset>
      {spec && (
        <details>
          <summary className="cursor-pointer">Подробности диагностики</summary>
          {details}
        </details>
      )}
      <ExpertReviewSection review={review} approval={approval} isConfirming={approval.isPending} />
    </section>
  );
}

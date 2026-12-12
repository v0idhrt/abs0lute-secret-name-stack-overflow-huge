import {
  AI_SUITABILITY_VERDICT_LABELS,
  DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS,
  type DiagnosticFactSource,
  type DiagnosticFinalResult,
  type ExpertReviewStatus,
  isExpertVerificationBadgeActive,
  SOLUTION_APPROACH_LABELS,
} from '@app/shared';
import { type ReactNode, useId } from 'react';

export interface DiagnosticResultCardProps {
  result: DiagnosticFinalResult;
  reviewStatus?: ExpertReviewStatus;
  noteEditor?: ReactNode;
}

const FACT_SOURCE_LABELS: Record<DiagnosticFactSource, string> = {
  business_profile: 'Профиль',
  initial_query: 'Запрос',
  answer: 'Ответ',
  document: 'Документ S3',
  website: 'Сайт',
};

const COMPLEXITY_LABELS: Record<'low' | 'medium' | 'high', string> = {
  low: 'Низкая сложность',
  medium: 'Средняя сложность',
  high: 'Высокая сложность',
};

export function DiagnosticResultCard({
  result,
  reviewStatus,
  noteEditor,
}: DiagnosticResultCardProps) {
  const constraintsId = useId();
  const { aiAssessment, taskCard, technicalSpec } = result;
  const expertBadgeActive = isExpertVerificationBadgeActive(technicalSpec);
  const expertBadgeStale = Boolean(
    technicalSpec &&
      typeof technicalSpec.expertVerifiedTzVersion === 'number' &&
      technicalSpec.expertVerifiedTzVersion !== technicalSpec.version,
  );
  const legacyExpertApproved =
    !expertBadgeActive &&
    !expertBadgeStale &&
    reviewStatus === 'approved_by_expert' &&
    technicalSpec?.expertVerifiedTzVersion === undefined;

  return (
    <div className="space-y-4">
      {/* Block 1: Honest AI-Necessity Assessment & Recommended Solution Class */}
      <section
        aria-label="Оценка необходимости ИИ и рекомендуемый класс решения"
        className="space-y-3 rounded-md border border-slate-700 bg-slate-950/70 p-4"
      >
        <header className="space-y-2 border-b border-slate-800 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-medium text-slate-100">
              Оценка необходимости ИИ и рекомендуемый класс решения
            </h4>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded border border-slate-500 bg-slate-800 px-2 py-0.5 font-medium text-slate-100">
                {aiAssessment.isAiNeeded
                  ? 'ИИ нужен'
                  : 'ИИ не требуется (решается проще и надёжнее)'}
              </span>
              <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
                {COMPLEXITY_LABELS[aiAssessment.estimatedComplexity]}
              </span>
            </div>
          </div>

          <p className="text-sm font-medium text-slate-100">
            Рекомендуемый подход: {SOLUTION_APPROACH_LABELS[aiAssessment.recommendedApproach]}
          </p>
          <p className="text-xs text-slate-300">
            Вердикт по ИИ: {AI_SUITABILITY_VERDICT_LABELS[aiAssessment.aiSuitabilityVerdict]}
          </p>
        </header>

        <div className="space-y-2.5 text-xs text-slate-200">
          <div>
            <p className="font-medium text-slate-400">Обоснование</p>
            <p className="mt-0.5 text-slate-100">{aiAssessment.rationale}</p>
          </div>

          {aiAssessment.simplerAlternative && (
            <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
              <p className="font-medium text-slate-300">Более простая альтернатива</p>
              <p className="mt-0.5 text-slate-200">{aiAssessment.simplerAlternative}</p>
            </div>
          )}

          {aiAssessment.secondaryApproaches.length > 0 && (
            <div>
              <p className="font-medium text-slate-400">Дополнительные классы решений</p>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {aiAssessment.secondaryApproaches.map((approach) => (
                  <li
                    key={approach}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200"
                  >
                    {SOLUTION_APPROACH_LABELS[approach]}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded border border-slate-800 bg-slate-900/40 p-2.5">
            <p className="font-medium text-slate-400">Рекомендуемый следующий шаг</p>
            <p className="mt-0.5 text-slate-100">{aiAssessment.suggestedNextStep}</p>
          </div>
        </div>
      </section>

      {/* Block 2: Structured Business Task Card (10 required sections) */}
      <section
        aria-label="Структурированная карточка бизнес-задачи"
        className="space-y-3 rounded-md border border-slate-700 bg-slate-950/70 p-4"
      >
        <header className="border-b border-slate-800 pb-2.5">
          <h4 className="text-sm font-medium text-slate-100">
            Структурированная карточка бизнес-задачи (10 блоков)
          </h4>
        </header>

        <ol className="grid gap-3 text-xs sm:grid-cols-2">
          <li className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-3">
            <p className="font-medium text-slate-300">1. Первоначальный запрос пользователя</p>
            <p className="text-slate-100">{taskCard.originalUserQuery}</p>
          </li>

          <li className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-3">
            <p className="font-medium text-slate-300">2. Подтверждённая проблема</p>
            <p className="text-slate-100">{taskCard.confirmedProblem}</p>
          </li>

          <li className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-3">
            <p className="font-medium text-slate-300">3. Затронутые бизнес-процессы</p>
            {taskCard.affectedProcesses.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4 text-slate-100">
                {taskCard.affectedProcesses.map((processName) => (
                  <li key={processName}>{processName}</li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-400">Не указаны</p>
            )}
          </li>

          <li className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-3">
            <p className="font-medium text-slate-300">4. Симптомы</p>
            {taskCard.symptoms.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4 text-slate-100">
                {taskCard.symptoms.map((symptom) => (
                  <li key={symptom}>{symptom}</li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-400">Симптомы не выделены</p>
            )}
          </li>

          <li className="space-y-1.5 rounded border border-slate-800 bg-slate-900/40 p-3 sm:col-span-2">
            <p className="font-medium text-slate-300">5. Выявленные факты</p>
            {taskCard.identifiedFacts.length > 0 ? (
              <ul className="space-y-1.5">
                {taskCard.identifiedFacts.map((fact) => (
                  <li
                    key={`${fact.source}-${fact.label}-${fact.value}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5"
                  >
                    <span className="text-slate-100">
                      <span className="text-slate-400">{fact.label}:</span> {fact.value}
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-300">
                      {FACT_SOURCE_LABELS[fact.source]}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-400">Факты не зафиксированы</p>
            )}
          </li>

          <li className="space-y-1.5 rounded border border-slate-800 bg-slate-900/40 p-3 sm:col-span-2">
            <p className="font-medium text-slate-300">
              6. Возможные причины и степень их подтверждения
            </p>
            {taskCard.rootCauses.length > 0 ? (
              <ul className="space-y-1.5">
                {taskCard.rootCauses.map((rootCause) => (
                  <li
                    key={`${rootCause.cause}-${rootCause.confirmationLevel}-${rootCause.evidence}`}
                    className="space-y-1 rounded border border-slate-800 bg-slate-950/60 p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-slate-100">{rootCause.cause}</span>
                      <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300">
                        {DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS[rootCause.confirmationLevel]}
                      </span>
                    </div>
                    <p className="text-slate-300">{rootCause.evidence}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-400">Причины не определены</p>
            )}
          </li>

          <li className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-3">
            <p className="font-medium text-slate-300">7. Последствия для бизнеса</p>
            {taskCard.businessConsequences.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4 text-slate-100">
                {taskCard.businessConsequences.map((consequence) => (
                  <li key={consequence}>{consequence}</li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-400">Последствия не указаны</p>
            )}
          </li>

          <li className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-3">
            <p className="font-medium text-slate-300">8. Желаемый результат</p>
            <p className="text-slate-100">{taskCard.desiredOutcome}</p>
          </li>

          <li className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-3">
            <p id={constraintsId} className="font-medium text-slate-300">
              9. Известные ограничения
            </p>
            {taskCard.knownConstraints.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4 text-slate-100">
                {taskCard.knownConstraints.map((constraint) => (
                  <li key={constraint}>{constraint}</li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-400">Ограничения не зафиксированы</p>
            )}
          </li>

          <li className="space-y-1 rounded border border-slate-800 bg-slate-900/40 p-3">
            <p className="font-medium text-slate-300">10. Недостающая информация</p>
            {taskCard.missingInformation.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4 text-slate-100">
                {taskCard.missingInformation.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-400">Критичных пробелов не выявлено</p>
            )}
          </li>
        </ol>
      </section>

      {(result.customerNote || noteEditor) && (
        <section
          aria-label="Примечание к ТЗ"
          className="space-y-2 rounded border border-slate-700 p-3 text-xs text-slate-300"
        >
          {result.customerNote && (
            <p className="whitespace-pre-wrap wrap-anywhere">{result.customerNote}</p>
          )}
          {noteEditor}
        </section>
      )}

      <section
        aria-label="Готовность к подбору подрядчиков"
        className="space-y-3 rounded border border-slate-700 p-3 text-xs text-slate-300"
      >
        <h4 className="text-sm font-medium text-slate-100">Готовность к подбору подрядчиков</h4>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Рекомендуемый класс решения</dt>
            <dd>{SOLUTION_APPROACH_LABELS[aiAssessment.recommendedApproach].split(' (')[0]}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Необходимость ИИ</dt>
            <dd>{aiAssessment.isAiNeeded ? 'Да' : 'Нет'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Известные ограничения</dt>
            <dd>
              {taskCard.knownConstraints.length ? (
                <a className="underline" href={`#${constraintsId}`}>
                  Зафиксировано {taskCard.knownConstraints.length} — см. пункт 9 ТЗ
                </a>
              ) : (
                'Нет сведений'
              )}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Статус верификации ТЗ</dt>
            <dd>
              {expertBadgeActive && technicalSpec
                ? `Проверено экспертом (v${technicalSpec.expertVerifiedTzVersion}${technicalSpec.expertVerifiedByName ? ` · ${technicalSpec.expertVerifiedByName}` : ''})`
                : expertBadgeStale && technicalSpec
                  ? `ТЗ изменено после проверки экспертом (проверялась v${technicalSpec.expertVerifiedTzVersion}, текущая v${technicalSpec.version}) — отметка не действует до повторной проверки`
                  : legacyExpertApproved
                    ? 'Проверено тех. экспертом'
                    : reviewStatus === 'pending'
                      ? 'На проверке у тех. эксперта'
                      : technicalSpec?.approvedAt
                        ? 'Утверждено заказчиком'
                        : 'Диагностика подтверждена'}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

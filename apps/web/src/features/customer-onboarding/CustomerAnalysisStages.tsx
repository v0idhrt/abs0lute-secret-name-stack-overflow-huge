import { CUSTOMER_TRACK_OPTIONS, INITIAL_ANALYSIS_STEPS } from '@app/shared';
import type { FormEvent } from 'react';
import type { CustomerOnboardingDraft } from './onboarding-draft-storage';

const INPUT_CLASS =
  'mt-1 block w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';

const LABEL_CLASS = 'block text-xs font-medium text-slate-300';

function getTrackTitle(track: CustomerOnboardingDraft['customerTrack']): string {
  return CUSTOMER_TRACK_OPTIONS.find((option) => option.id === track)?.title ?? track;
}

export interface Stage3BusinessContextProps {
  draft: CustomerOnboardingDraft;
  pendingFileName: string | null;
  website: string;
  businessDescription: string;
  hasExistingProfile: boolean;
  isSubmitting: boolean;
  errorMessage: string | null;
  onWebsiteChange: (value: string) => void;
  onBusinessDescriptionChange: (value: string) => void;
  onSubmit: () => void;
}

export function Stage3BusinessContext({
  draft,
  pendingFileName,
  website,
  businessDescription,
  hasExistingProfile,
  isSubmitting,
  errorMessage,
  onWebsiteChange,
  onBusinessDescriptionChange,
  onSubmit,
}: Stage3BusinessContextProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <section
      aria-label="Этап 3. Контекст бизнеса"
      className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
    >
      <header className="space-y-1 border-b border-slate-800 pb-3">
        <h2 className="text-base font-medium text-slate-100">Этап 3. Контекст бизнеса</h2>
        <p className="text-xs text-slate-400">
          Добавьте контекст компании. Сайт и описание используются вместе с первоначальным запросом
          и ранее сохранённым профилем — уже известные данные повторно не запрашиваем.
        </p>
      </header>

      <div className="space-y-1 rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400">Сегмент:</span>
          <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-medium text-slate-100">
            {getTrackTitle(draft.customerTrack)}
          </span>
        </p>
        {draft.initialQuery.trim().length > 0 && (
          <p>
            Запрос: <span className="text-slate-100">{draft.initialQuery.trim()}</span>
          </p>
        )}
        {pendingFileName && (
          <p>
            Прикреплённое ТЗ: <span className="text-slate-100">{pendingFileName}</span>
          </p>
        )}
      </div>

      {hasExistingProfile && (
        <p className="rounded-md border border-slate-800 bg-slate-950/40 px-3 py-2 text-xs text-slate-400">
          Найден ранее сохранённый профиль компании — его сведения тоже будут использованы при
          анализе.
        </p>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          {errorMessage}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="stage3-website" className={LABEL_CLASS}>
            Ссылка на сайт компании (опционально)
          </label>
          <input
            id="stage3-website"
            name="website"
            type="text"
            value={website}
            onChange={(event) => onWebsiteChange(event.target.value)}
            placeholder="https://example.ru"
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label htmlFor="stage3-business-description" className={LABEL_CLASS}>
            Описание бизнеса и дополнительная информация
          </label>
          <textarea
            id="stage3-business-description"
            name="businessDescription"
            rows={4}
            value={businessDescription}
            onChange={(event) => onBusinessDescriptionChange(event.target.value)}
            placeholder="Например: B2B-дистрибуция, 2 склада, 120 сотрудников, учёт в 1С и Bitrix24"
            className={INPUT_CLASS}
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? 'Запускаем анализ...' : 'Перейти к анализу'}
        </button>
      </form>
    </section>
  );
}

export interface Stage4InitialAnalysisProps {
  stepIndex: number;
}

export function Stage4InitialAnalysis({ stepIndex }: Stage4InitialAnalysisProps) {
  const totalSteps = INITIAL_ANALYSIS_STEPS.length;

  return (
    <section
      aria-label="Этап 4. Первоначальный анализ"
      aria-busy="true"
      className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200 sm:p-5"
    >
      <header className="space-y-1 border-b border-slate-800 pb-3">
        <h2 className="text-base font-medium text-slate-100">Этап 4. Первоначальный анализ</h2>
        <p className="text-xs text-slate-400">
          Обрабатываем заявку, контекст компании и прикреплённые материалы. После завершения
          автоматически откроется интеллектуальная диагностика.
        </p>
      </header>

      <ol aria-label="Статусы первоначального анализа" className="space-y-2 text-sm">
        {INITIAL_ANALYSIS_STEPS.map((step, index) => {
          const isCompleted = index < stepIndex;
          const isActive = index === stepIndex && stepIndex < totalSteps;
          const symbol = isCompleted ? '✓' : isActive ? '●' : '○';

          return (
            <li
              key={step.id}
              aria-current={isActive ? 'step' : undefined}
              aria-label={`${step.label} ${isCompleted ? 'готово' : isActive ? 'выполняется' : 'ожидание'}`}
              className={`flex items-start gap-2 ${
                isCompleted
                  ? 'text-slate-400'
                  : isActive
                    ? 'font-medium text-slate-100'
                    : 'text-slate-500'
              }`}
            >
              <span aria-hidden="true" className="font-mono">
                {symbol}
              </span>
              <span>{step.label}</span>
            </li>
          );
        })}
      </ol>

      <div className="h-1.5 w-full overflow-hidden rounded bg-slate-800">
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={totalSteps}
          aria-valuenow={Math.min(stepIndex, totalSteps)}
          aria-label="Прогресс первоначального анализа"
          className="h-full bg-slate-400 transition-all"
          style={{ width: `${(Math.min(stepIndex, totalSteps) / totalSteps) * 100}%` }}
        />
      </div>
    </section>
  );
}

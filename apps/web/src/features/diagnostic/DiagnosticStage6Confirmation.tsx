import {
  AI_SUITABILITY_VERDICT_LABELS,
  DESIRED_TIMELINE_LABELS,
  DesiredTimelineSchema,
  DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS,
  EmployeeRangeSchema,
  type ExpertRequest,
  INDUSTRY_DICTIONARY_OPTIONS,
  SOLUTION_APPROACH_LABELS,
  type SystemCategory,
  SystemCategorySchema,
} from '@app/shared';
import { ExpertReviewSection } from './DiagnosticPipeline';
import {
  type ConfirmationProps,
  OTHER_INDUSTRY,
  useConfirmationDraft,
} from './use-confirmation-draft';

const CATEGORY: Record<SystemCategory, string> = {
  CRM: 'CRM',
  ERP: 'ERP',
  accounting: 'Бухгалтерия / 1С',
  ecommerce: 'E-commerce',
  cms: 'CMS / сайт',
  communication: 'Коммуникации',
  telephony: 'Телефония',
  helpdesk: 'Helpdesk / поддержка',
  edo: 'ЭДО',
  analytics: 'Аналитика',
  hrm: 'HRM / кадры',
  other: 'Другое',
};
const INPUT = 'mt-1 block w-full rounded border border-slate-700 bg-slate-950 p-2 text-slate-100';
const BLOCK = 'min-w-0 space-y-3 rounded border border-slate-700 p-3 wrap-anywhere';
const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 hover:bg-slate-700 disabled:opacity-50';
type Form = ReturnType<typeof useConfirmationDraft>;

function SystemsEditor({ form }: { form: Form }) {
  return (
    <div className="space-y-2">
      {form.draft.systems.map((row, index) => (
        <div className="grid items-end gap-2 sm:grid-cols-2" key={row.id}>
          <label>
            Категория системы {index + 1}
            <select
              className={INPUT}
              value={row.category}
              onChange={(e) =>
                form.changeSystem(row.id, { category: SystemCategorySchema.parse(e.target.value) })
              }
            >
              {SystemCategorySchema.options.map((key) => (
                <option key={key} value={key}>
                  {CATEGORY[key]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Название системы {index + 1}
            <input
              className={INPUT}
              required
              maxLength={120}
              value={row.name}
              onChange={(e) => form.changeSystem(row.id, { name: e.target.value })}
            />
          </label>
          <button type="button" className={BUTTON} onClick={() => form.removeSystem(row.id)}>
            Удалить систему {index + 1}
          </button>
        </div>
      ))}
      <button
        type="button"
        className={BUTTON}
        disabled={form.draft.systems.length >= 30}
        onClick={form.addSystem}
      >
        Добавить систему
      </button>
    </div>
  );
}

function ProfileFields({ form }: { form: Form }) {
  const { draft, change } = form;
  return (
    <div className="space-y-3">
      <label className="block">
        Название компании
        <input
          className={INPUT}
          required
          minLength={2}
          maxLength={120}
          value={draft.companyName}
          onChange={(e) => change({ companyName: e.target.value })}
        />
      </label>
      <label className="block">
        Сайт
        <input
          className={INPUT}
          maxLength={255}
          value={draft.website ?? ''}
          onChange={(e) => change({ website: e.target.value || null })}
        />
      </label>
      <label className="block">
        Отрасль
        <select
          className={INPUT}
          value={draft.industry ?? ''}
          onChange={(e) => change({ industry: e.target.value })}
        >
          <option value="">Не указана</option>
          {INDUSTRY_DICTIONARY_OPTIONS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
      {draft.industry === OTHER_INDUSTRY && (
        <label className="block">
          Своя отрасль
          <input
            className={INPUT}
            required
            maxLength={160}
            value={draft.customIndustry}
            onChange={(e) => change({ customIndustry: e.target.value })}
          />
        </label>
      )}
      <label className="block">
        Описание деятельности
        <textarea
          className={INPUT}
          rows={4}
          maxLength={2000}
          value={draft.businessDescription ?? ''}
          onChange={(e) => change({ businessDescription: e.target.value || null })}
        />
      </label>
      <label className="block">
        Виды деятельности через запятую
        <textarea
          className={INPUT}
          value={draft.activities}
          onChange={(e) => change({ activities: e.target.value })}
        />
      </label>
      <label className="block">
        Масштаб компании (число сотрудников)
        <select
          className={INPUT}
          value={draft.employeeRange ?? ''}
          onChange={(e) =>
            change({
              employeeRange: e.target.value ? EmployeeRangeSchema.parse(e.target.value) : null,
            })
          }
        >
          <option value="">Не указан</option>
          {EmployeeRangeSchema.options.map((range) => (
            <option key={range}>{range}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

function ProfileBlock({
  form,
  profile,
  proposal,
  session,
}: { form: Form } & Pick<ConfirmationProps, 'profile' | 'proposal' | 'session'>) {
  const facts = [
    ...new Set([...proposal.verifiedFacts, ...session.facts.map((f) => `${f.label}: ${f.value}`)]),
  ];
  return (
    <section className={BLOCK} aria-label="Профиль бизнеса">
      <h5 className="font-semibold">Профиль бизнеса</h5>
      {form.mode === 'edit' ? (
        <ProfileFields form={form} />
      ) : (
        <>
          <p>
            {profile.companyName} · {profile.website || 'Сайт не указан'}
          </p>
          <p>Отрасль: {profile.industry.value || 'Не указана'}</p>
          <p>Деятельность: {profile.businessDescription.value || 'Нет описания'}</p>
          <p>{profile.activities.value.join(', ')}</p>
          <p>
            Масштаб: {profile.employeeRange ? `${profile.employeeRange} сотрудников` : 'Не указан'}
          </p>
        </>
      )}
      <h6 className="font-medium">Используемые системы</h6>
      {form.mode === 'edit' ? (
        <SystemsEditor form={form} />
      ) : (
        <p>
          {form.draft.systems.map((row) => `${row.name} (${CATEGORY[row.category]})`).join(', ') ||
            'Не указаны'}
        </p>
      )}
      <h6 className="font-medium">Другие собранные сведения</h6>
      <ul className="list-disc pl-5">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
    </section>
  );
}

function ResultBlock({
  form,
  proposal: p,
}: {
  form: Form;
  proposal: ConfirmationProps['proposal'];
}) {
  const { draft, change } = form;
  return (
    <section className={BLOCK} aria-label="Результат диагностики">
      <h5 className="font-semibold">Результат диагностики</h5>
      <p>{p.problemTitle}</p>
      {form.mode === 'edit' ? (
        <>
          <label className="block">
            Выявленная проблема
            <textarea
              className={INPUT}
              required
              minLength={5}
              maxLength={2000}
              rows={4}
              value={draft.problemStatement}
              onChange={(e) => change({ problemStatement: e.target.value })}
            />
          </label>
          <label className="block">
            Причины проблемы (по одной на строку)
            <textarea
              className={INPUT}
              rows={4}
              value={draft.primaryCauses}
              onChange={(e) => change({ primaryCauses: e.target.value })}
            />
          </label>
          <label className="block">
            Желаемый результат
            <textarea
              className={INPUT}
              required
              minLength={5}
              maxLength={1000}
              rows={3}
              value={draft.expectedOutcome}
              onChange={(e) => change({ expectedOutcome: e.target.value })}
            />
          </label>
        </>
      ) : (
        <>
          <p>Выявленная проблема: {p.problemStatement}</p>
          <h6>Причины проблемы</h6>
          <ul className="list-disc pl-5">
            {p.primaryCauses.map((c) => (
              <li key={c.title}>
                {c.title} · {DIAGNOSTIC_HYPOTHESIS_CONFIDENCE_LABELS[c.confidence]} · {c.evidence}
              </li>
            ))}
          </ul>
          <p>Желаемый результат: {p.expectedOutcome}</p>
        </>
      )}
      <div className="space-y-2 border-t border-slate-700 pt-3">
        <p>
          Предлагаемое решение:{' '}
          {p.proposedSolution ? SOLUTION_APPROACH_LABELS[p.proposedSolution] : 'Нет оценки'}
        </p>
        <p>Обоснование подхода: {p.approachRationale || 'Нет данных'}</p>
        <p>
          Необходимость использования ИИ:{' '}
          {p.isAiNeeded === undefined ? 'Нет оценки' : p.isAiNeeded ? 'Да' : 'Нет'}{' '}
          {p.aiSuitabilityVerdict && AI_SUITABILITY_VERDICT_LABELS[p.aiSuitabilityVerdict]}
        </p>
        <p>
          Предварительный диапазон рыночной стоимости разработки:{' '}
          {p.estimatedBudgetRange?.formattedLabel ?? 'Нет оценки'}
        </p>
        <p className="text-xs text-slate-400">{p.estimatedBudgetRange?.breakdownHint}</p>
      </div>
      <label className="block">
        Желаемый срок реализации
        <select
          className={INPUT}
          value={form.desiredTimeline}
          onChange={(e) => form.setTimeline(DesiredTimelineSchema.parse(e.target.value))}
        >
          {DesiredTimelineSchema.options.map((key) => (
            <option key={key} value={key}>
              {DESIRED_TIMELINE_LABELS[key]}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        Целевой бюджет, ₽ (необязательно)
        <input
          className={INPUT}
          type="number"
          min={0}
          step={1}
          value={form.budget}
          onChange={(e) => form.setBudget(e.target.value)}
        />
      </label>
    </section>
  );
}

export function DiagnosticStage6Confirmation(
  props: ConfirmationProps & {
    activeExpertRequest?: ExpertRequest | null;
    onOpenExpertSupport?: () => void;
  },
) {
  const form = useConfirmationDraft(props);
  const { session, proposal, profile, approval, activeExpertRequest, onOpenExpertSupport } = props;
  return (
    <section
      className="space-y-3 text-sm text-slate-200"
      aria-label="Подтверждение результатов диагностики"
    >
      <header className="flex flex-wrap justify-between gap-2">
        <h4 className="font-medium">Этап 6. Подтверждение результатов диагностики</h4>
        <span>Редакция #{proposal.revision}</span>
      </header>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          form.submit();
        }}
      >
        <fieldset className="min-w-0 space-y-3" disabled={form.pending}>
          <div className="grid gap-4 lg:grid-cols-2">
            <ProfileBlock form={form} profile={profile} proposal={proposal} session={session} />
            <ResultBlock form={form} proposal={proposal} />
          </div>
          <details>
            <summary className="cursor-pointer">Процессы, симптомы и последствия</summary>
            <p>Затронутые процессы: {proposal.affectedProcesses.join(', ')}</p>
            <p>Отделённые симптомы: {proposal.separatedSymptoms.join(', ')}</p>
            <p>Последствия: {proposal.businessConsequences.join(', ')}</p>
          </details>
          {proposal.correctionFeedbackHistory.map((note) => (
            <p key={note}>{note}</p>
          ))}
          {form.mode === 'view' && (
            <label className="block">
              Примечание заказчика к ТЗ (необязательно)
              <textarea
                className={INPUT}
                maxLength={2000}
                value={approval.customerNote}
                onChange={(e) => approval.setNoteDraft(e.target.value)}
              />
            </label>
          )}
          {form.mode === 'correct' && (
            <label className="block">
              Уточнение или корректировка проблемы
              <textarea
                className={INPUT}
                required
                rows={4}
                maxLength={2000}
                value={form.correctionNote}
                onChange={(e) => form.setCorrection(e.target.value)}
              />
            </label>
          )}
          {form.error && <p role="alert">{form.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button className={BUTTON} type="submit">
              {form.mode === 'view'
                ? 'Подтвердить результат'
                : form.mode === 'edit'
                  ? 'Сохранить и пересчитать рекомендации'
                  : 'Отправить корректировку'}
            </button>
            {form.mode === 'view' ? (
              <>
                <button className={BUTTON} type="button" onClick={() => form.setMode('correct')}>
                  Указать, что система определила неправильно (скорректировать с ИИ)
                </button>
                <button className={BUTTON} type="button" onClick={() => form.setMode('edit')}>
                  Самостоятельно отредактировать поля и пересчитать рекомендации
                </button>
              </>
            ) : (
              <button type="button" className={BUTTON} onClick={form.reset}>
                Отмена
              </button>
            )}
          </div>
        </fieldset>
      </form>
      <ExpertReviewSection
        review={session.expertReview}
        approval={approval}
        isConfirming={form.pending || form.mode !== 'view'}
        ragCoverage={session.ragRetrieval?.coverage}
        activeExpertRequest={activeExpertRequest}
        onOpenExpertSupport={onOpenExpertSupport}
      />
    </section>
  );
}

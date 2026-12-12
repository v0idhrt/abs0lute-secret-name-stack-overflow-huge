import type { CollaborationProposalTzSnapshot } from '@app/shared';
import type { ComponentProps, ReactNode } from 'react';

export const panel = 'min-w-0 space-y-3 rounded-lg border border-slate-700 bg-slate-900 p-4';
export const grid = 'grid gap-3 sm:grid-cols-2';
export const button =
  'rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700 aria-pressed:bg-slate-100 aria-pressed:text-slate-950 disabled:opacity-50 disabled:cursor-not-allowed';
const input =
  'mt-1 block w-full rounded border border-slate-600 bg-slate-950 p-2 text-sm text-slate-100';
export function Field({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <label className="block min-w-0">
      {label}
      <input className={input} {...props} />
    </label>
  );
}
export function Area({ label, ...props }: ComponentProps<'textarea'> & { label: string }) {
  return (
    <label className="block">
      {label}
      <textarea className={input} rows={3} {...props} />
    </label>
  );
}
export function Select({
  label,
  options,
  ...props
}: ComponentProps<'select'> & { label: string; options: Record<string, string> }) {
  return (
    <label className="block min-w-0">
      {label}
      <select className={input} {...props}>
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Check({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-1" {...props} />
      {label}
    </label>
  );
}

type Action<T> = {
  isPending: boolean;
  isSuccess: boolean;
  error: Error | null;
  mutate: (data: FormData, options: { onSuccess: (result: T) => void }) => void;
};

function errorText(error: Error) {
  if ('issues' in error && Array.isArray(error.issues)) {
    const issue = error.issues[0];
    if (issue?.message && /[а-я]/i.test(issue.message)) return issue.message;
    return 'Проверьте заполнение полей и длину значений.';
  }
  return error.message;
}

export function Form<T>({
  action,
  children,
  success = 'Сохранено',
  reset,
  onSaved,
  label,
  disabled = false,
}: {
  action: Action<T>;
  children: ReactNode;
  success?: string;
  reset?: boolean;
  onSaved?: (result: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <form
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || action.isPending) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        if (submitter instanceof HTMLButtonElement && submitter.name)
          data.set(submitter.name, submitter.value);
        action.mutate(data, {
          onSuccess: (result) => {
            if (reset) form.reset();
            onSaved?.(result);
          },
        });
      }}
    >
      <fieldset disabled={disabled || action.isPending} className="min-w-0 space-y-3">
        {children}
      </fieldset>
      {action.error && (
        <p className="mt-2" role="alert">
          {errorText(action.error)}
        </p>
      )}
      {action.isSuccess && success && (
        <p className="mt-2" role="status">
          {success}
        </p>
      )}
    </form>
  );
}

export function QueryState({
  query,
}: {
  query: { isPending: boolean; error: Error | null; refetch: () => unknown };
}) {
  if (query.isPending) return <p role="status">Загрузка…</p>;
  if (query.error)
    return (
      <div role="alert">
        {query.error.message}{' '}
        <button className={button} type="button" onClick={() => query.refetch()}>
          Повторить
        </button>
      </div>
    );
  return null;
}

export function Specification({
  spec,
  note,
}: {
  spec: CollaborationProposalTzSnapshot;
  note?: string | null;
}) {
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer">
        Утверждённое ТЗ · {spec.title} · версия {spec.version}
      </summary>
      <p>{spec.executiveSummary}</p>
      {spec.sections.map((section) => (
        <div key={section.id}>
          <h4 className="font-medium">{section.title}</h4>
          <p className="whitespace-pre-wrap">{section.content}</p>
        </div>
      ))}
      {note && <p>Примечание заказчика: {note}</p>}
    </details>
  );
}

export function Navigation<T extends string>({
  label,
  options,
  active,
  select,
}: {
  label: string;
  options: readonly T[];
  active: T;
  select: (option: T) => void;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          type="button"
          className={button}
          key={option}
          aria-pressed={active === option}
          onClick={() => select(option)}
        >
          {option}
        </button>
      ))}
    </nav>
  );
}

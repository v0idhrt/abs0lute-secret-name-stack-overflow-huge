import type { ComponentProps, ReactNode } from 'react';

export const PANEL =
  'min-w-0 space-y-3 rounded border border-slate-700 bg-slate-900 p-4 text-sm break-words';
export const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700 aria-pressed:bg-slate-200 aria-pressed:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50';
export const BADGE = 'inline-block rounded border border-slate-600 px-2 py-1 text-xs';
export const FIELD =
  'mt-1 block w-full rounded border border-slate-600 bg-slate-950 p-2 text-sm text-slate-100';

export function Area({ label, ...props }: ComponentProps<'textarea'> & { label: string }) {
  return (
    <label className="block">
      {label}
      <textarea className={FIELD} rows={3} {...props} />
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
      <select className={FIELD} {...props}>
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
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
  reset = false,
  label,
  disabled = false,
}: {
  action: Action<T>;
  children: ReactNode;
  success?: string;
  reset?: boolean;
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
        if (submitter instanceof HTMLButtonElement && submitter.name) {
          data.set(submitter.name, submitter.value);
        }
        action.mutate(data, {
          onSuccess: () => {
            if (reset) form.reset();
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
  if (query.error) {
    return (
      <div role="alert">
        {query.error.message}{' '}
        <button type="button" className={BUTTON} onClick={() => query.refetch()}>
          Повторить
        </button>
      </div>
    );
  }
  return null;
}

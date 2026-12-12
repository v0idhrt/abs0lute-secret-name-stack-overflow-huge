import type { ComponentProps, ReactNode } from 'react';

export const PANEL =
  'min-w-0 space-y-3 rounded border border-slate-700 bg-slate-900 p-4 text-sm break-words';
export const SUBPANEL =
  'min-w-0 space-y-2 rounded border border-slate-800 bg-slate-950/60 p-3 text-sm break-words';
export const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700 aria-pressed:bg-slate-200 aria-pressed:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50';
export const BADGE = 'inline-block rounded border border-slate-600 px-2 py-1 text-xs';
export const FIELD =
  'mt-1 block w-full rounded border border-slate-600 bg-slate-950 p-2 text-sm text-slate-100';
export const LABEL = 'block text-xs font-medium text-slate-300';

export function Field({
  label,
  value,
  onChange,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
} & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  return (
    <label className="block min-w-0">
      {label}
      <input
        className={FIELD}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...props}
      />
    </label>
  );
}

export function Area({
  label,
  value,
  onChange,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
} & Omit<ComponentProps<'textarea'>, 'value' | 'onChange'>) {
  return (
    <label className="block min-w-0">
      {label}
      <textarea
        className={FIELD}
        rows={3}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...props}
      />
    </label>
  );
}

export function Select({
  label,
  options,
  value,
  onChange,
  ...props
}: {
  label: string;
  options: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
} & Omit<ComponentProps<'select'>, 'value' | 'onChange' | 'children'>) {
  return (
    <label className="block min-w-0">
      {label}
      <select
        className={FIELD}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...props}
      >
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

const errorText = (error: Error) =>
  'issues' in error && Array.isArray((error as { issues?: unknown[] }).issues)
    ? 'Проверьте заполнение полей и длину значений.'
    : error.message;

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

export function ActionState({
  action,
  success,
  children,
}: {
  action: { isPending: boolean; isSuccess: boolean; error: Error | null };
  success: string;
  children?: ReactNode;
}) {
  return (
    <>
      {children}
      {action.error && (
        <p role="alert" className="text-amber-300">
          {errorText(action.error)}
        </p>
      )}
      {action.isSuccess && (
        <p role="status" className="text-emerald-300">
          {success}
        </p>
      )}
    </>
  );
}

export const lines = (value: string) =>
  value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);

export const DATE = (value: string | null) =>
  value ? new Date(value).toLocaleString('ru-RU') : '—';

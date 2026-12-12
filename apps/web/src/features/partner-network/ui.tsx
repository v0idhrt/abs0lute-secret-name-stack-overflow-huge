import type { ComponentProps, ReactNode } from 'react';

export const PANEL =
  'min-w-0 space-y-3 rounded border border-slate-700 bg-slate-900 p-4 text-sm text-slate-200 break-words';
export const SUBPANEL =
  'min-w-0 space-y-2 rounded border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-200 break-words';
export const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 aria-pressed:bg-slate-200 aria-pressed:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50';
export const BUTTON_SECONDARY =
  'rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50';
export const BADGE =
  'inline-block rounded border border-slate-600 bg-slate-950/70 px-2 py-0.5 text-[11px] text-slate-200';
export const FIELD =
  'mt-1 block w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none';
export const LABEL = 'block min-w-0 text-xs font-medium text-slate-300';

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
    <label className={LABEL}>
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
  rows = 3,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
} & Omit<ComponentProps<'textarea'>, 'value' | 'onChange'>) {
  return (
    <label className={LABEL}>
      {label}
      <textarea
        className={FIELD}
        rows={rows}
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
    <label className={LABEL}>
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

export function QueryState({
  query,
}: {
  query: { isPending: boolean; error: Error | null; refetch: () => unknown };
}) {
  if (query.isPending) {
    return (
      <p role="status" className="text-xs text-slate-400">
        Загрузка…
      </p>
    );
  }
  if (query.error) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 rounded border border-rose-700/70 bg-rose-950/40 p-2.5 text-xs text-rose-100"
      >
        <span>{query.error.message}</span>
        <button type="button" className={BUTTON_SECONDARY} onClick={() => query.refetch()}>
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
        <p
          role="alert"
          className="rounded border border-amber-700/70 bg-amber-950/40 px-2.5 py-1.5 text-xs text-amber-200"
        >
          {action.error.message}
        </p>
      )}
      {action.isSuccess && (
        <p
          role="status"
          className="rounded border border-emerald-700/70 bg-emerald-950/40 px-2.5 py-1.5 text-xs text-emerald-200"
        >
          {success}
        </p>
      )}
    </>
  );
}

export function splitCommaList(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export function splitLines(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('ru-RU');
}

export function formatRub(amount: number | null): string {
  if (amount === null) return 'не указано';
  return `${amount.toLocaleString('ru-RU')} ₽`;
}

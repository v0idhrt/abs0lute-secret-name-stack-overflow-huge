import type { ComponentProps, ReactNode } from 'react';

const FIELD = 'mt-1 block w-full rounded border border-slate-700 bg-slate-950 p-2 text-sm';

export function Field({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <label className="block min-w-0">
      {label}
      <input className={FIELD} {...props} />
    </label>
  );
}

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
        {Object.entries(options).map(([key, value]) => (
          <option key={key} value={key}>
            {value}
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

type Action = {
  isPending: boolean;
  isSuccess: boolean;
  error: Error | null;
  mutate: (data: FormData, options: { onSuccess: () => void }) => void;
};

export function Form({
  action,
  children,
  label,
  success = 'Готово',
  reset = false,
}: {
  action: Action;
  children: ReactNode;
  label: string;
  success?: string;
  reset?: boolean;
}) {
  return (
    <form
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        if (action.isPending) return;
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
      <fieldset disabled={action.isPending} className="space-y-3">
        {children}
      </fieldset>
      {action.error && (
        <p role="alert" className="mt-2">
          {action.error.message}
        </p>
      )}
      {action.isSuccess && success && (
        <p role="status" className="mt-2">
          {success}
        </p>
      )}
    </form>
  );
}

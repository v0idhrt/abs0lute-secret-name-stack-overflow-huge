import { useContext, useEffect, useState } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { NavigationMode } from '../routing/navigation';

export function clearDraft(mode: string, id: string) {
  try {
    sessionStorage.removeItem('podelu:draft:v1:' + mode + ':' + id);
  } catch {
    /* Storage disabled. */
  }
}

/** Opt in only for non-auth forms. Keep unfinished input local to this tab. */
export function useDraft<T extends FieldValues>(id: string | undefined, form: UseFormReturn<T>) {
  const mode = useContext(NavigationMode);
  const key = id && 'podelu:draft:v1:' + mode + ':' + id;
  const { subscribe, reset, getValues } = form;
  const [warning, warn] = useState('');
  useEffect(() => {
    if (!key) return;
    const unavailable = () => warn('Не удалось сохранить черновик. Не закрывайте вкладку.');
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) {
        const data = JSON.parse(saved);
        const initial = getValues();
        reset(
          Object.fromEntries(
            Object.entries(initial).map(([name, value]) => {
              const item = data?.[name];
              const compatible = Array.isArray(value)
                ? Array.isArray(item) && item.every((v) => typeof v === 'string')
                : typeof value === typeof item;
              return [name, compatible ? item : value];
            }),
          ) as T,
          { keepFieldsRef: true },
        );
      }
    } catch {
      unavailable();
    }
    return subscribe({
      formState: { values: true },
      callback: ({ values, name }) => {
        if (!name) return;
        try {
          sessionStorage.setItem(key, JSON.stringify(values));
        } catch {
          unavailable();
        }
      },
    });
  }, [key, subscribe, reset, getValues]);
  return {
    warning,
    clear() {
      if (id) clearDraft(mode, id);
    },
  };
}

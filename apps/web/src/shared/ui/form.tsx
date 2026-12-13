import { zodResolver } from '@hookform/resolvers/zod';
import { type ReactNode, useId, useState, useSyncExternalStore } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import s from './fields.module.css';
import { PendingLabel } from './kit/base';
import { maskInput } from './mask';
import { SelectField } from './select-field';
import { useDraft } from './use-draft';

function CodeField({ value, children }: { value: string; children: ReactNode }) {
  const [cursor, setCursor] = useState(0);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the input handles keyboard editing; the wrapper only repositions the caret on click
    <span
      className={s.code}
      onInput={(event) => {
        if (event.target instanceof HTMLInputElement) setCursor(event.target.selectionStart ?? 0);
      }}
      onSelect={(event) => {
        if (event.target instanceof HTMLInputElement) setCursor(event.target.selectionStart ?? 0);
      }}
      onClick={(event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || !event.detail) return;
        const box = input.getBoundingClientRect();
        const i = Math.min(
          3,
          value.length,
          Math.floor((4 * (event.clientX - box.left)) / box.width),
        );
        input.setSelectionRange(i, i + 1);
        setCursor(i);
      }}
    >
      {children}
      {[0, 1, 2, 3].map((i) => (
        <span key={i} data-active={i === Math.min(cursor, 3)} aria-hidden="true">
          {value[i]}
        </span>
      ))}
    </span>
  );
}

export type Values = Record<string, string | string[] | boolean>;
const examples: Record<string, string> = {
  name: 'Александр Сергеевич Иванов',
  email: 'alex@company.ru',
  position: 'Руководитель отдела продаж',
  phone: '+7 (___) ___-__-__',
  company: 'ООО «Маяк»',
  website: 'https://company.ru',
  software: '1С, Битрикс24, Excel',
  business: 'Продаём стройматериалы оптом и доставляем их по области',
  notes: 'Например, тестирование нужно провести на копии базы',
  amount: '350000',
  weeks: '8',
  letter: 'Расскажите о похожем проекте и предложите первый шаг',
  about: 'Внедряем CRM и связываем её с учётными системами торговых сетей',
  suggestion: 'Например, название технологии',
  region: 'Екатеринбург',
  teamSize: '12',
  minBudget: '250000',
  professionalLink: 'https://example.com/profile',
  portfolioLink: 'https://company.ru/projects',
  achievements: 'Например, запустили 12 корпоративных сервисов за год',
};

export type Field = {
  name: string;
  label: string;
  type?:
    | 'text'
    | 'textarea'
    | 'select'
    | 'choices'
    | 'check'
    | 'tel'
    | 'otp'
    | 'email'
    | 'url'
    | 'number';
  options?: readonly string[];
  required?: boolean;
  min?: number;
  max?: number;
  autoComplete?: string;
  pattern?: RegExp;
};

export function field(
  name: string,
  label: string,
  options: Omit<Field, 'name' | 'label'> = {},
): Field {
  return { name, label, ...options };
}

const subscribeToHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

function schemaFor(fields: readonly Field[]) {
  return z.object(
    Object.fromEntries(
      fields.map((input): [string, z.ZodType<Values[string], Values[string]>] => {
        if (input.type === 'choices') {
          const choices = z
            .array(z.string())
            .refine(
              (values) => values.every((value) => input.options?.includes(value)),
              'Проверьте выбранные варианты',
            );
          return [input.name, input.required ? choices.min(1, 'Выберите вариант') : choices];
        }
        if (input.type === 'check')
          return [
            input.name,
            z.boolean().refine((value) => value || !input.required, 'Подтвердите согласие'),
          ];
        const text = z
          .string()
          .trim()
          .max(input.max ?? 5000, 'Сократите текст');
        return [
          input.name,
          text.superRefine((value, ctx) => {
            const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
            if (!value) {
              if (input.required) fail('Заполните поле');
              return;
            }
            if (input.type === 'tel' && !/^7\d{10}$/.test(value.replace(/\D/g, '')))
              fail('Введите номер телефона полностью');
            if (input.type === 'otp' && !/^\d{4}$/.test(value)) fail('Введите четыре цифры');
            if (input.type === 'email' && !z.email().safeParse(value).success)
              fail('Проверьте адрес почты');
            if (input.type === 'url' && !/^https?:\/\//i.test(value))
              fail('Укажите полный адрес с http:// или https://');
            else if (input.type === 'url' && !z.url().safeParse(value).success)
              fail('Проверьте адрес сайта');
            if (
              input.type === 'number' &&
              (!Number.isSafeInteger(Number(value)) || Number(value) < (input.min ?? 1))
            )
              fail('Укажите целое число от ' + (input.min ?? 1));
            if (input.options && !input.options.includes(value)) fail('Выберите вариант из списка');
            if (input.pattern && !input.pattern.test(value)) fail('Проверьте формат');
          }),
        ];
      }),
    ),
  );
}

type SubmitResult = void | string | { message?: string; fields?: Record<string, string> };

export function Form({
  draftKey,
  fields,
  defaults,
  label,
  pendingLabel = 'Отправляем…',
  submit,
  children,
}: {
  fields: readonly Field[];
  defaults?: Partial<Values>;
  label: string;
  pendingLabel?: string;
  draftKey?: string;
  submit: (values: Values, intent: string) => SubmitResult | Promise<SubmitResult>;
  children?: ReactNode;
}) {
  const prefix = useId();
  const hydrated = useSyncExternalStore(subscribeToHydration, clientReady, serverReady);
  const initialValues = Object.fromEntries(
    fields.map((input) => [
      input.name,
      defaults?.[input.name] ??
        (input.type === 'choices' ? [] : input.type === 'check' ? false : ''),
    ]),
  );
  const form = useForm<Values>({
    resolver: zodResolver(schemaFor(fields)),
    defaultValues: initialValues,
    values: initialValues,
  });
  const {
    control: formControl,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;
  const draft = useDraft(draftKey, form);
  return (
    <form
      className="fields customer-card"
      method="post"
      noValidate
      aria-busy={isSubmitting}
      onSubmit={handleSubmit(async (values, event) => {
        const submitter = (event?.nativeEvent as SubmitEvent | undefined)?.submitter;
        try {
          const result = await submit(values, submitter?.getAttribute('value') ?? '');
          if (!result) return draft.clear();
          if (typeof result === 'string') return setError('root', { message: result });
          const issues = Object.entries(result.fields ?? {}).filter(([name]) =>
            fields.some((f) => f.name === name),
          );
          issues.forEach(([name, message], i) => {
            setError(name, { type: 'server', message }, { shouldFocus: !i });
          });
          if (result.message || !issues.length)
            setError('root', { message: result.message || 'Проверьте данные формы' });
        } catch {
          setError('root', { message: 'Не удалось отправить данные. Попробуйте ещё раз.' });
        }
      })}
    >
      <fieldset disabled={!hydrated || isSubmitting} className="form-controls">
        {fields.map((input) => {
          const id = prefix + input.name;
          const error = errors[input.name]?.message;
          const describedBy = error ? id + '-error' : undefined;
          const hint = typeof error === 'string' && (
            <small id={id + '-error'} className="form-error" role="alert">
              {error}
            </small>
          );
          if (input.type === 'choices')
            return (
              <Controller
                key={id}
                name={input.name}
                control={formControl}
                render={({ field: choice }) => {
                  const selected = Array.isArray(choice.value) ? choice.value : [];
                  return (
                    <fieldset className="provider-checks" aria-describedby={describedBy}>
                      <legend>{input.label}</legend>
                      <div>
                        {input.options?.map((option, index) => (
                          <label className="customer-choice" key={option}>
                            <input
                              type="checkbox"
                              ref={index === 0 ? choice.ref : undefined}
                              onBlur={choice.onBlur}
                              checked={selected.includes(option)}
                              onChange={(event) =>
                                choice.onChange(
                                  event.target.checked
                                    ? [...selected, option]
                                    : selected.filter((value) => value !== option),
                                )
                              }
                            />
                            <span>{option}</span>
                          </label>
                        ))}
                      </div>
                      {hint}
                    </fieldset>
                  );
                }}
              />
            );
          if (input.type === 'otp')
            return (
              <Controller
                key={id}
                name={input.name}
                control={formControl}
                render={({ field }) => (
                  <label className="field" htmlFor={id}>
                    <span id={id + '-label'}>{input.label}</span>
                    <CodeField value={String(field.value)}>
                      <input
                        {...field}
                        id={id}
                        type="text"
                        value={String(field.value)}
                        autoComplete={input.autoComplete}
                        inputMode="numeric"
                        aria-labelledby={id + '-label'}
                        aria-invalid={!!error}
                        aria-describedby={describedBy}
                        onChange={(e) => {
                          maskInput(e.currentTarget, 'otp');
                          field.onChange(e.currentTarget.value);
                        }}
                      />
                    </CodeField>
                    {hint}
                  </label>
                )}
              />
            );
          const props = {
            ...register(input.name),
            id,
            'aria-labelledby': id + '-label',
            'aria-invalid': Boolean(error),
            'aria-describedby': describedBy,
          };
          const initialValue = initialValues[input.name];
          const textValue = typeof initialValue === 'string' ? initialValue : '';
          const control =
            input.type === 'textarea' ? (
              <textarea
                {...props}
                placeholder={examples[input.name]}
                defaultValue={textValue}
                maxLength={input.max}
              />
            ) : input.type === 'select' ? (
              <SelectField {...props} defaultValue={textValue}>
                <option value="">Выберите вариант</option>
                {input.options?.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </SelectField>
            ) : (
              <input
                {...props}
                type={input.type === 'check' ? 'checkbox' : (input.type ?? 'text')}
                placeholder={
                  examples[input.name] ?? (input.type === 'tel' ? '+7 (___) ___-__-__' : undefined)
                }
                onInput={(event) => {
                  if (input.type === 'tel') maskInput(event.currentTarget, input.type);
                }}
                autoComplete={input.autoComplete}
                defaultChecked={input.type === 'check' ? initialValue === true : undefined}
                defaultValue={input.type === 'check' ? undefined : textValue}
                min={input.min ?? (input.type === 'number' ? 1 : undefined)}
              />
            );
          return (
            <label
              key={id}
              className={input.type === 'check' ? 'customer-choice' : 'field'}
              htmlFor={id}
            >
              {input.type === 'check' ? (
                <>
                  {control}
                  <span id={id + '-label'}>{input.label}</span>
                </>
              ) : (
                <>
                  <span>
                    <span id={id + '-label'}>{input.label}</span>
                    {!input.required && !input.label.includes('необязательно') && (
                      <small className="optional-field"> · необязательно</small>
                    )}
                  </span>
                  {control}
                </>
              )}
              {hint}
            </label>
          );
        })}
        {draft.warning && <p role="status">{draft.warning}</p>}
        {errors.root?.message && (
          <p className="form-error" role="alert">
            {errors.root.message}
          </p>
        )}
        <div className="next-actions">
          <button className="primary" type="submit" aria-busy={isSubmitting}>
            {isSubmitting ? <PendingLabel>{pendingLabel}</PendingLabel> : label}
          </button>
          {children}
        </div>
      </fieldset>
    </form>
  );
}

export function str(values: Values, key: string) {
  const value = values[key];
  return typeof value === 'string' ? value : '';
}

export function strings(values: Values): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

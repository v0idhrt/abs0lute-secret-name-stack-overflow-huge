// @role исполнитель, заказчик

import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { Terms } from '@/entities/session';
import { Button } from '@/shared/ui/kit';
import { SelectField } from '@/shared/ui/select-field';
import s from './agreement.module.css';

const base = {
  amount: 'Стоимость, ₽',
  weeks: 'Срок, недель',
  scope: 'Объём работ и ожидаемый результат',
};
const conditions = {
  start: 'Дата начала',
  stages: 'Этапы и результаты каждого этапа',
  responsibility: 'Ответственность сторон',
  acceptance: 'Критерии приёмки',
  payment: 'Условия расчёта',
  changes: 'Как согласуем изменения',
  cancel: 'Условия отмены',
};
const measurement = {
  metric: 'Показатель эффективности',
  unit: 'Единица измерения',
  direction: 'Какой результат лучше',
  baseline: 'Исходное значение',
  plan: 'План получения исходного значения',
  source: 'Источник и период исходного замера',
  method: 'Метод расчёта',
  owner: 'Ответственный за замер',
  date: 'Дата повторного замера',
};
const options: Record<string, string[]> = {
  payment: ['По приёмке', 'По этапам'],
  direction: ['Рост', 'Снижение'],
};
const examples: Record<string, string> = {
  amount: '350000',
  weeks: '8',
  scope: 'Например, настроить импорт заявок из CRM',
  stages: 'Анализ, прототип, пилот и запуск',
  responsibility: 'Кто предоставляет данные и согласует результат?',
  acceptance: 'Как проверим готовность работы?',
  changes: 'Где фиксируем изменения объёма и сроков?',
  cancel: 'Как оплатим уже выполненные этапы?',
  metric: 'Время обработки заявки',
  unit: 'минуты',
  baseline: '30',
  plan: 'Замерим время на первых 50 заявках',
  source: 'Отчёт CRM за октябрь',
  method: 'Среднее время от создания до закрытия заявки',
  owner: 'Руководитель отдела продаж',
};
const metrics = ['', '2', '3'];

function groups(safe: boolean, count: number) {
  return [
    { title: 'Условия сделки', fields: base, suffix: '' },
    ...(safe
      ? [
          { title: 'Порядок работы', fields: conditions, suffix: '' },
          ...metrics.slice(0, count).map((suffix, i) => ({
            title: 'Показатель ' + (i + 1),
            fields: measurement,
            suffix,
          })),
        ]
      : []),
  ];
}

export function TermsView({ terms, safe }: { terms: Terms; safe: boolean }) {
  return (
    <div className={s.groups}>
      {groups(safe, terms.metric3 ? 3 : terms.metric2 ? 2 : 1).map((group) => (
        <section key={group.title}>
          <h4>
            {group.title} {group.fields === base && '· ТЗ №' + terms.version}
          </h4>
          <dl className={s.grid}>
            {Object.entries(group.fields).map(([key, label]) => {
              const value = terms[key + group.suffix];
              if (!value) return null;
              return (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{key === 'amount' ? Number(value).toLocaleString('ru-RU') : value}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </div>
  );
}

export function Editor({
  defaults,
  safe,
  busy,
  label,
  save,
  cancel,
}: {
  defaults: Terms;
  safe: boolean;
  busy: boolean;
  label: string;
  save: (values: Terms) => void;
  cancel?: () => void;
}) {
  const [third, setThird] = useState(!!defaults.metric3);
  const [error, setError] = useState('');
  const { register, control, handleSubmit } = useForm<Terms>({
    defaultValues: defaults,
  });
  const values = useWatch({ control });
  const count = third ? 3 : 2;
  const sections = groups(safe, count);
  return (
    <form
      className={s.editor}
      onSubmit={handleSubmit((data) => {
        const terms: Terms = {};
        for (const group of sections) {
          for (const key of Object.keys(group.fields)) {
            const name = key + group.suffix;
            if (key === 'plan' && terms['baseline' + group.suffix]) continue;
            terms[name] = data[name]?.trim() ?? '';
            if (
              !terms[name] &&
              key !== 'baseline' &&
              !(key === 'plan' && terms['baseline' + group.suffix])
            )
              return setError('Заполните все обязательные поля в разделе «' + group.title + '»');
          }
        }
        if (safe) {
          const names = metrics.slice(0, count).map((k) => terms['metric' + k].toLowerCase());
          if (new Set(names).size !== count)
            return setError('Выберите разные показатели эффективности');
          if (metrics.slice(0, count).some((k) => terms['date' + k] <= terms.start))
            return setError('Повторный замер должен быть позже даты начала');
        }
        save(terms);
      })}
    >
      {sections.map((group) => (
        <fieldset key={group.title}>
          <legend>{group.title}</legend>
          {group.fields === measurement && (
            <p>Если исходного значения пока нет, укажите план замера. Ноль считается значением.</p>
          )}
          <div className={s.grid}>
            {Object.entries(group.fields).map(([key, title]) => {
              const name = key + group.suffix;
              if (key === 'plan' && String(values['baseline' + group.suffix] ?? '') !== '')
                return null;
              const text = [
                'scope',
                'stages',
                'responsibility',
                'acceptance',
                'changes',
                'cancel',
              ].includes(key);
              const number = ['baseline', 'amount', 'weeks'].includes(key);
              const date = ['date', 'start'].includes(key);
              const props = {
                ...register(name),
                required: key !== 'baseline',
                'aria-label': title + (group.suffix ? ' ' + group.suffix : ''),
              };
              return (
                // biome-ignore lint/a11y/noLabelWithoutControl: the label wraps an input or SelectField rendered below
                <label key={name} className={text ? s.wide : undefined}>
                  <span>{title}</span>
                  {options[key] ? (
                    <SelectField {...props}>
                      <option value="">Выберите вариант</option>
                      {options[key].map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </SelectField>
                  ) : text ? (
                    <textarea rows={2} placeholder={examples[key]} {...props} />
                  ) : (
                    <input
                      {...props}
                      placeholder={examples[key]}
                      type={number ? 'number' : date ? 'date' : 'text'}
                      min={number ? (key === 'baseline' ? 0 : 1) : undefined}
                      step={key === 'baseline' ? 'any' : undefined}
                    />
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      {safe && (
        <Button variant="outline" onClick={() => setThird(!third)}>
          {third ? 'Убрать третий показатель' : 'Добавить третий показатель'}
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={s.actions}>
        <Button disabled={busy} type="submit">
          {label}
        </Button>
        {cancel && (
          <Button variant="outline" onClick={cancel}>
            Отмена
          </Button>
        )}
      </div>
    </form>
  );
}

// @role заказчик

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Slider } from 'radix-ui';
import { useContext, useState } from 'react';
import {
  customerApi,
  customerErrorMessage,
  syncDiagnosticSession,
  useDemo,
} from '@/entities/session';
import { NavigationMode, useNavigate } from '@/shared/routing/navigation';
import { Form, field, str } from '@/shared/ui/form';
import { PendingLabel } from '@/shared/ui/kit/base';
import { type Customer, text } from '../model/specification';
import s from './conditions.module.css';

type Props = { c: Customer; save: (values: Customer) => void };

function bounds(c: Customer, money: boolean) {
  const name = money ? 'price' : 'weeks';
  const end =
    Number(c[name + 'Max']) || Math.max(Number(c[name + 'Min']) || 0, money ? 780000 : 12);
  return [Math.min(Number(c[name + 'Min']) || (money ? 350000 : 6), end), end];
}

function Interval({
  money = false,
  values,
  change,
}: {
  money?: boolean;
  values: number[];
  change: (range: number[]) => void;
}) {
  const step = money ? 10000 : 1;
  const min = money ? 10000 : 1;
  const [limit, extend] = useState(Math.max(values[1], money ? 3000000 : 52));
  const format = (value: number) => value.toLocaleString('ru-RU') + (money ? ' ₽' : ' нед.');
  const title = money ? 'Бюджет' : 'Срок';
  return (
    <section className={s.interval}>
      <div>
        <strong>{title}</strong>
        <output>
          {format(values[0])} – {format(values[1])}
        </output>
      </div>
      <Slider.Root
        className={s.slider}
        value={values}
        min={min}
        max={limit}
        step={step}
        onValueChange={change}
      >
        <Slider.Track className={s.track}>
          <Slider.Range className={s.fill} />
        </Slider.Track>
        {['от', 'до'].map((part, i) => (
          <Slider.Thumb
            key={part}
            className={s.thumb}
            aria-label={title + ' ' + part}
            aria-valuetext={format(values[i])}
          />
        ))}
      </Slider.Root>
      <div>
        <small>{format(min)}</small>
        <button
          className={s.extend}
          type="button"
          onClick={() => extend(limit * 2)}
          aria-label={'Увеличить предел · ' + title}
        >
          {format(limit)} ＋
        </button>
      </div>
    </section>
  );
}

export function Deadline({
  c,
  save,
  busy,
  cancel,
}: Omit<Props, 'save'> & {
  save: (values: Customer) => void | Promise<void>;
  busy: boolean;
  cancel: () => void;
}) {
  const [values, change] = useState(bounds(c, false));
  return (
    <div className={s.box}>
      <Interval values={values} change={change} />
      <div className={s.actions}>
        <button
          type="button"
          disabled={busy}
          onClick={() => void save({ weeksMin: String(values[0]), weeksMax: String(values[1]) })}
        >
          {busy ? <PendingLabel>Сохраняем срок…</PendingLabel> : 'Сохранить срок'}
        </button>
        <button type="button" disabled={busy} onClick={cancel}>
          Отмена
        </button>
      </div>
    </div>
  );
}

export function Terms({ c, save }: Props) {
  const [initial] = useState(c);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { update, customerHydrating } = useDemo();
  const real = useContext(NavigationMode) === 'product';
  const { mutateAsync: approve, isPending } = useMutation({
    mutationFn: (notes: string) => {
      const sessionId = text(c, 'sessionId');
      if (!sessionId) throw new Error('Сначала пройдите диагностику');
      return customerApi.approveTz(sessionId, {
        version: Number(c.version),
        budgetMin: money ? Number(c.priceMin) : null,
        budgetMax: money ? Number(c.priceMax) : null,
        weeksMin: weeks[0],
        weeksMax: weeks[1],
        notes,
      });
    },
  });
  const money = !!(c.priceMin || c.priceMax);
  const weeks = bounds(c, false);
  return (
    <div className={s.box}>
      <label className={s.toggle}>
        <input
          type="checkbox"
          checked={money}
          disabled={isPending || customerHydrating}
          onChange={() =>
            save(
              money ? { priceMin: '', priceMax: '' } : { priceMin: '350000', priceMax: '780000' },
            )
          }
        />
        Указать бюджет
      </label>
      {money && (
        <Interval
          money
          values={bounds(c, true)}
          change={([a, b]) => save({ priceMin: String(a), priceMax: String(b) })}
        />
      )}
      <Interval
        values={weeks}
        change={([a, b]) => save({ weeksMin: String(a), weeksMax: String(b) })}
      />
      <div
        onChange={(e) => {
          if (e.target instanceof HTMLTextAreaElement) save({ notes: e.target.value });
        }}
      >
        <Form
          fields={[
            field('notes', 'Примечания', { type: 'textarea' }),
            field('accepted', 'Подтверждаю срок и версию ТЗ №' + text(c, 'version'), {
              type: 'check',
              required: true,
            }),
          ]}
          defaults={initial}
          label="Утвердить ТЗ и подобрать подрядчиков"
          pendingLabel="Утверждаем ТЗ…"
          submit={async (values) => {
            if (real) {
              if (customerHydrating) return 'Подождите загрузки ТЗ';
              try {
                const session = await approve(str(values, 'notes'));
                update((state) => syncDiagnosticSession(state, session));
                void queryClient.invalidateQueries({ queryKey: ['customer-flow'] });
                navigate('client-match');
              } catch (issue) {
                return customerErrorMessage(issue);
              }
              return;
            }
            save({
              notes: str(values, 'notes'),
              weeksMin: String(weeks[0]),
              weeksMax: String(weeks[1]),
              approval: c.version,
            });
            navigate('client-match');
          }}
        />
      </div>
    </div>
  );
}

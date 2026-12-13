// @role заказчик, исполнитель, куратор

import { type FormEvent, useContext, useState } from 'react';
import { providerMarketOrders } from '@/entities/order';
import {
  type Account,
  applyResult,
  decisions,
  duplicateEvidence,
  indicators,
  type ResultsRemote,
  resultActions,
  resultVersion,
  useDemo,
  type WorkRole,
  workRoles,
} from '@/entities/session';
import { NavigationMode } from '@/shared/routing/navigation';
import { ChevronDown } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/kit';
import { Upload } from '@/shared/ui/upload';
import { MaterialLink, withMaterial } from './material';
import s from './work.module.css';

type Props = { team: Account; id: string; role: WorkRole; remote?: ResultsRemote };
export function Results(props: Props) {
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const [preview, toggle] = useState(false);
  const p = props.team.projects[props.id];
  if (p?.kind !== 'safe' || p.status !== 'Принят') return null;
  const sample =
    !props.remote &&
    isDemoUi &&
    props.role === 'contractor' &&
    providerMarketOrders.some((o) => o.id === props.id);
  const role = sample && preview ? 'customer' : props.role;
  return (
    <section className={s.panel} aria-label="Замеры">
      {sample && (
        <Button variant="outline" onClick={() => toggle(!preview)}>
          {preview ? 'Вернуться к исполнителю' : 'Открыть роль демозаказчика'}
        </Button>
      )}
      <Review
        {...props}
        role={role}
        key={[props.team.identity, props.id, role, resultVersion(p)].join(':')}
      />
    </section>
  );
}

function Review({ team, id, role, remote }: Props) {
  const { state, updateAgreement } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const p = team.projects[id];
  const { terms: t, metrics: m, assessment: a } = p;
  const ops = remote?.actions ?? resultActions(p, role);
  const edit = ops.includes('submit');
  const verified = p.metricsStatus === 'Проверено';
  const closed = t.nda === 'yes' || m?.nda === 'yes';
  const keys = indicators(p);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const action = ops.find((op) => op === button?.value) ?? (edit ? 'submit' : undefined);
    if (!action) return;
    const file = form.get('file') as File | null;
    form.delete('file');
    const values = Object.fromEntries(form) as Record<string, string>;
    setBusy(true);
    try {
      if (remote) {
        if (action === 'clarify') return;
        const issue = await remote.act(action, values, file ?? undefined);
        setError(issue);
        return;
      }
      const issue = await withMaterial(file, async (material) => {
        let message = '';
        await updateAgreement((state) => {
          message = applyResult(
            state,
            team.identity,
            id,
            role,
            resultVersion(p),
            action,
            values,
            material || a?.file,
          );
        });
        return message;
      });
      setError(issue);
    } catch {
      setError(
        remote || !isDemoUi
          ? 'Не удалось сохранить данные. Попробуйте ещё раз.'
          : 'Не удалось сохранить данные. Проверьте хранилище браузера.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className={s.heading}>
        <h2>Эффект внедрения</h2>
        <strong role="status">{p.metricsStatus || 'Ожидает замера'}</strong>
      </div>
      <div className={s.metrics}>
        {keys.map((k) => (
          <div key={k}>
            <strong>{t['metric' + k]}</strong>
            <dl>
              <div>
                <dt>До внедрения</dt>
                <dd>{t['baseline' + k] ? t['baseline' + k] + ' ' + t['unit' + k] : 'Нет базы'}</dd>
              </div>
              <div>
                <dt>После внедрения</dt>
                <dd>
                  {m?.['measured' + k] ? m['measured' + k] + ' ' + t['unit' + k] : 'Нет замера'}
                </dd>
              </div>
            </dl>
            {!t['baseline' + k] && (
              <small>Без исходного значения эффект не сравниваем. {t['plan' + k]}</small>
            )}
            <small>Источник · {t['source' + k] || 'Не указан'}</small>
            <small>{[t['method' + k], t['owner' + k]].filter(Boolean).join(' · ')}</small>
            <small>Повторный замер · {t['date' + k] || 'Дата не назначена'}</small>
          </div>
        ))}
      </div>
      {role === 'customer' && (
        <small>
          {remote || !isDemoUi
            ? 'За подтверждённые данные возможен возврат части комиссии при любом результате. Итоговые условия фиксируются после проверки куратором.'
            : 'За подтверждённые данные возможен возврат части комиссии при любом результате. Условия уточняются. В демо начислений нет.'}
        </small>
      )}
      {role === 'contractor' && (
        <small>
          Подтверждённый кейс учитывается в рекомендациях после публикации. Количество оплат и
          продвижение на оценку не влияют.
        </small>
      )}
      {p.metricsStatus === 'Нужны уточнения' && (
        <div className={s.note}>Куратор · {a?.history.at(-1)?.note}</div>
      )}
      {m && !edit && (
        <details open={role === 'curator'}>
          <summary>
            <ChevronDown size={16} />
            Закрытые данные проверки
          </summary>
          <p>
            Период · {m.period || '—'} · Затраты · {m.cost || '—'} ₽
          </p>
          <p>Эффект · {m.effect || '—'}</p>
          <p>Источник · {m.evidence || '—'}</p>
        </details>
      )}
      {a?.file && <MaterialLink file={a.file} download={remote?.download} />}
      {verified && (
        <div className={s.note}>
          {closed ? (
            'Публикация закрыта по условиям конфиденциальности.'
          ) : (
            <>
              <strong>
                {p.published
                  ? 'Кейс опубликован'
                  : a?.consent
                    ? 'Заказчик разрешил публикацию'
                    : 'Требуется разрешение заказчика'}
              </strong>
              <p>
                В кейсе будут видны только факт приёмки и показатель «{t.metric}» ·{' '}
                {t.baseline || 'нет базы'} → {m?.measured} {t.unit}.
              </p>
            </>
          )}
        </div>
      )}
      {ops.length > 0 && (
        <form onSubmit={submit}>
          {edit && (
            <>
              <div className={s.stats}>
                {keys.map((k, i) => (
                  <label key={k}>
                    {['Итоговый', 'Второй итоговый', 'Третий итоговый'][i]} замер, {t['unit' + k]}
                    <input
                      placeholder="Например, 15"
                      name={'measured' + k}
                      required
                      type="number"
                      step="any"
                      min="0"
                      defaultValue={m?.['measured' + k]}
                    />
                  </label>
                ))}
              </div>
              <div className={s.stats}>
                <label>
                  Период замера
                  <input
                    name="period"
                    required
                    defaultValue={m?.period}
                    placeholder="Например, ноябрь 2026"
                  />
                </label>
                <label>
                  Фактические затраты, ₽
                  <input
                    placeholder="Например, 350000"
                    name="cost"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    defaultValue={m?.cost}
                  />
                </label>
              </div>
              <label>
                Эффект внедрения
                <textarea
                  aria-label="Эффект внедрения"
                  name="effect"
                  placeholder="Например, отдел экономит 12 часов в неделю"
                  required
                  defaultValue={m?.effect}
                />
              </label>
              <label>
                Подтверждающий материал
                <textarea
                  aria-label="Подтверждающий материал"
                  name="evidence"
                  required
                  defaultValue={m?.evidence}
                  placeholder="Укажите источник и способ проверки"
                />
              </label>
              {/* biome-ignore lint/a11y/noLabelWithoutControl: the label wraps the Upload input rendered below */}
              <label>
                Приложить доказательство до 10 МБ
                <Upload name="file" accept=".pdf,.docx,.xlsx,.png,.jpeg,.jpg,.txt,.zip" />
              </label>
            </>
          )}
          {role === 'curator' && duplicateEvidence(state, p) && (
            <p role="alert">
              Этот файл уже приложен к другой сделке. Проверьте обоснование и оставьте комментарий.
            </p>
          )}
          {role === 'curator' && (
            <label>
              Комментарий к проверке
              <textarea placeholder="Какие данные удалось подтвердить?" name="note" />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <div className={s.actions}>
            {ops.map((op) => (
              <Button key={op} type="submit" value={op} disabled={busy}>
                {decisions[op]}
              </Button>
            ))}
          </div>
        </form>
      )}
      {a && (
        <details>
          <summary>
            <ChevronDown size={16} />
            История проверки · {a.history.length}
          </summary>
          <ol>
            {a.history.map((r, i) => (
              <li key={r.at + r.action + r.role}>
                {new Date(r.at).toLocaleString('ru-RU')} · {workRoles[r.role]} ·{' '}
                {decisions[r.action]} {r.note}
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}

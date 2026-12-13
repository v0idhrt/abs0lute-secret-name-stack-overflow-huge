// @role заказчик, исполнитель, куратор

import { type FormEvent, useContext, useState } from 'react';
import { providerMarketOrders } from '@/entities/order';
import {
  type Account,
  applyWork,
  deadline,
  type Party,
  payment,
  useDemo,
  type WorkAction,
  type WorkRemote,
  type WorkRole,
  workActions,
  workLabels,
  workRoles,
  workVersion,
} from '@/entities/session';
import { NavigationMode } from '@/shared/routing/navigation';
import { ChevronDown } from '@/shared/ui/icons';
import { Illustration } from '@/shared/ui/illustration';
import { Button } from '@/shared/ui/kit';
import { SelectField } from '@/shared/ui/select-field';
import { Upload } from '@/shared/ui/upload';
import { MaterialLink, withMaterial } from './material';
import s from './work.module.css';

type Props = { team: Account; id: string; role: WorkRole; remote?: WorkRemote };
const labels: Record<string, string> = {
  reserve: 'Подтвердите резервирование всей суммы по договору.',
  deliver: 'Передайте заказчику результат и инструкции по проверке.',
  accept: 'Подтвердите соответствие критериям. Расчёт выполняется отдельно.',
  pay: 'Подтвердите перечисление всей суммы исполнителю. Повторная выплата недоступна.',
  delay: 'Вторая сторона должна подтвердить новый срок.',
  cancel: 'Вторая сторона должна подтвердить отмену. Весь резерв вернётся заказчику.',
  refund: 'Весь резерв вернётся заказчику. Возобновить сделку после отмены нельзя.',
  dispute: 'Работы и расчёты приостановятся до решения куратора.',
  resume: 'Стороны вернутся к этапу, на котором начался спор.',
};

export function Work(props: Props) {
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const [preview, setPreview] = useState(false);
  const sample =
    !props.remote &&
    isDemoUi &&
    props.role === 'contractor' &&
    providerMarketOrders.some((o) => o.id === props.id);
  const role = sample && preview ? 'customer' : props.role;
  const project = props.team.projects[props.id];
  return (
    <section className={s.panel} aria-label="Исполнение сделки">
      {sample && (
        <Button variant="outline" onClick={() => setPreview(!preview)}>
          {preview ? 'Вернуться к исполнителю' : 'Открыть роль демозаказчика'}
        </Button>
      )}
      <Stage
        {...props}
        role={role}
        key={[props.team.identity, props.id, role, workVersion(project)].join(':')}
      />
    </section>
  );
}

function Stage({ team, id, role, remote }: Props) {
  const { state, updateAgreement } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const p = team.projects[id];
  const [action, choose] = useState<WorkAction>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ops = remote?.actions ?? workActions(p, role);
  const risks = ops.filter((op) => ['cancel', 'dispute', 'refund'].includes(op));
  const primary = ops.filter((op) => !risks.includes(op));
  const request = p.work?.request;
  const records = p.work?.records || [];
  const last = records.at(-1);
  const paid = payment(p);
  const sum = Number(p.terms.amount).toLocaleString('ru-RU') + ' ₽';
  const status = request
    ? {
        delay: 'Ожидает переноса срока',
        cancel: 'Запрошена отмена',
        dispute: 'Спор на рассмотрении куратора',
      }[request.kind]
    : p.status;
  const balance =
    paid === 'paid'
      ? 'Выплачено'
      : paid === 'refunded'
        ? 'Возвращено'
        : p.status === 'Ожидает резервирования'
          ? 'К резервированию'
          : 'В резерве';
  const title = (key: WorkAction) =>
    key === 'deliver' && p.status === 'Нужна доработка'
      ? 'Повторно передать результат'
      : workLabels[key];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!action || busy) return;
    const data = new FormData(e.currentTarget);
    const note = String(data.get('note') || '');
    setBusy(true);
    setError('');
    try {
      if (remote) {
        const issue = await remote.act(action, {
          note,
          date: data.get('date') as string,
          file: (data.get('file') as File | null) ?? undefined,
        });
        if (issue) setError(issue);
        else choose(undefined);
        return;
      }
      const issue = await withMaterial(data.get('file') as File | null, async (file) => {
        let result = '';
        await updateAgreement((draft) => {
          result = applyWork(draft, team.identity, id, role, workVersion(p), action, {
            note,
            file,
            date: data.get('date') as string,
            responsible: data.get('responsible') as Party,
          });
        });
        return result;
      });
      if (issue) setError(issue);
    } catch {
      setError(
        remote || !isDemoUi
          ? 'Не удалось сохранить действие. Попробуйте ещё раз.'
          : 'Не удалось сохранить действие. Проверьте хранилище браузера.',
      );
    } finally {
      setBusy(false);
    }
  }
  const files = records.flatMap((record) => (record.file ? [record.file] : []));
  return (
    <>
      <div className={s.heading}>
        <h2>
          {p.status === 'Принят' && <Illustration subject="trophy" />}
          Исполнение сделки
        </h2>
        <small>{!remote && isDemoUi ? 'Куратор · Елена' : 'Сопровождение куратора'}</small>
      </div>
      <div className={s.overview}>
        <div>
          <small>{balance}</small>
          <b>{sum}</b>
        </div>
        <div>
          <small>Срок сдачи</small>
          <b>
            {deadline(p)
              ? new Date(deadline(p)).toLocaleDateString('ru-RU', {
                  timeZone: 'UTC',
                })
              : p.terms.weeks + ' нед.'}
          </b>
        </div>
        <div>
          <small>Статус</small>
          <b role="status">{status}</b>
        </div>
      </div>
      {ops.length > 0 && <h3>Следующий шаг</h3>}
      {!ops.length && !paid && !request && (
        <p>
          {p.status === 'Ожидает резервирования'
            ? 'Заказчик должен зарезервировать сумму сделки.'
            : p.status === 'Принят'
              ? 'Ожидаем подтверждения расчёта заказчиком.'
              : p.status === 'Спор на рассмотрении куратора'
                ? 'Операции по сделке приостановлены до решения куратора.'
                : p.status === 'Выполнен частично'
                  ? 'Сделка завершена частично по согласованным этапам.'
                  : 'Ожидаем действия участников сделки.'}
        </p>
      )}
      {request && (
        <div className={s.note}>
          <strong>
            {workRoles[request.by]} · {workLabels[request.kind]}
          </strong>
          <p>{request.note}</p>
          {request.date && request.responsible && (
            <p>
              Новая дата · {request.date} · Ответственная сторона · {workRoles[request.responsible]}
            </p>
          )}
          {request.kind === 'cancel' && <p>При подтверждении заказчику вернётся {sum}.</p>}
          {request.kind === 'dispute' && <p>Операции приостановлены до решения куратора.</p>}
        </div>
      )}
      {last && (
        <div className={s.note}>
          <strong>
            {workRoles[last.actor]} · {workLabels[last.action]}
          </strong>
          {last.note && <p>{last.note}</p>}
          {last.file && <MaterialLink file={last.file} download={remote?.download} />}
        </div>
      )}
      {!action && primary.length > 0 && (
        <div className={s.actions}>
          {primary.map((op, i) => (
            <Button key={op} variant={i === 0 ? undefined : 'outline'} onClick={() => choose(op)}>
              {title(op)}
            </Button>
          ))}
        </div>
      )}
      {action && (
        <form onSubmit={submit}>
          <h3>{title(action)}</h3>
          {labels[action] && <p>{labels[action]}</p>}
          {action === 'delay' && (
            <div className={s.stats}>
              <label>
                Новая дата сдачи
                <input type="date" name="date" required />
              </label>
              {/* biome-ignore lint/a11y/noLabelWithoutControl: the label wraps the SelectField rendered below */}
              <label>
                Ответственная сторона
                <SelectField name="responsible" required>
                  <option value="">Выберите сторону</option>
                  <option value="customer">Заказчик</option>
                  <option value="contractor">Исполнитель</option>
                </SelectField>
              </label>
            </div>
          )}
          {!['reserve', 'pay', 'approve', 'accept'].includes(action) && (
            <label>
              {['materials', 'deliver'].includes(action)
                ? 'Описание материалов'
                : 'Причина решения'}
              <textarea
                name="note"
                placeholder={
                  ['materials', 'deliver'].includes(action)
                    ? 'Что передаёте и как проверить результат?'
                    : 'Поясните причину и предложите следующий шаг'
                }
                rows={3}
              />
            </label>
          )}
          {['materials', 'deliver', 'revise', 'dispute'].includes(action) && (
            // biome-ignore lint/a11y/noLabelWithoutControl: the label wraps the Upload input rendered below
            <label>
              Файл до 10 МБ
              <Upload name="file" accept=".pdf,.docx,.xlsx,.png,.jpeg,.jpg,.txt,.zip" />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <div className={s.actions}>
            <Button type="submit" disabled={busy}>
              Подтвердить действие
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                choose(undefined);
                setError('');
              }}
            >
              Назад
            </Button>
          </div>
        </form>
      )}
      <details>
        <summary>
          <ChevronDown size={16} />
          Этапы и критерии приёмки
        </summary>
        <p>{p.terms.stages || p.terms.scope}</p>
        <p>
          <strong>Критерии приёмки</strong> · {p.terms.acceptance}
        </p>
      </details>
      {!remote && isDemoUi && (
        <small>Деморежим · Деньги не переводятся. Файлы хранятся в этом браузере.</small>
      )}
      <details>
        <summary>
          <ChevronDown size={16} />
          Журнал проекта · {p.events.length}
        </summary>
        <ol>
          {p.events.slice(0, p.events.length - records.length).map((event) => (
            <li key={event}>{event}</li>
          ))}
          {records.map((r) => (
            <li key={r.at + r.actor}>
              <small>
                {new Date(r.at).toLocaleString('ru-RU')} · {workRoles[r.actor]}
              </small>
              <p>
                {workLabels[r.action]} {r.note && '· ' + r.note}
              </p>
              {r.file && <MaterialLink file={r.file} download={remote?.download} />}
            </li>
          ))}
        </ol>
      </details>
      {files.length > 0 && (
        <details>
          <summary>
            <ChevronDown size={16} />
            Документы · {files.length}
          </summary>
          <ul>
            {files.map((file) => (
              <li key={file.key}>
                <MaterialLink file={file} download={remote?.download} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {!action && risks.length > 0 && (
        <div className={s.risks}>
          {risks.map((op) => (
            <Button key={op} variant="outline" onClick={() => choose(op)}>
              {title(op)}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}

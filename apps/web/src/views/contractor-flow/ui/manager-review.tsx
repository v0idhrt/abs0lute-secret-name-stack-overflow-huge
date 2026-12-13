// @role менеджер

import { useState } from 'react';
import { type Account, useDemo } from '@/entities/session';
import { Frame } from '@/shared/ui/flow';
import { Button } from '@/shared/ui/kit';
import { decide, decisions, fieldsFor, statuses, types, validate } from '../model/verification';
import { Card } from './cabinet';
import ui from './cabinet.module.css';
import { CaseReview } from './case-review';
import styles from './cases.module.css';
import s from './verification.module.css';
import { History } from './verification-history';

const actions: Record<string, string> = {
  approved: 'Допустить',
  revision: 'Запросить уточнение',
  rejected: 'Отказать',
  suspended: 'Приостановить допуск',
};

export function ManagerReview() {
  const { state } = useDemo();
  const [casesOpen, setCasesOpen] = useState(false);
  const cases = Object.values(state.accounts).flatMap((team) =>
    team.cases.filter((c) => c.status === 'На проверке').map((item) => ({ team, item })),
  );
  const [selected, setSelected] = useState('');
  const queue = Object.values(state.accounts)
    .filter((a) => decisions[a.verification] || ['revision', 'rejected'].includes(a.verification))
    .sort((a, b) => Number(b.verification === 'pending') - Number(a.verification === 'pending'));
  const account = queue.find((a) => a.identity === selected) ?? queue[0];
  return (
    <Frame
      role="provider"
      title="Проверка исполнителей"
      navigation={
        <div className={s.queue}>
          <strong>Менеджер · демо</strong>
          {casesOpen ? (
            <small>Работы на проверке · {cases.length}</small>
          ) : (
            <>
              {queue.length === 0 && <small>Очередь пуста</small>}
              {queue.map((a) => (
                <button
                  type="button"
                  key={a.identity}
                  className={s.team}
                  aria-pressed={a === account}
                  onClick={() => setSelected(a.identity)}
                >
                  {a.company || a.name}
                  <small>{statuses[a.verification]}</small>
                </button>
              ))}
            </>
          )}
        </div>
      }
    >
      <div className={ui.stack}>
        <p>Демонстрационная очередь этого браузера. Решение и комментарий увидит исполнитель.</p>
        <div className={styles.tabs}>
          <Button
            aria-pressed={!casesOpen}
            variant={casesOpen ? 'outline' : undefined}
            onClick={() => setCasesOpen(false)}
          >
            Анкеты
          </Button>
          <Button
            aria-pressed={casesOpen}
            variant={casesOpen ? undefined : 'outline'}
            onClick={() => setCasesOpen(true)}
          >
            Кейсы · {cases.length}
          </Button>
        </div>
        {casesOpen ? (
          cases.length ? (
            cases.map(({ team, item }) => (
              <CaseReview key={team.identity + item.id} account={team} item={item} />
            ))
          ) : (
            <Card title="Нет кейсов на проверке" />
          )
        ) : account ? (
          <Review
            key={account.identity + account.verification}
            account={account}
            select={() => setSelected(account.identity)}
          />
        ) : (
          <Card title="Нет анкет для проверки" />
        )}
      </div>
    </Frame>
  );
}

function Review({ account, select }: { account: Account; select: () => void }) {
  const { update } = useDemo();
  const { legal, verification } = account;
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const invalid =
    verification === 'pending' && (!types.slice(0, 3).includes(legal.type) || validate(legal));
  function submit(status: string) {
    if (status !== 'approved' && !note.trim()) {
      setError('Укажите причину решения для исполнителя');
      return;
    }
    select();
    update((draft) => {
      const target = Object.values(draft.accounts).find((a) => a.identity === account.identity);
      if (
        target?.verification === verification &&
        target.verificationHistory?.length === account.verificationHistory?.length
      )
        decide(target, status, note);
    });
  }
  return (
    <>
      <Card title={account.company || account.name}>
        <p role="status">
          {statuses[verification]} · {legal.type || 'Демоаккаунт без анкеты'}
        </p>
        {legal.type && (
          <dl className={s.facts}>
            {Object.entries(fieldsFor(legal)).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{key === 'selfStatus' && legal[key] ? 'Да' : legal[key] || 'Не указано'}</dd>
              </div>
            ))}
          </dl>
        )}
        {legal.comment && (
          <div className={ui.orderNote}>
            <strong>Комментарий исполнителя</strong>
            <p>{legal.comment}</p>
          </div>
        )}
        {invalid && (
          <p role="alert">
            Нужна корректировка анкеты. {typeof invalid === 'object' && invalid.message}
          </p>
        )}
      </Card>
      {legal.type === types[0] && <Finance account={account} />}
      {decisions[verification] && (
        <Card title="Решение менеджера">
          <label className="field">
            <span>Комментарий исполнителю</span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setError('');
              }}
              placeholder="Что нужно исправить или подтвердить"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className={ui.actions}>
            {decisions[verification].map((status) => (
              <Button
                key={status}
                variant={status === 'approved' ? undefined : 'outline'}
                disabled={status === 'approved' && !!invalid}
                onClick={() => submit(status)}
              >
                {status === 'approved' && verification === 'suspended'
                  ? 'Восстановить допуск'
                  : actions[status]}
              </Button>
            ))}
          </div>
        </Card>
      )}
      <History account={account} />
    </>
  );
}

function Finance({ account }: { account: Account }) {
  const { legal } = account;
  const sample = legal.inn === '7701234560';
  const cases = account.cases.filter(
    (c) => c.status !== 'Черновик' && c.fields.type === 'Коммерческий',
  );
  const other = cases.filter(
    (c) =>
      c.fields.entity && c.fields.entity.trim().toLowerCase() !== legal.legalName?.toLowerCase(),
  );
  return (
    <Card title="Финансы и кейсы · 2025">
      <p>
        {sample
          ? 'Демоотчёт по ИНН · выручка 1 200 000 ₽ · прибыль 180 000 ₽'
          : 'Финансового отчёта по этому ИНН в демобазе нет.'}
      </p>
      <p>
        Коммерческих кейсов в портфолио — {cases.length}. Заявленная сумма за год —{' '}
        {legal.turnover ? Number(legal.turnover).toLocaleString('ru-RU') + ' ₽' : 'не указана'}.
      </p>
      {sample && Number(legal.turnover) > 1200000 && (
        <div className={ui.orderNote}>
          Сумма кейсов превышает выручку. Проверьте связь с другим юрлицом.
        </div>
      )}
      {other.map((c) => (
        <div key={c.id} className={ui.orderNote}>
          <strong>Другое юрлицо в кейсе «{c.fields.title}»</strong>
          <p>
            {c.fields.entity} · {c.fields.entityRelation || 'Связь не указана'}
          </p>
        </div>
      ))}
    </Card>
  );
}

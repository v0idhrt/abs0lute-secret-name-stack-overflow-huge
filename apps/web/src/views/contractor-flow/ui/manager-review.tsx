// @role менеджер

import type {
  ExecutorUser,
  ManagerDecideCaseRequest,
  ManagerDecideContractorRequest,
  ManagerVerificationQueueItem,
} from '@app/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useContext, useState } from 'react';
import {
  type Account,
  ContractorApiError,
  contractorAccountFrom,
  contractorApi,
  contractorErrorMessage,
  useDemo,
} from '@/entities/session';
import { NavigationMode } from '@/shared/routing/navigation';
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

const backendDecisionByUi: Record<string, ManagerDecideContractorRequest['decision']> = {
  approved: 'approved',
  revision: 'needs_clarification',
  rejected: 'rejected',
  suspended: 'suspended',
};

const backendCaseDecisionByUi: Record<
  'Подтверждён' | 'Нужны уточнения' | 'Отклонён',
  ManagerDecideCaseRequest['decision']
> = {
  Подтверждён: 'verified',
  'Нужны уточнения': 'needs_clarification',
  Отклонён: 'rejected',
};

function syntheticUser(item: ManagerVerificationQueueItem): ExecutorUser {
  return {
    id: item.contractor.ownerUserId ?? item.contractor.id,
    role: 'executor',
    email: '',
    fullName: item.contractor.legalProfile.representativeFullName || item.contractor.displayName,
    isDemo: false,
    createdAt: item.contractor.createdAt,
    executorProfile: {
      specialization: item.contractor.headline,
      experienceLevel: 'middle',
      skills: item.contractor.technologies,
      mentorReady: item.contractor.mentorReady,
      bio: item.contractor.shortDescription,
      verifiedCasesCount: item.contractor.cases.filter((c) => c.verificationStatus === 'verified')
        .length,
    },
  };
}

export function ManagerReview() {
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  if (isDemoUi) return <DemoManagerReview />;
  return <RemoteManagerReview />;
}

function RemoteManagerReview() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => contractorApi.getManagerToken());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [casesOpen, setCasesOpen] = useState(false);
  const [selected, setSelected] = useState('');

  const queueQuery = useQuery({
    queryKey: ['manager-review', token],
    queryFn: () => contractorApi.managerApplications(token ?? undefined),
    enabled: Boolean(token),
    retry: false,
  });

  function logout() {
    contractorApi.clearManagerToken();
    setToken(null);
    setSelected('');
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const session = await contractorApi.loginManager(email.trim(), password);
      contractorApi.setManagerToken(session.token);
      setToken(session.token);
      setPassword('');
    } catch (error) {
      setAuthError(contractorErrorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  }

  if (!token) {
    return (
      <Frame role="provider" title="Проверка исполнителей">
        <div className={ui.stack}>
          <Card title="Вход в кабинет менеджера">
            <p>Авторизуйтесь с учётной записью менеджера для проверки анкет и кейсов.</p>
            <form className={ui.stack} onSubmit={handleLogin}>
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  name="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setAuthError('');
                  }}
                />
              </label>
              <label className="field">
                <span>Пароль</span>
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setAuthError('');
                  }}
                />
              </label>
              {authError && <p role="alert">{authError}</p>}
              <div className={ui.actions}>
                <Button type="submit" disabled={authBusy}>
                  Войти в кабинет менеджера
                </Button>
              </div>
            </form>
          </Card>
        </div>
      </Frame>
    );
  }

  const rawItems = queueQuery.data?.items ?? [];
  const entries = rawItems
    .map((item) => ({
      raw: item,
      account: contractorAccountFrom({
        user: syntheticUser(item),
        profile: item.contractor,
        deals: { deals: [] },
      }),
    }))
    .sort(
      (a, b) =>
        Number(b.account.verification === 'pending') - Number(a.account.verification === 'pending'),
    );

  const cases = entries.flatMap(({ raw, account }) =>
    account.cases
      .filter((c) => c.status === 'На проверке')
      .map((item) => ({ raw, team: account, item })),
  );

  const current = entries.find((e) => e.account.identity === selected) ?? entries[0];
  const isAuthFailure =
    queueQuery.error instanceof ContractorApiError &&
    (queueQuery.error.status === 401 || queueQuery.error.status === 403);

  async function refreshQueue() {
    await queryClient.invalidateQueries({ queryKey: ['manager-review', token] });
  }

  return (
    <Frame
      role="provider"
      title="Проверка исполнителей"
      navigation={
        <div className={s.queue}>
          <strong>Кабинет менеджера</strong>
          <Button variant="outline" size="sm" onClick={logout}>
            Выйти
          </Button>
          {casesOpen ? (
            <small>Работы на проверке · {cases.length}</small>
          ) : (
            <>
              {!queueQuery.isLoading && entries.length === 0 && <small>Очередь пуста</small>}
              {entries.map(({ account }) => (
                <button
                  type="button"
                  key={account.identity}
                  className={s.team}
                  aria-pressed={account.identity === current?.account.identity}
                  onClick={() => setSelected(account.identity)}
                >
                  {account.company || account.name}
                  <small>{statuses[account.verification]}</small>
                </button>
              ))}
            </>
          )}
        </div>
      }
    >
      <div className={ui.stack}>
        <p>Очередь заявок на проверку. Решение и комментарий увидит исполнитель.</p>
        {queueQuery.isError && (
          <Card title="Не удалось загрузить очередь">
            <p role="alert">{contractorErrorMessage(queueQuery.error)}</p>
            <div className={ui.actions}>
              {isAuthFailure ? (
                <Button onClick={logout}>Войти заново</Button>
              ) : (
                <Button variant="outline" onClick={() => void queueQuery.refetch()}>
                  Повторить
                </Button>
              )}
            </div>
          </Card>
        )}
        {queueQuery.isLoading && <p role="status">Загружаем очередь заявок…</p>}
        <div className={styles.tabs}>
          <Button
            aria-pressed={!casesOpen}
            variant={casesOpen ? 'outline' : undefined}
            onClick={() => setCasesOpen(false)}
          >
            Анкеты · {entries.length}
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
            cases.map(({ raw, team, item }) => (
              <CaseReview
                key={team.identity + item.id}
                account={team}
                item={item}
                remoteDecide={async (status, comment) => {
                  try {
                    await contractorApi.managerDecideCase(
                      raw.contractor.id,
                      item.id,
                      {
                        decision: backendCaseDecisionByUi[status],
                        comment,
                      },
                      token,
                    );
                    await refreshQueue();
                    return '';
                  } catch (error) {
                    return contractorErrorMessage(error);
                  }
                }}
              />
            ))
          ) : (
            <Card title="Нет кейсов на проверке" />
          )
        ) : current ? (
          <RemoteReview
            key={current.account.identity + current.account.verification}
            account={current.account}
            item={current.raw}
            onDecide={async (status, comment) => {
              const decision = backendDecisionByUi[status];
              if (!decision) return 'Недопустимое решение';
              try {
                await contractorApi.managerDecideApplication(
                  current.raw.contractor.id,
                  { decision, comment },
                  token,
                );
                setSelected(current.account.identity);
                await refreshQueue();
                return '';
              } catch (error) {
                return contractorErrorMessage(error);
              }
            }}
          />
        ) : (
          !queueQuery.isLoading && <Card title="Нет анкет для проверки" />
        )}
      </div>
    </Frame>
  );
}

function RemoteReview({
  account,
  item,
  onDecide,
}: {
  account: Account;
  item: ManagerVerificationQueueItem;
  onDecide: (status: string, comment: string) => Promise<string>;
}) {
  const { legal, verification } = account;
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const availableDecisions =
    decisions[verification] ??
    (verification === 'revision' || verification === 'rejected'
      ? ['approved', 'revision', 'rejected']
      : undefined);

  async function submit(status: string) {
    if (busy) return;
    if (status !== 'approved' && note.trim().length < 2) {
      setError('Укажите причину решения для исполнителя (минимум 2 символа)');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const comment = note.trim() || 'Анкета проверена, допуск предоставлен';
      const issue = await onDecide(status, comment);
      if (issue) setError(issue);
      else setNote('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Card title={account.company || account.name}>
        <p role="status">
          {statuses[verification]} · {legal.type || 'Анкета не заполнена'}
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
            <p className="preserve-lines">{legal.comment}</p>
          </div>
        )}
      </Card>
      <RemoteFinance item={item} account={account} />
      {availableDecisions && (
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
            {availableDecisions.map((status) => (
              <Button
                key={status}
                variant={status === 'approved' ? undefined : 'outline'}
                disabled={busy}
                onClick={() => void submit(status)}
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

function RemoteFinance({
  item,
  account,
}: {
  item: ManagerVerificationQueueItem;
  account: Account;
}) {
  const fin = item.contractor.legalProfile.financialSummary;
  const alert = item.contractor.financialDiscrepancyAlert;
  const commercialCases = account.cases.filter(
    (c) => c.status !== 'Черновик' && c.fields.type === 'Коммерческий',
  );
  if (
    !fin &&
    !alert?.hasDiscrepancy &&
    !item.relatedLegalEntities.length &&
    !commercialCases.length
  )
    return null;
  return (
    <Card title="Финансы и кейсы">
      {fin ? (
        <p>
          Отчёт за {fin.reportingYear} год · выручка {fin.revenueRub.toLocaleString('ru-RU')} ₽ ·
          прибыль {fin.netProfitRub.toLocaleString('ru-RU')} ₽
        </p>
      ) : (
        <p>Финансовые показатели по ИНН не загружены.</p>
      )}
      <p>Коммерческих кейсов в портфолио — {commercialCases.length}.</p>
      {alert?.hasDiscrepancy && alert.explanationHint && (
        <div className={ui.orderNote}>{alert.explanationHint}</div>
      )}
      {item.relatedLegalEntities.map((entity) => (
        <div key={entity.inn} className={ui.orderNote}>
          <strong>Связанное юрлицо · {entity.legalName || entity.inn}</strong>
          <p>
            ИНН {entity.inn}
            {entity.relationNotes.length ? ` · ${entity.relationNotes.join('; ')}` : ''}
          </p>
        </div>
      ))}
    </Card>
  );
}

function DemoManagerReview() {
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

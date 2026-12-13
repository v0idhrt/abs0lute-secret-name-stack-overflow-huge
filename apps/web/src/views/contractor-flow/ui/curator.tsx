// @role куратор

import type { ProjectDeal } from '@app/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useContext, useState } from 'react';
import {
  type Account,
  ContractorApiError,
  contractorApi,
  contractorErrorMessage,
  due,
  negotiating,
  projectFromDeal,
  type ResultsRemote,
  threadOrder,
  useDemo,
  type WorkRemote,
} from '@/entities/session';
import { NavigationMode } from '@/shared/routing/navigation';
import { Frame } from '@/shared/ui/flow';
import { ChevronDown } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/kit';
import { Results, Work } from '@/widgets/agreement';
import { Card } from './cabinet';
import ui from './cabinet.module.css';
import s from './verification.module.css';

export function Curator() {
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  if (isDemoUi) return <DemoCurator />;
  return <RemoteCurator />;
}

function curatorDealTeam(deal: ProjectDeal): { team: Account; dealKey: string } {
  const dealKey = deal.sourceOrderId ?? deal.sessionId;
  const project = projectFromDeal(deal);
  return {
    dealKey,
    team: {
      name: deal.contractorName,
      company: deal.contractorName,
      identity: deal.contractorId,
      verification: 'approved',
      profile: {},
      legal: {},
      cases: [],
      responses: {},
      threads: {},
      projects: { [dealKey]: project },
    },
  };
}

function RemoteCurator() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => contractorApi.getCuratorToken());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const queueQuery = useQuery({
    queryKey: ['curator-queue', token],
    queryFn: () => contractorApi.curatorQueue(token ?? undefined),
    enabled: Boolean(token),
    retry: false,
  });

  function logout() {
    contractorApi.clearCuratorToken();
    setToken(null);
    setSelectedId('');
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const session = await contractorApi.loginCurator(email.trim(), password);
      contractorApi.setCuratorToken(session.token);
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
      <Frame role="provider" title="Куратор · безопасные сделки">
        <div className={ui.stack}>
          <Card title="Вход в кабинет куратора">
            <p>Авторизуйтесь с учётной записью куратора для сопровождения безопасных сделок.</p>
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
                  Войти в кабинет куратора
                </Button>
              </div>
            </form>
          </Card>
        </div>
      </Frame>
    );
  }

  const queue = queueQuery.data;
  const entries = (queue?.deals ?? [])
    .map((deal) => {
      const { team, dealKey } = curatorDealTeam(deal);
      const p = team.projects[dealKey];
      const openDispute = deal.disputes.find((d) => d.status !== 'resolved');
      const hasPendingMetrics = p.metricsStatus === 'На проверке';
      const priority = openDispute ? 3 : hasPendingMetrics ? 2 : due(p) ? 1 : 0;
      const status = openDispute
        ? 'Спор'
        : p.metricsStatus || (due(p) ? 'Пора измерить результат' : p.status);
      return { deal, team, dealKey, p, openDispute, hasPendingMetrics, priority, status };
    })
    .sort((a, b) => b.priority - a.priority);

  const active = entries.find((entry) => entry.deal.id === selectedId) ?? entries[0];
  const isAuthFailure =
    queueQuery.error instanceof ContractorApiError &&
    (queueQuery.error.status === 401 || queueQuery.error.status === 403);

  async function refreshQueue() {
    await queryClient.invalidateQueries({ queryKey: ['curator-queue', token] });
  }

  async function runCuratorAction(task: () => Promise<unknown>) {
    setActionBusy(true);
    setActionError('');
    try {
      await task();
      setActionNote('');
      await refreshQueue();
      return '';
    } catch (error) {
      const msg = contractorErrorMessage(error);
      setActionError(msg);
      return msg;
    } finally {
      setActionBusy(false);
    }
  }

  const activeDeal = active?.deal;
  const openDispute = active?.openDispute;

  const workRemote: WorkRemote | undefined = activeDeal
    ? {
        actions: openDispute ? ['resume', 'correct', 'refund'] : [],
        async act(action, input) {
          const comment = input.note.trim();
          if (comment.length < 2) return 'Укажите комментарий решения (минимум 2 символа)';
          return runCuratorAction(async () => {
            if (openDispute) {
              const resolutionType =
                action === 'resume'
                  ? ('continue_work' as const)
                  : action === 'correct'
                    ? ('rework' as const)
                    : ('full_or_partial_refund' as const);
              await contractorApi.curatorDisputeAction(
                activeDeal.id,
                openDispute.id,
                {
                  action: 'resolve_by_regulation',
                  resolutionType,
                  comment,
                },
                token,
              );
              return;
            }
            await contractorApi.curatorCheckpoint(
              activeDeal.id,
              {
                action: 'resolve_dispute',
                resolutionOutcome:
                  action === 'resume'
                    ? 'accept_work'
                    : action === 'correct'
                      ? 'return_for_rework'
                      : 'cancel',
                comment,
              },
              token,
            );
          });
        },
        download: (file) => contractorApi.curatorDownloadMaterial(activeDeal.id, file.key, token),
      }
    : undefined;

  const resultsRemote: ResultsRemote | undefined = activeDeal
    ? {
        actions: active?.hasPendingMetrics ? ['verify'] : [],
        async act(action, values) {
          if (action !== 'verify') return 'Действие недоступно';
          const comment = (values.note ?? '').trim() || 'Замеры проверены и подтверждены куратором';
          return runCuratorAction(() =>
            contractorApi.curatorValidateMetrics(
              activeDeal.id,
              { decision: 'checked_by_curator', comment },
              token,
            ),
          );
        },
        download: (file) => contractorApi.curatorDownloadMaterial(activeDeal.id, file.key, token),
      }
    : undefined;

  return (
    <Frame
      role="provider"
      title="Куратор · безопасные сделки"
      navigation={
        <div className={s.queue}>
          <strong>Кабинет куратора</strong>
          <small>
            Споры · {queue?.openDisputesCount ?? 0} · Метрики ·{' '}
            {queue?.pendingMetricsValidationCount ?? 0} · Просрочки ·{' '}
            {queue?.overdueDealsCount ?? 0}
          </small>
          <Button variant="outline" size="sm" onClick={logout}>
            Выйти
          </Button>
          {entries.map((entry) => (
            <button
              type="button"
              className={s.team}
              key={entry.deal.id}
              aria-pressed={active?.deal.id === entry.deal.id}
              onClick={() => {
                setSelectedId(entry.deal.id);
                setActionError('');
              }}
            >
              {entry.deal.projectTitle}
              <small>
                {entry.deal.contractorName} · {entry.status}
              </small>
            </button>
          ))}
        </div>
      }
    >
      <div className={ui.stack}>
        {queueQuery.isError && (
          <Card title="Не удалось загрузить очередь куратора">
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
        {queueQuery.isLoading && <p role="status">Загружаем безопасные сделки…</p>}
        {active && activeDeal ? (
          <>
            <Card title={activeDeal.projectTitle}>
              <p>
                Заказчик: {activeDeal.customerDisplayLabel} · Исполнитель:{' '}
                {activeDeal.contractorName} · ТЗ №{active.p.terms.version}
              </p>
              <details>
                <summary>
                  <ChevronDown size={16} />
                  Договорённости сторон
                </summary>
                <p>{active.p.terms.scope}</p>
                {active.p.terms.changes && <p>Изменения · {active.p.terms.changes}</p>}
                {active.p.terms.cancel && <p>Отмена · {active.p.terms.cancel}</p>}
              </details>
            </Card>
            <Results team={active.team} id={active.dealKey} role="curator" remote={resultsRemote} />
            <Work team={active.team} id={active.dealKey} role="curator" remote={workRemote} />
            <Card title="Инструменты куратора">
              <label className="field">
                <span>Комментарий куратора</span>
                <textarea
                  rows={3}
                  value={actionNote}
                  onChange={(e) => {
                    setActionNote(e.target.value);
                    setActionError('');
                  }}
                  placeholder="Поясните решение по спору, метрикам или контрольной точке"
                />
              </label>
              {actionError && <p role="alert">{actionError}</p>}
              <div className={ui.actions}>
                {openDispute && (
                  <>
                    <Button
                      disabled={actionBusy}
                      variant="outline"
                      onClick={() => {
                        const comment = actionNote.trim() || 'Спор принят куратором к рассмотрению';
                        void runCuratorAction(() =>
                          contractorApi.curatorDisputeAction(
                            activeDeal.id,
                            openDispute.id,
                            { action: 'start_review', comment },
                            token,
                          ),
                        );
                      }}
                    >
                      Взять спор в работу
                    </Button>
                    <Button
                      disabled={actionBusy}
                      variant="outline"
                      onClick={() => {
                        const comment =
                          actionNote.trim() || 'Привлечён отраслевой эксперт к разбору спора';
                        void runCuratorAction(() =>
                          contractorApi.curatorDisputeAction(
                            activeDeal.id,
                            openDispute.id,
                            { action: 'involve_expert', comment, expertNote: comment },
                            token,
                          ),
                        );
                      }}
                    >
                      Привлечь эксперта
                    </Button>
                  </>
                )}
                {active.hasPendingMetrics && (
                  <Button
                    disabled={actionBusy}
                    variant="outline"
                    onClick={() => {
                      if (actionNote.trim().length < 2) {
                        setActionError('Укажите, что нужно уточнить по замерам');
                        return;
                      }
                      void runCuratorAction(() =>
                        contractorApi.curatorValidateMetrics(
                          activeDeal.id,
                          { decision: 'needs_clarification', comment: actionNote.trim() },
                          token,
                        ),
                      );
                    }}
                  >
                    Запросить уточнение замеров
                  </Button>
                )}
                <Button
                  disabled={actionBusy}
                  variant="outline"
                  onClick={() => {
                    const comment = actionNote.trim() || 'Контрольная точка согласована куратором';
                    void runCuratorAction(() =>
                      contractorApi.curatorCheckpoint(
                        activeDeal.id,
                        { action: 'approve_offer_and_plan', comment },
                        token,
                      ),
                    );
                  }}
                >
                  Согласовать план сделки
                </Button>
                <Button
                  disabled={actionBusy}
                  variant="outline"
                  onClick={() => {
                    if (actionNote.trim().length < 2) {
                      setActionError('Укажите причину переноса срока');
                      return;
                    }
                    void runCuratorAction(() =>
                      contractorApi.curatorCheckpoint(
                        activeDeal.id,
                        {
                          action: 'record_delay_fault',
                          faultParty: 'mutual',
                          comment: actionNote.trim(),
                        },
                        token,
                      ),
                    );
                  }}
                >
                  Зафиксировать перенос срока
                </Button>
              </div>
            </Card>
          </>
        ) : (
          !queueQuery.isLoading && <Card title="Нет безопасных сделок" />
        )}
      </div>
    </Frame>
  );
}

function DemoCurator() {
  const { state } = useDemo();
  const [key, select] = useState('');
  const entries = Object.values(state.accounts)
    .flatMap((team) =>
      Object.entries(team.projects).flatMap(([id, p]) => {
        if (p.kind !== 'safe' || negotiating.includes(p.status)) return [];
        const order = threadOrder(state, team, id);
        const status = p.metricsStatus || (due(p) ? 'Пора измерить результат' : p.status);
        const priority =
          p.work?.request?.kind === 'dispute' ? 3 : status === 'На проверке' ? 2 : due(p) ? 1 : 0;
        return [
          {
            team,
            id,
            p,
            status,
            priority,
            key: JSON.stringify([team.identity, id]),
            title: order?.title || p.terms.scope,
            dispute: p.work?.request?.kind === 'dispute',
          },
        ];
      }),
    )
    .sort((a, b) => b.priority - a.priority);
  const active = entries.find((e) => e.key === key) || entries[0];
  // Keep the inspected project selected when a decision changes its queue priority.
  if (active && active.key !== key) select(active.key);
  return (
    <Frame
      role="provider"
      title="Куратор · безопасные сделки"
      navigation={
        <div className={s.queue}>
          <strong>Споры · {entries.filter((e) => e.dispute).length}</strong>
          {entries.map((entry) => (
            <button
              type="button"
              className={s.team}
              key={entry.key}
              aria-pressed={active === entry}
              onClick={() => select(entry.key)}
            >
              {entry.title}
              <small>
                {entry.team.company} · {entry.dispute ? 'Спор' : entry.status}
              </small>
            </button>
          ))}
        </div>
      }
    >
      {active ? (
        <>
          <Card title={active.title}>
            <p>
              {active.team.company} · ТЗ №{active.p.terms.version}
            </p>
            <details>
              <summary>
                <ChevronDown size={16} />
                Договорённости сторон
              </summary>
              <p>{active.p.terms.scope}</p>
              <p>Изменения · {active.p.terms.changes}</p>
              <p>Отмена · {active.p.terms.cancel}</p>
            </details>
          </Card>
          <Results team={active.team} id={active.id} role="curator" />
          <Work team={active.team} id={active.id} role="curator" />
        </>
      ) : (
        <Card title="Нет безопасных сделок" />
      )}
    </Frame>
  );
}

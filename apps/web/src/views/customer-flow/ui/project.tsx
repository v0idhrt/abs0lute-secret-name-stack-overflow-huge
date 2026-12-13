// @role заказчик

import { useContext, useEffect, useRef, useState } from 'react';
import {
  customerApi,
  customerInvitation,
  invitationHistory,
  useCustomerConnection,
  useCustomerFavorite,
  useCustomerNotifications,
  useCustomerProject,
  useCustomerQuery,
  useDemo,
  useReadCustomerNotifications,
} from '@/entities/session';
import { NavigationMode, useNavigate } from '@/shared/routing/navigation';
import { CaseGallery } from '@/shared/ui/case-gallery';
import { Action } from '@/shared/ui/flow';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Bookmark,
  Check,
  ChevronDown,
  FileText,
  X,
} from '@/shared/ui/icons';
import { Illustration } from '@/shared/ui/illustration';
import { offers, winner } from '../model/market';
import {
  backendCandidate,
  type Candidate,
  candidates,
  list,
  terms,
  useCatalogue,
} from '../model/project';
import { type Recommendation, rankTeams, useRecommendations } from '../model/ranking';
import { approved, snapshot, text } from '../model/specification';
import { Exchange } from './exchange';
import { Catalog, Market } from './market';
import { OnboardingGate } from './onboarding-gate';
import s from './project.module.css';

type Preview = {
  team: Candidate;
  caseIndex?: number;
  result?: Recommendation['history']['result'];
  showCase?: boolean;
};

function Profile({ preview, close }: { preview: Preview; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [caseTitle, selectCase] = useState(
    preview.caseIndex === undefined ? undefined : preview.team.entries[preview.caseIndex]?.title,
  );
  useEffect(() => {
    const node = dialog.current;
    node?.showModal?.();
    return () => node?.close?.();
  }, []);
  const { data } = useCustomerQuery(['contractor', preview.team.id], async () => {
    const [detail, portfolio] = await Promise.all([
      customerApi.contractor(preview.team.id),
      customerApi.contractorCases(preview.team.id),
    ]);
    return backendCandidate(detail.contractor, portfolio.cases);
  });
  const team = data ?? preview.team;
  const entry =
    team.entries.find((item) => item.title === caseTitle) ??
    preview.team.entries.find((item) => item.title === caseTitle);
  const [result, show] = useState(preview.showCase ? preview.result : undefined);
  return (
    <dialog ref={dialog} className={s.dialog} aria-labelledby="team-title" onCancel={close}>
      <div className={s.row}>
        <span className={s.verified}>
          <BadgeCheck size={17} /> Компания проверена
        </span>
        <button type="button" aria-label="Закрыть" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <h2 id="team-title">{result ? result.title : (entry?.title ?? team.name)}</h2>
      {result ? (
        <>
          <small>
            {team.name} · {team.useExamples ? 'Публичный демокейс' : 'Проверенный результат'}
          </small>
          <p>{result.summary}</p>
          <strong>{result.outcome}</strong>
          <p>{result.delivery}</p>
          <button type="button" onClick={() => show(undefined)}>
            К профилю
          </button>
        </>
      ) : entry ? (
        <>
          <CaseGallery title={entry.title} photos={(entry.photos ?? []).map((id) => ({ id }))} />
          <p>{team.name}</p>
          <p>{entry.summary}</p>
          {entry.outcome && <strong>{entry.outcome}</strong>}
          {entry.demo && <p>Пример кейса и результата для демонстрации.</p>}
          <button type="button" onClick={() => selectCase(undefined)}>
            К профилю
          </button>
        </>
      ) : (
        <>
          <p>{team.about}</p>
          <p>{team.level}</p>
          {!!team.directions.length && <p>Направления · {team.directions.join(' · ')}</p>}
          {team.details && <p>{team.details}</p>}
          {!!team.technologies.length && <p>Стек · {team.technologies.join(' · ')}</p>}
          <h3>Подтверждённые кейсы</h3>
          {team.entries.length ? (
            team.entries.map((item) => (
              <button type="button" key={item.title} onClick={() => selectCase(item.title)}>
                {item.title}
                <ArrowRight size={16} />
              </button>
            ))
          ) : (
            <p>Пока нет открытых кейсов.</p>
          )}
          {team.useExamples && preview.result && (
            <button type="button" onClick={() => show(preview.result)}>
              {preview.result.title}
              <ArrowRight size={16} />
            </button>
          )}
          {team.results.map((item) => (
            <button type="button" key={item.title} onClick={() => show(item)}>
              {item.title}
              <ArrowRight size={16} />
            </button>
          ))}
        </>
      )}
      <button type="button" className={s.primary} onClick={close}>
        Вернуться к проекту
      </button>
    </dialog>
  );
}

function Comparison({ teams, close }: { teams: Recommendation[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ids, setIds] = useState(() => teams.slice(0, 2).map((team) => team.id));
  const pair = ids.every((id) => teams.some((team) => team.id === id))
    ? ids.map((id) => teams.find((team) => team.id === id)!)
    : teams.slice(0, 2);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal?.();
    return () => node?.close?.();
  }, []);
  return (
    <dialog ref={dialog} className={s.comparison} aria-labelledby="compare-title" onCancel={close}>
      <header>
        <div className={s.row}>
          <h2 id="compare-title">Сравнение команд</h2>
          <button type="button" aria-label="Закрыть сравнение" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className={s.pair}>
          {pair.map((team, i) => (
            <div key={team.id}>
              <strong>{team.name}</strong>
              {teams.length > 2 && (
                <button
                  type="button"
                  aria-label={'Сменить команду ' + (i + 1)}
                  onClick={() => {
                    const options = teams.filter((t) => t !== pair[1 - i]);
                    const next = options[(options.indexOf(team) + 1) % options.length];
                    setIds(pair.map((t, j) => (i === j ? next.id : t.id)));
                  }}
                >
                  Сменить
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      </header>
      <div className={s.matrix}>
        {pair.map((team) => {
          const result = team.history.result;
          return (
            <section key={team.id} aria-label={team.name}>
              <h3>{team.name}</h3>
              <div>
                <small>{result && team.useExamples ? 'Результат · демо' : 'Результат'}</small>
                {result?.outcome || team.featured?.outcome || 'Нет данных о результате'}
              </div>
              <div>
                <small>Компетенции</small>
                {team.skills.join(' · ') || team.about}
              </div>
              <div>
                <small>Проверка</small>
                <span className={s.verified}>
                  <BadgeCheck size={17} />
                  Компания проверена
                </span>
                Подтверждено кейсов · {team.entries.filter((entry) => !entry.demo).length}
              </div>
              <div>
                <small>Надёжность</small>
                {team.useExamples && result ? result.delivery + ' · демо' : team.level}
              </div>
            </section>
          );
        })}
      </div>
    </dialog>
  );
}

function TeamCard({
  team,
  checked,
  toggle,
  open,
}: {
  team: Recommendation;
  checked: boolean;
  toggle: () => void;
  open: (value: Preview) => void;
}) {
  const { state } = useDemo();
  const bookmark = useCustomerFavorite();
  const { base, rank, result, adjustment, withHistory } = team.history;
  const favorites = list(state.customer, 'favorites');
  const favorite = favorites.includes(team.id);
  const stack = [...new Set([...team.technologies, offers[team.id]?.technology].filter(Boolean))];
  const compatibility =
    team.compatibility ?? Math.min(98, 72 + team.score * 3 + team.entries.length);
  return (
    <article id={'team-' + team.id} className={s.team} data-selected={checked}>
      <div className={s.row}>
        <div className={s.identity}>
          {/* biome-ignore lint/a11y/useSemanticElements: the ring visualises a computed score, not a progress bar */}
          <span
            className={s.ring}
            role="meter"
            aria-label="Совместимость"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={compatibility}
            title={
              team.compatibility === undefined
                ? 'Совместимость · демонстрационная оценка'
                : 'Совместимость'
            }
          >
            <svg viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r="28" />
              <circle
                cx="32"
                cy="32"
                r="28"
                pathLength="100"
                strokeDasharray={compatibility + ' 100'}
              />
            </svg>
            {compatibility}%
          </span>
          <div>
            <h3 id={'name-' + team.id}>{team.name}</h3>
            <span className={s.verified}>
              <BadgeCheck size={17} />
              Компания проверена
            </span>
          </div>
        </div>
        <div className={s.selection}>
          <button
            type="button"
            aria-label="В избранное"
            aria-describedby={'name-' + team.id}
            aria-pressed={favorite}
            disabled={bookmark.isPending}
            onClick={() => bookmark.toggle(team.id)}
          >
            <Bookmark size={19} fill={favorite ? 'currentColor' : 'none'} />
          </button>
          <label>
            <input type="checkbox" aria-label={team.name} checked={checked} onChange={toggle} />
            <span>{checked && <Check size={14} />}</span>
            {checked ? 'Выбрано' : 'Выбрать'}
          </label>
        </div>
      </div>
      <p>{team.about}</p>
      <div className={s.reason}>
        <strong>Почему рекомендуем</strong>
        {team.reasons.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
        {result ? (
          <button
            type="button"
            className={s.caseRow}
            onClick={() => open({ team, result, showCase: true })}
          >
            <span>
              {team.useExamples ? 'Демокейс' : 'Проверенный кейс'} · {result.title}
              <small>{result.outcome}</small>
            </span>
            <ArrowRight size={17} />
          </button>
        ) : (
          team.featured && (
            <button
              type="button"
              className={s.caseRow}
              onClick={() => open({ team, caseIndex: team.entries.indexOf(team.featured!) })}
            >
              <span>
                {team.featured.demo && 'Пример · '}
                {team.featured.title}
                {team.featured.outcome && <small>{team.featured.outcome}</small>}
              </span>
              <ArrowRight size={17} />
            </button>
          )
        )}
      </div>
      <details className={s.details}>
        <summary>
          <ChevronDown size={16} />
          Компетенции и расчёт рейтинга
        </summary>
        <div className={s.skills}>
          {!!team.directions.length && (
            <div>
              <small>Направления</small>
              <div className={s.tags}>
                {team.directions.map((item) => (
                  <span key={item}>{item}</span>
                ))}
              </div>
            </div>
          )}
          {!!stack.length && (
            <div>
              <small>Стек</small>
              <span>{stack.join(' · ')}</span>
            </div>
          )}
        </div>
        <div className={s.position}>
          <b>Место №{withHistory ? rank : base}</b>
          {base !== rank && (
            <span>
              {withHistory ? 'Без истории' : 'С историей'} · №{withHistory ? base : rank}
            </span>
          )}
        </div>
        <p>
          {!withHistory
            ? 'Учитываем только соответствие задаче.'
            : !result
              ? 'Нет истории для сравнения. Балл не изменился.'
              : !team.score
                ? 'Опыт по другим задачам не влияет на подбор.'
                : !adjustment
                  ? 'Нет однозначной динамики. Балл не изменился.'
                  : adjustment > 0
                    ? 'Положительная динамика проверенных показателей повысила оценку.'
                    : 'По итогам сделок показатель ухудшился. Это снизило оценку.'}
        </p>
        {withHistory && base !== rank && !adjustment && (
          <p>Место изменилось из-за результатов других команд.</p>
        )}
        <div className={s.stats}>
          <span>
            Профессиональный опыт
            <b>Подтверждено кейсов · {team.entries.filter((entry) => !entry.demo).length}</b>
          </span>
          <span>
            Надёжность по сделкам
            <b>{team.useExamples && result ? result.delivery : team.level}</b>
          </span>
        </div>
      </details>
      <button type="button" onClick={() => open({ team, result })}>
        Открыть профиль
      </button>
    </article>
  );
}

function DeliveryStatus() {
  const { state, update } = useDemo();
  const c = state.customer;
  const backend = useCustomerConnection();
  const { data: project } = useCustomerProject();
  const { data: notifications } = useCustomerNotifications();
  const read = useReadCustomerNotifications();
  const invites = backend
    ? (project?.proposals ?? []).map(customerInvitation)
    : state.invites.filter((item) => item.id === c.draftId);

  if (!invites.length) return null;
  return (
    <section className={s.panel}>
      <h2>Отправленные предложения</h2>
      {invites.map((item) => {
        const id = item.recipient;
        const name =
          ('name' in item ? item.name : '') ||
          text(c, 'team:' + id) ||
          Object.values(state.accounts).find((a) => a.identity === id)?.company ||
          'Исполнитель';
        const ids =
          notifications?.notifications
            .filter(
              (event) =>
                event.kind === 'invitation' &&
                !event.read &&
                event.sessionId === item.id &&
                event.contractorId === id,
            )
            .map((event) => event.id) ?? [];
        const unread = backend ? ids.length > 0 : c['seen:' + id] !== item.status;
        const history = backend ? (item.history ?? []) : invitationHistory(state, item);
        return (
          <div key={id} className={s.sent}>
            <div className={s.row}>
              <strong>{name}</strong>
              <span className={s.verified}>
                <Check size={15} />
                <span>{item.status === 'Новое' ? 'Предложение отправлено' : item.status}</span>
              </span>
            </div>
            {unread && (
              <button
                type="button"
                className={s.link}
                disabled={read.isPending}
                onClick={() => {
                  if (backend) read.mutate(ids);
                  else
                    update((draft) => {
                      draft.customer['seen:' + id] = item.status;
                    });
                }}
              >
                <Bell size={16} />
                Новое событие · Отметить прочитанным
              </button>
            )}
            <details>
              <summary>
                <ChevronDown size={16} />
                История и отправленное ТЗ
              </summary>
              <ol>
                {history.map((status) => (
                  <li key={status}>{status}</li>
                ))}
              </ol>
              <section className={s.sentSpec}>
                <h3>
                  <FileText size={20} />
                  Отправленное ТЗ{item.version && ' · версия ' + item.version}
                </h3>
                <p>{item.spec}</p>
              </section>
              {item.notes && <p>Примечания · {item.notes}</p>}
              {item.letter && <p>Письмо · {item.letter}</p>}
            </details>
          </div>
        );
      })}
    </section>
  );
}

export function CustomerProject({ screen }: { screen: string }) {
  const { state, update } = useDemo();
  const mode = useContext(NavigationMode);
  const real = mode === 'product';
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const navigate = useNavigate();
  const [withHistory, compare] = useState(true);
  const [preview, open] = useState<Preview>();
  const c = state.customer;
  const dashboard = screen === 'client-dashboard';
  const exchange = screen === 'client-exchange';
  const backend = useCustomerConnection();
  const { data: catalogue } = useCatalogue();
  const { data: project } = useCustomerProject();
  const recommendations = useRecommendations(
    approved(c) && !exchange && !dashboard ? text(c, 'sessionId') : '',
    text(c, 'version'),
    withHistory,
  );
  const teams = backend ? (catalogue ?? []) : candidates(state, real);
  const sent = backend
    ? (project?.proposals ?? []).map((item) => item.contractorId)
    : state.invites.filter((i) => i.id === c.draftId).map((i) => i.recipient);
  const available = teams.filter((team) => !sent.includes(team.id));
  const [comparing, setComparing] = useState(false);
  const ranked = backend
    ? (recommendations.data ?? []).filter((team) => !sent.includes(team.id))
    : rankTeams(available, withHistory);
  const chosen = backend ? project?.contractorId : winner(c);
  const picked = list(c, 'picked').filter((id) => !sent.includes(id));
  const chosenTeams = ranked.filter((team) => picked.includes(team.id));
  const failed = list(c, 'failed').filter((id) => picked.includes(id));
  const { price, time } = terms(c);
  const patch = (values: typeof c) =>
    update((draft) => {
      Object.assign(draft.customer, values);
    });
  const name = (id: string) =>
    teams.find((team) => team.id === id)?.name || text(c, 'team:' + id) || 'Недоступная команда';
  const directory = (
    <Catalog teams={teams} directory>
      {(team) => (
        <article id={'team-' + team.id} key={team.id} className={s.team}>
          <div className={s.row}>
            <h3>{team.name}</h3>
            <button type="button" onClick={() => open({ team })}>
              Открыть профиль
            </button>
          </div>
          <p>{team.about}</p>
          <p>{team.level}</p>
          <div className={s.tags}>
            {team.skills.map((skill) => (
              <span key={skill}>{skill}</span>
            ))}
          </div>
        </article>
      )}
    </Catalog>
  );
  if (exchange)
    return (
      <div className={s.root}>
        <Exchange teams={teams} delivery={<DeliveryStatus />} open={open} />
        {preview && <Profile preview={preview} close={() => open(undefined)} />}
      </div>
    );
  if (!approved(c))
    return (
      <div className={s.root}>
        <OnboardingGate c={c} real={real} panelClass={s.panel} actionsClass={s.row} />
        <DeliveryStatus />
        {!dashboard && (
          <>
            <h2>Каталог подрядчиков</h2>
            {teams.length ? directory : <p>Проверенных команд пока нет</p>}
            {preview && <Profile preview={preview} close={() => open(undefined)} />}
          </>
        )}
      </div>
    );
  return (
    <div className={s.root}>
      <section className={s.hero}>
        <span>
          <FileText size={17} />
          ТЗ №{c.version || '1'}
        </span>
        <div>
          {price} · {time}
        </div>
        <details>
          <summary>
            <ChevronDown size={16} />
            Посмотреть задание
          </summary>
          <p>{snapshot(c)}</p>
          {c.notes && <p>Примечания — {c.notes}</p>}
        </details>
      </section>
      {(dashboard || chosen) && <Market teams={teams} overview open={(team) => open({ team })} />}
      {dashboard ? (
        <>
          <div className={s.row}>
            <h2 className={s.withArt}>
              <Illustration subject="plane" size={48} />
              Приглашено команд · {sent.length}
            </h2>
            <Action to="client-exchange" primary>
              Открыть биржу
            </Action>
          </div>
          <DeliveryStatus />
          <Action to="client-match">К рекомендациям</Action>
        </>
      ) : chosen ? (
        <>
          <DeliveryStatus />
          <Action to="client-dashboard">Главная заказчика</Action>
        </>
      ) : (
        <div className={s.columns}>
          <div className={s.stack}>
            {(
              backend
                ? ranked.length > 0 || recommendations.isFetching || !!recommendations.error
                : available.length > 0
            ) ? (
              <>
                <div className={s.row}>
                  <h2>Рекомендации</h2>
                  {/* biome-ignore lint/a11y/useSemanticElements: the toolbar is a styled group of pressed buttons */}
                  <div className={s.compare} role="group" aria-label="Порядок рекомендаций">
                    <button type="button" aria-pressed={withHistory} onClick={() => compare(true)}>
                      С учётом истории
                    </button>
                    <button
                      type="button"
                      aria-pressed={!withHistory}
                      onClick={() => compare(false)}
                    >
                      Только по задаче
                    </button>
                  </div>
                </div>
                <small>
                  {recommendations.error && backend
                    ? recommendations.error.message
                    : isDemoUi
                      ? 'Место среди доступных команд до фильтрации. Совместимость оценивает только соответствие задаче. Примеры отмечены как демо.'
                      : 'Место среди доступных команд до фильтрации. Совместимость оценивает только соответствие задаче.'}
                </small>
                <Catalog teams={ranked}>
                  {(team) => (
                    <TeamCard
                      key={team.id}
                      team={team}
                      open={open}
                      checked={picked.includes(team.id)}
                      toggle={() =>
                        patch({
                          ['team:' + team.id]: team.name,
                          failed: failed.filter((id) => id !== team.id),
                          picked: picked.includes(team.id)
                            ? picked.filter((id) => id !== team.id)
                            : [...picked, team.id],
                        })
                      }
                    />
                  )}
                </Catalog>
              </>
            ) : (
              <section className={s.panel}>
                <h2>
                  {sent.length ? 'Все доступные команды приглашены' : 'Проверенных команд пока нет'}
                </h2>
                <Action to="client-review">Вернуться к требованиям</Action>
              </section>
            )}
          </div>
          <aside className={s.panel}>
            <h2 className={s.withArt}>
              <Illustration subject="puzzle" />
              Выбрано · {picked.length}
            </h2>
            {picked.map((id) => (
              <div key={id} className={s.row}>
                <span>{name(id)}</span>
                <button
                  type="button"
                  aria-label={'Убрать ' + name(id)}
                  onClick={() =>
                    patch({
                      picked: picked.filter((key) => key !== id),
                      failed: failed.filter((key) => key !== id),
                    })
                  }
                >
                  <X size={16} />
                </button>
              </div>
            ))}
            {chosenTeams.length >= 2 && (
              <button type="button" onClick={() => setComparing(true)}>
                Сравнить команды
              </button>
            )}
            {comparing && chosenTeams.length >= 2 && (
              <Comparison teams={chosenTeams} close={() => setComparing(false)} />
            )}
            {!picked.length && (
              <p>Выберите одну или несколько команд. Каждая получит отдельное предложение.</p>
            )}
            <button type="button" className={s.primary} onClick={() => navigate('client-exchange')}>
              Продолжить на бирже
              <ArrowRight size={17} />
            </button>
            {isDemoUi && (
              <small>Результаты из демопроектов этого браузера. Примеры отмечены отдельно.</small>
            )}
          </aside>
        </div>
      )}
      {preview && <Profile preview={preview} close={() => open(undefined)} />}
    </div>
  );
}

// @role заказчик

import type { OrderBid, OrderChatThread } from '@app/shared';
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import {
  chooseTeam,
  customerThreadAccount,
  mayDiscuss,
  negotiating,
  useCustomerConnection,
  useCustomerProject,
  useDemo,
} from '@/entities/session';
import { NavigationMode, useScreenPath } from '@/shared/routing/navigation';
import { Link } from '@/shared/routing/next-compat';
import { ChevronDown, LockKeyhole, Radio, Search, SlidersHorizontal } from '@/shared/ui/icons';
import { EmptyState } from '@/shared/ui/illustration';
import { SelectField } from '@/shared/ui/select-field';
import { Agreement, Results, Work } from '@/widgets/agreement';
import { Chat, ReplyHistory } from '@/widgets/negotiation';
import { emptyFilters, isPublished, listing, matches, offers, winner } from '../model/market';
import type { Candidate } from '../model/project';
import { buildRemoteMarket, useRemoteMarketActions } from '../model/remote';
import { text } from '../model/specification';
import e from './exchange.module.css';
import s from './project.module.css';

export function Catalog<T extends Candidate>({
  teams,
  children,
  sidebar,
  showResults = true,
}: {
  teams: T[];
  sidebar?: ReactNode;
  directory?: boolean;
  showResults?: boolean;
  children: (team: T) => ReactNode;
}) {
  const { state } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const panel = useRef<HTMLElement>(null);
  const hasSidebar = Boolean(sidebar);
  useEffect(() => {
    const node = panel.current;
    if (!hasSidebar || !node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) node.style.setProperty('--panel-height', entry.contentRect.height + 'px');
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasSidebar]);
  const [filters, set] = useState(emptyFilters);
  const [expanded, toggle] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const results = teams.filter((team) => matches(team, filters));
  const controls = {
    industry: 'Отрасль',
    kind: 'Тип решения',
    skill: 'Услуга',
    technology: 'Технология',
  };
  const active = Object.values(filters).some(Boolean);
  const selectField = (key: keyof typeof controls, placeholder = 'Все') => {
    const values = teams.flatMap((t) =>
      key === 'skill'
        ? t.skills
        : key === 'technology'
          ? [...t.technologies, offers[t.id]?.technology]
          : key === 'industry'
            ? [...(t.industries ?? []), offers[t.id]?.industry]
            : key === 'kind'
              ? [...(t.solutionTypes ?? []), offers[t.id]?.kind]
              : [offers[t.id]?.[key]],
    );
    return (
      // biome-ignore lint/a11y/noLabelWithoutControl: the label wraps the SelectField rendered below
      <label key={key}>
        {controls[key]}
        <SelectField
          value={filters[key]}
          onChange={(event) => set({ ...filters, [key]: event.target.value })}
        >
          <option value="">{placeholder}</option>
          {[...new Set([filters[key], ...values].filter(Boolean))].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </SelectField>
      </label>
    );
  };
  const fields = (
    <>
      <div className={s.search}>
        <label>
          <Search size={18} />
          <input
            type="search"
            aria-label="Поиск по каталогу"
            placeholder={sidebar ? 'Поиск подрядчиков' : 'Компания, услуга или кейс'}
            value={filters.query}
            onChange={(event) => set({ ...filters, query: event.target.value })}
          />
        </label>
        {!sidebar && (
          <button type="button" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
            <SlidersHorizontal size={16} />
            Фильтры
          </button>
        )}
      </div>
      {sidebar && (
        <>
          <button
            type="button"
            className={e.mobileToggle}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            Фильтры
            <ChevronDown size={18} />
          </button>
          {selectField('industry', 'Все отрасли')}
          {selectField('technology', 'Все технологии')}
          <button
            type="button"
            className={e.more}
            aria-expanded={expanded}
            onClick={() => toggle(!expanded)}
          >
            Ещё фильтры
            <ChevronDown size={18} />
          </button>
        </>
      )}
      {expanded && (
        <div data-extra className={s.filters}>
          {!sidebar && selectField('industry')}
          {selectField('kind')}
          {selectField('skill')}
          {!sidebar && selectField('technology')}
          {(['budget', 'weeks'] as const).map((key) => (
            <label key={key}>
              {key === 'budget' ? 'Бюджет до, ₽' : 'Срок до, недель'}
              <input
                type="number"
                min="1"
                placeholder="Любой"
                value={filters[key]}
                onChange={(e) => set({ ...filters, [key]: e.target.value })}
              />
            </label>
          ))}
          <small>
            {isDemoUi
              ? 'Стоимость и сроки взяты из демонстрационных оценок команд.'
              : 'Указаны ориентировочные стоимость и сроки команд.'}
          </small>
        </div>
      )}
      {active && showResults && (
        <div className={s.row}>
          <span role="status">
            {results.length ? 'Найдено команд · ' + results.length : 'Нет подходящих команд'}
          </span>
          <button type="button" onClick={() => set(emptyFilters)}>
            Сбросить фильтры
          </button>
        </div>
      )}
    </>
  );
  const cards =
    active && !results.length ? (
      <EmptyState subject="search" title="Нет совпадений">
        <p>Попробуйте другую специализацию или измените бюджет.</p>
      </EmptyState>
    ) : (
      results.map(children)
    );
  if (!sidebar)
    return (
      <>
        {fields}
        {showResults && cards}
      </>
    );
  return (
    <div className={e.layout}>
      <aside ref={panel}>
        <div data-open={filtersOpen} className={e.filters}>
          {fields}
        </div>
        {sidebar}
      </aside>
      <div className={e.results}>
        {cards}
        {!active && !results.length && (
          <p className={s.panel}>
            {teams.length ? 'Измените фильтры или запрос.' : 'Нет доступных подрядчиков.'}
          </p>
        )}
      </div>
    </div>
  );
}

export function Market({
  teams,
  open,
  overview,
}: {
  teams: Candidate[];
  open: (team: Candidate) => void;
  overview: boolean;
}) {
  const { state, update } = useDemo();
  const mode = useContext(NavigationMode);
  const isDemoUi = mode === 'viewer' || Boolean(state.showcaseProjects);
  const path = useScreenPath();
  const c = state.customer;
  const dialog = useRef<HTMLDialogElement>(null);
  const [candidate, select] = useState<Candidate>();
  const [actionError, setActionError] = useState('');
  const backend = useCustomerConnection();
  const { data: customerProject } = useCustomerProject();
  const remote = backend ? buildRemoteMarket(customerProject, teams) : undefined;
  const actions = useRemoteMarketActions(
    backend ? customerProject : undefined,
    text(c, 'sessionId'),
  );
  async function runMarketAction(call: () => Promise<string>) {
    setActionError('');
    const issue = await call();
    if (issue) setActionError(issue);
  }
  const live = remote ? remote.live : backend ? false : isPublished(c);
  const chosen = remote ? remote.chosen : backend ? '' : winner(c);
  const id = remote?.id ?? text(c, 'draftId');
  const publishedAt = remote?.orderBoard?.publishedAt ?? text(c, 'publishedAt');
  const listingText = remote ? remote.order?.spec || listing(c) : c.listing;
  const accounts = Object.values(state.accounts);
  const selected = remote ? remote.team : accounts.find((a) => a.identity === chosen);
  const order = remote
    ? remote.order
    : (selected?.orders?.[id] ??
      state.invites.find((item) => item.id === id && item.recipient === chosen));
  const project = remote ? remote.project : selected?.projects[id];
  const execution =
    !!project &&
    project.kind === 'safe' &&
    !negotiating.includes(project.status) &&
    (!remote || !!customerProject?.deal);
  const ready = remote ? true : state.selections?.[id] === selected?.identity;
  const localReplies = teams.flatMap((team) => {
    const account = accounts.find((a) => a.identity === team.id);
    const reply = account?.responses[id];
    const invited = state.invites.some((i) => i.id === id && i.recipient === team.id);
    if (!account || (!live && !invited && !chosen) || (!reply && !account.threads[id]?.length))
      return [];
    return [{ team, reply, account, bid: undefined as OrderBid | undefined }];
  });
  const replies = remote ? remote.replies : localReplies;
  const show = (team?: Candidate) => {
    select(team);
    dialog.current?.showModal();
  };
  if (overview && !live && !chosen && !replies.length) return null;
  const title = chosen ? 'Исполнитель выбран' : live ? 'Опубликовано на бирже' : 'Закрытый проект';
  return (
    <section className={s.panel} aria-label="Публикация проекта">
      <div className={s.row}>
        <div className={s.visibility}>
          {live ? <Radio size={20} /> : <LockKeyhole size={18} />}
          <strong>{title}</strong>
          {live && <small>{new Date(publishedAt).toLocaleDateString('ru-RU')}</small>}
        </div>
        {chosen ? (
          <strong>
            {remote?.team?.name ?? text(c, 'chosenName')} ·{' '}
            {project?.status || 'Согласование условий'}
          </strong>
        ) : overview ? (
          <Link href={path('client-exchange') + '#replies'}>Отклики · {replies.length}</Link>
        ) : live ? (
          <button type="button" onClick={() => show()}>
            Снять с публикации
          </button>
        ) : (
          <button type="button" onClick={() => show()}>
            Опубликовать на бирже
          </button>
        )}
      </div>
      {selected &&
        order &&
        selected.verification === 'approved' &&
        ready &&
        (execution ? (
          <>
            <Work
              team={selected}
              id={id}
              role="customer"
              remote={remote ? actions.work : undefined}
            />
            <Results
              team={selected}
              id={id}
              role="customer"
              remote={remote ? actions.results : undefined}
            />
            <details open={project.status === 'Ожидает резервирования'}>
              <summary>
                <ChevronDown size={16} />
                Условия и история версий
              </summary>
              <Agreement
                team={selected}
                order={order}
                side="customer"
                remote={remote ? actions.agreement : undefined}
              />
            </details>
          </>
        ) : (
          <Agreement
            team={selected}
            order={order}
            side="customer"
            remote={remote ? actions.agreement : undefined}
          />
        ))}
      {actionError && <p role="alert">{actionError}</p>}
      {!live && !chosen && (
        <small>
          Задание видят только приглашённые команды. Опубликуйте его, чтобы получить другие отклики.
        </small>
      )}
      {!overview && (
        <>
          {live && (
            <details>
              <summary>
                <ChevronDown size={16} />
                Что видят команды
              </summary>
              <p>{listingText}</p>
            </details>
          )}
          {isDemoUi && !remote && (
            <small>
              Деморежим. Публикация, отклики и выбор команды сохраняются в этом браузере.
            </small>
          )}
          <h2>Отклики · {replies.length}</h2>
          {!replies.length && <p>Пока нет откликов от проверенных команд.</p>}
          {replies.map(({ team, reply, account, bid }) => {
            const fields = reply?.fields;
            const version = account?.orders?.[id]?.version;
            const outdated = bid
              ? bid.tzVersion !== undefined &&
                bid.tzVersion !== Number(project?.terms.version || c.version || '1')
              : version && version !== (c.version || '1');
            const active = bid
              ? ![
                  'withdrawn',
                  'rejected',
                  'other_contractor_selected',
                  'converted_to_project',
                ].includes(bid.status)
              : !!account && mayDiscuss(state, account, id) && reply?.status !== 'Отозван';
            const canReview = bid ? bid.status === 'sent' : reply?.status === 'Отправлен';
            const thread = remote?.threads.find(
              (item) => item.contractorId === team.id && (bid ? item.bidId === bid.id : true),
            );
            return (
              <div key={team.id} className={s.sent}>
                <div className={s.row}>
                  <strong>{team.name}</strong>
                  <span className={s.verified}>{reply?.status || 'Запрос уточнения'}</span>
                </div>
                {outdated && (
                  <small>
                    Оценка относится к ТЗ №{bid?.tzVersion ?? version}. Попросите команду обновить
                    условия.
                  </small>
                )}
                {fields && (
                  <>
                    <strong>
                      {Number(fields.amount).toLocaleString('ru-RU')} ₽ · {fields.weeks} нед. ·{' '}
                      {fields.pricing}
                    </strong>
                    <p>{fields.letter}</p>
                    {fields.cases && <p>Кейсы · {fields.cases}</p>}
                  </>
                )}
                <div className={s.row}>
                  <button type="button" className={s.link} onClick={() => open(team)}>
                    Профиль команды
                  </button>
                  {active && !chosen && !outdated && canReview && (
                    <button
                      type="button"
                      onClick={() => {
                        if (bid) {
                          void runMarketAction(() => actions.decideBid(bid.id, 'in_review'));
                          return;
                        }
                        update((d) => {
                          const target = Object.values(d.accounts).find(
                            (a) => a.identity === team.id,
                          );
                          if (
                            target &&
                            mayDiscuss(d, target, id) &&
                            target.responses[id]?.status === 'Отправлен'
                          )
                            target.responses[id].status = 'На рассмотрении';
                        });
                      }}
                    >
                      Взять на рассмотрение
                    </button>
                  )}
                  {active && !outdated && !chosen && fields && (
                    <button type="button" onClick={() => show(team)}>
                      Выбрать исполнителя
                    </button>
                  )}
                </div>
                {reply && <ReplyHistory reply={reply} />}
                {active && <Conversation identity={team.id} thread={thread} />}
              </div>
            );
          })}
        </>
      )}
      <dialog ref={dialog} className={s.dialog} aria-labelledby="publication-title">
        <h2 id="publication-title">
          {candidate
            ? 'Выбрать ' + candidate.name + '?'
            : live
              ? 'Снять задание с биржи?'
              : 'Проверить публикацию'}
        </h2>
        {candidate ? (
          <p>
            После подтверждения приём откликов и отправка приглашений завершатся. Выбор сохранится в
            обзоре проекта.
          </p>
        ) : live ? (
          <p>Отклики с открытой биржи будут скрыты. Личные приглашения сохранятся.</p>
        ) : (
          <>
            <p>
              Проверьте текст и примечания на наличие закрытых данных. Письмо, телефон и реквизиты
              отдельно не добавляются.
            </p>
            <p className={s.listing}>{remote ? listingText : listing(c)}</p>
            {isDemoUi && !remote && <small>Деморежим. Задание останется в этом браузере.</small>}
          </>
        )}
        <div className={s.row}>
          <button type="button" onClick={() => dialog.current?.close()}>
            Отмена
          </button>
          <button
            type="button"
            className={s.primary}
            onClick={() => {
              dialog.current?.close();
              if (backend) {
                if (candidate) {
                  const target = replies.find((item) => item.team.id === candidate.id);
                  const bidId = target?.bid?.id;
                  if (bidId) void runMarketAction(() => actions.decideBid(bidId, 'selected'));
                } else if (live) {
                  void runMarketAction(() => actions.lifecycle('pause'));
                } else {
                  void runMarketAction(() => actions.publish());
                }
                return;
              }
              update((d) => {
                const current = d.customer;
                if (
                  winner(current) ||
                  listing(current) !== listing(c) ||
                  isPublished(current) !== live
                )
                  return;
                if (candidate) {
                  chooseTeam(d, candidate.id);
                } else {
                  if (live) delete d.publication;
                  else {
                    current.draftId ||= crypto.randomUUID();
                    d.publication = {
                      id: text(current, 'draftId'),
                      createdAt: new Date().toISOString(),
                      scale: text(c, 'scale'),
                      version: text(c, 'version'),
                      title: (text(c, 'problem') || 'Проект').slice(0, 100),
                      industry: text(c, 'industry'),
                      problem: text(c, 'problem'),
                      summary: text(c, 'scope'),
                      spec: listing(c),
                      budget: Number(c.priceMax || c.priceMin) || undefined,
                      weeks: Number(c.weeksMax || c.weeksMin) || undefined,
                    };
                  }
                  current.listing = live ? '' : listing(current);
                  current.publishedAt = live ? '' : new Date().toISOString();
                  current.chosenTeam = current.chosenName = '';
                }
              });
            }}
          >
            {candidate ? 'Подтвердить выбор' : live ? 'Снять задание' : 'Подтвердить публикацию'}
          </button>
        </div>
      </dialog>
    </section>
  );
}

export function Conversation({ identity, thread }: { identity: string; thread?: OrderChatThread }) {
  const { state } = useDemo();
  if (thread)
    return (
      <Chat
        key={thread.id}
        team={customerThreadAccount(thread)}
        id={thread.sessionId}
        side="customer"
        remoteThreadId={thread.id}
      />
    );
  const id = text(state.customer, 'draftId');
  const team = Object.values(state.accounts).find((a) => a.identity === identity);
  if (!team || !mayDiscuss(state, team, id) || !team.threads[id]) return null;
  return <Chat key={JSON.stringify([identity, id])} team={team} id={id} side="customer" />;
}

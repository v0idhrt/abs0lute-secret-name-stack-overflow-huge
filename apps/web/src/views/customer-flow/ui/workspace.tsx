// @role заказчик

import { type ReactNode, useContext, useState } from 'react';
import {
  alerts,
  customerApi,
  customerErrorMessage,
  showcaseClient,
  useCustomerConnection,
  useCustomerFavorite,
  useCustomerNotifications,
  useCustomerProject,
  useCustomerProjectSwitcher,
  useCustomerQuery,
  useDemo,
} from '@/entities/session';
import { NavigationMode, useNavigate, useScreenPath } from '@/shared/routing/navigation';
import { Link } from '@/shared/routing/next-compat';
import { Frame } from '@/shared/ui/flow';
import {
  ArrowLeftRight,
  ArrowRight,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  CircleUserRound,
  FolderOpen,
  MessageCircle,
  Plus,
  Search,
  Settings,
} from '@/shared/ui/icons';
import { EmptyState } from '@/shared/ui/illustration';
import { PendingLabel } from '@/shared/ui/kit/base';
import { SelectField } from '@/shared/ui/select-field';
import { Inbox, Notifications } from '@/widgets/negotiation';
import { sessionStageStatusLabel } from '../model/onboarding';
import { candidates, list, useCatalogue } from '../model/project';
import { text } from '../model/specification';
import s from './workspace.module.css';

type ProjectEntry = {
  id: string;
  title: string;
  status: string;
  budget?: number;
  isLocalDraft?: boolean;
};

const tabs = [
  ['client-dashboard', 'Обзор'],
  ['client-spec', 'ТЗ'],
  ['client-match', 'Подрядчики'],
  ['client-exchange', 'Предложения'],
] as const;

export function Workspace({
  screen,
  title,
  intro,
  children,
}: {
  screen: string;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  const { state, update, customerHydrating } = useDemo();
  const mode = useContext(NavigationMode);
  const real = mode === 'product';
  const path = useScreenPath();
  const navigate = useNavigate();
  const backend = useCustomerConnection();
  const [switchError, setSwitchError] = useState('');
  const projects = useCustomerQuery(['projects'], () => customerApi.listSessions(), {
    enabled: !!backend,
  });
  const { data: catalogue, isLoading: loadingCatalogue } = useCatalogue({}, !!backend);
  const { data: customerProject } = useCustomerProject();
  const { data: notifications } = useCustomerNotifications(!!backend);
  const switcher = useCustomerProjectSwitcher();
  const favorite = useCustomerFavorite();
  const showcaseProjects =
    state.phone.client === showcaseClient ? state.showcaseProjects : undefined;
  const c = state.customer;
  const project = text(c, 'draftId');
  const teams = backend ? (catalogue ?? []) : candidates(state, real);
  const saved = teams.filter((t) => list(c, 'favorites').includes(t.id));
  const invitedIds = backend
    ? (customerProject?.proposals ?? []).map((proposal) => proposal.contractorId)
    : state.invites.filter((i) => i.id === project).map((i) => i.recipient);
  const muted = state.customerAccounts?.[state.phone.client || '']?.muted ?? c.muted === 'yes';
  const unreadCount = backend
    ? notifications?.notificationsMuted
      ? 0
      : (notifications?.unreadCount ?? 0)
    : alerts(state, 'customer').filter((item) => !item.read).length;

  const demoEntries = showcaseProjects
    ? Object.entries(showcaseProjects)
    : project
      ? ([[project, { customer: c }]] as const)
      : [];

  const serverSessions = projects.data?.sessions ?? [];
  const hasUnsavedLocalDraft =
    Boolean(backend && project && !text(c, 'sessionId')) &&
    !serverSessions.some((session) => session.id === project);

  const projectEntries: ProjectEntry[] = backend
    ? [
        ...(hasUnsavedLocalDraft
          ? [
              {
                id: project,
                title: text(c, 'problem') || text(c, 'company') || 'Черновик проекта',
                status: 'Черновик заявки',
                isLocalDraft: true,
              },
            ]
          : []),
        ...serverSessions.map((session) => ({
          id: session.id,
          title: session.title || session.rawQuery || 'Новый проект',
          status: sessionStageStatusLabel(session),
          budget: session.budgetMax ?? undefined,
        })),
      ]
    : demoEntries.map(([id, entry]) => {
        const customer = id === project ? c : entry.customer;
        const selected = state.selections?.[id];
        const team = Object.values(state.accounts).find((a) => a.identity === selected);
        const invite = state.invites.find((i) => i.id === id);
        return {
          id,
          title: text(customer, 'problem') || text(customer, 'goal') || 'Новый проект',
          status:
            team?.projects[id]?.status ||
            (selected
              ? 'Исполнитель выбран'
              : invite?.status ||
                (customer.publishedAt
                  ? 'На бирже'
                  : customer.approval
                    ? 'Подбор исполнителя'
                    : customer.confirmed
                      ? 'ТЗ на утверждении'
                      : customer.expected
                        ? 'Ожидает подтверждения диагностики'
                        : 'Ожидает брифа')),
          budget: customer.priceMax ? Number(customer.priceMax) : undefined,
        };
      });
  const hasProjects = projectEntries.length > 0;

  function selectProject(entry: ProjectEntry) {
    setSwitchError('');
    if (backend) {
      if (entry.isLocalDraft) {
        navigate('client-dashboard');
        return;
      }
      switcher.mutate(entry.id, {
        onSuccess: (ok) => {
          if (!ok) return;
          navigate('client-dashboard');
        },
        onError: (issue) => {
          setSwitchError(customerErrorMessage(issue));
        },
      });
      return;
    }
    if (showcaseProjects && entry.id !== project) {
      update((draft) => {
        const savedEntry = draft.showcaseProjects?.[entry.id];
        if (!savedEntry) return;
        draft.customer = savedEntry.customer;
        draft.publication = savedEntry.publication;
        draft.orderId = entry.id;
      });
    }
    navigate('client-dashboard');
  }

  const navigation = (
    <>
      <Link href={path('home-client') + '#request'}>
        <Plus />
        Новый проект
      </Link>
      <Link
        href={path('client-projects')}
        aria-current={['client-projects', 'client-dashboard'].includes(screen) ? 'page' : undefined}
      >
        <FolderOpen />
        Мои проекты{hasProjects && ' · ' + projectEntries.length}
      </Link>
      <Link
        href={path('client-match')}
        aria-current={screen === 'client-match' ? 'page' : undefined}
      >
        <Building2 />
        Подрядчики
      </Link>
      <Link
        href={path('client-exchange')}
        aria-current={screen === 'client-exchange' ? 'page' : undefined}
      >
        <Briefcase />
        Биржа
      </Link>
      <Link href={path('client-chat')} aria-current={screen === 'client-chat' ? 'page' : undefined}>
        <MessageCircle />
        Сообщения
      </Link>
      <Link
        href={path('client-favorites')}
        aria-current={screen === 'client-favorites' ? 'page' : undefined}
      >
        <Bookmark />
        Избранное{saved.length ? ' · ' + saved.length : ''}
      </Link>
      <Link
        href={path('client-notifications')}
        aria-current={screen === 'client-notifications' ? 'page' : undefined}
      >
        <Bell />
        Уведомления
      </Link>
      {state.showcaseProjects ? (
        <a href={path('provider-portfolio') + '?demo=1'}>
          <ArrowLeftRight />
          Демо исполнителя
        </a>
      ) : (
        <Link href={path('home-provider')}>
          <ArrowLeftRight />
          Исполнителям
        </Link>
      )}
      <Link
        href={path('client-settings')}
        aria-current={screen === 'client-settings' ? 'page' : undefined}
      >
        <Settings />
        Настройки
      </Link>
    </>
  );
  const toolbar = (
    <>
      <Link className={s.bell} aria-label="Открыть уведомления" href={path('client-notifications')}>
        <Bell size={21} />
        {!muted && unreadCount > 0 && <b>{unreadCount}</b>}
      </Link>
      <Link
        aria-label="Профиль"
        aria-current={screen === 'client-profile' ? 'page' : undefined}
        href={path('client-profile')}
      >
        <CircleUserRound size={24} />
      </Link>
    </>
  );
  const content =
    screen === 'client-projects' ? (
      projects.isLoading || (real && customerHydrating) ? (
        <PendingLabel>Загружаем проекты…</PendingLabel>
      ) : projects.isError && !projects.data ? (
        <div role="alert">
          Не удалось загрузить проекты.{' '}
          <button type="button" onClick={() => void projects.refetch()}>
            Повторить
          </button>
        </div>
      ) : (
        <Projects
          rows={projectEntries}
          open={selectProject}
          error={switchError}
          busy={switcher.isPending}
        />
      )
    ) : screen === 'client-chat' ? (
      <Inbox side="customer" />
    ) : screen === 'client-notifications' ? (
      <Notifications side="customer" />
    ) : screen === 'client-favorites' ? (
      <section className={s.saved}>
        {loadingCatalogue || (real && customerHydrating) ? (
          <PendingLabel>Загружаем избранное…</PendingLabel>
        ) : saved.length ? (
          saved.map((t) => {
            const invited = invitedIds.includes(t.id);
            return (
              <article key={t.id}>
                <h2>{t.name}</h2>
                <p>{t.about}</p>
                <div>
                  {t.skills.map((skill) => (
                    <span key={skill}>{skill}</span>
                  ))}
                </div>
                <footer>
                  <Link
                    href={
                      invited
                        ? path('client-exchange') + '#sent'
                        : path('client-match') + '#team-' + encodeURIComponent(t.id)
                    }
                  >
                    {invited ? 'К предложениям' : 'К карточке'}
                  </Link>
                  <button
                    type="button"
                    disabled={favorite.isPending}
                    onClick={() => {
                      if (backend) {
                        favorite.toggle(t.id);
                        return;
                      }
                      update((d) => {
                        d.customer.favorites = list(d.customer, 'favorites').filter(
                          (id) => id !== t.id,
                        );
                      });
                    }}
                  >
                    <Bookmark size={18} />
                    Убрать из избранного
                  </button>
                </footer>
              </article>
            );
          })
        ) : (
          <EmptyState subject="bookmark" title="Пока нет сохранённых команд">
            <p>Сохраняйте подрядчиков с подходящими кейсами, чтобы позже сравнить команды.</p>
            <Link href={path('client-match')}>Найти подрядчика</Link>
          </EmptyState>
        )}
      </section>
    ) : (
      children
    );
  const exchange = screen === 'client-exchange';
  const projectPage = !exchange && tabs.some(([id]) => id === screen) && !!project;
  const heading =
    projectPage && screen === 'client-dashboard'
      ? text(c, 'problem') || text(c, 'goal') || title
      : title;
  const trail = projectPage && (
    <div className={s.trail}>
      <Link href={path('client-projects')}>Мои проекты</Link>
      <span>/</span>
      {tabs.find(([id]) => id === screen)?.[1]}
    </div>
  );
  const tabsBar = projectPage && (
    <nav className={s.tabs} aria-label="Разделы проекта">
      {tabs.map(([id, label]) => (
        <Link href={path(id)} key={id} aria-current={id === screen ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
  return (
    <Frame
      role="client"
      barTitle={exchange}
      breadcrumb={trail}
      title={heading.length > 95 ? heading.slice(0, 92) + '…' : heading}
      intro={intro || (heading !== title ? title : undefined)}
      navigation={navigation}
      toolbar={toolbar}
      tabs={tabsBar}
    >
      <div key={screen === 'client-done' ? 'client-done' : project} style={{ display: 'contents' }}>
        {content}
      </div>
    </Frame>
  );
}

function Projects({
  rows,
  open,
  error,
  busy,
}: {
  rows: ProjectEntry[];
  open: (entry: ProjectEntry) => void;
  error?: string;
  busy?: boolean;
}) {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const shown = rows.filter(
    (row) =>
      (!filter || row.status === filter) &&
      row.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  if (!rows.length) {
    return (
      <EmptyState subject="folder" title="Пока нет проектов">
        <p>
          Опишите, что отнимает время у вашей команды. Поможем составить задание и найти
          исполнителя.
        </p>
        <button type="button" className="primary" onClick={() => navigate('home-client')}>
          Создать проект <ArrowRight />
        </button>
      </EmptyState>
    );
  }
  return (
    <section className={s.orders} aria-label="Список проектов">
      {error && <p role="alert">{error}</p>}
      {busy && <PendingLabel>Открываем проект…</PendingLabel>}
      <div className={s.tools}>
        <label>
          <Search />
          <input
            type="search"
            aria-label="Поиск проектов"
            placeholder="Поиск по названию"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <SelectField
          aria-label="Статус проекта"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">Все статусы</option>
          {[...new Set(rows.map((row) => row.status))].map((status) => (
            <option key={status}>{status}</option>
          ))}
        </SelectField>
      </div>
      <div className={s.columns}>
        <span>Проект</span>
        <span>Статус</span>
        <span>Бюджет</span>
      </div>
      {shown.map((row) => (
        <button type="button" key={row.id} disabled={busy} onClick={() => open(row)}>
          <strong>{row.title}</strong>
          <span>{row.status}</span>
          <b>{row.budget ? row.budget.toLocaleString('ru-RU') + ' ₽' : 'По договорённости'}</b>
          <ArrowRight />
        </button>
      ))}
      {!shown.length && (
        <EmptyState subject="search" title="По этим условиям проектов нет">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setFilter('');
              setSearch('');
            }}
          >
            Сбросить фильтры
          </button>
        </EmptyState>
      )}
    </section>
  );
}

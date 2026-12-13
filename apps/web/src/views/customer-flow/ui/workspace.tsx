// @role заказчик

import { Dialog } from 'radix-ui';
import { type ReactNode, useState } from 'react';
import {
  alerts,
  customerApi,
  showcaseClient,
  useCustomerConnection,
  useCustomerFavorite,
  useCustomerNotifications,
  useCustomerProject,
  useCustomerProjectSwitcher,
  useCustomerQuery,
  useDemo,
} from '@/entities/session';
import { useNavigate, useScreenPath } from '@/shared/routing/navigation';
import { Link } from '@/shared/routing/next-compat';
import { Frame } from '@/shared/ui/flow';
import {
  ArrowLeftRight,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  ChevronDown,
  CircleUserRound,
  FolderOpen,
  MessageCircle,
  Plus,
  Settings,
  X,
} from '@/shared/ui/icons';
import { Inbox, Notifications } from '@/widgets/negotiation';
import { candidates, list, useCatalogue } from '../model/project';
import { text } from '../model/specification';
import s from './workspace.module.css';

type ProjectEntry = { id: string; title: string; status: string; budget?: number };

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
  const { state, update } = useDemo();
  const path = useScreenPath();
  const navigate = useNavigate();
  const backend = useCustomerConnection();
  const { data: sessions } = useCustomerQuery(['projects'], () => customerApi.listSessions(), {
    enabled: !!backend,
  });
  const { data: catalogue } = useCatalogue({}, !!backend);
  const { data: customerProject } = useCustomerProject();
  const { data: notifications } = useCustomerNotifications(!!backend);
  const switcher = useCustomerProjectSwitcher();
  const favorite = useCustomerFavorite();
  const showcaseProjects =
    state.phone.client === showcaseClient ? state.showcaseProjects : undefined;
  const [projectsOpen, setProjectsOpen] = useState(false);
  const c = state.customer;
  const project = text(c, 'draftId');
  const teams = backend ? (catalogue ?? []) : candidates(state);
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
  const projectEntries: ProjectEntry[] = backend
    ? (sessions?.sessions ?? []).map((session) => ({
        id: session.id,
        title: session.title || session.rawQuery || 'Новый проект',
        status: session.projectStatus || (session.tzApproved ? 'Подбор исполнителя' : 'Черновик'),
        budget: session.budgetMax ?? undefined,
      }))
    : showcaseProjects
      ? Object.entries(showcaseProjects).map(([id, { customer }]) => {
          const selected = state.selections?.[id];
          const team = Object.values(state.accounts).find((a) => a.identity === selected);
          const invite = state.invites.find((i) => i.id === id);
          return {
            id,
            title: text(customer, 'problem') || 'Новый проект',
            status:
              team?.projects[id]?.status ||
              (selected
                ? 'Исполнитель выбран'
                : invite?.status ||
                  (customer.publishedAt
                    ? 'На бирже'
                    : customer.approval
                      ? 'Подбор исполнителя'
                      : 'Черновик')),
            budget: customer.priceMax ? Number(customer.priceMax) : undefined,
          };
        })
      : [];
  const hasProjects = projectEntries.length > 0;
  function selectProject(id: string) {
    if (backend) {
      switcher.mutate(id, {
        onSuccess: (ok) => {
          if (!ok) return;
          setProjectsOpen(false);
          navigate('client-dashboard');
        },
      });
      return;
    }
    update((draft) => {
      const entry = draft.showcaseProjects?.[id];
      if (!entry) return;
      draft.customer = entry.customer;
      draft.publication = entry.publication;
      draft.orderId = id;
    });
    setProjectsOpen(false);
    navigate('client-dashboard');
  }
  const navigation = (
    <>
      <Link href={path('home-client') + '#request'}>
        <Plus />
        Новый проект
      </Link>
      {hasProjects ? (
        <button type="button" onClick={() => setProjectsOpen(true)}>
          <FolderOpen />
          Мои проекты · {projectEntries.length}
        </button>
      ) : (
        <Link
          href={path('client-dashboard')}
          aria-current={screen === 'client-dashboard' ? 'page' : undefined}
        >
          <FolderOpen />
          Мои проекты
        </Link>
      )}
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
    screen === 'client-chat' ? (
      <Inbox side="customer" />
    ) : screen === 'client-notifications' ? (
      <Notifications side="customer" />
    ) : screen === 'client-favorites' ? (
      <section className={s.saved}>
        {saved.length ? (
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
          <article>
            <h2>Пока нет сохранённых команд</h2>
            <p>Нажмите на закладку в карточке подрядчика.</p>
            <Link href={path('client-match')}>Найти подрядчика</Link>
          </article>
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
      {hasProjects ? (
        <button type="button" className={s.projectPicker} onClick={() => setProjectsOpen(true)}>
          Все заказы · {projectEntries.length} <ChevronDown size={16} />
        </button>
      ) : (
        <Link href={path('client-dashboard')}>Мои проекты</Link>
      )}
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
    <>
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
        <div
          key={screen === 'client-done' ? 'client-done' : project}
          style={{ display: 'contents' }}
        >
          {content}
        </div>
      </Frame>
      <Dialog.Root open={projectsOpen} onOpenChange={setProjectsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={s.overlay} />
          <Dialog.Content className={s.modal} aria-describedby={undefined}>
            <Dialog.Close aria-label="Закрыть">
              <X />
            </Dialog.Close>
            <Dialog.Title>Мои проекты</Dialog.Title>
            {projectEntries.length > 0 && (
              <div className={s.orders}>
                {projectEntries.map(({ id, title, status, budget }) => (
                  <button
                    type="button"
                    key={id}
                    aria-current={id === project ? 'true' : undefined}
                    onClick={() => selectProject(id)}
                  >
                    <strong>{title}</strong>
                    <span>
                      {status}
                      {budget && ' · ' + budget.toLocaleString('ru-RU') + ' ₽'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

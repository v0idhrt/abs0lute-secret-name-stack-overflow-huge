import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
} from 'react';
import { useScreenPath } from '@/shared/routing/navigation';
import { Image, Link } from '@/shared/routing/next-compat';
import type { ScreenId } from '@/shared/routing/routes';
import { ArrowLeftRight, Briefcase, FolderOpen, Images, MessageCircle, Settings } from './icons';
import s from './workspace.module.css';

export function Action({
  to,
  children,
  primary = false,
}: {
  to: ScreenId;
  children: ReactNode;
  primary?: boolean;
}) {
  const path = useScreenPath();
  return (
    <Link href={path(to)} className={primary ? 'primary' : 'secondary'}>
      {children}
    </Link>
  );
}
type Role = 'client' | 'provider';
const LastSection = createContext<((href: string | null) => string | null) | null>(null);

export function WorkspaceMotion({ children }: { children: ReactNode }) {
  const previous = useRef<string | null>(null);
  const remember = useCallback((href: string | null) => {
    const last = previous.current;
    previous.current = href;
    return last;
  }, []);
  return <LastSection.Provider value={remember}>{children}</LastSection.Provider>;
}

function useRailMotion() {
  const rail = useRef<HTMLElement>(null);
  const remember = useContext(LastSection);
  useLayoutEffect(() => {
    const nav = rail.current;
    if (!nav || !remember) return;
    const active = nav.querySelector<HTMLAnchorElement>('a[aria-current="page"]');
    const last = remember(active?.href ?? null);
    const from = Array.from(nav.querySelectorAll('a')).find((link) => link.href === last);
    if (!active) return;
    if (nav.scrollWidth > nav.clientWidth) {
      nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
    }
    if (!from || from === active || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return;
    active.style.setProperty('--shift-x', from.offsetLeft - active.offsetLeft + 'px');
    active.style.setProperty('--shift-y', from.offsetTop - active.offsetTop + 'px');
    active.style.setProperty('--scale-x', String(from.offsetWidth / active.offsetWidth));
    active.classList.add(s.moving);
  }, [remember]);
  return rail;
}

export function Frame({
  role,
  title,
  intro,
  children,
  auth,
  barTitle,
  navigation,
  toolbar,
  tabs,
  breadcrumb,
}: {
  role: Role;
  title: string;
  intro?: string;
  children: ReactNode;
  auth?: boolean;
  barTitle?: boolean;
  navigation?: ReactNode;
  toolbar?: ReactNode;
  tabs?: ReactNode;
  breadcrumb?: ReactNode;
}) {
  const path = useScreenPath();
  const rail = useRailMotion();
  const logo = (
    <Link className={s.logo} href={path(role === 'client' ? 'home-client' : 'home-provider')}>
      <Image src="/podelu.svg" width={178} height={58} unoptimized alt="ПоДелу" />
    </Link>
  );
  const content = (
    <section className="next-body" key={auth ? title : undefined}>
      {auth && <h1>{title}</h1>}
      {breadcrumb}
      {intro && <p className="next-intro">{intro}</p>}
      {tabs}
      <div className="next-stack">{children}</div>
    </section>
  );
  const header = (
    <header className={s.bar}>
      {logo}
      <h1 className={s.barTitle} title={title}>
        {title}
      </h1>
      {toolbar && <div className={s.tools}>{toolbar}</div>}
    </header>
  );
  if (auth)
    return (
      <div className={s.auth}>
        <aside className={s.art}>
          <Image src="/coil.webp" alt="" width={680} height={680} priority />
          <p>
            {role === 'client' ? 'От задачи бизнеса к ИТ-решению' : 'ИТ-проекты для вашей команды'}
          </p>
        </aside>
        <div className={s.entry}>
          {logo}
          {content}
        </div>
      </div>
    );
  return (
    <div className={s.shell} data-workspace data-bar-title={barTitle || undefined} data-role={role}>
      {header}
      <nav ref={rail} className={s.rail} aria-label="Разделы продукта">
        {navigation ?? (
          <>
            <Link href={path('provider-market')}>
              <Briefcase />
              Заказы
            </Link>
            <Link href={path('provider-chat')}>
              <MessageCircle />
              Сообщения
            </Link>
            <Link href={path('provider-projects')}>
              <FolderOpen />
              Проекты
            </Link>
            <Link href={path('provider-portfolio')}>
              <Images />
              Портфолио
            </Link>
            <Link href={path('provider-settings')}>
              <Settings />
              Настройки
            </Link>
            <Link href={path('home-client')}>
              <ArrowLeftRight />
              Заказчикам
            </Link>
          </>
        )}
      </nav>
      {content}
    </div>
  );
}
export function Card({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <section className="customer-card">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}

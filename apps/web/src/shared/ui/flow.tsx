import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useScreenPath } from '@/shared/routing/navigation';
import { Image, Link } from '@/shared/routing/next-compat';
import type { ScreenId } from '@/shared/routing/routes';
import {
  ArrowLeftRight,
  Briefcase,
  FolderOpen,
  Images,
  Menu,
  MessageCircle,
  Settings,
  X,
} from './icons';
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
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!from || from === active || reduced) return;
    active.style.setProperty('--shift-x', `${from.offsetLeft - active.offsetLeft}px`);
    active.style.setProperty('--shift-y', `${from.offsetTop - active.offsetTop}px`);
    active.style.setProperty('--scale-x', String(from.offsetWidth / active.offsetWidth));
    active.classList.add(s.moving);
  }, [remember]);
  return rail;
}

const phoneQuery = '(max-width: 960px)';
function subscribePhone(change: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(phoneQuery);
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
}
const isPhoneSnapshot = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(phoneQuery).matches
    : false;
/** Native top-layer popovers (Chromium 114+, Safari 17+, Firefox 125+). */
const supportsPopover = () =>
  typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

/**
 * Phone drawer state for the workspace rail. Browsers with the Popover API open the
 * drawer in the top layer via `popovertarget`; `toggle` events keep `open` in sync.
 * Older WebViews and test DOMs get no popover attributes (nothing would drive them) and
 * fall back to React state rendered as `data-open`.
 */
function useRailDrawer(rail: RefObject<HTMLElement | null>, phone: boolean) {
  const toggleButton = useRef<HTMLButtonElement>(null);
  const [native] = useState(supportsPopover);
  const [open, setOpen] = useState(false);
  const fallbackOpen = phone && !native && open;

  const close = useCallback(() => {
    const nav = rail.current;
    if (native && nav) {
      try {
        if (nav.matches(':popover-open')) nav.hidePopover();
      } catch {
        /* Popover was removed or is no longer a popover (desktop breakpoint). */
      }
    }
    setOpen(false);
  }, [native, rail]);

  useEffect(() => {
    if (!phone) setOpen(false);
  }, [phone]);

  useEffect(() => {
    const nav = rail.current;
    if (!nav || !phone || !native) return;
    const sync = (event: Event) =>
      setOpen((event as Event & { newState?: string }).newState === 'open');
    nav.addEventListener('toggle', sync);
    return () => nav.removeEventListener('toggle', sync);
  }, [native, phone, rail]);

  useEffect(() => {
    if (!fallbackOpen) return;
    const button = toggleButton.current;
    rail.current?.querySelector<HTMLElement>('[data-menu-close]')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (button?.isConnected) button.focus({ preventScroll: true });
    };
  }, [fallbackOpen, rail]);

  return {
    toggleButton,
    native,
    open: phone && open,
    fallbackOpen,
    close,
    /** Native browsers toggle through `popovertarget`; the fallback flips React state. */
    toggle: () => {
      if (!native) setOpen((value) => !value);
    },
  };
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
  const menuId = `workspace-menu-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const phone = useSyncExternalStore(subscribePhone, isPhoneSnapshot, () => false);
  const drawer = useRailDrawer(rail, phone);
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
      <button
        ref={drawer.toggleButton}
        type="button"
        className={s.menu}
        popoverTarget={drawer.native ? menuId : undefined}
        aria-label="Открыть меню"
        aria-controls={menuId}
        aria-expanded={phone ? drawer.open : undefined}
        onClick={drawer.toggle}
      >
        <Menu size={23} />
      </button>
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
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the drawer handler only dismisses the drawer; links and buttons inside keep their own keyboard handlers and Escape closes it */}
      <nav
        ref={rail}
        className={s.rail}
        aria-label="Разделы продукта"
        id={menuId}
        popover={phone && drawer.native ? 'auto' : undefined}
        data-open={drawer.fallbackOpen ? 'true' : undefined}
        onClick={(event) => {
          if (!phone || !drawer.open) return;
          const target = event.target;
          if (!(target instanceof Element)) return;
          if (target.closest('a, button')) return drawer.close();
          // Clicks on the dimmed backdrop (`::backdrop` / fallback `::before`) target the nav itself.
          if (target !== event.currentTarget) return;
          const box = event.currentTarget.getBoundingClientRect();
          if (event.clientX > box.right || event.clientY > box.bottom) drawer.close();
        }}
      >
        {phone && (
          <div className={s.menuHead}>
            Меню
            <button type="button" aria-label="Закрыть меню" data-menu-close onClick={drawer.close}>
              <X size={20} />
            </button>
          </div>
        )}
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

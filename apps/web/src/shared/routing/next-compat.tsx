import {
  type AnchorHTMLAttributes,
  type CSSProperties,
  createContext,
  type ImgHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/**
 * Minimal client-side replacement for the Next.js navigation primitives used by the
 * ported PoDelu UI: `next/link`, `next/navigation` and `next/image`.
 *
 * The app is a Vite SPA, so routing is driven by the History API and rendered from
 * `window.location`. `<Link>` keeps rendering a real `<a href>` (middle click, ctrl/meta
 * click and external links keep the browser defaults) and only intercepts plain left
 * clicks on same-origin URLs.
 */

export type AppLocation = {
  pathname: string;
  search: string;
  hash: string;
};

type ScrollMode = 'top' | 'hash' | 'none';

type NavigateOptions = {
  scroll?: boolean;
};

type InternalNavigateOptions = NavigateOptions & {
  replace?: boolean;
};

export type AppRouter = {
  push: (href: string, options?: NavigateOptions) => void;
  replace: (href: string, options?: NavigateOptions) => void;
  back: () => void;
  forward: () => void;
  refresh: () => void;
  prefetch: (href: string) => void;
};

const RouterContext = createContext<AppRouter | null>(null);
const LocationContext = createContext<AppLocation | null>(null);

function readLocation(): AppLocation {
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
  };
}

function isInternalHref(href: string) {
  return href.startsWith('/') || href.startsWith('#') || href.startsWith('?');
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<AppLocation>(readLocation);
  // A navigation that has not scrolled yet. Consumed after the next commit so the
  // destination screen is already in the DOM (hash anchors resolve correctly).
  const pendingScroll = useRef<ScrollMode>(window.location.hash ? 'hash' : 'none');

  const navigate = useCallback((href: string, options: InternalNavigateOptions = {}) => {
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) {
      window.location.assign(url.toString());
      return;
    }

    const next: AppLocation = {
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
    };
    const target = next.pathname + next.search + next.hash;
    const current = window.location.pathname + window.location.search + window.location.hash;
    if (target === current) return;

    if (options.replace) window.history.replaceState(null, '', target);
    else window.history.pushState(null, '', target);

    pendingScroll.current = options.scroll === false ? 'none' : next.hash ? 'hash' : 'top';
    setLocation(next);
  }, []);

  useEffect(() => {
    const sync = () => {
      pendingScroll.current = 'none';
      setLocation(readLocation());
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  useLayoutEffect(() => {
    const mode = pendingScroll.current;
    pendingScroll.current = 'none';
    if (mode === 'none') return;
    if (mode === 'hash') {
      const raw = location.hash.slice(1);
      let id = raw;
      try {
        id = decodeURIComponent(raw);
      } catch {
        /* Keep the raw fragment when it is not valid percent-encoding. */
      }
      const anchor = document.getElementById(id);
      if (anchor) {
        anchor.scrollIntoView({ block: 'start' });
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0 });
  }, [location]);

  const router = useMemo<AppRouter>(
    () => ({
      push: (href, options) => navigate(href, options),
      replace: (href, options) => navigate(href, { ...options, replace: true }),
      back: () => window.history.back(),
      forward: () => window.history.forward(),
      refresh: () => setLocation(readLocation()),
      prefetch: () => undefined,
    }),
    [navigate],
  );

  return (
    <RouterContext.Provider value={router}>
      <LocationContext.Provider value={location}>{children}</LocationContext.Provider>
    </RouterContext.Provider>
  );
}

export function useRouter(): AppRouter {
  const router = useContext(RouterContext);
  if (!router) throw new Error('useRouter must be used inside a RouterProvider');
  return router;
}

export function useLocation(): AppLocation {
  const location = useContext(LocationContext);
  if (!location) throw new Error('useLocation must be used inside a RouterProvider');
  return location;
}

export function usePathname(): string {
  return useLocation().pathname;
}

export function useSearchParams(): URLSearchParams {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

/** Next.js `notFound()` is not reachable in the SPA: unknown screens render the not-found view. */
export function notFound(): never {
  throw new Error('NEXT_NOT_FOUND');
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: string;
  replace?: boolean;
  scroll?: boolean;
};

export function Link({ href, replace, scroll, onClick, target, children, ...rest }: LinkProps) {
  const router = useRouter();

  function follow(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (target && target !== '_self') return;
    if (!isInternalHref(href)) return;
    event.preventDefault();
    if (replace) router.replace(href, { scroll });
    else router.push(href, { scroll });
  }

  return (
    <a {...rest} href={href} target={target} onClick={follow}>
      {children}
    </a>
  );
}

type ImageProps = Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  'src' | 'alt' | 'width' | 'height' | 'loading' | 'fetchPriority'
> & {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  style?: CSSProperties;
  sizes?: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  /** Accepted for API compatibility with `next/image`; the SPA serves the original file. */
  unoptimized?: boolean;
  preload?: boolean;
  priority?: boolean;
  quality?: number;
  placeholder?: string;
  blurDataURL?: string;
  fill?: boolean;
  loader?: (args: { src: string; width: number; quality?: number }) => string;
};

const fillStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
};

export function Image({
  src,
  alt,
  width,
  height,
  className,
  style,
  sizes,
  loading,
  fetchPriority,
  unoptimized: _unoptimized,
  preload,
  priority,
  quality: _quality,
  placeholder: _placeholder,
  blurDataURL: _blurDataURL,
  fill,
  loader: _loader,
  ...rest
}: ImageProps) {
  return (
    <img
      {...rest}
      src={src}
      alt={alt}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      className={className}
      style={fill ? { ...fillStyle, ...style } : style}
      sizes={sizes}
      loading={loading ?? (preload || priority ? 'eager' : 'lazy')}
      fetchPriority={preload || priority ? 'high' : fetchPriority}
    />
  );
}

import { type ReactNode, useEffect, useLayoutEffect } from 'react';
import { RouterProvider, useLocation, useRouter } from '@/shared/routing/next-compat';
import { isScreenId, viewerPath } from '@/shared/routing/routes';
import { Concept } from '@/views/concept';
import { ContractorFlow } from '@/views/contractor-flow';
import { CustomerFlow } from '@/views/customer-flow';
import { UiKit } from '@/views/ui-kit';
import { getScreen, ScreenMap } from '@/widgets/screen-map';
import { NotFound } from './app/not-found';
import { Providers } from './app/providers';

type ResolvedPage = {
  title: string;
  element: ReactNode;
};

const DEFAULT_TITLE = 'ПоДелу';

const notFoundPage: ResolvedPage = {
  title: DEFAULT_TITLE,
  element: <NotFound />,
};

function productPage(node: ReactNode) {
  return (
    <Providers mode="product">
      <div className="standalone">{node}</div>
    </Providers>
  );
}

function Redirect({ to }: { to: string }) {
  const router = useRouter();
  useLayoutEffect(() => {
    router.replace(to);
  }, [router, to]);
  return null;
}

/**
 * Mirrors the routes of the PoDelu Next.js app:
 * `/`, `/customer`, `/customer/[step]`, `/contractor`, `/contractor/[step]`,
 * `/contractor/review`, `/contractor/curator`, `/concept`, `/ui-kit`,
 * `/viewer`, `/viewer/[screen]` and the legacy `/[screen]` redirects.
 */
function resolvePage(
  first: string | undefined,
  second: string | undefined,
  params: URLSearchParams,
): ResolvedPage {
  if (!first) {
    return { title: DEFAULT_TITLE, element: <Redirect to="/customer" /> };
  }

  if (first === 'customer' || first === 'concept') {
    if (first === 'customer' && second) {
      const id = `client-${second}`;
      if (!isScreenId(id)) return notFoundPage;
      return {
        title: DEFAULT_TITLE,
        element: productPage(
          <main className="product standalone">
            <CustomerFlow key={id} screen={id} />
          </main>,
        ),
      };
    }
    return {
      title: `ИТ-решения для бизнеса · ${DEFAULT_TITLE}`,
      element: productPage(<Concept />),
    };
  }

  if (first === 'contractor') {
    if (!second) {
      return {
        title: `Для исполнителей · ${DEFAULT_TITLE}`,
        element: productPage(
          <main className="product standalone">
            <ContractorFlow screen="home-provider" />
          </main>,
        ),
      };
    }
    const id = `provider-${second}`;
    if (!isScreenId(id)) return notFoundPage;
    return {
      title: DEFAULT_TITLE,
      element: productPage(
        <main className="product standalone">
          <ContractorFlow key={id} screen={id} />
        </main>,
      ),
    };
  }

  if (first === 'ui-kit') {
    return { title: `Дизайн-система · ${DEFAULT_TITLE}`, element: <UiKit /> };
  }

  if (first === 'viewer') {
    if (!second) {
      return {
        title: DEFAULT_TITLE,
        element: <Redirect to={viewerPath('home-client')} />,
      };
    }
    if (!isScreenId(second)) {
      return {
        title: `Экран не найден · ${DEFAULT_TITLE}`,
        element: <NotFound />,
      };
    }
    const screen = getScreen(second);
    if (!screen) {
      return {
        title: `Экран не найден · ${DEFAULT_TITLE}`,
        element: <NotFound />,
      };
    }
    const filterParam = params.get('filter');
    const filter =
      filterParam && ['client', 'provider', 'manager', 'curator'].includes(filterParam)
        ? filterParam
        : undefined;
    return {
      title: `${screen.name} · ${DEFAULT_TITLE}`,
      element: (
        <Providers mode="viewer">
          <ScreenMap active={second} filter={filter}>
            {second === 'home-client' ? (
              <Concept />
            ) : screen.role === 'client' ? (
              <CustomerFlow key={second} screen={second} />
            ) : (
              <ContractorFlow key={second} screen={second} />
            )}
          </ScreenMap>
        </Providers>
      ),
    };
  }

  // Preserve bookmarks from the original viewer: `/<screen>` opens `/viewer/<screen>`.
  if (!second && isScreenId(first)) {
    return {
      title: DEFAULT_TITLE,
      element: <Redirect to={viewerPath(first)} />,
    };
  }

  return notFoundPage;
}

function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

function AppRoutes() {
  const { pathname, search } = useLocation();
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const segments = normalized.split('/').filter(Boolean);
  const params = new URLSearchParams(search);
  const page = segments.length > 2 ? notFoundPage : resolvePage(segments[0], segments[1], params);
  useDocumentTitle(page.title);
  return page.element;
}

export function App() {
  return (
    <RouterProvider>
      <AppRoutes />
    </RouterProvider>
  );
}

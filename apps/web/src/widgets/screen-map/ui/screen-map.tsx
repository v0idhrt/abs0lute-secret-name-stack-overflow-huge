import { type ReactNode, useEffect, useState } from 'react';
import { productRoutes, type ScreenId, viewerPath } from '@/shared/routing/routes';
import { ArrowLeft, ArrowRight, ChevronDown } from '@/shared/ui/icons';
import { getScreen } from '../model/screens';
import { groups, screens } from '../model/seed';

// Map jumps open a prepared example. Links inside the product keep the current scenario.
function previewPath(id: ScreenId, role = 'all') {
  const demo = !['home-client', 'home-provider', 'client-login', 'provider-login'].includes(id);
  return (
    viewerPath(id) +
    (demo ? '?demo=1&preview=1' : '?demo=0') +
    (role === 'all' ? '' : '&filter=' + encodeURIComponent(role))
  );
}

const screenIds: ScreenId[] = groups.flatMap((group) => [...group.ids]);
export function ScreenMap({
  active,
  children,
  filter,
}: {
  active: ScreenId;
  children: ReactNode;
  filter?: string;
}) {
  const [role, setRole] = useState(filter || 'all');
  const [hotspots, setHotspots] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-centre the sidebar whenever the active screen changes
  useEffect(() => {
    const link = document.querySelector<HTMLElement>('.screen-link[aria-current="page"]');
    link?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const screen = getScreen(active);
  const visible = screenIds.filter(
    (id) => role === 'all' || screens[id].role === role || id === active,
  );
  const index = visible.findIndex((id) => id === active);
  const prev = visible[index - 1];
  const next = visible[index + 1];
  useEffect(() => {
    function navigate(event: KeyboardEvent) {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,select,[contenteditable],button,a,summary'))
      )
        return;
      const target =
        event.key === 'ArrowLeft' ? prev : event.key === 'ArrowRight' ? next : undefined;
      if (!target) return;
      event.preventDefault();
      window.location.assign(previewPath(target, role));
    }
    window.addEventListener('keydown', navigate);
    return () => window.removeEventListener('keydown', navigate);
  }, [prev, next, role]);
  return (
    <div className="viewer next-viewer">
      <aside className="sidebar">
        <header className="side-head">
          <a href={previewPath('home-client')} className="viewer-brand">
            <div>
              <strong className="map-logo">ПоДелу</strong>
              <small>КАРТА ЭКРАНОВ</small>
            </div>
          </a>
        </header>
        <nav className="side-body" aria-label="Экраны прототипа">
          {/* biome-ignore lint/a11y/useSemanticElements: the filter is a styled group of toggle buttons */}
          <div className="filters" role="group" aria-label="Фильтр экранов">
            {[
              ['all', 'Все'],
              ['client', 'Заказчик'],
              ['provider', 'Исполнитель'],
              ['manager', 'Менеджер'],
              ['curator', 'Куратор'],
            ].map(([value, label]) => (
              <button
                type="button"
                key={value}
                aria-pressed={role === value}
                onClick={() => setRole(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {groups
            .filter((group) => group.ids.some((id) => visible.includes(id)))
            .map((group) => (
              <section className="screen-group" key={group.title}>
                <h2 className="group-title">{group.title}</h2>
                {group.ids
                  .filter((id) => visible.includes(id))
                  .map((id) => (
                    <a
                      className="screen-link"
                      key={id}
                      href={previewPath(id, role)}
                      aria-current={id === active ? 'page' : undefined}
                    >
                      {getScreen(id)?.short}
                    </a>
                  ))}
              </section>
            ))}
        </nav>
      </aside>
      <main className="workspace">
        <header className="toolbar">
          <strong className="screen-title">{screen?.name}</strong>
          <nav className="transport" aria-label="Навигация по экранам">
            {prev && (
              <a
                className="tool-square"
                href={previewPath(prev, role)}
                aria-label="Предыдущий экран"
              >
                <ArrowLeft size={18} />
              </a>
            )}
            <span className="count">
              {index + 1} / {visible.length}
            </span>
            {next && (
              <a
                className="tool-square"
                href={previewPath(next, role)}
                aria-label="Следующий экран"
              >
                <ArrowRight size={18} />
              </a>
            )}
          </nav>
          <div className="view-options">
            <button
              type="button"
              className="hotspot-toggle"
              role="switch"
              aria-checked={hotspots}
              onClick={() => setHotspots((value) => !value)}
            >
              <span className="switch" /> Кликабельные зоны
            </button>
            <details className="next-inspector">
              <summary>
                <ChevronDown size={14} />
                Описание
              </summary>
              <div>
                <p>{screen?.description}</p>
                <ul>
                  {screen?.elements.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </details>
          </div>
        </header>
        <div className="stage">
          <div className="browser-frame">
            <div className="browser-bar" aria-hidden="true">
              <div className="window-dots">
                <b />
                <b />
                <b />
              </div>
              <div className="address">podelu{productRoutes[active]}</div>
            </div>
            <div className={'product' + (hotspots ? ' hotspots' : '')} id="product">
              {children}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

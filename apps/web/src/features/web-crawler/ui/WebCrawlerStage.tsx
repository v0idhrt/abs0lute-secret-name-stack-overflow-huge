import type {
  CrawlBrief,
  CrawlPreviewBlock,
  CrawlPreviewPage,
  CrawlStreamEvent,
} from '@app/shared';
import { CRAWL_FIELD_LABELS } from '@app/shared';
import {
  type CSSProperties,
  type Ref,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { FileText, LockKeyhole, Moon, Sun } from '@/shared/ui/icons';
import type { CameraMode } from '../model/camera-director';
import { tokenizeInlineText } from '../model/dom-scanner';
import { buildSiteDossier, type SiteDossierSnapshot } from '../model/site-dossier';
import { decodedPath, isSearchPreview } from '../model/site-route';
import { AGENT_IDS, AGENT_SKINS, roleOf } from '../model/squad';
import { formatTrailCrumb } from '../model/telemetry';
import { type CrawlPipeline, useCrawlerTour } from '../model/useCrawlerTour';
import styles from './WebCrawlerStage.module.css';

export interface WebCrawlerStageProps {
  events: readonly CrawlStreamEvent[];
  brief?: CrawlBrief;
  website?: string;
  pipeline?: CrawlPipeline;
  showcaseEndsAt?: number;
  keepPatrolling?: boolean;
  onSkip?: () => void;
  onInteract?: () => void;
  onDossierChange?: (snapshot: SiteDossierSnapshot) => void;
  onTraversalChange?: (complete: boolean) => void;
  onPhaseChange?: (phase: ReturnType<typeof useCrawlerTour>['phase']) => void;
  onPinRead?: (text: string) => void;
  ref?: Ref<WebCrawlerStageHandle>;
  className?: string;
}

export interface WebCrawlerStageHandle {
  unpin: (index: number) => void;
}

const statusLabels = {
  connecting: 'Подключаюсь',
  scanning: 'Читаю сайт',
  extracting: 'Сверяю факты',
  done: 'Готово',
  closed: 'Сайт закрыт',
  brief: 'Читаю заявку',
  error: 'Прервано',
};

function sourceDisplay(page: CrawlPreviewPage, website?: string) {
  if (isSearchPreview(page)) return { host: 'Открытые источники', path: '', protocol: 'search' };
  if (page.protocol !== 'brief') {
    return { host: page.host, path: decodedPath(page.path), protocol: page.protocol };
  }
  if (website?.trim()) {
    try {
      const value = website.trim();
      const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        return {
          host: url.host,
          path: url.pathname,
          protocol: url.protocol === 'https:' ? 'https' : 'http',
        };
      }
    } catch {
      // Use the brief title until the server supplies the validated website.
    }
  }
  return { host: page.title, path: '', protocol: 'brief' };
}

function SourceIcon({ protocol }: { protocol: string }) {
  if (protocol === 'brief') return <FileText size={14} />;
  if (protocol === 'https') return <LockKeyhole size={14} />;
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
    >
      <circle cx="8" cy="8" r="6" />
      <ellipse cx="8" cy="8" rx="2.7" ry="6" />
      <path d="M2 8h12" />
    </svg>
  );
}

function TokenizedText({ text }: { text: string }) {
  const segments = tokenizeInlineText(text);
  return (
    <>
      {segments.map((seg) =>
        seg.kind === 'text' ? (
          seg.text
        ) : (
          <span
            key={`${seg.kind}-${seg.offset}`}
            data-token=""
            data-token-kind={seg.kind}
            className={styles.inlineToken}
          >
            {seg.text}
          </span>
        ),
      )}
    </>
  );
}

function EncyclopedicBlock({
  block,
  active,
  verified,
}: {
  block: CrawlPreviewBlock;
  active: boolean;
  verified: boolean;
}) {
  const field = block.fieldKey && CRAWL_FIELD_LABELS[block.fieldKey];
  const label = block.label ?? field;

  if (block.kind === 'hero') {
    return (
      <h1
        data-crawl-id={block.id}
        data-kind={block.kind}
        data-active={active || undefined}
        data-verified={verified || undefined}
        className={styles.docTitle}
      >
        {block.text}
      </h1>
    );
  }

  if (block.kind === 'heading') {
    return (
      <h2
        data-crawl-id={block.id}
        data-kind={block.kind}
        data-active={active || undefined}
        data-verified={verified || undefined}
        className={styles.docHeading}
      >
        {block.text}
      </h2>
    );
  }

  if (block.kind === 'service') {
    return (
      <div
        data-crawl-id={block.id}
        data-kind={block.kind}
        data-active={active || undefined}
        data-verified={verified || undefined}
        className={styles.docEntry}
      >
        <span className={styles.bullet} aria-hidden="true">
          •
        </span>
        <h3 className={styles.docSubheading}>
          <TokenizedText text={block.text} />
        </h3>
      </div>
    );
  }

  if (block.kind === 'nav' || block.kind === 'link') {
    return (
      <span
        data-crawl-id={block.id}
        data-kind={block.kind}
        data-crawl-href={block.href}
        tabIndex={block.href ? 0 : undefined}
        role={block.href ? 'link' : undefined}
        data-active={active || undefined}
        data-verified={verified || undefined}
        title={block.href}
        className={styles.docLink}
      >
        <span data-token="" data-token-kind="url">
          {block.text}
        </span>
        <span className={styles.linkArrow} aria-hidden="true">
          ↗
        </span>
      </span>
    );
  }

  return (
    <p
      data-crawl-id={block.id}
      data-kind={block.kind}
      data-active={active || undefined}
      data-verified={verified || undefined}
      className={styles.docParagraph}
    >
      {label && <span className={styles.inlineMeta}>{label}: </span>}
      <TokenizedText text={block.text} />
    </p>
  );
}

function EncyclopedicContent({
  page,
  activeBlockId,
  verified,
}: {
  page: CrawlPreviewPage;
  activeBlockId?: string;
  verified?: boolean;
}) {
  const nav = page.blocks.filter(({ kind }) => kind === 'nav');
  const hero = page.blocks.find(({ kind }) => kind === 'hero');
  const infoBlocks = page.blocks.filter(
    ({ kind }) => kind === 'jsonld' || kind === 'stack' || kind === 'contact',
  );
  const bodyBlocks = page.blocks.filter(
    ({ kind, label }) =>
      kind !== 'nav' &&
      kind !== 'hero' &&
      kind !== 'jsonld' &&
      kind !== 'stack' &&
      kind !== 'contact' &&
      label !== 'Подвал',
  );
  const footerBlocks = page.blocks.filter(({ label }) => label === 'Подвал');

  const renderBlock = (block: CrawlPreviewBlock) => (
    <EncyclopedicBlock
      key={block.id}
      block={block}
      active={activeBlockId === block.id}
      verified={verified === true && activeBlockId === block.id}
    />
  );

  return (
    <>
      {hero ? renderBlock(hero) : <h1 className={styles.docTitle}>{page.title}</h1>}
      <p className={styles.docFrom}>
        {page.protocol === 'brief' ? 'Из заявки заказчика' : page.host}
      </p>

      {nav.length > 0 && (
        <nav className={styles.docNav} aria-label="Разделы сайта">
          {nav.map(renderBlock)}
        </nav>
      )}

      {infoBlocks.length > 0 && (
        <aside className={styles.docInfobox} aria-label="Сводка метаданных">
          <div className={styles.infoboxTitle}>О компании</div>
          {infoBlocks.map(renderBlock)}
        </aside>
      )}

      <div className={styles.docBody}>{bodyBlocks.map(renderBlock)}</div>

      {footerBlocks.length > 0 && (
        <footer className={styles.docFooter}>{footerBlocks.map(renderBlock)}</footer>
      )}
    </>
  );
}

function CameraBar({ tour }: { tour: ReturnType<typeof useCrawlerTour> }) {
  const { size, mode, focus, dark, pulse } = tour.camera;
  const modes: CameraMode[] = ['auto', ...AGENT_IDS.slice(0, size)];
  const [announcement, announce] = useState('');
  const choose = (next: CameraMode) => {
    tour.setCamera(next);
    announce(
      next === 'auto'
        ? 'Включена автокамера'
        : `Камера следит за пауком ${next}, ${roleOf(next, size)}`,
    );
  };
  return (
    <>
      <div
        role="radiogroup"
        aria-label="Камера"
        className={styles.cameraBar}
        data-dark={dark || undefined}
        data-cut={pulse ? 'pulse' : undefined}
      >
        {modes.map((id, index) => (
          // biome-ignore lint/a11y/useSemanticElements: Camera controls use roving focus and arrow keys as a single radio group.
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={mode === id}
            tabIndex={mode === id ? 0 : -1}
            aria-label={
              id === 'auto' ? 'Автокамера' : `Следить за пауком ${id}, ${roleOf(id, size)}`
            }
            data-live={id === focus || undefined}
            data-kind={id}
            title={id === 'auto' ? 'Автокамера' : `${id} · ${roleOf(id, size)}`}
            style={
              id === 'auto'
                ? undefined
                : ({ '--agent': AGENT_SKINS[id][dark ? 'dark' : 'light'].ring } as CSSProperties)
            }
            onClick={() => choose(id)}
            onKeyDown={(event) => {
              const offset =
                event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                  ? -1
                  : event.key === 'ArrowRight' || event.key === 'ArrowDown'
                    ? 1
                    : 0;
              if (!offset) return;
              event.preventDefault();
              const next = (index + offset + modes.length) % modes.length;
              event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
              choose(modes[next] ?? 'auto');
            }}
          >
            {id === 'auto' ? (
              <>
                <i className={styles.autoDot} aria-hidden="true" />
                <span>
                  Авто<span className={styles.cameraSuffix}>камера</span>
                </span>
              </>
            ) : (
              id
            )}
          </button>
        ))}
      </div>
      {/* No caption under the bar: the active radio already names the spider in frame. */}
      <span className={styles.srOnly} aria-live="polite">
        {announcement}
      </span>
    </>
  );
}

export function WebCrawlerStage({
  events,
  brief,
  website,
  keepPatrolling,
  pipeline,
  showcaseEndsAt,
  onSkip,
  onInteract,
  onDossierChange,
  onTraversalChange,
  onPhaseChange,
  onPinRead,
  ref,
  className,
}: WebCrawlerStageProps) {
  const tour = useCrawlerTour({
    events,
    brief,
    website,
    pipeline,
    showcaseEndsAt,
    keepPatrolling,
    onInteract,
    onPinRead,
  });
  const viewportId = useId();
  const { page, skipped, reducedMotion, mobileCollapsed } = tour;
  const [outgoing, setOutgoing] = useState<{ page: CrawlPreviewPage; scroll: number }>();
  const previous = useRef(page);
  const lastScroll = useRef(0);

  const status =
    tour.phase === 'error' || tour.phase === 'done'
      ? tour.phase
      : tour.fallback === 'blocked'
        ? 'closed'
        : tour.fallback
          ? 'brief'
          : tour.phase;

  const { route, unpin, facts, pins, readingField, streamPhase, fallback } = tour;
  const source =
    (fallback || !website) && route.page.protocol === 'brief'
      ? {
          host: brief?.document?.filename
            ? `Ваш запрос · ${brief.document.filename}`
            : route.page.title,
          path: '',
          protocol: 'brief',
        }
      : sourceDisplay(route.page, website);
  const dossierHost = page.protocol === 'brief' || isSearchPreview(page) ? '' : page.host;
  const dossierState =
    streamPhase === 'error'
      ? 'error'
      : fallback === 'blocked'
        ? 'blocked'
        : fallback
          ? 'fallback'
          : tour.phase === 'done'
            ? 'done'
            : 'collecting';
  const snapshot = useMemo(
    () =>
      buildSiteDossier(facts, pins, {
        host: dossierHost,
        sections: route.trail,
        state: dossierState,
        readingField,
      }),
    [dossierHost, dossierState, facts, pins, readingField, route.trail],
  );

  useImperativeHandle(ref, () => ({ unpin }), [unpin]);
  useLayoutEffect(() => {
    onDossierChange?.(snapshot);
  }, [onDossierChange, snapshot]);
  useLayoutEffect(() => {
    onPhaseChange?.(tour.phase);
  }, [onPhaseChange, tour.phase]);
  const traversalDone = tour.phase === 'done' || tour.phase === 'error';
  useLayoutEffect(() => {
    onTraversalChange?.(traversalDone);
  }, [onTraversalChange, traversalDone]);

  useLayoutEffect(() => {
    if (previous.current !== page) {
      if (
        !reducedMotion &&
        !skipped &&
        !tour.hop &&
        !(website && previous.current.protocol === 'brief') &&
        !previous.current.sanitizedHtml &&
        !page.sanitizedHtml &&
        (previous.current.url !== page.url || page.host !== previous.current.host)
      ) {
        setOutgoing({ page: previous.current, scroll: lastScroll.current });
      }
      previous.current = page;
    }
  }, [page, reducedMotion, skipped, tour.hop, website]);

  // Keep the outgoing document mounted (including its exact scroll offset)
  // until the incoming mirror passes its content check or falls back to text.
  const [displayed, setDisplayed] = useState<{
    page: CrawlPreviewPage;
    mirror: typeof tour.mirror;
  }>();
  useLayoutEffect(() => {
    if (tour.waitingForSite) setDisplayed(undefined);
    else if (tour.pageReady) setDisplayed({ page, mirror: tour.mirror });
  }, [page, tour.mirror, tour.pageReady, tour.waitingForSite]);
  const held =
    !tour.pageReady &&
    !tour.waitingForSite &&
    displayed?.page !== page &&
    displayed?.page.protocol !== 'brief'
      ? displayed
      : undefined;
  const article =
    held && !held.mirror ? held.page : !tour.useIframe && !tour.waitingForSite ? page : undefined;
  const frames = [held?.mirror, tour.mirror, tour.nextMirror];
  const opening = !tour.pageReady && tour.phase === 'connecting';
  const note =
    fallback === 'blocked'
      ? page.protocol === 'brief'
        ? 'Сайт закрыт. Читаю вашу заявку.'
        : 'Сайт недоступен. Показываю открытые сведения.'
      : streamPhase === 'error'
        ? 'Автосбор данных прервался.'
        : fallback
          ? 'Читаю данные из заявки.'
          : undefined;

  return (
    <section
      aria-label="Веб-краулер"
      className={[styles.stage, className].filter(Boolean).join(' ')}
      data-reduced-motion={reducedMotion || skipped}
      data-collapsed={mobileCollapsed || undefined}
      data-render-mode={tour.useIframe ? (page.renderMode ?? 'live_dom') : 'encyclopedic'}
      onFocus={onInteract}
    >
      <div className={styles.toolbar}>
        <div className={styles.dots} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className={styles.routeLine}>
          {/* biome-ignore lint/a11y/useSemanticElements: This group displays a route and has no form controls. */}
          <div
            className={styles.route}
            role="group"
            aria-label="Маршрут паука по сайту"
            title={formatTrailCrumb(route.trail) || source.host}
            data-protocol={source.protocol}
            data-state={route.loading ? 'loading' : 'idle'}
          >
            <SourceIcon protocol={source.protocol} />
            <span className={styles.routeHost}>{source.host}</span>
            <span
              key={source.path}
              className={styles.routePath}
              data-hopping={route.freshPath || undefined}
            >
              {source.path === '/' ? '' : source.path}
            </span>
            {source.protocol !== 'search' && <span className={styles.routeCaption}>из заявки</span>}
          </div>
          {route.total > 1 && (
            <span className={styles.routeStep} data-complete={route.complete || undefined}>
              <span className={styles.routeBars} aria-hidden="true">
                {Array.from({ length: route.total }, (_, i) => i + 1).map((i) => (
                  <i
                    key={i}
                    data-segment={
                      i === route.index
                        ? 'current'
                        : i === route.nextIndex
                          ? 'next'
                          : i < route.index
                            ? 'done'
                            : 'todo'
                    }
                  />
                ))}
              </span>
              <span className={styles.routeStepLong}>
                Раздел {route.index} из {route.total}
              </span>
              <span className={styles.routeStepShort} aria-hidden="true">
                {route.index}/{route.total}
              </span>
            </span>
          )}
          <span className={styles.srOnly} aria-live="polite">
            {route.announcement}
          </span>
          {tour.useIframe && page.renderMode === 'live_dom' && (
            <button
              type="button"
              className={styles.habitatToggle}
              aria-pressed={tour.darkHabitat}
              aria-label={tour.darkHabitat ? 'Оригинал' : 'Тёмный'}
              onClick={() => {
                onInteract?.();
                tour.toggleDarkHabitat();
              }}
              title="Переключить контрастную тёмную подложку для белого сайта"
            >
              <span className={styles.habitatLabel}>
                {tour.darkHabitat ? 'Оригинал' : 'Тёмный'}
              </span>
              <span className={styles.habitatIcon} aria-hidden="true">
                {tour.darkHabitat ? <Sun size={16} /> : <Moon size={16} />}
              </span>
            </button>
          )}
        </div>
        <div className={styles.status} role="status" data-phase={status}>
          {statusLabels[status]}
        </div>
        <button
          type="button"
          className={styles.collapse}
          aria-expanded={!mobileCollapsed}
          aria-controls={viewportId}
          onClick={() => {
            onInteract?.();
            tour.toggleMobile();
          }}
        >
          {mobileCollapsed ? 'Показать обход' : 'Свернуть'}
        </button>
        {!skipped && (
          <button
            type="button"
            className={styles.skip}
            onClick={() => {
              tour.skip();
              onSkip?.();
            }}
          >
            Пропустить
          </button>
        )}
      </div>

      <div
        id={viewportId}
        hidden={mobileCollapsed}
        ref={tour.stageRef}
        className={styles.viewport}
        data-hop-phase={tour.hop?.phase}
        onPointerDown={onInteract}
      >
        <div ref={tour.rigRef} className={styles.cameraRig} data-squad-size={tour.camera.size}>
          {frames.map((frame) => {
            if (!frame) return null;
            const active = frame === tour.mirror;
            const visible = frame === held?.mirror || (active && tour.pageReady);
            return (
              <iframe
                key={frame.key}
                ref={active ? tour.iframeRef : undefined}
                sandbox="allow-same-origin"
                srcDoc={frame.html}
                title={active ? 'Снимок сайта' : 'Страница раздела'}
                inert={!active || !visible}
                aria-hidden={!active || !visible}
                data-pending={!visible || undefined}
                className={styles.mirrorFrame}
                onLoad={active ? tour.onIframeLoad : undefined}
              />
            );
          })}
          {article && (
            <section
              ref={held ? undefined : tour.scrollerRef}
              inert={!!held}
              className={styles.scroller}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need access to the scrollable preview.
              tabIndex={0}
              aria-label={article.protocol === 'brief' ? 'Обзор заявки' : 'Фрагмент сайта'}
              onScroll={(event) => {
                lastScroll.current = event.currentTarget.scrollTop;
              }}
            >
              <article
                ref={held ? undefined : tour.contentRef}
                className={styles.doc}
                data-brief={article.protocol === 'brief'}
              >
                <EncyclopedicContent
                  page={article}
                  activeBlockId={tour.activeBlockId}
                  verified={tour.verified}
                />
              </article>
            </section>
          )}

          {outgoing && tour.pageReady && !reducedMotion && !skipped && !tour.useIframe && (
            <div
              className={styles.outgoing}
              aria-hidden="true"
              onAnimationEnd={() => setOutgoing(undefined)}
            >
              <article
                className={styles.doc}
                data-brief={outgoing.page.protocol === 'brief'}
                style={{ marginTop: -outgoing.scroll }}
              >
                <EncyclopedicContent page={outgoing.page} />
              </article>
            </div>
          )}

          <canvas
            hidden={!tour.pageReady && !held}
            ref={tour.canvasRef}
            className={styles.canvas}
            aria-hidden="true"
            tabIndex={-1}
          />
        </div>
        <div
          className={styles.hopVeil}
          data-state={held ? 'switching' : opening ? 'in' : undefined}
          aria-hidden="true"
        >
          {(tour.hop?.caption || (opening && !held)) && (
            <span className={styles.veilCaption}>{tour.hop?.caption ?? tour.hudText}</span>
          )}
        </div>

        <div
          ref={tour.loupeRef}
          className={styles.loupe}
          data-visible={Boolean(tour.loupe)}
          data-hop={Boolean(tour.hop)}
          aria-hidden="true"
        >
          <div className={styles.lensClip}>
            <div ref={tour.lensMoveRef} className={styles.lensMove}>
              <div className={styles.lens}>
                {tour.loupe && (
                  <>
                    <span className={styles.loupeContext}>{tour.loupe.beforeText}</span>
                    <mark
                      className={styles.loupeToken}
                      data-link={tour.loupe.kind === 'link' || undefined}
                    >
                      {tour.loupe.text}
                      {tour.loupe.kind === 'link' && <span className={styles.loupeArrow}> ↗</span>}
                    </mark>
                    <span className={styles.loupeContext}>{tour.loupe.afterText}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div ref={tour.loupeProgressRef} className={styles.loupeProgress} />
          <span ref={tour.loupeMetaRef} className={styles.loupeMeta}>
            <span />
            <span className={styles.pct} />
          </span>
        </div>

        <canvas
          hidden={!tour.pageReady}
          ref={tour.overlayRef}
          className={styles.overlay}
          aria-hidden="true"
          tabIndex={-1}
        />
        {tour.pageReady && !reducedMotion && !skipped && <CameraBar tour={tour} />}
        <div
          className={styles.hud}
          hidden={opening}
          data-tone={tour.hudTone}
          role={tour.hudTone === 'warn' ? 'status' : undefined}
        >
          {!opening && tour.hudText}
        </div>
        {note && <span className={styles.note}>{note}</span>}
      </div>
    </section>
  );
}

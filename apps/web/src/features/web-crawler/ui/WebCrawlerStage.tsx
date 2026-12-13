import type {
  CrawlBrief,
  CrawlPreviewBlock,
  CrawlPreviewPage,
  CrawlStreamEvent,
} from '@app/shared';
import { CRAWL_FIELD_LABELS } from '@app/shared';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { useCrawlerTour } from '../model/useCrawlerTour';
import styles from './WebCrawlerStage.module.css';

export interface WebCrawlerStageProps {
  events: readonly CrawlStreamEvent[];
  brief?: CrawlBrief;
  website?: string;
  onSkip?: () => void;
  className?: string;
}

const statusLabels = {
  connecting: 'Подключаюсь',
  scanning: 'Сканирую',
  extracting: 'Извлекаю',
  done: 'Готово',
  closed: 'Сайт закрыт',
  brief: 'Читаю ваш запрос',
  error: 'Анализ прерван',
};

function sourceDisplay(page: CrawlPreviewPage, website?: string) {
  if (page.protocol !== 'brief')
    return { host: page.host, path: page.path, protocol: page.protocol };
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
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {protocol === 'brief' ? (
        <path d="M4 2h5l3 3v9H4zM9 2v3h3M6 8h4m-4 3h4" />
      ) : (
        <path
          d={
            protocol === 'https'
              ? 'M5 7V5a3 3 0 0 1 6 0v2M3.5 7h9v7h-9zM8 10v1'
              : 'M5 7V5a3 3 0 0 1 5.7-1.3M3.5 7h9v7h-9zM8 10v1'
          }
        />
      )}
    </svg>
  );
}

function BlockContent({ block, href }: { block: CrawlPreviewBlock; href?: string }) {
  if (block.kind === 'hero') return <h3>{block.text}</h3>;
  if (block.kind === 'heading' || block.kind === 'service') return <h4>{block.text}</h4>;
  if (block.kind === 'nav' || block.kind === 'link') {
    return (
      <span title={href}>
        {block.text}
        <span className={styles.linkArrow} aria-hidden="true">
          ↗
        </span>
      </span>
    );
  }
  return <p>{block.text}</p>;
}

function PreviewBlock({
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
  const focusLabel = field && label && !label.includes(field) ? `${label} · ${field}` : label;
  return (
    <div
      data-crawl-id={block.id}
      data-kind={block.kind}
      data-active={active || undefined}
      data-verified={verified || undefined}
      className={styles.block}
    >
      <div className={styles.blockInner}>
        {label && block.kind !== 'hero' && block.kind !== 'nav' && block.kind !== 'link' && (
          <span className={styles.blockLabel}>{label}</span>
        )}
        <BlockContent block={block} href={block.href} />
        {active && (focusLabel || block.kind === 'link') && (
          <span className={styles.focusBadge} aria-hidden="true">
            {focusLabel || 'Ссылка'}
          </span>
        )}
      </div>
    </div>
  );
}

function PreviewContent({
  page,
  activeBlockId,
  verified,
}: {
  page: CrawlPreviewPage;
  activeBlockId?: string;
  verified?: boolean;
}) {
  const nav = page.blocks.filter(({ kind }) => kind === 'nav');
  const render = (block: CrawlPreviewBlock) => (
    <PreviewBlock
      key={block.id}
      block={block}
      active={activeBlockId === block.id}
      verified={verified === true && activeBlockId === block.id}
    />
  );
  return (
    <>
      <header className={styles.pageHeader}>
        {page.protocol === 'brief' ? 'Редакционный обзор' : `Фрагмент сайта · ${page.title}`}
      </header>
      {nav.length > 0 && (
        <nav className={styles.nav} aria-label="Разделы сайта">
          {nav.map(render)}
        </nav>
      )}
      <div className={styles.pageBody}>
        {page.blocks.filter(({ kind, label }) => kind !== 'nav' && label !== 'Подвал').map(render)}
      </div>
      {page.blocks.some(({ label }) => label === 'Подвал') && (
        <footer className={styles.pageFooter}>
          {page.blocks.filter(({ label }) => label === 'Подвал').map(render)}
        </footer>
      )}
    </>
  );
}

export function WebCrawlerStage({
  events,
  brief,
  website,
  onSkip,
  className,
}: WebCrawlerStageProps) {
  const tour = useCrawlerTour(events, brief);
  const { page, skipped, reducedMotion } = tour;
  const [outgoing, setOutgoing] = useState<{ page: CrawlPreviewPage; scroll: number }>();
  const previous = useRef(page);
  const lastScroll = useRef(0);

  useLayoutEffect(() => {
    if (previous.current !== page) {
      if (
        !reducedMotion &&
        !skipped &&
        (previous.current.url !== page.url || page.host !== previous.current.host)
      ) {
        setOutgoing({ page: previous.current, scroll: lastScroll.current });
      }
      previous.current = page;
    }
  }, [page, reducedMotion, skipped]);

  const status =
    tour.phase === 'error' || tour.phase === 'done'
      ? tour.phase
      : tour.fallback === 'blocked'
        ? 'closed'
        : tour.fallback
          ? 'brief'
          : tour.phase;
  const showWebsite = page.protocol !== 'brief' || !tour.fallback;
  const source = showWebsite
    ? sourceDisplay(page, website)
    : {
        host:
          brief?.document?.filename ??
          page.blocks.find(({ label }) => label === 'Техническое задание')?.text ??
          page.title,
        path: '',
        protocol: 'brief',
      };
  const facts = [...new Map(tour.facts.map((fact) => [fact.fieldKey, fact])).values()];
  const renderNote = (): ReactNode => {
    if (tour.fallback === 'blocked') return 'Сайт недоступен. Изучаем данные из вашей заявки.';
    if (tour.fallback === 'network_disabled') return 'Изучаем данные из вашей заявки.';
    if (tour.phase === 'error') return 'Автосбор данных прервался.';
    if (tour.phase === 'done' && !facts.length && !tour.fallback)
      return 'На сайте пока не найдено подтверждающих сведений.';
    return null;
  };
  const note = renderNote();

  return (
    <section
      data-pd-theme="dark"
      aria-label="Веб-краулер"
      className={[styles.stage, className].filter(Boolean).join(' ')}
      data-reduced-motion={reducedMotion || skipped}
    >
      <div className={styles.toolbar}>
        <div className={styles.dots} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div
          className={styles.address}
          data-protocol={source.protocol}
          title={source.host + source.path}
        >
          <SourceIcon protocol={source.protocol} />
          <span className={styles.location}>
            {source.host}
            <span>{source.path}</span>
          </span>
        </div>
        <div className={styles.status} role="status" data-phase={status}>
          {statusLabels[status]}
        </div>
        {onSkip && !skipped && (
          <button
            type="button"
            className={styles.skip}
            onClick={() => {
              tour.skip();
              onSkip();
            }}
          >
            Пропустить
          </button>
        )}
      </div>

      <div ref={tour.stageRef} className={styles.viewport}>
        <section
          ref={tour.scrollerRef}
          className={styles.scroller}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need access to the scrollable preview.
          tabIndex={0}
          aria-label={page.protocol === 'brief' ? 'Обзор заявки' : 'Фрагмент сайта'}
          onScroll={(event) => {
            lastScroll.current = event.currentTarget.scrollTop;
          }}
        >
          <article
            ref={tour.contentRef}
            className={styles.page}
            data-pd-theme={page.themeHint ?? 'light'}
            data-brief={page.protocol === 'brief'}
          >
            <PreviewContent
              page={page}
              activeBlockId={tour.activeBlockId}
              verified={tour.verified}
            />
          </article>
        </section>
        {outgoing && !reducedMotion && !skipped && (
          <div
            className={styles.outgoing}
            aria-hidden="true"
            onAnimationEnd={() => setOutgoing(undefined)}
          >
            <article
              className={styles.page}
              data-pd-theme={outgoing.page.themeHint ?? 'light'}
              data-brief={outgoing.page.protocol === 'brief'}
              style={{ marginTop: -outgoing.scroll }}
            >
              <PreviewContent page={outgoing.page} />
            </article>
          </div>
        )}
        <div className={styles.spotlight} aria-hidden="true" />
        <canvas ref={tour.canvasRef} className={styles.canvas} aria-hidden="true" tabIndex={-1} />
      </div>
      <div className={styles.facts} aria-live="polite">
        {facts.map((fact) => (
          <div key={fact.fieldKey} className={styles.fact} title={fact.value}>
            <span aria-hidden="true">✓</span>
            <strong>{fact.label}</strong>
            <span className={styles.factValue}>{fact.value}</span>
          </div>
        ))}
        {note && <span className={styles.note}>{note}</span>}
      </div>
    </section>
  );
}

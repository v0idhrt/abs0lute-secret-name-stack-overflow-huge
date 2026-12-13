import type {
  CrawlBrief,
  CrawlMirrorResponse,
  CrawlPreviewBlock,
  CrawlPreviewPage,
  CrawlStreamEvent,
} from '@app/shared';
import { CRAWL_FIELD_LABELS } from '@app/shared';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { tokenizeInlineText } from '../model/dom-scanner';
import { useCrawlerTour } from '../model/useCrawlerTour';
import styles from './WebCrawlerStage.module.css';

export interface WebCrawlerStageProps {
  events: readonly CrawlStreamEvent[];
  brief?: CrawlBrief;
  website?: string;
  keepPatrolling?: boolean;
  onSkip?: () => void;
  onInteract?: () => void;
  onRequestUrl?: (url: string) => Promise<CrawlMirrorResponse | undefined> | undefined;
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
  if (page.protocol !== 'brief') {
    return { host: page.host, path: page.path, protocol: page.protocol };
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
            data-tag-label={seg.tagLabel}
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
        data-active={active || undefined}
        data-verified={verified || undefined}
        title={block.href}
        className={styles.docLink}
      >
        <span data-token="" data-token-kind="url" data-tag-label="LINK">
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
        {page.protocol === 'brief'
          ? 'Источник: заявка заказчика · PoDelu Crawler'
          : `From ${page.host || page.title}, crawled by PoDelu`}
      </p>

      {nav.length > 0 && (
        <nav className={styles.docNav} aria-label="Разделы сайта">
          {nav.map(renderBlock)}
        </nav>
      )}

      {infoBlocks.length > 0 && (
        <aside className={styles.docInfobox} aria-label="Сводка метаданных">
          <div className={styles.infoboxTitle}>Сводка · DOM</div>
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

export function WebCrawlerStage({
  events,
  brief,
  website,
  keepPatrolling,
  onSkip,
  onInteract,
  onRequestUrl,
  className,
}: WebCrawlerStageProps) {
  const tour = useCrawlerTour({ events, brief, keepPatrolling, onRequestUrl });
  const { page, skipped, reducedMotion } = tour;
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

  const formattedAddress =
    source.protocol === 'brief' ? source.host : `${source.host}${source.path}`;
  const [addressValue, setAddressValue] = useState(formattedAddress);
  const [isEditingAddress, setIsEditingAddress] = useState(false);

  useEffect(() => {
    if (!isEditingAddress) {
      setAddressValue(formattedAddress);
    }
  }, [formattedAddress, isEditingAddress]);

  useLayoutEffect(() => {
    if (previous.current !== page) {
      if (
        !reducedMotion &&
        !skipped &&
        !previous.current.sanitizedHtml &&
        !page.sanitizedHtml &&
        (previous.current.url !== page.url || page.host !== previous.current.host)
      ) {
        setOutgoing({ page: previous.current, scroll: lastScroll.current });
      }
      previous.current = page;
    }
  }, [page, reducedMotion, skipped]);

  const facts = [...new Map(tour.facts.map((fact) => [fact.fieldKey, fact])).values()];
  const renderNote = (): ReactNode => {
    if (tour.mirrorError) return tour.mirrorError;
    if (tour.fallback === 'blocked') return 'Сайт недоступен. Изучаем данные из вашей заявки.';
    if (tour.fallback === 'network_disabled') return 'Изучаем данные из вашей заявки.';
    if (tour.phase === 'error') return 'Автосбор данных прервался.';
    if (tour.phase === 'done' && !facts.length && !tour.fallback) {
      return 'На сайте пока не найдено подтверждающих сведений.';
    }
    return null;
  };
  const note = renderNote();

  return (
    <section
      aria-label="Веб-краулер"
      className={[styles.stage, className].filter(Boolean).join(' ')}
      data-reduced-motion={reducedMotion || skipped}
      data-render-mode={tour.useIframe ? (page.renderMode ?? 'live_dom') : 'encyclopedic'}
    >
      <div className={styles.toolbar}>
        <div className={styles.dots} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <form
          className={styles.address}
          data-protocol={source.protocol}
          onSubmit={(event) => {
            event.preventDefault();
            setIsEditingAddress(false);
            onInteract?.();
            void tour.navigateToUrl(addressValue);
          }}
        >
          <SourceIcon protocol={source.protocol} />
          <input
            type="text"
            aria-label="Адрес сайта"
            className={styles.addressInput}
            value={addressValue}
            placeholder="Введите сайт, например habr.com"
            spellCheck={false}
            autoComplete="off"
            onFocus={() => {
              setIsEditingAddress(true);
              onInteract?.();
            }}
            onBlur={() => setIsEditingAddress(false)}
            onChange={(event) => setAddressValue(event.target.value)}
          />
          <button
            type="submit"
            className={styles.addressGo}
            aria-label="Перейти на сайт"
            title="Загрузить реальный сайт для краулера"
            disabled={tour.mirrorLoading}
          >
            ↵
          </button>
        </form>
        {tour.useIframe && page.renderMode === 'live_dom' && (
          <button
            type="button"
            className={styles.habitatToggle}
            aria-pressed={tour.darkHabitat}
            onClick={tour.toggleDarkHabitat}
            title="Переключить контрастную тёмную подложку для белого сайта"
          >
            {tour.darkHabitat ? 'Оригинал' : 'Тёмный'}
          </button>
        )}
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

      <div ref={tour.stageRef} className={styles.viewport} onPointerDown={() => onInteract?.()}>
        {tour.useIframe ? (
          <iframe
            ref={tour.iframeRef}
            sandbox="allow-same-origin"
            srcDoc={tour.preparedSrcDoc}
            title="Снимок сайта"
            className={styles.mirrorFrame}
            onLoad={tour.onIframeLoad}
          />
        ) : (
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
              className={styles.doc}
              data-brief={page.protocol === 'brief'}
            >
              <EncyclopedicContent
                page={page}
                activeBlockId={tour.activeBlockId}
                verified={tour.verified}
              />
            </article>
          </section>
        )}

        {outgoing && !reducedMotion && !skipped && !tour.useIframe && (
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

        <div
          ref={tour.loupeRef}
          className={styles.loupe}
          data-visible={Boolean(tour.loupe?.visible)}
          aria-hidden="true"
        >
          <div ref={tour.lensMoveRef} className={styles.lensMove}>
            <div className={styles.lens}>
              {tour.loupe && (
                <>
                  <span className={styles.loupeContext}>{tour.loupe.beforeText}</span>
                  <mark className={styles.loupeToken} data-link={tour.loupe.isLink || undefined}>
                    {tour.loupe.tokenText}
                    {tour.loupe.isLink && <span className={styles.loupeArrow}> ↗</span>}
                  </mark>
                  <span className={styles.loupeContext}>{tour.loupe.afterText}</span>
                </>
              )}
            </div>
          </div>
          <div className={styles.loupeCursor} />
          <div ref={tour.loupeProgressRef} className={styles.loupeProgress} />
          <span ref={tour.loupeMetaRef} className={styles.loupeMeta}>
            ×2.3
          </span>
        </div>

        <canvas ref={tour.canvasRef} className={styles.canvas} aria-hidden="true" tabIndex={-1} />
        <div ref={tour.hudRef} className={styles.hud} aria-hidden="true">
          PoDelu · Готово
        </div>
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

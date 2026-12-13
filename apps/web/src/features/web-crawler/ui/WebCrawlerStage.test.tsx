import type { CrawlPreviewPage, CrawlStreamEvent } from '@app/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareMirrorSrcDoc, readClickedFragment, scanIframeDocument } from '../model/dom-scanner';
import type { SiteDossierSnapshot } from '../model/site-dossier';
import { SiteDossier } from './SiteDossier';
import { WebCrawlerStage, type WebCrawlerStageHandle } from './WebCrawlerStage';

const page: CrawlPreviewPage = {
  url: 'https://sever.example/services',
  path: '/services',
  title: 'Север',
  protocol: 'https',
  host: 'sever.example',
  status: 'ok',
  blocks: [
    { id: 'nav', kind: 'nav', text: 'О компании', href: 'https://sever.example/about' },
    { id: 'hero', kind: 'hero', text: 'Логистический центр', label: 'H1' },
    { id: 'service', kind: 'service', text: 'Ответственное хранение', fieldKey: 'services' },
    {
      id: 'meta',
      kind: 'paragraph',
      text: 'ИНН 7810449201 · 1С:ERP · 1200 заявок',
    },
    { id: 'plain', kind: 'paragraph', text: '<img src=x onerror=alert(1)>' },
  ],
};

const liveMirrorPage: CrawlPreviewPage = {
  url: 'https://habr.example/ru/articles/42',
  path: '/ru/articles/42',
  title: 'Архитектура краулера',
  protocol: 'https',
  host: 'habr.example',
  status: 'ok',
  renderMode: 'live_dom',
  blocks: [{ id: 'h1', kind: 'hero', text: 'Архитектура краулера' }],
  sanitizedHtml:
    '<!doctype html><html><head><title>Архитектура краулера</title></head><body><h1>Архитектура краулера</h1><p>Компания ИНН 7707083893 использует 1С:ERP и <a href="https://habr.example/ru/hubs/ts">TypeScript</a>.</p></body></html>',
};

const pageEvent: CrawlStreamEvent = { type: 'page', page };
const factEvent: CrawlStreamEvent = {
  type: 'evidence',
  evidence: {
    id: 'fact1',
    value: 'Ответственное хранение',
    blockId: 'service',
    label: 'Услуги',
    pagePath: '/services',
    fieldKey: 'services',
    confidence: 0.95,
  },
};

function motion(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('WebCrawlerStage v3', () => {
  it('renders dark encyclopedic fallback blocks safely with inline tokens when sanitizedHtml is absent', () => {
    motion(true);
    const { container } = render(<WebCrawlerStage events={[pageEvent]} />);
    expect(screen.getByRole('heading', { name: 'Логистический центр' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Маршрут паука по сайту' })).toHaveTextContent(
      'sever.example/services',
    );
    expect(screen.getByText('О компании').closest('[title]')).toHaveAttribute(
      'title',
      'https://sever.example/about',
    );
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('[data-token-kind="inn"]')).toHaveTextContent('7810449201');
    expect(container.querySelector('[data-token-kind="tech"]')).toHaveTextContent('1С:ERP');
    expect(container.querySelector('img, iframe, a, script')).toBeNull();
  });

  it.each([undefined, 'width=400, initial-scale=1.2'])(
    'prepares one mirror viewport (original: %s)',
    (original) => {
      const sanitizedHtml = original
        ? `<html><head><meta name="Viewport" content="${original}"></head><body></body></html>`
        : '<img width="960">';
      const src = prepareMirrorSrcDoc({ ...liveMirrorPage, sanitizedHtml }, false);
      const doc = new DOMParser().parseFromString(src, 'text/html');
      const viewports = doc.head.querySelectorAll('meta[name]');
      expect(viewports).toHaveLength(1);
      expect(viewports[0]).toHaveAttribute(
        'content',
        original ?? 'width=device-width, initial-scale=1',
      );
      expect(doc.head.querySelector('[data-crawler-host]')?.textContent).toContain(
        'img:not(.t396 *):not([class*="tn-"]),video{max-width:100%}',
      );
      // Decorative SVG and Tilda Zero Block art keep their authored width at 1280px.
      expect(doc.head.querySelector('[data-crawler-host]')?.textContent).not.toContain('svg{');
    },
  );

  it('renders real website sanitizedHtml in a sandboxed srcdoc iframe and supports dark-habitat toggle', () => {
    motion(true);
    const { container } = render(
      <WebCrawlerStage events={[{ type: 'page', page: liveMirrorPage }]} />,
    );
    const iframe = screen.getByTitle('Снимок сайта') as HTMLIFrameElement;
    expect(iframe).toBeInTheDocument();
    expect(iframe.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(iframe.getAttribute('srcdoc')).toContain('Архитектура краулера');
    expect(iframe.getAttribute('srcdoc')).toContain('data-crawler-host');

    const toggle = screen.getByRole('button', { name: 'Тёмный' });
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Оригинал' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toContain('invert(0.92)');
  });

  it('measures real word-level and link-level rects inside an iframe document via Range.getClientRects', () => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(liveMirrorPage.sanitizedHtml ?? '', 'text/html');

    const origCreateRange = doc.createRange.bind(doc);
    vi.spyOn(doc, 'createRange').mockImplementation(() => {
      const range = origCreateRange();
      range.getClientRects = () => [new DOMRect(42, 96, 88, 16)] as unknown as DOMRectList;
      return range;
    });
    for (const el of Array.from(doc.body.querySelectorAll('h1, p, a'))) {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 90, 320, 24));
    }

    const scanned = scanIframeDocument(
      doc,
      liveMirrorPage,
      [
        {
          id: 'ev-1',
          fieldKey: 'software',
          label: 'Стек',
          value: '1С:ERP',
          blockId: 'h1',
          pagePath: liveMirrorPage.path,
          confidence: 0.9,
        },
      ],
      false,
    );

    expect(scanned.byEvidenceId.get('ev-1')?.text).toBe('1С:ERP');
    expect(scanned.byEvidenceId.get('ev-1')?.box).toEqual({ x: 42, y: 96, width: 88, height: 16 });
    expect(
      scanned.tokens.some((t) => t.kind === 'link' && t.href === 'https://habr.example/ru/hubs/ts'),
    ).toBe(true);
    expect(scanned.tokens.some((t) => t.kind === 'inn' && t.text === '7707083893')).toBe(true);
    expect(scanned.baselines.length).toBeGreaterThan(0);
  });

  it('renders the customer’s description, business context, and attachment without a site', () => {
    render(
      <WebCrawlerStage
        events={[]}
        brief={{
          problem: 'Сократить время обработки заявок',
          businessHint: 'Склад',
          document: { filename: 'Процессы.pdf', excerpt: 'Семь операторов' },
        }}
      />,
    );
    expect(screen.getByText('Сократить время обработки заявок')).toBeInTheDocument();
    expect(screen.getByText('Склад')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Процессы.pdf' })).toBeInTheDocument();
    expect(screen.getByText('Семь операторов')).toBeInTheDocument();
  });

  it('shows an open-source preview without a website path or section count', () => {
    motion(true);
    render(
      <WebCrawlerStage
        events={[
          {
            type: 'page',
            page: {
              ...liveMirrorPage,
              title: 'Веб-поиск: Север',
              renderMode: 'synthesized_dom',
            },
          },
        ]}
      />,
    );
    expect(route()).toHaveTextContent('Открытые источники');
    expect(route()).not.toHaveTextContent(liveMirrorPage.path);
    expect(screen.queryByText(/Раздел \d+ из/)).not.toBeInTheDocument();
  });

  it('extracts the sentence at the caret across inline elements', () => {
    const doc = new DOMParser().parseFromString(
      '<p>Первое предложение. Отгружаем со <strong>склада в день заказа</strong>.</p>',
      'text/html',
    );
    const paragraph = doc.querySelector('p');
    if (!paragraph) throw new Error('Нет фрагмента сайта');
    Object.defineProperty(doc, 'caretPositionFromPoint', {
      value: () => ({ offsetNode: doc.querySelector('strong')?.firstChild, offset: 4 }),
    });
    const result = readClickedFragment(paragraph, { x: 80, y: 40 }, { x: 0, y: 0 });
    expect(result?.text).toBe('Отгружаем со склада в день заказа.');
  });

  it('in reduced motion shows only arrived evidence with a matching page and block', () => {
    motion(true);
    const unrelated: CrawlStreamEvent = {
      ...factEvent,
      evidence: { ...factEvent.evidence, blockId: 'unknown', label: 'Масштаб' },
    };
    const onDossierChange = vi.fn();
    const { rerender, container } = render(
      <WebCrawlerStage events={[pageEvent, unrelated]} onDossierChange={onDossierChange} />,
    );
    expect(screen.getByRole('region', { name: 'Веб-краулер' })).toHaveAttribute(
      'data-reduced-motion',
      'true',
    );
    expect(container.querySelector('canvas')).toHaveAttribute('aria-hidden', 'true');
    expect(onDossierChange.mock.lastCall?.[0].slots).toEqual([]);
    rerender(
      <WebCrawlerStage
        events={[pageEvent, unrelated, factEvent]}
        onDossierChange={onDossierChange}
      />,
    );
    expect(onDossierChange.mock.lastCall?.[0].slots).toEqual([
      { id: 'offer', path: '/services', values: ['Ответственное хранение'] },
    ]);
    expect(
      screen.getByRole('heading', { name: 'Ответственное хранение' }).closest('[data-crawl-id]'),
    ).toHaveAttribute('data-verified', 'true');
  });
});

const home: CrawlPreviewPage = {
  ...liveMirrorPage,
  url: 'https://sever.example/',
  title: 'Главная страница компании',
  host: 'sever.example',
  path: '/',
  blocks: [
    { id: 'name', kind: 'hero', text: 'Компания Север' },
    { id: 'nav-services', kind: 'nav', text: 'Услуги', href: 'https://sever.example/services' },
    { id: 'nav-about', kind: 'nav', text: 'О компании', href: 'https://sever.example/about' },
  ],
  sanitizedHtml: `<!doctype html><html><body>
    <header><nav><a href="/%73ervices/?from=nav#read">Услуги</a><a href="/about">О компании</a></nav></header>
    <h1>Компания Север</h1>
    <p>Поставляем оборудование по всей России. Работаем с 2014 года.</p>
    <a href="https://other.example">Внешняя ссылка</a><a href="/warehouse">Площадка в Мурманске</a>
    <a href="mailto:hello@sever.example">Написать компании</a><a href="tel:+78120000000">Позвонить в офис</a>
  </body></html>`,
};
const { sanitizedHtml: _mirror, renderMode: _mode, ...structuredHome } = home;
const mainPageEvent: CrawlStreamEvent = { type: 'page', page: home };
const companyFact: CrawlStreamEvent = {
  type: 'evidence',
  evidence: {
    ...factEvent.evidence,
    id: 'company',
    fieldKey: 'company',
    pagePath: '/',
    blockId: 'name',
    value: 'Компания Север',
  },
};
const servicesPage: CrawlPreviewPage = {
  ...page,
  renderMode: 'live_dom',
  sanitizedHtml:
    '<html><body><h1>Раздел услуг</h1><p>Ответственное хранение</p><a href="/">Главная</a></body></html>',
};
const aboutPage: CrawlPreviewPage = {
  ...servicesPage,
  url: 'https://sever.example/about',
  path: '/about',
  title: 'О компании',
  blocks: [{ id: 'about', kind: 'hero', text: 'История Север' }],
  sanitizedHtml: '<html><body><h1>История Север</h1></body></html>',
};
const servicePageEvent: CrawlStreamEvent = { type: 'page', page: servicesPage };
const aboutPageEvent: CrawlStreamEvent = { type: 'page', page: aboutPage };
const scanning: CrawlStreamEvent = { type: 'status', phase: 'scanning' };
const done: CrawlStreamEvent = { type: 'done' };
const route = () => screen.getByRole('group', { name: 'Маршрут паука по сайту' });

function installGeometry() {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(260);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(430);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const y = this.matches('nav, a, [data-kind="nav"]') ? 24 : this.matches('h1') ? 48 : 102;
    return new DOMRect(330, y, 105, 24);
  });
}

function motionFrames() {
  motion(false);
  installGeometry();
  const callbacks = new Map<number, FrameRequestCallback>();
  let serial = 0;
  let now = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  const fillText = vi.fn();
  const canvas = new Proxy(
    {
      fillText,
      measureText: (value: string) => ({ width: value.length * 5 }),
      createLinearGradient: () => ({ addColorStop: () => undefined }),
    },
    {
      get(target, key) {
        return Reflect.has(target, key) ? Reflect.get(target, key) : () => undefined;
      },
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    canvas as unknown as CanvasRenderingContext2D,
  );
  function advance(count = 1) {
    for (let i = 0; i < count; i++) {
      act(() => {
        const waiting = [...callbacks.values()];
        callbacks.clear();
        now += 16;
        for (const frame of waiting) frame(now);
      });
    }
  }
  function until(condition: () => boolean, maxFrames = 320) {
    for (let i = 0; i < maxFrames && !condition(); i++) advance();
    expect(condition()).toBe(true);
  }
  return { advance, until, callbacks, fillText };
}

function mirrorFrame() {
  return screen.getByTitle('Снимок сайта') as HTMLIFrameElement;
}

function loadMirror() {
  const frame = mirrorFrame();
  const html = frame.getAttribute('srcdoc') ?? '';
  const doc = frame.contentDocument;
  if (!doc?.body) throw new Error('Тестовый iframe не создал документ');
  doc.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  fireEvent.load(frame);
  return doc;
}

function link(doc: Document, label: string) {
  const anchor = [...doc.querySelectorAll('a')].find((element) => element.textContent === label);
  if (!anchor) throw new Error(`В зеркале отсутствует ссылка «${label}»`);
  return anchor;
}

function Scene({
  events,
  ready,
  onInteract,
}: {
  events: CrawlStreamEvent[];
  ready: boolean;
  onInteract: () => void;
}) {
  const ref = useRef<WebCrawlerStageHandle>(null);
  const [snapshot, setSnapshot] = useState<SiteDossierSnapshot>();
  return (
    <>
      <WebCrawlerStage
        ref={ref}
        events={events}
        onInteract={onInteract}
        onDossierChange={setSnapshot}
        onSkip={() => undefined}
      />
      <SiteDossier
        snapshot={snapshot}
        ready={ready}
        interactiveHold={false}
        onContinue={() => undefined}
        onRemovePin={(index) => ref.current?.unpin(index)}
        onInteract={onInteract}
      />
    </>
  );
}

function stageWithDossier(events: CrawlStreamEvent[]) {
  const onInteract = vi.fn();
  const result = render(<Scene events={events} ready={false} onInteract={onInteract} />);
  return {
    ...result,
    onInteract,
    update: (events: CrawlStreamEvent[], ready = false) =>
      result.rerender(<Scene events={events} ready={ready} onInteract={onInteract} />),
  };
}

describe('route and fact collection', () => {
  it('waits for the site and its populated frame even when evidence and done arrive first', () => {
    const frames = motionFrames();
    const onTraversalChange = vi.fn();
    const onDossierChange = vi.fn();
    const props = {
      website: home.url,
      brief: { problem: 'Собрать отчёты из касс' },
      onTraversalChange,
      onDossierChange,
    };
    const { rerender } = render(<WebCrawlerStage {...props} events={[]} />);
    expect(route()).toHaveTextContent(home.host);
    expect(screen.queryByText('Собрать отчёты из касс')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Обзор заявки' })).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(frames.callbacks.size).toBe(0);
    rerender(<WebCrawlerStage {...props} events={[scanning]} />);
    expect(screen.getByText('Подключаюсь')).toBeVisible();
    rerender(<WebCrawlerStage {...props} events={[scanning, mainPageEvent, companyFact, done]} />);
    mirrorFrame().contentDocument?.body.replaceChildren();
    fireEvent.load(mirrorFrame()); // Initial empty document
    frames.advance(400);
    expect(screen.getByText('Подключаюсь')).toBeVisible();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(frames.fillText).not.toHaveBeenCalled();
    expect(onTraversalChange).not.toHaveBeenCalledWith(true);
    expect(onDossierChange.mock.lastCall?.[0].slots).toEqual([]);
    loadMirror();
    expect(screen.getByRole('radiogroup', { name: 'Камера' })).toBeVisible();
    frames.until(() => onTraversalChange.mock.lastCall?.[0] === true, 500);
    expect(onDossierChange.mock.lastCall?.[0].slots[0].values).toEqual(['Компания Север']);
  });

  it('starts at the styled document without waiting for slow images or a frame load event', () => {
    motionFrames();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    render(<WebCrawlerStage events={[scanning, mainPageEvent, companyFact, done]} />);
    const doc = mirrorFrame().contentDocument;
    if (!doc) throw new Error('Нет документа');
    Object.defineProperty(doc, 'readyState', { value: 'interactive' });
    doc.head.innerHTML = '<style data-crawler-host></style>';
    doc.body.innerHTML = '<h1>Компания Север</h1><img src="slow.png">';
    act(() => vi.advanceTimersByTime(64));
    expect(screen.getByRole('radiogroup', { name: 'Камера' })).toBeVisible();
    expect(screen.queryByText('Готово')).toBeNull();
  });

  it('waits for a large cover and falls back to this page if it never arrives', () => {
    motionFrames();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    render(
      <WebCrawlerStage website={home.url} events={[scanning, mainPageEvent, companyFact, done]} />,
    );
    const doc = mirrorFrame().contentDocument;
    if (!doc) throw new Error('Нет документа');
    doc.head.innerHTML = '<style data-crawler-host></style>';
    doc.body.innerHTML =
      '<h1>Меню</h1><div class="tn-elem" data-field-height-value="180"><img src="slow.svg"></div>';
    const img = doc.querySelector('img');
    if (!img) throw new Error('Нет обложки');
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 20, 410, 0));
    Object.defineProperty(img, 'complete', { value: false });
    fireEvent.load(mirrorFrame());
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByText('Готово')).toBeNull();
    act(() => vi.advanceTimersByTime(900));
    expect(screen.getByRole('region', { name: 'Фрагмент сайта' })).toHaveTextContent(
      'Компания Север',
    );
    expect(screen.queryByRole('region', { name: 'Обзор заявки' })).toBeNull();
    expect(screen.getByRole('radiogroup')).toBeVisible();
  });

  it('defers instant facts until the mirror opens with reduced motion', () => {
    motion(true);
    const onDossierChange = vi.fn();
    render(
      <WebCrawlerStage
        website={home.url}
        events={[scanning, mainPageEvent, companyFact, done]}
        onDossierChange={onDossierChange}
      />,
    );
    expect(screen.getByText('Подключаюсь')).toBeVisible();
    expect(onDossierChange.mock.lastCall?.[0]).toMatchObject({ state: 'collecting', slots: [] });
    loadMirror();
    expect(screen.getByText('Готово')).toBeVisible();
    expect(onDossierChange.mock.lastCall?.[0].slots[0].values).toEqual(['Компания Север']);
  });

  it('shows the explicit blocked-site fallback without the original request', () => {
    const frames = motionFrames();
    const onTraversalChange = vi.fn();
    const fallback: CrawlStreamEvent = {
      type: 'fallback',
      reason: 'blocked',
      page: { ...structuredHome, status: 'blocked' },
    };
    render(
      <WebCrawlerStage
        website={home.url}
        events={[fallback, done]}
        onTraversalChange={onTraversalChange}
      />,
    );
    expect(screen.getByText('Сайт закрыт')).toBeVisible();
    expect(screen.queryByText('Ваш запрос')).toBeNull();
    frames.until(() => onTraversalChange.mock.lastCall?.[0] === true, 500);
  });

  it('keeps skip available and settles a failed connection without crawling the brief', () => {
    const frames = motionFrames();
    const onSkip = vi.fn();
    const onTraversalChange = vi.fn();
    const props = { website: home.url, onSkip, onTraversalChange };
    const { rerender } = render(<WebCrawlerStage {...props} events={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }));
    expect(onSkip).toHaveBeenCalledOnce();
    rerender(
      <WebCrawlerStage
        {...props}
        events={[{ type: 'error', error: { code: 'DISCONNECTED', message: 'Нет связи' } }]}
      />,
    );
    expect(screen.getByText('Прервано')).toBeVisible();
    expect(screen.queryByText('Ваш запрос')).toBeNull();
    expect(onTraversalChange).toHaveBeenLastCalledWith(true);
    expect(frames.fillText).not.toHaveBeenCalled();
  });

  it('harvests the first arrived page before following its real link through all seven phases', () => {
    const motion = motionFrames();
    const onDossierChange = vi.fn();
    const { container, rerender } = render(
      <WebCrawlerStage
        onDossierChange={onDossierChange}
        events={[scanning, mainPageEvent, companyFact]}
      />,
    );
    let doc = loadMirror();
    expect(route()).toHaveTextContent('sever.example');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText('Раздел 1 из 3')).toBeInTheDocument();
    rerender(
      <WebCrawlerStage
        onDossierChange={onDossierChange}
        events={[
          scanning,
          mainPageEvent,
          companyFact,
          servicePageEvent,
          factEvent,
          aboutPageEvent,
          done,
        ]}
      />,
    );
    expect(mirrorFrame().srcdoc).toContain('Компания Север');
    const phase = () => container.querySelector('[data-hop-phase]')?.getAttribute('data-hop-phase');
    motion.until(() => phase() === 'intent');
    expect(onDossierChange.mock.lastCall?.[0].slots).toEqual([
      { id: 'company', values: ['Компания Север'], path: '/' },
    ]);
    expect(mirrorFrame().srcdoc).toContain('Компания Север');
    motion.until(() => phase() === 'approach');
    const previousFrame = mirrorFrame();
    const incoming = container.querySelector('iframe[data-pending]');
    expect(incoming).toHaveAttribute('inert');
    expect(previousFrame).not.toHaveAttribute('data-pending');
    motion.until(() => phase() === 'grip');
    expect(link(doc, 'Услуги')).toHaveClass('crawl-spider-link-arm');
    motion.until(() => phase() === 'press');
    motion.until(() => phase() === 'commit');
    expect(mirrorFrame().srcdoc).toContain('Компания Север');
    expect(route()).toHaveTextContent('/services');
    expect(screen.getByText('Раздел 2 из 3')).toBeInTheDocument();
    motion.until(() => phase() === 'swap' && mirrorFrame().srcdoc.includes('Раздел услуг'));
    expect(mirrorFrame()).toBe(incoming);
    expect(previousFrame).toBeInTheDocument();
    expect(previousFrame.contentDocument).toBe(doc);
    expect(previousFrame).not.toHaveAttribute('data-pending');
    expect(previousFrame).toHaveAttribute('inert');
    expect(container.querySelector('[data-state="switching"]')).toBeInTheDocument();
    motion.advance(10);
    expect(previousFrame).toBeInTheDocument();
    doc = loadMirror();
    expect(previousFrame).not.toBeInTheDocument();
    expect(mirrorFrame()).toBe(incoming);
    expect(mirrorFrame()).not.toHaveAttribute('data-pending');
    expect(mirrorFrame()).not.toHaveAttribute('inert');
    expect(doc.body).toHaveTextContent('Раздел услуг');
    expect(phase()).toBe('arrive');
    motion.until(() => mirrorFrame().srcdoc.includes('История Север'), 480);
    loadMirror();
    motion.until(() => screen.queryByText('Готово') !== null, 360);
    expect(onDossierChange.mock.lastCall?.[0].sections).toEqual([
      'Главная',
      'Услуги',
      'О компании',
    ]);
    expect(onDossierChange.mock.lastCall?.[0].slots).toHaveLength(2);
    expect(motion.fillText.mock.calls.map(([label]) => label)).toContain('Переход → /services');
    expect(motion.fillText.mock.calls.map(([label]) => label).join(' ')).not.toMatch(
      /0x|TKN|L\d+|C\d+|×2\.3|x\d+ y\d+/,
    );
    expect(motion.callbacks.size).toBe(0);
  });

  it('rejects links outside the arrived pages and sends the spider to a known internal link on click', () => {
    const motion = motionFrames();
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const onInteract = vi.fn();
    render(
      <WebCrawlerStage
        events={[scanning, mainPageEvent, servicePageEvent, aboutPageEvent]}
        onInteract={onInteract}
      />,
    );
    const doc = loadMirror();
    const original = mirrorFrame().srcdoc;
    for (const label of ['Внешняя ссылка', 'Написать компании', 'Позвонить в офис']) {
      const anchor = link(doc, label);
      expect(anchor).not.toHaveAttribute('href');
      expect(fireEvent.click(anchor)).toBe(false);
      expect(screen.getByText('Внешние ссылки не открываю')).toBeInTheDocument();
      expect(mirrorFrame().srcdoc).toBe(original);
    }
    fireEvent.click(link(doc, 'Площадка в Мурманске'));
    expect(screen.getByText('Этот раздел вне быстрого обхода')).toBeInTheDocument();
    expect(mirrorFrame().srcdoc).toBe(original);
    fireEvent.click(link(doc, 'О компании'));
    expect(screen.getByText('Перейду по ссылке после чтения')).toBeVisible();
    motion.until(() => mirrorFrame().srcdoc.includes('История Север'));
    loadMirror();
    expect(route()).toHaveTextContent('/about');
    expect(onInteract).toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns to the previous route after an iframe load times out', () => {
    const motion = motionFrames();
    render(<WebCrawlerStage events={[mainPageEvent, servicePageEvent, done]} />);
    loadMirror();
    motion.until(() => mirrorFrame().srcdoc.includes('Раздел услуг'), 480);
    motion.until(() => screen.queryByText('Открываю /services…') !== null);
    motion.until(() => screen.queryByText('Раздел не открылся — продолжаю здесь') !== null);
    expect(mirrorFrame().srcdoc).toContain('Компания Север');
    expect(route()).not.toHaveTextContent('/services');
    loadMirror();
    motion.advance(250);
    expect(mirrorFrame().srcdoc).toContain('Компания Север');
  });

  it('updates pending, reading and found rows with the loupe and marks only missing slots after done', () => {
    const motion = motionFrames();
    const { container, update } = stageWithDossier([scanning, pageEvent]);
    const row = () => screen.getByText('Услуги и продукты').closest('li');
    expect(row()).toHaveAttribute('data-state', 'pending');
    expect(screen.getByRole('button', { name: 'Готовлю бриф…' })).toBeDisabled();
    update([scanning, pageEvent, factEvent]);
    motion.until(() => row()?.dataset.state === 'reading');
    expect(row()).not.toHaveTextContent('Ответственное хранение');
    motion.until(() => row()?.dataset.state === 'found');
    const readout = container.querySelector('[data-tone="ok"][class*="loupeMeta"]');
    expect(readout).toHaveTextContent('✓ Добавлено: Услуги');
    expect(container.querySelector('[class*="loupeCursor"]')).toBeNull();
    expect(Number(readout?.textContent?.match(/(\d+)%/)?.[1])).toBeGreaterThanOrEqual(52);
    expect(row()).toHaveTextContent('Ответственное хранение');
    update([scanning, pageEvent, factEvent, done], true);
    const dossier = screen.getByRole('region', { name: 'Что паук собрал о бизнесе' });
    const dossierRows = within(dossier).getAllByRole('listitem');
    expect(dossierRows).toHaveLength(5);
    for (const item of dossierRows) expect(item).toBeVisible();
    expect(screen.queryByText('Не нашли на сайте — уточним в брифе')).toBeNull();
    motion.until(() => screen.queryByText('Готово') !== null, 460);
    expect(screen.getAllByText('Не нашли на сайте — уточним в брифе')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Перейти к брифу' })).toBeEnabled();
  });

  it('reads a selected sentence before pinning it and removes the visual mark with the dossier action', () => {
    const motion = motionFrames();
    const { container, onInteract } = stageWithDossier([mainPageEvent, done]);
    const doc = loadMirror();
    const paragraph = doc.querySelector('p');
    if (!paragraph) throw new Error('Нет фрагмента сайта');
    fireEvent.click(paragraph);
    const dossier = screen.getByRole('region', { name: 'Что паук собрал о бизнесе' });
    expect(onInteract).toHaveBeenCalled();
    motion.until(() => container.textContent?.includes('Ваш фрагмент · читаю') === true);
    expect(paragraph).not.toHaveClass('crawl-spider-pinned');
    motion.until(() => paragraph.classList.contains('crawl-spider-pinned'));
    expect(
      within(dossier).getByText('Поставляем оборудование по всей России.'),
    ).toBeInTheDocument();
    expect(container).toHaveTextContent('✓ Выделено вами');
    fireEvent.click(within(dossier).getByRole('button', { name: /Убрать фрагмент/ }));
    expect(
      within(dossier).queryByText('Поставляем оборудование по всей России.'),
    ).not.toBeInTheDocument();
    expect(paragraph).not.toHaveClass('crawl-spider-pinned');
  });

  it('lets a spider read and pin a Tilda Zero Block text element', () => {
    const motion = motionFrames();
    stageWithDossier([mainPageEvent, done]);
    const doc = loadMirror();
    const atom = doc.createElement('div');
    atom.className = 'tn-atom';
    atom.setAttribute('field', 'tn_text_123');
    atom.textContent = 'Свяжитесь с нами удобным способом.';
    doc.body.appendChild(atom);
    fireEvent.click(atom);
    motion.until(() => atom.classList.contains('crawl-spider-pinned'));
    expect(
      within(screen.getByRole('region', { name: 'Что паук собрал о бизнесе' })).getByText(
        'Свяжитесь с нами удобным способом.',
      ),
    ).toBeVisible();
  });

  it('uses immediate reduced-motion hops and deduplicates and caps pinned text', () => {
    motion(true);
    const onDossierChange = vi.fn();
    const requestFrame = vi.fn();
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    render(
      <WebCrawlerStage
        events={[mainPageEvent, servicePageEvent, aboutPageEvent, done]}
        onDossierChange={onDossierChange}
      />,
    );
    const doc = loadMirror();
    const fragments = Array.from({ length: 6 }, (_, i) => {
      const element = doc.createElement('p');
      element.textContent = `Фрагмент страницы номер ${i + 1}.`;
      doc.body.append(element);
      return element;
    });
    for (const fragment of fragments) fireEvent.click(fragment);
    const first = fragments[0];
    if (first) fireEvent.click(first);
    expect(onDossierChange.mock.lastCall?.[0].pins).toHaveLength(5);
    expect(screen.getByText('Можно выделить до 5 фрагментов')).toBeInTheDocument();
    fireEvent.click(link(doc, 'Услуги'));
    expect(route()).toHaveTextContent('/services');
    expect(mirrorFrame().srcdoc).toContain('Раздел услуг');
    expect(requestFrame).not.toHaveBeenCalled();
  });

  it('preserves arriving facts when the visual tour is skipped', () => {
    motion(false);
    const onSkip = vi.fn();
    const onDossierChange = vi.fn();
    const { rerender } = render(
      <WebCrawlerStage events={[pageEvent]} onSkip={onSkip} onDossierChange={onDossierChange} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }));
    expect(onSkip).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Пропустить' })).toBeNull();
    rerender(
      <WebCrawlerStage
        events={[pageEvent, factEvent, done]}
        onSkip={onSkip}
        onDossierChange={onDossierChange}
      />,
    );
    expect(screen.getByText('Готово')).toBeInTheDocument();
    expect(onDossierChange.mock.lastCall?.[0].slots).toHaveLength(1);
  });

  it('settles the estimated route length when only two pages arrive', () => {
    motion(true);
    const first: CrawlStreamEvent = { type: 'page', page: structuredHome };
    const { rerender } = render(<WebCrawlerStage events={[scanning, first]} />);
    expect(screen.getByText('Раздел 1 из 3')).toBeInTheDocument();
    rerender(<WebCrawlerStage events={[scanning, first, servicePageEvent, done]} />);
    expect(screen.getByText('Раздел 1 из 2')).toBeInTheDocument();
  });
});

describe('Spider v3.5', () => {
  it('collapses the phone viewport without skipping, streams facts and resumes both cameras', () => {
    motionFrames();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390);
    const onDossierChange = vi.fn();
    const onSkip = vi.fn();
    const props = { onDossierChange, onSkip };
    const { rerender } = render(<WebCrawlerStage {...props} events={[scanning, mainPageEvent]} />);
    loadMirror();
    const toggle = screen.getByRole('button', { name: 'Свернуть' });
    const viewport = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(viewport).toBeVisible();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    fireEvent.click(screen.getByRole('radio', { name: /02, Услуги и реквизиты/ }));
    fireEvent.click(toggle);
    expect(toggle).toHaveAccessibleName('Показать обход');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(viewport).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Пропустить' })).toBeVisible();
    expect(onSkip).not.toHaveBeenCalled();
    rerender(
      <WebCrawlerStage {...props} events={[scanning, mainPageEvent, pageEvent, factEvent, done]} />,
    );
    expect(route()).toHaveTextContent('/services');
    expect(screen.getByText('Готово')).toBeVisible();
    expect(onDossierChange.mock.lastCall?.[0].slots[0].values).toEqual(['Ответственное хранение']);
    fireEvent.click(toggle);
    expect(viewport).toBeVisible();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(onDossierChange.mock.lastCall?.[0].slots).toHaveLength(1);
  });

  it('keeps the camera controls outside the moving world, follows manual choices and yields to scrolling', () => {
    const frames = motionFrames();
    const onInteract = vi.fn();
    const { container } = render(
      <WebCrawlerStage events={[scanning, mainPageEvent]} onInteract={onInteract} />,
    );
    const doc = loadMirror();
    const rig = mirrorFrame().parentElement;
    expect(rig).toHaveAttribute('data-squad-size', '3');
    expect(rig?.querySelectorAll('canvas')).toHaveLength(1);
    expect(container.querySelectorAll('canvas')).toHaveLength(2);
    expect(mirrorFrame().srcdoc).toContain('scroll-behavior:auto!important');
    const group = screen.getByRole('radiogroup', { name: 'Камера' });
    expect(rig?.contains(group)).toBe(false);
    const [auto, one, two, three] = within(group).getAllByRole('radio');
    if (!auto || !one || !two || !three) throw new Error('Нет выбора камеры');
    expect(auto).toBeChecked();
    fireEvent.click(two);
    frames.advance(340);
    expect(two).toBeChecked();
    expect(two).toHaveAttribute('data-live');
    expect(screen.getByText('Камера следит за пауком 02, Услуги и стек')).toBeInTheDocument();
    fireEvent.keyDown(two, { key: 'ArrowRight' });
    frames.advance(40);
    expect(three).toBeChecked();
    expect(three).toHaveAttribute('data-live');
    onInteract.mockClear();
    fireEvent.wheel(doc.body);
    frames.advance(1);
    expect(onInteract).toHaveBeenCalled();
    expect(rig?.style.transform).toContain('scale(1)');
    frames.advance(120);
    expect(rig?.style.transform).toContain('scale(1)');
    frames.advance(80);
    expect(rig?.style.transform).not.toContain('scale(1)');
    fireEvent.click(auto);
    frames.advance(1);
    expect(auto).toBeChecked();
  });
  it('leaves one static spider without controls, camera transform or animation frames under reduced motion', () => {
    const frames = motionFrames();
    motion(true);
    render(<WebCrawlerStage events={[mainPageEvent, done]} />);
    loadMirror();
    const rig = mirrorFrame().parentElement;
    expect(rig).toHaveAttribute('data-squad-size', '1');
    expect(rig?.style.transform).toBe('');
    expect(screen.queryByRole('radiogroup', { name: 'Камера' })).toBeNull();
    expect(frames.callbacks.size).toBe(0);
  });
  it('renders real sites at a virtual 1280px desktop width scaled onto the stage, without duplicate badges', () => {
    motion(true);
    const { container, rerender } = render(<WebCrawlerStage events={[mainPageEvent, done]} />);
    // No layout in tests: the stage falls back to 640px, i.e. half of the virtual desktop.
    const frame = mirrorFrame();
    expect(frame.style.width).toBe('1280px');
    expect(frame.style.height).toBe('200%');
    expect(frame.style.transformOrigin).toBe('0 0');
    expect(frame.style.transform).toBe('scale(0.5)');
    expect(frame).toHaveAttribute('data-mirror-scale', '0.5000');
    // The camera bar alone names the spider in frame; the loupe has no cursor bar.
    expect(container.querySelector('[class*="cameraCaption"]')).toBeNull();
    expect(container.querySelector('[class*="loupeCursor"]')).toBeNull();
    rerender(
      <WebCrawlerStage
        events={[{ type: 'page', page: { ...home, renderMode: 'synthesized_dom' } }, done]}
      />,
    );
    expect(mirrorFrame().style.width).toBe('');
    expect(mirrorFrame().style.transform).toBe('');
    expect(mirrorFrame()).not.toHaveAttribute('data-mirror-scale');
  });
  it('keeps phones at a 1:1 mirror instead of squeezing a desktop layout into them', () => {
    motionFrames();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390);
    render(<WebCrawlerStage events={[mainPageEvent, done]} />);
    expect(mirrorFrame().style.transform).toBe('');
    expect(mirrorFrame()).not.toHaveAttribute('data-mirror-scale');
  });
  it('finishes traversal after profile verification and distinguishes measured site text from open sources', () => {
    const frames = motionFrames();
    const snapshots: SiteDossierSnapshot[] = [];
    const traversal = vi.fn();
    const tracked = <T,>(value: T) => ({
      value,
      source: 'web_search' as const,
      status: 'unconfirmed' as const,
      updatedAt: '',
    });
    const workspace: Extract<CrawlStreamEvent, { type: 'profile_ready' }>['workspace'] = {
      member: null,
      requests: [],
      documents: [],
      recentInteractions: [],
      profile: {
        id: crypto.randomUUID(),
        ownerUserId: crypto.randomUUID(),
        customerTrack: 'knows_problem',
        inn: null,
        legalEntityType: null,
        website: home.url,
        businessDescription: tracked(null),
        businessModel: tracked(null),
        clientCategories: tracked([]),
        locationsCount: null,
        employeeRange: null,
        createdAt: '',
        updatedAt: '',
        lastDeepSearch: null,
        companyName: 'Компания Север',
        industry: tracked('Логистика'),
        productsAndServices: tracked([]),
        activities: tracked([]),
        geography: tracked(null),
      },
      systems: [],
    };
    const events: CrawlStreamEvent[] = [mainPageEvent, { type: 'profile_ready', workspace }, done];
    const record = (s: SiteDossierSnapshot) => snapshots.push(s);
    const { rerender } = render(
      <WebCrawlerStage
        events={events}
        onTraversalChange={traversal}
        onDossierChange={record}
        keepPatrolling
      />,
    );
    const doc = loadMirror();
    const create = doc.createRange.bind(doc);
    vi.spyOn(doc, 'createRange').mockImplementation(() => {
      const range = create();
      range.getClientRects = () => [new DOMRect(50, 80, 120, 18)] as unknown as DOMRectList;
      return range;
    });
    frames.until(() => screen.queryByText('Сверяю факты') !== null, 450);
    expect(traversal).not.toHaveBeenCalledWith(true);
    expect(snapshots.at(-1)?.state).toBe('collecting');
    frames.until(() => traversal.mock.lastCall?.[0] === true, 600);
    expect(snapshots.at(-1)?.state).toBe('done');
    expect(snapshots.at(-1)?.slots).toEqual([
      { id: 'company', values: ['Компания Север'], sources: ['site'], path: '/' },
      { id: 'industry', values: ['Логистика'], sources: ['synth'] },
    ]);
    expect(frames.fillText.mock.calls.map(([label]) => label)).toContain('Сверено ✓');
    expect(frames.fillText.mock.calls.map(([label]) => label)).toContain('Открытые источники');
    rerender(
      <WebCrawlerStage
        events={events}
        onDossierChange={record}
        showcaseEndsAt={Date.now() + 2200}
        pipeline="ready"
        keepPatrolling
      />,
    );
    frames.advance(120);
    expect(screen.getByText('Готово · собрано 2 факта')).toBeInTheDocument();
    expect(frames.fillText.mock.calls.map(([label]) => label)).toEqual(
      expect.arrayContaining(['01 ✓', '02 ✓', '03 ✓']),
    );
    expect(mirrorFrame().parentElement?.style.transform).toContain('scale(1)');
  });
});

it('harvests concurrent SSE facts through the focused loupe before the next hop', () => {
  const frames = motionFrames();
  const items = [
    companyFact.evidence,
    { ...factEvent.evidence, pagePath: '/', blockId: 'shipping' },
    {
      ...factEvent.evidence,
      id: 'phone',
      fieldKey: 'contacts' as const,
      value: 'hello@sever.example',
      pagePath: '/',
      blockId: 'contact',
    },
  ];
  const events: CrawlStreamEvent[] = [
    {
      type: 'page',
      page: {
        ...structuredHome,
        blocks: [
          ...structuredHome.blocks,
          { id: 'shipping', kind: 'service', text: 'Ответственное хранение' },
          { id: 'contact', kind: 'contact', text: 'hello@sever.example' },
        ],
      },
    },
    ...items.map((evidence) => ({ type: 'evidence' as const, evidence })),
    servicePageEvent,
    done,
  ];
  const harvests: string[] = [];
  let count = 0;
  render(
    <WebCrawlerStage
      events={events}
      onDossierChange={(snapshot) => {
        if (snapshot.slots.length > count) {
          count = snapshot.slots.length;
          harvests.push(
            document.querySelector('[data-live]')?.textContent +
              ' ' +
              document.querySelector('mark')?.textContent,
          );
        }
      }}
    />,
  );
  frames.until(() => count === 3, 700);
  expect(harvests).toEqual(
    expect.arrayContaining([
      '01 Компания Север',
      '02 Ответственное хранение',
      '03 hello@sever.example',
    ]),
  );
  expect(screen.queryByTitle('Снимок сайта')).not.toBeInTheDocument();
  frames.until(() => screen.queryByTitle('Снимок сайта') !== null);
});

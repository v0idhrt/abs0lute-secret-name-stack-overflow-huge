import type { CrawlEvidenceItem, CrawlPreviewPage } from '@app/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  findLinkTarget,
  matchEvidenceRanges,
  mirrorScaleFor,
  prepareMirrorSrcDoc,
  readClickedFragment,
  revealMirrorContent,
  scanIframeDocument,
  VIRTUAL_DESKTOP_WIDTH,
} from './dom-scanner';

const page: CrawlPreviewPage = {
  url: 'https://iqarium.example/',
  path: '/',
  title: 'IQarium',
  protocol: 'https',
  host: 'iqarium.example',
  status: 'ok',
  renderMode: 'live_dom',
  blocks: [{ id: 'phone', kind: 'contact', text: '+79282376002' }],
};

const rects: Record<string, DOMRect> = {
  H1: new DOMRect(40, 80, 400, 40),
  P: new DOMRect(40, 200, 640, 24),
  A: new DOMRect(24, 24, 120, 20),
};

/** A mirror document whose elements and text ranges report fixed CSS-pixel rectangles. */
function mirror() {
  const doc = new DOMParser().parseFromString(
    '<!doctype html><html><body><h1>Дела</h1><nav><a href="/about">О компании</a></nav><p>Позвоните по номеру +79282376002.</p></body></html>',
    'text/html',
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rects[this.tagName] ?? new DOMRect(0, 0, 0, 0);
  });
  const create = doc.createRange.bind(doc);
  const blocks = [...doc.querySelectorAll('h1, p, a')];
  vi.spyOn(doc, 'createRange').mockImplementation(() => {
    const range = create();
    range.getClientRects = () => {
      const node = range.startContainer as Node | null;
      const block = blocks.find((element) => element.contains(node));
      return [rects[block?.tagName ?? 'P'] ?? rects.P] as unknown as DOMRectList;
    };
    return range;
  });
  return doc;
}

afterEach(() => vi.restoreAllMocks());

describe('virtual desktop mirror scale', () => {
  it('scales a live 1280px desktop layout onto tablet and desktop stages only', () => {
    expect(VIRTUAL_DESKTOP_WIDTH).toBe(1280);
    expect(mirrorScaleFor(576, 'live_dom')).toBeCloseTo(0.45, 10);
    expect(mirrorScaleFor(574, 'live_dom')).toBeCloseTo(574 / 1280, 10);
    expect(mirrorScaleFor(520, 'live_dom')).toBeCloseTo(520 / 1280, 10);
    // Phones keep their own responsive layout, wide stages need no shrink-to-fit.
    expect(mirrorScaleFor(519, 'live_dom')).toBe(1);
    expect(mirrorScaleFor(390, 'live_dom')).toBe(1);
    expect(mirrorScaleFor(1280, 'live_dom')).toBe(1);
    expect(mirrorScaleFor(1440, 'live_dom')).toBe(1);
    // Generated documents are laid out for the stage itself.
    expect(mirrorScaleFor(574, 'synthesized_dom')).toBe(1);
    expect(mirrorScaleFor(574, 'brief_dom')).toBe(1);
    expect(mirrorScaleFor(574, undefined)).toBe(1);
  });

  it('stores scanned targets in stage pixels: every rect and the document height shrink by the scale', () => {
    const doc = mirror();
    const full = scanIframeDocument(doc, page, [], false);
    const scaled = scanIframeDocument(doc, page, [], false, 0.45);
    const heading = (scan: typeof full) => scan.tokens.find((t) => t.kind === 'heading');
    expect(heading(full)?.box).toEqual({ x: 40, y: 80, width: 400, height: 40 });
    expect(heading(scaled)?.box).toEqual({ x: 18, y: 36, width: 180, height: 18 });
    expect(full.docHeight).toBe(420);
    expect(scaled.docHeight).toBeCloseTo(189, 10);
    // Baselines (text-line feet the spiders read along) live in the same stage pixels.
    expect(scaled.baselines).toEqual([20, 54, 101]);
  });

  it('scales link targets, evidence ranges and clicked fragments into the same stage pixels', () => {
    const doc = mirror();
    const link = (scale: number) =>
      findLinkTarget(
        doc.body,
        page.url,
        'https://iqarium.example/about',
        { x: 0, y: 0 },
        undefined,
        scale,
      )?.box;
    expect(link(1)).toEqual({ x: 24, y: 24, width: 120, height: 20 });
    expect(link(0.45)).toEqual({ x: 10.8, y: 10.8, width: 54, height: 9 });

    const fact: CrawlEvidenceItem = {
      id: 'phone',
      fieldKey: 'contacts',
      label: 'Контакты',
      value: '+79282376002',
      blockId: 'phone',
      pagePath: '/',
      confidence: 0.9,
    };
    const evidence = (scale: number) =>
      matchEvidenceRanges(doc, [fact], { scale, offsetX: 9, offsetY: 4.5 }).get('phone')?.box;
    expect(evidence(1)).toEqual({ x: 49, y: 204.5, width: 640, height: 24 });
    expect(evidence(0.45)).toEqual({ x: 27, y: 94.5, width: 288, height: 10.8 });

    const paragraph = doc.querySelector('p');
    if (!paragraph) throw new Error('Нет абзаца в зеркале');
    const fragment = (scale: number) =>
      readClickedFragment(paragraph, { x: 80, y: 210 }, { x: 0, y: 90 }, scale)?.box;
    expect(fragment(1)).toEqual({ x: 40, y: 290, width: 640, height: 24 });
    expect(fragment(0.45)).toEqual({ x: 18, y: 180, width: 288, height: 10.8 });
  });
});

it('targets the visible link instead of an off-canvas menu duplicate', () => {
  const doc = mirror();
  const link = doc.querySelector('a');
  if (!link) throw new Error('Нет ссылки');
  const offscreen = link.cloneNode(true) as HTMLAnchorElement;
  link.before(offscreen);
  Object.defineProperty(offscreen, 'getBoundingClientRect', {
    value: () => new DOMRect(-800, 0, 120, 20),
  });
  expect(
    findLinkTarget(doc.body, page.url, new URL('/about', page.url).href, { x: 0, y: 0 })?.element,
  ).toBe(link);
});

it('reads a formatted phone number in the matching visible text range', () => {
  const doc = mirror();
  const p = doc.querySelector('p');
  if (!p) throw new Error('Нет контактов');
  p.textContent = 'Телефон +7 (4912) 522-922';
  const item: CrawlEvidenceItem = {
    id: 'tel',
    fieldKey: 'contacts',
    label: 'Телефон',
    value: '84912522922',
    blockId: 'details',
    pagePath: '/',
    confidence: 0.9,
  };
  const token = matchEvidenceRanges(doc, [item], { strict: false }).get(item.id);
  expect(token?.text).toBe('+7 (4912) 522-922');
  expect(token?.element).toBe(p);
  expect(matchEvidenceRanges(doc, [item]).size).toBe(0);
});

describe('mirror host stylesheet', () => {
  it('reveals Tilda records hidden by the script-driven block 360 fade-in', () => {
    const html =
      '<body class="t-body"><div id="allrecords" class="t-records"><style>.t-records{opacity:0;}</style>Контакты</div></body>';
    const doc = new DOMParser().parseFromString(
      prepareMirrorSrcDoc({ ...page, sanitizedHtml: html }, false),
      'text/html',
    );
    expect(doc.querySelector('[data-crawler-host]')?.textContent).toMatch(
      /\.t-body \.t-records\s*\{\s*opacity: 1 !important/,
    );
    expect(doc.querySelector('#allrecords')).toHaveTextContent('Контакты');
  });
  it('shows fallback text while downloading fonts and defers distant images', () => {
    const html =
      '<style>@font-face{font-family:Onest;src:url(a.woff);font-display:block}</style>' +
      '<img src="a.jpg">'.repeat(6);
    const doc = new DOMParser().parseFromString(
      prepareMirrorSrcDoc({ ...page, sanitizedHtml: html }, false),
      'text/html',
    );
    expect(doc.querySelector('style:not([data-crawler-host])')?.textContent).toContain(
      'font-display:swap',
    );
    expect(doc.querySelector('style:not([data-crawler-host])')?.textContent).not.toContain(
      'font-display:block',
    );
    const images = doc.querySelectorAll('img');
    expect(images[0]?.getAttribute('loading')).toBe('eager');
    expect(images[5]?.getAttribute('loading')).toBe('lazy');
  });
  it('caps responsive media but never flattens SVG and Tilda Zero Block art', () => {
    const css = new DOMParser()
      .parseFromString(
        prepareMirrorSrcDoc(
          { ...page, sanitizedHtml: '<!doctype html><html><body></body></html>' },
          false,
        ),
        'text/html',
      )
      .querySelector('[data-crawler-host]')?.textContent;
    expect(css).toContain('img:not(.t396 *):not([class*="tn-"]),video{max-width:100%}');
    expect(css).not.toMatch(/(^|[,{}])svg\{/);
    expect(css).not.toContain('svg,video{');
  });
});

it('removes a blank fixed loading curtain above the site but keeps the header and real content', () => {
  const frame = document.createElement('iframe');
  frame.srcdoc = '<!doctype html><body></body>';
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    if (!doc) throw new Error('Нет документа');
    doc.body.innerHTML =
      '<style>.cover,header{position:fixed}</style><main>Программа хакатона</main><header>Меню</header><div class="cover"></div>';
    const [main, header, cover] = doc.querySelectorAll<HTMLElement>('main,header,div');
    if (!main || !header || !cover) throw new Error('Нет элементов');
    Object.defineProperty(cover, 'innerText', { value: '' });
    vi.spyOn(cover, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 900));
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 72));
    doc.elementsFromPoint = () => [cover, header, main, doc.body];
    revealMirrorContent(doc);
    expect(cover.style.display).toBe('none');
    expect(header.style.display).toBe('');
    expect(main.style.display).toBe('');
  } finally {
    frame.remove();
  }
});

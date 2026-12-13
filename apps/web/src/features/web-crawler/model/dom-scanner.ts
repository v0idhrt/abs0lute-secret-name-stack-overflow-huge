import type { CrawlEvidenceItem, CrawlPreviewPage } from '@app/shared';
import type { Box } from './crawler-canvas';
import { isExternalLink, linkKey, resolveLink } from './site-route';

export type InlineTokenKind = 'text' | 'inn' | 'tech' | 'number' | 'contact' | 'url' | 'evidence';

export interface InlineSegment {
  text: string;
  kind: InlineTokenKind;
  offset: number;
}

export interface DomToken {
  id: string;
  blockId?: string;
  evidenceIds: string[];
  kind: 'evidence' | 'link' | 'heading' | 'inn' | 'tech' | 'number' | 'contact' | 'word';
  region?: 'nav' | 'footer';
  primary?: boolean;
  element?: Element;
  text: string;
  href?: string;
  box: Box;
  lineBox: Box;
  beforeText: string;
  afterText: string;
  accent: 'coral' | 'violet' | 'cyan';
}

export interface ScannedDocument {
  tokens: DomToken[];
  byBlockId: Map<string, DomToken>;
  byEvidenceId: Map<string, DomToken>;
  baselines: number[];
  docHeight: number;
  isLightSurface: boolean;
}

export const ANCHOR_SELECTOR = 'a[href], [data-crawl-href]';

export function readAnchorHref(element: Element) {
  return (element.getAttribute('data-crawl-href') ?? element.getAttribute('href'))?.trim();
}

function regionFor(element: Element): DomToken['region'] {
  if (element.closest('footer')) return 'footer';
  if (element.closest('nav, header, [role="navigation"]')) return 'nav';
  return undefined;
}

const INLINE_PATTERN =
  /(?<inn>\b\d{10}(?:\d{2})?\b)|(?<contact>[\w.+-]+@[\w.-]+\.[a-zа-я]{2,}|(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2})|(?<url>https?:\/\/[^\s<>()]+)|(?<tech>(?<![\p{L}\d])(?:1[СC](?::[\p{L}\d.-]+)?|Битрикс\s?24|Bitrix\s?24|amoCRM|МойСклад|SAP|Salesforce|PostgreSQL|Kubernetes|Docker|Python|React|TypeScript|Nginx|Telegram|WhatsApp)(?![\p{L}\d]))|(?<number>\b\d[\d\s.,–-]{0,10}\+?\s?(?:заяв\S*|клиент\S*|сотрудн\S*|employees?|%|₽|руб\.?|лет|год\S*|мес\.?|ч\b))/giu;

const WORD_SCAN_PATTERN =
  /(?<inn>\b\d{10}(?:\d{2})?\b)|(?<contact>[\w.+-]+@[\w.-]+\.[a-zа-я]{2,}|(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2})|(?<tech>(?<![\p{L}\d])(?:1[СC](?::[\p{L}\d.-]+)?|Битрикс\s?24|Bitrix\s?24|amoCRM|МойСклад|SAP|Salesforce|PostgreSQL|Kubernetes|Docker|Python|React|TypeScript|Nginx)(?![\p{L}\d]))|(?<number>\b\d[\d\s.,–-]{0,10}\+?\s?(?:заяв\S*|клиент\S*|сотрудн\S*|employees?|%|₽|руб\.?|ISBN[\s\d-]+)?)/giu;

export function tokenizeInlineText(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    const matched = match[0];
    if (!matched) continue;
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), kind: 'text', offset: cursor });
    }
    const groups = match.groups ?? {};
    if (groups.inn) {
      segments.push({ text: matched, kind: 'inn', offset: start });
    } else if (groups.contact) {
      segments.push({ text: matched, kind: 'contact', offset: start });
    } else if (groups.url) {
      segments.push({ text: matched, kind: 'url', offset: start });
    } else if (groups.tech) {
      segments.push({ text: matched, kind: 'tech', offset: start });
    } else {
      segments.push({ text: matched, kind: 'number', offset: start });
    }
    cursor = start + matched.length;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), kind: 'text', offset: cursor });
  }
  return segments.length ? segments : [{ text, kind: 'text', offset: 0 }];
}

const PODELU_EDITORIAL_CSS = `
html, body {
  background: #fcfcfc !important;
  color: #101011 !important;
  margin: 0 !important;
  padding: 0 !important;
  font: 400 14px/1.62 "Onest Variable", "Golos Text", system-ui, -apple-system, sans-serif !important;
  scrollbar-width: none !important;
  overflow-x: hidden !important;
}
html::-webkit-scrollbar, body::-webkit-scrollbar { display: none !important; }
main {
  max-width: 760px !important;
  margin: 0 auto !important;
  padding: 24px 30px 60px !important;
}
h1 {
  font: 600 24px/1.18 "Onest Variable", "Golos Text", sans-serif !important;
  letter-spacing: -0.02em !important;
  color: #101011 !important;
  border-bottom: 1px solid #dddde3 !important;
  padding-bottom: 8px !important;
  margin: 0 0 12px !important;
}
h2, h3, h4 {
  font: 600 17px/1.3 "Onest Variable", "Golos Text", sans-serif !important;
  letter-spacing: -0.015em !important;
  color: #18171c !important;
  border-bottom: 1px solid #dddde3 !important;
  padding-bottom: 5px !important;
  margin: 18px 0 8px !important;
}
p, li, td, th { color: #2b2933 !important; }
ul { list-style: none !important; padding-left: 0 !important; }
li { position: relative !important; padding-left: 14px !important; margin: 4px 0 !important; }
li::before { content: "•"; color: #624dcc; position: absolute; left: 0; }
a {
  color: #4a36ac !important;
  text-decoration: underline 1px rgba(98, 77, 204, 0.35) !important;
  text-underline-offset: 2px !important;
}
a::after { content: " ↗"; font-size: 0.78em; opacity: 0.75; }
blockquote {
  border-left: 2px solid #624dcc !important;
  background: #faf9fc !important;
  padding: 8px 14px !important;
  margin: 10px 0 !important;
}
code {
  background: #f0edff !important;
  color: #4a36ac !important;
  border-radius: 6px !important;
  padding: 0 4px !important;
}
table { border-collapse: collapse !important; width: 100% !important; font-size: 12px !important; }
th, td { border: 1px solid #dddde3 !important; padding: 6px 9px !important; text-align: left !important; }
th { background: #efecfa !important; color: #4936af !important; font-weight: 600 !important; }
::selection { background: #d5cdfa !important; }
`;

const LIVE_MIRROR_HOST_CSS = `
/* Tilda block 360 waits for a script to reveal the page. Mirrors never run scripts. */
.t-body .t-records { opacity: 1 !important; visibility: visible !important; transition: none !important; }
html, body {
  scrollbar-width: none !important;
  overflow-x: hidden !important;
}
html::-webkit-scrollbar, body::-webkit-scrollbar { display: none !important; }
a, h1, h2, h3, h4, p, li, td, span { cursor: crosshair; }
`;

/*
 * Responsive media is capped to the mirror width, but decorative `<svg>` and Tilda Zero Block
 * art (`.t396`, `.tn-atom`) keep their authored size: at the virtual 1280px desktop layout a
 * `max-width:100%` rule flattened wide vector shapes into ellipses.
 */
const INSPECTION_CSS = `
img:not(.t396 *):not([class*="tn-"]),video{max-width:100%}
html,body{scroll-behavior:auto!important;overflow-x:hidden!important;overscroll-behavior:none!important}
.crawl-debug-target{outline:1px solid red!important}
p:hover, li:hover, h1:hover, h2:hover, h3:hover, h4:hover, td:hover {
  outline: 1px dashed rgba(98, 77, 204, 0.45); outline-offset: 2px; border-radius: 2px;
}
a[data-crawl-href] { cursor: pointer !important; }
a[data-podelu-external] { cursor: help !important; }
.crawl-spider-link-arm {
  outline: 2px solid #2858a5 !important; outline-offset: 2px;
  border-radius: 4px; background: rgba(40, 88, 165, 0.10) !important;
}
.crawl-spider-pinned {
  outline: 1px solid #624dcc !important; outline-offset: 2px;
  border-radius: 2px; background: rgba(98, 77, 204, 0.10) !important;
}
`;

const LIVE_MIRROR_DARK_FILTER_CSS = `
html {
  filter: invert(0.92) hue-rotate(180deg) contrast(1.04) !important;
  background: #f9f9f6 !important;
}
img, video, picture, svg, canvas {
  filter: invert(1) hue-rotate(180deg) !important;
}
`;

export function prepareMirrorSrcDoc(page: CrawlPreviewPage, darkHabitat: boolean): string {
  const raw = page.sanitizedHtml ?? '';
  if (!raw) return '';

  const isSynthesized = page.renderMode === 'synthesized_dom' || page.renderMode === 'brief_dom';
  const injectedCss =
    isSynthesized && !raw.includes('data-mirror-fallback-preview')
      ? PODELU_EDITORIAL_CSS
      : `${LIVE_MIRROR_HOST_CSS}${darkHabitat ? LIVE_MIRROR_DARK_FILTER_CSS : ''}`;

  const doc = new DOMParser().parseFromString(raw, 'text/html');
  if (![...doc.querySelectorAll('meta')].some((meta) => meta.name.toLowerCase() === 'viewport')) {
    const viewport = doc.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1';
    doc.head.append(viewport);
  }
  for (const anchor of doc.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href') ?? '';
    anchor.setAttribute('data-crawl-href', href);
    if (isExternalLink(href, page.url)) anchor.setAttribute('data-podelu-external', '');
    anchor.removeAttribute('href');
    anchor.setAttribute('role', 'link');
    anchor.setAttribute('tabindex', '0');
  }
  // Keep text visible during CDN font downloads, including Tilda's inline faces.
  for (const style of doc.querySelectorAll('style')) {
    const css = style.textContent;
    if (!css || !/@font-face/i.test(css)) continue;
    style.textContent = css.replace(
      /@font-face\s*\{([^{}]*)\}/gi,
      (_, rules: string) =>
        `@font-face{${rules.replace(/font-display\s*:[^;}]+;?/gi, '')};font-display:swap}`,
    );
  }
  // Prioritize the first screen. Long landing pages can contain hundreds of images.
  for (const [index, image] of Array.from(doc.querySelectorAll('img')).entries()) {
    image.setAttribute('decoding', 'async');
    if (index < 4) image.setAttribute('loading', 'eager');
    else if (!image.hasAttribute('loading')) image.setAttribute('loading', 'lazy');
  }
  const style = doc.createElement('style');
  style.setAttribute('data-crawler-host', '');
  style.textContent = injectedCss + INSPECTION_CSS;
  doc.head.append(style);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

// In a scriptless mirror a site's loading curtain can stay above the entire page.
// Inspect the rendered stack, including fixed positions set by a separate stylesheet.
export function revealMirrorContent(doc: Document) {
  const win = doc.defaultView;
  if (!win || !doc.elementsFromPoint) return;
  const { innerWidth: width, innerHeight: height } = win;
  const stack = doc.elementsFromPoint(width / 2, height / 2);
  for (const [index, element] of stack.entries()) {
    if (element === doc.body || element === doc.documentElement) break;
    if (win.getComputedStyle(element).position !== 'fixed') continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < width * 0.9 || rect.height < height * 0.9) continue;
    // Keep full-screen site layouts and navigation. Only discard a covering layer
    // when the mirror actually has a separate document underneath it.
    if (
      !stack
        .slice(index + 1)
        .some((other) => other !== element && !other.contains(element) && !element.contains(other))
    )
      continue;
    if (
      element instanceof win.HTMLElement &&
      // biome-ignore lint/performance/useDomNodeTextContent: inline CSS and hidden labels are not visible content.
      (!element.innerText.trim() || element.matches('[role="progressbar"],.preloader,.loader'))
    ) {
      element.style.setProperty('display', 'none', 'important');
    }
  }
}

function isRendered(element: Element) {
  if (element.checkVisibility) {
    return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  const win = element.ownerDocument.defaultView;
  if (!win) return true;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = win.getComputedStyle(node);
    if (style.opacity === '0' || style.visibility === 'hidden' || style.display === 'none')
      return false;
  }
  return true;
}

// Check the visible portion, not just the existence of markup. The rest of the
// document can load in parallel without blocking this shot.
export function mirrorHasContent(doc: Document) {
  const win = doc.defaultView;
  const { clientWidth: width, clientHeight: height } = doc.documentElement;
  if (!win || !width || !height) return true; // no layout while collapsed
  const area = (box: Box) =>
    Math.max(0, Math.min(width, box.x + box.width) - Math.max(0, box.x)) *
    Math.max(0, Math.min(height, box.y + box.height) - Math.max(0, box.y));
  let hasImage = false;
  for (const image of doc.querySelectorAll('img')) {
    const bounds = image.getBoundingClientRect();
    // A Tilda hero SVG has zero intrinsic height until it downloads. Its parent
    // records the intended height, so don't mistake it for a tracking pixel.
    const art = image.closest<HTMLElement>('.tn-elem');
    const expectedHeight = bounds.height || Number(art?.dataset.fieldHeightValue) || image.height;
    const visible = area({ x: bounds.x, y: bounds.y, width: bounds.width, height: expectedHeight });
    if (visible < width * height * 0.035) continue;
    if (!isRendered(image)) continue;
    const style = win.getComputedStyle(image);
    if (style.visibility === 'hidden' || (style.opacity && Number(style.opacity) < 0.15)) continue;
    if (!image.complete && image.loading === 'lazy') image.loading = 'eager';
    if (!image.complete || !image.naturalWidth) return false;
    hasImage = true;
  }
  if (hasImage) return true;
  for (const node of collectTextNodes(doc.body)) {
    const el = node.parentElement;
    if (!el || node.data.trim().length < 3) continue;
    const box = measureTextRange(doc, node, 0, node.length, 0, 0) ?? el.getBoundingClientRect();
    if (!area(box)) continue;
    if (!isRendered(el)) continue;
    return true;
  }
  return false;
}

function detectLightSurface(
  doc: Document,
  darkHabitat: boolean,
  renderMode?: CrawlPreviewPage['renderMode'],
): boolean {
  if (darkHabitat) return false;
  if (renderMode === 'synthesized_dom' || renderMode === 'brief_dom') {
    return true;
  }
  const win = doc.defaultView;
  if (!win || !doc.body) return true;
  const parseBg = (el: Element | null) => {
    if (!el) return null;
    const bg = win.getComputedStyle(el).backgroundColor;
    const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\s*\)/i.exec(bg);
    if (!m) return null;
    const a = m[4] === undefined ? 1 : Number(m[4]);
    if (a < 0.12) return null;
    return (Number(m[1]) * 0.299 + Number(m[2]) * 0.587 + Number(m[3]) * 0.114) / 255;
  };
  const lum = parseBg(doc.body) ?? parseBg(doc.documentElement) ?? 1;
  return lum > 0.4;
}

/** Layout width (CSS px) of a live-site mirror before it is scaled down to the stage. */
export const VIRTUAL_DESKTOP_WIDTH = 1280;
/** Narrower stages are phones: the mirror keeps its own 1:1 responsive layout. */
export const MIRROR_SCALE_MIN_STAGE_WIDTH = 520;

/**
 * Real sites render at a virtual desktop width of 1280px and are scaled to the stage.
 * Every `DomToken` keeps stage ("world") pixels, so a measured iframe rect is multiplied by
 * this scale on the way in and a stage scroll is divided by it on the way out.
 */
export function mirrorScaleFor(stageWidth: number, renderMode?: CrawlPreviewPage['renderMode']) {
  if (renderMode !== 'live_dom') return 1;
  if (stageWidth < MIRROR_SCALE_MIN_STAGE_WIDTH || stageWidth >= VIRTUAL_DESKTOP_WIDTH) return 1;
  return stageWidth / VIRTUAL_DESKTOP_WIDTH;
}

/** Converts a rect measured in iframe CSS px into a stage-space box. */
export function rectToBox(rect: DOMRect, scale: number, offsetX = 0, offsetY = 0): Box {
  return {
    x: rect.left * scale + offsetX,
    y: rect.top * scale + offsetY,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

function measureTextRange(
  doc: Document,
  node: Text,
  startOffset: number,
  endOffset: number,
  offsetX: number,
  offsetY: number,
  scale = 1,
): Box | null {
  try {
    if (typeof doc.createRange !== 'function') return null;
    const range = doc.createRange();
    range.setStart(node, Math.max(0, startOffset));
    range.setEnd(node, Math.min(node.data.length, endOffset));
    const rects = typeof range.getClientRects === 'function' ? range.getClientRects() : null;
    const rect =
      (rects && rects.length > 0 ? rects[0] : null) ??
      (typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null);
    if (rect && rect.width >= 3 && rect.height >= 4) {
      return rectToBox(rect, scale, offsetX, offsetY);
    }
  } catch {
    // Fallback to element box below
  }
  return null;
}

function measureElementBox(el: Element, offsetX: number, offsetY: number, scale = 1): Box | null {
  const rect = el.getBoundingClientRect();
  if (!rect || rect.width < 3 || rect.height < 4) return null;
  return rectToBox(rect, scale, offsetX, offsetY);
}

// The camera can scroll vertically only. Ignore hidden copies in drawers and
// responsive layouts, even when they have nonzero DOM rectangles.
function reachable(element: Element, box: Box, scale: number) {
  const width = element.ownerDocument.documentElement.clientWidth;
  return (
    box.x + box.width > 0 &&
    box.y + box.height > 0 &&
    (!width || box.x < width * scale) &&
    isRendered(element)
  );
}

export function findLinkTarget(
  content: Element | undefined,
  pageUrl: string,
  destination: string,
  offset: { x: number; y: number },
  clicked?: Element,
  scale = 1,
) {
  const key = resolveLink(destination, '');
  if (!key || !content) return undefined;
  const anchors = clicked ? [clicked] : Array.from(content.querySelectorAll(ANCHOR_SELECTOR));
  const expected = linkKey(key);
  return anchors
    .flatMap((element) => {
      const href = readAnchorHref(element);
      const resolved = href && !href.startsWith('#') && resolveLink(href, pageUrl);
      if (!resolved || linkKey(resolved) !== expected) return [];
      const box = measureElementBox(element, offset.x, offset.y, scale);
      return box && reachable(element, box, scale) ? [{ box, element }] : [];
    })
    .sort((a, b) => a.box.y - b.box.y)[0];
}

export function readClickedFragment(
  element: Element,
  point: { x: number; y: number },
  offset: { x: number; y: number },
  scale = 1,
) {
  const doc = element.ownerDocument;
  const whole = element.textContent ?? '';
  const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
  const caret = doc.caretPositionFromPoint?.(point.x, point.y);
  const caretRange = caret ? undefined : doc.caretRangeFromPoint?.(point.x, point.y);
  const node = caret?.offsetNode ?? caretRange?.startContainer;
  const nodeOffset = caret?.offset ?? caretRange?.startOffset ?? 0;
  let index = 0;
  if (node && element.contains(node)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let part = walker.nextNode(); part; part = walker.nextNode()) {
        if (part === node) {
          index += nodeOffset;
          break;
        }
        index += part.textContent?.length ?? 0;
      }
    } else {
      const prefix = doc.createRange();
      prefix.selectNodeContents(element);
      prefix.setEnd(node, nodeOffset);
      index = prefix.toString().length;
    }
  }
  // Only punctuation at a sentence boundary splits a fragment, so e-mail addresses
  // and decimal numbers stay intact.
  const boundaries = [...whole.matchAll(/[.!?]+(?=\s|$)/gu)].map(
    (match) => match.index + match[0].length,
  );
  let start = boundaries.findLast((end) => end <= index) ?? 0;
  let end = boundaries.find((end) => end > index) ?? whole.length;
  if (end - start > 140) {
    start = Math.max(start, index - 65);
    end = Math.min(end, start + 140);
    if (start > 0 && /\S/u.test(whole[start - 1] ?? '')) {
      const space = whole.indexOf(' ', start);
      if (space >= start && space < index) start = space + 1;
    }
    if (end < whole.length && /\S/u.test(whole[end] ?? '')) {
      const space = whole.lastIndexOf(' ', end);
      if (space > Math.max(index, start + 12)) end = space;
    }
  }
  const sentence = clean(whole.slice(start, end));
  const text = sentence.length >= 12 ? sentence : clean(whole).slice(0, 140);
  if (!text) return undefined;

  let box: Box | undefined;
  if (node && element.contains(node) && sentence === text) {
    const range = doc.createRange();
    const walker = doc.createTreeWalker(element, 4 /* NodeFilter.SHOW_TEXT */);
    let length = 0;
    let hasStart = false;
    for (let part = walker.nextNode(); part; part = walker.nextNode()) {
      const limit = length + (part.textContent?.length ?? 0);
      if (!hasStart && limit >= start) {
        range.setStart(part, start - length);
        hasStart = true;
      }
      if (hasStart && limit >= end) {
        range.setEnd(part, end - length);
        break;
      }
      length = limit;
    }
    const rects = Array.from(range.getClientRects?.() ?? []).filter((rect) => rect.width > 0);
    if (rects.length) {
      const x = Math.min(...rects.map((rect) => rect.left));
      const y = Math.min(...rects.map((rect) => rect.top));
      box = {
        x: x * scale + offset.x,
        y: y * scale + offset.y,
        width: (Math.max(...rects.map((rect) => rect.right)) - x) * scale,
        height: (Math.max(...rects.map((rect) => rect.bottom)) - y) * scale,
      };
    }
  }
  box ??= measureElementBox(element, offset.x, offset.y, scale) ?? {
    x: point.x * scale + offset.x,
    y: point.y * scale + offset.y,
    width: 4 * scale,
    height: 4 * scale,
  };
  const href = readAnchorHref(element);
  const kind = href ? 'link' : 'word';
  return {
    id: `fragment:${text}`,
    kind,
    href,
    text,
    element,
    evidenceIds: [],
    box,
    lineBox: box,
    beforeText: '',
    afterText: '',
    accent: 'coral',
  } satisfies DomToken;
}

function splitContext(
  fullText: string,
  start: number,
  end: number,
): { before: string; after: string } {
  const cleanBefore = fullText.slice(Math.max(0, start - 56), start).replace(/\s+/g, ' ');
  const cleanAfter = fullText.slice(end, Math.min(fullText.length, end + 64)).replace(/\s+/g, ' ');
  return { before: cleanBefore, after: cleanAfter };
}

function findFirstTextNode(el: Element): Text | null {
  const doc = el.ownerDocument;
  if (typeof doc.createTreeWalker === 'function') {
    const walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
    for (let current = walker.nextNode(); current; current = walker.nextNode()) {
      if ((current.textContent ?? '').trim().length > 0) return current as Text;
    }
  }
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 3 && (child.textContent ?? '').trim().length > 0) {
      return child as Text;
    }
  }
  return null;
}

function collectTextNodes(root: Element): Text[] {
  const result: Text[] = [];
  const doc = root.ownerDocument;
  if (typeof doc.createTreeWalker !== 'function') return result;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (
    let current = walker.nextNode();
    current && result.length < 400;
    current = walker.nextNode()
  ) {
    const parent = current.parentElement;
    if (!parent) continue;
    const tag = parent.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript') continue;
    if ((current.textContent ?? '').trim().length >= 2) {
      result.push(current as Text);
    }
  }
  return result;
}

function buildBaselines(tokens: readonly DomToken[]): number[] {
  const raw = tokens.map((t) => Math.round(t.lineBox.y + t.lineBox.height));
  raw.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const y of raw) {
    const prev = unique.at(-1);
    if (prev === undefined || y - prev > 6) unique.push(y);
  }
  return unique;
}

export function localBox(box: Box, zoom: number) {
  return { x: box.x / zoom, y: box.y / zoom, width: box.width / zoom, height: box.height / zoom };
}

// Profile verification never accepts a prefix, an element rectangle or a substitute heading.
export function matchEvidenceRanges(
  doc: Document,
  evidence: readonly CrawlEvidenceItem[],
  {
    strict = true,
    root = doc.body,
    zoom = 1,
    /** Mirror scale of a live `<iframe>`: 1 for in-page (fallback) documents. */
    scale = 1,
    offsetX,
    offsetY,
  }: {
    strict?: boolean;
    root?: HTMLElement;
    zoom?: number;
    scale?: number;
    offsetX?: number;
    offsetY?: number;
  } = {},
) {
  // The origin is the mirror's scroll position, converted to stage pixels.
  offsetX ??= (doc.defaultView?.scrollX ?? 0) * scale;
  offsetY ??= (doc.defaultView?.scrollY ?? 0) * scale;
  const debug = new URLSearchParams(window.location.search).get('crawlerDebug') === '1';
  const byEvidenceId = new Map<string, DomToken>();
  if (!root) return byEvidenceId;
  const textNodes = collectTextNodes(root);

  // 1. Match each CrawlEvidenceItem to an exact inline Range inside the live DOM
  for (const fact of evidence) {
    const needle = fact.value.trim();
    if (!needle) continue;
    const lowerNeedle = needle.toLowerCase();
    const phone = !strict && /^(?:\+7|8)\d{10}$/.test(needle) ? needle.slice(-10) : undefined;
    const shortNeedle = lowerNeedle.length > 36 ? lowerNeedle.slice(0, 36).trim() : lowerNeedle;
    let matchedToken: DomToken | undefined;

    for (const textNode of textNodes) {
      const content = textNode.data;
      const lower = content.toLowerCase();
      let idx = lower.indexOf(lowerNeedle);
      let matchLen = needle.length;
      if (idx < 0 && phone) {
        const match = Array.from(
          content.matchAll(/(?<!\d)(?:\+7|8)(?:[\s()–-]*\d){10}(?!\d)/g),
        ).find(([value]) => value.replace(/\D/g, '').slice(-10) === phone);
        if (match) {
          idx = match.index;
          matchLen = match[0].length;
        }
      }
      if (!strict && idx < 0 && shortNeedle.length >= 4) {
        idx = lower.indexOf(shortNeedle);
        matchLen = shortNeedle.length;
      }
      if (idx < 0) continue;

      const parent = textNode.parentElement;
      const wordBox =
        measureTextRange(doc, textNode, idx, idx + matchLen, offsetX, offsetY, scale) ??
        (!strict && parent ? measureElementBox(parent, offsetX, offsetY, scale) : null);
      if (!wordBox || (parent && !reachable(parent, wordBox, scale))) continue;

      const parentBox = parent ? measureElementBox(parent, offsetX, offsetY, scale) : null;
      const lineBox: Box = {
        x: parentBox ? Math.min(parentBox.x, wordBox.x) : wordBox.x,
        y: wordBox.y,
        width: parentBox ? Math.max(parentBox.width, wordBox.width) : wordBox.width,
        height: wordBox.height,
      };
      const ctx = splitContext(content, idx, idx + matchLen);
      matchedToken = {
        id: `ev-${fact.id}`,
        blockId: fact.blockId,
        evidenceIds: [fact.id],
        kind: 'evidence',
        element: parent ?? undefined,
        region: parent ? regionFor(parent) : undefined,
        primary: Boolean(parent?.closest('h1')),

        text: content.slice(idx, idx + matchLen).trim() || needle,
        box: localBox(wordBox, zoom),
        lineBox: localBox(lineBox, zoom),
        beforeText: ctx.before,
        afterText: ctx.after,

        accent: 'coral',
      };
      break;
    }

    if (matchedToken) {
      if (debug) matchedToken.element?.classList.add('crawl-debug-target');
      byEvidenceId.set(fact.id, matchedToken);
    }
  }

  return byEvidenceId;
}

/**
 * Measures inline word-level, number/INN/software-level, and link-level DOM tokens
 * inside an `<iframe sandbox="allow-same-origin" srcDoc>` document via `Range.getClientRects()`.
 */
export function scanIframeDocument(
  doc: Document,
  page: CrawlPreviewPage,
  evidence: readonly CrawlEvidenceItem[],
  darkHabitat: boolean,
  /** Stage pixels per iframe CSS pixel when the mirror is scaled to a virtual desktop width. */
  scale = 1,
): ScannedDocument {
  const win = doc.defaultView;
  const offsetX = (win?.scrollX ?? 0) * scale;
  const offsetY = (win?.scrollY ?? 0) * scale;
  const body = doc.body;
  const isLightSurface = detectLightSurface(doc, darkHabitat, page.renderMode);
  const docHeight =
    Math.max(body?.scrollHeight ?? 0, doc.documentElement?.scrollHeight ?? 0, 420) * scale;

  const tokens: DomToken[] = [];
  const byBlockId = new Map<string, DomToken>();
  const byEvidenceId = new Map<string, DomToken>();
  const seenKeys = new Set<string>();

  if (!body) {
    return { tokens, byBlockId, byEvidenceId, baselines: [], docHeight, isLightSurface };
  }

  const pushToken = (token: DomToken) => {
    const key = `${Math.round(token.box.x / 6)}:${Math.round(token.box.y / 6)}:${token.text.slice(0, 18)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    tokens.push(token);
  };

  for (const [id, token] of matchEvidenceRanges(doc, evidence, { strict: false, scale })) {
    pushToken(token);
    byEvidenceId.set(id, token);
    if (token.blockId) byBlockId.set(token.blockId, token);
  }

  // 2. Scan real DOM elements: links, headings, paragraphs, list items, table cells
  const elements = Array.from(
    body.querySelectorAll(
      'a[href], a[data-crawl-href], h1, h2, h3, h4, li, p, td, th, .tn-atom[field^="tn_text_"]',
    ),
  ).slice(0, 180);

  for (const el of elements) {
    if (tokens.length >= 84) break;
    const tag = el.tagName.toLowerCase();
    const rawText = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (rawText.length < 2) continue;

    const elBox = measureElementBox(el, offsetX, offsetY, scale);
    if (!elBox || elBox.y > docHeight + 80 || !reachable(el, elBox, scale)) continue;

    if (tag === 'a') {
      const rawHref = readAnchorHref(el);
      const resolvedHref = rawHref?.startsWith('#')
        ? rawHref
        : rawHref && resolveLink(rawHref, page.url)?.href;
      const firstText = findFirstTextNode(el);
      const wordBox =
        (firstText
          ? measureTextRange(
              doc,
              firstText,
              0,
              Math.min(firstText.data.length, 48),
              offsetX,
              offsetY,
              scale,
            )
          : null) ?? elBox;
      const parentText = (el.parentElement?.textContent ?? rawText).replace(/\s+/g, ' ').trim();
      const idx = parentText.indexOf(rawText);
      const ctx =
        idx >= 0 ? splitContext(parentText, idx, idx + rawText.length) : { before: '', after: '' };
      pushToken({
        id: `link-${tokens.length}`,
        evidenceIds: [],
        kind: 'link',
        region: regionFor(el),
        element: el,
        text: rawText.slice(0, 64),
        href: resolvedHref,
        box: wordBox,
        lineBox: {
          x: elBox.x,
          y: wordBox.y,
          width: Math.max(elBox.width, wordBox.width),
          height: wordBox.height,
        },
        beforeText: ctx.before,
        afterText: ctx.after,

        accent: 'violet',
      });
      continue;
    }

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const firstText = findFirstTextNode(el);
      const wordBox =
        (firstText
          ? measureTextRange(
              doc,
              firstText,
              0,
              Math.min(firstText.data.length, 42),
              offsetX,
              offsetY,
              scale,
            )
          : null) ?? elBox;
      pushToken({
        id: `hdg-${tokens.length}`,
        evidenceIds: [],
        kind: 'heading',
        region: regionFor(el),
        primary: tag === 'h1',
        element: el,
        text: rawText.slice(0, 72),
        box: wordBox,
        lineBox: elBox,
        beforeText: '',
        afterText: '',

        accent: 'cyan',
      });
      continue;
    }

    // Inline word/number/INN/tech token extraction inside paragraphs/list items/cells
    const firstText = findFirstTextNode(el);
    if (!firstText) continue;
    let foundPattern = false;
    for (const match of firstText.data.matchAll(WORD_SCAN_PATTERN)) {
      const matched = match[0]?.trim();
      const start = match.index ?? 0;
      if (!matched || matched.length < 2) continue;
      const wordBox = measureTextRange(
        doc,
        firstText,
        start,
        start + match[0].length,
        offsetX,
        offsetY,
        scale,
      );
      if (!wordBox) continue;
      const groups = match.groups ?? {};
      const kind: DomToken['kind'] = groups.inn
        ? 'inn'
        : groups.contact
          ? 'contact'
          : groups.tech
            ? 'tech'
            : 'number';
      const ctx = splitContext(firstText.data, start, start + match[0].length);
      pushToken({
        id: `tok-${tokens.length}`,
        evidenceIds: [],
        kind,
        region: regionFor(el),
        element: el,
        text: matched.slice(0, 48),
        box: wordBox,
        lineBox: {
          x: elBox.x,
          y: wordBox.y,
          width: Math.max(elBox.width, wordBox.width),
          height: wordBox.height,
        },
        beforeText: ctx.before,
        afterText: ctx.after,

        accent: kind === 'inn' || kind === 'tech' ? 'coral' : 'cyan',
      });
      foundPattern = true;
      break;
    }

    if (!foundPattern && tokens.length < 48 && rawText.length >= 12) {
      // Pick one salient word from the sentence via Range.getClientRects
      const wordMatch = /[\p{L}\d]{5,}/u.exec(firstText.data);
      const start = wordMatch?.index ?? 0;
      const word = wordMatch?.[0] ?? rawText.slice(0, 24);
      const wordBox =
        measureTextRange(doc, firstText, start, start + word.length, offsetX, offsetY, scale) ??
        elBox;
      const ctx = splitContext(firstText.data, start, start + word.length);
      pushToken({
        id: `word-${tokens.length}`,
        evidenceIds: [],
        kind: 'word',
        region: regionFor(el),
        element: el,
        text: word.slice(0, 40),
        box: wordBox,
        lineBox: {
          x: elBox.x,
          y: wordBox.y,
          width: Math.max(elBox.width, wordBox.width),
          height: wordBox.height,
        },
        beforeText: ctx.before,
        afterText: ctx.after,

        accent: 'cyan',
      });
    }
  }

  // Fallback binding for any evidence item that didn't directly text-match inside sanitizedHtml
  for (const fact of evidence) {
    if (byEvidenceId.has(fact.id)) continue;
    const fallbackToken = tokens.find((t) => t.kind === 'heading') ?? tokens[0];
    if (fallbackToken) {
      fallbackToken.evidenceIds.push(fact.id);
      byEvidenceId.set(fact.id, fallbackToken);
      byBlockId.set(fact.blockId, fallbackToken);
    }
  }

  return {
    tokens,
    byBlockId,
    byEvidenceId,
    baselines: buildBaselines(tokens),
    docHeight,
    isLightSurface,
  };
}

/**
 * Measures inline tokenized spans and blocks inside the fallback dark Wikipedia-style DOM.
 */
export function scanFallbackArticle(
  scroller: HTMLElement,
  content: HTMLElement,
  evidence: readonly CrawlEvidenceItem[],
  zoom = 1,
): ScannedDocument {
  const view = scroller.getBoundingClientRect();
  const offsetX = -view.left;
  const offsetY = -view.top + scroller.scrollTop * zoom;
  const tokens: DomToken[] = [];
  const byBlockId = new Map<string, DomToken>();
  const byEvidenceId = new Map<string, DomToken>();

  const evidenceByBlock = new Map<string, CrawlEvidenceItem[]>();
  for (const fact of evidence) {
    const list = evidenceByBlock.get(fact.blockId) ?? [];
    list.push(fact);
    evidenceByBlock.set(fact.blockId, list);
  }

  for (const blockEl of Array.from(content.querySelectorAll<HTMLElement>('[data-crawl-id]'))) {
    const blockId = blockEl.dataset.crawlId;
    if (!blockId) continue;
    const blockBox = measureElementBox(blockEl, offsetX, offsetY);
    if (!blockBox) continue;

    const facts = evidenceByBlock.get(blockId) ?? [];
    const blockKind = blockEl.dataset.kind ?? 'paragraph';
    const fullText = (blockEl.textContent ?? '').replace(/\s+/g, ' ').trim();
    const inlineTarget = blockEl.querySelector<HTMLElement>('[data-token]');
    const inlineBox = inlineTarget ? measureElementBox(inlineTarget, offsetX, offsetY) : null;
    const targetBox = inlineBox ?? blockBox;

    const primaryFact = facts[0];
    const tokenText = (inlineTarget?.textContent ?? fullText).trim();
    const idx = fullText.indexOf(tokenText);
    const ctx =
      idx >= 0 ? splitContext(fullText, idx, idx + tokenText.length) : { before: '', after: '' };

    const token: DomToken = {
      id: `blk-${blockId}`,
      blockId,
      evidenceIds: facts.map((f) => f.id),
      kind: primaryFact
        ? 'evidence'
        : blockKind === 'nav' || blockKind === 'link'
          ? 'link'
          : blockKind === 'hero' || blockKind === 'heading'
            ? 'heading'
            : 'word',
      region: regionFor(blockEl),
      primary: blockKind === 'hero',
      element: blockEl,
      text: tokenText.slice(0, 72),
      href: blockEl.dataset.crawlHref,
      box: localBox(targetBox, zoom),
      lineBox: localBox(blockBox, zoom),
      beforeText: ctx.before,
      afterText: ctx.after,

      accent: primaryFact
        ? 'coral'
        : blockKind === 'nav' || blockKind === 'link'
          ? 'violet'
          : 'cyan',
    };

    tokens.push(token);
    byBlockId.set(blockId, token);
    for (const fact of facts) {
      byEvidenceId.set(fact.id, token);
    }
  }

  return {
    tokens,
    byBlockId,
    byEvidenceId,
    baselines: buildBaselines(tokens),
    docHeight: Math.max(scroller.scrollHeight, scroller.clientHeight, 360),
    isLightSurface: true,
  };
}

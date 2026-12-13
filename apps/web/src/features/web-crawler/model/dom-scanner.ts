import type { CrawlEvidenceItem, CrawlFieldKey, CrawlPreviewPage } from '@app/shared';
import type { Box } from './crawler-canvas';

export type InlineTokenKind = 'text' | 'inn' | 'tech' | 'number' | 'contact' | 'url' | 'evidence';

export interface InlineSegment {
  text: string;
  kind: InlineTokenKind;
  offset: number;
  tagLabel?: string;
}

export interface DomToken {
  id: string;
  blockId?: string;
  evidenceIds: string[];
  kind: 'evidence' | 'link' | 'heading' | 'inn' | 'tech' | 'number' | 'contact' | 'word';
  tagLabel: string;
  text: string;
  href?: string;
  box: Box;
  lineBox: Box;
  beforeText: string;
  afterText: string;
  lineNumber: number;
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

export const FIELD_CHIP_LABELS: Record<CrawlFieldKey, string> = {
  company: 'КОМП',
  industry: 'ОТРАСЛЬ',
  services: 'УСЛУГИ',
  software: 'СТЕК',
  scale: 'МАСШТ',
  contacts: 'ТЕЛ',
};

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
      segments.push({ text: matched, kind: 'inn', offset: start, tagLabel: 'ИНН' });
    } else if (groups.contact) {
      segments.push({ text: matched, kind: 'contact', offset: start, tagLabel: 'ТЕЛ' });
    } else if (groups.url) {
      segments.push({ text: matched, kind: 'url', offset: start, tagLabel: 'LINK' });
    } else if (groups.tech) {
      segments.push({ text: matched, kind: 'tech', offset: start, tagLabel: 'СТЕК' });
    } else {
      segments.push({ text: matched, kind: 'number', offset: start, tagLabel: 'NUM' });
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
  cursor: crosshair !important;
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
html, body {
  scrollbar-width: none !important;
  overflow-x: hidden !important;
}
html::-webkit-scrollbar, body::-webkit-scrollbar { display: none !important; }
a, h1, h2, h3, h4, p, li, td, span { cursor: crosshair; }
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
  const injectedCss = isSynthesized
    ? PODELU_EDITORIAL_CSS
    : `${LIVE_MIRROR_HOST_CSS}${darkHabitat ? LIVE_MIRROR_DARK_FILTER_CSS : ''}`;

  const styleTag = `<style data-crawler-host>${injectedCss}</style>`;
  if (/<\/head>/i.test(raw)) {
    return raw.replace(/<\/head>/i, `${styleTag}</head>`);
  }
  if (/<body\b/i.test(raw)) {
    return raw.replace(/<body\b/i, `${styleTag}<body`);
  }
  return `${styleTag}${raw}`;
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

function measureTextRange(
  doc: Document,
  node: Text,
  startOffset: number,
  endOffset: number,
  offsetX: number,
  offsetY: number,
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
      return {
        x: rect.left + offsetX,
        y: rect.top + offsetY,
        width: rect.width,
        height: rect.height,
      };
    }
  } catch {
    // Fallback to element box below
  }
  return null;
}

function measureElementBox(el: Element, offsetX: number, offsetY: number): Box | null {
  const rect = el.getBoundingClientRect();
  if (!rect || rect.width < 3 || rect.height < 4) return null;
  return {
    x: rect.left + offsetX,
    y: rect.top + offsetY,
    width: rect.width,
    height: rect.height,
  };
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

/**
 * Measures inline word-level, number/INN/software-level, and link-level DOM tokens
 * inside an `<iframe sandbox="allow-same-origin" srcDoc>` document via `Range.getClientRects()`.
 */
export function scanIframeDocument(
  doc: Document,
  page: CrawlPreviewPage,
  evidence: readonly CrawlEvidenceItem[],
  darkHabitat: boolean,
): ScannedDocument {
  const win = doc.defaultView;
  const offsetX = win?.scrollX ?? 0;
  const offsetY = win?.scrollY ?? 0;
  const body = doc.body;
  const isLightSurface = detectLightSurface(doc, darkHabitat, page.renderMode);
  const docHeight = Math.max(body?.scrollHeight ?? 0, doc.documentElement?.scrollHeight ?? 0, 420);

  const tokens: DomToken[] = [];
  const byBlockId = new Map<string, DomToken>();
  const byEvidenceId = new Map<string, DomToken>();
  const seenKeys = new Set<string>();
  let lineCounter = 1;

  if (!body) {
    return { tokens, byBlockId, byEvidenceId, baselines: [], docHeight, isLightSurface };
  }

  const pushToken = (token: DomToken) => {
    const key = `${Math.round(token.box.x / 6)}:${Math.round(token.box.y / 6)}:${token.text.slice(0, 18)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    tokens.push(token);
  };

  const textNodes = collectTextNodes(body);

  // 1. Match each CrawlEvidenceItem to an exact inline Range inside the live DOM
  for (const fact of evidence) {
    const needle = fact.value.trim();
    if (!needle) continue;
    const lowerNeedle = needle.toLowerCase();
    const shortNeedle = lowerNeedle.length > 36 ? lowerNeedle.slice(0, 36).trim() : lowerNeedle;
    let matchedToken: DomToken | undefined;

    for (const textNode of textNodes) {
      const content = textNode.data;
      const lower = content.toLowerCase();
      let idx = lower.indexOf(lowerNeedle);
      let matchLen = needle.length;
      if (idx < 0 && shortNeedle.length >= 4) {
        idx = lower.indexOf(shortNeedle);
        matchLen = shortNeedle.length;
      }
      if (idx < 0) continue;

      const parent = textNode.parentElement;
      const wordBox =
        measureTextRange(doc, textNode, idx, idx + matchLen, offsetX, offsetY) ??
        (parent ? measureElementBox(parent, offsetX, offsetY) : null);
      if (!wordBox) continue;

      const parentBox = parent ? measureElementBox(parent, offsetX, offsetY) : null;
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
        tagLabel: FIELD_CHIP_LABELS[fact.fieldKey] ?? fact.label.toUpperCase().slice(0, 8),
        text: content.slice(idx, idx + matchLen).trim() || needle,
        box: wordBox,
        lineBox,
        beforeText: ctx.before,
        afterText: ctx.after,
        lineNumber: lineCounter++,
        accent: 'coral',
      };
      break;
    }

    if (matchedToken) {
      pushToken(matchedToken);
      byEvidenceId.set(fact.id, matchedToken);
      byBlockId.set(fact.blockId, matchedToken);
    }
  }

  // 2. Scan real DOM elements: links, headings, paragraphs, list items, table cells
  const elements = Array.from(
    body.querySelectorAll('a[href], h1, h2, h3, h4, li, p, td, th'),
  ).slice(0, 180);

  for (const el of elements) {
    if (tokens.length >= 84) break;
    const tag = el.tagName.toLowerCase();
    const rawText = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (rawText.length < 2) continue;

    const elBox = measureElementBox(el, offsetX, offsetY);
    if (!elBox || elBox.y > docHeight + 80) continue;

    if (tag === 'a') {
      const rawHref = el.getAttribute('href')?.trim();
      let resolvedHref: string | undefined;
      if (rawHref && !rawHref.startsWith('#') && !/^javascript:/i.test(rawHref)) {
        try {
          const parsed = new URL(rawHref, page.url || undefined);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            resolvedHref = parsed.href;
          }
        } catch {
          // Ignore invalid href
        }
      }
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
        tagLabel: 'LINK',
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
        lineNumber: lineCounter++,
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
            )
          : null) ?? elBox;
      pushToken({
        id: `hdg-${tokens.length}`,
        evidenceIds: [],
        kind: 'heading',
        tagLabel: tag.toUpperCase(),
        text: rawText.slice(0, 72),
        box: wordBox,
        lineBox: elBox,
        beforeText: '',
        afterText: '',
        lineNumber: lineCounter++,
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
      const tagLabel =
        kind === 'inn' ? 'ИНН' : kind === 'contact' ? 'ТЕЛ' : kind === 'tech' ? 'СТЕК' : 'NUM';
      const ctx = splitContext(firstText.data, start, start + match[0].length);
      pushToken({
        id: `tok-${tokens.length}`,
        evidenceIds: [],
        kind,
        tagLabel,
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
        lineNumber: lineCounter++,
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
        measureTextRange(doc, firstText, start, start + word.length, offsetX, offsetY) ?? elBox;
      const ctx = splitContext(firstText.data, start, start + word.length);
      pushToken({
        id: `word-${tokens.length}`,
        evidenceIds: [],
        kind: 'word',
        tagLabel: 'TXT',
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
        lineNumber: lineCounter++,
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
): ScannedDocument {
  const view = scroller.getBoundingClientRect();
  const offsetX = -view.left;
  const offsetY = -view.top + scroller.scrollTop;
  const tokens: DomToken[] = [];
  const byBlockId = new Map<string, DomToken>();
  const byEvidenceId = new Map<string, DomToken>();
  let lineCounter = 1;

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
    const tagLabel = primaryFact
      ? (FIELD_CHIP_LABELS[primaryFact.fieldKey] ?? primaryFact.label.toUpperCase().slice(0, 8))
      : inlineTarget?.dataset.tagLabel ||
        (blockKind === 'hero'
          ? 'H1'
          : blockKind === 'heading'
            ? 'H2'
            : blockKind === 'nav' || blockKind === 'link'
              ? 'LINK'
              : blockKind === 'service'
                ? 'УСЛУГИ'
                : blockKind === 'stack'
                  ? 'СТЕК'
                  : blockKind === 'contact'
                    ? 'ТЕЛ'
                    : 'TXT');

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
      tagLabel,
      text: tokenText.slice(0, 72),
      href: blockEl.dataset.crawlHref,
      box: targetBox,
      lineBox: blockBox,
      beforeText: ctx.before,
      afterText: ctx.after,
      lineNumber: lineCounter++,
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

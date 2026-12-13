import { createHash } from 'node:crypto';
import {
  CRAWL_FIELD_LABELS,
  type CrawlBrief,
  type CrawlEvidenceItem,
  type CrawlFieldKey,
  type CrawlPreviewBlock,
  type CrawlPreviewPage,
  type CrawlRenderMode,
} from '@app/shared';

type Block = Omit<CrawlPreviewBlock, 'id'>;
const MAX_BLOCKS = 24;
const TEXT_LIMIT = 240;
const SOFTWARE =
  /(?<![\p{L}\d])(?:1[СC](?::[\p{L}\d-]+)?|Битрикс\s?24|Bitrix\s?24|amoCRM|МойСклад|SAP|Salesforce)(?![\p{L}\d])/giu;
const SCALE = /\d[\d\s–—-]{0,12}\+?\s+(?:сотрудник(?:ов|а)?|employees?)(?!\p{L})/giu;
const CONTACT =
  /[\w.+-]+@[\w.-]+\.[a-zа-я]{2,}|(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/gi;

const ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
  laquo: '«',
  raquo: '»',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  reg: '®',
  colon: ':',
  Tab: '\t',
  NewLine: '\n',
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]*);/gi, (original, entity: string) => {
    if (!entity.startsWith('#'))
      return Object.hasOwn(ENTITIES, entity) ? (ENTITIES[entity] ?? original) : original;
    const number =
      entity[1]?.toLowerCase() === 'x'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : '�';
  });
}

function plain(value: string, limit = TEXT_LIMIT): string {
  return value
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit)
    .trimEnd();
}

function toBlock(
  text: string,
  kind: Block['kind'],
  label?: string,
  fieldKey?: CrawlFieldKey,
): Block {
  return { text: plain(text), kind, label, fieldKey };
}

function publicLink(raw: string, source: URL): string | undefined {
  try {
    const url = new URL(raw, source);
    if (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
    )
      return url.href;
  } catch {
    // Unparseable attributes have no link target.
  }
}

function withIds(blocks: Block[], source: string): CrawlPreviewBlock[] {
  const occurrences = new Map<string, number>();
  return blocks
    .filter(({ text }) => text)
    .slice(0, MAX_BLOCKS)
    .map((block) => {
      const key = JSON.stringify([source, block.kind, block.text, block.href, block.label]);
      const number = occurrences.get(key) ?? 0;
      occurrences.set(key, number + 1);
      const hash = createHash('sha256')
        .update(key)
        .update(String(number))
        .digest('hex')
        .slice(0, 20);
      return { ...block, id: `crawl-${hash}` };
    });
}

function addJsonLd(raw: string, blocks: Block[]): void {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return;
  }
  const pending = [decoded];
  for (let i = 0; i < pending.length && i < 64 && blocks.length < 12; i++) {
    const value = pending[i];
    if (!value || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      pending.push(...value.slice(0, 16));
      continue;
    }
    const record = value as Record<string, unknown>;
    pending.push(record['@graph'], record.publisher, record.provider, record.contactPoint);
    const rawType = record['@type'];
    const type = Array.isArray(rawType)
      ? rawType.filter((item): item is string => typeof item === 'string').join(' ')
      : typeof rawType === 'string'
        ? rawType
        : '';
    const organization = /Organization|LocalBusiness|Corporation|Store|Company/i.test(type);
    const service = /Service|Product/i.test(type);
    const employeeCount = record.numberOfEmployees;
    const values: [unknown, CrawlFieldKey, string][] = [
      [organization ? (record.legalName ?? record.name) : null, 'company', 'JSON-LD · Компания'],
      [service ? record.name : null, 'services', 'JSON-LD · Услуги'],
      [record.industry, 'industry', 'JSON-LD · Отрасль'],
      [record.email ?? record.telephone, 'contacts', 'JSON-LD · Контакты'],
      [
        typeof employeeCount === 'object' && employeeCount
          ? (employeeCount as Record<string, unknown>).value
          : employeeCount,
        'scale',
        'JSON-LD · Масштаб',
      ],
    ];
    for (const [field, key, label] of values) {
      if (typeof field === 'string' || typeof field === 'number') {
        blocks.push(toBlock(String(field), 'jsonld', label, key));
      }
    }
    if ((organization || service) && typeof record.description === 'string') {
      blocks.push(toBlock(record.description, 'jsonld', 'JSON-LD · Описание'));
    }
  }
}

const ELEMENT =
  /<!--(?:[\s\S]*?(?:--!?>|$))|<![^>]*>|<\/?[a-z][\w:-]*(?:"[^"]*"|'[^']*'|[^<>"'])*>|[^<]+|</gi;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=`<>]+)))?/g;
const VOID = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(' '),
);
const RAW = new Set('script style iframe noscript textarea xmp noembed'.split(' '));
const HIDDEN = new Set('template svg math object select button form'.split(' '));
const TEXT_TAGS = new Set(['title', 'h1', 'h2', 'h3', 'h4', 'p', 'a', 'li', 'address']);
const SERVICE_HINT = /services?|uslugi|products?|solutions?|услуг|решени|продукт/i;

interface Node {
  tag: string;
  text: string;
  hidden: boolean;
  inNav: boolean;
  inFooter: boolean;
  inServices: boolean;
  href?: string;
}

export function extractCrawlPreview(
  html: string,
  source: URL,
): {
  page: CrawlPreviewPage;
  evidence: CrawlEvidenceItem[];
} {
  const content: Block[] = [];
  const metadata: Block[] = [];
  const nodes: Node[] = [];
  let title = '';
  let themeHint: CrawlPreviewPage['themeHint'];
  let metaDescription = '';
  let usefulText = false;
  const tokens = new RegExp(ELEMENT);

  function close() {
    const node = nodes.pop();
    if (!node || node.hidden) return;
    const parent = nodes.at(-1);
    if (parent) parent.text = (parent.text + node.text).slice(0, 1400);
    const text = plain(decodeEntities(node.text));
    if (!text) return;
    if (node.tag === 'title') {
      title ||= text;
      return;
    }
    if (!TEXT_TAGS.has(node.tag) || content.length >= 72) return;

    const isHeading = /^h[1-4]$/.test(node.tag);
    if (node.tag === 'a') {
      const isContact = /^(?:mailto|tel):/i.test(node.href ?? '');
      const href = node.href ? publicLink(node.href, source) : undefined;
      if (isContact) {
        const value = plain((node.href ?? '').replace(/^(?:mailto|tel):/i, '').split('?')[0] ?? '');
        if (value && metadata.length < 16)
          metadata.push(toBlock(value, 'contact', 'Контакты', 'contacts'));
      }
      if (href)
        content.push({
          ...toBlock(text, node.inNav ? 'nav' : 'link', node.inFooter ? 'Подвал' : undefined),
          href,
        });
    } else if (node.tag === 'address') {
      usefulText = true;
      content.push(toBlock(text, 'contact', 'Адрес', 'contacts'));
    } else if (node.tag === 'h1') {
      usefulText = true;
      content.push(toBlock(text, 'hero', 'H1'));
    } else if (isHeading || node.tag !== 'li' || node.inServices) {
      const service = node.inServices && (isHeading || node.tag === 'li');
      const sectionName =
        /^(?:наши )?(?:услуги|решения|продукты|services|solutions|products)$/i.test(text);
      usefulText = true;
      content.push(
        toBlock(
          text,
          service ? 'service' : isHeading ? 'heading' : 'paragraph',
          isHeading ? node.tag.toUpperCase() : undefined,
          service && !sectionName ? 'services' : undefined,
        ),
      );
    }

    if (metadata.length < 16) {
      const signals = [...new Set(text.match(SOFTWARE))].slice(0, 4);
      if (signals.length)
        metadata.push(toBlock(signals.join(' · '), 'stack', 'Упоминания на сайте', 'software'));
      const scale = text.match(SCALE)?.[0];
      if (scale) metadata.push(toBlock(scale, 'jsonld', 'Команда', 'scale'));
      const industry = /^(?:отрасль|industry)\s*[:—]\s*(.{2,120})$/iu.exec(text)?.[1];
      if (industry) metadata.push(toBlock(industry, 'jsonld', 'Отрасль на сайте', 'industry'));
      const contact = text.match(CONTACT)?.[0];
      if (contact) metadata.push(toBlock(contact, 'contact', 'Контакты', 'contacts'));
    }
  }

  for (let match = tokens.exec(html); match; match = tokens.exec(html)) {
    const token = match[0];
    const top = nodes.at(-1);
    if (token === '<' || !token.startsWith('<')) {
      if (top && !top.hidden) top.text = (top.text + token).slice(0, 1400);
      continue;
    }
    const tagMatch = /^<(\/?)([a-z][\w:-]*)/i.exec(token);
    if (!tagMatch?.[2]) continue;
    const tag = tagMatch[2].toLowerCase();
    if (tagMatch[1]) {
      const index = nodes.findLastIndex((node) => node.tag === tag);
      if (index >= 0) while (nodes.length > index) close();
      continue;
    }
    const attrs = new Map<string, string>();
    for (const attr of token.slice(tagMatch[0].length, -1).matchAll(ATTRIBUTE)) {
      const key = attr[1]?.toLowerCase();
      if (key && !attrs.has(key))
        attrs.set(key, decodeEntities(attr[2] ?? attr[3] ?? attr[4] ?? ''));
    }
    const hidden =
      Boolean(top?.hidden) ||
      attrs.has('hidden') ||
      attrs.get('aria-hidden') === 'true' ||
      /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attrs.get('style') ?? '');
    if (RAW.has(tag)) {
      const end = new RegExp(`</${tag}\\s*>`, 'gi');
      end.lastIndex = tokens.lastIndex;
      const closing = end.exec(html);
      if (
        !hidden &&
        tag === 'script' &&
        attrs.get('type')?.trim().toLowerCase() === 'application/ld+json' &&
        metadata.length < 12
      ) {
        addJsonLd(html.slice(tokens.lastIndex, closing?.index), metadata);
      }
      tokens.lastIndex = closing ? end.lastIndex : html.length;
      continue;
    }
    if (tag === 'meta' && !hidden) {
      const key = (attrs.get('property') ?? attrs.get('name'))?.toLowerCase();
      const value = attrs.get('content') ?? '';
      if (key === 'og:site_name' && metadata.length < 12)
        metadata.push(toBlock(value, 'jsonld', 'Название сайта', 'company'));
      if (key === 'description' || key === 'og:description') metaDescription ||= plain(value);
      if (key === 'color-scheme' && /^\s*(dark|light)\b/i.test(value)) {
        themeHint = /^\s*dark/i.test(value) ? 'dark' : 'light';
      }
    }
    if (tag === 'br' && top && !top.hidden && top.text.length < 1400) top.text += ' ';
    if (VOID.has(tag)) continue;

    if (top?.tag === tag && (tag === 'p' || tag === 'li' || tag === 'a')) close();
    if (nodes.length >= 128) break;
    const parent = nodes.at(-1);
    nodes.push({
      tag,
      text: '',
      hidden: hidden || HIDDEN.has(tag),
      inNav: tag === 'nav' || attrs.get('role') === 'navigation' || Boolean(parent?.inNav),
      inFooter: tag === 'footer' || Boolean(parent?.inFooter),
      inServices:
        Boolean(parent?.inServices) ||
        SERVICE_HINT.test([source.pathname, attrs.get('id'), attrs.get('class')].join(' ')),
      href: attrs.get('href')?.trim(),
    });
  }
  while (nodes.length) close();

  const distinct = (blocks: Block[]) => [
    ...new Map(
      blocks
        .filter(({ text }) => text)
        .map((block) => [JSON.stringify([block.kind, block.text, block.href]), block]),
    ).values(),
  ];
  if (metaDescription && !content.some(({ kind }) => kind === 'paragraph')) {
    const heroIndex = content.findIndex(({ kind }) => kind === 'hero');
    content.splice(heroIndex + 1, 0, toBlock(metaDescription, 'paragraph', 'Описание страницы'));
  }
  const distinctMetadata = distinct(metadata);
  const primaryFacts = new Map(
    distinctMetadata
      .filter(({ fieldKey }) => fieldKey)
      .reverse()
      .map((block) => [block.fieldKey, block] as const),
  );
  const facts = distinctMetadata.filter((block) => primaryFacts.get(block.fieldKey) === block);
  facts.push(
    ...distinctMetadata.filter((block) => !facts.includes(block)).slice(0, 8 - facts.length),
  );
  // Reserve space for content and evidence even when the site has a very large menu.
  const isBlockedTitle =
    /^(?:just a moment[.!… ]*|access denied|attention required!?|forbidden|доступ запрещ[её]н)$/i.test(
      title,
    );
  const navigation = distinct(content.filter(({ kind }) => kind === 'nav')).slice(0, 4);
  const body = distinct(content.filter(({ kind }) => kind !== 'nav'));
  const hero =
    body.find(({ kind }) => kind === 'hero') ??
    (!isBlockedTitle && title && !usefulText && !metaDescription
      ? toBlock(title, 'hero')
      : undefined);
  const blocks = withIds(
    [
      ...navigation,
      ...(hero ? [hero] : []),
      ...body
        .filter((block) => block !== hero)
        .slice(0, MAX_BLOCKS - navigation.length - facts.length - Number(Boolean(hero))),
      ...facts,
    ],
    source.href,
  );
  const page: CrawlPreviewPage = {
    url: source.href.slice(0, 2048),
    path: source.pathname.slice(0, 2048),
    host: source.host.slice(0, 255),
    title: title || hero?.text || source.hostname,
    protocol: source.protocol === 'https:' ? 'https' : 'http',
    blocks,
    themeHint,
    status:
      !isBlockedTitle &&
      (usefulText ||
        Boolean(metaDescription) ||
        Boolean(title) ||
        blocks.some(({ fieldKey }) => fieldKey === 'company'))
        ? 'ok'
        : 'blocked',
  };
  return {
    page,
    evidence: blocks.flatMap(({ id, text, kind, fieldKey }) =>
      fieldKey
        ? [
            {
              id: `fact-${id}`,
              fieldKey,
              label: CRAWL_FIELD_LABELS[fieldKey],
              value: text,
              blockId: id,
              pagePath: page.path,
              confidence: kind === 'jsonld' || kind === 'contact' ? 0.9 : 0.75,
            },
          ]
        : [],
    ),
  };
}

/** Maximum size of one sanitized DOM mirror document (contract allows 300 000). */
export const MAX_MIRROR_HTML_CHARS = 260_000;
const MAX_MIRROR_CSS_CHARS = 150_000;
const MAX_MIRROR_STYLESHEETS = 4;
const MIN_LIVE_DOM_TEXT_CHARS = 60;

const MIRROR_HELPER_CSS = 'a{cursor:pointer}';

// Elements whose content is either executable, framed, or replaced wholesale.
const MIRROR_BLOCKED_TAGS = new Set(
  'script iframe frame frameset object embed applet noscript'.split(' '),
);
// Blocked elements that carry parseable markup/text until their closing tag.
const MIRROR_RAW_CONTENT_TAGS = new Set([
  'script',
  'iframe',
  'noscript',
  'object',
  'applet',
  'frameset',
]);
const MIRROR_DROPPED_ATTRIBUTES = new Set(
  'srcdoc nonce integrity ping formaction autoplay'.split(' '),
);
const MIRROR_URL_ATTRIBUTES = new Set(
  'href src poster action data cite background longdesc xlink:href'.split(' '),
);
const MIRROR_FORM_DROPPED_ATTRIBUTES = new Set(['action', 'method', 'target', 'enctype', 'name']);
const MIRROR_SYNTHESIZED_CSS =
  'body{font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:24px;max-width:920px;color:#111;background:#fff}h1{font-size:28px;line-height:1.25;margin:0 0 12px}h2{font-size:18px;margin:24px 0 8px}p{margin:0 0 12px}ul{margin:0 0 12px;padding-left:22px}li{margin:4px 0}a{color:#0b62d6}table{border-collapse:collapse;margin:0 0 12px}th,td{border:1px solid #d5d5d5;padding:6px 10px;text-align:left;vertical-align:top}th{background:#f4f4f4;white-space:nowrap}';

export interface SanitizedDomMirror {
  sanitizedHtml: string;
  renderMode: Extract<CrawlRenderMode, 'live_dom' | 'synthesized_dom'>;
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function parsePageUrl(pageUrl: string): URL | null {
  try {
    return new URL(pageUrl);
  } catch {
    return null;
  }
}

function hasUnsafeUrlScheme(value: string): boolean {
  const normalized = value.toLowerCase();
  const colon = normalized.indexOf(':');
  if (colon < 0) return false;
  // Browsers ignore embedded whitespace inside a scheme (`java\tscript:`).
  const scheme = normalized.slice(0, colon).replace(/\s+/g, '');
  if (scheme === 'javascript' || scheme === 'vbscript') return true;
  if (scheme !== 'data') return false;
  const payload = normalized.slice(colon + 1).trimStart();
  return payload.startsWith('text/html') || payload.startsWith('application/');
}

function resolveMirrorUrl(
  rawValue: string,
  baseHref: string,
  allowInlineData: boolean,
): string | null {
  const value = rawValue.trim();
  if (!value) return '';
  if (hasUnsafeUrlScheme(value)) return null;
  if (value.startsWith('#')) return value;
  if (/^(?:mailto|tel):/i.test(value)) return value;
  try {
    const resolved = new URL(value, baseHref || undefined);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      resolved.username = '';
      resolved.password = '';
      return resolved.href;
    }
    if (allowInlineData && resolved.protocol === 'data:') return value;
    return null;
  } catch {
    return null;
  }
}

function readAttributes(rawTag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  const nameMatch = /^<\/?[a-z][\w:-]*/i.exec(rawTag);
  const body = rawTag.slice(nameMatch?.[0].length ?? 0, rawTag.endsWith('>') ? -1 : undefined);
  for (const match of body.matchAll(ATTRIBUTE)) {
    const name = match[1]?.toLowerCase();
    if (name && !attributes.has(name)) {
      attributes.set(name, decodeEntities(match[2] ?? match[3] ?? match[4] ?? ''));
    }
  }
  return attributes;
}

function readLinkRel(attributes: Map<string, string>): string[] {
  return (attributes.get('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
}

function isMirrorStylesheetLink(attributes: Map<string, string>): boolean {
  const rel = readLinkRel(attributes);
  return rel.includes('stylesheet') && !rel.includes('alternate');
}

/** Absolute, SSRF-safe stylesheet URLs in document order (max 4). */
export function extractStylesheetHrefs(rawHtml: string, pageUrl: string | URL): string[] {
  const baseHref = typeof pageUrl === 'string' ? pageUrl : pageUrl.href;
  const hrefs: string[] = [];
  for (const match of rawHtml.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = readAttributes(match[0]);
    if (!isMirrorStylesheetLink(attributes)) continue;
    const href = attributes.get('href');
    const resolved = href ? resolveMirrorUrl(href, baseHref, true) : null;
    if (resolved && /^https?:\/\//i.test(resolved)) hrefs.push(resolved);
    if (hrefs.length >= MAX_MIRROR_STYLESHEETS) break;
  }
  return hrefs;
}

/**
 * Rewrites relative `url(...)` references against the CSS file's own URL and
 * drops `@import` statements so a stylesheet becomes self-contained.
 */
export function rewriteCssUrls(css: string, baseHref: string): string {
  const withoutImports = css.replace(/@import[^;{}]*(?:;|$)/gi, '');
  return withoutImports.replace(
    /url\(\s*(?:(["'])([\s\S]*?)\1|([^)]*))\s*\)/gi,
    (original, quote: string | undefined, quoted: string | undefined, bare: string | undefined) => {
      const raw = (quoted ?? bare ?? '').trim();
      if (!raw || raw.startsWith('#') || /^(?:data|blob|about|chrome):/i.test(raw)) return original;
      const resolved = resolveMirrorUrl(raw, baseHref, false);
      if (!resolved) return '';
      return quote ? `url(${quote}${resolved}${quote})` : `url(${resolved})`;
    },
  );
}

function sanitizeMirrorCssBlock(css: string, budget: number): string {
  const cleaned = css.replace(/@import[^;{}]*(?:;|$)/gi, '').replace(/<\/style/gi, '<\\/style');
  return cleaned.slice(0, Math.max(0, budget));
}

function resolveMirrorSrcset(rawValue: string, baseHref: string): string | null {
  if (hasUnsafeUrlScheme(rawValue)) return null;
  if (!rawValue.trim() || /data:/i.test(rawValue)) return rawValue;
  const candidates: string[] = [];
  for (const candidate of rawValue.split(',')) {
    const parts = candidate.trim().split(/\s+/);
    const url = parts.shift();
    if (!url) continue;
    const resolved = resolveMirrorUrl(url, baseHref, true);
    if (!resolved) continue;
    candidates.push([resolved, ...parts].join(' '));
  }
  return candidates.length ? candidates.join(', ') : null;
}

function sanitizeMirrorAttributes(
  tag: string,
  attributes: Map<string, string>,
  baseHref: string,
): string {
  const parts: string[] = [];
  const isAnchor = tag === 'a';
  for (const [name, rawValue] of attributes) {
    const lower = name.toLowerCase();
    if (lower.startsWith('on')) continue;
    if (MIRROR_DROPPED_ATTRIBUTES.has(lower)) continue;
    if (tag === 'form' && MIRROR_FORM_DROPPED_ATTRIBUTES.has(lower)) continue;
    if (isAnchor && (lower === 'target' || lower === 'download')) continue;
    if (lower === 'srcset' || lower === 'imagesrcset') {
      const resolved = resolveMirrorSrcset(rawValue, baseHref);
      if (resolved === null) continue;
      parts.push(`${lower}="${escapeHtmlAttribute(resolved)}"`);
      continue;
    }
    if (MIRROR_URL_ATTRIBUTES.has(lower)) {
      const allowInlineData = lower === 'src' || lower === 'poster' || lower === 'data';
      const resolved = resolveMirrorUrl(rawValue, baseHref, allowInlineData);
      if (resolved === null) continue;
      parts.push(`${lower}="${escapeHtmlAttribute(resolved)}"`);
      continue;
    }
    if (lower === 'style') {
      const rewritten = rewriteCssUrls(rawValue, baseHref).trim();
      if (rewritten) parts.push(`style="${escapeHtmlAttribute(rewritten)}"`);
      continue;
    }
    parts.push(`${lower}="${escapeHtmlAttribute(rawValue)}"`);
  }
  if (isAnchor && parts.some((part) => part.startsWith('href="http'))) {
    if (!parts.some((part) => part.startsWith('rel='))) {
      parts.push('rel="noreferrer noopener"');
    }
  }
  return parts.length ? ` ${parts.join(' ')}` : '';
}

function skipMirrorElement(rawHtml: string, tag: string, tokens: RegExp): void {
  if (!MIRROR_RAW_CONTENT_TAGS.has(tag)) return;
  const closing = new RegExp(`</${tag}\\s*>`, 'gi');
  closing.lastIndex = tokens.lastIndex;
  const match = closing.exec(rawHtml);
  tokens.lastIndex = match ? match.index + match[0].length : rawHtml.length;
}

function readMirrorRawContent(rawHtml: string, tag: string, tokens: RegExp): string | null {
  const closing = new RegExp(`</${tag}\\s*>`, 'gi');
  closing.lastIndex = tokens.lastIndex;
  const match = closing.exec(rawHtml);
  if (!match) return null;
  const content = rawHtml.slice(tokens.lastIndex, match.index);
  tokens.lastIndex = match.index + match[0].length;
  return content;
}

function injectMirrorHead(html: string, baseHref: string): string {
  const extras = `${
    baseHref ? `<base href="${escapeHtmlAttribute(baseHref)}">` : ''
  }<style data-mirror-helper>${MIRROR_HELPER_CSS}</style>`;
  const insertAt = (index: number, value: string) =>
    `${html.slice(0, index)}${value}${html.slice(index)}`;

  const head = /<head\b[^>]*>/i.exec(html);
  if (head) return insertAt(head.index + head[0].length, extras);
  const htmlOpen = /<html\b[^>]*>/i.exec(html);
  if (htmlOpen) return insertAt(htmlOpen.index + htmlOpen[0].length, `<head>${extras}</head>`);
  const bodyOpen = /<body\b[^>]*>/i.exec(html);
  if (bodyOpen) return `<html><head>${extras}</head>${html}</html>`;
  return `<html><head>${extras}</head><body>${html}</body></html>`;
}

function clipMirrorHtml(html: string, limit: number): string {
  if (html.length <= limit) return html;
  const cut = html.lastIndexOf('>', limit);
  return `${html.slice(0, cut > 0 ? cut + 1 : limit)}\n<!-- mirrored-dom-truncated -->`;
}

function countVisibleMirrorTextChars(html: string): number {
  const body = /<body\b/i.exec(html);
  const content = body ? html.slice(body.index) : html;
  return decodeEntities(
    content
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  ).replace(/\s+/g, '').length;
}

function buildSynthesizedDomMirror(rawHtml: string, baseUrl: URL | null, baseHref: string): string {
  const sourceUrl = baseUrl ?? new URL('https://mirror.invalid/');
  const { page } = extractCrawlPreview(rawHtml, sourceUrl);
  const description = page.blocks.find((block) => block.kind === 'paragraph')?.text;
  const sections = page.blocks.filter(
    (block) => block.kind === 'heading' || block.kind === 'service',
  );
  const links = page.blocks.filter((block) => block.href);
  const facts = page.blocks.filter(
    (block) => block.kind === 'jsonld' || block.kind === 'stack' || block.kind === 'contact',
  );

  const parts: string[] = [`<h1>${escapeHtmlText(page.title)}</h1>`];
  if (description && description !== page.title) {
    parts.push(`<p>${escapeHtmlText(description)}</p>`);
  }
  if (sections.length) {
    parts.push('<h2>Разделы страницы</h2>');
    parts.push(
      `<ul>${sections
        .slice(0, 12)
        .map(({ text }) => `<li>${escapeHtmlText(text)}</li>`)
        .join('')}</ul>`,
    );
  }
  if (links.length) {
    parts.push('<h2>Ссылки сайта</h2>');
    parts.push(
      `<ul>${links
        .slice(0, 18)
        .map(
          ({ text, href }) =>
            `<li><a href="${escapeHtmlAttribute(href ?? page.url)}" rel="noreferrer noopener">${escapeHtmlText(text)}</a></li>`,
        )
        .join('')}</ul>`,
    );
  }
  if (facts.length) {
    parts.push('<h2>Метаданные страницы</h2>');
    parts.push(
      `<table><tbody>${facts
        .slice(0, 12)
        .map(
          ({ text, label }) =>
            `<tr><th>${escapeHtmlText(label ?? 'Сведения')}</th><td>${escapeHtmlText(text)}</td></tr>`,
        )
        .join('')}</tbody></table>`,
    );
  }
  if (page.url) {
    parts.push(
      `<p>Источник: <a href="${escapeHtmlAttribute(page.url)}" rel="noreferrer noopener">${escapeHtmlText(page.host)}</a></p>`,
    );
  }
  let body = parts.join('\n');
  if (countVisibleMirrorTextChars(body) < MIN_LIVE_DOM_TEXT_CHARS) {
    body += `\n<p>${escapeHtmlText(`Зеркало страницы ${page.host || sourceUrl.hostname}: ${page.title}`)}</p>`;
  }

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">${
    baseHref ? `<base href="${escapeHtmlAttribute(baseHref)}">` : ''
  }<title>${escapeHtmlText(page.title)}</title><style>${MIRROR_SYNTHESIZED_CSS}</style></head><body><main data-mirror-synthesized>${body}</main></body></html>`;
}

function buildBriefDomMirror(
  title: string,
  blocks: CrawlPreviewBlock[],
  website?: URL | null,
): string {
  const body: string[] = [`<h1>${escapeHtmlText(title)}</h1>`];
  let list: string[] = [];
  const flushList = () => {
    if (!list.length) return;
    body.push(`<ul>${list.join('')}</ul>`);
    list = [];
  };

  for (const block of blocks) {
    if (block.kind === 'hero') continue;
    const text = escapeHtmlText(block.text);
    const label = block.label
      ? `<span class="mirror-label">${escapeHtmlText(block.label)}: </span>`
      : '';
    if (block.kind === 'heading') {
      flushList();
      body.push(`<h2>${text}</h2>`);
    } else if (block.kind === 'paragraph') {
      flushList();
      body.push(`<p>${label}${text}</p>`);
    } else if (block.href) {
      list.push(
        `<li>${label}<a href="${escapeHtmlAttribute(block.href)}" rel="noreferrer noopener">${text}</a></li>`,
      );
    } else {
      list.push(`<li>${label}${text}</li>`);
    }
  }
  flushList();

  const host = website?.host;
  body.push(
    `<p>${escapeHtmlText(
      `Источник: описание задачи заказчика${host ? ` (${host})` : ''} и приложенное техническое задание.`,
    )}</p>`,
  );

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtmlText(title)}</title><style>${MIRROR_SYNTHESIZED_CSS}.mirror-label{font-weight:600}</style></head><body><main data-mirror-brief>${body.join('\n')}</main></body></html>`;
}

/**
 * Builds a safe, high-fidelity HTML+CSS mirror of a fetched page for rendering in
 * `<iframe sandbox="allow-same-origin" srcdoc={sanitizedHtml}>`.
 *
 * Defense in depth on top of the sandbox: scripts/frames/objects and all inline
 * event handlers are removed, active URL schemes are neutralized, CSP/refresh
 * meta tags and author `<base>` tags are dropped, relative asset URLs are made
 * absolute against the page URL, and fetched stylesheets are inlined.
 */
export function buildSanitizedDomMirror(
  rawHtml: string,
  pageUrl: string,
  inlinedCssBlocks?: ReadonlyArray<string | undefined>,
): SanitizedDomMirror {
  const baseUrl = parsePageUrl(pageUrl);
  const baseHref = baseUrl?.href ?? '';
  const output: string[] = [];
  const tokens = new RegExp(ELEMENT);
  // Keyed by absolute href so stripped `<noscript>`/`<base>` markup cannot
  // shift which fetched stylesheet is inlined into which `<link>` position.
  const inlinedCssByHref = new Map<string, string>();
  if (inlinedCssBlocks?.length) {
    extractStylesheetHrefs(rawHtml, baseHref || pageUrl).forEach((href, index) => {
      const css = inlinedCssBlocks[index];
      if (css?.trim()) inlinedCssByHref.set(href, css);
    });
  }
  let cssBudget = MAX_MIRROR_CSS_CHARS;

  for (let match = tokens.exec(rawHtml); match; match = tokens.exec(rawHtml)) {
    const token = match[0];
    if (!token.startsWith('<')) {
      output.push(token);
      continue;
    }
    if (token.startsWith('<!--') || token.startsWith('<!')) continue;
    if (token === '<') {
      output.push('&lt;');
      continue;
    }

    const tagMatch = /^<(\/?)([a-z][\w:-]*)/i.exec(token);
    if (!tagMatch?.[2]) continue;
    const closing = Boolean(tagMatch[1]);
    const tag = tagMatch[2].toLowerCase();

    if (closing) {
      if (MIRROR_BLOCKED_TAGS.has(tag) || tag === 'base') continue;
      output.push(`</${tag}>`);
      continue;
    }

    if (tag === 'base') continue;

    if (MIRROR_BLOCKED_TAGS.has(tag)) {
      skipMirrorElement(rawHtml, tag, tokens);
      continue;
    }

    const attributes = readAttributes(token);

    if (tag === 'meta') {
      if (attributes.has('http-equiv')) continue;
      output.push(`<meta${sanitizeMirrorAttributes(tag, attributes, baseHref)}>`);
      continue;
    }

    if (tag === 'link') {
      const media = attributes.get('media');
      const mediaAttribute = media ? ` media="${escapeHtmlAttribute(media)}"` : '';
      if (isMirrorStylesheetLink(attributes)) {
        const href = attributes.get('href');
        const resolved = href ? resolveMirrorUrl(href, baseHref, true) : null;
        if (!resolved || !/^https?:\/\//i.test(resolved)) continue;
        const css = inlinedCssByHref.get(resolved);
        if (css && cssBudget > 0) {
          const block = sanitizeMirrorCssBlock(css, cssBudget);
          cssBudget -= block.length;
          output.push(`<style data-mirrored-css${mediaAttribute}>${block}</style>`);
          continue;
        }
        output.push(
          `<link rel="stylesheet" href="${escapeHtmlAttribute(resolved)}"${mediaAttribute}>`,
        );
        continue;
      }
      const rel = readLinkRel(attributes);
      const iconHref = attributes.get('href');
      const resolvedIcon = iconHref ? resolveMirrorUrl(iconHref, baseHref, true) : null;
      if (
        !resolvedIcon ||
        !(rel.includes('icon') || rel.includes('mask-icon') || rel.includes('shortcut'))
      ) {
        continue;
      }
      output.push(
        `<link rel="${rel.filter((item) => item !== 'alternate').join(' ') || 'icon'}" href="${escapeHtmlAttribute(resolvedIcon)}">`,
      );
      continue;
    }

    if (tag === 'style') {
      const rawCss = readMirrorRawContent(rawHtml, tag, tokens);
      if (rawCss === null || cssBudget <= 0) continue;
      const block = sanitizeMirrorCssBlock(rewriteCssUrls(rawCss, baseHref), cssBudget);
      cssBudget -= block.length;
      output.push(`<style${sanitizeMirrorAttributes(tag, attributes, baseHref)}>${block}</style>`);
      continue;
    }

    output.push(`<${tag}${sanitizeMirrorAttributes(tag, attributes, baseHref)}>`);
  }

  const document = clipMirrorHtml(
    `<!doctype html>\n${injectMirrorHead(output.join(''), baseHref)}`,
    MAX_MIRROR_HTML_CHARS,
  );

  if (countVisibleMirrorTextChars(document) >= MIN_LIVE_DOM_TEXT_CHARS) {
    return { sanitizedHtml: document, renderMode: 'live_dom' };
  }
  return {
    sanitizedHtml: buildSynthesizedDomMirror(rawHtml, baseUrl, baseHref),
    renderMode: 'synthesized_dom',
  };
}

export interface SearchPreviewResultItem {
  title: string;
  url: string;
  snippet: string;
}

export function buildSearchResultsPreviewPage(
  query: string,
  results: readonly SearchPreviewResultItem[],
): CrawlPreviewPage {
  const first = results[0];
  let firstUrl: URL | null = null;
  if (first?.url) {
    try {
      firstUrl = new URL(first.url);
    } catch {
      firstUrl = null;
    }
  }

  const cleanQuery = plain(query, 120) || 'Поиск компании';
  const title = plain(`Веб-поиск: ${cleanQuery}`, 255);
  const rawBlocks: Block[] = [toBlock(title, 'hero', 'Веб-поиск')];
  for (const item of results.slice(0, 6)) {
    let itemHost = '';
    try {
      itemHost = new URL(item.url).host;
    } catch {
      itemHost = '';
    }
    const href = firstUrl ? publicLink(item.url, firstUrl) : undefined;
    if (item.title) {
      rawBlocks.push({
        ...toBlock(item.title, href ? 'link' : 'heading', itemHost || 'Источник'),
        ...(href ? { href } : {}),
      });
    }
    if (item.snippet) {
      rawBlocks.push(toBlock(item.snippet, 'paragraph'));
    }
  }

  const blocks = withIds(rawBlocks, firstUrl?.href ?? 'https://search.local/');
  const itemsHtml = results
    .slice(0, 6)
    .map((item) => {
      let host = item.url;
      try {
        host = new URL(item.url).host;
      } catch {
        // Keep raw url fallback when unparseable.
      }
      const safeHref = escapeHtmlAttribute(item.url);
      const safeTitle = escapeHtmlText(plain(item.title || host, 200));
      const safeHost = escapeHtmlText(host);
      const safeSnippet = item.snippet ? `<p>${escapeHtmlText(plain(item.snippet, 300))}</p>` : '';
      return `<article><h2><a href="${safeHref}" rel="noreferrer noopener">${safeTitle}</a></h2><p class="mirror-label">${safeHost}</p>${safeSnippet}</article>`;
    })
    .join('\n');

  const sanitizedHtml = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtmlText(title)}</title><style>${MIRROR_SYNTHESIZED_CSS}.mirror-label{font-weight:600;color:#475569;font-size:13px;margin:0 0 6px}article{margin:0 0 18px;padding-bottom:14px;border-bottom:1px solid #e5e7eb}</style></head><body><main data-mirror-synthesized><h1>${escapeHtmlText(title)}</h1>${itemsHtml}</main></body></html>`;

  return {
    url: (firstUrl?.href ?? '').slice(0, 2048),
    path: (firstUrl?.pathname || '/search').slice(0, 2048),
    host: (firstUrl?.host || 'web-search').slice(0, 255),
    title,
    protocol: firstUrl?.protocol === 'http:' ? 'http' : 'https',
    blocks,
    themeHint: 'light',
    status: 'ok',
    sanitizedHtml,
    renderMode: 'synthesized_dom',
  };
}

export function buildBriefFallbackPreview(
  brief: CrawlBrief,
  website?: URL | null,
): CrawlPreviewPage {
  const title = 'Ваш запрос';
  const blocks = withIds(
    [
      toBlock(title, 'hero'),
      ...[...(brief.problem?.match(/.{1,240}(?:\s|$)|.{1,240}/gu) ?? [])]
        .slice(0, 4)
        .map((text, index) => toBlock(text, 'paragraph', index === 0 ? 'Задача' : undefined)),
      toBlock(brief.businessHint ?? '', 'paragraph', 'О компании'),
      toBlock(brief.document?.filename ?? '', 'heading', 'Техническое задание'),
      toBlock(brief.document?.excerpt ?? '', 'paragraph', 'Фрагмент ТЗ'),
    ],
    'brief',
  );
  return {
    url: '',
    path: '/brief',
    host: website?.host.slice(0, 255) ?? '',
    title,
    protocol: 'brief',
    blocks,
    themeHint: 'dark',
    status: 'fallback',
    sanitizedHtml: buildBriefDomMirror(title, blocks, website),
    renderMode: 'brief_dom',
  };
}

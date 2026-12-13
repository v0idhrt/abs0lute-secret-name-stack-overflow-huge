import { createHash } from 'node:crypto';
import {
  CRAWL_FIELD_LABELS,
  type CrawlBrief,
  type CrawlEvidenceItem,
  type CrawlFieldKey,
  type CrawlPreviewBlock,
  type CrawlPreviewPage,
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
  const navigation = distinct(content.filter(({ kind }) => kind === 'nav')).slice(0, 4);
  const body = distinct(content.filter(({ kind }) => kind !== 'nav'));
  const hero = body.find(({ kind }) => kind === 'hero');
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
      !/^(?:just a moment[.!… ]*|access denied|attention required!?|forbidden|доступ запрещ[её]н)$/i.test(
        title,
      ) &&
      (usefulText || metaDescription || blocks.some(({ fieldKey }) => fieldKey === 'company'))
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
  };
}

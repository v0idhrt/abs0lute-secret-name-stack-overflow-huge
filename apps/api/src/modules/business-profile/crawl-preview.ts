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
const MAX_FACT_BLOCKS = 10;
const TEXT_LIMIT = 240;
const SOFTWARE =
  /(?<![\p{L}\d])(?:1[СC](?::[\p{L}\d-]+)?|Битрикс\s?24|Bitrix\s?24|amoCRM|Мой\s?Склад|Retail\s?CRM|PlanFix|ПланФикс|Мегаплан|Megaplan|SAP|Salesforce|PostgreSQL|React|Python|ERP|WMS|CRM|API|Telegram[\s-]?бот|СБИС|Контур|ЭДО)(?![\p{L}\d])/giu;
const SCALE_PATTERNS: readonly RegExp[] = [
  /\d[\d\s–—-]{0,12}\+?\s*(?:сотрудник(?:ов|а)?|специалист(?:ов|а)?|employees?)(?!\p{L})/giu,
  /(?:более|свыше|больше)\s+\d[\d\s]{0,9}\+?\s*(?:клиент(?:ов|а)?|заказ(?:ов|а)?|заявок|проектов|компаний|партн[её]ров)(?!\p{L})/giu,
  /\d{1,2}\+?\s*(?:лет|год(?:а|ов)?)\s+(?:на\s+рынке|опыта|работы)(?!\p{L})/giu,
  /\b24\s*\/\s*7\b/iu,
  /по\s+всей\s+России/iu,
];
const CONTACT =
  /[\w.+-]+@[\w.-]+\.[a-zа-я]{2,}|(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/giu;
const LEGAL_ID = /(?:ИНН|ОГРН|ОГРНИП|КПП)\s*[:№]?\s*\d{9,15}/giu;
const CITY =
  /(?:г\.\s*)?(?:Москв[\p{L}]*|Санкт-Петербург[\p{L}]*|Екатеринбург[\p{L}]*|Новосибирск[\p{L}]*|Казан[\p{L}]*|Нижн[\p{L}]+\s+Новгород[\p{L}]*|Краснодар[\p{L}]*|Ростов-на-Дону|Самар[\p{L}]*|Челябинск[\p{L}]*|Уф[\p{L}]*|Перм[\p{L}]*|Воронеж[\p{L}]*|Красноярск[\p{L}]*|Волгоград[\p{L}]*)/iu;
const INDUSTRY_HINTS: readonly { label: string; pattern: RegExp }[] = [
  { label: 'Логистика и склад', pattern: /логистик|фулфилмент|\bсклад|3pl/iu },
  { label: 'Ритейл и e-commerce', pattern: /ритейл|интернет-магазин|e-?commerce|маркетплейс/iu },
  { label: 'Производство', pattern: /производств|промышленн|\bзавод/iu },
  { label: 'Строительство', pattern: /строительств|строймонтаж|стройподряд/iu },
  { label: 'Недвижимость', pattern: /недвижимост|девелопмент/iu },
  { label: 'Медицина', pattern: /медицин|клиник|стоматолог|здравоохранен/iu },
  { label: 'Образование', pattern: /образован|обучени|edtech/iu },
  { label: 'Финтех', pattern: /финтех|финансов\p{L}*\s+технологи|платежн\p{L}*\s+сервис/iu },
  {
    label: 'ИТ и разработка ПО',
    pattern:
      /разработк\p{L}*\s+по|ит-интегратор|it-интегратор|системн\p{L}*\s+интегратор|software|saas/iu,
  },
  { label: 'Маркетинг', pattern: /маркетинг|рекламн\p{L}*\s+агентств/iu },
  { label: 'Юридические услуги', pattern: /юриспруденц|юридическ|юрист/iu },
  { label: 'Общепит и HoReCa', pattern: /общепит|horeca|ho\.?re\.?ca|ресторан/iu },
];

const BUSINESS_SECTION_SLUG =
  /about|company|o-kompanii|services|uslugi|products|solutions|resheniya|catalog|katalog|cases|kejsy|portfolio|projects|pricing|prices|tarify|contacts|kontakty|team|komanda|clients|industry|platform|features|услуг|продукт|решени|каталог|компани|контакт|о-нас/iu;
const BUSINESS_SECTION_TEXT =
  /о\s+компании|о\s+нас|услуг|продукт|решени|каталог|направлени|кейс|проект|тариф|цен[ыа]|контакт|\babout\b|\bcompany\b|\bservices?\b|\bproducts?\b|\bsolutions?\b|\bcatalog\b|\bcases?\b|\bportfolio\b|\bpricing\b|\bcontacts?\b|\bteam\b|\bclients?\b/i;

function decodeUrlPath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** True when an internal link path or its visible anchor text names a business section. */
export function isBusinessSectionLink(href: string | undefined, text = ''): boolean {
  if (href) {
    try {
      if (BUSINESS_SECTION_SLUG.test(decodeUrlPath(new URL(href, 'https://link.invalid').pathname)))
        return true;
    } catch {
      if (BUSINESS_SECTION_SLUG.test(decodeUrlPath(href))) return true;
    }
  }
  return BUSINESS_SECTION_TEXT.test(text);
}

function isInternalSectionLink(href: string, text: string, source: URL): boolean {
  try {
    if (new URL(href).host !== source.host) return false;
  } catch {
    return false;
  }
  return isBusinessSectionLink(href, text);
}

function matchScale(text: string): string | undefined {
  const matches: string[] = [];
  for (const pattern of SCALE_PATTERNS) {
    for (const match of text.match(pattern) ?? []) {
      if (!matches.includes(match)) matches.push(match);
      if (matches.length >= 4) break;
    }
    if (matches.length >= 4) break;
  }
  return matches.length ? plain(matches.join(' · '), 160) : undefined;
}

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
  const sectionLinks: Block[] = [];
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
    if (!TEXT_TAGS.has(node.tag)) return;
    // Section links are collected even when the block budget is exhausted, so the
    // crawler always has an internal route to highlight on the first page.
    const full = content.length >= 72;

    const isHeading = /^h[1-4]$/.test(node.tag);
    if (node.tag === 'a') {
      const isContact = /^(?:mailto|tel):/i.test(node.href ?? '');
      const href = node.href ? publicLink(node.href, source) : undefined;
      if (isContact) {
        const value = plain((node.href ?? '').replace(/^(?:mailto|tel):/i, '').split('?')[0] ?? '');
        if (value && metadata.length < 16)
          metadata.push(toBlock(value, 'contact', 'Контакты', 'contacts'));
      }
      if (href) {
        const block: Block = {
          ...toBlock(text, node.inNav ? 'nav' : 'link', node.inFooter ? 'Подвал' : undefined),
          href,
        };
        if (!full) content.push(block);
        if (sectionLinks.length < 6 && isInternalSectionLink(href, text, source))
          sectionLinks.push(block);
      }
    } else if (!full) {
      if (node.tag === 'address') {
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
    }

    if (full || metadata.length >= 16) return;
    const signals = [...new Set(text.match(SOFTWARE))].slice(0, 4);
    if (signals.length)
      metadata.push(toBlock(signals.join(' · '), 'stack', 'Упоминания на сайте', 'software'));
    if (metadata.filter(({ fieldKey }) => fieldKey === 'scale').length < 2) {
      const scale = matchScale(text);
      if (scale) metadata.push(toBlock(scale, 'jsonld', 'Команда', 'scale'));
    }
    const industry = /^(?:отрасль|industry)\s*[:—]\s*(.{2,120})$/iu.exec(text)?.[1];
    if (industry) metadata.push(toBlock(industry, 'jsonld', 'Отрасль на сайте', 'industry'));
    else if (!metadata.some(({ fieldKey }) => fieldKey === 'industry')) {
      const hint = INDUSTRY_HINTS.find(({ pattern }) => pattern.test(text));
      if (hint) metadata.push(toBlock(hint.label, 'jsonld', 'Отрасль на сайте', 'industry'));
    }
    const contacts = metadata.filter(({ fieldKey }) => fieldKey === 'contacts').length;
    if (contacts < 4) {
      for (const contact of [...new Set(text.match(CONTACT) ?? [])].slice(0, 2))
        metadata.push(toBlock(contact, 'contact', 'Контакты', 'contacts'));
      const legalId = text.match(LEGAL_ID)?.[0];
      if (legalId) metadata.push(toBlock(legalId, 'contact', 'Контакты', 'contacts'));
      const city = text.match(CITY)?.[0];
      if (city) metadata.push(toBlock(city, 'contact', 'Контакты', 'contacts'));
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
    ...distinctMetadata
      .filter((block) => !facts.includes(block))
      .slice(0, MAX_FACT_BLOCKS - facts.length),
  );
  // Reserve space for content and evidence even when the site has a very large menu.
  const isBlockedTitle =
    /^(?:just a moment[.!… ]*|access denied|attention required!?|forbidden|доступ запрещ[её]н)$/i.test(
      title,
    );
  // Business section links go first so the crawler can always follow them to
  // "Услуги / О компании" and "Контакты" subpages from the first page.
  const navigation = distinct([
    ...sectionLinks,
    ...content.filter(({ kind }) => kind === 'nav'),
  ]).slice(0, 4);
  const navigationSet = new Set(navigation);
  const body = distinct(
    content.filter((block) => block.kind !== 'nav' && !navigationSet.has(block)),
  );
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

const COMPANY_NAME_PATTERN = /(?:ООО|АО|ПАО|ЗАО|ИП|ГК)\s*[«"]?[\p{L}\d][\p{L}\d\s«»"'.-]{1,60}/iu;
const SERVICE_TEXT_HINT =
  /(?:услуг|решени|разработ|внедрен|автоматизац|поддержк|консалтинг|обучени|доставк|производств|монтаж|обслуживан|аудит|интеграц|аналитик|маркетинг|продвижен|проектирован)/iu;

function spaPhraseBlock(text: string): Block {
  if (text.match(CONTACT)?.length || text.match(LEGAL_ID)?.length || text.match(CITY)?.length) {
    return toBlock(text, 'contact', 'Контакты', 'contacts');
  }
  if ((text.match(SOFTWARE)?.length ?? 0) > 0 && text.length <= 90)
    return toBlock(text, 'stack', 'Стек', 'software');
  const headingLike = text.length <= 72 && text.split(/\s+/).length <= 10 && !/[.;!?]$/.test(text);
  if (headingLike && SERVICE_TEXT_HINT.test(text))
    return toBlock(text, 'service', 'Услуги', 'services');
  return toBlock(text, headingLike ? 'heading' : 'paragraph');
}

function spaPhraseCompany(joined: string, pageTitle: string, host: string): string | undefined {
  const legal = COMPANY_NAME_PATTERN.exec(joined)?.[0];
  if (legal)
    return plain(
      legal
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.,;:—–-]+$/u, ''),
      120,
    );
  const title = plain(pageTitle, 120);
  if (title && title.length >= 2 && title.toLowerCase() !== host.toLowerCase()) return title;
  return undefined;
}

/**
 * Rebuilds the crawl snapshot of a client-rendered SPA from real string literals
 * found in its JS bundle: structured content blocks plus DOM-grounded evidence
 * for company, industry, services, software, scale and contacts.
 */
export function enrichSpaCrawlPreview(
  html: string,
  source: URL,
  spaPhrases: readonly string[],
): { page: CrawlPreviewPage; evidence: CrawlEvidenceItem[] } {
  const base = extractCrawlPreview(html, source);
  const phrases = [...new Set(spaPhrases.map((phrase) => plain(phrase, 220)))].filter(
    (phrase) => phrase.length >= SPA_PHRASE_MIN_CHARS,
  );

  const factBlocks: Block[] = [];
  const contentBlocks: Block[] = [];
  for (const phrase of phrases) {
    const block = spaPhraseBlock(phrase);
    if (block.fieldKey) factBlocks.push(block);
    else contentBlocks.push(block);
  }

  const joined = phrases.join(' · ');
  if (joined) {
    const software = [...new Set(joined.match(SOFTWARE) ?? [])].slice(0, 4);
    if (software.length)
      factBlocks.push(toBlock(software.join(' · '), 'stack', 'Стек', 'software'));
    const industryHint = INDUSTRY_HINTS.find(({ pattern }) => pattern.test(joined));
    if (industryHint)
      factBlocks.push(toBlock(industryHint.label, 'jsonld', 'Отрасль на сайте', 'industry'));
    const scale = matchScale(joined);
    if (scale) factBlocks.push(toBlock(scale, 'jsonld', 'Команда', 'scale'));
    for (const contact of [...new Set(joined.match(CONTACT) ?? [])].slice(0, 3))
      factBlocks.push(toBlock(contact, 'contact', 'Контакты', 'contacts'));
    const legalId = joined.match(LEGAL_ID)?.[0];
    if (legalId) factBlocks.push(toBlock(legalId, 'contact', 'Контакты', 'contacts'));
    const city = joined.match(CITY)?.[0];
    if (city) factBlocks.push(toBlock(city, 'contact', 'Контакты', 'contacts'));
    const company = spaPhraseCompany(joined, base.page.title, base.page.host);
    if (company) factBlocks.push(toBlock(company, 'jsonld', 'Компания', 'company'));
  }

  const pushUnique = (target: Block[], block: Block): void => {
    if (!block.text) return;
    const key = block.text.toLowerCase();
    if (target.some((existing) => existing.text.toLowerCase() === key)) return;
    target.push(block);
  };

  const baseBlocks = base.page.blocks;
  const navigation = baseBlocks.filter((block) => block.kind === 'nav').slice(0, 4);
  const hero = baseBlocks.find((block) => block.kind === 'hero');
  const baseFacts = baseBlocks.filter((block) => block.fieldKey && block.kind !== 'nav');
  const baseContent = baseBlocks.filter(
    (block) => !block.fieldKey && block.kind !== 'nav' && block.kind !== 'hero',
  );

  // SPA bundle phrases are the real page content, so they win over the shell.
  // Facts are grouped by field so every detected field survives the block budget.
  const fieldOrder: CrawlFieldKey[] = [
    'company',
    'industry',
    'services',
    'software',
    'scale',
    'contacts',
  ];
  const fieldLimits: Record<CrawlFieldKey, number> = {
    company: 1,
    industry: 1,
    services: 2,
    software: 2,
    scale: 1,
    contacts: 3,
  };
  const factPool = [...factBlocks, ...baseFacts].sort(
    (left, right) =>
      fieldOrder.indexOf(left.fieldKey as CrawlFieldKey) -
      fieldOrder.indexOf(right.fieldKey as CrawlFieldKey),
  );
  const facts: Block[] = [];
  const factsPerField = new Map<CrawlFieldKey, number>();
  for (const block of factPool) {
    const fieldKey = block.fieldKey;
    if (!fieldKey) continue;
    if ((factsPerField.get(fieldKey) ?? 0) >= fieldLimits[fieldKey]) continue;
    if (facts.some((existing) => existing.text.toLowerCase() === block.text.toLowerCase()))
      continue;
    factsPerField.set(fieldKey, (factsPerField.get(fieldKey) ?? 0) + 1);
    facts.push(block);
  }
  const factList = facts.slice(0, MAX_FACT_BLOCKS);

  const body: Block[] = [];
  for (const block of [...contentBlocks, ...baseContent]) {
    if (factList.some((fact) => fact.text.toLowerCase() === block.text.toLowerCase())) continue;
    pushUnique(body, block);
  }

  const bodyBudget = Math.max(
    0,
    MAX_BLOCKS - navigation.length - factList.length - Number(Boolean(hero)),
  );
  const blocks = withIds(
    [...navigation, ...(hero ? [hero] : []), ...body.slice(0, bodyBudget), ...factList].slice(
      0,
      MAX_BLOCKS,
    ),
    source.href,
  );

  const page: CrawlPreviewPage = {
    ...base.page,
    blocks,
    status: base.page.status === 'blocked' ? 'blocked' : 'ok',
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

/** Maximum size of one sanitized DOM mirror document (contract allows 1 600 000). */
export const MAX_MIRROR_HTML_CHARS = 1_500_000;
// External `<link rel="stylesheet">` CSS and author `<style>` CSS have separate
// budgets: inlining a framework theme must never evict Tilda Zero Block section
// positioning (`#rec… .tn-elem{top:…;left:…}`), which would stack the page at 0,0.
const MAX_MIRROR_EXTERNAL_CSS_CHARS = 600_000;
const MAX_MIRROR_INLINE_CSS_CHARS = 750_000;
const MAX_MIRROR_STYLESHEETS = 16;
const MIN_LIVE_DOM_TEXT_CHARS = 60;
// Styled landing pages often keep their first screen in client-rendered slots,
// so a live DOM with inlined CSS is worth showing even with very little text.
const MIN_STYLED_LIVE_DOM_TEXT_CHARS = 24;
const MIRROR_TRUNCATION_MARKER = '\n<!-- mirrored-dom-truncated -->';
const MAX_DATA_ATTRIBUTE_CHARS = 600;
const LAZY_SRC_ATTRIBUTES = ['data-src', 'data-lazy-src', 'data-original'] as const;
const MAX_INLINE_DATA_IMAGE_CHARS = 250;

const MIRROR_HELPER_CSS =
  'a{cursor:pointer}[data-aos],.wow,.js-animate,.t-animate,.t396__artboard.rendering .tn-elem,[data-animate-style],.elementor-invisible{opacity:1!important;visibility:visible!important}' +
  '#allrecords .t396__artboard[data-artboard-pos="fixed"],#allrecords [style*="position:fixed"],#allrecords [style*="position: fixed"]{position:relative!important;top:auto!important}';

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
const MIRROR_SYNTHESIZED_CSS = `*{box-sizing:border-box}:root{color-scheme:light}body{margin:0;font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;background:#f7f7fb;color:#14131a;-webkit-font-smoothing:antialiased}.mirror-bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:14px 28px;background:#fff;border-bottom:1px solid #ecebf5;position:sticky;top:0;z-index:2}.mirror-brand{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:10px;background:linear-gradient(135deg,#5b53e8,#8f88ff);color:#fff;font-weight:700;font-size:15px;text-transform:uppercase}.mirror-domain{padding:5px 12px;border-radius:999px;background:#f1f0fb;color:#4b49a3;font-size:13px;font-weight:600;letter-spacing:.01em}.mirror-topnav{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}.mirror-topnav a{padding:5px 12px;border-radius:999px;border:1px solid #e4e3ee;color:#3c3a52;font-size:13px;text-decoration:none;background:#fff}.mirror-topnav a:hover{border-color:#c9c6f2;color:#2c2a6b}main{max-width:1000px;margin:0 auto;padding:32px 24px 56px}.mirror-hero{background:#fff;border:1px solid #e4e3ee;border-radius:16px;padding:24px 28px;box-shadow:0 4px 20px rgba(20,19,26,.04);margin-bottom:22px}.mirror-hero .mirror-kicker{margin:0 0 8px;color:#6a6787;font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}h1{margin:0 0 12px;font-size:32px;line-height:1.22;letter-spacing:-.01em;color:#14131a}.mirror-hero p{margin:0;color:#3b3950;font-size:16px}.mirror-section{background:#fff;border:1px solid #e4e3ee;border-radius:16px;padding:22px 26px;box-shadow:0 4px 20px rgba(20,19,26,.04);margin-bottom:20px}.mirror-section h2{margin:0 0 14px;font-size:18px;line-height:1.3;color:#1c1b27}p{margin:0 0 12px;color:#33313f}.mirror-section--cards ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;list-style:none;margin:0;padding:0}.mirror-section--cards li{background:#f8f8fd;border:1px solid #ecebf7;border-radius:12px;padding:14px 16px;font-size:15px;line-height:1.45}.mirror-chip{display:inline-block;margin-bottom:6px;padding:2px 9px;border-radius:999px;background:#eeecfd;color:#4b49a3;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}.mirror-section--links ul{margin:0;padding:0;list-style:none;display:grid;gap:8px}.mirror-section--links li a{display:inline-flex;align-items:center;gap:8px;color:#4b46d6;text-decoration:none;font-size:15px}.mirror-section--links li a:hover{text-decoration:underline}a{color:#4b46d6}table{border-collapse:collapse;width:100%;margin:0;font-size:14.5px}main table th,main table td{border:1px solid #e6e5f0;padding:9px 12px;text-align:left;vertical-align:top}th{background:#f3f2fb;color:#4b4a63;font-weight:600;white-space:nowrap;width:32%}.mirror-source{margin:6px 0 0;color:#6a6787;font-size:13.5px}.mirror-source a{color:#4b46d6}@media (max-width:640px){.mirror-bar{padding:12px 16px}main{padding:20px 14px 40px}.mirror-hero,.mirror-section{padding:18px 16px}h1{font-size:25px}}`;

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
  if (rel.includes('alternate')) return false;
  if (rel.includes('stylesheet')) return true;
  // `<link rel="preload" as="style">` loads the same stylesheet a moment later.
  if (!rel.includes('preload')) return false;
  const as = attributes.get('as')?.trim().toLowerCase();
  return as === 'style' || as === 'stylesheet';
}

/** Absolute, SSRF-safe stylesheet URLs in document order (max 16, deduplicated). */
export function extractStylesheetHrefs(rawHtml: string, pageUrl: string | URL): string[] {
  const baseHref = typeof pageUrl === 'string' ? pageUrl : pageUrl.href;
  const hrefs: string[] = [];
  const seen = new Set<string>();
  for (const match of rawHtml.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = readAttributes(match[0]);
    if (!isMirrorStylesheetLink(attributes)) continue;
    const href = attributes.get('href');
    const resolved = href ? resolveMirrorUrl(href, baseHref, true) : null;
    if (resolved && /^https?:\/\//i.test(resolved) && !seen.has(resolved)) {
      seen.add(resolved);
      hrefs.push(resolved);
    }
    if (hrefs.length >= MAX_MIRROR_STYLESHEETS) break;
  }
  return hrefs;
}

const MAX_SPA_SCRIPT_HREFS = 2;
const SPA_ENTRY_BUNDLE = /(?:index|main|app|page|bundle|client)/i;
const SPA_VENDOR_BUNDLE = /vendor|polyfill|runtime|analytics|gtag|metrika|sentry|chunk-vendors/i;
const SPA_STRING_MAX_CHARS = 400;
const SPA_PHRASE_MIN_CHARS = 6;
const SPA_PHRASE_MAX_CHARS = 220;
const SPA_PHRASE_LIMIT = 36;
const SPA_CYRILLIC_TEXT = /\p{Script=Cyrillic}{3,}/u;
const SPA_PHRASE_NOISE = [
  'function(',
  '=>',
  'className',
  'stroke-',
  'xmlns',
  'http://www.w3.org',
  '{',
  '}',
  '</',
  'var(--',
  '@media',
  'webpack',
  'TypeError',
  'Error:',
] as const;

function registrableHostname(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  return /^(?:co|com|org|net|ac|gov|edu)\.[a-z]{2,}$/i.test(lastTwo)
    ? parts.slice(-3).join('.')
    : lastTwo;
}

function isSameSiteHostname(hostname: string, sourceHostname: string): boolean {
  const host = hostname.toLowerCase();
  const source = sourceHostname.toLowerCase();
  return host === source || registrableHostname(host) === registrableHostname(source);
}

/**
 * Absolute, same-site SPA bundle URLs (`<script src="...">` ending in `.js`/`.mjs`).
 * Entry bundles win over vendor/chunk/polyfill/analytics files, and query strings
 * are ignored when matching the extension and deduplicating.
 */
export function extractSpaScriptHrefs(rawHtml: string, pageUrl: string | URL): string[] {
  const baseHref = typeof pageUrl === 'string' ? pageUrl : pageUrl.href;
  let source: URL;
  try {
    source = new URL(baseHref);
  } catch {
    return [];
  }

  const entries: string[] = [];
  const others: string[] = [];
  const seen = new Set<string>();
  for (const match of rawHtml.matchAll(/<script\b[^>]*>/gi)) {
    const attributes = readAttributes(match[0]);
    const src = attributes.get('src')?.trim();
    if (!src) continue;
    const resolved = resolveMirrorUrl(src, baseHref, false);
    if (!resolved || !/^https?:\/\//i.test(resolved)) continue;
    let url: URL;
    try {
      url = new URL(resolved);
    } catch {
      continue;
    }
    if (!/\.(?:m?js)$/i.test(url.pathname)) continue;
    if (!isSameSiteHostname(url.hostname, source.hostname)) continue;
    if (SPA_VENDOR_BUNDLE.test(`${url.pathname}${url.search}`)) continue;
    const key = `${url.origin}${url.pathname}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (SPA_ENTRY_BUNDLE.test(url.pathname)) entries.push(resolved);
    else others.push(resolved);
  }
  return [...entries, ...others].slice(0, MAX_SPA_SCRIPT_HREFS);
}

function decodeJsStringEscapes(value: string): string {
  return value.replace(
    /\\(?:u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([nrtbfv0'"\\/]))/g,
    (
      original,
      codePoint: string | undefined,
      unicode: string | undefined,
      hex: string | undefined,
      simple: string | undefined,
    ) => {
      const numeric = codePoint ?? unicode ?? hex;
      if (numeric) {
        const parsed = Number.parseInt(numeric, 16);
        return parsed > 0 && parsed <= 0x10ffff ? String.fromCodePoint(parsed) : original;
      }
      switch (simple) {
        case 'n':
          return '\n';
        case 'r':
          return '\r';
        case 't':
          return '\t';
        case 'b':
          return '\b';
        case 'f':
          return '\f';
        default:
          return simple ?? original;
      }
    },
  );
}

/** Minimal scanner for quoted/template literals that respects backslash escapes. */
function scanJsStringLiterals(source: string): string[] {
  const literals: string[] = [];
  const length = source.length;
  let index = 0;
  while (index < length && literals.length < 4_000) {
    const quote = source[index];
    if (quote !== '"' && quote !== "'" && quote !== '`') {
      index += 1;
      continue;
    }
    let cursor = index + 1;
    let value = '';
    let closed = false;
    while (cursor < length) {
      const char = source[cursor] ?? '';
      if (char === '\\') {
        const escaped = source[cursor + 1];
        if (escaped === undefined) break;
        value += char + escaped;
        cursor += 2;
        continue;
      }
      if (char === quote) {
        closed = true;
        break;
      }
      if (char === '\n' || (quote !== '`' && char === '\r')) break;
      if (quote === '`' && char === '$' && source[cursor + 1] === '{') break;
      value += char;
      cursor += 1;
      if (value.length > SPA_STRING_MAX_CHARS) break;
    }
    if (closed && value) literals.push(value);
    index = cursor + 1;
  }
  return literals;
}

/**
 * Russian business phrases that live as string literals inside a client-side
 * SPA bundle, where a Vite/React page keeps all headings, services and contacts.
 */
export function extractTextsFromSpaJsBundle(jsSource: string): string[] {
  const phrases: string[] = [];
  const seen = new Set<string>();
  for (const literal of scanJsStringLiterals(jsSource)) {
    if (literal.length > SPA_STRING_MAX_CHARS) continue;
    const decoded = decodeJsStringEscapes(literal);
    if (!SPA_CYRILLIC_TEXT.test(decoded)) continue;
    const text = decoded
      .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length < SPA_PHRASE_MIN_CHARS || text.length > SPA_PHRASE_MAX_CHARS) continue;
    if (SPA_PHRASE_NOISE.some((noise) => text.includes(noise))) continue;
    const symbols = text.match(/[^\p{L}\p{N}\s]/gu)?.length ?? 0;
    if (symbols / text.length > 0.35) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    phrases.push(text);
    if (phrases.length >= SPA_PHRASE_LIMIT) break;
  }
  return phrases;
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

/**
 * Lazy-loaded images keep their real asset URL in `data-*` attributes while
 * `src` holds a tiny transparent placeholder, so promote the real URL before
 * the generic `data-*` budget drop removes it.
 */
const LOW_RES_LAZY_PLACEHOLDER_URL =
  /(?:\/\/thb\.tildacdn\.(?:com|info|pro)\/|\/-\/(?:resize\/\d{1,2}x|empty)\/)/i;

function promoteLazyImageAttributes(
  tag: string,
  attributes: Map<string, string>,
  baseHref: string,
): Map<string, string> {
  if (tag !== 'img' && tag !== 'source') return attributes;
  const src = attributes.get('src');
  const needsPromotion =
    !src ||
    (src.startsWith('data:image/') && src.length < MAX_INLINE_DATA_IMAGE_CHARS) ||
    LOW_RES_LAZY_PLACEHOLDER_URL.test(src);
  if (!needsPromotion) return attributes;

  const promoted = new Map(attributes);
  for (const name of LAZY_SRC_ATTRIBUTES) {
    const candidate = attributes.get(name);
    if (!candidate) continue;
    const resolved = resolveMirrorUrl(candidate, baseHref, true);
    if (!resolved || resolved.startsWith('data:')) continue;
    promoted.set('src', candidate);
    promoted.delete(name);
    break;
  }
  if (!attributes.get('srcset')) {
    const lazySrcset = attributes.get('data-srcset');
    if (lazySrcset) {
      promoted.set('srcset', lazySrcset);
      promoted.delete('data-srcset');
    }
  }
  return promoted;
}

// Tilda Zero Block (and other lazy-loading builders) keep the real background
// asset in a `data-*` attribute on a non-<img> element. With scripts stripped the
// URL is never applied, so the block renders as an empty rectangle until it is
// promoted into an inline `background-image`.
const LAZY_BACKGROUND_ATTRIBUTES = [
  'data-original',
  'data-bg',
  'data-background',
  'data-content-cover-bg',
] as const;

function escapeCssUrlValue(value: string): string {
  // Keep the url("…") token intact: quotes, backslashes, control chars and `)`
  // would let a crafted data-* value break out of the CSS declaration.
  return value.replace(/["'\\\p{Cc})]/gu, '').trim();
}

function promoteLazyBackgroundAttribute(
  tag: string,
  attributes: Map<string, string>,
  baseHref: string,
): string | null {
  if (tag === 'img' || tag === 'source' || tag === 'video') return null;
  for (const name of LAZY_BACKGROUND_ATTRIBUTES) {
    const candidate = attributes.get(name);
    if (!candidate) continue;
    const resolved = resolveMirrorUrl(candidate, baseHref, false);
    if (!resolved || !/^https?:\/\//i.test(resolved)) continue;
    const safe = escapeCssUrlValue(resolved);
    if (safe) return safe;
  }
  return null;
}

function sanitizeMirrorAttributes(
  tag: string,
  rawAttributes: Map<string, string>,
  baseHref: string,
): string {
  const parts: string[] = [];
  const isAnchor = tag === 'a';
  const attributes = promoteLazyImageAttributes(tag, rawAttributes, baseHref);
  const backgroundImage = promoteLazyBackgroundAttribute(tag, attributes, baseHref);
  let styleWritten = false;
  for (const [name, rawValue] of attributes) {
    const lower = name.toLowerCase();
    if (lower.startsWith('on')) continue;
    if (MIRROR_DROPPED_ATTRIBUTES.has(lower)) continue;
    if (tag === 'form' && MIRROR_FORM_DROPPED_ATTRIBUTES.has(lower)) continue;
    if (isAnchor && (lower === 'target' || lower === 'download')) continue;
    // Serialized JSON app state in `data-*` can be hundreds of kilobytes and
    // would push the whole document past the mirror budget.
    if (lower.startsWith('data-') && rawValue.length > MAX_DATA_ATTRIBUTE_CHARS) continue;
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
      let style = rewritten;
      if (backgroundImage) {
        if (!/background-image\s*:/i.test(rewritten)) {
          style = `${rewritten}${rewritten && !rewritten.endsWith(';') ? ';' : ''}background-image:url("${backgroundImage}")`;
        } else if (LOW_RES_LAZY_PLACEHOLDER_URL.test(rewritten)) {
          style = rewritten.replace(
            /background-image\s*:\s*url\([^)]*\)/gi,
            `background-image:url("${backgroundImage}")`,
          );
        }
      }
      if (style) parts.push(`style="${escapeHtmlAttribute(style)}"`);
      styleWritten = true;
      continue;
    }
    parts.push(`${lower}="${escapeHtmlAttribute(rawValue)}"`);
  }
  if (backgroundImage && !styleWritten) {
    parts.push(`style="${escapeHtmlAttribute(`background-image:url("${backgroundImage}")`)}"`);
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

/**
 * Clips an oversized mirror document inside `<body>` at a tag boundary so a
 * huge `<head>` (inlined CSS, SVG sprite defs) can never chop the page body.
 */
function clipMirrorHtml(html: string, limit: number): string {
  if (html.length <= limit) return html;
  const headEnd = /<\/head\s*>/i.exec(html);
  const bodyStart = /<body\b/i.exec(html);
  const start = Math.max(
    headEnd ? headEnd.index + headEnd[0].length : 0,
    bodyStart ? bodyStart.index : 0,
  );
  const closing = `</body></html>${MIRROR_TRUNCATION_MARKER}`;
  const budget = Math.max(start, limit - closing.length);
  const cut = html.lastIndexOf('>', budget);
  const end = cut >= start ? cut + 1 : start;
  return `${html.slice(0, end)}${closing}`;
}

function hasDocumentStyles(html: string): boolean {
  return /<style\b/i.test(html) || /<link\b[^>]*\bstylesheet\b/i.test(html);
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

/** True for a minimal client-rendered shell that keeps its content in a JS bundle. */
export function isSparseSpaShell(rawHtml: string, page: CrawlPreviewPage): boolean {
  return (
    countVisibleMirrorTextChars(rawHtml) < MIN_LIVE_DOM_TEXT_CHARS ||
    !page.blocks.some(
      ({ kind }) => kind === 'paragraph' || kind === 'service' || kind === 'heading',
    )
  );
}

function buildSynthesizedDomMirror(
  rawHtml: string,
  baseUrl: URL | null,
  baseHref: string,
  spaPhrases: readonly string[] = [],
): string {
  const sourceUrl = baseUrl ?? new URL('https://mirror.invalid/');
  const { page } = spaPhrases.length
    ? enrichSpaCrawlPreview(rawHtml, sourceUrl, spaPhrases)
    : extractCrawlPreview(rawHtml, sourceUrl);
  const description = page.blocks.find((block) => block.kind === 'paragraph')?.text;
  const heroBlock = page.blocks.find((block) => block.kind === 'hero');
  const sections = page.blocks.filter(
    (block) => block.kind === 'heading' || block.kind === 'service',
  );
  const links = page.blocks.filter((block) => block.href);
  const facts = page.blocks.filter(
    (block) => block.kind === 'jsonld' || block.kind === 'stack' || block.kind === 'contact',
  );
  const topNav = page.blocks
    .filter((block) => block.href && (block.kind === 'nav' || block.kind === 'link'))
    .slice(0, 6);
  const blockId = (id: string | undefined) =>
    id ? ` data-crawl-block-id="${escapeHtmlAttribute(id)}"` : '';

  const bar = `<header class="mirror-bar"><span class="mirror-brand">${escapeHtmlText(
    page.host.charAt(0) || 'W',
  )}</span><span class="mirror-domain">${escapeHtmlText(page.host || sourceUrl.host)}</span>${
    topNav.length
      ? `<nav class="mirror-topnav">${topNav
          .map(
            ({ text, href }) =>
              `<a href="${escapeHtmlAttribute(href ?? page.url)}" rel="noreferrer noopener">${escapeHtmlText(text)}</a>`,
          )
          .join('')}</nav>`
      : ''
  }</header>`;

  const heroParts: string[] = [`<section class="mirror-hero"${blockId(heroBlock?.id)}>`];
  heroParts.push(
    `<p class="mirror-kicker">${escapeHtmlText(
      `${page.host || sourceUrl.host} · сайт компании`.slice(0, 120),
    )}</p>`,
  );
  heroParts.push(`<h1>${escapeHtmlText(page.title)}</h1>`);
  if (description && description !== page.title) {
    heroParts.push(`<p>${escapeHtmlText(description)}</p>`);
  }
  heroParts.push('</section>');

  const sectionParts: string[] = [];
  if (sections.length) {
    sectionParts.push(
      `<section class="mirror-section mirror-section--cards"><h2>Разделы страницы</h2><ul>${sections
        .slice(0, 12)
        .map(
          ({ id, text, kind }) =>
            `<li${blockId(id)}>${
              kind === 'service' ? '<span class="mirror-chip">Услуга</span>' : ''
            }${escapeHtmlText(text)}</li>`,
        )
        .join('')}</ul></section>`,
    );
  }
  if (links.length) {
    sectionParts.push(
      `<section class="mirror-section mirror-section--links"><h2>Ссылки сайта</h2><ul>${links
        .slice(0, 18)
        .map(
          ({ id, text, href }) =>
            `<li${blockId(id)}><a href="${escapeHtmlAttribute(href ?? page.url)}" rel="noreferrer noopener">${escapeHtmlText(text)}</a></li>`,
        )
        .join('')}</ul></section>`,
    );
  }
  if (facts.length) {
    sectionParts.push(
      `<section class="mirror-section"><h2>Метаданные страницы</h2><table><tbody>${facts
        .slice(0, 12)
        .map(
          ({ id, text, label }) =>
            `<tr${blockId(id)}><th>${escapeHtmlText(label ?? 'Сведения')}</th><td>${escapeHtmlText(text)}</td></tr>`,
        )
        .join('')}</tbody></table></section>`,
    );
  }

  const parts: string[] = [
    ...heroParts,
    ...sectionParts,
    page.url
      ? `<p class="mirror-source">Источник: <a href="${escapeHtmlAttribute(page.url)}" rel="noreferrer noopener">${escapeHtmlText(page.host)}</a></p>`
      : '',
  ].filter(Boolean);
  let body = parts.join('\n');
  if (countVisibleMirrorTextChars(body) < MIN_LIVE_DOM_TEXT_CHARS) {
    body += `\n<p>${escapeHtmlText(`Зеркало страницы ${page.host || sourceUrl.hostname}: ${page.title}`)}</p>`;
  }

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${
    baseHref ? `<base href="${escapeHtmlAttribute(baseHref)}">` : ''
  }<title>${escapeHtmlText(page.title)}</title><style>${MIRROR_SYNTHESIZED_CSS}</style></head><body>${bar}<main data-mirror-synthesized>${body}</main></body></html>`;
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
  spaPhrases: readonly string[] = [],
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
  let externalCssBudget = MAX_MIRROR_EXTERNAL_CSS_CHARS;
  let inlineCssBudget = MAX_MIRROR_INLINE_CSS_CHARS;
  // Tilda emits the same stylesheet twice (async `media="print"` copy plus a
  // no-op fallback), so dedupe by resolved absolute URL to keep slots and
  // requests for the real stylesheets and web fonts.
  const emittedStylesheetHrefs = new Set<string>();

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
      if (isMirrorStylesheetLink(attributes)) {
        const href = attributes.get('href');
        const resolved = href ? resolveMirrorUrl(href, baseHref, true) : null;
        if (!resolved || !/^https?:\/\//i.test(resolved)) continue;
        if (emittedStylesheetHrefs.has(resolved)) continue;
        emittedStylesheetHrefs.add(resolved);
        // `<link media="print" onload="this.media='all'">` is an async CSS
        // loader: with scripts stripped `print` would disable the whole sheet.
        const media = attributes.get('media');
        const asyncPrint = media?.trim().toLowerCase() === 'print' && attributes.has('onload');
        const mediaValue = asyncPrint ? undefined : media;
        const mediaAttribute = mediaValue ? ` media="${escapeHtmlAttribute(mediaValue)}"` : '';
        const css = inlinedCssByHref.get(resolved);
        if (css && externalCssBudget > 0) {
          const block = sanitizeMirrorCssBlock(css, externalCssBudget);
          externalCssBudget -= block.length;
          output.push(`<style data-mirrored-css${mediaAttribute}>${block}</style>`);
          continue;
        }
        // Web fonts (Google Fonts `css2?family=Onest…`) and sheets beyond the
        // inline budget must stay as real links so `srcDoc` still loads them.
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
      if (rawCss === null || inlineCssBudget <= 0) continue;
      const block = sanitizeMirrorCssBlock(rewriteCssUrls(rawCss, baseHref), inlineCssBudget);
      inlineCssBudget -= block.length;
      output.push(`<style${sanitizeMirrorAttributes(tag, attributes, baseHref)}>${block}</style>`);
      continue;
    }

    output.push(`<${tag}${sanitizeMirrorAttributes(tag, attributes, baseHref)}>`);
  }

  const document = clipMirrorHtml(
    `<!doctype html>\n${injectMirrorHead(output.join(''), baseHref)}`,
    MAX_MIRROR_HTML_CHARS,
  );

  const minVisibleTextChars = hasDocumentStyles(rawHtml)
    ? MIN_STYLED_LIVE_DOM_TEXT_CHARS
    : MIN_LIVE_DOM_TEXT_CHARS;
  if (countVisibleMirrorTextChars(document) >= minVisibleTextChars) {
    return { sanitizedHtml: document, renderMode: 'live_dom' };
  }
  return {
    sanitizedHtml: buildSynthesizedDomMirror(rawHtml, baseUrl, baseHref, spaPhrases),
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

const PLATFORM_HOST_SUFFIX =
  /\.(?:layero\.app|tilda\.ws|vercel\.app|netlify\.app|github\.io|wixsite\.com|taplink\.cc|taplink\.ru)$/i;
const BRAND_STOPWORDS = new Set(['landing', 'site', 'web', 'app', 'www', 'promo', 'page', 'dev']);

function deriveBrandFromHost(host: string): { brand: string; platform?: string } {
  const clean = host
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/^www\./, '');
  const platformMatch = PLATFORM_HOST_SUFFIX.exec(clean);
  const platform = platformMatch ? platformMatch[0].slice(1) : undefined;
  const stem = platformMatch ? clean.slice(0, platformMatch.index) : (clean.split('.')[0] ?? clean);
  const tokens = stem
    .split(/[-_.]+/)
    .filter((token) => token.length > 0 && !BRAND_STOPWORDS.has(token));
  if (tokens.length === 0) return { brand: host, platform };
  const brand = tokens
    .slice(0, 3)
    .map((token) =>
      token.length <= 4 && /^[a-zа-яё\d]+$/iu.test(token)
        ? token.toUpperCase()
        : token.charAt(0).toUpperCase() + token.slice(1),
    )
    .join(' ');
  return { brand, platform };
}

const WEBSITE_FALLBACK_CSS = `*{box-sizing:border-box}:root{color-scheme:light}html,body{scroll-behavior:auto!important}body{margin:0;font:15px/1.6 "Onest Variable","Onest",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fcfcfc;color:#101011;-webkit-font-smoothing:antialiased}.site-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:14px 28px;background:rgba(252,252,252,.94);border-bottom:1px solid #dddde3;backdrop-filter:blur(6px);position:sticky;top:0;z-index:2}.site-mark{display:inline-grid;place-items:center;width:30px;height:30px;background:#18171c;color:#d5cdfa;font-weight:700;font-size:14px;text-transform:uppercase;clip-path:polygon(0 0,calc(100% - 6px) 0,100% 12px,100% 100%,0 100%)}.brand-name{font-size:16px;font-weight:700;letter-spacing:-.01em;color:#18171c}.domain-pill{padding:4px 11px;border-radius:999px;background:#efecfa;color:#4a36ac;font-size:12.5px;font-weight:600}.site-nav{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}.site-nav a{padding:5px 12px;border-radius:999px;border:1px solid #dddde3;color:#18171c;font-size:13px;font-weight:500;text-decoration:none;background:#fff}.site-nav a:hover{border-color:#624dcc;color:#4a36ac}main{max-width:1040px;margin:0 auto;padding:36px 28px 32px}.hero-card{position:relative;background:linear-gradient(160deg,#ffffff 0%,#f0edff 100%);border:1px solid #eceaf3;border-radius:20px;padding:36px 36px 32px;margin-bottom:24px}.hero-card::before,.hero-card::after{content:"";position:absolute;width:14px;height:14px}.hero-card::before{left:-1px;top:-1px;border-left:2px solid #624dcc;border-top:2px solid #624dcc;border-top-left-radius:20px}.hero-card::after{right:-1px;bottom:-1px;border-right:2px solid #18171c;border-bottom:2px solid #18171c;border-bottom-right-radius:20px}.kicker{display:inline-block;margin:0 0 12px;padding:4px 10px;border-radius:999px;background:#efecfa;color:#4a36ac;font-size:12px;font-weight:600}.hero-card h1{margin:0 0 10px;font-size:36px;line-height:1.1;letter-spacing:-.02em;color:#18171c}.hero-card .url{margin:0;color:#57555e;font-size:13.5px;word-break:break-all}.ribbon{margin:0 0 24px;padding:12px 16px;border-left:3px solid #624dcc;border-radius:0 12px 12px 0;background:#faf9fc;color:#57555e;font-size:14px}.card{background:#fff;border:1px solid #eceaf3;border-radius:16px;padding:22px 26px;box-shadow:0 8px 30px rgba(33,21,56,.05);margin-bottom:20px}.card h2{margin:0 0 14px;font-size:19px;line-height:1.3;color:#18171c}.card p{margin:0 0 10px;color:#3b3a41}.card ul{margin:0;padding:0;list-style:none;display:grid;gap:10px}.card li{background:#faf9fc;border:1px solid #eceaf3;border-radius:12px;padding:12px 15px;font-size:15px;line-height:1.5}.card a{color:#2858a5;font-weight:500;text-decoration:none}.card a:hover{text-decoration:underline}.empty{color:#57555e}footer{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:20px;margin-top:40px;padding:28px;background:#18171c;color:#d5cdfa}footer h4{margin:0 0 8px;color:#fcfcfc;font-size:13px;font-weight:600}footer p{margin:0 0 4px;font-size:14px}footer .muted{color:#8f8b9c}@media (max-width:640px){.site-bar{padding:12px 16px}main{padding:22px 16px 28px}.hero-card,.card{padding:20px 18px}.hero-card h1{font-size:28px}}`;

/**
 * Fallback preview for a site the customer explicitly entered: it always shows
 * the website itself (never the `"Ваш запрос"` brief card), with an honest
 * overview assembled from public snippets and search results.
 */
export function buildWebsiteFallbackPreview(
  website: URL,
  context: {
    companyName?: string;
    descriptionHint?: string;
    snippets?: readonly string[];
    searchResults?: readonly SearchPreviewResultItem[];
    brief?: CrawlBrief;
  } = {},
): CrawlPreviewPage {
  const host = website.host.slice(0, 255);
  const href = website.href.slice(0, 2048);
  const { brand, platform } = deriveBrandFromHost(host);
  const defaultTitle = platform ? brand : host;
  const title = plain(context.companyName?.trim() || defaultTitle || host, 120) || host;
  const description = plain(context.descriptionHint?.trim() || context.snippets?.[0] || '', 260);
  const snippets = [
    ...new Set(
      (context.snippets ?? [])
        .map((snippet) => plain(snippet, 260))
        .filter((snippet) => snippet && snippet !== description),
    ),
  ].slice(0, 4);
  const results = (context.searchResults ?? [])
    .filter((item) => Boolean(item.url && item.title))
    .slice(0, 4);
  const navigation = results
    .map((item) => ({ link: publicLink(item.url, website), label: plain(item.title, 80) }))
    .filter((item): item is { link: string; label: string } => Boolean(item.link && item.label))
    .slice(0, 4);

  const rawBlocks: Block[] = [toBlock(title, 'hero')];
  if (description) rawBlocks.push(toBlock(description, 'paragraph', 'Обзор компании'));
  for (const snippet of snippets) {
    rawBlocks.push(toBlock(snippet, 'paragraph', 'Открытые источники'));
  }
  for (const item of results) {
    const link = publicLink(item.url, website);
    rawBlocks.push({
      ...toBlock(item.title, 'link', 'Найденная страница'),
      ...(link ? { href: link } : {}),
    });
  }
  if (context.brief?.businessHint?.trim()) {
    rawBlocks.push(toBlock(context.brief.businessHint, 'paragraph', 'Сведения о бизнесе'));
  }
  if (context.brief?.document?.excerpt?.trim()) {
    rawBlocks.push(toBlock(context.brief.document.excerpt, 'paragraph', 'Фрагмент ТЗ'));
  }
  const blocks = withIds(rawBlocks, href);

  const overview = description
    ? `<p>${escapeHtmlText(description)}</p>`
    : `<p class="empty">Сайт <strong>${escapeHtmlText(host)}</strong> не отдал страницу автоматическому обходу: сервер закрыт или временно недоступен. Ниже — открытые сведения о компании и найденные ссылки.</p>`;
  const snippetSection = snippets.length
    ? `<section class="card"><h2>Открытые источники</h2><ul>${snippets
        .map((snippet) => `<li>${escapeHtmlText(snippet)}</li>`)
        .join('')}</ul></section>`
    : '';
  const resultSection = results.length
    ? `<section class="card"><h2>Найденные страницы и ссылки</h2><ul>${results
        .map((item) => {
          const link = publicLink(item.url, website);
          const label = escapeHtmlText(plain(item.title, 160));
          return link
            ? `<li><a href="${escapeHtmlAttribute(link)}" rel="noreferrer noopener">${label}</a></li>`
            : `<li>${label}</li>`;
        })
        .join('')}</ul></section>`
    : '';
  const briefParts: string[] = [];
  if (context.brief?.businessHint?.trim()) {
    briefParts.push(`<p>${escapeHtmlText(plain(context.brief.businessHint, 300))}</p>`);
  }
  if (context.brief?.document?.excerpt?.trim()) {
    briefParts.push(`<p>${escapeHtmlText(plain(context.brief.document.excerpt, 300))}</p>`);
  }
  const briefSection = briefParts.length
    ? `<section class="card" data-mirror-business-brief><h2>Сведения о бизнесе</h2>${briefParts.join('')}</section>`
    : '';

  const navigationHtml = navigation.length
    ? `<nav class="site-nav">${navigation
        .map(
          ({ link, label }) =>
            `<a href="${escapeHtmlAttribute(link)}" rel="noreferrer noopener">${escapeHtmlText(label)}</a>`,
        )
        .join('')}</nav>`
    : '';

  const sanitizedHtml = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtmlText(title)}</title><style>${WEBSITE_FALLBACK_CSS}</style></head><body data-mirror-synthesized><header class="site-bar" data-zone="01"><span class="site-mark">${escapeHtmlText(brand.charAt(0) || host.charAt(0) || 'W')}</span><strong class="brand-name">${escapeHtmlText(brand)}</strong><span class="domain-pill">${escapeHtmlText(host)}</span>${navigationHtml}</header><main data-mirror-fallback-preview><section class="hero-card" data-zone="01"><p class="kicker">Сайт компании</p><h1>${escapeHtmlText(title)}</h1><p class="url">${escapeHtmlText(href)}</p></section><p class="ribbon" role="note">Прямой ответ от ${escapeHtmlText(host)} не получен — карточка собрана по открытым источникам и контексту компании.</p><section class="card" data-zone="02"><h2>Обзор компании</h2>${overview}</section>${snippetSection ? snippetSection.replace('<section class="card">', '<section class="card" data-zone="02">') : ''}${resultSection ? resultSection.replace('<section class="card">', '<section class="card" data-zone="02">') : ''}${briefSection ? briefSection.replace('<section class="card"', '<section class="card" data-zone="02"') : ''}</main><footer data-zone="03"><div><h4>Домен</h4><p>${escapeHtmlText(host)}</p><p class="muted">${platform ? `Размещён на ${escapeHtmlText(platform)}` : 'Веб-ресурс заказчика'}</p></div><div><h4>Протокол и адрес</h4><p>${escapeHtmlText(href)}</p></div><div><h4>Статус обхода</h4><p class="muted">Открытая карточка сайта ${escapeHtmlText(host)}</p></div></footer></body></html>`;

  return {
    url: href,
    path: (website.pathname || '/').slice(0, 2048),
    host,
    title,
    protocol: website.protocol === 'http:' ? 'http' : 'https',
    blocks,
    themeHint: 'light',
    status: 'fallback',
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

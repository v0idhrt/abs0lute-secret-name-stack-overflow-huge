import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { config } from '@api/core/config';
import { AppError } from '@api/core/errors';
import { llmGateway } from '@api/core/llm';
import {
  type BusinessModel,
  type CrawlBrief,
  type CrawlEvidenceItem,
  type CrawlPreviewPage,
  type CrawlStreamEvent,
  type DeepSearchSummary,
  type FieldSource,
  type LegalEntityType,
  type ParsedRussianInn,
  parseRussianInn,
  type TrackedStringField,
  type TrackedStringListField,
} from '@app/shared';
import {
  buildBriefFallbackPreview,
  buildSanitizedDomMirror,
  extractCrawlPreview,
  extractStylesheetHrefs,
  rewriteCssUrls,
} from './crawl-preview';

const ONE_HOUR_MS = 60 * 60 * 1000;
const WEBSITE_TIMEOUT_MS = 4_000;
const CRAWL_TIMEOUT_MS = 9_000;
const SEARCH_TIMEOUT_MS = 3_500;
const MAX_HTML_BYTES = 256 * 1024;
const MAX_REDIRECTS = 2;
const MAX_INTERNAL_LINKS = 2;
const INTERNAL_LINK_PATTERN = /about|company|o-kompanii|services|uslugi|products/i;

const MIRROR_PAGE_TIMEOUT_MS = 6_000;
const MIRROR_CSS_TIMEOUT_MS = 1_800;
const MAX_MIRROR_CSS_BYTES = 120 * 1024;
export const CRAWL_MIRROR_MAX_PER_HOUR = 40;
const HTML_CONTENT_TYPE = /text\/(?:html|plain)|application\/xhtml/;
const CSS_CONTENT_TYPE = /^\s*(?:text\/css|text\/plain|application\/octet-stream)\s*$/i;

const deepSearchUsageByUser = new Map<string, number[]>();
const crawlMirrorUsageByUser = new Map<string, number[]>();

let crawlMirrorFetchOverride: FetchLike | undefined;

/** Test seam: mirrors use the same SSRF-safe fetch path with an injected transport. */
export function setCrawlMirrorFetchForTests(fetchImpl: FetchLike | undefined): void {
  crawlMirrorFetchOverride = fetchImpl;
}

export function assertCrawlMirrorQuota(userId: string, now = Date.now()): void {
  const cutoff = now - ONE_HOUR_MS;
  const previous = crawlMirrorUsageByUser.get(userId) ?? [];
  const active = previous.filter((timestamp) => timestamp > cutoff);

  if (active.length >= CRAWL_MIRROR_MAX_PER_HOUR) {
    crawlMirrorUsageByUser.set(userId, active);
    throw new AppError(
      'CRAWL_MIRROR_RATE_LIMITED',
      'Превышен лимит запросов зеркала страниц. Повторите позже.',
      429,
    );
  }

  active.push(now);
  crawlMirrorUsageByUser.set(userId, active);
}

export function resetCrawlMirrorQuotaForTests(): void {
  crawlMirrorUsageByUser.clear();
  crawlMirrorFetchOverride = undefined;
}

export function assertDeepSearchQuota(userId: string, now = Date.now()): void {
  const cutoff = now - ONE_HOUR_MS;
  const previous = deepSearchUsageByUser.get(userId) ?? [];
  const active = previous.filter((timestamp) => timestamp > cutoff);

  if (active.length >= config.DEEP_SEARCH_MAX_PER_HOUR) {
    deepSearchUsageByUser.set(userId, active);
    throw new AppError(
      'DEEP_SEARCH_RATE_LIMITED',
      'Превышен лимит автосбора данных о компании. Повторите позже или отредактируйте профиль вручную.',
      429,
    );
  }

  active.push(now);
  deepSearchUsageByUser.set(userId, active);
}

export function resetDeepSearchQuotaForTests(): void {
  deepSearchUsageByUser.clear();
}

function unsafeUrlError(): AppError {
  return new AppError('UNSAFE_WEBSITE_URL', 'Указан недопустимый или локальный адрес сайта', 400);
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part) || part < 0 || part > 255)) {
    return true;
  }

  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF assignments and TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 192 && b === 88 && c === 99) return true; // Deprecated 6to4 relay
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split('%')[0] ?? '';

  // Accept native global unicast addresses only. Exclude IETF assignments,
  // documentation prefixes and 6to4, which can wrap IPv4 destinations.
  if (!/^[23][0-9a-f]{3}:/i.test(normalized)) return true;
  const [first, second = '0'] = normalized.split(':');
  const subnet = Number.parseInt(second || '0', 16);
  return (
    first === '2002' ||
    (first === '2001' && (subnet <= 0x1ff || subnet === 0xdb8)) ||
    (first === '3fff' && subnet <= 0x0fff)
  );
}

function isPrivateOrReservedIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (family === 6) {
    return isPrivateOrReservedIpv6(ip);
  }
  return true;
}

export async function validateSafePublicUrl(
  rawUrl: string,
  options?: { skipDnsLookup?: boolean },
): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw unsafeUrlError();
  }

  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw unsafeUrlError();
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw unsafeUrlError();
  }

  if (parsed.username || parsed.password) {
    throw unsafeUrlError();
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) {
    throw unsafeUrlError();
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localdomain') ||
    hostname === 'metadata' ||
    hostname === 'metadata.google.internal'
  ) {
    throw unsafeUrlError();
  }

  // Reject IPv6 literals outright
  if (hostname.startsWith('[') || hostname.includes(':')) {
    throw unsafeUrlError();
  }

  // Reject bare numeric or single-label hostnames (e.g. Docker container names like `postgres`, `redis`)
  if (/^\d+$/.test(hostname) || !hostname.includes('.')) {
    throw unsafeUrlError();
  }

  const ipFamily = isIP(hostname);
  if (ipFamily === 6) {
    throw unsafeUrlError();
  }
  if (ipFamily === 4 && isPrivateOrReservedIpv4(hostname)) {
    throw unsafeUrlError();
  }

  if (!options?.skipDnsLookup) await resolvePublicAddress(parsed);
  return parsed;
}

async function awaitWithAbort<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort: () => void = () => {};
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason);
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
      }),
    ]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function resolvePublicAddress(url: URL, signal?: AbortSignal): Promise<string> {
  if (isIP(url.hostname)) return url.hostname;
  const request = lookup(url.hostname, { all: true });
  const addresses = signal ? await awaitWithAbort(request, signal) : await request;
  if (!addresses[0] || addresses.some(({ address }) => isPrivateOrReservedIp(address))) {
    throw unsafeUrlError();
  }
  return addresses.find(({ family }) => family === 4)?.address ?? addresses[0].address;
}

interface ParsedHtmlPage {
  url: string;
  title: string | null;
  metaDescription: string | null;
  ogSiteName: string | null;
  jsonLdNames: string[];
  jsonLdDescriptions: string[];
  jsonLdAddresses: string[];
  headings: string[];
  visibleText: string;
  internalLinks: string[];
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code: string) => {
      const num = Number.parseInt(code, 10);
      return num > 0 && num <= 0x10ffff ? String.fromCodePoint(num) : '�';
    });
}

function normalizeWhitespace(input: string): string {
  return decodeHtmlEntities(input).replace(/\s+/g, ' ').trim();
}

function extractMetaContent(
  html: string,
  attrName: 'name' | 'property',
  key: string,
): string | null {
  const metaTagRegex = /<meta\b[^>]*>/gi;
  for (const match of html.matchAll(metaTagRegex)) {
    const tag = match[0];
    const keyRegex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
    const keyMatch = keyRegex.exec(tag);
    const foundKey = (keyMatch?.[1] ?? keyMatch?.[2] ?? '').trim().toLowerCase();
    if (foundKey !== key.toLowerCase()) {
      continue;
    }

    const contentMatch = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const content = normalizeWhitespace(contentMatch?.[1] ?? contentMatch?.[2] ?? '');
    if (content) {
      return content;
    }
  }
  return null;
}

function collectJsonLdFields(
  node: unknown,
  names: string[],
  descriptions: string[],
  addresses: string[],
  depth = 0,
): void {
  if (depth > 24 || !node || typeof node !== 'object') {
    return;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonLdFields(item, names, descriptions, addresses, depth + 1);
    }
    return;
  }

  const record = node as Record<string, unknown>;
  if (typeof record.name === 'string' && record.name.trim()) {
    names.push(normalizeWhitespace(record.name));
  }
  if (typeof record.legalName === 'string' && record.legalName.trim()) {
    names.push(normalizeWhitespace(record.legalName));
  }
  if (typeof record.description === 'string' && record.description.trim()) {
    descriptions.push(normalizeWhitespace(record.description));
  }
  if (record.address && typeof record.address === 'object') {
    const addr = record.address as Record<string, unknown>;
    const parts = [addr.addressLocality, addr.addressRegion]
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map(normalizeWhitespace);
    if (parts.length > 0) {
      addresses.push(parts.join(', '));
    }
  }
  if (record['@graph']) {
    collectJsonLdFields(record['@graph'], names, descriptions, addresses, depth + 1);
  }
}

function parseHtmlPage(html: string, pageUrl: URL): ParsedHtmlPage {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch?.[1] ? normalizeWhitespace(titleMatch[1]) || null : null;

  const metaDescription =
    extractMetaContent(html, 'name', 'description') ??
    extractMetaContent(html, 'property', 'og:description');
  const ogSiteName = extractMetaContent(html, 'property', 'og:site_name');

  const jsonLdNames: string[] = [];
  const jsonLdDescriptions: string[] = [];
  const jsonLdAddresses: string[] = [];
  const jsonLdRegex =
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(jsonLdRegex)) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      collectJsonLdFields(parsed, jsonLdNames, jsonLdDescriptions, jsonLdAddresses);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  const headings: string[] = [];
  const headingRegex = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  for (const match of html.matchAll(headingRegex)) {
    const cleaned = normalizeWhitespace((match[1] ?? '').replace(/<[^>]+>/g, ' '));
    if (cleaned.length >= 3 && cleaned.length <= 140 && !headings.includes(cleaned)) {
      headings.push(cleaned);
    }
    if (headings.length >= 12) break;
  }

  const internalLinks: string[] = [];
  const linkRegex = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi;
  for (const match of html.matchAll(linkRegex)) {
    const href = (match[1] ?? match[2] ?? '').trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
      continue;
    }
    try {
      const resolved = new URL(href, pageUrl);
      if (resolved.origin !== pageUrl.origin) continue;
      if (resolved.pathname === pageUrl.pathname) continue;
      if (!INTERNAL_LINK_PATTERN.test(resolved.pathname)) continue;
      resolved.hash = '';
      const normalized = resolved.toString();
      if (!internalLinks.includes(normalized)) {
        internalLinks.push(normalized);
      }
      if (internalLinks.length >= MAX_INTERNAL_LINKS) break;
    } catch {
      // Ignore invalid href
    }
  }

  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const visibleText = normalizeWhitespace(stripped).slice(0, 3_000);

  return {
    url: pageUrl.toString(),
    title,
    metaDescription,
    ogSiteName,
    jsonLdNames,
    jsonLdDescriptions,
    jsonLdAddresses,
    headings,
    visibleText,
    internalLinks,
  };
}

async function readResponseTextBounded(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      if (value.byteLength <= remaining) {
        chunks.push(value);
        total += value.byteLength;
      } else {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const CRAWL_HEADERS = {
  'user-agent': 'PlatformDeepSearchBot/1.0 (+https://platform.local)',
  accept: 'text/html,application/xhtml+xml,text/plain',
};

async function fetchPinnedWebsite(
  url: URL,
  signal: AbortSignal,
  headers: Record<string, string> = CRAWL_HEADERS,
): Promise<Response> {
  const address = await resolvePublicAddress(url, signal);
  signal.throwIfAborted();
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    // Use the checked address for the connection and the original host for TLS and HTTP.
    const req = request(
      {
        hostname: address,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        servername: isIP(url.hostname) ? '' : url.hostname,
        headers: { ...headers, host: url.host, 'accept-encoding': 'identity' },
        agent: false,
        signal,
      },
      (message) => {
        const status = message.statusCode ?? 502;
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(message.headers)) {
          if (value) responseHeaders.set(name, Array.isArray(value) ? value.join(', ') : value);
        }
        const encoding = responseHeaders.get('content-encoding')?.toLowerCase();
        const hasBody = status === 200 && (!encoding || encoding === 'identity');
        if (!hasBody) message.destroy();
        resolve(
          new Response(hasBody ? (Readable.toWeb(message) as ReadableStream<Uint8Array>) : null, {
            status: status < 200 || status > 599 ? 502 : status,
            headers: responseHeaders,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

interface FetchTextOptions {
  accept?: string;
  maxBytes?: number;
  timeoutMs?: number;
  allowContentType?: RegExp | null;
}

async function fetchTextWithSafeRedirects(
  initialUrl: URL,
  fetchImpl: FetchLike | undefined,
  crawlSignal: AbortSignal,
  options?: FetchTextOptions,
): Promise<{ url: URL; text: string } | null> {
  const timeoutMs = options?.timeoutMs ?? WEBSITE_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? MAX_HTML_BYTES;
  const allowContentType =
    options?.allowContentType === undefined ? HTML_CONTENT_TYPE : options.allowContentType;
  const headers = options?.accept ? { ...CRAWL_HEADERS, accept: options.accept } : CRAWL_HEADERS;
  const signal = AbortSignal.any([crawlSignal, AbortSignal.timeout(timeoutMs)]);
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    signal.throwIfAborted();
    const res = fetchImpl
      ? await fetchImpl(currentUrl.href, {
          method: 'GET',
          redirect: 'manual',
          signal,
          headers,
        })
      : await fetchPinnedWebsite(currentUrl, signal, headers);

    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      const location = res.headers.get('location');
      if (!location || hop === MAX_REDIRECTS) return null;
      const nextUrl = new URL(location, currentUrl);
      currentUrl = await validateSafePublicUrl(nextUrl.href, { skipDnsLookup: true });
      continue;
    }

    const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
    if (
      !res.ok ||
      res.headers.get('cf-mitigated') === 'challenge' ||
      (contentType && allowContentType && !allowContentType.test(contentType))
    ) {
      await res.body?.cancel();
      return null;
    }

    const text = await readResponseTextBounded(res, maxBytes);
    return { url: currentUrl, text };
  }

  return null;
}

async function fetchHtmlWithSafeRedirects(
  initialUrl: URL,
  fetchImpl: FetchLike | undefined,
  crawlSignal: AbortSignal,
): Promise<{ url: URL; html: string } | null> {
  const fetched = await fetchTextWithSafeRedirects(initialUrl, fetchImpl, crawlSignal);
  return fetched ? { url: fetched.url, html: fetched.text } : null;
}

/**
 * Fetches up to four stylesheets referenced by the page through the same
 * SSRF-safe path and rewrites their relative asset URLs against each CSS URL.
 * Failures degrade gracefully: the corresponding `<link>` tag stays absolute.
 */
async function fetchInlinedStylesheets(
  html: string,
  pageUrl: URL,
  fetchImpl: FetchLike | undefined,
  signal: AbortSignal,
): Promise<Array<string | undefined>> {
  const hrefs = extractStylesheetHrefs(html, pageUrl);
  if (hrefs.length === 0) return [];

  const results = await Promise.allSettled(
    hrefs.map(async (href) => {
      try {
        const stylesheetUrl = await validateSafePublicUrl(href, { skipDnsLookup: true });
        const fetched = await fetchTextWithSafeRedirects(stylesheetUrl, fetchImpl, signal, {
          accept: 'text/css,*/*;q=0.1',
          maxBytes: MAX_MIRROR_CSS_BYTES,
          timeoutMs: MIRROR_CSS_TIMEOUT_MS,
          allowContentType: CSS_CONTENT_TYPE,
        });
        return fetched ? rewriteCssUrls(fetched.text, fetched.url.href) : undefined;
      } catch {
        return undefined;
      }
    }),
  );

  return results.map((outcome) => (outcome.status === 'fulfilled' ? outcome.value : undefined));
}

export async function buildCrawlMirrorPage(
  fetched: { url: URL; html: string },
  fetchImpl?: FetchLike,
  signal?: AbortSignal,
): Promise<{ page: CrawlPreviewPage; evidence: CrawlEvidenceItem[] }> {
  const snapshot = extractCrawlPreview(fetched.html, fetched.url);
  const inlinedCssBlocks = await fetchInlinedStylesheets(
    fetched.html,
    fetched.url,
    fetchImpl,
    signal ?? AbortSignal.timeout(MIRROR_PAGE_TIMEOUT_MS),
  );
  const mirror = buildSanitizedDomMirror(fetched.html, fetched.url.href, inlinedCssBlocks);
  return {
    page: {
      ...snapshot.page,
      sanitizedHtml: mirror.sanitizedHtml,
      renderMode: mirror.renderMode,
    },
    evidence: snapshot.evidence,
  };
}

/**
 * Fetches and mirrors any public URL on demand for the DOM crawler stage.
 * URL and DNS checks plus the redirect hop validation keep this SSRF-safe.
 */
export async function runCrawlMirrorPage(
  rawUrl: string,
): Promise<{ page: CrawlPreviewPage; evidence: CrawlEvidenceItem[] }> {
  const target = await validateSafePublicUrl(rawUrl, { skipDnsLookup: true });
  const signal = AbortSignal.timeout(MIRROR_PAGE_TIMEOUT_MS);
  const fetched = await fetchHtmlWithSafeRedirects(target, crawlMirrorFetchOverride, signal);
  if (!fetched) {
    throw new AppError(
      'CRAWL_MIRROR_UNAVAILABLE',
      'Не удалось получить страницу сайта для зеркала',
      502,
    );
  }
  return buildCrawlMirrorPage(fetched, crawlMirrorFetchOverride, signal);
}

interface WebsiteCrawlResult {
  pages: ParsedHtmlPage[];
  notes: string[];
}

async function crawlWebsite(
  validatedUrl: URL,
  options?: DeepSearchOptions,
): Promise<WebsiteCrawlResult> {
  const notes: string[] = [];
  const deadline = AbortSignal.timeout(CRAWL_TIMEOUT_MS);
  const signal = options?.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const visited = new Set<string>();
  const onProgress = options?.onProgress;
  let previewSent = false;

  async function parsePage(fetched: { url: URL; html: string }): Promise<ParsedHtmlPage> {
    const parsed = parseHtmlPage(fetched.html, fetched.url);
    if (onProgress && !visited.has(fetched.url.href) && !signal.aborted) {
      visited.add(fetched.url.href);
      let mirror: Awaited<ReturnType<typeof buildCrawlMirrorPage>> | null = null;
      try {
        mirror = await buildCrawlMirrorPage(fetched, options?.fetchImpl, signal);
      } catch (error) {
        if (signal.aborted) throw error;
      }
      if (mirror && mirror.page.status === 'ok' && !signal.aborted) {
        if (!previewSent) onProgress({ type: 'status', phase: 'scanning' });
        previewSent = true;
        onProgress({ type: 'page', page: mirror.page });
        for (const evidence of mirror.evidence) onProgress({ type: 'evidence', evidence });
      }
    }
    return parsed;
  }

  let mainResponse: { url: URL; html: string } | null = null;
  try {
    mainResponse = await fetchHtmlWithSafeRedirects(validatedUrl, options?.fetchImpl, signal);
  } catch (error) {
    options?.signal?.throwIfAborted();
    if (error instanceof AppError) throw error;
    notes.push(`Сайт ${validatedUrl.hostname} не ответил, использованы остальные источники`);
  }

  if (!mainResponse) {
    return {
      pages: [],
      notes: notes.length
        ? notes
        : [`Сайт ${validatedUrl.hostname} вернул пустой или недоступный ответ`],
    };
  }

  const mainPage = await parsePage(mainResponse);
  const subResults = await Promise.allSettled(
    mainPage.internalLinks.slice(0, MAX_INTERNAL_LINKS).map(async (link) => {
      const subUrl = await validateSafePublicUrl(link, { skipDnsLookup: true });
      const fetched = await fetchHtmlWithSafeRedirects(subUrl, options?.fetchImpl, signal);
      return fetched ? await parsePage(fetched) : null;
    }),
  );
  options?.signal?.throwIfAborted();

  const pages = [mainPage];
  for (const outcome of subResults) {
    if (outcome.status === 'fulfilled' && outcome.value) pages.push(outcome.value);
  }
  notes.push(`Изучено страниц сайта: ${pages.length} (${mainResponse.url.hostname})`);
  return { pages, notes };
}

interface WebSearchResult {
  dadataCompanyName: string | null;
  dadataAddress: string | null;
  snippets: string[];
  notes: string[];
}

async function collectOpenWebEvidence(
  params: { inn: ParsedRussianInn | null; companyName?: string; websiteHost?: string },
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<WebSearchResult> {
  const timeout = () => {
    const deadline = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
    return signal ? AbortSignal.any([signal, deadline]) : deadline;
  };
  const snippets: string[] = [];
  const notes: string[] = [];
  let dadataCompanyName: string | null = null;
  let dadataAddress: string | null = null;

  if (config.DADATA_API_KEY && params.inn?.valid) {
    try {
      const res = await fetchImpl(
        'https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById/party',
        {
          method: 'POST',
          redirect: 'error',
          signal: timeout(),
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            authorization: `Token ${config.DADATA_API_KEY}`,
          },
          body: JSON.stringify({ query: params.inn.normalized }),
        },
      );

      if (res.ok) {
        const json = (await res.json()) as {
          suggestions?: Array<{
            value?: string;
            data?: {
              address?: { value?: string };
              okved?: string;
            };
          }>;
        };
        const first = json.suggestions?.[0];
        if (first?.value) {
          dadataCompanyName = first.value.trim();
          snippets.push(`DaData: ${dadataCompanyName}`);
          notes.push('Получены открытые реквизиты из DaData по ИНН');
        }
        if (first?.data?.address?.value) {
          dadataAddress = first.data.address.value.trim();
        }
      }
    } catch {
      notes.push('DaData недоступна, продолжен офлайн/веб-анализ');
    }
  }

  const queryParts: string[] = [];
  if (params.inn?.valid) queryParts.push(`ИНН ${params.inn.normalized}`);
  if (params.companyName?.trim()) queryParts.push(params.companyName.trim());
  if (params.websiteHost) queryParts.push(params.websiteHost);

  if (queryParts.length > 0) {
    try {
      const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(queryParts.join(' '))}`;
      const res = await fetchImpl(searchUrl, {
        method: 'GET',
        signal: timeout(),
        headers: {
          'user-agent': 'PlatformDeepSearchBot/1.0 (+https://platform.local)',
          accept: 'text/html',
        },
      });
      if (res.ok) {
        const html = await readResponseTextBounded(res, MAX_HTML_BYTES);
        const snippetRegex =
          /class="result__snippet"[^>]*>([\s\S]*?)<\/a>|class="result__snippet"[^>]*>([\s\S]*?)<\/div>/gi;
        for (const match of html.matchAll(snippetRegex)) {
          const text = normalizeWhitespace((match[1] ?? match[2] ?? '').replace(/<[^>]+>/g, ' '));
          if (text.length >= 15 && !snippets.includes(text)) {
            snippets.push(text);
          }
          if (snippets.length >= 5) break;
        }
        if (snippets.length > 0) {
          notes.push(`Найдено открытых веб-сниппетов: ${snippets.length}`);
        }
      }
    } catch {
      // Non-fatal: web search failures must never block onboarding
    }
  }

  return { dadataCompanyName, dadataAddress, snippets, notes };
}

interface IndustryHeuristic {
  industry: string;
  keywords: RegExp;
  defaultModel: BusinessModel;
  activities: string[];
  products: string[];
  clients: string[];
}

const INDUSTRY_HEURISTICS: IndustryHeuristic[] = [
  {
    industry: 'Логистика и цепочки поставок',
    keywords: /логистик|склад|доставк|груз|3pl|транспорт|накладн|рейс|перевозк|фулфилмент|цепочк/i,
    defaultModel: 'B2B',
    activities: ['Складская логистика и обработка заказов', 'Грузоперевозки и управление рейсами'],
    products: ['Доставка и экспедирование грузов', 'Ответственное хранение и комплектация'],
    clients: ['Торговые компании и дистрибьюторы', 'Производители и e-commerce площадки'],
  },
  {
    industry: 'Ритейл и E-commerce',
    keywords:
      /ритейл|магазин|маркетплейс|e-commerce|ecommerce|розниц|wildberries|ozon|каталог|корзин/i,
    defaultModel: 'B2C',
    activities: ['Розничные и онлайн-продажи', 'Управление ассортиментом и заказами'],
    products: ['Потребительские товары', 'Онлайн-витрина и клиентский сервис'],
    clients: ['Розничные покупатели', 'Постоянные онлайн-клиенты'],
  },
  {
    industry: 'Производство и промышленность',
    keywords: /производств|завод|цех|оборудован|станок|промышленн|металл|фабрик|сборк|выпуск/i,
    defaultModel: 'B2B',
    activities: ['Серийное и контрактное производство', 'Контроль качества и снабжение'],
    products: ['Промышленная продукция и комплектующие', 'Поставки по спецификациям заказчиков'],
    clients: ['Промышленные предприятия', 'Оптовые и строительные дистрибьюторы'],
  },
  {
    industry: 'Строительство и недвижимость',
    keywords: /строительств|стройк|девелопмент|недвижимост|подряд|ремонт|проектирован|объект/i,
    defaultModel: 'B2B',
    activities: ['Строительно-монтажные работы', 'Проектирование и управление объектами'],
    products: ['Генподряд и инженерные работы', 'Коммерческая и жилая недвижимость'],
    clients: ['Девелоперы и коммерческие заказчики', 'Частные инвесторы и покупатели'],
  },
  {
    industry: 'Финансы и бухгалтерия',
    keywords: /финанс|банк|бухгалтер|кредит|страхован|аудит|инвестиц|финтех|платеж/i,
    defaultModel: 'B2B',
    activities: ['Финансовое и бухгалтерское сопровождение', 'Аудит и управление рисками'],
    products: ['Учёт и отчётность', 'Финансовый консалтинг и платёжные сервисы'],
    clients: ['Компании малого и среднего бизнеса', 'Корпоративные клиенты'],
  },
  {
    industry: 'ИТ и разработка',
    keywords:
      /разработк|программн|saas|облачн|цифров|интегратор|приложен|software|crm|erp|\bit\b|\bит\b/i,
    defaultModel: 'B2B',
    activities: ['Разработка и внедрение ПО', 'ИТ-интеграция и техподдержка'],
    products: ['Цифровые продукты и SaaS-сервисы', 'Заказная разработка и автоматизация'],
    clients: ['Корпоративные и технологические компании', 'Растущий SMB-сегмент'],
  },
  {
    industry: 'Образование и EdTech',
    keywords: /образован|обучен|курс|школ|университет|edtech|тренинг|академ/i,
    defaultModel: 'B2C',
    activities: [
      'Образовательные программы и онлайн-курсы',
      'Методическое сопровождение слушателей',
    ],
    products: ['Курсы повышения квалификации', 'Корпоративное и индивидуальное обучение'],
    clients: ['Частные слушатели и специалисты', 'Корпоративные отделы обучения'],
  },
  {
    industry: 'Медицина и здравоохранение',
    keywords: /медицин|клиник|здоров|врач|пациент|аптек|фарм|лаборатор|стоматолог/i,
    defaultModel: 'B2C',
    activities: ['Оказание медицинских и диагностических услуг', 'Ведение пациентов и расписания'],
    products: ['Приёмы специалистов и диагностика', 'Комплексные программы лечения'],
    clients: ['Частные пациенты', 'Корпоративные клиенты по ДМС'],
  },
];

function inferBusinessModel(corpus: string, fallback: BusinessModel): BusinessModel {
  if (/b2b2c/i.test(corpus)) return 'B2B2C';
  if (/b2g|госзакуп|тендер|муниципал|госсектор/i.test(corpus)) return 'B2G';
  const hasB2b = /b2b|опт|корпоратив|компаниям|бизнесу|юрлиц|поставк|3pl|подряд/i.test(corpus);
  const hasB2c = /b2c|розниц|покупател|пациент|физлиц|интернет-магазин/i.test(corpus);
  if (hasB2b && hasB2c) return 'B2B2C';
  if (hasB2b) return 'B2B';
  if (hasB2c) return 'B2C';
  return fallback;
}

function cleanCompanyTitle(rawTitle: string): string {
  const firstSegment = rawTitle.split(/\s+[—–|-]\s+/)[0] ?? rawTitle;
  return firstSegment.trim().slice(0, 120);
}

interface LlmExtractedProfile {
  companyName?: string | null;
  industry?: string | null;
  businessDescription?: string | null;
  businessModel?: string | null;
  activities?: string[];
  productsAndServices?: string[];
  clientCategories?: string[];
  geography?: string | null;
}

function parseLlmJsonOutput(raw: string): LlmExtractedProfile | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = (fenced?.[1] ?? raw).trim();
  if (!candidate.startsWith('{')) {
    return null;
  }

  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    const toStr = (val: unknown): string | null =>
      typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
    const toStrList = (val: unknown): string[] | undefined => {
      if (!Array.isArray(val)) return undefined;
      const items = val
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim());
      return items.length > 0 ? items.slice(0, 8) : undefined;
    };

    return {
      companyName: toStr(parsed.companyName),
      industry: toStr(parsed.industry),
      businessDescription: toStr(parsed.businessDescription),
      businessModel: toStr(parsed.businessModel),
      activities: toStrList(parsed.activities),
      productsAndServices: toStrList(parsed.productsAndServices),
      clientCategories: toStrList(parsed.clientCategories),
      geography: toStr(parsed.geography),
    };
  } catch {
    return null;
  }
}

function dedupeStrings(items: string[], max = 6): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const cleaned = raw.trim();
    const key = cleaned.toLowerCase();
    if (cleaned.length >= 2 && !seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
    if (result.length >= max) break;
  }
  return result;
}

export interface DeepSearchInput {
  companyName?: string;
  inn?: string;
  website?: string;
  descriptionHint?: string;
}

export interface DeepSearchOptions {
  fetchImpl?: FetchLike;
  enableNetwork?: boolean;
  onProgress?: (event: CrawlStreamEvent) => void;
  brief?: CrawlBrief;
  signal?: AbortSignal;
}

export interface DeepSearchOutput {
  companyName: string | null;
  inn: string | null;
  legalEntityType: LegalEntityType | null;
  website: string | null;
  industry: TrackedStringField;
  businessDescription: TrackedStringField;
  businessModel: TrackedStringField;
  activities: TrackedStringListField;
  productsAndServices: TrackedStringListField;
  clientCategories: TrackedStringListField;
  geography: TrackedStringField;
  summary: DeepSearchSummary;
}

export async function runAgenticCompanyDeepSearch(
  input: DeepSearchInput,
  options?: DeepSearchOptions,
): Promise<DeepSearchOutput> {
  const nowIso = new Date().toISOString();
  const sourcesChecked: string[] = [];
  const notes: string[] = [];

  // Layer 1: Offline Russian INN decoder
  let parsedInn: ParsedRussianInn | null = null;
  if (input.inn?.trim()) {
    sourcesChecked.push('inn_decoder');
    parsedInn = parseRussianInn(input.inn);
    if (parsedInn.valid) {
      notes.push(
        `ИНН ${parsedInn.normalized}: ${parsedInn.legalLabel ?? 'юрлицо'}${parsedInn.regionName ? `, регион — ${parsedInn.regionName}` : ''}`,
      );
    }
  }

  // Always validate website URL against SSRF (even in test/offline mode)
  let validatedUrl: URL | null = null;
  if (input.website?.trim()) {
    validatedUrl = await validateSafePublicUrl(input.website, { skipDnsLookup: true });
  }

  const networkEnabled =
    (options?.enableNetwork ?? (config.DEEP_SEARCH_ENABLE_NETWORK && config.NODE_ENV !== 'test')) ||
    Boolean(options?.fetchImpl);
  const fetchImpl = options?.fetchImpl ?? fetch;

  // Layer 2: Website crawl (SSRF-safe, multi-page)
  let previewSent = false;
  const onProgress = options?.onProgress;
  options?.signal?.throwIfAborted();
  onProgress?.({ type: 'status', phase: 'connecting' });
  let crawledPages: ParsedHtmlPage[] = [];
  if (validatedUrl && networkEnabled) {
    sourcesChecked.push('website_crawl');
    const crawlResult = await crawlWebsite(validatedUrl, {
      ...options,
      onProgress:
        onProgress &&
        ((event) => {
          if (event.type === 'page') previewSent = true;
          onProgress(event);
        }),
    });
    crawledPages = crawlResult.pages;
    notes.push(...crawlResult.notes);
  } else if (validatedUrl) {
    notes.push(
      `URL сайта ${validatedUrl.hostname} проверен (сетевой обход отключён в текущем режиме)`,
    );
  }

  if (onProgress && !previewSent) {
    onProgress({
      type: 'fallback',
      reason: !validatedUrl ? 'no_website' : networkEnabled ? 'blocked' : 'network_disabled',
      page: buildBriefFallbackPreview(
        options?.brief ?? { problem: input.descriptionHint },
        validatedUrl,
      ),
    });
  }

  // Layer 3: Open-web search / optional DaData free tier
  let webSearch: WebSearchResult = {
    dadataCompanyName: null,
    dadataAddress: null,
    snippets: [],
    notes: [],
  };
  if (networkEnabled && (parsedInn?.valid || input.companyName?.trim() || validatedUrl)) {
    sourcesChecked.push('web_search');
    webSearch = await collectOpenWebEvidence(
      {
        inn: parsedInn,
        companyName: input.companyName,
        websiteHost: validatedUrl?.hostname,
      },
      fetchImpl,
      options?.signal,
    );
    notes.push(...webSearch.notes);
  }

  const websiteTitles = crawledPages.map((p) => p.title).filter((v): v is string => Boolean(v));
  const websiteMetas = crawledPages
    .map((p) => p.metaDescription)
    .filter((v): v is string => Boolean(v));
  const websiteJsonLdNames = crawledPages.flatMap((p) => p.jsonLdNames);
  const websiteJsonLdDescriptions = crawledPages.flatMap((p) => p.jsonLdDescriptions);
  const websiteJsonLdAddresses = crawledPages.flatMap((p) => p.jsonLdAddresses);
  const websiteHeadings = dedupeStrings(
    crawledPages.flatMap((p) => p.headings),
    12,
  );
  const websiteTextCorpus = crawledPages.map((p) => p.visibleText).join('\n');

  // Layer 4: LLM Gateway synthesis with deterministic heuristic fallback
  options?.signal?.throwIfAborted();
  onProgress?.({ type: 'status', phase: 'extracting' });
  sourcesChecked.push('llm_synthesis');
  const promptContext = [
    input.companyName ? `Название от пользователя: ${input.companyName}` : null,
    parsedInn?.valid
      ? `ИНН: ${parsedInn.normalized} (${parsedInn.legalLabel ?? 'юрлицо'}, регион: ${parsedInn.regionName ?? 'не определён'})`
      : null,
    validatedUrl ? `Сайт: ${validatedUrl.toString()}` : null,
    input.descriptionHint ? `Запрос / описание заказчика: ${input.descriptionHint}` : null,
    websiteTitles.length > 0 ? `Заголовки страниц: ${websiteTitles.join(' | ')}` : null,
    websiteMetas.length > 0 ? `Meta description: ${websiteMetas.join(' | ')}` : null,
    websiteJsonLdDescriptions.length > 0
      ? `JSON-LD: ${websiteJsonLdDescriptions.join(' | ')}`
      : null,
    websiteHeadings.length > 0 ? `Разделы сайта: ${websiteHeadings.join('; ')}` : null,
    websiteTextCorpus ? `Фрагмент текста сайта: ${websiteTextCorpus.slice(0, 1500)}` : null,
    webSearch.snippets.length > 0 ? `Веб-сниппеты: ${webSearch.snippets.join(' | ')}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const completion = llmGateway.complete({
    operation: 'business_profile.deep_search',
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content:
          'Ты аналитик B2B-платформы. Верни строго JSON с полями: companyName, industry, businessDescription, businessModel (B2B|B2C|B2G|B2B2C|other), activities (string[]), productsAndServices (string[]), clientCategories (string[]), geography. Не выдумывай неподтверждённые факты.',
      },
      {
        role: 'user',
        content: promptContext || 'Минимальные сведения о компании заказчика.',
      },
    ],
  });

  const llmOutput = options?.signal
    ? await awaitWithAbort(completion, options.signal)
    : await completion;
  const llmParsed = parseLlmJsonOutput(llmOutput.content);

  const hasWebsiteEvidence = crawledPages.length > 0;
  const hasWebSearchEvidence =
    webSearch.snippets.length > 0 || Boolean(webSearch.dadataCompanyName);
  const hasUserHint = Boolean(input.descriptionHint?.trim());
  const primarySource: FieldSource = hasWebsiteEvidence
    ? 'website'
    : hasWebSearchEvidence
      ? 'web_search'
      : hasUserHint
        ? 'user_input'
        : parsedInn?.valid
          ? 'inn'
          : 'user_input';

  const fullCorpus = [
    input.companyName ?? '',
    input.descriptionHint ?? '',
    websiteTitles.join(' '),
    websiteMetas.join(' '),
    websiteJsonLdDescriptions.join(' '),
    websiteHeadings.join(' '),
    websiteTextCorpus,
    webSearch.snippets.join(' '),
  ].join(' ');

  const matchedIndustry = INDUSTRY_HEURISTICS.find((item) => item.keywords.test(fullCorpus));

  const extractedCompanyName =
    input.companyName?.trim() ||
    webSearch.dadataCompanyName ||
    websiteJsonLdNames[0] ||
    crawledPages[0]?.ogSiteName ||
    (websiteTitles[0] ? cleanCompanyTitle(websiteTitles[0]) : null) ||
    llmParsed?.companyName ||
    (parsedInn?.valid
      ? `${parsedInn.legalEntityType === 'sole_proprietor' ? 'ИП' : 'ООО'} (ИНН ${parsedInn.normalized})`
      : null);

  const industryValue =
    llmParsed?.industry ??
    matchedIndustry?.industry ??
    (hasWebsiteEvidence || hasUserHint || hasWebSearchEvidence
      ? 'B2B-услуги и операционная деятельность'
      : parsedInn?.valid
        ? `${parsedInn.legalLabel ?? 'Коммерческая организация'} (отрасль требует уточнения)`
        : null);

  const heuristicDescription =
    websiteJsonLdDescriptions[0] ??
    websiteMetas[0] ??
    (hasWebsiteEvidence && websiteHeadings.length > 0
      ? `${extractedCompanyName ?? 'Компания'}: ${websiteHeadings.slice(0, 3).join(', ')}.`
      : null) ??
    webSearch.snippets[0] ??
    (input.descriptionHint?.trim()
      ? `Предварительное описание на основе первого обращения: ${input.descriptionHint.trim().slice(0, 260)}`
      : null) ??
    (parsedInn?.valid
      ? `${parsedInn.legalLabel ?? 'Организация'} (ИНН ${parsedInn.normalized})${parsedInn.regionName ? `, регион регистрации: ${parsedInn.regionName}` : ''}.`
      : null);

  const businessDescriptionValue = llmParsed?.businessDescription ?? heuristicDescription;

  const businessModelValue: string | null =
    llmParsed?.businessModel ??
    (fullCorpus.trim().length > 0 || parsedInn?.valid
      ? inferBusinessModel(
          fullCorpus,
          matchedIndustry?.defaultModel ??
            (parsedInn?.legalEntityType === 'sole_proprietor' ? 'B2C' : 'B2B'),
        )
      : null);

  const headingCandidates = websiteHeadings.filter(
    (heading) =>
      heading.length >= 4 &&
      heading.length <= 80 &&
      heading.toLowerCase() !== (extractedCompanyName ?? '').toLowerCase(),
  );

  const activitiesValue =
    llmParsed?.activities ??
    dedupeStrings([...headingCandidates.slice(0, 3), ...(matchedIndustry?.activities ?? [])], 4);

  const productsValue =
    llmParsed?.productsAndServices ??
    dedupeStrings([...headingCandidates.slice(1, 4), ...(matchedIndustry?.products ?? [])], 4);

  const clientsValue =
    llmParsed?.clientCategories ??
    dedupeStrings(
      matchedIndustry?.clients ??
        (businessModelValue === 'B2C'
          ? ['Частные клиенты и конечные потребители']
          : ['Компании малого и среднего бизнеса', 'Корпоративные заказчики']),
      4,
    );

  let geographyValue: string | null = llmParsed?.geography ?? null;
  let geographySource: FieldSource = primarySource;
  if (!geographyValue) {
    if (websiteJsonLdAddresses[0]) {
      geographyValue = websiteJsonLdAddresses[0];
      geographySource = 'website';
    } else if (webSearch.dadataAddress) {
      geographyValue = webSearch.dadataAddress;
      geographySource = 'web_search';
    } else if (parsedInn?.valid && parsedInn.regionName) {
      geographyValue = parsedInn.regionName;
      geographySource = 'inn';
    } else if (hasWebsiteEvidence || hasUserHint) {
      geographyValue = 'Россия (требует уточнения)';
      geographySource = primarySource;
    }
  } else if (parsedInn?.valid && parsedInn.regionName && !hasWebsiteEvidence) {
    geographySource = 'inn';
  }

  return {
    companyName: extractedCompanyName,
    inn: parsedInn?.valid ? parsedInn.normalized : null,
    legalEntityType: parsedInn?.valid ? parsedInn.legalEntityType : null,
    website: validatedUrl ? validatedUrl.toString() : null,
    industry: {
      value: industryValue,
      source: primarySource,
      status: 'unconfirmed',
      updatedAt: nowIso,
    },
    businessDescription: {
      value: businessDescriptionValue,
      source: websiteJsonLdDescriptions[0] || websiteMetas[0] ? 'website' : primarySource,
      status: 'unconfirmed',
      updatedAt: nowIso,
    },
    businessModel: {
      value: businessModelValue,
      source: primarySource,
      status: 'unconfirmed',
      updatedAt: nowIso,
    },
    activities: {
      value: activitiesValue,
      source: primarySource,
      status: 'unconfirmed',
      updatedAt: nowIso,
    },
    productsAndServices: {
      value: productsValue,
      source: primarySource,
      status: 'unconfirmed',
      updatedAt: nowIso,
    },
    clientCategories: {
      value: clientsValue,
      source: primarySource,
      status: 'unconfirmed',
      updatedAt: nowIso,
    },
    geography: {
      value: geographyValue,
      source: geographySource,
      status: 'unconfirmed',
      updatedAt: nowIso,
    },
    summary: {
      ranAt: nowIso,
      sourcesChecked,
      websitePagesRead: crawledPages.length,
      searchSnippetsRead: webSearch.snippets.length,
      llmProvider: llmOutput.provider,
      notes,
    },
  };
}

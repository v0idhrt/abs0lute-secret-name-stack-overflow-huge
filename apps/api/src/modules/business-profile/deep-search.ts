import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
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
  buildSearchResultsPreviewPage,
  buildWebsiteFallbackPreview,
  enrichSpaCrawlPreview,
  extractCrawlPreview,
  extractSpaScriptHrefs,
  extractStylesheetHrefs,
  extractTextsFromSpaJsBundle,
  isBusinessSectionLink,
  isSparseSpaShell,
  rewriteCssUrls,
} from './crawl-preview';

const ONE_HOUR_MS = 60 * 60 * 1000;
const WEBSITE_TIMEOUT_MS = 4_000;
const CRAWL_TIMEOUT_MS = 9_000;
const SEARCH_TIMEOUT_MS = 7_500;
const SEARCH_PROVIDER_TIMEOUT_MS = 2_200;
// Heavy builder landing pages (Tilda Zero Block, Elementor) ship 1.2–2.0 MB of
// HTML with the whole section layout in `<body>`; a 1 MB cap cut them mid-body.
const MAX_HTML_BYTES = 2_200_000;
const MAX_REDIRECTS = 5;
const MAX_INTERNAL_LINKS = 2;
const EXCLUDED_INTERNAL_PATH =
  /^\/(?:login|logout|signin|sign-in|signup|sign-up|register|auth|account|cart|basket|checkout|privacy|policy|terms|search)(?:\/|$)/i;
const NON_PAGE_EXTENSION =
  /\.(?:pdf|jpe?g|png|gif|webp|svg|ico|bmp|zip|rar|7z|gz|tar|xml|json|txt|csv|docx?|xlsx?|pptx?|mp4|mp3|avi|mov)$/i;

const MIRROR_PAGE_TIMEOUT_MS = 6_000;
const MIRROR_CSS_TIMEOUT_MS = 2_500;
const MAX_MIRROR_CSS_BYTES = 256 * 1024;
export const CRAWL_MIRROR_MAX_PER_HOUR = 40;
const HTML_CONTENT_TYPE = /text\/(?:html|plain)|application\/xhtml/;
const CSS_CONTENT_TYPE = /^\s*(?:text\/css|text\/plain|application\/octet-stream)(?:\s*;|$)/i;
const MAX_CSS_IMPORTS_TO_INSPECT = 3;
const MAX_SPA_BUNDLE_BYTES = 512 * 1024;
const SPA_BUNDLE_TIMEOUT_MS = 2_500;
const MAX_SPA_PHRASES = 36;
const JS_CONTENT_TYPE =
  /(?:javascript|ecmascript|text\/plain|application\/octet-stream)(?:\s*;|$)/i;
const AUTH_HOST_BOUNCE = /^(?:sso|passport|auth|login|oauth|id|accounts)\./i;
const AUTH_PATH_BOUNCE = /^\/(?:sso|passport|login|signin|oauth|showcaptcha|checkcaptcha)(?:\/|$)/i;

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

function selectInternalLinks(html: string, pageUrl: URL, limit: number): string[] {
  const priorityOne: string[] = [];
  const priorityTwo: string[] = [];
  const seen = new Set<string>();
  const baseHref = pageUrl.href.split('#')[0];
  const closingRegex = /<\/a\s*>/gi;
  const linkRegex = /<a\b([^>]*)>/gi;

  for (const match of html.matchAll(linkRegex)) {
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(match[1] ?? '');
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim();
    if (!href || href.startsWith('#') || /^(?:mailto|tel|javascript|data|blob):/i.test(href)) {
      continue;
    }
    let resolved: URL;
    try {
      resolved = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (resolved.origin !== pageUrl.origin) continue;
    resolved.hash = '';
    const normalized = resolved.toString();
    if (normalized === baseHref || resolved.pathname === pageUrl.pathname) continue;
    if (EXCLUDED_INTERNAL_PATH.test(resolved.pathname)) continue;
    if (NON_PAGE_EXTENSION.test(resolved.pathname)) continue;
    if (seen.has(normalized)) continue;

    const contentStart = (match.index ?? 0) + match[0].length;
    closingRegex.lastIndex = contentStart;
    const closing = closingRegex.exec(html);
    const anchorText = closing
      ? normalizeWhitespace(html.slice(contentStart, closing.index).replace(/<[^>]+>/g, ' '))
      : '';

    seen.add(normalized);
    if (isBusinessSectionLink(resolved.pathname, anchorText)) {
      priorityOne.push(normalized);
      if (priorityOne.length >= limit) break;
      continue;
    }
    const depth = resolved.pathname.split('/').filter(Boolean).length;
    if (priorityTwo.length < limit && depth >= 1 && depth <= 2 && !resolved.search) {
      priorityTwo.push(normalized);
    }
  }

  return [...priorityOne, ...priorityTwo].slice(0, limit);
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

  const internalLinks = selectInternalLinks(html, pageUrl, MAX_INTERNAL_LINKS);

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

function normalizeCharset(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^["']|["']$/g, '');
  if (!cleaned) return null;
  if (cleaned === 'cp1251' || cleaned === 'win-1251' || cleaned === 'windows-1251') {
    return 'windows-1251';
  }
  if (cleaned === 'koi8r' || cleaned === 'koi8-r') {
    return 'koi8-r';
  }
  if (cleaned === 'utf8' || cleaned === 'utf-8') {
    return 'utf-8';
  }
  return cleaned;
}

function detectResponseCharset(contentType: string | null, bytes: Uint8Array): string {
  const headerMatch = contentType ? /charset\s*=\s*["']?([^"';\s]+)/i.exec(contentType) : null;
  const fromHeader = normalizeCharset(headerMatch?.[1]);
  if (fromHeader) return fromHeader;

  const headSlice = bytes.subarray(0, Math.min(bytes.byteLength, 2048));
  const headAscii = new TextDecoder('latin1').decode(headSlice);
  const metaCharset =
    /<meta\b[^>]*\bcharset\s*=\s*["']?\s*([^"';\s/>]+)/i.exec(headAscii)?.[1] ??
    /<meta\b[^>]*http-equiv\s*=\s*["']?content-type["']?[^>]*content\s*=\s*["'][^"']*charset\s*=\s*([^"';\s]+)/i.exec(
      headAscii,
    )?.[1] ??
    /<meta\b[^>]*content\s*=\s*["'][^"']*charset\s*=\s*([^"';\s]+)[^>]*http-equiv\s*=\s*["']?content-type["']?/i.exec(
      headAscii,
    )?.[1];
  return normalizeCharset(metaCharset) ?? 'utf-8';
}

function decodeBytesWithCharset(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset as ConstructorParameters<typeof TextDecoder>[0], {
      fatal: false,
    }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

async function readResponseTextBounded(res: Response, maxBytes: number): Promise<string> {
  let merged: Uint8Array;
  if (!res.body) {
    const buffer = await res.arrayBuffer();
    merged = new Uint8Array(buffer.slice(0, maxBytes));
  } else {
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

    merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
  }

  const charset = detectResponseCharset(res.headers.get('content-type'), merged);
  return decodeBytesWithCharset(merged, charset);
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const CRAWL_HEADERS = {
  'user-agent': 'Mozilla/5.0 (compatible; PoDeluBot/1.0; +https://sad31dasd13esd.boxes-app.site)',
  accept: 'text/html,application/xhtml+xml,text/plain',
  'accept-language': 'ru-RU,ru;q=0.9,en;q=0.7',
};

export async function fetchPinnedWebsite(
  url: URL,
  signal: AbortSignal,
  headers: Record<string, string> = CRAWL_HEADERS,
  resolvedAddress?: string,
): Promise<Response> {
  const address = resolvedAddress ?? (await resolvePublicAddress(url, signal));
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
        headers: { ...headers, host: url.host, 'accept-encoding': 'gzip, deflate, br' },
        agent: false,
        signal,
      },
      (message) => {
        const status = message.statusCode ?? 502;
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(message.headers)) {
          if (value) responseHeaders.set(name, Array.isArray(value) ? value.join(', ') : value);
        }
        const encoding = (responseHeaders.get('content-encoding') ?? '').trim().toLowerCase();
        const decompressor =
          encoding === 'br'
            ? createBrotliDecompress()
            : encoding === 'gzip' || encoding === 'x-gzip'
              ? createGunzip()
              : encoding === 'deflate'
                ? createInflate()
                : null;
        const hasBody = status >= 200 && status < 300;
        if (!hasBody || (encoding && encoding !== 'identity' && !decompressor)) {
          // Non-2xx or an unsupported encoding: never hand compressed bytes to the caller.
          message.destroy();
          resolve(
            new Response(null, {
              status: status < 200 || status > 599 ? 502 : status,
              headers: responseHeaders,
            }),
          );
          return;
        }
        let stream: Readable = message;
        if (decompressor) {
          responseHeaders.delete('content-encoding');
          responseHeaders.delete('content-length');
          message.on('error', (error) => decompressor.destroy(error));
          decompressor.on('error', () => message.destroy());
          stream = message.pipe(decompressor);
        }
        resolve(
          new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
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

/**
 * A cross-host jump into an SSO/login/passport or CAPTCHA endpoint is an auth
 * bounce, not the customer's site. Following it only yields an empty cookie
 * page, so stop cleanly instead of degrading the preview.
 */
function isAuthBounceRedirect(next: URL, initial: URL): boolean {
  if (next.hostname === initial.hostname) return false;
  return AUTH_HOST_BOUNCE.test(next.hostname) || AUTH_PATH_BOUNCE.test(next.pathname);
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
  const visitedRedirects = new Set<string>([currentUrl.href]);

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
      const validatedNext = await validateSafePublicUrl(nextUrl.href, { skipDnsLookup: true });
      if (isAuthBounceRedirect(validatedNext, initialUrl)) return null;
      if (visitedRedirects.has(validatedNext.href)) {
        return null;
      }
      visitedRedirects.add(validatedNext.href);
      currentUrl = validatedNext;
      continue;
    }

    const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
    if (
      res.status < 200 ||
      res.status >= 300 ||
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
 * A Vite/React CSR shell keeps all Russian headings, services and contacts as
 * string literals inside its JS bundle. Fetch up to two same-site bundles through
 * the same SSRF-safe path and return the business phrases they contain.
 */
async function fetchSpaPhrases(
  html: string,
  pageUrl: URL,
  fetchImpl: FetchLike | undefined,
  signal: AbortSignal,
): Promise<string[]> {
  if (!isSparseSpaShell(html, extractCrawlPreview(html, pageUrl).page)) return [];
  const hrefs = extractSpaScriptHrefs(html, pageUrl);
  if (hrefs.length === 0) return [];

  const bundles = await Promise.allSettled(
    hrefs.map(async (href) => {
      try {
        const scriptUrl = await validateSafePublicUrl(href, { skipDnsLookup: true });
        const fetched = await fetchTextWithSafeRedirects(scriptUrl, fetchImpl, signal, {
          accept: 'text/javascript,application/javascript,*/*;q=0.1',
          maxBytes: MAX_SPA_BUNDLE_BYTES,
          timeoutMs: SPA_BUNDLE_TIMEOUT_MS,
          allowContentType: JS_CONTENT_TYPE,
        });
        return fetched ? extractTextsFromSpaJsBundle(fetched.text) : [];
      } catch {
        return [];
      }
    }),
  );

  const phrases: string[] = [];
  const seen = new Set<string>();
  for (const outcome of bundles) {
    if (outcome.status !== 'fulfilled') continue;
    for (const phrase of outcome.value) {
      const key = phrase.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      phrases.push(phrase);
      if (phrases.length >= MAX_SPA_PHRASES) break;
    }
    if (phrases.length >= MAX_SPA_PHRASES) break;
  }
  return phrases;
}

const CSS_IMPORT_RULE =
  /@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^)"'\s;]+))\s*\)?[^;{}]*(?:;|$)/gi;
const MULTI_PART_PUBLIC_SUFFIX = /^(?:co|com|org|net|ac|gov|edu)\.[a-z]{2,}$/i;

function resolveCssImportHref(rule: RegExpExecArray, baseHref: string): URL | null {
  const raw = (rule[1] ?? rule[2] ?? rule[3] ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw, baseHref);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function registrableHostname(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  return MULTI_PART_PUBLIC_SUFFIX.test(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}

function isSameSiteStylesheet(hostname: string, references: readonly URL[]): boolean {
  const host = hostname.toLowerCase();
  return references.some((reference) => {
    const referenceHost = reference.hostname.toLowerCase();
    return (
      host === referenceHost ||
      host.endsWith(`.${referenceHost}`) ||
      referenceHost.endsWith(`.${host}`) ||
      registrableHostname(host) === registrableHostname(referenceHost)
    );
  });
}

/**
 * Splices same-site `@import` stylesheets into their parent CSS so a page that
 * keeps its theme in an imported file is still fully styled when scripts are
 * stripped. Cross-origin and unsafe imports stay unstyled (`rewriteCssUrls`
 * removes every remaining `@import`).
 */
async function inlineSameSiteStylesheetImports(
  css: string,
  stylesheetUrl: URL,
  pageUrl: URL,
  fetchImpl: FetchLike | undefined,
  signal: AbortSignal,
): Promise<string> {
  const rules = [...css.matchAll(CSS_IMPORT_RULE)];
  if (rules.length === 0) return css;

  const references = [stylesheetUrl, pageUrl];
  const fetchedByHref = new Map<string, string>();
  let inspected = 0;
  for (const rule of rules) {
    if (inspected >= MAX_CSS_IMPORTS_TO_INSPECT) break;
    const importUrl = resolveCssImportHref(rule, stylesheetUrl.href);
    if (!importUrl) continue;
    inspected += 1;
    if (!isSameSiteStylesheet(importUrl.hostname, references)) continue;
    try {
      const validated = await validateSafePublicUrl(importUrl.href, { skipDnsLookup: true });
      const fetched = await fetchTextWithSafeRedirects(validated, fetchImpl, signal, {
        accept: 'text/css,*/*;q=0.1',
        maxBytes: MAX_MIRROR_CSS_BYTES,
        timeoutMs: MIRROR_CSS_TIMEOUT_MS,
        allowContentType: CSS_CONTENT_TYPE,
      });
      if (fetched)
        fetchedByHref.set(importUrl.href, rewriteCssUrls(fetched.text, fetched.url.href));
    } catch {
      // Leave failed imports stripped by rewriteCssUrls.
    }
  }
  if (fetchedByHref.size === 0) return css;

  return css.replace(CSS_IMPORT_RULE, (_rule, doubleQuoted, singleQuoted, bare) => {
    const raw = (doubleQuoted ?? singleQuoted ?? bare ?? '').trim();
    try {
      return fetchedByHref.get(new URL(raw, stylesheetUrl.href).href) ?? '';
    } catch {
      return '';
    }
  });
}

/**
 * Fetches up to sixteen stylesheets (including `<link rel="preload" as="style">`)
 * through the same SSRF-safe path, inlines same-site `@import`s and rewrites
 * relative asset URLs against each CSS URL. Duplicate absolute `<link>` URLs are
 * collapsed before fetching, so a Tilda fallback copy never burns a slot.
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
        if (!fetched) return undefined;
        const expanded = await inlineSameSiteStylesheetImports(
          fetched.text,
          fetched.url,
          pageUrl,
          fetchImpl,
          signal,
        );
        return rewriteCssUrls(expanded, fetched.url.href);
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
  spaPhrases?: readonly string[],
): Promise<{ page: CrawlPreviewPage; evidence: CrawlEvidenceItem[] }> {
  const snapshot = extractCrawlPreview(fetched.html, fetched.url);
  const phrases =
    spaPhrases ??
    (await fetchSpaPhrases(
      fetched.html,
      fetched.url,
      fetchImpl,
      signal ?? AbortSignal.timeout(MIRROR_PAGE_TIMEOUT_MS),
    ));
  const enriched = phrases.length
    ? enrichSpaCrawlPreview(fetched.html, fetched.url, phrases)
    : snapshot;
  const inlinedCssBlocks = await fetchInlinedStylesheets(
    fetched.html,
    fetched.url,
    fetchImpl,
    signal ?? AbortSignal.timeout(MIRROR_PAGE_TIMEOUT_MS),
  );
  const mirror = buildSanitizedDomMirror(fetched.html, fetched.url.href, inlinedCssBlocks, phrases);
  return {
    page: {
      ...enriched.page,
      sanitizedHtml: mirror.sanitizedHtml,
      renderMode: mirror.renderMode,
    },
    evidence: enriched.evidence,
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
  let fetched: { url: URL; html: string } | null;
  try {
    fetched = await fetchHtmlWithSafeRedirects(target, crawlMirrorFetchOverride, signal);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'CRAWL_MIRROR_UNAVAILABLE',
      'Не удалось получить страницу сайта для зеркала',
      502,
    );
  }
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
  options?: DeepSearchOptions & { maxInternalLinks?: number },
): Promise<WebsiteCrawlResult> {
  const notes: string[] = [];
  const deadline = AbortSignal.timeout(CRAWL_TIMEOUT_MS);
  const signal = options?.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const visited = new Set<string>();
  const onProgress = options?.onProgress;
  const maxInternalLinks = options?.maxInternalLinks ?? MAX_INTERNAL_LINKS;
  let previewSent = false;

  async function parsePage(fetched: { url: URL; html: string }): Promise<ParsedHtmlPage> {
    const parsed = parseHtmlPage(fetched.html, fetched.url);
    const spaPhrases = await fetchSpaPhrases(fetched.html, fetched.url, options?.fetchImpl, signal);
    if (spaPhrases.length > 0) {
      parsed.headings = [
        ...new Set([
          ...parsed.headings,
          ...spaPhrases.filter((phrase) => phrase.length >= 3 && phrase.length <= 140),
        ]),
      ].slice(0, 20);
      parsed.visibleText = [parsed.visibleText, ...spaPhrases]
        .filter(Boolean)
        .join(' ')
        .slice(0, 6_000);
    }

    const buildLocalMirror = () => {
      const snapshot = spaPhrases.length
        ? enrichSpaCrawlPreview(fetched.html, fetched.url, spaPhrases)
        : extractCrawlPreview(fetched.html, fetched.url);
      const domMirror = buildSanitizedDomMirror(
        fetched.html,
        fetched.url.href,
        undefined,
        spaPhrases,
      );
      return {
        page: {
          ...snapshot.page,
          sanitizedHtml: domMirror.sanitizedHtml,
          renderMode: domMirror.renderMode,
        },
        evidence: snapshot.evidence,
      };
    };

    if (onProgress && !visited.has(fetched.url.href) && !options?.signal?.aborted) {
      visited.add(fetched.url.href);
      let mirror: Awaited<ReturnType<typeof buildCrawlMirrorPage>> | null = null;
      if (deadline.aborted) {
        // Internal crawl deadline fired before CSS mirroring: degrade to local preview without 504.
        mirror = buildLocalMirror();
      } else {
        try {
          mirror = await buildCrawlMirrorPage(fetched, options?.fetchImpl, signal, spaPhrases);
        } catch (error) {
          if (options?.signal?.aborted) throw error;
          mirror = buildLocalMirror();
        }
      }
      if (mirror && mirror.page.status === 'ok' && !options?.signal?.aborted) {
        if (!previewSent) onProgress({ type: 'status', phase: 'scanning' });
        previewSent = true;
        onProgress({ type: 'page', page: mirror.page });
        for (const evidence of mirror.evidence) onProgress({ type: 'evidence', evidence });
      }
    }
    return parsed;
  }

  // Public entry points for the same domain: an apex host often bounces into
  // SSO while `www.` (or plain HTTP) opens the real landing page.
  const entryCandidates: URL[] = [validatedUrl];
  if (!validatedUrl.hostname.startsWith('www.')) {
    entryCandidates.push(
      new URL(`https://www.${validatedUrl.hostname}${validatedUrl.pathname}${validatedUrl.search}`),
    );
  }
  if (validatedUrl.protocol === 'https:') {
    entryCandidates.push(
      new URL(`http://${validatedUrl.hostname}${validatedUrl.pathname}${validatedUrl.search}`),
    );
  }

  let mainResponse: { url: URL; html: string } | null = null;
  let degradedResponse: { url: URL; html: string } | null = null;
  for (const candidate of entryCandidates) {
    options?.signal?.throwIfAborted();
    try {
      const fetched = await fetchHtmlWithSafeRedirects(candidate, options?.fetchImpl, signal);
      if (!fetched) continue;
      if (extractCrawlPreview(fetched.html, fetched.url).page.status === 'ok') {
        mainResponse = fetched;
        break;
      }
      degradedResponse ??= fetched;
    } catch (error) {
      options?.signal?.throwIfAborted();
      if (error instanceof AppError) throw error;
      notes.push(`Сайт ${candidate.hostname} не ответил, использованы остальные источники`);
    }
  }
  mainResponse ??= degradedResponse;

  if (!mainResponse) {
    return {
      pages: [],
      notes: notes.length
        ? notes
        : [`Сайт ${validatedUrl.hostname} вернул пустой или недоступный ответ`],
    };
  }

  // Downloads of the discovered subpages start right away (in parallel for speed),
  // but parsing/SSE emission happens strictly in discover order afterwards so the
  // stream stays deterministic: page(1) -> evidence -> page(2) -> evidence ...
  const subFetches =
    maxInternalLinks > 0 && !deadline.aborted
      ? parseHtmlPage(mainResponse.html, mainResponse.url)
          .internalLinks.slice(0, maxInternalLinks)
          .map(async (link) => {
            try {
              const subUrl = await validateSafePublicUrl(link, { skipDnsLookup: true });
              return await fetchHtmlWithSafeRedirects(subUrl, options?.fetchImpl, signal);
            } catch {
              return null;
            }
          })
      : [];
  const mainPage = await parsePage(mainResponse);
  const subResults = await Promise.allSettled(subFetches);
  options?.signal?.throwIfAborted();

  const pages = [mainPage];
  for (const outcome of subResults) {
    if (outcome.status !== 'fulfilled' || !outcome.value) continue;
    const fetched = outcome.value;
    options?.signal?.throwIfAborted();
    try {
      pages.push(await parsePage(fetched));
    } catch (error) {
      if (options?.signal?.aborted) throw error;
      pages.push(parseHtmlPage(fetched.html, fetched.url));
    }
  }
  notes.push(`Изучено страниц сайта: ${pages.length} (${mainResponse.url.hostname})`);
  return { pages, notes };
}

export interface OpenWebSearchHit {
  title: string;
  url: string;
  snippet: string;
  source: 'bing' | 'duckduckgo' | 'wikimedia';
}

export interface OpenWebSearchOutcome {
  status: 'ok' | 'empty' | 'blocked' | 'error';
  provider: 'bing' | 'duckduckgo' | 'wikimedia' | null;
  results: OpenWebSearchHit[];
}

const BING_EXCLUDED_HOST = /(?:^|\.)(?:bing|microsoft|msn|live)\.com$/i;
const DDG_EXCLUDED_HOST = /(?:^|\.)duckduckgo\.com$/i;
const DDG_ANTIBOT_PATTERN = /anomaly|Unfortunately, bots use DuckDuckGo/i;
const BING_ANTIBOT_PATTERN = /unusual traffic|verify you are human|challenge-form/i;
const DEFAULT_COMPANY_PLACEHOLDERS = new Set([
  'компания заказчика',
  'новая компания',
  'моя компания',
  'компания',
]);
const QUERY_STOPWORDS = new Set([
  'нам',
  'нужно',
  'нужен',
  'нужна',
  'хотим',
  'для',
  'как',
  'что',
  'это',
  'при',
  'или',
  'под',
  'без',
  'над',
  'про',
  'все',
  'всех',
  'наш',
  'наша',
  'наши',
  'наших',
  'компании',
  'компания',
  'бизнеса',
  'бизнес',
  'сайт',
  'задача',
  'проблема',
  'помогите',
  'сделать',
  'внедрить',
  'нужно',
  'очень',
  'сейчас',
  'через',
  'более',
  'the',
  'and',
  'for',
  'with',
]);
const AGGREGATOR_HOST_PATTERN =
  /(?:^|\.)(?:vk\.com|t\.me|telegram\.me|youtube\.com|youtu\.be|wikipedia\.org|dzen\.ru|zen\.yandex\.ru|rusprofile\.ru|list-org\.com|checko\.ru|spark-interfax\.ru|zachestnyibiznes\.ru|sbis\.ru|rbc\.ru|2gis\.ru|yandex\.ru)$/i;

function normalizePublicSearchUrl(rawHref: string, excludedHost: RegExp): string | null {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded) return null;
  let candidate = decoded;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (
      parsed.hostname.endsWith('duckduckgo.com') &&
      parsed.pathname.startsWith('/l/') &&
      parsed.searchParams.get('uddg')
    ) {
      const target = parsed.searchParams.get('uddg');
      if (!target) return null;
      return normalizePublicSearchUrl(target, excludedHost);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (!host?.includes('.') || excludedHost.test(host)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function extractBingAlgoBlocks(html: string): string[] {
  const blocks: string[] = [];
  const startRegex = /<li\b[^>]*class\s*=\s*["'][^"']*\bb_algo\b[^"']*["'][^>]*>/gi;
  for (const match of html.matchAll(startRegex)) {
    const startIndex = match.index;
    if (startIndex === undefined) continue;
    const tagTokenRegex = /<\/?li\b[^>]*>/gi;
    tagTokenRegex.lastIndex = startIndex;
    let depth = 0;
    let endIndex = html.length;
    for (let token = tagTokenRegex.exec(html); token; token = tagTokenRegex.exec(html)) {
      if (token[0].startsWith('</')) {
        depth -= 1;
        if (depth <= 0) {
          endIndex = token.index + token[0].length;
          break;
        }
      } else {
        depth += 1;
      }
    }
    blocks.push(html.slice(startIndex, endIndex));
    if (blocks.length >= 12) break;
  }
  return blocks;
}

function parseBingHtmlResults(html: string): OpenWebSearchHit[] {
  const results: OpenWebSearchHit[] = [];
  const seenUrls = new Set<string>();
  for (const card of extractBingAlgoBlocks(html)) {
    const headingMatch =
      /<h2\b[^>]*>[\s\S]*?<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/h2>/i.exec(
        card,
      );
    const rawHref = headingMatch?.[1] ?? headingMatch?.[2] ?? '';
    const url = normalizePublicSearchUrl(rawHref, BING_EXCLUDED_HOST);
    if (!url || seenUrls.has(url)) continue;

    const title = normalizeWhitespace((headingMatch?.[3] ?? '').replace(/<[^>]+>/g, ' '));
    const captionMatch =
      /<div\b[^>]*class\s*=\s*["'][^"']*\bb_caption\b[^"']*["'][^>]*>[\s\S]*?<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(
        card,
      ) ?? /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(card);
    const snippet = normalizeWhitespace((captionMatch?.[1] ?? '').replace(/<[^>]+>/g, ' '));
    if (!title && snippet.length < 15) continue;

    seenUrls.add(url);
    results.push({
      title: title || new URL(url).hostname,
      url,
      snippet,
      source: 'bing',
    });
    if (results.length >= 5) break;
  }
  return results;
}

function parseDuckDuckGoHtmlResults(html: string): OpenWebSearchHit[] {
  const results: OpenWebSearchHit[] = [];
  const seen = new Set<string>();

  const cardRegex =
    /<div\b[^>]*class\s*=\s*["'][^"']*\bresult\b[^"']*["'][^>]*>([\s\S]*?)(?=<div\b[^>]*class\s*=\s*["'][^"']*\bresult\b|$)/gi;
  for (const match of html.matchAll(cardRegex)) {
    const card = match[1] ?? '';
    const linkMatch =
      /<a\b[^>]*class\s*=\s*["'][^"']*\bresult__a\b[^"']*["'][^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/i.exec(
        card,
      ) ??
      /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*class\s*=\s*["'][^"']*\bresult__a\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(
        card,
      );
    const snippetMatch =
      /class\s*=\s*["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|span)>/i.exec(
        card,
      );
    const url = linkMatch
      ? normalizePublicSearchUrl(linkMatch[1] ?? linkMatch[2] ?? '', DDG_EXCLUDED_HOST)
      : null;
    const title = linkMatch
      ? normalizeWhitespace((linkMatch[3] ?? '').replace(/<[^>]+>/g, ' '))
      : '';
    const snippet = snippetMatch
      ? normalizeWhitespace((snippetMatch[1] ?? '').replace(/<[^>]+>/g, ' '))
      : '';
    if (!url && snippet.length < 15) continue;
    const key = url ?? snippet;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      title: title || (url ? new URL(url).hostname : snippet.slice(0, 80)),
      url: url ?? '',
      snippet,
      source: 'duckduckgo',
    });
    if (results.length >= 5) break;
  }

  if (results.length === 0) {
    const snippetRegex =
      /class="result__snippet"[^>]*>([\s\S]*?)<\/a>|class="result__snippet"[^>]*>([\s\S]*?)<\/div>/gi;
    for (const match of html.matchAll(snippetRegex)) {
      const text = normalizeWhitespace((match[1] ?? match[2] ?? '').replace(/<[^>]+>/g, ' '));
      if (text.length >= 15 && !seen.has(text)) {
        seen.add(text);
        results.push({
          title: text.slice(0, 80),
          url: '',
          snippet: text,
          source: 'duckduckgo',
        });
      }
      if (results.length >= 5) break;
    }
  }

  return results;
}

const WIKIMEDIA_EXCLUDED_HOST = /(?:^|\.)(?:wikimedia|wikidata|mediawiki)\.org$/i;
const DOMAIN_OR_PLATFORM_STOPWORDS = new Set([
  'app',
  'com',
  'ru',
  'рф',
  'su',
  'org',
  'net',
  'io',
  'dev',
  'ai',
  'co',
  'biz',
  'info',
  'pro',
  'site',
  'online',
  'store',
  'shop',
  'tech',
  'cloud',
  'web',
  'www',
  'http',
  'https',
  'landing',
  'page',
  'pages',
  'promo',
  'layero',
  'vercel',
  'netlify',
  'tilda',
  'ws',
  'github',
  'wixsite',
  'taplink',
]);

function buildWikidataEntityQueries(query: string): string[] {
  const variants: string[] = [query];
  const domainMatch = /\b(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/i.exec(query);
  if (domainMatch?.[1]) {
    const fullDomain = domainMatch[1].toLowerCase();
    if (!variants.includes(fullDomain)) variants.push(fullDomain);
    const firstLabel = fullDomain.split('.')[0]?.split('-')[0] ?? '';
    if (firstLabel.length >= 3 && !DOMAIN_OR_PLATFORM_STOPWORDS.has(firstLabel)) {
      if (!variants.includes(firstLabel)) variants.push(firstLabel);
    }
  }
  return variants.slice(0, 3);
}

async function searchWikimediaOpenWeb(
  query: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<OpenWebSearchHit[]> {
  const results: OpenWebSearchHit[] = [];
  const seenUrls = new Set<string>();
  const apiHeaders = {
    'user-agent': CRAWL_HEADERS['user-agent'],
    accept: 'application/json',
    'accept-language': CRAWL_HEADERS['accept-language'],
  };

  const domainMatch = /\b(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/i.exec(query);
  const expectedHost = domainMatch?.[1]?.toLowerCase() ?? null;

  // 1. Official Wikidata API: discover official company website (property P856) + entity description.
  try {
    let candidates: Array<{ id?: string; label?: string; description?: string }> = [];
    for (const wdQuery of buildWikidataEntityQueries(query)) {
      const wdSearchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(wdQuery)}&language=ru&uselang=ru&limit=3&format=json`;
      const wdRes = await fetchImpl(wdSearchUrl, { method: 'GET', signal, headers: apiHeaders });
      if (wdRes.status !== 200) {
        await wdRes.body?.cancel();
        continue;
      }
      const wdJson = (await wdRes.json()) as {
        search?: Array<{ id?: string; label?: string; description?: string }>;
      };
      candidates = (wdJson.search ?? []).filter((item) => Boolean(item.id)).slice(0, 2);
      if (candidates.length > 0) break;
    }

    if (candidates.length > 0) {
      const ids = candidates.map((item) => item.id).join('|');
      const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(ids)}&props=claims|descriptions|labels&languages=ru|en&format=json`;
      const entRes = await fetchImpl(entUrl, { method: 'GET', signal, headers: apiHeaders });
      if (entRes.status === 200) {
        const entJson = (await entRes.json()) as {
          entities?: Record<
            string,
            {
              labels?: Record<string, { value?: string }>;
              descriptions?: Record<string, { value?: string }>;
              claims?: {
                P856?: Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>;
              };
            }
          >;
        };
        for (const candidate of candidates) {
          const entity = candidate.id ? entJson.entities?.[candidate.id] : undefined;
          const label =
            entity?.labels?.ru?.value ??
            entity?.labels?.en?.value ??
            candidate.label ??
            'Организация';
          const desc =
            entity?.descriptions?.ru?.value ??
            entity?.descriptions?.en?.value ??
            candidate.description ??
            '';
          const entityUrls: string[] = [];
          for (const claim of (entity?.claims?.P856 ?? []).slice(0, 6)) {
            const rawSite = claim?.mainsnak?.datavalue?.value;
            if (typeof rawSite !== 'string') continue;
            const officialUrl = normalizePublicSearchUrl(rawSite, WIKIMEDIA_EXCLUDED_HOST);
            if (officialUrl && !entityUrls.includes(officialUrl)) entityUrls.push(officialUrl);
          }
          if (expectedHost) {
            const ownsExpectedHost = entityUrls.some((u) => {
              const h = new URL(u).hostname.toLowerCase().replace(/^www\./, '');
              return h === expectedHost || h.endsWith(`.${expectedHost}`);
            });
            if (!ownsExpectedHost) continue;
          }
          entityUrls.sort((left, right) => {
            const leftDepth = new URL(left).hostname.replace(/^www\./i, '').split('.').length;
            const rightDepth = new URL(right).hostname.replace(/^www\./i, '').split('.').length;
            return leftDepth - rightDepth;
          });
          for (const officialUrl of entityUrls) {
            if (seenUrls.has(officialUrl)) continue;
            seenUrls.add(officialUrl);
            results.push({
              title: normalizeWhitespace(label),
              url: officialUrl,
              snippet: normalizeWhitespace(
                desc ? `${label} — ${desc}` : `Официальный сайт организации ${label}`,
              ),
              source: 'wikimedia',
            });
          }
        }
      } else {
        await entRes.body?.cancel();
      }
    }
  } catch {
    // Non-fatal: continue to Wikipedia search API.
  }

  // 2. Official Wikipedia MediaWiki Search API (exact query, then OR-keywords fallback).
  const keywords = extractQueryKeywordsFromHint(query).filter(
    (word) => !DOMAIN_OR_PLATFORM_STOPWORDS.has(word.toLowerCase()),
  );
  const orQuery = keywords.length >= 2 ? keywords.slice(0, 3).join(' OR ') : null;
  const searchVariants = orQuery && orQuery !== query ? [query, orQuery] : [query];

  for (const srQuery of searchVariants) {
    if (results.length >= 4) break;
    try {
      const wpUrl = `https://ru.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(srQuery)}&utf8=1&format=json&srlimit=3`;
      const wpRes = await fetchImpl(wpUrl, { method: 'GET', signal, headers: apiHeaders });
      if (wpRes.status !== 200) {
        await wpRes.body?.cancel();
        continue;
      }
      const wpJson = (await wpRes.json()) as {
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      };
      const items = wpJson.query?.search ?? [];
      for (const item of items) {
        const title = normalizeWhitespace(item.title ?? '');
        if (!title) continue;
        const articleUrl = `https://ru.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
        if (seenUrls.has(articleUrl)) continue;
        const cleanSnippet = normalizeWhitespace(
          decodeHtmlEntities((item.snippet ?? '').replace(/<[^>]+>/g, ' ')),
        );
        if (cleanSnippet.length < 15) continue;
        seenUrls.add(articleUrl);
        results.push({
          title,
          url: articleUrl,
          snippet: cleanSnippet,
          source: 'wikimedia',
        });
        if (results.length >= 5) break;
      }
      if (items.length > 0) break;
    } catch {
      // Ignore individual variant errors.
    }
  }

  return results;
}

export async function searchOpenWeb(
  query: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<OpenWebSearchOutcome> {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return { status: 'empty', provider: null, results: [] };
  }

  const providerSignal = (ms = SEARCH_PROVIDER_TIMEOUT_MS) => {
    const deadline = AbortSignal.timeout(ms);
    return signal ? AbortSignal.any([signal, deadline]) : deadline;
  };

  let bingStatus: OpenWebSearchOutcome['status'] = 'empty';
  try {
    const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(trimmedQuery)}&setlang=ru`;
    const bingRes = await fetchImpl(bingUrl, {
      method: 'GET',
      signal: providerSignal(),
      headers: CRAWL_HEADERS,
    });
    if (bingRes.status === 200) {
      const html = await readResponseTextBounded(bingRes, MAX_HTML_BYTES);
      if (BING_ANTIBOT_PATTERN.test(html)) {
        bingStatus = 'blocked';
      } else {
        const results = parseBingHtmlResults(html);
        if (results.length > 0) {
          return { status: 'ok', provider: 'bing', results };
        }
      }
    } else {
      await bingRes.body?.cancel();
      if (bingRes.status === 202 || bingRes.status === 403 || bingRes.status === 429) {
        bingStatus = 'blocked';
      } else {
        bingStatus = 'error';
      }
    }
  } catch {
    bingStatus = 'error';
  }

  // Layer 2: Fallback to DuckDuckGo HTML (never bypass anti-bot 202/anomaly challenges).
  let ddgStatus: OpenWebSearchOutcome['status'] = 'empty';
  let ddgProvider: OpenWebSearchOutcome['provider'] = null;
  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(trimmedQuery)}`;
    const ddgRes = await fetchImpl(ddgUrl, {
      method: 'GET',
      signal: providerSignal(),
      headers: CRAWL_HEADERS,
    });
    if (ddgRes.status === 202) {
      await ddgRes.body?.cancel();
      ddgStatus = 'blocked';
      ddgProvider = 'duckduckgo';
    } else if (ddgRes.status !== 200) {
      await ddgRes.body?.cancel();
      ddgStatus = ddgRes.status === 403 || ddgRes.status === 429 ? 'blocked' : bingStatus;
    } else {
      const html = await readResponseTextBounded(ddgRes, MAX_HTML_BYTES);
      if (DDG_ANTIBOT_PATTERN.test(html)) {
        ddgStatus = 'blocked';
        ddgProvider = 'duckduckgo';
      } else {
        const results = parseDuckDuckGoHtmlResults(html);
        if (results.length > 0) {
          return { status: 'ok', provider: 'duckduckgo', results };
        }
        ddgStatus = bingStatus === 'blocked' ? 'blocked' : 'empty';
      }
    }
  } catch {
    ddgStatus = bingStatus;
  }

  // Layer 3: Official public Wikidata (P856 official website) + Wikipedia REST API fallback
  // for datacenter IPs where HTML search engines serve empty JS shells or 202 challenges.
  const wikimediaResults = await searchWikimediaOpenWeb(trimmedQuery, fetchImpl, signal);
  if (wikimediaResults.length > 0) {
    return { status: 'ok', provider: 'wikimedia', results: wikimediaResults };
  }

  return { status: ddgStatus, provider: ddgProvider, results: [] };
}

function isConcreteCompanyName(value: string | undefined): value is string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.length < 2) return false;
  return !DEFAULT_COMPANY_PLACEHOLDERS.has(trimmed.toLowerCase());
}

function extractQueryKeywordsFromHint(hint: string | undefined): string[] {
  if (!hint?.trim()) return [];
  const words = hint
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^a-zа-яё0-9-]+/gi, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !QUERY_STOPWORDS.has(word.toLowerCase()));
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const word of words) {
    const key = word.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(word);
    }
    if (unique.length >= 6) break;
  }
  return unique;
}

function buildOpenWebSearchQuery(params: {
  inn: ParsedRussianInn | null;
  companyName?: string;
  websiteHost?: string;
  industry?: string;
  descriptionHint?: string;
}): string {
  const queryParts: string[] = [];
  if (params.inn?.valid) queryParts.push(`ИНН ${params.inn.normalized}`);
  const concreteCompany = isConcreteCompanyName(params.companyName)
    ? params.companyName.trim()
    : null;
  if (concreteCompany) queryParts.push(concreteCompany);
  if (params.websiteHost) queryParts.push(params.websiteHost);
  if (!concreteCompany && params.industry?.trim()) {
    queryParts.push(params.industry.trim());
  }
  if ((!concreteCompany || queryParts.length === 0) && params.descriptionHint?.trim()) {
    const keywords = extractQueryKeywordsFromHint(params.descriptionHint);
    if (keywords.length > 0) {
      queryParts.push(keywords.join(' '));
    }
  }
  return queryParts.join(' ').trim().slice(0, 160);
}

interface WebSearchResult {
  query: string;
  dadataCompanyName: string | null;
  dadataAddress: string | null;
  snippets: string[];
  results: OpenWebSearchHit[];
  status: OpenWebSearchOutcome['status'];
  provider: OpenWebSearchOutcome['provider'];
  notes: string[];
}

async function collectOpenWebEvidence(
  params: {
    inn: ParsedRussianInn | null;
    companyName?: string;
    websiteHost?: string;
    industry?: string;
    descriptionHint?: string;
  },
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

  const query = buildOpenWebSearchQuery(params);
  let outcome: OpenWebSearchOutcome = { status: 'empty', provider: null, results: [] };

  if (query) {
    try {
      outcome = await searchOpenWeb(query, fetchImpl, timeout());
      for (const hit of outcome.results) {
        const text = hit.snippet || hit.title;
        if (text.length >= 15 && !snippets.includes(text)) {
          snippets.push(text);
        }
        if (snippets.length >= 5) break;
      }
      if (outcome.results.length > 0) {
        notes.push(
          `Найдено открытых веб-результатов: ${outcome.results.length}${outcome.provider ? ` (${outcome.provider})` : ''}`,
        );
      } else if (outcome.status === 'blocked') {
        notes.push(
          'Открытый веб-поиск временно ограничил выдачу, использованы остальные источники',
        );
      }
    } catch {
      // Non-fatal: web search failures must never block onboarding
    }
  }

  return {
    query,
    dadataCompanyName,
    dadataAddress,
    snippets,
    results: outcome.results,
    status: outcome.status,
    provider: outcome.provider,
    notes,
  };
}

async function selectDiscoveredCrawlUrls(
  results: readonly OpenWebSearchHit[],
  options?: { excludeAggregators?: boolean; skipHostname?: string },
): Promise<URL[]> {
  const skipHost = options?.skipHostname?.toLowerCase().replace(/^www\./, '');
  const ranked = [...results]
    .filter((hit) => Boolean(hit.url))
    .sort((left, right) => {
      const leftAgg = AGGREGATOR_HOST_PATTERN.test(new URL(left.url).hostname) ? 1 : 0;
      const rightAgg = AGGREGATOR_HOST_PATTERN.test(new URL(right.url).hostname) ? 1 : 0;
      return leftAgg - rightAgg;
    });

  const validUrls: URL[] = [];
  const seenHosts = new Set<string>();
  for (const hit of ranked) {
    try {
      const safe = await validateSafePublicUrl(hit.url, { skipDnsLookup: true });
      const cleanHost = safe.hostname.toLowerCase().replace(/^www\./, '');
      if (skipHost && cleanHost === skipHost) continue;
      if (options?.excludeAggregators && AGGREGATOR_HOST_PATTERN.test(safe.hostname)) continue;
      if (seenHosts.has(safe.hostname)) continue;
      seenHosts.add(safe.hostname);
      validUrls.push(safe);
      if (validUrls.length >= 2) break;
    } catch {
      // Skip unsafe/private/malformed URLs from search results
    }
  }
  return validUrls;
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
  industry?: string;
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

  // Layer 2 & 3: Website crawl + open-web search (with auto-discovery when no website URL was given)
  let previewSent = false;
  const onProgress = options?.onProgress;
  const trackProgress =
    onProgress &&
    ((event: CrawlStreamEvent) => {
      if (event.type === 'page') previewSent = true;
      onProgress(event);
    });
  options?.signal?.throwIfAborted();
  onProgress?.({ type: 'status', phase: 'connecting' });
  let crawledPages: ParsedHtmlPage[] = [];
  let webSearch: WebSearchResult = {
    query: '',
    dadataCompanyName: null,
    dadataAddress: null,
    snippets: [],
    results: [],
    status: 'empty',
    provider: null,
    notes: [],
  };

  const hasSearchQueryInputs = Boolean(
    parsedInn?.valid ||
      isConcreteCompanyName(input.companyName) ||
      validatedUrl ||
      input.industry?.trim() ||
      input.descriptionHint?.trim(),
  );

  if (validatedUrl && networkEnabled) {
    sourcesChecked.push('website_crawl');
    const crawlResult = await crawlWebsite(validatedUrl, {
      ...options,
      onProgress: trackProgress,
    });
    crawledPages = crawlResult.pages;
    notes.push(...crawlResult.notes);

    if (hasSearchQueryInputs) {
      webSearch = await collectOpenWebEvidence(
        {
          inn: parsedInn,
          companyName: input.companyName,
          websiteHost: validatedUrl.hostname,
          industry: input.industry,
          descriptionHint: input.descriptionHint,
        },
        fetchImpl,
        options?.signal,
      );
      if (webSearch.results.length > 0 || webSearch.snippets.length > 0) {
        sourcesChecked.push('web_search');
      }
      notes.push(...webSearch.notes);

      // The entered host may be an SSO entry point: follow the official non-aggregator
      // website discovered in open web results (never replace an entered site with Wikipedia/directories).
      if (!previewSent && webSearch.results.length > 0) {
        const candidateUrls = await selectDiscoveredCrawlUrls(webSearch.results, {
          excludeAggregators: true,
          skipHostname: validatedUrl.hostname,
        });
        for (const candidateUrl of candidateUrls) {
          options?.signal?.throwIfAborted();
          const crawlResult = await crawlWebsite(candidateUrl, {
            ...options,
            maxInternalLinks: 1,
            onProgress: trackProgress,
          });
          if (crawlResult.pages.length > 0) {
            crawledPages.push(...crawlResult.pages);
            notes.push(...crawlResult.notes);
            if (!sourcesChecked.includes('website_crawl')) {
              sourcesChecked.push('website_crawl');
            }
            if (previewSent) break;
          }
        }
      }
    }
  } else if (validatedUrl) {
    notes.push(
      `URL сайта ${validatedUrl.hostname} проверен (сетевой обход отключён в текущем режиме)`,
    );
  } else if (networkEnabled && hasSearchQueryInputs) {
    webSearch = await collectOpenWebEvidence(
      {
        inn: parsedInn,
        companyName: input.companyName,
        industry: input.industry,
        descriptionHint: input.descriptionHint,
      },
      fetchImpl,
      options?.signal,
    );
    if (webSearch.results.length > 0 || webSearch.snippets.length > 0) {
      sourcesChecked.push('web_search');
    }
    notes.push(...webSearch.notes);

    if (webSearch.results.length > 0) {
      const candidateUrls = await selectDiscoveredCrawlUrls(webSearch.results);
      for (const candidateUrl of candidateUrls) {
        options?.signal?.throwIfAborted();
        const crawlResult = await crawlWebsite(candidateUrl, {
          ...options,
          maxInternalLinks: 1,
          onProgress: trackProgress,
        });
        if (crawlResult.pages.length > 0) {
          crawledPages.push(...crawlResult.pages);
          notes.push(...crawlResult.notes);
          if (!sourcesChecked.includes('website_crawl')) {
            sourcesChecked.push('website_crawl');
          }
          if (previewSent) break;
        }
      }

      if (onProgress && !previewSent && !options?.signal?.aborted) {
        const searchPage = buildSearchResultsPreviewPage(webSearch.query, webSearch.results);
        onProgress({ type: 'status', phase: 'scanning' });
        previewSent = true;
        onProgress({ type: 'page', page: searchPage });
      }
    }
  }

  if (onProgress && !previewSent) {
    if (validatedUrl) {
      // A customer-entered website is always shown as that website, never as the
      // `"Ваш запрос"` brief card, even when the host blocks automated crawling.
      onProgress({
        type: 'fallback',
        reason: networkEnabled ? 'blocked' : 'network_disabled',
        page: buildWebsiteFallbackPreview(validatedUrl, {
          companyName: input.companyName ?? webSearch.dadataCompanyName ?? undefined,
          descriptionHint: input.descriptionHint,
          snippets: webSearch.snippets,
          searchResults: webSearch.results,
          brief: options?.brief,
        }),
      });
    } else {
      onProgress({
        type: 'fallback',
        reason: 'no_website',
        page: buildBriefFallbackPreview(options?.brief ?? { problem: input.descriptionHint }),
      });
    }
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

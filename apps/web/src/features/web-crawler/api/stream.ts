import {
  ApiErrorSchema,
  type BusinessWorkspaceResponse,
  type CrawlEnrichRequest,
  type CrawlMirrorResponse,
  CrawlMirrorResponseSchema,
  type CrawlStreamEvent,
  CrawlStreamEventSchema,
  MAX_CRAWL_SANITIZED_HTML_CHARS,
} from '@app/shared';
import { apiClient } from '@/core/api-client';
import {
  getCustomerRefreshToken,
  getCustomerToken,
  refreshCustomerAccessToken,
} from '@/shared/auth/session-tokens';

export interface StreamBusinessEnrichOptions {
  token?: string;
  input: CrawlEnrichRequest;
  onEvent: (event: CrawlStreamEvent) => void;
  signal?: AbortSignal;
}

export interface FetchCrawlMirrorOptions {
  token?: string;
  url: string;
  signal?: AbortSignal;
}

async function resolveCustomerToken(explicitToken?: string): Promise<string> {
  let token = explicitToken || getCustomerToken();
  if (!token && getCustomerRefreshToken()) {
    token = await refreshCustomerAccessToken(null);
  }
  if (!token) {
    throw new CrawlStreamError('UNAUTHENTICATED', 'Войдите в аккаунт заказчика');
  }
  return token;
}

export class CrawlStreamError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CrawlStreamError';
  }
}

export async function fetchCrawlMirror({
  token,
  url,
  signal,
}: FetchCrawlMirrorOptions): Promise<CrawlMirrorResponse> {
  const activeToken = await resolveCustomerToken(token);
  const send = (bearer: string) =>
    apiClient.api.v1['business-profile'].me['crawl-mirror'].$post(
      { json: { url } },
      { headers: { authorization: `Bearer ${bearer}` }, init: { signal } },
    );
  let response = await send(activeToken);
  if (response.status === 401 && getCustomerRefreshToken()) {
    const refreshed = await refreshCustomerAccessToken(activeToken);
    if (refreshed) {
      response = await send(refreshed);
    }
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(payload);
    throw new CrawlStreamError(
      parsed.success ? parsed.data.error.code : 'CRAWL_MIRROR_ERROR',
      parsed.success ? parsed.data.error.message : 'Не удалось загрузить страницу сайта',
    );
  }
  const parsed = CrawlMirrorResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new CrawlStreamError(
      'INVALID_CRAWL_MIRROR',
      'Сервер вернул некорректный снимок страницы',
    );
  }
  return parsed.data;
}

function parseEvent(frame: string): CrawlStreamEvent | undefined {
  const lines = frame.split(/\r\n|\r|\n/);
  const data = lines
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /, ''))
    .join('\n');
  if (!data) return;
  try {
    const parsed = CrawlStreamEventSchema.safeParse(JSON.parse(data));
    const name = lines
      .find((line) => line.startsWith('event:'))
      ?.slice(6)
      .trim();
    if (parsed.success && (!name || name === 'message' || name === parsed.data.type)) {
      return parsed.data;
    }
  } catch {
    // An invalid frame does not prevent later progress from being processed.
  }
}

const FRAME_BOUNDARY = /(?:\r\n|\n|\r(?!\n))(?:\r\n|\n|\r(?!\n))/g;
const LINE_ENDING_SUFFIX = /(?:\r\n|[\r\n])$/;
// A JSON escape can take six characters per UTF-16 code unit. Reserve another
// 512 Ki characters for SSE fields and the page metadata, including its 24 blocks.
const MAX_FRAME_LENGTH = 6 * MAX_CRAWL_SANITIZED_HTML_CHARS + 512 * 1024;

export async function streamBusinessEnrich({
  token,
  input,
  onEvent,
  signal,
}: StreamBusinessEnrichOptions): Promise<BusinessWorkspaceResponse> {
  const activeToken = await resolveCustomerToken(token);
  const send = (bearer: string) =>
    apiClient.api.v1['business-profile'].me.enrich.stream.$post(
      { json: input },
      { headers: { authorization: `Bearer ${bearer}` }, init: { signal } },
    );
  let response = await send(activeToken);
  if (response.status === 401 && getCustomerRefreshToken()) {
    const refreshed = await refreshCustomerAccessToken(activeToken);
    if (refreshed) {
      response = await send(refreshed);
    }
  }
  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => null));
    throw new CrawlStreamError(
      parsed.success ? parsed.data.error.code : 'CRAWL_HTTP_ERROR',
      parsed.success ? parsed.data.error.message : 'Не удалось начать автосбор данных о компании',
    );
  }
  if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) {
    throw new CrawlStreamError('INVALID_CRAWL_STREAM', 'Сервер не вернул поток анализа');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const frameParts: string[] = [];
  let frameLength = 0;
  let boundaryTail = '';
  let workspace: BusinessWorkspaceResponse | undefined;
  const appendFramePart = (part: string) => {
    frameLength += part.length;
    if (frameLength > MAX_FRAME_LENGTH) {
      throw new CrawlStreamError('CRAWL_FRAME_TOO_LARGE', 'Слишком большое сообщение анализа');
    }
    if (part) frameParts.push(part);
  };
  const cancel = () => {
    void reader.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener('abort', cancel, { once: true });

  try {
    while (true) {
      signal?.throwIfAborted();
      const chunk = await reader.read();
      signal?.throwIfAborted();
      const text =
        boundaryTail +
        (chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true }));
      // A CR at the end of a chunk may belong to a CRLF in the next one.
      const pendingCr = !chunk.done && text.endsWith('\r') ? '\r' : '';
      const searchable = pendingCr ? text.slice(0, -1) : text;
      let offset = 0;
      for (const delimiter of searchable.matchAll(FRAME_BOUNDARY)) {
        appendFramePart(searchable.slice(offset, delimiter.index));
        const event = parseEvent(frameParts.join(''));
        frameParts.length = 0;
        frameLength = 0;
        offset = delimiter.index + delimiter[0].length;
        if (event) {
          if (event.type === 'done' && !workspace) {
            throw new CrawlStreamError(
              'INVALID_CRAWL_STREAM',
              'Поток завершился без итогового профиля',
            );
          }
          onEvent(event);
          if (event.type === 'error')
            throw new CrawlStreamError(event.error.code, event.error.message);
          if (event.type === 'profile_ready') workspace = event.workspace;
          if (event.type === 'done' && workspace) return workspace;
        }
      }
      const remainder = searchable.slice(offset);
      // Carry only a possible delimiter prefix into the next chunk's scan.
      const lineEnding = chunk.done
        ? ''
        : (LINE_ENDING_SUFFIX.exec(remainder.slice(-2))?.[0] ?? '');
      appendFramePart(remainder.slice(0, remainder.length - lineEnding.length));
      boundaryTail = lineEnding + pendingCr;
      if (chunk.done) break;
    }
    throw new CrawlStreamError(
      'CRAWL_STREAM_INTERRUPTED',
      'Поток анализа завершился до готовности профиля',
    );
  } finally {
    signal?.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

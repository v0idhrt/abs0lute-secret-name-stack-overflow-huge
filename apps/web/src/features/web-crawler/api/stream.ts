import {
  ApiErrorSchema,
  type BusinessWorkspaceResponse,
  type CrawlEnrichRequest,
  type CrawlMirrorResponse,
  CrawlMirrorResponseSchema,
  type CrawlStreamEvent,
  CrawlStreamEventSchema,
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

const FRAME_BOUNDARY = /(?:\r\n|\n|\r(?!\n))(?:\r\n|\n|\r(?!\n))/;
const MAX_FRAME_LENGTH = 1024 * 1024;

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
  let buffer = '';
  let workspace: BusinessWorkspaceResponse | undefined;
  const cancel = () => {
    void reader.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener('abort', cancel, { once: true });

  try {
    while (true) {
      signal?.throwIfAborted();
      const chunk = await reader.read();
      signal?.throwIfAborted();
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      // A CR at the end of a chunk may belong to a CRLF in the next one.
      let delimiter = FRAME_BOUNDARY.exec(
        !chunk.done && buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer,
      );
      while (delimiter) {
        if (delimiter.index > MAX_FRAME_LENGTH) {
          throw new CrawlStreamError('CRAWL_FRAME_TOO_LARGE', 'Слишком большое сообщение анализа');
        }
        const event = parseEvent(buffer.slice(0, delimiter.index));
        buffer = buffer.slice(delimiter.index + delimiter[0].length);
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
        delimiter = FRAME_BOUNDARY.exec(
          !chunk.done && buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer,
        );
      }
      if (buffer.length > MAX_FRAME_LENGTH) {
        throw new CrawlStreamError('CRAWL_FRAME_TOO_LARGE', 'Слишком большое сообщение анализа');
      }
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

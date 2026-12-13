import {
  type BusinessWorkspaceResponse,
  type CrawlMirrorResponse,
  type CrawlStreamEvent,
  MAX_CRAWL_SANITIZED_HTML_CHARS,
} from '@app/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CUSTOMER_REFRESH_TOKEN_KEY, CUSTOMER_TOKEN_KEY } from '@/shared/auth/session-tokens';
import { fetchCrawlMirror, streamBusinessEnrich } from './stream';

const workspace: BusinessWorkspaceResponse = {
  profile: null,
  member: null,
  systems: [],
  documents: [],
  requests: [],
  recentInteractions: [],
};
const frame = (event: CrawlStreamEvent) =>
  `event: ${event.type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`;

function responseFromChunks(chunks: Uint8Array[]) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('streamBusinessEnrich', () => {
  it('reads framed events across UTF-8, line, and event splits and ignores malformed data', async () => {
    const fallback: CrawlStreamEvent = {
      type: 'fallback',
      reason: 'no_website',
      page: {
        url: '',
        path: '/brief',
        title: 'Ваш запрос',
        host: '',
        protocol: 'brief',
        status: 'fallback',
        blocks: [],
      },
    };
    const source =
      ': ping\r\n\r\n' +
      frame(fallback) +
      'event: unknown\r\ndata: {"type":"done"}\r\n\r\ndata: !\r\n\r\n' +
      frame({ type: 'profile_ready', workspace }) +
      frame({ type: 'done' });
    const bytes = new TextEncoder().encode(source);
    const chunks = Array.from(bytes, (byte) => Uint8Array.of(byte));
    const fetchMock = vi.fn(async () => responseFromChunks(chunks));
    vi.stubGlobal('fetch', fetchMock);

    const onEvent = vi.fn();
    await expect(
      streamBusinessEnrich({
        token: 'sample-token',
        input: { website: '' },
        onEvent,
      }),
    ).resolves.toEqual(workspace);
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      'fallback',
      'profile_ready',
      'done',
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/me/enrich/stream'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.any(Headers),
        body: '{"website":""}',
      }),
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer sample-token');
  });

  it('reads a chunked page with maximum-length JSON-escaped HTML through done', async () => {
    const htmlStart = '<!doctype html><html><body>';
    const htmlEnd = '</body></html>';
    // JSON serializes each control character as a six-character escape.
    const escapedContent = '\u0001'.repeat(
      MAX_CRAWL_SANITIZED_HTML_CHARS - htmlStart.length - htmlEnd.length,
    );
    const page: CrawlStreamEvent = {
      type: 'page',
      page: {
        url: 'https://example.org/page',
        path: '/page',
        title: 'Большая страница',
        host: 'example.org',
        protocol: 'https',
        status: 'ok',
        blocks: [{ id: 'h1', kind: 'hero', text: 'Большая страница' }],
        sanitizedHtml: htmlStart + escapedContent + htmlEnd,
        renderMode: 'live_dom',
      },
    };
    const profile: CrawlStreamEvent = { type: 'profile_ready', workspace };
    const done: CrawlStreamEvent = { type: 'done' };
    const encoder = new TextEncoder();
    const bytes = encoder.encode(frame(page));
    const boundaryStart = bytes.length - 4;
    const chunks: Uint8Array[] = [];
    for (let offset = 0; offset < boundaryStart; offset += 8192) {
      chunks.push(bytes.subarray(offset, Math.min(offset + 8192, boundaryStart)));
    }
    for (const byte of bytes.subarray(boundaryStart)) chunks.push(Uint8Array.of(byte));
    chunks.push(encoder.encode(frame(profile) + frame(done)));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => responseFromChunks(chunks)),
    );

    const onEvent = vi.fn();
    await expect(
      streamBusinessEnrich({ token: 'sample-token', input: {}, onEvent }),
    ).resolves.toEqual(workspace);
    expect(onEvent.mock.calls).toEqual([[page], [profile], [done]]);
  });

  it.each(['', '\r\n\r\n'])('rejects an oversized event with delimiter %j', async (delimiter) => {
    const encoder = new TextEncoder();
    const part = 'x'.repeat(4 * MAX_CRAWL_SANITIZED_HTML_CHARS);
    const chunks = [encoder.encode(`data: ${part}`), encoder.encode(part + delimiter)];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => responseFromChunks(chunks)),
    );

    const onEvent = vi.fn();
    await expect(
      streamBusinessEnrich({ token: 'sample-token', input: {}, onEvent }),
    ).rejects.toMatchObject({ code: 'CRAWL_FRAME_TOO_LARGE' });
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('cancels a blocked read when the caller aborts', async () => {
    const abort = new AbortController();
    const pending = Promise.withResolvers<void>();
    const cancel = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new ReadableStream({ cancel }), {
            headers: { 'content-type': 'text/event-stream' },
          }),
      ),
    );
    const operation = streamBusinessEnrich({
      token: 'sample-token',
      input: {},
      signal: abort.signal,
      onEvent: vi.fn(),
    });
    const rejected = expect(operation).rejects.toMatchObject({ name: 'AbortError' });
    queueMicrotask(() => pending.resolve());
    await pending.promise;
    abort.abort();
    await rejected;
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('rejects interrupted streams after a workspace arrives without a terminal event', async () => {
    const bytes = new TextEncoder().encode(frame({ type: 'profile_ready', workspace }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => responseFromChunks([bytes])),
    );
    await expect(
      streamBusinessEnrich({ token: 'sample-token', input: {}, onEvent: vi.fn() }),
    ).rejects.toMatchObject({ code: 'CRAWL_STREAM_INTERRUPTED' });
  });
});

describe('fetchCrawlMirror', () => {
  it('posts to /me/crawl-mirror with Bearer token and validates the mirrored DOM response', async () => {
    const mirrorResponse: CrawlMirrorResponse = {
      page: {
        url: 'https://example.org/wiki/Spider',
        path: '/wiki/Spider',
        title: 'Spider — Example',
        host: 'example.org',
        protocol: 'https',
        status: 'ok',
        blocks: [{ id: 'h1', kind: 'hero', text: 'Spider' }],
        sanitizedHtml: '<!doctype html><html><body><h1>Spider</h1><p>Arachnids</p></body></html>',
        renderMode: 'live_dom',
      },
      evidence: [],
    };
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(mirrorResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      fetchCrawlMirror({ token: 'jwt-token', url: 'https://example.org/wiki/Spider' }),
    ).resolves.toEqual(mirrorResponse);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/me/crawl-mirror'),
      expect.objectContaining({
        method: 'POST',
        body: '{"url":"https://example.org/wiki/Spider"}',
      }),
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer jwt-token');
  });

  it('surfaces structured API errors from /me/crawl-mirror', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { code: 'UNSAFE_URL', message: 'Недопустимый адрес сайта' },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );

    await expect(
      fetchCrawlMirror({ token: 'jwt-token', url: 'http://127.0.0.1' }),
    ).rejects.toMatchObject({
      code: 'UNSAFE_URL',
      message: 'Недопустимый адрес сайта',
    });
  });

  it('refreshes customer JWT silently on 401 and retries crawl mirror', async () => {
    window.localStorage.setItem(CUSTOMER_TOKEN_KEY, 'expired-jwt');
    window.localStorage.setItem(CUSTOMER_REFRESH_TOKEN_KEY, 'rt_valid_refresh_token_0000001');

    const mirrorResponse: CrawlMirrorResponse = {
      page: {
        url: 'https://example.org',
        path: '/',
        title: 'Example',
        host: 'example.org',
        protocol: 'https',
        status: 'ok',
        blocks: [],
        renderMode: 'live_dom',
      },
      evidence: [],
    };

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/auth/refresh')) {
        return new Response(
          JSON.stringify({
            token: 'refreshed-jwt',
            expiresAt: '2026-12-14T00:00:00.000Z',
            refreshToken: 'rt_rotated_refresh_token_0000002',
            refreshExpiresAt: '2027-01-13T00:00:00.000Z',
            user: {},
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      const auth = new Headers(init?.headers).get('authorization');
      if (auth !== 'Bearer refreshed-jwt') {
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(mirrorResponse), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      fetchCrawlMirror({ token: 'expired-jwt', url: 'https://example.org' }),
    ).resolves.toEqual(mirrorResponse);

    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBe('refreshed-jwt');
    expect(window.localStorage.getItem(CUSTOMER_REFRESH_TOKEN_KEY)).toBe(
      'rt_rotated_refresh_token_0000002',
    );
  });
});

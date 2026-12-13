import type { BusinessWorkspaceResponse, CrawlStreamEvent } from '@app/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamBusinessEnrich } from './stream';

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

afterEach(() => vi.unstubAllGlobals());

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

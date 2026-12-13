import type { CrawlMirrorResponse, CrawlPreviewPage, CrawlStreamEvent } from '@app/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scanIframeDocument } from '../model/dom-scanner';
import { WebCrawlerStage } from './WebCrawlerStage';

const page: CrawlPreviewPage = {
  url: 'https://sever.example/services',
  path: '/services',
  title: 'Север',
  protocol: 'https',
  host: 'sever.example',
  status: 'ok',
  blocks: [
    { id: 'nav', kind: 'nav', text: 'О компании', href: 'https://sever.example/about' },
    { id: 'hero', kind: 'hero', text: 'Логистический центр', label: 'H1' },
    { id: 'service', kind: 'service', text: 'Ответственное хранение', fieldKey: 'services' },
    {
      id: 'meta',
      kind: 'paragraph',
      text: 'ИНН 7810449201 · 1С:ERP · 1200 заявок',
    },
    { id: 'plain', kind: 'paragraph', text: '<img src=x onerror=alert(1)>' },
  ],
};

const liveMirrorPage: CrawlPreviewPage = {
  url: 'https://habr.example/ru/articles/42',
  path: '/ru/articles/42',
  title: 'Архитектура краулера',
  protocol: 'https',
  host: 'habr.example',
  status: 'ok',
  renderMode: 'live_dom',
  blocks: [{ id: 'h1', kind: 'hero', text: 'Архитектура краулера' }],
  sanitizedHtml:
    '<!doctype html><html><head><title>Архитектура краулера</title></head><body><h1>Архитектура краулера</h1><p>Компания ИНН 7707083893 использует 1С:ERP и <a href="https://habr.example/ru/hubs/ts">TypeScript</a>.</p></body></html>',
};

const pageEvent: CrawlStreamEvent = { type: 'page', page };
const factEvent: CrawlStreamEvent = {
  type: 'evidence',
  evidence: {
    id: 'fact1',
    value: 'Ответственное хранение',
    blockId: 'service',
    label: 'Услуги',
    pagePath: '/services',
    fieldKey: 'services',
    confidence: 0.95,
  },
};

function motion(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('WebCrawlerStage v2', () => {
  it('renders dark encyclopedic fallback blocks safely with inline tokens when sanitizedHtml is absent', () => {
    motion(true);
    const { container } = render(<WebCrawlerStage events={[pageEvent]} />);
    expect(screen.getByRole('heading', { name: 'Логистический центр' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Адрес сайта' })).toHaveValue(
      'sever.example/services',
    );
    expect(screen.getByText('О компании').closest('[title]')).toHaveAttribute(
      'title',
      'https://sever.example/about',
    );
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('[data-token-kind="inn"]')).toHaveTextContent('7810449201');
    expect(container.querySelector('[data-token-kind="tech"]')).toHaveTextContent('1С:ERP');
    expect(container.querySelector('img, iframe, a, script')).toBeNull();
  });

  it('renders real website sanitizedHtml in a sandboxed srcdoc iframe and supports dark-habitat toggle', () => {
    motion(true);
    const { container } = render(
      <WebCrawlerStage events={[{ type: 'page', page: liveMirrorPage }]} />,
    );
    const iframe = screen.getByTitle('Снимок сайта') as HTMLIFrameElement;
    expect(iframe).toBeInTheDocument();
    expect(iframe.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(iframe.getAttribute('srcdoc')).toContain('Архитектура краулера');
    expect(iframe.getAttribute('srcdoc')).toContain('data-crawler-host');

    const toggle = screen.getByRole('button', { name: 'Тёмный' });
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Оригинал' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toContain('invert(0.92)');
  });

  it('measures real word-level and link-level rects inside an iframe document via Range.getClientRects', () => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(liveMirrorPage.sanitizedHtml ?? '', 'text/html');

    const origCreateRange = doc.createRange.bind(doc);
    vi.spyOn(doc, 'createRange').mockImplementation(() => {
      const range = origCreateRange();
      range.getClientRects = () => [new DOMRect(42, 96, 88, 16)] as unknown as DOMRectList;
      return range;
    });
    for (const el of Array.from(doc.body.querySelectorAll('h1, p, a'))) {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 90, 320, 24));
    }

    const scanned = scanIframeDocument(
      doc,
      liveMirrorPage,
      [
        {
          id: 'ev-1',
          fieldKey: 'software',
          label: 'Стек',
          value: '1С:ERP',
          blockId: 'h1',
          pagePath: liveMirrorPage.path,
          confidence: 0.9,
        },
      ],
      false,
    );

    expect(scanned.byEvidenceId.get('ev-1')?.text).toBe('1С:ERP');
    expect(scanned.byEvidenceId.get('ev-1')?.box).toEqual({ x: 42, y: 96, width: 88, height: 16 });
    expect(
      scanned.tokens.some((t) => t.kind === 'link' && t.href === 'https://habr.example/ru/hubs/ts'),
    ).toBe(true);
    expect(scanned.tokens.some((t) => t.kind === 'inn' && t.text === '7707083893')).toBe(true);
    expect(scanned.baselines.length).toBeGreaterThan(0);
  });

  it('submits any user-entered real URL from the address bar and switches to the mirrored website', async () => {
    motion(true);
    const mirrorResult: CrawlMirrorResponse = {
      page: liveMirrorPage,
      evidence: [
        {
          id: 'ev-mirror-1',
          fieldKey: 'software',
          label: 'Стек',
          value: '1С:ERP',
          blockId: 'h1',
          pagePath: liveMirrorPage.path,
          confidence: 0.92,
        },
      ],
    };
    const onRequestUrl = vi.fn(async () => mirrorResult);

    render(<WebCrawlerStage events={[pageEvent]} onRequestUrl={onRequestUrl} />);
    const input = screen.getByRole('textbox', { name: 'Адрес сайта' });
    fireEvent.change(input, { target: { value: 'habr.example/ru/articles/42' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    await waitFor(() => {
      expect(onRequestUrl).toHaveBeenCalledWith('https://habr.example/ru/articles/42');
    });
    await waitFor(() => {
      expect(screen.getByTitle('Снимок сайта')).toBeInTheDocument();
    });
    expect(screen.getByRole('textbox', { name: 'Адрес сайта' })).toHaveValue(
      'habr.example/ru/articles/42',
    );
  });

  it('renders the customer’s description, business context, and attachment without a site', () => {
    render(
      <WebCrawlerStage
        events={[]}
        brief={{
          problem: 'Сократить время обработки заявок',
          businessHint: 'Склад',
          document: { filename: 'Процессы.pdf', excerpt: 'Семь операторов' },
        }}
      />,
    );
    expect(screen.getByText('Сократить время обработки заявок')).toBeInTheDocument();
    expect(screen.getByText('Склад')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Процессы.pdf' })).toBeInTheDocument();
    expect(screen.getByText('Семь операторов')).toBeInTheDocument();
  });

  it('in reduced motion shows only arrived evidence with a matching page and block', () => {
    motion(true);
    const unrelated: CrawlStreamEvent = {
      ...factEvent,
      evidence: { ...factEvent.evidence, blockId: 'unknown', label: 'Масштаб' },
    };
    const { rerender, container } = render(<WebCrawlerStage events={[pageEvent, unrelated]} />);
    expect(screen.getByRole('region', { name: 'Веб-краулер' })).toHaveAttribute(
      'data-reduced-motion',
      'true',
    );
    expect(container.querySelector('canvas')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByText('✓')).toBeNull();
    rerender(<WebCrawlerStage events={[pageEvent, unrelated, factEvent]} />);
    expect(screen.getByText('✓')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Ответственное хранение' }).closest('[data-crawl-id]'),
    ).toHaveAttribute('data-verified', 'true');
    expect(screen.queryByText('Масштаб')).toBeNull();
  });

  it('plays arrived evidence in normal motion with 2.3x loupe and stops cleanly after done', () => {
    motion(false);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(260);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(430);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.dataset.crawlId) {
        const y = this.dataset.crawlId === 'service' ? 102 : 48;
        return new DOMRect(28, y, 420, 38);
      }
      return new DOMRect(0, 0, 520, 260);
    });
    const frames = new Map<number, FrameRequestCallback>();
    let serial = 0;
    let now = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++serial, callback);
      return serial;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const advance = (count: number) => {
      for (let i = 0; i < count; i++) {
        act(() => {
          const waiting = [...frames.values()];
          frames.clear();
          now += 16;
          for (const frame of waiting) frame(now);
        });
      }
    };

    const { rerender, container } = render(<WebCrawlerStage events={[pageEvent]} />);
    advance(3);
    expect(screen.getByRole('heading', { name: 'Ответственное хранение' })).toBeInTheDocument();
    expect(screen.queryByText('✓')).toBeNull();

    rerender(<WebCrawlerStage events={[pageEvent, factEvent, { type: 'done' }]} />);
    expect(screen.getByText('Извлекаю')).toBeInTheDocument();

    let sawLoupe = false;
    for (let step = 0; step < 210; step++) {
      advance(1);
      if (container.querySelector('[data-visible="true"]')) {
        sawLoupe = true;
      }
    }

    expect(sawLoupe).toBe(true);
    expect(screen.getByText('✓')).toBeInTheDocument();
    expect(screen.getByText('Готово')).toBeInTheDocument();
    expect(frames.size).toBe(0);
  });

  it('skips the visual tour once and continues to render streamed updates', () => {
    motion(false);
    const onSkip = vi.fn();
    const { rerender } = render(<WebCrawlerStage events={[pageEvent]} onSkip={onSkip} />);
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }));
    expect(onSkip).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Пропустить' })).toBeNull();
    rerender(<WebCrawlerStage events={[pageEvent, factEvent, { type: 'done' }]} onSkip={onSkip} />);
    expect(screen.getByText('Готово')).toBeInTheDocument();
    expect(screen.getByText('✓')).toBeInTheDocument();
  });

  it('continues patrolling live DOM blocks when keepPatrolling is enabled and notifies onInteract', () => {
    motion(false);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(260);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(430);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(28, 84, 420, 38),
    );
    const frames = new Map<number, FrameRequestCallback>();
    let serial = 0;
    let now = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++serial, callback);
      return serial;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));

    const onInteract = vi.fn();
    render(
      <WebCrawlerStage
        events={[pageEvent, factEvent, { type: 'done' }]}
        keepPatrolling
        onInteract={onInteract}
      />,
    );

    for (let i = 0; i < 220; i++) {
      act(() => {
        const waiting = [...frames.values()];
        frames.clear();
        now += 16;
        for (const frame of waiting) frame(now);
      });
    }

    expect(screen.getByText('✓')).toBeInTheDocument();
    expect(screen.getByText('Готово')).toBeInTheDocument();
    expect(frames.size).toBeGreaterThan(0);

    fireEvent.focus(screen.getByRole('textbox', { name: 'Адрес сайта' }));
    expect(onInteract).toHaveBeenCalled();
  });
});

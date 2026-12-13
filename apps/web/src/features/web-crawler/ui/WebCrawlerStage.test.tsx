import type { CrawlPreviewPage, CrawlStreamEvent } from '@app/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    { id: 'plain', kind: 'paragraph', text: '<img src=x onerror=alert(1)>' },
  ],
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

describe('WebCrawlerStage', () => {
  it('uses native text blocks for the real site with non-interactive link labels', () => {
    motion(true);
    const { container } = render(<WebCrawlerStage events={[pageEvent]} />);
    expect(screen.getByRole('heading', { name: 'Логистический центр' })).toBeInTheDocument();
    expect(screen.getByText('/services')).toBeInTheDocument();
    expect(screen.getByText('О компании', { exact: false })).toHaveAttribute(
      'title',
      'https://sever.example/about',
    );
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img, iframe, a, script')).toBeNull();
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

  it('plays arrived evidence in normal motion even when the server already finished', () => {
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

    const { rerender } = render(<WebCrawlerStage events={[pageEvent]} />);
    advance(3);
    expect(screen.getByRole('heading', { name: 'Ответственное хранение' })).toBeInTheDocument();
    expect(screen.queryByText('✓')).toBeNull();
    rerender(<WebCrawlerStage events={[pageEvent, factEvent, { type: 'done' }]} />);
    expect(screen.getByText('Извлекаю')).toBeInTheDocument();
    advance(210);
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
});

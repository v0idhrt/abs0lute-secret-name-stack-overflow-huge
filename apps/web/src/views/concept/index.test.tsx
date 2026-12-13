import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';
import { createQueryClient } from '@/core/query-client';

beforeEach(() => window.history.replaceState(null, '', '/concept'));
afterEach(() => window.history.replaceState(null, '', '/'));

describe('concept case covers', () => {
  it('serves the redesigned example covers with the pd3 cache-busting version', () => {
    render(
      <QueryClientProvider client={createQueryClient(false)}>
        <App />
      </QueryClientProvider>,
    );
    const covers = screen
      .getAllByRole('img', { name: /^Интерфейс · / })
      .map((img) => img.getAttribute('src'));
    expect(covers.length).toBeGreaterThanOrEqual(3);
    for (const src of covers)
      expect(src).toMatch(/^\/cases\/(contour|metric|studio)\.webp\?v=pd3$/);
    cleanup();
  });
});

import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';
import { createQueryClient } from '@/core/query-client';

const originalMatchMedia = window.matchMedia;

function mockViewport(width: number) {
  window.matchMedia = ((query: string) => {
    const limit = Number(query.match(/max-width:\s*(\d+)px/)?.[1] ?? Number.POSITIVE_INFINITY);
    return {
      matches: width <= limit,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  return render(
    <QueryClientProvider client={createQueryClient(false)}>
      <App />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
});

describe('mobile responsive layout', () => {
  it('renders the phone burger menu with a popover navigation drawer', () => {
    mockViewport(390);
    renderAt('/contractor/market?demo=1');

    expect(screen.getByRole('button', { name: 'Открыть меню' })).toBeInTheDocument();
    const rail = screen.getByRole('navigation', { name: 'Разделы продукта' });
    expect(rail).toHaveAttribute('popover', 'auto');
    expect(screen.getByRole('button', { name: 'Открыть меню' })).toHaveAttribute(
      'popovertarget',
      rail.id,
    );
    expect(within(rail).getByText('Меню')).toBeInTheDocument();

    const close = within(rail).getByRole('button', { name: 'Закрыть меню' });
    expect(close).toHaveAttribute('type', 'button');
    // Closing the drawer must not throw in environments without the Popover API.
    fireEvent.click(close);
    expect(rail).toBeInTheDocument();
  });

  it('collapses the customer catalogue filters behind a Фильтры toggle', () => {
    mockViewport(390);
    renderAt('/customer/exchange?demo=1');

    const toggle = screen.getByRole('button', { name: 'Фильтры' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('collapses the contractor market filters behind a Фильтры toggle', () => {
    mockViewport(390);
    renderAt('/contractor/market?demo=1');

    const toggle = screen.getByRole('button', { name: 'Фильтры' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('switches between the dialogue list and the open conversation on the phone', () => {
    mockViewport(390);
    renderAt('/contractor/chat?demo=1');

    const toggle = screen.getByRole('button', { name: /Все диалоги/ });
    const inbox = toggle.closest('[data-contacts]');
    expect(inbox).toHaveAttribute('data-contacts', 'false');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(inbox).toHaveAttribute('data-contacts', 'true');

    const back = screen.getByRole('button', { name: 'Вернуться к переписке' });
    fireEvent.click(back);
    expect(inbox).toHaveAttribute('data-contacts', 'false');
  });
});

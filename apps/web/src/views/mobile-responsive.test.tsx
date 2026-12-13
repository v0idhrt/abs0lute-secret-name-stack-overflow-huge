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
  it('opens and closes the phone navigation drawer via the React fallback when Popover API is absent', () => {
    mockViewport(390);
    renderAt('/contractor/market?demo=1');

    const burger = screen.getByRole('button', { name: 'Открыть меню' });
    const rail = screen.getByRole('navigation', { name: 'Разделы продукта' });

    expect(rail).not.toHaveAttribute('popover');
    expect(burger).not.toHaveAttribute('popovertarget');
    expect(burger).toHaveAttribute('aria-controls', rail.id);
    expect(burger).toHaveAttribute('aria-expanded', 'false');
    expect(rail).not.toHaveAttribute('data-open');
    expect(within(rail).getByText('Меню')).toBeInTheDocument();

    // Opening sets aria-expanded="true" and data-open="true".
    fireEvent.click(burger);
    expect(burger).toHaveAttribute('aria-expanded', 'true');
    expect(rail).toHaveAttribute('data-open', 'true');

    // Escape closes the fallback drawer and restores closed state.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(burger).toHaveAttribute('aria-expanded', 'false');
    expect(rail).not.toHaveAttribute('data-open');

    // Close button closes the fallback drawer.
    fireEvent.click(burger);
    expect(rail).toHaveAttribute('data-open', 'true');
    const close = within(rail).getByRole('button', { name: 'Закрыть меню' });
    expect(close).toHaveAttribute('type', 'button');
    fireEvent.click(close);
    expect(burger).toHaveAttribute('aria-expanded', 'false');
    expect(rail).not.toHaveAttribute('data-open');

    // Clicking an in-place nav link closes the fallback drawer.
    fireEvent.click(burger);
    expect(rail).toHaveAttribute('data-open', 'true');
    fireEvent.click(within(rail).getByRole('link', { name: 'Заказы' }));
    expect(burger).toHaveAttribute('aria-expanded', 'false');
    expect(rail).not.toHaveAttribute('data-open');

    // Clicking another route link navigates and keeps the drawer closed on the new screen.
    fireEvent.click(burger);
    expect(rail).toHaveAttribute('data-open', 'true');
    fireEvent.click(within(rail).getByRole('link', { name: 'Сообщения' }));
    expect(window.location.pathname).toBe('/contractor/chat');
    expect(screen.getByRole('button', { name: 'Открыть меню' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.getByRole('navigation', { name: 'Разделы продукта' })).not.toHaveAttribute(
      'data-open',
    );
  });

  it('uses native Popover API attributes when HTMLElement.prototype.showPopover is available', () => {
    const proto = HTMLElement.prototype;
    const origShow = Object.getOwnPropertyDescriptor(proto, 'showPopover');
    const origHide = Object.getOwnPropertyDescriptor(proto, 'hidePopover');
    Object.defineProperty(proto, 'showPopover', { value: () => {}, configurable: true });
    Object.defineProperty(proto, 'hidePopover', { value: () => {}, configurable: true });

    try {
      mockViewport(390);
      renderAt('/contractor/market?demo=1');

      const burger = screen.getByRole('button', { name: 'Открыть меню' });
      const rail = screen.getByRole('navigation', { name: 'Разделы продукта' });
      expect(rail).toHaveAttribute('popover', 'auto');
      expect(burger).toHaveAttribute('popovertarget', rail.id);
      expect(burger).toHaveAttribute('aria-expanded', 'false');

      const openEvent = new Event('toggle');
      Object.defineProperty(openEvent, 'newState', { value: 'open' });
      fireEvent(rail, openEvent);
      expect(burger).toHaveAttribute('aria-expanded', 'true');
      expect(rail).not.toHaveAttribute('data-open');

      const closeEvent = new Event('toggle');
      Object.defineProperty(closeEvent, 'newState', { value: 'closed' });
      fireEvent(rail, closeEvent);
      expect(burger).toHaveAttribute('aria-expanded', 'false');
    } finally {
      if (origShow) Object.defineProperty(proto, 'showPopover', origShow);
      else Reflect.deleteProperty(proto, 'showPopover');
      if (origHide) Object.defineProperty(proto, 'hidePopover', origHide);
      else Reflect.deleteProperty(proto, 'hidePopover');
    }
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

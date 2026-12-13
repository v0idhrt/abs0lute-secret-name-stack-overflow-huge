import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { createQueryClient } from './core/query-client';

function renderApp() {
  return render(
    <QueryClientProvider client={createQueryClient(false)}>
      <App />
    </QueryClientProvider>,
  );
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  return renderApp();
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('App routing', () => {
  it('redirects / to the PoDelu customer landing', () => {
    renderApp();

    expect(window.location.pathname).toBe('/customer');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('От задачи');
    // The three customer situations from the PoDelu request form.
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('textbox', { name: 'Опишите задачу' })).toBeInTheDocument();
  });

  it('renders the contractor landing for /contractor', () => {
    renderAt('/contractor');

    expect(window.location.pathname).toBe('/contractor');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ИТ-проекты');
  });

  it('renders the contractor market workspace', () => {
    renderAt('/contractor/market?demo=1');

    expect(screen.getByText('Биржа заказов')).toBeInTheDocument();
  });

  it('renders the screen map viewer', () => {
    renderAt('/viewer/home-client');

    expect(window.location.pathname).toBe('/viewer/home-client');
    expect(screen.getByText('КАРТА ЭКРАНОВ')).toBeInTheDocument();
  });

  it('renders the design system page', () => {
    renderAt('/ui-kit');

    expect(screen.getByRole('heading', { name: /Дизайн-система/ })).toBeInTheDocument();
  });

  it('renders unknown screens as not found', () => {
    renderAt('/unknown/screen');

    expect(screen.getByText('Экран не найден')).toBeInTheDocument();
  });
});

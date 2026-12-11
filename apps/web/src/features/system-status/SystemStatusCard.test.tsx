import type { SystemHealth } from '@app/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/core/query-client';
import { SystemStatusCard } from './SystemStatusCard';

describe('SystemStatusCard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders fetched system health status via typed RPC client', async () => {
    const payload: SystemHealth = {
      status: 'ok',
      service: '@app/api',
      version: '0.1.0',
      environment: 'test',
      timestamp: new Date().toISOString(),
      uptimeSeconds: 12,
      dependencies: {
        database: 'unconfigured',
        redis: 'unconfigured',
        llmGateway: 'mock',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const client = createQueryClient(false);
    render(
      <QueryClientProvider client={client}>
        <SystemStatusCard />
      </QueryClientProvider>,
    );

    expect(screen.getByText('System Health')).toBeInTheDocument();
    expect(await screen.findByText('ok')).toBeInTheDocument();
    expect(screen.getByText('mock')).toBeInTheDocument();
  });
});

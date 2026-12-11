import type { SystemHealth } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { Activity } from 'lucide-react';
import { apiClient } from '@/core/api-client';

async function fetchSystemHealth(): Promise<SystemHealth> {
  const res = await apiClient.api.v1.system.health.$get();
  if (!res.ok) {
    throw new Error(`Health check failed with status ${res.status}`);
  }
  return res.json();
}

export function SystemStatusCard() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['system', 'health'],
    queryFn: fetchSystemHealth,
  });

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Activity className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-medium text-slate-100">System Health</h2>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/v1/system/diagnostics"
            className="font-mono text-xs text-slate-400 underline underline-offset-4 hover:text-slate-200"
          >
            /diagnostics
          </a>
          <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
            {isLoading ? 'checking...' : isError ? 'offline' : data?.status}
          </span>
        </div>
      </div>

      {data && (
        <dl className="mt-4 grid grid-cols-2 gap-3 text-xs text-slate-400 sm:grid-cols-5">
          <div>
            <dt className="text-slate-500">Database</dt>
            <dd className="mt-0.5 font-mono text-slate-200">{data.dependencies.database}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Redis</dt>
            <dd className="mt-0.5 font-mono text-slate-200">{data.dependencies.redis}</dd>
          </div>
          <div>
            <dt className="text-slate-500">LLM Gateway</dt>
            <dd className="mt-0.5 font-mono text-slate-200">{data.dependencies.llmGateway}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Object Storage (S3)</dt>
            <dd className="mt-0.5 font-mono text-slate-200">{data.dependencies.objectStorage}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Version</dt>
            <dd className="mt-0.5 font-mono text-slate-200">{data.version}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

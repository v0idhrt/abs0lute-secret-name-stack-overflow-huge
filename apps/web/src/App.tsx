import { SystemStatusCard } from '@/features/system-status';

export function App() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-4 py-12">
      <header className="space-y-2">
        <p className="font-mono text-xs uppercase tracking-wider text-slate-400">
          Modular Monolith Chassis
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
          Platform Workspace Ready
        </h1>
        <p className="text-sm text-slate-400">
          Базовый каркас монорепозитория готов к подключению продуктовых модулей. Интерактивная
          спецификация API доступна по адресу{' '}
          <a
            href="/api/docs"
            className="font-mono text-emerald-400 underline underline-offset-4 hover:text-emerald-300"
          >
            /api/docs
          </a>
          .
        </p>
      </header>

      <SystemStatusCard />
    </main>
  );
}

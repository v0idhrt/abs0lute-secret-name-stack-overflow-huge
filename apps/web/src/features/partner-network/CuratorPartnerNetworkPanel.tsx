import { PARTNER_NETWORK_MVP_BOUNDARY } from '@app/shared';
import { useState } from 'react';
import { PartnerCasesSection } from './PartnerCasesSection';
import { PartnerRegistrySection } from './PartnerRegistrySection';
import { BADGE, BUTTON, PANEL, QueryState, SUBPANEL } from './ui';
import { usePartnerCases, usePartnerNetworkOverview } from './use-partner-network';

export interface CuratorPartnerNetworkPanelProps {
  token: string;
}

function MetricCard({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className={SUBPANEL}>
      <span className="block text-[11px] text-slate-400">{label}</span>
      <strong className="text-base text-slate-100">{value}</strong>
      {hint && <span className="block text-[11px] text-slate-500">{hint}</span>}
    </div>
  );
}

export function CuratorPartnerNetworkPanel({ token }: CuratorPartnerNetworkPanelProps) {
  const [section, setSection] = useState<'registry' | 'cases'>('registry');
  const overviewQuery = usePartnerNetworkOverview(token);
  const allCasesQuery = usePartnerCases(token);

  const overview = overviewQuery.data;
  const mvpBoundary = overview?.mvpBoundary ?? {
    inMvp: [...PARTNER_NETWORK_MVP_BOUNDARY.inMvp],
    postMvp: [...PARTNER_NETWORK_MVP_BOUNDARY.postMvp],
  };

  return (
    <section aria-label="Партнёрская сеть и отраслевая экспертиза (FLOW 09)" className="space-y-4">
      <header className={PANEL}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-100">
              Партнёрская сеть и отраслевая экспертиза (FLOW 09 · MVP)
            </h3>
            <p className="text-xs text-slate-400">
              Вспомогательный механизм платформы для узкопрофильных и отраслевых бизнес-задач.
              Управление реестром партнёров, квалификацией кейсов и результатами ведётся куратором
              без отдельного личного кабинета партнёра.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className={BADGE}>Бесплатное вступление</span>
            <span className={BADGE}>Без ЛК партнёра (MVP)</span>
          </div>
        </div>

        <QueryState query={overviewQuery} />

        {overview && (
          <section
            aria-label="Сводка партнёрской сети"
            className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
          >
            <MetricCard
              label="Активные партнёры"
              value={overview.activePartnersCount}
              hint={`Всего в реестре: ${overview.partnersTotal}`}
            />
            <MetricCard
              label="Доступны для кейсов"
              value={overview.availablePartnersCount}
              hint={`Ожидают проверки / заявок: ${overview.pendingApplicationsCount}`}
            />
            <MetricCard
              label="Активные кейсы"
              value={overview.activeCasesCount}
              hint={`Всего кейсов: ${overview.casesTotal}`}
            />
            <MetricCard
              label="Ожидают согласия заказчика"
              value={overview.awaitingCustomerConsentCount}
            />
            <MetricCard label="Возвращено на платформу" value={overview.returnedToPlatformCount} />
            <MetricCard label="Реферальные передачи" value={overview.referralTransfersCount} />
            <MetricCard
              label="Инсайты в диагностический RAG"
              value={overview.publishedMethodologyInsightsCount}
            />
            <MetricCard label="Заявки на проверку" value={overview.pendingApplicationsCount} />
          </section>
        )}

        <details className={SUBPANEL}>
          <summary className="cursor-pointer font-medium text-slate-200 hover:text-white">
            Граница MVP и Post-MVP партнёрской сети (Раздел 10)
          </summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="font-medium text-slate-100">Включено в MVP</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-300">
                {mvpBoundary.inMvp.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-medium text-slate-100">Отложено в Post-MVP</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-400">
                {mvpBoundary.postMvp.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </details>
      </header>

      <nav aria-label="Разделы партнёрской сети" className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON}
          aria-pressed={section === 'registry'}
          onClick={() => setSection('registry')}
        >
          Реестр партнёров
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-pressed={section === 'cases'}
          onClick={() => setSection('cases')}
        >
          Кейсы отраслевой экспертизы
        </button>
      </nav>

      {section === 'registry' ? (
        <PartnerRegistrySection token={token} cases={allCasesQuery.data?.cases ?? []} />
      ) : (
        <PartnerCasesSection token={token} />
      )}
    </section>
  );
}

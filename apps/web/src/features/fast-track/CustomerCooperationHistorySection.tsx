import {
  type BusinessDocument,
  DEAL_FORMAT_LABELS,
  type DiagnosticSessionSummary,
  EXTERNAL_DEAL_STATUS_LABELS,
  type FamiliarContractorHistorySummary,
  type ProjectDeal,
  SAFE_DEAL_STATUS_LABELS,
} from '@app/shared';
import { useState } from 'react';
import { FastTrackProjectModal } from './FastTrackProjectModal';
import { describeFastTrackError, useCustomerCooperationHistory } from './use-fast-track';

const PANEL = 'min-w-0 space-y-2 rounded border border-slate-700 p-3 text-sm wrap-anywhere';
const BUTTON =
  'rounded border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700';
const BADGE = 'inline-block rounded border border-slate-600 px-2 py-0.5 text-[11px]';

export interface CustomerCooperationHistorySectionProps {
  token: string;
  sessions?: DiagnosticSessionSummary[];
  documents?: BusinessDocument[];
  onLaunched?: (payload: { sessionId: string; threadId: string; contractorId: string }) => void;
}

interface ModalTarget {
  contractorId: string;
  contractorName: string;
  sourceProjectId: string | null;
}

function dealStatusLabel(deal: ProjectDeal): string {
  if (deal.safeDealStatus) return SAFE_DEAL_STATUS_LABELS[deal.safeDealStatus];
  if (deal.externalStatus) return EXTERNAL_DEAL_STATUS_LABELS[deal.externalStatus];
  return 'Статус не определён';
}

function RepeatBadge({ deal }: { deal: ProjectDeal }) {
  if (!deal.isRepeatCollaboration) return null;
  const index = deal.repeatCollaborationIndex ?? 1;
  return <span className={BADGE}>Повторное сотрудничество #{index}</span>;
}

function DealRow({
  deal,
  onPropose,
  showRepeatBadge,
}: {
  deal: ProjectDeal;
  onPropose: (target: ModalTarget) => void;
  showRepeatBadge: boolean;
}) {
  return (
    <div className={PANEL}>
      <div className="flex flex-wrap gap-2">
        {showRepeatBadge && <RepeatBadge deal={deal} />}
        <span className={BADGE}>{DEAL_FORMAT_LABELS[deal.format]}</span>
        <span className={BADGE}>{dealStatusLabel(deal)}</span>
      </div>
      <p className="font-medium text-slate-100">{deal.projectTitle}</p>
      <p className="text-slate-300">
        Подрядчик: {deal.contractorName} · {deal.agreedCostRub.toLocaleString('ru-RU')} ₽
      </p>
      {showRepeatBadge && (
        <p className="text-xs text-slate-400">
          Исходный проект: {deal.sourceProjectId ?? deal.previousDealId ?? 'не указан'}
        </p>
      )}
      <button
        type="button"
        className={BUTTON}
        onClick={() =>
          onPropose({
            contractorId: deal.contractorId,
            contractorName: deal.contractorName,
            sourceProjectId: deal.sourceProjectId ?? deal.sessionId,
          })
        }
      >
        Предложить новый проект
      </button>
    </div>
  );
}

function FamiliarContractorCard({
  item,
  onPropose,
}: {
  item: FamiliarContractorHistorySummary;
  onPropose: (target: ModalTarget) => void;
}) {
  return (
    <div className={PANEL}>
      <p className="font-medium text-slate-100">{item.contractorName}</p>
      <p className="text-slate-300">
        Всего сделок: {item.totalDealsCount} · Завершено: {item.completedDealsCount} · Повторных:{' '}
        {item.repeatDealsCount}
      </p>
      <p className="text-xs text-slate-400">Последний проект: {item.lastProjectTitle}</p>
      <button
        type="button"
        className={BUTTON}
        onClick={() =>
          onPropose({
            contractorId: item.contractorId,
            contractorName: item.contractorName,
            sourceProjectId: item.lastProjectSessionId,
          })
        }
      >
        Предложить новый проект
      </button>
    </div>
  );
}

/**
 * Repeat-collaboration history of the customer. Fast-Track and repeat deals are
 * always shown separately from primary deals (FLOW 08 v2.0, section 1).
 */
export function CustomerCooperationHistorySection({
  token,
  sessions,
  documents,
  onLaunched,
}: CustomerCooperationHistorySectionProps) {
  const history = useCustomerCooperationHistory(token);
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);

  const data = history.data;
  const primaryDeals = data?.primaryDeals ?? [];
  const repeatDeals = data?.repeatDeals ?? [];
  const familiarContractors = data?.familiarContractors ?? [];
  const isEmpty =
    !history.isPending &&
    !history.isError &&
    primaryDeals.length === 0 &&
    repeatDeals.length === 0 &&
    familiarContractors.length === 0;

  return (
    <section
      aria-label="История сотрудничества заказчика"
      className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-slate-200"
    >
      <header className="space-y-1 border-b border-slate-800 pb-3">
        <h3 className="text-base font-medium text-slate-100">История сотрудничества</h3>
        <p className="text-xs text-slate-400">
          Знакомые подрядчики и повторные сделки для быстрого запуска нового проекта (Fast-Track).
        </p>
      </header>

      {history.isPending && <p role="status">Загрузка истории сотрудничества…</p>}
      {history.isError && (
        <p role="alert" className="rounded border border-slate-500 bg-slate-950 p-2">
          {describeFastTrackError(history.error)}
        </p>
      )}
      {isEmpty && <p>История сотрудничества пока пуста.</p>}

      {familiarContractors.length > 0 && (
        <section aria-label="Знакомые подрядчики" className="space-y-2">
          <h4 className="font-medium text-slate-100">
            Знакомые подрядчики (быстрый предвыбор Fast-Track)
          </h4>
          <div className="grid gap-2 md:grid-cols-2">
            {familiarContractors.map((item) => (
              <FamiliarContractorCard
                key={item.contractorId}
                item={item}
                onPropose={setModalTarget}
              />
            ))}
          </div>
        </section>
      )}

      <section aria-label="Повторные сделки" className="space-y-2">
        <h4 className="font-medium text-slate-100">Повторные сделки</h4>
        {repeatDeals.length === 0 ? (
          <p className="text-xs text-slate-400">Повторных сделок пока нет.</p>
        ) : (
          <div className="space-y-2">
            {repeatDeals.map((deal) => (
              <DealRow key={deal.id} deal={deal} onPropose={setModalTarget} showRepeatBadge />
            ))}
          </div>
        )}
      </section>

      <section aria-label="Первичные сделки" className="space-y-2">
        <h4 className="font-medium text-slate-100">Первичные сделки</h4>
        {primaryDeals.length === 0 ? (
          <p className="text-xs text-slate-400">Первичных сделок пока нет.</p>
        ) : (
          <div className="space-y-2">
            {primaryDeals.map((deal) => (
              <DealRow
                key={deal.id}
                deal={deal}
                onPropose={setModalTarget}
                showRepeatBadge={false}
              />
            ))}
          </div>
        )}
      </section>

      {modalTarget && (
        <FastTrackProjectModal
          token={token}
          contractorId={modalTarget.contractorId}
          contractorName={modalTarget.contractorName}
          defaultSourceProjectId={modalTarget.sourceProjectId}
          sessions={sessions}
          documents={documents}
          onClose={() => setModalTarget(null)}
          onLaunched={(payload) => {
            setModalTarget(null);
            onLaunched?.(payload);
          }}
        />
      )}
    </section>
  );
}

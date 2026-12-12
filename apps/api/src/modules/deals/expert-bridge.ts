import type { DealFormat } from '@app/shared';
import { getDealsRepository } from './deals.repository';

export interface ActiveConcludedDealCheck {
  hasActiveDeal: boolean;
  dealId: string | null;
  format: DealFormat | null;
  status: string | null;
}

/**
 * FLOW 07 Section 6 — "Уже заключена сделка → Изменения проходят через FLOW 02–04".
 * Checks whether a project (`sessionId`) already has an active concluded deal
 * (a Safe Deal beyond initial draft/cancellation or an agreed/in-progress/completed External Deal).
 */
export async function findActiveConcludedDealForSession(
  sessionId: string,
): Promise<ActiveConcludedDealCheck> {
  const deals = await getDealsRepository().listDeals();
  const projectDeals = deals.filter((deal) => deal.sessionId === sessionId);

  for (const deal of projectDeals) {
    if (deal.format === 'safe_deal') {
      const status = deal.safeDealStatus;
      if (status && status !== 'cancelled' && status !== 'negotiating_terms') {
        return {
          hasActiveDeal: true,
          dealId: deal.id,
          format: 'safe_deal',
          status,
        };
      }
    } else if (deal.format === 'external') {
      const status = deal.externalStatus;
      if (status && status !== 'cancelled' && status !== 'pending_confirmation') {
        return {
          hasActiveDeal: true,
          dealId: deal.id,
          format: 'external',
          status,
        };
      }
    }
  }

  return {
    hasActiveDeal: false,
    dealId: null,
    format: null,
    status: null,
  };
}

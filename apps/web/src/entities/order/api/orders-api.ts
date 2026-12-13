import { useQuery } from '@tanstack/react-query';
import { useContext } from 'react';
import { apiClient } from '@/core/api-client';
import {
  getContractorRefreshToken,
  getContractorToken,
  refreshContractorAccessToken,
  useHasContractorSessionTokens,
} from '@/shared/auth/contractor-token';
import { NavigationMode } from '@/shared/routing/navigation';
import { type Order, orderFromMarketplace } from '../model/order';
import { providerMarketOrders } from '../model/seed';

async function fetchMarketplaceOrders(): Promise<readonly Order[]> {
  let token = getContractorToken();
  if (!token && getContractorRefreshToken()) {
    token = await refreshContractorAccessToken(null);
  }
  if (!token) throw new Error('Войдите в аккаунт исполнителя');

  let response = await apiClient.api.v1.matching.marketplace.orders.$get(
    { query: {} },
    { headers: { Authorization: 'Bearer ' + token } },
  );
  if (response.status === 401 && getContractorRefreshToken()) {
    const refreshed = await refreshContractorAccessToken(token);
    if (refreshed) {
      response = await apiClient.api.v1.matching.marketplace.orders.$get(
        { query: {} },
        { headers: { Authorization: 'Bearer ' + refreshed } },
      );
    }
  }
  if (!response.ok) throw new Error('Не удалось загрузить биржу заказов');
  const { orders } = await response.json();
  return orders.map(orderFromMarketplace);
}

function hasDemoQueryFlag() {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('demo') === '1';
}

/**
 * In product mode the catalogue comes from the real executor marketplace
 * (`GET /api/v1/matching/marketplace/orders`). Unauthenticated product users
 * receive an empty list instead of seeded demo orders; `providerMarketOrders`
 * are only used in `viewer` or explicit showcase (`?demo=1`) mode.
 */
export function useGetOrdersQuery(_arg?: void, options?: { skip?: boolean; showcase?: boolean }) {
  const mode = useContext(NavigationMode);
  const hasSession = useHasContractorSessionTokens();
  const isDemo = mode === 'viewer' || Boolean(options?.showcase) || hasDemoQueryFlag();
  const remote = mode === 'product' && !isDemo && hasSession;
  const source = remote ? 'auth' : isDemo ? 'seed' : 'empty';
  const query = useQuery({
    queryKey: ['orders', mode, source],
    queryFn: async (): Promise<readonly Order[]> => {
      if (remote) return fetchMarketplaceOrders();
      return isDemo ? providerMarketOrders : [];
    },
    initialData: remote ? undefined : isDemo ? providerMarketOrders : [],
    enabled: !options?.skip,
  });
  return {
    data: query.data,
    isFetching: query.isFetching,
    isError: query.isError,
    refetch: () => {
      void query.refetch();
    },
  };
}

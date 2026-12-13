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

/**
 * The Next.js prototype served the market catalogue from `/api/orders`.
 * In product mode the catalogue comes from the real executor marketplace
 * (`GET /api/v1/matching/marketplace/orders`); the viewer keeps the PoDelu
 * seed catalogue so the screen map still renders offline.
 */
export function useGetOrdersQuery(_arg?: void, options?: { skip?: boolean }) {
  const mode = useContext(NavigationMode);
  const hasSession = useHasContractorSessionTokens();
  const remote = mode === 'product' && hasSession;
  const query = useQuery({
    queryKey: ['orders', mode, remote ? 'auth' : 'seed'],
    queryFn: async (): Promise<readonly Order[]> =>
      remote ? fetchMarketplaceOrders() : providerMarketOrders,
    initialData: remote ? undefined : providerMarketOrders,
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

import { createContext, useContext } from 'react';
import { useRouter } from '@/shared/routing/next-compat';
import { type Environment, productRoutes, type ScreenId, viewerPath } from './routes';

export const NavigationMode = createContext<Environment>('product');

export function useScreenPath() {
  const mode = useContext(NavigationMode);
  return (id: ScreenId) => (mode === 'viewer' ? viewerPath(id) : productRoutes[id]);
}

export function useNavigate() {
  const router = useRouter();
  const path = useScreenPath();
  return (id: ScreenId) => router.push(path(id));
}

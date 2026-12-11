import type { AppType } from '@app/api/rpc';
import { hc } from 'hono/client';

const baseUrl = import.meta.env.VITE_API_BASE_URL || '/';

export const apiClient = hc<AppType>(baseUrl);

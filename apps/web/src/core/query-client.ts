import { QueryClient } from '@tanstack/react-query';

export function createQueryClient(retry: number | boolean = 1) {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        retry,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export const queryClient = createQueryClient();

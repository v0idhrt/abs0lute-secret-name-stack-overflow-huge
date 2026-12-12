import type { ApiError } from '@app/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';

export function auth(token: string) {
  return { headers: { Authorization: `Bearer ${token}` } };
}

export async function read<T>(request: Promise<Response>): Promise<T> {
  const response = await request;
  if (!response.ok) {
    const body: ApiError | null = await response.json().catch(() => null);
    throw new Error(body?.error?.message ?? 'Ошибка запроса. Попробуйте ещё раз.');
  }
  return response.json();
}

export function workspaceKey(token: string, resource: string) {
  return ['contractor', token, resource] as const;
}

export function useAction<T>(
  token: string,
  run: (data: FormData) => Promise<T>,
  ...resources: string[]
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      await Promise.all(
        resources.map((resource) =>
          client.invalidateQueries({
            queryKey: resource === 'auth' ? ['auth', 'me', token] : workspaceKey(token, resource),
          }),
        ),
      );
    },
  });
}

export function value(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim();
}
export function amount(data: FormData, name: string) {
  const raw = value(data, name);
  return raw ? Number(raw) : null;
}
export function list(data: FormData, name: string) {
  return value(data, name)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

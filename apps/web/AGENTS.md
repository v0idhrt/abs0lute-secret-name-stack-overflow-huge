# Frontend Guide (`apps/web`)

Образец фичи: `src/features/system-status/`.

## Как добавить новую фичу `src/features/<name>/`

1. Компоненты, хуки и запросы фичи размещать внутри `src/features/<name>/`, наружу экспортировать публичные компоненты/страницы только через `src/features/<name>/index.ts`.
2. Для вызовов API использовать строго типизированный `apiClient` из `@/core/api-client` (`Hono RPC`) в связке с `useQuery` / `useMutation` из `@tanstack/react-query`.
3. Вёрстка должна оставаться адаптивной для десктопа и мобильных экранов (`Tailwind CSS v4`, целевой `browserslist: > 0.1%, last 2 versions`).
4. Тесты компонентов класть рядом в `*.test.tsx` (`Vitest` + `@testing-library/react`).

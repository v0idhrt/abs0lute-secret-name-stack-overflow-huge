# Frontend Guide (`apps/web`)

SPA на `Vite 8 + React 19`. UI перенесён из прототипа PoDelu (FSD-слои) и работает
через клиентский History API роутер вместо Next.js.

## Структура `src/`

- `app/` — провайдеры PoDelu (`Providers`: demo-сессия, режим навигации, motion) и `NotFound`.
- `entities/` — модели и демо-состояние (`session`, `order`, `account`).
- `features/` — пользовательские действия (`phone-auth`, `request`).
- `shared/` — UI-кит, иконки, формы, роутинг (`next-compat.tsx`, `routes.ts`).
- `views/` — экраны (`concept`, `customer-flow`, `contractor-flow`, `ui-kit`).
- `widgets/` — составные блоки (`landing`, `negotiation`, `agreement`, `screen-map`).
- `styles/` — стили PoDelu (`styles.css`, `contractor.css`, `next.css`); подключаются в
  `main.tsx` вместе с `shared/ui/kit/tokens.css`.
- `core/api-client.ts` и `core/query-client.ts` — типизированный Hono RPC клиент и
  `TanStack Query` для шагов интеграции с бэкендом.

## Маршруты

`src/App.tsx` повторяет маршруты PoDelu: `/` → `/customer`, `/customer`,
`/customer/:step`, `/contractor`, `/contractor/:step`, `/contractor/review`,
`/contractor/curator`, `/concept`, `/ui-kit`, `/viewer`, `/viewer/:screen` и legacy
`/:screen` → `/viewer/:screen`.

Навигация — через `@/shared/routing/next-compat` (`RouterProvider`, `Link`, `useRouter`,
`usePathname`, `useSearchParams`, `Image`). Этот модуль заменяет Next.js-примитивы в
перенесённых компонентах и поддерживает `pushState`, hash/query-параметры и `popstate`.

## Правила

1. Не добавлять Next.js: импорты `next/*` запрещены, используйте
   `@/shared/routing/next-compat`.
2. Новые сетевые вызовы — только `apiClient` (`@/core/api-client`) + `useQuery` /
   `useMutation` из `@tanstack/react-query`. Демо-каталог в
   `entities/order/api/orders-api.ts` — временная замена Next-роута `/api/orders`:
   при интеграции замените `queryFn` на вызов `apiClient`.
3. Стили PoDelu держим 1:1 с прототипом (CSS-модули + глобальные `styles/*.css`).
   `apps/web/biome.json` включает CSS Modules-синтаксис (`:global`) и отключает
   `a11y/useValidAriaRole`: правило принимает доменный prop `role`
   (`client` / `provider` / `curator`) у компонентов за ARIA-роль.
4. Тесты компонентов — `*.test.tsx` рядом с файлом (`Vitest` +
   `@testing-library/react`), пример: `src/App.test.tsx`.

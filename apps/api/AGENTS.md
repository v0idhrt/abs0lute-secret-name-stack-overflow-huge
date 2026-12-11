# Backend Guide (`apps/api`)

Образец вертикального модуля: `src/modules/system/`.

## Как добавить новый модуль `src/modules/<name>/`

1. Контракты API (если нужны фронту) вынести в `packages/shared/src/contracts/<name>.ts` и реэкспортировать в `packages/shared/src/index.ts`.
2. Таблицы БД (если есть) положить в `src/modules/<name>/<name>.schema.ts` — `drizzle-kit` подхватывает `src/modules/**/*.schema.ts` автоматически.
3. Бизнес-логику разместить в `<name>.service.ts`, OpenAPI-роуты (`OpenAPIHono` + `createRoute`) — в `<name>.routes.ts`.
4. В `src/modules/<name>/index.ts` экспортировать только публичный роутер и публичные фасадные функции.
5. Подключить роутер в цепочку `.route('/api/v1/<name>', <name>Routes)` внутри `src/app.ts` (цепочка сохраняет вывод типов `AppType` для фронтового `Hono RPC`).
6. Добавить тесты в `<name>.test.ts` (вызов через `createApp().request(...)` без поднятия порта).
7. Для внутренних абсолютных импортов внутри `apps/api` использовать алиас `@api/*` (например, `@api/core/db`, `@api/modules/<name>`).

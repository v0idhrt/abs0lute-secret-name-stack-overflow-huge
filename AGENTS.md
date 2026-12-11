# AGENTS.md — Monorepo Guide

Краткая карта репозитория для AI-агентов и разработчиков. Подробное обоснование архитектуры для тех-чека: `docs/architecture.md`. Описание бизнес-кейса: `docs/case.md`.

## Команды проверки и запуска

- Установка зависимостей: `bun install`
- Запуск в разработке (API + Web): `bun run dev` (`:3000` API / `/api/docs`, `:5173` Web)
- Полная проверка перед завершением задачи: `bun run check` _(формат + линт + границы модулей + типы + тесты)_
- Автоисправление стиля и импортов: `bun run check:fix`
- Сборка production-артефактов: `bun run build`
- Миграции БД (`apps/api`): `bun run db:generate` / `bun run db:migrate`

## Структура монорепозитория (Modular Monolith)

- `packages/shared/` (`@app/shared`) — общие `Zod`-схемы, DTO и доменные типы между фронтом и бэком.
- `apps/api/` (`@app/api`) — stateless HTTP API на `Bun + Hono + Drizzle ORM + PostgreSQL`.
  - `src/core/` — базовая инфраструктура (`config`, `db`, `errors`, `llm` адаптеры).
  - `src/modules/<module>/` — изолированные вертикальные срезы бизнес-модулей (см. `apps/api/AGENTS.md`).
- `apps/web/` (`@app/web`) — SPA на `React 19 + Vite 8 + Tailwind CSS v4 + TanStack Query + Hono RPC`.
  - `src/core/` — типизированный `apiClient` (`hc<AppType>`) и `queryClient`.
  - `src/features/<feature>/` — изолированные фронтенд-фичи (см. `apps/web/AGENTS.md`).

## Архитектурные правила

1. **Границы модулей:** модуль общается с соседним модулем только через его публичный `index.ts` или общие контракты `@app/shared`. Прямые deep-импорты во внутренние файлы соседнего модуля (`modules/a` → `modules/b/foo.service`) запрещены и проверяются `bun run check:arch`.
2. **Единые контракты:** схемы запросов/ответов описываются на `Zod` в `@app/shared`, переиспользуются в OpenAPI-роутах бэка и автоматически типизируют `apiClient` на фронте.
3. **Единый стек (без дублирующих библиотек):**
   - Линтинг и форматирование — только `Biome` (`biome.json`), не добавлять ESLint/Prettier.
   - HTTP-клиент на фронте — `apiClient` (`hono/client`) + `@tanstack/react-query`, не добавлять `axios`.
   - Работа с LLM на бэке — через порт `src/core/llm` (`LlmGateway`), чтобы сохранялся fallback на `mock`-адаптер в тестах и офлайн-демо.

# AGENTS.md — Monorepo Guide

Краткая карта репозитория для AI-агентов и разработчиков. Подробное обоснование архитектуры для тех-чека: `docs/architecture.md`. Описание бизнес-кейса: `docs/case.md`.

## Команды проверки и запуска

- Установка зависимостей: `bun install`
- Запуск в разработке (API + Web): `bun run dev` (`:3000` API / `/api/docs`, `:5173` Web)
- Полная проверка перед завершением задачи: `bun run check` _(формат + линт + границы модулей + типы + тесты)_
- Автоисправление стиля и импортов: `bun run check:fix`
- Сборка production-артефактов: `bun run build`
- Миграции БД (`apps/api`): `bun run db:generate` / `bun run db:migrate`
- Диагностика API, ошибок и метрик: `bun run diag` _(или `bun run diag --prod`, `bun run diag:errors`)_
- PromQL-запрос в Prometheus: `bun run diag:prom '<PromQL>'`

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

## Метрики, Prometheus и самодиагностика для агентов

Для быстрой проверки состояния API, БД/Redis, LLM Gateway, недавних ошибок и метрик Prometheus все агенты используют единый CLI `scripts/agent-metrics.ts` и открытые системные эндпоинты.

### Быстрые CLI-команды

- `bun run diag` — сводка по состоянию API, режиму хранилища (`postgres`/`in-memory`), задержкам БД/Redis/Prometheus, HTTP-счётчикам и P95, LLM-вызовам, доменным событиям, последним ошибкам и медленным запросам. Если локальный API не запущен, скрипт автоматически проверяет TCP-порты `127.0.0.1:3000/:5173/:5432/:6379/:9090` (и при доступном `:9090` опрашивает Prometheus напрямую).
- `bun run diag --json` — чистый машиночитаемый JSON без баннеров (рекомендуется для автоматического анализа агентами).
- `bun run diag:errors` — все `recentErrors` (включая Zod `details` и очищенные стеки) и неуспешные/fallback вызовы `recentLlmCalls`.
- `bun run diag:prom 'sum(rate(platform_http_requests_total[1m]))'` — выполнение произвольного PromQL (поддерживаются `--range <minutes>` и `--step <step>`). Локально сначала пробует прямой Prometheus (`PROMETHEUS_URL` / `http://127.0.0.1:9090`), при недоступности автоматически переключается на API-прокси.
- `bun run diag:targets` — проверка scrape-таргетов и активных алертов Prometheus.
- `bun run diag raw --filter platform_domain_events_total` — сырой вывод метрик в формате Prometheus exposition с фильтрацией по подстроке.
- `bun run diag --prod` (а также `--url <baseUrl>` и `--token <token>` / env `DIAGNOSTICS_TOKEN`) — диагностика и PromQL против развёрнутого production-стенда (`https://sad31dasd13esd.boxes-app.site`), включая запросы к приватному Prometheus через API-прокси.

### HTTP-эндпоинты и использование в тестах

- `GET /api/v1/system/diagnostics` — структурированный JSON-снимок (`SystemDiagnostics`).
- `GET /api/v1/system/metrics` — сырые метрики Prometheus exposition.
- `GET /api/v1/system/prometheus/query?query=<PromQL>` — мгновенный PromQL-прокси.
- `GET /api/v1/system/prometheus/query-range?query=<PromQL>&start=<ts>&end=<ts>&step=<step>` — диапазонный PromQL-прокси.
- `GET /api/v1/system/prometheus/targets` — scrape-таргеты и алерты Prometheus.
- В модульных и интеграционных тестах диагностику можно читать без поднятия HTTP-порта через `createApp().request('/api/v1/system/diagnostics')`.

### Инструментирование бизнес-модулей

- **Доменные события:** фиксируйте ключевые действия модулей через `recordDomainEvent(module, action, outcome)` из `@api/core/metrics` — они автоматически попадают в Prometheus-счётчик `platform_domain_events_total` (и панель Grafana `Domain Events (5m window)`) и в `diagnostics.domainEvents`.
- **LLM-вызовы:** передавайте осмысленное имя операции в `llmGateway.complete({ operation, messages })`, чтобы вызовы отслеживались в `diagnostics.recentLlmCalls` и метриках LLM Gateway.

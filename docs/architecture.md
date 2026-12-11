# Архитектура платформы и инженерные решения

Документ описывает архитектурный фундамент проекта, выбор технологического стека, организацию модулей, инфраструктуру и контур контроля качества (CI/CD).

---

## 1. Архитектурный стиль: Modular Monolith + Vertical Slices

На этапе активного развития продукта и формирования доменных границ система построена по паттерну **Модульного монолита с вертикальными срезами (Modular Monolith + Vertical Slice Architecture)** и гексагональными адаптерами (**Ports & Adapters**) для внешних интеграций.

```mermaid
flowchart LR
  subgraph Client["Клиентский контур"]
    Web["React 19 + Vite 8 SPA<br/>(apps/web)"]
  end

  subgraph Edge["Ingress / Reverse Proxy"]
    Nginx["Nginx 1.31<br/>Static + /api SSE Proxy"]
  end

  subgraph Backend["Backend Modular Monolith (apps/api — Bun + Hono 5)"]
    Routes["OpenAPI 3.1 Router + Hono RPC"]
    ModSystem["Module: system"]
    ModDomain["Modules: <domain slices>"]
    CoreLLM["Port: LlmGateway"]
    CoreDB["Drizzle ORM Core"]
  end

  subgraph Storage["Хранилище"]
    PG[("PostgreSQL 16 + pgvector<br/>ACID + JSONB + Vector")]
  end

  subgraph External["Внешние провайдеры"]
    OpenAI["OpenAI-compatible / Local LLM API"]
    Mock["Deterministic Fallback Adapter"]
  end

  Web <-->|"Typed Hono RPC / SSE"| Nginx
  Nginx <--> Routes
  Routes --> ModSystem
  Routes --> ModDomain
  ModDomain --> CoreDB
  ModDomain --> CoreLLM
  CoreDB --> PG
  CoreLLM --> OpenAI
  CoreLLM -.->|"Circuit-breaker / Offline"| Mock
```

### Почему Modular Monolith, а не микросервисы на старте

1. **Транзакционная целостность (ACID):** операции со статусами сделок, финансовыми проводками (эскроу) и верифицированной репутацией выполняются атомарно в рамках одной транзакции PostgreSQL без распределённых саг.
2. **Строгая сквозная типизация без сетевого разрыва:** единые `Zod`-схемы в `@app/shared` и `Hono RPC` гарантируют проверку контрактов между модулями и фронтендом на этапе компиляции (`TypeScript 7`), а не в рантайме.
3. **Физическая изоляция модулей и готовность к выделению сервисов:**
   - Каждый доменный модуль владеет собственными таблицами БД (`src/modules/<name>/<name>.schema.ts`), сервисами и роутами.
   - Межмодульное взаимодействие разрешено **только через публичный фасад `index.ts`** (контролируется автоматически скриптом `scripts/check-boundaries.ts` в CI).
   - При росте нагрузки любой вертикальный срез выносится в отдельный сервис по готовой границе фасада и собственных таблиц.

---

## 2. Технологический стек

| Уровень              | Технология                                       | Обоснование выбора                                                                                                                          |
| -------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime & Workspaces | **Bun 1.4+**                                     | Единое управление монорепозиторием, быстрый старт HTTP-сервера и мгновенная установка зависимостей                                          |
| Язык и типизация     | **TypeScript 7 (`strict`) + Zod 4**              | Сквозная статическая и рантайм-валидация контрактов между API, БД, LLM и UI                                                                 |
| Backend API          | **Hono 5 + `@hono/zod-openapi` + Scalar**        | Web-Standards HTTP-фреймворк, автогенерация OpenAPI 3.1 (`/api/openapi.json`), интерактивная документация `/api/docs` и `Hono RPC`          |
| СУБД и ORM           | **PostgreSQL 16 (`pgvector`) + Drizzle ORM**     | ACID-транзакции, `JSONB` для гибких структур и векторный поиск `pgvector` в единой БД без лишних хранилищ                                   |
| LLM-интеграция       | **`LlmGateway` (OpenAI SDK + Mock Fallback)**    | Поддержка любых облачных и локальных OpenAI-compatible API с автоматическим отказоустойчивым fallback-режимом                               |
| Frontend             | **React 19.3 + Vite 8 (Rolldown) + Tailwind v4** | Высокая скорость сборки, реактивный UI с `@tanstack/react-query`, адаптивность под ПК и смартфоны (`browserslist: > 0.1%, last 2 versions`) |
| Качество и тесты     | **Biome 2.6 + Vitest 5 + Lefthook**              | Единый Rust-линтер/форматтер на всю монорепу, быстрые интеграционные тесты API и UI-компонентов                                             |

---

## 3. Инфраструктура и контроль качества (CI/CD)

### Контейнеризация (`Docker` & `docker-compose.yml`)

- **`apps/api/Dockerfile`** — multi-stage сборка с кэшированием слоёв workspace-манифестов и запуском от непривилегированного пользователя (`USER node`).
- **`apps/web/Dockerfile` + `nginx.conf`** — сборка статики через Vite 8 и раздача через `Nginx 1.31` с поддержкой SPA-роутинга и отключённой буферизацией (`proxy_buffering off`) на `/api/*` для корректного проброса SSE-стриминга от LLM.
- **`postgres` (`pgvector/pgvector:pg16`)** — изолирован во внутренней Docker-сети с проверкой готовности `pg_isready` (`healthcheck`).

### Пайплайн GitHub Actions (`.github/workflows/ci.yml`)

На каждый `push` и `pull_request` автоматически выполняются:

1. **Formatting & Linting (`Biome 2.6`)** — единый стиль кода и статический анализ без предупреждений.
2. **Architecture Boundary Check (`check:arch`)** — автоматическая защита от нарушения инкапсуляции между вертикальными модулями.
3. **Strict Typecheck (`TypeScript 7`)** — проверка типов всех пакетов монорепозитория (`shared`, `api`, `web`).
4. **Automated Tests (`Vitest 5`)** — контрактные тесты HTTP API (включая валидацию OpenAPI 3.1 схемы) и компонентные тесты фронтенда.
5. **Production Build & Docker Buildx Validation** — проверка собираемости фронтенд-бандла, серверного бандла и multi-stage Docker-образов с GHA-кэшированием слоёв.

# Архитектура платформы и инженерные решения

Документ описывает архитектурный фундамент проекта, выбор технологического стека, организацию модулей, production-инфраструктуру, наблюдаемость и CI/CD.

---

## 1. Архитектурный стиль: Modular Monolith + Vertical Slices

На этапе активного развития продукта и формирования доменных границ система построена по паттерну **Модульного монолита с вертикальными срезами (Modular Monolith + Vertical Slice Architecture)** и гексагональными адаптерами (**Ports & Adapters**) для внешних интеграций.

```mermaid
flowchart LR
  subgraph Client["Клиентский контур"]
    Browser["Desktop & Mobile Web"]
  end

  subgraph Ingress["Production Ingress"]
    Caddy["Caddy 2 (Auto-HTTPS / HTTP3)"]
    Nginx["Nginx 1.31 (SPA + /api SSE Proxy)"]
  end

  subgraph Backend["Backend Modular Monolith (apps/api — Bun + Hono 5)"]
    Migrator["Init Job: Drizzle Migrate + Seed"]
    Routes["OpenAPI 3.1 Router + Hono RPC"]
    ModDomain["Vertical Modules (system, auth, business-profile, ...)"]
    CoreLLM["Port: LlmGateway"]
    CoreStorage["Port: ObjectStorageGateway"]
    Metrics["/api/metrics Exporter"]
  end

  subgraph Data["Данные, Файлы и Кэш"]
    PG[("PostgreSQL 16 + pgvector<br/>ACID + JSONB + Vector")]
    Redis[("Redis 7 (AOF)<br/>Cache / Rate-Limit / State")]
    S3[("SeaweedFS 4.57 (S3 API)<br/>ТЗ и документы диагностики")]
  end

  subgraph Observability["Observability-as-Code"]
    Prom["Prometheus 3"]
    Grafana["Grafana 11 (/grafana/)"]
  end

  Browser <-->|"TLS :443"| Caddy
  Caddy --> Nginx
  Caddy -->|"/grafana/*"| Grafana
  Nginx -->|"/api/*"| Routes
  Routes --> ModDomain
  Migrator --> PG
  ModDomain --> PG
  ModDomain --> Redis
  ModDomain --> CoreLLM
  ModDomain --> CoreStorage
  CoreStorage --> S3
  Prom -->|"Scrape 5s"| Metrics
  Grafana --> Prom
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

| Уровень              | Технология                                             | Обоснование выбора                                                                                                                          |
| -------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime & Workspaces | **Bun 1.4.5**                                          | Единое управление монорепозиторием, быстрый старт HTTP-сервера и воспроизводимый `bun.lock`                                                 |
| Язык и типизация     | **TypeScript 7 (`strict`) + Zod 4**                    | Сквозная статическая и рантайм-валидация контрактов между API, БД, LLM и UI                                                                 |
| Backend API          | **Hono 5 + `@hono/zod-openapi` + Scalar**              | Web-Standards HTTP-фреймворк, автогенерация OpenAPI 3.1 (`/api/openapi.json`), интерактивная документация `/api/docs` и `Hono RPC`          |
| СУБД и Кэш           | **PostgreSQL 16 (`pgvector`) + Drizzle ORM + Redis 7** | ACID-транзакции, `JSONB`, векторный поиск `pgvector` в единой СУБД + быстрый кэш/квоты/состояние в Redis                                    |
| Объектное хранилище  | **SeaweedFS 4.57 (S3 Object Storage, Apache 2.0)**     | S3-совместимое хранилище для ТЗ и диагностических документов заказчика через порт `ObjectStorageGateway` (AWS SigV4 + in-memory fallback)   |
| LLM-интеграция       | **`LlmGateway` (OpenAI SDK + Mock Fallback)**          | Поддержка любых облачных и локальных OpenAI-compatible API с метриками латентности и отказоустойчивым fallback                              |
| Frontend             | **React 19.3 + Vite 8 (Rolldown) + Tailwind v4**       | Высокая скорость сборки, реактивный UI с `@tanstack/react-query`, адаптивность под ПК и смартфоны (`browserslist: > 0.1%, last 2 versions`) |
| Observability        | **Prometheus 3 + Grafana 11 (Auto-Provisioned)**       | Встроенный экспорт метрик RPS, гистограмм P95 латентности, памяти и вызовов LLM с готовым дашбордом из кода                                 |
| Качество и тесты     | **Biome 2.6 + Vitest 5 + Lefthook**                    | Единый Rust-линтер/форматтер на всю монорепу, контрактные тесты API и компонентные тесты UI                                                 |

---

## 3. Инфраструктура, Наблюдаемость и CI/CD

### Production-контур (`docker-compose.prod.yml`)

- **Ingress & Auto-TLS (`Caddy 2`):** автоматически выпускает и обновляет Let's Encrypt сертификаты для `sad31dasd13esd.boxes-app.site` (включая HTTP/3), проксирует трафик без буферизации (`flush_interval -1`) и изолирует внутренние порты БД/Redis.
- **Авто-миграции и идемпотентный Seed (`migrator`):** одноразовый init-контейнер перед стартом `api` активирует расширение `pgvector`, применяет SQL-миграции `Drizzle` и выполняет идемпотентное начальное наполнение БД.
- **Изоляция метрик:** эндпоинт `/api/metrics` закрыт от внешнего интернета на уровне `Nginx` (`403 Forbidden`) и опрашивается `Prometheus` только внутри приватной Docker-сети каждые 5 секунд. `Grafana` автоматически провиженит datasource и стартовый дашборд (`infra/monitoring/grafana/`) и доступна по защищённому пути `/grafana/`.

### Пайплайн GitHub Actions CI/CD (`.github/workflows/ci.yml`)

1. **`quality`:** `Biome format/lint` → `check:arch` (границы модулей) → `TypeScript 7` → `Vitest 5` → `bun run build`.
2. **`docker`:** multi-stage сборка `api` и `web` с кэшированием слоёв GitHub Actions и публикацией версионированных образов (`:latest` и `:<git-sha>`) в **GitHub Container Registry (`ghcr.io`)**.
3. **`deploy`:** автоматическая выкатка на production VPS при пуше в `main` с сериализованной очередью (`concurrency: production-deploy`), идемпотентным обновлением контейнеров, прогоном миграций и обязательным post-deploy smoke-тестом `/api/v1/system/health`.

<img src="assets/icon.svg" width="64" height="64" alt="">

# Platform Monorepo

Модульный монорепозиторий платформы (**Bun + TypeScript 7 + Hono 5 + Drizzle ORM + PostgreSQL/pgvector + Redis 7 + React 19 + Vite 8 + Tailwind CSS v4 + Prometheus/Grafana**).

- **Production стенд:** [https://sad31dasd13esd.boxes-app.site](https://sad31dasd13esd.boxes-app.site) _(OpenAPI Docs: `/api/docs`, Grafana: `/grafana/`)_
- Описание бизнес-кейса: [docs/case.md](docs/case.md)
- Архитектура, стек и CI/CD (для тех-чека): [docs/architecture.md](docs/architecture.md)
- Навигация для AI-агентов и разработки: [AGENTS.md](AGENTS.md)

## Быстрый старт (разработка)

```bash
cp .env.example .env
bun install
bun run dev
```

- **Frontend (Vite 8):** `http://localhost:5173`
- **Backend API (Hono 5):** `http://localhost:3000/api/v1/system/health`
- **OpenAPI 3.1 / Scalar UI:** `http://localhost:3000/api/docs`

## Запуск локального контура в Docker (PostgreSQL `pgvector` + Redis + Migrator + API + Web)

```bash
docker compose up -d --build
# С локальным стеком мониторинга (Prometheus :9090 + Grafana :3001):
docker compose --profile monitoring up -d --build
```

После старта приложение и проксируемый `/api` доступны на `http://localhost:8080`.

## Проверки качества (локально и в CI)

| Команда                | Назначение                                                               |
| ---------------------- | ------------------------------------------------------------------------ |
| `bun run check`        | Полный прогон: форматирование, линтер, границы модулей, `tsc` и `vitest` |
| `bun run check:fix`    | Автоформатирование и сортировка импортов через `Biome`                   |
| `bun run check:arch`   | Проверка изоляции импортов между вертикальными модулями                  |
| `bun run typecheck`    | Строгая проверка типов `TypeScript 7` во всех пакетах                    |
| `bun run test`         | Запуск тестов API и UI (`Vitest 5`)                                      |
| `bun run db:generate`  | Генерация SQL-миграций `Drizzle` из `src/modules/**/*.schema.ts`         |
| `bun run db:bootstrap` | Накатка миграций `pgvector`/таблиц и идемпотентный seed                  |
| `bun run build`        | Production-сборка всех приложений                                        |

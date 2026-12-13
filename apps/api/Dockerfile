# syntax=docker/dockerfile:1

# --- Stage 1: Bundle both runtime entrypoints into self-contained files ---
FROM oven/bun:1.4.5-slim AS build
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN bun install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
RUN bun build apps/api/src/index.ts --outfile apps/api/dist/index.js --target bun \
 && bun build apps/api/src/core/migrate-and-seed.ts --outfile apps/api/dist/core/migrate-and-seed.js --target bun

# --- Stage 2: Compact non-root production runtime (bundles only, zero node_modules) ---
FROM oven/bun:1.4.5-slim AS release
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --chown=bun:bun package.json ./package.json
COPY --chown=bun:bun apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=bun:bun /app/apps/api/dist ./apps/api/dist
COPY --chown=bun:bun apps/api/drizzle ./apps/api/drizzle

# Thin compatibility entrypoints keep docker-compose.prod.yml commands unchanged:
#   api:      bun run --cwd apps/api dist/index.js
#   migrator: bun run --cwd apps/api src/core/migrate-and-seed.ts
# The migrator wrapper must invoke the exported function (the bundle's import.meta.main
# guard is false when imported), so the SQL migrations are actually applied.
RUN mkdir -p apps/api/src/core \
 && printf '%s\n' "await import('../dist/index.js');" "export {};" > apps/api/src/index.ts \
 && printf '%s\n' "import { runMigrateAndSeed } from '../../dist/core/migrate-and-seed.js';" "await runMigrateAndSeed();" "export {};" > apps/api/src/core/migrate-and-seed.ts \
 && chown -R bun:bun apps/api/src

USER bun
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD bun -e "fetch('http://127.0.0.1:3000/api/v1/system/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["bun", "run", "--cwd", "apps/api", "dist/index.js"]

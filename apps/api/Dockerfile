# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS base
RUN npm install -g bun@1.4.5 && npm cache clean --force
WORKDIR /app

# --- Stage 1: Install workspace dependencies with layer caching ---
FROM base AS deps
COPY package.json bun.lock tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN bun install --frozen-lockfile

# --- Stage 2: Hardened non-root production runtime ---
FROM base AS release
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --chown=node:node package.json tsconfig.base.json ./
COPY --chown=node:node packages/shared ./packages/shared
COPY --chown=node:node apps/api ./apps/api
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=deps --chown=node:node /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=deps --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules

USER node
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD bun -e "fetch('http://127.0.0.1:3000/api/v1/system/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["bun", "run", "--cwd", "apps/api", "src/index.ts"]

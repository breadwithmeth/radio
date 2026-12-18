# ---------- сборка ----------
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app

# сначала только манифесты — слой с зависимостями кэшируется
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/admin/package.json apps/admin/
COPY apps/player/package.json apps/player/
# плеер (Electron) в образ не ставим
RUN pnpm install --frozen-lockfile --filter "@radio/server..." --filter "@radio/admin..."

COPY packages/core packages/core
COPY apps/server apps/server
COPY apps/admin apps/admin
RUN pnpm --filter @radio/server exec prisma generate \
 && pnpm --filter @radio/admin exec vite build

# ---------- запуск ----------
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app /app
RUN rm -rf /app/apps/player

ENV NODE_ENV=production \
    PORT=4000 \
    STORAGE_DIR=/data/storage \
    ADMIN_DIST=/app/apps/admin/dist
WORKDIR /app/apps/server
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://localhost:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# миграции БД применяются при каждом старте (безопасно: только новые)
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node_modules/.bin/tsx src/index.ts"]

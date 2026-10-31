FROM node:22-slim AS build

# Context = repo root (lihat docker-compose.yml).
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --include-workspace-root

COPY tsconfig.base.json ./
COPY apps/server ./apps/server

WORKDIR /app/apps/server
RUN npx tsc

FROM node:22-slim
# Dependensi dihoist ke root node_modules (npm workspace); paket khusus server ada di apps/server/node_modules.
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
# drizzle-orm/libsql (hoisted di root) mengimpor @libsql/client & libsql lewat resolusi Node dari root.
COPY --from=build /app/apps/server/node_modules/@libsql ./node_modules/@libsql
COPY --from=build /app/apps/server/node_modules/libsql ./node_modules/libsql
COPY --from=build /app/apps/server/node_modules/detect-libc ./node_modules/detect-libc
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/server/package.json ./apps/server/package.json
EXPOSE 4000
CMD ["node", "apps/server/dist/app.js"]

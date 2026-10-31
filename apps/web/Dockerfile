FROM node:22-slim AS build

# Context = repo root (lihat docker-compose.yml): lockfile workspace ikut agar versi terkunci.
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
RUN npm ci --workspace=@docksense/web --include-workspace-root

COPY tsconfig.base.json ./
COPY apps/web ./apps/web
WORKDIR /app/apps/web
ARG VITE_API_URL=http://127.0.0.1:4000
ENV VITE_API_URL=$VITE_API_URL
RUN npx tsc -b && npx vite build

FROM nginx:alpine
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
RUN printf 'server {\n  listen 80;\n  root /usr/share/nginx/html;\n  index index.html;\n  location / { try_files $uri $uri/ /index.html; }\n}\n' > /etc/nginx/conf.d/default.conf
EXPOSE 80

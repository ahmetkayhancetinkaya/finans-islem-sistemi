# syntax=docker/dockerfile:1
# Çok aşamalı (multi-stage) build: son imajda kaynak kod, TypeScript derleyicisi ve
# test araçları bulunmaz; sadece derlenmiş kod ve üretim bağımlılıkları olur.

# ---------------------------------------------------------------- 1) bağımlılıklar
FROM node:22-alpine AS deps
WORKDIR /app
# Prisma sorgu motoru OpenSSL'e ihtiyaç duyar
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
# postinstall adımı (prisma generate) şemaya ihtiyaç duyar
COPY prisma ./prisma
RUN npm ci

# ---------------------------------------------------------------- 2) derleme
FROM deps AS build
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
# Derleme sonrası istek akışı paneli için kod indeksi üretilir (scripts/build-code-index.ts)
COPY scripts ./scripts
RUN npm run build \
 && npm prune --omit=dev

# ---------------------------------------------------------------- 3) çalışma imajı
FROM node:22-alpine AS runtime
RUN apk add --no-cache openssl
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app

COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/prisma ./prisma

# Uygulama root yerine yetkisiz kullanıcıyla çalışır
USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/v1/health" > /dev/null || exit 1

# Bekleyen migration'lar uygulanır, SEED_DEMO_DATA=true ise demo verisi eklenir (zaten varsa atlanır),
# ardından API başlar.
# (Prisma, eşzamanlı başlayan birden fazla kopyada migration'ı advisory lock ile tek sefer çalıştırır.)
CMD ["sh", "-c", "npx prisma migrate deploy && if [ \"$SEED_DEMO_DATA\" = \"true\" ]; then node dist/database/seed; fi && node dist/main"]

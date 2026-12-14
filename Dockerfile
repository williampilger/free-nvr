# ─────────────────────────────────────────────────────────────────────────────
# Free NVR - imagem do monorepo. Dois alvos, mesma base e mesmo build:
#   web : gateway.mjs (porta pública, confere o login do ao vivo) + Next.js standalone (telas e API)
#   app : recorder (ffmpeg: gravação, movimento, limpeza, backup automático), `init` (migrations + go2rtc.yaml)
#         e os scripts de usuário (npm run nvr:user)
# O go2rtc (motor de vídeo) usa a imagem oficial dele (docker-compose.yml).
#
# by: will.i.am | github.com/williampilger | 2026.12.14
# ⚠️ Nenhum segredo entra na imagem: o .env fica fora (.dockerignore) e chega pelo env_file do compose.
# ─────────────────────────────────────────────────────────────────────────────

FROM node:22-slim AS base
# openssl: schema engine do Prisma (migrate) | tzdata: TZ do .env | util-linux: setpriv (entrypoint)
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates tzdata util-linux \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    HOME=/tmp \
    NVR_DATA_DIR=/data \
    NVR_RECORDINGS_DIR=/recordings \
    NVR_BACKUPS_DIR=/backups
COPY docker/entrypoint.sh /usr/local/bin/nvr-entrypoint
RUN chmod 755 /usr/local/bin/nvr-entrypoint
ENTRYPOINT ["nvr-entrypoint"]

# ─── Dependências (cache: só refaz quando algum package.json/lock muda) ─────
FROM base AS deps
# compiladores: só para quando não houver binário pronto do better-sqlite3 (ex.: alguma placa ARM)
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/recorder/package.json apps/recorder/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN npm ci

# ─── Build ──────────────────────────────────────────────────────────────────
FROM deps AS build
COPY . .
# o `next build` carrega o Prisma Client ao coletar as páginas: aponta o banco para uma pasta descartável
RUN NVR_DATA_DIR=/tmp/build-data npm run build && rm -rf /tmp/build-data

# ─── app: recorder / init / scripts (código-fonte + node_modules + ffmpeg) ──
FROM base AS app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/recorder ./apps/recorder
WORKDIR /app/apps/recorder
CMD ["node", "--import", "tsx", "src/index.ts"]

# ─── web: só o standalone + o gateway ───────────────────────────────────────
FROM base AS web
ENV NODE_ENV=production
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
COPY --from=build /app/apps/web/gateway.mjs ./gateway.mjs
CMD ["node", "gateway.mjs"]

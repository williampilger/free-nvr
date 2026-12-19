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
# onnxruntime-node (IA): sem baixar os binários de GPU no install, e só o da plataforma da imagem (o pacote traz
# Windows, macOS e Linux: ~300 MB a menos)
ENV ONNXRUNTIME_NODE_INSTALL=skip
RUN npm ci \
    && node -e "const fs=require('fs'),d='node_modules/onnxruntime-node/bin/napi-v6',k=process.platform+'/'+process.arch;if(fs.existsSync(d))for(const o of fs.readdirSync(d))for(const a of fs.readdirSync(d+'/'+o))if(o+'/'+a!==k)fs.rmSync(d+'/'+o+'/'+a,{recursive:true})"

# ─── Modelo da IA (baixado da release oficial e conferido pelo sha256 do models.json) ──
FROM base AS model
COPY apps/recorder/models.json /m/models.json
COPY apps/recorder/scripts/fetch-model.mjs /m/scripts/fetch-model.mjs
RUN node /m/scripts/fetch-model.mjs /m/models

# ─── Código + Prisma Client (o `app` sai daqui: não depende do build do Next) ─
FROM deps AS source
COPY . .
RUN npm run db:generate

# ─── Build do Next (só para o `web`) ────────────────────────────────────────
FROM source AS build
# caminho no domínio (ex. /cameras): o Next embute nas páginas, por isso é do build (vem do .env pelo compose)
ARG NVR_BASE_PATH=""
ENV NVR_BASE_PATH=$NVR_BASE_PATH
# o `next build` carrega o Prisma Client ao coletar as páginas: aponta o banco para uma pasta descartável
RUN NVR_DATA_DIR=/tmp/build-data npm run build --workspace=apps/web && rm -rf /tmp/build-data

# ─── app: recorder / init / scripts (código-fonte + node_modules + ffmpeg) ──
FROM base AS app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
COPY --from=source /app/package.json /app/package-lock.json ./
COPY --from=source /app/node_modules ./node_modules
COPY --from=source /app/packages ./packages
COPY --from=source /app/apps/recorder ./apps/recorder
COPY --from=model /m/models ./apps/recorder/models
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

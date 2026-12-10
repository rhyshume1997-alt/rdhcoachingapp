# RDH Coaching app: one small image that runs the Next.js server (standalone output).
# Built on the homelab with `docker compose build` (see deploy/homelab/README.md).

FROM node:22-alpine AS deps
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-alpine AS build
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /src/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 RDH_MODE=live MEDIA_DIR=/data/media
# ffmpeg re-encodes Rhys's exercise clips (silent H.264, metadata stripped)
RUN apk add --no-cache ffmpeg && addgroup -S rdh && adduser -S rdh -G rdh && mkdir -p /data/media && chown -R rdh:rdh /data
COPY --from=build --chown=rdh:rdh /src/.next/standalone ./
COPY --from=build --chown=rdh:rdh /src/.next/static ./.next/static
COPY --from=build --chown=rdh:rdh /src/public ./public
COPY --from=build --chown=rdh:rdh /src/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=build --chown=rdh:rdh /src/db ./db
USER rdh
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
# migrations first (they're checksummed and locked, so a restart is safe), then the server
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node server.js"]

# syntax=docker/dockerfile:1
# LabPal: multi-stage build for linux/amd64 and linux/arm64.
# Exact Node release (same as .nvmrc, which CI uses) pinned by digest: rebuilds are reproducible
# and a moved tag cannot swap the base. Update both together.
ARG NODE_IMAGE=node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

FROM ${NODE_IMAGE} AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

# Dependencies. Toolchain only for the rare case better-sqlite3 has no prebuilt binary.
FROM base AS deps
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

# Runtime: standalone server only (no pnpm, no dev dependencies).
FROM ${NODE_IMAGE} AS runner
RUN apt-get update \
 && apt-get install -y --no-install-recommends iputils-ping ca-certificates tini \
 && rm -rf /var/lib/apt/lists/* \
 && (command -v setcap >/dev/null && setcap -r /usr/bin/ping || true) \
 && install -m 0755 /usr/bin/ping /usr/bin/ping.tmp \
 && mv /usr/bin/ping.tmp /usr/bin/ping \
 && groupadd --system labpal && useradd --system --gid labpal --home /app labpal \
 && mkdir -p /data && chown labpal:labpal /data
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data
COPY --from=build --chown=labpal:labpal /app/.next/standalone ./
COPY --from=build --chown=labpal:labpal /app/.next/static ./.next/static
COPY --from=build --chown=labpal:labpal /app/public ./public
COPY --from=build --chown=labpal:labpal /app/drizzle ./drizzle
COPY --from=build --chown=labpal:labpal /app/scripts/peer.mjs ./peer.mjs
USER labpal
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
# peer.mjs pins the client address for rate limiting (see SECURITY.md).
CMD ["node", "--import", "./peer.mjs", "server.js"]

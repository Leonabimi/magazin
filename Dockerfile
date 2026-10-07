# One image for the whole product: the API serves the built web app at / and
# itself at /api. Data lives in /data (mount a volume there).
#
#   docker build -t magazin .
#   docker run -p 3001:3001 -v magazin-data:/data \
#     -e JWT_SECRET="$(openssl rand -base64 48)" magazin

# ── 1. Web app ────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js tsconfig*.json ./
COPY public ./public
COPY src ./src
ARG VITE_DEMO=0
ENV VITE_DEMO=$VITE_DEMO
RUN npm run build

# ── 2. API dependencies (better-sqlite3 needs a native build fallback) ───
FROM node:24-bookworm-slim AS api-deps
WORKDIR /app/backend
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

# ── 3. Runtime ────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3001 HOST=0.0.0.0 DATABASE_PATH=/data/magazin.db BACKUP_DIR=/data/backups DB_VIEWER=off
WORKDIR /app/backend
COPY --from=api-deps /app/backend/node_modules ./node_modules
COPY backend/package.json ./
COPY backend/src ./src
COPY --from=web /app/dist /app/dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.ts"]

# ---------- build ----------
FROM node:22-alpine AS build
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --legacy-peer-deps
COPY backend/tsconfig.json ./
COPY backend/src ./src
COPY backend/scripts ./scripts
COPY shared ./shared
RUN npx nest build

# ---------- runtime ----------
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# dist layout is flat in this container (no tests/ dir => no src/ nesting)
ENV MIGRATIONS_DIR=/app/drizzle
RUN apk add --no-cache font-dejavu
COPY --chown=node:node backend/package.json backend/package-lock.json ./
RUN npm ci --legacy-peer-deps --omit=dev && npm cache clean --force \
  && mkdir -p /app/logs && chown -R node:node /app
COPY --chown=node:node --from=build /app/dist ./dist
COPY --chown=node:node backend/drizzle ./drizzle
COPY --chown=node:node backend/assets ./assets
USER node
EXPOSE 3000
# Run migrations and idempotent production bootstrap on startup (no demo data):
CMD ["sh", "-c", "test -f dist/src/main.js && n=src || n=; node dist/${n:+src/}run-migrate.js && node dist/${n:+src/}db/bootstrap.js && node dist/${n:+src/}main.js"]

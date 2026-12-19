# ── Build stage ───────────────────────────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsup.config.ts tsconfig.json tasks.json ./
COPY src/ src/
RUN npm run build

# ── Run stage ─────────────────────────────────────────────────────────
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist/ dist/
# The stdio task resource and CLI resolve this file next to dist/.
COPY --from=build /app/tasks.json ./
RUN node dist/server.js --guide --json > /dev/null

EXPOSE 3000
CMD ["node", "dist/http-server.js"]

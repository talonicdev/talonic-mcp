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
# The CLI resolves the task index and the weekly CSV files next to dist/.
COPY --from=build /app/tasks.json ./
COPY examples/replay-check/weekly.md examples/replay-check/invoiced.csv examples/replay-check/approved.csv examples/replay-check/revised.csv ./examples/replay-check/
RUN node dist/server.js --guide --json > /dev/null

EXPOSE 3000
CMD ["node", "dist/http-server.js"]

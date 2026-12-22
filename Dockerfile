# ── Build stage ───────────────────────────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsup.config.ts tsconfig.json tasks.json ./
# The sample imports the fictional invoice manifest when TypeScript builds.
COPY examples/supplier-spend/task.json ./examples/supplier-spend/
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
# The public /sample endpoint reads the fictional invoices.
COPY examples/supplier-spend/april.pdf examples/supplier-spend/april.csv examples/supplier-spend/may.pdf examples/supplier-spend/may.csv ./examples/supplier-spend/
RUN node dist/server.js --guide --json > /dev/null && node dist/server.js try database-query > /dev/null

EXPOSE 3000
CMD ["node", "dist/http-server.js"]

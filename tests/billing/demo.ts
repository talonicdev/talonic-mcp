// Local synthetic proof. Never serves a workspace or accepts credentials.
import { createServer } from "node:http"
import { readFileSync } from "node:fs"
import { fixture, definition, approved } from "./fixture"
import { ApiHttpError } from "../../src/tools/_shared"
import { review } from "./replay"
import { proof } from "./responder"

async function main() {
  const html = readFileSync(process.argv[2]!, "utf8")
  const { http } = await proof()
  const app = await fixture()
  const restricted = await fixture()
  restricted.deny()
  const original = app.tables[0]!.rows.find((r) => r.service_ref === "FX-101842")!
  const amount = original.charged_net_gbp!
  const origin = "http://127.0.0.1:53472"
  createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store")
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    )
    if (
      req.headers.host !== origin.slice(7) ||
      (req.method === "POST" && req.headers.origin !== origin)
    ) {
      res.writeHead(403).end()
      return
    }
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html)
      return
    }
    if (req.url === "/agents/questions") {
      http(req, res)
      return
    }
    if (
      req.method !== "POST" ||
      !["/read", "/correct", "/restricted", "/reset"].includes(req.url ?? "")
    ) {
      res.writeHead(404).end()
      return
    }
    const denied = req.url === "/restricted"
    if (req.url === "/correct") original.charged_net_gbp = "70.00"
    if (req.url === "/reset") original.charged_net_gbp = amount
    try {
      const result = await review(denied ? restricted.registry : app.registry, definition, approved)
      if (denied) throw Error()
      const exceptions = result.evidence.filter((r) => r.state === "different_amount")
      res.writeHead(200, { "content-type": "application/json" }).end(
        JSON.stringify({
          exceptions,
          counts: result.counts,
          totals: result.comparison.amounts!.totals,
          at: result.checked_at,
        }),
      )
    } catch (error) {
      res.writeHead(error instanceof ApiHttpError && error.status === 403 ? 403 : 503).end()
    }
  }).listen(53472, "127.0.0.1")
}
void main()

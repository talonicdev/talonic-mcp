import { createHmac, randomBytes } from "node:crypto"
import type { RequestListener } from "node:http"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { publishedEvidence, task } from "./task"

const input = z.strictObject({
  request_id: z
    .string()
    .regex(/^[0-9]{1,13}:[0-9a-f-]{36}$/)
    .describe("UTC milliseconds followed by a colon and a fresh UUID"),
  question: z.string().min(1).max(2048).optional(),
  task: z.literal(task.id).optional(),
  version: z.literal(1).optional(),
  continuation: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  follow_up: z.boolean().optional(),
})
const stop = (status: string) => ({ status, help: task.url })
type Session = { expires: number; used: number }
type Receipt = { session: string; hash: string; answer: number; remaining: number }

// Isolated, single-process staging proof only. No listener in the shipped package.
// One local source bucket. A shared edge limiter is required before public serving.
export async function proof(now = Date.now) {
  const evidence = await publishedEvidence()
  const key = randomBytes(32)
  const hash = (s: string) => createHmac("sha256", key).update(s).digest("hex")
  const sessions = new Map<string, Session>()
  const requests = new Map<string, Receipt>()
  let day = -1,
    minute = -1,
    starts = 0,
    minuteCount = 0,
    dayCount = 0
  function render(r: Receipt) {
    return {
      ...evidence.render(r.answer),
      remaining: r.remaining,
      continuation: r.session,
      expires: sessions.get(r.session)!.expires,
    }
  }
  // No await inside reservation. Both transports use this same closure.
  function answer(raw: unknown) {
    const p = input.safeParse(raw)
    if (!p.success) return stop("invalid")
    const { request_id, question, task: id, continuation, follow_up, version } = p.data
    if (
      !!id === !!question ||
      (question && (Buffer.byteLength(question) > 2048 || !/^[a-zA-Z ,.?'!-]+$/.test(question)))
    )
      return stop("invalid")
    if (follow_up && !continuation) return stop("continuation_required")
    const t = now()
    for (const [k, s] of sessions) if (s.expires <= t) sessions.delete(k)
    for (const [k, r] of requests) if (!sessions.has(r.session)) requests.delete(k)
    const rid = hash(request_id),
      fingerprint = hash(JSON.stringify([question, id, version, continuation, follow_up]))
    const old = requests.get(rid)
    if (old) return old.hash === fingerprint ? render(old) : stop("conflict")
    // A replay after eviction must never mint another session from the same ID.
    const issued = Number(request_id.split(":")[0])
    if (!continuation && (issued > t || t - issued >= 60000)) return stop("expired")
    const existing = continuation ? sessions.get(continuation) : undefined
    if (continuation && !existing) return stop("expired")
    if (existing && existing.used >= 3) return stop("exhausted")
    if (Math.floor(t / 60000) !== minute) {
      minute = Math.floor(t / 60000)
      starts = minuteCount = 0
    }
    if (Math.floor(t / 86400000) !== day) {
      day = Math.floor(t / 86400000)
      dayCount = 0
    }
    if ((!existing && starts >= 5) || minuteCount >= 300 || dayCount >= 3000) return stop("limited")
    const token = continuation ?? randomBytes(32).toString("hex")
    const session = existing ?? { expires: t + 600000, used: 0 }
    if (!existing) starts++
    minuteCount++
    dayCount++
    session.used++
    sessions.set(token, session)
    const r = {
      session: token,
      hash: fingerprint,
      answer: evidence.select(question ?? task.question),
      remaining: 3 - session.used,
    }
    requests.set(rid, r)
    return render(r)
  }
  const mcp = new McpServer({ name: "billing-proof", version: "1.0.0" })
  mcp.registerTool(
    "talonic_public_answer",
    {
      description: "Ask about the public synthetic billing example. Never include private data.",
      inputSchema: input,
    },
    async (args) => {
      const result = answer(args)
      return {
        isError: !("answer" in result),
        content: [{ type: "text", text: JSON.stringify(result) }],
      }
    },
  )
  const http: RequestListener = async (req, res) => {
    const send = (status: number, result: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
      res.end(JSON.stringify(result))
    }
    if (
      req.url !== "/agents/questions" ||
      req.method !== "POST" ||
      req.headers.authorization ||
      req.headers.cookie ||
      req.headers["content-type"] !== "application/json"
    )
      return send(400, stop("invalid"))
    try {
      let body = Buffer.alloc(0)
      for await (const b of req) {
        if (body.length + b.length > 4096) return send(413, stop("invalid"))
        body = Buffer.concat([body, b])
      }
      const result = answer(JSON.parse(body.toString()))
      send("answer" in result ? 200 : result.status === "limited" ? 429 : 400, result)
    } catch {
      send(400, stop("invalid"))
    }
  }
  return { http, mcp }
}

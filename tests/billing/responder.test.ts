import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import { once } from "node:events"
import { it, expect } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { proof } from "./responder"
import { task } from "./task"

interface Reply {
  status: string
  remaining?: number
  continuation?: string
  expires?: number
  answer?: string
  citations?: { table: string; records: string[] }[]
}
async function open() {
  let t = 1000
  const { http, mcp } = await proof(() => t)
  const server = createServer(http).listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw Error()
  const url = "http://127.0.0.1:" + address.port + "/agents/questions"
  const client = new Client({ name: "isolated-reader", version: "1" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await mcp.connect(b)
  await client.connect(a)
  return {
    advance: (ms: number) => {
      t += ms
    },
    post: async (body: unknown) =>
      (
        await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      ).json() as Promise<Reply>,
    tool: async (args: Record<string, unknown>) => {
      const result = await client.callTool({ name: "talonic_public_answer", arguments: args })
      return JSON.parse((result.content as { text: string }[])[0]!.text)
    },
    close: async () => {
      server.close()
      server.closeAllConnections()
      await client.close()
      await mcp.close()
    },
  }
}
const ask = (question: string, continuation?: string) => ({
  request_id: "1000:" + randomUUID(),
  question,
  ...(continuation ? { continuation, follow_up: true } : {}),
})
it("returns public row evidence, refuses payment, then stops across HTTP and MCP", async () => {
  const p = await open()
  try {
    const start = ask(task.question)
    const a = await p.post(start)
    expect(a.remaining).toBe(2)
    expect(a.answer).toContain("FX-101842")
    expect(a.citations?.map((c) => [c.table, c.records])).toEqual([
      ["Maintenance/jobs", ["3", "65"]],
      ["Maintenance/issues", ["3", "70"]],
    ])
    expect(await p.tool(start)).toEqual(a)
    expect((await p.tool({ ...start, question: "Were the bills paid?" })).status).toBe("conflict")
    const b = await p.tool(ask("Which amount is billed?", a.continuation))
    expect(b.answer).toContain("InvoiceAmountNet")
    const c = await p.post(ask("Did we overpay?", a.continuation))
    expect(c).toMatchObject({ status: "unsupported", remaining: 0, expires: a.expires })
    expect(await p.tool(ask(task.question, a.continuation))).toEqual({
      status: "exhausted",
      help: task.url,
    })
    p.advance(600000)
    expect((await p.post(start)).status).toBe("expired")
    expect((await p.post(ask(task.question, a.continuation))).status).toBe("expired")
  } finally {
    await p.close()
  }
})
it("binds concurrent initials once and admits only two more distinct answers in a burst of 100", async () => {
  const p = await open()
  try {
    const mix = (args: Record<string, unknown>, i: number) => (i % 2 ? p.post(args) : p.tool(args))
    const start = { task: task.id, request_id: "1000:" + randomUUID() }
    const first = await Promise.all(Array.from({ length: 10 }, (_, i) => mix(start, i)))
    expect(new Set(first.map((r) => r.continuation)).size).toBe(1)
    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) => mix(ask("What else?", first[0].continuation), i)),
    )
    expect(results.filter((r) => r.status === "unknown")).toHaveLength(2)
    expect(results.filter((r) => r.status === "exhausted" && !r.answer)).toHaveLength(98)
  } finally {
    await p.close()
  }
})
it("rejects private payloads, stale versions, unbound followups and excess sessions", async () => {
  const p = await open()
  try {
    for (const body of [
      ask("Contact x@example.org"),
      { ...ask("Hi"), version: 2 },
      { ...ask("Hi"), file: "secret" },
      ask("a".repeat(2049)),
    ]) {
      expect((await p.post(body)).status).toBe("invalid")
    }
    expect((await p.post({ ...ask("Hi"), follow_up: true })).status).toBe("continuation_required")
    for (let i = 0; i < 5; i++) expect((await p.tool(ask("What else?"))).remaining).toBe(2)
    expect((await p.post(ask(task.question))).status).toBe("limited")
    p.advance(59000)
    expect((await p.post(ask(task.question))).remaining).toBe(2)
  } finally {
    await p.close()
  }
})

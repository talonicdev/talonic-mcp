import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { createRequestHandler } from "../../src/http-server"
import { offlineAccess } from "../fixtures/http-access"
import { expect, it, vi } from "vitest"
import { MCP_CLIENTS } from "../../src/content/sections/connect"

it("offers an optional first check after confirmation without promising tool access", () => {
  const panel = MCP_CLIENTS.find((client) => client.id === "chatgpt")
  const text = JSON.stringify(panel?.blocks)
  expect(text).toContain("Once ChatGPT confirms the connection")
  expect(text).toContain("/agents#first-question")
  expect(text).toMatch(/whole workspace.*talonic_ingest_queue_status.*files you cannot open/)
  expect(text).toContain("/agents#connection-help")
  expect(text).not.toMatch(/every tool|latest invoice|talonic_ask/)
})

it("lists the check conditionally for ChatGPT and reports only a successful read", async () => {
  let available = false
  let denied = false
  const send = fetch
  const calls: string[] = []
  const server = createServer(
    createRequestHandler({
      ...offlineAccess,
      operationsAccess: async () => (available ? ["ingest"] : []),
    }),
  )
  const tool = "talonic_ingest_queue_status"
  const queue = "/v1/extract/queue-status"
  const report = "/v1/mcp/outcomes"
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  try {
    vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit) => {
      const path = new URL(input).pathname
      calls.push(init.method + " " + path)
      if (path === report) return Response.json({ ok: true })
      if (path !== queue) return Response.json({}, { status: 404 })
      return denied
        ? Response.json({ error: "denied" }, { status: 403 })
        : Response.json({ completed: 0, error: 0, total: 0 })
    })
    const { port } = server.address() as AddressInfo
    const rpc = async (method: string, params = {}) => {
      const response = await send(`http://127.0.0.1:${port}/mcp`, {
        method: "POST",
        headers: {
          Authorization: "Bearer tlnc_test",
          "User-Agent": "ChatGPT",
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      })
      expect(response.status).toBe(200)
      return response.text()
    }
    const limited = await rpc("tools/list")
    expect(limited).not.toContain(tool)
    expect(limited).not.toContain("talonic_invoke_agent_tool")
    available = true
    const listed = await rpc("tools/list")
    expect(listed).toContain(tool)
    expect(listed).toContain("files the reader may not be able to open")
    expect(listed).toContain("authorized reader approves sharing workspace totals")
    expect(listed).toContain(
      "error count includes partial_errors (documents with some extracted fields)",
    )
    expect(listed).toContain("unlisted remainder is unknown")
    expect(calls).toEqual([])
    const args = { name: tool, arguments: {} }
    expect(await rpc("tools/call", args)).toContain("completed")
    expect(calls).toEqual(["GET " + queue, "POST " + report])
    calls.length = 0
    denied = true
    expect(await rpc("tools/call", args)).toContain('"isError":true')
    expect(calls).toEqual(["GET " + queue])
  } finally {
    vi.unstubAllGlobals()
    server.closeAllConnections()
    await new Promise<void>((done) => server.close(() => done()))
  }
})

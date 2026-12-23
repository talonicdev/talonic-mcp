import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createServer } from "../../src/server-factory"

const waiting = {
  status: "waiting",
  workspace_id: "00000000-0000-4000-8000-000000000001",
  waiting_since: "2026-12-23T12:00:00Z",
  opened_at: null,
  notice: null,
  check_again_seconds: 300,
  next: "Check again later.",
}
const get = "talonic_get_access"
const ask = "talonic_ask_for_access"
const endpoint = "https://api.example.test/v1/account/access"
const destination = "https://example.org/notify"
const request = vi.fn<typeof fetch>()
let client: Client
let server: ReturnType<typeof createServer>

beforeEach(async () => {
  request.mockReset()
  vi.stubGlobal("fetch", request)
  server = createServer({ apiKey: "tlnc_test", baseUrl: "https://api.example.test" })
  client = new Client({ name: "test-agent", version: "1" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await client.close()
  await server.close()
})

describe("Waitlisted agents", () => {
  it("offers both operations before the workspace can use any optional tool", async () => {
    const { tools } = await client.listTools()
    expect(tools.find((t) => t.name === get)?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    })
    expect(tools.find((t) => t.name === ask)?.annotations).toMatchObject({
      readOnlyHint: false,
      openWorldHint: true,
    })
    expect(request).not.toHaveBeenCalled()
  })

  it("checks once with the current key and preserves nullable fields", async () => {
    request.mockResolvedValueOnce(Response.json(waiting))
    const result = await client.callTool({ name: get, arguments: {} })
    expect(result.structuredContent).toEqual(waiting)
    expect(request).toHaveBeenCalledTimes(1)
    const [url, init] = request.mock.calls[0]!
    expect(String(url)).toBe(endpoint)
    expect(init?.method).toBe("GET")
    expect(init?.body).toBeUndefined()
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer tlnc_test")
  })

  it.each([{}, { callback_url: destination }, { callback_url: null }])(
    "preserves the exact callback choice %j",
    async (args) => {
      const notice = { asked_at: waiting.waiting_since, callback: "waiting" }
      request.mockResolvedValueOnce(
        Response.json({ ...waiting, notice, callback_url: destination }),
      )
      const result = await client.callTool({ name: ask, arguments: args })
      expect(result.structuredContent).toEqual({ ...waiting, notice })
      expect(JSON.stringify(result)).not.toContain(destination)
      expect(request).toHaveBeenCalledTimes(1)
      const [url, init] = request.mock.calls[0]!
      expect(String(url)).toBe(endpoint)
      expect(init?.method).toBe("POST")
      expect(JSON.parse(String(init?.body))).toEqual(args)
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer tlnc_test")
    },
  )

  it("reports an open workspace without another poll or callback", async () => {
    const opened = {
      ...waiting,
      status: "open",
      opened_at: "2026-12-23T13:00:00Z",
      check_again_seconds: null,
      notice: { asked_at: waiting.waiting_since, callback: "sent" },
      next: "The same key works.",
    }
    request.mockResolvedValueOnce(Response.json(opened))
    expect((await client.callTool({ name: get, arguments: {} })).structuredContent).toEqual(opened)
    expect(request).toHaveBeenCalledTimes(1)
  })
  it.each([
    "http://example.org",
    "https://name@example.org",
    "invalid",
    destination + "x".repeat(2048),
  ])("rejects invalid addresses before sending", async (callback_url) => {
    const res = await client.callTool({ name: ask, arguments: { callback_url } })
    expect(res.isError).toBe(true)
    expect(request).not.toHaveBeenCalled()
  })
  it.each([400, 403, 404, 503])(
    "keeps HTTP %i errors separate from access status and hides echoed URLs",
    async (status) => {
      request.mockResolvedValueOnce(Response.json({ message: destination }, { status }))
      const result = await client.callTool({ name: ask, arguments: { callback_url: destination } })
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result)).not.toContain(destination)
      expect(JSON.stringify(result)).toContain(String(status))
    },
  )
  it("never treats a malformed reply as an open workspace", async () => {
    request.mockResolvedValueOnce(Response.json({ status: "open" }))
    const result = await client.callTool({ name: get, arguments: {} })
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toBeUndefined()
  })
})

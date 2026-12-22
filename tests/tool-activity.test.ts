import { afterEach, describe, expect, it, vi } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { createServer } from "../src/server-factory.js"

const baseUrl = "https://api.example.test"
const tool = "talonic_list_fields"
afterEach(() => vi.unstubAllGlobals())

describe("MCP activity", () => {
  it("counts successful browser calls without recording discovery, content or its own reads", async () => {
    const fetch = vi.fn(async (_url: any, _init?: RequestInit) =>
      Response.json({ data: [], pagination: {}, work: [], activity: [] }),
    )
    vi.stubGlobal("fetch", fetch)
    const server = createServer({
      tokenProvider: () => "test",
      baseUrl,
      includeThreadTools: true,
      recordToolActivity: true,
    })
    const [left, right] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: "Browser", version: "1" })
    try {
      await server.connect(left)
      await client.connect(right)
      await client.listTools()
      expect(fetch).not.toHaveBeenCalled()
      const result = await client.callTool({ name: tool, arguments: {} })
      expect(result.isError).not.toBe(true)
      expect(fetch).toHaveBeenCalledTimes(2)
      const [url, options] = fetch.mock.calls[1]
      expect(String(url)).toBe(baseUrl + "/v1/thread/work")
      expect(JSON.parse(String(options?.body))).toEqual({ activity_tool: tool })
      await client.callTool({ name: "talonic_thread_work_read", arguments: { activity: true } })
      expect(fetch).toHaveBeenCalledTimes(3)
      expect(String(fetch.mock.calls[2][0])).toContain("activity=true")
    } finally {
      await client.close()
      await server.close()
    }
  })

  it("counts a success without the personal agent, and sends neither the tool nor a person", async () => {
    const fetch = vi.fn(async (_url: any, _init?: RequestInit) =>
      Response.json({ data: [], pagination: {} }),
    )
    vi.stubGlobal("fetch", fetch)
    const server = createServer({ apiKey: "tlnc_test", baseUrl, recordToolActivity: true }) as any
    expect((await server._registeredTools[tool].handler({}, {})).isError).not.toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
    const [url, options] = fetch.mock.calls[1]
    expect(String(url)).toBe(baseUrl + "/v1/mcp/outcomes")
    expect(options?.body).toBeUndefined()
    await server.close()
  })

  it("does not count failures or fail the original call when reporting is unavailable", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: "no access" }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ data: [], pagination: {} }))
      .mockRejectedValueOnce(new Error("offline"))
    vi.stubGlobal("fetch", fetch)
    const server = createServer({
      apiKey: "tlnc_test",
      baseUrl,
      includeThreadTools: true,
      recordToolActivity: true,
    }) as any
    const handle = server._registeredTools[tool].handler
    expect((await handle({}, {})).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect((await handle({}, {})).isError).not.toBe(true)
    expect(fetch).toHaveBeenCalledTimes(3)
    await server.close()
  })
})

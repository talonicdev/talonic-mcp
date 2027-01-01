import { afterEach, describe, expect, it, vi } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { countToolActivity } from "../src/tool-activity.js"
import { withFetch } from "../src/tools/_http.js"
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

function instrument(request: typeof fetch, getToken = () => "test-token", onRun = () => {}) {
  const result = { content: [{ type: "text", text: "private result" }] }
  const call = vi.fn(async () => {
    onRun()
    return result
  })
  const server = { registerTool: (_name: string, _config: object, handler: typeof call) => handler }
  countToolActivity(server as any, withFetch(getToken, request), baseUrl)
  const run = server.registerTool(tool, {}, call)
  return { run, call, result }
}

describe("Tee activity transport", () => {
  it("returns a successful tool before the report settles, with no replay on timeout", async () => {
    const abort = new AbortController()
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(abort.signal)
    const report = vi.fn(async (_url: any, init?: RequestInit) => {
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("late")))
      })
    })
    try {
      const { run, call, result } = instrument(report)
      expect(await run()).toBe(result)
      expect(timeout).toHaveBeenCalledWith(10000)
      expect(report).toHaveBeenCalledTimes(1)
      expect(report.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ activity_tool: tool }))
      abort.abort()
      await new Promise<void>((done) => setImmediate(done))
      expect(call).toHaveBeenCalledTimes(1)
      expect(report).toHaveBeenCalledTimes(1)
    } finally {
      abort.abort()
      timeout.mockRestore()
    }
  })

  it("skips reporting under a changed or unavailable credential", async () => {
    let credential = "first"
    const report = vi.fn(async () => Response.json({}))
    const rotated = instrument(
      report,
      () => credential,
      () => {
        credential = "second"
      },
    )
    expect(await rotated.run()).toBe(rotated.result)
    const missing = instrument(report, () => {
      throw new Error("no token")
    })
    expect(await missing.run()).toBe(missing.result)
    expect(report).not.toHaveBeenCalled()
  })

  it("limits the requests in flight without keeping a backlog across tools or hosted servers", async () => {
    const release: Array<() => void> = []
    const report = vi.fn(
      () =>
        new Promise<Response>((accept) => {
          release.push(() => accept(Response.json({ noted: true })))
        }),
    )
    const local = instrument(report)
    for (let i = 0; i < 12; i++) expect(await local.run()).toBe(local.result)
    expect(report).toHaveBeenCalledTimes(4)
    for (let i = 0; i < 50; i++) {
      const hosted = instrument(report, () => "synthetic-" + i)
      expect(await hosted.run()).toBe(hosted.result)
    }
    expect(report).toHaveBeenCalledTimes(32)
    for (const done of release.splice(0)) done()
    await new Promise<void>((done) => setImmediate(done))
    expect(report).toHaveBeenCalledTimes(32)
    expect(await local.run()).toBe(local.result)
    expect(report).toHaveBeenCalledTimes(33)
    release.pop()?.()
  })
})

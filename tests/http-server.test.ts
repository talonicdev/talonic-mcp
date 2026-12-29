/**
 * Tests for the Streamable HTTP entry point.
 *
 * Each test spins up the real Node http.Server bound to an ephemeral port,
 * makes real fetch requests, and asserts on the response. We exercise the
 * exported request handler rather than mocking req/res so the assertions
 * cover header / status / streaming behavior end-to-end.
 */

import { offlineAccess } from "./fixtures/http-access"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { createServer as createHttpServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { createRequestHandler, type CreateRequestHandlerOptions } from "../src/http-server"
import { WIDGET_URIS } from "../src/widgets/types"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

interface HarnessServer {
  server: Server
  baseUrl: string
}

async function startHarness(options: CreateRequestHandlerOptions = {}): Promise<HarnessServer> {
  const server = createHttpServer(
    createRequestHandler({
      ...offlineAccess,
      agentTasksAccess: async () => true,
      decisionTasksAccess: async () => true,
      ...options,
    }),
  )
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return { server, baseUrl: `http://127.0.0.1:${port}` }
}

async function stopHarness(h: HarnessServer): Promise<void> {
  const closed = new Promise<void>((resolve, reject) =>
    h.server.close((err) => (err ? reject(err) : resolve())),
  )
  // Node's built-in fetch may retain a keep-alive connection after the
  // response body is consumed. Terminate it so per-test teardown is bounded.
  h.server.closeAllConnections()
  await closed
}

function initializeBody(): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "vitest", version: "0.0.0" },
    },
  })
}

const MCP_HEADERS = {
  Authorization: "Bearer tlnc_test",
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
}

describe("hosted workspace confirmation", () => {
  const send = globalThis.fetch
  let h: HarnessServer
  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await stopHarness(h)
  })
  const post = (method: string, params: unknown = {}) =>
    send(h.baseUrl + "/mcp", {
      method: "POST",
      headers: MCP_HEADERS,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
  const confirm = () =>
    post("tools/call", { name: "talonic_get_account", arguments: { view: "workspace" } })

  it.each([false, true])(
    "skips unrelated probes and preserves activity routing (personal %s)",
    async (personal) => {
      const operationsAccess = vi.fn(async () => [])
      const toolGroupsAccess = vi.fn(async () => [])
      const threadKeyLacksScope = vi.fn(async () => false)
      h = await startHarness({
        operationsAccess,
        toolGroupsAccess,
        threadKeyLacksScope,
        threadAccess: async () => personal,
      })
      const paths: string[] = []
      const bodies: unknown[] = []
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const here = new URL(url)
        paths.push(here.pathname + here.search)
        if (init?.method === "POST") bodies.push(init.body ? JSON.parse(String(init.body)) : null)
        expect(new Headers(init?.headers).has("x-talonic-access-check")).toBe(false)
        return Response.json({
          workspace: { id: "w1", name: "Test company" },
          credits: { balance: 120 },
        })
      })
      const text = await (await confirm()).text()
      expect(text).toContain('"id":"w1"')
      expect(text).not.toContain("credits")
      expect(paths).toEqual([
        "/v1/account?view=workspace",
        personal ? "/v1/thread/work" : "/v1/mcp/outcomes",
      ])
      expect(bodies).toEqual([personal ? { activity_tool: "talonic_get_account" } : null])
      expect(operationsAccess).not.toHaveBeenCalled()
      expect(toolGroupsAccess).not.toHaveBeenCalled()
      expect(threadKeyLacksScope).not.toHaveBeenCalled()
    },
  )

  it.each([false, true])(
    "lists the admitted account exactly once with admin access %s",
    async (admin) => {
      h = await startHarness({ toolGroupsAccess: async () => (admin ? ["admin"] : []) })
      const text = await (await post("tools/list")).text()
      expect(text.match(/"name":"talonic_get_account"/g)).toHaveLength(1)
      expect(text.includes('"name":"talonic_create_api_key"')).toBe(admin)
      expect(text.includes('"name":"talonic_list_api_keys"')).toBe(admin)
    },
  )

  it("does not promote an inconclusive account probe to a successful one", async () => {
    h = await startHarness({ tokenAccepted: undefined })
    vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }))
    expect(await (await post("tools/list")).text()).not.toContain('"name":"talonic_get_account"')
  })

  it("preserves refusals both before and during the tool call", async () => {
    const check = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    h = await startHarness({ tokenAccepted: check })
    const fetcher = vi.fn(async () => new Response("private", { status: 403 }))
    vi.stubGlobal("fetch", fetcher)
    const refused = await confirm()
    expect(refused.status).toBe(401)
    await refused.text()
    expect(fetcher).not.toHaveBeenCalled()
    const text = await (await confirm()).text()
    expect(text).toContain('"isError":true')
    expect(text).toContain("HTTP 403")
    expect(text).not.toContain("private")
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

describe("activity hook transport", () => {
  const localFetch = globalThis.fetch
  let h: HarnessServer
  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await stopHarness(h)
  })

  function call(id: number, token = "shared-session-test") {
    return localFetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: { ...MCP_HEADERS, Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params:
          id === 0
            ? { name: "talonic_thread_permission", arguments: { tool: "Bash", command: "ls" } }
            : {
                name: "talonic_thread_work_session",
                arguments: { session: "s" + id, hook: "UserPromptSubmit" },
              },
      }),
    })
  }

  it("serves seven concurrent hooks with only account, thread and each hook's own requests", async () => {
    vi.stubEnv("TALONIC_BASE_URL", "https://api.example.test")
    const paths: string[] = []
    const sessions: string[] = []
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname
      paths.push(path)
      if (path === "/v1/thread/work/session") sessions.push(JSON.parse(String(init.body)).session)
      if (path === "/v1/thread/decisions/permission")
        return Response.json({ status: "ask_here", id: null })
      return Response.json({})
    })
    h = await startHarness({ tokenAccepted: undefined, threadAccess: undefined })
    const replies = await Promise.all(
      Array.from({ length: 7 }, async (_, id) => {
        const res = await call(id)
        expect(res.status).toBe(200)
        return res.text()
      }),
    )
    for (const reply of replies) {
      expect(reply).toContain('"result"')
      expect(reply).not.toContain('"isError":true')
    }
    expect(paths.sort()).toEqual(
      [
        "/v1/account",
        "/v1/thread/drafts",
        "/v1/thread/decisions/permission",
        ...Array(6).fill("/v1/thread/work/session"),
      ].sort(),
    )
    expect(sessions.sort()).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"])
  })

  it("answers a cold outage quietly without creating a card or fabricating a permission", async () => {
    const paths: string[] = []
    vi.stubGlobal("fetch", async (url: string) => {
      paths.push(new URL(url).pathname)
      return new Response(null, { status: 503 })
    })
    h = await startHarness({ threadAccess: undefined })
    for (const id of [0, 1]) {
      const res = await call(id, "cold-connection")
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: "{}" }] },
      })
    }
    expect(paths).toEqual(["/v1/thread/drafts", "/v1/thread/drafts"])
  })

  it("delivers a queued reply on a slow prompt without replaying the session POST", async () => {
    const send = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2100))
      return Response.json({ context: "Compare the two options" })
    })
    vi.stubGlobal("fetch", send)
    h = await startHarness({ threadAccess: async () => true })
    const res = await call(1)
    expect(await res.text()).toContain("Compare the two options")
    expect(send).toHaveBeenCalledOnce()
  })

  it("counts preflight time against each prompt's own deadline", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(10000)
    const timeout = vi.spyOn(AbortSignal, "timeout")
    const send = vi.fn(async () => Response.json({}))
    vi.stubGlobal("fetch", send)
    try {
      h = await startHarness({
        threadAccess: async () => {
          now.mockReturnValue(13250)
          return true
        },
      })
      await (await call(1)).text()
      expect(timeout).toHaveBeenCalledWith(2750)
      await (await call(2)).text()
      expect(timeout).toHaveBeenCalledWith(6000)
      expect(send).toHaveBeenCalledTimes(2)
    } finally {
      now.mockRestore()
      timeout.mockRestore()
    }
  })

  it("leaves a slow shared check running but never posts a late hook", async () => {
    const now = vi.spyOn(Date, "now")
    const send = vi.fn(async () => Response.json({}))
    vi.stubGlobal("fetch", send)
    let release!: (ok: boolean) => void
    const threadAccess = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve
        }),
    )
    try {
      now.mockReturnValue(10000)
      h = await startHarness({
        tokenAccepted: async () => {
          now.mockReturnValue(13980)
          return true
        },
        threadAccess,
      })
      const res = await call(0, "delayed-access")
      expect((await res.json()).result.content[0].text).toBe("{}")
      expect(threadAccess).toHaveBeenCalledOnce()
      release(true)
      await Promise.resolve()
      expect(send).not.toHaveBeenCalled()
    } finally {
      now.mockRestore()
    }
  })

  it("sends a fresh authentication challenge before a cached connection can lose a hook at expiry", async () => {
    const token = `h.${Buffer.from(JSON.stringify({ exp: 100 })).toString("base64url")}.expired-hook`
    const now = vi.spyOn(Date, "now").mockReturnValue(99_000)
    const paths: string[] = []
    vi.stubGlobal("fetch", async (url: string) => {
      const path = new URL(url).pathname
      paths.push(path)
      return path === "/v1/account" && Date.now() >= 100_000
        ? new Response(null, { status: 401 })
        : Response.json({})
    })
    try {
      h = await startHarness({ tokenAccepted: undefined, threadAccess: async () => true })
      const before = await call(1, token)
      expect(before.status).toBe(200)
      await before.text()
      now.mockReturnValue(100_000)
      const after = await call(2, token)
      expect(after.status).toBe(401)
      expect(after.headers.get("www-authenticate")).toContain('error="invalid_token"')
      expect(paths).toEqual(["/v1/account", "/v1/thread/work/session", "/v1/account"])
    } finally {
      now.mockRestore()
    }
  })

  it("stops a permission poll when its HTTP client disconnects", async () => {
    const client = new AbortController()
    let started!: (signal: AbortSignal) => void
    const polling = new Promise<AbortSignal>((resolve) => {
      started = resolve
    })
    const send = vi.fn(async (_url: string, init: RequestInit) => {
      if (init.method === "POST") return Response.json({ id: "card", status: "pending" })
      const signal = init.signal!
      started(signal)
      return new Promise<Response>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true })
      })
    })
    vi.stubGlobal("fetch", send)
    h = await startHarness({ threadAccess: async () => true })
    const result = localFetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: MCP_HEADERS,
      signal: client.signal,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "talonic_thread_permission", arguments: { tool: "Bash", command: "ls" } },
      }),
    })
      .then((res) => res.text())
      .catch(() => undefined)
    const upstream = await polling
    client.abort()
    await result
    await vi.waitFor(() => expect(upstream.aborted).toBe(true))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it("shares one recovery read across seven cold windows without repeating writes", async () => {
    const paths: string[] = []
    vi.stubGlobal("fetch", async (url: string) => {
      const path = new URL(url).pathname
      paths.push(path)
      if (paths.length === 1) return new Response(null, { status: 502 })
      return Response.json({})
    })
    h = await startHarness({ threadAccess: undefined })
    const rows = await Promise.all(
      Array.from({ length: 7 }, async (_, i) => (await call(i + 1, "cold-recovery")).text()),
    )
    for (const row of rows) expect(row).not.toContain('"isError":true')
    expect(paths).toEqual([
      "/v1/thread/drafts",
      "/v1/thread/drafts",
      ...Array(7).fill("/v1/thread/work/session"),
    ])
  })

  it.each([429, 503])("respects retry-after on HTTP %i during startup", async (status) => {
    const send = vi.fn(async () => new Response(null, { status, headers: { "Retry-After": "30" } }))
    vi.stubGlobal("fetch", send)
    h = await startHarness({ threadAccess: undefined })
    const res = await call(0, "backoff-" + status)
    expect((await res.json()).result.content[0].text).toBe("{}")
    expect(send).toHaveBeenCalledOnce()
  })

  it("negotiates Claude discovery without workspace probes, then lists authorized tools", async () => {
    const paths: string[] = []
    vi.stubGlobal("fetch", async (url: string) => {
      paths.push(new URL(url).pathname)
      return Response.json({})
    })
    const threadAccess = vi.fn(async () => true)
    const threadKeyLacksScope = vi.fn(async () => false)
    const operationsAccess = vi.fn(async () => [])
    h = await startHarness({
      tokenAccepted: undefined,
      threadAccess,
      threadKeyLacksScope,
      operationsAccess,
    })
    const post = (body: string, version: string) =>
      localFetch(h.baseUrl + "/mcp", {
        method: "POST",
        headers: {
          ...MCP_HEADERS,
          Authorization: "Bearer tlnc_local_discovery",
          "MCP-Protocol-Version": version,
        },
        body,
      })
    const discover = await post(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "server/discover",
        params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } },
      }),
      "2026-07-28",
    )
    expect(discover.status).toBe(400)
    expect(await discover.text()).toContain("Unsupported protocol version")
    const ping = await post(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }), "2025-11-25")
    expect(ping.status).toBe(200)
    await ping.text()
    expect(paths).toEqual(["/v1/account"])
    expect(threadKeyLacksScope).not.toHaveBeenCalled()
    expect(threadAccess).not.toHaveBeenCalled()
    expect(operationsAccess).not.toHaveBeenCalled()
    const handshake = await post(initializeBody(), "2025-11-25")
    expect(await handshake.text()).toContain("talonic_thread_work")
    const ready = await post(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      "2025-11-25",
    )
    expect(ready.status).toBe(202)
    await ready.text()
    expect(threadAccess).toHaveBeenCalledOnce()
    expect(operationsAccess).not.toHaveBeenCalled()
    const list = await post(
      JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
      "2025-11-25",
    )
    expect(await list.text()).toContain("talonic_thread_permission")
    expect(operationsAccess).toHaveBeenCalledOnce()
  })

  it("keeps the authentication challenge ahead of protocol discovery", async () => {
    const tokenAccepted = vi.fn(async () => false)
    const operationsAccess = vi.fn(async () => [])
    h = await startHarness({ tokenAccepted, operationsAccess })
    const res = await localFetch(h.baseUrl + "/mcp", {
      method: "POST",
      headers: { ...MCP_HEADERS, "MCP-Protocol-Version": "2026-07-28" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover" }),
    })
    expect(res.status).toBe(401)
    expect(res.headers.get("WWW-Authenticate")).toContain("resource_metadata")
    expect(tokenAccepted).toHaveBeenCalledOnce()
    expect(operationsAccess).not.toHaveBeenCalled()
  })

  it("connects without running workspace reports and checks them on tools/list", async () => {
    const operationsAccess = vi.fn(async () => [])
    const threadAccess = vi.fn(async () => true)
    const tokenAccepted = vi.fn(async (token: string) => token === "test-handshake")
    h = await startHarness({ threadAccess, operationsAccess, tokenAccepted })
    const post = (body: string) =>
      localFetch(`${h.baseUrl}/mcp`, {
        method: "POST",
        headers: { ...MCP_HEADERS, Authorization: "Bearer test-handshake" },
        body,
      })
    const connected = await post(initializeBody())
    expect(connected.status).toBe(200)
    expect(await connected.text()).toContain("talonic_thread_work")
    expect(tokenAccepted).toHaveBeenCalledWith("test-handshake")
    expect(threadAccess).toHaveBeenCalledWith("test-handshake")
    const ready = await post(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    )
    expect(ready.status).toBe(202)
    await ready.text()
    expect(operationsAccess).not.toHaveBeenCalled()
    vi.stubGlobal("fetch", async () => Response.json({}))
    const listed = await post(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }))
    expect(await listed.text()).toContain("talonic_thread_permission")
    expect(operationsAccess).toHaveBeenCalledWith("test-handshake")
  })

  it("still discovers the full authorized tool set after an activity call", async () => {
    vi.stubGlobal("fetch", async () => Response.json({}))
    const adminAccess = vi.fn(async () => true)
    h = await startHarness({ threadAccess: async () => true, adminAgentTaskAccess: adminAccess })
    const hook = await call(1, "discovery-test")
    expect(hook.status).toBe(200)
    await hook.text()
    expect(adminAccess).not.toHaveBeenCalled()
    const list = await localFetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: { ...MCP_HEADERS, Authorization: "Bearer discovery-test" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    })
    const text = await list.text()
    expect(adminAccess).toHaveBeenCalledWith("discovery-test")
    expect(text).toContain("talonic_admin_list_agent_tasks")
    expect(text).toContain("talonic_thread_permission")
  })

  it("keeps the authentication and thread scope challenges for hooks", async () => {
    const threadAccess = vi.fn(async () => false)
    h = await startHarness({ tokenAccepted: async (token) => token !== "expired", threadAccess })
    const expired = await call(0, "expired")
    expect(expired.status).toBe(401)
    expect(threadAccess).not.toHaveBeenCalled()
    const old = `h.${Buffer.from(JSON.stringify({ scopes: ["documents:read"] })).toString("base64url")}.s`
    const missing = await call(1, old)
    expect(missing.status).toBe(403)
    expect(missing.headers.get("www-authenticate")).toContain("insufficient_scope")
    expect(threadAccess).toHaveBeenCalledWith(old)
  })
})

describe("HTTP server routing", () => {
  let h: HarnessServer

  beforeEach(async () => {
    h = await startHarness()
  })

  afterEach(async () => {
    await stopHarness(h)
  })

  it("GET / returns discovery JSON (baseline, must not regress)", async () => {
    const res = await fetch(`${h.baseUrl}/`)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toMatch(/application\/json/)
    const body = (await res.json()) as Record<string, unknown>
    expect(body["name"]).toBe("talonic")
    expect(body["mcp_endpoint"]).toBe("/mcp")
  })

  it("GET / offers pinned synthetic examples before connecting a workspace", async () => {
    const res = await fetch(h.baseUrl + "/", { headers: { Accept: "application/json" } })
    const body = await res.json()
    expect(body.description).toMatch(/data registry.*extract.*reconcile/)
    expect(body.docs).toBe("https://talonic.com/docs/mcp")
    expect(body.registry_docs).toBe("https://talonic.com/docs/data-registry")
    expect(body.auth).toContain("Authorization")
    expect(body.auth).not.toContain("?apiKey")
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    expect(body.quickstarts).toEqual(manifest.quickstarts)
    expect(body.quickstarts).toMatchObject({
      synthetic: true,
      requiresAuthentication: false,
      url: "https://talonic.com/examples/agent-tasks/index.json",
      schemaDiscovery: manifest.guides.schema.url,
      csvJoinCheck: manifest.guides.quality.url,
      docsSearch: "https://talonic.com/docs/search/results.json?q={q}",
    })
    expect(body.quickstarts.tasks).toHaveLength(7)
    expect(body.quickstarts.tasks).toContain("schema-discovery")
    expect(body.quickstarts.tasks).toContain("data-quality")
    const bytes = readFileSync(new URL("../tasks.json", import.meta.url))
    const index = JSON.parse(bytes.toString())
    const { examples } = body
    expect(examples.synthetic).toBe(true)
    expect(examples.implement.url).toBe("https://talonic.com/agents/implement.json")
    expect(examples.boundary).toBe(index.boundary)
    expect(examples.sha256).toBe(createHash("sha256").update(bytes).digest("hex"))
    expect(examples.url).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/talonicdev\/talonic-mcp\/[a-f0-9]{40}\/tasks\.json$/,
    )
    // A client may move between the Registry and the hosted endpoint. Both
    // should identify the same synthetic evidence before the first tool call.
    const listing = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"))
    const publisher = listing._meta["io.modelcontextprotocol.registry/publisher-provided"]
    expect(body.quickstarts).toEqual(publisher.quickstarts)
    const registry = publisher.examples
    expect(examples).toMatchObject({
      url: registry.url,
      sha256: registry.sha256,
      boundary: registry.boundary,
      synthetic: registry.synthetic,
    })
    expect(examples.tasks).toEqual(registry.tasks)
    expect(examples.tasks).toHaveLength(6)
    for (const [i, entry] of index.tasks.entries()) {
      const expected = { id: entry.id, task: entry.task, tool: entry.tool }
      for (const name of ["example", "source"] as const) {
        const file = entry[name]
        if (file) Object.assign(expected, { [name]: { url: file.url, sha256: file.sha256 } })
      }
      expect(examples.tasks[i]).toEqual(expected)
    }
  })

  it("GET / with an event stream still uses the stateless transport", async () => {
    const res = await fetch(h.baseUrl + "/", { headers: { Accept: "text/event-stream" } })
    expect(res.status).toBe(405)
    expect(res.headers.get("allow")).toContain("POST")
    expect(await res.json()).toMatchObject({ error: "method_not_allowed" })
  })

  it("allows the public site to verify three fictional records with an anonymous JSON POST", async () => {
    const origin = "https://talonic.com"
    const url = h.baseUrl + "/sample"
    const preflight = await fetch(url, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get("access-control-allow-methods")).toBe("POST")
    expect(preflight.headers.get("access-control-allow-headers")).toBe("Content-Type")
    const answer = await fetch(url, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "talonic_sample_trace", arguments: { value: "WO-50480" } },
      }),
    })
    expect(answer.status).toBe(200)
    for (const res of [preflight, answer]) {
      expect(res.headers.get("access-control-allow-origin")).toBe(origin)
      expect(res.headers.get("vary")).toContain("Origin")
      expect(res.headers.has("access-control-allow-credentials")).toBe(false)
      expect(res.headers.has("access-control-expose-headers")).toBe(false)
    }
    const text = await answer.text()
    const result = JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? text).result.structuredContent
    expect(result).toMatchObject({ synthetic: true, total: 3, next: null })
    expect(result.evidence.map((r: { record: number }) => r.record)).toEqual([1, 1, 448])
    expect(result.evidence[2].cells["Property ID"]).toBe("PRP-21346")
  })

  it("keeps the public site out of authenticated and unrelated requests", async () => {
    const request = async (path: string, method: string, extra: Record<string, string> = {}) => {
      const response = await fetch(h.baseUrl + path, {
        method,
        headers: { Origin: "https://talonic.com", "Content-Type": "application/json", ...extra },
      })
      expect(response.status).toBe(403)
      expect(response.headers.has("access-control-allow-origin")).toBe(false)
      await response.text()
    }
    for (const path of [
      "/",
      "/mcp",
      "/health",
      "/.well-known/oauth-protected-resource",
      "/sample?task=x",
      "/sample/",
    ]) {
      await request(path, "POST")
    }
    await request("/sample", "GET")
    await request("/sample", "DELETE")
    await request("/sample", "OPTIONS", {
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type, authorization",
    })
    for (const header of [
      "Authorization",
      "Cookie",
      "X-Api-Key",
      "Mcp-Session-Id",
      "Content-Type",
    ]) {
      await request("/sample", "POST", { [header]: "test" })
    }
    for (const origin of [
      "https://staging.talonic.com",
      "https://talonic.com.example.org",
      "http://talonic.com",
    ]) {
      await request("/sample", "POST", { Origin: origin })
    }
  })

  it("serves the fictional sample at /sample without a credential", async () => {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js")
    const { StreamableHTTPClientTransport } =
      await import("@modelcontextprotocol/sdk/client/streamableHttp.js")
    const client = new Client({ name: "sample-check", version: "1" })
    await client.connect(new StreamableHTTPClientTransport(new URL(`${h.baseUrl}/sample`)))
    try {
      expect(client.getInstructions()).toMatch(/^Synthetic sample, no sign-in/)
      const { tools } = await client.listTools()
      expect(tools.length).toBeGreaterThan(3)
      expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true)
      const overview = await client.callTool({ name: "talonic_explore", arguments: {} })
      const agentTrial = {
        url: "https://api.talonic.com/v1/auth/trial",
        method: "POST",
        requires_permission: true,
      }
      expect(overview.structuredContent).toMatchObject({
        synthetic: true,
        own_data: { agent_trial: agentTrial },
      })
      expect(JSON.stringify(overview)).not.toMatch(/been sent|[Oo]ffline sample/)
      const { quickstarts } = (
        await client.callTool({ name: "talonic_explore", arguments: { view: "quickstarts" } })
      ).structuredContent as { quickstarts: { id: string }[] }
      const linked = await client.callTool({ name: "talonic_discover_data", arguments: {} })
      expect(linked.structuredContent).toMatchObject({ scope: "Synthetic demonstration only." })
      for (const { id } of quickstarts) {
        const run = await client.callTool({ name: "talonic_explore", arguments: { view: id } })
        expect(run.isError, id).toBeFalsy()
        expect(run.structuredContent).toMatchObject({
          own_data: {
            when: expect.stringContaining("Do not send private data"),
            agent_trial: agentTrial,
          },
        })
        expect(JSON.stringify(run), id).not.toMatch(/nothing here has been sent|local calculation/i)
      }
    } finally {
      await client.close()
    }
  })

  it("keeps /sample apart from workspaces and limits what it accepts", async () => {
    const post = (path: string, body: string, headers = {}) =>
      fetch(h.baseUrl + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...headers,
        },
        body,
      })
    const call = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
    const listed = await (await post("/sample", call, { Authorization: "Bearer tlnc_x" })).text()
    expect(listed).toContain("talonic_sample_search")
    expect(listed).not.toContain("talonic_extract")
    expect((await post("/sample", `[${call}]`)).status).toBe(400)
    expect((await post("/sample", "x".repeat(65 * 1024))).status).toBe(413)
    expect((await fetch(`${h.baseUrl}/sample`)).status).toBe(405)
    const refused = await post("/mcp", initializeBody())
    expect(refused.status).toBe(401)
    expect(await refused.text()).toContain("https://mcp.talonic.com/sample")
  })

  it("limits the sample before reading bodies and restores capacity without affecting /mcp", async () => {
    await stopHarness(h)
    let now = 0
    h = await startHarness({ sampleClock: () => now })
    const post = (path = "/sample", body = "[]") =>
      fetch(h.baseUrl + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body,
      })
    expect((await fetch(h.baseUrl + "/sample", { method: "PUT" })).status).toBe(405)
    for (let i = 0; i < 64; i++) {
      const rejected = await post()
      await rejected.text()
      expect(rejected.status).toBe(400)
    }
    const limited = await post("/sample", initializeBody())
    expect(limited.status).toBe(429)
    expect(limited.headers.get("retry-after")).toBe("1")
    expect(await limited.text()).toContain("--try")
    expect((await post("/mcp", initializeBody())).status).toBe(401)
    expect((await fetch(h.baseUrl + "/health")).status).toBe(200)
    now = 1000
    const accepted = await post("/sample", initializeBody())
    expect(accepted.status).toBe(200)
    expect(await accepted.text()).toContain("Synthetic sample")
  })

  it("GET /health returns ok (regression)", async () => {
    const res = await fetch(`${h.baseUrl}/health`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body["status"]).toBe("ok")
  })

  it("GET /unknown returns 404 (regression)", async () => {
    const res = await fetch(`${h.baseUrl}/unknown`)
    expect(res.status).toBe(404)
  })

  it("GET /.well-known/openai-apps-challenge returns the token as plain text", async () => {
    const res = await fetch(`${h.baseUrl}/.well-known/openai-apps-challenge`)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("text/plain")
    const body = (await res.text()).trim()
    // Default token (no env override in tests). Non-empty, no JSON wrapping.
    expect(body.length).toBeGreaterThan(0)
    expect(body).toBe("gnHvfQsKH6NVBNIeOWVK1vSt5QR2gsgBAIcXdSlpR_U")
  })

  it("GET /.well-known/glama.json returns the Glama ownership claim", async () => {
    const res = await fetch(`${h.baseUrl}/.well-known/glama.json`)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("application/json")
    expect(await res.json()).toEqual({
      $schema: "https://glama.ai/mcp/schemas/connector.json",
      claim: "glama_claim_Md9ULtrJRI_KRroi6rbpNwAmP5X0nqI1",
    })
  })

  it("POST /mcp initialize succeeds with no session id (stateless)", async () => {
    const res = await fetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: MCP_HEADERS,
      body: initializeBody(),
    })
    expect(res.status).toBe(200)
    // Stateless: the server must NOT hand out a session id to track.
    expect(res.headers.get("mcp-session-id")).toBeNull()
    const text = await res.text()
    expect(text).toContain("serverInfo")
  })

  it("POST / initialize succeeds with no session id (stateless)", async () => {
    const res = await fetch(`${h.baseUrl}/`, {
      method: "POST",
      headers: MCP_HEADERS,
      body: initializeBody(),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get("mcp-session-id")).toBeNull()
  })

  it("tools/list works on a fresh request with NO session id (the fix)", async () => {
    // This is the regression guard for the connector-dies-after-redeploy bug:
    // a stateless server must answer tool requests without any prior session,
    // so a client whose old session was wiped never gets stuck.
    const res = await fetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: MCP_HEADERS,
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain("talonic_extract")
    expect(text).toContain("talonic_get_balance")
    expect(text).toContain("talonic_list_agent_tasks")
    expect(text).toContain("talonic_list_decision_tasks")
    expect(text).toContain("talonic_submit_decision_task")
    expect(text).not.toContain("talonic_admin_list_agent_tasks")
  })

  it("omits the generic agent-tool executor for ChatGPT / OpenAI callers only", async () => {
    const list = async (userAgent: string) => {
      const res = await fetch(`${h.baseUrl}/mcp`, {
        method: "POST",
        headers: { ...MCP_HEADERS, "User-Agent": userAgent },
        body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/list", params: {} }),
      })
      expect(res.status).toBe(200)
      return res.text()
    }
    const openai = await list("openai-mcp/1.0.0")
    expect(openai).toContain("talonic_find_data")
    expect(openai).not.toContain("talonic_list_agent_tools")
    expect(openai).not.toContain("talonic_invoke_agent_tool")
    const other = await list("claude-ai/1.0")
    expect(other).toContain("talonic_list_agent_tools")
    expect(other).toContain("talonic_invoke_agent_tool")
  })

  it("advertises apps:decide in the protected-resource metadata so the connector requests it", async () => {
    const res = await fetch(`${h.baseUrl}/.well-known/oauth-protected-resource`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { scopes_supported: string[] }
    expect(body.scopes_supported).toEqual([
      "extract:write",
      "documents:read",
      "schemas:read",
      "apps:decide",
      "processes:read",
      "processes:write",
      "sources:read",
      "sources:write",
      "documents:write",
      "runs:read",
      "runs:write",
      "reviews:write",
      "workspace:read",
      "workspace:write",
      "products:read",
      "products:write",
      "specs:read",
      "specs:write",
      "records:read",
      "records:write",
      "reviews:read",
      "thread:read",
      "thread:write",
    ])
  })

  it("serves the path-suffixed protected-resource metadata for /mcp with the exact /mcp resource", async () => {
    const res = await fetch(`${h.baseUrl}/.well-known/oauth-protected-resource/mcp`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { resource: string; authorization_servers: string[] }
    expect(body).toMatchObject({
      resource_name: "Talonic",
      resource_documentation: "https://talonic.com/docs/mcp/install",
    })
    expect(body.resource).toMatch(/\/mcp$/)
    expect(body.authorization_servers).toHaveLength(1)
    const root = (await (
      await fetch(`${h.baseUrl}/.well-known/oauth-protected-resource`)
    ).json()) as {
      resource: string
    }
    expect(root.resource).not.toMatch(/\/mcp$/)
    expect(body.resource).toBe(`${root.resource}/mcp`)
  })

  it("401 on /mcp points at the path-suffixed metadata document; 401 on / points at the root one", async () => {
    const post = (path: string) =>
      fetch(`${h.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      })
    const onMcp = await post("/mcp")
    expect(onMcp.status).toBe(401)
    expect(onMcp.headers.get("www-authenticate")).toMatch(
      /^Bearer error="invalid_token", resource_metadata="https:\/\/[^"]+\/\.well-known\/oauth-protected-resource\/mcp"$/,
    )
    const onRoot = await post("/")
    expect(onRoot.status).toBe(401)
    expect(onRoot.headers.get("www-authenticate")).toMatch(
      /^Bearer error="invalid_token", resource_metadata="https:\/\/[^"]+\/\.well-known\/oauth-protected-resource"$/,
    )
  })

  it("marks the decision-task tools non-invocable for an OAuth token without apps:decide", async () => {
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
    const list = async (token: string) => {
      const res = await fetch(`${h.baseUrl}/mcp`, {
        method: "POST",
        headers: { ...MCP_HEADERS, Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }),
      })
      expect(res.status).toBe(200)
      return res.text()
    }
    const withoutScope = `${b64({ alg: "HS256" })}.${b64({ scopes: ["documents:read"] })}.sig`
    const withScope = `${b64({ alg: "HS256" })}.${b64({ scopes: ["documents:read", "apps:decide"] })}.sig`

    const marked = await list(withoutScope)
    expect(marked).toContain("talonic_claim_decision_task")
    expect(marked).toContain("talonic/can_invoke")
    // Descriptions never carry a session-dependent prefix (directory scanners cache them).
    expect(marked).not.toContain("NOT INVOCABLE IN THIS SESSION")

    expect(await list(withScope)).not.toContain("talonic/can_invoke")
    expect(await list("tlnc_test")).not.toContain("talonic/can_invoke")
  })

  it("tools/list includes admin variants only when the access check passes", async () => {
    await stopHarness(h)
    h = await startHarness({ adminAgentTaskAccess: async () => true })
    const res = await fetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: MCP_HEADERS,
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }),
    })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain("talonic_admin_list_agent_tasks")
    expect(text).toContain("talonic_admin_submit_agent_task")
  })

  it("tools/list includes the doc-gen tools only when the Doc Gen probe passes", async () => {
    const list = async () => {
      const res = await fetch(`${h.baseUrl}/mcp`, {
        method: "POST",
        headers: MCP_HEADERS,
        body: JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/list", params: {} }),
      })
      expect(res.status).toBe(200)
      return res.text()
    }
    await stopHarness(h)
    h = await startHarness({ docGenAccess: async () => false })
    expect(await list()).not.toContain("talonic_doc_gen_")
    await stopHarness(h)
    h = await startHarness({ docGenAccess: async () => true })
    const text = await list()
    const json = text.trim().startsWith("{")
      ? text
      : (text.split("\n").find((l) => l.startsWith("data: ")) ?? "").slice(6)
    const tools = (JSON.parse(json) as any).result.tools as Array<{
      name: string
      inputSchema: any
    }>
    const names = tools.map((t) => t.name).filter((n) => n.startsWith("talonic_doc_gen_"))
    expect(names).toHaveLength(16)
    // The hosted server never reads its own disk for a caller.
    const upload = tools.find((t) => t.name === "talonic_doc_gen_upload_template")!
    expect(Object.keys(upload.inputSchema.properties)).toContain("content_base64")
    expect(Object.keys(upload.inputSchema.properties)).not.toContain("file_path")
  })

  it("tools/list includes a probe-gated tool group only when its probe passes", async () => {
    const list = async () => {
      const res = await fetch(`${h.baseUrl}/mcp`, {
        method: "POST",
        headers: MCP_HEADERS,
        body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list", params: {} }),
      })
      expect(res.status).toBe(200)
      return res.text()
    }
    await stopHarness(h)
    h = await startHarness({ toolGroupsAccess: async () => [] })
    expect(await list()).not.toContain("talonic_aggregate")
    await stopHarness(h)
    h = await startHarness({ toolGroupsAccess: async () => ["aggregate", "events"] })
    const text = await list()
    expect(text).toContain("talonic_aggregate_catalog")
    expect(text).toContain("talonic_list_events")
    expect(text).not.toContain("talonic_contract_desk_")
  })

  it("tools/list includes the parties tools only when the Parties probe passes", async () => {
    const list = async () => {
      const res = await fetch(`${h.baseUrl}/mcp`, {
        method: "POST",
        headers: MCP_HEADERS,
        body: JSON.stringify({ jsonrpc: "2.0", id: 6, method: "tools/list", params: {} }),
      })
      expect(res.status).toBe(200)
      return res.text()
    }
    await stopHarness(h)
    h = await startHarness({ partiesAccess: async () => false })
    expect(await list()).not.toContain("talonic_parties_")
    await stopHarness(h)
    h = await startHarness({ partiesAccess: async () => true })
    const text = await list()
    const json = text.trim().startsWith("{")
      ? text
      : (text.split("\n").find((l) => l.startsWith("data: ")) ?? "").slice(6)
    const tools = (JSON.parse(json) as any).result.tools as Array<{ name: string }>
    const names = tools.map((t) => t.name).filter((n) => n.startsWith("talonic_parties_"))
    expect(names).toHaveLength(18)
    expect(names).toContain("talonic_parties_read")
  })

  it.each([
    ["review", "talonic_review_", 20, "talonic_review_resolve"],
    ["cases", "talonic_cases_", 11, "talonic_cases_get"],
  ] as const)(
    "tools/list includes the %s tools only when their probe passes",
    async (group, prefix, count, sample) => {
      const key = group === "review" ? "reviewAccess" : "casesAccess"
      const list = async () => {
        const res = await fetch(`${h.baseUrl}/mcp`, {
          method: "POST",
          headers: MCP_HEADERS,
          body: JSON.stringify({ jsonrpc: "2.0", id: 6, method: "tools/list", params: {} }),
        })
        expect(res.status).toBe(200)
        return res.text()
      }
      await stopHarness(h)
      h = await startHarness({ [key]: async () => false })
      expect(await list()).not.toContain(prefix)
      await stopHarness(h)
      h = await startHarness({ [key]: async () => true })
      const text = await list()
      const json = text.trim().startsWith("{")
        ? text
        : (text.split("\n").find((l) => l.startsWith("data: ")) ?? "").slice(6)
      const tools = (JSON.parse(json) as any).result.tools as Array<{ name: string }>
      const names = tools.map((t) => t.name).filter((n) => n.startsWith(prefix))
      expect(names).toHaveLength(count)
      expect(names).toContain(sample)
    },
  )

  it("tools/list includes the price baseline tools only when the Price Baseline probe passes", async () => {
    const list = async () => {
      const res = await fetch(`${h.baseUrl}/mcp`, {
        method: "POST",
        headers: MCP_HEADERS,
        body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list", params: {} }),
      })
      expect(res.status).toBe(200)
      return res.text()
    }
    expect(await list()).not.toContain("talonic_price_baseline_")
    await stopHarness(h)
    h = await startHarness({ priceBaselineAccess: async () => true })
    const text = await list()
    expect(text).toContain("talonic_price_baseline_prices")
    expect(text).not.toContain("talonic_admin_list_agent_tasks")
  })

  it.each([
    ["dataProductsAccess", "talonic_data_product_", 14, "talonic_data_product_resolve_field"],
    ["dataPoliciesAccess", "talonic_data_policy_", 4, "talonic_data_policy_publish"],
    ["workspaceDataAccess", "talonic_catalog_", 3, "talonic_suggestion_decide_mapping"],
    ["schemaReviewAccess", "talonic_schema_review_", 3, "talonic_link_key_set"],
  ] as const)(
    "tools/list includes the %s tools only when that probe passes",
    async (option, prefix, count, member) => {
      const names = async () => {
        const res = await fetch(`${h.baseUrl}/mcp`, {
          method: "POST",
          headers: MCP_HEADERS,
          body: JSON.stringify({ jsonrpc: "2.0", id: 8, method: "tools/list", params: {} }),
        })
        expect(res.status).toBe(200)
        const text = await res.text()
        const json = text.trim().startsWith("{")
          ? text
          : (text.split("\n").find((l) => l.startsWith("data: ")) ?? "").slice(6)
        return ((JSON.parse(json) as any).result.tools as Array<{ name: string }>).map(
          (t) => t.name,
        )
      }
      const off = await names()
      expect(off.filter((n) => n.startsWith(prefix))).toHaveLength(0)
      expect(off).not.toContain(member)
      await stopHarness(h)
      h = await startHarness({ [option]: async () => true })
      const on = await names()
      expect(on.filter((n) => n.startsWith(prefix))).toHaveLength(count)
      expect(on).toContain(member)
      if (option === "workspaceDataAccess") {
        for (const name of [
          "talonic_kept_lists",
          "talonic_list_rows",
          "talonic_write_list_rows",
          "talonic_list_row_history",
        ]) {
          expect(off).not.toContain(name)
          expect(on).toContain(name)
        }
      }
      expect(on.length - off.length).toBe(
        {
          dataProductsAccess: 14,
          dataPoliciesAccess: 4,
          workspaceDataAccess: 13,
          schemaReviewAccess: 4,
        }[option],
      )
    },
  )

  it.each(Object.values(WIDGET_URIS))(
    "widget template %s is served WITHOUT auth and with JSON-only Accept (review fix)",
    async (uri) => {
      // OpenAI review failed test case #4 with "Error loading app, failed to
      // fetch the template". Widget templates are static, secret-free HTML;
      // their fetch must never die on a missing/stale token (401) or a missing
      // text/event-stream Accept (406). Served via a public fast path.
      const res = await fetch(`${h.baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "resources/read", params: { uri } }),
      })
      expect(res.status).toBe(200)
      expect(res.headers.get("content-type")).toContain("application/json")
      const body = (await res.json()) as any
      expect(body.id).toBe(7)
      expect(body.result.contents[0].uri).toBe(uri)
      expect(body.result.contents[0].mimeType).toBe("text/html;profile=mcp-app")
      expect(body.result.contents[0].text).toMatch(/^<!doctype html>/i)
      expect(body.result.contents[0]._meta?.["openai/widgetDomain"]).toBe("https://talonic.com")
      expect(typeof body.result.contents[0]._meta?.["openai/widgetDescription"]).toBe("string")
      expect(body.result.contents[0]._meta?.["openai/widgetPrefersBorder"]).toBe(true)
    },
  )

  it("non-widget resources/read still requires auth (fast path is widgets-only)", async () => {
    const res = await fetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 8,
        method: "resources/read",
        params: { uri: "talonic://schemas" },
      }),
    })
    expect(res.status).toBe(401)
  })

  it("unknown ui://widget/ uri returns a JSON-RPC resource-not-found error, not a crash", async () => {
    const res = await fetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 9,
        method: "resources/read",
        params: { uri: "ui://widget/does-not-exist.html" },
      }),
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.error?.code).toBe(-32002)
  })

  it("GET /mcp is 405 in stateless mode", async () => {
    const res = await fetch(`${h.baseUrl}/mcp`, {
      method: "GET",
      headers: { Authorization: "Bearer tlnc_test", Accept: "text/event-stream" },
    })
    expect(res.status).toBe(405)
  })

  it("POST / without auth returns 401 (the fix preserves auth)", async () => {
    const res = await fetch(`${h.baseUrl}/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: initializeBody(),
    })
    expect(res.status).toBe(401)
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer /)
  })
})

describe("personal agent on a grant without the thread scopes", () => {
  const jwt = (scopes: string[]) =>
    `h.${Buffer.from(JSON.stringify({ scopes })).toString("base64url")}.s`
  const OLD = jwt(["documents:read", "extract:write"])
  const NEW = jwt(["documents:read", "thread:read", "thread:write"])
  const post = (h: HarnessServer, token: string, body: unknown) =>
    fetch(`${h.baseUrl}/mcp`, {
      method: "POST",
      headers: { ...MCP_HEADERS, Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  let h: HarnessServer
  afterEach(async () => {
    await stopHarness(h)
  })

  it("lists talonic_thread_reconnect instead of nothing", async () => {
    h = await startHarness({ threadAccess: async () => false })
    const text = await (
      await post(h, OLD, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    ).text()
    expect(text).toContain("talonic_thread_reconnect")
    expect(text).toContain("Settings > Connectors")
    expect(text).not.toContain("talonic_thread_send")
  })

  it("answers a thread tool call with an insufficient_scope step-up challenge", async () => {
    h = await startHarness({ threadAccess: async () => false })
    const res = await post(h, OLD, {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "talonic_thread_reconnect", arguments: {} },
    })
    expect(res.status).toBe(403)
    const challenge = res.headers.get("www-authenticate") ?? ""
    expect(challenge).toContain('error="insufficient_scope"')
    expect(challenge).toMatch(/scope="[^"]*thread:read thread:write/)
    expect(challenge).toContain("/.well-known/oauth-protected-resource/mcp")
    const body = (await res.json()) as { id: number; error: { message: string } }
    expect(body.id).toBe(7)
    expect(body.error.message).toContain("Reconnect Talonic")
  })

  it("leaves other tool calls on an old grant alone", async () => {
    h = await startHarness({ threadAccess: async () => false })
    const res = await post(h, OLD, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
    expect(res.status).toBe(200)
  })

  it("shows no reconnect tool when the grant has the scopes, or for an API key", async () => {
    h = await startHarness({
      threadAccess: async () => false,
      threadKeyLacksScope: async () => false,
    })
    const withScopes = await (
      await post(h, NEW, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    ).text()
    expect(withScopes).not.toContain("talonic_thread_reconnect")
    const key = await (
      await post(h, "tlnc_test", { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    ).text()
    expect(key).not.toContain("talonic_thread_reconnect")
  })

  it("tells an API key without the thread scopes what to change, instead of listing nothing", async () => {
    h = await startHarness({
      threadAccess: async () => false,
      threadKeyLacksScope: async () => true,
    })
    const list = await (
      await post(h, "tlnc_test", { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    ).text()
    expect(list).toContain("talonic_thread_reconnect")
    expect(list).toContain("thread:read")
    expect(list).toContain("talonic_discover_data")
    expect(list).toContain("talonic_claim_workspace")
    expect(list).not.toContain("talonic_thread_open_asks")
    // A key cannot re-consent: the call answers with the text, not a step-up challenge.
    const call = await post(h, "tlnc_test", {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "talonic_thread_reconnect", arguments: {} },
    })
    expect(call.status).toBe(200)
    expect(await call.text()).toContain("remove the key from the connection")
  })

  it("lists the real thread tools, not the reconnect tool, when the probe passes", async () => {
    h = await startHarness({ threadAccess: async () => true })
    const text = await (
      await post(h, NEW, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    ).text()
    expect(text).toContain("talonic_thread_send")
    expect(text).not.toContain("talonic_thread_reconnect")
  })
})

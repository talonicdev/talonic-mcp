import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { expect, it, vi, afterEach } from "vitest"
import { createServer } from "../../src/server-factory"
const id = "00000000-0000-4000-8000-000000000001"
const other = "00000000-0000-4000-8000-000000000002"
const pair = {
  left: { table_id: id, key: "code", amount: "sum" },
  right: { table_id: other, key: "code", amount: "sum" },
}
const clients: Client[] = []
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close()
  vi.unstubAllGlobals()
})
const row = (code: string, sum = "1.00", index = 0) => ({
  id: String(index),
  code,
  sum,
  unrelated: "hidden-value",
})
const left = [
  row("a"),
  row("b", "0.001", 1),
  row("c", "7", 2),
  row("c", "7", 3),
  row("", "3", 4),
  row("d", "4", 5),
  row("e", "x", 6),
]
const right = [
  row("a", "01"),
  row("b", "0.002", 1),
  row("c", "7", 2),
  row("f", "8", 3),
  row("e", "3", 4),
]
async function open(
  options: {
    thread?: boolean
    denied?: boolean
    changed?: boolean
    repeated?: boolean
    invalid?: boolean
  } = {},
) {
  const reads = new Map<string, number>()
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url)
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tlnc_test")
    const table = u.pathname.split("/")[3]!
    const data = table === id ? left : right
    const meta = {
      id: table,
      name: "Records",
      source_type: "api",
      status: "ready",
      row_count: data.length,
      columns: [{ name: "code" }, { name: "sum" }],
    }
    if (u.pathname.endsWith("/rows")) {
      if (options.denied) return Response.json({ message: "denied" }, { status: 403 })
      return Response.json({
        data: options.repeated ? [data[0], ...data.slice(0, -1)] : data,
        pagination: { total: data.length, limit: 500, page: 1 },
      })
    }
    if (u.pathname === "/v1/reference-data") return Response.json({ data: [{ ...meta, id }] })
    if (u.pathname.startsWith("/v1/reference-data/")) {
      const n = reads.get(table) ?? 0
      reads.set(table, n + 1)
      return Response.json({ ...meta, updated_at: options.changed && n ? "later" : "now" })
    }
    if (u.pathname === "/v1/search")
      return Response.json({ documents: [{ document_id: "doc", filename: "record" }] })
    if (u.pathname === "/v1/capabilities") return Response.json({ scopes: ["read"] })
    if (u.pathname === "/v1/connections/assistants")
      return Response.json({
        sees: "own",
        total: 2,
        connections: [{ state: "failed" }, { state: "active" }],
      })
    if (u.pathname === "/v1/apps/manifest/validate")
      return Response.json({ valid: !options.invalid })
    throw Error("Unexpected route")
  })
  vi.stubGlobal("fetch", fetch)
  const s = createServer({ apiKey: "tlnc_test", includeThreadTools: options.thread })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const c = new Client({ name: "test", version: "1" })
  clients.push(c)
  await s.connect(a)
  await c.connect(b)
  return {
    c,
    fetch,
    call: (name: string, args: Record<string, unknown> = {}) =>
      c.callTool({ name: "talonic_" + name, arguments: args }),
  }
}
it("retains duplicate evidence and compares amounts as decimals", async () => {
  const { call } = await open()
  const r = await call("reconcile_records", pair)
  expect(r.structuredContent).toMatchObject({
    synthetic: false,
    counts: {
      missing_key: 1,
      duplicate: 1,
      matched: 1,
      left_only: 1,
      right_only: 1,
      different_amount: 1,
      invalid_amount: 1,
    },
  })
  expect(JSON.stringify(r)).not.toContain("hidden-value")
  expect(
    await call("reconcile_records", { ...pair, offset: 1, digest: "0".repeat(64) }),
  ).toMatchObject({ isError: true })
})
it.each(["denied", "repeated", "changed"] as const)(
  "rejects an incomplete check on %s",
  async (problem) => {
    const { call } = await open({ [problem]: true })
    expect(await call("reconcile_records", pair)).toMatchObject({ isError: true })
  },
)
it("scopes history, source metadata and document evidence", async () => {
  const { call } = await open({ thread: true })
  expect((await call("monitor_mcp", { state: "failed" })).structuredContent).toMatchObject({
    sees: "own",
    returned: 1,
    visible_total: 2,
  })
  expect((await call("discover_data")).structuredContent).toMatchObject({
    sources: null,
    access: { scopes: ["read"] },
  })
  expect(
    (await call("search_across_sources", { table_ids: [id], query: "a" })).structuredContent,
  ).toMatchObject({
    documents: { documents: [{ document_id: "doc" }] },
    evidence: [{ row_id: "0", fields: { code: "a" } }],
  })
})
it("requires the connection probe and never writes an app", async () => {
  const { call, c, fetch } = await open()
  expect((await c.listTools()).tools.some((t) => t.name === "talonic_monitor_mcp")).toBe(false)
  expect(
    (await call("build_app_draft", { name: "pair-check", ...pair })).structuredContent,
  ).toMatchObject({ saved: false, validated: true, worker: { arguments: pair } })
  expect(
    fetch.mock.calls
      .filter(([, init]) => init.method !== "GET")
      .map(([url]) => new URL(url).pathname),
  ).toEqual(["/v1/apps/manifest/validate"])
})
it("rejects invalid manifests and unsafe table paths", async () => {
  const { call, fetch } = await open({ invalid: true })
  expect(
    await call("reconcile_records", { ...pair, left: { table_id: "../other", key: "x" } }),
  ).toMatchObject({ isError: true })
  expect(fetch).not.toHaveBeenCalled()
  expect(await call("build_app_draft", { name: "pair-check", ...pair })).toMatchObject({
    isError: true,
  })
})

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { expect, it, vi, afterEach } from "vitest"
import { createServer } from "../../src/server-factory"
import { runRecipe, workspaceRegistry } from "../../src/tools/registry-jobs"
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
const rowId = (index: number) => `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`
async function open(
  options: {
    thread?: boolean
    denied?: boolean
    changed?: boolean
    repeated?: boolean
    invalid?: boolean
    withId?: boolean
    oldServer?: boolean
    revokedAfter?: "rows" | "search" | "validate"
  } = {},
) {
  const reads = new Map<string, number>()
  let revoked = false
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url)
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer tlnc_test")
    const table = u.pathname.split("/")[3]!
    const data = table === id ? left : right
    const meta = {
      id: table,
      name: "Records",
      source_type: "api",
      status: "ready",
      row_count: data.length,
      columns: [{ name: "code" }, { name: "sum" }, ...(options.withId ? [{ name: "id" }] : [])],
    }
    if (u.pathname.endsWith("/rows")) {
      if (options.revokedAfter === "rows" && table === other) revoked = true
      if (options.denied) return Response.json({ message: "denied" }, { status: 403 })
      expect(u.searchParams.get("row_format")).toBe("nested")
      const nested = data.map(({ id: index, ...fields }) => ({
        id: rowId(Number(index)),
        cells: { ...fields, ...(options.withId ? { id: fields.code } : {}) },
      }))
      return Response.json({
        ...(options.oldServer ? {} : { row_format: "nested" }),
        data: options.repeated ? [nested[0], ...nested.slice(0, -1)] : nested,
        pagination: { total: data.length, limit: 500, page: 1 },
      })
    }
    if (u.pathname === "/v1/reference-data") return Response.json({ data: [{ ...meta, id }] })
    if (u.pathname.startsWith("/v1/reference-data/")) {
      if (table === id && revoked) return Response.json({ message: "gone" }, { status: 404 })
      const n = reads.get(table) ?? 0
      reads.set(table, n + 1)
      return Response.json({ ...meta, updated_at: options.changed && n ? "later" : "now" })
    }
    if (u.pathname === "/v1/search") {
      if (options.revokedAfter === "search") revoked = true
      return Response.json({ documents: [{ document_id: "doc", filename: "record" }] })
    }
    if (u.pathname === "/v1/capabilities") return Response.json({ scopes: ["read"] })
    if (u.pathname === "/v1/connections/assistants")
      return Response.json({
        sees: "own",
        total: 2,
        connections: [{ state: "failed" }, { state: "active" }],
      })
    if (u.pathname === "/v1/apps/manifest/validate") {
      if (options.revokedAfter === "validate") revoked = true
      return Response.json({ valid: !options.invalid })
    }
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
    evidence: [{ row_id: rowId(0), fields: { code: "a" } }],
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

const idPair = {
  left: { ...pair.left, key: "id" },
  right: { ...pair.right, key: "id" },
}
it("separates a source id from row citations in search, comparison and a saved check", async () => {
  const { call } = await open({ withId: true })
  expect(
    (await call("search_across_sources", { table_ids: [id], query: "a" })).structuredContent,
  ).toMatchObject({ evidence: [{ row_id: rowId(0), fields: { id: "a", code: "a" } }] })
  const check = {
    counts: { different_amount: 1, missing_key: 1, duplicate: 1 },
    evidence: expect.arrayContaining([
      expect.objectContaining({ key: "b", state: "different_amount", left: [rowId(1)] }),
      expect.objectContaining({ key: "c", state: "duplicate", left: [rowId(2), rowId(3)] }),
    ]),
  }
  expect((await call("reconcile_records", idPair)).structuredContent).toMatchObject(check)
  const registry = workspaceRegistry(() => "tlnc_test", undefined, false, false)
  expect(await runRecipe(registry, { version: 1, mode: "workspace", ...idPair })).toMatchObject(
    check,
  )
})
it.each([true, false])(
  "stops when a flat API returns source columns resembling nested rows (declared id %s)",
  async (withId) => {
    const { call } = await open({ withId, oldServer: true })
    const response = await call("reconcile_records", withId ? idPair : pair)
    expect(response).toMatchObject({ isError: true })
    expect(JSON.stringify(response)).toContain("row_format=nested")
    expect(JSON.stringify(response)).not.toContain("hidden-value")
  },
)
it.each(["rows", "search", "validate"] as const)(
  "withholds a result when the first table becomes unavailable during %s",
  async (revokedAfter) => {
    const { call } = await open({ revokedAfter })
    const response =
      revokedAfter === "search"
        ? await call("search_across_sources", { table_ids: [id], query: "a" })
        : revokedAfter === "validate"
          ? await call("build_app_draft", { name: "pair-check", ...pair })
          : await call("reconcile_records", pair)
    expect(response).toMatchObject({ isError: true })
    expect(response.structuredContent).toBeUndefined()
    expect(JSON.stringify(response)).not.toContain(rowId(0))
  },
)

it.each(["good", "flat", "missing", "malformed", "repeated", "short"] as const)(
  "checks all pages even if id first appears in row 501 (%s)",
  async (scenario) => {
    const table = {
      id,
      name: "Orders",
      columns: ["code"],
      status: "ready",
      source_type: "api",
      row_count: 501,
      updated_at: "2026-12-20T14:00:00Z",
    }
    const pages: number[] = []
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url)
      expect(u.searchParams.get("row_format")).toBe("nested")
      const page = Number(u.searchParams.get("page"))
      pages.push(page)
      const second = {
        id: scenario === "repeated" ? rowId(0) : scenario === "malformed" ? "PO-7" : rowId(500),
        cells: scenario === "missing" ? null : { code: "X", id: "PO-7" },
      }
      return Response.json({
        ...(page === 2 && scenario === "flat" ? {} : { row_format: "nested" }),
        data:
          page === 1
            ? Array.from({ length: 500 }, (_, i) => ({ id: rowId(i), cells: { code: i } }))
            : scenario === "short"
              ? []
              : [second],
        pagination: { total: 501, page, limit: 500 },
      })
    })
    const read = workspaceRegistry(() => "tlnc_test", undefined, false, false).read(table)
    if (scenario === "good") {
      const rows = await read
      expect(rows).toHaveLength(501)
      expect(rows[500]).toEqual({ id: rowId(500), cells: { code: "X", id: "PO-7" } })
    } else await expect(read).rejects.toThrow()
    expect(pages).toEqual([1, 2])
  },
)

it("withholds the read without a source revision or above the row bound", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const registry = workspaceRegistry(() => "tlnc_test", undefined, false, false)
  const table = {
    id,
    name: "Records",
    columns: ["id"],
    status: "ready",
    source_type: "api",
    row_count: 1,
  }
  await expect(registry.read(table)).rejects.toThrow("freshness")
  await expect(registry.read({ ...table, row_count: 2001 })).rejects.toThrow("2000")
  expect(fetch).not.toHaveBeenCalled()
})

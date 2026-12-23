import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { afterEach, expect, it, vi } from "vitest"
import { createPreviewServer } from "../../src/preview/server"
import { registerRegistryJobs, workspaceRegistry } from "../../src/tools/registry-jobs"

const clients: Client[] = []
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
  vi.unstubAllGlobals()
})

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0")
const name = "talonic_discover_data"
async function open(server: McpServer) {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "table-discovery-test", version: "1" })
  clients.push(client)
  await server.connect(a)
  await client.connect(b)
  async function call(args: Record<string, unknown> = {}) {
    return client.callTool({ name, arguments: args })
  }
  async function ok(args: Record<string, unknown> = {}) {
    const res = await call(args)
    expect(res.isError).toBeFalsy()
    const data = res.structuredContent as Record<string, any>
    expect(res.content).toEqual([{ type: "text", text: JSON.stringify(data) }])
    return data
  }
  return { client, call, ok }
}

function row(n: number, size = 8) {
  return {
    id: id(n),
    name: "Work orders " + n,
    status: n ? "ready" : "importing",
    source_type: "api",
    row_count: n,
    columns: Array.from({ length: size }, (_, i) => ({
      name: i === 7 ? "Café fee" : "Field " + i,
    })),
    source_meta: { private_note: "never in output" },
    updated_at: "2026-01-02T03:04:05Z",
  }
}

async function connected(n = 12) {
  const state = {
    data: Array.from({ length: n }, (_, i) => row(i)),
    workspace: "demo-1",
    denied: false,
  }
  const access = { scopes: ["read"], apps: [{ name: "extra-app-information" }] }
  const paths: string[] = []
  const fetch = vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input)
    paths.push(url.pathname)
    expect(init.method).toBe("GET")
    expect(url.search).toBe("")
    if (url.pathname === "/v1/capabilities")
      return Response.json({ ...access, workspace_id: state.workspace })
    if (url.pathname === "/v1/reference-data") {
      if (state.denied) return Response.json({ message: "denied" }, { status: 403 })
      return Response.json({ data: state.data })
    }
    if (url.pathname === "/v1/sources/connections")
      return Response.json({ sources: [{ name: "large-source-description" }] })
    throw Error("Unexpected route")
  })
  vi.stubGlobal("fetch", fetch)
  const server = new McpServer({ name: "registry", version: "1" })
  registerRegistryJobs(
    server,
    workspaceRegistry(() => "tlnc_test", undefined, false, true),
  )
  return { ...(await open(server)), state, paths }
}

const view = "tables"
it("keeps the complete response by default and avoids unrelated reads for the short view", async () => {
  const { ok, paths } = await connected()
  const old = await ok()
  expect(Object.keys(old).sort()).toEqual(["access", "sources", "synthetic", "tables"])
  expect(old.tables).toHaveLength(12)
  expect(old.sources.sources[0].name).toBe("large-source-description")
  expect(old.access.scopes).toEqual(["read"])
  paths.length = 0
  const first = await ok({ view })
  expect(paths).toEqual(["/v1/capabilities", "/v1/reference-data"])
  expect(first).toMatchObject({
    view,
    offset: 0,
    next: 10,
    total: 12,
    visible_tables: 12,
    synthetic: false,
  })
  expect(first.tables).toHaveLength(10)
  expect(first.tables[0]).toEqual({
    id: id(0),
    name: "Work orders 0",
    status: "importing",
    row_count: 0,
    column_count: 8,
    column_preview: ["Field 0", "Field 1", "Field 2", "Field 3", "Field 4", "Field 5"],
  })
  expect(JSON.stringify(first)).not.toMatch(
    /large-source|extra-app|private_note|never in output|workspace_id|demo-1/,
  )
})

it("matches literal names past the preview and normalizes only the comparison", async () => {
  const { ok, state } = await connected(2)
  state.data[1]!.columns[7]!.name = "Price[1].*"
  const found = await ok({ view, match: "  CAFE\u0301  " })
  expect(found).toMatchObject({ visible_tables: 2, total: 1, next: null })
  expect(found.tables[0]).toMatchObject({
    id: id(0),
    matching_column_count: 1,
    column_preview: ["Café fee"],
  })
  expect((await ok({ view, match: ".*" })).tables[0]).toMatchObject({
    id: id(1),
    column_preview: ["Price[1].*"],
  })
  const label = await ok({ view, match: "WORK ORDERS 0" })
  expect(label.tables[0]).toMatchObject({ matching_column_count: 0, column_count: 8 })
  expect((await ok({ view, table_id: id(1), match: "[1]" })).columns).toEqual(["Price[1].*"])
  expect(await ok({ view, match: "unknown" })).toMatchObject({
    tables: [],
    total: 0,
    visible_tables: 2,
    next: null,
  })
  state.data = []
  expect(await ok({ view })).toMatchObject({
    tables: [],
    total: 0,
    visible_tables: 0,
    next: null,
    note: expect.stringMatching(/visible/),
  })
})

it("pages whole table summaries despite reordering but refuses a changed view or caller", async () => {
  const { call, ok, state } = await connected()
  const first = await ok({ view })
  state.data.reverse()
  const again = { view, offset: first.next, digest: first.digest }
  const rest = await ok(again)
  expect(rest.next).toBeNull()
  expect(rest.tables.map((x: { id: string }) => x.id)).toEqual([id(10), id(11)])
  for (const invalid of [
    { ...again, match: "Work" },
    { ...again, offset: 12 },
    { ...again, table_id: id(0) },
    { view, offset: 10 },
  ]) {
    expect((await call(invalid)).isError).toBe(true)
  }
  state.workspace = "demo-2"
  expect((await call(again)).isError).toBe(true)
  state.workspace = "demo-1"
  state.data.pop()
  expect((await call(again)).isError).toBe(true)
  state.denied = true
  expect((await call(again)).isError).toBe(true)
})

it("keeps live counts and status current while rejecting changes to the visible schema", async () => {
  const { call, ok, state } = await connected()
  const first = await ok({ view })
  const more = { view, offset: first.next, digest: first.digest }
  for (const table of state.data) {
    table.row_count += 100
    table.status = "syncing"
    table.updated_at = "2026-03-04T05:06:07Z"
  }
  const rest = await ok(more)
  expect(rest.digest).toBe(first.digest)
  expect(rest.tables[0]).toMatchObject({ id: id(10), row_count: 110, status: "syncing" })
  state.data.push(row(12))
  const stale = await call(more)
  expect(stale.isError).toBe(true)
  expect(JSON.stringify(stale.content)).toContain("without offset or digest")
  state.data.pop()
  state.data[0]!.name += " revised"
  expect((await call(more)).isError).toBe(true)
  state.data[0] = row(0)
  state.data[0]!.columns[7]!.name += " revised"
  expect((await call(more)).isError).toBe(true)
})

it("allows other tables to change while paging a single table's columns", async () => {
  const { ok, state, call } = await connected(2)
  state.data[0] = row(0, 60)
  const input = { view, table_id: id(0) }
  const a = await ok(input)
  const more = { ...input, offset: a.next, digest: a.digest }
  state.data[0].row_count++
  state.data[0].status = "ready"
  state.data[0].updated_at = "2026-03-04T05:06:07Z"
  state.data[1] = row(3)
  expect((await ok(more)).columns).toEqual(state.data[0].columns.slice(50).map((x) => x.name))
  state.data[0].columns.push({ name: "New" })
  expect((await call(more)).isError).toBe(true)
  state.data[0] = row(0, 60)
  state.data[0].name += " renamed"
  expect((await call(more)).isError).toBe(true)
  state.data.shift()
  expect((await call(more)).isError).toBe(true)
})

it("pages columns by visible ID and preserves original order without reading any row", async () => {
  const { ok, state, paths, call } = await connected(1)
  state.data[0] = row(0, 124)
  const input = { view, table_id: id(0) }
  const a = await ok(input)
  expect(a).toMatchObject({ total: 124, next: 50, table_id: id(0) })
  const b = await ok({ ...input, offset: a.next, digest: a.digest })
  const c = await ok({ ...input, offset: b.next, digest: b.digest })
  expect(c.next).toBeNull()
  expect([...a.columns, ...b.columns, ...c.columns]).toEqual(
    state.data[0].columns.map((x) => x.name),
  )
  expect((await call({ ...input, table_id: id(7) })).isError).toBe(true)
  state.data[0].columns.reverse()
  expect((await call({ ...input, offset: b.next, digest: b.digest })).isError).toBe(true)
  expect(new Set(paths)).toEqual(new Set(["/v1/capabilities", "/v1/reference-data"]))
})

it("keeps serialized pages small, including escaped and multibyte names", async () => {
  const { ok, state, call } = await connected(4)
  for (const table of state.data)
    table.columns.forEach((v, n) => {
      v.name = '時😀"\\'.repeat(93) + n
    })
  let offset = 0
  let digest: string | undefined
  const seen: string[] = []
  for (let i = 0; i < 5; i++) {
    const result = await ok({ view, offset, digest })
    expect(Buffer.byteLength(JSON.stringify(result.tables))).toBeLessThanOrEqual(8192)
    expect(result.tables.length).toBeGreaterThan(0)
    seen.push(...result.tables.map((x: { id: string }) => x.id))
    if (result.next === null) break
    offset = result.next
    digest = result.digest
  }
  expect(seen).toEqual(state.data.map((t) => t.id))
  state.data[0]!.columns[0]!.name = "x".repeat(9000)
  expect((await ok({ view })).tables[0].column_preview).toEqual([])
  expect((await call({ view, table_id: id(0) })).isError).toBe(true)
  state.data.push(row(0))
  expect((await call({ view })).isError).toBe(true)
})

it("rejects incomplete or invalid arguments instead of silently expanding the result", async () => {
  const { paths, call } = await connected()
  for (const input of [
    { match: "a" },
    { table_id: id(0) },
    { offset: 0 },
    { view, match: "  " },
    { view, match: "x".repeat(129) },
    { view: "rows" },
    { view, table_id: "unknown" },
    { view, offset: -1 },
  ]) {
    expect((await call(input)).isError).toBe(true)
  }
  expect(paths).toEqual([])
})

it.each([false, true])(
  "keeps the fictional projection and scope clear (hosted %s)",
  async (hosted) => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const { ok, client } = await open(createPreviewServer(false, hosted))
    const spec = (await client.listTools()).tools.find((t) => t.name === name)!
    expect(spec.inputSchema.examples).toEqual([{}])
    const full = await ok()
    const found = await ok({ view, match: "issueid" })
    expect(full.tables).toHaveLength(3)
    expect(found.synthetic).toBe(true)
    expect(found.scope).toBe(full.scope)
    expect(found.total).toBeGreaterThan(0)
    expect(found.tables[0].column_preview).toContain("IssueId")
    const fields = await ok({ view, table_id: "Maintenance/jobs" })
    expect(fields.columns).toContain("IssueId")
    expect(fetch).not.toHaveBeenCalled()
  },
)

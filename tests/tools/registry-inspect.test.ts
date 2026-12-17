import { it, expect, vi, afterEach } from "vitest"
import { workspaceRegistry, runRecipe } from "../../src/tools/registry-jobs"

const ids = ["aaaaaaaa-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002"]
const recipe = {
  version: 1,
  mode: "workspace",

  left: { key: "id", table_id: ids[0] },
  right: { key: "id", table_id: ids[1] },
}
const registry = workspaceRegistry(() => "reader", undefined, false, false)
const page = {
  binding: "caller",
  status: "matched",
  total: 2,
  coverage: "complete",
  scope: "authorized table snapshots",
  sources: ids.map((id) => ({
    id,
    row_count: 2,
    updated: "today",
    synced: null,
    version: "a".repeat(64),
  })),
  bindings: ids.map((table_id) => ({ table_id, key: "id" })),
  digest: "b".repeat(64),
  next: 1,
  evidence: [{ state: "matched", key: "one" }],
  counts: { matched: 2 },
}
const last = { ...page, next: null, evidence: [{ state: "matched", key: "two" }] }
afterEach(() => vi.unstubAllGlobals())
function mock(...pages: unknown[]) {
  const fetch = vi.fn(async () => Response.json(pages.shift()))
  vi.stubGlobal("fetch", fetch)
  return fetch
}
const metadata = ids.map((id) => ({
  id,
  name: "Data",
  status: "ready",
  source_type: "upload",
  columns: [{ name: "id" }],
  row_count: 2,
  check_version: 2,
}))
it("uses the current snapshot API with or without key review", async () => {
  for (const key_review of [
    undefined,
    { missing: 0, possible_groups: 0, guidance: "Review identifiers" },
  ]) {
    const fetch = mock(...metadata, { ...page, key_review }, { ...last, key_review })
    const result = await runRecipe(registry, recipe)
    expect(result.evidence).toHaveLength(2)
    expect(result.key_review).toEqual(key_review)
    expect(fetch.mock.calls[3]).toMatchObject([
      expect.stringContaining("/inspect"),
      expect.objectContaining({ body: expect.stringContaining(page.digest) }),
    ])
  }
})
it.each([
  { digest: "f".repeat(64) },
  { next: 1 },
  { evidence: [] },
  { sources: page.sources.slice().reverse() },
  { status: "empty" },
  { evidence: [{ state: "different_amount" }] },
])("refuses a broken continuation %j", async (change) => {
  mock(...metadata, page, { ...last, ...change })
  await expect(runRecipe(registry, recipe)).rejects.toThrow()
})
it("refuses instructions or mixed modes before accessing the API", async () => {
  const fetch = mock()
  for (const extra of [
    { url: "https://invalid" },
    { mode: "sample" },
    { left: { key: "id" } },
    { left: { key: "id", amount: "price" } },
  ])
    await expect(runRecipe(registry, { ...recipe, ...extra })).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
})
it("discovers verified names and accepts uppercase UUID input", async () => {
  const table = {
    id: ids[0],
    name: "Example",
    columns: [{ name: "id" }],
    source_type: "upload",
    row_count: 2,
    status: "ready",
    verified_concepts: [{ column: "id", concept: "record" }],
  }
  mock({}, { data: [table] }, table)
  expect((await registry.inventory()).tables[0]).toMatchObject({
    verified_concepts: table.verified_concepts,
  })
  expect((await registry.table(ids[0]!.toUpperCase())).id).toBe(ids[0])
})
it("keeps other discovery evidence and asks for sign-in only on a confirmed reader issue", async () => {
  const sources = [{ name: "Current source" }]
  const fetch = mock({ read: true }, { data: [], table_access: "member_required" }, sources)
  const result = await workspaceRegistry(() => "reader", undefined, false, true).inventory()
  expect(result).toMatchObject({
    tables: [],
    access: { read: true },
    sources,
    table_access: "member_required",
    table_guidance: expect.stringContaining("sign in through Talonic"),
  })
  expect(fetch).toHaveBeenCalledTimes(3)
})
it("does not infer an identity failure or an empty workspace from a legacy list", async () => {
  mock({}, { data: [] })
  const result = await registry.inventory()
  expect(result.source_access).toBe("not_requested")
  expect(result.table_access).toBeUndefined()
  expect(result.table_guidance).toContain("may still contain data")
  expect(result.table_guidance).not.toContain("sign in")
})
it.each([403, 404])("keeps the other catalog when one returns %i", async (status) => {
  const workspace = workspaceRegistry(() => "reader", undefined, false, true)
  const table = {
    id: ids[0],
    name: "Visible",
    columns: [],
    source_type: "upload",
    row_count: 0,
    status: "ready",
  }
  const sources = [{ name: "Visible connection" }]
  const responses = [
    Response.json({}),
    Response.json({ data: [table] }),
    new Response("private detail", { status }),
    Response.json({}),
    new Response("private detail", { status }),
    Response.json(sources),
  ]
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => responses.shift()),
  )
  expect(await workspace.inventory()).toEqual({
    tables: [table],
    sources: null,
    access: {},
    source_access: "unavailable",
    source_guidance: expect.stringContaining("coverage is unknown"),
  })
  expect(await workspace.inventory()).toMatchObject({
    tables: [],
    sources,
    table_access: "unavailable",
  })
})
it.each([401, 429, 500])("propagates HTTP %i without continuing discovery", async (status) => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(new Response(null, { status }))
  vi.stubGlobal("fetch", fetch)
  await expect(
    workspaceRegistry(() => "reader", undefined, false, true).inventory(),
  ).rejects.toMatchObject({ status })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it("marks both gaps without suggesting a personal sign-in for an installation", async () => {
  mock({}, { data: [], table_access: "unavailable" })
  const inventory = await registry.inventory()
  expect(inventory).toMatchObject({ table_access: "unavailable", source_access: "not_requested" })
  expect(inventory.table_guidance).not.toContain("sign in")
})

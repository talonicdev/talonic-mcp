import { afterEach, describe, expect, it, vi } from "vitest"
import { collectionsConfigGroup } from "../../src/tools/collections-config"
import { runGroupTool } from "../../src/tools/_groups"
import { TOOL_GROUP_KEYS } from "../../src/tools/tool-groups"
import { createServer } from "../../src/server-factory"

const DOC = "0f3c9a1b-2d4e-4f60-8718-293a4b5c6d7e"
const COL = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"
const ctx = { getToken: () => "tlnc_key", baseUrl: undefined }
const tool = (name: string) => collectionsConfigGroup.tools.find((x) => x.name === name)!

function stub(body: unknown = {}, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}
const call = (m: ReturnType<typeof stub>) => {
  const [url, init] = m.mock.calls[0] as [string, RequestInit]
  return { url, method: init.method, body: init.body ? JSON.parse(init.body as string) : undefined }
}

afterEach(() => vi.unstubAllGlobals())

describe("collections configuration tools", () => {
  it("has the tool names the platform's MCP coverage lists", () => {
    expect(collectionsConfigGroup.tools.map((t) => t.name).sort()).toEqual(
      [
        "talonic_collections_apply_config",
        "talonic_collections_explain_document",
        "talonic_collections_get_config",
        "talonic_collections_list_directory",
        "talonic_collections_move_document",
        "talonic_collections_propose",
        "talonic_collections_save_directory",
        "talonic_collections_set_labels",
        "talonic_collections_set_parties",
      ].sort(),
    )
    expect(collectionsConfigGroup.probe.path).toBe("/v1/collections/config")
    expect(TOOL_GROUP_KEYS).toContain("collections_config")
  })

  it("get_config reads GET /v1/collections/config", async () => {
    const m = stub({ version: 1, collections: [] })
    const res = await runGroupTool(tool("talonic_collections_get_config"), ctx, {})
    expect(call(m)).toMatchObject({
      url: "https://api.talonic.com/v1/collections/config",
      method: "GET",
    })
    expect(res.content[0]!.text).toContain('"version":1')
  })

  it("apply_config previews by default", async () => {
    const m = stub({ dry_run: true, created: [] })
    const document = { version: 1, collections: [{ key: "clients", name: "Clients" }] }
    await runGroupTool(tool("talonic_collections_apply_config"), ctx, { document })
    expect(call(m)).toEqual({
      url: "https://api.talonic.com/v1/collections/config?dry_run=true",
      method: "PUT",
      body: { document },
    })
  })

  it("apply_config saves only with dry_run false, and passes prune and yaml", async () => {
    const m = stub({ dry_run: false })
    await runGroupTool(tool("talonic_collections_apply_config"), ctx, {
      yaml: "version: 1\n",
      dry_run: false,
      prune: true,
    })
    expect(call(m)).toEqual({
      url: "https://api.talonic.com/v1/collections/config?dry_run=false&prune=true",
      method: "PUT",
      body: { yaml: "version: 1\n" },
    })
  })

  it("apply_config refuses neither or both of document and yaml without a call", async () => {
    const m = stub()
    const none = await runGroupTool(tool("talonic_collections_apply_config"), ctx, {})
    const both = await runGroupTool(tool("talonic_collections_apply_config"), ctx, {
      document: { version: 1 },
      yaml: "version: 1",
    })
    expect(none.isError).toBe(true)
    expect(both.isError).toBe(true)
    expect(m).not.toHaveBeenCalled()
  })

  it("apply_config shows every problem of a 400", async () => {
    stub(
      {
        message: "The configuration has problems",
        details: { problems: ["collections[0].key: missing", "relationships[1]: unknown scope"] },
      },
      400,
    )
    const res = await runGroupTool(tool("talonic_collections_apply_config"), ctx, {
      document: { version: 1 },
    })
    expect(res.isError).toBe(true)
    expect(res.content[0]!.text).toContain("The configuration has problems")
    expect(res.content[0]!.text).toContain("relationships[1]: unknown scope")
  })

  it("propose posts to /v1/collections/proposal", async () => {
    const m = stub({ version: 1 })
    await runGroupTool(tool("talonic_collections_propose"), ctx, {})
    expect(call(m)).toMatchObject({
      url: "https://api.talonic.com/v1/collections/proposal",
      method: "POST",
    })
  })

  it("explain_document reads the document's collections", async () => {
    const m = stub({ document_id: DOC, labels: [], collections: [] })
    await runGroupTool(tool("talonic_collections_explain_document"), ctx, { document_id: DOC })
    expect(call(m)).toMatchObject({
      url: `https://api.talonic.com/v1/documents/${DOC}/collections`,
      method: "GET",
    })
  })

  it("set_labels patches traits and refuses an empty change", async () => {
    const m = stub({ effective: ["relationship:client"] })
    await runGroupTool(tool("talonic_collections_set_labels"), ctx, {
      document_id: DOC,
      add: ["relationship:client"],
      remove: ["relationship:supplier"],
    })
    expect(call(m)).toEqual({
      url: `https://api.talonic.com/v1/documents/${DOC}/traits`,
      method: "PATCH",
      body: { add: ["relationship:client"], remove: ["relationship:supplier"] },
    })
    vi.unstubAllGlobals()
    const none = stub()
    const res = await runGroupTool(tool("talonic_collections_set_labels"), ctx, {
      document_id: DOC,
      add: [],
    })
    expect(res.isError).toBe(true)
    expect(none).not.toHaveBeenCalled()
  })

  it("move_document posts from / to and refuses neither", async () => {
    const m = stub({ moved: true, from: null, to: COL })
    await runGroupTool(tool("talonic_collections_move_document"), ctx, {
      document_id: DOC,
      to: COL,
    })
    expect(call(m)).toEqual({
      url: `https://api.talonic.com/v1/documents/${DOC}/move`,
      method: "POST",
      body: { to: COL },
    })
    vi.unstubAllGlobals()
    const none = stub()
    const res = await runGroupTool(tool("talonic_collections_move_document"), ctx, {
      document_id: DOC,
    })
    expect(res.isError).toBe(true)
    expect(none).not.toHaveBeenCalled()
  })

  it("move_document surfaces a 403 as a tool error", async () => {
    stub({ message: "Only an owner may move documents into an account" }, 403)
    const res = await runGroupTool(tool("talonic_collections_move_document"), ctx, {
      document_id: DOC,
      to: COL,
    })
    expect(res.isError).toBe(true)
    expect(res.content[0]!.text).toContain("Only an owner")
  })

  it("set_parties puts the parties and the complete flag", async () => {
    const m = stub({ document_id: DOC, parties: [], pending: false })
    const parties = [{ id: "email:jane@acme.com", role: "from" }, { id: "domain:example.org" }]
    await runGroupTool(tool("talonic_collections_set_parties"), ctx, {
      document_id: DOC,
      parties,
      complete: true,
    })
    expect(call(m)).toEqual({
      url: `https://api.talonic.com/v1/documents/${DOC}/parties`,
      method: "PUT",
      body: { parties, complete: true },
    })
  })

  it("list_directory and save_directory use /v1/collections/directory", async () => {
    let m = stub({ entries: [] })
    await runGroupTool(tool("talonic_collections_list_directory"), ctx, {})
    expect(call(m)).toMatchObject({
      url: "https://api.talonic.com/v1/collections/directory",
      method: "GET",
    })
    vi.unstubAllGlobals()
    m = stub({ saved: 1, removed: 1, pending: 0 })
    const entries = [{ match_value: "domain:acme.com", relationship: "client" }]
    await runGroupTool(tool("talonic_collections_save_directory"), ctx, {
      entries,
      remove: [COL],
      wait: true,
    })
    expect(call(m)).toEqual({
      url: "https://api.talonic.com/v1/collections/directory",
      method: "PUT",
      body: { entries, remove: [COL], wait: true },
    })
    vi.unstubAllGlobals()
    const none = stub()
    const res = await runGroupTool(tool("talonic_collections_save_directory"), ctx, {})
    expect(res.isError).toBe(true)
    expect(none).not.toHaveBeenCalled()
  })

  it("marks reads read-only and the access-changing writes destructive", () => {
    for (const name of [
      "talonic_collections_get_config",
      "talonic_collections_propose",
      "talonic_collections_explain_document",
      "talonic_collections_list_directory",
    ])
      expect(tool(name).annotations.readOnlyHint, name).toBe(true)
    expect(tool("talonic_collections_apply_config").annotations.destructiveHint).toBe(true)
    expect(tool("talonic_collections_save_directory").annotations.destructiveHint).toBe(true)
    expect(tool("talonic_collections_set_labels").annotations.readOnlyHint).toBe(false)
  })

  it("is registered only when the group is included", () => {
    const off = createServer({ apiKey: "tlnc_test" }) as any
    expect(off._registeredTools["talonic_collections_get_config"]).toBeUndefined()
    const on = createServer({ apiKey: "tlnc_test", toolGroups: ["collections_config"] }) as any
    for (const t of collectionsConfigGroup.tools)
      expect(on._registeredTools[t.name], t.name).toBeDefined()
  })
})

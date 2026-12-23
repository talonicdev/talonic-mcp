import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { afterEach, expect, it, vi } from "vitest"
import { createPreviewServer } from "../src/preview/server"
import { main } from "../src/server"
import { createServer } from "../src/server-factory"

afterEach(() => vi.unstubAllGlobals())

async function open(server: ReturnType<typeof createPreviewServer>) {
  const client = new Client({ name: "local-test", version: "1" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  return client
}
it("exposes only offline evidence and paginates without duplicating linked rows", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const client = await open(createPreviewServer())
  try {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual([
      "talonic_build_app_draft",
      "talonic_discover_data",
      "talonic_explore",
      "talonic_monitor_mcp",
      "talonic_reconcile_records",
      "talonic_sample_search",
      "talonic_sample_trace",
      "talonic_search_across_sources",
    ])
    expect(tools.every((t) => t.annotations?.readOnlyHint && !t.annotations.openWorldHint)).toBe(
      true,
    )
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args })
      expect(r.isError).toBeFalsy()
      expect(r.structuredContent?.synthetic).toBe(true)
      return r.structuredContent as Record<string, any>
    }
    const first = await call("talonic_explore")
    expect(first.snapshot).toBe("0aecfeca15f27061786acace56c8d9a9e942760fd6a6ac7b76ad6e84a5e3bef7")
    expect(first.relationships).toHaveLength(2)
    expect(first.own_data.agent_trial.requires_permission).toBe(true)
    expect(first.own_data.no_account.note).toContain("approval")
    expect(client.getInstructions()).toContain("explicit permission")
    const signUp = new URL(first.own_data.no_account.sign_up)
    expect(signUp.origin + signUp.pathname).toBe("https://app.talonic.com/signup")
    expect(signUp.searchParams.get("landing_page")).toBe("/mcp-preview")
    expect(signUp.searchParams.get("utm_source")).toBe("mcp_preview")
    expect(signUp.searchParams.get("task")).toBe("reconcile")
    expect([...signUp.searchParams.keys()].sort()).toEqual(["landing_page", "task", "utm_source"])
    // The sample is already registered as "talonic", so the workspace server needs a name of its own.
    expect(first.own_data.has_account.claude_code).toContain(" talonic-workspace https://")
    expect(first.own_data.has_account.connect).toBe("https://mcp.talonic.com/mcp")
    expect(client.getInstructions()).toContain(first.own_data.has_account.connect)
    const search = await call("talonic_sample_search", { query: "InVoIcE" })
    expect(search.total).toBe(32)
    const value = search.evidence[0].cells.InvoiceNumber
    expect(value).toBe(first.example)
    const seen = new Set<string>()
    let offset: number | null = 0
    do {
      const trace: Record<string, any> = await call("talonic_sample_trace", { value, offset })
      expect(trace.aggregate).toMatchObject({ sum: 2767, records: 32, unit: "GBP net" })
      for (const row of trace.evidence) {
        if (row.via) expect(seen.has(row.via.path + ":" + row.via.record)).toBe(true)
        const id = row.path + ":" + row.record
        expect(seen.has(id)).toBe(false)
        seen.add(id)
      }
      offset = trace.next
    } while (offset !== null)
    expect(seen.size).toBe(96)
    expect(await call("talonic_sample_trace", { value: "unknown" })).toMatchObject({
      total: 0,
      aggregate: null,
      next: null,
    })
    const inventory = await call("talonic_discover_data")
    expect(inventory.tables).toHaveLength(3)
    const pair = {
      left: { table_id: inventory.tables[0].id, key: "IssueId" },
      right: { table_id: inventory.tables[1].id, key: "IssueId" },
    }
    const joined = await call("talonic_reconcile_records", pair)
    expect(joined.counts.matched).toBe(32)
    const last = await call("talonic_reconcile_records", {
      ...pair,
      digest: joined.digest,
      offset: joined.next,
    })
    expect(last.evidence).toHaveLength(7)
    expect(last.next).toBeNull()
    const draft = await call("talonic_build_app_draft", { name: "job-check", ...pair })
    expect(draft).toMatchObject({ validated: false, saved: false, worker: { arguments: pair } })
    expect((await call("talonic_monitor_mcp", { state: "failed" })).returned).toBe(1)
    const matches = await call("talonic_search_across_sources", {
      query: value,
      table_ids: [pair.left.table_id],
    })
    expect(matches.total).toBe(32)
    expect(matches.documents.documents[0].derived).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    await client.close()
  }
})
it.each([false, true])(
  "offers five runnable calls in a text-only task menu (approvals=%s)",
  async (approvals) => {
    const client = await open(createPreviewServer(approvals))
    try {
      const explore = "talonic_explore"
      const call = async (name: string, args?: Record<string, unknown>) => {
        const reply = await client.callTool({ name, arguments: args })
        expect(reply.isError).toBeFalsy()
        const text = reply.content[0]
        if (!text || text.type !== "text") throw Error("Missing tool result")
        return JSON.parse(text.text)
      }
      // Start from the first instruction, without reading a URL, resource or tool schema.
      const first = client
        .getInstructions()
        ?.slice(0, 100)
        .match(/Call (talonic_\w+) with (\{[^}]*\})/)
      if (!first?.[1] || !first[2]) throw Error("Missing first sample call")
      expect(first[1]).toBe(explore)
      const menu = await call(first[1], JSON.parse(first[2]))
      const overview = await call(explore)
      expect(await call(explore, { view: "overview" })).toEqual(overview)
      expect(menu).toMatchObject({ synthetic: true, snapshot: overview.snapshot })
      expect(menu.approval_sample).toBe(overview.approval_sample)
      expect(menu).not.toHaveProperty("evidence")
      expect(menu).not.toHaveProperty("own_data")
      expect(menu.tasks).toHaveLength(5)
      const seen = new Set<string>()
      for (const entry of menu.tasks) {
        seen.add(entry.tool)
        const result = await call(entry.tool, entry.arguments)
        expect(result).toMatchObject({ synthetic: true, snapshot: overview.snapshot })
        expect(entry.paginated).toBe(Array.isArray(result.evidence))
        if (entry.tool === overview.comparison.tool) {
          expect(entry.arguments).toEqual(overview.comparison.arguments)
          expect(result.counts).toMatchObject(approvals ? { different_amount: 2 } : { matched: 32 })
        }
      }
      expect(seen).toEqual(
        new Set([
          "talonic_discover_data",
          "talonic_search_across_sources",
          "talonic_reconcile_records",
          "talonic_monitor_mcp",
          "talonic_build_app_draft",
        ]),
      )
      expect(
        (await client.callTool({ name: explore, arguments: { view: "private" } })).isError,
      ).toBe(true)
    } finally {
      await client.close()
    }
  },
)

it("does not mix samples into an authenticated connection", async () => {
  const client = await open(createServer({ apiKey: "tlnc_test" }))
  try {
    const { tools } = await client.listTools()
    expect(tools.some((t) => t.name === "talonic_list_agent_tools")).toBe(true)
    expect(
      tools.some((t) => t.name === "talonic_explore" || t.name.startsWith("talonic_sample_")),
    ).toBe(false)
  } finally {
    await client.close()
  }
})
it("reports a rejected credential without printing it or selecting samples", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 401 })),
  )
  const err = vi.fn()
  expect(await main([], { TALONIC_API_KEY: "tlnc_invalid" }, vi.fn(), err)).toBe(1)
  expect(err.mock.calls[0][0]).toContain("rejected")
  expect(JSON.stringify(err.mock.calls)).not.toContain("tlnc_invalid")
})

it("exposes the approval comparison from discovery through both evidence pages", async () => {
  const client = await open(createPreviewServer(true))
  try {
    async function call(name: string, args: Record<string, unknown> = {}) {
      const r = await client.callTool({ name, arguments: args })
      expect(r.isError).toBeFalsy()
      return JSON.parse((r.content as { text: string }[])[0]!.text)
    }
    const { comparison, snapshot, own_data } = await call("talonic_explore")
    expect(own_data.has_account.claude_code).toContain(" talonic-workspace ")
    expect(own_data.no_account.sign_up).toBe(
      "https://app.talonic.com/signup?landing_page=%2Fmcp-preview&utm_source=mcp_preview&task=approvals",
    )
    expect(own_data.no_account.note).toContain("wait")
    expect(own_data.agent_trial.url).toBe("https://api.talonic.com/v1/auth/trial")
    const first = await call(comparison.tool, comparison.arguments)
    expect(first).toMatchObject({
      snapshot,
      next: 25,
      status: "review",
      recipe: { scenario: "approvals" },
    })
    const second = await call(comparison.tool, {
      ...comparison.arguments,
      offset: first.next,
      digest: first.digest,
    })
    expect(second).toMatchObject({ snapshot, next: null, digest: first.digest })
    expect(first.evidence).toContainEqual(
      expect.objectContaining({ key: "FX-101842", state: "different_amount" }),
    )
    expect(second.evidence).toContainEqual(
      expect.objectContaining({ key: "FX-102352", state: "different_amount" }),
    )
  } finally {
    await client.close()
  }
})

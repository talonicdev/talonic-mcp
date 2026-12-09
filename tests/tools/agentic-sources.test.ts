import { afterEach, describe, expect, it, vi } from "vitest"
import { agenticSourcesGroup } from "../../src/tools/agentic-sources"
import { runGroupTool } from "../../src/tools/_groups"
import { createServer } from "../../src/server-factory"

const ctx = { getToken: () => "tlnc_key", baseUrl: "https://api.example.test" }
const tool = (name: string) => agenticSourcesGroup.tools.find((x) => x.name === name)!

function stub(body: unknown = {}) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  )
  vi.stubGlobal("fetch", fetchMock)
  return () => {
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    return { url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined }
  }
}

afterEach(() => vi.unstubAllGlobals())

describe("agentic sources tools", () => {
  it("lists all, or one source by name", async () => {
    let call = stub({ data: [] })
    await runGroupTool(tool("talonic_agentic_sources"), ctx, {})
    expect(call()).toMatchObject({
      url: "https://api.example.test/v1/agentic-ingest/sources",
      method: "GET",
    })
    vi.unstubAllGlobals()
    call = stub({})
    await runGroupTool(tool("talonic_agentic_sources"), ctx, { source: "Card export" })
    expect(call().url).toBe("https://api.example.test/v1/agentic-ingest/sources/Card%20export")
  })

  it("creates and changes with the settings as the body", async () => {
    let call = stub({})
    await runGroupTool(tool("talonic_agentic_sources_create"), ctx, {
      name: "Expenses",
      key_columns: ["reference"],
      remind_every_days: 7,
    })
    expect(call()).toMatchObject({
      method: "POST",
      body: { name: "Expenses", key_columns: ["reference"], remind_every_days: 7 },
    })
    vi.unstubAllGlobals()
    call = stub({})
    await runGroupTool(tool("talonic_agentic_sources_update"), ctx, {
      source: "Expenses",
      remind_every_days: null,
    })
    expect(call()).toMatchObject({
      url: "https://api.example.test/v1/agentic-ingest/sources/Expenses",
      method: "PATCH",
      body: { remind_every_days: null },
    })
  })

  it("hands records in as the body of the source's records route", async () => {
    const call = stub({ inserted: 1 })
    await runGroupTool(tool("talonic_agentic_sources_add_records"), ctx, {
      source: "Expenses",
      records: [{ reference: "r1", amount: -5 }],
    })
    expect(call()).toEqual({
      url: "https://api.example.test/v1/agentic-ingest/sources/Expenses/records",
      method: "POST",
      body: { records: [{ reference: "r1", amount: -5 }] },
    })
  })

  it("is listed only when its probe passed", () => {
    const names = (s: any) => Object.keys(s._registeredTools)
    expect(names(createServer({ apiKey: "tlnc_test" }))).not.toContain("talonic_agentic_sources")
    expect(names(createServer({ apiKey: "tlnc_test", toolGroups: ["agentic_sources"] }))).toContain(
      "talonic_agentic_sources_add_records",
    )
  })
})

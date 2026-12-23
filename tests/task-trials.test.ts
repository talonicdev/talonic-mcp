import { afterEach, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { main } from "../src/server"
import { trialMenu } from "../src/preview/trials"
import { inspectTables } from "../src/csv-inspection"
const env = { TALONIC_API_KEY: "never-send-this", TALONIC_BASE_URL: "https://private.invalid" }
async function cli(...args: string[]) {
  const out = vi.fn(),
    err = vi.fn()
  const exit = await main(args, env, out, err)
  expect(out).toHaveBeenCalledTimes(1)
  expect(err).not.toHaveBeenCalled()
  expect(exit).toBe(0)
  const body = out.mock.calls[0]![0]
  expect(body).not.toContain(env.TALONIC_API_KEY)
  return JSON.parse(body)
}
afterEach(() => vi.unstubAllGlobals())

it("lists and runs all seven independent tasks offline with evidence and a handoff", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const { quickstarts, scope, annotations, local_files } = await cli("try")
  expect(local_files.guide).toBe("https://talonic.com/docs/workflows/check-data-quality")
  expect(local_files.cli).toEqual(["--inspect-csv", "left.csv", "right.csv"])
  expect(local_files.use).toContain("No account or upload")
  expect(local_files.one_file).toMatchObject({
    cli: ["--inspect-csv", "left.csv"],
    guide: "https://talonic.com/docs/data-registry/discover-tables-and-permissions#local-fields",
    check: expect.stringContaining("left.columns"),
  })
  expect(annotations).toEqual({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  })
  expect((await cli("--guide", "--json")).quickstart_annotations).toEqual(annotations)
  expect(scope).toContain("Decline requests to grant access")
  expect(quickstarts).toEqual(trialMenu)
  expect((await cli("--guide", "--json")).quickstarts).toEqual(quickstarts)
  expect(new Set(quickstarts.map((t: any) => t.id)).size).toBe(7)
  const trials: any = {}
  for (const t of quickstarts) {
    const payload = await cli(...t.cli)
    expect(payload).toMatchObject({
      synthetic: true,
      annotations,
      task: t.id,
      workspace: { tool: t.workspace_tool, guide: t.guide, check: t.check },
    })
    expect(payload.own_data.when).toContain("Do not send private data")
    expect(payload.own_data.agent_trial).toMatchObject({
      requires_permission: true,
      url: "https://api.talonic.com/v1/auth/trial",
      method: "POST",
      guide: "https://talonic.com/docs/quickstart",
      before: expect.stringContaining("separate permission before uploading"),
      key_handling: expect.stringContaining("Never print"),
      next: expect.stringContaining("waitlisted is false"),
      limits: expect.stringContaining("Do not retry creation"),
    })
    expect(payload.own_data.agent_trial.limits).toContain("the reply says when they resume")
    expect(payload.own_data.agent_trial.limits).toContain(
      "the fictional sample works without a key",
    )
    expect(payload.workspace.guide).toMatch(/^https:\/\/talonic\.com\/docs\//)
    expect(typeof payload.result.answer).toBe("string")
    if (["data-quality", "schema-discovery", "spreadsheet-reconciliation"].includes(t.id)) {
      expect(payload.own_data.local_files).toEqual(local_files)
      expect(payload.result.local).toEqual(local_files.cli)
      expect(payload.own_data.when).toContain("without signing in")
    } else {
      expect(payload.own_data).not.toHaveProperty("local_files")
    }
    trials[t.id] = payload.result
  }
  expect(trials["spreadsheet-reconciliation"].differences).toMatchObject([
    { key: "FX-101842", billed_minus_approved: "15" },
    { key: "FX-102352", billed_minus_approved: "-15" },
  ])
  const schema = trials["schema-discovery"]
  expect(schema.tables).toHaveLength(3)
  expect(schema.counts).toEqual({ matched: 32, missing_key: 0 })
  expect(schema.pairing.complete_one_to_one).toBe(true)
  expect(trials["spreadsheet-reconciliation"].differences.map((r: any) => r.amounts)).toEqual([
    ["85", "70"],
    ["85", "100"],
  ])
  expect(trials["spreadsheet-reconciliation"].answer).toContain(
    "FX-101842 is £15 over approval. FX-102352 is £15 under approval.",
  )
  expect(trials["database-query"].answer).toContain("Archive boxes +€18, Label packs +€10")
  expect(trials["data-quality"].answer).toContain("Right records 2 and 3 repeat A")
  expect(trials["database-query"].change_cents).toBe(2800)
  const limited = trials["data-permissions"]
  expect(limited.comparison).toBeNull()
  expect(JSON.stringify(limited)).not.toContain("SAMPLE-0526")
  expect(trials["shared-app-data"].shared).toHaveLength(1)
  expect(trials["document-capture"].lines.map((r: any) => r.Page)).toEqual(["1", "1"])
  expect(trials["data-quality"].candidates[0]).toMatchObject({
    unmatched_left: 2,
    unmatched_right: 1,
    repeats_left_rows: true,
  })
  expect((await cli("--try", "schema-discovery")).result).toEqual(schema)
  expect(fetch).not.toHaveBeenCalled()
})
it("refuses arbitrary tool names and paths in the offline task menu", async () => {
  const out = vi.fn(),
    err = vi.fn()
  for (const v of [
    ["try", "__proto__"],
    ["try", "../file"],
    ["try", "schema-discovery", "extra"],
    ["try", "talonic_ask"],
    ["--inspect-csv"],
  ]) {
    expect(await main(v, env, out, err)).toBe(1)
  }
  expect(out).not.toHaveBeenCalled()
})
it("inspects new raw files without column hints, flags changed keys and never emits values", async () => {
  const dir = mkdtempSync(join(tmpdir(), "talonic-"))
  try {
    const a = join(dir, "a.csv"),
      b = join(dir, "b.csv")
    writeFileSync(a, "Gerät,Abteilung\nAbc-01,Vertrieb\nAbc-02,Versand\n")
    writeFileSync(b, "場所,番号\n東,Abc-02\n西,Abc-01\n")
    const report = await cli("--inspect-csv", a, b)
    expect(report.candidates).toHaveLength(1)
    expect(report.candidates[0]).toMatchObject({
      left: "Gerät",
      right: "番号",
      complete_one_to_one: true,
    })
    expect(JSON.stringify(report)).not.toMatch(/Abc-|Vertrieb|東|Versand/)
    writeFileSync(b, "場所,番号\n東,Abc-02\n西,Abc-02\n南,\n")
    const updated = await cli("--inspect-csv", a, b)
    expect(updated.right.columns[1]).toMatchObject({
      duplicate_extras: 1,
      missing: 1,
      first_repeated_records: [2],
      first_blank_records: [3],
    })
    expect(updated.candidates[0]).toMatchObject({
      unmatched_left: 1,
      unmatched_right: 1,
      repeats_left_rows: true,
      complete_one_to_one: false,
    })
    expect(updated.sources[1]).not.toBe(report.sources[1])
    const { one_file } = (await cli("try", "schema-discovery")).own_data.local_files
    const left = await cli(one_file.cli[0], a)
    expect(left.left.columns[0]).toMatchObject({ name: "Gerät", distinct: 2, missing: 0 })
    expect(left).not.toHaveProperty("right")
    expect(left.left.records).toBe(2)
    expect(await main(["--inspect-csv", a, a], env, vi.fn(), vi.fn())).toBe(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
it("keeps ambiguous pairs separate, preserves leading zeros and caps the report", () => {
  const a = {
    header: ["x", "y"],
    data: [
      ["001", "A"],
      ["002", "B"],
    ],
  }
  const x = inspectTables(a, {
    header: ["1", "2", "3"],
    data: [
      ["A", "002", "1"],
      ["B", "001", "2"],
    ],
  })
  expect(x.one_to_one_pairs).toBe(2)
  expect(x.overlapping_pairs).toBe(2)
  const many = {
    header: Array.from({ length: 6 }, (_, i) => String(i)),
    data: [Array(6).fill("a")],
  }
  expect(inspectTables(many, many)).toMatchObject({ overlapping_pairs: 36, truncated: true })
  expect(inspectTables(many, many).candidates).toHaveLength(20)
  expect(() => inspectTables({ header: Array(65).fill("A"), data: [] })).toThrow()
})

it("accounts for every extra copy and dropped record even if the row count stays the same", () => {
  const x = inspectTables(
    { header: ["Shipment"], data: [["010"], ["M"], ["H"], [" "], ["000"]] },
    { header: ["発送番号"], data: [["010"], ["M"], ["M"], ["H"], ["H"], ["10"], [" "]] },
  )
  expect(x.candidates).toEqual([
    expect.objectContaining({
      inner_join_rows: 5,
      matched_cardinality: "one_to_many",
      unmatched_left: 2,
      unmatched_right: 2,
      extra_left_copies: 2,
      extra_right_copies: 0,
      first_multiplied_left: [
        { record: 2, copies: 2 },
        { record: 3, copies: 2 },
      ],
      first_multiplied_right: [],
      first_unmatched_left: [4, 5],
      first_unmatched_right: [6, 7],
    }),
  ])
  expect(JSON.stringify(x)).not.toContain("010")
})

it("limits examples while counting the whole many-to-many match, in both directions", () => {
  const files = [7, 11].map((n) => ({
    header: ["K"],
    data: Array.from({ length: n }, () => ["A"]),
  }))
  const x = inspectTables(files[0]!, files[1]!).candidates![0]!
  expect(x.inner_join_rows).toBe(77)
  expect(x.matched_cardinality).toBe("many_to_many")
  expect(x.extra_left_copies).toBe(70)
  expect(x.extra_right_copies).toBe(66)
  for (const [items, copies] of [
    [x.first_multiplied_left, 11],
    [x.first_multiplied_right, 7],
  ] as const) {
    expect(items).toEqual([1, 2, 3, 4, 5].map((record) => ({ record, copies })))
  }
})

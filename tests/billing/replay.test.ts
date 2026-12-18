import { expect, it } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { checkCsv } from "../../src/local-csv"
import { registerRegistryJobs } from "../../src/tools/registry-jobs"
import { fixture, definition, approved } from "./fixture"
import { resolve, review } from "./replay"

it("resolves fresh IDs, builds an unsaved app draft and checks access again on correction and revocation", async () => {
  const { registry, tables, deny, reads } = await fixture()
  const pair = await resolve(registry, definition)
  const server = new McpServer({ name: "fixture", version: "1" })
  registerRegistryJobs(server, registry)
  const client = new Client({ name: "proof", version: "1" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  try {
    const draft = await client.callTool({
      name: "talonic_build_app_draft",
      arguments: { name: "billing-review", left: pair.left, right: pair.right },
    })
    expect(draft.structuredContent).toMatchObject({ saved: false, recipe: pair })
    const first = await review(registry, definition, approved)
    expect(first.counts).toMatchObject({ matched: 30, different_amount: 2 })
    expect(first.comparison.amounts?.totals).toEqual({
      left: "2767",
      right: "2767",
      left_minus_right: "0",
    })
    const changed = tables[0]!.rows.find((r) => r.service_ref === "FX-101842")!
    changed.charged_net_gbp = "70.00"
    const corrected = await review(registry, definition, approved)
    expect(corrected.counts).toMatchObject({ matched: 31, different_amount: 1 })
    expect(corrected.comparison.amounts?.totals?.left_minus_right).toBe("-15")
    expect(corrected.digest).not.toEqual(first.digest)
    expect(corrected.recipe).toEqual(first.recipe)
    const before = reads()
    deny()
    await expect(review(registry, definition, approved)).rejects.toMatchObject({ status: 403 })
    expect(reads()).toBe(before)
    const other = await fixture()
    expect((await resolve(other.registry, definition)).left.table_id).not.toBe(pair.left.table_id)
  } finally {
    await client.close()
    await server.close()
  }
})
it("refuses ambiguous, changed or incomplete input", async () => {
  const { tables, registry } = await fixture()
  await expect(
    review(registry, { ...definition, sides: [...definition.sides].reverse() }, approved),
  ).rejects.toThrow("definition")
  tables.push({ ...tables[0]!, id: randomUUID() })
  await expect(review(registry, definition, approved)).rejects.toThrow("unique")
  tables.pop()
  tables[0]!.row_count = 51
  await expect(review(registry, definition, approved)).rejects.toThrow("complete page")
  tables[0]!.row_count = 32
  tables[0]!.rows.pop()
  await expect(review(registry, definition, approved)).rejects.toThrow("incomplete")
})
it("replays the local CSV recipe after a correction without remapping", async () => {
  const { tables } = await fixture()
  const dir = mkdtempSync(join(tmpdir(), "billing-"))
  try {
    const paths = tables.map((_, i) => join(dir, i + ".csv"))
    function exportFiles() {
      tables.forEach((t, i) => {
        const { key, amount } = definition.sides[i]!
        writeFileSync(
          paths[i]!,
          [key + "," + amount, ...t.rows.map((r) => r[key] + "," + r[amount])].join("\n"),
        )
      })
    }
    exportFiles()
    const reports: string[] = []
    const out = (s: string) => reports.push(s)
    const fail = (s: string) => {
      throw Error(s)
    }
    const [l, r] = definition.sides
    expect(
      checkCsv(
        ["--compare-csv", paths[0]!, l!.key, paths[1]!, r!.key, "--amount", l!.amount, r!.amount],
        out,
        fail,
      ),
    ).toBe(2)
    const first = JSON.parse(reports[0]!)
    expect(first.counts.different_amount).toBe(2)
    const recipe = join(dir, "selection.json")
    writeFileSync(recipe, JSON.stringify(first.recipe))
    tables[0]!.rows.find((r) => r.service_ref === "FX-101842")!.charged_net_gbp = "70.00"
    exportFiles()
    expect(checkCsv(["--check-csv", recipe, ...paths], out, fail)).toBe(2)
    expect(JSON.parse(reports[1]!)).toMatchObject({
      changed_since_baseline: { left: true, right: false },
      counts: { matched: 31, different_amount: 1 },
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

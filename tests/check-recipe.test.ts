import { expect, it, vi } from "vitest"
import { main } from "../src/server"
import { previewRecipe, previewRegistry } from "../src/preview/server"
import { runRecipe } from "../src/tools/registry-jobs"

it("runs an explicit offline example and emits reusable selectors without credentials or rows", async () => {
  const out = vi.fn()
  expect(await main(["--check-sample"], { TALONIC_API_KEY: "secret" }, out)).toBe(0)
  const result = JSON.parse(out.mock.calls[0]![0])
  expect(result).toMatchObject({ synthetic: true, status: "matched", counts: { matched: 32 } })
  expect(result.recipe).toEqual(previewRecipe())
  expect(result.evidence).toHaveLength(32)
  expect(JSON.stringify(result)).not.toContain("secret")
  expect((await runRecipe(previewRegistry(), result.recipe)).digest).toBe(result.digest)
})
it("rechecks current values and distinguishes changed, missing and empty records", async () => {
  const registry = previewRegistry()
  const recipe = previewRecipe()
  const capture = registry.read
  let change = "changed"
  registry.read = async (t) => {
    const rows = await capture(t)
    if (change === "empty") return []
    if (t.id === recipe.right.table_id) return rows
    if (change === "missing") return rows.slice(1)
    return rows.map((r, i) => (i ? r : { ...r, cells: { ...r.cells, [recipe.left.key]: "other" } }))
  }
  const changed = await runRecipe(registry, recipe)
  expect(changed).toMatchObject({
    status: "review",
    counts: { matched: 31, left_only: 1, right_only: 1 },
  })
  change = "missing"
  expect(await runRecipe(registry, recipe)).toMatchObject({
    status: "review",
    counts: { matched: 31, right_only: 1 },
  })
  change = "empty"
  expect(await runRecipe(registry, recipe)).toMatchObject({ status: "empty", evidence: [] })
})
it("rejects foreign modes, versions and extra instructions before reading any data", async () => {
  const registry = previewRegistry()
  const spy = vi.spyOn(registry, "table")
  for (const patch of [
    { mode: "workspace" },
    { version: 2 },
    { url: "https://example.org" },
    { token: "secret" },
  ]) {
    await expect(runRecipe(registry, { ...previewRecipe(), ...patch })).rejects.toThrow()
  }
  expect(spy).not.toHaveBeenCalled()
})

it("reports offsetting differences and keeps the approval recipe in its own projection", async () => {
  const out = vi.fn()
  expect(await main(["--check-approvals"], { TALONIC_API_KEY: "secret" }, out)).toBe(2)
  const report = JSON.parse(out.mock.calls[0]![0])
  expect(report).toMatchObject({
    synthetic: true,
    snapshot: "217164d7fd4beca934ca39da1c2682643c7c519f3ddebb5e75476bdb29b3dbf8",
    status: "review",
    counts: { matched: 30, different_amount: 2 },
    recipe: { scenario: "approvals" },
  })
  expect(report.evidence.filter((r: { state: string }) => r.state !== "matched")).toEqual([
    {
      key: "FX-101842",
      state: "different_amount",
      left: ["3"],
      right: ["3"],
      amounts: ["85", "70"],
    },
    {
      key: "FX-102352",
      state: "different_amount",
      left: ["65"],
      right: ["70"],
      amounts: ["85", "100"],
    },
  ])
  for (const side of [0, 1]) {
    expect(
      report.evidence.reduce(
        (sum: number, row: { amounts: string[] }) =>
          sum + Math.round(Number(row.amounts[side]) * 100),
        0,
      ),
    ).toBe(276700)
  }
  expect((await runRecipe(previewRegistry(true), report.recipe)).digest).toBe(report.digest)
  await expect(runRecipe(previewRegistry(), report.recipe)).rejects.toThrow()
  await expect(runRecipe(previewRegistry(true), previewRecipe())).rejects.toThrow()
  expect(await main(["--sample-approvals"], { TALONIC_API_KEY: "secret" }, out, vi.fn())).toBe(1)
})

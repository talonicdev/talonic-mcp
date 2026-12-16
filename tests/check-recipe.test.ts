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

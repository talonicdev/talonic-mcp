import { expect, it } from "vitest"
import { jsonOk } from "../../src/tools/_shared"
import { runRecipe, type Registry } from "../../src/tools/registry-jobs"

it("keeps customer objects as successful results regardless of field names", () => {
  for (const row of [
    { status: "failed" },
    { error: "item issue" },
    { status: "error", error: "data" },
    { ok: false },
    { success: false },
    { is_error: true },
  ]) {
    expect(jsonOk(row).isError).toBeUndefined()
    expect(jsonOk(row).structuredContent).toEqual(row)
  }
})

it("keeps variants, duplicate citations and blank rows outside exact matches", async () => {
  const registry: Registry = {
    sample: "test",
    table: async (id) => ({
      id,
      name: id,
      columns: ["code"],
      status: "ready",
      row_count: 4,
      source_type: "csv",
    }),
    read: async ({ id }) =>
      (id === "a" ? [null, "XX", "XX", "K"] : [" ", " xx ", 1.5, "K"]).map((code, n) => ({
        id: id + n,
        cells: { code },
      })),
    inventory: async () => ({ tables: [], access: {}, sources: {} }),
    documents: async () => [],
  }
  const r = await runRecipe(registry, {
    version: 1,
    mode: "sample",
    left: { table_id: "a", key: "code" },
    right: { table_id: "b", key: "code" },
  })
  expect(r).toMatchObject({
    counts: { missing_key: 3, matched: 1, duplicate: 1, possible_match: 1 },
    key_review: { missing: 3, possible_groups: 1 },
  })
})

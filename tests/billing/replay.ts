import { createHash } from "node:crypto"
import { runRecipe, type Registry, type Table } from "../../src/tools/registry-jobs"

// Portable definition for the controlled proof. Never move a resolved ID between readers.
export interface Definition {
  revision: string
  sides: readonly { key: string; amount: string }[]
}

export async function resolve(registry: Registry, definition: Definition) {
  if (registry.sample || definition.sides.length !== 2) throw Error("Workspace definition required")
  const { tables } = await registry.inventory()
  const [left, right] = definition.sides.map(({ key, amount }) => {
    const candidates = tables.filter((t) => t.columns.includes(key) && t.columns.includes(amount))
    if (candidates.length !== 1 || key === amount) throw Error("Needs a unique permitted source")
    const t = candidates[0]!
    if (t.status !== "ready" || t.row_count > 50) throw Error("Requires one complete page")
    return { key, amount, table_id: t.id }
  })
  if (!left || !right || left.table_id === right.table_id)
    throw Error("Requires two distinct sources")
  return { version: 1, mode: "workspace", left, right }
}

export const revisionOf = (d: Definition) =>
  createHash("sha256")
    .update(JSON.stringify([d.revision, d.sides.map((s) => [s.key, s.amount])]))
    .digest("hex")
export async function review(registry: Registry, definition: Definition, approvedRevision: string) {
  if (!approvedRevision || revisionOf(definition) !== approvedRevision)
    throw Error("Review changed definition")
  const recipe = await resolve(registry, definition)
  const read = async (t: Table) => {
    if (t.row_count > 50) throw Error("Requires one complete page")
    const rows = await registry.read(t)
    if (rows.length !== t.row_count) throw Error("Incomplete evidence")
    return rows
  }
  const result = await runRecipe({ ...registry, read }, recipe)
  if (!result.comparison.complete_one_to_one || !result.comparison.amounts?.totals)
    throw Error("Cannot verify pair totals")
  return result
}

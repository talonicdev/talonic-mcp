import { randomUUID } from "node:crypto"
import { workspaceRegistry } from "../../src/tools/registry-jobs"
import { withFetch } from "../../src/tools/_http"
import { previewRegistry } from "../../src/preview/server"
import { task } from "./task"
import { revisionOf } from "./replay"
export const definition = {
  revision: "fixture-1",
  sides: [
    { key: "service_ref", amount: "charged_net_gbp" },
    { key: "approval_ref", amount: "allowed_net_gbp" },
  ],
}
export const approved = revisionOf(definition)
export async function fixture() {
  const sample = previewRegistry(true)
  const tables = await Promise.all(
    [task.replay.left, task.replay.right].map(async (s, i) => {
      const side = definition.sides[i]!
      const rows = await sample.read(await sample.table(s.table_id))
      return {
        id: randomUUID(),
        name: randomUUID(),
        status: "ready",
        row_count: rows.length,
        source_type: "file",
        columns: [{ name: side.key }, { name: side.amount }],
        rows: rows.map((r) => ({
          id: randomUUID(),
          [side.key]: String(r.cells[s.key]),
          [side.amount]: String(r.cells[s.amount!]),
        })),
      }
    }),
  )
  let permitted = true
  let reads = 0
  const registry = workspaceRegistry(
    withFetch(
      () => "synthetic",
      async (url) => {
        const path = new URL(String(url)).pathname
        if (path === "/v1/capabilities") return Response.json({})
        if (path === "/v1/reference-data")
          return Response.json({ data: tables.map(({ rows: _, ...t }) => t) })
        if (path === "/v1/apps/manifest/validate") return Response.json({ valid: true })
        const t = tables.find((t) => path.split("/")[3] === t.id)
        if (!t || !permitted) return Response.json({ message: "Access denied" }, { status: 403 })
        if (path.endsWith("/rows")) {
          reads++
          return Response.json({
            data: t.rows,
            pagination: { page: 1, limit: 500, total: t.row_count },
          })
        }
        const { rows: _, ...meta } = t
        return Response.json(meta)
      },
    ),
    "https://fixture.invalid",
    false,
    false,
  )
  return {
    tables,
    registry,
    deny: () => {
      permitted = false
    },
    reads: () => reads,
  }
}

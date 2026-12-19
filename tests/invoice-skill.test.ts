import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

it("ships the reviewed invoice and approval rows inside the standalone skill", () => {
  const skill = readFileSync("skills/talonic-invoice-reconciliation/SKILL.md", "utf8")
  const source = JSON.parse(readFileSync("src/preview/approval-sample.json", "utf8"))
  const snapshot = createHash("sha256").update(JSON.stringify(source)).digest("hex")
  expect(skill).toContain(snapshot)

  const blocks = [...skill.matchAll(/```json\n([\s\S]*?)\n```/g)]
  expect(blocks).toHaveLength(1)
  const tables = JSON.parse(blocks[0]![1]!)
  expect(tables).toHaveLength(2)
  for (const [path, key, amount] of [
    ["Maintenance/jobs", "IssueId", "InvoiceAmountNet"],
    ["Maintenance/issues", "MaintenanceRef", "ApprovedNet"],
  ] as const) {
    const original = source.tables.find((table: { path: string }) => table.path === path)
    const columns = ["record_id", ...original.columns]
    const selected = ["record_id", key, amount]
    expect(tables).toContainEqual({
      table: path,
      columns: selected,
      rows: original.rows.map((row: unknown[]) =>
        selected.map((name) => row[columns.indexOf(name)]),
      ),
    })
  }
})

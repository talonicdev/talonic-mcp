import { amountTotals } from "./tools/amount-totals.js"

// Shared exact-key evidence and totals. No access to files, accounts or network.
export type RecordRow = { id: string; cells: Record<string, unknown> }
type Side = { table_id: string; key: string; amount?: string }
export function value(row: RecordRow, column: string) {
  const v = Object.hasOwn(row.cells, column) ? row.cells[column] : null
  if (typeof v === "number" && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER))
    throw Error("Unsafe numeric value. Import it as text.")
  if (typeof v !== "string" && typeof v !== "number") return null
  return String(v).trim() ? String(v) : null
}
function decimal(s: string | null) {
  if (!s || !/^[-+]?\d+(\.\d+)?$/.test(s)) return null
  const [whole, fraction] = s.replace(/^[-+]/, "").split(".")
  const tail = fraction?.replace(/0+$/, "")
  const n = whole!.replace(/^0+(?=\d)/, "") + (tail ? "." + tail : "")
  return n === "0" || !s.startsWith("-") ? n : "-" + n
}
export function compare(left: Side, right: Side, a: RecordRow[], b: RecordRow[]) {
  const groups = new Map<string, { left: RecordRow[]; right: RecordRow[] }>()
  const missing: { side: "left" | "right"; row_id: string }[] = []
  function index(rows: RecordRow[], side: "left" | "right", column: string) {
    for (const row of rows) {
      const k = value(row, column)
      if (k === null) {
        missing.push({ side, row_id: row.id })
        continue
      }
      const group = groups.get(k) ?? { left: [], right: [] }
      group[side].push(row)
      groups.set(k, group)
    }
  }
  index(a, "left", left.key)
  index(b, "right", right.key)
  const evidence = Array.from(groups, ([k, g]) => {
    const l = left.amount ? decimal(g.left[0] ? value(g.left[0], left.amount) : null) : null
    const r = right.amount ? decimal(g.right[0] ? value(g.right[0], right.amount) : null) : null
    const state =
      g.left.length > 1 || g.right.length > 1
        ? "duplicate"
        : !g.left.length
          ? "right_only"
          : !g.right.length
            ? "left_only"
            : !left.amount
              ? "matched"
              : l === null || r === null
                ? "invalid_amount"
                : l !== r
                  ? "different_amount"
                  : "matched"
    return {
      key: k,
      state: state as typeof state,
      left: g.left.map((x) => x.id),
      right: g.right.map((x) => x.id),
      ...(left.amount && g.left.length === 1 && g.right.length === 1 ? { amounts: [l, r] } : {}),
    }
  })
  const counts: Record<string, number> = { missing_key: missing.length }
  for (const row of evidence) counts[row.state] = (counts[row.state] ?? 0) + 1
  const paired = (counts.matched ?? 0) + (counts.different_amount ?? 0)
  const complete = paired > 0 && paired === a.length && paired === b.length
  const comparison = {
    left_records: a.length,
    right_records: b.length,
    basis: left.amount ? ("key_and_amount" as const) : ("key_only" as const),
    complete_one_to_one: complete,
    ...(left.amount && right.amount
      ? {
          amounts: {
            order: ["left", "right"],
            left_column: left.amount,
            right_column: right.amount,
            totals: amountTotals(evidence, complete),
            interpretation:
              "Totals require a valid one-to-one pairing and decimals up to 256 characters. Equal totals can hide row differences. Verify units before use.",
          },
        }
      : {}),
  }
  return {
    counts,
    comparison,
    evidence: [...missing.map((m) => ({ ...m, state: "missing_key" as const })), ...evidence],
  }
}

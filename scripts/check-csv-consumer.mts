// Compiled against the installed package in a clean consumer directory.
import {
  compareCsv,
  CsvInputError,
  type CsvRules,
  type CsvReport,
  type CsvInput,
} from "@talonic/mcp/csv"

async function check(a: Uint8Array, b: CsvInput, next: CsvInput) {
  const rules: CsvRules = {
    left: { key: "ID", amount: "Billed" },
    right: { key: "Ref", amount: "Approved" },
  }
  const { report, sameBytes } = await compareCsv(a, b, rules)
  if (sameBytes) throw new CsvInputError("Verify both sources.")
  const replay: CsvReport = (await compareCsv(a, next, report.recipe)).report
  const status: "empty" | "review" | "matched" = replay.status
  const keys = replay.evidence.map((row) => (row.state === "missing_key" ? row.row_id : row.key))
  return { status, keys }
}
export { check }

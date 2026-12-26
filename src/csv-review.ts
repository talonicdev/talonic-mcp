import { amountTotals } from "./tools/amount-totals.js"
import type { CsvReport } from "./csv-check.js"

// Treat user-controlled cells as data, including newlines, terminal controls
// and bidi overrides. Never print file paths or build commands from headers.
const quote = (s: string) =>
  JSON.stringify(s).replace(
    /[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  )
// Render the same record-to-amount mapping in the CLI and offline checker.
// Never substitute zero for an absent, malformed or unavailable amount.
export function citedRecords(report: CsvReport, side: "left" | "right", ids: string[]) {
  const values = report.unpaired_amounts?.[side]
  return ids
    .map((id) => {
      const amount = values?.[id]
      return amount === undefined ? id : id + " (" + (amount ?? "unavailable") + ")"
    })
    .join(", ")
}

export function reviewCsv(report: CsvReport) {
  const {
    comparison,
    counts,
    evidence,
    recipe,
    sources,
    key_review,
    changed_since_baseline: changes,
  } = report
  const totals = comparison.amounts?.totals
  const lines = [
    "Talonic  /  Local CSV comparison",
    report.status === "empty"
      ? "Empty input. No agreement established."
      : report.status === "matched"
        ? comparison.amounts
          ? "All keys and amounts match."
          : "All keys match. Amounts were not checked."
        : "Review needed. See exceptions below.",
    "Left records " + sources.left.records + "   Right records " + sources.right.records,
    Object.entries(counts)
      .map(([name, n]) => name.replaceAll("_", " ") + " " + n)
      .join("   "),
    "Counts group exact keys. Missing keys count individual records.",
  ]
  if (comparison.amounts) {
    lines.push(
      "Unit " +
        (recipe.currency ?? "unspecified, confirm both sides use the same unit") +
        "   Format " +
        (recipe.locale ?? "decimal point"),
    )
    lines.push(
      totals
        ? "Left total " +
            totals.left +
            "   Right total " +
            totals.right +
            "   Left minus right " +
            totals.left_minus_right
        : "Totals withheld. Check unique keys, amounts and decimal length.",
    )
  }
  lines.push("", "Sources and changes since saved baseline")
  for (const side of ["left", "right"] as const) {
    const { key, amount } = recipe[side]
    lines.push(
      side +
        "   key " +
        quote(key) +
        (amount ? "   amount " + quote(amount) : "") +
        "   " +
        (!changes ? "first comparison" : changes[side] ? "file changed" : "file unchanged"),
      "SHA-256 " + sources[side].sha256,
    )
  }
  if (report.status === "review") {
    lines.push(
      "",
      "Exceptions by data record, starting at 1 after the header and skipping empty lines",
      ...(report.unpaired_amounts
        ? ["Unpaired amounts appear in parentheses after their record numbers."]
        : []),
    )
    for (const row of evidence) {
      if (row.state === "matched") continue
      if (!("key" in row)) {
        lines.push(
          "missing key   " +
            row.side +
            " " +
            citedRecords(report, row.side, [row.row_id]) +
            "   matches nothing",
        )
        continue
      }
      let detail =
        row.state.replaceAll("_", " ") +
        "   " +
        quote(row.key) +
        "   left " +
        (citedRecords(report, "left", row.left) || "—") +
        "   right " +
        (citedRecords(report, "right", row.right) || "—")
      if (row.amounts) {
        const delta = amountTotals([row], true)?.left_minus_right
        detail += "   amounts " + row.amounts.map((v) => v ?? "invalid").join(" vs ")
        if (delta !== undefined)
          detail += "   difference " + (delta.startsWith("-") ? "" : "+") + delta
      }
      lines.push(detail)
    }
    if (key_review.possible_matches.length) {
      lines.push("", "Possible matches for review only. Exact counts remain unchanged.")
      for (const pair of key_review.possible_matches)
        lines.push(
          "left " +
            pair.left.map(quote).join(", ") +
            "   right " +
            pair.right.map(quote).join(", "),
        )
    }
  }
  lines.push(
    "",
    "Private report. Share only with authorized readers.",
    "With the saved recipe and replacement files in the same roles, run the installed CLI.",
    "talonic-mcp --check-csv check.json left.csv right.csv --review",
  )
  return lines.join("\n")
}

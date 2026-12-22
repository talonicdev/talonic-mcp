import { browserRuntime } from "../../src/csv-browser-runtime.js"
import { inspectTables } from "../../src/csv-inspection.js"
import { csvReader, InputError, maxBytes, type CsvRecipe } from "../../src/csv-check.js"
import { loadPair, parseInputTable, parseRecipe, readInput } from "../../src/csv-files.js"
import { compareCsv } from "../../src/csv-browser.js"
import { reviewCsv } from "../../src/csv-review.js"

export type Request =
  | { kind: "inspect"; file: File; side: "left" | "right" }
  | { kind: "rules"; file: File }
  | { kind: "overlap"; left: File; right: File }
  | { kind: "compare"; left: File; right: File; rules: CsvRecipe }

export async function execute(req: Request) {
  if (!globalThis.crypto?.subtle)
    throw new InputError(
      "This browser cannot verify file fingerprints. Open the downloaded page in a current desktop browser or use the CLI.",
    )
  if (req.kind === "inspect") {
    const { text } = await readInput(
      req.file,
      req.side === "left" ? "First file" : "Second file",
      maxBytes,
    )
    const table = parseInputTable(text, req.side, browserRuntime.parse)
    return { kind: "columns", header: table.header, records: table.data.length } as const
  }
  if (req.kind === "rules") {
    const { text } = await readInput(req.file, "Rules file", 16384)
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw new InputError("The rules file must contain valid JSON.")
    }
    const rules = parseRecipe(raw)
    csvReader(rules)
    return { kind: "rules", rules } as const
  }
  if (req.kind === "overlap") {
    const { left, right, sameBytes } = await loadPair(req.left, req.right, browserRuntime)
    return {
      kind: "overlap",
      check: {
        mode: "inspection",
        sources: [left.sha256, right.sha256],
        ...inspectTables(left.table, right.table),
      },
      sameBytes,
    } as const
  }
  const { report, sameBytes } = await compareCsv(req.left, req.right, req.rules)
  return { kind: "report", report, text: reviewCsv(report), sameBytes } as const
}
export type Result = Awaited<ReturnType<typeof execute>> | { kind: "error"; message: string }

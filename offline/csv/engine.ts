import { browserRuntime } from "../../src/csv-browser-runtime.js"
import { inspectTables } from "../../src/csv-inspection.js"
import { csvReader, InputError, maxBytes, type CsvRecipe } from "../../src/csv-check.js"
import {
  loadCsv,
  loadPair,
  parseInputTable,
  parseRecipe,
  readInput,
  type CsvInput,
} from "../../src/csv-files.js"
import { compareCsv } from "../../src/csv-browser.js"
import { reviewCsv } from "../../src/csv-review.js"
import { maxRuleBytes } from "../../src/csv-size.js"

export type Request<T = File> =
  | { kind: "inspect"; file: T; side: "left" | "right" }
  | { kind: "rules"; file: T }
  | { kind: "profile"; file: T; side: "left" | "right" }
  | { kind: "overlap"; left: T; right: T }
  | { kind: "compare"; left: T; right: T; rules: CsvRecipe }

export async function execute(req: Request<CsvInput>) {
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
    const table = parseInputTable(text, req.side, browserRuntime.parse, (name) =>
      JSON.stringify(name.length > 80 ? name.slice(0, 79) + "…" : name).replace(
        /[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
        (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
      ),
    )
    return { kind: "columns", header: table.header, records: table.data.length } as const
  }
  if (req.kind === "rules") {
    const { text } = await readInput(req.file, "Rules file", maxRuleBytes)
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
  if (req.kind === "profile") {
    const { table, sha256 } = await loadCsv(req.file, req.side, browserRuntime)
    return {
      kind: "profile",
      check: { mode: "inspection", sources: [sha256], ...inspectTables(table) },
    } as const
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

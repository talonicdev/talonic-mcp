import { createHash } from "node:crypto"
import { readFileSync, statSync } from "node:fs"
import { parse } from "csv-parse/sync"
import { inspectTables } from "./csv-inspection.js"
import { reviewCsv } from "./csv-review.js"
import {
  csvReader,
  csvRecipe,
  csvReport,
  csvRows,
  InputError,
  maxBytes,
  parseTable,
  type CsvRecipe,
} from "./csv-check.js"
export type { CsvReport } from "./csv-check.js"

// CLI only. Neither an MCP call nor the saved recipe can name a file.
function read(path: string, label: string, limit: number) {
  try {
    const before = statSync(path)
    if (!before.isFile() || before.size > limit) throw Error()
    const bytes = readFileSync(path)
    const after = statSync(path)
    if (
      bytes.length !== before.size ||
      before.ino !== after.ino ||
      before.dev !== after.dev ||
      before.ctimeMs !== after.ctimeMs
    )
      throw Error()
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    if (text.includes("\u0000")) throw Error()
    return {
      text,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      dev: before.dev,
      ino: before.ino,
    }
  } catch {
    throw new InputError(
      label + " must be a readable, unchanged UTF-8 file of at most " + limit + " bytes.",
    )
  }
}

function load(
  path: string,
  label: string,
  side: CsvRecipe["left"],
  parseAmount: ReturnType<typeof csvReader>,
) {
  const file = read(path, label, maxBytes)
  const table = parseTable(file.text, label, parse)
  const rows = csvRows(table, label, side, parseAmount)
  const { header, data } = table
  const fingerprints = data.map((values) =>
    createHash("sha256")
      .update(JSON.stringify([header, values]))
      .digest("hex"),
  )
  return {
    rows,
    dev: file.dev,
    ino: file.ino,
    source: { sha256: file.sha256, records: rows.length, record_sha256: fingerprints },
  }
}

function run(argv: string[]) {
  const repeat = argv[0] === "--check-csv"
  const usage =
    "Use --compare-csv left.csv leftKey right.csv rightKey [--amount leftAmount rightAmount [--locale de-DE] [--currency EUR]] or --check-csv recipe.json left.csv right.csv."
  if (
    repeat
      ? argv.length !== 4
      : argv[0] !== "--compare-csv" ||
        (argv.length !== 5 && (argv.length < 8 || argv[5] !== "--amount"))
  )
    throw new InputError(usage)
  let locale: string | undefined, currency: string | undefined
  for (let i = 8; i < argv.length; i += 2) {
    if (!argv[i + 1]) throw new InputError(usage)
    if (argv[i] === "--locale" && !locale) locale = argv[i + 1]
    else if (argv[i] === "--currency" && !currency) currency = argv[i + 1]
    else throw new InputError(usage)
  }
  if (currency && !/^(?:[A-Z]{3}|\p{Sc})$/u.test(currency))
    throw new InputError("Use one currency symbol or three uppercase letters such as EUR.")
  const recipe = csvRecipe.parse(
    repeat
      ? JSON.parse(read(argv[1]!, "Recipe", 16384).text)
      : {
          version: 1,
          mode: "csv",
          locale,
          currency,
          left: { key: argv[2], amount: argv[6] },
          right: { key: argv[4], amount: argv[7] },
        },
  )
  const parseAmount = csvReader(recipe)
  const a = load(argv[repeat ? 2 : 1]!, "Left file", recipe.left, parseAmount)
  const b = load(argv[3]!, "Right file", recipe.right, parseAmount)
  if (a.dev === b.dev && a.ino === b.ino) throw new InputError("Select two distinct files.")
  return csvReport(recipe, a, b)
}

export function checkCsv(argv: string[], out: (s: string) => void, err: (s: string) => void) {
  try {
    if (argv[0] === "--inspect-csv") {
      if (argv.length < 2 || argv.length > 3 || argv.slice(1).some((s) => s.startsWith("-") || !s))
        throw new InputError("Use --inspect-csv left.csv [right.csv].")
      const files = argv
        .slice(1)
        .map((path, i) => read(path, i ? "Right file" : "Left file", maxBytes))
      const [a, b] = files
      if (b && a!.dev === b.dev && a!.ino === b.ino)
        throw new InputError("Select two distinct files.")
      const inspection = inspectTables(
        parseTable(a!.text, "Left file", parse),
        b && parseTable(b.text, "Right file", parse),
      )
      // No previous result may outlive either input, even if the second read took time.
      if (files.some((f, i) => read(argv[i + 1]!, "Input", maxBytes).sha256 !== f.sha256))
        throw new InputError("An input changed during inspection. Retry with current copies.")
      out(
        JSON.stringify({ mode: "inspection", sources: files.map((f) => f.sha256), ...inspection }),
      )
      return 0
    }
    const flag = argv.at(-1)
    const formatted =
      (argv[0] === "--check-csv"
        ? argv.length === 5
        : argv.length === 6 || (argv.length >= 9 && argv.length % 2 === 1)) &&
      (flag === "--review" || flag === "--recipe-only")
    const report = run(formatted ? argv.slice(0, -1) : argv)
    out(
      formatted && flag === "--review"
        ? reviewCsv(report)
        : JSON.stringify(formatted ? report.recipe : report),
    )
    return report.status === "matched" ? 0 : 2
  } catch (e) {
    err(
      e instanceof InputError
        ? e.message
        : "Invalid CSV recipe or columns. Save only the returned CSV recipe and pass both paths separately.",
    )
    return 1
  }
}

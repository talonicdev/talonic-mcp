import { createHash } from "node:crypto"
import { readFileSync, statSync } from "node:fs"
import { parse } from "csv-parse/sync"
import { z } from "zod"
import { compare, type RecordRow } from "./tools/registry-jobs.js"

// CLI only. Neither an MCP call nor the saved recipe can name a file.
const column = z
  .string()
  .min(1)
  .max(256)
  .refine((name) => !!name.trim())
const selection = z.object({ key: column, amount: column.optional() }).strict()
const csvRecipe = z
  .object({
    version: z.literal(1),
    mode: z.literal("csv"),
    left: selection,
    right: selection,
  })
  .strict()
const maxBytes = 8 * 1024 * 1024
const maxRecords = 2000
class InputError extends Error {}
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

function load(path: string, label: string, side: z.infer<typeof selection>) {
  const file = read(path, label, maxBytes)
  let data: string[][]
  try {
    data = parse(file.text, {
      skip_empty_lines: true,
      to: maxRecords + 2,
      max_record_size: 1024 * 1024,
    })
  } catch {
    throw new InputError(
      label + " needs valid comma-separated records of equal width, up to 1 MiB per record.",
    )
  }
  const header = data.shift()
  if (!header || header.some((c) => !c.trim()) || new Set(header).size !== header.length)
    throw new InputError(label + " needs a header with distinct, nonblank names.")
  if (data.length > maxRecords)
    throw new InputError(label + " exceeds 2,000 records. No partial check was produced.")
  const selected = side.amount === undefined ? [side.key] : [side.key, side.amount]
  if (selected.some((c) => !header.includes(c)) || side.key === side.amount)
    throw new InputError(label + " needs distinct key and amount columns with exact header names.")
  const indices = selected.map((c) => header.indexOf(c))
  const rows: RecordRow[] = data.map((values, index) => ({
    id: String(index + 1),
    cells: Object.fromEntries(selected.map((c, i) => [c, values[indices[i]!]])),
  }))
  return {
    rows,
    dev: file.dev,
    ino: file.ino,
    source: { sha256: file.sha256, records: rows.length },
  }
}

// Keep exact evidence untouched. Group candidates in linear space rather
// than enumerating every possible pairing when both sides contain duplicates.
function keyReview(rows: ReturnType<typeof compare>["evidence"]) {
  const groups = new Map<string, { left: string[]; right: string[] }>()
  for (const row of rows) {
    if (!("key" in row) || (row.left.length && row.right.length)) continue
    const normalized = row.key.trim().toLowerCase()
    const group = groups.get(normalized) ?? { left: [], right: [] }
    group[row.left.length ? "left" : "right"].push(row.key)
    groups.set(normalized, group)
  }
  return {
    policy:
      "Exact keys only. Missing keys match nothing. Possible matches remain separate in the exact counts. Review them before treating a record as absent.",
    possible_matches: Array.from(groups.values()).filter((g) => g.left.length && g.right.length),
  }
}

function run(argv: string[]) {
  const repeat = argv[0] === "--check-csv"
  const amounts = argv.length === 8 && argv[5] === "--amount"
  if (repeat ? argv.length !== 4 : argv[0] !== "--compare-csv" || (argv.length !== 5 && !amounts))
    throw new InputError(
      "Use --compare-csv left.csv leftKey right.csv rightKey [--amount leftAmount rightAmount] or --check-csv recipe.json left.csv right.csv.",
    )
  const recipe = csvRecipe.parse(
    repeat
      ? JSON.parse(read(argv[1]!, "Recipe", 16384).text)
      : {
          version: 1,
          mode: "csv",
          left: { key: argv[2], amount: argv[6] },
          right: { key: argv[4], amount: argv[7] },
        },
  )
  if (!!recipe.left.amount !== !!recipe.right.amount) throw Error()
  const a = load(argv[repeat ? 2 : 1]!, "Left file", recipe.left)
  const b = load(argv[3]!, "Right file", recipe.right)
  if (a.dev === b.dev && a.ino === b.ino) throw new InputError("Select two distinct files.")
  const result = compare(
    { ...recipe.left, table_id: "left" },
    { ...recipe.right, table_id: "right" },
    a.rows,
    b.rows,
  )
  const status = !result.evidence.length
    ? "empty"
    : result.counts.matched === result.evidence.length
      ? "matched"
      : "review"
  return {
    status,
    mode: "csv",
    sources: { left: a.source, right: b.source },
    citations:
      "One-based data record numbers on each side, excluding the header and empty lines. Quoted newlines stay in one record.",
    recipe,
    key_review: keyReview(result.evidence),
    ...result,
  }
}

export function checkCsv(argv: string[], out: (s: string) => void, err: (s: string) => void) {
  try {
    const report = run(argv)
    out(JSON.stringify(report))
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

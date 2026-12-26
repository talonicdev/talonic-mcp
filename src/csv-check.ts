import { z } from "zod"
import type { parse as parseCsv } from "csv-parse/sync"
import { amountReader } from "./csv-amounts.js"
import { compare, type RecordRow } from "./record-comparison.js"

// A recipe is data only. Callers must supply the two sources independently.
// Keep the public declaration independent of Zod's platform-specific types.
type CsvSelection = { key: string; amount?: string }
export interface CsvRecipe {
  version: 1
  mode: "csv"
  baseline?: { left: string; right: string }
  locale?: string
  currency?: string
  left: CsvSelection
  right: CsvSelection
}
const column = z
  .string()
  .min(1)
  .max(256)
  .refine((name) => !!name.trim())
const selection = z.object({ key: column, amount: column.optional() }).strict()
const digest = z.string().regex(/^[0-9a-f]{64}$/)
export const csvRecipe: z.ZodType<CsvRecipe> = z
  .object({
    version: z.literal(1),
    mode: z.literal("csv"),
    baseline: z.object({ left: digest, right: digest }).strict().optional(),
    locale: z.string().min(2).max(64).optional(),
    currency: z
      .string()
      .regex(/^(?:[A-Z]{3}|\p{Sc})$/u)
      .optional(),
    left: selection,
    right: selection,
  })
  .strict()
export { maxBytes } from "./csv-size.js"
const maxRecords = 2000
export class InputError extends Error {}

export function parseTable(
  text: string,
  label: string,
  parse: typeof parseCsv,
  displayHeader?: (name: string) => string,
) {
  let data: string[][]
  try {
    data = parse(text, {
      skip_empty_lines: true,
      // Without this the first line ending found applies to the whole file. A file
      // that mixes them then keeps a stray character in values or merges records.
      record_delimiter: ["\r\n", "\n", "\r"],
      to: maxRecords + 2,
      max_record_size: 1024 * 1024,
    })
  } catch {
    throw new InputError(
      label + " needs valid comma-separated records of equal width, up to 1 MiB per record.",
    )
  }
  const header = data.shift()
  if (!header) throw new InputError(label + " needs a header row.")
  const positions = new Map<string, number>()
  for (const [i, name] of header.entries()) {
    if (!name.trim()) throw new InputError(label + " has a blank header in column " + (i + 1) + ".")
    const first = positions.get(name)
    if (first !== undefined) {
      // Only the local page opts into showing the name. Never echo headers to a CLI error log.
      const detail = displayHeader ? " " + displayHeader(name) : ""
      throw new InputError(
        label +
          " repeats the header" +
          detail +
          " in columns " +
          first +
          " and " +
          (i + 1) +
          ". Give each column a different name.",
      )
    }
    positions.set(name, i + 1)
  }
  if (data.length > maxRecords)
    throw new InputError(label + " exceeds 2,000 records. No partial check was produced.")
  return { header, data }
}

export type CsvTable = ReturnType<typeof parseTable>
type Source = { sha256: string; records: number; record_sha256: string[] }
export function csvRows(
  { header, data }: CsvTable,
  label: string,
  side: CsvSelection,
  parseAmount: ReturnType<typeof amountReader>,
) {
  const selected = side.amount === undefined ? [side.key] : [side.key, side.amount]
  if (selected.some((c) => !header.includes(c)) || side.key === side.amount)
    throw new InputError(label + " needs distinct key and amount columns with exact header names.")
  const indices = selected.map((c) => header.indexOf(c))
  const rows: RecordRow[] = data.map((values, index) => ({
    id: String(index + 1),
    cells: Object.fromEntries(
      selected.map((c, i) => [
        c,
        i === 1 ? parseAmount(values[indices[i]!]!) : values[indices[i]!],
      ]),
    ),
  }))
  return rows
}

export function csvReader(recipe: CsvRecipe) {
  if (
    !!recipe.left.amount !== !!recipe.right.amount ||
    (!recipe.left.amount && (recipe.locale || recipe.currency))
  ) {
    throw new InputError("Choose amount columns on both sides when comparing amounts.")
  }
  try {
    return amountReader(recipe.locale, recipe.currency)
  } catch {
    throw new InputError("Choose a supported locale with Latin digits, such as de-DE.")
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

type Input = { rows: RecordRow[]; source: Source }
// Unpaired records have no valid delta. Keep their selected amounts indexed
// by the same one-based record numbers we already cite, including blank keys.
// csvRows has already applied the recipe's currency and locale checks.
function unpairedAmounts(
  recipe: CsvRecipe,
  a: Input,
  b: Input,
  rows: ReturnType<typeof compare>["evidence"],
) {
  if (!recipe.left.amount || !recipe.right.amount) return
  const ids = { left: new Set<string>(), right: new Set<string>() }
  for (const row of rows) {
    if (!("key" in row)) ids[row.side].add(row.row_id)
    else if (!row.amounts) {
      for (const id of row.left) ids.left.add(id)
      for (const id of row.right) ids.right.add(id)
    }
  }
  if (!ids.left.size && !ids.right.size) return
  // Use record IDs, not an array offset. Limit each rendered value to
  // the existing decimal length limit even for a very long input cell.
  function selected(source: Input, wanted: Set<string>, column: string) {
    const amounts: Record<string, string | null> = {}
    for (const row of source.rows) {
      if (!wanted.has(row.id)) continue
      const amount = row.cells[column]
      amounts[row.id] =
        typeof amount === "string" && amount.length <= 256 && /^[-+]?\d+(?:\.\d+)?$/.test(amount)
          ? amount
          : null
    }
    return amounts
  }
  return {
    left: selected(a, ids.left, recipe.left.amount),
    right: selected(b, ids.right, recipe.right.amount),
  }
}

export function csvReport(recipe: CsvRecipe, a: Input, b: Input) {
  const result = compare(
    { ...recipe.left, table_id: "left" },
    { ...recipe.right, table_id: "right" },
    a.rows,
    b.rows,
  )
  const unpaired = unpairedAmounts(recipe, a, b, result.evidence)
  const status = !result.evidence.length
    ? "empty"
    : result.counts.matched === result.evidence.length
      ? "matched"
      : "review"
  return {
    status: status as typeof status,
    mode: "csv" as const,
    sources: { left: a.source, right: b.source },
    citations:
      "One-based data record numbers on each side, excluding the header and empty lines. Quoted newlines stay in one record. Match record_sha256 at record number minus one across reordered exports with unchanged headers and cells. Identical rows share a fingerprint.",
    recipe: {
      ...recipe,
      baseline: recipe.baseline ?? { left: a.source.sha256, right: b.source.sha256 },
    },
    changed_since_baseline: recipe.baseline
      ? {
          left: recipe.baseline.left !== a.source.sha256,
          right: recipe.baseline.right !== b.source.sha256,
        }
      : null,
    key_review: keyReview(result.evidence),
    ...(unpaired ? { unpaired_amounts: unpaired } : {}),
    ...result,
  }
}

export type CsvReport = ReturnType<typeof csvReport>

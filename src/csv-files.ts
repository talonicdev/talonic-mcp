import type { parse as parseCsv } from "csv-parse/sync"
import {
  csvReader,
  csvRecipe,
  csvReport,
  csvRows,
  InputError,
  maxBytes,
  parseTable,
  type CsvRecipe,
  type CsvReport,
  type CsvTable,
} from "./csv-check.js"

// Structural so a Node project does not need DOM declarations to use the import.
type NamedFile = {
  readonly name: string
  readonly size: number
  arrayBuffer(): Promise<ArrayBuffer>
}
export type CsvInput = Uint8Array | NamedFile
/** Both version and mode can be omitted for new rules. A saved recipe also carries its baseline. */
export type CsvRules = Omit<CsvRecipe, "version" | "mode"> &
  ({ version: 1; mode: "csv" } | { version?: never; mode?: never })
export type CsvComparison = { report: CsvReport; sameBytes: boolean }
export type CsvRuntime = {
  parse: typeof parseCsv
  digest: (bytes: Uint8Array<ArrayBuffer>) => string | Promise<string>
}

type Side = "left" | "right"
type Input = { table: CsvTable; sha256: string }

export async function readInput(file: CsvInput, label: string, limit: number) {
  const view = file instanceof Uint8Array
  if (
    !view &&
    (!file ||
      typeof file.name !== "string" ||
      typeof file.arrayBuffer !== "function" ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0)
  )
    throw new InputError(label + " must be a File or UTF-8 bytes.")
  const size = view ? file.byteLength : file.size
  if (size > limit)
    throw new InputError(
      label +
        " is too large. Maximum " +
        (limit === maxBytes ? "8 MiB per export." : "16 KiB for rules."),
    )
  try {
    // Capture only the supplied view. A Buffer can be a slice of a much larger pool.
    const bytes = view ? new Uint8Array(file) : new Uint8Array(await file.arrayBuffer())
    if (bytes.byteLength !== size) throw Error()
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    if (text.includes("\u0000")) throw Error()
    return { text, bytes }
  } catch {
    throw new InputError(label + " could not be read as UTF-8. Choose a fresh export.")
  }
}

function label(side: Side) {
  return side === "left" ? "First file" : "Second file"
}

export async function loadCsv(file: CsvInput, side: Side, runtime: CsvRuntime): Promise<Input> {
  const { bytes, text } = await readInput(file, label(side), maxBytes)
  return { table: parseInputTable(text, side, runtime.parse), sha256: await runtime.digest(bytes) }
}

export function parseInputTable(text: string, side: Side, parse: typeof parseCsv) {
  // Bound allocation and per-record fingerprint work on both import paths.
  let commas = 0
  for (const c of text)
    if (c === "," && ++commas > 400000)
      throw new InputError("Too many commas for this check. Choose fewer columns or use the CLI.")
  const table = parseTable(text, label(side), parse)
  const width = new TextEncoder().encode(JSON.stringify(table.header)).byteLength
  if (table.header.length > 512 || width * Math.max(1, table.data.length) > 32000000)
    throw new InputError(
      "Headers are too wide for this check. Choose fewer columns or use the CLI.",
    )
  return table
}

async function source(
  { table, sha256 }: Input,
  side: Side,
  rules: CsvRecipe,
  reader: ReturnType<typeof csvReader>,
  runtime: CsvRuntime,
) {
  const rows = csvRows(table, label(side), rules[side], reader)
  const hashes: string[] = []
  const encoder = new TextEncoder()
  for (let start = 0; start < rows.length; start += 16) {
    const part = table.data.slice(start, start + 16)
    hashes.push(
      ...(await Promise.all(
        part.map((values) =>
          runtime.digest(encoder.encode(JSON.stringify([table.header, values]))),
        ),
      )),
    )
  }
  return { rows, source: { sha256, records: rows.length, record_sha256: hashes } }
}

export function parseRecipe(raw: unknown) {
  const parsed = csvRecipe.safeParse(raw)
  if (!parsed.success)
    throw new InputError(
      "Check the rules file and column names. Use a Talonic CSV rules file, with an optional three-letter currency code or symbol.",
    )
  return parsed.data
}

export async function loadPair(a: CsvInput, b: CsvInput, runtime: CsvRuntime) {
  if (a === b) throw new InputError("Select two distinct inputs.")
  // Start both reads before yielding so later mutations of byte views cannot affect a pending check.
  const [left, right] = await Promise.all([
    loadCsv(a, "left", runtime),
    loadCsv(b, "right", runtime),
  ])
  const sameBytes = left.sha256 === right.sha256
  if (sameBytes && "name" in a && "name" in b && a.name === b.name)
    throw new InputError(
      "These exports have the same name and contents. Choose two independent files with distinct names.",
    )
  return { left, right, sameBytes }
}

export async function compareInputs(
  a: CsvInput,
  b: CsvInput,
  settings: CsvRules,
  runtime: CsvRuntime,
): Promise<CsvComparison> {
  const rules = parseRecipe(
    settings && typeof settings === "object" && !("version" in settings) && !("mode" in settings)
      ? { ...settings, version: 1, mode: "csv" }
      : settings,
  )
  const reader = csvReader(rules)
  const { left, right, sameBytes } = await loadPair(a, b, runtime)
  const report = csvReport(
    rules,
    await source(left, "left", rules, reader, runtime),
    await source(right, "right", rules, reader, runtime),
  )
  return { report, sameBytes }
}

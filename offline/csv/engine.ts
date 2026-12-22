import { parse } from "csv-parse/browser/esm/sync"
import {
  csvReader,
  csvRecipe,
  csvReport,
  csvRows,
  InputError,
  maxBytes,
  parseTable,
  type CsvRecipe,
  type CsvTable,
} from "../../src/csv-check.js"
import { inspectTables } from "../../src/csv-inspection.js"
import { reviewCsv } from "../../src/csv-review.js"

type Side = "left" | "right"
type Input = { table: CsvTable; sha256: string }

export type Request =
  | { kind: "inspect"; file: File; side: Side }
  | { kind: "rules"; file: File }
  | { kind: "overlap"; left: File; right: File }
  | { kind: "compare"; left: File; right: File; rules: CsvRecipe }

async function sha256(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")
}

async function read(file: File, label: string, limit: number) {
  if (file.size > limit)
    throw new InputError(
      label +
        " is too large. Maximum " +
        (limit === maxBytes ? "8 MiB per export." : "16 KiB for rules."),
    )
  try {
    const bytes = await file.arrayBuffer()
    if (bytes.byteLength !== file.size) throw Error()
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
async function load(file: File, side: Side): Promise<Input> {
  const { bytes, text } = await read(file, label(side), maxBytes)
  // Browser memory guard, also counting commas inside quoted content.
  let commas = 0
  for (const c of text)
    if (c === "," && ++commas > 400000)
      throw new InputError(
        "Too many commas for this browser check. Choose fewer columns or use the CLI.",
      )
  const table = parseTable(text, label(side), parse)
  const width = new TextEncoder().encode(JSON.stringify(table.header)).byteLength
  if (table.header.length > 512 || width * Math.max(1, table.data.length) > 32000000) {
    throw new InputError(
      "Headers are too wide for this browser check. Choose fewer columns or use the CLI.",
    )
  }
  return { table, sha256: await sha256(bytes) }
}

async function source(
  input: Input,
  side: Side,
  rules: CsvRecipe,
  reader: ReturnType<typeof csvReader>,
) {
  const { table, sha256: fileHash } = input
  const rows = csvRows(table, label(side), rules[side], reader)
  const hashes: string[] = []
  const encoder = new TextEncoder()
  for (let start = 0; start < rows.length; start += 16) {
    const part = table.data.slice(start, start + 16)
    hashes.push(
      ...(await Promise.all(
        part.map((values) => sha256(encoder.encode(JSON.stringify([table.header, values])).buffer)),
      )),
    )
  }
  return { rows, source: { sha256: fileHash, records: rows.length, record_sha256: hashes } }
}

function recipe(raw: unknown) {
  const parsed = csvRecipe.safeParse(raw)
  if (!parsed.success)
    throw new InputError(
      "Check the rules file and column names. Use a Talonic CSV rules file, with an optional three-letter currency code or symbol.",
    )
  csvReader(parsed.data)
  return parsed.data
}

export async function execute(req: Request) {
  if (!globalThis.crypto?.subtle)
    throw new InputError(
      "This browser cannot verify file fingerprints. Open the downloaded page in a current desktop browser or use the CLI.",
    )
  if (req.kind === "inspect") {
    const { table } = await load(req.file, req.side)
    return { kind: "columns", header: table.header, records: table.data.length } as const
  }
  if (req.kind === "rules") {
    const { text } = await read(req.file, "Rules file", 16384)
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw new InputError("The rules file must contain valid JSON.")
    }
    return { kind: "rules", rules: recipe(raw) } as const
  }
  const left = await load(req.left, "left")
  const right = await load(req.right, "right")
  if (left.sha256 === right.sha256 && req.left.name === req.right.name) {
    throw new InputError(
      "These exports have the same name and contents. Choose two independent files with distinct names.",
    )
  }
  if (req.kind === "overlap")
    return {
      kind: "overlap",
      check: {
        mode: "inspection",
        sources: [left.sha256, right.sha256],
        ...inspectTables(left.table, right.table),
      },
      sameBytes: left.sha256 === right.sha256,
    } as const
  const rules = recipe(req.rules)
  const reader = csvReader(rules)
  const report = csvReport(
    rules,
    await source(left, "left", rules, reader),
    await source(right, "right", rules, reader),
  )
  return {
    kind: "report",
    report,
    text: reviewCsv(report),
    sameBytes: left.sha256 === right.sha256,
  } as const
}
export type Result = Awaited<ReturnType<typeof execute>> | { kind: "error"; message: string }

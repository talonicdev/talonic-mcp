import { File } from "node:buffer"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { webcrypto } from "node:crypto"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { checkCsv } from "../src/local-csv.js"
import { buffers, pack, unpack } from "../offline/csv/transfer.js"
import { execute } from "../offline/csv/engine.js"

const file = (name: string, body: string) => new File([body], name)
const rules = {
  version: 1,
  mode: "csv",
  left: { key: "ID", amount: "Net" },
  right: { key: "Ref", amount: "Approved" },
} as const
const compare = async (left: string, right: string) =>
  execute({
    kind: "compare",
    left: file("a", left),
    right: file("b", right),
    rules,
  })

beforeEach(() => vi.stubGlobal("crypto", webcrypto))
afterEach(() => vi.unstubAllGlobals())

it("round-trips an offline rules file and repeats with the same evidence as the installed command", async () => {
  const folder = mkdtempSync(join(tmpdir(), "browser-csv-"))
  const p = (base: string) => join(folder, base)
  try {
    const a = '\ufeffID,Net,Note\r\n001,85,"Line 1\r\nLine 2"\r\n002,85,Other\r\n'
    const b = "Ref,Approved\n001,70\n002,100\n"
    const corrected = "Ref,Approved\n002,100\n001,85\n"
    const one = await compare(a, b)
    if (one.kind !== "report") throw Error()
    expect(one.report.counts.different_amount).toBe(2)
    expect(one.report.comparison.amounts?.totals?.left_minus_right).toBe("0")
    const json = JSON.stringify(one.report.recipe)
    expect(json).not.toContain("Line 2")
    const loaded = await execute({ kind: "rules", file: file("rules.json", json) })
    if (loaded.kind !== "rules") throw Error()
    const second = await execute({
      kind: "compare",
      left: file("a.csv", a),
      right: file("b.csv", corrected),
      rules: loaded.rules,
    })
    if (second.kind !== "report") throw Error()
    writeFileSync(p("rules.json"), json)
    writeFileSync(p("a.csv"), a)
    writeFileSync(p("b.csv"), corrected)
    const output = vi.fn()
    expect(
      checkCsv(["--check-csv", p("rules.json"), p("a.csv"), p("b.csv")], output, vi.fn()),
    ).toBe(2)
    expect(second.report).toEqual(JSON.parse(output.mock.calls[0]![0]))
    expect(second.text).toContain('"002"   left 2   right 1')
    expect(second.report.changed_since_baseline).toEqual({ left: false, right: true })
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

it("distinguishes an empty export or a duplicate from an explicit zero", async () => {
  const base = "ID,Net\n",
    other = "Ref,Approved\n"
  for (const [left, right, status, total] of [
    ["", "", "empty", null],
    ["A,0", "", "review", null],
    ["A,0", "A,0\nA,0", "review", null],
    ["A,0", "A,0", "matched", "0"],
  ] as const) {
    const v = await compare(base + left, other + right)
    if (v.kind !== "report") throw Error()
    expect(v.report.status).toBe(status)
    expect(v.report.comparison.amounts?.totals?.left_minus_right ?? null).toBe(total)
  }
})

it("cites amounts per record for ambiguous and missing pairs without a delta", async () => {
  const v = await compare(
    "ID,Net,Note\nA,900,private\nB,-25.15,private\nB,0.00,private\n,12,private\nC,10,private\nD,44,private",
    "Ref,Approved\nA,500\nF,10\nA,400\nB,25.15\nE,wrong\nD,42",
  )
  if (v.kind !== "report") throw Error()
  expect(v.report.unpaired_amounts).toEqual({
    left: { "1": "900", "2": "-25.15", "3": "0.00", "4": "12", "5": "10" },
    right: { "1": "500", "2": "10", "3": "400", "4": "25.15", "5": null },
  })
  expect(v.report.comparison.amounts?.totals).toBeNull()
  expect(v.text).toContain("left 1 (900)   right 1 (500), 3 (400)")
  expect(v.text).toContain("left 2 (-25.15), 3 (0.00)   right 4 (25.15)")
  expect(v.text).toContain("missing key   left 4 (12)")
  expect(v.text).toContain("right 5 (unavailable)")
  expect(v.text.match(/   difference /g)).toHaveLength(1)
  expect(JSON.stringify(v.report)).not.toMatch(/private|wrong/)
})

it("bounds unpaired amounts and never echoes control characters from invalid amounts", async () => {
  const edge = "9".repeat(256)
  const result = await compare(
    "ID,Net\nA," + edge + "\nB," + edge + "0\nC,55\u202e9\nD,\u001b[1m10",
    "Ref,Approved\nZ,-10.00",
  )
  if (result.kind !== "report") throw Error()
  expect(result.report.unpaired_amounts).toEqual({
    left: { "1": edge, "2": null, "3": null, "4": null },
    right: { "1": "-10.00" },
  })
  expect(result.text).not.toMatch(/[\u001b\u202e]/)
  expect(result.text).not.toContain(edge + "0")
})

it("compares formatted currency and withholds a total for a different unit", async () => {
  for (const currency of ["£", "€"]) {
    const result = await execute({
      kind: "compare",
      rules: { ...rules, locale: "en-GB", currency: "£" },
      left: file("a", 'ID,Net\nA,"£1,025.25"'),
      right: file("b", 'Ref,Approved\nA,"' + currency + '1,025.24"'),
    })
    if (result.kind !== "report") throw Error()
    expect(result.report.comparison.amounts?.totals?.left_minus_right ?? null).toBe(
      currency === "£" ? "0.01" : null,
    )
  }
})

it("rejects malformed or oversized inputs and path-bearing rules before comparing", async () => {
  const inspect = (blob: File) => execute({ kind: "inspect", side: "left", file: blob })
  await expect(inspect(file("a", "ID\n" + "1\n".repeat(2001)))).rejects.toThrow("2,000")
  await expect(inspect(file("a", "ID,amount,amount\n"))).rejects.toThrow(
    'header "amount" in columns 2 and 3',
  )
  await expect(inspect(file("a", "ID,   ,day\n"))).rejects.toThrow("blank header in column 2")
  await expect(inspect(file("a", "ID,\u202eA,\u202eA\n"))).rejects.toThrow(
    '"\\u202eA" in columns 2 and 3',
  )
  await expect(inspect(file("a", ",".repeat(400001)))).rejects.toThrow("commas")
  await expect(inspect(new File([new Uint8Array([0xff])], "private.csv"))).rejects.toThrow("UTF-8")
  await expect(
    execute({ kind: "rules", file: file("x", JSON.stringify({ ...rules, path: "ignored" })) }),
  ).rejects.toThrow("rules file")
  await expect(
    execute({
      kind: "compare",
      left: file("a", "ID,Net\nA,0"),
      right: file("a", "ID,Net\nA,0"),
      rules,
    }),
  ).rejects.toThrow("same name")
})

it("reports potential multiplication and gaps before asking for a key or amount", async () => {
  const overlap = await execute({
    kind: "overlap",
    left: file("a.csv", "登録,日\n項目02,一\n項目01,二\n,三\n"),
    right: file("b.csv", "lot\n項目02\n項目02\n項目03\n"),
  })
  if (overlap.kind !== "overlap") throw Error()
  expect(overlap.check.candidates).toMatchObject([
    {
      left: "登録",
      right: "lot",
      first_unmatched_left: [2, 3],
      first_unmatched_right: [3],
      inner_join_rows: 2,
      repeats_left_rows: true,
      complete_one_to_one: false,
    },
  ])
  expect(overlap.check.right?.columns[0]?.first_duplicate_pairs).toEqual([[1, 2]])
  expect(JSON.stringify(overlap)).not.toContain("項目")
})

it("produces the same single-file summary as the CLI without exporting cell values", async () => {
  const csv = '\ufeffID,Price,Note\r\n001,0,"private\ncell"\n002,0,ok\n001, ,ok\n,00,ok\n'
  const result = await execute({ kind: "profile", file: file("one.csv", csv), side: "right" })
  if (result.kind !== "profile") throw Error()
  expect(result.check.left).toMatchObject({
    records: 4,
    columns: [
      {
        name: "ID",
        distinct: 2,
        missing: 1,
        duplicate_extras: 1,
        first_duplicate_pairs: [[1, 3]],
        first_blank_records: [4],
      },
      {
        name: "Price",
        distinct: 2,
        missing: 1,
        duplicate_extras: 1,
        first_duplicate_pairs: [[1, 2]],
        first_blank_records: [3],
      },
      {
        name: "Note",
        distinct: 2,
        missing: 0,
        duplicate_extras: 2,
        first_duplicate_pairs: [
          [2, 3],
          [2, 4],
        ],
      },
    ],
  })
  expect(JSON.stringify(result.check)).not.toContain("private")
  const folder = mkdtempSync(join(tmpdir(), "browser-fields-"))
  try {
    const path = join(folder, "one.csv")
    writeFileSync(path, csv)
    const output = vi.fn()
    expect(checkCsv(["--inspect-csv", path], output, vi.fn())).toBe(0)
    expect(result.check).toEqual(JSON.parse(output.mock.calls[0]![0]))
    writeFileSync(path, "ID,confidential,confidential\n1,2,3")
    const error = vi.fn()
    expect(checkCsv(["--inspect-csv", path], output, error)).toBe(1)
    expect(error.mock.calls[0]![0]).toContain("columns 2 and 3")
    expect(error.mock.calls[0]![0]).not.toContain("confidential")
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

it("distinguishes no data from unique values, caps examples and rejects invalid headers", async () => {
  const profile = (csv: string) =>
    execute({ kind: "profile", side: "left", file: file("x.csv", csv) })
  const empty = await profile("Code,Count\n")
  if (empty.kind !== "profile") throw Error()
  expect(empty.check.left.records).toBe(0)
  expect(empty.check.left.columns.every((column) => !column.complete_unique)).toBe(true)
  const repeated = await profile("A,B\n" + "0,\n".repeat(12))
  if (repeated.kind !== "profile") throw Error()
  expect(repeated.check.left.columns[0]?.duplicate_extras).toBe(11)
  expect(repeated.check.left.columns[0]?.first_duplicate_pairs).toHaveLength(5)
  expect(repeated.check.left.columns[1]?.first_blank_records).toHaveLength(5)
  await expect(profile("ID,ID\n1,2")).rejects.toThrow("header")
  await expect(profile("ID,  \n1,2")).rejects.toThrow("header")
  await expect(profile(Array.from({ length: 65 }, (_, i) => "C" + i).join(","))).rejects.toThrow(
    "64 columns",
  )
  await expect(profile("Code\n" + "AB\n".repeat(2001))).rejects.toThrow("2,000")
})

it("transfers only the selected bytes and preserves the same-name guard on disk", async () => {
  const csv = "Item,Quantity\n001,73\n"
  const first = file("one.csv", csv)
  const packet = await pack({ kind: "profile", file: first, side: "left" })
  const transfer = buffers(packet)
  const received = structuredClone(packet, { transfer })
  expect(transfer[0]!.byteLength).toBe(0)
  expect(await execute(unpack(received))).toEqual(
    await execute({ kind: "profile", side: "left", file: first }),
  )
  const pair = await pack({ kind: "overlap", left: first, right: file("one.csv", csv) })
  expect(buffers(pair)).toHaveLength(2)
  await expect(execute(unpack(structuredClone(pair, { transfer: buffers(pair) })))).rejects.toThrow(
    "same name and contents",
  )
  const recipe = await pack({ kind: "rules", file: file("r.json", JSON.stringify(rules)) })
  expect(await execute(unpack(recipe))).toEqual({ kind: "rules", rules })
})

it("enforces both limits before reading and never echoes private read errors", async () => {
  const arrayBuffer = vi.fn(async () => new ArrayBuffer(1))
  const left = { name: "private.csv", size: 2, arrayBuffer }
  await expect(pack({ kind: "rules", file: { ...left, size: 16385 } })).rejects.toThrow("16 KiB")
  await expect(
    pack({ kind: "overlap", left, right: { ...left, size: 8 * 1024 * 1024 + 1 } }),
  ).rejects.toThrow("Second file is too large. Maximum 8 MiB")
  expect(arrayBuffer).not.toHaveBeenCalled()
  await expect(pack({ kind: "profile", side: "left", file: left })).rejects.toThrow(
    /^First file could not be opened\. Choose the file again\.$/,
  )
  arrayBuffer.mockRejectedValueOnce(Error("private path"))
  await expect(pack({ kind: "inspect", side: "right", file: left })).rejects.toThrow(
    /^Second file could not be opened\. Choose the file again\.$/,
  )
})

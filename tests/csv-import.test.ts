import { webcrypto, createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { compareCsv, CsvInputError, type CsvRules } from "../src/csv.js"
import { compareCsv as browser } from "../src/csv-browser.js"
import { checkCsv } from "../src/local-csv.js"

const bytes = (s: string) => Buffer.from(s)
const rules = {
  left: { key: "ID", amount: "Net" },
  right: { key: "Ref", amount: "Approved" },
} as const
const left = bytes("ID,Net\n01,0\n02,10\n")
const right = bytes("Ref,Approved\n02,10\n01,0\n")
const file = (name: string, src: Uint8Array) => ({
  name,
  size: src.byteLength,
  arrayBuffer: async () => new Uint8Array(src).buffer,
})
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex")
beforeEach(() => vi.stubGlobal("crypto", webcrypto))
afterEach(() => vi.unstubAllGlobals())

describe.each([
  ["node", compareCsv],
  ["browser", browser],
] as const)("%s CSV import", (_, run) => {
  it("preserves CLI evidence, amount strings, fingerprints and the original baseline after a reorder", async () => {
    const base = "examples/replay-check/"
    const settings = {
      left: { key: "ID", amount: "InvoiceNet" },
      right: { key: "Ref", amount: "ApprovedNet" },
    }
    const a = readFileSync(base + "invoiced.csv"),
      b = readFileSync(base + "approved.csv")
    const first = await run(a, b, settings)
    let cli = ""
    expect(
      checkCsv(
        [
          "--compare-csv",
          base + "invoiced.csv",
          "ID",
          base + "approved.csv",
          "Ref",
          "--amount",
          "InvoiceNet",
          "ApprovedNet",
        ],
        (v) => (cli = v),
        () => {},
      ),
    ).toBe(2)
    expect(JSON.parse(JSON.stringify(first.report))).toEqual(JSON.parse(cli))
    expect(first.report.counts.different_amount).toBe(2)
    expect(first.report.comparison.amounts?.totals?.left_minus_right).toBe("0")
    const revised = readFileSync(base + "revised.csv")
    const again = await run(
      file("billed.csv", a),
      file("revised.csv", revised),
      first.report.recipe,
    )
    expect(again.report.changed_since_baseline).toEqual({ left: false, right: true })
    expect(again.report.recipe).toEqual(first.report.recipe)
    expect(again.report.evidence.filter((x) => x.state !== "matched")).toEqual([
      { state: "different_amount", key: "B", left: ["2"], right: ["1"], amounts: ["85", "100"] },
    ])
    expect(again.report.sources.right.record_sha256[0]).toBe(
      first.report.sources.right.record_sha256[1],
    )
  })
  it("captures only the supplied view and both byte snapshots at call time", async () => {
    const source = Buffer.concat([bytes("private"), left, bytes("private")]).subarray(
      7,
      7 + left.length,
    )
    const other = Buffer.from(right)
    const pending = run(source, other, rules)
    source.fill(0)
    other.fill(0)
    const { report, sameBytes } = await pending
    expect(sameBytes).toBe(false)
    expect(report.status).toBe("matched")
    expect(report.sources.left.sha256).toBe(sha(left))
    expect(report.sources.right.sha256).toBe(sha(right))
    expect(report.evidence[0]).toMatchObject({ key: "01", amounts: ["0", "0"] })
    expect(JSON.stringify(report)).not.toContain("private")
  })
  it("limits record amounts to the selected columns of unpaired rows", async () => {
    const a = bytes("ID,Net,Other\nA,10.00,private\nB,1.00,private")
    const b = bytes("Ref,Approved,Other\nA,6,private\nA,4,private\nB,1,private")
    const { report } = await run(a, b, rules)
    expect(report.unpaired_amounts).toEqual({
      left: { "1": "10.00" },
      right: { "1": "6", "2": "4" },
    })
    expect(JSON.stringify(report)).not.toContain("private")
    const keys = await run(a, b, { left: { key: "ID" }, right: { key: "Ref" } })
    expect(keys.report).not.toHaveProperty("unpaired_amounts")
    expect((await run(left, right, rules)).report).not.toHaveProperty("unpaired_amounts")
  })
  it("distinguishes zero, no evidence, blank keys, duplicates and incompatible units", async () => {
    const a = bytes("ID,Net\n")
    const b = bytes("Ref,Approved\n")
    expect((await run(a, b, rules)).report.status).toBe("empty")
    for (const [text, kind] of [
      ["01,0\n01,0", "duplicate"],
      [",0", "missing_key"],
      ["01,USD9", "invalid_amount"],
      ["02,10", "left_only"],
    ]) {
      const { report } = await run(left, Buffer.concat([b, bytes(text)]), rules)
      expect(report.status).toBe("review")
      expect(report.counts[kind!]).toBe(1)
      expect(report.comparison.amounts?.totals).toBeNull()
    }
    const opts = { ...rules, currency: "EUR", locale: "de-DE" }
    const logs = bytes('ID,Net\nX,"1.254,20 EUR"\n')
    expect((await run(logs, bytes('Ref,Approved\nX,"EUR 1.254,2"\n'), opts)).report.status).toBe(
      "matched",
    )
    expect(
      (await run(logs, bytes('Ref,Approved\nX,"USD 1.254,2"\n'), opts)).report.comparison.amounts
        ?.totals,
    ).toBeNull()
  })
  it("requires independent inputs and warns for identical content under different names", async () => {
    const keys = { left: { key: "ID" }, right: { key: "ID" } }
    await expect(run(left, left, keys)).rejects.toThrow("distinct")
    await expect(run(file("a", left), file("a", left), keys)).rejects.toThrow("same name")
    expect((await run(file("a", left), file("b", left), keys)).sameBytes).toBe(true)
    expect((await run(left, Buffer.from(left), keys)).sameBytes).toBe(true)
  })
  it("fails closed for oversized files, malformed bytes, paths and bad recipes", async () => {
    const big = { name: "oversize", size: 8388609, arrayBuffer: vi.fn() }
    await expect(run(big, right, rules)).rejects.toThrow("8 MiB")
    expect(big.arrayBuffer).not.toHaveBeenCalled()
    for (const bad of [
      new Uint8Array([0xff]),
      bytes("ID,Net\n0,1\nB\u0000,1"),
      bytes("ID,ID\nA,1"),
      bytes("ID,Net\n" + "03,4\n".repeat(2001)),
      bytes("ID,Net\nX,1,2"),
    ])
      await expect(run(bad, right, rules)).rejects.toBeInstanceOf(CsvInputError)
    await expect(run("user.csv" as unknown as Uint8Array, right, rules)).rejects.toThrow(
      "UTF-8 bytes",
    )
    for (const bad of [
      { ...rules, version: 1 },
      { ...rules, mode: "csv" },
      { ...rules, path: "user.csv" },
      { ...rules, right: { key: "Ref" } },
      { ...rules, left: { key: "ID", amount: "ID" } },
      { ...rules, baseline: { left: "?", right: "?" } },
    ])
      await expect(run(left, right, bad as CsvRules)).rejects.toBeInstanceOf(CsvInputError)
  })
})
it("does not need global Web Crypto in Node and explains missing Web Crypto in a browser", async () => {
  vi.stubGlobal("crypto", undefined)
  expect((await compareCsv(left, right, rules)).report.status).toBe("matched")
  await expect(browser(left, right, rules)).rejects.toThrow("fingerprints")
})

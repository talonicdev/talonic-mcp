import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, it, expect, vi } from "vitest"
import { main } from "../src/server"

let dir: string, left: string, right: string, recipe: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "talonic-csv-"))
  left = join(dir, "one.csv")
  right = join(dir, "two.csv")
  recipe = join(dir, "check.json")
  vi.stubGlobal("fetch", vi.fn())
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  expect(fetch).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})
const run = async (args: string[], code: number) => {
  const out = vi.fn(),
    err = vi.fn()
  expect(await main(args, { TALONIC_API_KEY: "never-send-this" }, out, err)).toBe(code)
  if (code === 1) {
    expect(out).not.toHaveBeenCalled()
    expect(err).toHaveBeenCalledTimes(1)
    expect(err.mock.calls[0]![0]).not.toMatch(/hidden|never-send-this|one\.csv/)
    return
  }
  expect(err).not.toHaveBeenCalled()
  expect(out).toHaveBeenCalledTimes(1)
  const raw = out.mock.calls[0]![0]
  expect(raw).not.toMatch(/hidden|never-send-this|one\.csv/)
  return JSON.parse(raw)
}
const args = () => ["--compare-csv", left, "id", right, "Réf"]
it("preserves identifiers and citations across BOM, quotes, multiline cells, duplicates and blanks", async () => {
  writeFileSync(
    left,
    '\uFEFFid,note\r\n001,"hidden,\r\nprivate"\r\n\r\n X ,x\r\n,blank\r\nD,d\r\nD,d\r\n"a""b",ok\r\n',
  )
  writeFileSync(right, 'Réf,extra\nx,m\n1,m\n001,m\n,missing\nD,m\n"a""b",yes\n')
  const result = await run(args(), 2)
  expect(result.counts).toEqual({
    matched: 2,
    left_only: 1,
    right_only: 2,
    missing_key: 2,
    duplicate: 1,
  })
  expect(result.evidence).toContainEqual({
    key: "001",
    left: ["1"],
    right: ["3"],
    state: "matched",
  })
  expect(result.evidence).toContainEqual({
    key: "D",
    left: ["4", "5"],
    right: ["5"],
    state: "duplicate",
  })
  expect(result.key_review.possible_matches).toEqual([{ left: [" X "], right: ["x"] }])
  expect(result.sources.left.records).toBe(6)
})
it("replays the same bindings on changed data and retains decimal precision", async () => {
  writeFileSync(left, "id,price\nA,123456789012345678.030\n")
  writeFileSync(right, "Réf,net\nA,123456789012345678.03\n")
  const a = await run([...args(), "--amount", "price", "net"], 0)
  expect(a.status).toBe("matched")
  writeFileSync(recipe, JSON.stringify(a.recipe))
  writeFileSync(right, "Réf,net\nA,123456789012345678.04\n")
  const b = await run(["--check-csv", recipe, left, right], 2)
  expect(b.counts.different_amount).toBe(1)
  expect(b.sources.left.sha256).toBe(a.sources.left.sha256)
  expect(b.sources.right.sha256).not.toBe(a.sources.right.sha256)
  expect(b.recipe).toEqual(a.recipe)
  writeFileSync(recipe, JSON.stringify({ ...a.recipe, path: "hidden" }))
  await run(["--check-csv", recipe, left, right], 1)
})
it("does not mistake empty or partial data for agreement", async () => {
  writeFileSync(left, "id\n")
  writeFileSync(right, "Réf\n")
  expect((await run(args(), 2)).status).toBe("empty")
  for (const invalid of [
    "id,id\n1,2",
    "id\nhidden,2",
    'id\n"hidden',
    "id\n" + "x\n".repeat(2001),
    "bad\nvalue",
    Buffer.from([255]),
  ]) {
    writeFileSync(left, invalid)
    await run(args(), 1)
  }
})
it("refuses ambiguous commands and does not fall back to workspace access", async () => {
  writeFileSync(left, "id\na")
  await run(["--compare-csv", left, "id", left, "id"], 1)
  await run([...args(), "--amount", "price"], 1)
  await run(["--check-csv"], 1)
})
it("distinguishes reordered records from changed cells across reruns", async () => {
  writeFileSync(left, "id,note\n01,x\n02,y\n")
  writeFileSync(right, "Réf\n01\n02\n")
  const a = await run(args(), 0)
  expect(a.changed_since_baseline).toBeNull()
  writeFileSync(recipe, JSON.stringify(a.recipe))
  writeFileSync(left, "id,note\n02,y\n01,z\n")
  const b = await run(["--check-csv", recipe, left, right], 0)
  expect(b.changed_since_baseline).toEqual({ left: true, right: false })
  expect(b.sources.left.record_sha256[0]).toBe(a.sources.left.record_sha256[1])
  expect(b.sources.left.record_sha256[1]).not.toBe(a.sources.left.record_sha256[0])
  writeFileSync(recipe, JSON.stringify({ ...a.recipe, baseline: undefined }))
  expect((await run(["--check-csv", recipe, left, right], 0)).changed_since_baseline).toBeNull()
})
it("replays explicit amount conventions and withholds totals on malformed amounts", async () => {
  const flags = [...args(), "--amount", "net", "paid"]
  writeFileSync(left, 'id,net\nA,"1.234,56 €"\nB,"-0,05 €"\n')
  writeFileSync(right, 'Réf,paid\nB,"-0,05 €"\nA,"1.234,56 €"\n')
  expect((await run(flags, 2)).comparison.amounts.totals).toBeNull()
  const a = await run([...flags, "--locale", "de-DE", "--currency", "€"], 0)
  expect(a.comparison.amounts.totals).toEqual({
    left: "1234.51",
    right: "1234.51",
    left_minus_right: "0",
  })
  writeFileSync(recipe, JSON.stringify(a.recipe))
  for (const bad of ["12.34,56 €", "1.234,56 USD", "1.234,56", "1,234.56 €"]) {
    writeFileSync(right, 'Réf,paid\nB,"-0,05 €"\nA,"' + bad + '"\n')
    const b = await run(["--check-csv", recipe, left, right], 2)
    expect(b.counts.invalid_amount).toBe(1)
    expect(b.comparison.amounts.totals).toBeNull()
  }
  for (const bad of [
    ["--locale", "bad!"],
    ["--currency", "euros"],
    ["--locale", "de", "--locale", "de"],
  ])
    await run([...flags, ...bad], 1)
})
it("validates Indian grouping without rounding", async () => {
  writeFileSync(left, 'id,net\nA,"12,34,567.89"\n')
  writeFileSync(right, "Réf,paid\nA,1234567.89\n")
  const flags = [...args(), "--amount", "net", "paid", "--locale"]
  expect((await run([...flags, "en-IN"], 0)).comparison.amounts.totals.left).toBe("1234567.89")
  expect((await run([...flags, "en-US"], 2)).counts.invalid_amount).toBe(1)
})
it("prints portable evidence and distinguishes a header named like a flag", async () => {
  writeFileSync(left, "id,net\nX,15\nY,25\n")
  writeFileSync(right, "Réf,--review\nY,20\nX,20\n")
  const flags = [...args(), "--amount", "net", "--review"]
  const first = await run(flags, 2)
  const only = await run([...flags, "--recipe-only"], 2)
  expect(only).toEqual(first.recipe)
  writeFileSync(recipe, JSON.stringify(only))
  const output = vi.fn()
  expect(await main(["--check-csv", recipe, left, right, "--review"], {}, output, vi.fn())).toBe(2)
  const text = output.mock.calls[0]![0]
  expect(text).toContain('"X"   left 1   right 2   amounts 15 vs 20   difference -5')
  expect(text).toContain("difference +5")
  expect(text).toContain("Left minus right 0")
  expect(text).toContain("file unchanged")
  expect(text).not.toContain(dir)
})
it("quotes multiline keys and terminal controls, flags possible matches and blank records separately", async () => {
  writeFileSync(left, 'id,note\n"one\n\x1b[2J",hidden\n X ,hidden\n,hidden\n')
  writeFileSync(right, "Réf\nx\n")
  const output = vi.fn()
  expect(await main([...args(), "--review"], {}, output, vi.fn())).toBe(2)
  const text = output.mock.calls[0]![0]
  expect(text).toContain("one\\n\\u001b[2J")
  expect(text).toContain("missing key   left 3")
  expect(text).toContain('left " X "   right "x"')
  expect(text).not.toMatch(/hidden|\x1b/)
})

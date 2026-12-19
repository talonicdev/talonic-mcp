import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it, vi } from "vitest"
import { main } from "../src/server"

const dir = "examples/supplier-spend"
const remote = "https://raw.githubusercontent.com/talonicdev/talonic-mcp/main/" + dir + "/"
const read = (file: string) => readFileSync(join(dir, file), "utf8")
const digest = (file: string) =>
  createHash("sha256")
    .update(readFileSync(join(dir, file)))
    .digest("hex")

it("links to complete and limited invoice exercises from repository entry points", () => {
  for (const name of ["task.json", "april-only.json"]) {
    expect(readFileSync("README.md", "utf8")).toContain(remote + name)
    for (const entry of ["AGENTS.md", "CLAUDE.md"]) {
      expect(readFileSync(entry, "utf8")).toContain("./" + dir + "/" + name)
    }
  }
  const task = JSON.parse(read("task.json"))
  const limited = JSON.parse(read("april-only.json"))
  const files = ["april", "may"].map((month) => ({
    invoice: remote + month + ".pdf",
    invoice_sha256: digest(month + ".pdf"),
    lines: remote + month + ".csv",
    lines_sha256: digest(month + ".csv"),
  }))
  expect(task.files).toEqual(files)
  expect(task.check).toBe(remote + "README.md")
  expect(limited.question).toBe(task.question)
  expect(limited.files).toEqual(files.slice(0, 1))
  expect(limited.check).toBeUndefined()
  expect(read("april-only.json")).not.toMatch(/may\.(pdf|csv)|SAMPLE-0526|€176/i)
})

it("replays the documented CSV comparison without contacting a workspace", async () => {
  const args = [
    "--compare-csv",
    "may.csv",
    "ItemID",
    "april.csv",
    "ItemID",
    "--amount",
    "NetEUR",
    "NetEUR",
  ]
  expect(read("README.md")).toContain(args.join(" "))
  const out = vi.fn()
  const network = vi.fn()
  vi.stubGlobal("fetch", network)
  try {
    const argv = args.map((a) => (a.endsWith(".csv") ? join(dir, a) : a))
    expect(await main(argv, {}, out, vi.fn())).toBe(2)
    expect(network).not.toHaveBeenCalled()
    const result = JSON.parse(out.mock.calls[0]![0])
    expect(result.status).toBe("review")
    expect(result.comparison.amounts.totals).toEqual({
      left: "176",
      right: "148",
      left_minus_right: "28",
    })
    expect(result.evidence).toMatchObject([
      { key: "BX-01", amounts: ["126", "108"] },
      { key: "LB-02", amounts: ["50", "40"] },
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

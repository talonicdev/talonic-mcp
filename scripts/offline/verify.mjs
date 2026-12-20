import { strict as assert } from "node:assert"
import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const block = fileURLToPath(new URL("./block.cjs", import.meta.url))
const cli = fileURLToPath(new URL("../../dist/server.js", import.meta.url))
const dir = mkdtempSync(join(tmpdir(), "talonic-offline-"))
const write = (name, data) => writeFileSync(join(dir, name), data)
function run(code, ...args) {
  const p = spawnSync(process.execPath, ["--require", block, ...args], {
    cwd: dir,
    env: { TALONIC_API_KEY: "unused" },
    timeout: 12000,
    encoding: "utf8",
  })
  assert.equal(p.status, code, p.stderr)
  assert.doesNotMatch(p.stdout, /unused|private-note/)
  return p.stdout
}
try {
  run(88, "-e", "fetch('data:,blocked')")
  write("orders.csv", "id,net,note\n01,20.05,private-note\n02,20.15,private-note\n")
  write("receipts.csv", "ref,paid\n01,20.10\n02,20.10\n")
  const compare = [
    cli,
    "--compare-csv",
    "orders.csv",
    "id",
    "receipts.csv",
    "ref",
    "--amount",
    "net",
    "paid",
  ]
  const first = JSON.parse(run(2, ...compare))
  assert.equal(first.counts.different_amount, 2)
  assert.equal(first.comparison.amounts.totals.left_minus_right, "0")
  const saved = run(2, ...compare, "--recipe-only")
  assert.deepEqual(JSON.parse(saved), first.recipe)
  write("check.json", saved)
  const replay = [cli, "--check-csv", "check.json", "orders.csv", "receipts.csv"]
  const report = run(2, ...replay, "--review")
  assert.match(report, /difference \+0\.05/)
  assert.match(report, /difference -0\.05/)
  write("receipts.csv", "ref,paid\n02,20.15\n01,20.05\n")
  const later = JSON.parse(run(0, ...replay))
  assert.deepEqual(later.changed_since_baseline, { left: false, right: true })
  assert.equal(later.counts.matched, 2)
  const weekly = JSON.parse(run(0, cli, "--guide", "--json")).weekly_csv
  for (const name of ["invoiced.csv", "approved.csv", "revised.csv"]) write(name, weekly.files[name])
  // Follow the three documented commands without invoking a shell or downloading anything.
  const commands = [...weekly.guide.matchAll(/^npx -y @talonic\/mcp@[\d.]+ (.+)$/gm)]
  assert.equal(commands.length, 3)
  const args = (i) => commands[i][1].split(" ")
  const save = args(0)
  assert.deepEqual(save.splice(-2), [">", "rules.json"])
  write("rules.json", run(2, cli, ...save))
  const original = run(2, cli, ...args(1))
  assert.match(original, /Left total 170 +Right total 170/)
  assert.match(original, /"A".*difference \+15/)
  assert.match(original, /"B".*difference -15/)
  const revised = run(2, cli, ...args(2))
  assert.match(revised, /Left total 170 +Right total 185/)
  assert.doesNotMatch(revised, /"A"/)
  assert.match(revised, /"B" +left 2 +right 1 .*difference -15/)
  console.log("Weekly CSV replay kept only B for review after the correction")
  assert.equal(JSON.parse(run(0, cli, "--try")).examples.length, 5)
  console.log(
    "Passed with Node fetch, socket connect, datagram send and DNS lookup blocked. Five samples, two offsetting differences and two corrected matches.",
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}

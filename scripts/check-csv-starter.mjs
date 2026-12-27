// Run in the disposable npm project created by check-packed-discovery.sh.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const init = resolve("node_modules/@talonic/mcp/examples/replay-check/init-talonic-compare.mjs")
const cwd = resolve("project with spaces")
mkdirSync(cwd)
// Follow the install instructions an agent sees before it reaches the initializer.
const doc = (path) => readFileSync(resolve("node_modules/@talonic/mcp", path), "utf8")
const guide = doc("examples/replay-check/import.md")
const installs = (text) => [...text.matchAll(/^npm install .*@talonic\/mcp@(\d+\.\d+\.\d+)$/gm)].map((m) => m[1])
const [version] = installs(guide)
assert(version)
assert.deepEqual(installs(guide), [version, version])
assert.deepEqual(installs(doc("README.md")), [version])
assert(guide.includes(createHash("sha256").update(readFileSync(init)).digest("hex")))
assert.match(guide, /talonic-mcp\/[a-f0-9]{40}\/examples\/replay-check\/init-talonic-compare\.mjs -o/)
const manifest = JSON.stringify({ private: true, dependencies: { "@talonic/mcp": version } })
writeFileSync(join(cwd, "package.json"), manifest)
function run(script, args = [], status = 0) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", timeout: 15000 })
  assert.equal(result.status, status, result.stderr + result.stdout)
  return JSON.parse(result.stdout)
}
const plan = run(init, ["."])
assert.equal(plan.status, "created")
assert.equal(plan.verified, false)
assert.equal(plan.npm_install, null)
assert.equal(run(init, ["."]).status, "unchanged")
assert.equal(run(init, [".", "--dev-only"], 3).status, "conflict")
assert.equal(readFileSync(join(cwd, "package.json"), "utf8"), manifest)
// Exercise the packed CSV engine regardless of the next patch version.
writeFileSync(
  join(cwd, "caller.mjs"),
  `import { compareFiles } from "./talonic-compare/compare.mjs"
   const rules = {left:{key:"ID",amount:"InvoiceNet"},right:{key:"Ref",amount:"ApprovedNet"}}
   console.log(JSON.stringify(await compareFiles("left.csv","right.csv",rules)))`,
)
writeFileSync(join(cwd, "left.csv"), "ID,InvoiceNet\n007,10.00\n7,9.00\n")
writeFileSync(join(cwd, "right.csv"), "Ref,ApprovedNet\n7,9.00\n007,9.99\n")
const changed = run("caller.mjs")
assert.equal(changed.ok, false)
assert(changed.report.evidence.some((row) => row.key === "007" && row.state === "different_amount"))
writeFileSync(join(cwd, "right.csv"), "Ref,ApprovedNet\n7,9.00\n007,10.00\n")
assert.equal(run("caller.mjs").ok, true)
const file = join(cwd, "talonic-compare/compare.mjs")
appendFileSync(file, "// user edit")
assert.equal(run(init, ["."], 3).status, "conflict")
assert(readFileSync(file, "utf8").endsWith("// user edit"))
console.log("Packed CSV starter passed")

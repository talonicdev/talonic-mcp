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
const installs = (text) =>
  [...text.matchAll(/^npm install .*@talonic\/mcp@(\d+\.\d+\.\d+)$/gm)].map((m) => m[1])
const [version] = installs(guide)
assert(version)
assert.deepEqual(installs(guide), [version, version])
assert.deepEqual(installs(doc("README.md")), [version])
assert(guide.includes(createHash("sha256").update(readFileSync(init)).digest("hex")))
assert.match(
  guide,
  /talonic-mcp\/[a-f0-9]{40}\/examples\/replay-check\/init-talonic-compare\.mjs -o/,
)
const manifest = JSON.stringify({ private: true, dependencies: { "@talonic/mcp": version } })
writeFileSync(join(cwd, "package.json"), manifest)
function run(script, args = [], status = 0) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 15000,
  })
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

// Keep the version already chosen by the project. Checks are generated for
// that exact install, never a range or whatever the registry currently serves.
for (const pin of ["0.1.181", "0.1.182", "0.1.183", "0.1.184"]) {
  const target = join(cwd, pin)
  mkdirSync(target)
  const manifest = join(target, "package.json")
  writeFileSync(manifest, JSON.stringify({ dependencies: { "@talonic/mcp": pin } }))
  const first = run(init, [target])
  assert.equal(first.version, pin)
  assert.equal(first.npm_install, null)
  const check = join(target, "talonic-compare/check.mjs")
  const built = readFileSync(check, "utf8")
  assert.equal(built.split("'" + pin + "'").length, 3)
  // An interrupted install must not cause a second run to choose a different pin.
  writeFileSync(manifest, "{}")
  const resumed = run(init, [target])
  assert.equal(resumed.status, "unchanged")
  assert.equal(resumed.version, pin)
  assert.equal(resumed.npm_install.at(-1), "@talonic/mcp@" + pin)
  const changed = pin === version ? "0.1.181" : version
  writeFileSync(manifest, JSON.stringify({ dependencies: { "@talonic/mcp": changed } }))
  assert.equal(run(init, [target], 3).status, "conflict")
  assert.equal(readFileSync(check, "utf8"), built)
}

for (const [i, dep] of ["^" + version, "latest", "0.1.184-beta.1", "0.1.180"].entries()) {
  const dir = join(cwd, "conflict-" + i)
  mkdirSync(dir)
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ dependencies: { "@talonic/mcp": dep } }),
  )
  assert.equal(run(init, [dir], 3).status, "conflict")
  assert.throws(() => readFileSync(join(dir, "talonic-compare/compare.mjs")), { code: "ENOENT" })
}

const workspace = join(cwd, "workspace")
const nested = join(workspace, "app")
mkdirSync(nested, { recursive: true })
writeFileSync(join(nested, "package.json"), "{}")
writeFileSync(
  join(workspace, "package.json"),
  JSON.stringify({ devEngines: { packageManager: { name: "pnpm" } } }),
)
assert.equal(run(init, [nested], 3).status, "conflict")
writeFileSync(join(workspace, "package.json"), "{}")
writeFileSync(join(workspace, "yarn.lock"), "")
writeFileSync(join(nested, ".git"), "gitdir: ../.git/modules/app")
assert.equal(run(init, [nested], 3).status, "conflict")
assert.throws(() => readFileSync(join(nested, "talonic-compare/compare.mjs")), { code: "ENOENT" })

// A marker in the user's home is not enough to claim a standalone project.
const personal = join(cwd, "personal")
const standalone = join(personal, "standalone")
mkdirSync(standalone, { recursive: true })
writeFileSync(join(personal, "yarn.lock"), "")
writeFileSync(join(standalone, "package.json"), "{}")
const solo = spawnSync(process.execPath, [init, standalone], {
  env: { ...process.env, HOME: personal, USERPROFILE: personal },
  encoding: "utf8",
  timeout: 15000,
})
assert.equal(solo.status, 0, solo.stderr + solo.stdout)
assert.equal(JSON.parse(solo.stdout).version, version)

const empty = join(cwd, "new project")
mkdirSync(empty)
writeFileSync(join(empty, "package.json"), "{}")
const fresh = run(init, [empty])
assert.equal(fresh.version, version)
assert.equal(fresh.npm_install.at(-1), "@talonic/mcp@" + version)
assert.ok(
  fresh.npm_install.includes("--no-audit") && fresh.npm_install.includes("--ignore-scripts"),
)
console.log("Existing CSV pins, pending installs and package manager conflicts checked")

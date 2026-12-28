// Run from the repository root with Node 18+. Use only the checkout and Node built-ins.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { traceSample } from "./trace-sample.mjs"

const cli = "scripts/trace-sample.mjs"
const data = "src/preview/sample.json"
const offline = ["--require", resolve("scripts/offline/block.cjs")]
const sample = JSON.parse(readFileSync(data, "utf8"))
const [jobs, issues, properties] = sample.tables
assert.equal(jobs.rows.length, 32)
for (const [id, order, issue] of jobs.rows) {
  const [issueId, , property] = issues.rows.find((row) => row[1] === issue)
  const [propertyId] = properties.rows.find((row) => row[1] === property)
  const result = traceSample(order)
  assert.equal(result.status, "verified")
  assert.equal(result.synthetic, true)
  assert.equal(result.source, "offline")
  assert.deepEqual([result.order, result.issue, result.property], [order, issue, property])
  assert.deepEqual(result.citations, [
    { path: "Maintenance/jobs", record: id },
    { path: "Maintenance/issues", record: issueId },
    { path: "Property/properties", record: propertyId },
  ])
}
const rejected = { status: "unverified", synthetic: true, source: "offline" }
assert.deepEqual(traceSample("unknown"), rejected)
assert.deepEqual(traceSample(), rejected)
const expected = traceSample("WO-50480")
assert.equal(expected.snapshot, "0aecfeca15f27061786acace56c8d9a9e942760fd6a6ac7b76ad6e84a5e3bef7")
assert.equal(expected.property, "PRP-21346")
assert.equal(expected.citations[2].record, 448)
const temp = mkdtempSync(join(tmpdir(), "talonic-offline-"))
try {
  const main = join(temp, cli)
  const source = join(temp, data)
  mkdirSync(join(temp, "scripts"))
  mkdirSync(join(temp, "src/preview"), { recursive: true })
  copyFileSync(cli, main)
  function refuses(...args) {
    const run = spawnSync(process.execPath, [...offline, main, ...args], {
      encoding: "utf8",
      cwd: temp,
    })
    assert.equal(run.status, 1)
    assert.equal(run.stderr, "")
    assert.deepEqual(JSON.parse(run.stdout), rejected)
  }
  refuses()
  copyFileSync(data, source)
  refuses("unexpected")
  const dir = join(temp, "linked")
  symlinkSync(join(temp, "scripts"), dir, "junction")
  const run = execFileSync(process.execPath, [...offline, join(dir, "trace-sample.mjs")], {
    cwd: temp,
  })
  assert.deepEqual(JSON.parse(run), expected)
  const consumer =
    'import { traceSample } from "./scripts/trace-sample.mjs"; console.log(JSON.stringify(traceSample("WO-50472")))'
  const app = join(temp, "lookup.mjs")
  writeFileSync(app, consumer)
  const out = execFileSync(process.execPath, [...offline, app], { cwd: dir })
  assert.deepEqual(JSON.parse(out), traceSample("WO-50472"))
  assert.equal(traceSample("WO-50472").property, "PRP-20444")
  assert.equal(traceSample("WO-50472").citations[2].record, 148)
  // Even an edit outside the requested records must invalidate the snapshot.
  const changed = structuredClone(sample)
  changed.tables[0].rows[1][1] = "WO-CHANGED"
  writeFileSync(source, JSON.stringify(changed))
  refuses()
} finally {
  rmSync(temp, { recursive: true, force: true })
}
console.log(
  "Checked 32 fictional work orders, CLI and import, missing or changed sample and extra input.",
)

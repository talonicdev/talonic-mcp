// Node 22.13+ only. This optional example uses an in-memory database and fictional records.
import { DatabaseSync } from "node:sqlite"
import { readFile } from "node:fs/promises"
import assert from "node:assert/strict"
import { expectedJobs, reviewJobs } from "./review.mjs"

const csv = (name) => readFile(new URL("job-" + name + ".csv", import.meta.url))
const rules = JSON.parse(await readFile(new URL("job-rules.json", import.meta.url), "utf8"))
const log = await csv("log")
const invoices = await csv("invoices")
const approvals = await csv("approvals")
const revised = await csv("revised")
const final = Buffer.from("JobID,Approved_EUR\nJ-102,185.00\nJ-101,145.00\n")
const short = (file) => Buffer.from(file.toString().split("\n").slice(0, 2).join("\n") + "\n")
const repeated = Buffer.concat([log, Buffer.from("J-102,185.00,Note 3,1\n")])
const versions = [
  ["original", { log, approvals, invoices }, ["J-101", "J-102"]],
  ["corrected", { log, approvals: revised, invoices }, ["J-102"]],
  ["missing", { log: short(log), approvals: final, invoices }, ["J-102"]],
  ["duplicate", { log: repeated, approvals: final, invoices }, ["J-102"]],
  [
    "omitted",
    {
      log: short(log),
      approvals: Buffer.from("JobID,Approved_EUR\nJ-101,145.00\n"),
      invoices: short(invoices),
    },
    ["J-102"],
  ],
  ["matched", { log, approvals: final, invoices }, []],
]

const db = new DatabaseSync(":memory:")
const snapshots = []
try {
  db.exec("CREATE TABLE jobs (id TEXT PRIMARY KEY, revision TEXT, reason TEXT, refs TEXT)")
  db.exec("CREATE INDEX open_jobs ON jobs(id) WHERE reason IS NOT NULL")
  const insert = db.prepare("INSERT INTO jobs VALUES (?,?,?,?)")
  const queue = db.prepare(
    "SELECT id, revision, reason FROM jobs WHERE reason IS NOT NULL ORDER BY id",
  )
  const trace = db.prepare("SELECT revision, refs FROM jobs WHERE id = ?")
  let baseline
  for (const [revision, data, expected] of versions) {
    const result = await reviewJobs(data, baseline ?? rules)
    baseline ??= result.recipe
    // Replace both readers' input atomically. No reading the old snapshot on failure.
    db.exec("BEGIN")
    try {
      db.exec("DELETE FROM jobs")
      for (const { id, issues, records } of result.jobs)
        insert.run(id, revision, issues.join(" · ") || null, JSON.stringify(records))
      db.exec("COMMIT")
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }
    const finance = queue.all()
    const { revision: seen, refs } = trace.get("J-102")
    const operations = { id: "J-102", revision: seen, records: JSON.parse(refs) }
    assert.equal(seen, revision)
    assert.ok(finance.every((row) => row.revision === seen))
    assert.deepEqual(
      finance.map((row) => row.id),
      expected,
    )
    if (revision === "corrected") {
      assert.deepEqual(result.changed, { left: false, right: true })
      assert.deepEqual(operations.records, { log: ["2"], approvals: ["1"], invoices: ["2"] })
    }
    if (revision === "missing") assert.equal(finance[0].reason, "Missing log")
    if (revision === "duplicate") assert.equal(finance[0].reason, "Duplicate log")
    if (revision === "omitted")
      assert.equal(finance[0].reason, "Missing log · Missing approvals · Missing invoices")
    // Include only these fixed, fictional inputs so another reader can reproduce
    // every example. Never print private exports in a real reporting workflow.
    const inputs = Object.fromEntries(
      Object.entries(data).map(([name, bytes]) => [name, bytes.toString("utf8")]),
    )
    snapshots.push({ revision, finance, operations, inputs })
  }
} finally {
  db.close()
}
if (process.argv.includes("--json"))
  console.log(JSON.stringify({ synthetic: true, expectedJobs, snapshots }, null, 2))
else
  for (const { revision, finance, operations } of snapshots)
    console.log(
      revision,
      "| Finance",
      finance.map((x) => x.id + " " + x.reason).join(", ") || "No open jobs",
      "| Operations J-102",
      JSON.stringify(operations.records),
    )

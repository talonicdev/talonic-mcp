// Use only the fictional sample in this checkout. No install, build or connection.
import { createHash } from "node:crypto"
import { readFileSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

const snapshot = "0aecfeca15f27061786acace56c8d9a9e942760fd6a6ac7b76ad6e84a5e3bef7"

function one(items) {
  if (items.length !== 1) throw Error("Missing or ambiguous source")
  return items[0]
}

// Return only the fields needed for this lookup. Source IDs precede the column values.
function lookup(tables, path, key, value, next) {
  const { columns, rows } = one(tables.filter((table) => table.path === path))
  function column(name) {
    const index = columns.indexOf(name)
    if (index < 0 || columns.lastIndexOf(name) !== index) throw Error("Missing or ambiguous field")
    return index + 1
  }
  const index = column(key)
  const row = one(rows.filter((row) => row[index] === value))
  return { citation: { path, record: row[0] }, next: next && row[column(next)] }
}

export function traceSample(order) {
  try {
    const sample = JSON.parse(
      readFileSync(new URL("../src/preview/sample.json", import.meta.url), "utf8"),
    )
    const digest = createHash("sha256").update(JSON.stringify(sample)).digest("hex")
    if (digest !== snapshot || typeof order !== "string") throw Error("Unexpected sample or input")
    const job = lookup(sample.tables, "Maintenance/jobs", "JobRef", order, "IssueId")
    const issue = lookup(sample.tables, "Maintenance/issues", "IssueId", job.next, "PropertyRef")
    const property = lookup(sample.tables, "Property/properties", "Property ID", issue.next)
    return {
      status: "verified",
      synthetic: true,
      source: "offline",
      snapshot,
      order,
      issue: job.next,
      property: issue.next,
      citations: [job.citation, issue.citation, property.citation],
    }
  } catch {
    return { status: "unverified", synthetic: true, source: "offline" }
  }
}

function isMain() {
  if (typeof import.meta.main === "boolean") return import.meta.main
  if (!process.argv[1]) return false
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMain()) {
  process.exitCode = 1
  const result = traceSample(process.argv.length === 2 ? "WO-50480" : null)
  console.log(JSON.stringify(result))
  if (result.status === "verified") process.exitCode = 0
}

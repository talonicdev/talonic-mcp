// A two-job exercise. In a real project, get the expected IDs independently of all three exports.
import { compareCsv } from "@talonic/mcp/csv"

export const expectedJobs = Object.freeze(["J-101", "J-102"])
const billed = { key: "JobID", amount: "Billed_EUR" }

export async function reviewJobs({ log, invoices, approvals }, rules) {
  // Start with the same reviewed log and rules you can use in the offline checker.
  const a = await compareCsv(log, approvals, rules)
  const b = await compareCsv(log, invoices, { left: rules.left, right: billed })
  if (
    a.sameBytes ||
    b.sameBytes ||
    a.report.sources.right.sha256 === b.report.sources.right.sha256 ||
    a.report.sources.left.sha256 !== b.report.sources.left.sha256
  )
    throw Error("Check that the job log is stable and all three sources are independent.")

  const index = ({ report }) => {
    const rows = new Map()
    if (report.comparison.basis !== "key_and_amount") throw Error("Select the EUR amount columns.")
    for (const row of report.evidence) {
      if (row.state === "missing_key" || !expectedJobs.includes(row.key))
        throw Error("Review unassigned records against the expected job list.")
      rows.set(row.key, row)
    }
    return rows
  }
  const approval = index(a)
  const invoice = index(b)
  const jobs = expectedJobs.map((id) => {
    const approved = approval.get(id)
    const billed = invoice.get(id)
    const records = {
      log: approved?.left ?? [],
      approvals: approved?.right ?? [],
      invoices: billed?.right ?? [],
    }
    const issues = []
    for (const [source, refs] of Object.entries(records)) {
      if (!refs.length) issues.push("Missing " + source)
      if (refs.length > 1) issues.push("Duplicate " + source)
    }
    for (const [source, row] of [
      ["Approval", approved],
      ["Invoice", billed],
    ]) {
      if (row?.state === "different_amount") issues.push(source + " differs")
      if (row?.state === "invalid_amount")
        issues.push("Check " + source.toLowerCase() + " and log amounts")
    }
    if (!issues.length && (approved?.state !== "matched" || billed?.state !== "matched"))
      throw Error("Check the evidence before marking a job matched.")
    return { id, issues, records }
  })
  return { jobs, recipe: a.report.recipe, changed: a.report.changed_since_baseline }
}

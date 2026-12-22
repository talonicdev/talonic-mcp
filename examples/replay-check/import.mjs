// Run from the installed package with Node.js. The files are fictional.
import { readFile } from "node:fs/promises"
import { compareCsv } from "@talonic/mcp/csv"

const csv = (name) => readFile(new URL(name, import.meta.url))
const invoices = await csv("invoiced.csv")
const first = await compareCsv(invoices, await csv("approved.csv"), {
  left: { key: "ID", amount: "InvoiceNet" },
  right: { key: "Ref", amount: "ApprovedNet" },
})
const corrected = await compareCsv(invoices, await csv("revised.csv"), first.report.recipe)

for (const { report, sameBytes } of [first, corrected]) {
  if (sameBytes || report.status === "empty") throw Error("Check the two source exports.")
  console.log(
    JSON.stringify({
      status: report.status,
      changed: report.changed_since_baseline,
      review: report.evidence.filter((row) => row.state !== "matched"),
    }),
  )
}

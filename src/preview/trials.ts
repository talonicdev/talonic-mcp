import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { packageExample } from "../sample-tasks.js"
import { parse } from "csv-parse/sync"
import { z } from "zod"
import spend from "../../examples/supplier-spend/task.json" with { type: "json" }
import { inspectTables } from "../csv-inspection.js"
import { parseTable } from "../csv-check.js"
import { amountTotals } from "../tools/amount-totals.js"
import { runRecipe } from "../tools/registry-jobs.js"
import { previewRegistry, previewRecipe, previewHandoff } from "./server.js"
import { tryRegistry } from "./try.js"
import { VERSION } from "../version.js"
import { localInspection, sampleAnnotations, trialMenu } from "./menu.js"
export { trialMenu }

// Only the pinned, fictional example can provide bytes. No command-line paths or remote requests.
function invoice(which: "april" | "may") {
  const ref = spend.files[which === "april" ? 0 : 1]!
  function read(ext: "pdf" | "csv", hash: string) {
    const bytes = readFileSync(packageExample(which, ext))
    if (createHash("sha256").update(bytes).digest("hex") !== hash) throw Error("Sample changed")
    return bytes
  }
  read("pdf", ref.invoice_sha256)
  const data = read("csv", ref.lines_sha256)
  const lines = z
    .array(
      z
        .object({
          InvoiceID: z.string().min(1),
          ItemID: z.string().min(1),
          Item: z.string().min(1),
          Page: z.string().regex(/^[1-9]\d*$/),
          NetEUR: z.string().regex(/^\d+\.\d{2}$/),
        })
        .passthrough(),
    )
    .nonempty()
    .parse(parse(data, { columns: true, skip_empty_lines: true }))
  if (
    new Set(lines.map((r) => r.InvoiceID)).size !== 1 ||
    new Set(lines.map((r) => r.ItemID)).size !== lines.length
  )
    throw Error("Ambiguous invoice")
  const cents = lines.reduce((n, r) => n + toCents(r.NetEUR), 0)
  if (!Number.isSafeInteger(cents)) throw Error("Invalid sample total")
  return {
    source: which + ".pdf",
    invoice_sha256: ref.invoice_sha256,
    lines,
    cents,
  }
}

function toCents(net: string) {
  return Number(net.replace(".", ""))
}
function euros(cents: number) {
  return (cents < 0 ? "-€" : "€") + (Math.abs(cents) / 100).toFixed(2).replace(/\.00$/, "")
}

async function example(id: string, hosted: boolean) {
  switch (id) {
    case "schema-discovery": {
      const inventory = (await tryRegistry("talonic_discover_data")).examples[0]!.result
      const checked = await runRecipe(previewRegistry(), previewRecipe())
      if (!checked.comparison.complete_one_to_one) throw Error("Review the sample link")
      return {
        answer: `All ${checked.counts.matched} jobs match issues by ${checked.recipe.left.key}. This checks identifiers only.`,
        snapshot: checked.snapshot,
        tables: inventory.tables,
        link: checked.recipe,
        counts: checked.counts,
        pairing: checked.comparison,
        check:
          "Only the two checked columns were compared. Inspect their business meaning before combining records.",
        local: localInspection.cli,
      }
    }
    case "spreadsheet-reconciliation": {
      const report = await runRecipe(previewRegistry(true), previewRecipe(true))
      const differences = report.evidence
        .filter((row) => row.state !== "matched")
        .map((row) => ({
          ...row,
          billed_minus_approved:
            row.state === "different_amount" && "amounts" in row
              ? (amountTotals([row], report.comparison.complete_one_to_one)?.left_minus_right ??
                null)
              : null,
        }))
      const totals = report.comparison.amounts?.totals
      if (!totals) throw Error("Incomplete comparison")
      const review = differences.map((d) => {
        if (!("key" in d) || d.billed_minus_approved == null) throw Error("Incomplete comparison")
        const amount = d.billed_minus_approved
        const over = !amount.startsWith("-")
        return (
          d.key + " is £" + amount.replace(/^-/, "") + (over ? " over" : " under") + " approval"
        )
      })
      return {
        answer: `Billed £${totals.left} and approved £${totals.right} net. ${review.join(". ")}.`,
        snapshot: report.snapshot,
        recipe: report.recipe,
        counts: report.counts,
        comparison: report.comparison,
        unit: "GBP net",
        differences,
        check:
          "Compare net amounts in GBP. The two line differences cancel in the total. Payment remains unknown.",
        local: localInspection.cli,
      }
    }
    case "database-query": {
      const earlier = invoice("april")
      const later = invoice("may")
      const changes = later.lines.map((row) => {
        const original = earlier.lines.find((r) => r.ItemID === row.ItemID)
        if (!original || original.Item !== row.Item) throw Error("Unmatched invoice item")
        const delta = toCents(row.NetEUR) - toCents(original.NetEUR)
        return row.Item + " " + (delta > 0 ? "+" : "") + euros(delta)
      })
      if (changes.length !== earlier.lines.length) throw Error("Missing invoice item")
      return {
        answer: `Net spend changed by ${euros(later.cents - earlier.cents)} from ${earlier.lines[0]!.InvoiceID} to ${later.lines[0]!.InvoiceID}. ${changes.join(", ")}.`,
        question: spend.question,
        unit: "EUR net",
        change_cents: later.cents - earlier.cents,
        earlier,
        later,
        check: hosted
          ? "Trace each difference to the cited invoice, page and item. This sample used fictional rows. No live database was queried."
          : "Trace each difference to the cited invoice, page and item. This is a local calculation on fictional rows. No live database was queried.",
      }
    }
    case "document-capture": {
      const source = invoice("may")
      return {
        answer:
          source.lines
            .map((row) => `${row.Item} ${euros(toCents(row.NetEUR))} on page ${row.Page}`)
            .join(", ") +
          `. Prepared lines total ${euros(source.cents)} net. No extraction was run.`,
        ...source,
        check:
          "These are prepared example rows, with the original PDF in examples/supplier-spend. Verify each line on the source page. No extraction was run.",
      }
    }
    case "data-permissions": {
      const visible = invoice("april")
      return {
        answer:
          "Only April is visible in this example. The change remains unknown. No permissions were changed.",
        visible,
        comparison: null,
        access_changed: false,
        check:
          "This reader has one period. The change is unknown. A hidden or missing period cannot be counted as zero. This exercise does not test live permissions.",
      }
    }
    case "shared-app-data": {
      const draft = (await tryRegistry("talonic_build_app_draft")).examples[0]!.result
      const content = z
        .object({
          input_bindings: z
            .array(z.object({ source: z.object({ referenceDataId: z.string() }) }))
            .min(2),
        })
        .parse(draft.content)
      const sources = content.input_bindings.map((x) => x.source.referenceDataId)
      const apps = [
        { name: "Reconciliation", sources },
        { name: "Follow-up", sources: sources.slice(1) },
      ]
      const shared = sources.filter((x) => apps.every((a) => a.sources.includes(x)))
      return {
        answer: `The two sample apps share ${shared.join(", ")}. Neither app was saved.`,
        apps,
        shared,
        saved: false,
        check:
          "These two fictional apps share a source. The same source does not prove two readers can see the same rows. No app was installed.",
      }
    }
    case "data-quality": {
      const a = parseTable("Code,Units\nA,10\nB,4\n,20\nC,8", "Left", parse)
      const b = parseTable("Reference,State\nB,Open\nA,Closed\nA,Open\nD,Open", "Right", parse)
      const inspection = inspectTables(a, b)
      const blanks = inspection.left.columns[0]!.first_blank_records
      const pair = inspection.right!.columns[0]!.first_duplicate_pairs[0]!
      const example = inspection.candidates![0]!
      return {
        answer: `Left record ${blanks.join(", ")} has a blank code. Right records ${pair.join(" and ")} repeat ${b.data[pair[0]! - 1]![0]}. Left record ${example.first_multiplied_left[0]!.record} would appear ${example.first_multiplied_left[0]!.copies} times. ${example.unmatched_left} left records have no match. Check the relationship before adding amounts.`,
        inputs: [a, b],
        ...inspection,
        check:
          "One code is blank and a reference repeats. Check unmatched rows and stop before summing.",
        local: localInspection.cli,
      }
    }
    default:
      throw Error("Unknown sample")
  }
}

/** Run only a packaged exercise. Workspace calls require a separate authorized client. */
export async function runTrial(id: string, hosted = false) {
  const entry = trialMenu.find((t) => t.id === id)
  if (!entry) throw Error("Unknown task")
  const result = await example(id, hosted)
  const workspace = previewHandoff(id === "spreadsheet-reconciliation" ? "approvals" : undefined)
  return {
    synthetic: true,
    annotations: sampleAnnotations,
    version: VERSION,
    task: id,
    question: entry.question,
    result,
    workspace: { tool: entry.workspace_tool, guide: entry.guide, check: entry.check },
    own_data:
      "local" in result
        ? {
            local_files: localInspection,
            ...workspace,
            when: "The local CSV check works without signing in. " + workspace.when,
          }
        : workspace,
  }
}

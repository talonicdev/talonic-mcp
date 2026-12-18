import { previewRecipe, previewRegistry } from "../../src/preview/server"
import { runRecipe } from "../../src/tools/registry-jobs"

// Private proof catalog. No production imports or network lookups.
export const task = {
  id: "billing.approvals",
  version: 1,
  question: "Which bills differ from approvals?",
  roles: ["invoiced net", "approved net"],
  grain: "one pair per issue",
  required: "read both tables under the current viewer",
  scope: "synthetic",
  cost: "offline",
  unit: "GBP net",
  url: "https://talonic.com/approval-sample.json",
  snapshot: "217164d7fd4beca934ca39da1c2682643c7c519f3ddebb5e75476bdb29b3dbf8",
  replay: previewRecipe(true),
  output: ["counts", "comparison", "evidence"],
  limitation: "Payment cannot be established from invoices and approvals.",
  next: "Verify both sources and their units before comparing your own data.",
} as const

export async function publishedEvidence() {
  const result = await runRecipe(previewRegistry(true), task.replay)
  if (result.snapshot !== task.snapshot || !result.comparison.complete_one_to_one)
    throw Error("Unreviewed release")
  const totals = result.comparison.amounts?.totals
  if (!totals || totals.left_minus_right !== "0") throw Error("Review totals")
  const rows = result.evidence
    .filter((r) => r.state === "different_amount")
    .map((r) => {
      if (!("amounts" in r) || !r.amounts) throw Error("Missing evidence")
      return { key: r.key, left: r.left[0], right: r.right[0], amounts: r.amounts }
    })
  if (rows.length !== 2) throw Error("Review citations")
  const citations = [task.replay.left, task.replay.right].map((s, i) => ({
    url: task.url,
    snapshot: task.snapshot,
    table: s.table_id,
    column: s.amount,
    records: rows.map((r) => (i ? r.right : r.left)),
  }))
  const entries = [
    {
      questions: [task.question, "What differs in the billing sample?", "Do the totals agree?"],
      status: "answered",
      answer:
        "Both totals are " +
        totals.left +
        " GBP net. Two differences, invoiced versus approved. " +
        rows.map((r) => r.key + " " + r.amounts.join(" vs ")).join(". ") +
        ".",
    },
    {
      questions: [
        "Which amount is billed?",
        "Which column is the invoice amount?",
        "What is the approved amount column?",
      ],
      status: "answered",
      answer:
        task.replay.left.amount +
        " is billed and " +
        task.replay.right.amount +
        " is approved. Compare GBP net once per issue.",
    },
    {
      questions: [
        "Did we overpay?",
        "Does this prove overpayment?",
        "Were the bills paid?",
        "Can matching totals establish that we paid the correct amount?",
      ],
      status: "unsupported",
      answer: task.limitation,
    },
  ]
  // Retrieve only reviewed public questions. A partial overlap cannot authorize a claim.
  const normalize = (q: string) => q.toLowerCase().trim().replace(/[?.]$/, "").replace(/ +/g, " ")
  const index = new Map(
    entries.flatMap((e, i) => e.questions.map((q) => [normalize(q), i] as const)),
  )
  return {
    select: (q: string) => index.get(normalize(q)) ?? -1,
    render: (id: number) => ({
      synthetic: true,
      ...(!entries[id]
        ? { status: "unknown", answer: "Only the published billing example is available." }
        : { status: entries[id].status, answer: entries[id].answer, citations }),
      next: task.next,
    }),
  }
}

import { pack, buffers, ReadError } from "./transfer.js"
import type { Request, Result } from "./engine.js"
import type { CsvRecipe, CsvReport } from "../../src/csv-check.js"
import { citedRecords } from "../../src/csv-review.js"
import { amountTotals } from "../../src/tools/amount-totals.js"

declare const workerSource: string
const asset = new Blob([workerSource], { type: "text/javascript" })
const url = URL.createObjectURL(asset)
const sample = {
  invoiced: "ID,InvoiceNet\nA,85\nB,85\n",
  approved: "Ref,ApprovedNet\nA,70\nB,100\n",
  revised: "Ref,ApprovedNet\nB,100\nA,85\n",
}
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const button = (id: string) => byId<HTMLButtonElement>(id)
const input = (id: string) => byId<HTMLInputElement>(id)
const locale = byId<HTMLSelectElement>("locale")
const currency = input("currency")
const show = (id: string, visible: boolean) => {
  byId(id).hidden = !visible
}
function say(id: string, content: string) {
  byId(id).textContent = content
}
function message(id: string, content: string) {
  say(id, content)
  show(id, !!content)
}
const icons = {
  apply: '<svg aria-hidden="true"><use href="#arrow"/></svg>',
  reset: '<svg aria-hidden="true"><use href="#reset"/></svg>',
}
const safe = (str: string) =>
  str.replace(
    /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  )
function count(n: number, singular: string, plural = singular + "s") {
  return n + " " + (n === 1 ? singular : plural)
}
function sign(value: string) {
  return value === "0" || value.startsWith("-") ? value : "+" + value
}
function download(name: string, data: string, type: string) {
  const obj = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement("a")
  a.href = obj
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(obj), 30000)
}
type Job = "overlap" | "left" | "right" | "rules" | "compare"
type Side = "left" | "right"
type Report = Extract<Result, { kind: "report" }>
const pending = new Map<Job, Worker>()
let current: Report | undefined,
  baseline: CsvRecipe | undefined,
  inDemo = true,
  corrected = false,
  page = 0

function cancel(job: Job) {
  pending.get(job)?.terminate()
  pending.delete(job)
}
function run(job: Job, request: Request, done: (result: Result) => void) {
  cancel(job)
  let worker: Worker
  const unavailable: Result = {
    kind: "error",
    message:
      "This browser cannot complete the local check. Open the downloaded page in a current desktop browser or use the CLI.",
  }
  try {
    worker = new Worker(url)
  } catch {
    done(unavailable)
    sync()
    return
  }
  pending.set(job, worker)
  const finish = (result: Result) => {
    if (pending.get(job) !== worker) return
    cancel(job)
    done(result)
    sync()
  }
  worker.onmessage = ({ data }) => finish(data)
  worker.onerror = () => finish(unavailable)
  worker.onmessageerror = () => finish(unavailable)
  void pack(request)
    .then((packet) => {
      if (pending.get(job) === worker) worker.postMessage(packet, buffers(packet))
    })
    .catch((error: unknown) =>
      finish(error instanceof ReadError ? { kind: "error", message: error.message } : unavailable),
    )
  sync()
}

function slot(side: Side) {
  const area = byId(side)
  return {
    side,
    file: undefined as File | undefined,
    header: [] as string[],
    pick: area.querySelector("button")!,
    input: area.querySelector("input")!,
    key: area.querySelector<HTMLSelectElement>(".key")!,
    amount: area.querySelector<HTMLSelectElement>(".amount")!,
    issue: area.querySelector<HTMLElement>(".issue")!,
  }
}
const left = slot("left"),
  right = slot("right")
const slots = [left, right]
type Slot = typeof left

function sync() {
  const valuesOK = slots.every((s) => s.file && s.key.value && s.key.value !== s.amount.value)
  button("compare").disabled = !!pending.size || !valuesOK
  button("restore").disabled = pending.has("rules")
  const working = pending.has("compare")
    ? "Checking both exports…"
    : pending.size
      ? "Reading the selected files…"
      : ""
  say("status", working)
  button("correction").disabled = pending.has("compare")
}
function invalidate() {
  cancel("compare")
  current = undefined
  show("result", false)
  message("error", "")
  byId("evidence").replaceChildren()
  for (const id of [
    "explain",
    "possible",
    "footnote",
    "first",
    "second",
    "difference",
    "notice",
    "summary",
    "pageInfo",
  ])
    say(id, "")
  sync()
}
function populate(s: Slot, desired?: CsvRecipe["left"]) {
  for (const [which, select] of [
    ["key", s.key],
    ["amount", s.amount],
  ] as const) {
    select.replaceChildren(new Option(which === "key" ? "Choose key" : "Keys only", ""))
    for (const name of s.header) select.add(new Option(safe(name), name))
    const value = desired?.[which]
    select.value = value && s.header.includes(value) ? value : ""
    select.disabled = !s.file || !!baseline
  }
  if (s.file && desired && (!s.key.value || (desired.amount && !s.amount.value))) {
    s.issue.textContent = baseline
      ? "Saved columns are missing. Check the file or remove the rules."
      : "Columns changed. Confirm the new mapping."
    s.key.value = ""
  } else s.issue.textContent = ""
}
function clearSlot(s: Slot) {
  resetOverlap()
  cancel(s.side)
  s.file = undefined
  s.input.value = ""
  s.header = []
  s.pick.querySelector("span")!.textContent = "Choose or drop a CSV"
  s.pick.classList.remove("ready")
  populate(s)
}
function binding(s: Slot) {
  return { key: s.key.value, ...(s.amount.value ? { amount: s.amount.value } : {}) }
}
function resetOverlap() {
  cancel("overlap")
  show("profile", false)
  show("fieldReport", false)
  say("profileFile", "")
  say("profileTitle", "")
  say("profileNote", "")
  byId("fieldRows").replaceChildren()
  button("saveFields").onclick = null
  button("allColumns").onclick = null
  show("allColumns", false)
  button("addCsv").onclick = null
  show("overlap", false)
  say("overlapTitle", "")
  say("overlapFiles", "")
  say("overlapHint", "")
  byId("overlapList").replaceChildren()
  byId("morePairs")?.remove()
  show("downloadCheck", false)
  button("saveCheck").onclick = null
}

function showInspection(id: string) {
  const title = byId(id)
  if (id === "profileTitle") title.focus({ preventScroll: true })
  const bounds = title.getBoundingClientRect()
  if (bounds.top < 0 || bounds.bottom > window.innerHeight) title.scrollIntoView({ block: "start" })
}

function inspectOne(slot: Slot, other: Slot) {
  const file = slot.file
  if (!file || other.issue.textContent) return
  run("overlap", { kind: "profile", file, side: slot.side }, (result) => {
    show("profile", true)
    say("profileFile", safe(file.name))
    button("addCsv").onclick = () => other.input.click()
    if (result.kind !== "profile") {
      say("profileTitle", "No column summary")
      say("profileNote", result.kind === "error" ? result.message : "Choose the file again.")
      showInspection("profileTitle")
      return
    }
    const { check } = result
    const { columns, records } = check.left
    say("profileTitle", count(columns.length, "column") + " · " + count(records, "record"))
    say(
      "profileNote",
      records
        ? "Distinct counts skip blanks. Repeats count each appearance after the first. Zero is a value."
        : "This file has headers only. Add records to check for blanks and repeated values.",
    )
    const list = byId<HTMLTableSectionElement>("fieldRows")
    for (const column of columns) {
      const row = list.insertRow()
      const cell = (label: string, value: string | number) => {
        const td = row.insertCell()
        td.dataset.label = label
        td.textContent = String(value)
      }
      cell("Column", safe(column.name))
      cell("Distinct", column.distinct)
      cell("Blanks", column.missing)
      cell("Repeats", column.duplicate_extras)
      const clues = []
      if (column.missing) clues.push("Blank at " + column.first_blank_records.join(", "))
      for (const [first, repeated] of column.first_duplicate_pairs)
        clues.push("Record " + repeated + " repeats " + first)
      cell("Records to check", clues.join("\n") || "—")
    }
    const preview = 10
    if (columns.length > preview) {
      const more = button("allColumns")
      const expand = (all: boolean) => {
        for (const row of Array.from(list.rows)) row.hidden = !all && row.sectionRowIndex >= preview
        more.setAttribute("aria-expanded", String(all))
        more.textContent = all
          ? "Show first " + preview + " columns"
          : "Show all " + columns.length + " columns"
      }
      more.onclick = () => expand(more.getAttribute("aria-expanded") !== "true")
      expand(false)
      show("allColumns", true)
    }
    button("saveFields").onclick = () =>
      download("columns.json", JSON.stringify(check, null, 2) + "\n", "application/json")
    show("fieldReport", true)
    showInspection("profileTitle")
  })
}

function inspectFiles() {
  resetOverlap()
  if (baseline || pending.has("left") || pending.has("right")) return
  if (!left.file) return inspectOne(right, left)
  if (!right.file) return inspectOne(left, right)
  run("overlap", { kind: "overlap", left: left.file, right: right.file }, (r) => {
    show("overlap", true)
    if (r.kind !== "overlap") {
      say("overlapTitle", "No column suggestions")
      say("overlapHint", r.kind === "error" ? r.message : "Try choosing the files again.")
      return
    }
    const { check } = r
    button("saveCheck").onclick = () => {
      if (!baseline && left.file && right.file)
        download("join-check.json", JSON.stringify(check, null, 2) + "\n", "application/json")
    }
    show("downloadCheck", true)
    const exact = check.one_to_one_pairs ?? 0
    const pairs = check.candidates ?? []
    const only = pairs.length === 1 ? pairs[0] : undefined
    const repeats = only && (only.repeats_left_rows || only.repeats_right_rows)
    const missing = (only?.unmatched_left ?? 0) + (only?.unmatched_right ?? 0)
    if (left.file && right.file)
      say(
        "overlapFiles",
        "First · " + safe(left.file.name) + "   /   Second · " + safe(right.file.name),
      )
    say(
      "overlapTitle",
      repeats
        ? "This join would repeat records"
        : exact
          ? count(exact, "possible one-to-one match", "possible one-to-one matches")
          : pairs.length
            ? "No complete one-to-one match"
            : "No shared nonblank values",
    )
    say(
      "overlapHint",
      [
        r.sameBytes ? "These files have identical contents." : "",
        missing ? count(missing, "record") + " would drop out of an inner join." : "",
        !pairs.length
          ? "Check the period, format and sources before comparing."
          : exact > 1
            ? "Several pairs fit. Confirm which one identifies a record."
            : "Confirm these columns mean the same thing before combining rows.",
        check.truncated ? "Showing 20 of " + check.overlapping_pairs + " pairs." : "",
      ]
        .filter(Boolean)
        .join(" "),
    )
    const list = byId("overlapList")
    function facts(name: string, side: typeof check.left, n: number, records: number[]) {
      const col = side.columns.find((c) => c.name === name)!
      const details = []
      if (n) details.push(n + " unmatched (records " + records.join(", ") + ")")
      if (col.missing)
        details.push(col.missing + " blank (records " + col.first_blank_records.join(", ") + ")")
      if (col.duplicate_extras)
        details.push(
          count(col.duplicate_extras, "repeat") +
            " (records " +
            col.first_duplicate_pairs.map(([a, b]) => a + " and " + b).join(", ") +
            ")",
        )
      return details.join(" · ")
    }
    for (const [i, pair] of pairs.entries()) {
      if (i === 3) {
        const more = document.createElement("button")
        more.id = "morePairs"
        more.type = "button"
        more.textContent = "Show " + (pairs.length - 3) + " more"
        more.onclick = () => {
          for (const item of list.querySelectorAll("li")) item.hidden = false
          more.remove()
        }
        list.after(more)
      }
      const line = document.createElement("li")
      line.hidden = i >= 3
      const info = document.createElement("div")
      const name = document.createElement("strong")
      name.textContent = safe(pair.left) + " ↔ " + safe(pair.right)
      info.append(name)
      const add = (value: string) => {
        const p = document.createElement("p")
        p.textContent = value
        info.append(p)
      }
      add(
        count(pair.shared_distinct, "shared value") +
          " · " +
          count(pair.inner_join_rows, "joined row") +
          " · Matched rows are " +
          pair.matched_cardinality.replaceAll("_", " ") +
          (pair.complete_one_to_one
            ? " · All records pair"
            : pair.repeats_left_rows || pair.repeats_right_rows
              ? " · A join repeats records"
              : " · Incomplete"),
      )
      const explain = (
        label: string,
        extra: number,
        records: { record: number; copies: number }[],
      ) => {
        if (!extra) return
        const risk = document.createElement("p")
        risk.className = "risk"
        risk.textContent =
          label +
          " · " +
          count(extra, "extra copy", "extra copies") +
          ". " +
          records
            .map(({ record, copies }) => "Record " + record + " appears " + copies + " times")
            .join(". ") +
          "."
        info.append(risk)
      }
      explain("First file", pair.extra_left_copies, pair.first_multiplied_left)
      explain("Second file", pair.extra_right_copies, pair.first_multiplied_right)
      const a = facts(pair.left, check.left, pair.unmatched_left, pair.first_unmatched_left)
      const b = facts(pair.right, check.right!, pair.unmatched_right, pair.first_unmatched_right)
      if (a) add("First file · " + a)
      if (b) add("Second file · " + b)
      const use = document.createElement("button")
      use.type = "button"
      use.textContent = "Check keys"
      use.setAttribute("aria-label", "Check keys " + name.textContent)
      use.onclick = () => {
        if (baseline || !line.isConnected || !left.file || !right.file) return
        populate(left, { key: pair.left })
        populate(right, { key: pair.right })
        compareOwn()
      }
      line.append(info, use)
      list.append(line)
    }
    showInspection("overlapTitle")
  })
}

function pairMode(initial: boolean) {
  show("startPair", initial)
  show("selectedFiles", !initial)
  input("pairInput").value = ""
  say("pairIssue", "")
}

function choosePair(files: File[]) {
  if (!files.length) return
  if (files.length > 2) {
    input("pairInput").value = ""
    say("pairIssue", "Choose two exports at a time.")
    return
  }
  selectFile(left, files[0]!)
  if (files[1]) selectFile(right, files[1])
}

function selectFile(s: Slot, file: File) {
  pairMode(false)
  const previous = s.key.value ? binding(s) : undefined
  clearSlot(s)
  invalidate()
  s.pick.querySelector("span")!.textContent = "Reading…"
  run(s.side, { kind: "inspect", side: s.side, file }, (result) => {
    if (result.kind !== "columns") {
      clearSlot(s)
      s.issue.textContent = result.kind === "error" ? result.message : "Choose the file again."
      return
    }
    s.header = result.header
    s.file = file
    s.pick.classList.add("ready")
    s.pick.querySelector("span")!.textContent =
      safe(file.name) + " · " + count(result.records, "record")
    populate(s, baseline?.[s.side] ?? previous)
    inspectFiles()
  })
}
function setRules(next?: CsvRecipe) {
  invalidate()
  baseline = next
  if (next) pairMode(false)
  inspectFiles()
  locale.disabled = currency.disabled = !!next
  const format = next?.locale ?? ""
  if (!Array.from(locale.options).some((o) => o.value === format))
    locale.add(new Option(safe(format), format))
  locale.value = format
  currency.value = next?.currency ?? ""
  show("rulesNote", !!next)
  say("rulesInfo", next ? "Saved rules loaded. Select the exports in the original order." : "")
  for (const s of slots) populate(s, next?.[s.side] ?? (s.key.value ? binding(s) : undefined))
  sync()
}
function readRules(file: File) {
  setRules()
  run("rules", { kind: "rules", file }, (result) => {
    if (result.kind === "rules") setRules(result.rules)
    if (result.kind === "error") message("error", result.message)
  })
}
function compare(a: File, b: File, rules: CsvRecipe) {
  invalidate()
  run("compare", { kind: "compare", left: a, right: b, rules }, (result) => {
    if (result.kind === "error") message("error", result.message)
    if (result.kind === "report") {
      current = result
      render(result)
      if (!inDemo) {
        byId("summary").tabIndex = -1
        byId("summary").focus({ preventScroll: true })
        byId("result").scrollIntoView({ block: "nearest" })
      }
    }
  })
}
function compareOwn() {
  invalidate()
  if (!left.file || !right.file) return
  const hasAmounts = !!left.amount.value
  if (hasAmounts !== !!right.amount.value) {
    message("error", "Select amount columns on both sides, or choose Keys only on both.")
    return
  }
  const unit = currency.value.trim()
  if (!hasAmounts && (locale.value || unit)) {
    message(
      "error",
      "Clear the currency and reset number format to 1234.56 or choose two amount columns.",
    )
    return
  }
  compare(
    left.file,
    right.file,
    baseline ?? {
      version: 1,
      mode: "csv",
      left: binding(left),
      right: binding(right),
      ...(unit ? { currency: unit } : {}),
      ...(locale.value ? { locale: locale.value } : {}),
    },
  )
}
function sampleFile(name: keyof typeof sample) {
  return new File([sample[name]], name + ".csv", { type: "text/csv" })
}
function example(after: boolean) {
  const rules =
    after && current
      ? current.report.recipe
      : ({
          version: 1,
          mode: "csv",
          left: { key: "ID", amount: "InvoiceNet" },
          right: { key: "Ref", amount: "ApprovedNet" },
        } as const)
  corrected = after
  say(
    "subtitle",
    after
      ? "One approval changed. Check which invoice still differs."
      : "Two totals agree. Check what happened on each line.",
  )
  say("stage", after ? "Revised approvals" : "Original approvals")
  say(
    "demoNote",
    after
      ? "A was corrected to 85. B moved to the first record."
      : "Match invoice ID to approval reference. Compare net amounts.",
  )
  button("correction").innerHTML = after
    ? "Show original " + icons.reset
    : "Apply correction " + icons.apply
  compare(sampleFile("invoiced"), sampleFile(after ? "revised" : "approved"), rules)
}
function mode(demo: boolean) {
  for (const job of pending.keys()) cancel(job)
  for (const s of slots) clearSlot(s)
  input("rules").value = ""
  setRules()
  inDemo = demo
  show("demo", demo)
  show("files", !demo)
  button("sample").setAttribute("aria-pressed", String(demo))
  button("custom").setAttribute("aria-pressed", String(!demo))
  pairMode(true)
  say("heading", demo ? "Do the invoices match?" : "Check a CSV before you join it")
  if (demo) example(false)
  else
    say(
      "subtitle",
      "Inspect one export for blanks and repeated values. Add another to see which rows a join could drop or count twice. Your files stay on this device.",
    )
}

function render(result: Report) {
  const { report, sameBytes } = result
  const { evidence, counts, comparison, status, changed_since_baseline: changes } = report
  const matched = counts.matched ?? 0
  const countIssues = evidence.length - matched
  const totals = comparison.amounts?.totals
  const empty = status === "empty"
  const success = status === "matched" && !sameBytes
  const withheld = comparison.amounts && !totals
  say(
    "tag",
    empty
      ? "No records"
      : success
        ? "Paired one to one"
        : sameBytes
          ? "Identical file contents"
          : "Review needed",
  )
  byId("tag").classList.toggle("good", success)
  say(
    "summary",
    empty
      ? "Both exports are empty"
      : countIssues
        ? count(countIssues, comparison.complete_one_to_one ? "difference" : "issue")
        : sameBytes
          ? "Confirm distinct sources"
          : count(matched, "match", "matches"),
  )
  say(
    "explain",
    inDemo
      ? corrected
        ? "Only B remains 15 below approval."
        : "A is 15 over and B is 15 under. The differences cancel out."
      : empty
        ? "A header alone cannot confirm a zero amount."
        : count(matched, "matching key") +
          " · " +
          count(comparison.left_records, "record") +
          " on the left and " +
          comparison.right_records +
          " on the right.",
  )
  const notes = []
  if (sameBytes && !empty)
    notes.push(
      "These files contain identical bytes. Check that you selected two independent exports.",
    )
  if (!comparison.amounts && !empty) notes.push("Only keys were checked. No amounts were compared.")
  if (withheld && !empty)
    notes.push(
      "Totals withheld. Check for missing, repeated or unpaired keys and invalid or oversized amounts.",
    )
  if (changes && !inDemo)
    notes.push(
      "Against the original files, the first is " +
        (changes.left ? "changed" : "unchanged") +
        " and the second is " +
        (changes.right ? "changed" : "unchanged") +
        ". Reordering alone can change a file.",
    )
  message("notice", notes.join(" "))
  show("totals", !!totals)
  say("firstLabel", inDemo ? "Invoices" : "First total")
  say("secondLabel", inDemo ? "Approvals" : "Second total")
  say("aLabel", inDemo ? "Invoice" : "First file")
  say("bLabel", inDemo ? "Approval" : "Second file")
  if (totals) {
    const unit = report.recipe.currency ? " " + report.recipe.currency : ""
    for (const [id, n] of [
      ["first", totals.left],
      ["second", totals.right],
      ["difference", sign(totals.left_minus_right)],
    ] as const) {
      say(id, n + unit)
      byId(id).classList.toggle("long", (n + unit).length > 9)
    }
  }
  show("filter", !!matched && !!countIssues)
  input("issuesOnly").checked = !inDemo && !!countIssues && !!matched
  const pairs = report.key_review.possible_matches
  const hints = pairs
    .slice(0, 8)
    .map(
      (group) =>
        group.left.map((v) => JSON.stringify(safe(v))).join(", ") +
        " ↔ " +
        group.right.map((v) => JSON.stringify(safe(v))).join(", "),
    )
  message(
    "possible",
    pairs.length
      ? "Check case and spaces. These keys stay separate.\n" +
          hints.join("\n") +
          (pairs.length > 8 ? "\nSee the full report for more." : "")
      : "",
  )
  say(
    "footnote",
    "Records start at 1 after the header, skipping empty lines. " +
      (comparison.amounts
        ? "Difference = " + (inDemo ? "invoice minus approval." : "first minus second.")
        : ""),
  )
  page = 0
  paintRows()
  show("result", true)
}

const perPage = 30
const states: Record<string, string> = {
  matched: "Match",
  missing_key: "Missing key",
  left_only: "First only",
  right_only: "Second only",
  duplicate: "Duplicate",
  invalid_amount: "Invalid amount",
  different_amount: "Amount differs",
}
function paintRows() {
  if (!current) return
  const report = current.report
  const rows = report.evidence.filter(
    (row) => !input("issuesOnly").checked || row.state !== "matched",
  )
  const body = byId("evidence")
  body.replaceChildren()
  const start = page * perPage
  const shown = rows.slice(start, start + perPage)
  for (const item of shown) body.append(renderRow(item, report))
  if (!shown.length) {
    const row = document.createElement("tr")
    const cell = row.insertCell()
    cell.colSpan = 5
    cell.className = "empty"
    cell.textContent = "No records to compare."
    body.append(row)
  }
  show("pages", rows.length > perPage)
  say("pageInfo", start + 1 + "–" + (start + shown.length) + " of " + rows.length)
  button("prev").disabled = !page
  button("next").disabled = start + shown.length >= rows.length
}

function renderRow(item: CsvReport["evidence"][number], report: CsvReport) {
  const row = document.createElement("tr")
  const hasKey = "key" in item
  const key = hasKey ? safe(item.key) : "—"
  row.insertCell().textContent = key !== key.trim() ? JSON.stringify(key) : key
  const tag = document.createElement("span")
  tag.className = "label" + (item.state === "matched" ? " ok" : "")
  tag.textContent = states[item.state] ?? item.state
  row.insertCell().append(tag)
  for (const side of ["left", "right"] as const) {
    const cell = row.insertCell()
    const refs = hasKey ? item[side] : item.side === side ? [item.row_id] : []
    const amount = hasKey ? item.amounts?.[side === "left" ? 0 : 1] : undefined
    cell.textContent = amount === null ? "Invalid" : (amount ?? (refs.length ? "" : "—"))
    if (refs.length) {
      const label = document.createElement("small")
      label.textContent =
        (refs.length === 1 ? "Record " : "Records ") + citedRecords(report, side, refs)
      cell.append(label)
    }
  }
  const diff = row.insertCell()
  const delta = hasKey && item.amounts ? amountTotals([item], true)?.left_minus_right : undefined
  diff.textContent = delta === undefined ? "—" : sign(delta)
  const labels = [
    "Key",
    "Result",
    byId("aLabel").textContent!,
    byId("bLabel").textContent!,
    "Difference",
  ]
  Array.from(row.cells).forEach((cell, index) => {
    cell.dataset.label = labels[index]
  })
  return row
}

for (const s of slots) {
  s.pick.onclick = () => s.input.click()
  s.input.onchange = () => {
    const file = s.input.files?.[0]
    if (file) selectFile(s, file)
  }
  s.pick.ondragover = (e) => {
    e.preventDefault()
    s.pick.classList.add("drag")
  }
  s.pick.ondragleave = () => s.pick.classList.remove("drag")
  s.pick.ondrop = (e) => {
    e.preventDefault()
    s.pick.classList.remove("drag")
    const files = e.dataTransfer?.files
    if (files?.length === 1) selectFile(s, files[0]!)
    else {
      clearSlot(s)
      invalidate()
      s.issue.textContent = "Drop one file here."
    }
  }
  for (const select of [s.key, s.amount])
    select.onchange = () => {
      s.issue.textContent =
        s.key.value && s.key.value === s.amount.value
          ? "Choose different key and amount columns."
          : ""
      invalidate()
    }
}
const pickPair = button("pickPair")
pickPair.onclick = () => input("pairInput").click()
input("pairInput").onchange = () => choosePair(Array.from(input("pairInput").files ?? []))
button("separate").onclick = () => {
  pairMode(false)
  left.pick.focus()
}
pickPair.ondragover = (e) => {
  e.preventDefault()
  pickPair.classList.add("drag")
}
pickPair.ondragleave = () => pickPair.classList.remove("drag")
pickPair.ondrop = (e) => {
  e.preventDefault()
  pickPair.classList.remove("drag")
  choosePair(Array.from(e.dataTransfer?.files ?? []))
}
window.addEventListener("dragover", (e) => e.preventDefault())
window.addEventListener("drop", (e) => e.preventDefault())
locale.onchange = invalidate
currency.oninput = invalidate
button("clear").onclick = () => mode(false)
button("sample").onclick = () => {
  if (!inDemo) mode(true)
}
button("custom").onclick = () => {
  if (inDemo) mode(false)
}
button("compare").onclick = compareOwn
button("restore").onclick = () => input("rules").click()
input("rules").onchange = () => {
  const selected = input("rules").files?.[0]
  input("rules").value = ""
  if (selected) readRules(selected)
}
button("removeRules").onclick = () => setRules()
button("correction").onclick = () => example(!corrected)
for (const name of Object.keys(sample) as (keyof typeof sample)[]) {
  document.querySelector<HTMLButtonElement>('[data-file="' + name + '"]')!.onclick = () =>
    download(name + ".csv", sample[name], "text/csv")
}
input("issuesOnly").onchange = () => {
  page = 0
  paintRows()
}
button("prev").onclick = () => {
  page--
  paintRows()
}
button("next").onclick = () => {
  page++
  paintRows()
}
button("save").onclick = () => {
  if (current)
    download("rules.json", JSON.stringify(current.report.recipe) + "\n", "application/json")
}
button("text").onclick = () => {
  if (current) download("review.txt", current.text + "\n", "text/plain")
}
button("json").onclick = () => {
  if (current) download("review.json", JSON.stringify(current.report) + "\n", "application/json")
}
mode(location.hash === "#example")

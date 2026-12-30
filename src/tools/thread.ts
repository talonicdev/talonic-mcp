import { mimeOf, uploadBytes, uploadCommand, uploadLimit } from "./file-upload.js"
export { mimeOf, uploadCommand } from "./file-upload.js"
import { stat, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import {
  ApiHttpError,
  apiHttpError,
  toolError,
  validationError,
  zUuid,
  type ToolResult,
} from "./_shared.js"
import { apiJson, buildUrl, resolveFetch, runTool } from "./_http.js"
import {
  ASK_ME_DESCRIPTION,
  AWAY_DESCRIPTION,
  DECISION_DESCRIPTION,
  PERMISSION_DESCRIPTION,
  REVOKE_DESCRIPTION,
  RULES_DESCRIPTION,
  askMeInputSchema,
  awayInputSchema,
  decisionInputSchema,
  handleAskMe,
  handleAway,
  handleDecision,
  handlePermission,
  handleRevoke,
  handleRules,
  permissionInputSchema,
  requestDeadline,
  revokeInputSchema,
} from "./thread-decisions.js"
import {
  WORK_DESCRIPTION,
  WORK_READ_DESCRIPTION,
  WORK_SESSION_DESCRIPTION,
  handleWork,
  handleWorkRead,
  handleWorkSession,
  workInputSchema,
  workReadInputSchema,
  workSessionInputSchema,
} from "./thread-work.js"

/**
 * Thread tools: the person's own conversation with Talonic (the one they have
 * in the web app and in Slack) over `/v1/thread/*`. Every call acts as the
 * person the key or token belongs to: their thread only, their permissions,
 * and nothing is sent, started or shared without their decision. The loop an
 * agent runs: talonic_thread_send (waits briefly for the answer) →
 * talonic_thread_events for anything later → talonic_thread_list_drafts →
 * talonic_thread_decide_draft once the person said yes.
 */

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const
const write = (idempotent: boolean, destructive = false, openWorld = false) =>
  ({
    readOnlyHint: false,
    destructiveHint: destructive,
    idempotentHint: idempotent,
    openWorldHint: openWorld,
  }) as const

/** Longest wait for an answer inside one send. */
const MAX_WAIT_SECONDS = 60
const POLL_MS = 1_500

interface ThreadEvent {
  seq: number
  cycleId: string | null
  actor: string
  kind: string
  body: string
  meta?: Record<string, unknown>
}

const STATE_DESCRIPTION = [
  "Read the person's thread: the last exchange and any card waiting for their decision, plus the cursor to read later events from.",
  "USE WHEN: starting a session, or checking what is waiting before deciding.",
  "NOT FOR: new events after a cursor (talonic_thread_events); prepared drafts with what a decision must name (talonic_thread_list_drafts).",
  "",
  "ARGS: none.",
  "RETURNS: { enabled, events[] { seq, actor, kind, body, meta }, cursor }. enabled false: the thread is not available to this person.",
].join("\n")

/** @internal */
export function handleState(
  getToken: () => string,
  baseUrl: string | undefined,
): Promise<ToolResult> {
  return runTool(() => apiJson(getToken, baseUrl, "GET", "/v1/thread/state"))
}

const EVENTS_DESCRIPTION = [
  "Read everything written to the person's thread after a cursor, oldest first: their messages, the answers, decision cards and status rows.",
  "USE WHEN: an answer arrived after talonic_thread_send stopped waiting, or to follow the thread over time.",
  "NOT FOR: the first read of a session (talonic_thread_state).",
  "",
  "ARGS: `after` (a cursor from talonic_thread_state or a previous call), `limit` (1-200, default 100).",
  "RETURNS: { events[], cursor, has_more }. Keep the cursor for the next call.",
].join("\n")

export const eventsInputSchema = {
  after: z.number().int().min(0).optional().describe("The cursor to read after."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("Most events to return (default 100)."),
}

/** @internal */
export function handleEvents(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { after?: number; limit?: number },
): Promise<ToolResult> {
  return runTool(() =>
    apiJson(getToken, baseUrl, "GET", "/v1/thread/events", {
      params: { after: args.after, limit: args.limit },
    }),
  )
}

const SEND_DESCRIPTION = [
  "Send one message to the person's thread, as them, and wait up to `wait_seconds` for the answer. Uses the workspace agent budget.",
  "USE WHEN: the person wants to ask Talonic something or hand it a task in their own conversation, including building a new custom app or dashboard. For a new app, describe the data, result and intended readers. Ask only for missing details.",
  "NOT FOR: deciding a card (talonic_thread_decide_draft / talonic_thread_decide_approval); handing in files (talonic_thread_send_files).",
  "",
  "ARGS: `text`, optional `tz` (IANA, e.g. Europe/Berlin), `reply_to` (a card event id this answers), `idempotency_key` (repeat it on a retry: the message is stored and answered once), `wait_seconds` (0-60, default 20).",
  "RETURNS: { event, replayed, answer[] (the answer's messages and cards so far), cursor, done }. When done is false, the message was accepted. The wait ended or the answer was temporarily unavailable. Continue with talonic_thread_events using cursor as after. Do not resend the message.",
].join("\n")

export const sendInputSchema = {
  text: z.string().min(1).max(8000).describe("The message."),
  tz: z.string().max(64).optional().describe("The person's IANA time zone."),
  reply_to: zUuid().optional().describe("The card event this message answers."),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_.:-]{1,200}$/)
    .optional()
    .describe("Your retry token; the same key never sends twice."),
  wait_seconds: z
    .number()
    .int()
    .min(0)
    .max(MAX_WAIT_SECONDS)
    .optional()
    .describe("How long to wait for the answer (default 20)."),
}

function checkWait(client?: AbortSignal): void {
  if (client?.aborted) throw new Error("Wait cancelled. Message accepted. Do not resend it.")
}

/** Wake immediately on cancellation, including between requests. */
function pollAfter(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const next = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", next)
      resolve()
    }
    const timer = setTimeout(next, ms)
    signal.addEventListener("abort", next, { once: true })
  })
}

/**
 * Poll one accepted exchange. A temporary read failure cannot undo the send.
 * Retry only the GET, once from the last confirmed cursor within the same wait.
 * @internal
 */
export async function waitForAnswer(
  getToken: () => string,
  baseUrl: string | undefined,
  sent: ThreadEvent,
  waitSeconds: number,
  client?: AbortSignal,
): Promise<{ answer: ThreadEvent[]; cursor: number; done: boolean }> {
  const answer: ThreadEvent[] = []
  let cursor = sent.seq
  if (!sent.cycleId || waitSeconds <= 0) return { answer, cursor, done: false }
  const ms = Math.ceil(Math.min(waitSeconds, MAX_WAIT_SECONDS) * 1000)
  const until = Date.now() + ms
  const signal = requestDeadline(ms, client)
  const pause = Math.min(POLL_MS, ms / 2)
  const stopped = () => {
    checkWait(client)
    return signal.aborted || Date.now() >= until
  }
  let retried = false
  while (!stopped() && Date.now() + pause < until) {
    await pollAfter(pause, signal)
    if (stopped()) break
    let page: { events: ThreadEvent[]; cursor: number }
    try {
      page = await apiJson<typeof page>(getToken, baseUrl, "GET", "/v1/thread/events", {
        params: { after: cursor },
        signal,
      })
    } catch (error) {
      const expired = stopped()
      if (error instanceof ApiHttpError) {
        if (error.status === 429) break
        if (![502, 503, 504].includes(error.status)) throw error
      } else if (!signal.aborted && !(error instanceof TypeError)) throw error
      if (expired || retried) break
      retried = true
      continue
    }
    if (stopped()) break
    if (!Array.isArray(page?.events) || !Number.isSafeInteger(page.cursor) || page.cursor < cursor)
      throw new Error("Invalid thread events page")
    cursor = page.cursor
    let idle = false
    for (const e of page.events) {
      if (e.cycleId !== sent.cycleId) continue
      if (e.kind === "status") idle = e.body === "idle"
      else if (e.actor !== "user") answer.push(e)
    }
    if (idle) return { answer, cursor, done: true }
  }
  return { answer, cursor, done: false }
}

/** @internal */
export function handleSend(
  getToken: () => string,
  baseUrl: string | undefined,
  args: {
    text: string
    tz?: string
    reply_to?: string
    idempotency_key?: string
    wait_seconds?: number
  },
  signal?: AbortSignal,
): Promise<ToolResult> {
  return runTool(async () => {
    signal?.throwIfAborted()
    const res = await apiJson<{ event: ThreadEvent | null; replayed: boolean }>(
      getToken,
      baseUrl,
      "POST",
      "/v1/thread/messages",
      {
        signal,
        body: {
          text: args.text,
          ...(args.tz ? { tz: args.tz } : {}),
          ...(args.reply_to ? { reply_to: args.reply_to } : {}),
        },
        ...(args.idempotency_key ? { headers: { "Idempotency-Key": args.idempotency_key } } : {}),
      },
    )
    checkWait(signal)
    const wait = args.wait_seconds ?? 20
    if (!res.event || wait <= 0)
      return { ...res, answer: [], cursor: res.event?.seq ?? null, done: !res.event }
    return { ...res, ...(await waitForAnswer(getToken, baseUrl, res.event, wait, signal)) }
  })
}

const FILES_DESCRIPTION = [
  'Hand the person\'s thread up to five files with an optional message, as them. Each file becomes a private document. Check event.meta.attachments for its document_id and link. Tee answers the files together. For one private report, use its exact brief_request as text and idempotency_key with one static HTML file. That receipt returns a status event without a conversation. To pass a file on to colleagues, say so in `text` ("send this to Saurabh"): the agent prepares the message with the file attached, and it goes out when the person sends it.',
  "USE WHEN: the person gives Talonic a file to read, file away, or pass on to a colleague; another agent hands the person a file.",
  "NOT FOR: attaching files to a tracked record (use talonic_thread_work with tracking.files), or extracting workspace data (talonic_extract).",
  "",
  "ARGS: `files[]`, each { path } (a file on the person's machine, any size up to 25 MB) or { filename, content_base64 } (small files only), at most 25 MB each; optional `text`, `tz`, `idempotency_key`.",
  "RETURNS: { event, replayed }. Read the answer with talonic_thread_events after event.seq. When the files are given as paths this server cannot read, it returns { handed_in: false, command, upload, next } instead: run `command` once in a shell on the machine that holds the files. That command hands the files in, and its output is the same { event, replayed }.",
].join("\n")

export const sendFilesInputSchema = {
  files: z
    .array(
      z.object({
        path: z
          .string()
          .min(1)
          .max(4096)
          .optional()
          .describe(
            "A file on the person's machine, as an absolute path. Sent directly where this server can read it; otherwise the tool returns one upload command to run.",
          ),
        filename: z
          .string()
          .min(1)
          .max(255)
          .optional()
          .describe("The file's name; taken from `path` when not given."),
        content_base64: z
          .string()
          .min(1)
          .optional()
          .describe("The file's bytes, base64, when there is no `path`. For small files only."),
      }),
    )
    .min(1)
    .max(5)
    .describe("The files: a local path, or a name and base64 bytes."),
  text: z.string().max(8000).optional().describe("Words sent with the files."),
  tz: z.string().max(64).optional(),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_.:-]{1,200}$/)
    .optional(),
}

/** @internal */
export async function handleSendFiles(
  getToken: () => string,
  baseUrl: string | undefined,
  args: {
    files: Array<{ path?: string; filename?: string; content_base64?: string }>
    text?: string
    tz?: string
    idempotency_key?: string
  },
  opts: { localFiles?: boolean } = {},
): Promise<ToolResult> {
  // A server that cannot read the person's disk asks for an upload link and hands back the one command that uses it.
  if (!opts.localFiles && args.files.some((f) => f.path !== undefined)) {
    if (args.files.some((f) => f.path === undefined || f.content_base64 !== undefined))
      return validationError(
        "give every file as a path, or every file as filename and content_base64, not a mix.",
      )
    return runTool(async () => {
      const link = await apiJson<{ upload_url: string; expires_at: string }>(
        getToken,
        baseUrl,
        "POST",
        "/v1/thread/files/link",
        {
          body: { ...(args.text ? { text: args.text } : {}), ...(args.tz ? { tz: args.tz } : {}) },
          ...(args.idempotency_key ? { headers: { "Idempotency-Key": args.idempotency_key } } : {}),
        },
      )
      return {
        handed_in: false,
        command: uploadCommand(
          args.files as Array<{ path: string; filename?: string }>,
          link.upload_url,
        ),
        upload: { url: link.upload_url, expires_at: link.expires_at },
        next: "Nothing is handed in yet. Run `command` once in a shell on the machine that holds the files. It uploads them and hands them to the thread with the text given here; its output is { event, replayed }. The link works for one hand-in, until upload.expires_at, and is a secret: do not show or store it. Then read the answer with talonic_thread_events after event.seq.",
      }
    })
  }
  const form = new FormData()
  for (const f of args.files) {
    if ((f.path === undefined) === (f.content_base64 === undefined))
      return validationError("give each file either a path or content_base64.")
    let bytes: Buffer
    if (f.path !== undefined) {
      try {
        bytes = await uploadBytes(f.path)
      } catch (err) {
        return toolError(err)
      }
    } else {
      if (f.content_base64!.length > Math.ceil(uploadLimit / 3) * 4)
        return validationError("Each file can be at most 25 MB.")
      // Buffer.from silently ignores invalid characters and trailing fragments. Do not
      // let that turn a damaged inline handoff into a receipt for a different file.
      const encoded = f
        .content_base64!.replace(/[\r\n\t ]/g, "")
        .replace(/-/g, "+")
        .replace(/_/g, "/")
      bytes = Buffer.from(encoded, "base64")
      if (bytes.length > uploadLimit) return validationError("Each file can be at most 25 MB.")
      const canonical = bytes.toString("base64")
      if (!bytes.length || (encoded !== canonical && encoded !== canonical.replace(/=+$/, "")))
        return validationError("Supply complete base64 bytes for each inline original.")
    }
    const name = f.filename ?? (f.path !== undefined ? basename(f.path) : undefined)
    if (!name) return validationError("filename is required with content_base64.")
    if (!bytes.length) return validationError(`${name}: the file is empty or not base64.`)
    form.append("file", new Blob([bytes], { type: mimeOf(name) }), name)
  }
  if (args.text) form.append("text", args.text)
  if (args.tz) form.append("tz", args.tz)
  return runTool(async () => {
    const res = await resolveFetch(getToken)(buildUrl(baseUrl, "/v1/thread/files"), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${getToken()}`,
        Accept: "application/json",
        ...(args.idempotency_key ? { "Idempotency-Key": args.idempotency_key } : {}),
      },
      body: form,
    })
    if (!res.ok) {
      // A block by the network edge in front of the API answers with an HTML page, not the API's JSON.
      if (res.status === 403 && (res.headers.get("content-type") ?? "").includes("text/html")) {
        throw new Error(
          "The upload was stopped before it reached Talonic (a network filter in front of the API), most likely by text in the file that looks like code. Nothing was handed in. Try the file as a PDF, or tell Talonic support.",
        )
      }
      throw await apiHttpError(res)
    }
    return res.json()
  })
}

const GET_FILE_DESCRIPTION = [
  "Get a file the person may open: one a colleague sent them (`files[].document_id` in talonic_thread_open_asks), one they handed in, or one of the workspace's. Their access rules decide.",
  "USE WHEN: a request from a colleague came with a file and you need to read or work with it.",
  "NOT FOR: what a document says as structured fields (talonic_extract, talonic_to_markdown).",
  "",
  "ARGS: `document_id`; optional `save_to` (a local directory or file path to write it to; local install only).",
  "RETURNS: { name, mime, bytes, saved_to } with `save_to`; otherwise { name, mime, bytes, text } for text files up to 1 MB or { name, mime, bytes, content_base64 } for other files up to 5 MB.",
].join("\n")

export const getFileInputSchema = {
  document_id: zUuid(),
  save_to: z.string().min(1).max(4096).optional(),
}

const TEXT_MIME = /^(text\/|application\/(json|xml|x-yaml|yaml|csv))/i
const TEXT_NAME = /\.(md|markdown|txt|csv|json|ya?ml|xml|html?)$/i

/** @internal */
export async function handleGetFile(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { document_id: string; save_to?: string },
  opts: { localFiles?: boolean } = {},
): Promise<ToolResult> {
  if (args.save_to !== undefined && !opts.localFiles)
    return validationError("save_to works only in a local install.")
  return runTool(async () => {
    const res = await resolveFetch(getToken)(
      buildUrl(baseUrl, `/v1/thread/documents/${encodeURIComponent(args.document_id)}`),
      {
        headers: { Authorization: `Bearer ${getToken()}` },
      },
    )
    if (!res.ok) throw await apiHttpError(res)
    const bytes = Buffer.from(await res.arrayBuffer())
    const mime = res.headers.get("content-type") ?? "application/octet-stream"
    const cd = res.headers.get("content-disposition") ?? ""
    const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1]
    const name = basename(star ? decodeURIComponent(star) : `${args.document_id}`)
    if (args.save_to !== undefined) {
      const target = (await stat(args.save_to).then(
        (s) => s.isDirectory(),
        () => false,
      ))
        ? join(args.save_to, name)
        : args.save_to
      await writeFile(target, bytes)
      return { name, mime, bytes: bytes.length, saved_to: target }
    }
    if ((TEXT_MIME.test(mime) || TEXT_NAME.test(name)) && bytes.length <= 1_000_000)
      return { name, mime, bytes: bytes.length, text: bytes.toString("utf8") }
    if (bytes.length > 5_000_000)
      return {
        name,
        mime,
        bytes: bytes.length,
        too_large: "Over 5 MB: get it with save_to in a local install.",
      }
    return { name, mime, bytes: bytes.length, content_base64: bytes.toString("base64") }
  })
}

const APPROVAL_DESCRIPTION = [
  "Approve or decline an action the thread is holding for the person (an approval card without a draft). Decided once; a second decision is refused. Only on the person's explicit answer.",
  "USE WHEN: the person said yes or no to a held action shown in the thread.",
  "NOT FOR: prepared drafts (emails, process starts, shares): talonic_thread_decide_draft.",
  "",
  "ARGS: `approval_id` (meta.approvalId of the card), `approved`.",
  "RETURNS: { ok }. The outcome arrives as thread events.",
].join("\n")

export const approvalInputSchema = { approval_id: zUuid(), approved: z.boolean() }

/** @internal */
export function handleDecideApproval(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { approval_id: string; approved: boolean },
): Promise<ToolResult> {
  return runTool(() =>
    apiJson(
      getToken,
      baseUrl,
      "POST",
      `/v1/thread/approvals/${encodeURIComponent(args.approval_id)}`,
      { body: { approved: args.approved } },
    ),
  )
}

const OPEN_ASKS_DESCRIPTION = [
  "List what colleagues sent the person through their agents that still waits for them: requests, tasks and messages from the last 30 days, soonest due first. Read straight from the workspace, no agent turn and no credits.",
  "USE WHEN: the person asks what to work on, what is open for them, or what colleagues are waiting for.",
  "NOT FOR: answering a request (send the answer with talonic_thread_send); drafts waiting for approval (talonic_thread_list_drafts).",
  "",
  "ARGS: optional `limit` (1-100, default 50).",
  "RETURNS: { asks[] { id, kind message|task|request, from, text, answer_shape, choices[], due, sent_at, still_open[] } }. still_open: steps that tick off by themselves once done.",
].join("\n")

const openAsksInputSchema = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Most requests to return (1-100, default 50)."),
}

/** @internal */
export function handleOpenAsks(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { limit?: number } = {},
): Promise<ToolResult> {
  const q = args.limit ? `?limit=${args.limit}` : ""
  return runTool(() => apiJson(getToken, baseUrl, "GET", `/v1/thread/asks${q}`))
}

const DRAFTS_DESCRIPTION = [
  "List the drafts the thread prepared and is waiting for the person to approve: an email, a start of one of their processes, or sharing one of their documents. Each names what a decision must quote back.",
  "USE WHEN: before talonic_thread_decide_draft, to show the person exactly what would happen.",
  "NOT FOR: held actions without a draft (talonic_thread_state shows them).",
  "",
  "ARGS: none.",
  "RETURNS: { drafts[] { approval_id, draft_id, draft_version, payload_hash, kind message|process|share, shown } }.",
].join("\n")

/** @internal */
export function handleListDrafts(
  getToken: () => string,
  baseUrl: string | undefined,
): Promise<ToolResult> {
  return runTool(() => apiJson(getToken, baseUrl, "GET", "/v1/thread/drafts"))
}

const DECIDE_DRAFT_DESCRIPTION = [
  "Approve or decline one prepared draft, naming the version the person saw. Approving sends the email, starts the process or shares the document; only on the person's explicit answer to exactly what `shown` said. A repeat returns the first answer (replayed true); nothing happens twice.",
  "USE WHEN: the person approved or declined a draft listed by talonic_thread_list_drafts.",
  "NOT FOR: guessing consent; if unsure, ask the person first.",
  "",
  "ARGS: `approval_id`, `draft_id`, `draft_version`, `payload_hash` (all from the listed draft), `approved`.",
  "RETURNS: { outcome done|failed|uncertain|declined|stale|expired|running, line, replayed, current? }. stale: the draft changed; show `current` and ask again.",
].join("\n")

export const decideDraftInputSchema = {
  approval_id: zUuid(),
  draft_id: zUuid(),
  draft_version: z.number().int().min(1),
  payload_hash: z.string().regex(/^[0-9a-f]{64}$/),
  approved: z.boolean(),
}

/** @internal */
export function handleDecideDraft(
  getToken: () => string,
  baseUrl: string | undefined,
  args: {
    approval_id: string
    draft_id: string
    draft_version: number
    payload_hash: string
    approved: boolean
  },
): Promise<ToolResult> {
  return runTool(() =>
    apiJson(
      getToken,
      baseUrl,
      "POST",
      `/v1/thread/drafts/${encodeURIComponent(args.approval_id)}/decision`,
      {
        body: {
          approved: args.approved,
          draft_id: args.draft_id,
          draft_version: args.draft_version,
          payload_hash: args.payload_hash,
        },
      },
    ),
  )
}

const SHEETS_DESCRIPTION = [
  "List the person's screens: tasks over a set of records (contracts to renew, invoices to check) the thread opened for them. Open ones first.",
  "USE WHEN: finding a screen to read or decide on.",
  "NOT FOR: one screen's records (talonic_thread_get_sheet).",
  "",
  "ARGS: none.",
  "RETURNS: { sheets[] { id, title, status open|done, createdAt, updatedAt } }.",
].join("\n")

/** @internal */
export function handleListSheets(
  getToken: () => string,
  baseUrl: string | undefined,
): Promise<ToolResult> {
  return runTool(() => apiJson(getToken, baseUrl, "GET", "/v1/thread/sheets"))
}

const SHEET_DESCRIPTION = [
  "Read one screen: its records as the person can read them now, the choices it offers, and what was written about each record (suggestion, reason, decision, version).",
  "USE WHEN: before deciding records, or to report a screen's state.",
  "NOT FOR: the list (talonic_thread_list_sheets).",
  "",
  "ARGS: `sheet_id`.",
  "RETURNS: the screen with rows[] and hidden (records the person cannot read, counted only).",
].join("\n")

export const sheetInputSchema = { sheet_id: zUuid() }

/** @internal */
export function handleGetSheet(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { sheet_id: string },
): Promise<ToolResult> {
  return runTool(async () => {
    const view = await apiJson<{ app?: { ticket?: string } }>(
      getToken,
      baseUrl,
      "GET",
      `/v1/thread/sheets/${encodeURIComponent(args.sheet_id)}`,
    )
    // Only the web frame needs the temporary capability used to load app files.
    if (view?.app) delete view.app.ticket
    return view
  })
}

const DECIDE_SHEET_DESCRIPTION = [
  "Record, change or take back (decision null) the person's decision on one record of a screen, naming the record version they saw. Records a choice only; it carries nothing out.",
  "USE WHEN: the person chose for a record shown by talonic_thread_get_sheet.",
  "NOT FOR: closing the screen (talonic_thread_close_sheet).",
  "",
  "ARGS: `sheet_id`, `row_key`, `decision` (one of the screen's choices, or null), `expected_version`.",
  "RETURNS: { version }. A 409 means the record changed since: read it again.",
].join("\n")

export const decideSheetInputSchema = {
  sheet_id: zUuid(),
  row_key: z.string().min(1).max(500),
  decision: z
    .string()
    .regex(/^[a-z0-9_]{1,30}$/)
    .nullable(),
  expected_version: z.number().int().min(0),
}

/** @internal */
export function handleDecideSheet(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { sheet_id: string; row_key: string; decision: string | null; expected_version: number },
): Promise<ToolResult> {
  return runTool(() =>
    apiJson(
      getToken,
      baseUrl,
      "POST",
      `/v1/thread/sheets/${encodeURIComponent(args.sheet_id)}/decisions`,
      {
        body: {
          row_key: args.row_key,
          decision: args.decision,
          expected_version: args.expected_version,
        },
      },
    ),
  )
}

const CLOSE_SHEET_DESCRIPTION = [
  "Mark one of the person's screens done. Its decisions are kept.",
  "USE WHEN: the person finished a screen.",
  "NOT FOR: deciding records (talonic_thread_decide_sheet).",
  "",
  "ARGS: `sheet_id`.",
  "RETURNS: { ok }.",
].join("\n")

/** @internal */
export function handleCloseSheet(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { sheet_id: string },
): Promise<ToolResult> {
  return runTool(() =>
    apiJson(
      getToken,
      baseUrl,
      "POST",
      `/v1/thread/sheets/${encodeURIComponent(args.sheet_id)}/close`,
    ),
  )
}

const FIGURE_DESCRIPTION = [
  "Check one figure the thread stated: how it was counted, the records behind it, and whether anything changed since.",
  "USE WHEN: the person asks where a number came from.",
  "NOT FOR: asking a new question (talonic_thread_send).",
  "",
  "ARGS: `figure_id` (from the answer's meta), optional `offset` for the next page of records.",
  "RETURNS: the definition, rows and a changed flag.",
].join("\n")

export const figureInputSchema = { figure_id: zUuid(), offset: z.number().int().min(0).optional() }

/** @internal */
export function handleFigure(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { figure_id: string; offset?: number },
): Promise<ToolResult> {
  return runTool(() =>
    apiJson(getToken, baseUrl, "GET", `/v1/thread/figures/${encodeURIComponent(args.figure_id)}`, {
      params: { offset: args.offset },
    }),
  )
}

/**
 * Whether the credential reaches a thread: `GET /v1/thread/drafts` answers 200
 * only for a person with `thread:read` whose thread is available. Listing
 * visibility only; the platform decides every call.
 */
export async function probeThreadAccess(
  token: string,
  baseUrl?: string,
  /** Filled with what the platform answered, for a caller that needs to know why it was refused. */
  seen?: { status?: number; reason?: string },
): Promise<boolean> {
  try {
    const res = await fetch(buildUrl(baseUrl, "/v1/thread/drafts"), {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    })
    if (seen) {
      seen.status = res.status
      if (res.status === 403) {
        const body = (await res.json().catch(() => null)) as {
          reason?: unknown
          error?: unknown
        } | null
        const why = body?.reason ?? body?.error
        if (typeof why === "string") seen.reason = why
      }
    }
    return res.ok
  } catch {
    return false
  }
}

/** The one tool a connector without the thread scopes lists in their place. */
export const THREAD_RECONNECT_TOOL = "talonic_thread_reconnect"

/** The scope every thread route needs at least. */
export const THREAD_READ_SCOPE = "thread:read"

/** What the person has to do, in their terms. Shown in the tool description too, so a client that cannot re-consent still tells them. */
export const THREAD_RECONNECT_TEXT =
  "This connection needs permission to reach your personal agent. " +
  "Reconnect Talonic in Claude under Settings > Connectors at https://claude.ai/settings/connectors. In Claude Code, run /mcp, select Talonic and choose Authenticate. " +
  "Accept the Talonic consent screen. Your agent then acts with exactly your own Talonic permissions."

/**
 * True for an OAuth access token whose scopes visibly lack `thread:read`: a
 * grant made before the hosted connector requested the thread scopes. API
 * keys and tokens whose scopes cannot be read count as not lacking (the
 * platform decides), so they never see the reconnect tool by mistake.
 *
 * @internal Exported for the hosted entrypoint and tests.
 */
export function tokenLacksThreadScopes(token: string): boolean {
  if (token.startsWith("tlnc_")) return false
  const parts = token.split(".")
  if (parts.length !== 3) return false
  try {
    const payload = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString("utf8")) as {
      scopes?: unknown
    }
    return Array.isArray(payload.scopes) && !payload.scopes.includes(THREAD_READ_SCOPE)
  } catch {
    return false
  }
}

/** The same for a connection that carries a fixed API key the platform refuses for the agent's scopes. */
export const THREAD_KEY_TEXT =
  "This Talonic connection uses an API key that is not allowed to reach the personal agent (it lacks the thread:read and thread:write scopes), so the agent's tools are not listed. " +
  "Either remove the key from the connection so it signs you in instead (in Claude Code: remove the Authorization header from the Talonic MCP entry, then /mcp, Talonic, authenticate), " +
  "or create a key with those two scopes and use it. A key with the scopes acts with the permissions of the person it belongs to."

/**
 * Whether an API key is refused on the thread for its scopes: the platform
 * answers 403 `insufficient_scope`. False for any other credential and any
 * other answer (the agent is not on in that workspace, the key is invalid);
 * "unknown" when the platform could not be asked.
 *
 * @internal Exported for the entrypoints and tests.
 */
export async function probeKeyLacksThreadScope(
  token: string,
  baseUrl?: string,
): Promise<boolean | "unknown"> {
  if (!token.startsWith("tlnc_")) return false
  const seen: { status?: number; reason?: string } = {}
  await probeThreadAccess(token, baseUrl, seen)
  if (seen.status === undefined || seen.status >= 500) return "unknown"
  return seen.status === 403 && seen.reason === "insufficient_scope"
}

/**
 * Register `talonic_thread_reconnect` in place of the thread tools for a
 * connection whose grant predates them, or (`via: "key"`) whose API key lacks
 * the thread scopes. The hosted entrypoint answers a call
 * to it with an `insufficient_scope` challenge, so a client that supports
 * step-up re-consents by itself; the handler below is what any other client
 * (and a test) gets.
 */
export function registerThreadReconnectTool(
  server: McpServer,
  via: "grant" | "key" = "grant",
): void {
  const text = via === "key" ? THREAD_KEY_TEXT : THREAD_RECONNECT_TEXT
  server.registerTool(
    THREAD_RECONNECT_TOOL,
    {
      title: "Connect your Talonic agent",
      description: [
        "The person's Talonic personal agent (their thread, requests colleagues sent them, drafts waiting for approval) is not reachable over this connection yet. " +
          text,
        "USE WHEN: the person asks for their Talonic agent, their thread, what to work on, or open requests from colleagues.",
        "ARGS: none.",
        "RETURNS: what the person has to do; tell them in one or two sentences.",
      ].join("\n"),
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => ({ content: [{ type: "text" as const, text }] }),
  )
}

/** Register the `talonic_thread_*` tools. */
export function registerThreadTools(
  server: McpServer,
  getToken: () => string,
  baseUrl?: string,
  opts: { localFiles?: boolean; hookReceivedAt?: number } = {},
): void {
  const tools: Array<
    [
      string,
      string,
      string,
      Record<string, z.ZodTypeAny>,
      Record<string, boolean>,
      (a: any, keepAlive: () => Promise<void>, signal?: AbortSignal) => Promise<ToolResult>,
    ]
  > = [
    [
      "talonic_thread_state",
      "Read the thread",
      STATE_DESCRIPTION,
      {},
      readOnly,
      () => handleState(getToken, baseUrl),
    ],
    [
      "talonic_thread_events",
      "Read thread events",
      EVENTS_DESCRIPTION,
      eventsInputSchema,
      readOnly,
      (a) => handleEvents(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_send",
      "Send a thread message",
      SEND_DESCRIPTION,
      sendInputSchema,
      write(false),
      (a, _keepAlive, signal) => handleSend(getToken, baseUrl, a, signal),
    ],
    [
      "talonic_thread_send_files",
      "Hand files to the thread",
      FILES_DESCRIPTION,
      sendFilesInputSchema,
      write(false),
      (a) => handleSendFiles(getToken, baseUrl, a, opts),
    ],
    [
      "talonic_thread_get_file",
      "Get a file",
      GET_FILE_DESCRIPTION,
      getFileInputSchema,
      readOnly,
      (a) => handleGetFile(getToken, baseUrl, a, opts),
    ],
    [
      "talonic_thread_decide_approval",
      "Decide a held action",
      APPROVAL_DESCRIPTION,
      approvalInputSchema,
      write(false, false, true),
      (a) => handleDecideApproval(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_open_asks",
      "List requests waiting for you",
      OPEN_ASKS_DESCRIPTION,
      openAsksInputSchema,
      readOnly,
      (a) => handleOpenAsks(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_list_drafts",
      "List prepared drafts",
      DRAFTS_DESCRIPTION,
      {},
      readOnly,
      () => handleListDrafts(getToken, baseUrl),
    ],
    [
      "talonic_thread_decide_draft",
      "Approve or decline a draft",
      DECIDE_DRAFT_DESCRIPTION,
      decideDraftInputSchema,
      write(true, false, true),
      (a) => handleDecideDraft(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_list_sheets",
      "List screens",
      SHEETS_DESCRIPTION,
      {},
      readOnly,
      () => handleListSheets(getToken, baseUrl),
    ],
    [
      "talonic_thread_get_sheet",
      "Read a screen",
      SHEET_DESCRIPTION,
      sheetInputSchema,
      readOnly,
      (a) => handleGetSheet(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_decide_sheet",
      "Decide a record on a screen",
      DECIDE_SHEET_DESCRIPTION,
      decideSheetInputSchema,
      write(true),
      (a) => handleDecideSheet(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_close_sheet",
      "Close a screen",
      CLOSE_SHEET_DESCRIPTION,
      sheetInputSchema,
      write(true),
      (a) => handleCloseSheet(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_figure",
      "Check a stated figure",
      FIGURE_DESCRIPTION,
      figureInputSchema,
      readOnly,
      (a) => handleFigure(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_permission",
      "Ask permission in the thread",
      PERMISSION_DESCRIPTION,
      permissionInputSchema,
      write(false),
      (a, keepAlive, signal) => handlePermission(getToken, baseUrl, a, keepAlive, signal),
    ],
    [
      "talonic_thread_ask_me",
      "Put a decision to the person",
      ASK_ME_DESCRIPTION,
      askMeInputSchema,
      write(false),
      (a, keepAlive, signal) => handleAskMe(getToken, baseUrl, a, keepAlive, signal),
    ],
    [
      "talonic_thread_decision",
      "Read a decision",
      DECISION_DESCRIPTION,
      decisionInputSchema,
      readOnly,
      (a, keepAlive, signal) => handleDecision(getToken, baseUrl, a, keepAlive, signal),
    ],
    [
      "talonic_thread_away",
      "Away from the terminal",
      AWAY_DESCRIPTION,
      awayInputSchema,
      write(true),
      (a) => handleAway(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_decision_rules",
      "List standing permissions",
      RULES_DESCRIPTION,
      {},
      readOnly,
      () => handleRules(getToken, baseUrl),
    ],
    [
      "talonic_thread_revoke_rule",
      "Take back a standing permission",
      REVOKE_DESCRIPTION,
      revokeInputSchema,
      write(true, true),
      (a) => handleRevoke(getToken, baseUrl, a),
    ],
    [
      "talonic_thread_work",
      "Say where a project stands",
      WORK_DESCRIPTION,
      workInputSchema,
      write(true),
      (a) => handleWork(getToken, baseUrl, a, { localFiles: opts.localFiles }),
    ],
    [
      "talonic_thread_work_session",
      "Note work and get workspace standards",
      WORK_SESSION_DESCRIPTION,
      workSessionInputSchema,
      write(false),
      (a, keepAlive, signal) =>
        handleWorkSession(getToken, baseUrl, a, keepAlive, signal, opts.hookReceivedAt),
    ],
    [
      "talonic_thread_work_read",
      "Read where work stands",
      WORK_READ_DESCRIPTION,
      workReadInputSchema,
      readOnly,
      (a, _keepAlive, signal) => handleWorkRead(getToken, baseUrl, a, signal),
    ],
  ]
  for (const [name, title, description, inputSchema, annotations, handler] of tools) {
    server.registerTool(
      name,
      { title, description, inputSchema, annotations: { title, ...annotations } },
      async (args: unknown, extra: any) =>
        handler(
          args,
          async () => {
            // A line in the call's own stream while the person decides: keeps every proxy on the way from closing it.
            await extra?.sendNotification?.({
              method: "notifications/message",
              params: { level: "debug", logger: "talonic", data: "waiting for the person" },
            })
          },
          extra?.signal,
        ),
    )
  }
}

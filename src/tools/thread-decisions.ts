import { setTimeout as delay } from "node:timers/promises"
import { z } from "zod"
import { ApiHttpError, jsonOk, toolError, zUuid, type ToolResult } from "./_shared.js"
import { apiJson, runTool } from "./_http.js"

/**
 * Decisions the person's own Claude Code brings to them through their thread
 * instead of the terminal: a permission for one tool call (from Claude Code's
 * PermissionRequest hook) or a question with two to four answers. Only the
 * person decides a card, by pressing an answer on the web, in Slack or in
 * Telegram; nothing here can decide one.
 */

/** One platform call waits at most this long; longer waits are several calls. */
const PLATFORM_WAIT_MAX = 55
/** Longest a tool call waits in total: below Claude Code's 600-second hook limit. */
export const DECISION_WAIT_MAX = 570
const DEFAULT_PERMISSION_WAIT = 240
const DEFAULT_QUESTION_WAIT = 120
/** How often a waiting call writes a keep-alive, so no proxy on the way closes it. */
const KEEP_ALIVE_MS = 25_000
const POLL_RETRY_MS = 250

export interface DecisionView {
  id: string | null
  status: "pending" | "decided" | "expired" | "cancelled" | "ask_here"
  decision?: "allow" | "deny"
  choice?: string
  decided_by?: "person" | "rule"
  rule?: string
  always?: string
  shown?: string
  choices?: string[]
}

/** Keeps a long call's stream alive; a client that ignores it loses nothing. */
export type KeepAlive = () => Promise<void>

/** Bound the upstream request and also stop it when the MCP client disconnects. */
export function requestDeadline(ms: number, client?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms)
  if (!client) return timeout
  if (client.aborted) return client
  if (typeof AbortSignal.any === "function") return AbortSignal.any([client, timeout])
  // Early Node 18 releases predate AbortSignal.any.
  const controller = new AbortController()
  for (const signal of [client, timeout]) {
    signal.addEventListener("abort", () => controller.abort(signal.reason), {
      once: true,
      signal: controller.signal,
    })
  }
  return controller.signal
}

/** Waits on one request in platform-sized steps until it is decided or `seconds` are up. */
export async function waitFor(
  getToken: () => string,
  baseUrl: string | undefined,
  first: DecisionView,
  seconds: number,
  keepAlive?: KeepAlive,
  signal?: AbortSignal,
  mode: "standard" | "stop" = "standard",
): Promise<DecisionView> {
  signal?.throwIfAborted()
  let view = first
  const until = Date.now() + seconds * 1000
  let lastBeat = Date.now()
  let retried = false
  while (view.status === "pending" && view.id && Date.now() < until) {
    const pollStarted = Date.now()
    const left = Math.ceil((until - pollStarted) / 1000)
    const step = Math.min(PLATFORM_WAIT_MAX, Math.max(1, left), Math.ceil(KEEP_ALIVE_MS / 1000))
    let next: DecisionView
    try {
      next = await apiJson<DecisionView>(
        getToken,
        baseUrl,
        "GET",
        `/v1/thread/decisions/${view.id}`,
        {
          params: { wait_seconds: step },
          signal,
        },
      )
    } catch (error) {
      // Only retry a read, once per card, within the original reply window.
      // Replaying the POST could create a second permission request.
      const transient =
        error instanceof TypeError ||
        (error instanceof ApiHttpError && [502, 503, 504].includes(error.status))
      if (!transient || retried || signal?.aborted || Date.now() + POLL_RETRY_MS >= until)
        throw error
      retried = true
      await delay(POLL_RETRY_MS, undefined, { signal })
      continue
    }
    signal?.throwIfAborted()
    if (next?.id !== view.id) throw new Error("Unexpected Talonic decision ID")
    // A stopped session may still have its final read in flight when the
    // polling window closes. The platform returns "expired" for replies it
    // queued for a later prompt. Only accept an actual live text reply here.
    // Do not start another read, extend a permission or ignore cancellation.
    const remaining = until - Date.now()
    if (remaining <= 0) {
      if (
        mode === "stop" &&
        remaining >= -1500 &&
        next.status === "decided" &&
        typeof next.choice === "string" &&
        next.decision === undefined
      )
        return next
      return view
    }
    view = next
    if (view.status !== "pending") return view
    // A proxy or an older API may return pending without actually waiting.
    // Avoid a tight loop even then.
    const pause = Math.min(until, pollStarted + POLL_RETRY_MS) - Date.now()
    if (pause > 0) await delay(pause, undefined, { signal })
    if (keepAlive && Date.now() - lastBeat >= KEEP_ALIVE_MS) {
      lastBeat = Date.now()
      await keepAlive().catch(() => undefined)
    }
  }
  return view
}

const waitSeconds = (raw: unknown, fallback: number) =>
  Math.min(Math.max(Number.isFinite(Number(raw)) ? Number(raw) : fallback, 0), DECISION_WAIT_MAX)

/** The PermissionRequest hook output for one outcome; `{}` lets Claude Code ask in the terminal as usual. PURE. */
export function hookOutput(view: DecisionView): Record<string, unknown> {
  if (view.status === "decided" && view.decision === "allow") {
    const why =
      view.decided_by === "rule"
        ? `Talonic: allowed by your standing rule (${view.rule}).`
        : view.always
          ? `Talonic: you allowed this in your thread, and ${view.always} from now on.`
          : "Talonic: you allowed this in your thread."
    return {
      hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } },
      systemMessage: why,
    }
  }
  if (view.status === "decided" && view.decision === "deny") {
    return {
      hookSpecificOutput: {
        hookEventName: "PermissionRequest",
        decision: {
          behavior: "deny",
          message:
            "The person denied this in their Talonic thread. Do not try it another way; continue without it or ask them what they want instead.",
        },
      },
      systemMessage: "Talonic: you denied this in your thread.",
    }
  }
  if (view.status === "expired") {
    return { systemMessage: "The Talonic request expired. Please decide here in the terminal." }
  }
  if (view.status === "pending") {
    return {
      systemMessage: "Decide here. A late approval can apply to one exact retry.",
    }
  }
  return {}
}

export const PERMISSION_DESCRIPTION = [
  "Ask the person in Talonic whether their coding assistant may make one tool call.",
  "USE WHEN: the Codex or Claude Code PermissionRequest hook runs this. For questions from the assistant, use talonic_thread_ask_me.",
  "A matching standing rule decides immediately. New requests stay in the terminal unless the person is away or enabled cards for unattended sessions. Local activity can keep session alerts quiet unless the person enabled Away mode. They can answer a card in Talonic, Slack or Telegram.",
  "Allow once covers one call. If the connection drops before delivery, the same session can pick up an unused approval for the exact call for up to one hour. If delivery cannot be confirmed, the terminal asks locally.",
  "",
  "ARGS: `tool` (the tool name), optional `command`, `file_path`, `url`, `description`, `cwd`, `session`; `wait_seconds` (0-570, default 240).",
  'RETURNS: the PermissionRequest hook output: { hookSpecificOutput: { decision: { behavior: "allow" | "deny" } } } once decided, otherwise {} so the terminal asks.',
].join("\n")

const hookText = z.string().max(8000).optional()
export const permissionInputSchema = {
  tool: z.string().min(1).max(200).describe("The tool requesting permission."),
  command: z.string().optional().describe("For shell tools: the command line."),
  file_path: hookText.describe("For file edits: the file."),
  url: hookText.describe("For fetches: the address."),
  description: hookText.describe("What the call is for, as Claude Code describes it."),
  cwd: hookText.describe("The working directory."),
  session: z.string().max(200).optional().describe("The assistant session id."),
  model: z
    .string()
    .max(80)
    .optional()
    .describe("The model the session runs on, when the client says."),
  wait_seconds: z
    .union([z.number(), z.string()])
    .optional()
    .describe("How long to wait for the person (0-570, default 240)."),
}

/** @internal */
export async function handlePermission(
  getToken: () => string,
  baseUrl: string | undefined,
  args: Record<string, unknown>,
  keepAlive?: KeepAlive,
  client?: AbortSignal,
): Promise<ToolResult> {
  try {
    client?.throwIfAborted()
    // Never ask the person or match a standing rule on a truncated target.
    if (typeof args.command === "string" && args.command.length > 8000) return jsonOk({})
    for (const key of ["file_path", "url", "cwd"]) {
      if (typeof args[key] === "string" && args[key].length > 2000) return jsonOk({})
    }
    const call: Record<string, unknown> = {}
    for (const k of [
      "tool",
      "command",
      "file_path",
      "url",
      "description",
      "cwd",
      "session",
      "model",
    ]) {
      const v =
        typeof args[k] === "string"
          ? (args[k] as string).slice(0, k === "command" ? 8000 : k === "model" ? 80 : 2000)
          : ""
      if (v.trim() && !/^\$\{[^}]*\}$/.test(v.trim())) call[k] = v
    }
    if (!call.tool) return jsonOk({})
    if ((call.tool === "Bash" || call.tool === "PowerShell") && !call.command) return jsonOk({})
    if (
      ["Edit", "Write", "MultiEdit", "NotebookEdit", "Read"].includes(String(call.tool)) &&
      !call.file_path
    )
      return jsonOk({})
    if (call.tool === "WebFetch" && !call.url) return jsonOk({})
    const seconds = waitSeconds(args.wait_seconds, DEFAULT_PERMISSION_WAIT)
    const signal = requestDeadline(Math.ceil(seconds * 1000) + 8000, client)
    const first = await apiJson<DecisionView>(
      getToken,
      baseUrl,
      "POST",
      "/v1/thread/decisions/permission",
      {
        // Start the card immediately. Only the polling loop spends the reply budget.
        body: { ...call, wait_seconds: 0 },
        signal: requestDeadline(5000, signal),
      },
    )
    const until = Date.now() + seconds * 1000
    const reply = await waitFor(getToken, baseUrl, first, seconds, keepAlive, signal)
    // An immediate permission POST already delivered its approval. A poll only reads it.
    // Claim that same card once, never replay a write whose receipt may have been lost.
    if (first.status === "pending" && reply.status === "decided" && reply.decision === "allow") {
      const remaining = until - Date.now()
      if (!reply.id || remaining <= 0 || signal.aborted) return jsonOk({})
      const deadline = requestDeadline(Math.min(remaining, 5000), signal)
      const receipt = await apiJson<{ id: string; claimed: boolean }>(
        getToken,
        baseUrl,
        "POST",
        `/v1/thread/decisions/${encodeURIComponent(reply.id)}/claim`,
        { signal: deadline },
      )
      if (
        deadline.aborted ||
        Date.now() >= until ||
        receipt?.id !== reply.id ||
        receipt.claimed !== true
      )
        return jsonOk({})
    }
    return jsonOk(hookOutput(reply))
  } catch {
    // The thread cannot be reached (no grant, not available, offline): the terminal asks as it always did.
    return jsonOk({})
  }
}

export const ASK_ME_DESCRIPTION = [
  "Put a decision to the person in their Talonic thread, as a card with two to four answers they press on the web, in Slack or in Telegram, and wait for their answer. Only the person decides it.",
  "USE WHEN: you need the person's decision to continue. Pass the session from the activity hook for automatic routing. Omit it only for an explicitly requested Talonic question or when the person is explicitly away. Ask one clear question. Start it with one emoji representing the session’s current task. Put what they need to decide in `detail`.",
  "NOT FOR: telling them something (talonic_thread_send); tool permissions (the permission hook handles those).",
  "",
  "ARGS: `question`, `choices` (2-4, each at most 40 characters), optional `session`, `detail`, `wait_seconds` (0-570, default 120), `idempotency_key` (repeat it on a retry: one card).",
  "RETURNS: { id, status ask_here|pending|decided|expired, choice, decided_by }. For ask_here, ask locally. Never retry without the session to bypass that result. For pending, not answered yet; check again later with talonic_thread_decision.",
].join("\n")

export const askMeInputSchema = {
  session: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe(
      "The session from the activity hook. A recent message from the person keeps this question in the terminal.",
    ),
  question: z.string().min(1).max(600).describe("The question, in one sentence."),
  choices: z.array(z.string().min(1).max(40)).min(2).max(4).describe("Two to four short answers."),
  detail: z.string().max(2000).optional().describe("What the person needs to know to decide."),
  wait_seconds: z.number().int().min(0).max(DECISION_WAIT_MAX).optional(),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_.:-]{1,200}$/)
    .optional()
    .describe("Your retry token; the same key never asks twice."),
}

/** @internal */
export async function handleAskMe(
  getToken: () => string,
  baseUrl: string | undefined,
  args: {
    session?: string
    question: string
    choices: string[]
    detail?: string
    wait_seconds?: number
    idempotency_key?: string
  },
  keepAlive?: KeepAlive,
  client?: AbortSignal,
): Promise<ToolResult> {
  try {
    client?.throwIfAborted()
    const seconds = waitSeconds(args.wait_seconds, DEFAULT_QUESTION_WAIT)
    const signal = requestDeadline(Math.ceil(seconds * 1000) + 8000, client)
    const first = await apiJson<DecisionView>(getToken, baseUrl, "POST", "/v1/thread/decisions", {
      body: {
        session: args.session,
        question: args.question,
        choices: args.choices,
        detail: args.detail,
        // Spending the wait here and again in waitFor extended questions by up to 20s.
        wait_seconds: 0,
      },
      signal: requestDeadline(8000, signal),
      ...(args.idempotency_key ? { headers: { "Idempotency-Key": args.idempotency_key } } : {}),
    })
    return jsonOk(await waitFor(getToken, baseUrl, first, seconds, keepAlive, signal))
  } catch (err) {
    return toolError(err)
  }
}

export const DECISION_DESCRIPTION = [
  "Read one decision put to the person (talonic_thread_ask_me), waiting up to `wait_seconds` while it is open.",
  "USE WHEN: talonic_thread_ask_me returned pending and you want the answer now.",
  "",
  "ARGS: `id`, optional `wait_seconds` (0-570, default 0).",
  "RETURNS: { id, status, choice, decision, decided_by }.",
].join("\n")

export const decisionInputSchema = {
  id: zUuid().describe("The request id."),
  wait_seconds: z.number().int().min(0).max(DECISION_WAIT_MAX).optional(),
}

/** @internal */
export async function handleDecision(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { id: string; wait_seconds?: number },
  keepAlive?: KeepAlive,
  client?: AbortSignal,
): Promise<ToolResult> {
  return runTool(async () => {
    client?.throwIfAborted()
    const seconds = waitSeconds(args.wait_seconds, 0)
    const signal = requestDeadline(Math.ceil(seconds * 1000) + 8000, client)
    const first = await apiJson<DecisionView>(
      getToken,
      baseUrl,
      "GET",
      `/v1/thread/decisions/${args.id}`,
      { signal: requestDeadline(8000, signal) },
    )
    if (first?.id !== args.id) throw new Error("Unexpected Talonic decision ID")
    return waitFor(getToken, baseUrl, first, seconds, keepAlive, signal)
  })
}

export const AWAY_DESCRIPTION = [
  "Say whether the person is away from their terminal. Away mode sends permission and next-step cards to their Talonic thread immediately. When they return, they can still receive cards from unattended sessions.",
  "USE WHEN: the person says they are leaving, stepping away, going to a meeting, or that you should ask them in Talonic/Slack/on their phone (away true); or that they are back (away false). Without `away`, it only reads the setting.",
  "",
  "ARGS: optional `away` (true or false), `hours` (how long, 0.25-72, default 12), `everywhere` (true for cards from unattended sessions even when back, false for Away mode only).",
  "With `everywhere` enabled, a message you type starts two quiet minutes by default. Afterward, new permission requests, questions and turn endings can reach the thread immediately. The first message you type in a session ends Away unless the person explicitly asks to stay away until the timer ends (pinned true).",
  "RETURNS: { away, until, everywhere, pinned? }.",
].join("\n")

export const awayInputSchema = {
  pinned: z
    .boolean()
    .optional()
    .describe(
      "With away true only, keep Away active until the timer ends even if you type in a session.",
    ),
  away: z.boolean().optional().describe("true: away; false: back at the terminal; omit to read."),
  hours: z.number().min(0.25).max(72).optional().describe("How long they are away (default 12)."),
  everywhere: z
    .boolean()
    .optional()
    .describe(
      "Enable cards from unattended sessions even when back. Set false for Away mode only.",
    ),
}

/** @internal */
export function handleAway(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { away?: boolean; hours?: number; everywhere?: boolean; pinned?: boolean } = {},
): Promise<ToolResult> {
  return runTool(() =>
    args.away === undefined && args.everywhere === undefined
      ? apiJson(getToken, baseUrl, "GET", "/v1/thread/away")
      : apiJson(getToken, baseUrl, "POST", "/v1/thread/away", {
          body: {
            ...(args.away !== undefined ? { away: args.away } : {}),
            ...(args.away && args.pinned ? { pinned: true } : {}),
            ...(args.hours !== undefined ? { hours: args.hours } : {}),
            ...(args.everywhere !== undefined ? { everywhere: args.everywhere } : {}),
          },
        }),
  )
}

export const RULES_DESCRIPTION = [
  "List the person's confirmed rules for session permissions and how often each has been used. Only the person can set a rule in their thread.",
  "USE WHEN: the person asks what Claude Code may do without asking, or wants to take one back.",
  "",
  "ARGS: none.",
  "RETURNS: { rules[] { id, label, uses, createdAt, lastUsedAt } }.",
].join("\n")

/** @internal */
export function handleRules(
  getToken: () => string,
  baseUrl: string | undefined,
): Promise<ToolResult> {
  return runTool(() => apiJson(getToken, baseUrl, "GET", "/v1/thread/decision-rules"))
}

export const REVOKE_DESCRIPTION = [
  "Take back one standing permission: that kind of call is asked about again. Only on the person's request.",
  "USE WHEN: the person wants Claude Code to ask again before something it may do now without asking.",
  "",
  "ARGS: `id` (from talonic_thread_decision_rules).",
  "RETURNS: { revoked }.",
].join("\n")

export const revokeInputSchema = { id: zUuid().describe("The rule id.") }

/** @internal */
export function handleRevoke(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { id: string },
): Promise<ToolResult> {
  return runTool(() =>
    apiJson(getToken, baseUrl, "POST", `/v1/thread/decision-rules/${args.id}/revoke`),
  )
}

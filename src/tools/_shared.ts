import { TalonicError } from "@talonic/node"
import { z } from "zod"

/** Older platform deployments omit the destination. */
export const workspaceSchema = z.object({ id: z.string(), name: z.string().nullable() }).optional()

/**
 * Next step after a file was read. Its text is free and needs only read
 * access, so that comes first. A paid question must name the file, or the
 * answer can rest on other documents (new workspaces hold starter documents).
 * The platform does not keep the scope with a conversation, and accepts only
 * UUIDs in it, so any other id gets no scope to copy.
 *
 * @internal
 */
export function askAboutDocument(documentId: string): string {
  const read =
    "If the person asked something about this file, read it with talonic_to_markdown and its document_id (free)."
  if (!UUID_RE.test(documentId)) return read
  return `${read} For a cited answer or a question across several files, call talonic_ask with scope ${JSON.stringify({ document_ids: [documentId] })} (uses credits). For several files, list the id of each one that was read. Send the same scope with every follow-up question: conversation_id does not keep it, and without scope the answer can include other documents in the workspace.`
}

/**
 * What to do with a document in this status. Undefined for a status we do not
 * know, so a new platform status never gets wrong advice.
 *
 * @internal
 */
export function documentNextStep(documentId: string, status?: string): string | undefined {
  switch (status) {
    case "pending_upload":
      return "The file has not arrived. Ask the user to finish the upload in the browser, then check again. An expired link needs a new talonic_request_upload."
    case "uploading":
    case "uploaded":
    case "pending":
    case "queued":
    case "extracting":
    case "processing":
      return "Still being read. Check again in a few seconds and do not answer from this file yet. If the status does not change for several minutes, tell the user."
    case "completed":
      return askAboutDocument(documentId)
    case "extracted":
      return `The text is ready. If the file was added with add_to_workspace, check once more in a few seconds, as its values may still be read. ${askAboutDocument(documentId)}`
    case "duplicate":
      // The platform keeps a repeated file as a link without text or values of its own, so a question scoped to it finds nothing.
      return "Final status: the same file is already in the workspace. Do not upload it again. If the person asked something about it, read it with talonic_to_markdown and this document_id (free). If they need structured fields, talonic_extract with this document_id returns them (uses credits, needs permission to extract). A talonic_ask limited to this id finds nothing."
    case "error":
    case "failed":
    case "ocr_failed":
    case "extract_failed":
    case "extraction_failed":
    case "upload_failed":
      return "This file could not be read. Stop checking and tell the user. Leave its id out of any question, and say that the answer does not cover it."
    default:
      return undefined
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A UUID string argument. Validates like `z.string().uuid()`, but emits only
 * `{ type: "string", format: "uuid" }` in tools/list: zod's `.uuid()` inlines
 * a ~200-character regex into every id field, which repeated 33 times in the
 * base tool list (126 times with all apps) for no benefit to the model.
 *
 * @internal
 */
export function zUuid() {
  return z
    .string()
    .refine((v) => UUID_RE.test(v), { message: "must be a UUID" })
    .meta({ format: "uuid" })
}

/**
 * Successful tool result envelope. The `content` array follows the MCP
 * `CallToolResult` shape. We always emit one text item with the JSON
 * payload; agents parse it back themselves.
 *
 * The `[key: string]: unknown` index signature exists to satisfy the
 * MCP SDK's structural type, which permits arbitrary additional keys.
 *
 * @internal
 */
export interface ToolSuccessResult {
  content: Array<{ type: "text"; text: string }>
  [key: string]: unknown
}

/**
 * Failure tool result envelope. Sets `isError: true` per the MCP spec
 * so clients render this as an error rather than a normal response.
 *
 * @internal
 */
export interface ToolErrorResult {
  content: Array<{ type: "text"; text: string }>
  isError: true
  [key: string]: unknown
}

export type ToolResult = ToolSuccessResult | ToolErrorResult

/**
 * Non-2xx response from a raw-fetch Talonic API call. Keeps the status so
 * {@link toolError} can tell the model what to do next instead of handing
 * it a bare status code.
 *
 * @internal
 */
export class ApiHttpError extends Error {
  readonly status: number
  readonly body: string
  constructor(status: number, body: string) {
    super(`Talonic API error: HTTP ${status}${body ? ` — ${clampText(body, 1500)}` : ""}`)
    this.name = "ApiHttpError"
    this.status = status
    this.body = body
  }
}

/** Build an {@link ApiHttpError} from a failed fetch response. @internal */
export async function apiHttpError(res: Response): Promise<ApiHttpError> {
  const text = await res.text().catch(() => "")
  return new ApiHttpError(res.status, text)
}

function clampText(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}… (${s.length - n} more chars)` : s
}

/**
 * What the model should do about an HTTP status. One line, phrased as the
 * next step, so an agent with no access to Talonic's docs or code can
 * recover (or tell the user what is missing) instead of retrying blindly.
 *
 * @internal
 */
export function hintForStatus(status: number): string | null {
  if (status === 400 || status === 422)
    return "Next step: an argument is malformed or missing. Check the ids and field values against the tool's input schema, then retry once."
  if (status === 401)
    return "Next step: the Talonic connection is not signed in or the session expired. Ask the user to reconnect Talonic (Settings > Connectors), then retry."
  if (status === 402)
    return "Next step: the workspace has run out of credits. Tell the user to top up at app.talonic.com (Billing); talonic_get_balance shows the balance. Do not retry."
  if (status === 403)
    return "Next step: this account lacks the permission, scope or role for this action. Tell the user which action was refused; an admin of the workspace can grant it. Do not retry."
  if (status === 404)
    return "Next step: the id does not exist in this workspace, or the feature is not enabled here. Look the id up again with the matching list or search tool; do not guess ids."
  if (status === 409)
    return "Next step: the resource changed or is held by someone else (conflict). Re-read its current state, then decide whether to retry."
  if (status === 413)
    return "Next step: the payload is too large. Send fewer items or a smaller file."
  if (status === 429) return "Next step: rate limited. Wait a few seconds, then retry once."
  if (status >= 500)
    return "Next step: Talonic had a temporary server error. Retry once; if it fails again, tell the user the service is having problems."
  return null
}

/**
 * Wrap a value as a tool result. Returns both the legacy text envelope
 * (`content[0].text`) for clients that parse strings, and the
 * `structuredContent` field for MCP clients that consume typed JSON
 * directly. The `structuredContent` shape is what each tool's
 * `outputSchema` declares.
 *
 * Note: `structuredContent` must be a JSON object (record), not an
 * array or primitive. Tools that would otherwise return an array wrap
 * it in `{ data: [...] }` (which all our list-style tools already do
 * via the SDK).
 *
 * @internal
 */
export function jsonOk(value: unknown): ToolSuccessResult {
  const result: ToolSuccessResult = {
    content: [
      {
        type: "text",
        text: modelText(value),
      },
    ],
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    result["structuredContent"] = value as Record<string, unknown>
  }
  return result
}

/**
 * Largest text payload handed to the model. Claude.ai moves a tool result
 * past ~150k characters out of the conversation into a sandbox file (and
 * the card then never hydrates); other clients truncate silently.
 *
 * @internal
 */
export const MAX_MODEL_TEXT_CHARS = 100_000

/**
 * The model-facing text: compact JSON (pretty-printing cost ~30% more
 * tokens for nothing), cut at {@link MAX_MODEL_TEXT_CHARS} with a note that
 * tells the model how to get the rest instead of letting a client drop it.
 *
 * @internal
 */
export function modelText(value: unknown): string {
  const text = JSON.stringify(value) ?? "null"
  if (text.length <= MAX_MODEL_TEXT_CHARS) return text
  return (
    text.slice(0, MAX_MODEL_TEXT_CHARS) +
    `\n[Truncated: ${text.length - MAX_MODEL_TEXT_CHARS} more characters. Ask for less: use the tool's limit/cursor/page arguments or narrower filters.]`
  )
}

/**
 * Build a tool error result for input-validation failures detected at
 * the MCP layer, before any API call. Use this for fast-fail checks
 * such as required arguments missing or mutually exclusive flags
 * provided together. The agent gets a clear, structured message
 * instead of an unintelligible API error.
 *
 * @internal
 */
export function validationError(message: string): ToolErrorResult {
  return {
    isError: true,
    content: [{ type: "text", text: `Validation error: ${message}` }],
  }
}

/**
 * Convert any thrown error into a tool error result with stable
 * formatting. Talonic API errors include `code`, `status`, and
 * `request_id` so the user (or another tool call) can act on them.
 *
 * @internal
 */
export function toolError(err: unknown): ToolErrorResult {
  if (err instanceof TalonicError) {
    const lines = [
      `Talonic API error: ${err.message}`,
      `code: ${err.code}`,
      `status: ${err.status}`,
    ]
    if (err.requestId) lines.push(`request_id: ${err.requestId}`)
    const hint = hintForStatus(err.status)
    if (hint) lines.push(hint)
    return {
      isError: true,
      content: [{ type: "text", text: lines.join("\n") }],
    }
  }
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: describeError(err),
      },
    ],
  }
}

function describeError(err: unknown): string {
  if (err instanceof ApiHttpError) {
    const hint = hintForStatus(err.status)
    return hint ? `${err.message}\n${hint}` : err.message
  }
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return "Error: the Talonic API did not answer in time. Retry once; long jobs have a status tool to poll instead of waiting."
  }
  if (err instanceof Error && /fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET/i.test(err.message)) {
    return `Error: could not reach the Talonic API (${err.message}). Retry once; if it fails again, tell the user Talonic is unreachable.`
  }
  return `Error: ${err instanceof Error ? err.message : String(err)}`
}

/**
 * Counts MCP `initialize` requests reaching the hosted endpoint, signed in or not.
 *
 * One anonymous event per request goes to the platform's site-events ingest:
 * fixed labels only. No token, client name, version, address, header or
 * session value is sent or kept, so the figure is a request count that
 * includes repeats and cannot be joined to a person, workspace or connection.
 */

/** Sent by Talonic's own release checks; kept apart from organic requests. */
const VERIFICATION_AGENT = /^Talonic-Discovery-Check\/1\.0$/

/**
 * Broad families a claimed client name rolls up to. A family never implies a
 * product: an OpenAI name does not say ChatGPT or Codex.
 */
const FAMILIES: ReadonlyArray<readonly [string, RegExp]> = [
  ["anthropic", /claude|anthropic/i],
  ["openai", /openai|chatgpt|codex/i],
  ["cursor", /cursor/i],
  ["google", /gemini|google|antigravity/i],
  ["perplexity", /perplexity/i],
]

export type InitializeEvent = {
  event: "mcp_initialized" | "mcp_initialized_verification"
  page: "/mcp"
  properties: {
    family: string
    signed_in: "yes" | "no" | "unknown"
    credential: "oauth" | "api_key" | "none"
  }
}

/** The family a claimed name belongs to: `unknown` without a name, `other` for an unlisted one. */
export function familyOf(name: unknown): string {
  if (typeof name !== "string" || !name.trim()) return "unknown"
  return FAMILIES.find(([, pattern]) => pattern.test(name))?.[0] ?? "other"
}

/**
 * The event for one request body, or undefined when it is not a single
 * `initialize` request. `accepted` is whether the platform took the credential.
 */
export function initializeEvent(
  parsed: unknown,
  userAgent: string | string[] | undefined,
  token: string | undefined,
  accepted: boolean | undefined,
): InitializeEvent | undefined {
  const msg = parsed as { method?: unknown; params?: { clientInfo?: { name?: unknown } } } | null
  if (!msg || Array.isArray(msg) || msg.method !== "initialize") return undefined
  const agent = typeof userAgent === "string" ? userAgent : ""
  const verification = VERIFICATION_AGENT.test(agent)
  return {
    event: verification ? "mcp_initialized_verification" : "mcp_initialized",
    page: "/mcp",
    properties: {
      family: verification ? "talonic" : familyOf(msg.params?.clientInfo?.name),
      signed_in: !token || accepted === false ? "no" : accepted ? "yes" : "unknown",
      credential: !token ? "none" : token.startsWith("tlnc_") ? "api_key" : "oauth",
    },
  }
}

// Bound relay traffic from bursts of repeated or spoofed requests per process.
const MAX_PER_SECOND = 30
let windowStart = 0
let sent = 0

/**
 * Sends the event when the ingest secret is configured. Never throws and is
 * never awaited by the request: a lost count must not delay or fail a connection.
 */
export async function recordInitialize(
  event: InitializeEvent | undefined,
  send: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<void> {
  const secret = process.env["SITE_EVENTS_INGEST_SECRET"]
  if (!event || !secret) return
  if (now - windowStart >= 1000) {
    windowStart = now
    sent = 0
  }
  if (++sent > MAX_PER_SECOND) return
  try {
    const base = process.env["TALONIC_BASE_URL"] ?? "https://api.talonic.com"
    await send(`${base}/site-events`, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(2500),
      headers: { "content-type": "application/json", "x-site-events-key": secret },
      body: JSON.stringify(event),
    })
  } catch {
    // An outage or a rejected event only loses a count.
  }
}

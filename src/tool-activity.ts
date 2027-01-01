import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { apiJson, resolveFetch, type TokenSource, withFetch } from "./tools/_http.js"

// These are administrative operations on the activity itself. Calling them
// must not generate activity, especially on every Claude Code prompt.
const bookkeeping = new Set([
  // A permission verdict must reach the host without waiting for analytics.
  "talonic_thread_permission",
  // Explains how to reconnect. It is not a result.
  "talonic_thread_reconnect",
  "talonic_thread_work_session",
  "talonic_thread_work",
  "talonic_thread_work_read",
  "talonic_thread_connections",
  "talonic_monitor_mcp",
  "talonic_my_data_work_status",
])

// Reports are optional. Never hold up a completed tool, queue credentials,
// replay a tool or retry a counter whose acknowledgement may have been lost.
// One hosted request creates one server. The second bound covers them all.
const perServer = 4
const perProcess = 32
const activityTimeoutMs = 10_000
let pending = 0

function credential(token: TokenSource): string | undefined {
  try {
    return token() || undefined
  } catch {
    return undefined
  }
}

function activityReporter(token: TokenSource, baseUrl: string | undefined) {
  let own = 0
  return async (name: string, original: string | undefined) => {
    if (!original || own >= perServer || pending >= perProcess || credential(token) !== original)
      return
    own++
    pending++
    try {
      // Issue the request now with the credential that began the call. Do
      // not resolve a mutable token provider again after the tool returns.
      await apiJson(
        withFetch(() => original, resolveFetch(token)),
        baseUrl,
        "POST",
        "/v1/thread/work",
        {
          body: { activity_tool: name },
          signal: AbortSignal.timeout(activityTimeoutMs),
        },
      )
    } catch {
      // The outcome of an optional count never changes the tool result.
    } finally {
      own--
      pending--
    }
  }
}

/**
 * Instrument registered handlers only. Discovery, probes and rejected input never reach a handler.
 * With the personal agent a success joins the person's own activity. Without it only the workspace's
 * daily total grows: neither the tool nor the person is sent.
 */
export function countToolActivity(
  server: McpServer,
  token: TokenSource,
  baseUrl?: string,
  personal = true,
): void {
  const note = activityReporter(token, baseUrl)
  const register = server.registerTool.bind(server)
  server.registerTool = ((name: string, config: any, handler: (...args: any[]) => any) => {
    if (bookkeeping.has(name) || !/^talonic_[a-z0-9_]{1,100}$/.test(name)) {
      return register(name, config, handler)
    }
    return register(name, config, async (...args: any[]) => {
      const original = personal ? credential(token) : undefined
      const result = await handler(...args)
      if (result && !result.isError && Array.isArray(result.content)) {
        // Only a constant from registration crosses this boundary.
        if (personal) {
          void note(name, original)
        } else {
          try {
            await apiJson(token, baseUrl, "POST", "/v1/mcp/outcomes", {
              signal: AbortSignal.timeout(2000),
            })
          } catch {
            // The workspace count is best effort too.
          }
        }
      }
      return result
    })
  }) as McpServer["registerTool"]
}

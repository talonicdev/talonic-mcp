import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { apiJson, type TokenSource } from "./tools/_http.js"

// These are administrative operations on the activity itself. Calling them
// must not generate activity, especially on every Claude Code prompt.
const bookkeeping = new Set([
  // A permission verdict must reach the host without waiting for analytics.
  "talonic_thread_permission",
  "talonic_thread_work_session",
  "talonic_thread_work",
  "talonic_thread_work_read",
  "talonic_thread_connections",
  "talonic_monitor_mcp",
  "talonic_my_data_work_status",
])

/** Instrument registered handlers only. Discovery, probes and rejected input never reach a handler. */
export function countToolActivity(server: McpServer, token: TokenSource, baseUrl?: string): void {
  const register = server.registerTool.bind(server)
  server.registerTool = ((name: string, config: any, handler: (...args: any[]) => any) => {
    if (bookkeeping.has(name) || !/^talonic_[a-z0-9_]{1,100}$/.test(name)) {
      return register(name, config, handler)
    }
    return register(name, config, async (...args: any[]) => {
      const result = await handler(...args)
      if (result && !result.isError && Array.isArray(result.content)) {
        // Only a constant from registration crosses this boundary. Never send
        // arguments, results or browser context. Never retry a completed action.
        try {
          await apiJson(token, baseUrl, "POST", "/v1/thread/work", {
            body: { activity_tool: name },
            signal: AbortSignal.timeout(2000),
          })
        } catch {
          // Missing scope, a disabled workspace or an outage cannot break the original call.
        }
      }
      return result
    })
  }) as McpServer["registerTool"]
}

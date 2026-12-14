import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { apiJson, runTool } from "./_http.js"

/**
 * Which assistants (Claude Code, ChatGPT, Claude Desktop, Cursor, …) people in
 * the workspace have connected to Talonic over MCP, and when each was last
 * used. Read-only; the platform applies the workspace's "who can see these"
 * rule to the caller, so a member who may not see others gets their own only.
 */
export const ASSISTANT_CONNECTIONS_DESCRIPTION = [
  "Which assistants (Claude Code, ChatGPT, Claude Desktop, Cursor, …) people in this workspace have connected to Talonic, and when each was last used.",
  "USE WHEN: the user asks whether someone is connected, which assistants people use, or when someone last used one.",
  "This is authenticated request history. Active means recent activity, failed means the last recorded request returned an HTTP error. Empty history cannot rule out setup or failed sign-in. Do not claim live connectivity.",
  "NOT FOR: connected data sources (talonic_sources_connections); what someone is working on (talonic_thread_work_read).",
  "",
  "ARGS: optional `person` (a member's user id) to list only theirs.",
  "RETURNS: { connections[] { person { id, name }, client, client_label, via, first_seen_at, last_seen_at, request_count, state (active | idle | failed | revoked), mine }, sees (all | own), total }. sees own: the workspace lets this person see only their own; say so instead of guessing about others.",
].join("\n")

/** Registers `talonic_thread_connections` (`GET /v1/connections/assistants`). */
export function registerAssistantConnectionsTools(
  server: McpServer,
  getToken: () => string,
  baseUrl?: string,
): void {
  server.registerTool(
    "talonic_thread_connections",
    {
      title: "Connected assistants",
      description: ASSISTANT_CONNECTIONS_DESCRIPTION,
      inputSchema: {
        person: z
          .string()
          .uuid()
          .optional()
          .describe("A member's user id: only their connections."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: { person?: string }) =>
      runTool(() =>
        apiJson(getToken, baseUrl, "GET", "/v1/connections/assistants", {
          ...(args.person ? { params: { person: args.person } } : {}),
        }),
      ),
  )
}

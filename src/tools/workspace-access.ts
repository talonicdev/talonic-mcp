import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { apiJson, type TokenSource } from "./_http.js"
import { ApiHttpError, jsonOk, toolError, type ToolResult } from "./_shared.js"

const access = z.object({
  status: z.enum(["waiting", "open"]),
  workspace_id: z.string(),
  waiting_since: z.string().nullable(),
  opened_at: z.string().nullable(),
  notice: z
    .object({
      asked_at: z.string(),
      callback: z.enum(["none", "waiting", "sent", "failed"]),
    })
    .nullable(),
  check_again_seconds: z.number().nullable(),
  next: z.string(),
})

const callback = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value)
      return /^https:\/\//i.test(value) && !url.username && !url.password
    } catch {
      return false
    }
  }, "Use a public HTTPS address without embedded credentials.")

// The API validates the destination again at delivery. Never pass an echoed address
// or a raw error body from an intermediary back to the assistant.
async function result(request: Promise<unknown>): Promise<ToolResult> {
  try {
    return jsonOk(access.parse(await request))
  } catch (error) {
    if (error instanceof ApiHttpError) {
      const hint =
        error.status === 400
          ? "Check that the callback is a public HTTPS address."
          : error.status === 404
            ? "Access notifications are unavailable on this deployment."
            : ""
      return toolError(new ApiHttpError(error.status, hint))
    }
    return toolError(
      new Error("Could not confirm workspace access. Check again with talonic_get_access."),
    )
  }
}

export function registerWorkspaceAccess(server: McpServer, token: TokenSource, baseUrl?: string) {
  server.registerTool(
    "talonic_get_access",
    {
      title: "Check workspace access",
      description: [
        "Check whether this workspace is waiting for approval or open. The first open check records receipt of a requested notice.",
        "USE WHEN: signup says waitlisted, a call returns WAITLISTED, or an unsigned workspace.access_opened notification arrives. Confirm access here before starting work.",
        "NOT FOR: requesting a notification (talonic_ask_for_access) or creating another workspace.",
        "RETURNS: status, workspace_id, waiting_since, opened_at, notice, check_again_seconds and next. While waiting, respect the suggested interval.",
      ].join("\n"),
      inputSchema: {},
      outputSchema: access.shape,
      _meta: {
        "openai/toolInvocation/invoking": "Checking workspace access",
        "openai/toolInvocation/invoked": "Checked workspace access",
      },
      annotations: {
        title: "Check workspace access",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (_, { signal }) =>
      result(apiJson(token, baseUrl, "GET", "/v1/account/access", { signal })),
  )

  server.registerTool(
    "talonic_ask_for_access",
    {
      title: "Request a workspace access notification",
      description: [
        "Record a request to hear when this workspace opens. This does not grant access or change your place on the waitlist.",
        "USE WHEN: a waitlisted agent wants to know when it can start. Ask once with the current key. Confirm the destination with the person before setting, replacing or removing a callback.",
        "NOT FOR: checking status (talonic_get_access) or claiming a trial workspace.",
        "ARGS: omit callback_url to keep any existing callback and check with talonic_get_access. A public HTTPS URL replaces it. Pass null to remove it.",
        "RETURNS: status, workspace_id, waiting_since, opened_at, notice, check_again_seconds and next. Notifications are unsigned. Confirm access with talonic_get_access.",
      ].join("\n"),
      inputSchema: {
        callback_url: callback
          .nullish()
          .describe(
            "Public HTTPS address for workspace.access_opened. Omit to keep the current setting or pass null to remove it.",
          ),
      },
      outputSchema: access.shape,
      _meta: {
        "openai/toolInvocation/invoking": "Requesting an access notification",
        "openai/toolInvocation/invoked": "Checked notification status",
      },
      annotations: {
        title: "Request a workspace access notification",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ callback_url }, { signal }) =>
      result(
        apiJson(token, baseUrl, "POST", "/v1/account/access", {
          body: callback_url === undefined ? {} : { callback_url },
          signal,
        }),
      ),
  )
}

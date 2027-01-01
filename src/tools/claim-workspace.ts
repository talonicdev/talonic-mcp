import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { jsonOk, toolError, type ToolResult } from "./_shared.js"
import { resolveFetch } from "./_http.js"

const CLAIM_DESCRIPTION = [
  "Keep a trial workspace: mail a six-digit code to the person who should own it.",
  "",
  "When the person asks to keep a trial you started, use their chosen address. Give them browser_url privately when present. They enter their code on Talonic. Keep the link and code out of public messages and logs.",
  "NOT FOR: workspaces that already belong to an account (403) · creating API keys (talonic_create_api_key).",
  "ARGS: email.",
  "Requires a trial key with write or workspace:write. A read-only key cannot claim a workspace.",
  "Returns code_sent, email and expires_in_seconds, with an optional browser_url. The code lasts 10 minutes. When no browser link is available, use talonic_claim_workspace_verify.",
].join("\n")

const VERIFY_DESCRIPTION = [
  "Finish keeping a trial workspace: check the code the person received.",
  "",
  "Use after talonic_claim_workspace when there is no browser_url and the person authorizes a code-based claim.",
  "NOT FOR: anything before a code was sent (call talonic_claim_workspace first).",
  "ARGS: code (six digits).",
  "Requires a trial key with write or workspace:write. A read-only key cannot claim a workspace.",
  "RETURNS: { status: 'claimed', email, sign_in_url, existing_account }. The workspace, its documents, keys and credits now belong to that email's account; your key keeps working. Five wrong codes end the attempt: send a new code.",
].join("\n")

async function post(
  getToken: () => string,
  baseUrl: string | undefined,
  path: string,
  body: unknown,
): Promise<ToolResult> {
  try {
    const res = await resolveFetch(getToken)(`${baseUrl ?? "https://api.talonic.com"}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${getToken()}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      return toolError(
        new Error(`Talonic API error: HTTP ${res.status}${text ? ` — ${text}` : ""}`),
      )
    }
    return jsonOk(await res.json())
  } catch (err) {
    return toolError(err)
  }
}

/** @internal Exported for tests. */
export const handleClaimWorkspace = (
  getToken: () => string,
  baseUrl: string | undefined,
  args: { email: string },
) => post(getToken, baseUrl, "/v1/account/claim", { email: args.email })

/** @internal Exported for tests. */
export const handleClaimWorkspaceVerify = (
  getToken: () => string,
  baseUrl: string | undefined,
  args: { code: string },
) => post(getToken, baseUrl, "/v1/account/claim/verify", { code: args.code })

/** Registers talonic_claim_workspace and talonic_claim_workspace_verify: a person keeps an agent's trial workspace. */
export function registerClaimWorkspace(
  server: McpServer,
  getToken: () => string,
  baseUrl?: string,
): void {
  server.registerTool(
    "talonic_claim_workspace",
    {
      title: "Keep this trial workspace",
      description: CLAIM_DESCRIPTION,
      inputSchema: {
        email: z
          .string()
          .email()
          .max(254)
          .describe("The email of the person who should own the workspace."),
      },
      outputSchema: {
        status: z.string().describe("'code_sent'."),
        email: z.string().describe("Where the code went."),
        expires_in_seconds: z.number().describe("How long the code is valid."),
        browser_url: z.string().url().optional().describe("Private claim link for the intended recipient. Let them enter the code there."),
      },
      annotations: {
        title: "Keep this trial workspace",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => handleClaimWorkspace(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_claim_workspace_verify",
    {
      title: "Confirm the code",
      description: VERIFY_DESCRIPTION,
      inputSchema: {
        code: z
          .string()
          .regex(/^\s*\d{6}\s*$/)
          .describe("The six-digit code from the mail."),
      },
      outputSchema: {
        status: z.string().describe("'claimed'."),
        email: z.string().describe("The account the workspace now belongs to."),
        sign_in_url: z.string().describe("Where the person signs in."),
        existing_account: z.boolean().describe("True when the email already had an account."),
      },
      annotations: {
        title: "Confirm the code",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => handleClaimWorkspaceVerify(getToken, baseUrl, args),
  )
}

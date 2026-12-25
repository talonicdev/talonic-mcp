import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { askAboutDocument, jsonOk, toolError, type ToolResult } from "./_shared.js"
import { resolveFetch } from "./_http.js"
import { widgetToolMeta } from "../widgets/types.js"

const DESCRIPTION = [
  "Get a browser upload link the user opens to add a file to their workspace. Returns the link plus a pre-allocated document_id.",
  "",
  "USE WHEN: the user wants to upload a document and you cannot pass it directly: the client cannot attach file bytes to a tool call, or the file is too large for tool-call arguments.",
  "NOT FOR: a document already in the workspace (use its document_id) · a file already on a public URL (use file_url on talonic_extract).",
  "ARGS: filename (with extension); optional account (company name or id from talonic_list_accounts) so the file stays with that company; optional add_to_workspace (true = process it fully into workspace data for later questions and SQL; default false = text only, for a following talonic_extract).",
  "RETURNS: upload_url, document_id, expires_at, next_step. After the user uploads, poll talonic_get_document on that document_id until status is 'completed' (or 'extracted' when add_to_workspace is false), then call talonic_extract if you need fields. If status becomes ocr_failed, extraction_failed, or error, stop polling and report the failure to the user.",
].join("\n")

const inputSchema = {
  filename: z
    .string()
    .min(1)
    .describe(
      "The name of the file being uploaded, including extension (e.g. 'invoice.pdf'). Used to pre-allocate the document and infer MIME type.",
    ),
  account: z
    .string()
    .max(255)
    .optional()
    .describe(
      "Company (account) the file belongs to: its name, alias or id. See talonic_list_accounts / talonic_create_account.",
    ),
  add_to_workspace: z
    .boolean()
    .optional()
    .describe(
      "true: process fully so the file becomes workspace data (questions, SQL, registry). false (default): text only, for a one-off talonic_extract.",
    ),
}

const outputSchema = {
  document_id: z
    .string()
    .describe(
      "The pre-allocated document ID. Use with talonic_get_document to poll status, and with talonic_extract once uploaded.",
    ),
  upload_url: z.string().describe("URL the user should open in their browser to drop the file."),
  expires_at: z.string().describe("ISO 8601 timestamp when the upload link expires."),
  next_step: z.string().optional().describe("What to do once the user has uploaded the file."),
}

export interface RequestUploadArgs {
  filename: string
  account?: string
  add_to_workspace?: boolean
}

export async function handleRequestUpload(
  getToken: () => string,
  baseUrl: string | undefined,
  args: RequestUploadArgs,
): Promise<ToolResult> {
  try {
    const base = baseUrl ?? "https://api.talonic.com"
    const token = getToken()

    const res = await resolveFetch(getToken)(`${base}/v1/documents/upload-session`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        filename: args.filename,
        ...(args.account ? { account_id: args.account } : {}),
        ...(args.add_to_workspace ? { ingestion_target: "ingest" } : {}),
      }),
    })

    if (!res.ok) {
      const body = await res.text().catch(() => "")
      return toolError(
        new Error(`Talonic API error: HTTP ${res.status}${body ? ` — ${body}` : ""}`),
      )
    }

    const data = (await res.json()) as {
      document_id: string
      upload_url: string
      expires_at: string
    }
    return jsonOk({
      document_id: data.document_id,
      upload_url: data.upload_url,
      expires_at: data.expires_at,
      next_step:
        "Give the user upload_url. After they upload, poll talonic_get_document with document_id. " +
        (args.add_to_workspace
          ? `Wait for status completed. ${askAboutDocument(data.document_id)}`
          : "Wait for status completed or extracted, then call talonic_extract with document_id.") +
        " Stop on ocr_failed, extraction_failed or error and tell the user.",
    })
  } catch (err) {
    return toolError(err)
  }
}

export function registerRequestUpload(
  server: McpServer,
  getToken: () => string,
  baseUrl?: string,
): void {
  server.registerTool(
    "talonic_request_upload",
    {
      title: "Get an upload link",
      description: DESCRIPTION,
      inputSchema,
      outputSchema,
      annotations: {
        title: "Get an upload link",
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
      _meta: widgetToolMeta("requestUpload"),
    },
    async (args) => handleRequestUpload(getToken, baseUrl, args as RequestUploadArgs),
  )
}

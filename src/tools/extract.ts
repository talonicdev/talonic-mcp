import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { TalonicError, type ExtractParams, type Talonic } from "@talonic/node"
import { z } from "zod"
import {
  askAboutDocument,
  workspaceSchema,
  jsonOk,
  toolError,
  validationError,
  type ToolResult,
} from "./_shared.js"
import { widgetToolMeta } from "../widgets/types.js"

const DESCRIPTION = [
  "Extract structured, schema-validated JSON from a document: PDF, scan, image, DOCX, email, or photo. The response identifies the destination workspace. Completed results can include per-field confidence and, with include_provenance, available source evidence.",
  "",
  "USE WHEN: the user asks to extract data from a document, turn a PDF into JSON, pull fields from a file, or parse a scan / form / statement / receipt / report, for common (invoice, contract) or unusual document types.",
  "NOT FOR: full plain text (use talonic_to_markdown) · finding documents (use talonic_search / talonic_filter).",
  "BY NAME: if the user names a file, call talonic_search first to get its document_id, then call this.",
  "ARGS: define the fields you want with inline `schema` (JSON Schema, e.g. {type:'object',properties:{vendor_name:{type:'string'}}}) OR a saved `schema_id`, not both. Don't know the fields yet? Set `auto_schema:true` to let Talonic discover them (open capture). Provide EXACTLY ONE document source: `document_id` (cheapest, a workspace doc), `file_url` (public URL), or `file_data`+`filename` (small local files only).",
  "COST: each call uses credits; talonic_get_balance shows the remaining balance.",
  "RETURNS: workspace and document. When complete, read extraction_id, data, confidence and requested evidence where available. When processing, do not upload again. Poll talonic_get_document with document.id until completed, then use talonic_get_extraction if available. Stop on failure and report request_id.",
].join("\n")

const inputSchema = {
  file_data: z
    .string()
    .optional()
    .describe(
      "Base64-encoded file bytes. Recommended path when the agent already has the file in memory (e.g., the user attached a PDF to the conversation). Pair with `filename` so MIME type can be inferred. Works regardless of where the file lives on disk.",
    ),
  filename: z
    .string()
    .optional()
    .describe(
      "Original filename including extension, e.g. 'invoice.pdf'. Used to infer MIME type when uploading via `file_data`. Required when `file_data` is provided.",
    ),
  file_path: z
    .string()
    .optional()
    .describe(
      "Local path to a document file. Local (stdio) installs only; the hosted server refuses it. Only works if the MCP server has read access to that path. In sandboxed chat clients (Claude Desktop, Cowork) where uploads land in a host-owned directory, use `file_data` instead.",
    ),
  file_url: z
    .string()
    .optional()
    .describe(
      "URL to a document file. The Talonic API fetches it server-side. Use this for documents already on the public web.",
    ),
  document_id: z
    .string()
    .optional()
    .describe("ID of a document already in the workspace, to re-extract with a new schema."),
  schema: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "Inline schema definition. REQUIRED unless `schema_id` is provided. Recommended: full JSON Schema {type:'object', properties:{...}}. Also accepted: flat key-type map {field_name:'string', amount:'number'}. Mutually exclusive with `schema_id`.",
    ),
  schema_id: z
    .string()
    .optional()
    .describe(
      "ID of a saved schema. REQUIRED unless `schema` is provided. Accepts UUID or SCH-XXXXXXXX short id from talonic_list_schemas. Mutually exclusive with `schema`.",
    ),
  auto_schema: z
    .boolean()
    .optional()
    .describe(
      "Open capture: when true, extract WITHOUT providing a schema — Talonic discovers the document's fields. Use this when you don't yet know the fields. Mutually exclusive with `schema` and `schema_id`.",
    ),
  instructions: z
    .string()
    .optional()
    .describe(
      "Natural-language guidance for the extractor, e.g. 'Focus on the billing section. Amounts are in EUR.'",
    ),
  include_markdown: z
    .boolean()
    .optional()
    .describe("Also return the document's full text as markdown, alongside the fields."),
  idempotency_key: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe("Caller key for retries of this exact request. Use a new key for a new extraction."),
  include_provenance: z
    .boolean()
    .optional()
    .describe(
      "Request available source_text, section and page per field. Missing evidence can be null.",
    ),
}

// MCP advertises a top-level object. The handler enforces each state's required fields.
export const outputSchema = {
  workspace: workspaceSchema,
  cached: z.boolean().optional(),
  rateLimit: z.object({ limit: z.number(), remaining: z.number(), resetAt: z.string() }).nullish(),
  poll_url: z.string().optional(),
  estimated_seconds: z.number().optional(),
  next_step: z.string().optional(),
  extraction_id: z.string().optional().describe("Stable identifier for this extraction."),
  request_id: z
    .string()
    .optional()
    .describe("Server-assigned request ID for support and debugging."),
  status: z.enum(["processing", "complete"]),
  document: z
    .object({
      id: z.string(),
      filename: z.string(),
      pages: z.number().optional(),
      size_bytes: z.number().nullish(),
      mime_type: z.string().nullable().optional(),
      type_detected: z.string().nullable().optional(),
      language_detected: z.string().nullable().optional(),
    })
    .describe("Metadata about the ingested document."),
  data: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("The extracted structured data, shape determined by the schema."),
  schema: z
    .object({
      source: z.string().optional(),
      id: z.string().nullable().optional(),
      definition: z.record(z.string(), z.unknown()).nullish(),
      save_url: z.string().optional(),
    })
    .optional()
    .describe("Schema metadata: which schema was used and how it can be saved."),
  confidence: z
    .object({
      basis: z
        .record(z.string(), z.enum(["captured", "estimated"]))
        .optional()
        .describe("How each score was obtained. Estimated scores are placeholders."),
      overall: z.number().describe("0..1 confidence for the extraction as a whole."),
      fields: z.record(z.string(), z.number()).describe("Per-field confidence map (0..1)."),
    })
    .optional()
    .describe("Extraction confidence. Treat fields below ~0.7 as needing human review."),
  provenance: z
    .record(
      z.string(),
      z.object({
        source_text: z.string().nullish(),
        section: z.string().nullish(),
        page: z.number().nullish(),
      }),
    )
    .optional()
    .describe(
      "Per-field source evidence (source_text, section, page). Present only when `include_provenance: true`.",
    ),
  processing: z
    .object({
      duration_ms: z.number().optional(),
      pages_processed: z.number().optional(),
      region: z.string().optional(),
    })
    .optional()
    .describe("Processing metadata: duration, pages processed, region."),
  links: z
    .object({
      self: z.string().optional(),
      result: z.string().optional().describe("Read this exact schema result."),
      extractions: z.string().optional(),
      document: z.string().optional(),
      dashboard: z.string().optional(),
    })
    .optional()
    .describe("URLs for self, document, and human-readable dashboard view."),
  markdown: z
    .string()
    .nullish()
    .describe("The document's full text as markdown. Present only when `include_markdown: true`."),
  cost: z
    .object({
      costCredits: z.number().describe("Credits consumed by this call."),
      costEur: z.number().describe("Approximate EUR cost of this call."),
      balanceCredits: z.number().describe("Workspace credit balance after this call settled."),
      cellsResolvedRegistry: z
        .number()
        .describe("Cells resolved from the materialized field-registry (cheap path)."),
      cellsResolvedAi: z.number().describe("Cells resolved by AI extraction (priced path)."),
    })
    .nullable()
    .optional()
    .describe(
      "Per-call cost and post-call balance, parsed from the X-Talonic-* response headers. `null` for non-extract calls; not always present on legacy clients.",
    ),
}

const extractResponse = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("processing"),
    request_id: outputSchema.request_id.unwrap(),
    document: outputSchema.document,
    poll_url: outputSchema.poll_url.unwrap(),
  }),
  z.object({
    status: z.literal("complete"),
    extraction_id: outputSchema.extraction_id.unwrap(),
    document: outputSchema.document,
    data: outputSchema.data.unwrap(),
  }),
])

export interface ExtractArgs {
  file_data?: string
  filename?: string
  file_path?: string
  file_url?: string
  document_id?: string
  schema?: Record<string, unknown>
  schema_id?: string
  auto_schema?: boolean
  instructions?: string
  include_markdown?: boolean
  include_provenance?: boolean
  idempotency_key?: string
}

/**
 * Build a ready-to-paste minimal JSON Schema tailored to the user's
 * `instructions` hint, so an agent that hit the "schema required" error
 * can retry immediately without round-tripping. We keep it deliberately
 * tiny — one or two plausible fields plus a `summary` catch-all — because
 * the point is an instantly-valid example, not a complete schema.
 *
 * @internal
 */
export function suggestMinimalSchema(hint?: string): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const h = (hint ?? "").toLowerCase()

  // Cheap keyword cues for the most common doc types. Anything unmatched
  // falls back to a generic summary field, which is always valid.
  if (/invoice|receipt|bill|statement/.test(h)) {
    properties["vendor_name"] = { type: "string", title: "Vendor Name" }
    properties["total_amount"] = { type: "number", title: "Total Amount" }
    properties["date"] = { type: "string", title: "Date" }
  } else if (/contract|agreement|nda|lease/.test(h)) {
    properties["parties"] = { type: "string", title: "Parties" }
    properties["effective_date"] = { type: "string", title: "Effective Date" }
    properties["term"] = { type: "string", title: "Term" }
  } else if (/resume|cv|applicant/.test(h)) {
    properties["full_name"] = { type: "string", title: "Full Name" }
    properties["email"] = { type: "string", title: "Email" }
  } else {
    properties["summary"] = { type: "string", title: "Summary" }
  }

  return { type: "object", properties }
}

export async function handleExtract(
  talonic: Talonic,
  args: ExtractArgs,
  opts: { localFiles?: boolean } = {},
): Promise<ToolResult> {
  // The SDK reads file_path on THIS machine. On the hosted server that is our
  // container, not the caller's disk, so a remote caller must never reach it.
  if (args.file_path !== undefined && !opts.localFiles) {
    return validationError("file_path works only in a local install; send file_data or file_url.")
  }
  const hasSchema = args.schema !== undefined
  const hasSchemaId = args.schema_id !== undefined
  const wantsAuto = args.auto_schema === true

  // Mutually-exclusive schema sources.
  if (hasSchema && hasSchemaId) {
    return validationError("talonic_extract accepts `schema` OR `schema_id`, not both. Pick one.")
  }
  if (wantsAuto && (hasSchema || hasSchemaId)) {
    return validationError(
      "talonic_extract: `auto_schema:true` is mutually exclusive with `schema` and `schema_id`. Drop the schema to let Talonic discover the fields, or drop `auto_schema` to extract against the schema you gave.",
    )
  }

  // Schema normally required at the MCP layer — but instead of a dead end,
  // hand the agent a ready-to-paste minimal schema tailored to its hint,
  // and point at the zero-config `auto_schema` path. Either route makes the
  // immediate retry succeed. (Workstream D2.)
  if (!hasSchema && !hasSchemaId && !wantsAuto) {
    const example = suggestMinimalSchema(args.instructions)
    return validationError(
      [
        "talonic_extract needs to know what to pull out. Two ways to fix this in your next call:",
        "1) Pass a `schema`. Here is a minimal, valid one tailored to your request — paste it and edit the fields:",
        `   ${JSON.stringify(example)}`,
        "   Flat-map shorthand also works: { vendor_name: 'string', total_amount: 'number' } expands to the same JSON Schema.",
        "2) Or set `auto_schema:true` (open capture): omit the schema entirely and Talonic discovers the fields for you.",
      ].join("\n"),
    )
  }

  try {
    const params: ExtractParams & Pick<ExtractArgs, "include_provenance" | "idempotency_key"> = {}
    if (args.file_data !== undefined) {
      params.file = Buffer.from(args.file_data, "base64")
      if (args.filename !== undefined) params.filename = args.filename
    }
    if (args.file_path !== undefined) params.file_path = args.file_path
    if (args.file_url !== undefined) params.file_url = args.file_url
    if (args.document_id !== undefined) params.document_id = args.document_id
    // For auto_schema we deliberately send neither `schema` nor `schema_id`;
    // the Talonic API treats an absent schema as open-capture/auto-discovery.
    if (args.schema !== undefined) params.schema = args.schema
    if (args.schema_id !== undefined) params.schema_id = args.schema_id
    if (args.instructions !== undefined) params.instructions = args.instructions
    if (args.include_markdown !== undefined) params.include_markdown = args.include_markdown
    if (args.idempotency_key !== undefined) params.idempotency_key = args.idempotency_key
    if (args.include_provenance !== undefined) params.include_provenance = args.include_provenance

    const result = await talonic.extract(params)
    // The SDK exposes resetAt as a Date. In-memory MCP clients validate before JSON serialization.
    const wire = {
      ...result,
      rateLimit: result.rateLimit && {
        ...result.rateLimit,
        resetAt: result.rateLimit.resetAt.toISOString(),
      },
    }
    const parsed = extractResponse.safeParse(wire)
    if (!parsed.success) {
      if (["error", "failed", "ocr_failed", "extraction_failed"].includes(result.status)) {
        return validationError(
          `Extraction failed (${result.status}, request ${result.request_id ?? "unknown"}). Do not upload again automatically.`,
        )
      }
      return validationError(
        `Unexpected extraction response (request ${result.request_id ?? "unknown"}). Check document status before retrying. Do not upload again.`,
      )
    }
    if (parsed.data.status === "processing") {
      return jsonOk({
        ...wire,
        next_step:
          "Already accepted. Do not upload again. Poll talonic_get_document with document.id until completed. Stop on failure and report request_id. On completion, use talonic_get_extraction with latest_extraction_id or document.id if available. For a schema extraction, pass this request_id to read the stored result. Request include_provenance again for evidence. Otherwise open links.dashboard. Follow the next_step talonic_get_document returns before asking about this file.",
      })
    }
    return jsonOk({
      ...wire,
      next_step:
        "If data already answers the person's question, answer from it. " +
        // An id the caller passed can be a repeated upload, which the response does not reveal.
        (args.document_id
          ? "If talonic_get_document shows status duplicate for this id, do not limit talonic_ask to it. "
          : "") +
        askAboutDocument(parsed.data.document.id),
    })
  } catch (err) {
    if (
      err instanceof TalonicError &&
      err.status === 503 &&
      err.code === "idempotency_unavailable" &&
      args.idempotency_key
    ) {
      const guidance =
        "retryAfterSeconds" in err && typeof err.retryAfterSeconds === "number"
          ? `Wait ${err.retryAfterSeconds} seconds, then repeat the same request with the same idempotency_key.`
          : err.message
      return validationError(`503 idempotency_unavailable. ${guidance} Do not start a new upload.`)
    }
    if (err instanceof TalonicError && err.status === 409 && args.idempotency_key) {
      if (err.code === "idempotent_result_unavailable") {
        const id =
          "documentId" in err && typeof err.documentId === "string"
            ? err.documentId
            : args.document_id
        return validationError(
          `409 idempotent_result_unavailable. ${err.message} Do not upload again. To run a new extraction use ${id ? "document_id " + id : "the original document_id"} and a new idempotency_key.`,
        )
      }
      if (err.code === "idempotency_request_in_progress") {
        const delay =
          "retryAfterSeconds" in err && typeof err.retryAfterSeconds === "number"
            ? err.retryAfterSeconds
            : 2
        return validationError(
          `409 idempotency_request_in_progress. Wait ${delay} seconds, then repeat the same request with the same idempotency_key. Do not start a new upload.`,
        )
      }
      // Older SDKs report only a generic conflict for flat error bodies.
      if (err.code === "conflict")
        return validationError(
          "409 conflict. Check the original request before retrying. If still processing, wait for Retry-After and repeat only with the same idempotency_key.",
        )
    }
    return toolError(err)
  }
}

export function registerExtract(
  server: McpServer,
  getTalonic: () => Talonic,
  opts: { localFiles?: boolean } = {},
): void {
  const { file_path: _localOnly, ...hostedInputSchema } = inputSchema
  server.registerTool(
    "talonic_extract",
    {
      title: "Extract data",
      description: DESCRIPTION,
      inputSchema: opts.localFiles ? inputSchema : hostedInputSchema,
      outputSchema,
      annotations: {
        title: "Extract data",
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
      _meta: widgetToolMeta("extract"),
    },
    async (args) => handleExtract(getTalonic(), args as ExtractArgs, opts),
  )
}

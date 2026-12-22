import { z } from "zod"
import { READ, describe, write, type ToolGroup } from "./_groups.js"
import { apiJson, runTool } from "./_http.js"

/**
 * Agentic Data Ingest sources over `/v1/agentic-ingest/sources`: a named
 * source a person's agent keeps filled with data that has no connector of
 * its own (statements that arrive by mail, a download from a site only the
 * person can sign in to). Downstream it is one source with one table. Records
 * are written by key, so the same records sent twice change nothing.
 */

const source = z
  .string()
  .min(1)
  .max(200)
  .describe("The source's id or its name (case-insensitive), from talonic_agentic_sources")

const settings = {
  instructions: z
    .string()
    .max(4000)
    .optional()
    .describe(
      "How this source is filled, in plain words: where the data comes from, how it is read, how often",
    ),
  key_columns: z
    .array(z.string().min(1).max(120))
    .max(5)
    .optional()
    .describe(
      "Columns that say which row a record is (an id, a reference). Left out, the whole record is its key",
    ),
  remind_every_days: z
    .number()
    .int()
    .min(1)
    .max(90)
    .nullable()
    .optional()
    .describe(
      "Remind the owner after this many days without new data, for work only a person can do; null switches it off",
    ),
  reminder_note: z
    .string()
    .max(500)
    .optional()
    .describe("What the reminder asks the person to do, in one sentence"),
}

const LIST = describe({
  what: "List the Agentic Data Ingest sources the connected person may see: per source how it is filled (instructions), its key columns, its reminder and whether it is `due` (nothing new for the reminder's span), and its one table (rows, columns, when last written). Pass `source` for one.",
  use: "before adding records, or when the person asks whether a source is up to date. A source in `sources_due` of talonic_thread_open_asks is one of these.",
  not: "connected systems such as Gmail or Drive (talonic_sources_connections); reading the rows (talonic_ask, or the table tools).",
  args: "`source` (optional): an id or a name.",
  returns:
    "{ data[] } or one source { id, name, instructions, key_columns, reminder, due, table { id, row_count, columns, last_written_at }, destination_id }.",
})

const CREATE = describe({
  what: "Create a named Agentic Data Ingest source with its own table, plus a destination of the same name so a process can deliver straight into it. Downstream it is one source with one table, like any other. Private to the person until they share it.",
  use: "the person asks to keep some data in Talonic that has no connector (card statements, a bank export, records from another tool). Call only when they asked for it.",
  not: "connecting a system that has a connector (talonic_integrations_connectors).",
  args: "`name` (required), `instructions`, `key_columns`, `remind_every_days`, `reminder_note`.",
  returns:
    "the source. 400 when the workspace already has a source or table of that name; 403 when the person may not bring data in.",
})

const UPDATE = describe({
  what: "Change an Agentic Data Ingest source: its name (renames its table and destination too), how it is filled, its key columns or its reminder. Only what is passed changes.",
  use: "the person asks to rename a source, change how often they are reminded, or record how it is filled.",
  not: "adding data (talonic_agentic_sources_add_records).",
  args: "`source` (required), then any of `name`, `instructions`, `key_columns`, `remind_every_days` (null = off), `reminder_note`.",
  returns: "the source. 403 for a person who is not its author, a manager of it or an admin.",
})

const ADD = describe({
  what: "Write records into an Agentic Data Ingest source. A record whose key columns match a stored row updates it; any other is added; records already there change nothing, so sending an overlapping export again is safe. New columns are added as they appear.",
  use: "after reading data for the source (a downloaded CSV, a statement), to hand the rows in. Send flat objects with stable column names; amounts as numbers, dates as ISO-8601 (YYYY-MM-DD).",
  not: "documents to be read and extracted (talonic_request_upload).",
  args: "`source` (required), `records` (1-5000 flat objects).",
  returns:
    "{ inserted, updated, unchanged, skipped { missing_key, repeated_in_call, not_a_record }, columns_added, columns_refused, row_count }.",
})

export const agenticSourcesGroup: ToolGroup = {
  key: "agentic_sources",
  label: "Agentic Data Ingest",
  docsSlug: "agentic-sources-tools",
  probe: { path: "/v1/agentic-ingest/sources" },
  tools: [
    {
      name: "talonic_agentic_sources",
      title: "Agentic Data Ingest sources",
      description: LIST,
      route: "GET /v1/agentic-ingest/sources",
      inputSchema: { source: source.optional() },
      annotations: READ,
      handler: (ctx, args) => {
        const one = typeof args["source"] === "string" && args["source"].trim()
        return runTool(() =>
          apiJson(
            ctx.getToken,
            ctx.baseUrl,
            "GET",
            one
              ? `/v1/agentic-ingest/sources/${encodeURIComponent(one)}`
              : "/v1/agentic-ingest/sources",
          ),
        )
      },
    },
    {
      name: "talonic_agentic_sources_create",
      title: "Create an Agentic Data Ingest source",
      description: CREATE,
      route: "POST /v1/agentic-ingest/sources",
      inputSchema: {
        name: z.string().min(1).max(120).describe("The source's name, in the person's words"),
        ...settings,
      },
      annotations: write(false),
      body: "rest",
    },
    {
      name: "talonic_agentic_sources_update",
      title: "Change an Agentic Data Ingest source",
      description: UPDATE,
      route: "PATCH /v1/agentic-ingest/sources/{source}",
      inputSchema: {
        source,
        name: z.string().min(1).max(120).optional().describe("A new name"),
        ...settings,
      },
      annotations: write(true),
      body: "rest",
    },
    {
      name: "talonic_agentic_sources_add_records",
      title: "Add records to an Agentic Data Ingest source",
      description: ADD,
      route: "POST /v1/agentic-ingest/sources/{source}/records",
      inputSchema: {
        source,
        records: z
          .array(z.record(z.string(), z.unknown()))
          .min(1)
          .max(5000)
          .describe("Flat objects, one per row"),
      },
      annotations: write(true),
      body: ["records"],
    },
  ],
}

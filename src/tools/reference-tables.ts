import { z } from "zod"
import { zUuid } from "./_shared.js"
import { READ, REFUSALS, write, type RouteTool } from "./_route-tools.js"

/**
 * Reference table tools: the workspace's own tables of records (a price list,
 * a ledger export, a list of partners), sent as rows and read back. A table
 * whose column headers are the names of the workspace's fields is read as
 * those fields, and its values confirm it. All hit `/v1/reference-data`.
 */

const tableId = zUuid().describe(
  "The table, from talonic_reference_tables_list or the create answer.",
)

const TABLE_SHAPE =
  "{ id, kind: 'reference_table', name, source_type, status: importing | ready | failed, error, row_count, columns, created_at, links }"

export const REFERENCE_TABLE_TOOLS: readonly RouteTool[] = [
  {
    name: "talonic_reference_tables_list",
    title: "Reference tables",
    description: [
      "The workspace's reference tables, newest first: name, how each arrived, its status (importing, ready, failed), row count and columns.",
      `RETURNS: { data: [${TABLE_SHAPE}] }.`,
    ].join("\n"),
    route: "GET /v1/reference-data",
    input: {},
    annotations: READ,
  },
  {
    name: "talonic_reference_tables_create",
    title: "Create a reference table",
    description: [
      "Keep a table of records the user handed you (rows of a price list, a ledger, a partner list) as a reference table of the workspace.",
      "A small table (up to 1,000 rows by default) is written before the answer (status ready). A larger table answers at once with status importing: poll talonic_reference_tables_get until it is ready, or failed (then `error` says why and no rows were kept).",
      "A column whose name is exactly the name of a field the workspace already has is read as that field. To say what a column is outright, give `columns` with `{ name, concept }`, the concept being a field name from talonic_list_fields.",
      `RETURNS: ${TABLE_SHAPE}.`,
      REFUSALS,
    ].join("\n"),
    route: "POST /v1/reference-data",
    input: {
      name: z
        .string()
        .min(1)
        .max(200)
        .regex(/\S/, "a name needs a visible character")
        .describe("Table name."),
      data: z
        .array(z.record(z.string(), z.unknown()))
        .min(1)
        .describe("Rows, each an object of column name to value."),
      columns: z
        .array(
          z.union([
            z.string().min(1),
            z.object({
              name: z.string().min(1),
              concept: z.string().min(1).optional(),
            }),
          ]),
        )
        .optional()
        .describe("Columns in order; an object can state the field a column is."),
    },
    body: ["name", "data", "columns"],
    annotations: write(false),
  },
  {
    name: "talonic_reference_tables_get",
    title: "Reference table",
    description: [
      "One reference table and where its import stands: status importing, ready (every row readable) or failed, with `error` saying why.",
      `RETURNS: ${TABLE_SHAPE}.`,
    ].join("\n"),
    route: "GET /v1/reference-data/{table_id}",
    input: { table_id: tableId },
    annotations: READ,
  },
  {
    name: "talonic_reference_tables_rows",
    title: "Reference table rows",
    description: [
      "Rows of one reference table, page by page (limit up to 500).",
      "RETURNS: { data: [{ id, ...columns }], pagination: { page, limit, total } }.",
    ].join("\n"),
    route: "GET /v1/reference-data/{table_id}/rows",
    input: {
      table_id: tableId,
      page: z.number().int().min(1).optional().describe("Page, from 1."),
      limit: z.number().int().min(1).max(500).optional().describe("Rows per page, default 100."),
    },
    query: ["page", "limit"],
    annotations: READ,
  },
]

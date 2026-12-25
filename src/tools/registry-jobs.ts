import { compare, value, type RecordRow } from "../record-comparison.js"
import { createHash } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { apiJson, runTool } from "./_http.js"
import { tableDiscovery } from "../table-discovery.js"

export { compare, type RecordRow } from "../record-comparison.js"
export type Table = {
  id: string
  name: string
  columns: string[]
  status: string
  row_count: number
  source_type: string
  updated_at?: string | undefined
}
export interface Registry {
  sample?: string
  /** The sample is served over HTTP, so results must not call it offline. */
  hosted?: boolean
  scenario?: "approvals"
  inventory: (view?: "tables") => Promise<{ tables: Table[]; access: unknown; sources: unknown }>
  table: (id: string) => Promise<Table>
  read: (table: Table) => Promise<RecordRow[]>
  documents: (q: string) => Promise<unknown>
  history?: (
    person?: string,
  ) => Promise<{ sees: string; connections: Record<string, unknown>[]; total: number }>
  validate?: (content: unknown) => Promise<{ valid: boolean; violations?: unknown }>
}
const fingerprint = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex")
const metadata = z
  .object({
    id: z.string(),
    name: z.string(),
    columns: z.array(z.object({ name: z.string() })),
    status: z.string(),
    row_count: z.number().int().nonnegative(),
    source_type: z.string(),
    updated_at: z.string().optional(),
  })
  .transform((t) => ({ ...t, columns: t.columns.map((c) => c.name) }))
const pageSchema = z.object({
  row_format: z.literal("nested"),
  data: z.array(
    z.object({ id: z.string().uuid(), cells: z.record(z.string(), z.unknown()) }).strict(),
  ),
  pagination: z.object({ total: z.number(), page: z.number(), limit: z.number() }),
})
const limit = 500
const maximum = 2000
export function workspaceRegistry(
  token: () => string,
  base: string | undefined,
  thread: boolean,
  integrations: boolean,
): Registry {
  const getTable = async (id: string) => {
    const t = metadata.parse(
      await apiJson(token, base, "GET", `/v1/reference-data/${encodeURIComponent(id)}`),
    )
    if (t.id !== id) throw Error("Table identity changed.")
    return t
  }
  return {
    inventory: async (view) => {
      const access = await apiJson(token, base, "GET", "/v1/capabilities")
      const tables = z
        .object({ data: z.array(metadata) })
        .parse(await apiJson(token, base, "GET", "/v1/reference-data")).data
      const sources =
        integrations && view !== "tables"
          ? await apiJson(token, base, "GET", "/v1/sources/connections")
          : null
      return { tables, access, sources }
    },
    table: getTable,
    async read(t) {
      if (t.row_count > maximum) throw Error("Use up to 2000 rows per table.")
      if (!t.updated_at) throw Error("Cannot verify table freshness. Refresh the table metadata.")
      const seen = new Set<string>()
      const rows: RecordRow[] = []
      for (let page = 1; page === 1 || rows.length < t.row_count; page++) {
        // A sparse source id can be absent from the schema. Older APIs ignore
        // row_format, so check the page marker before trusting any citation.
        const parsed = pageSchema.safeParse(
          await apiJson(token, base, "GET", `/v1/reference-data/${encodeURIComponent(t.id)}/rows`, {
            params: { page, limit, row_format: "nested" },
          }),
        )
        if (!parsed.success)
          throw Error(
            "Cannot verify source row IDs. Check that the API supports row_format=nested on every page.",
          )
        const result = parsed.data
        const p = result.pagination
        if (
          p.page !== page ||
          p.limit !== limit ||
          p.total !== t.row_count ||
          result.data.length !== Math.min(limit, t.row_count - rows.length)
        )
          throw Error("Table changed or incomplete page. Retry the whole check.")
        for (const { id, cells } of result.data) {
          if (seen.has(id)) throw Error("Repeated source row ID.")
          seen.add(id)
          rows.push({ id, cells })
        }
      }
      return rows
    },
    documents: (q) => apiJson(token, base, "GET", "/v1/search", { params: { q, limit: 10 } }),
    ...(thread
      ? {
          history: (person?: string) =>
            apiJson<{ sees: string; connections: Record<string, unknown>[]; total: number }>(
              token,
              base,
              "GET",
              "/v1/connections/assistants",
              { params: { person } },
            ),
        }
      : {}),
    validate: (content) =>
      apiJson(token, base, "POST", "/v1/apps/manifest/validate", { body: { content } }),
  }
}

const field = z.string().min(1).max(256)
const key = z.object({ table_id: field, key: field, amount: field.optional() }).strict()
const pair = {
  left: key.describe("First table ID, key column and optional decimal amount column."),
  right: key.describe(
    "Second table ID and corresponding columns. Use the same units on both sides.",
  ),
}
type Side = z.infer<typeof key>
function draft(name: string, left: Side, right: Side) {
  return {
    name,
    display_name: name,
    version: "1.0.0",
    mode: "external",
    logic: { kind: "external", decisionSlaSeconds: 300, leaseSeconds: 60, allowUnevidenced: false },
    input_bindings: [left, right].map((s, i) => ({
      alias: i ? "right" : "left",
      source: { kind: "reference_table", referenceDataId: s.table_id },
      select: { fields: [s.key, ...(s.amount ? [s.amount] : [])] },
    })),
    output_contract: {
      type: "object",
      properties: {
        counts: { type: "object" },
        evidence: { type: "array", items: { type: "object" } },
      },
      required: ["counts", "evidence"],
    },
    acts: [],
    thresholds: {},
    triggers: { manual: true, api: true },
    fallback: "none",
    credit_cost: 0,
  }
}

async function tables(registry: Registry, left: Side, right: Side) {
  if (left.table_id === right.table_id || !!left.amount !== !!right.amount)
    throw Error("Choose distinct tables and specify amount on both or neither.")
  return Promise.all(
    [left, right].map(async (s) => {
      const t = await registry.table(s.table_id)
      if (t.status !== "ready") throw Error("Table not ready. No conclusion can be drawn.")
      if (t.row_count > maximum) throw Error("Use up to 2000 rows per table.")
      if (!t.columns.includes(s.key) || (s.amount && !t.columns.includes(s.amount)))
        throw Error("Unknown column. Refresh the inventory.")
      return t
    }),
  )
}

// Recheck all selected tables together after the last remote read. Otherwise
// the first one can change while we wait for the other table or documents.
async function assertCurrent(registry: Registry, selected: Table[]) {
  if (registry.sample) return
  await Promise.all(
    selected.map(async (t) => {
      if (fingerprint(await registry.table(t.id)) !== fingerprint(t))
        throw Error("Table changed. Retry the whole check.")
    }),
  )
}

function recipe(registry: Registry, left: Side, right: Side) {
  return {
    version: 1,
    ...(registry.scenario ? { scenario: registry.scenario } : {}),
    mode: registry.sample ? "sample" : "workspace",
    left,
    right,
  }
}

async function reconcile(registry: Registry, left: Side, right: Side) {
  const [a, b] = await tables(registry, left, right)
  const result = compare(left, right, await registry.read(a!), await registry.read(b!))
  await assertCurrent(registry, [a!, b!])
  const matched = result.counts.matched ?? 0
  return {
    ...result,
    status:
      result.evidence.length === 0
        ? "empty"
        : matched === result.evidence.length
          ? "matched"
          : "review",
    recipe: recipe(registry, left, right),
  }
}

// Only declarative selectors are accepted. A recipe cannot choose a host,
// supply credentials, install an app or execute arbitrary tool names.
export async function runRecipe(registry: Registry, raw: unknown) {
  const side = key.extend({ table_id: registry.sample ? field : z.string().uuid() })
  const { left, right } = z
    .object({
      version: z.literal(1),
      ...(registry.scenario ? { scenario: z.literal(registry.scenario) } : {}),
      mode: z.literal(registry.sample ? "sample" : "workspace"),
      left: side,
      right: side,
    })
    .strict()
    .parse(raw)
  const result = await reconcile(registry, left, right)
  return {
    ...result,
    synthetic: !!registry.sample,
    snapshot: registry.sample,
    checked_at: new Date().toISOString(),
    digest: fingerprint([[left, right], result.evidence]),
  }
}

export function registerRegistryJobs(
  server: McpServer,
  registry: Registry,
  examples: readonly { name: string; arguments: object }[] = [],
) {
  const synthetic = !!registry.sample
  // Tools-only clients can use an example without reading MCP resources.
  // JSON Schema examples are annotations, never defaults for a missing input.
  function inputs<T extends z.ZodRawShape>(name: string, shape: T) {
    const schema = z.object(shape)
    const example = synthetic && examples.find((job) => job.name === name)
    return example ? schema.meta({ examples: [example.arguments] }) : schema
  }
  const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  const action = (fn: () => Promise<Record<string, unknown>>) =>
    runTool(async () => ({
      ...(await fn()),
      synthetic,
      ...(synthetic
        ? {
            snapshot: registry.sample,
            scope: registry.hosted
              ? "Synthetic demonstration only."
              : "Offline synthetic demonstration only.",
          }
        : {}),
    }))
  const tableId = synthetic ? field : z.string().uuid()
  const side = key.extend({ table_id: tableId })
  const input = {
    left: side.describe(pair.left.description!),
    right: side.describe(pair.right.description!),
  }
  async function rows(t: Table) {
    if (t.row_count > maximum)
      throw Error("More than 2000 rows. Narrow the source before running this check.")
    return registry.read(t)
  }
  const paging = {
    offset: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Evidence offset. Supply the returned digest when continuing."),
    digest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional()
      .describe("Previous result fingerprint for this exact query."),
  }
  function page(data: unknown[], binding: unknown, offset = 0, digest?: string) {
    const hash = fingerprint([binding, data])
    if ((offset && !digest) || (digest && digest !== hash) || offset > data.length)
      throw Error("Missing or changed result fingerprint. Restart at offset zero.")
    return {
      digest: hash,
      total: data.length,
      evidence: data.slice(offset, offset + 25),
      next: offset + 25 < data.length ? offset + 25 : null,
    }
  }
  server.registerTool(
    "talonic_discover_data",
    {
      title: "Discover connected data and permissions",
      description:
        (synthetic
          ? "USE WHEN finding synthetic tables, columns and keys for a sample lookup. NOT FOR checking workspace access."
          : "USE WHEN starting schema discovery. Use {} for full table metadata, sources, app availability and credential scopes. Null sources means connection inventory unavailable. Access to metadata does not prove access to records. NOT FOR granting permissions.") +
        ' For a short list use {"view":"tables"}. Add match to find names or table_id to page through column names. Continue with next as offset and the same digest until next is null.',
      annotations,
      inputSchema: inputs("talonic_discover_data", {
        view: z
          .enum(["tables"])
          .optional()
          .describe(
            "Short table summaries with up to six column names. Omitting all arguments returns the full inventory.",
          ),
        match: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .optional()
          .describe(
            "Tables view only. Case-insensitive substring in a table or column name. With table_id, match column names only.",
          ),
        table_id: tableId
          .optional()
          .describe(
            "Tables view only. Choose a visible ID to page through column names instead of table summaries.",
          ),
        ...paging,
      }),
    },
    async ({ view, ...options }) =>
      action(async () => {
        if (!view) {
          if (Object.values(options).some((x) => x !== undefined))
            throw Error('Use view "tables" with match, table_id, offset or digest.')
          return { ...(await registry.inventory()) }
        }
        const { tables, access } = await registry.inventory(view)
        const scope = registry.sample
          ? "sample:" + registry.sample
          : "workspace:" + z.object({ workspace_id: z.string().min(1) }).parse(access).workspace_id
        // Older platforms list no scopes. Then the platform itself refuses what is not allowed.
        const scopes = z.object({ scopes: z.array(z.string()) }).safeParse(access)
        const mayAddFiles =
          !scopes.success || scopes.data.scopes.some((s) => s === "extract" || s === "runs:write")
        return tableDiscovery(tables, scope, options, mayAddFiles)
      }),
  )
  server.registerTool(
    "talonic_reconcile_records",
    {
      title: "Reconcile records across systems",
      description: synthetic
        ? registry.scenario === "approvals"
          ? "USE WHEN comparing synthetic invoice amounts against approvals in GBP net. Cite both row IDs for differences. Continue with next as offset and the same digest. Count totals once. NOT FOR confirming payment."
          : "USE WHEN matching synthetic jobs and issues by ID. Continue with next as offset and the same digest. Count totals once. NOT FOR comparing amounts. Use --sample-approvals for invoice review."
        : "USE WHEN checking for missing or duplicate join keys before combining two ready tables. Test an exact one-to-one match, optionally comparing decimal amounts in the same unit. Up to 2000 rows per table. Reports missing keys, duplicates, differences and row IDs. Counts cover all pages once. Save recipe to rerun with talonic-mcp --check file.json. Empty evidence is never a match. Separate reads, no atomic snapshot. NOT FOR many-to-many totals.",
      annotations,
      inputSchema: inputs("talonic_reconcile_records", { ...input, ...paging }),
    },
    async ({ left, right, offset, digest }) =>
      action(async () => {
        const result = await reconcile(registry, left, right)
        return {
          left,
          right,
          counts: result.counts,
          comparison: result.comparison,
          status: result.status,
          recipe: result.recipe,
          ...page(result.evidence, [left, right], offset, digest),
        }
      }),
  )
  server.registerTool(
    "talonic_build_app_draft",
    {
      title: "Build a reusable reconciliation app draft",
      description: synthetic
        ? "USE WHEN drafting a reusable check from two synthetic tables. The draft needs a separate worker. NOT FOR validating or installing an app."
        : "USE WHEN turning two table bindings into a reusable external-mode app manifest and a check for its decision worker. Validates the manifest in a connected workspace. Save recipe to rerun the comparison with talonic-mcp --check file.json. NOT FOR installing, publishing, enabling or running an app. Requires a separate worker.",
      annotations,
      inputSchema: inputs("talonic_build_app_draft", {
        ...input,
        name: z
          .string()
          .regex(/^[a-z][a-z0-9-]{1,62}[a-z0-9]$/)
          .describe("Stable lowercase app slug."),
      }),
    },
    async ({ name, left, right }) =>
      action(async () => {
        const selected = await tables(registry, left, right)
        const content = draft(name, left, right)
        const validation = registry.validate ? await registry.validate(content) : null
        if (validation && !validation.valid)
          throw Error("App manifest rejected: " + JSON.stringify(validation.violations))
        await assertCurrent(registry, selected)
        return {
          content,
          validated: validation?.valid === true,
          saved: false,
          recipe: recipe(registry, left, right),
          worker: {
            tool: "talonic_reconcile_records",
            arguments: { left, right },
            instructions:
              "Recheck access, read all evidence pages using the same digest, include counts once. Stop on any error or missing evidence. Review exceptions before acting.",
          },
          next: "Connect an external decision worker and review the draft before saving. No app was installed.",
        }
      }),
  )
  if (registry.history)
    server.registerTool(
      "talonic_monitor_mcp",
      {
        title: "Monitor MCP connections and access",
        description: synthetic
          ? "USE WHEN inspecting simulated MCP requests by state. Try failed to find a sample failure. NOT FOR diagnosing a live connection."
          : "USE WHEN reviewing visible assistant requests, failed connections, revocations and idle clients. Visibility may be own only. This is authenticated request history, not a live health probe or a grant list. NOT FOR revoking access.",
        annotations,
        inputSchema: inputs("talonic_monitor_mcp", {
          person: z.string().uuid().optional().describe("Optional member ID."),
          state: z
            .enum(["active", "idle", "failed", "revoked"])
            .optional()
            .describe("Restrict results to one activity state."),
        }),
      },
      async ({ person, state }) =>
        action(async () => {
          const history = await registry.history!(person)
          const connections = history.connections.filter((c) => !state || c.state === state)
          return {
            sees: history.sees,
            visible_total: history.total,
            connections,
            returned: connections.length,
            coverage: "Recorded requests only. No live connectivity test.",
          }
        }),
    )
  server.registerTool(
    "talonic_search_across_sources",
    {
      title: "Search tables and documents together",
      description: synthetic
        ? "USE WHEN finding a reference in synthetic tables and a derived note. Continue with next as offset and the same digest. NOT FOR independent document evidence."
        : "USE WHEN finding the same literal term in selected tables and documents. Returns row and column evidence plus document candidates. Up to three tables of 2000 rows each. NOT FOR claiming exhaustive absence or treating a keyword match as proof.",
      annotations,
      inputSchema: inputs("talonic_search_across_sources", {
        query: z.string().trim().min(1).max(128).describe("One identifier or short keyword."),
        table_ids: z.array(tableId).min(1).max(3).describe("Table IDs from talonic_discover_data."),
        ...paging,
      }),
    },
    async ({ query, table_ids, offset, digest }) =>
      action(async () => {
        const matches = []
        const selected: Table[] = []
        for (const id of new Set(table_ids)) {
          const t = await registry.table(id)
          if (t.status !== "ready") throw Error("A selected table is not ready.")
          selected.push(t)
          for (const row of await rows(t)) {
            const columns = t.columns.filter((c) =>
              value(row, c)?.toLowerCase().includes(query.toLowerCase()),
            )
            if (columns.length)
              matches.push({
                table_id: id,
                row_id: row.id,
                fields: Object.fromEntries(columns.map((c) => [c, row.cells[c]])),
              })
          }
        }
        const documents = await registry.documents(query)
        await assertCurrent(registry, selected)
        return {
          query,
          table_ids,
          documents,
          coverage:
            "Selected table cells and up to ten document search candidates per category. Verify each citation.",
          ...page(matches, [query, table_ids, documents], offset, digest),
        }
      }),
  )
}

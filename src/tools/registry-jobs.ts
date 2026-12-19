import { amountTotals } from "./amount-totals.js"
import { createHash } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { apiJson, runTool } from "./_http.js"

export type RecordRow = { id: string; cells: Record<string, unknown> }
export type Table = {
  id: string
  name: string
  columns: string[]
  status: string
  row_count: number
  source_type: string
}
export interface Registry {
  sample?: string
  scenario?: "approvals"
  inventory: () => Promise<{ tables: Table[]; access: unknown; sources: unknown }>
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
  data: z.array(z.record(z.string(), z.unknown())),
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
    inventory: async () => {
      const access = await apiJson(token, base, "GET", "/v1/capabilities")
      const tables = z
        .object({ data: z.array(metadata) })
        .parse(await apiJson(token, base, "GET", "/v1/reference-data")).data
      const sources = integrations
        ? await apiJson(token, base, "GET", "/v1/sources/connections")
        : null
      return { tables, access, sources }
    },
    table: getTable,
    async read(t) {
      if (t.columns.includes("id"))
        throw Error("A source column named id masks row evidence. Rename it before checking.")
      const seen = new Set<string>()
      const rows: RecordRow[] = []
      for (let page = 1; page === 1 || rows.length < t.row_count; page++) {
        const result = pageSchema.parse(
          await apiJson(token, base, "GET", `/v1/reference-data/${encodeURIComponent(t.id)}/rows`, {
            params: { page, limit },
          }),
        )
        const p = result.pagination
        if (
          p.page !== page ||
          p.limit !== limit ||
          p.total !== t.row_count ||
          result.data.length !== Math.min(limit, t.row_count - rows.length)
        )
          throw Error("Table changed or incomplete page. Retry the whole check.")
        for (const { id, ...cells } of result.data) {
          if (typeof id !== "string" || !id || seen.has(id))
            throw Error("Missing or repeated source row ID.")
          seen.add(id)
          rows.push({ id, cells })
        }
      }
      if (fingerprint(await getTable(t.id)) !== fingerprint(t))
        throw Error("Table changed. Retry the whole check.")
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
function value(row: RecordRow, column: string) {
  const v = Object.hasOwn(row.cells, column) ? row.cells[column] : null
  if (typeof v === "number" && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER))
    throw Error("Unsafe numeric value. Import it as text.")
  if (typeof v !== "string" && typeof v !== "number") return null
  return String(v).trim() ? String(v) : null
}
function decimal(s: string | null) {
  if (!s || !/^[-+]?\d+(\.\d+)?$/.test(s)) return null
  const [whole, fraction] = s.replace(/^[-+]/, "").split(".")
  const tail = fraction?.replace(/0+$/, "")
  const n = whole!.replace(/^0+(?=\d)/, "") + (tail ? "." + tail : "")
  return n === "0" || !s.startsWith("-") ? n : "-" + n
}
export function compare(left: Side, right: Side, a: RecordRow[], b: RecordRow[]) {
  const groups = new Map<string, { left: RecordRow[]; right: RecordRow[] }>()
  const missing: { side: string; row_id: string }[] = []
  function index(rows: RecordRow[], side: "left" | "right", column: string) {
    for (const row of rows) {
      const k = value(row, column)
      if (k === null) {
        missing.push({ side, row_id: row.id })
        continue
      }
      const group = groups.get(k) ?? { left: [], right: [] }
      group[side].push(row)
      groups.set(k, group)
    }
  }
  index(a, "left", left.key)
  index(b, "right", right.key)
  const evidence = Array.from(groups, ([k, g]) => {
    const l = left.amount ? decimal(g.left[0] ? value(g.left[0], left.amount) : null) : null
    const r = right.amount ? decimal(g.right[0] ? value(g.right[0], right.amount) : null) : null
    const state =
      g.left.length > 1 || g.right.length > 1
        ? "duplicate"
        : !g.left.length
          ? "right_only"
          : !g.right.length
            ? "left_only"
            : !left.amount
              ? "matched"
              : l === null || r === null
                ? "invalid_amount"
                : l !== r
                  ? "different_amount"
                  : "matched"
    return {
      key: k,
      state,
      left: g.left.map((x) => x.id),
      right: g.right.map((x) => x.id),
      ...(left.amount && g.left.length === 1 && g.right.length === 1 ? { amounts: [l, r] } : {}),
    }
  })
  const counts: Record<string, number> = { missing_key: missing.length }
  for (const row of evidence) counts[row.state] = (counts[row.state] ?? 0) + 1
  const paired = (counts.matched ?? 0) + (counts.different_amount ?? 0)
  const complete = paired > 0 && paired === a.length && paired === b.length
  const comparison = {
    left_records: a.length,
    right_records: b.length,
    basis: left.amount ? "key_and_amount" : "key_only",
    complete_one_to_one: complete,
    ...(left.amount && right.amount
      ? {
          amounts: {
            order: ["left", "right"],
            left_column: left.amount,
            right_column: right.amount,
            totals: amountTotals(evidence, complete),
            interpretation:
              "Totals require a valid one-to-one pairing and decimals up to 256 characters. Equal totals can hide row differences. Verify units before use.",
          },
        }
      : {}),
  }
  return {
    counts,
    comparison,
    evidence: [...missing.map((m) => ({ ...m, state: "missing_key" })), ...evidence],
  }
}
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
      if (t.row_count > maximum || t.columns.includes("id"))
        throw Error(
          "Use up to 2000 rows with no source column named id so row evidence is available.",
        )
      if (!t.columns.includes(s.key) || (s.amount && !t.columns.includes(s.amount)))
        throw Error("Unknown column. Refresh the inventory.")
      return t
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
        ? { snapshot: registry.sample, scope: "Offline synthetic demonstration only." }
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
      description: synthetic
        ? "USE WHEN finding synthetic tables, columns and keys for a sample lookup. NOT FOR checking workspace access."
        : "USE WHEN mapping accessible tables, columns, sources, app availability and credential scopes before a lookup. Null sources means connection inventory unavailable. Access to metadata does not prove access to records. NOT FOR granting permissions.",
      annotations,
      inputSchema: inputs("talonic_discover_data", {}),
    },
    async () => action(async () => ({ ...(await registry.inventory()) })),
  )
  server.registerTool(
    "talonic_reconcile_records",
    {
      title: "Reconcile records across systems",
      description: synthetic
        ? registry.scenario === "approvals"
          ? "USE WHEN comparing synthetic invoice amounts against approvals in GBP net. Cite both row IDs for differences. Continue with next as offset and the same digest. Count totals once. NOT FOR confirming payment."
          : "USE WHEN matching synthetic jobs and issues by ID. Continue with next as offset and the same digest. Count totals once. NOT FOR comparing amounts. Use --sample-approvals for invoice review."
        : "USE WHEN comparing two ready tables by an exact one-to-one key, optionally comparing decimal amounts in the same unit. Up to 2000 rows per table. Reports missing keys, duplicates, differences and row IDs. Counts cover all pages once. Save recipe to rerun with talonic-mcp --check file.json. Empty evidence is never a match. Separate reads, no atomic snapshot. NOT FOR many-to-many totals.",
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
        await tables(registry, left, right)
        const content = draft(name, left, right)
        const validation = registry.validate ? await registry.validate(content) : null
        if (validation && !validation.valid)
          throw Error("App manifest rejected: " + JSON.stringify(validation.violations))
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
        for (const id of new Set(table_ids)) {
          const t = await registry.table(id)
          if (t.status !== "ready") throw Error("A selected table is not ready.")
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

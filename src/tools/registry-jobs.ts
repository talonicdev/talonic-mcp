import { createHash } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { inspector, fullCheck, type Inspect } from "./registry-inspect.js"
import { apiJson, runTool } from "./_http.js"
import { ApiHttpError } from "./_shared.js"

export type RecordRow = { id: string; cells: Record<string, unknown> }
export type Table = {
  id: string
  name: string
  columns: string[]
  status: string
  check_version?: number
  row_count: number
  source_type: string
}
export interface Registry {
  inspect?: Inspect
  sample?: string
  scenario?: "approvals"
  inventory: () => Promise<{
    tables: Table[]
    access: unknown
    sources: unknown
    table_access?: "member_required" | "unavailable"
    table_guidance?: string
    source_access?: "unavailable" | "not_requested"
    source_guidance?: string
  }>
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
    verified_concepts: z.array(z.object({ column: z.string(), concept: z.string() })).optional(),
    check_version: z.number().optional(),
    updated_at: z.string().nullable().optional(),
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
    if (t.id !== id.toLowerCase()) throw Error("Table identity changed.")
    return t
  }
  return {
    inspect: inspector(token, base),
    inventory: async () => {
      const access = await apiJson(token, base, "GET", "/v1/capabilities")
      // Each catalog has its own permissions. Never downgrade a session failure
      // or a malformed response into an empty inventory.
      const unavailable = (error: unknown) => {
        if (error instanceof ApiHttpError && [403, 404].includes(error.status)) return null
        throw error
      }
      const listing = await apiJson(token, base, "GET", "/v1/reference-data")
        .then((result) =>
          z.object({ data: z.array(metadata), table_access: z.string().optional() }).parse(result),
        )
        .catch(unavailable)
      const sources = integrations
        ? await apiJson(token, base, "GET", "/v1/sources/connections").catch(unavailable)
        : null
      const inventory = {
        tables: listing?.data ?? [],
        access,
        sources,
        ...(sources === null
          ? {
              source_access: integrations ? ("unavailable" as const) : ("not_requested" as const),
              source_guidance:
                "Connection coverage is unknown. Use other authorized data and disclose this gap.",
            }
          : {}),
      }
      if (!listing || listing.table_access === "unavailable") {
        return {
          ...inventory,
          table_access: "unavailable" as const,
          table_guidance:
            "Table inventory unavailable for this request. Continue with any other authorized sources. Table coverage is unknown.",
        }
      }
      if (listing.table_access === "member_required") {
        return {
          ...inventory,
          tables: [],
          table_access: "member_required" as const,
          table_guidance:
            "Table access requires an active workspace member. Ask the person to sign in through Talonic, then retry discovery. Never request a key in chat.",
        }
      }
      if (!listing.data.length) {
        return {
          ...inventory,
          table_guidance:
            "No reference tables are visible to this reader. The workspace may still contain data. Continue with any other authorized sources.",
        }
      }
      return inventory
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
const key = z
  .object({ table_id: field, key: field, amount: field.optional(), unit: field.optional() })
  .strict()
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
function compare(left: Side, right: Side, a: RecordRow[], b: RecordRow[]) {
  const groups = new Map<string, { left: RecordRow[]; right: RecordRow[] }>()
  const missing: { side: string; row_id: string }[] = []
  function index(rows: RecordRow[], side: "left" | "right", column: string) {
    for (const row of rows) {
      const raw = row.cells[column]
      const k = typeof raw === "number" && !Number.isSafeInteger(raw) ? null : value(row, column)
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
  const variants = new Map<string, { id: number; left: number; right: number }>()
  for (const [k, g] of groups) {
    const folded = k.trim().toLowerCase()
    const bucket = variants.get(folded) ?? { id: variants.size + 1, left: 0, right: 0 }
    if (g.left.length) bucket.left++
    if (g.right.length) bucket.right++
    variants.set(folded, bucket)
  }
  const evidence = Array.from(groups, ([k, g]) => {
    const bucket = variants.get(k.trim().toLowerCase())!
    const possible =
      (g.left.length > 0 && bucket.right > Number(g.right.length > 0)) ||
      (g.right.length > 0 && bucket.left > Number(g.left.length > 0))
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
      state:
        possible && (state === "left_only" || state === "right_only") ? "possible_match" : state,
      ...(possible ? { possible_match_group: bucket.id } : {}),
      left: g.left.map((x) => x.id),
      right: g.right.map((x) => x.id),
      ...(left.amount && g.left.length === 1 && g.right.length === 1 ? { amounts: [l, r] } : {}),
    }
  })
  const counts: Record<string, number> = { missing_key: missing.length }
  for (const row of evidence) counts[row.state] = (counts[row.state] ?? 0) + 1
  return {
    counts,
    key_review: {
      missing: missing.length,
      possible_groups: new Set(
        evidence.flatMap((e) => (e.possible_match_group ? [e.possible_match_group] : [])),
      ).size,
      guidance:
        "Missing or unusable keys match nothing. Exclude these rows from all totals. A possible_match_group links spelling variants for review only. Never combine them without confirmation. Only exact keys can match.",
    },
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
      select: { fields: [s.key, ...(s.amount ? [s.amount] : []), ...(s.unit ? [s.unit] : [])] },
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
  if (left.unit || right.unit) throw Error("Unit columns require server snapshot support.")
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

async function probe(registry: Registry, ids: string[]) {
  if (!registry.inspect || registry.sample) return { snapshot: false, registry }
  const metadata = await Promise.all(ids.map((id) => registry.table(id)))
  if (metadata.every((t) => t.check_version === 2)) return { snapshot: true, registry }
  if (metadata.some((t) => t.check_version !== undefined))
    throw Error("Inconsistent check support. Retry after the update.")
  // Consume each initial read once. The closing read must hit the API again.
  const initial = new Map(ids.map((id, i) => [id, metadata[i]!]))
  return {
    snapshot: false,
    registry: {
      ...registry,
      table: async (id: string) => {
        const table = initial.get(id)
        initial.delete(id)
        return table ?? registry.table(id)
      },
    },
  }
}

async function reconcile(registry: Registry, left: Side, right: Side) {
  const [a, b] = await tables(registry, left, right)
  const result = compare(left, right, await registry.read(a!), await registry.read(b!))
  if (!registry.sample && registry.inspect) {
    for (const t of [a!, b!])
      if (fingerprint(await registry.table(t.id)) !== fingerprint(t))
        throw Error("Table changed. Restart the check.")
  }
  const matched = result.counts.matched ?? 0
  return {
    ...result,
    status:
      result.evidence.length === 0
        ? "empty"
        : matched === result.evidence.length
          ? registry.sample
            ? "matched"
            : "unverified"
          : "review",
    ...(!registry.sample
      ? { coverage: "Separate reads on a legacy API. A complete match cannot be verified." }
      : {}),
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
  const source = await probe(registry, [left.table_id, right.table_id])
  if (registry.inspect && source.snapshot) {
    const result = await fullCheck(registry.inspect, {
      operation: "compare",
      inputs: [left, right],
    })
    return {
      ...result,
      recipe: recipe(registry, left, right),
      synthetic: false,
      checked_at: new Date().toISOString(),
    }
  }
  const result = await reconcile(source.registry, left, right)
  return {
    ...result,
    synthetic: !!registry.sample,
    snapshot: registry.sample,
    checked_at: new Date().toISOString(),
    digest: fingerprint([[left, right], result.evidence]),
  }
}

export function registerRegistryJobs(server: McpServer, registry: Registry) {
  const synthetic = !!registry.sample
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
  const selector = side
  const input = {
    left: selector.describe(pair.left.description!),
    right: selector.describe(pair.right.description!),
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
        "Start here when the source or format is unknown. Spreadsheets may be tables. Discover visible table IDs, columns, sources, app availability and scopes. Missing source inventory means unknown. NOT FOR reading rows.",
      annotations,
      inputSchema: {},
    },
    async () => action(async () => ({ ...(await registry.inventory()) })),
  )
  server.registerTool(
    "talonic_reconcile_records",
    {
      title: "Reconcile records across systems",
      description:
        "USE WHEN comparing two ready tables by exact identifiers. Supply both table IDs and named columns from talonic_discover_data. Use unit columns with amounts on snapshot servers. Missing keys match nothing. Confirm case or whitespace variants before joining. Count each group once across pages. Save recipe for --check. Legacy reads are limited to 2000 rows and cannot certify a match. NOT FOR many-to-many totals.",
      annotations,
      inputSchema: {
        left: selector.describe(pair.left.description!),
        right: selector.describe(pair.right.description!),
        ...paging,
      },
    },
    async ({ left, right, offset, digest }) =>
      action(async () => {
        const first = side.parse(left),
          second = side.parse(right)
        const source = await probe(registry, [first.table_id, second.table_id])
        if (registry.inspect && source.snapshot) {
          return {
            ...(await registry.inspect({
              operation: "compare",
              inputs: [first, second],
              offset,
              digest,
            })),
            recipe: recipe(registry, first, second),
          }
        }
        const result = await reconcile(source.registry, first, second)
        return {
          left,
          right,
          ...("coverage" in result ? { coverage: result.coverage } : {}),
          counts: result.counts,
          key_review: result.key_review,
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
      description:
        "USE WHEN drafting a repeatable comparison with two named table IDs and key columns. Review the manifest and connect a worker before use. NOT FOR installing an app.",
      annotations,
      inputSchema: {
        ...input,
        name: z
          .string()
          .regex(/^[a-z][a-z0-9-]{1,62}[a-z0-9]$/)
          .describe("Stable lowercase app slug."),
      },
    },
    async ({ name, left, right }) =>
      action(async () => {
        const bindings: [Side, Side] = [side.parse(left), side.parse(right)]
        const source = await probe(registry, [left.table_id, right.table_id])
        if (source.snapshot && registry.inspect)
          await registry.inspect({ operation: "compare", inputs: bindings })
        else await tables(source.registry, ...bindings)
        const saved = recipe(registry, ...bindings)

        const content = draft(name, ...bindings)
        const validation = registry.validate ? await registry.validate(content) : null
        if (validation && !validation.valid)
          throw Error("App manifest rejected: " + JSON.stringify(validation.violations))
        return {
          content,
          validated: validation?.valid === true,
          saved: false,
          recipe: saved,
          worker: {
            tool: "talonic_reconcile_records",
            arguments: { left, right },
            instructions:
              "Run the saved recipe with --check under the current reader. Include counts once. Stop on any error or missing evidence. Review exceptions before acting.",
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
        description:
          "USE WHEN reviewing visible assistant requests, failed connections, revocations and idle clients. Visibility may be own only. This is authenticated request history, not a live health probe or a grant list. NOT FOR revoking access.",
        annotations,
        inputSchema: {
          person: z.string().uuid().optional().describe("Optional member ID."),
          state: z
            .enum(["active", "idle", "failed", "revoked"])
            .optional()
            .describe("Restrict results to one activity state."),
        },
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
      description:
        "USE WHEN finding the same literal term in selected tables and documents. Returns row and column evidence plus document candidates. Up to three tables. Legacy servers limit each to 2000 rows. NOT FOR claiming exhaustive absence or treating a keyword match as proof.",
      annotations,
      inputSchema: {
        query: z.string().trim().min(1).max(128).describe("One identifier or short keyword."),
        table_ids: z.array(tableId).min(1).max(3).describe("Table IDs from talonic_discover_data."),
        ...paging,
      },
    },
    async ({ query, table_ids, offset, digest }) =>
      action(async () => {
        const ids = [...new Set(table_ids)]
        const source = await probe(registry, ids)
        if (registry.inspect && source.snapshot) {
          const result = await registry.inspect({
            operation: "search",
            query,
            inputs: ids.map((table_id) => ({ table_id })),
            offset,
            digest,
          })
          return {
            ...result,
            query,
            table_ids,
            documents: offset ? null : await registry.documents(query),
            coverage:
              "Authorized table snapshot only. Document candidates are a separate search on the first page.",
          }
        }
        const matches = []
        for (const id of new Set(table_ids)) {
          const t = await source.registry.table(id)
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

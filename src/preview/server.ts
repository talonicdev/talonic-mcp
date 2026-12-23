import { registerRegistryJobs, type Table, type Registry } from "../tools/registry-jobs.js"
import {
  QUICKSTARTS_URI,
  quickstarts,
  sampleAnnotations as annotations,
  trialMenu,
} from "./menu.js"
import { DEFAULT_BASE } from "../tools/_http.js"
import { createHash } from "node:crypto"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import approvalData from "./approval-sample.json" with { type: "json" }
import original from "./sample.json" with { type: "json" }
import { GUIDE_HINT, REGISTRY_DOCS, guideTasks, registerRegistryGuide } from "../registry-docs.js"
import { registerSampleTasks, SAMPLE_TASKS_URI, sampleTaskMenu } from "../sample-tasks.js"
import { SERVER_BRAND, SERVER_NAME, VERSION } from "../version.js"

// Only the reviewed public projection from platform/packages/api/src/api/sandbox.
// No credential, URL, workspace client or mutable session in this server.
function projection(approvals: boolean) {
  const sample = approvals ? approvalData : original
  const snapshot = createHash("sha256").update(JSON.stringify(sample)).digest("hex")
  const size = 9
  const rows = sample.tables.map(({ path, columns, rows }) =>
    rows.map(([record, ...values]) => {
      if (typeof record !== "number" || values.length !== columns.length)
        throw Error("Invalid preview row")
      return {
        path,
        record,
        cells: Object.fromEntries(columns.map((c, i) => [c, String(values[i])])),
      }
    }),
  )
  type Row = (typeof rows)[number][number]
  const links = sample.links.map(({ src, dst, ref, key }) => {
    const targets = new Map(rows[dst]!.map((row) => [row.cells[key], row]))
    if (targets.size !== rows[dst]!.length || targets.has(undefined) || targets.has(""))
      throw Error("Ambiguous preview key")
    return { from: sample.tables[src]!.path, to: sample.tables[dst]!.path, ref, key, targets }
  })
  const catalog = sample.tables.map(({ path, columns, rows }) => ({
    path,
    columns,
    records: rows.length,
  }))
  const all = rows.flat()
  const offset = z
    .number()
    .int()
    .min(0)
    .max(all.length)
    .optional()
    .describe("Continue with the previous next offset and the same inputs.")
  function page<T>(items: T[], start: number) {
    return {
      total: items.length,
      evidence: items.slice(start, start + size),
      next: start + size < items.length ? start + size : null,
    }
  }
  function trace(value: string, start = 0) {
    const hits = all.filter((row) => Object.values(row.cells).includes(value))
    const seen = new Map<Row, { path: string; record: number; ref: string; key: string } | null>()
    for (const hit of hits) {
      if (seen.has(hit)) continue
      seen.set(hit, null)
      const queue = [hit]
      for (const source of queue) {
        for (const link of links) {
          if (source.path !== link.from) continue
          const target = link.targets.get(source.cells[link.ref])
          if (!target) throw Error("Broken preview link")
          if (seen.has(target)) continue
          seen.set(target, {
            path: source.path,
            record: source.record,
            ref: link.ref,
            key: link.key,
          })
          queue.push(target)
        }
      }
    }
    const linked = [...seen.keys()]
    const { table, column, unit } = sample.measure
    const path = sample.tables[table]!.path
    const amounts = linked.filter((r) => r.path === path).map((r) => r.cells[column])
    const sum = amounts.reduce((n, x) => n + Number(x?.replace(".", "")), 0)
    const aggregate =
      amounts.length &&
      amounts.every((x) => x && /^-?\d+\.\d{2}$/.test(x)) &&
      Number.isSafeInteger(sum)
        ? { path, column, unit, sum: sum / 100, records: amounts.length }
        : null
    return {
      direct: hits.length,
      aggregate,
      ...page(
        linked.map((row) => ({ ...row, via: seen.get(row) })),
        start,
      ),
    }
  }
  function result(payload: Record<string, unknown>) {
    const data = {
      synthetic: true,
      snapshot,
      scope: "Offline sample only. No workspace was queried.",
      ...payload,
    }
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data) }],
      structuredContent: data,
    }
  }
  function previewRecipe() {
    const link = links[0]!
    return {
      version: 1,
      mode: "sample",
      ...(approvals ? { scenario: "approvals" } : {}),
      left: {
        table_id: link.from,
        key: link.ref,
        ...(approvals ? { amount: "InvoiceAmountNet" } : {}),
      },
      right: { table_id: link.to, key: link.key, ...(approvals ? { amount: "ApprovedNet" } : {}) },
    }
  }

  function previewRegistry(): Registry {
    const tables: Table[] = sample.tables.map((t) => ({
      id: t.path,
      name: t.path,
      columns: t.columns,
      status: "ready",
      row_count: t.rows.length,
      source_type: "sample",
    }))
    // Illustrative history and a derived note are separate from the immutable table snapshot.
    const history = [
      { client: "example-editor", state: "active", request_count: 4, mine: true },
      { client: "example-agent", state: "failed", request_count: 1, mine: true },
    ]
    const note = {
      id: "derived-note",
      text: "Sample reference " + sample.example + " appears in " + sample.tables[0]!.path + ".",
      derived: true,
    }
    return {
      sample: snapshot,
      scenario: approvals ? "approvals" : undefined,
      inventory: async () => ({ tables, access: { scopes: ["sample only"] }, sources: null }),
      table: async (id) => {
        const t = tables.find((t) => t.id === id)
        if (!t) throw Error("Unknown sample table. Use talonic_discover_data.")
        return t
      },
      read: async (t) =>
        rows[tables.indexOf(t)]!.map((r) => ({ id: String(r.record), cells: r.cells })),
      documents: async (q) => ({
        documents: note.text.toLowerCase().includes(q.toLowerCase()) ? [note] : [],
        coverage: "One derived note only. No independent document evidence.",
      }),
      history: async (person) => ({
        sees: "own",
        connections: person ? [] : history,
        total: person ? 0 : history.length,
      }),
    }
  }

  return {
    sample,
    snapshot,
    catalog,
    links,
    trace,
    result,
    page,
    offset,
    all,
    previewRegistry,
    previewRecipe,
  }
}
const standard = projection(false)
const approval = projection(true)
export function previewRegistry(approvals = false) {
  return (approvals ? approval : standard).previewRegistry()
}
export function previewRecipe(approvals = false) {
  return (approvals ? approval : standard).previewRecipe()
}
// Returned by both offline and hosted examples. Avoid promises about
// transport or retention. The public sample only uses fictional records.
const ownData = {
  when: "Ask before connecting a workspace. Do not send private data to a sample.",
  has_account: {
    connect: "https://mcp.talonic.com/mcp",
    codex:
      "codex mcp add talonic-workspace --url https://mcp.talonic.com/mcp && codex mcp login talonic-workspace",
    claude_code: "claude mcp add --transport http talonic-workspace https://mcp.talonic.com/mcp",
    note: "The person signs in to Talonic in the browser. No API key is needed. Keep the name talonic-workspace: this sample may already be registered as talonic. Use talonic-workspace for the person's data and this server only for the sample.",
  },
  resume:
    "After permission and sign-in, list the workspace tools. Start with talonic_discover_data for table tasks. Use only visible workspace IDs and columns. Never reuse sample identifiers, evidence, recipes or cursors. Workspace calls may cost credits.",
  // Public instructions only. Neither preview client performs this write.
  agent_trial: {
    requires_permission: true,
    method: "POST",
    url: DEFAULT_BASE + "/v1/auth/trial",
    guide: "https://talonic.com/docs/quickstart",
    before:
      "Only when the person explicitly asks for a separate trial workspace. Send no email address or file. Obtain separate permission before uploading files.",
    key_handling:
      "Use a client that saves the one-time key directly to private credential storage. Never print the reply or put the key in chat, logs or sample calls.",
    next: "Continue only if status is created and waitlisted is false. Check scopes. Use the key privately as a bearer token for the Talonic API or https://mcp.talonic.com/mcp. It grants no access to existing workspaces.",
    limits:
      "When trials reach the shared daily limit, the reply says when they resume. Until then, the fictional sample works without a key. Stop if access is pending, a limit applies or the outcome is uncertain. Do not retry creation. Local CSV inspection remains available.",
  },
  no_account: {
    sign_up: "https://app.talonic.com/signup?landing_page=%2Fmcp-preview&utm_source=mcp_preview",
    note: "Free plan, no card. The person signs up themselves. A workspace created at sign-up may need approval. The person can use the local checks while they wait.",
  },
}
// Signup can resume the sample comparison. Pass only a known task, never its inputs.
export function previewHandoff(task?: "approvals" | "reconcile") {
  if (!task) return ownData
  const signUp = new URL(ownData.no_account.sign_up)
  signUp.searchParams.set("task", task)
  return { ...ownData, no_account: { ...ownData.no_account, sign_up: signUp.href } }
}

// `hosted` serves the same fictional data over HTTP. Its wording must not say
// that calls stay on the device, because the inputs do reach our server.
export function createPreviewServer(approvals = false, hosted = false) {
  const base = approvals ? approval : standard
  const { sample, snapshot, catalog, links, trace, page, offset, all } = base
  const result: typeof base.result = (payload) =>
    base.result(
      hosted ? { scope: "Fictional sample only. No workspace was queried.", ...payload } : payload,
    )
  const choices = approvals ? [] : ["quickstarts", ...trialMenu.map(({ id }) => id)]
  const hint = approvals
    ? ""
    : ' For more task examples, call talonic_explore with {"view":"quickstarts"} and follow the chosen mcp arguments.'
  const server = new McpServer(
    { ...SERVER_BRAND, name: SERVER_NAME, version: VERSION, websiteUrl: REGISTRY_DOCS },
    {
      instructions:
        (hosted ? "Synthetic sample, no sign-in. " : "Offline synthetic sample. ") +
        'Call talonic_explore with {"view":"tasks"} for five runnable examples. ' +
        GUIDE_HINT +
        hint +
        ` Read ${SAMPLE_TASKS_URI} for the JSON task index.` +
        " Call talonic_explore with {} for linked records and row evidence. Search by an example fragment, then trace a returned exact value across linked records. Label results synthetic. Never ask for secrets or send private data. When the person wants their own data, offer the own_data steps from the overview. For an existing workspace, sign in at https://mcp.talonic.com/mcp. Creating a separate trial requires explicit permission.",
    },
  )
  const { left, right } = previewRecipe(approvals)
  const comparison = { tool: "talonic_reconcile_records", arguments: { left, right } }
  const approvalPair = approvals ? comparison.arguments : undefined
  const examples = guideTasks(approvalPair)
  const approvalHint =
    approvals || hosted
      ? {}
      : {
          approval_sample:
            "Restart offline with --sample-approvals to compare billed and approved amounts.",
        }
  registerRegistryGuide(server, true, approvalPair)
  registerSampleTasks(server, snapshot)
  if (!approvals) {
    server.registerResource(
      "quickstarts",
      QUICKSTARTS_URI,
      { title: "Offline task examples", mimeType: "application/json" },
      async (uri) => ({
        contents: [
          { uri: uri.href, mimeType: "application/json", text: JSON.stringify(quickstarts()) },
        ],
      }),
    )
  }
  server.registerTool(
    "talonic_explore",
    {
      title: "Explore a sample data registry",
      description:
        'Start here without credentials. Use {"view":"tasks"} for five runnable tool calls on this synthetic sample. Omit view for tables, relationships and a worked result with row evidence.' +
        hint,
      annotations,
      inputSchema: {
        view: z
          .enum(["overview", "tasks", ...choices])
          .optional()
          .describe("Choose a task or inspect the sample. Defaults to overview."),
      },
    },
    async ({ view }) => {
      if (view && choices.includes(view)) {
        // Each self-contained exercise has its own inputs. Never stamp those results
        // with the active registry sample or accept a path or remote tool argument.
        const data =
          view === "quickstarts"
            ? quickstarts()
            : await (await import("./trials.js")).runTrial(view, hosted)
        return {
          content: [{ type: "text" as const, text: JSON.stringify(data) }],
          structuredContent: data,
        }
      }
      if (view === "tasks") return result({ ...sampleTaskMenu(examples), ...approvalHint })
      return result({
        tables: catalog,
        comparison,
        ...approvalHint,
        relationships: links.map(({ from, to, ref, key }) => ({ from, to, ref, key })),
        example: sample.example,
        ...trace(sample.example),
        own_data: previewHandoff(approvals ? "approvals" : "reconcile"),
      })
    },
  )
  server.registerTool(
    "talonic_sample_search",
    {
      title: "Search the synthetic registry",
      description:
        "Find matching sample rows by partial path, column name or value, ignoring case. Use without a query to browse. Choose an exact cell value for talonic_sample_trace.",
      annotations,
      inputSchema: {
        query: z.string().trim().min(1).max(128).optional(),
        table: z.enum(sample.tables.map((t) => t.path) as [string, ...string[]]).optional(),
        offset,
      },
    },
    async ({ query, table, offset }) => {
      const q = query?.toLowerCase()
      return result(
        page(
          all.filter(
            (r) =>
              (!table || table === r.path) &&
              (!q ||
                r.path.toLowerCase().includes(q) ||
                Object.entries(r.cells).some(
                  ([k, v]) => k.toLowerCase().includes(q) || v.toLowerCase().includes(q),
                )),
          ),
          offset ?? 0,
        ),
      )
    },
  )
  server.registerTool(
    "talonic_sample_trace",
    {
      title: "Trace related sample records",
      description:
        "Follow an exact case-sensitive cell value through directed reference links. Evidence includes source row and join keys. Aggregate covers the entire trace, once per record. Follow next for more evidence. A miss applies only to this sample.",
      annotations,
      inputSchema: { value: z.string().trim().min(1).max(128), offset },
    },
    async ({ value, offset }) => result(trace(value, offset)),
  )
  registerRegistryJobs(server, { ...previewRegistry(approvals), hosted }, examples)
  return server
}

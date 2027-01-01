import { createHash } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { apiJson, buildUrl, probeAccessState, runTool, type ProbeAnswer } from "./_http.js"
import type { ToolResult } from "./_shared.js"
import { widgetToolMeta } from "../widgets/types.js"

/** The modes a classic app can have. */
export const APP_MODES = ["rules", "assisted", "external", "autonomous"] as const

/** One app as returned by `GET /v1/apps` (only the fields this tool keeps). */
interface AppManifest {
  id?: string
  slug?: string
  display_name?: string
  description?: string
  mode?: string
  enabled?: boolean
  standard?: boolean
}

interface Screen {
  id: string
  title: string
  status: "open" | "done"
  kind?: "view" | "decide"
  why?: string
  sharedBy?: string
  table?: string
}

/** A list's own key and its published table name address the same records. */
function listKeys(names: unknown[]): string[] {
  return [
    ...new Set(
      names.flatMap((name) =>
        typeof name === "string" && /^lists?\.[a-z0-9][a-z0-9_]{0,59}$/.test(name)
          ? [name.replace(/^lists\./, "list.")]
          : [],
      ),
    ),
  ]
}

function screenEntry(s: Screen, tables: string[] = []) {
  return {
    id: s.id,
    app_kind: "screen",
    display_name: s.title,
    slug: null,
    description: s.why ?? null,
    standard: false,
    mode: null,
    enabled: s.status === "open",
    status: s.status,
    screen_kind: s.kind ?? null,
    shared_by: s.sharedBy ?? null,
    list_keys: listKeys([...tables, s.table]),
  }
}

/** Project only app metadata. The view also contains user records, executable files and a runtime ticket. */
export async function screenManifest(
  getToken: () => string,
  baseUrl: string | undefined,
  id: string,
) {
  const view = await apiJson<{
    sheet: Screen & {
      definition: { tables?: string[]; options?: unknown[]; beside?: { table: string }[] }
    }
    unavailable: boolean
  }>(getToken, baseUrl, "GET", `/v1/thread/sheets/${encodeURIComponent(id)}`)
  const sheet = view?.sheet
  if (sheet?.id?.toLowerCase() !== id.toLowerCase() || !sheet.definition) {
    throw new Error("The requested screen could not be read.")
  }
  const appLists = listKeys(sheet.definition.tables ?? [])
  const related = sheet.definition.beside?.map((set) => set.table) ?? []
  return {
    ...screenEntry({ ...sheet, kind: sheet.definition.options?.length ? "decide" : "view" }, [
      ...appLists,
      ...related,
    ]),
    app_list_keys: appLists,
    data_set: sheet.table ?? null,
    related_data_sets: related,
    records_unavailable: view.unavailable,
  }
}

const LIST_APPS_DESCRIPTION = [
  "List the accessible classic Talonic apps and screens, including apps made by the personal agent.",
  "USE WHEN: finding apps, automations or an id for talonic_get_app. NOT FOR: documents or pipelines.",
  "ARGS: enabled_only (default true). Pass false to include disabled apps and completed screens.",
  "RETURNS: apps with id, app_kind (classic or screen), slug, display_name, description, mode, enabled and standard. Only classic apps in external mode use the decision-task tools. Use talonic_get_app to see a screen's bound list_keys. If partial is true, unavailable names the sources that could not be listed.",
].join("\n")

async function classicApps(
  getToken: () => string,
  baseUrl: string | undefined,
  enabledOnly: boolean,
) {
  const res = await apiJson<{ apps: AppManifest[] }>(getToken, baseUrl, "GET", "/v1/apps", {
    params: { enabled: enabledOnly ? "true" : undefined },
  })
  if (!Array.isArray(res?.apps)) throw new Error("The workspace apps could not be listed.")
  return res.apps.map((a) => ({
    id: a.id ?? null,
    app_kind: "classic",
    slug: a.slug ?? null,
    display_name: a.display_name ?? null,
    description: a.description ?? null,
    mode: a.mode ?? null,
    enabled: a.enabled ?? null,
    standard: a.standard ?? null,
  }))
}

async function screens(getToken: () => string, baseUrl: string | undefined, enabledOnly: boolean) {
  const res = await apiJson<{ sheets: Screen[] }>(getToken, baseUrl, "GET", "/v1/thread/sheets")
  if (!Array.isArray(res?.sheets)) throw new Error("The screens could not be listed.")
  return res.sheets.filter((s) => !enabledOnly || s.status === "open").map((s) => screenEntry(s))
}

/** @internal Exported for tests. */
export async function handleListApps(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { enabled_only?: boolean },
  includeScreens = true,
): Promise<ToolResult> {
  return runTool(async () => {
    const enabledOnly = args.enabled_only !== false
    const [classic, personal] = await Promise.allSettled([
      classicApps(getToken, baseUrl, enabledOnly),
      includeScreens ? screens(getToken, baseUrl, enabledOnly) : null,
    ])
    if (
      classic.status === "rejected" &&
      (personal.status === "rejected" || personal.value === null)
    ) {
      throw classic.reason
    }
    const apps = [
      ...(classic.status === "fulfilled" ? classic.value : []),
      ...(personal.status === "fulfilled" ? (personal.value ?? []) : []),
    ]
    const unavailable = [
      ...(classic.status === "rejected" ? ["classic"] : []),
      ...(personal.status === "rejected" || !includeScreens ? ["screen"] : []),
    ]
    return { apps, count: apps.length, partial: unavailable.length > 0, unavailable }
  })
}

/**
 * Register `talonic_list_apps`.
 *
 * @public
 */
export function registerAppsTools(
  server: McpServer,
  getToken: () => string,
  baseUrl?: string,
  includeScreens = true,
) {
  server.registerTool(
    "talonic_list_apps",
    {
      title: "List apps",
      description: LIST_APPS_DESCRIPTION,
      inputSchema: {
        enabled_only: z
          .boolean()
          .optional()
          .describe("Only enabled apps and open screens (default true)."),
      },
      annotations: {
        title: "List apps",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: widgetToolMeta("listApps"),
    },
    async (args: { enabled_only?: boolean }) =>
      handleListApps(getToken, baseUrl, args, includeScreens),
  )
}

/** What tool discovery needs to know about the apps a credential can see. */
interface AppsDiscovery {
  /** The credential can read `/v1/apps`. */
  access: ProbeAnswer
  external: ProbeAnswer
  autonomous: ProbeAnswer
}

/**
 * Whether an app of this mode is visible. Reads `{ modes }`, or `{ apps }` from
 * a service that ignores `view=modes`. Absence counts only when every mode was
 * readable. Anything else is "unknown", never a false.
 */
function modeInUse(body: unknown, mode: (typeof APP_MODES)[number]): ProbeAnswer {
  const { modes, apps } = (body ?? {}) as { modes?: unknown; apps?: unknown }
  const found: unknown =
    modes === undefined && Array.isArray(apps)
      ? apps.map((a: AppManifest | null) => a?.mode)
      : modes
  if (!Array.isArray(found)) return "unknown"
  if (found.includes(mode)) return true
  return found.every((m) => APP_MODES.includes(m)) ? false : "unknown"
}

async function readAppsDiscovery(token: string, baseUrl?: string): Promise<AppsDiscovery> {
  const seen: AppsDiscovery = { access: true, external: "unknown", autonomous: "unknown" }
  const access = await probeAccessState(
    token,
    baseUrl,
    "/v1/apps",
    (body) => {
      seen.external = modeInUse(body, "external")
      seen.autonomous = modeInUse(body, "autonomous")
      // The 2xx alone answers access, even when the body cannot be used.
      return true
    },
    { view: "modes" },
  )
  // A refusal or an unanswered read holds for all three decisions.
  if (access !== true) return { access, external: access, autonomous: access }
  if (seen.external === "unknown" || seen.autonomous === "unknown") {
    console.error("access probe unanswered: /v1/apps (modes not readable)")
  }
  return seen
}

/** Reads in flight only. Keyed by credential hash and resolved URL, never the raw credential. */
const pendingAppsDiscovery = new Map<string, Promise<AppsDiscovery>>()

/**
 * The one `GET /v1/apps?view=modes` behind the three discovery decisions
 * (External-mode apps, autonomous apps, Apps toolset). Callers that arrive
 * while it runs share it. Nothing is kept once it settles, so the next caller
 * asks again. Discovery only, no tool call reads through this.
 *
 * @internal
 */
export function probeAppsDiscovery(token: string, baseUrl?: string): Promise<AppsDiscovery> {
  const credential = createHash("sha256").update(token).digest("hex")
  const key = `${credential} ${buildUrl(baseUrl, "/v1/apps")}`
  const running = pendingAppsDiscovery.get(key)
  if (running) return running
  const read = readAppsDiscovery(token, baseUrl).finally(() => pendingAppsDiscovery.delete(key))
  pendingAppsDiscovery.set(key, read)
  return read
}

/**
 * True when the workspace has at least one External-mode app, i.e. when the
 * decision-task tools have anything to work on.
 *
 * @internal
 */
export async function probeExternalAppsInUse(
  token: string,
  baseUrl?: string,
): Promise<ProbeAnswer> {
  return (await probeAppsDiscovery(token, baseUrl)).external
}

/**
 * True when the workspace's pipelines have produced at least one Agent-stage
 * task, i.e. when the Agent-task worker tools have anything to work on.
 *
 * @internal
 */
export function probeAgentTasksInUse(token: string, baseUrl?: string): Promise<ProbeAnswer> {
  return probeAccessState(
    token,
    baseUrl,
    "/v1/agent-tasks",
    (body) => {
      const data = (body as { data?: unknown[] } | null)?.data
      return Array.isArray(data) && data.length > 0
    },
    { limit: 1 },
  )
}

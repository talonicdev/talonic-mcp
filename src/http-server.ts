/**
 * Talonic MCP server, Streamable HTTP entry point.
 *
 * Hosts the MCP server over HTTP for remote clients. Designed for
 * deployment on Railway (or any container host) behind a custom domain
 * like `mcp.talonic.com`.
 *
 * Runs in **stateless mode**: each POST gets a fresh MCP server + transport
 * (no `Mcp-Session-Id`, no in-memory session map). This makes the endpoint
 * immune to container restarts, redeploys, and horizontal scaling — there is
 * no session state to lose. (Stateful in-memory sessions previously caused
 * hosted connectors like ChatGPT to go dead after every redeploy: the
 * client's session id 404'd and the client did not transparently
 * re-initialize.) Each request carries its own bearer token, so OAuth token
 * rotation is handled for free. GET (standalone SSE) returns 405; all tools
 * are request/response over POST.
 *
 * Supports two auth modes:
 *   1. `Authorization: Bearer ...` header
 *      Accepts a Talonic API key (`tlnc_...`) or an OAuth 2.1 access token
 *      issued by the Talonic authorization server. The bearer string is
 *      forwarded unchanged to the Talonic API; the API's dual-auth guard
 *      decides which path to take.
 *   2. `?apiKey=tlnc_...` query param
 *      Convenience for MCP client configs that cannot set custom headers.
 *      Use only with API keys; never put OAuth tokens in URLs.
 *
 * OAuth resource-server metadata is advertised at
 * `/.well-known/oauth-protected-resource` per RFC 9728 so clients can
 * discover the authorization server (`api.talonic.com`).
 *
 * @internal
 */

import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http"
import { createHash, webcrypto } from "node:crypto"
import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { createServer, makeTaggedFetch } from "./server-factory.js"
import { createPreviewServer } from "./preview/server.js"
import { initializeEvent, recordInitialize } from "./initialize-count.js"
import { DECIDE_SCOPE, tokenHasDecideScope } from "./tools/decision-tasks.js"
import {
  THREAD_RECONNECT_TEXT,
  probeKeyLacksThreadScope,
  tokenLacksThreadScopes,
} from "./tools/thread.js"
import { jsonOk } from "./tools/_shared.js"
import { accessCheckHeaders, probeAccessState, type ProbeAnswer } from "./tools/_http.js"
import { APP_WORKFLOW_GROUPS, probeAppWorkflowGroup } from "./tools/app-workflows.js"
import { probeAgentTasksInUse, probeExternalAppsInUse } from "./tools/apps.js"
import { probeAppsToolsetAccess } from "./tools/apps-toolset.js"
import { probeMiningInUse } from "./tools/mining-driver.js"
import { probeGroup } from "./tools/_groups.js"
import { TOOL_GROUPS } from "./tools/tool-groups.js"
import {
  OPERATIONS_FAMILIES,
  probeOperationsFamily,
  type OperationsFamily,
} from "./tools/workspace-operations.js"
import { isOriginAllowed, isPublicExample } from "./origin.js"
import { GOVERNANCE_PROBES } from "./tools/governance.js"
import { getWidgetTemplateHtml, getWidgetTemplateMeta } from "./widgets/register.js"
import { FAVICON_BYTES } from "./favicon.js"
import { SERVER_NAME, VERSION } from "./version.js"
import { REGISTRY_DOCS } from "./registry-docs.js"
import pkg from "../package.json" with { type: "json" }
import index from "../tasks.json" with { type: "json" }

// Node 18 has no global `crypto`; the MCP SDK's HTTP transport calls
// `crypto.randomUUID()` / `crypto.getRandomValues()` on it. engines is >=18.
if (!(globalThis as { crypto?: unknown }).crypto) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true })
}

const WORKSPACE_AUTH =
  "For a workspace, provide a Talonic API key or an OAuth 2.1 access token in the Authorization: Bearer header. Keep credentials out of URLs."

const PORT = Number(process.env["PORT"] ?? 3000)

// The public examples describe synthetic results, independent of the tools a
// connected reader can see. Keep local paths and sample inputs out of discovery.
function publicFile({ url, sha256 }: { url: string; sha256: string }) {
  return { url, sha256 }
}

const examples = {
  ...pkg.examples,
  boundary: index.boundary,
  tasks: index.tasks.map(({ id, task, tool, example, source }) => ({
    id,
    task,
    tool,
    example: publicFile(example),
    ...(source ? { source: publicFile(source) } : {}),
  })),
}

/** How long a probe answer is trusted; access changes only on deploy or app install. */
const PROBE_TTL_MS = 5 * 60 * 1000

/**
 * How long an unknown probe answer stands before the platform is asked again.
 * A probe that cannot be answered costs its full timeout, and a client sends
 * several requests to connect, so asking again on each one made every
 * connection wait that timeout several times over.
 */
const PROBE_UNKNOWN_RETRY_MS = 30 * 1000

/**
 * One per-token access cache. A probe answers true / false, or "unknown"
 * when the platform could not be asked (timeout, network, 5xx, 429). An
 * unknown answer never removes tools a session already had: it reuses the
 * last known answer (even an expired one). It is not stored as an answer;
 * the platform is asked again after PROBE_UNKNOWN_RETRY_MS, and requests in
 * between reuse the last known answer without waiting. Requests that arrive
 * while a probe is running share it. Before this, one slow probe silently
 * dropped a whole app's tools for five minutes, mid-conversation, and calls
 * to them then failed as "unknown tool".
 */
function makeAccessCache(defaultProbe: (token: string) => Promise<ProbeAnswer>) {
  const cache = new Map<string, { ok: boolean; expiresAt: number }>()
  const retryAfter = new Map<string, number>()
  const running = new Map<string, Promise<ProbeAnswer>>()
  async function outcome(
    token: string,
    probe: (token: string) => Promise<ProbeAnswer> = defaultProbe,
    now: () => number = Date.now,
  ): Promise<ProbeAnswer> {
    const key = credentialKey(token)
    const hit = cache.get(key)
    if (hit && hit.expiresAt > now()) return hit.ok
    if ((retryAfter.get(key) ?? 0) > now()) return hit?.ok ?? "unknown"
    let pending = running.get(key)
    if (!pending) {
      pending = (async () => probe(token))()
        .catch((): ProbeAnswer => "unknown")
        .finally(() => running.delete(key))
      running.set(key, pending)
    }
    const answer = await pending
    if (answer === "unknown") {
      if (retryAfter.size >= 1000) retryAfter.clear()
      retryAfter.set(key, now() + PROBE_UNKNOWN_RETRY_MS)
      return hit?.ok ?? "unknown"
    }
    retryAfter.delete(key)
    if (cache.size >= 1000) cache.clear()
    cache.set(key, { ok: answer, expiresAt: now() + PROBE_TTL_MS })
    return answer
  }
  // Discovery hides tools without affirmative access. A hook also needs to
  // distinguish an unanswered check from an explicit refusal.
  return Object.assign(
    async (...args: Parameters<typeof outcome>) => (await outcome(...args)) === true,
    { outcome },
  )
}

const base = () => process.env["TALONIC_BASE_URL"]
const pathProbe = (path: string) => (t: string) => probeAccessState(t, base(), path)

/** @internal Exported for tests. */
export const contractsAccessCached = makeAccessCache(pathProbe("/v1/contracts/import/status"))
/** @internal Exported for tests. */
export const apAccessCached = makeAccessCache(pathProbe("/v1/ap/config"))
/** @internal Exported for tests. */
export const masterRecordsAccessCached = makeAccessCache(pathProbe("/v1/master-records/config"))
/** @internal Exported for tests. A person whose thread is available. */
export const threadAccessCached = makeAccessCache((token) =>
  probeAccessState(token, base(), "/v1/thread/drafts", undefined, {}, { retryTransient: true }),
)
/** @internal Exported for tests. An API key the platform refuses on the thread for its scopes. */
export const threadKeyLacksScopeCached = makeAccessCache((t: string) =>
  probeKeyLacksThreadScope(t, base()),
)
/** @internal Exported for tests. A person with `agent:read`. */
export const agentTurnsAccessCached = makeAccessCache(pathProbe("/v1/agent/home/page"))
/** @internal Exported for tests. A person with `documents:read`. */
export const myDataAccessCached = makeAccessCache(pathProbe("/v1/me/data"))
/** @internal Exported for tests. */
export const submissionsAccessCached = makeAccessCache(pathProbe("/v1/submissions/specs"))
/** @internal Exported for tests. */
export const priceBaselineAccessCached = makeAccessCache(pathProbe("/v1/price-baseline/indices"))
/** @internal Exported for tests. */
export const docGenAccessCached = makeAccessCache(pathProbe("/v1/doc-gen/status"))
/** @internal Exported for tests. */
export const portfolioAccessCached = makeAccessCache(pathProbe("/v1/portfolio"))
/** @internal Exported for tests. */
export const processesAccessCached = makeAccessCache(pathProbe("/v1/processes"))
/**
 * Integrations group: listed only where the platform serves
 * `/v1/integrations/connectors` to this credential (route deployed and
 * `sources:read` granted). @internal Exported for tests.
 */
export const integrationsAccessCached = makeAccessCache(pathProbe("/v1/integrations/connectors"))
/** @internal Exported for tests. */
export const specAuthoringAccessCached = makeAccessCache(pathProbe("/v1/specs/authoring"))
/** @internal Exported for tests. */
export const teamAdminAccessCached = makeAccessCache(pathProbe(GOVERNANCE_PROBES.team))
/** @internal Exported for tests. */
export const recordsAdminAccessCached = makeAccessCache(pathProbe(GOVERNANCE_PROBES.records))
/** @internal Exported for tests. */
export const workspaceAccessCached = makeAccessCache(pathProbe(GOVERNANCE_PROBES.workspace))
/** @internal Exported for tests. */
export const partiesAccessCached = makeAccessCache(pathProbe("/v1/parties/status"))
/** @internal Exported for tests. */
export const reviewAccessCached = makeAccessCache(pathProbe("/v1/field-reviews/summary"))
/** @internal Exported for tests. */
export const casesAccessCached = makeAccessCache((t) =>
  probeAccessState(t, base(), "/v1/relation-claims/cases", undefined, { limit: 1 }),
)
/** @internal Exported for tests. */
export const dataProductsAccessCached = makeAccessCache((t) =>
  probeAccessState(t, base(), "/v1/data-products", undefined, { limit: 1 }),
)
/** @internal Exported for tests. */
export const dataPoliciesAccessCached = makeAccessCache((t) =>
  probeAccessState(t, base(), "/v1/data-policies", undefined, { limit: 1 }),
)
/** @internal Exported for tests. */
export const workspaceDataAccessCached = makeAccessCache(pathProbe("/v1/catalog"))
/** @internal Exported for tests. */
export const schemaReviewAccessCached = makeAccessCache(pathProbe("/v1/schema-graph/review-queue"))
/** One cache per app-workflow group (`tools/app-workflows.ts`). @internal Exported for tests. */
export const appWorkflowAccessCached = new Map(
  APP_WORKFLOW_GROUPS.map(
    (g) => [g.id, makeAccessCache((t) => probeAppWorkflowGroup(g, t, base()))] as const,
  ),
)

/** The ids of the app-workflow groups listed for this token. @internal Exported for tests. */
export async function appWorkflowGroupsCached(token: string): Promise<string[]> {
  const ids = [...appWorkflowAccessCached.keys()]
  const ok = await Promise.all(ids.map((id) => appWorkflowAccessCached.get(id)!(token)))
  return ids.filter((_, i) => ok[i])
}

/** Superadmin / growth-reader only. @internal Exported for tests. */
export const growthAccessCached = makeAccessCache(pathProbe("/v1/growth/access"))
/** Superadmin only. @internal Exported for tests. */
export const adminAgentTaskAccessCached = makeAccessCache(pathProbe("/v1/agent-tasks/admin/access"))
/**
 * Agent-stage worker tools: only for workspaces whose pipelines have
 * produced at least one Agent task. @internal Exported for tests.
 */
export const agentTasksAccessCached = makeAccessCache((t) => probeAgentTasksInUse(t, base()))
/**
 * Decision-task tools: only for workspaces with an External-mode app.
 * @internal Exported for tests.
 */
export const decisionTasksAccessCached = makeAccessCache((t) => probeExternalAppsInUse(t, base()))
/**
 * Apps toolset (build / run / reviews): the credential can read `/v1/apps`.
 * @internal Exported for tests.
 */
export const appsToolsetAccessCached = makeAccessCache((t) => probeAppsToolsetAccess(t, base()))
/**
 * Rule-mining round tools: only for workspaces with an autonomous app.
 * @internal Exported for tests.
 */
export const miningAccessCached = makeAccessCache((t) => probeMiningInUse(t, base()))

/** One access cache per probe-gated tool group (`src/tools/tool-groups.ts`). */
const toolGroupCaches = TOOL_GROUPS.map(
  (g) => [g.key, makeAccessCache((t) => probeGroup(g, t, base()))] as const,
)
/**
 * The keys of the tool groups this token may list, each from its own
 * per-token 5-minute cache. @internal Exported for tests.
 */
export async function toolGroupsAccessCached(token: string): Promise<string[]> {
  const answers = await Promise.all(toolGroupCaches.map(([, cached]) => cached(token)))
  return toolGroupCaches.filter((_, i) => answers[i]).map(([key]) => key)
}

/**
 * Scope-catalog scopes the workspace operation tools need: `runs:read` /
 * `runs:write` (Spec-run operations), `reviews:write` (choosing a group's base
 * document), `documents:write` (organising, collections, document types,
 * processing a duplicate), `workspace:read` / `workspace:write` (ingest
 * settings). `documents:read` is already advertised.
 */
const OPERATIONS_SCOPES = [
  "runs:read",
  "runs:write",
  "reviews:write",
  "documents:write",
  "workspace:read",
  "workspace:write",
]

/** One access cache per workspace operation family (same TTL and unknown-answer rule). */
const operationsFamilyCaches = OPERATIONS_FAMILIES.map(
  (f) => [f.key, makeAccessCache((t) => probeOperationsFamily(f, t, base()))] as const,
)
/**
 * The workspace operation families this credential can use.
 * @internal Exported for tests.
 */
export async function operationsAccessCached(token: string): Promise<OperationsFamily[]> {
  const answers = await Promise.all(operationsFamilyCaches.map(([, cached]) => cached(token)))
  return operationsFamilyCaches.filter((_, i) => answers[i]).map(([key]) => key)
}

/** Largest JSON-RPC body from a caller with a credential (base64 `file_data`). */
const MAX_BODY_BYTES = 64 * 1024 * 1024
/** Without a credential only the small public widget-template read is legitimate. */
const MAX_ANON_BODY_BYTES = 64 * 1024

/**
 * Does the Talonic API reject this credential outright? Only a 401 counts, so
 * a narrow-scoped token (403) or a platform outage still passes: the API
 * re-authorizes every tool call, this exists to answer 401 per the MCP auth spec
 * and to stop an invalid token before the per-app probes fan out.
 */
export async function probeTokenAccepted(
  token: string,
  plugin?: string,
  request?: unknown,
): Promise<boolean> {
  return (await probeOutcome(token, plugin, request)) !== false
}

async function probeOutcome(
  token: string,
  plugin?: string,
  request?: unknown,
): Promise<boolean | undefined> {
  try {
    const base = process.env["TALONIC_BASE_URL"] ?? "https://api.talonic.com"
    // Stateless HTTP has the host version only at initialize. Attach releases
    // to the existing OAuth account check without creating an extra request.
    const msg = request as {
      method?: string
      params?: { clientInfo?: { version?: unknown } }
    } | null
    const version = msg?.method === "initialize" ? msg.params?.clientInfo?.version : undefined
    const send = token.startsWith("tlnc_")
      ? fetch
      : makeTaggedFetch(
          () => undefined,
          fetch,
          () => ({
            plugin,
            assistant: typeof version === "string" ? version : undefined,
          }),
        )
    const res = await send(`${base}/v1/account`, {
      headers: accessCheckHeaders(token),
      signal: AbortSignal.timeout(5000),
    })
    void res.body?.cancel().catch(() => undefined)
    // Authentication keeps the existing non-401 behavior. Only an affirmative
    // account response is evidence for the anonymous sign-in count.
    if (res.status === 401) return false
    // Older deployments return the full 200. A marked 204 confirms admission
    // to this one route only, never the destination workspace or another tool.
    if (
      res.status === 200 ||
      (res.status === 204 && res.headers.get("x-talonic-access-check") === "answered")
    )
      return true
    return undefined
  } catch {
    return undefined
  }
}

const TOKEN_CHECK_TTL_MS = 60 * 1000
const credentialKey = (token: string) => createHash("sha256").update(token).digest("hex")

// A token's unverified expiry can only shorten the cache. The API still
// decides whether to accept it, including clock skew, revocation and scopes.
function accountCacheUntil(token: string, outcome: boolean | undefined, now: number): number {
  const limit = now + (outcome === undefined ? 3000 : TOKEN_CHECK_TTL_MS)
  if (outcome === false || token.startsWith("tlnc_")) return limit
  const parts = token.split(".")
  if (parts.length !== 3 || !parts[1]) return limit
  try {
    const exp = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"))?.exp
    return Number.isSafeInteger(exp) ? Math.min(limit, exp * 1000) : limit
  } catch {
    return limit
  }
}

// Concurrent windows frequently initialize with the same credential. Share only
// the account check, never the transport, MCP server or a tool call.
const pendingTokenChecks = new Map<string, Promise<boolean | undefined>>()
const tokenCheckCache = new Map<string, { ok: boolean | undefined; expiresAt: number }>()

/** @internal Exported for tests. Keyed by hash: this cache needs no raw credential. */
export async function tokenAcceptedCached(
  token: string,
  probe: (token: string) => Promise<boolean> = probeTokenAccepted,
  now: () => number = Date.now,
): Promise<boolean> {
  return (await cachedOutcome(token, probe, now)) !== false
}

/** @internal Keep indeterminate results distinct on cache hits, too. */
export async function cachedOutcome(
  token: string,
  probe: (token: string) => Promise<boolean | undefined> = probeOutcome,
  now: () => number = Date.now,
): Promise<boolean | undefined> {
  const key = credentialKey(token)
  const hit = tokenCheckCache.get(key)
  if (hit && hit.expiresAt > now()) return hit.ok
  const pending = pendingTokenChecks.get(key)
  if (pending) return pending
  const check = probe(token)
    .then((ok) => {
      if (tokenCheckCache.size >= 1000) tokenCheckCache.clear()
      tokenCheckCache.set(key, { ok, expiresAt: accountCacheUntil(token, ok, now()) })
      return ok
    })
    .finally(() => pendingTokenChecks.delete(key))
  pendingTokenChecks.set(key, check)
  return check
}

/** Read a request body, or null once it passes `limit` bytes. */
function readBody(req: IncomingMessage, limit: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        req.removeAllListeners("data")
        req.resume()
        resolve(null)
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks).toString()))
    req.on("error", reject)
  })
}

/**
 * Canonical public URL of this MCP resource. Advertised in the protected
 * resource metadata so OAuth clients know the audience their tokens are
 * good for. Defaults to the production hostname; override for staging.
 */
const RESOURCE_URL = process.env["MCP_RESOURCE_URL"] ?? "https://mcp.talonic.com"

/**
 * Base URL of the OAuth 2.1 authorization server. Advertised in the
 * protected resource metadata so OAuth clients can discover the AS at
 * `<AUTHORIZATION_SERVER>/.well-known/oauth-authorization-server`.
 * Defaults to production; override for staging or local dev.
 */
const AUTHORIZATION_SERVER = process.env["OAUTH_AUTHORIZATION_SERVER"] ?? "https://api.talonic.com"

/**
 * Verification token for the ChatGPT Apps SDK domain check. OpenAI's
 * submission flow scans `<mcp-host>/.well-known/openai-apps-challenge` and
 * expects this exact token back as plain text. Read from the environment so
 * it can be rotated without a code change; defaults to the value issued for
 * the current submission. Domain verification is a one-time gate — once the
 * domain is verified, the value can stay as a no-op.
 */
const APPS_CHALLENGE_TOKEN =
  process.env["OPENAI_APPS_CHALLENGE_TOKEN"] ?? "gnHvfQsKH6NVBNIeOWVK1vSt5QR2gsgBAIcXdSlpR_U"

/**
 * Ownership claim for the Glama connector directory. Glama fetches
 * `<mcp-host>/.well-known/glama.json` and expects this exact JSON; the token
 * is bound to the Talonic Glama account and must stay published to keep the
 * domain verified. Overridable from the environment for rotation.
 */
const GLAMA_CLAIM_TOKEN =
  process.env["GLAMA_CLAIM_TOKEN"] ?? "glama_claim_Md9ULtrJRI_KRroi6rbpNwAmP5X0nqI1"

/**
 * RFC 9728 OAuth Protected Resource Metadata.
 *
 * Returned at `/.well-known/oauth-protected-resource`. Clients use this
 * to discover which authorization server issues tokens for this resource
 * and which scopes are accepted.
 *
 * The scopes advertised are the ones our MCP tools actually exercise:
 * `extract:write` (extract, save_schema, to_markdown), `documents:read`
 * (filter, get_document, search), `schemas:read` (list_schemas), and
 * `apps:decide` (the seven decision-task tools; the platform's `decide`
 * tier needs it on an OAuth session, and it is never pre-consented, so the
 * consent page asks for it in person), and the integrations group's
 * catalog scopes: `sources:read` (connectors, connect status, connections,
 * browse, imports, sync settings), `sources:write` (connect, change sync
 * settings) and `documents:write` (import, sync now). Requesting a
 * catalog-only scope makes the grant a catalog grant on the platform: catalog
 * names there mean exactly themselves, the other names keep their fold.
 * Claude.ai requests exactly this
 * list, so an entry here is a consent-screen line; the platform's
 * `OAUTH_SCOPES` must contain every entry or `/oauth/authorize` 400s.
 * The Talonic authorization server supports more scopes than this; we
 * advertise only what the connector itself needs so the consent screen
 * stays tight. `processes:read` / `processes:write` are the Process Plane
 * tools' catalog scopes: the newer process routes accept only
 * `processes:write` for changes, and a legacy name in the same grant keeps
 * its old meaning.
 *
 * {@link OPERATIONS_SCOPES} are the scope-catalog names the workspace
 * operation tools need. Requesting any of them makes the grant a catalog
 * grant, where catalog names mean exactly themselves; the legacy names above
 * keep their meaning, so the existing tools are unaffected.
 */
/**
 * Catalog scopes the probe-gated data product, data policy, workspace data and
 * schema review tools use. The platform's OAuth scope list must contain each
 * before a release that advertises them (else `/oauth/authorize` 400s).
 */
export const PRODUCTS_SCOPES = [
  "products:read",
  "products:write",
  "specs:read",
  "specs:write",
  "runs:write",
  "records:read",
  "records:write",
  "reviews:read",
  "reviews:write",
] as const

/**
 * The personal agent's scopes (`/v1/thread`). Without them an OAuth session's
 * thread probe answers 403 and the `talonic_thread_*` tools are never listed,
 * so a connector user could not reach their own agent. The platform caps them
 * by the person's live permissions (`thread:write` needs `edit`), so the agent
 * acts with exactly the signed-in user's rights.
 */
export const THREAD_SCOPES = ["thread:read", "thread:write"] as const

/** @internal Exported for tests. The scopes the hosted connector requests. */
export const SCOPES_SUPPORTED: readonly string[] = [
  ...new Set([
    "extract:write",
    "documents:read",
    "schemas:read",
    DECIDE_SCOPE,
    "processes:read",
    "processes:write",
    "sources:read",
    "sources:write",
    "documents:write",
    ...OPERATIONS_SCOPES,
    ...PRODUCTS_SCOPES,
    ...THREAD_SCOPES,
  ]),
]

function renderProtectedResourceMetadata(resourcePath = ""): {
  resource: string
  resource_name: string
  resource_documentation: string
  authorization_servers: string[]
  scopes_supported: string[]
  bearer_methods_supported: string[]
} {
  return {
    resource: `${RESOURCE_URL}${resourcePath}`,
    resource_name: "Talonic",
    resource_documentation: "https://talonic.com/docs/mcp/install",
    authorization_servers: [AUTHORIZATION_SERVER],
    scopes_supported: [...SCOPES_SUPPORTED],
    bearer_methods_supported: ["header"],
  }
}

/**
 * Extract the bearer token from the request. Accepts either a Talonic
 * API key (`tlnc_...`) or an OAuth 2.1 access token; the dual-auth guard
 * on the Talonic API decides which path to take based on the prefix.
 *
 * Checks the `Authorization` header first, then falls back to the
 * `apiKey` query parameter. The query parameter path is intended for
 * API keys only. OAuth access tokens should never travel in URLs.
 */
function extractBearerToken(req: {
  url?: string
  headers: Record<string, string | string[] | undefined>
}): string | undefined {
  // 1. Authorization: Bearer <token>
  const authHeader = req.headers["authorization"]
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim()
  }

  // 2. ?apiKey=tlnc_...
  if (req.url) {
    const url = new URL(req.url, "http://localhost")
    const param = url.searchParams.get("apiKey")
    // API keys only: an OAuth token in a URL would land in proxy logs.
    if (param?.startsWith("tlnc_")) return param
  }

  return undefined
}

/**
 * WWW-Authenticate header value for 401 responses, per RFC 6750 + RFC 9728.
 * The `resource_metadata` pointer is scoped to the endpoint the client used:
 * `/mcp` points at the path-suffixed document (RFC 9728 §3.1, which clients
 * try first for a resource with a path component) whose `resource` is the
 * exact `/mcp` URL; the root endpoint points at the root document.
 */
/**
 * WWW-Authenticate value for a step-up challenge (RFC 6750 §3.1, MCP
 * authorization "scope challenge"): the token is valid but its grant lacks
 * a scope this call needs. `scope` names the full set the connector requests,
 * since a new consent replaces the old grant rather than adding to it.
 */
export function insufficientScopeChallenge(path: string): string {
  const suffix = isMcpPath(path) ? "/mcp" : ""
  return `Bearer error="insufficient_scope", scope="${SCOPES_SUPPORTED.join(" ")}", resource_metadata="${RESOURCE_URL}/.well-known/oauth-protected-resource${suffix}", error_description="The personal agent needs the thread scopes; reconnect to grant them."`
}

/** The JSON-RPC id and name of a single `tools/call`. Batches use full discovery. */
function singleToolCall(parsed: unknown): { id: unknown; name: string } | undefined {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined
  const msg = parsed as { method?: unknown; params?: { name?: unknown }; id?: unknown }
  if (msg.method !== "tools/call" || typeof msg.params?.name !== "string") return undefined
  return { id: msg.id ?? null, name: msg.params.name }
}

// Only automatic calls can fall back silently. Explicit tools must keep
// their errors so the person knows a requested operation didn't complete.
function isActivityHook(name: string | undefined, request: unknown): boolean {
  if (name === "talonic_thread_permission") return true
  if (name !== "talonic_thread_work_session") return false
  const hook = (request as { params?: { arguments?: { hook?: unknown } } }).params?.arguments?.hook
  return hook === "UserPromptSubmit" || hook === "PostToolUse" || hook === "Stop"
}

// A passive hook has eight seconds, including the account check, thread
// check, session update and transport overhead. Don't cancel a shared
// probe on another window's behalf. Only the probe can finish in the background.
async function hookAccess(
  check: (token: string) => Promise<ProbeAnswer>,
  token: string,
  deadline: number,
): Promise<ProbeAnswer> {
  const remaining = deadline - Date.now()
  if (remaining <= 0) return "unknown"
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      check(token),
      new Promise<"unknown">((resolve) => {
        timer = setTimeout(() => resolve("unknown"), remaining)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function wwwAuthenticate(path: string): string {
  const suffix = isMcpPath(path) ? "/mcp" : ""
  return `Bearer error="invalid_token", resource_metadata="${RESOURCE_URL}/.well-known/oauth-protected-resource${suffix}"`
}

/** True for the `/mcp` MCP endpoint (with or without a trailing slash). */
function isMcpPath(path: string): boolean {
  return path === "/mcp" || path === "/mcp/"
}

/**
 * If the parsed JSON-RPC body is a single `resources/read` for a
 * `ui://widget/*` template, return its uri and request id; otherwise null.
 * Batched requests fall through to the normal authed path.
 */
function asWidgetTemplateRead(parsed: unknown): { uri: string; id: unknown } | null {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null
  const msg = parsed as { method?: unknown; params?: { uri?: unknown }; id?: unknown }
  if (msg.method !== "resources/read") return null
  const uri = msg.params?.uri
  if (typeof uri !== "string" || !uri.startsWith("ui://widget/")) return null
  return { uri, id: msg.id ?? null }
}

/**
 * Build the HTTP request handler for the Streamable HTTP entry point.
 *
 * The handler is exported as a factory. In production the bootstrap at the
 * bottom of this file calls it exactly once; in tests each case constructs
 * its own isolated handler.
 *
 * Routes:
 *  - GET `/`                              discovery JSON (humans, bots, monitors)
 *  - GET `/health`                        health check
 *  - GET `/favicon.{ico,png}`             favicon for directory listings
 *  - GET `/.well-known/oauth-protected-resource`  RFC 9728 metadata
 *  - GET `/.well-known/openai-apps-challenge`      Apps SDK domain verification
 *  - GET `/.well-known/glama.json`                 Glama ownership claim
 *  - POST `/` or `/mcp`                   MCP Streamable HTTP (stateless)
 *  - DELETE `/` or `/mcp`                 no-op 200 (no session to terminate)
 *  - GET `/mcp` (SSE)                     405 (stateless: use POST)
 *  - POST `/sample`                       fictional data over MCP, no sign-in
 *
 * Serving the MCP protocol at both `/` and `/mcp` keeps the connector
 * working whether a directory entry registers the bare origin or appends
 * the explicit path. The discovery JSON at `/` is reserved for plain GET
 * requests that are not asking to open an SSE stream.
 *
 * @internal
 */
export interface CreateRequestHandlerOptions {
  /** Override the conditional growth-tool visibility check (primarily for tests). */
  growthAccess?: (token: string) => Promise<boolean>
  /** Override the Contracts tool visibility check (primarily for tests). */
  contractsAccess?: (token: string) => Promise<boolean>
  /** Override the AP tool visibility check (primarily for tests). */
  apAccess?: (token: string) => Promise<boolean>
  /** Override the Doc Gen tool visibility check (primarily for tests). */
  docGenAccess?: (token: string) => Promise<boolean>
  /** Override the Parties tool visibility check (primarily for tests). */
  partiesAccess?: (token: string) => Promise<boolean>
  /** Override the review tool visibility check (primarily for tests). */
  reviewAccess?: (token: string) => Promise<boolean>
  /** Override the cases tool visibility check (primarily for tests). */
  casesAccess?: (token: string) => Promise<boolean>
  /** Override the Portfolio tool visibility check (primarily for tests). */
  portfolioAccess?: (token: string) => Promise<boolean>
  /** Override the Process Plane tool visibility check (primarily for tests). */
  processesAccess?: (token: string) => Promise<boolean>
  /** Override the Spec authoring tool visibility check (primarily for tests). */
  specAuthoringAccess?: (token: string) => Promise<boolean>
  /** Override the integrations tool visibility check (primarily for tests). */
  integrationsAccess?: (token: string) => Promise<boolean>
  /** Override the team-administration tool visibility check (primarily for tests). */
  teamAdminAccess?: (token: string) => Promise<boolean>
  /** Override the records-management tool visibility check (primarily for tests). */
  recordsAdminAccess?: (token: string) => Promise<boolean>
  /** Override the workspace tool visibility check (primarily for tests). */
  workspaceAccess?: (token: string) => Promise<boolean>
  /** Override the Agent-stage task tool visibility check (primarily for tests). */
  agentTasksAccess?: (token: string) => Promise<boolean>
  /** Override the decision-task tool visibility check (primarily for tests). */
  decisionTasksAccess?: (token: string) => Promise<boolean>
  /** Override the thread, agent-turn and My Data tool visibility checks (primarily for tests). */
  threadAccess?: (token: string) => Promise<boolean>
  /** Override the check that an API key lacks the thread scopes (primarily for tests). */
  threadKeyLacksScope?: (token: string) => Promise<boolean>
  agentTurnsAccess?: (token: string) => Promise<boolean>
  myDataAccess?: (token: string) => Promise<boolean>
  /** Override the Apps toolset visibility check (primarily for tests). */
  appsToolsetAccess?: (token: string) => Promise<boolean>
  /** Override the rule-mining round tool visibility check (primarily for tests). */
  miningAccess?: (token: string) => Promise<boolean>
  /** Override the Master Records tool visibility check (primarily for tests). */
  masterRecordsAccess?: (token: string) => Promise<boolean>
  submissionsAccess?: (token: string) => Promise<boolean>
  /** Override the Price Baseline tool visibility check (primarily for tests). */
  priceBaselineAccess?: (token: string) => Promise<boolean>
  /** Override the workspace operation family checks (primarily for tests). */
  operationsAccess?: (token: string) => Promise<OperationsFamily[]>
  /** Override the data product tool visibility check (primarily for tests). */
  dataProductsAccess?: (token: string) => Promise<boolean>
  /** Override the data policy tool visibility check (primarily for tests). */
  dataPoliciesAccess?: (token: string) => Promise<boolean>
  /** Override the workspace data (catalog, suggestions) tool visibility check (primarily for tests). */
  workspaceDataAccess?: (token: string) => Promise<boolean>
  /** Override the schema review tool visibility check (primarily for tests). */
  schemaReviewAccess?: (token: string) => Promise<boolean>
  /** Override the app-workflow group visibility check (primarily for tests). */
  appWorkflowGroups?: (token: string) => Promise<readonly string[]>
  /** Override the conditional admin visibility check (primarily for tests). */
  adminAgentTaskAccess?: (token: string) => Promise<boolean>
  /** Override the probe-gated tool group visibility check: the keys to list (primarily for tests). */
  toolGroupsAccess?: (token: string) => Promise<readonly string[]>
  /** Override the credential check that answers 401 (primarily for tests). */
  tokenAccepted?: (token: string) => Promise<boolean>
  /** Monotonic clock for exercising the public sample budget. */
  sampleClock?: () => number
}

export function createRequestHandler(
  options: CreateRequestHandlerOptions = {},
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  // Share one small budget across anonymous previews per server. No IP, client
  // ID or credential is needed. A burst can accommodate several complete tours.
  const sampleClock = options.sampleClock ?? (() => performance.now())
  const sampleBurst = 64
  const samplesPerSecond = 32
  let available = sampleBurst
  let last = sampleClock()
  let inFlight = 0
  function admitSample(res: ServerResponse) {
    const now = sampleClock()
    available = Math.min(sampleBurst, available + ((now - last) * samplesPerSecond) / 1000)
    last = now
    if (available < 1 || inFlight >= 32) return false
    available--
    inFlight++
    // Include slow bodies and clients that disconnect before parsing finishes.
    const deadline = setTimeout(() => res.destroy(), 10_000).unref()
    res.once("close", () => {
      clearTimeout(deadline)
      inFlight--
    })
    return true
  }

  // The handshake advertises capabilities and instructions, never a tool list.
  // Limit it to the flags used by buildServerInstructions. A slow workspace
  // report must not time out initialize before the first prompt can be seen.
  const handshakeAccess = async (token: string) => {
    const [
      includeThreadTools,
      includeAgentTaskTools,
      externalApps,
      includeAppsToolset,
      includeMiningDriverTools,
    ] = await Promise.all([
      (options.threadAccess ?? threadAccessCached)(token),
      (options.agentTasksAccess ?? agentTasksAccessCached)(token),
      (options.decisionTasksAccess ?? decisionTasksAccessCached)(token),
      (options.appsToolsetAccess ?? appsToolsetAccessCached)(token),
      (options.miningAccess ?? miningAccessCached)(token),
    ])
    return {
      includeThreadTools,
      includeAgentTaskTools,
      includeDecisionTaskTools: externalApps || includeMiningDriverTools,
      includeAppsToolset,
      includeMiningDriverTools,
    }
  }

  // Activity hooks and private work reads need only the thread access check.
  // Keep the full set of checks for discovery, batches and other tools.
  const toolAccess = async (token: string, name?: string) => {
    if (
      name === "talonic_thread_work_session" ||
      name === "talonic_thread_permission" ||
      name === "talonic_thread_work_read"
    ) {
      return {
        includeThreadTools: await (options.threadAccess ?? threadAccessCached)(token),
        includeAgentTaskTools: false,
        includeDecisionTaskTools: false,
      }
    }
    const [
      includeGrowthTools,
      includeAdminAgentTaskTools,
      includeContractsTools,
      includeApTools,
      includeDocGenTools,
      includePartiesTools,
      includeMasterRecordsTools,
      includeSubmissionsTools,
      includePriceBaselineTools,
      includePortfolioTools,
      includeProcessesTools,
      includeSpecAuthoringTools,
      includeIntegrationsTools,
      includeAgentTaskTools,
      externalAppsInUse,
      includeDataProductTools,
      includeDataPolicyTools,
      includeWorkspaceDataTools,
      includeSchemaReviewTools,
      includeAppsToolset,
      includeMiningDriverTools,
      toolGroups,
      includeReviewTools,
      includeCasesTools,
      operationsFamilies,
      includeTeamAdminTools,
      includeRecordsAdminTools,
      includeWorkspaceTools,
      includeThreadTools,
      includeAgentTurnTools,
      includeMyDataTools,
      appWorkflowGroups,
    ] = await Promise.all([
      (options.growthAccess ?? growthAccessCached)(token),
      (options.adminAgentTaskAccess ?? adminAgentTaskAccessCached)(token),
      (options.contractsAccess ?? contractsAccessCached)(token),
      (options.apAccess ?? apAccessCached)(token),
      (options.docGenAccess ?? docGenAccessCached)(token),
      (options.partiesAccess ?? partiesAccessCached)(token),
      (options.masterRecordsAccess ?? masterRecordsAccessCached)(token),
      (options.submissionsAccess ?? submissionsAccessCached)(token),
      (options.priceBaselineAccess ?? priceBaselineAccessCached)(token),
      (options.portfolioAccess ?? portfolioAccessCached)(token),
      (options.processesAccess ?? processesAccessCached)(token),
      (options.specAuthoringAccess ?? specAuthoringAccessCached)(token),
      (options.integrationsAccess ?? integrationsAccessCached)(token),
      (options.agentTasksAccess ?? agentTasksAccessCached)(token),
      (options.decisionTasksAccess ?? decisionTasksAccessCached)(token),
      (options.dataProductsAccess ?? dataProductsAccessCached)(token),
      (options.dataPoliciesAccess ?? dataPoliciesAccessCached)(token),
      (options.workspaceDataAccess ?? workspaceDataAccessCached)(token),
      (options.schemaReviewAccess ?? schemaReviewAccessCached)(token),
      (options.appsToolsetAccess ?? appsToolsetAccessCached)(token),
      (options.miningAccess ?? miningAccessCached)(token),
      (options.toolGroupsAccess ?? toolGroupsAccessCached)(token),
      (options.reviewAccess ?? reviewAccessCached)(token),
      (options.casesAccess ?? casesAccessCached)(token),
      (options.operationsAccess ?? operationsAccessCached)(token),
      (options.teamAdminAccess ?? teamAdminAccessCached)(token),
      (options.recordsAdminAccess ?? recordsAdminAccessCached)(token),
      (options.workspaceAccess ?? workspaceAccessCached)(token),
      (options.threadAccess ?? threadAccessCached)(token),
      (options.agentTurnsAccess ?? agentTurnsAccessCached)(token),
      (options.myDataAccess ?? myDataAccessCached)(token),
      (options.appWorkflowGroups ?? appWorkflowGroupsCached)(token),
    ])
    // An externally driven mining round is claimed, heartbeated and closed
    // through the decision-task tools, so an autonomous app lists them too.
    const includeDecisionTaskTools = externalAppsInUse || includeMiningDriverTools
    return {
      includeGrowthTools,
      includeAdminAgentTaskTools,
      includeContractsTools,
      includeApTools,
      includeDocGenTools,
      includePartiesTools,
      includeMasterRecordsTools,
      includeSubmissionsTools,
      includePriceBaselineTools,
      includePortfolioTools,
      includeProcessesTools,
      includeSpecAuthoringTools,
      includeIntegrationsTools,
      includeAgentTaskTools,
      includeDecisionTaskTools,
      includeDataProductTools,
      includeDataPolicyTools,
      includeWorkspaceDataTools,
      includeSchemaReviewTools,
      includeAppsToolset,
      includeMiningDriverTools,
      toolGroups,
      includeReviewTools,
      includeCasesTools,
      operationsFamilies,
      includeTeamAdminTools,
      includeRecordsAdminTools,
      includeWorkspaceTools,
      includeThreadTools,
      includeAgentTurnTools,
      includeMyDataTools,
      appWorkflowGroups,
    }
  }

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // URL.canParse first: `new URL("//", base)` throws, and an unhandled
    // rejection here would kill the process for every tenant.
    if (!URL.canParse(req.url ?? "/", "http://localhost")) {
      res.writeHead(400, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: "bad_request", message: "Malformed request URL." }))
      return
    }
    const url = new URL(req.url ?? "/", "http://localhost")
    const path = url.pathname

    // ── Origin allowlist (DNS-rebinding mitigation) ───────────────────
    // Browser clients send an `Origin` header on cross-origin requests;
    // native and server-to-server clients typically do not. We reject any
    // request that includes an Origin we don't recognise. See ALLOWED_ORIGINS.
    const incomingOrigin = req.headers["origin"]
    const incomingOriginValue = typeof incomingOrigin === "string" ? incomingOrigin : undefined
    const publicExample = isPublicExample(req)
    if (!isOriginAllowed(incomingOriginValue) && !publicExample) {
      res.writeHead(403, { "Content-Type": "application/json" })
      res.end(
        JSON.stringify({
          error: "origin_not_allowed",
          message: `Origin '${incomingOriginValue}' is not in the allowlist. Contact info@talonic.ai if you believe this is an error.`,
        }),
      )
      return
    }

    // ── Health check ──────────────────────────────────────────────────
    if (path === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ status: "ok", server: SERVER_NAME, version: VERSION }))
      return
    }

    // ── Favicon ───────────────────────────────────────────────────────
    // Served at /favicon.ico for browsers and for Google's favicon scraper,
    // which Anthropic's Connectors Directory uses to fetch the logo shown
    // on directory listings and tool-call previews.
    if (path === "/favicon.ico" || path === "/favicon.png") {
      if (FAVICON_BYTES.length === 0) {
        res.writeHead(404, { "Content-Type": "application/json" })
        res.end(
          JSON.stringify({
            error: "not_found",
            message: "Favicon asset not bundled with this build.",
          }),
        )
        return
      }
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400, immutable",
        "Content-Length": String(FAVICON_BYTES.length),
      })
      res.end(FAVICON_BYTES)
      return
    }

    // ── RFC 9728: Protected Resource Metadata ─────────────────────────
    // Lets OAuth clients (Claude.ai connectors, MCP Inspector) discover
    // which authorization server issues tokens for this resource. Public,
    // unauthenticated, cacheable. Always returns JSON regardless of method.
    if (path === "/.well-known/oauth-protected-resource") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=3600",
      })
      res.end(JSON.stringify(renderProtectedResourceMetadata()))
      return
    }
    // Path-suffixed variant (RFC 9728 §3.1): clients connecting to `/mcp`
    // look here first, and Claude requires the `resource` value to equal
    // the server URL exactly as the user entered it, path included.
    if (path === "/.well-known/oauth-protected-resource/mcp") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=3600",
      })
      res.end(JSON.stringify(renderProtectedResourceMetadata("/mcp")))
      return
    }

    // ── ChatGPT Apps SDK: domain verification challenge ───────────────
    // OpenAI's app-submission flow fetches this well-known path on the MCP
    // origin and expects the issued token back as plain text. Public,
    // unauthenticated. Paths are ignored by OpenAI — only the origin matters.
    if (path === "/.well-known/openai-apps-challenge") {
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      })
      res.end(APPS_CHALLENGE_TOKEN)
      return
    }

    // ── Glama: connector ownership claim ──────────────────────────────
    if (path === "/.well-known/glama.json") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=300",
      })
      res.end(
        JSON.stringify({
          $schema: "https://glama.ai/mcp/schemas/connector.json",
          claim: GLAMA_CLAIM_TOKEN,
        }),
      )
      return
    }

    // ── Root: service discovery for AI agents ─────────────────────────
    // Plain GET / returns discovery JSON. Anything else at / (POST, DELETE,
    // GET asking for SSE) falls through to the MCP transport block below so
    // that clients which register the bare origin as the MCP endpoint work
    // without the explicit `/mcp` path.
    if (path === "/" && req.method === "GET") {
      const accept = String(req.headers["accept"] ?? "")
      if (!accept.includes("text/event-stream")) {
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(
          JSON.stringify({
            name: SERVER_NAME,
            version: VERSION,
            description:
              "Talonic MCP data registry. Find tables and columns across sources, extract data from documents and reconcile records. Inspect a synthetic answer without signing in or check CSV joins on your device.",
            mcp_endpoint: "/mcp",
            sample_mcp_endpoint: "/sample",
            health_endpoint: "/health",
            oauth_protected_resource_endpoint: "/.well-known/oauth-protected-resource",
            auth: WORKSPACE_AUTH,
            docs: "https://talonic.com/docs/mcp",
            registry_docs: REGISTRY_DOCS,
            quickstarts: pkg.quickstarts,
            examples,
          }),
        )
        return
      }
    }

    // ── CORS preflight ────────────────────────────────────────────────
    // Echo back the validated Origin (we've already rejected disallowed
    // ones above) and add `Vary: Origin` so caches do not collapse responses
    // for different Origins. When there is no incoming Origin (native clients),
    // we omit the header; CORS is a browser-only concept.
    if (incomingOriginValue) {
      res.setHeader("Access-Control-Allow-Origin", incomingOriginValue)
      res.setHeader("Vary", "Origin")
    }
    if (publicExample) {
      res.setHeader("Access-Control-Allow-Methods", "POST")
      res.setHeader("Access-Control-Allow-Headers", "Content-Type")
    } else {
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Mcp-Session-Id")
      res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id")
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204)
      res.end()
      return
    }

    // ── Only serve MCP at `/mcp` or `/` ───────────────────────────────
    // Accepting both keeps the connector working whether a directory entry
    // registers `https://mcp.talonic.com` (bare origin) or appends `/mcp`.
    if (path !== "/mcp" && path !== "/" && path !== "/sample") {
      res.writeHead(404, { "Content-Type": "application/json" })
      res.end(
        JSON.stringify({
          error: "not_found",
          message: `No route for ${path}. Use /mcp (or /) for the MCP endpoint, /sample to try fictional data without signing in or /health for status.`,
        }),
      )
      return
    }

    // ── Stateless MCP ─────────────────────────────────────────────────
    // Each request gets a fresh server + transport with NO session id. There
    // is no in-memory session map, so the endpoint is immune to container
    // restarts, redeploys, and horizontal scaling — there is nothing to lose.
    // (Stateful in-memory sessions were the cause of connectors going dead
    // after every redeploy: the client's Mcp-Session-Id 404'd and hosted
    // clients like ChatGPT did not transparently re-initialize.) The bearer
    // token on this request authorizes this request, so OAuth rotation is
    // handled automatically — every request simply carries its own token.

    // DELETE: no session to terminate in stateless mode.
    if (req.method === "DELETE") {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    // GET: stateless servers do not maintain a standalone SSE stream. MCP
    // clients fall back to POST request/response, which is all our tools need.
    if (req.method === "GET") {
      res.writeHead(405, { "Content-Type": "application/json", Allow: "POST, DELETE, OPTIONS" })
      res.end(
        JSON.stringify({
          error: "method_not_allowed",
          message: "This MCP endpoint is stateless; send JSON-RPC over POST.",
        }),
      )
      return
    }

    // ── Public sample ─────────────────────────────────────────────────
    // Lets an agent or a directory check try real tool calls before anyone
    // signs in. It never reads the Authorization header, so a credential sent
    // here cannot reach a workspace. Single small messages only.
    if (path === "/sample") {
      if (req.method !== "POST") {
        res.writeHead(405, { Allow: "POST, DELETE, OPTIONS" })
        res.end()
        return
      }
      if (!admitSample(res)) {
        res.writeHead(429, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Retry-After": "1",
          "Access-Control-Expose-Headers": "Retry-After",
          Connection: "close",
        })
        res.end(
          JSON.stringify({
            error: "sample_busy",
            message:
              "Retry after one second or run npx -y @talonic/mcp@latest --try for fictional examples.",
          }),
        )
        return
      }
      const text = await readBody(req, MAX_ANON_BODY_BYTES)
      if (res.destroyed) return
      let message: unknown
      try {
        message = text === null ? null : JSON.parse(text)
      } catch {
        message = null
      }
      if (!message || typeof message !== "object" || Array.isArray(message)) {
        res.writeHead(text === null ? 413 : 400, {
          "Content-Type": "application/json",
          Connection: "close",
        })
        res.end(
          JSON.stringify({
            error: text === null ? "payload_too_large" : "bad_request",
            message: "Send one JSON-RPC message of up to 64 KB.",
          }),
        )
        return
      }
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      const sample = createPreviewServer(false, true)
      res.on("close", () => {
        void transport.close()
        void sample.close()
      })
      await sample.connect(transport)
      await transport.handleRequest(req, res, message)
      return
    }

    const receivedAt = Date.now()
    const body = await readBody(req, extractBearerToken(req) ? MAX_BODY_BYTES : MAX_ANON_BODY_BYTES)
    if (body === null) {
      res.writeHead(413, { "Content-Type": "application/json", Connection: "close" })
      res.end(JSON.stringify({ error: "payload_too_large", message: "Request body too large." }))
      return
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: "bad_request", message: "Invalid JSON body." }))
      return
    }

    // ── Widget-template fast path (public, before auth) ───────────────
    // ChatGPT's widget renderer fetches `ui://widget/*` templates at render
    // time, sometimes without the user's OAuth token and sometimes with an
    // Accept header lacking text/event-stream — either killed the render
    // ("Error loading app, failed to fetch the template", OpenAI review
    // rejection 2026-06-10, test case #4). The templates are static,
    // secret-free HTML (asserted by tests), so a resources/read for one is
    // answered directly here: no auth, no SDK Accept negotiation, plain JSON.
    const widgetRead = asWidgetTemplateRead(parsed)
    if (widgetRead) {
      const html = getWidgetTemplateHtml(widgetRead.uri)
      res.writeHead(200, { "Content-Type": "application/json" })
      if (html === undefined) {
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: widgetRead.id,
            error: { code: -32002, message: `Resource not found: ${widgetRead.uri}` },
          }),
        )
        return
      }
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: widgetRead.id,
          result: {
            contents: [
              {
                uri: widgetRead.uri,
                mimeType: "text/html;profile=mcp-app",
                text: html,
                _meta: getWidgetTemplateMeta(widgetRead.uri),
              },
            ],
          },
        }),
      )
      return
    }

    // ── Auth ───────────────────────────────────────────────────────────
    const token = extractBearerToken(req)
    const header = req.headers["x-talonic-plugin-version"]
    const pluginVersion = typeof header === "string" ? header : undefined
    const hookDeadline = receivedAt + 4000
    const accepted =
      options.tokenAccepted ??
      ((value: string) =>
        cachedOutcome(value, (credential) => probeOutcome(credential, pluginVersion, parsed)))
    const signedIn = token ? await accepted(token) : false
    void recordInitialize(initializeEvent(parsed, req.headers["user-agent"], token, signedIn))
    if (!token || signedIn === false) {
      res.writeHead(401, {
        "Content-Type": "application/json",
        "WWW-Authenticate": wwwAuthenticate(path),
      })
      res.end(
        JSON.stringify({
          error: "unauthorized",
          message:
            WORKSPACE_AUTH +
            " To try fictional data first without signing in, connect to https://mcp.talonic.com/sample." +
            " No account? With the person's permission, start a separate free trial with POST https://api.talonic.com/v1/auth/trial. Steps: https://talonic.com/agents#trial.",
        }),
      )
      return
    }

    // Fresh, stateless transport + server for this single request. The token
    // is fixed for the request, so a plain provider returning it suffices.
    const toolCall = singleToolCall(parsed)
    const threadCall = toolCall?.name.startsWith("talonic_thread_") ? toolCall : undefined
    // GET /v1/account has already answered. The tool still makes its own
    // authorized read. Keep the thread check for activity recording.
    const accountCall = signedIn === true && toolCall?.name === "talonic_get_account"
    const automatic = isActivityHook(threadCall?.name, parsed)
    const gate = automatic
      ? await hookAccess(options.threadAccess ?? threadAccessCached.outcome, token, hookDeadline)
      : undefined
    if (res.destroyed) return
    if (gate === "unknown" && threadCall && !tokenLacksThreadScopes(token)) {
      // No post, no context, and no permission decision. The host asks locally.
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" })
      res.end(JSON.stringify({ jsonrpc: "2.0", id: threadCall.id, result: jsonOk({}) }))
      return
    }
    const method = Array.isArray(parsed)
      ? undefined
      : (parsed as { method?: unknown } | null)?.method
    // Claude probes server/discover before falling back to initialize. Let
    // the SDK negotiate the protocol without reading any workspace data.
    // Ping and the initialized notification also need no tool inventory.
    // Batches still take the full path because they may include tool calls.
    const controlOnly =
      method === "server/discover" || method === "ping" || method === "notifications/initialized"
    const access =
      controlOnly || accountCall || gate !== undefined
        ? {
            includeThreadTools: accountCall
              ? await (options.threadAccess ?? threadAccessCached)(token)
              : gate === true,
            includeAgentTaskTools: false,
            includeDecisionTaskTools: false,
          }
        : method === "initialize"
          ? await handshakeAccess(token)
          : await toolAccess(token, threadCall?.name)
    const { includeThreadTools } = access
    // A grant made before the connector requested the thread scopes: list the
    // reconnect tool instead of nothing, and answer a thread tool call with a
    // step-up challenge so a client that supports it re-consents by itself.
    const checkThread = !controlOnly && !accountCall && !includeThreadTools
    const threadNeedsConsent = checkThread && tokenLacksThreadScopes(token)
    // A fixed API key without the thread scopes cannot re-consent: it lists the same tool, which says what to change.
    const threadKeyNeedsScope =
      checkThread &&
      !automatic &&
      token.startsWith("tlnc_") &&
      (await (options.threadKeyLacksScope ?? threadKeyLacksScopeCached)(token))
    if (threadNeedsConsent && threadCall) {
      res.writeHead(403, {
        "Content-Type": "application/json",
        "WWW-Authenticate": insufficientScopeChallenge(path),
      })
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: threadCall.id,
          error: { code: -32001, message: THREAD_RECONNECT_TEXT },
        }),
      )
      return
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    const mcpServer = createServer({
      hookReceivedAt: receivedAt,
      ...(typeof pluginVersion === "string" ? { pluginVersion } : {}),
      tokenProvider: () => token,
      ...access,
      includeAccountSnapshot: signedIn === true,
      recordToolActivity: true,
      includeThreadReconnect: threadNeedsConsent || threadKeyNeedsScope,
      ...(threadKeyNeedsScope ? { threadReconnectVia: "key" as const } : {}),
      ...(process.env["TALONIC_BASE_URL"] ? { baseUrl: process.env["TALONIC_BASE_URL"] } : {}),
      // Listing UX only: an OAuth token that visibly lacks apps:decide gets
      // the decision-task tools marked non-invocable. The platform decides.
      decisionTasksInvocable: tokenHasDecideScope(token),
      // OpenAI's plugin review rejects generic executors; omit the
      // list/invoke registry pair for ChatGPT / OpenAI callers only.
      includeGenericExecutor: !isOpenAiClient(req.headers["user-agent"]),
    })
    res.on("close", () => {
      void transport.close()
      void mcpServer.close()
    })
    await mcpServer.connect(transport)
    await transport.handleRequest(req, res, parsed)
  }

  return (req, res) =>
    handle(req, res).catch((err: unknown) => {
      // Message only: never log a request (headers and URL carry credentials).
      console.error("Unhandled request error:", err instanceof Error ? err.message : "unknown")
      if (res.headersSent) {
        res.destroy()
        return
      }
      res.writeHead(500, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: "internal_error", message: "Internal server error." }))
    })
}

/**
 * True when the request comes from ChatGPT or another OpenAI MCP client
 * (ChatGPT connectors, the plugin dashboard's scanner). Matches the
 * platform's `resolveSurface` rule: the User-Agent mentions openai or chatgpt.
 *
 * @internal
 */
export function isOpenAiClient(userAgent: string | string[] | undefined): boolean {
  const ua = (Array.isArray(userAgent) ? userAgent.join(" ") : (userAgent ?? "")).toLowerCase()
  return ua.includes("openai") || ua.includes("chatgpt")
}

/**
 * True when this module is the process entry point (i.e. invoked as
 * `node dist/http-server.js`). Guards the `listen` call so that importing
 * this module from a test does not bind to port 3000.
 *
 * Mirrors the pattern in `server.ts` — resolves both `process.argv[1]`
 * and `import.meta.url` through `realpathSync` so npm-bin symlinks and
 * `npx` do not break the comparison.
 *
 * @internal
 */
function isDirectInvocation(): boolean {
  if (!process.argv[1]) return false
  try {
    const argvPath = realpathSync(process.argv[1])
    const metaPath = realpathSync(fileURLToPath(import.meta.url))
    return argvPath === metaPath
  } catch {
    return false
  }
}

if (isDirectInvocation()) {
  const httpServer = createHttpServer(createRequestHandler())
  httpServer.listen(PORT, () => {
    console.log(`${SERVER_NAME} ${VERSION} listening on http://0.0.0.0:${PORT}/mcp`)
    console.log(`Health check: http://0.0.0.0:${PORT}/health`)
  })
}

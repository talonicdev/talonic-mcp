import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import {
  apiHttpError,
  jsonOk,
  toolError,
  validationError,
  zUuid,
  type ToolResult,
} from "./_shared.js"
import { resolveFetch, accessCheckHeaders } from "./_http.js"

/**
 * Growth analytics tools — Talonic-internal.
 *
 * These wrap the platform's `/v1/growth/*` read surface, which is gated by
 * `GrowthReaderGuard` server-side: the OAuth user (hosted connector) or the
 * API key's creator (stdio) must be an active Talonic superadmin or a listed
 * growth reader, or every call 403s. Registration is therefore conditional — both entrypoints
 * call {@link probeGrowthAccess} first and only register these tools when the
 * probe passes, so customers never see them in a tools listing. The probe is
 * a UX nicety, never the security boundary: the platform re-checks the
 * principal on every request.
 *
 * Deliberately absent from the public docs surfaces (`src/content/`,
 * `docs/sections.json`) — an internal surface has no place in customer docs.
 */

const DEFAULT_BASE = "https://api.talonic.com"

/** Trailing windows the ranged growth reads accept. */
const RANGES = ["7d", "30d", "90d"] as const

/**
 * GET a `/v1/growth/*` route with the caller's bearer; shapes errors like every other tool.
 *
 * @internal Shared with `growth-reads.ts`.
 */
export async function growthGet(
  getToken: () => string,
  baseUrl: string | undefined,
  path: string,
  params: Record<string, string | undefined>,
  opts: GrowthGetOpts = {},
): Promise<ToolResult> {
  try {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, v)
    const url = `${baseUrl ?? DEFAULT_BASE}/v1/growth/${path}${qs.size ? `?${qs}` : ""}`
    const res = await resolveFetch(getToken)(url, {
      headers: { Authorization: `Bearer ${getToken()}`, Accept: "application/json" },
    })
    if (res.status === 403) {
      const reason = opts.notYetOn404 ? await platformMessage(res) : null
      return toolError(
        new Error(
          (opts.identified
            ? "This growth read needs identified growth access (a superadmin, or a growth reader at the identified level). " +
              "Sign in to the connector with such a Talonic staff account (or use an API key created by one)."
            : "Talonic growth analytics require a superadmin or growth-reader account. " +
              "Sign in to the connector with your Talonic staff account (or use an API key created by one).") +
            (reason ? ` Reason given: ${reason}` : ""),
        ),
      )
    }
    if (res.status === 404 && opts.notYetOn404) {
      return notAvailableYet(path, await platformMessage(res))
    }
    if (res.status === 409 && opts.notYetOn404) {
      return jsonOk({
        available: false,
        route: `/v1/growth/${path}`,
        message:
          "This growth data is still being prepared on this Talonic deployment, so nothing can be said about it yet. " +
          "Report that to the user; do not read it as zero.",
      })
    }
    if (!res.ok) {
      return toolError(await apiHttpError(res))
    }
    return jsonOk(await res.json())
  } catch (err) {
    return toolError(err)
  }
}

interface GrowthGetOpts {
  /** The read needs the identified growth level: a 403 says so. */
  identified?: boolean
  /**
   * The route ships in a pending platform release: a 404 answers "not available on this deployment yet" as a
   * normal result instead of an error, so an agent reports it rather than retrying or guessing ids. A 409 (its data is
   * not built yet) is answered the same way, and a 403 carries the platform's reason.
   */
  notYetOn404?: boolean
}

/**
 * The platform's own reason for a refusal, when it gave one (e.g. "Growth data is not published on this deployment.").
 * Nest's default "Cannot GET /v1/growth/..." for an unknown route carries nothing useful and is dropped. Only the
 * `message` field is read; the body is never logged.
 */
async function platformMessage(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { message?: unknown }
    const msg = typeof body?.message === "string" ? body.message : null
    return msg && !/^Cannot (GET|POST)\b/.test(msg) ? msg.slice(0, 300) : null
  } catch {
    return null
  }
}

/** Non-error result for a growth route this deployment does not serve yet. */
function notAvailableYet(path: string, reason: string | null): ToolResult {
  return jsonOk({
    available: false,
    route: `/v1/growth/${path}`,
    message:
      "This growth read is not available on this Talonic deployment yet. It ships in a pending platform release; " +
      "report that to the user instead of retrying.",
    ...(reason ? { reason } : {}),
  })
}

/**
 * True when the credential's principal passes the platform's superadmin gate
 * (`GET /v1/growth/access` → 200). Used by both entrypoints to decide whether
 * to register the growth tools for this session. Any failure — 401/403,
 * network error, timeout — resolves `false`; never throws.
 *
 * @public
 */
export async function probeGrowthAccess(token: string, baseUrl?: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl ?? DEFAULT_BASE}/v1/growth/access`, {
      headers: accessCheckHeaders(token),
      signal: AbortSignal.timeout(5_000),
    })
    return res.ok
  } catch {
    return false
  }
}

const rangeArg = z.enum(RANGES).optional().describe("Trailing window (default 30d).")

interface RangeArgs {
  range?: (typeof RANGES)[number]
}

const FUNNEL_DESCRIPTION = [
  "Read Talonic's agentic product funnel: WAEW (weekly active extracting workspaces — the North Star),",
  "time-to-first-extraction p50/p90 + 24h activation rate, W2/W4 creation-cohort retention, and",
  "acquisition by surface (claude_ai, cursor, raw_api, ...).",
  "",
  "USE WHEN: asked about WAEW, activation, retention, or which surfaces drive extractions.",
  "INTERNAL: Talonic-superadmin-only; other accounts are rejected by the platform.",
  "ARGS: range (optional: 7d | 30d | 90d, default 30d).",
  "RETURNS: { configured, rangeDays, waew, ttfe, retention[], bySurface[] } — configured:false means PostHog is unwired, not zero usage.",
].join("\n")

const FUNNELS_DESCRIPTION = [
  "Read Talonic's website conversion funnels: Platform registration (Visit → Sign-up click → Account created → Activated)",
  "and Sales call booking (Visit → Book-demo click → Contact page → Demo booked).",
  "",
  "USE WHEN: asked about signups, activation counts, demo bookings, or website conversion.",
  "INTERNAL: Talonic-superadmin-only; other accounts are rejected by the platform.",
  "ARGS: range (optional: 7d | 30d | 90d, default 30d).",
  "RETURNS: { rangeDays, funnels[] } — each stage carries { count, pending }; pending:true means that stage's source is not wired yet, not zero.",
].join("\n")

const TRAFFIC_DESCRIPTION = [
  "Read talonic.com traffic: visitors, pageviews, top pages, and referrers split into AI assistants",
  "(ChatGPT, Claude, Perplexity, ...) vs other domains.",
  "",
  "USE WHEN: asked about website traffic, top pages, or how many visitors AI assistants refer.",
  "INTERNAL: Talonic-superadmin-only; other accounts are rejected by the platform.",
  "ARGS: range (optional: 7d | 30d | 90d, default 30d).",
  "RETURNS: { configured, visitors, pageviews, topPages[], topReferrers[], aiReferrers[] }.",
].join("\n")

const TOOLS_USAGE_DESCRIPTION = [
  "Read anonymous visitor behavior on the free tools at talonic.com/tools: views, attempt/success/bounce",
  "rates, dwell, CTA clicks, per-tool leaderboard, and country/device/acquisition splits.",
  "",
  "USE WHEN: asked how the free tools perform, which tools convert, or where tool visitors come from.",
  "INTERNAL: Talonic-superadmin-only; other accounts are rejected by the platform.",
  "ARGS: all optional — range (today | 7d | 30d | 90d | all, default 30d), tool (slug), category, country (ISO code), device (desktop | mobile | tablet), source (utm/referrer key), funnel_stage (attempted | succeeded | downloaded | cta).",
  "RETURNS: the Tools Usage dashboard payload: totals, rates, tools[] leaderboard, breakdowns, trend. Rates are ratios of independent counts, not per-visitor funnels.",
].join("\n")

const toolsUsageInput = {
  range: z.enum(["today", "7d", "30d", "90d", "all"]).optional().describe("Window (default 30d)."),
  tool: z.string().optional().describe("Restrict to one tool slug (e.g. 'pdf-to-csv')."),
  category: z.string().optional().describe("Restrict to a tool category."),
  country: z.string().optional().describe("Restrict to a visitor country (ISO code, e.g. 'DE')."),
  device: z.string().optional().describe("Restrict to a device type: desktop, mobile, or tablet."),
  source: z
    .string()
    .optional()
    .describe("Restrict to an acquisition source (UTM value or referrer host)."),
  funnel_stage: z
    .enum(["attempted", "succeeded", "downloaded", "cta"])
    .optional()
    .describe("Keep only tools with at least one event at this funnel stage."),
}

interface ToolsUsageArgs {
  range?: string
  tool?: string
  category?: string
  country?: string
  device?: string
  source?: string
  funnel_stage?: string
}

const pageArgs = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Rows per page (default 100, max 500)."),
  offset: z.number().int().min(0).optional().describe("Rows to skip, for paging."),
}

const ATTRIBUTION_DESCRIPTION = [
  "Read where conversions come from: per landing page or per source, the page views, website conversions",
  "(total and per event, e.g. lead_submitted, demo_booked), signups and activated signups.",
  "",
  "USE WHEN: asked which landing pages or sources produce leads, demo bookings or signups.",
  "INTERNAL: Talonic growth data; other accounts are rejected by the platform.",
  "ARGS: range (optional: 7d | 30d | 90d, default 30d), by (optional: landing_page | source, default landing_page).",
  "RETURNS: { rangeDays, by, rows[] } with each row { key, page_views, conversions, by_event, signups, activated }. Page views are anonymous event counts, conversions and signups are people: three independent totals, not a per-visitor funnel. Signups without stored attribution fall under '(unknown)'.",
].join("\n")

const EVENTS_DESCRIPTION = [
  "List identified website conversions (any event the website sent with an email: lead forms, demo bookings, ...),",
  "newest first, with landing page, UTM tags, referrer and the event's own properties.",
  "",
  "USE WHEN: asked who converted, to check that a new website event arrives, or to inspect one person's conversions.",
  "INTERNAL: Talonic growth data, contains personal data (emails); other accounts are rejected by the platform.",
  "ARGS: all optional: range (7d | 30d | 90d, default all time), event (exact name), email, source (UTM source or referrer host), limit, offset.",
  "RETURNS: { events[], total, limit, offset }; hubspot_synced_at is null until the row reached HubSpot.",
].join("\n")

const SIGNUPS_DESCRIPTION = [
  "List platform signups, newest first: email, signup method, organisation, where they came from",
  "(acquisition + acquisition_origin: 'signup' = stored at signup, 'lead' = inherited from an earlier website conversion) and usage so far.",
  "",
  "USE WHEN: asked who signed up, from which source or landing page, or what a signup did afterwards.",
  "INTERNAL: Talonic growth data, contains personal data (emails); other accounts are rejected by the platform.",
  "ARGS: all optional: range (7d | 30d | 90d, default all time), limit, offset.",
  "RETURNS: { signups[], total, limit, offset }. private:true marks a personal (non-company) signup; documents and credits_used are per user for those only, company usage lives in talonic_growth_accounts.",
].join("\n")

const ACCOUNTS_DESCRIPTION = [
  "List usage per organisation, newest first: users, last login, documents (total and last 30 days),",
  "API calls and credits (last 30 days), plan, status, and where its first user came from.",
  "",
  "USE WHEN: asked how much an organisation uses Talonic, which accounts are active, or usage by acquisition source.",
  "INTERNAL: Talonic growth data; other accounts are rejected by the platform.",
  "ARGS: limit, offset (both optional).",
  "RETURNS: { accounts[], total, limit, offset }. Personal signups are not organisations; they are in talonic_growth_signups.",
].join("\n")

interface PageArgs {
  limit?: number
  offset?: number
}

const page = (a: PageArgs) => ({ limit: a.limit?.toString(), offset: a.offset?.toString() })

/** @internal Exported for unit testing. */
export async function handleGrowthAttribution(
  getToken: () => string,
  baseUrl: string | undefined,
  args: RangeArgs & { by?: string },
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "attribution", { range: args.range, by: args.by })
}

/** @internal Exported for unit testing. */
export async function handleGrowthEvents(
  getToken: () => string,
  baseUrl: string | undefined,
  args: RangeArgs & PageArgs & { event?: string; email?: string; source?: string },
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "events", {
    range: args.range,
    event: args.event,
    email: args.email,
    source: args.source,
    ...page(args),
  })
}

/** @internal Exported for unit testing. */
export async function handleGrowthSignups(
  getToken: () => string,
  baseUrl: string | undefined,
  args: RangeArgs & PageArgs,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "signups", { range: args.range, ...page(args) })
}

/** @internal Exported for unit testing. */
export async function handleGrowthAccounts(
  getToken: () => string,
  baseUrl: string | undefined,
  args: PageArgs,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "accounts", page(args))
}

const SITE_EVENTS_DESCRIPTION = [
  "Count anonymous website events (page views, CTA clicks, and any custom event the website sends, e.g. a calculator",
  "interaction), grouped by one dimension.",
  "",
  "USE WHEN: asked which website events exist, how often a custom event fired, or how one splits by page, source or one of its own properties.",
  "INTERNAL: Talonic growth data; other accounts are rejected by the platform.",
  "ARGS: all optional: range (7d | 30d | 90d, default 30d), event (exact name), page (exact path), by (event | utc_day | page | landing_page | source | country | device | prop:<key>, default event). prop:<key> groups by a property the website attached to the event.",
  "RETURNS: { rangeDays, by, rows[] } with each row { key, count, first_seen, last_seen }. Event counts, never visitors: anonymous events carry no visitor identity.",
].join("\n")

interface SiteEventsArgs extends RangeArgs {
  event?: string
  page?: string
  by?: string
}

/** @internal Exported for unit testing. */
export async function handleGrowthSiteEvents(
  getToken: () => string,
  baseUrl: string | undefined,
  args: SiteEventsArgs,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "site-events", {
    range: args.range,
    event: args.event,
    page: args.page,
    by: args.by,
  })
}

/** @internal Exported for unit testing. */
export async function handleGrowthFunnel(
  getToken: () => string,
  baseUrl: string | undefined,
  args: RangeArgs,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "funnel", { range: args.range })
}

/** @internal Exported for unit testing. */
export async function handleGrowthFunnels(
  getToken: () => string,
  baseUrl: string | undefined,
  args: RangeArgs,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "funnels", { range: args.range })
}

/** @internal Exported for unit testing. */
export async function handleGrowthTraffic(
  getToken: () => string,
  baseUrl: string | undefined,
  args: RangeArgs,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "traffic", { range: args.range })
}

/** @internal Exported for unit testing. */
export async function handleGrowthToolsUsage(
  getToken: () => string,
  baseUrl: string | undefined,
  args: ToolsUsageArgs,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "tools-usage", {
    range: args.range,
    tool: args.tool,
    category: args.category,
    country: args.country,
    device: args.device,
    source: args.source,
    funnelStage: args.funnel_stage,
  })
}

// ── Signup journey, lifecycle, cohorts, engagement, what changed (pending platform release) ─────────────────────

/** @internal Shared with `growth-reads.ts`. */
export const NAMED_READ = "The platform records who read it."

/** @internal Shared with `growth-reads.ts`. */
export const NOT_YET =
  "On a deployment without this route yet, returns { available: false, message } instead of an error."

const journeyRangeArgs = {
  range: z
    .enum(RANGES)
    .optional()
    .describe("Trailing window by attempt start day, UTC (default 7d)."),
  days: z
    .number()
    .int()
    .min(1)
    .max(90)
    .optional()
    .describe("Window in days instead of range (at most 90); wins over range."),
  include_flagged: z
    .boolean()
    .optional()
    .describe(
      "Include internal, test, synthetic and bot attempts (default false; the number left out is always reported).",
    ),
}

interface JourneyRangeArgs extends RangeArgs {
  days?: number
  include_flagged?: boolean
}

const journeyParams = (a: JourneyRangeArgs) => ({
  range: a.range,
  days: a.days?.toString(),
  include_flagged: a.include_flagged ? "true" : undefined,
})

const DIMENSIONS = ["all", "source", "channel"] as const

const cohortArgs = (defaultWeeks: number) => ({
  weeks: z
    .number()
    .int()
    .min(1)
    .max(52)
    .optional()
    .describe(`Signup weeks to cover (default ${defaultWeeks}, max 52).`),
  dimension: z
    .enum(DIMENSIONS)
    .optional()
    .describe("Split by: all (one row per week, default), source, or channel."),
})

interface CohortArgs {
  weeks?: number
  dimension?: (typeof DIMENSIONS)[number]
  variant?: string
}

const SIGNUP_ATTEMPTS_DESCRIPTION = [
  "Read signup and login attempts per UTC start day: outcomes (access, existing login, waitlisted, pending invitation,",
  "pending approval, blocked, stalled, abandoned, in progress), the 24h abandonment snapshot with recovery by day 7,",
  "the signup access rate, and counts by last successful step and channel.",
  "",
  "USE WHEN: asked how many people tried to sign up, how many got in, where signups get stuck, or how many abandoned and came back.",
  "INTERNAL: Talonic growth data, aggregate counts only; other accounts are rejected by the platform.",
  "ARGS: all optional: range (7d | 30d | 90d, default 7d) or days (1-90), include_flagged (default false).",
  "RETURNS: { window_days, abandoned_after_hours, recovery_days, totals, access_rate, cohorts[], by_last_step[], flagged_excluded }. access_rate is access over mature signup-eligible attempts (not existing logins, not held by a gate); null, never 0, without a denominator. Existing logins and unfinished sign-ins are sign-in traffic, not signup loss.",
  NOT_YET,
].join("\n")

const DROPOFFS_DESCRIPTION = [
  "Read where signup attempts without access stopped, before an account exists: grouped by kind (signup loss vs sign-in",
  "friction), last successful step, next expected step, failure class, outcome and channel.",
  "",
  "USE WHEN: asked why people fail to sign up, which signup step loses the most, or which failures (e.g. email verification, provider errors) block access.",
  "INTERNAL: Talonic growth data; other accounts are rejected by the platform. Aggregate readers get the groups only; identified readers also get the attempts themselves with the person's email where one is bound (personal data). " +
    NAMED_READ,
  "ARGS: all optional: range (7d | 30d | 90d, default 7d) or days (1-90), include_flagged (default false), limit (attempts in the identified drill-down, default 100, max 200). For counts over more than 90 days or split by source use talonic_growth_signup_dropoffs.",
  "RETURNS: { window_days, groups[] } with each group { kind, last_step, next_expected_step, failure_class, outcome, channel, attempts, identified_people }; identified readers also get attempts[] newest first. For drop-offs after an account exists use talonic_growth_lifecycle_dropoffs.",
  NOT_YET,
].join("\n")

const LIFECYCLE_DROPOFFS_DESCRIPTION = [
  "Read drop-offs after an account exists, over recent signup weeks: verified account → got access → first result →",
  "activated → retained in week 4, each stage a count with the share that reached it from the stage before.",
  "",
  "USE WHEN: asked where new accounts stall on the way to lasting use, or how activation and week-4 retention compare by source or channel.",
  "INTERNAL: Talonic growth data, aggregate counts only; other accounts are rejected by the platform.",
  "ARGS: all optional: weeks (1-52, default 8), dimension (all | source | channel, default all).",
  "RETURNS: { kind: 'lifecycle', weeks, dimension, min_denominator, funnels[], freshness } with each funnel { variant, stages[] } and each stage { stage, count, rate?, of_mature?, small_sample? }. rate is null under min_denominator; activated and retained count mature members only (of_mature). For signup-attempt drop-offs before an account exists use talonic_growth_dropoffs.",
  NOT_YET,
].join("\n")

const COHORTS_DESCRIPTION = [
  "Read weekly signup cohorts: signups, verified, with access, with a first result, activation, and D1/D7/D30 and",
  "W1/W2/W4/W8 retention, mature members only.",
  "",
  "USE WHEN: asked how recent signup weeks activate and retain, or how cohorts compare by source or channel.",
  "INTERNAL: Talonic growth data, aggregate counts only; other accounts are rejected by the platform.",
  "ARGS: all optional: weeks (1-52, default 12), dimension (all | source | channel, default all), variant (one source or channel value, with dimension).",
  "RETURNS: { weeks, min_denominator, cohorts[], freshness } with each cohort { week, dimension, variant, signups, verified, with_access, with_result, activation { activated, eligible, pending, rate }, retention { d1, d7, ..., w8: { retained, eligible, rate } } }. rate is null under min_denominator (small_sample marks a non-zero one).",
  NOT_YET,
].join("\n")

const ENGAGEMENT_DESCRIPTION = [
  "Read active people and workspaces: DAU/WAU/MAU per day, and 28-day stickiness (average DAU over MAU across the",
  "28 complete days to yesterday). With by, also the most active people or workspaces by active days in 28 days.",
  "",
  "USE WHEN: asked how many people or workspaces are active, whether usage is growing, how sticky the product is, or who the most active users or workspaces are.",
  "INTERNAL: Talonic growth data; other accounts are rejected by the platform. Counts for every growth reader; by needs identified growth access and returns opaque ids and figures only, never names or emails (look one up with talonic_growth_people or talonic_growth_workspace). " +
    NAMED_READ,
  "ARGS: all optional: days (7-120, default 28), by (person | account), limit (rows in most_active).",
  "RETURNS: { latest, stickiness { rate, avg_dau_28, mau, days, unavailable?, small_sample? }, series[], most_active[]?, freshness }. stickiness is unavailable with fewer than 28 days of data, never computed over a shorter period. Sessions, pages viewed, active seconds and errors are null when not observed: not known, never 0.",
  NOT_YET,
].join("\n")

const CHANGES_DESCRIPTION = [
  "Read what changed week over week: the last 7 full days against the 7 before for verified signups, new workspaces,",
  "people with a first result, results, API calls, credits consumed, and weekly active people and workspaces,",
  "ranked by the population each change touches.",
  "",
  "USE WHEN: asked what changed this week, what moved in growth, or for a weekly growth summary.",
  "INTERNAL: Talonic growth data, aggregate counts only; other accounts are rejected by the platform.",
  "ARGS: none.",
  "RETURNS: { window { current, previous }, min_denominator, complete, changes[], freshness } with each change { figure, previous, current, change, change_pct, affected, low_volume }. low_volume changes are shown but ranked last: do not report them as findings. complete:false means a week had missing days.",
  NOT_YET,
].join("\n")

const PEOPLE_DESCRIPTION = [
  "Read one person's journey by user id or email: signup, acquisition, memberships, access, first value and activity,",
  "with up to 60 recent activity days.",
  "",
  "USE WHEN: asked what one signup or user did, where they came from, or whether they reached a first result.",
  "INTERNAL: Talonic growth data, personal data; needs identified growth access, other accounts are rejected by the platform. Use it only for the question asked. " +
    NAMED_READ,
  "ARGS: user_id or email (one of them).",
  "RETURNS: { person, timeline[]?, days[], days_unavailable?, freshness }. timeline (where available) starts at their first sign-up attempt. Product use that was not observed is null: say it is not known, never that they did nothing. person:null means no such person in the growth data; do not guess another.",
  NOT_YET,
].join("\n")

const WORKSPACE_DESCRIPTION = [
  "Read one workspace (organisation) by id: plan, seats, members, first value and activity, with up to 60 recent",
  "activity days.",
  "",
  "USE WHEN: asked how one workspace is doing, e.g. a customer_id from talonic_growth_engagement's most_active list.",
  "INTERNAL: Talonic growth data; needs identified growth access, other accounts are rejected by the platform. " +
    NAMED_READ,
  "ARGS: customer_id (workspace UUID, required).",
  "RETURNS: { account, days[], days_unavailable?, plans[]?, commercial_steps[]?, freshness }. plans and commercial_steps (where available) are its plan history and steps such as upgraded or cancelled; fields ending in _minor are cents. Product use that was not observed is null: not known, never none. account:null means no such workspace in the growth data.",
  NOT_YET,
].join("\n")

const PENDING = { notYetOn404: true } as const

/** @internal Exported for unit testing. */
export async function handleGrowthSignupAttempts(
  getToken: () => string,
  baseUrl: string | undefined,
  args: JourneyRangeArgs,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "signup-attempts", journeyParams(args), PENDING)
}

/** @internal Exported for unit testing. */
export async function handleGrowthDropoffs(
  getToken: () => string,
  baseUrl: string | undefined,
  args: JourneyRangeArgs & { limit?: number },
): Promise<ToolResult> {
  return growthGet(
    getToken,
    baseUrl,
    "dropoffs",
    { ...journeyParams(args), limit: args.limit?.toString() },
    PENDING,
  )
}

/** @internal Exported for unit testing. */
export async function handleGrowthLifecycleDropoffs(
  getToken: () => string,
  baseUrl: string | undefined,
  args: CohortArgs,
): Promise<ToolResult> {
  return growthGet(
    getToken,
    baseUrl,
    "lifecycle-dropoffs",
    { weeks: args.weeks?.toString(), dimension: args.dimension },
    PENDING,
  )
}

/** @internal Exported for unit testing. */
export async function handleGrowthCohorts(
  getToken: () => string,
  baseUrl: string | undefined,
  args: CohortArgs,
): Promise<ToolResult> {
  return growthGet(
    getToken,
    baseUrl,
    "cohorts",
    { weeks: args.weeks?.toString(), dimension: args.dimension, variant: args.variant },
    PENDING,
  )
}

interface EngagementArgs {
  days?: number
  by?: "person" | "account"
  limit?: number
}

/** @internal Exported for unit testing. */
export async function handleGrowthEngagement(
  getToken: () => string,
  baseUrl: string | undefined,
  args: EngagementArgs,
): Promise<ToolResult> {
  return growthGet(
    getToken,
    baseUrl,
    "engagement",
    { days: args.days?.toString(), by: args.by, limit: args.limit?.toString() },
    { ...PENDING, identified: !!args.by },
  )
}

/** @internal Exported for unit testing. */
export async function handleGrowthChanges(
  getToken: () => string,
  baseUrl: string | undefined,
): Promise<ToolResult> {
  return growthGet(getToken, baseUrl, "changes", {}, PENDING)
}

interface PeopleArgs {
  user_id?: string
  email?: string
}

/** @internal Exported for unit testing. */
export async function handleGrowthPeople(
  getToken: () => string,
  baseUrl: string | undefined,
  args: PeopleArgs,
): Promise<ToolResult> {
  if (!args.user_id && !args.email) return validationError("give user_id or email.")
  return growthGet(
    getToken,
    baseUrl,
    "people",
    { user_id: args.user_id, email: args.email },
    { ...PENDING, identified: true },
  )
}

/** @internal Exported for unit testing. */
export async function handleGrowthWorkspace(
  getToken: () => string,
  baseUrl: string | undefined,
  args: { customer_id: string },
): Promise<ToolResult> {
  return growthGet(
    getToken,
    baseUrl,
    `workspaces/${encodeURIComponent(args.customer_id)}`,
    {},
    { ...PENDING, identified: true },
  )
}

/** @internal Shared with `growth-reads.ts`. */
export const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
} as const

/**
 * Register the growth tools. Call ONLY after {@link probeGrowthAccess}
 * passed for the session's credential — see the module doc for why.
 *
 * @public
 */
export function registerGrowthTools(
  server: McpServer,
  getToken: () => string,
  baseUrl?: string,
): void {
  server.registerTool(
    "talonic_growth_funnel",
    {
      title: "Growth: Product Funnel",
      description: FUNNEL_DESCRIPTION,
      inputSchema: { range: rangeArg },
      annotations: { title: "Growth: Product Funnel", ...READ_ONLY },
    },
    async (args: RangeArgs) => handleGrowthFunnel(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_funnels",
    {
      title: "Growth: Conversion Funnels",
      description: FUNNELS_DESCRIPTION,
      inputSchema: { range: rangeArg },
      annotations: { title: "Growth: Conversion Funnels", ...READ_ONLY },
    },
    async (args: RangeArgs) => handleGrowthFunnels(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_traffic",
    {
      title: "Growth: Website Traffic",
      description: TRAFFIC_DESCRIPTION,
      inputSchema: { range: rangeArg },
      annotations: { title: "Growth: Website Traffic", ...READ_ONLY },
    },
    async (args: RangeArgs) => handleGrowthTraffic(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_tools_usage",
    {
      title: "Growth: Free-Tools Usage",
      description: TOOLS_USAGE_DESCRIPTION,
      inputSchema: toolsUsageInput,
      annotations: { title: "Growth: Free-Tools Usage", ...READ_ONLY },
    },
    async (args: ToolsUsageArgs) => handleGrowthToolsUsage(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_attribution",
    {
      title: "Growth: Attribution",
      description: ATTRIBUTION_DESCRIPTION,
      inputSchema: {
        range: rangeArg,
        by: z
          .enum(["landing_page", "source"])
          .optional()
          .describe("Group by (default landing_page)."),
      },
      annotations: { title: "Growth: Attribution", ...READ_ONLY },
    },
    async (args: RangeArgs & { by?: string }) => handleGrowthAttribution(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_events",
    {
      title: "Growth: Website Conversions",
      description: EVENTS_DESCRIPTION,
      inputSchema: {
        range: z.enum(RANGES).optional().describe("Trailing window (default all time)."),
        event: z.string().optional().describe("Exact event name, e.g. 'lead_submitted'."),
        email: z.string().optional().describe("One person's conversions."),
        source: z.string().optional().describe("UTM source or referrer host."),
        ...pageArgs,
      },
      annotations: { title: "Growth: Website Conversions", ...READ_ONLY },
    },
    async (args: RangeArgs & PageArgs & { event?: string; email?: string; source?: string }) =>
      handleGrowthEvents(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_signups",
    {
      title: "Growth: Signups",
      description: SIGNUPS_DESCRIPTION,
      inputSchema: {
        range: z.enum(RANGES).optional().describe("Trailing window (default all time)."),
        ...pageArgs,
      },
      annotations: { title: "Growth: Signups", ...READ_ONLY },
    },
    async (args: RangeArgs & PageArgs) => handleGrowthSignups(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_accounts",
    {
      title: "Growth: Account Usage",
      description: ACCOUNTS_DESCRIPTION,
      inputSchema: pageArgs,
      annotations: { title: "Growth: Account Usage", ...READ_ONLY },
    },
    async (args: PageArgs) => handleGrowthAccounts(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_site_events",
    {
      title: "Growth: Anonymous Website Events",
      description: SITE_EVENTS_DESCRIPTION,
      inputSchema: {
        range: rangeArg,
        event: z.string().optional().describe("Exact event name, e.g. 'page_cta_clicked'."),
        page: z.string().optional().describe("Exact page path, e.g. '/pricing'."),
        by: z
          .string()
          .optional()
          .describe(
            "Group by: event | utc_day | page | landing_page | source | country | device | prop:<key> (default event).",
          ),
      },
      annotations: { title: "Growth: Anonymous Website Events", ...READ_ONLY },
    },
    async (args: SiteEventsArgs) => handleGrowthSiteEvents(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_signup_attempts",
    {
      title: "Growth: Signup Attempts",
      description: SIGNUP_ATTEMPTS_DESCRIPTION,
      inputSchema: journeyRangeArgs,
      annotations: { title: "Growth: Signup Attempts", ...READ_ONLY },
    },
    async (args: JourneyRangeArgs) => handleGrowthSignupAttempts(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_dropoffs",
    {
      title: "Growth: Signup Drop-offs",
      description: DROPOFFS_DESCRIPTION,
      inputSchema: {
        ...journeyRangeArgs,
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe("Attempts in the identified drill-down (default 100, max 200)."),
      },
      annotations: { title: "Growth: Signup Drop-offs", ...READ_ONLY },
    },
    async (args: JourneyRangeArgs & { limit?: number }) =>
      handleGrowthDropoffs(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_lifecycle_dropoffs",
    {
      title: "Growth: Lifecycle Drop-offs",
      description: LIFECYCLE_DROPOFFS_DESCRIPTION,
      inputSchema: cohortArgs(8),
      annotations: { title: "Growth: Lifecycle Drop-offs", ...READ_ONLY },
    },
    async (args: CohortArgs) => handleGrowthLifecycleDropoffs(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_cohorts",
    {
      title: "Growth: Signup Cohorts",
      description: COHORTS_DESCRIPTION,
      inputSchema: {
        ...cohortArgs(12),
        variant: z
          .string()
          .optional()
          .describe("One source or channel value to keep (use with dimension source or channel)."),
      },
      annotations: { title: "Growth: Signup Cohorts", ...READ_ONLY },
    },
    async (args: CohortArgs) => handleGrowthCohorts(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_engagement",
    {
      title: "Growth: Engagement",
      description: ENGAGEMENT_DESCRIPTION,
      inputSchema: {
        days: z
          .number()
          .int()
          .min(7)
          .max(120)
          .optional()
          .describe("Days of DAU/WAU/MAU series (default 28, 7-120)."),
        by: z
          .enum(["person", "account"])
          .optional()
          .describe("Also list the most active people or workspaces (identified readers only)."),
        limit: z.number().int().min(1).max(500).optional().describe("Rows in most_active."),
      },
      annotations: { title: "Growth: Engagement", ...READ_ONLY },
    },
    async (args: EngagementArgs) => handleGrowthEngagement(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_changes",
    {
      title: "Growth: What Changed",
      description: CHANGES_DESCRIPTION,
      inputSchema: {},
      annotations: { title: "Growth: What Changed", ...READ_ONLY },
    },
    async () => handleGrowthChanges(getToken, baseUrl),
  )
  server.registerTool(
    "talonic_growth_people",
    {
      title: "Growth: One Person",
      description: PEOPLE_DESCRIPTION,
      inputSchema: {
        user_id: z.string().optional().describe("The person's user id."),
        email: z.string().optional().describe("The person's email."),
      },
      annotations: { title: "Growth: One Person", ...READ_ONLY },
    },
    async (args: PeopleArgs) => handleGrowthPeople(getToken, baseUrl, args),
  )
  server.registerTool(
    "talonic_growth_workspace",
    {
      title: "Growth: One Workspace",
      description: WORKSPACE_DESCRIPTION,
      inputSchema: { customer_id: zUuid().describe("The workspace (customer) UUID.") },
      annotations: { title: "Growth: One Workspace", ...READ_ONLY },
    },
    async (args: { customer_id: string }) => handleGrowthWorkspace(getToken, baseUrl, args),
  )
}

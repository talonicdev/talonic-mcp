import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import type { ToolResult } from "./_shared.js"
import { growthGet, NAMED_READ, NOT_YET, READ_ONLY } from "./growth.js"

/**
 * The governed growth reads that `growth.ts` does not cover, one row per tool: the platform answers them with the same
 * function as its own assistant's growth tools, so the descriptions here state the same rules (an empty figure is not
 * known, never 0; the click target is judged on `link_rate`; a verdict of unknown is said as unknown).
 *
 * Listed with the other growth tools, only after `probeGrowthAccess`. The routes ship in a pending platform release:
 * until then each answers `{ available: false }`.
 *
 * Routes of `/v1/growth` without a tool, on purpose:
 * - `commercial`, `click-linkage`: live calculations behind `revenue` and `click-days`. A second tool would give a
 *   second answer to the same question.
 * - `accounts/:id/commercial`: the dated history behind one workspace, with its membership and identity records, for
 *   checking the data. Plans and commercial steps are in `talonic_growth_workspace`.
 * - `coverage`: how complete the source data is, for whoever maintains it. `talonic_growth_data_health` answers
 *   whether the figures can be believed.
 * - `access`: the probe.
 *
 * Reads only: taking or muting an exception and switching the morning brief on stay in the person's own agent.
 */

type Args = Record<string, string | number | boolean | undefined>

interface GrowthRead {
  name: string
  title: string
  /** Path under `/v1/growth/`. */
  path: string
  /** The read names people or workspaces: it needs the identified level. */
  identified?: boolean
  /** Open to every growth reader, but an identified one also gets names or written texts, and that read is recorded. */
  namesForSome?: boolean
  description: string[]
  input: z.ZodRawShape
}

const INTERNAL = "INTERNAL: Talonic growth data; other accounts are rejected by the platform."
const COUNTS = `${INTERNAL} Counts only, no names.`
const NAMES = `INTERNAL: Talonic growth data that names people or workspaces; needs identified growth access. ${NAMED_READ}`
const GAPS =
  "data_gaps lists the feeds behind the answer that are quiet: name them instead of reporting a low or zero figure as fact."

const days = (max: number, byDefault: number, what = "Recent full days to cover") =>
  z
    .number()
    .int()
    .min(1)
    .max(max)
    .optional()
    .describe(`${what} (default ${byDefault}, max ${max}).`)

const utcDay = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe(`${what} (UTC day, YYYY-MM-DD).`)

const rowsArgs = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("Rows per page (default 50, max 200)."),
  offset: z.number().int().min(0).optional().describe("Rows to skip, for paging."),
}

const flagged = (what: string) =>
  z
    .boolean()
    .optional()
    .describe(`Include ${what} marked as internal, test or automated (default false).`)

/** @internal Exported for unit testing. */
export const GROWTH_READS: readonly GrowthRead[] = [
  {
    name: "talonic_growth_mcp_activation",
    title: "Growth: MCP Connections and Repeat Use",
    path: "mcp-activation",
    description: [
      "Count new MCP connections, workspaces reporting successful tool calls and first-week return visits over complete UTC days.",
      "USE WHEN: checking workspace adoption, reporting gaps or repeat use by client family or connection method.",
      "DO NOT USE WHEN: counting anonymous visits or initialization attempts (talonic_growth_site_events). They cannot be linked to a workspace.",
      COUNTS,
      "ARGS: days (default 7), include_flagged (default false).",
      "RETURNS: window, totals, by_day, by_family, by_via, repeat_first_week, excluded, notes and coverage where available.",
      "Show coverage before interpreting repeat use. A workspace success may predate a new connection. The reporting switch is current only.",
      "Missing reports cannot establish inactivity. Null means unavailable. Only judge repeat use for mature workspaces.",
    ],
    input: { days: days(90, 7), include_flagged: flagged("workspaces") },
  },
  {
    name: "talonic_growth_recent_signups",
    title: "Growth: Recent Sign-ups",
    path: "recent-signups",
    identified: true,
    description: [
      "List who tried to sign up, newest first: for each attempt when, from which source and page, by which method,",
      "how far it got, what it waits for or what stopped it, and where known the person, their workspace and whether",
      "they got a usable result.",
      "",
      "USE WHEN: asked who signed up yesterday or this week, or why one sign-up did not get in. For one day pass it as from and to.",
      "DO NOT USE WHEN: only numbers are needed (talonic_growth_signup_dropoffs).",
      `${NAMES} Use names only for the question asked.`,
      "ARGS: all optional: days (default 7), or from and to; outcome, include_sign_ins, include_flagged, limit, offset.",
      "RETURNS: { period, attempts, on_this_page { attempts, people, workspaces, anonymous_attempts }, signups[], has_more, data_gaps[], freshness }. person:null is someone who never said who they are: call it anonymous, never guess. Attempts, people and workspaces are counted apart: never add them up. first_result_at and activation are null when not known.",
      GAPS,
    ],
    input: {
      days: days(90, 7, "Days to cover, today included; ignored when from or to is given"),
      from: utcDay("First day"),
      to: utcDay("Last day; alone it means that one day"),
      outcome: z
        .enum([
          "in_progress",
          "access",
          "waitlisted",
          "pending_invite",
          "blocked",
          "stalled",
          "abandoned",
        ])
        .optional()
        .describe("Only attempts with this outcome."),
      include_sign_ins: z
        .boolean()
        .optional()
        .describe("Include sign-ins of people who already have an account (default false)."),
      include_flagged: flagged("attempts"),
      ...rowsArgs,
    },
  },
  {
    name: "talonic_growth_signup_dropoffs",
    title: "Growth: Sign-up Drop-offs Over Time",
    path: "signup-dropoffs",
    description: [
      "Read sign-up attempts by outcome, the share that got access, and where the others stopped with the next step and",
      "the class of problem, over up to a year and split by source or channel.",
      "",
      "USE WHEN: asked how many people try to sign up and get in, what stops them, or which source loses the most. First choice for drop-offs before an account is usable.",
      "DO NOT USE WHEN: the question is per day (talonic_growth_signup_attempts), about single attempts (talonic_growth_recent_signups), or about people who have an account (talonic_growth_lifecycle_dropoffs).",
      COUNTS,
      "ARGS: both optional: days (default 30), dimension (all | source | channel).",
      "RETURNS: { days, days_observed, days_without_record[]?, totals, access_rate, split[]?, stopped_at[], min_denominator, data_gaps[], freshness }. Figures cover the days with any attempt on record; days_without_record are not known, not 0. Sign-ins are counted apart and are no sign-up. A rate is null when too few people stand behind it.",
      GAPS,
    ],
    input: {
      days: days(365, 30, "Days to cover, today included"),
      dimension: z
        .enum(["all", "source", "channel"])
        .optional()
        .describe("Split by: all together (default), source, or channel."),
    },
  },
  {
    name: "talonic_growth_product_use",
    title: "Growth: Product Use",
    path: "product-use",
    description: [
      "Read what people use and what fails in the product over recent full days: features, onboarding steps viewed,",
      "completed and skipped, and errors and failed runs, uploads and connections by class.",
      "",
      "USE WHEN: asked which features are used, where onboarding is skipped, or what fails most.",
      "DO NOT USE WHEN: the question is how many people are active (talonic_growth_engagement).",
      COUNTS,
      "ARGS: both optional: days (default 28), breakdown (one of the kinds only).",
      "RETURNS: { days, days_observed, days_without_record[]?, breakdowns: { <kind>: [{ value, events, most_people_on_a_day, days }] }, data_gaps[], freshness }. Events add up over days; people do not, so the busiest day is given. breakdowns:null and days_without_record mean no product use is on record: say so, do not call it 0.",
      GAPS,
    ],
    input: {
      days: days(365, 28),
      breakdown: z
        .enum([
          "feature",
          "onboarding_viewed",
          "onboarding_completed",
          "onboarding_skipped",
          "screen_error",
          "view_error",
          "run_failure",
          "upload_failure",
          "connect_failure",
        ])
        .optional()
        .describe("Only this kind (default: all kinds)."),
    },
  },
  {
    name: "talonic_growth_website_days",
    title: "Growth: Website by Day",
    path: "website-days",
    description: [
      "Read the website per full day, up to a year back: page views, button clicks, clicks on sign-up and booked demos,",
      "in total, per day and by page, source, device or button.",
      "",
      "USE WHEN: asked how website traffic develops over time, or which pages, sources or buttons lead to sign-up clicks and demos.",
      "DO NOT USE WHEN: visitor numbers or referrers are asked (talonic_growth_traffic), or one custom event (talonic_growth_site_events).",
      COUNTS,
      "ARGS: both optional: days (default 28), by (page | source | device | button).",
      "RETURNS: { days, first_day_with_data, days_counted, days_not_counted[]?, totals, series[], split[]?, data_gaps[], freshness }. Visitors are anonymous: these are views and clicks, never people, and a click on sign-up is not a sign-up. days_not_counted have no figure yet, and totals:null means none has: do not call them 0.",
      GAPS,
    ],
    input: {
      days: days(365, 28),
      by: z
        .enum(["page", "source", "device", "button"])
        .optional()
        .describe("Also split the totals by this."),
    },
  },
  {
    name: "talonic_growth_free_tool_days",
    title: "Growth: Free Tools by Day",
    path: "free-tool-days",
    description: [
      "Read the use of the website's free tools per full day, up to a year back: views, attempts, successes, failures,",
      "downloads, clicks towards an API key or a demo and page errors, in total, per day and by tool, source or device.",
      "",
      "USE WHEN: asked how free-tool use develops over time, or which tool succeeds, fails or leads to clicks.",
      "DO NOT USE WHEN: one tool is to be narrowed by country, category or funnel stage (talonic_growth_tools_usage).",
      COUNTS,
      "ARGS: both optional: days (default 28), by (tool | source | device).",
      "RETURNS: { days, first_day_with_data, days_counted, days_not_counted[]?, totals, series[], split[]?, data_gaps[], freshness }. Events of anonymous visitors, never people. days_not_counted have no figure yet, and totals:null means none has: do not call them 0.",
      GAPS,
    ],
    input: {
      days: days(365, 28),
      by: z
        .enum(["tool", "source", "device"])
        .optional()
        .describe("Also split the totals by this."),
    },
  },
  {
    name: "talonic_growth_signup_clicks",
    title: "Growth: Sign-up Clicks That Arrive",
    path: "click-days",
    description: [
      "Read whether clicks on the website and the free tools reach the app: of the clicks that lead to sign-up, and apart",
      "from them to sign-in, how many carried a reference, how many of those landed, why the others did not, and how many",
      "landings became a usable sign-up, over recent full UTC days (today is never included).",
      "",
      "USE WHEN: asked whether sign-up clicks arrive, whether the click target is met, or which page area or source loses them.",
      COUNTS,
      "ARGS: both optional: days (default 28), by (surface | placement | source).",
      "RETURNS: { days, waiting_time_hours, last_counted_at, counted_by_last_run, days_not_counted[]?, target { action, link_rate, verdict }, sign_up { totals, series[], split[]? }, sign_in { ... }, data_gaps[], freshness }. The target is on link_rate: the share of all such clicks that reached the app, at least (link_rate_max: at most). Give target.verdict as it is: met, missed or unknown, and say unknown as unknown. It is unknown while counted_by_last_run is false (the count is not current) or days_not_counted lists a day: say that then, and do not work out a verdict yourself. match_rate speaks only for clicks that carried a reference and is never the result. A null figure is not known, never 0.",
      GAPS,
    ],
    input: {
      days: days(365, 28),
      by: z
        .enum(["surface", "placement", "source"])
        .optional()
        .describe(
          "Also split by: surface (website or free tools), placement on the page, or source.",
        ),
    },
  },
  {
    name: "talonic_growth_revenue",
    title: "Growth: Revenue",
    path: "revenue",
    description: [
      "Read revenue as known today over the last 7, 30 and 90 days: monthly recurring revenue at both ends with new,",
      "returned, expanded, contracted and churned, net revenue retention, paying workspaces and churn, trials, checkouts,",
      "upgrades, cancellations, payments, refunds and meetings, with the 30-day figures of earlier days as history.",
      "",
      "USE WHEN: asked about recurring revenue, churn, retention of revenue, paying workspaces, or how many upgraded or cancelled.",
      "DO NOT USE WHEN: the question is which workspaces (talonic_growth_commercial_changes).",
      `${INTERNAL} Counts and sums only, no names.`,
      "ARGS: history_days (optional, default 90).",
      "RETURNS: { as_known_on, periods[], history[], data_gaps[], freshness }, one period per 7, 30 and 90 days. Fields ending in _minor are cents. A null figure is not known: say why from revenue_missing or events_incomplete, never report it as 0. One payment or refund of unknown amount or currency leaves its total empty; paid_without_amount and refunds_without_amount say how many there were. Workspaces on a contract or a marketplace are in no revenue figure; contract_workspaces and marketplace_workspaces count them.",
      GAPS,
    ],
    input: { history_days: days(365, 90, "Days of history") },
  },
  {
    name: "talonic_growth_commercial_changes",
    title: "Growth: Commercial Changes",
    path: "commercial-changes",
    identified: true,
    description: [
      "List which workspaces started a trial or subscription, upgraded, downgraded, asked to cancel, cancelled, paid,",
      "failed to pay or were refunded, newest first, with plan, seats and amounts before and after.",
      "",
      "USE WHEN: asked who upgraded, who cancelled, whose payment failed, or who started paying.",
      "DO NOT USE WHEN: only totals are needed (talonic_growth_revenue), or everything about one workspace (talonic_growth_workspace).",
      NAMES,
      "ARGS: all optional: days (default 30), kind, include_flagged, limit, offset.",
      "RETURNS: { days, changes[], total, limit, offset, data_gaps[], freshness }. Fields ending in _minor are cents. A null amount is not known, never 0.",
      GAPS,
    ],
    input: {
      days: days(400, 30, "Days to cover"),
      kind: z
        .enum([
          "checkout_started",
          "checkout_completed",
          "trial_started",
          "subscription_started",
          "reactivated",
          "renewed",
          "upgraded",
          "downgraded",
          "price_changed",
          "cancellation_requested",
          "cancellation_withdrawn",
          "cancelled",
          "payment_succeeded",
          "payment_failed",
          "refunded",
          "credit_pack_bought",
        ])
        .optional()
        .describe("Only changes of this kind."),
      include_flagged: flagged("workspaces"),
      ...rowsArgs,
    },
  },
  {
    name: "talonic_growth_data_health",
    title: "Growth: Data Health",
    path: "data-health",
    description: [
      "Read whether the growth data can be believed right now: for each feed (website, free tools, website forms, sign-up",
      "attempts, accounts, product use, daily figures, billing, the billing events and revenue figures worked out from it, and the count of clicks to the app) when its last record came in and whether that is normal for",
      "it, when the data was last brought up to date, whether the last full check agreed, and until which day the website",
      "and free-tool days are counted and published.",
      "",
      "USE WHEN: a growth figure looks too low or is 0, an answer lists data_gaps, or someone asks whether the growth data is current.",
      COUNTS,
      "ARGS: none.",
      "RETURNS: { feeds[], last_run_at, last_full_check_at, last_full_check_agreed, daily_counts[], waiting_changes[] }. Only a feed with status ok makes a 0 mean that nothing happened; stale, silent and unknown do not: say which feed is quiet instead of reporting the figure as a fact.",
    ],
    input: {},
  },
  {
    name: "talonic_growth_exceptions",
    title: "Growth: What Needs Attention",
    path: "exceptions",
    namesForSome: true,
    description: [
      "Read what needs attention in growth right now, most basic first: growth data that is late, sources that went quiet,",
      "sign-up steps where more people stop than usual, people on our waitlist, people with an account who did not",
      "get in, workspaces without a first result, checkouts not finished, failed payments, and subscriptions set to end.",
      "",
      "USE WHEN: asked what needs attention, what is going wrong, or whom to follow up with.",
      "DO NOT USE WHEN: the question is what moved week over week (talonic_growth_changes).",
      `${INTERNAL} Every growth reader gets the ones that name nobody; those that name people or workspaces, and the name of who took one, need identified growth access, and not_shown lists the kinds left out without it. ${NAMED_READ} Use names only for the question asked.`,
      "ARGS: both optional: kind (one kind only), include_muted (default false).",
      "RETURNS: { as_of, total, muted, counts, exceptions[], omitted?, held_back[], not_shown[]? } with each exception { key, kind, subject, since, evidence, next_action, recovers_when, owner, muted_until? }. Tell data problems (data_late, feed_quiet) before anything else. held_back lists the kinds that could not be judged and because of what: data_late; being_written (the growth data is being updated or has not fully caught up: asking again in a few minutes usually settles it); last_check_differed; source_quiet, with its sources; billing_not_reconciled; too_many_to_read; too_little_history (fewer than 7 earlier days with genuine sign-up attempts); day_not_recorded (nothing is on record for yesterday). Say so, it does not mean nothing was found. owner is null when nobody took it, else { you } and for identified readers name; without a name say that it is taken, not by whom. waitlist_waiting is our own waitlist only: somebody waiting for an invitation or for the owner of their workspace is not reported. muted counts the ones left out because somebody muted them.",
      "This tool only reads. Taking one on or muting it is done in the person's Talonic personal agent. A message to anyone outside needs the person to approve it first.",
    ],
    input: {
      kind: z
        .enum([
          "data_late",
          "feed_quiet",
          "step_failing",
          "waitlist_waiting",
          "signup_stuck",
          "first_result_late",
          "checkout_left",
          "payment_failed",
          "cancelling",
        ])
        .optional()
        .describe("Only this kind (default: all)."),
      include_muted: z.boolean().optional().describe("Include muted ones (default false)."),
    },
  },
  {
    name: "talonic_growth_brief",
    title: "Growth: Morning Brief",
    path: "brief",
    description: [
      "Read the figures of the growth morning brief as of now: yesterday's sign-ups, how many reached a workspace, and what",
      "needs attention by kind.",
      "",
      "USE WHEN: asked for a short growth update or the morning brief.",
      "DO NOT USE WHEN: asked who is behind it or why (talonic_growth_exceptions).",
      COUNTS,
      "ARGS: none.",
      "RETURNS: { level, day, signups, reached_workspace, open[], not_shown[], held_back[] } for the UTC day before today. level is the access it was read with, aggregate or identified: do not pass an identified one on to somebody with less. signups counts sign-ups started. Count open by kind; source names the quiet feed, and key is opaque. Leave the ones with muted:true out of the count: somebody muted them, they are not settled. not_shown lists the kinds this reader's access does not cover: nothing is known about them here. signups:null or reached_workspace:null is not known, never 0. held_back lists the kinds that could not be judged and because of what; with being_written the growth data is being updated or has not fully caught up, the two figures can be null for the same reason, and asking again in a few minutes usually settles it. Say what was held back, it does not mean nothing was found.",
      "This tool only reads. Having the brief sent every morning is switched on or off in the person's Talonic personal agent.",
    ],
    input: {},
  },
  {
    name: "talonic_growth_experiments",
    title: "Growth: Experiments",
    path: "experiments",
    namesForSome: true,
    description: [
      "List the growth experiments: what is tried on whom, how many could see it and did, baseline, target and where it",
      "stands, what must not get worse, when it has run long enough, and what was decided.",
      "",
      "USE WHEN: asked which growth experiments run, how one stands, or what was decided and why.",
      `${INTERNAL} Every growth reader gets figures, dates and decisions. The texts (title, hypothesis, population, measure, guardrail, decision_reason) need identified growth access; without it a texts note says so. ${NAMED_READ}`,
      "ARGS: include_concluded (optional, default false).",
      "RETURNS: { experiments[], texts? } with each { id, category, status, eligible, exposed, title?, hypothesis?, population?, measure?, guardrail?, decision_reason?, baseline, target, now, now_as_of, started_on, matures_on, mature, standing, decision, decided_at, missing[] }. While mature is not true its standing, won included, is not a result: say so. missing lists what was never written down; a text that is only absent for lack of access is not missing. A null figure is not known, never 0.",
    ],
    input: {
      include_concluded: z
        .boolean()
        .optional()
        .describe("Include finished experiments (default false)."),
    },
  },
]

/** @internal Exported for unit testing. */
export async function handleGrowthRead(
  getToken: () => string,
  baseUrl: string | undefined,
  read: Pick<GrowthRead, "path" | "identified">,
  args: Args,
): Promise<ToolResult> {
  const params = Object.fromEntries(
    // A switch that is off is the default: not sent.
    Object.entries(args).map(([k, v]) => [k, v === false ? undefined : v?.toString()]),
  )
  return growthGet(getToken, baseUrl, read.path, params, {
    notYetOn404: true,
    identified: read.identified,
  })
}

/**
 * Register the governed growth reads. Call ONLY together with `registerGrowthTools`, after `probeGrowthAccess` passed.
 *
 * @public
 */
export function registerGrowthReadTools(
  server: McpServer,
  getToken: () => string,
  baseUrl?: string,
): void {
  for (const read of GROWTH_READS) {
    server.registerTool(
      read.name,
      {
        title: read.title,
        description: [...read.description, NOT_YET].join("\n"),
        inputSchema: read.input,
        annotations: { title: read.title, ...READ_ONLY },
      },
      async (args) => handleGrowthRead(getToken, baseUrl, read, (args ?? {}) as Args),
    )
  }
}

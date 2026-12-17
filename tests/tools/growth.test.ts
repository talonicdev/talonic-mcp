import { afterEach, describe, expect, it, vi } from "vitest"
import {
  handleGrowthFunnel,
  handleGrowthFunnels,
  handleGrowthToolsUsage,
  handleGrowthTraffic,
  probeGrowthAccess,
} from "../../src/tools/growth"
import { createServer } from "../../src/server-factory"
import { growthAccessCached } from "../../src/http-server"

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("growth tool handlers", () => {
  it("talonic_growth_funnel GETs /v1/growth/funnel with range and bearer", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ configured: true, rangeDays: 7 }))
    vi.stubGlobal("fetch", fetchMock)

    const result = await handleGrowthFunnel(() => "oauth-token", undefined, { range: "7d" })

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("https://api.talonic.com/v1/growth/funnel?range=7d")
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer oauth-token")
    expect(JSON.parse(result.content[0]?.text ?? "")).toEqual({ configured: true, rangeDays: 7 })
    expect(result.isError).toBeUndefined()
  })

  it("omitted range sends no query string", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ rangeDays: 30 }))
    vi.stubGlobal("fetch", fetchMock)

    await handleGrowthFunnels(() => "t", undefined, {})
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe(
      "https://api.talonic.com/v1/growth/funnels",
    )
  })

  it("honors a custom baseUrl", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)

    await handleGrowthTraffic(() => "t", "https://staging-api.talonic.com", { range: "90d" })
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe(
      "https://staging-api.talonic.com/v1/growth/traffic?range=90d",
    )
  })

  it("maps tools-usage args to query params, dropping empties and renaming funnel_stage", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)

    await handleGrowthToolsUsage(() => "t", undefined, {
      range: "7d",
      tool: "pdf-to-csv",
      country: "DE",
      funnel_stage: "succeeded",
      category: undefined,
      source: "",
    })
    const url = new URL((fetchMock.mock.calls[0] as [string])[0])
    expect(url.pathname).toBe("/v1/growth/tools-usage")
    expect(Object.fromEntries(url.searchParams)).toEqual({
      range: "7d",
      tool: "pdf-to-csv",
      country: "DE",
      funnelStage: "succeeded",
    })
  })

  it("shapes a 403 as the superadmin-required error", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: "forbidden" }, 403))
    vi.stubGlobal("fetch", fetchMock)

    const result = await handleGrowthFunnel(() => "customer-token", undefined, {})
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain("superadmin")
  })

  it("surfaces other HTTP failures with status and body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: "boom" }, 500))
    vi.stubGlobal("fetch", fetchMock)

    const result = await handleGrowthTraffic(() => "t", undefined, {})
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain("HTTP 500")
  })

  it("never throws on a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")))

    const result = await handleGrowthFunnels(() => "t", undefined, {})
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain("ECONNREFUSED")
  })
})

describe("probeGrowthAccess", () => {
  it("is true on 200 and false on 403", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ error: "forbidden" }, 403))
    vi.stubGlobal("fetch", fetchMock)

    await expect(probeGrowthAccess("admin-token")).resolves.toBe(true)
    await expect(probeGrowthAccess("customer-token")).resolves.toBe(false)
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe(
      "https://api.talonic.com/v1/growth/access",
    )
  })

  it("resolves false on a network error instead of throwing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")))
    await expect(probeGrowthAccess("t")).resolves.toBe(false)
  })
})

describe("growthAccessCached", () => {
  it("probes once per token within the TTL, caching negatives too", async () => {
    const probe = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false)

    await expect(growthAccessCached("cache-admin", probe)).resolves.toBe(true)
    await expect(growthAccessCached("cache-admin", probe)).resolves.toBe(true)
    await expect(growthAccessCached("cache-customer", probe)).resolves.toBe(false)
    await expect(growthAccessCached("cache-customer", probe)).resolves.toBe(false)
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it("re-probes after the TTL expires", async () => {
    const probe = vi.fn().mockResolvedValue(true)
    let t = 1_000_000
    const now = () => t

    await growthAccessCached("cache-expiry", probe, now)
    t += 5 * 60 * 1000 + 1
    await growthAccessCached("cache-expiry", probe, now)
    expect(probe).toHaveBeenCalledTimes(2)
  })
})

describe("conditional registration", () => {
  const GROWTH_TOOLS = [
    "talonic_growth_funnel",
    "talonic_growth_funnels",
    "talonic_growth_traffic",
    "talonic_growth_tools_usage",
  ]

  it("registers the growth tools only when includeGrowthTools is set", () => {
    const withGrowth = createServer({ apiKey: "tlnc_test", includeGrowthTools: true })
    const without = createServer({ apiKey: "tlnc_test" })
    const names = (s: unknown) => Object.keys((s as { _registeredTools: object })._registeredTools)

    for (const tool of GROWTH_TOOLS) {
      expect(names(withGrowth)).toContain(tool)
      expect(names(without)).not.toContain(tool)
    }
    // The baseline surface is untouched either way.
    expect(names(without)).toContain("talonic_extract")
    expect(names(withGrowth)).toContain("talonic_extract")
  })
})

describe("row-level growth tool handlers", () => {
  it("map args to query params and page as strings", async () => {
    const {
      handleGrowthAttribution,
      handleGrowthEvents,
      handleGrowthSignups,
      handleGrowthAccounts,
    } = await import("../../src/tools/growth")
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)

    await handleGrowthAttribution(() => "t", undefined, { range: "7d", by: "source" })
    await handleGrowthEvents(() => "t", undefined, {
      event: "lead_submitted",
      limit: 50,
      offset: 100,
    })
    await handleGrowthSignups(() => "t", undefined, { range: "30d" })
    await handleGrowthAccounts(() => "t", undefined, {})

    expect(fetchMock.mock.calls.map((c) => (c as [string])[0])).toEqual([
      "https://api.talonic.com/v1/growth/attribution?range=7d&by=source",
      "https://api.talonic.com/v1/growth/events?event=lead_submitted&limit=50&offset=100",
      "https://api.talonic.com/v1/growth/signups?range=30d",
      "https://api.talonic.com/v1/growth/accounts",
    ])
  })
})

describe("governed growth reads", () => {
  const read = async (name: string, args: Record<string, unknown>) => {
    const { GROWTH_READS, handleGrowthRead } = await import("../../src/tools/growth-reads")
    return handleGrowthRead(
      () => "t",
      undefined,
      GROWTH_READS.find((r) => r.name === name)!,
      args as never,
    )
  }

  it("sends every argument under the platform's own name, and no switch that is off", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)

    await read("talonic_growth_mcp_activation", { days: 1, include_flagged: false })
    await read("talonic_growth_recent_signups", {
      from: "2026-01-31",
      to: "2026-01-31",
      outcome: "blocked",
      include_sign_ins: true,
      include_flagged: false,
      limit: 20,
      offset: 0,
    })
    await read("talonic_growth_signup_dropoffs", { days: 180, dimension: "source" })
    await read("talonic_growth_product_use", { breakdown: "run_failure" })
    await read("talonic_growth_website_days", { days: 90, by: "page" })
    await read("talonic_growth_free_tool_days", { by: "tool" })
    await read("talonic_growth_signup_clicks", { by: "placement" })
    await read("talonic_growth_revenue", { history_days: 30 })
    await read("talonic_growth_commercial_changes", { kind: "upgraded", include_flagged: true })
    await read("talonic_growth_data_health", {})
    await read("talonic_growth_exceptions", {
      kind: "waitlist_waiting",
      include_muted: true,
    })
    await read("talonic_growth_exceptions", { include_muted: false })
    await read("talonic_growth_brief", {})
    await read("talonic_growth_experiments", { include_concluded: true })

    const base = "https://api.talonic.com/v1/growth"
    expect(fetchMock.mock.calls.map((c) => (c as [string])[0])).toEqual([
      `${base}/mcp-activation?days=1`,
      `${base}/recent-signups?from=2026-01-31&to=2026-01-31&outcome=blocked&include_sign_ins=true&limit=20&offset=0`,
      `${base}/signup-dropoffs?days=180&dimension=source`,
      `${base}/product-use?breakdown=run_failure`,
      `${base}/website-days?days=90&by=page`,
      `${base}/free-tool-days?by=tool`,
      `${base}/click-days?by=placement`,
      `${base}/revenue?history_days=30`,
      `${base}/commercial-changes?kind=upgraded&include_flagged=true`,
      `${base}/data-health`,
      `${base}/exceptions?kind=waitlist_waiting&include_muted=true`,
      `${base}/exceptions`,
      `${base}/brief`,
      `${base}/experiments?include_concluded=true`,
    ])
  })

  it("on a deployment without the routes every one says so, without an error", async () => {
    const { GROWTH_READS } = await import("../../src/tools/growth-reads")
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => jsonResponse({ message: "Cannot GET /x" }, 404)),
    )
    for (const r of GROWTH_READS) {
      const result = await read(r.name, {})
      expect(result.isError, r.name).toBeUndefined()
      expect(JSON.parse(result.content[0]?.text ?? ""), r.name).toMatchObject({ available: false })
    }
  })

  it("data that is not built yet is not available, never zero", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ message: "index x has no rows yet" }, 409)),
    )
    const result = await read("talonic_growth_revenue", {})
    expect(result.isError).toBeUndefined()
    expect(result.content[0]?.text).toContain("still being prepared")
    expect(result.content[0]?.text).not.toContain("index x")
  })

  it("a refusal names the level it needs and the platform's reason", async () => {
    const reason = "Growth data is read as a member of the internal growth workspace."
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => jsonResponse({ message: reason }, 403)),
    )
    const named = await read("talonic_growth_commercial_changes", {})
    expect(named.isError).toBe(true)
    expect(named.content[0]?.text).toContain("identified growth access")
    expect(named.content[0]?.text).toContain(reason)
    const counts = await read("talonic_growth_revenue", {})
    expect(counts.content[0]?.text).toContain("superadmin or growth-reader")
  })

  it("passes unknown figures and verdicts through as they are", async () => {
    const body = {
      target: { link_rate: 0.9, verdict: "unknown" },
      sign_up: { totals: { link_rate: null } },
    }
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(body)))
    const result = await read("talonic_growth_signup_clicks", {})
    expect(JSON.parse(result.content[0]?.text ?? "")).toEqual(body)
  })

  it("is listed only with the growth group, and states the shared rules", async () => {
    const { GROWTH_READS } = await import("../../src/tools/growth-reads")
    type Tools = { _registeredTools: Record<string, { description: string }> }
    const tools = (s: unknown) => (s as Tools)._registeredTools
    const withGrowth = tools(createServer({ apiKey: "tlnc_test", includeGrowthTools: true }))
    const without = tools(createServer({ apiKey: "tlnc_test" }))
    for (const r of GROWTH_READS) {
      expect(Object.keys(without)).not.toContain(r.name)
      const { description } = withGrowth[r.name]!
      expect(description).not.toContain("\u2014")
      expect(description.includes("The platform records who read it."), r.name).toBe(
        !!(r.identified || r.namesForSome),
      )
    }
    expect(withGrowth["talonic_growth_signup_clicks"]!.description).toContain(
      "The target is on link_rate",
    )
    for (const name of ["talonic_growth_exceptions", "talonic_growth_brief"])
      expect(withGrowth[name]!.description).toContain("it does not mean nothing was found")
    expect(withGrowth["talonic_growth_experiments"]!.description).toContain("is not a result")
    const brief = withGrowth["talonic_growth_brief"]!.description
    for (const said of ["muted:true", "level is the access", "not_shown", "being_written"])
      expect(brief).toContain(said)
    for (const because of [
      "data_late",
      "being_written",
      "last_check_differed",
      "source_quiet",
      "billing_not_reconciled",
      "too_many_to_read",
      "too_little_history",
      "day_not_recorded",
    ])
      expect(withGrowth["talonic_growth_exceptions"]!.description).toContain(because)
    const { kind } = GROWTH_READS.find((r) => r.name === "talonic_growth_exceptions")!.input as {
      kind: { safeParse: (v: unknown) => { success: boolean } }
    }
    expect(kind.safeParse("waitlist_waiting").success).toBe(true)
    expect(kind.safeParse("approval_waiting").success).toBe(false) // the platform answers 400
  })
})

describe("growth journey tool handlers", () => {
  it("map args to the new /v1/growth routes and query params", async () => {
    const g = await import("../../src/tools/growth")
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)

    await g.handleGrowthSignupAttempts(() => "t", undefined, { range: "30d" })
    await g.handleGrowthSignupAttempts(() => "t", undefined, { days: 14, include_flagged: true })
    await g.handleGrowthDropoffs(() => "t", undefined, { range: "7d", limit: 50 })
    await g.handleGrowthLifecycleDropoffs(() => "t", undefined, { weeks: 8, dimension: "source" })
    await g.handleGrowthCohorts(() => "t", undefined, {
      weeks: 12,
      dimension: "channel",
      variant: "claude_ai",
    })
    await g.handleGrowthEngagement(() => "t", undefined, { days: 28, by: "account", limit: 10 })
    await g.handleGrowthChanges(() => "t", undefined)
    await g.handleGrowthPeople(() => "t", undefined, { email: "a@b.co" })
    await g.handleGrowthWorkspace(() => "t", undefined, {
      customer_id: "11111111-2222-4333-8444-555555555555",
    })

    expect(fetchMock.mock.calls.map((c) => (c as [string])[0])).toEqual([
      "https://api.talonic.com/v1/growth/signup-attempts?range=30d",
      "https://api.talonic.com/v1/growth/signup-attempts?days=14&include_flagged=true",
      "https://api.talonic.com/v1/growth/dropoffs?range=7d&limit=50",
      "https://api.talonic.com/v1/growth/lifecycle-dropoffs?weeks=8&dimension=source",
      "https://api.talonic.com/v1/growth/cohorts?weeks=12&dimension=channel&variant=claude_ai",
      "https://api.talonic.com/v1/growth/engagement?days=28&by=account&limit=10",
      "https://api.talonic.com/v1/growth/changes",
      "https://api.talonic.com/v1/growth/people?email=a%40b.co",
      "https://api.talonic.com/v1/growth/workspaces/11111111-2222-4333-8444-555555555555",
    ])
  })

  it("answers a 404 as 'not available on this deployment yet', not an error", async () => {
    const { handleGrowthSignupAttempts } = await import("../../src/tools/growth")
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ message: "Cannot GET /v1/growth/signup-attempts", statusCode: 404 }, 404),
        ),
    )

    const result = await handleGrowthSignupAttempts(() => "t", undefined, {})
    expect(result.isError).toBeUndefined()
    const body = JSON.parse(result.content[0]?.text ?? "")
    expect(body.available).toBe(false)
    expect(body.message).toContain("not available on this Talonic deployment yet")
    expect(body.reason).toBeUndefined()
  })

  it("keeps the platform's own 404 reason (growth data not published)", async () => {
    const { handleGrowthChanges } = await import("../../src/tools/growth")
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ message: "Growth data is not published on this deployment." }, 404),
        ),
    )

    const result = await handleGrowthChanges(() => "t", undefined)
    expect(result.isError).toBeUndefined()
    expect(JSON.parse(result.content[0]?.text ?? "").reason).toBe(
      "Growth data is not published on this deployment.",
    )
  })

  it("older growth tools still treat a 404 as an error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({}, 404)))
    const result = await handleGrowthTraffic(() => "t", undefined, {})
    expect(result.isError).toBe(true)
  })

  it("says identified access is needed when an identified read is refused", async () => {
    const { handleGrowthPeople, handleGrowthEngagement } = await import("../../src/tools/growth")
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => jsonResponse({}, 403)),
    )

    const person = await handleGrowthPeople(() => "t", undefined, { user_id: "u1" })
    expect(person.isError).toBe(true)
    expect(person.content[0]?.text).toContain("identified growth access")
    const counts = await handleGrowthEngagement(() => "t", undefined, {})
    expect(counts.content[0]?.text).toContain("superadmin or growth-reader")
  })

  it("people needs a user_id or an email before any call", async () => {
    const { handleGrowthPeople } = await import("../../src/tools/growth")
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    const result = await handleGrowthPeople(() => "t", undefined, {})
    expect(result.isError).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("registers all eight journey tools with the growth group", () => {
    const names = Object.keys(
      (
        createServer({ apiKey: "tlnc_test", includeGrowthTools: true }) as unknown as {
          _registeredTools: object
        }
      )._registeredTools,
    )
    for (const tool of [
      "talonic_growth_signup_attempts",
      "talonic_growth_dropoffs",
      "talonic_growth_lifecycle_dropoffs",
      "talonic_growth_cohorts",
      "talonic_growth_engagement",
      "talonic_growth_changes",
      "talonic_growth_people",
      "talonic_growth_workspace",
    ])
      expect(names).toContain(tool)
  })
})

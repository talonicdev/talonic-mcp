import { afterEach, describe, expect, it, vi } from "vitest"
import { createServer } from "../../src/server-factory"
import { contractsAccessCached, decisionTasksAccessCached } from "../../src/http-server"
import { handleListApps, probeAgentTasksInUse, probeExternalAppsInUse } from "../../src/tools/apps"
import { probeAccessState } from "../../src/tools/_http"

const names = (opts: Record<string, unknown>) =>
  Object.keys((createServer({ apiKey: "tlnc_test", ...opts }) as any)._registeredTools)

describe("worker-protocol tool gating", () => {
  it("hides Agent-task and decision-task tools when the workspace does not use them", () => {
    const tools = names({ includeAgentTaskTools: false, includeDecisionTaskTools: false })
    expect(tools.filter((t) => /agent_task|decision/.test(t))).toEqual([])
    expect(tools).toContain("talonic_list_apps")
    expect(tools).toContain("talonic_get_schema")
  })
  it("keeps them by default (local installs are usually the worker)", () => {
    const tools = names({})
    expect(tools).toContain("talonic_claim_agent_task")
    expect(tools).toContain("talonic_claim_decision_task")
  })
  it("only describes flows whose tools are registered", () => {
    const off = (
      createServer({
        apiKey: "tlnc_test",
        includeAgentTaskTools: false,
        includeDecisionTaskTools: false,
      }) as any
    ).server._instructions as string
    expect(off).not.toMatch(/execution_epoch|decision_task/)
    expect(off).toMatch(/Which tool for which question/)
  })
})

describe("probe cache never drops tools on a transient failure", () => {
  it("reuses the last known answer when the probe cannot reach the platform", async () => {
    let t = 0
    const now = () => t
    expect(await contractsAccessCached("tok-flaky", async () => true, now)).toBe(true)
    t += 10 * 60 * 1000 // past the TTL
    expect(await contractsAccessCached("tok-flaky", async () => "unknown", now)).toBe(true)
    expect(
      await contractsAccessCached(
        "tok-flaky",
        async () => {
          throw new Error("x")
        },
        now,
      ),
    ).toBe(true)
  })
  it("does not store an unknown answer: the platform is asked again after the retry window", async () => {
    let t = 0
    const now = () => t
    const probe = vi.fn(async () => "unknown" as const)
    expect(await decisionTasksAccessCached("tok-new", probe, now)).toBe(false)
    t += 31 * 1000
    expect(await decisionTasksAccessCached("tok-new", probe, now)).toBe(false)
    expect(probe).toHaveBeenCalledTimes(2)
    t += 31 * 1000
    expect(await decisionTasksAccessCached("tok-new", async () => true, now)).toBe(true)
  })
  it("does not ask again on every request while the platform cannot be asked", async () => {
    let t = 0
    const now = () => t
    const probe = vi.fn(async () => "unknown" as const)
    expect(await decisionTasksAccessCached("tok-stall", probe, now)).toBe(false)
    t += 1000
    expect(await decisionTasksAccessCached("tok-stall", probe, now)).toBe(false)
    t += 1000
    expect(await decisionTasksAccessCached("tok-stall", probe, now)).toBe(false)
    expect(probe).toHaveBeenCalledTimes(1)
  })
  it("keeps the last known answer during the retry window", async () => {
    let t = 0
    const now = () => t
    expect(await contractsAccessCached("tok-keep", async () => true, now)).toBe(true)
    t += 10 * 60 * 1000
    const probe = vi.fn(async () => "unknown" as const)
    expect(await contractsAccessCached("tok-keep", probe, now)).toBe(true)
    expect(await contractsAccessCached("tok-keep", probe, now)).toBe(true)
    expect(probe).toHaveBeenCalledTimes(1)
  })
  it("requests that arrive while a probe is running share it", async () => {
    let release: (answer: boolean) => void = () => {}
    const probe = vi.fn(() => new Promise<boolean>((resolve) => (release = resolve)))
    const first = decisionTasksAccessCached("tok-shared", probe)
    const second = decisionTasksAccessCached("tok-shared", probe)
    release(true)
    expect(await Promise.all([first, second])).toEqual([true, true])
    expect(probe).toHaveBeenCalledTimes(1)
  })
})

describe("probes", () => {
  afterEach(() => vi.unstubAllGlobals())
  const stub = (status: number, body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    )

  it("external apps: true only when an app has mode external", async () => {
    stub(200, { apps: [{ mode: "rules" }, { mode: "external" }] })
    expect(await probeExternalAppsInUse("t")).toBe(true)
    stub(200, { apps: [{ mode: "rules" }] })
    expect(await probeExternalAppsInUse("t")).toBe(false)
    stub(403, {})
    expect(await probeExternalAppsInUse("t")).toBe(false)
    stub(503, {})
    expect(await probeExternalAppsInUse("t")).toBe("unknown")
  })
  it("agent tasks: true only when at least one task exists", async () => {
    stub(200, { data: [{ id: "x" }] })
    expect(await probeAgentTasksInUse("t")).toBe(true)
    stub(200, { data: [] })
    expect(await probeAgentTasksInUse("t")).toBe(false)
  })
  it("list_apps returns compact app rows", async () => {
    stub(200, {
      apps: [
        {
          id: "a1",
          slug: "s",
          display_name: "S",
          mode: "external",
          enabled: true,
          contract: { big: 1 },
        },
      ],
    })
    const res = await handleListApps(() => "t", undefined, {})
    const body = JSON.parse(res.content[0]!.text)
    expect(body.count).toBe(1)
    expect(body.apps[0]).toEqual({
      id: "a1",
      app_kind: "classic",
      slug: "s",
      display_name: "S",
      description: null,
      mode: "external",
      enabled: true,
      standard: null,
    })
  })
})

describe("access checks ask the route for its access answer only", () => {
  afterEach(() => vi.unstubAllGlobals())
  const headersOf = (mock: ReturnType<typeof vi.fn>) =>
    (mock.mock.calls[0]![1] as { headers: Record<string, string> }).headers

  it("a status-only check sends the access-check header and reads no body", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await probeAccessState("t", undefined, "/v1/events", undefined, { limit: 1 })).toBe(true)
    expect(headersOf(fetchMock)["X-Talonic-Access-Check"]).toBe("1")
  })
  it("a check that reads the body asks for the real answer", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ apps: [] }), { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await probeAccessState("t", undefined, "/v1/apps", () => false)).toBe(false)
    expect(headersOf(fetchMock)["X-Talonic-Access-Check"]).toBeUndefined()
  })
  it("a refusal is still a refusal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 403 })),
    )
    expect(await probeAccessState("t", undefined, "/v1/events")).toBe(false)
  })
})

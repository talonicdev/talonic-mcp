import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  appsToolsetAccessCached,
  decisionTasksAccessCached,
  miningAccessCached,
} from "../../src/http-server"
import { probeExternalAppsInUse } from "../../src/tools/apps"
import { probeAppsToolsetAccess } from "../../src/tools/apps-toolset"
import { probeMiningInUse } from "../../src/tools/mining-driver"

const BASE = "https://apps.test.invalid"
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** The three discovery decisions in parallel, as `[access, external, autonomous]`. */
const decide = (token = "tlnc_synthetic", base: string | undefined = BASE) =>
  Promise.all([
    probeAppsToolsetAccess(token, base),
    probeExternalAppsInUse(token, base),
    probeMiningInUse(token, base),
  ])

function stubFetch(answer: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const mock = vi.fn(async (input: string, init: RequestInit = {}) => answer(String(input), init))
  vi.stubGlobal("fetch", mock)
  return mock
}

let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("apps discovery: one read for three decisions", () => {
  it("shares one in-flight read of the modes view", async () => {
    const mock = stubFetch(() => json({ modes: ["rules", "external"] }))
    expect(await decide()).toEqual([true, true, false])
    expect(mock).toHaveBeenCalledTimes(1)
    const [url, init] = mock.mock.calls[0]!
    expect(url).toBe(`${BASE}/v1/apps?view=modes`)
    const headers = new Headers(init!.headers)
    expect(headers.get("authorization")).toBe("Bearer tlnc_synthetic")
    // The body is needed, so the status-only answer must not be requested.
    expect(headers.has("x-talonic-access-check")).toBe(false)
  })

  it("shares the read across the hosted access caches", async () => {
    vi.stubEnv("TALONIC_BASE_URL", BASE)
    const mock = stubFetch(() => json({ modes: ["autonomous"] }))
    const token = "tlnc_hosted_shared"
    expect(
      await Promise.all([
        decisionTasksAccessCached(token),
        appsToolsetAccessCached(token),
        miningAccessCached(token),
      ]),
    ).toEqual([false, true, true])
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it("never shares between credentials", async () => {
    const mock = stubFetch((_url, init) =>
      new Headers(init.headers).get("authorization") === "Bearer tlnc_a"
        ? json({ modes: ["external"] })
        : json({}, 403),
    )
    expect(await Promise.all([decide("tlnc_a"), decide("tlnc_b")])).toEqual([
      [true, true, false],
      [false, false, false],
    ])
    expect(mock).toHaveBeenCalledTimes(2)
  })

  it("never shares between API bases and treats the default base as resolved", async () => {
    const mock = stubFetch((url) =>
      json({ modes: url.startsWith(BASE) ? ["external"] : ["autonomous"] }),
    )
    expect(
      await Promise.all([
        decide("tlnc_a", BASE),
        probeMiningInUse("tlnc_a"),
        probeMiningInUse("tlnc_a", "https://api.talonic.com"),
      ]),
    ).toEqual([[true, true, false], true, true])
    expect(mock).toHaveBeenCalledTimes(2)
  })

  it("asks again after a success, a refusal and a failure", async () => {
    const answers = [
      () => json({ modes: ["external"] }),
      () => json({}, 403),
      () => Promise.reject(new TypeError("synthetic network failure")),
      () => json({ modes: ["autonomous"] }),
    ]
    const mock = stubFetch(() => answers.shift()!())
    expect(await decide()).toEqual([true, true, false])
    expect(await decide()).toEqual([false, false, false])
    expect(await decide()).toEqual(["unknown", "unknown", "unknown"])
    expect(await decide()).toEqual([true, false, true])
    expect(mock).toHaveBeenCalledTimes(4)
  })
})

describe("apps discovery: how answers are classified", () => {
  it.each([400, 401, 403, 404])("HTTP %i is an explicit refusal", async (status) => {
    stubFetch(() => json({ modes: ["external"] }, status))
    expect(await decide()).toEqual([false, false, false])
  })

  it.each([429, 500, 503])("HTTP %i is unknown", async (status) => {
    stubFetch(() => json({}, status))
    expect(await decide()).toEqual(["unknown", "unknown", "unknown"])
  })

  it("a timeout before the answer is unknown", async () => {
    stubFetch(() => Promise.reject(new DOMException("synthetic", "TimeoutError")))
    expect(await decide()).toEqual(["unknown", "unknown", "unknown"])
  })

  it("a timeout while the body is read keeps access and leaves the modes unknown", async () => {
    const stalled = new ReadableStream({
      start: (c) => c.error(new DOMException("synthetic", "TimeoutError")),
    })
    stubFetch(() => new Response(stalled))
    expect(await decide()).toEqual([true, "unknown", "unknown"])
  })

  it.each([
    ["no apps", { modes: [] }, [true, false, false]],
    ["no apps, earlier service", { apps: [] }, [true, false, false]],
    [
      "an earlier service that ignores the view",
      { apps: [{ id: "synthetic", mode: "rules" }, { mode: "autonomous" }] },
      [true, false, true],
    ],
  ])("%s is definite", async (_name, body, expected) => {
    stubFetch(() => json(body))
    expect(await decide()).toEqual(expected)
  })

  it.each([
    ["an empty object", {}],
    ["null", null],
    ["a list", []],
    ["modes that are no list", { modes: "external" }],
    ["modes that are no list next to apps", { modes: null, apps: [] }],
    ["apps that are no list", { apps: {} }],
    ["an unreadable mode", { modes: ["rules", 7] }],
    ["a mode outside the contract", { modes: ["synthetic"] }],
    ["an app without a mode", { apps: [{ id: "synthetic" }, null] }],
  ])("%s keeps access and leaves the modes unknown", async (_name, body) => {
    stubFetch(() => json(body))
    expect(await decide()).toEqual([true, "unknown", "unknown"])
  })

  it("a body that is not JSON keeps access and leaves the modes unknown", async () => {
    stubFetch(() => new Response("<html>"))
    expect(await decide()).toEqual([true, "unknown", "unknown"])
  })

  it("a mode that was read counts next to one that was not", async () => {
    stubFetch(() => json({ modes: ["external", null] }))
    expect(await decide()).toEqual([true, true, "unknown"])
  })

  it("logs the route once without the credential or the body", async () => {
    stubFetch(() => json({ apps: [{ display_name: "private-name" }] }))
    await decide("tlnc_private")
    expect(errors.mock.calls).toEqual([["access probe unanswered: /v1/apps (modes not readable)"]])
  })

  it("a malformed answer does not remove a hosted decision already held", async () => {
    vi.stubEnv("TALONIC_BASE_URL", BASE)
    let t = 0
    const now = () => t
    const token = "tlnc_hosted_malformed"
    stubFetch(() => json({ modes: ["external"] }))
    expect(await decisionTasksAccessCached(token, undefined, now)).toBe(true)
    t += 10 * 60 * 1000
    const mock = stubFetch(() => json({}))
    expect(await decisionTasksAccessCached(token, undefined, now)).toBe(true)
    expect(mock).toHaveBeenCalledTimes(1)
  })
})

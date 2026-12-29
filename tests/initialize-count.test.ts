import { afterEach, describe, expect, it, vi } from "vitest"
import { cachedOutcome } from "../src/http-server.js"
import { familyOf, initializeEvent, recordInitialize } from "../src/initialize-count.js"

const init = (name?: string) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { clientInfo: { name, version: "9.9.9" } },
})

afterEach(() => vi.unstubAllEnvs())

describe("initialize count", () => {
  it("rolls a claimed client up to a family and never names a product", () => {
    expect(familyOf("claude-code")).toBe("anthropic")
    expect(familyOf("ChatGPT")).toBe("openai")
    expect(familyOf("codex-mcp-client")).toBe("openai")
    expect(familyOf("Cursor")).toBe("cursor")
    expect(familyOf("some-new-client")).toBe("other")
    expect(familyOf(undefined)).toBe("unknown")
    expect(familyOf("  ")).toBe("unknown")
  })

  it("describes an initialize by labels only", () => {
    expect(initializeEvent(init("claude-code"), "node", "oauth-token", true)).toEqual({
      event: "mcp_initialized",
      page: "/mcp",
      properties: { family: "anthropic", signed_in: "yes", credential: "oauth" },
    })
    expect(initializeEvent(init("x"), undefined, undefined, false)?.properties).toEqual({
      family: "other",
      signed_in: "no",
      credential: "none",
    })
    expect(initializeEvent(init("x"), "node", "tlnc_abc", false)?.properties).toEqual({
      family: "other",
      signed_in: "no",
      credential: "api_key",
    })
    const text = JSON.stringify(initializeEvent(init("claude-code"), "node", "oauth-token", true))
    expect(text).not.toContain("oauth-token")
    expect(text).not.toContain("claude-code")
    expect(text).not.toContain("9.9.9")
  })

  it("keeps release checks apart from organic requests", () => {
    const event = initializeEvent(init("claude-code"), "Talonic-Discovery-Check/1.0", "t", true)
    expect(event?.event).toBe("mcp_initialized_verification")
    expect(event?.properties.family).toBe("talonic")
    expect(initializeEvent(init("x"), "Talonic-Discovery-Check/1.0 extra", "t", true)?.event).toBe(
      "mcp_initialized",
    )
  })

  it("ignores every other request", () => {
    expect(initializeEvent({ method: "tools/call" }, "node", "t", true)).toBeUndefined()
    expect(initializeEvent([init("x")], "node", "t", true)).toBeUndefined()
    expect(initializeEvent(null, "node", "t", true)).toBeUndefined()
  })

  it("sends nothing without the ingest secret and never throws", async () => {
    const send = vi.fn(async () => new Response(null, { status: 204 }))
    const event = initializeEvent(init("x"), "node", "t", true)
    await recordInitialize(event, send as unknown as typeof fetch)
    expect(send).not.toHaveBeenCalled()

    vi.stubEnv("SITE_EVENTS_INGEST_SECRET", "s3cret")
    vi.stubEnv("TALONIC_BASE_URL", "https://api.example.test")
    await recordInitialize(undefined, send as unknown as typeof fetch)
    expect(send).not.toHaveBeenCalled()
    await recordInitialize(event, send as unknown as typeof fetch, 5_000_000)
    expect(send).toHaveBeenCalledTimes(1)
    const [url, options] = send.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://api.example.test/site-events")
    expect((options.headers as Record<string, string>)["x-site-events-key"]).toBe("s3cret")
    expect(JSON.parse(String(options.body))).toEqual(event)

    const failing = vi.fn(async () => {
      throw new Error("down")
    })
    await expect(
      recordInitialize(event, failing as unknown as typeof fetch, 6_000_000),
    ).resolves.toBeUndefined()
  })

  it("caps a burst within one second", async () => {
    vi.stubEnv("SITE_EVENTS_INGEST_SECRET", "s3cret")
    const send = vi.fn(async () => new Response(null, { status: 204 }))
    const event = initializeEvent(init("x"), "node", "t", true)
    for (let i = 0; i < 40; i++) {
      await recordInitialize(event, send as unknown as typeof fetch, 7_000_000)
    }
    expect(send).toHaveBeenCalledTimes(30)
  })
})

it.each([
  [200, undefined, true],
  [204, "answered", true],
  [204, undefined, undefined],
  [204, "other", undefined],
  [401, undefined, false],
  [503, undefined, undefined],
] as const)("uses one account access check for HTTP %i (%s)", async (status, marker, expected) => {
  const request = vi.fn(
    async (_url: unknown, _init?: RequestInit) =>
      new Response(null, { status, headers: marker ? { "X-Talonic-Access-Check": marker } : {} }),
  )
  vi.stubGlobal("fetch", request)
  try {
    const key = "tlnc_check_" + status + "_" + marker
    expect(await cachedOutcome(key)).toBe(expected)
    expect(request).toHaveBeenCalledTimes(1)
    const headers = new Headers(request.mock.calls[0]?.[1]?.headers)
    expect(headers.get("x-talonic-access-check")).toBe("1")
    expect(headers.get("authorization")).toBe("Bearer " + key)
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each([403, 429, 500, "timeout"])(
  "keeps inconclusive %s out of successful sign-ins on fresh and cached reads",
  async (status) => {
    const request = vi.fn(async () => {
      if (typeof status === "string") throw new Error("timeout")
      return new Response(null, { status })
    })
    vi.stubGlobal("fetch", request)
    try {
      for (let i = 0; i < 2; i++) {
        const outcome = await cachedOutcome("example-" + status)
        expect(
          initializeEvent(init("Codex"), "test", "example", outcome)?.properties.signed_in,
        ).toBe("unknown")
      }
      expect(request).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  },
)

it("shares an in-flight check only for the same credential and releases it after failure", async () => {
  const probe = vi.fn(async (token: string) => token === "parallel-ok")
  const results = await Promise.all([
    ...Array.from({ length: 7 }, () => cachedOutcome("parallel-ok", probe)),
    cachedOutcome("parallel-no", probe),
  ])
  expect(results).toEqual([...Array(7).fill(true), false])
  expect(probe).toHaveBeenCalledTimes(2)

  const failing = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(true)
  await expect(cachedOutcome("recovery", failing)).rejects.toThrow("offline")
  expect(await cachedOutcome("recovery", failing)).toBe(true)
})

it("rechecks the account at OAuth expiry even when the normal cache would still accept it", async () => {
  const credential = `header.${Buffer.from(JSON.stringify({ exp: 102 })).toString("base64url")}.test`
  const probe = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)
  expect(await cachedOutcome(credential, probe, () => 100_000)).toBe(true)
  expect(await cachedOutcome(credential, probe, () => 101_999)).toBe(true)
  expect(await cachedOutcome(credential, probe, () => 102_000)).toBe(false)
  expect(probe).toHaveBeenCalledTimes(2)
})

it("a far-future expiry cannot extend acceptance, and an outage does not hide a later rejection", async () => {
  const credential = `header.${Buffer.from(JSON.stringify({ exp: 88888888 })).toString("base64url")}.test`
  const probe = vi
    .fn()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValue(false)
  expect(await cachedOutcome(credential, probe, () => 0)).toBe(true)
  expect(await cachedOutcome(credential, probe, () => 60_000)).toBeUndefined()
  expect(await cachedOutcome(credential, probe, () => 61_000)).toBeUndefined()
  expect(await cachedOutcome(credential, probe, () => 63_000)).toBe(false)
  expect(probe).toHaveBeenCalledTimes(3)
})

import { afterEach, describe, expect, it, vi } from "vitest"
import { probeAppsToolsetAccess } from "../../src/tools/apps-toolset.js"
import { probeExternalAppsInUse } from "../../src/tools/apps.js"
import { probeMiningInUse } from "../../src/tools/mining-driver.js"

const first = "https://first.invalid"
const check = (token = "one", base = first) =>
  Promise.all([
    probeExternalAppsInUse(token, base),
    probeAppsToolsetAccess(token, base),
    probeMiningInUse(token, base),
  ])
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe("Apps tool discovery", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("asks once, then starts fresh on another discovery, including against an older API", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(reply({ apps: [{ mode: "external" }] }))
      .mockResolvedValueOnce(
        reply({ apps: [{ mode: "autonomous", display_name: "Old format" }], etag: "old" }),
      )
      .mockResolvedValueOnce(reply({ apps: [] }))
    vi.stubGlobal("fetch", send)
    expect(await check()).toEqual([true, true, false])
    expect(send).toHaveBeenCalledTimes(1)
    const [url, init] = send.mock.calls[0]!
    expect(url).toBe(first + "/v1/apps?part=modes")
    const headers = new Headers(init.headers)
    expect(headers.get("authorization")).toBe("Bearer one")
    expect(headers.has("X-Talonic-Access-Check")).toBe(false)
    expect(await check()).toEqual([false, true, true])
    expect(await check()).toEqual([false, true, false])
    expect(send).toHaveBeenCalledTimes(3)
  })

  it("separates concurrent credentials and API origins", async () => {
    const send = vi.fn(async (url: string, init: RequestInit) => {
      const bearer = new Headers(init.headers).get("authorization")
      if (bearer !== "Bearer one") return reply({}, 403)
      return reply({ apps: [{ mode: url.startsWith(first + "/") ? "autonomous" : "external" }] })
    })
    vi.stubGlobal("fetch", send)
    expect(
      await Promise.all([check(), check("two"), check("one", "https://second.invalid")]),
    ).toEqual([
      [false, true, true],
      [false, false, false],
      [true, true, false],
    ])
    expect(send).toHaveBeenCalledTimes(3)
  })

  it.each([401, 403, 404, 429, 503])(
    "classifies HTTP %i once and releases the pending request",
    async (status) => {
      const send = vi
        .fn()
        .mockResolvedValueOnce(reply({}, status))
        .mockResolvedValueOnce(reply({ apps: [{ mode: "external" }] }))
      vi.stubGlobal("fetch", send)
      expect(await check()).toEqual(
        Array(3).fill(status === 429 || status >= 500 ? "unknown" : false),
      )
      expect(await check()).toEqual([true, true, false])
      expect(send).toHaveBeenCalledTimes(2)
    },
  )

  it("never infers missing modes from an incomplete list or retains a network failure", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(reply({ apps: [{ mode: "external" }], partial: true }))
      .mockResolvedValueOnce(reply({ apps: [null] }))
      .mockResolvedValueOnce(reply({ apps: [{ mode: "autonomous" }, { mode: "external" }] }))
    vi.stubGlobal("fetch", send)
    expect(await check()).toEqual(["unknown", "unknown", "unknown"])
    expect(await check()).toEqual(["unknown", true, "unknown"])
    expect(await check()).toEqual(["unknown", true, "unknown"])
    expect(await check()).toEqual([true, true, true])
    expect(send).toHaveBeenCalledTimes(4)
  })
})

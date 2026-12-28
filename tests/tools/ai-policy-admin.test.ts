import { afterEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { createServer } from "../../src/server-factory"
import { aiPolicyAdminAccessCached } from "../../src/http-server"
import { aiPolicyAdminGroup } from "../../src/tools/ai-policy-admin"
import { registerGroup } from "../../src/tools/_groups"

const ORG = "11111111-1111-4111-8111-111111111111"
const [GET, SET] = ["talonic_admin_get_default_provider", "talonic_admin_set_default_provider"]
const tools = (options: object = {}) =>
  (createServer({ apiKey: "tlnc_test", baseUrl: "https://api.example.test", ...options }) as any)
    ._registeredTools

afterEach(() => vi.unstubAllGlobals())

describe("default provider tools", () => {
  it("are listed only for Talonic staff", () => {
    expect(Object.keys(tools())).not.toContain(GET)
    expect(Object.keys(tools())).not.toContain(SET)
    const staff = tools({ includeAiPolicyAdminTools: true })
    expect(staff[GET].annotations.readOnlyHint).toBe(true)
    expect(staff[SET].annotations.readOnlyHint).toBe(false)
  })

  it.each([
    [200, true],
    [403, false],
    [404, false],
  ])("a platform answer of %s to the access check lists them: %s", async (status, listed) => {
    const fetchMock = vi.fn(async (_url: string) => new Response("{}", { status }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await aiPolicyAdminAccessCached(`token-${status}`)).toBe(listed)
    expect(String(fetchMock.mock.calls[0]![0])).toContain("/v1/ai/admin/access")
  })

  it("read by query and write by body, with null sent to remove the setting", async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: any) => {
        calls.push({
          url: String(url),
          method: init.method,
          body: init.body && JSON.parse(init.body),
        })
        return new Response(JSON.stringify({ customer_id: ORG }), { status: 200 })
      }),
    )
    const handlers: Record<string, (args: unknown) => Promise<unknown>> = {}
    registerGroup(
      { registerTool: (name: string, _c: unknown, run: any) => (handlers[name] = run) } as any,
      aiPolicyAdminGroup,
      () => "t",
      "https://api.example.test",
    )
    await handlers[GET]!({ customer_id: "platform-default" })
    await handlers[SET]!({ customer_id: ORG, provider: "provider-a", reason: "outage" })
    await handlers[SET]!({ customer_id: ORG, provider: null, reason: "over" })
    const url = "https://api.example.test/v1/ai/admin/default-provider"
    expect(calls).toEqual([
      { url: `${url}?customer_id=platform-default`, method: "GET", body: undefined },
      { url, method: "PUT", body: { customer_id: ORG, provider: "provider-a", reason: "outage" } },
      { url, method: "PUT", body: { customer_id: ORG, provider: null, reason: "over" } },
    ])
  })

  it("refuse the master view, an empty provider, an omitted one and a missing reason", () => {
    const input = z.object(aiPolicyAdminGroup.tools.find((t) => t.name === SET)!.inputSchema)
    const ok = { customer_id: ORG, provider: null, reason: "x" }
    expect(input.safeParse(ok).success).toBe(true)
    expect(input.safeParse({ ...ok, customer_id: "platform-default" }).success).toBe(true)
    for (const bad of [
      { customer_id: "all" },
      { provider: "" },
      { provider: undefined },
      { reason: "" },
    ])
      expect(input.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false)
  })
})

import { afterEach, describe, expect, it, vi } from "vitest"
import { handlePermission, hookOutput } from "../../src/tools/thread-decisions.js"

describe("thread decisions: the permission hook's output", () => {
  it("allows only on a decided allow", () => {
    expect(
      hookOutput({ id: "a", status: "decided", decision: "allow", decided_by: "person" }),
    ).toMatchObject({
      hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } },
    })
    expect(
      hookOutput({
        id: "a",
        status: "decided",
        decision: "allow",
        decided_by: "rule",
        rule: "git push",
      }).systemMessage,
    ).toContain("standing rule (git push)")
  })

  it("denies with a message on a decided deny", () => {
    const out = hookOutput({ id: "a", status: "decided", decision: "deny" }) as any
    expect(out.hookSpecificOutput.decision.behavior).toBe("deny")
    expect(out.hookSpecificOutput.decision.message).toMatch(/denied/)
  })

  it("gives no decision otherwise, so the terminal asks", () => {
    for (const status of ["ask_here", "pending", "expired", "cancelled"] as const) {
      expect((hookOutput({ id: null, status }) as any).hookSpecificOutput).toBeUndefined()
    }
  })
})

describe("thread decisions: handlePermission", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("falls back to the terminal when the thread cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 404 })))
    const res = await handlePermission(() => "t", "https://api.example", {
      tool: "Bash",
      command: "ls",
    })
    expect(JSON.parse((res.content[0] as any).text)).toEqual({})
  })

  it("drops unfilled hook templates and sends the call", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: null, status: "ask_here" }), { status: 200 }),
      )
    vi.stubGlobal("fetch", fetch)
    await handlePermission(() => "t", "https://api.example", {
      tool: "Bash",
      command: "git push",
      url: "${tool_input.url}",
    })
    const body = JSON.parse(fetch.mock.calls[0][1].body)
    expect(body).toMatchObject({ tool: "Bash", command: "git push" })
    expect(body.url).toBeUndefined()
  })
})

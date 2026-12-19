import { afterEach, describe, expect, it, vi } from "vitest"
import {
  handleAskMe,
  handlePermission,
  hookOutput,
  waitFor,
} from "../../src/tools/thread-decisions.js"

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

describe("thread decision delivery", () => {
  afterEach(() => vi.unstubAllGlobals())

  async function request() {
    const result = await handlePermission(() => "t", "https://api.example", {
      tool: "Bash",
      command: "ls",
      wait_seconds: 10,
    })
    return JSON.parse((result.content[0] as any).text)
  }

  const pending = () => Response.json({ id: "same", status: "pending" })
  const denied = () => Response.json({ id: "same", status: "decided", decision: "deny" })

  it("collects a polled permission once before returning allow", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce(Response.json({ id: "same", status: "decided", decision: "allow" }))
      .mockResolvedValueOnce(Response.json({ id: "same", claimed: true }))
    vi.stubGlobal("fetch", send)
    expect((await request()).hookSpecificOutput.decision.behavior).toBe("allow")
    expect(send.mock.calls.map(([url, init]) => [init.method, new URL(url).pathname])).toEqual([
      ["POST", "/v1/thread/decisions/permission"],
      ["GET", "/v1/thread/decisions/same"],
      ["POST", "/v1/thread/decisions/same/claim"],
    ])
  })

  it.each(["lost", "taken", "different", "unsupported", "malformed"])(
    "asks locally without replaying a claim when the receipt is %s",
    async (issue) => {
      const send = vi
        .fn()
        .mockResolvedValueOnce(pending())
        .mockResolvedValueOnce(Response.json({ id: "same", status: "decided", decision: "allow" }))
        .mockImplementationOnce(async () => {
          if (issue === "lost") throw new TypeError("fetch failed")
          if (issue === "unsupported") return new Response(null, { status: 404 })
          return Response.json({
            id: issue === "different" ? "other" : "same",
            claimed: issue === "malformed" ? "false" : issue !== "taken",
          })
        })
      vi.stubGlobal("fetch", send)
      expect(await request()).toEqual({})
      expect(send).toHaveBeenCalledTimes(3)
    },
  )

  it.each(["rule", "person"])("does not claim an immediate approval again (%s)", async (by) => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ id: "same", status: "decided", decision: "allow", decided_by: by }),
      )
    vi.stubGlobal("fetch", send)
    expect((await request()).hookSpecificOutput.decision.behavior).toBe("allow")
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each(["disconnect", "503"])(
    "recovers a reply after %s without repeating the POST",
    async (failure) => {
      const send = vi.fn().mockResolvedValueOnce(pending())
      if (failure === "disconnect") send.mockRejectedValueOnce(new TypeError("fetch failed"))
      else send.mockResolvedValueOnce(new Response(null, { status: 503 }))
      send.mockResolvedValueOnce(denied())
      vi.stubGlobal("fetch", send)
      expect((await request()).hookSpecificOutput.decision.behavior).toBe("deny")
      expect(send.mock.calls.map(([url, init]) => [init.method, new URL(url).pathname])).toEqual([
        ["POST", "/v1/thread/decisions/permission"],
        ["GET", "/v1/thread/decisions/same"],
        ["GET", "/v1/thread/decisions/same"],
      ])
    },
  )

  it("falls back locally after one retry", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(pending())
      .mockRejectedValue(new TypeError("fetch failed"))
    vi.stubGlobal("fetch", send)
    expect(await request()).toEqual({})
    expect(send).toHaveBeenCalledTimes(3)
  })

  it.each([401, 403, 429])("does not retry a %i response", async (status) => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce(new Response(null, { status }))
    vi.stubGlobal("fetch", send)
    expect(await request()).toEqual({})
    expect(send).toHaveBeenCalledTimes(2)
  })

  it("does not extend the wait to retry a dropped read", async () => {
    const send = vi.fn().mockRejectedValue(new TypeError("fetch failed"))
    vi.stubGlobal("fetch", send)
    await expect(
      waitFor(() => "t", "https://api.example", { id: "same", status: "pending" }, 0.1),
    ).rejects.toThrow("fetch failed")
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("stops a retry when the caller cancels", async () => {
    const controller = new AbortController()
    const send = vi.fn(async () => {
      setTimeout(() => controller.abort(), 5)
      throw new TypeError("fetch failed")
    })
    vi.stubGlobal("fetch", send)
    await expect(
      waitFor(
        () => "t",
        "https://api.example",
        { id: "same", status: "pending" },
        10,
        undefined,
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("asks locally when the card expired without suggesting it can still be approved", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce(Response.json({ id: "same", status: "expired" }))
    vi.stubGlobal("fetch", send)
    expect(await request()).toEqual({
      systemMessage: "The Talonic request expired. Please decide here in the terminal.",
    })
  })

  it("never retries creation when the response is lost", async () => {
    const send = vi.fn().mockRejectedValue(new TypeError("fetch failed"))
    vi.stubGlobal("fetch", send)
    expect(await request()).toEqual({})
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("never applies an approval from another request", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce(Response.json({ id: "other", status: "decided", decision: "allow" }))
    vi.stubGlobal("fetch", send)
    expect(await request()).toEqual({})
  })
})

it("routes a session question once and leaves an active session in the terminal", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ id: null, status: "ask_here" }))
  vi.stubGlobal("fetch", send)
  try {
    const result = await handleAskMe(() => "t", "https://api.example", {
      session: "one",
      question: "Ship?",
      choices: ["Yes", "No"],
    })
    expect(JSON.parse(send.mock.calls[0][1].body).session).toBe("one")
    expect(JSON.parse((result.content[0] as any).text).status).toBe("ask_here")
    expect(send).toHaveBeenCalledTimes(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

describe("bounded and cancellable replies", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each(["timeout", "disconnect"])("discards a successful receipt after %s", async (cause) => {
    const client = new AbortController()
    const now = vi.spyOn(Date, "now").mockReturnValue(1000)
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: "a", status: "pending" }))
      .mockResolvedValueOnce(Response.json({ id: "a", status: "decided", decision: "allow" }))
      .mockImplementationOnce(async () => {
        if (cause === "timeout") now.mockReturnValue(11000)
        else client.abort()
        return Response.json({ id: "a", claimed: true })
      })
    vi.stubGlobal("fetch", send)
    const result = await handlePermission(
      () => "t",
      undefined,
      { tool: "Bash", command: "ls", wait_seconds: 10 },
      undefined,
      client.signal,
    )
    expect(result.structuredContent).toEqual({})
    expect(send).toHaveBeenCalledTimes(3)
  })

  it("does not apply an approval returned after the caller's deadline", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000)
    vi.stubGlobal("fetch", async () => {
      now.mockReturnValue(12_000)
      return Response.json({ id: "a", status: "decided", decision: "allow" })
    })
    const view = await waitFor(() => "t", undefined, { id: "a", status: "pending" }, 10)
    expect(hookOutput(view)).not.toHaveProperty("hookSpecificOutput")
  })

  it("cancels the outstanding permission read when the MCP caller disconnects", async () => {
    const client = new AbortController()
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: "a", status: "pending" }))
      .mockImplementationOnce(async (_url, init) => {
        client.abort()
        expect(init.signal.aborted).toBe(true)
        return Response.json({ id: "a", status: "decided", decision: "allow" })
      })
    vi.stubGlobal("fetch", send)
    const result = await handlePermission(
      () => "t",
      undefined,
      { tool: "Bash", command: "ls" },
      undefined,
      client.signal,
    )
    expect(send.mock.calls[1][1].signal.aborted).toBe(true)
    expect(result.structuredContent).toEqual({})
    expect(send).toHaveBeenCalledTimes(2)
  })

  it("spends the question's wait once and never sends an already cancelled request", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: "a", status: "pending" }))
      .mockResolvedValueOnce(Response.json({ id: "a", status: "decided", choice: "Yes" }))
    vi.stubGlobal("fetch", send)
    const q = { question: "Continue?", choices: ["Yes", "No"], wait_seconds: 10 }
    const result = await handleAskMe(() => "t", undefined, q)
    expect(JSON.parse(send.mock.calls[0][1].body).wait_seconds).toBe(0)
    expect(result.structuredContent).toMatchObject({ choice: "Yes" })
    await handleAskMe(() => "t", undefined, q, undefined, AbortSignal.abort())
    expect(send).toHaveBeenCalledTimes(2)
  })
})

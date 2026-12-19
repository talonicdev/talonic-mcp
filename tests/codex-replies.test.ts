import { createHash, randomUUID } from "node:crypto"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  claimReply,
  pollReplies,
  ReplySources,
  replyDelay,
  claudeReadiness,
} from "../src/codex-replies.js"

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
function fixture() {
  const id = randomUUID(),
    other = randomUUID(),
    key = randomUUID()
  const now = Date.now(),
    since = now - 30000
  const reply = {
    id: key,
    target: sha(key + ":" + sha(id)),
    decided_at: new Date(now - 3000).toISOString(),
    turn_ended_at: new Date(now - 60000).toISOString(),
    project: "notes",
  }
  const thread = {
    id,
    sessionId: id,
    cwd: "/my/notes",
    originator: "codex-tui",
    canAcceptDirectInput: true,
    updatedAt: Math.floor((now - 10000) / 1000),
    status: { type: "idle" },
  }
  const start = vi.fn(async (_params: unknown) => ({ turn: { id: "turn", status: "inProgress" } }))
  const answers = vi.fn(() => ({ structuredContent: { direct_input: true, replies: [reply] } }))
  const pickup = vi.fn((): any => ({
    structuredContent: { reply_id: key, text: "Compare the two itineraries" },
  }))
  const hook = {
    enabled: true,
    trustStatus: "trusted",
    pluginId: "talonic-activity@talonic-mcp",
    eventName: "userPromptSubmit",
    server: "talonic",
    tool: "talonic_thread_work_session",
  }
  const server = {
    name: "talonic",
    authStatus: "oAuth",
    httpUrl: "https://mcp.talonic.com/mcp",
    tools: { talonic_thread_work_read: {} },
  }
  const rpc = vi.fn(async (method: string, params: Record<string, unknown>) => {
    switch (method) {
      case "thread/loaded/list":
        return { data: [other, id] }
      case "hooks/list":
        return { data: [{ hooks: [hook] }] }
      case "mcpServerStatus/list":
        return { data: [server] }
      case "thread/read":
        return { thread }
      case "turn/start":
        return start(params)
      case "mcpServer/tool/call":
        if (params.tool === "talonic_thread_work_session") return pickup()
        return answers()
      default:
        throw Error(method)
    }
  })
  const windows = vi.fn(() => [other, id])
  const claim = vi.fn(() => true)
  return {
    reply,
    hook,
    server,
    thread,
    start,
    claim,
    rpc,
    windows,
    answers,
    pickup,
    run: (at: number | null = since) => pollReplies(rpc, at, windows, claim),
  }
}

describe("NodeTerm Slack pickup", () => {
  it("collects ten distinct sessions concurrently, preserving address, receipts and one start per target", async () => {
    const fixtures = Array.from({ length: 10 }, () => fixture())
    const ids = fixtures.map((f) => f.thread.id)
    const signals = fixtures.map((f) => f.reply)
    const receipts = new Map<string, string>()
    let active = 0,
      peak = 0
    const rpc = async (method: string, p: Record<string, unknown>) => {
      if (method === "thread/loaded/list") return { data: ids }
      const i = ids.indexOf(String(p.threadId))
      const f = fixtures[i]!
      if (method === "mcpServer/tool/call") {
        if (p.tool === "talonic_thread_work_read")
          return { structuredContent: { direct_input: true, replies: [...signals, signals[0]] } }
        const args = p.arguments as any
        if (args.receipt) {
          expect(args.receipt.reply_id).toBe(f.reply.id)
          receipts.set(f.thread.id, args.receipt.receipt)
          return {}
        }
        expect(args.pickup.reply_id).toBe(f.reply.id)
        peak = Math.max(peak, ++active)
        await new Promise((resolve) => setTimeout(resolve, 10))
        active--
        return { structuredContent: { reply_id: f.reply.id, text: "Review " + i } }
      }
      return f.rpc(method, p)
    }
    fixtures[4]!.start.mockRejectedValueOnce(Error("offline"))
    await expect(
      pollReplies(
        rpc,
        Date.now() - 30000,
        () => ids,
        () => true,
      ),
    ).rejects.toThrow("offline")
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThanOrEqual(5)
    fixtures.forEach((f, i) => {
      expect(f.start).toHaveBeenCalledTimes(1)
      expect(f.start).toHaveBeenCalledWith(
        expect.objectContaining({
          threadId: f.thread.id,
          input: [expect.objectContaining({ text: expect.stringContaining("Review " + i) })],
        }),
      )
      expect(receipts.get(f.thread.id)).toBe(i === 4 ? "interrupted" : "started")
    })
  })

  it("checks the target again, sends only the exact reply in durable user input and preserves Codex permissions", async () => {
    const f = fixture()
    expect((await f.run()).started).toBe(1)
    expect(
      f.rpc.mock.calls
        .filter(
          ([method, p]) =>
            method === "mcpServer/tool/call" && p.tool === "talonic_thread_work_read",
        )
        .map(([, p]) => p.threadId),
    ).toEqual([f.windows()[0], f.thread.id])
    expect(f.rpc).toHaveBeenCalledWith("mcpServer/tool/call", {
      threadId: f.thread.id,
      server: "talonic",
      tool: "talonic_thread_work_session",
      arguments: {
        hook: "TeePickup",
        pickup: { session: f.thread.id, reply_id: f.reply.id, channel: "slack", project: "notes" },
      },
    })
    expect(f.start).toHaveBeenCalledWith({
      threadId: f.thread.id,
      input: [
        {
          type: "text",
          text: "Via Tee — Compare the two itineraries\n\nExisting permission limits still apply.",
          text_elements: [],
        },
      ],
    })
    expect(f.start).toHaveBeenCalledTimes(1)
  })
  it.each([
    {},
    { context: "workspace note" },
    { text: "missing id" },
    { reply_id: randomUUID(), text: "wrong reply" },
  ])("never starts on a missing or mismatched answer %o", async (row) => {
    const f = fixture()
    f.pickup.mockReturnValue({ structuredContent: row })
    expect((await f.run()).started).toBe(0)
    expect(f.start).not.toHaveBeenCalled()
  })
  it("skips empty, failed and legacy pickup", async () => {
    const f = fixture()
    f.pickup.mockReturnValueOnce({ structuredContent: { reply_id: f.reply.id, text: "  " } })
    f.pickup.mockReturnValueOnce({
      isError: true,
      structuredContent: { reply_id: f.reply.id, text: "error" },
    })
    await f.run()
    await f.run()
    f.answers.mockReturnValue({ structuredContent: { direct_input: false, replies: [f.reply] } })
    await expect(f.run()).rejects.toThrow("direct reply support")
    expect(f.start).not.toHaveBeenCalled()
  })
  it.each([{ status: { type: "active" } }, { updatedAt: 0 }, { cwd: "/different/notes" }])(
    "leaves a changed session alone during pickup %o",
    async (change) => {
      const f = fixture()
      f.pickup.mockImplementation(() => {
        Object.assign(f.thread, change)
        return { structuredContent: { reply_id: f.reply.id, text: "Continue" } }
      })
      const skipped = vi.fn()
      expect(
        (
          await pollReplies(
            f.rpc,
            Date.now() - 30000,
            f.windows,
            f.claim,
            false,
            undefined,
            undefined,
            skipped,
          )
        ).started,
      ).toBe(0)
      expect(skipped).toHaveBeenCalledWith(expect.stringContaining("session changed"))
      expect(JSON.stringify(skipped.mock.calls)).not.toContain("Continue")
      expect(f.start).not.toHaveBeenCalled()
    },
  )
  it("never claims or starts a turn when checking", async () => {
    const f = fixture()
    expect(await f.run(null)).toEqual({ open: 2, ready: 2, started: 0 })
    expect(f.claim).not.toHaveBeenCalled()
    expect(f.start).not.toHaveBeenCalled()
  })
  it.each([
    { status: { type: "active" } },
    { parentThreadId: randomUUID() },
    { attachedToThreadId: randomUUID() },
    { sessionId: randomUUID() },
    { canAcceptDirectInput: false },
    { cwd: "/other" },
    { updatedAt: Math.ceil(Date.now() / 1000) },
    { originator: "other" },
  ])("skips an ineligible target %o", async (change) => {
    const f = fixture()
    Object.assign(f.thread, change)
    expect((await f.run()).started).toBe(0)
    expect(f.claim).not.toHaveBeenCalled()
  })
  it("rejects stale, pre-start, mismatched and malformed signals", async () => {
    const f = fixture()
    await f.run(Date.now())
    f.reply.decided_at = new Date(Date.now() - 125000).toISOString()
    f.reply.turn_ended_at = new Date(Date.now() - 130000).toISOString()
    f.thread.updatedAt = 0
    await f.run(0)
    f.reply.decided_at = new Date(Date.now() - 1000).toISOString()
    f.reply.target = sha(randomUUID())
    await f.run()
    f.reply.id = "../invalid"
    await f.run()
    expect(f.start).not.toHaveBeenCalled()
  })
  it("leaves a collected reply and a closed window alone", async () => {
    const f = fixture()
    f.answers
      .mockReturnValueOnce({ structuredContent: { direct_input: true, replies: [f.reply] } })
      .mockReturnValueOnce({ structuredContent: { direct_input: true, replies: [] } })
    await f.run()
    f.windows.mockReturnValueOnce([f.thread.id]).mockReturnValueOnce([])
    await f.run()
    expect(f.start).not.toHaveBeenCalled()
  })
  it("does not use a different endpoint or an untrusted hook", async () => {
    const f = fixture()
    f.hook.trustStatus = "untrusted"
    await expect(f.run()).rejects.toThrow()
    f.hook.trustStatus = "trusted"
    f.server.httpUrl = "https://example.test/mcp"
    await expect(f.run()).rejects.toThrow()
    expect(f.answers).not.toHaveBeenCalled()
  })
  it("never replays a start after an ambiguous acknowledgement", async () => {
    const f = fixture()
    const dir = mkdtempSync(join(tmpdir(), "talonic-reply-"))
    try {
      f.claim.mockImplementation((id: string, time: number) => claimReply(id, time, dir))
      f.start.mockRejectedValueOnce(Error("lost connection"))
      await expect(f.run()).rejects.toThrow("lost connection")
      await f.run()
      expect(f.start).toHaveBeenCalledTimes(1)
      expect(readdirSync(dir)).toHaveLength(1)
      expect(claimReply("../invalid", Date.now(), dir)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true })
    }
  })
})

describe("Tee replies", () => {
  it.each(["web", "teams", "telegram"])(
    "accepts %s on a loaded interactive terminal only after separate opt-in",
    async (channel) => {
      const f = fixture()
      f.answers.mockReturnValue({
        structuredContent: {
          direct_input: true,
          replies: [],
          other_replies: [{ ...f.reply, channel, client: "codex" }],
        },
      } as any)
      await f.run()
      expect(f.start).not.toHaveBeenCalled()
      const run = () => pollReplies(f.rpc, Date.now() - 20000, () => [], f.claim, true)
      f.thread.canAcceptDirectInput = false
      await expect(run()).rejects.toThrow()
      f.thread.canAcceptDirectInput = true
      expect((await run()).started).toBe(1)
      expect(f.start).toHaveBeenCalledTimes(1)
    },
  )
  it("isolates clients, rejects unknown channels and never wakes while checking", async () => {
    const f = fixture()
    const listener = { wake: vi.fn(() => true), close: vi.fn(), count: 1 }
    f.answers.mockReturnValue({
      structuredContent: {
        direct_input: true,
        replies: [],
        other_replies: [
          { ...f.reply, client: "claude", channel: "slack" },
          { ...f.reply, client: "codex", channel: "external" },
        ],
      },
    } as any)
    await pollReplies(f.rpc, null, f.windows, f.claim, true, listener)
    expect(listener.wake).not.toHaveBeenCalled()
    await pollReplies(f.rpc, Date.now() - 20000, f.windows, f.claim, true, listener)
    expect(listener.wake).toHaveBeenCalledTimes(1)
    expect(f.start).not.toHaveBeenCalled()
  })
})

describe("reply coverage", () => {
  it("counts successful live reads instead of configured servers and never starts work on a check", async () => {
    const f = fixture()
    f.answers.mockImplementationOnce(() => {
      throw Error("expired")
    })
    expect(await f.run(null)).toEqual({ ready: 1, open: 2, started: 0 })
    expect(f.answers).toHaveBeenCalledTimes(2)
    expect(f.start).not.toHaveBeenCalled()
    expect(f.claim).not.toHaveBeenCalled()
  })

  it("finds replies in the second workspace without leaking the first workspace's result", async () => {
    const f = fixture(),
      sources = new ReplySources()
    const run = () =>
      pollReplies(f.rpc, Date.now() - 20000, f.windows, f.claim, false, undefined, sources)
    f.answers.mockReturnValueOnce({ structuredContent: { direct_input: true, replies: [] } })
    expect((await run()).started).toBe(0)
    expect((await run()).started).toBe(1)
    expect(
      f.rpc.mock.calls
        .filter(
          ([method, p]) =>
            method === "mcpServer/tool/call" && p.tool === "talonic_thread_work_read",
        )
        .map(([, p]) => p.threadId),
    ).toEqual([f.windows()[0], f.thread.id, f.thread.id])
  })

  it("keeps checking healthy sessions after two failed reads and a list reorder", async () => {
    const f = fixture(),
      sources = new ReplySources()
    const ids = [randomUUID(), randomUUID(), f.thread.id]
    const call = async (method: string, params: Record<string, unknown>) => {
      if (method === "thread/loaded/list") return { data: ids }
      if (method === "mcpServer/tool/call" && params.threadId !== f.thread.id)
        throw Error("unavailable")
      return f.rpc(method, params)
    }
    const run = () =>
      pollReplies(call, Date.now() - 20000, () => ids, f.claim, false, undefined, sources)
    await expect(run()).rejects.toThrow("unavailable")
    ids.splice(0, 2, ids[1]!, ids[0]!)
    expect((await run()).started).toBe(1)
    expect(f.start).toHaveBeenCalledTimes(1)
    expect(sources.next([f.thread.id])).toEqual([f.thread.id])
  })

  it("waits only on the first discovery call and confirms the target immediately", async () => {
    const f = fixture()
    const reads = () =>
      f.rpc.mock.calls
        .filter(([, p]) => p.tool === "talonic_thread_work_read")
        .map(([, p]) => p.arguments)
    const now = { sessions: true, replies_only: true }
    const waiting = { ...now, wait_for_reply: true }
    await f.run()
    expect(reads()).toEqual([waiting, now])
    f.rpc.mockClear()
    await f.run(null)
    expect(reads()).toEqual([now, now])
    f.rpc.mockClear()
    f.answers.mockImplementationOnce(() => {
      throw Error("connection lost")
    })
    await f.run()
    expect(reads()).toEqual([waiting, now, now])
  })

  it("renews a completed wait promptly and paces instant empty or stale responses", () => {
    const sources = new ReplySources()
    expect(sources.delay(100, true, 1000)).toBe(250)
    expect(sources.delay(100, false, 5000)).toBe(250)
    expect(sources.delay(100, false, 7000)).toBe(7900)
    expect(replyDelay(8200, false)).toBe(250)
    expect(replyDelay(350, true)).toBe(250)
    expect(replyDelay(350, false)).toBe(7650)
    expect(replyDelay(0, false)).toBe(8000)
    expect(86400000 / replyDelay(0, false)).toBeLessThan(18000)
    expect((replyDelay(8000, false) + 8000) * 11).toBeLessThan(120000)
  })

  it("distinguishes an enabled Claude plugin from a connected one", () => {
    const plugin = (version: string) =>
      JSON.stringify([{ id: "talonic-agent@talonic-mcp", enabled: true, version }])
    const check = (status: string, version = "0.4.6") =>
      claudeReadiness((args) => (args[0] === "plugin" ? plugin(version) : status))
    const good = "Status: ✔ Connected\nURL: https://mcp.talonic.com/mcp\n"
    expect(check(good)).toContain("enabled and connected")
    expect(check(good, "0.4.1")).toContain("update")
    expect(check(good.replace("talonic.com", "example.org"))).toContain("unverified")
    expect(check("Status: ! Needs authentication\nprivate")).toContain("sign in")
    expect(check("private")).not.toContain("private")
  })
})

import { createHash, randomUUID } from "node:crypto"
import { expect, it, vi } from "vitest"
import { CodexRejected } from "../src/codex-replies.js"
import { pollQuestions } from "../src/codex-questions.js"

const sha = (s: string) => createHash("sha256").update(s).digest("hex")

function device() {
  const id = randomUUID(),
    other = randomUUID(),
    key = randomUUID(),
    now = Date.now()
  const seen = new Set<string>()
  const claim = vi.fn((k: string) => {
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const hint = {
    id: key,
    target: sha(key + ":" + sha(id)),
    project: "example",
    created_at: new Date(now - 1000).toISOString(),
    expires_at: new Date(now + 74000).toISOString(),
  }
  const hook = {
    enabled: true,
    trustStatus: "trusted",
    pluginId: "talonic-activity@talonic-mcp",
    eventName: "userPromptSubmit",
    sourcePath: "/fixture/plugins/cache/talonic-mcp/talonic-activity/0.2.3/codex/hooks.json",
    server: "talonic",
    tool: "talonic_thread_work_session",
  }
  const server = {
    name: "talonic",
    authStatus: "oAuth",
    httpUrl: "https://mcp.talonic.com/mcp",
    tools: {
      talonic_thread_work_read: {},
      talonic_thread_work_session: { inputSchema: { properties: { question: {}, turn_id: {} } } },
    },
  }
  const state = {
    target: true,
    active: true,
    can: true,
    flags: [] as string[],
    cwd: "/users/test/example",
    turn: "live",
    picked: true,
    duplicate: false,
    untrusted: false,
    available: true,
    claimed: false,
    expiry: "",
    unsupported: "",
    secondSessionFails: false,
    failAfterClaim: false,
    extra: false,
  }
  const actions: string[] = []
  const steer = vi.fn(async (_input: any) => ({ turnId: state.turn }))
  const pick = vi.fn(() => {
    state.claimed = true
  })
  const rpc = vi.fn(async (method: string, p: Record<string, any>): Promise<any> => {
    const t = p.threadId
    switch (method) {
      case "thread/loaded/list":
        return { data: [other, id] }
      case "thread/read": {
        expect(p.includeTurns).toBe(false)
        return {
          thread: {
            id: t,
            sessionId: t,
            originator: "codex-tui",
            canAcceptDirectInput: state.can,
            cwd: state.cwd,
            status: { type: state.active ? "active" : "idle", activeFlags: state.flags },
          },
        }
      }
      case "thread/turns/list": {
        if (state.unsupported === t || (state.claimed && state.failAfterClaim))
          throw Error("turn gone")
        expect(p).toEqual({ threadId: t, sortDirection: "desc", limit: 1, itemsView: "notLoaded" })
        return { data: [{ id: state.turn, itemsView: "notLoaded", status: "inProgress" }] }
      }
      case "hooks/list":
        return { data: [{ hooks: [hook] }] }
      case "mcpServerStatus/list":
        return { data: [server] }
      case "mcpServer/tool/call": {
        expect(p.server).toBe("talonic")
        expect(p.tool).toBe("talonic_thread_work_session")
        expect(p.arguments.hook).toBe("TeeQuestion")
        const q = p.arguments.question
        actions.push(q.action)
        if (q.action === "signals") {
          if (state.secondSessionFails && t === other && !q.wait) throw Error("closed")
          const ok = state.available && (t !== id || state.target)
          const second = { ...hint, id: other, target: sha(other + ":" + sha(other)) }
          if (state.extra && t === other)
            return { structuredContent: { questions: [second, hint] } }
          return {
            structuredContent: { questions: ok ? (state.duplicate ? [hint, hint] : [hint]) : [] },
          }
        }
        expect(t).toBe(id)
        expect(q).toEqual({
          action: q.action,
          session: id,
          question_id: key,
          project: hint.project,
          ...(q.action === "claim"
            ? { turn_key: sha(JSON.stringify(["talonic.codex.turn.v1", id, state.turn])) }
            : {}),
        })
        if (q.action === "claim") {
          pick()
          return {
            structuredContent: {
              question_id: key,
              claimed: state.picked,
              expires_at: state.expiry || hint.expires_at,
            },
          }
        }
        if (q.action === "decline") return { structuredContent: { closed: true } }
        break
      }
      case "turn/steer":
        return steer(p)
    }
    throw Error("Unexpected " + method)
  })
  const poll = (since: number | null = now - 30000) => pollQuestions(rpc, since, () => [], claim)
  return { id, other, key, now, state, hook, server, hint, steer, claim, pick, actions, poll, rpc }
}

it("checks availability without claiming, reading or steering", async () => {
  const x = device()
  expect(await x.poll(null)).toEqual({ open: 2, ready: 2, sent: 0 })
  expect(x.actions).toEqual(["signals", "signals"])
  expect(x.steer).not.toHaveBeenCalled()
  expect(x.claim).not.toHaveBeenCalled()
})

it("steers the current turn once, even with two sessions in the same folder", async () => {
  const x = device()
  Object.assign(x.hint, { question: "DO NOT COPY", text: "PRIVATE TEXT" })
  expect(await x.poll()).toMatchObject({ sent: 1 })
  expect(await x.poll()).toMatchObject({ sent: 0 })
  expect(x.steer).toHaveBeenCalledTimes(1)
  const p = x.steer.mock.calls[0]![0]
  expect(p).toMatchObject({ threadId: x.id, expectedTurnId: "live" })
  const text = p.input[0].text
  expect(text).toContain(x.key)
  expect(text).toContain(x.id)
  expect(text).not.toMatch(/example|DO NOT COPY|PRIVATE TEXT/)
  expect(x.actions.filter((a) => a === "claim")).toHaveLength(1)
  expect(text).toContain(x.hint.expires_at)
  expect(
    x.rpc.mock.calls.some(
      ([m]) => m === "turn/start" || m === "thread/resume" || m === "turn/interrupt",
    ),
  ).toBe(false)
})

it.each([
  "idle",
  "approval",
  "device",
  "changed project",
  "different account",
  "duplicate",
  "unclaimed",
  "expired",
  "stale",
  "just enabled",
  "wrong target",
])("does not send a question to %s", async (reason) => {
  const x = device()
  if (reason === "idle") x.state.active = false
  if (reason === "approval") x.state.flags = ["waitingOnApproval"]
  if (reason === "device") x.state.can = false
  if (reason === "changed project") x.state.cwd = "/other/project"
  if (reason === "different account") x.state.target = false
  if (reason === "duplicate") x.state.duplicate = true
  if (reason === "unclaimed") x.state.picked = false
  if (reason === "expired") x.hint.expires_at = new Date(x.now - 100).toISOString()
  if (reason === "stale") x.hint.created_at = new Date(x.now - 16000).toISOString()
  if (reason === "wrong target") x.hint.target = sha(randomUUID())
  if (reason === "device") await expect(x.poll()).rejects.toThrow()
  else expect((await x.poll(reason === "just enabled" ? x.now : undefined)).sent).toBe(0)
  expect(x.steer).not.toHaveBeenCalled()
})

it.each(["changed turn", "permission prompt", "moved folder"])(
  "rechecks after the claim and declines for a %s",
  async (reason) => {
    const x = device()
    x.pick.mockImplementation(() => {
      if (reason === "changed turn") x.state.turn = "another"
      if (reason === "permission prompt") x.state.flags = ["waitingOnUserInput"]
      if (reason === "moved folder") x.state.cwd = "/elsewhere/example"
    })
    expect((await x.poll()).sent).toBe(0)
    expect(x.actions.slice(-2)).toEqual(["claim", "decline"])
    expect(x.steer).not.toHaveBeenCalled()
  },
)

it("does not repeat a steer when its acknowledgement is lost", async () => {
  const x = device()
  x.steer.mockRejectedValueOnce(new Error("disconnected"))
  expect((await x.poll()).sent).toBe(0)
  await x.poll()
  expect(x.actions).not.toContain("decline")
  expect(x.steer).toHaveBeenCalledTimes(1)
})

it.each(["untrusted", "non-hosted", "old plugin", "old hook", "unknown hook", "no OAuth"])(
  "refuses a connection with %s",
  async (reason) => {
    const x = device()
    if (reason === "untrusted") x.hook.trustStatus = "untrusted"
    if (reason === "old hook") x.hook.sourcePath = x.hook.sourcePath.replace("/0.2.3/", "/0.2.2/")
    if (reason === "unknown hook") x.hook.sourcePath = "/tmp/hooks.json"
    if (reason === "non-hosted") x.server.httpUrl = "http://localhost:9999"
    if (reason === "old plugin") Object.assign(x.server.tools, { talonic_thread_work_session: {} })
    if (reason === "no OAuth") x.server.authStatus = "notLoggedIn"
    await expect(x.poll()).rejects.toThrow("No session ready")
    expect(x.actions).toEqual([])
    expect(x.steer).not.toHaveBeenCalled()
  },
)

it("checks one turn's metadata in every open session and distinguishes partial readiness", async () => {
  const x = device()
  x.state.unsupported = x.other
  expect(await x.poll(null)).toEqual({ open: 2, ready: 1, sent: 0 })
  expect(x.claim).not.toHaveBeenCalled()
})
it("never polls the server when all terminals are idle", async () => {
  const x = device()
  x.state.active = false
  expect((await x.poll()).sent).toBe(0)
  expect(x.actions).toEqual([])
})
it("declines a definite rejection without retrying", async () => {
  const x = device()
  x.steer.mockRejectedValueOnce(new CodexRejected())
  await x.poll()
  await x.poll()
  expect(x.actions.filter((a) => a === "decline")).toHaveLength(1)
  expect(x.steer).toHaveBeenCalledTimes(1)
})
it("closes a claim when the turn read fails", async () => {
  const x = device()
  x.state.failAfterClaim = true
  await x.poll()
  expect(x.actions.slice(-2)).toEqual(["claim", "decline"])
  expect(x.steer).not.toHaveBeenCalled()
})
it("does not send to a replacement connection, even to decline", async () => {
  const x = device()
  x.pick.mockImplementation(() => {
    x.server.httpUrl = "https://example.com"
  })
  await x.poll()
  expect(x.actions.at(-1)).toBe("claim")
  expect(x.steer).not.toHaveBeenCalled()
})
it("accepts a narrower deadline, ignores an extension and rejects expired confirmations", async () => {
  for (const add of [16000, 80000, -500]) {
    const x = device()
    x.state.expiry = new Date(x.now + add).toISOString()
    const sent = (await x.poll()).sent
    if (add === 16000) {
      expect(sent).toBe(1)
      expect(x.steer.mock.calls[0]![0].input[0].text).toContain(x.state.expiry)
    } else {
      expect(sent).toBe(0)
      expect(x.actions.at(-1)).toBe("decline")
    }
  }
})
it("accepts a one-second clock skew without relaxing the enable cutoff", async () => {
  const x = device()
  x.hint.created_at = new Date(x.now + 1000).toISOString()
  expect((await x.poll()).sent).toBe(1)
})
it("checks other accounts while one connection is waiting", async () => {
  const x = device()
  const original = x.rpc.getMockImplementation()!
  let release: () => void = () => {}
  const waiting = new Promise<void>((ok) => {
    release = ok
  })
  x.rpc.mockImplementation(async (m, p) => {
    if (m === "mcpServer/tool/call" && p.threadId === x.other && p.arguments.question.wait) {
      await waiting
      return { structuredContent: { questions: [] } }
    }
    return original(m, p)
  })
  const result = x.poll()
  try {
    await vi.waitFor(() => expect(x.steer).toHaveBeenCalledTimes(1), { timeout: 1000 })
  } finally {
    release()
  }
  expect((await result).sent).toBe(1)
})
it("ignores a failed target without dropping another question in the same account", async () => {
  const x = device()
  x.state.extra = true
  x.state.secondSessionFails = true
  expect((await x.poll()).sent).toBe(1)
  expect(x.steer).toHaveBeenCalledTimes(1)
})

it.each(["connection", "tool", "hook", "metadata", "service"] as const)(
  "reports a setup gap without identifying or steering a session (%s)",
  async (gap) => {
    const x = device()
    if (gap === "connection") x.server.authStatus = "notLoggedIn"
    if (gap === "tool")
      x.server.tools.talonic_thread_work_session.inputSchema.properties = {} as any
    if (gap === "hook") x.hook.trustStatus = "untrusted"
    const reasons: string[] = []
    const rpc = async (method: string, p: Record<string, unknown>) => {
      if (gap === "metadata" && method === "thread/turns/list") throw Error("private")
      if (gap === "service" && method === "mcpServer/tool/call") return {}
      return x.rpc(method, p)
    }
    const res = await pollQuestions(
      rpc,
      null,
      () => [],
      x.claim,
      undefined,
      (r) => reasons.push(r),
    )
    expect(res).toEqual({ open: 2, ready: 0, sent: 0 })
    expect(reasons).toEqual([gap, gap])
    expect(x.claim).not.toHaveBeenCalled()
    expect(x.steer).not.toHaveBeenCalled()
  },
)

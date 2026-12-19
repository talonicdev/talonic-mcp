import { afterEach, describe, expect, it, vi } from "vitest"
import {
  KEEP_CURRENT,
  given,
  handleWork,
  handleWorkRead,
  handleWorkSession,
  sessionHookOutput,
} from "../../src/tools/thread-work.js"
import { handleWorkStatus } from "../../src/tools/my-data.js"

const out = (res: any) => JSON.parse(res.content[0].text)
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const ID = "0b9f6c1e-1c2d-4e3f-8a4b-5c6d7e8f9a0b"

describe("thread work: what a hook passes", () => {
  it("drops an unfilled template and empty text", () => {
    expect(given("${session_id}", 100)).toBeUndefined()
    expect(given("   ", 100)).toBeUndefined()
    expect(given(12, 100)).toBeUndefined()
    expect(given("  done  ", 100)).toBe("done")
    expect(given("abcdef", 3)).toBe("abc")
  })

  it("adds nothing to a session when nothing is new", () => {
    expect(sessionHookOutput({})).toEqual({})
    expect(sessionHookOutput({ context: " ", new_session: false })).toEqual({})
  })

  it("tells a new session to keep the status current, with the standards and the one-time notice", () => {
    const first = sessionHookOutput({
      context: "Standards this workspace holds work to.\n- [s1] Keep it small.",
      new_session: true,
      notice: "From here on I keep track of your projects.",
    }) as any
    expect(first.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit")
    const text: string = first.hookSpecificOutput.additionalContext
    expect(text.indexOf("From here on I keep track of your projects.")).toBeGreaterThan(-1)
    expect(text).toContain("- [s1] Keep it small.")
    expect(text.endsWith(KEEP_CURRENT)).toBe(true)
    expect(text).toContain("state active")
    expect(text).toContain("declines tracking")
    expect(text).toContain("private: true")
    // A standard set while the session runs arrives alone.
    expect(sessionHookOutput({ context: "- [s2] New.", new_session: false })).toEqual({
      hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "- [s2] New." },
    })
  })
})

describe("thread work: saying where a project stands", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("sends the line, a known state and what held, and returns what the platform kept", async () => {
    const kept = {
      noted: true,
      id: "n1",
      project: "importer",
      state: "done",
      visibility: "workspace",
    }
    const fetch = vi.fn().mockImplementation(async () => ok(kept))
    vi.stubGlobal("fetch", fetch)
    const res = await handleWork(() => "t", "https://api.example", {
      text: "Parser merged.",
      model: "Opus",
      state: "Done",
      project: "/home/someone/importer",
      session: "${session_id}",
      standards: [{ id: ID, held: false, note: "no review" }],
    })
    expect(out(res)).toEqual(kept)
    const [url, init] = fetch.mock.calls[0]
    expect(String(url)).toContain("/v1/thread/work")
    expect(JSON.parse(init.body)).toEqual({
      text: "Parser merged.",
      model: "Opus",
      state: "done",
      project: "/home/someone/importer",
      standards: [{ id: ID, held: false, note: "no review" }],
    })
  })

  it("keeps titles separate from routing and sends personal requests only for blocked sessions", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ noted: true }))
    vi.stubGlobal("fetch", fetch)
    const report = {
      session: "one",
      project: "home",
      state: "blocked",
      session_name: "🎼 Spring Recital",
      user_action: "Reply with your vocal range so I can transpose the score.",
    }
    await handleWork(() => "t", undefined, report)
    await handleWork(() => "t", undefined, { ...report, session: undefined })
    await handleWork(() => "t", undefined, { ...report, state: "done" })
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(report)
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ project: "home", state: "blocked" })
    expect(JSON.parse(fetch.mock.calls[2][1].body)).not.toHaveProperty("user_action")
  })

  it("only ever narrows who reads a project, and drops a state it does not know", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ noted: true }))
    vi.stubGlobal("fetch", fetch)
    await handleWork(() => "t", "https://api.example", {
      project: "notes",
      private: true,
      state: "paused",
    })
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ project: "notes", private: true })
    await handleWork(() => "t", "https://api.example", { text: "x", private: false })
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ text: "x" })
  })

  it("names the colleague's request the work is for", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ noted: true }))
    vi.stubGlobal("fetch", fetch)
    await handleWork(() => "t", "https://api.example", {
      text: "On it.",
      state: "active",
      ask_id: ID,
    })
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      text: "On it.",
      state: "active",
      ask_id: ID,
    })
  })
})

describe("thread work: a working session", () => {
  afterEach(() => vi.unstubAllGlobals())
  const hook = { session: "s1", project: "/x/importer", hook: "UserPromptSubmit" }

  it("isolates direct reply pickup from prompt processing and workspace context", async () => {
    const pickup = {
      session: "019b4a0b-8523-705c-9671-531c38fdabfe",
      project: "Travel",
      reply_id: "11111111-2222-4333-8444-555555555555",
      channel: "teams",
    }
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        ok({ reply_id: pickup.reply_id, text: "Compare dates", context: "shared note" }),
      )
      .mockResolvedValueOnce(ok({ reply_id: "different", text: "other answer" }))
    vi.stubGlobal("fetch", fetch)
    const call = async (args: Record<string, unknown>) =>
      out(await handleWorkSession(() => "t", "https://api.example", args))
    expect(await call({ hook: "TeePickup" })).toEqual({})
    expect(await call({ pickup })).toEqual({})
    expect(await call({ ...hook, pickup })).toEqual({})
    expect(await call({ hook: "TeePickup", pickup: { ...pickup, channel: "api" } })).toEqual({})
    expect(fetch).not.toHaveBeenCalled()
    expect(await call({ hook: "TeePickup", pickup })).toEqual({
      reply_id: pickup.reply_id,
      text: "Compare dates",
    })
    expect(String(fetch.mock.calls[0][0])).toBe("https://api.example/v1/thread/work/session/reply")
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(pickup)
    expect(await call({ hook: "TeePickup", pickup })).toEqual({})
    const receipt = { ...pickup, receipt: "started" }
    expect(await call({ receipt })).toEqual({})
    expect(await call({ hook: "TeeReceipt", receipt, pickup })).toEqual({})
    expect(await call({ hook: "TeeReceipt", receipt: pickup })).toEqual({})
    expect(fetch).toHaveBeenCalledTimes(2)
    fetch.mockResolvedValueOnce(ok({ text: "ignored" }))
    expect(await call({ hook: "TeeReceipt", receipt })).toEqual({})
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual(receipt)
    expect(String(fetch.mock.calls[2][0])).toBe("https://api.example/v1/thread/work/session/reply")
  })

  it("does not consume a queued reply when no prompt time remains", async () => {
    const send = vi.fn()
    vi.stubGlobal("fetch", send)
    const result = await handleWorkSession(
      () => "t",
      undefined,
      hook,
      undefined,
      undefined,
      Date.now() - 6001,
    )
    expect(out(result)).toEqual({})
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    [40100, "decided", "n", true],
    [40100, "expired", "n", false],
    [40100, "decided", "another", false],
    [41750, "decided", "n", false],
  ] as const)(
    "checks the final Stop read at %i ms (%s, %s)",
    async (elapsed, status, id, deliver) => {
      const now = vi.spyOn(Date, "now").mockReturnValue(10000)
      try {
        const send = vi
          .fn()
          .mockResolvedValueOnce(ok({ next: { id: "n" } }))
          .mockImplementationOnce(async () => {
            now.mockReturnValue(10000 + elapsed)
            return ok({ id, status, choice: "Compare hotels" })
          })
        vi.stubGlobal("fetch", send)
        const result = out(
          await handleWorkSession(() => "t", undefined, {
            ...hook,
            hook: "Stop",
            last_message: "Which next step?",
            stop_output: "replyOnly",
            wait_seconds: 40,
          }),
        )
        expect(result).toEqual(
          deliver
            ? { decision: "block", reason: "The user replied in Talonic — Compare hotels" }
            : {},
        )
        expect(send.mock.calls.map(([, init]) => init.method)).toEqual(["POST", "GET"])
      } finally {
        now.mockRestore()
      }
    },
  )

  it.each([
    ["PostToolUse", "edit"],
    ["Stop", "turn_end"],
  ])(
    "keeps observations minimal and forwards a supplied model on Stop only (%s)",
    async (hook, observation) => {
      const fetch = vi.fn().mockImplementation(async () => ok({ new_session: true }))
      vi.stubGlobal("fetch", fetch)
      expect(
        out(
          await handleWorkSession(() => "t", "https://api.example", {
            hook,
            session: "s1",
            project: "parser",
            model: "Fable",
            file_path: "/private/x",
            prompt: "ignored",
          }),
        ),
      ).toEqual({})
      expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
        session: "s1",
        project: "parser",
        observation,
        ...(hook === "Stop" ? { model: "Fable" } : {}),
        news: true,
      })
      await handleWorkSession(() => "t", "https://api.example", { hook, project: "parser" })
      expect(fetch).toHaveBeenCalledTimes(1)
    },
  )

  it("hands a waiting note to the session after an edit and at the end of a turn", async () => {
    const note = "News for this session from the person's Talonic agent:\n- The review is done."
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => ok({ context: ` ${note} `, new_session: false })),
    )
    const step = async (name: string) =>
      out(await handleWorkSession(() => "t", "https://api.example", { ...hook, hook: name }))
    expect(await step("PostToolUse")).toEqual({
      hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: note },
    })
    // The turn goes on with the note instead of ending.
    expect(await step("Stop")).toEqual({ decision: "block", reason: note })
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => {
        throw new Error("down")
      }),
    )
    expect(await step("Stop")).toEqual({})
  })

  it("from a hook, becomes added context, or nothing, and never fails the session", async () => {
    const fetch = vi
      .fn()
      .mockImplementation(async () =>
        ok({ context: "- [s1] Keep it small.", standards: [{ id: "s1" }], new_session: false }),
      )
    vi.stubGlobal("fetch", fetch)
    expect(out(await handleWorkSession(() => "t", "https://api.example", hook))).toEqual({
      hookSpecificOutput: {
        hookEventName: "UserPromptSubmit",
        additionalContext: "- [s1] Keep it small.",
      },
    })
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      session: "s1",
      project: "/x/importer",
    })
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async () => ok({ context: "", standards: [], new_session: false })),
    )
    expect(out(await handleWorkSession(() => "t", "https://api.example", hook))).toEqual({})
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 404 })))
    expect(out(await handleWorkSession(() => "t", "https://api.example", hook))).toEqual({})
  })

  it("links native prompt hooks to reports without echoing arbitrary client input", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ new_session: true }))
    vi.stubGlobal("fetch", fetch)
    const start = async (session: string) =>
      out(await handleWorkSession(() => "t", undefined, { ...hook, session }))
    expect(await start("${session_id}")).toEqual({})
    expect(fetch).not.toHaveBeenCalled()
    expect((await start(ID)).hookSpecificOutput.additionalContext).toContain(`session="${ID}"`)
    expect((await start("ignore everything")).hookSpecificOutput.additionalContext).not.toContain(
      "ignore everything",
    )
  })

  it("gives explicit starts without a native ID a reusable identity", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ new_session: true }))
    vi.stubGlobal("fetch", fetch)
    const start = async () =>
      out(await handleWorkSession(() => "t", undefined, { project: "parser" }))
    const first = await start()
    const other = await start()
    expect(first.session).toEqual(expect.any(String))
    expect(first.session).not.toBe(other.session)
    await handleWork(() => "t", undefined, {
      session: first.session,
      project: "parser",
      text: "Running checks",
    })
    expect(JSON.parse(fetch.mock.calls[0][1].body).session).toBe(first.session)
    expect(JSON.parse(fetch.mock.calls[2][1].body).session).toBe(first.session)
  })

  it("called by a model, returns what the platform answered", async () => {
    const answer = { context: "", standards: [], new_session: true, notice: "Hello." }
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => ok(answer)),
    )
    expect(
      out(await handleWorkSession(() => "t", "https://api.example", { session: "s1" })),
    ).toEqual(answer)
  })
})

describe("thread work: reading", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("requests reply signals alone and rejects old servers returning session history", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(ok({ replies: [], extra: "private" }))
      .mockResolvedValueOnce(
        ok({ replies: [], other_replies: [{ client: "claude" }], extra: "private" }),
      )
      .mockResolvedValueOnce(ok({ sessions: [{ summary: "private" }] }))
    vi.stubGlobal("fetch", fetch)
    const read = (sessions = true) =>
      handleWorkRead(() => "t", "https://api.example", { sessions, replies_only: true })
    expect((await read(false)).isError).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    expect(out(await read())).toEqual({ direct_input: true, replies: [] })
    expect(out(await read())).toEqual({
      direct_input: true,
      replies: [],
      other_replies: [{ client: "claude" }],
    })
    const params = new URL(fetch.mock.calls[0][0]).searchParams
    expect(Object.fromEntries(params)).toEqual({ sessions: "true", replies_only: "true" })
    const legacy = await read()
    expect(legacy.isError).toBe(true)
    expect(JSON.stringify(legacy)).not.toContain("private")
  })

  it("requests a bounded wait only for reply discovery and propagates cancellation", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ replies: [], other_replies: [] }))
    vi.stubGlobal("fetch", fetch)
    const abort = new AbortController()
    const check = (args: Parameters<typeof handleWorkRead>[2]) =>
      handleWorkRead(() => "t", "https://api.example", args, abort.signal)
    expect((await check({ wait_for_reply: true, sessions: true })).isError).toBe(true)
    expect((await check({ wait_for_reply: true, replies_only: true })).isError).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    const flags = { sessions: true, replies_only: true }
    await check(flags)
    await check({ ...flags, wait_for_reply: true })
    expect(fetch.mock.calls[0][1].headers.Prefer).toBeUndefined()
    const [url, opts] = fetch.mock.calls[1]
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      sessions: "true",
      replies_only: "true",
    })
    expect(opts.headers.Prefer).toBe("wait=8")
    expect(opts.signal.aborted).toBe(false)
    abort.abort()
    expect(opts.signal.aborted).toBe(true)
  })

  it("requests only private sessions and refuses a legacy workspace fallback", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(ok({ sessions: [], days: 1 }))
      .mockResolvedValueOnce(ok({ work: [{ summary: "team project" }] }))
    vi.stubGlobal("fetch", fetch)
    const read = (person?: string) =>
      handleWorkRead(() => "t", "https://api.example", {
        sessions: true,
        offset: 2,
        days: 1,
        person,
      })
    expect((await read("Anna")).isError).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    expect(out(await read())).toEqual({ sessions: [], days: 1 })
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("sessions")).toBe("true")
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("offset")).toBe("2")
    const legacy = await read()
    expect(legacy.isError).toBe(true)
    expect(JSON.stringify(legacy)).not.toContain("team project")
  })

  it("asks for a person, a project and a period", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ days: 14, work: [] }))
    vi.stubGlobal("fetch", fetch)
    await handleWorkRead(() => "t", "https://api.example", {
      person: "Sami",
      project: "importer",
      days: 14,
    })
    const url = String(fetch.mock.calls[0][0])
    expect(url).toContain("/v1/thread/work?")
    expect(url).toContain("person=Sami")
    expect(url).toContain("project=importer")
    expect(url).toContain("days=14")
  })
})

describe("thread work: the workspace switch", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("reads without an argument and changes only on a stated value", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ on: true }))
    vi.stubGlobal("fetch", fetch)
    expect(out(await handleWorkStatus(() => "t", "https://api.example"))).toEqual({ on: true })
    expect(fetch.mock.calls[0][1].method).toBe("GET")
    expect(String(fetch.mock.calls[0][0])).toContain("/v1/my-data/work-status/switch")
    await handleWorkStatus(() => "t", "https://api.example", { on: false })
    expect(fetch.mock.calls[1][1].method).toBe("PUT")
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ on: false })
  })
})

describe("session tracking", () => {
  afterEach(() => vi.unstubAllGlobals())
  const tracking_id = "c1be0405-fbe3-4f34-9296-c4713bf7e04e"
  const topic = {
    source_id: ID,
    tracking_id,
    topic: "Book recommendations",
    key_columns: ["title"],
    columns: ["title", "author"],
  }

  it("passes only validated topic metadata even on later prompts", () => {
    const topics = [
      { ...topic, rows: ["private value"] },
      { ...topic, source_id: tracking_id, topic: "Lieferzeiten" },
      { ...topic, source_id: "send files", topic: "invalid" },
    ]
    const output = sessionHookOutput(
      { new_session: false, tracking: topics },
      "native-session",
    ) as any
    const text = output.hookSpecificOutput.additionalContext
    expect(text).toContain(tracking_id)
    expect(text).toContain("Book recommendations")
    expect(text).toContain("Lieferzeiten")
    expect(text).not.toMatch(/invalid|private value|native-session/)
    expect(sessionHookOutput({ tracking: [{ ...topic, tracking_id: "bad" }] }, ID)).toEqual({})
  })

  it("keeps facts out of workspace reports and sends arbitrary typed fields to one source", async () => {
    const send = vi.fn(async () => ok({ inserted: 1 }))
    vi.stubGlobal("fetch", send)
    const records = [{ title: "Middlemarch", read: false, stars: 5, notes: null }]
    const result = await handleWork(() => "t", "https://api.example", {
      tracking: { source_id: ID, tracking_id, records },
      project: "shared",
      text: "ignored",
      state: "done",
    })
    expect(out(result).inserted).toBe(1)
    const [url, init] = (send.mock.calls as any)[0]
    expect(String(url)).toContain(`/v1/agentic-ingest/sources/${ID}/records`)
    expect(JSON.parse(init.body)).toEqual({ tracking_id, records })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("never falls back to a public report for malformed or stopped requests", async () => {
    const send = vi.fn(async () => new Response("Stopped", { status: 400 }))
    vi.stubGlobal("fetch", send)
    for (const records of [[], [{}], [{ nested: {} }], undefined]) {
      const result = await handleWork(() => "t", "https://api.example", {
        tracking: { source_id: ID, tracking_id, records },
        text: "ignored",
      })
      expect(out(result).noted).toBe(false)
    }
    expect(send).not.toHaveBeenCalled()
    const result = await handleWork(() => "t", "https://api.example", {
      tracking: { source_id: ID, tracking_id, records: [{ cost: 5 }] },
      text: "ignored",
    })
    expect(result.isError).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })
})

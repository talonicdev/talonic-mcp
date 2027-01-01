import { createHash, randomUUID } from "node:crypto"
import { afterEach, expect, it, vi } from "vitest"
import { handleWorkSession } from "../../src/tools/thread-work.js"
afterEach(() => vi.unstubAllGlobals())

const question_id = randomUUID(),
  session = randomUUID(),
  project = "example",
  hook = "TeeQuestion"
const address = { question_id, session, project }
const turn_key = "a".repeat(64)
it("sends a per-session turn digest without prompt text or the raw turn ID", async () => {
  const turn_id = randomUUID()
  const fetch = vi.fn().mockResolvedValue(ok({ context: "" }))
  vi.stubGlobal("fetch", fetch)
  await invoke({ session, project, turn_id, hook: "UserPromptSubmit", prompt: "never send" })
  expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
    session,
    project,
    turn_key: createHash("sha256")
      .update(JSON.stringify(["talonic.codex.turn.v1", session, turn_id]))
      .digest("hex"),
  })
})
const invoke = async (args: Record<string, unknown>, signal?: AbortSignal) => {
  const r = await handleWorkSession(() => "test", "https://api.example", args, undefined, signal)
  return r.structuredContent
}
const ok = (x: unknown) => new Response(JSON.stringify(x), { status: 200 })
it("separates the question protocol from prompts, notes, direct replies and project reports", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const question = { action: "read", ...address }
  for (const args of [
    { question },
    { hook },
    { hook: "UserPromptSubmit", question },
    { hook, question, session: randomUUID() },
    { hook, question: { ...address, action: "claim" } },
    { hook, question: { ...question, turn_key } },
    { hook, question, project: "elsewhere" },
    { hook, question, last_message: "do not send" },
    { hook, question: { ...question, last_message: "no" } },
    { hook, question: { ...question, answer: "no" } },
    { hook, question: { ...question, action: "signals" } },
    { hook, question: { ...question, action: "answer" } },
    { hook, question: { ...question, action: "answer", answer: "x".repeat(641) } },
    { hook, question: { ...question, wait: true } },
  ]) {
    expect(await invoke(args)).toMatchObject(args.hook === hook ? { status: "unconfirmed" } : {})
  }
  expect(fetch).not.toHaveBeenCalled()
})
it("waits for a bounded hint without exposing question content or terminal context", async () => {
  const d = Date.now()
  const signal = {
    id: question_id,
    target: "a".repeat(64),
    project,
    created_at: new Date(d).toISOString(),
    expires_at: new Date(d + 75000).toISOString(),
  }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(ok({ questions: [signal], answer: "discard" }))
    .mockResolvedValueOnce(ok({ questions: [{ ...signal, question: "discard" }] }))
  vi.stubGlobal("fetch", fetch)
  const ask = { hook, question: { action: "signals", wait: true } }
  expect(await invoke(ask)).toEqual({ questions: [signal] })
  const [url, request] = fetch.mock.calls[0]!
  expect(url).toBe("https://api.example/v1/thread/work/session/question")
  expect(JSON.parse(request.body)).toEqual({ action: "signals" })
  expect(new Headers(request.headers).get("Prefer")).toBe("wait=8")
  expect(await invoke(ask)).toMatchObject({ status: "unconfirmed" })
})
it("only releases a bounded question for the right address and returns receipts without echoing the answer", async () => {
  const expires_at = new Date(Date.now() + 75000).toISOString()
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const step = (action: string, response: unknown, answer?: string) => {
    fetch.mockResolvedValueOnce(ok(response))
    return invoke({
      hook,
      question: {
        action,
        ...address,
        ...(action === "claim" ? { turn_key } : {}),
        ...(answer ? { answer } : {}),
      },
    })
  }
  expect(
    await step("claim", { question_id, expires_at, claimed: true, question: "private" }),
  ).toEqual({ question_id, claimed: true, expires_at })
  expect(await step("read", { question_id: randomUUID(), question: "other" })).toMatchObject({
    status: "unconfirmed",
  })
  expect(await step("read", { question_id, question: "a".repeat(321) })).toMatchObject({
    status: "unconfirmed",
  })
  const read = await step("read", { question_id, question: "Who owns this?", context: "private" })
  expect(read).toMatchObject({ question_id, question: "Who owns this?" })
  expect(JSON.stringify(read)).not.toContain("private")
  expect(await step("answer", { question_id, received: true, answer: "Kim" }, "Kim")).toEqual({
    question_id,
    received: true,
  })
  expect(JSON.parse(fetch.mock.calls[4]![1].body)).toEqual({
    ...address,
    action: "answer",
    answer: "Kim",
  })
  expect(await step("decline", { question_id, closed: true, context: "other" })).toEqual({
    question_id,
    closed: true,
  })
})
it("does not send cancelled calls", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const c = new AbortController()
  c.abort()
  await invoke({ hook, question: { ...address, action: "claim", turn_key } }, c.signal).catch(
    () => {},
  )
  expect(fetch).not.toHaveBeenCalled()
})

it("accepts an identical repeated address without forwarding the top-level copy", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(ok({ question_id, received: true }))
  vi.stubGlobal("fetch", fetch)
  const question = { action: "answer", ...address, answer: "The release is pending." }
  expect(await invoke({ hook, question, session, project })).toEqual({
    question_id,
    received: true,
  })
  expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual(question)
})
it.each(["claim", "read", "answer", "decline"])(
  "reports unconfirmed %s without details or retries",
  async (action) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("private 403 detail", { status: 403 }))
      .mockRejectedValueOnce(new Error("private connection detail"))
      .mockResolvedValueOnce(ok({}))
    vi.stubGlobal("fetch", fetch)
    for (let i = 1; i <= 3; i++) {
      const result = await invoke({
        hook,
        question: {
          ...address,
          action,
          ...(action === "claim" ? { turn_key } : {}),
          ...(action === "answer" ? { answer: "private fact" } : {}),
        },
      })
      expect(result).toMatchObject({
        status: "unconfirmed",
        instruction: expect.stringMatching(/do not repeat/i),
      })
      expect(JSON.stringify(result)).not.toContain("private")
      expect(fetch).toHaveBeenCalledTimes(i)
    }
  },
)
it("does not report readiness without a placed question table", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok({ questions: [], available: false })))
  expect(await invoke({ hook, question: { action: "signals" } })).toMatchObject({
    status: "unconfirmed",
  })
})

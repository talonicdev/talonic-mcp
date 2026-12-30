import { afterEach, describe, expect, it, vi } from "vitest"
import {
  handleCloseSheet,
  handleDecideApproval,
  handleDecideDraft,
  handleDecideSheet,
  handleEvents,
  handleGetFile,
  handleListDrafts,
  handleOpenAsks,
  handleSend,
  handleSendFiles,
  handleState,
  probeThreadAccess,
} from "../../src/tools/thread"
import {
  handleConfirmTurn,
  handleGetTurn,
  handleHomePage,
  probeAgentTurnsAccess,
} from "../../src/tools/agent-turns"
import {
  handleDecideFieldRequest,
  handleFeed,
  handleShare,
  handleShareItems,
  probeMyDataAccess,
} from "../../src/tools/my-data"
import { createServer } from "../../src/server-factory"

const KEY = "0f3c9a1b2d4e5f60718293a4b5c6d7e8f9012345"
const token = () => "tlnc_key"
const A = "44444444-4444-4444-8444-444444444444"
const D = "55555555-5555-4555-8555-555555555555"
const HASH = "a".repeat(64)

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function stub(...bodies: unknown[]) {
  const fetchMock = vi.fn()
  for (const b of bodies) fetchMock.mockResolvedValueOnce(jsonResponse(b))
  fetchMock.mockResolvedValue(jsonResponse(bodies[bodies.length - 1] ?? {}))
  vi.stubGlobal("fetch", fetchMock)
  return (i = 0) => {
    const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit]
    const body = init.body
    return {
      url,
      method: init.method,
      body: typeof body === "string" ? JSON.parse(body) : body,
      headers: new Headers(init.headers),
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("waiting for a thread answer", () => {
  const sent = {
    event: { seq: 9, cycleId: "c1", actor: "user", kind: "message", body: "hi" },
    replayed: false,
  }
  const reply = { seq: 10, cycleId: "c1", actor: "agent", kind: "message", body: "Answer" }
  const idle = { seq: 11, cycleId: "c1", actor: "system", kind: "status", body: "idle" }
  const busy = () => jsonResponse({ code: "RECORDS_UNAVAILABLE" }, 503)
  const complete = () => jsonResponse({ events: [reply, idle], cursor: 11 })
  const send = (signal?: AbortSignal) =>
    handleSend(token, undefined, { text: "hi", idempotency_key: "once", wait_seconds: 10 }, signal)
  const responses = (...pages: Response[]) => {
    vi.useFakeTimers()
    const request = vi.fn()
    for (const page of pages) request.mockResolvedValueOnce(page)
    vi.stubGlobal("fetch", request)
    return request
  }

  it("retries only the signed read from the last confirmed cursor", async () => {
    const request = responses(jsonResponse(sent), busy(), complete())
    const pending = send()
    await vi.advanceTimersByTimeAsync(3_100)
    expect((await pending).structuredContent).toEqual({
      ...sent,
      answer: [reply],
      cursor: 11,
      done: true,
    })
    expect(request.mock.calls.map(([url, init]) => [init.method, url])).toEqual([
      ["POST", "https://api.talonic.com/v1/thread/messages"],
      ["GET", "https://api.talonic.com/v1/thread/events?after=9"],
      ["GET", "https://api.talonic.com/v1/thread/events?after=9"],
    ])
    for (const [, init] of request.mock.calls)
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer tlnc_key")
  })

  it("keeps the receipt and partial answer when the retry also fails", async () => {
    const other = { ...idle, cycleId: "another" }
    const page = jsonResponse({ events: [reply, other], cursor: 11 })
    const request = responses(jsonResponse(sent), page, busy(), busy())
    const pending = send()
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await pending).structuredContent).toEqual({
      ...sent,
      answer: [reply],
      cursor: 11,
      done: false,
    })
    expect(request).toHaveBeenCalledTimes(4)
    for (const [url, init] of request.mock.calls.slice(2)) {
      expect(init.method).toBe("GET")
      expect(url).toMatch(/events\?after=11$/)
    }
  })

  it("does not claim acceptance or repeat the write when the POST fails", async () => {
    const request = responses(busy())
    expect((await send()).isError).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it("leaves a rate-limited read for the caller without another request", async () => {
    const request = responses(jsonResponse(sent), jsonResponse({}, 429))
    const pending = send()
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await pending).structuredContent).toEqual({
      ...sent,
      answer: [],
      cursor: 9,
      done: false,
    })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([401, 403])("keeps an HTTP %i refusal strict after a partial answer", async (status) => {
    const request = responses(
      jsonResponse(sent),
      jsonResponse({ events: [reply], cursor: 10 }),
      jsonResponse({}, status),
    )
    const pending = send()
    await vi.advanceTimersByTimeAsync(10_000)
    const out = await pending
    expect(out.isError).toBe(true)
    expect(out.structuredContent).toBeUndefined()
    expect(out.content[0]!.text).toContain(`HTTP ${status}`)
    expect(request).toHaveBeenCalledTimes(3)
  })

  it("does not use evidence that arrived after the wait expired", async () => {
    const request = responses(jsonResponse(sent))
    let finish!: (response: Response) => void
    const late = new Promise<Response>((resolve) => {
      finish = resolve
    })
    request.mockReturnValueOnce(late)
    const pending = send()
    await vi.advanceTimersByTimeAsync(10_001)
    finish(complete())
    expect((await pending).structuredContent).toEqual({
      ...sent,
      answer: [],
      cursor: 9,
      done: false,
    })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it("honors cancellation before the send and while the answer is in flight", async () => {
    const client = new AbortController()
    const request = responses(jsonResponse(sent))
    expect((await send(AbortSignal.abort())).isError).toBe(true)
    expect(request).not.toHaveBeenCalled()
    request.mockImplementationOnce(async () => {
      client.abort()
      return complete()
    })
    const pending = send(client.signal)
    await vi.advanceTimersByTimeAsync(2_000)
    const out = await pending
    expect(out.isError).toBe(true)
    expect(out.structuredContent).toBeUndefined()
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[0]![1].signal).toBe(client.signal)
    expect(request.mock.calls[1]![1].signal.aborted).toBe(true)
  })
})

describe("thread tool handlers", () => {
  it("state and events read the person's thread", async () => {
    const call = stub({ enabled: true, events: [], cursor: 3 })
    await handleState(token, undefined)
    expect(call()).toMatchObject({ url: "https://api.talonic.com/v1/thread/state", method: "GET" })
    const call2 = stub({ events: [], cursor: 3, has_more: false })
    await handleEvents(token, undefined, { after: 3, limit: 50 })
    expect(call2().url).toBe("https://api.talonic.com/v1/thread/events?after=3&limit=50")
  })

  it("send posts the message with the Idempotency-Key and returns at once with wait 0", async () => {
    const call = stub({
      event: { seq: 9, cycleId: "c1", actor: "user", kind: "message", body: "hi" },
      replayed: false,
    })
    const res = await handleSend(token, undefined, {
      text: "hi",
      idempotency_key: "retry-1",
      wait_seconds: 0,
    })
    const c = call()
    expect(c).toMatchObject({
      url: "https://api.talonic.com/v1/thread/messages",
      method: "POST",
      body: { text: "hi" },
    })
    expect(c.headers.get("idempotency-key")).toBe("retry-1")
    expect(c.headers.get("authorization")).toBe("Bearer tlnc_key")
    expect(JSON.parse(res.content[0]!.text as string)).toMatchObject({
      replayed: false,
      answer: [],
      cursor: 9,
    })
  })

  it("send waits for the exchange to go idle and returns its answer", async () => {
    vi.useFakeTimers()
    stub(
      {
        event: { seq: 9, cycleId: "c1", actor: "user", kind: "message", body: "hi" },
        replayed: false,
      },
      {
        events: [
          {
            seq: 10,
            cycleId: "c1",
            actor: "agent",
            kind: "message",
            body: "Three contracts end before March.",
          },
          { seq: 11, cycleId: "other", actor: "agent", kind: "message", body: "unrelated" },
          { seq: 12, cycleId: "c1", actor: "system", kind: "status", body: "idle" },
        ],
        cursor: 12,
      },
    )
    const pending = handleSend(token, undefined, { text: "hi", wait_seconds: 10 })
    await vi.advanceTimersByTimeAsync(2_000)
    const out = JSON.parse((await pending).content[0]!.text as string)
    expect(out.done).toBe(true)
    expect(out.cursor).toBe(12)
    expect(out.answer.map((e: { body: string }) => e.body)).toEqual([
      "Three contracts end before March.",
    ])
  })

  it("a replayed send does not wait", async () => {
    const fetchCalls = stub({ event: null, replayed: true })
    const out = JSON.parse(
      (await handleSend(token, undefined, { text: "hi", idempotency_key: "k" })).content[0]!
        .text as string,
    )
    expect(out).toMatchObject({ event: null, replayed: true, done: true })
    expect(fetchCalls().url).toContain("/v1/thread/messages")
  })

  it("send_files posts multipart with every file", async () => {
    const call = stub({ event: { seq: 1 }, replayed: false })
    await handleSendFiles(token, undefined, {
      files: [{ filename: "a.pdf", content_base64: Buffer.from("%PDF").toString("base64") }],
      text: "my receipt",
    })
    const c = call()
    expect(c.url).toBe("https://api.talonic.com/v1/thread/files")
    const form = c.body as FormData
    expect(form.getAll("file")).toHaveLength(1)
    expect(form.get("text")).toBe("my receipt")
  })

  it("rejects damaged inline files before posting any part of the message", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    for (const content_base64 of ["c2F!t", "c2Ftc", "YQ==Yg==", "YQ="]) {
      const result = await handleSendFiles(token, undefined, {
        files: [
          { filename: "one.txt", content_base64: "eA==" },
          { filename: "two.txt", content_base64 },
        ],
      })
      expect(result.isError).toBe(true)
      expect(result.content[0]!.text).toMatch(/base64/)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("given a path it cannot read, asks for an upload link and returns one command that hands the files in", async () => {
    const call = stub({
      upload_url: "https://api.talonic.com/v1/thread/hand-in/tok",
      expires_at: "2030-01-01T00:15:00.000Z",
      field: "file",
      max_files: 5,
      max_bytes: 26214400,
    })
    const res = await handleSendFiles(token, undefined, {
      files: [
        { path: "/Users/sam/Desktop/plan.html" },
        { path: "/Users/sam/My Files/it's; a, plan.md" },
      ],
      text: "send this to Saurabh",
      tz: "Europe/Berlin",
      idempotency_key: "k1",
    })
    expect(res.isError).toBeFalsy()
    const c = call()
    expect(c.url).toBe("https://api.talonic.com/v1/thread/files/link")
    expect(c.method).toBe("POST")
    expect(c.body).toEqual({ text: "send this to Saurabh", tz: "Europe/Berlin" })
    expect(c.headers.get("Idempotency-Key")).toBe("k1")
    const out = JSON.parse(res.content[0]!.text as string)
    expect(out.handed_in).toBe(false)
    expect(out.upload).toEqual({
      url: "https://api.talonic.com/v1/thread/hand-in/tok",
      expires_at: "2030-01-01T00:15:00.000Z",
    })
    // A single quote in a path leaves the shell's quotes and comes back: '\''
    expect(out.command).toBe(
      [
        "curl -sS",
        `-F 'file=@"/Users/sam/Desktop/plan.html"'`,
        `-F 'file=@"/Users/sam/My Files/it'\\''s; a, plan.md"'`,
        "'https://api.talonic.com/v1/thread/hand-in/tok'",
      ].join(" "),
    )
    expect(out.next).toMatch(/Run `command`/)
    // The credential never appears in what the model is handed.
    expect(res.content[0]!.text).not.toContain("tlnc_key")
  })

  it("the upload command keeps a given file name and survives quotes and backslashes in a path", async () => {
    stub({
      upload_url: "https://api.talonic.com/v1/thread/hand-in/tok",
      expires_at: "2030-01-01T00:15:00.000Z",
    })
    const res = await handleSendFiles(token, undefined, {
      files: [{ path: String.raw`C:\docs\a "b".pdf`, filename: "report.pdf" }],
    })
    const out = JSON.parse(res.content[0]!.text as string)
    // Inside curl's double quotes a backslash and a double quote are each escaped with a backslash.
    expect(out.command).toBe(
      [
        "curl -sS",
        String.raw`-F 'file=@"C:\\docs\\a \"b\".pdf";filename="report.pdf"'`,
        "'https://api.talonic.com/v1/thread/hand-in/tok'",
      ].join(" "),
    )
  })

  it("on the hosted server a call may not mix paths and inline bytes, and a refused link is an error", async () => {
    const mixed = await handleSendFiles(token, undefined, {
      files: [{ path: "/a.md" }, { filename: "b.md", content_base64: "eA==" }],
    })
    expect(mixed.isError).toBe(true)
    expect(mixed.content[0]!.text).toMatch(/every file/)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ message: "Not found" }, 404)),
    )
    const refused = await handleSendFiles(token, undefined, { files: [{ path: "/a.md" }] })
    expect(refused.isError).toBe(true)
  })

  it("sends a local file by path in a local install", async () => {
    const { mkdtemp, writeFile, readFile } = await import("node:fs/promises")
    const { join } = await import("node:path")
    const { tmpdir } = await import("node:os")
    const dir = await mkdtemp(join(tmpdir(), "thread-files-"))
    await writeFile(join(dir, "handover.md"), "# Handover")
    const call = stub({ event: { seq: 1 }, replayed: false })
    await handleSendFiles(
      token,
      undefined,
      { files: [{ path: join(dir, "handover.md") }], text: "send this to Saurabh" },
      { localFiles: true },
    )
    const file = (call().body as FormData).get("file") as File
    expect(file.name).toBe("handover.md")
    expect(await file.text()).toBe("# Handover")

    // A file a colleague sent comes back as text, or is saved into a folder.
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("# Handover", {
            headers: {
              "content-type": "text/markdown",
              "content-disposition": "attachment; filename*=UTF-8''handover.md",
            },
          }),
      ),
    )
    const asText = await handleGetFile(token, undefined, { document_id: D })
    expect(JSON.parse((asText.content[0] as { text: string }).text)).toMatchObject({
      name: "handover.md",
      text: "# Handover",
    })
    const saved = await handleGetFile(
      token,
      undefined,
      { document_id: D, save_to: dir },
      { localFiles: true },
    )
    expect(JSON.parse((saved.content[0] as { text: string }).text).saved_to).toBe(
      join(dir, "handover.md"),
    )
    expect(await readFile(join(dir, "handover.md"), "utf8")).toBe("# Handover")
  })

  it("decisions name exactly the card the person saw", async () => {
    const call = stub({ outcome: "done", line: "Sent.", replayed: false })
    await handleDecideDraft(token, undefined, {
      approval_id: A,
      draft_id: D,
      draft_version: 2,
      payload_hash: HASH,
      approved: true,
    })
    expect(call()).toMatchObject({
      url: `https://api.talonic.com/v1/thread/drafts/${A}/decision`,
      method: "POST",
      body: { approved: true, draft_id: D, draft_version: 2, payload_hash: HASH },
    })
    const call2 = stub({ ok: true })
    await handleDecideApproval(token, undefined, { approval_id: A, approved: false })
    expect(call2()).toMatchObject({
      url: `https://api.talonic.com/v1/thread/approvals/${A}`,
      body: { approved: false },
    })
    const call3 = stub({ drafts: [] })
    await handleListDrafts(token, undefined)
    expect(call3().url).toBe("https://api.talonic.com/v1/thread/drafts")
  })

  it("open asks reads the inbox route, with an optional limit", async () => {
    const call = stub({ asks: [] })
    await handleOpenAsks(token, undefined, {})
    expect(call()).toMatchObject({ url: "https://api.talonic.com/v1/thread/asks" })
    const call2 = stub({ asks: [] })
    await handleOpenAsks(token, undefined, { limit: 5 })
    expect(call2().url).toBe("https://api.talonic.com/v1/thread/asks?limit=5")
  })

  it("sheet decisions carry the version and may take a decision back", async () => {
    const call = stub({ version: 3 })
    await handleDecideSheet(token, undefined, {
      sheet_id: A,
      row_key: "r1",
      decision: null,
      expected_version: 2,
    })
    expect(call()).toMatchObject({
      url: `https://api.talonic.com/v1/thread/sheets/${A}/decisions`,
      body: { row_key: "r1", decision: null, expected_version: 2 },
    })
    const call2 = stub({ ok: true })
    await handleCloseSheet(token, undefined, { sheet_id: A })
    expect(call2()).toMatchObject({
      url: `https://api.talonic.com/v1/thread/sheets/${A}/close`,
      method: "POST",
    })
  })
})

describe("agent turn and my data handlers", () => {
  it("reads and confirms the person's own turn, reads their home page", async () => {
    const call = stub({ ok: true, id: A, status: "running" })
    await handleConfirmTurn(token, undefined, { turn_id: A, confirmed: true })
    expect(call()).toMatchObject({
      url: `https://api.talonic.com/v1/agent/turns/${A}/confirm`,
      method: "POST",
      body: { confirmed: true },
    })
    const call2 = stub({ id: A })
    await handleGetTurn(token, undefined, { turn_id: A })
    expect(call2().url).toBe(`https://api.talonic.com/v1/agent/turns/${A}`)
    const call3 = stub({ html: null })
    await handleHomePage(token, undefined)
    expect(call3().url).toBe("https://api.talonic.com/v1/agent/home/page")
  })

  it("my data reads the feed and routes share decisions", async () => {
    const call = stub({})
    await handleFeed(token, undefined)
    expect(call().url).toBe("https://api.talonic.com/v1/my-data")
    const call2 = stub({})
    await handleShare(token, undefined, { source_id: A, action: "stop_sharing", user_ids: [] })
    expect(call2()).toMatchObject({
      url: `https://api.talonic.com/v1/my-data/sources/${A}/stop-sharing`,
      body: { user_ids: [] },
    })
    const call3 = stub({})
    await handleShareItems(token, undefined, {
      source_id: A,
      action: "share",
      document_ids: [D],
      recipient_id: A,
    })
    expect(call3()).toMatchObject({
      url: `https://api.talonic.com/v1/my-data/sources/${A}/items/share`,
      body: { document_ids: [D], recipient_id: A },
    })
  })

  it("field request decisions send the field each action needs, and refuse a missing reason", async () => {
    const call = stub({})
    await handleDecideFieldRequest(token, undefined, {
      request_id: A,
      action: "deny",
      text: "Not for this purpose",
    })
    expect(call()).toMatchObject({
      url: `https://api.talonic.com/v1/my-data/field-requests/${A}/deny`,
      body: { reason: "Not for this purpose" },
    })
    const call2 = stub({})
    await handleDecideFieldRequest(token, undefined, { request_id: A, action: "withdraw" })
    expect(call2()).toMatchObject({
      url: `https://api.talonic.com/v1/my-data/field-requests/${A}/withdraw`,
      body: undefined,
    })
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const res = await handleDecideFieldRequest(token, undefined, {
      request_id: A,
      action: "clarify",
    })
    expect(res.isError).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("probe gating", () => {
  it("each probe is a 200 on its own route", async () => {
    for (const [probe, path] of [
      [probeThreadAccess, "/v1/thread/drafts"],
      [probeAgentTurnsAccess, "/v1/agent/home/page"],
      [probeMyDataAccess, "/v1/me/data"],
    ] as const) {
      const ok = vi.fn().mockResolvedValue(jsonResponse({}))
      vi.stubGlobal("fetch", ok)
      expect(await probe("tlnc_key")).toBe(true)
      expect(ok.mock.calls[0]![0]).toBe(`https://api.talonic.com${path}`)
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({}, 404)))
      expect(await probe("tlnc_key")).toBe(false)
    }
  })

  it("lists the tools only when included", async () => {
    const names = async (opts: Record<string, boolean>) => {
      const server = createServer({ apiKey: KEY, ...opts }) as any
      return Object.keys(server._registeredTools ?? {})
    }
    const none = await names({})
    expect(
      none.some(
        (n) =>
          n.startsWith("talonic_thread_") ||
          n.startsWith("talonic_my_data") ||
          n === "talonic_agent_confirm_turn",
      ),
    ).toBe(false)
    const all = await names({
      includeThreadTools: true,
      includeAgentTurnTools: true,
      includeMyDataTools: true,
    })
    for (const n of [
      "talonic_thread_send",
      "talonic_thread_decide_draft",
      "talonic_thread_decide_sheet",
      "talonic_agent_confirm_turn",
      "talonic_agent_home_page",
      "talonic_my_data",
      "talonic_my_data_decide_field_request",
    ]) {
      expect(all).toContain(n)
    }
  })
})

describe("probeKeyLacksThreadScope", () => {
  const answer = (status: number, body: unknown) =>
    vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(body), { status }))
  afterEach(() => vi.restoreAllMocks())

  it("is true only for an API key refused for its scopes", async () => {
    const { probeKeyLacksThreadScope } = await import("../../src/tools/thread.js")
    answer(403, { reason: "insufficient_scope" })
    expect(await probeKeyLacksThreadScope("tlnc_k")).toBe(true)
    answer(403, { reason: "feature_disabled" })
    expect(await probeKeyLacksThreadScope("tlnc_k")).toBe(false)
    answer(200, {})
    expect(await probeKeyLacksThreadScope("tlnc_k")).toBe(false)
    answer(401, {})
    expect(await probeKeyLacksThreadScope("tlnc_k")).toBe(false)
    answer(503, {})
    expect(await probeKeyLacksThreadScope("tlnc_k")).toBe("unknown")
    // A sign-in is never asked: it has its own check.
    const spy = vi.spyOn(globalThis, "fetch")
    expect(await probeKeyLacksThreadScope("a.b.c")).toBe(false)
    expect(spy).not.toHaveBeenCalled()
  })
})

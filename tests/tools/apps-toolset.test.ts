import { afterEach, describe, expect, it, vi } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { createServer } from "../../src/server-factory"
import { APPS_TOOLSET_TOOLS, probeAppsToolsetAccess } from "../../src/tools/apps-toolset"

const APP = "11111111-1111-4111-8111-111111111111"
const RUN = "22222222-2222-4222-8222-222222222222"
const REVIEW = "33333333-3333-4333-8333-333333333333"

interface Call {
  method: string
  path: string
  query: Record<string, string>
  body: any
  auth: string | null
}

/** Route-table fetch stub: `"METHOD /path"` → response body (or [status, body]). */
function stubApi(routes: Record<string, unknown | [number, unknown]>) {
  const calls: Call[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(String(input))
      const method = init.method ?? "GET"
      calls.push({
        method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        auth: new Headers(init.headers).get("authorization"),
      })
      const hit = routes[`${method} ${url.pathname}`]
      if (hit === undefined) return new Response('{"message":"no route"}', { status: 404 })
      const [status, body] = Array.isArray(hit) ? hit : [200, hit]
      return new Response(JSON.stringify(body), {
        status: status as number,
        headers: { "content-type": "application/json" },
      })
    }),
  )
  return calls
}

async function connect(includeThreadTools = false, includeAppsToolset = true) {
  const server = createServer({
    apiKey: "tlnc_test",
    baseUrl: "https://mcp.test.invalid",
    includeThreadTools,
    includeAppsToolset,
  })
  const client = new Client({ name: "t", version: "1" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = (await client.callTool({ name, arguments: args })) as any
    return { isError: res.isError === true, data: res.structuredContent ?? res.content?.[0]?.text }
  }
  return { client, call }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("Apps across personal agent screens and classic manifests", () => {
  const sheets = "/v1/thread/sheets"
  const classic = { id: APP, display_name: "Tracker", enabled: true }
  const screen = { id: RUN, title: "Tracker", kind: "view", status: "open", table: "list.items" }
  const view = {
    sheet: {
      ...screen,
      table: "lists.items",
      definition: {
        tables: ["list.progress", "list.progress"],
        options: [],
        beside: [{ table: "lists.items" }, { table: "hubspot.deals" }],
        page: "private-page",
      },
    },
    rows: [{ value: "private-row" }],
    app: { ticket: "private-ticket", digest: "opaque" },
    unavailable: false,
  }

  it("keeps both kinds even for matching titles and includes inactive screens only on request", async () => {
    const calls = stubApi({
      "GET /v1/apps": { apps: [classic] },
      [`GET ${sheets}`]: {
        sheets: [screen, { id: REVIEW, status: "done", title: "Archived", kind: "decide" }],
      },
    })
    const { call, client } = await connect(true)
    const result = await call("talonic_list_apps", {})
    expect(result.data).toMatchObject({
      partial: false,
      unavailable: [],
      count: 2,
      apps: [
        { ...classic, app_kind: "classic" },
        {
          id: RUN,
          app_kind: "screen",
          display_name: "Tracker",
          enabled: true,
          list_keys: ["list.items"],
        },
      ],
    })
    expect((await call("talonic_list_apps", { enabled_only: false })).data.apps[2]).toMatchObject({
      id: REVIEW,
      enabled: false,
      screen_kind: "decide",
    })
    expect(calls.filter((c) => c.path === "/v1/apps").map((c) => c.query)).toEqual([
      { enabled: "true" },
      {},
    ])
    expect(calls.every((c) => c.auth === "Bearer tlnc_test")).toBe(true)
    await client.close()
  })

  it("keeps visible results, distinguishes a failed source and errors when neither source can be read", async () => {
    const routes: Record<string, unknown> = {
      "GET /v1/apps": { apps: [classic] },
      [`GET ${sheets}`]: [500, {}],
    }
    stubApi(routes)
    const { call, client } = await connect(true)
    expect((await call("talonic_list_apps", {})).data).toMatchObject({
      partial: true,
      unavailable: ["screen"],
      count: 1,
    })
    routes["GET /v1/apps"] = [403, {}]
    routes[`GET ${sheets}`] = { sheets: [screen] }
    expect((await call("talonic_list_apps", {})).data).toMatchObject({
      partial: true,
      unavailable: ["classic"],
      count: 1,
    })
    routes[`GET ${sheets}`] = [403, {}]
    expect((await call("talonic_list_apps", {})).isError).toBe(true)
    await client.close()
  })

  it("resolves ids and projects the bound lists without records, code or a runtime ticket", async () => {
    const calls = stubApi({
      [`GET /v1/apps/${APP}`]: { ...classic, contract: { fields: [] } },
      [`GET ${sheets}/${RUN}`]: view,
    })
    const { call, client } = await connect(true)
    expect((await call("talonic_get_app", { app_id: APP })).data).toMatchObject({
      app_kind: "classic",
      contract: { fields: [] },
    })
    const result = await call("talonic_get_app", { app_id: RUN })
    expect(result.data).toMatchObject({
      id: RUN,
      app_kind: "screen",
      data_set: "lists.items",
      app_list_keys: ["list.progress"],
      list_keys: ["list.progress", "list.items"],
      related_data_sets: ["lists.items", "hubspot.deals"],
      records_unavailable: false,
    })
    expect(JSON.stringify(result)).not.toMatch(/private-|ticket|page|rows/)
    expect(calls.map((c) => c.path)).toEqual([
      `/v1/apps/${APP}`,
      `/v1/apps/${RUN}`,
      `${sheets}/${RUN}`,
    ])
    await client.close()
  })

  it("keeps the visible records and file digest on detailed reads without returning the runtime ticket", async () => {
    stubApi({ [`GET ${sheets}/${RUN}`]: view })
    const { call, client } = await connect(true)
    const result = await call("talonic_thread_get_sheet", { sheet_id: RUN })
    expect(result.data).toEqual({ ...view, app: { digest: "opaque" } })
    await client.close()
  })

  it("makes the read available to screen users without exposing classic mutations", async () => {
    const calls = stubApi({ [`GET ${sheets}/${RUN}`]: view })
    const { call, client } = await connect(true, false)
    const names = (await client.listTools()).tools.map((t) => t.name)
    expect(names).toContain("talonic_get_app")
    expect(names).not.toContain("talonic_create_app")
    expect((await call("talonic_get_app", { app_id: RUN })).data.app_kind).toBe("screen")
    expect((await call("talonic_get_app", { app_id: APP, app_kind: "classic" })).isError).toBe(true)
    expect(calls.map((c) => c.path)).toEqual([`${sheets}/${RUN}`])
    await client.close()
  })

  it("does not probe screens when disabled or retry authentication failures through a different route", async () => {
    const calls = stubApi({
      "GET /v1/apps": { apps: [classic] },
      [`GET /v1/apps/${APP}`]: [401, {}],
    })
    const { call, client } = await connect()
    expect((await call("talonic_list_apps", {})).data.unavailable).toEqual(["screen"])
    expect((await call("talonic_get_app", { app_id: RUN, app_kind: "screen" })).isError).toBe(true)
    await client.close()
    const both = await connect(true)
    expect((await both.call("talonic_get_app", { app_id: APP })).isError).toBe(true)
    expect(calls.map((c) => c.path)).toEqual(["/v1/apps", `/v1/apps/${APP}`])
    await both.client.close()
  })
})

describe("Apps toolset gating", () => {
  it("is not listed unless the probe passed", () => {
    const off = Object.keys((createServer({ apiKey: "tlnc_test" }) as any)._registeredTools)
    for (const name of APPS_TOOLSET_TOOLS) expect(off).not.toContain(name)
    const on = Object.keys(
      (createServer({ apiKey: "tlnc_test", includeAppsToolset: true }) as any)._registeredTools,
    )
    for (const name of APPS_TOOLSET_TOOLS) expect(on).toContain(name)
    expect(APPS_TOOLSET_TOOLS).toHaveLength(25)
  })

  it("probe: 200 on /v1/apps lists, a refusal does not, a 5xx is unknown", async () => {
    stubApi({ "GET /v1/apps": { apps: [] } })
    expect(await probeAppsToolsetAccess("t")).toBe(true)
    stubApi({ "GET /v1/apps": [403, {}] })
    expect(await probeAppsToolsetAccess("t")).toBe(false)
    stubApi({ "GET /v1/apps": [503, {}] })
    expect(await probeAppsToolsetAccess("t")).toBe("unknown")
  })

  it("marks reads read-only and changes as writes", () => {
    const t = (createServer({ apiKey: "tlnc_test", includeAppsToolset: true }) as any)
      ._registeredTools
    for (const n of [
      "talonic_get_app",
      "talonic_get_app_logic",
      "talonic_list_app_runs",
      "talonic_get_run_verdicts",
      "talonic_list_app_reviews",
      "talonic_check_app_acceptance",
    ])
      expect(t[n].annotations.readOnlyHint, n).toBe(true)
    for (const n of [
      "talonic_create_app",
      "talonic_save_app_draft",
      "talonic_publish_app",
      "talonic_run_app",
      "talonic_resolve_app_review",
      "talonic_disable_app",
    ])
      expect(t[n].annotations.readOnlyHint, n).toBe(false)
  })

  it("descriptions name no internal mechanics", () => {
    const t = (createServer({ apiKey: "tlnc_test", includeAppsToolset: true }) as any)
      ._registeredTools
    for (const n of APPS_TOOLSET_TOOLS) {
      const d = t[n].description as string
      expect(d, n).not.toMatch(/\b(LLM|GPT|Claude|Anthropic|OpenAI|model|prompt|embedding)s?\b/i)
    }
  })
})

describe("Apps toolset: each tool hits the verified platform route", () => {
  it.each([
    ["talonic_get_app", { app_id: APP }, "GET", `/v1/apps/${APP}`, undefined],
    [
      "talonic_create_app",
      { slug: "freight-check", display_name: "Freight check", mode: "autonomous" },
      "POST",
      "/v1/apps",
      { slug: "freight-check", display_name: "Freight check", mode: "autonomous" },
    ],
    [
      "talonic_save_app_draft",
      { app_id: APP, content: { mode: "rules" } },
      "PATCH",
      `/v1/apps/${APP}`,
      { content: { mode: "rules" } },
    ],
    ["talonic_list_app_versions", { app_id: APP }, "GET", `/v1/apps/${APP}/versions`, undefined],
    [
      "talonic_publish_app",
      { app_id: APP, version: 3 },
      "POST",
      `/v1/apps/${APP}/versions/3/publish`,
      undefined,
    ],
    ["talonic_enable_app", { app_id: APP }, "POST", `/v1/apps/${APP}/enable`, undefined],
    ["talonic_disable_app", { app_id: APP }, "POST", `/v1/apps/${APP}/disable`, undefined],
    ["talonic_get_app_logic", { app_id: APP }, "GET", `/v1/apps/${APP}/logic`, undefined],
    ["talonic_get_app_fields", { app_id: APP }, "GET", `/v1/apps/${APP}/logic/fields`, undefined],
    [
      "talonic_interpret_app_rules",
      { app_id: APP, card_ids: ["c1"], guidance: "city is in shipper_city", locale: "de" },
      "POST",
      `/v1/apps/${APP}/logic/compile`,
      { card_ids: ["c1"], guidance: "city is in shipper_city", locale: "de" },
    ],
    [
      "talonic_propose_app_edit",
      { app_id: APP, instruction: "pause the weight rule" },
      "POST",
      `/v1/apps/${APP}/edit-proposals`,
      { instruction: "pause the weight rule" },
    ],
    [
      "talonic_apply_app_edit",
      { app_id: APP, ops: [{ op: "pause", card_id: "c1" }] },
      "POST",
      `/v1/apps/${APP}/edit-proposals/apply`,
      { ops: [{ op: "pause", card_id: "c1" }] },
    ],
    ["talonic_get_app_acceptance", { app_id: APP }, "GET", `/v1/apps/${APP}/acceptance`, undefined],
    [
      "talonic_save_app_acceptance",
      { app_id: APP, cases: [{ expected_decision: "approve" }], tolerance: 0.1 },
      "PUT",
      `/v1/apps/${APP}/acceptance`,
      { cases: [{ expected_decision: "approve" }], tolerance: 0.1 },
    ],
    [
      "talonic_run_app",
      { app_id: APP, input: { a: 1 }, dry_run: true, idempotency_key: "k1" },
      "POST",
      `/v1/apps/${APP}/runs`,
      { input: { a: 1 }, dry_run: true, idempotency_key: "k1" },
    ],
    ["talonic_get_run_record", { run_id: RUN }, "GET", `/v1/runs/${RUN}/record`, undefined],
    [
      "talonic_raise_app_review",
      {
        app_id: APP,
        kind: "judgment",
        question: "Is this a duplicate?",
        input_contract: { type: "object" },
        team_id: REVIEW,
      },
      "POST",
      `/v1/apps/${APP}/reviews`,
      {
        kind: "judgment",
        question: "Is this a duplicate?",
        input_contract: { type: "object" },
        team_id: REVIEW,
      },
    ],
    [
      "talonic_resolve_app_review",
      { review_id: REVIEW, values: { duplicate: true }, feedback: { proposal_verdict: "partial" } },
      "POST",
      `/v1/reviews/${REVIEW}/resolve`,
      { values: { duplicate: true }, feedback: { proposal_verdict: "partial" } },
    ],
    [
      "talonic_interview_app_review",
      { review_id: REVIEW, message: "yes", transcript: [{ role: "assistant", text: "dup?" }] },
      "POST",
      `/v1/reviews/${REVIEW}/interview`,
      { message: "yes", transcript: [{ role: "assistant", text: "dup?" }] },
    ],
  ])("%s → %s %s", async (name, args, method, path, body) => {
    const calls = stubApi({ [`${method} ${path}`]: { ok: true } })
    const { call, client } = await connect()
    const res = await call(name, args)
    expect(res.isError, JSON.stringify(res.data)).toBe(false)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.method).toBe(method)
    expect(calls[0]!.path).toBe(path)
    expect(calls[0]!.body).toEqual(body)
    expect(calls[0]!.auth).toBe("Bearer tlnc_test")
    await client.close()
  })

  it("lists runs and reviews with offset paging; reviews always go to the paged inbox", async () => {
    const calls = stubApi({
      [`GET /v1/apps/${APP}/runs`]: { runs: [], total: 0 },
      "GET /v1/reviews": { reviews: [], total: 0 },
    })
    const { call, client } = await connect()
    await call("talonic_list_app_runs", { app_id: APP, limit: 10, offset: 20 })
    await call("talonic_list_app_reviews", { app_id: APP, status: "open", limit: 5, offset: 5 })
    expect(calls[0]!.query).toEqual({ limit: "10", offset: "20" })
    expect(calls[1]!.path).toBe("/v1/reviews")
    expect(calls[1]!.query).toEqual({ app_id: APP, status: "open", limit: "5", offset: "5" })
    await client.close()
  })

  it("passes verdict filters and serializes precedent match keys", async () => {
    const calls = stubApi({
      [`GET /v1/runs/${RUN}/verdicts`]: { summary: {}, verdicts: [], next: null },
      [`GET /v1/apps/${APP}/precedents`]: { precedents: [] },
    })
    const { call, client } = await connect()
    await call("talonic_get_run_verdicts", {
      run_id: RUN,
      rolled: "failed",
      auto: false,
      rule: "r1",
      status: "failed",
      cursor: "abc",
    })
    await call("talonic_list_app_precedents", { app_id: APP, similar_to: { carrier: "DHL" } })
    expect(calls[0]!.query).toEqual({
      rolled: "failed",
      auto: "false",
      rule: "r1",
      status: "failed",
      cursor: "abc",
    })
    expect(calls[1]!.query).toEqual({ similar_to: '{"carrier":"DHL"}' })
    await client.close()
  })

  it("get_app_run adds the journal only when asked", async () => {
    const calls = stubApi({
      [`GET /v1/runs/${RUN}`]: { id: RUN, status: "completed" },
      [`GET /v1/runs/${RUN}/events`]: { events: [{ type: "run.started" }] },
    })
    const { call, client } = await connect()
    const plain = await call("talonic_get_app_run", { run_id: RUN })
    expect(plain.data).toEqual({ id: RUN, status: "completed" })
    const withEvents = await call("talonic_get_app_run", { run_id: RUN, include_events: true })
    expect(withEvents.data).toEqual({
      run: { id: RUN, status: "completed" },
      events: [{ type: "run.started" }],
    })
    expect(calls.map((c) => c.path)).toEqual([
      `/v1/runs/${RUN}`,
      `/v1/runs/${RUN}`,
      `/v1/runs/${RUN}/events`,
    ])
    await client.close()
  })

  it("rejects an app_… public id and an old verdict enum at the MCP layer", async () => {
    const calls = stubApi({})
    const { call, client } = await connect()
    expect((await call("talonic_get_app", { app_id: "app_abc" })).isError).toBe(true)
    expect(
      (
        await call("talonic_resolve_app_review", {
          review_id: REVIEW,
          values: {},
          feedback: { proposal_verdict: "partially_correct" },
        })
      ).isError,
    ).toBe(true)
    expect(calls).toHaveLength(0)
    await client.close()
  })

  it("surfaces the platform's refusal with a next step (approval reviews are human-only)", async () => {
    stubApi({
      [`POST /v1/reviews/${REVIEW}/resolve`]: [
        403,
        { message: "approval reviews need a human resolver", code: "INSUFFICIENT_PERMISSIONS" },
      ],
    })
    const { call, client } = await connect()
    const res = await call("talonic_resolve_app_review", { review_id: REVIEW, values: { ok: 1 } })
    expect(res.isError).toBe(true)
    expect(String(res.data)).toMatch(/HTTP 403/)
    expect(String(res.data)).toMatch(/human resolver/)
    expect(String(res.data)).toMatch(/Next step/)
    await client.close()
  })
})

describe("Creating a custom app and maintaining an existing check", () => {
  it.each([true, false])("describes the available path with thread access %s", async (thread) => {
    const { client } = await connect(thread)
    try {
      const tools = (await client.listTools()).tools
      const create = tools.find((t) => t.name === "talonic_create_app")
      expect(create?.description).toContain("standard catalog app")
      expect(create?.description).toContain("ask Tee")
      expect(create?.description).toContain("HTTP 410")
      expect(create?.inputSchema.properties?.mode).toMatchObject({
        description: expect.stringContaining("matching standard catalog entry"),
        enum: expect.arrayContaining(["rules", "assisted", "external", "autonomous"]),
      })
      const instructions = client.getInstructions() ?? ""
      expect(instructions).not.toContain("talonic_create_app ->")
      expect(instructions).toContain("ask Tee")
      expect(instructions.includes("talonic_thread_send ")).toBe(thread)
      if (thread) {
        const send = tools.find((t) => t.name === "talonic_thread_send")
        expect(send?.description).toContain("ask Talonic something")
        expect(send?.description).toContain("new custom app")
        expect(send?.description).toContain("Ask only for missing details")
        expect(send?.description).toContain("workspace agent budget")
      }
    } finally {
      await client.close()
    }
  })

  it.each(["rules", "assisted"])(
    "preserves the retirement notice without retrying %s",
    async (mode) => {
      const calls = stubApi({
        "POST /v1/apps": [
          410,
          { message: "Create a custom app with Tee through POST /v1/thread/messages." },
        ],
      })
      const { client, call } = await connect(true)
      try {
        const args = { slug: "freight-check", display_name: "Freight check", mode }
        const result = await call("talonic_create_app", args)
        expect(result.isError).toBe(true)
        expect(String(result.data)).toMatch(/410.+Tee/)
        expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([["POST", "/v1/apps", args]])
      } finally {
        await client.close()
      }
    },
  )

  it("can still add an authorized catalog entry and report its active state", async () => {
    const args = { slug: "sample-catalog-entry", display_name: "Catalog entry", mode: "rules" }
    const calls = stubApi({
      "POST /v1/apps": { id: APP, standard: true, enabled: true },
    })
    const { client, call } = await connect()
    try {
      const result = await call("talonic_create_app", args)
      expect(result.data).toMatchObject({ id: APP, standard: true, enabled: true })
      expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([["POST", "/v1/apps", args]])
    } finally {
      await client.close()
    }
  })
})

describe("acceptance: maintain an existing check, inspect a run and resolve a review", () => {
  it("create draft → interpret → publish → dry run → inspect → acceptance → raise + resolve review → read the result", async () => {
    const calls = stubApi({
      [`GET /v1/apps/${APP}`]: { id: APP, app_id: "app_x", slug: "freight-check", enabled: true },
      [`PATCH /v1/apps/${APP}`]: { version: 1, status: "draft", content_hash: "h1" },
      [`POST /v1/apps/${APP}/logic/compile`]: {
        cards: [{ id: "c1", state: "ready" }],
        warnings: [],
      },
      [`POST /v1/apps/${APP}/versions/1/publish`]: { version: 1, status: "published" },
      [`POST /v1/apps/${APP}/runs`]: { run_id: RUN, status: "completed", decision: { ok: false } },
      [`GET /v1/runs/${RUN}`]: { id: RUN, status: "completed", decision: { ok: false } },
      [`PUT /v1/apps/${APP}/acceptance`]: { acceptance: { cases: 1 } },
      [`GET /v1/apps/${APP}/acceptance/check`]: { score: 1, pass: true, mismatches: [] },
      [`POST /v1/apps/${APP}/reviews`]: { id: REVIEW, status: "open", kind: "judgment" },
      [`POST /v1/reviews/${REVIEW}/resolve`]: {
        id: REVIEW,
        status: "resolved",
        values: { ok: true },
      },
      "GET /v1/reviews": {
        reviews: [{ id: REVIEW, status: "resolved", values: { ok: true } }],
        total: 1,
      },
    })
    const { call, client } = await connect()
    const ok = async (name: string, args: Record<string, unknown>) => {
      const r = await call(name, args)
      expect(r.isError, `${name}: ${JSON.stringify(r.data)}`).toBe(false)
      return r.data as any
    }

    const app = await ok("talonic_get_app", { app_id: APP, app_kind: "classic" })
    const draft = await ok("talonic_save_app_draft", {
      app_id: app.id,
      content: { logic: { kind: "rules", cards: [{ sentence: "Weight under 30 kg" }] } },
    })
    const compiled = await ok("talonic_interpret_app_rules", { app_id: app.id })
    expect(compiled.warnings).toEqual([])
    await ok("talonic_publish_app", { app_id: app.id, version: draft.version })
    const run = await ok("talonic_run_app", { app_id: app.id, input: {}, dry_run: true })
    const got = await ok("talonic_get_app_run", { run_id: run.run_id })
    expect(got.decision).toEqual({ ok: false })
    await ok("talonic_save_app_acceptance", {
      app_id: app.id,
      cases: [{ expected_decision: "reject" }],
    })
    const check = await ok("talonic_check_app_acceptance", { app_id: app.id, run_id: run.run_id })
    expect(check.pass).toBe(true)
    const review = await ok("talonic_raise_app_review", {
      app_id: app.id,
      run_id: run.run_id,
      kind: "judgment",
      question: "Accept this shipment?",
      input_contract: { type: "object", properties: { ok: { type: "boolean" } } },
    })
    const resolved = await ok("talonic_resolve_app_review", {
      review_id: review.id,
      values: { ok: true },
    })
    expect(resolved.status).toBe("resolved")
    const inbox = await ok("talonic_list_app_reviews", { app_id: app.id, status: "resolved" })
    expect(inbox.reviews[0].values).toEqual({ ok: true })

    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `GET /v1/apps/${APP}`,
      `PATCH /v1/apps/${APP}`,
      `POST /v1/apps/${APP}/logic/compile`,
      `POST /v1/apps/${APP}/versions/1/publish`,
      `POST /v1/apps/${APP}/runs`,
      `GET /v1/runs/${RUN}`,
      `PUT /v1/apps/${APP}/acceptance`,
      `GET /v1/apps/${APP}/acceptance/check`,
      `POST /v1/apps/${APP}/reviews`,
      `POST /v1/reviews/${REVIEW}/resolve`,
      "GET /v1/reviews",
    ])
    expect(calls.every((c) => c.auth === "Bearer tlnc_test")).toBe(true)
    await client.close()
  })
})

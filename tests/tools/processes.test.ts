import { afterEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { probeProcessesAccess } from "../../src/tools/processes"
import { createServer } from "../../src/server-factory"
import { processesAccessCached } from "../../src/http-server"

const PROC = "11111111-1111-4111-8111-111111111111"
const RUN = "22222222-2222-4222-8222-222222222222"
const API = "https://api.talonic.com/v1/processes"

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function stub(body: unknown = {}) {
  const fetchMock = vi.fn().mockImplementation(async () => jsonResponse(body))
  vi.stubGlobal("fetch", fetchMock)
  return (n = 0) => {
    const [url, init] = fetchMock.mock.calls[n] as [string, RequestInit]
    return {
      url: String(url),
      method: init.method,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
      auth: new Headers(init.headers).get("authorization"),
      count: fetchMock.mock.calls.length,
    }
  }
}

const tools = () =>
  (createServer({ apiKey: "tlnc_test", includeProcessesTools: true }) as any)._registeredTools

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("talonic_process_* tools", () => {
  it("are listed only when the caller may see processes", () => {
    const off = Object.keys((createServer({ apiKey: "tlnc_test" }) as any)._registeredTools)
    expect(off.filter((n) => n.startsWith("talonic_process_"))).toEqual([])
    expect(
      Object.keys(tools())
        .filter((n) => n.startsWith("talonic_process_"))
        .sort(),
    ).toEqual(
      [
        "talonic_process_address",
        "talonic_process_change",
        "talonic_process_check",
        "talonic_process_create",
        "talonic_process_delete",
        "talonic_process_get",
        "talonic_process_history",
        "talonic_process_item",
        "talonic_process_list",
        "talonic_process_mailbox_ownership",
        "talonic_process_publish",
        "talonic_process_retry",
        "talonic_process_rollback",
        "talonic_process_run",
        "talonic_process_runs",
        "talonic_process_send_back",
        "talonic_process_setup",
        "talonic_process_sign",
        "talonic_process_status",
        "talonic_process_test_run",
        "talonic_process_versions",
        "talonic_process_waiting_for_me",
        "talonic_process_publish_approval",
        "talonic_process_decide_change",
        "talonic_process_hand_in_places",
        "talonic_process_copy",
        "talonic_process_details",
        "talonic_process_export",
        "talonic_process_resources",
        "talonic_process_extract_pipeline",
        "talonic_process_try",
        "talonic_process_form_preview",
        "talonic_process_examples",
        "talonic_process_evaluate",
        "talonic_process_scripts",
        "talonic_process_script_draft",
        "talonic_process_script_test",
        "talonic_process_script_approve",
        "talonic_process_sign_off",
        "talonic_process_retry_item",
        "talonic_process_group",
        "talonic_process_build_lookup_data",
      ].sort(),
    )
  })

  it("marks reads read-only and running and signing as writes", () => {
    const t = tools()
    for (const n of ["list", "status", "runs", "waiting_for_me"])
      expect(t[`talonic_process_${n}`].annotations.readOnlyHint, n).toBe(true)
    for (const n of ["run", "sign"])
      expect(t[`talonic_process_${n}`].annotations.readOnlyHint, n).toBe(false)
  })

  it("starts a process for one item with values by field name", async () => {
    const call = stub({ runId: RUN, process: "Access", reply: { body: "ok" } })
    await tools().talonic_process_run.handler({ process_id: PROC, values: { Vendor: "Acme" } })
    expect(call()).toMatchObject({
      url: `${API}/${PROC}/items`,
      method: "POST",
      body: { values: { Vendor: "Acme" } },
      auth: "Bearer tlnc_test",
    })
  })

  it("signs a step with a decision, and only the items given", async () => {
    const call = stub({ released: 1 })
    await tools().talonic_process_sign.handler({
      process_id: PROC,
      run_id: RUN,
      step_id: "ok",
      items: ["a"],
      decision: "Pay",
    })
    expect(call()).toMatchObject({
      url: `${API}/${PROC}/runs/${RUN}/holds/ok/release`,
      method: "POST",
      body: { items: ["a"], decision: "Pay" },
    })
  })

  describe("deciding on the openings the user reviewed", () => {
    const base = { process_id: PROC, run_id: RUN, step_id: "check" }
    const items = ["a", "b", "c"]
    const revisions = { a: "rev-a", b: "rev-b", c: "rev-c" }

    it("reserves whole-step signing for omission of both selection fields", async () => {
      const call = stub({ released: 3, alreadySigned: 0 })
      const result = await tools().talonic_process_sign.handler(base)
      expect(result.isError).toBeFalsy()
      expect(call()).toMatchObject({ body: {}, count: 1 })
    })

    it.each(["sign", "send_back"])("preserves revisions and mixed %s receipts", async (name) => {
      const choice = name === "sign" ? { decision: "Pay" } : { reason: "Correct the invoice" }
      const outcome = name === "sign" ? { released: 1 } : { sentBack: 1 }
      const receipt = { ...outcome, stale: 1, alreadySigned: 1 }
      const call = stub(receipt)
      const body = { items, revisions, ...choice }
      const tool = tools()[`talonic_process_${name}`]
      const parsed = tool.inputSchema.parse({ ...base, ...body })
      const result = await tool.handler(parsed)
      expect(call()).toMatchObject({ body, count: 1 })
      expect(result.structuredContent).toEqual(receipt)
    })

    it.each(["sign", "send_back"])("refuses incomplete selections locally on %s", async (name) => {
      const fetchMock = vi.fn()
      vi.stubGlobal("fetch", fetchMock)
      const tool = tools()[`talonic_process_${name}`]
      const selection = { ...base, ...(name === "send_back" ? { reason: "Missing receipt" } : {}) }
      for (const fields of [
        { items: [] },
        { items: null },
        { items: [" "] },
        { revisions },
        { items, revisions: {} },
        { items, revisions: { a: "1" } },
        { items, revisions: { ...revisions, c: " " } },
        { items, revisions: { ...revisions, d: "4" } },
        { items, revisions: null },
        { items, revisions: { ...revisions, c: "x".repeat(201) } },
        ...(name === "send_back" ? [{ items, reason: " " }, {}] : []),
      ]) {
        const result = await tool.handler({ ...selection, ...fields })
        expect(result.isError).toBe(true)
      }
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each(["sign", "send_back"])(
      "checks history before repeating an uncertain %s",
      async (name) => {
        for (const answer of [
          async () => jsonResponse({}, 502),
          async () => jsonResponse({}, 408),
          async () => jsonResponse({}),
          async () => Promise.reject(new TypeError("fetch failed")),
        ]) {
          const request = vi.fn().mockImplementation(answer)
          vi.stubGlobal("fetch", request)
          const result = await tools()[`talonic_process_${name}`].handler({
            ...base,
            items,
            revisions,
            reason: "Check total",
          })
          expect(result.isError).toBe(true)
          expect(result.content[0].text).toContain("talonic_process_history")
          expect(result.content[0].text).not.toMatch(/retry once/i)
          expect(request).toHaveBeenCalledTimes(1)
        }
      },
    )
  })

  it("reads status and items of a run together, and filters runs", async () => {
    const call = stub({})
    await tools().talonic_process_status.handler({ process_id: PROC, run_id: RUN })
    expect([call(0).url, call(1).url].sort()).toEqual([
      `${API}/${PROC}/items?run=${RUN}`,
      `${API}/${PROC}/status?run=${RUN}`,
    ])
    await tools().talonic_process_runs.handler({ state: "stuck", waiting_for_me: true })
    expect(call(2).url).toBe(`${API}/runs?state=stuck&waitingForMe=1`)
  })

  it("the probe is true on 200 and false on 403 or a network error", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [] }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await probeProcessesAccess("t")).toBe(true)
    expect(String(fetchMock.mock.calls[0]![0])).toBe(API)
    fetchMock.mockResolvedValue(jsonResponse({}, 403))
    expect(await probeProcessesAccess("t")).toBe(false)
    fetchMock.mockRejectedValue(new Error("down"))
    expect(await probeProcessesAccess("t")).toBe(false)
    expect(typeof processesAccessCached).toBe("function")
  })

  it("marks the new reads read-only, and what changes live work or cannot be undone as destructive", () => {
    const t = tools()
    for (const n of ["get", "check", "versions", "item", "setup", "history"])
      expect(t[`talonic_process_${n}`].annotations.readOnlyHint, n).toBe(true)
    for (const n of ["create", "change", "test_run", "send_back", "mailbox_ownership"]) {
      expect(t[`talonic_process_${n}`].annotations.readOnlyHint, n).toBe(false)
      expect(t[`talonic_process_${n}`].annotations.destructiveHint, n).toBe(false)
    }
    // A retry sends mail and calls systems again, which cannot be taken back.
    for (const n of ["publish", "rollback", "delete", "address", "retry", "retry_item"])
      expect(t[`talonic_process_${n}`].annotations.destructiveHint, n).toBe(true)
  })

  it("makes a draft from a description, or from an n8n workflow handed in as text", async () => {
    let call = stub({ id: PROC, name: "Invoices", stillOpen: ["Who signs here?"] })
    await tools().talonic_process_create.handler({
      description: "Invoices over 10,000 go to a manager.",
    })
    expect(call()).toMatchObject({
      url: API,
      method: "POST",
      body: { description: "Invoices over 10,000 go to a manager." },
    })
    call = stub({ id: PROC })
    await tools().talonic_process_create.handler({ workflow_json: '{"nodes":[]}' })
    expect(call().body).toEqual({ workflow: { nodes: [] } })
    call = stub({})
    const bad = await tools().talonic_process_create.handler({ workflow_json: "{not json" })
    expect(bad.isError).toBe(true)
  })

  it("changes a draft, and sends confirmed only when it is true", async () => {
    let call = stub({ status: "needs_confirmation", reductions: ["x"] })
    await tools().talonic_process_change.handler({
      process_id: PROC,
      change: "Remove the approval.",
    })
    expect(call()).toMatchObject({
      url: `${API}/${PROC}/change`,
      method: "POST",
      body: { change: "Remove the approval." },
    })
    call = stub({ status: "changed" })
    await tools().talonic_process_change.handler({
      process_id: PROC,
      change: "Remove the approval.",
      step_id: "s_1",
      confirmed: true,
    })
    expect(call().body).toEqual({ change: "Remove the approval.", stepId: "s_1", confirmed: true })
  })

  it.each([
    [200, { verified: true, warnings: ["No independent signer"] }, true],
    [200, { verified: true }, false],
    [503, {}, false],
  ] as const)(
    "keeps reviewer status separate from publishability (%i, %o)",
    async (status, data, verified) => {
      vi.stubGlobal("fetch", async (url: string) =>
        String(url).endsWith("/reviewer-coverage")
          ? jsonResponse(data, status)
          : jsonResponse({ canPublish: true }),
      )
      const out = await tools().talonic_process_check.handler({ process_id: PROC })
      expect(out.structuredContent.check.canPublish).toBe(true)
      expect(out.structuredContent.reviewerCoverage).toEqual({
        verified,
        warnings: verified ? ["No independent signer"] : [],
      })
    },
  )

  it("reads the check together with what publishing would change, and publishes with a reason", async () => {
    let call = stub({ canPublish: true })
    await tools().talonic_process_check.handler({ process_id: PROC })
    expect(call(2)).toMatchObject({ url: `${API}/${PROC}/reviewer-coverage`, method: "GET" })
    expect([call(0).url, call(1).url].sort()).toEqual([
      `${API}/${PROC}/changes`,
      `${API}/${PROC}/check`,
    ])
    call = stub({ version: 2 })
    await tools().talonic_process_publish.handler({ process_id: PROC, reason: "New approver" })
    expect(call()).toMatchObject({
      url: `${API}/${PROC}/publish`,
      method: "POST",
      body: { reason: "New approver" },
    })
  })

  it("only looks at an address unless asked to make one, and replaces one only when told", async () => {
    let call = stub({ exists: true })
    await tools().talonic_process_address.handler({ process_id: PROC })
    expect(call()).toMatchObject({ url: `${API}/${PROC}/address`, method: "GET" })
    call = stub({ token: "t", path: "/process-hooks/t" })
    await tools().talonic_process_address.handler({ process_id: PROC, make: true })
    expect(call()).toMatchObject({ method: "PUT", body: {} })
    call = stub({ token: "t" })
    await tools().talonic_process_address.handler({
      process_id: PROC,
      make: true,
      replace: true,
      test: true,
    })
    expect(call().body).toEqual({ test: true, replace: true })
  })

  it("reads what processes can use in one call, and never a secret's value", async () => {
    const call = stub({ data: ["api_token"] })
    await tools().talonic_process_setup.handler({})
    expect([0, 1, 2, 3].map((n) => call(n).url).sort()).toEqual([
      `${API}/lookup-data`,
      `${API}/mailboxes`,
      `${API}/people`,
      `${API}/secrets`,
    ])
    expect(Object.keys(tools()).filter((n) => /secret/.test(n))).toEqual([])
  })

  it("tests, rolls back, deletes, retries, sends back and sets a mailbox's ownership on the right routes", async () => {
    const cases: Array<[string, Record<string, unknown>, string, string, unknown]> = [
      [
        "test_run",
        { process_id: PROC, document_ids: [RUN] },
        "POST",
        `${API}/${PROC}/test-run`,
        { documentIds: [RUN] },
      ],
      [
        "rollback",
        { process_id: PROC, version: 3 },
        "POST",
        `${API}/${PROC}/versions/3/rollback`,
        undefined,
      ],
      ["delete", { process_id: PROC }, "DELETE", `${API}/${PROC}`, undefined],
      ["retry", { run_id: RUN }, "POST", `${API}/runs/${RUN}/retry`, undefined],
      [
        "send_back",
        { process_id: PROC, run_id: RUN, step_id: "s_1", items: ["a"], reason: "Wrong amount" },
        "POST",
        `${API}/${PROC}/runs/${RUN}/holds/s_1/send-back`,
        { items: ["a"], reason: "Wrong amount" },
      ],
      [
        "mailbox_ownership",
        { mailbox_id: RUN, ownership: "company" },
        "PUT",
        `${API}/mailboxes/${RUN}/ownership`,
        { ownership: "company" },
      ],
      [
        "item",
        { process_id: PROC, run_id: RUN, item_key: "doc 1" },
        "GET",
        `${API}/${PROC}/runs/${RUN}/items/doc%201`,
        undefined,
      ],
      ["get", { process_id: PROC }, "GET", `${API}/${PROC}`, undefined],
      ["versions", { process_id: PROC }, "GET", `${API}/${PROC}/versions`, undefined],
    ]
    for (const [name, args, method, url, body] of cases) {
      const call = stub({})
      // the server takes `fetch` when it is made: make it after the stub, or the call would go out for real
      await tools()[`talonic_process_${name}`].handler(args)
      expect(call(), name).toMatchObject({ url, method })
      expect(call().body, name).toEqual(body)
    }
  })
  it("marks the build and inspect additions: reads read-only, approvals and groups destructive", () => {
    const t = tools()
    for (const n of ["export", "resources", "form_preview", "evaluate", "scripts", "sign_off"])
      expect(t[`talonic_process_${n}`].annotations.readOnlyHint, n).toBe(true)
    // `try` writes nothing, but its route takes processes:write and the build permission.
    for (const n of [
      "try",
      "details",
      "extract_pipeline",
      "examples",
      "script_draft",
      "script_test",
      "build_lookup_data",
    ]) {
      expect(t[`talonic_process_${n}`].annotations.readOnlyHint, n).toBe(false)
      expect(t[`talonic_process_${n}`].annotations.destructiveHint, n).toBe(false)
    }
    for (const n of ["script_approve", "group"])
      expect(t[`talonic_process_${n}`].annotations.destructiveHint, n).toBe(true)
  })

  it("sends the build and inspect additions to their routes", async () => {
    const G = "33333333-3333-4333-8333-333333333333"
    const cases: Array<[string, Record<string, unknown>, string, string, unknown]> = [
      [
        "details",
        { process_id: PROC, name: "AP intake", folder: null, tags: ["ap"] },
        "PATCH",
        `${API}/${PROC}`,
        { name: "AP intake", folder: null, tags: ["ap"] },
      ],
      ["export", { process_id: PROC }, "GET", `${API}/${PROC}/export`, undefined],
      ["resources", { process_id: PROC }, "GET", `${API}/${PROC}/resources`, undefined],
      [
        "resources",
        { process_id: PROC, version: 2 },
        "GET",
        `${API}/${PROC}/resources?version=2`,
        undefined,
      ],
      [
        "extract_pipeline",
        { process_id: PROC, name: "Invoice reading" },
        "POST",
        `${API}/${PROC}/extract-pipeline`,
        { name: "Invoice reading" },
      ],
      [
        "try",
        { process_id: PROC, values: { f_1: 12000 }, choices: { s_2: "Pay" } },
        "POST",
        `${API}/${PROC}/try`,
        { values: { f_1: 12000 }, choices: { s_2: "Pay" } },
      ],
      [
        "form_preview",
        { process_id: PROC, step_id: "s_3" },
        "GET",
        `${API}/${PROC}/form-preview/s_3`,
        undefined,
      ],
      ["examples", { process_id: PROC }, "GET", `${API}/${PROC}/examples`, undefined],
      [
        "examples",
        { process_id: PROC, keep: { run_id: RUN, item_key: "doc 1", note: "edge case" } },
        "POST",
        `${API}/${PROC}/examples`,
        { runId: RUN, itemKey: "doc 1", note: "edge case" },
      ],
      [
        "examples",
        { process_id: PROC, remove: G },
        "DELETE",
        `${API}/${PROC}/examples/${G}`,
        undefined,
      ],
      ["evaluate", { process_id: PROC }, "POST", `${API}/${PROC}/evaluate`, undefined],
      ["scripts", { process_id: PROC }, "GET", `${API}/${PROC}/scripts`, undefined],
      [
        "script_draft",
        { process_id: PROC, step_id: "s_4", purpose: "Upper-case the vendor" },
        "POST",
        `${API}/${PROC}/steps/s_4/script/draft`,
        { purpose: "Upper-case the vendor" },
      ],
      [
        "script_test",
        { process_id: PROC, step_id: "s_4" },
        "POST",
        `${API}/${PROC}/steps/s_4/script/test`,
        undefined,
      ],
      [
        "script_approve",
        { process_id: PROC, step_id: "s_4", hash: "abcdef0123" },
        "POST",
        `${API}/${PROC}/steps/s_4/script/approve`,
        { hash: "abcdef0123" },
      ],
      [
        "sign_off",
        { process_id: PROC, step_id: "ok" },
        "GET",
        `${API}/${PROC}/sign-offs/ok`,
        undefined,
      ],
      [
        "retry_item",
        { process_id: PROC, run_id: RUN, step_id: "mail", item_key: "row-17#2" },
        "POST",
        `${API}/${PROC}/runs/${RUN}/steps/mail/items/row-17%232/retry`,
        undefined,
      ],
      [
        "group",
        { name: "Finance", member_ids: [G], confirmed: true },
        "POST",
        `${API}/groups`,
        { name: "Finance", member_ids: [G] },
      ],
      [
        "group",
        { group_id: G, delete: true, confirmed: true, expected_revision: "1".repeat(64) },
        "DELETE",
        `${API}/groups/${G}?expected_revision=${"1".repeat(64)}`,
        undefined,
      ],
      [
        "group",
        { group_id: G, member_ids: [G], confirmed: true, expected_revision: "2".repeat(64) },
        "PUT",
        `${API}/groups/${G}/members`,
        { member_ids: [G], expected_revision: "2".repeat(64) },
      ],
      [
        "group",
        { group_id: G, name: "Ops", confirmed: true, expected_revision: "3".repeat(64) },
        "PATCH",
        `${API}/groups/${G}`,
        { name: "Ops", expected_revision: "3".repeat(64) },
      ],
      ...(["add", "remove"] as const).map((action) => [
        "group",
        { group_id: G, member_id: PROC, action, confirmed: true, expected_revision: "4".repeat(64) },
        "PATCH",
        `${API}/groups/${G}/members`,
        { member_id: PROC, action, expected_revision: "4".repeat(64) },
      ] as [string, Record<string, unknown>, string, string, unknown]),
      ["build_lookup_data", {}, "POST", `${API}/lookup-data/build`, undefined],
    ]
    for (const [name, args, method, url, body] of cases) {
      const call = stub({})
      const out = await tools()[`talonic_process_${name}`].handler(args)
      expect(out.isError, name).toBeFalsy()
      expect(call(), name).toMatchObject({ url, method })
      expect(call().body, name).toEqual(body)
    }
  })

  it("sends nothing before review, on stale inputs or when two changes are mixed", async () => {
    const G = "33333333-3333-4333-8333-333333333333"
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)
    const reviewed = { group_id: G, confirmed: true, expected_revision: "1".repeat(64) }
    for (const args of [
      { name: "Ops" },
      { ...reviewed, confirmed: false, name: "Ops" },
      { ...reviewed, delete: true, expected_revision: undefined },
      { ...reviewed, name: "Ops", member_ids: [] },
      { ...reviewed, action: "remove", member_id: PROC, delete: true },
      { ...reviewed, action: "add" },
      { ...reviewed, action: "remove", member_id: PROC, expected_revision: null },
      { ...reviewed, group_id: undefined, name: "Ops" },
      { ...reviewed, name: "Ops", expected_revision: ["1".repeat(64)] },
    ]) {
      expect((await tools().talonic_process_group.handler(args)).isError).toBe(true)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("refuses empty or conflicting arguments", async () => {
    const G = "33333333-3333-4333-8333-333333333333"
    stub({})
    for (const [name, args] of [
      ["group", { group_id: G }],
      ["group", { description: "no name" }],
      ["details", { process_id: PROC }],
      ["examples", { process_id: PROC, keep: { run_id: RUN, item_key: "a" }, remove: G }],
    ] as const) {
      const out = await tools()[`talonic_process_${name}`].handler(args)
      expect(out.isError, name).toBe(true)
    }
  })

  it("never turns a delete without a group id into a new group", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({}))
    vi.stubGlobal("fetch", fetchMock)
    const out = await tools().talonic_process_group.handler({
      name: "Finance approvers",
      delete: true,
      confirmed: true,
    })
    expect(out.isError).toBe(true)
    expect(out.content[0].text).toContain("group_id")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("tells the agent to ask before deleting, retrying or creating a group", () => {
    const t = tools()
    expect(t.talonic_process_delete.description).toMatch(/wait for a yes/)
    expect(t.talonic_process_group.description).toMatch(/wait for a yes/)
    for (const n of ["retry", "retry_item"])
      expect(t[`talonic_process_${n}`].description, n).toMatch(/the user asked for the retry/)
    expect(t.talonic_process_create.description).toMatch(/no request for a new group/)
  })

  it("never advises a blind second retry when the outcome is unknown, and keeps a refusal's own hint", async () => {
    const calls = [
      ["retry", { run_id: RUN }],
      ["retry_item", { process_id: PROC, run_id: RUN, step_id: "mail", item_key: "doc-1" }],
    ] as const
    for (const [name, args] of calls) {
      for (const answer of [
        async () => jsonResponse({ message: "bad gateway" }, 502),
        async () => Promise.reject(new TypeError("fetch failed")),
      ]) {
        const fetchMock = vi.fn().mockImplementation(answer)
        vi.stubGlobal("fetch", fetchMock)
        const out = await tools()[`talonic_process_${name}`].handler(args)
        expect(out.isError, name).toBe(true)
        expect(out.content[0].text, name).toContain("The retry may have started")
        expect(out.content[0].text, name).not.toMatch(/retry once/i)
        expect(fetchMock, name).toHaveBeenCalledTimes(1)
      }
      vi.stubGlobal("fetch", async () => jsonResponse({ message: "No permission" }, 403))
      const refused = await tools()[`talonic_process_${name}`].handler(args)
      expect(refused.isError, name).toBe(true)
      expect(refused.content[0].text, name).toContain("lacks the permission")
      expect(refused.content[0].text, name).not.toContain("may have started")
    }
  })

  describe("talonic_process_history", () => {
    const history = {
      process: {
        id: PROC,
        name: "Invoice approval",
        archivedAt: "2026-12-30T10:00:00Z",
        archivedBy: "Dana",
      },
      runs: [
        {
          runId: RUN,
          version: 2,
          status: "completed",
          startedAt: "2026-12-29T08:00:00Z",
          endedAt: "2026-12-29T11:00:00Z",
        },
      ],
      entries: ["PO number missing", "Amount does not match"].map((reason, i) => ({
        runId: RUN,
        stepId: "ok",
        step: "Manager approval",
        item: "row-17#2",
        name: "INV-204",
        action: "sent_back",
        by: i ? "Quinn" : "Sam",
        byId: i ? "user-quinn" : "user-sam",
        at: i ? "2026-12-29T10:30:00Z" : "2026-12-29T09:15:00Z",
        reason,
        choice: null,
        override: null,
      })),
      page: 0,
      more: true,
      cut: true,
    }

    it("reads an archived process with the caller's own key and keeps every entry and the incomplete marks", async () => {
      const call = stub(history)
      const out = await tools().talonic_process_history.handler({ process_id: PROC })
      expect(call()).toMatchObject({
        url: `${API}/${PROC}/history`,
        method: "GET",
        body: undefined,
        auth: "Bearer tlnc_test",
        count: 1,
      })
      expect(out.isError).toBeFalsy()
      expect(out.structuredContent).toEqual(history)
    })

    it("narrows to a run, an item and a page", async () => {
      const call = stub(history)
      await tools().talonic_process_history.handler({
        process_id: PROC,
        run_id: RUN,
        item_key: "row-17#2",
        page: 3,
      })
      const url = new URL(call().url)
      expect(url.pathname).toBe(`/v1/processes/${PROC}/history`)
      expect(Object.fromEntries(url.searchParams)).toEqual({
        run: RUN,
        item: "row-17#2",
        page: "3",
      })
    })

    it.each([403, 404])("shows a refusal (%i) as an error, without a retry", async (status) => {
      const fetchMock = vi
        .fn()
        .mockImplementation(async () => jsonResponse({ message: "Not available" }, status))
      vi.stubGlobal("fetch", fetchMock)
      const out = await tools().talonic_process_history.handler({ process_id: PROC })
      expect(out.isError).toBe(true)
      expect(out.structuredContent?.entries).toBeUndefined()
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it("accepts only the documented ranges", () => {
      const schema = tools().talonic_process_history.inputSchema
      const ok = (args: Record<string, unknown>) =>
        z.safeParse(schema, { process_id: PROC, ...args }).success
      expect(ok({})).toBe(true)
      expect(ok({ run_id: RUN, item_key: "x".repeat(200), page: 9999 })).toBe(true)
      expect(ok({ page: 0 })).toBe(true)
      for (const bad of [
        { process_id: "invoice-approval" },
        { run_id: "latest" },
        { item_key: "" },
        { item_key: "x".repeat(201) },
        { page: -1 },
        { page: 1.5 },
        { page: 10_000 },
      ])
        expect(ok(bad), JSON.stringify(bad)).toBe(false)
    })
  })

  it("reads and decides a change approval, lists hand-in places and copies a process", async () => {
    const call = stub({ state: "waiting" })
    await tools().talonic_process_publish_approval.handler({ process_id: PROC })
    await tools().talonic_process_decide_change.handler({
      process_id: PROC,
      decision: "rejected",
      reason: "EU models only",
    })
    await tools().talonic_process_decide_change.handler({ process_id: PROC, decision: "approved" })
    await tools().talonic_process_hand_in_places.handler({})
    await tools().talonic_process_copy.handler({ process_id: PROC, name: "Copy for Dunboyne" })
    await tools().talonic_process_copy.handler({ process_id: PROC })
    expect([0, 1, 2, 3, 4, 5].map((n) => [call(n).method, call(n).url, call(n).body])).toEqual([
      ["GET", `${API}/${PROC}/publish-approval`, undefined],
      [
        "POST",
        `${API}/${PROC}/publish-approval`,
        { decision: "rejected", reason: "EU models only" },
      ],
      ["POST", `${API}/${PROC}/publish-approval`, { decision: "approved" }],
      ["GET", `${API}/hand-ins`, undefined],
      ["POST", `${API}/${PROC}/copy`, { name: "Copy for Dunboyne" }],
      ["POST", `${API}/${PROC}/copy`, {}],
    ])
    // Deciding a change alters what may go live; reading where it stands and listing places change nothing.
    const t = tools()
    expect(t.talonic_process_decide_change.annotations.destructiveHint).toBe(true)
    expect(t.talonic_process_publish_approval.annotations.readOnlyHint).toBe(true)
    expect(t.talonic_process_hand_in_places.annotations.readOnlyHint).toBe(true)
  })
})

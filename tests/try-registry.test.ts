import { afterEach, expect, it, vi } from "vitest"
import { main } from "../src/server"
import tasks from "../src/preview/registry-guide.json"
afterEach(() => vi.unstubAllGlobals())
it("runs the shipped task list without using workspace credentials or network access", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const out = vi.fn()
  expect(
    await main(
      ["--try"],
      { TALONIC_API_KEY: "private-key", TALONIC_BASE_URL: "https://private.invalid" },
      out,
    ),
  ).toBe(0)
  expect(fetch).not.toHaveBeenCalled()
  expect(out).toHaveBeenCalledTimes(1)
  const raw = out.mock.calls[0]![0]
  expect(raw).not.toContain("private-key")
  expect(raw).not.toContain("private.invalid")
  const { examples, own_data } = JSON.parse(raw)
  expect(examples.map((e: any) => e.name)).toEqual(tasks.map((t) => t.name))
  for (const example of examples) {
    expect(example.result.synthetic).toBe(true)
    expect(example.workspace_step).toBeTruthy()
  }
  const results = Object.fromEntries(examples.map((e: any) => [e.name, e.result]))
  expect(results.talonic_discover_data.tables).toHaveLength(3)
  expect(results.talonic_reconcile_records.counts.matched).toBe(32)
  for (const result of [results.talonic_reconcile_records, results.talonic_search_across_sources]) {
    expect(result.next).toBeNull()
    expect(result.evidence).toHaveLength(32)
    expect(new Set(result.evidence.map(JSON.stringify)).size).toBe(32)
  }
  expect(results.talonic_monitor_mcp.returned).toBe(1)
  expect(results.talonic_build_app_draft).toMatchObject({
    next: expect.any(String),
    validated: false,
    saved: false,
  })
  expect(own_data.has_account.codex).toContain("talonic-workspace")
  expect(own_data.agent_trial).toMatchObject({
    requires_permission: true,
    url: "https://api.talonic.com/v1/auth/trial",
    method: "POST",
  })
  expect(own_data.agent_trial).not.toHaveProperty("key")
})
it("only resumes a specifically requested comparison at signup", async () => {
  const base = "https://app.talonic.com/signup?landing_page=%2Fmcp-preview&utm_source=mcp_preview"
  for (const task of ["talonic_reconcile_records", "talonic_monitor_mcp", undefined]) {
    const out = vi.fn()
    expect(await main(task ? ["--try", task] : ["--try"], {}, out)).toBe(0)
    expect(JSON.parse(out.mock.calls[0]![0]).own_data.no_account.sign_up).toBe(
      task === "talonic_reconcile_records" ? base + "&task=reconcile" : base,
    )
  }
})
it("selects just one task and rejects arbitrary tools and extra inputs", async () => {
  const out = vi.fn(),
    err = vi.fn()
  expect(await main(["--try", "talonic_monitor_mcp"], {}, out, err)).toBe(0)
  expect(JSON.parse(out.mock.calls[0]![0]).examples).toHaveLength(1)
  for (const args of [
    ["--try", "talonic_ask"],
    ["--try", "talonic_monitor_mcp", "file"],
    ["--check", "--try"],
  ]) {
    expect(await main(args, {}, out, err)).toBe(1)
  }
  expect(out).toHaveBeenCalledTimes(1)
})
it("keeps the repository guide identical to the CLI and the bundled MCP resource", async () => {
  const { readFileSync } = await import("node:fs")
  const { registryGuideText } = await import("../src/registry-docs")
  const text = readFileSync("llms.txt", "utf8")
  const out = vi.fn()
  expect(await main(["--guide"], { TALONIC_API_KEY: "unused" }, out)).toBe(0)
  expect(text.slice(0, 1024)).toContain("](https://talonic.com/agents/implement.json)")
  expect(text).toBe(registryGuideText(true) + "\n")
  expect(out).toHaveBeenCalledWith(text.trimEnd())
  for (const task of tasks) expect(text).toContain("--try " + task.name)
})

it("ships the exact synthetic results an agent gets from each command", async () => {
  const { readFileSync, readdirSync } = await import("node:fs")
  const dir = "skills/talonic-registry/references/"
  const read = (name: string) => JSON.parse(readFileSync(dir + name + ".json", "utf8"))
  const out = vi.fn()
  expect(await main(["--try"], {}, out)).toBe(0)
  const { examples } = JSON.parse(out.mock.calls[0]![0])
  for (const example of examples) expect(read(example.name)).toEqual(example)
  expect(await main(["--check-approvals"], {}, out)).toBe(2)
  const approval = JSON.parse(out.mock.calls[1]![0])
  delete approval.checked_at
  const file = read("approvals")
  expect(file.result).toEqual(approval)
  expect(file.name).not.toBe(file.tool)
  expect(file.exceptions).toHaveLength(2)
  for (const [index, entry] of approval.evidence
    .filter((e: any) => e.state === "different_amount")
    .entries()) {
    expect(file.exceptions[index]).toEqual({
      key: entry.key,
      snapshot: approval.snapshot,
      invoiced: {
        table: approval.recipe.left.table_id,
        record_id: entry.left[0],
        column: approval.recipe.left.amount,
      },
      approved: {
        table: approval.recipe.right.table_id,
        record_id: entry.right[0],
        column: approval.recipe.right.amount,
      },
      invoiced_minus_approved_gbp_net: ["+15.00", "-15.00"][index],
    })
  }
  expect(file.result.comparison).toMatchObject({
    basis: "key_and_amount",
    complete_one_to_one: true,
    amounts: { totals: { left: "2767", right: "2767", left_minus_right: "0" } },
  })
  const source = read("approval_source")
  const { createHash } = await import("node:crypto")
  expect(createHash("sha256").update(JSON.stringify(source)).digest("hex")).toBe(approval.snapshot)
  expect(
    createHash("sha256")
      .update(JSON.stringify([[approval.recipe.left, approval.recipe.right], approval.evidence]))
      .digest("hex"),
  ).toBe(approval.digest)
  for (const entry of approval.evidence) {
    for (const [index, side] of ["left", "right"].entries()) {
      const binding = approval.recipe[side]
      const table = source.tables.find((t: any) => t.path === binding.table_id)
      const row = table.rows.find((r: any[]) => String(r[0]) === entry[side][0])
      expect(row[table.columns.indexOf(binding.key) + 1]).toBe(entry.key)
      expect(Number(row[table.columns.indexOf(binding.amount) + 1])).toBe(
        Number(entry.amounts[index]),
      )
    }
  }
  expect(readdirSync(dir).sort()).toEqual(
    [...tasks.map((t) => t.name), "approvals", "approval_source"]
      .map((name) => name + ".json")
      .sort(),
  )
})

it("offers a keyless configuration and runnable examples without workspace access", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const out = vi.fn(),
    err = vi.fn()
  const env = { TALONIC_API_KEY: "unused" }
  expect(await main(["--help"], env, out, err)).toBe(0)
  const help = out.mock.calls[0]![0] as string
  const config = JSON.parse(help.slice(help.indexOf("{"), help.lastIndexOf("}") + 1))
  expect(config.mcpServers.talonic).toEqual({ command: "npx", args: ["-y", "@talonic/mcp"] })
  expect(help).toContain("--guide --json")
  expect(await main(["--guide", "--json"], env, out, err)).toBe(0)
  const guide = JSON.parse(out.mock.calls[1]![0])
  expect(guide.usage).toContain("--sample-approvals")
  expect(guide.tasks).toHaveLength(6)
  expect(guide.tasks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: "talonic_reconcile_records",
        cli: {
          args: ["--try", "talonic_reconcile_records"],
          expected_exit: 0,
          result_path: ["examples", 0, "result"],
        },
        mcp: { args: ["--sample"], omit_env: ["TALONIC_API_KEY"], paginated: true },
      }),
      expect.objectContaining({
        id: "billing_approval_review",
        cli: { args: ["--check-approvals"], expected_exit: 2, result_path: [] },
        mcp: { args: ["--sample-approvals"], omit_env: ["TALONIC_API_KEY"], paginated: true },
      }),
    ]),
  )
  expect(await main(["--guide", "unexpected"], env, out, err)).toBe(1)
  expect(out).toHaveBeenCalledTimes(2)
  expect(err).toHaveBeenCalledTimes(1)
  expect(fetch).not.toHaveBeenCalled()
})

it("refuses to start either synthetic MCP server with inherited credentials or extra arguments", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const out = vi.fn(),
    err = vi.fn()
  for (const flag of ["--sample", "--sample-approvals"]) {
    expect(await main([flag], { TALONIC_API_KEY: "unused" }, out, err)).toBe(1)
    expect(await main([flag, "extra"], {}, out, err)).toBe(1)
    expect(await main(["extra", flag], { TALONIC_API_KEY: "unused" }, out, err)).toBe(1)
    expect(err).toHaveBeenCalledWith("Run " + flag + " alone without TALONIC_API_KEY.")
  }
  expect(fetch).not.toHaveBeenCalled()
  expect(out).not.toHaveBeenCalled()
})

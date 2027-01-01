import { readFileSync } from "node:fs"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { afterEach, expect, it, vi } from "vitest"
import { createServer } from "../src/server-factory.js"

interface Handler {
  type: string
  server: string
  tool: string
  timeout: number
  input: Record<string, string>
}
type Hooks = Record<string, { matcher?: string; hooks: Handler[] }[]>
const read = (file: string): Hooks => JSON.parse(readFileSync(file, "utf8")).hooks
const codex = read("plugins/talonic-activity/codex/hooks.json")
const claude = read("claude-code/talonic-agent/hooks/hooks.json")
const session = { session_id: "s1", cwd: "/work/parser" }
const ok = (body: unknown) => new Response(JSON.stringify(body))

// Model the hosts' dotted, whole-value expansion before MCP validation. An
// absent property fails in Codex even when the tool's schema makes it optional.
function expand(host: Hooks, event: string, fields: Record<string, unknown> = {}) {
  const payload = { ...session, ...(host === codex ? { model: "test" } : {}), ...fields }
  const matches = host[event]!.filter(
    ({ matcher }) => !matcher || new RegExp(matcher).test(String(fields.tool_name)),
  )
  return matches.flatMap((group) =>
    group.hooks
      .filter((handler) => handler.type !== "command")
      .map((handler) => {
        expect(handler.type).toBe("mcp_tool")
        expect(handler.server).toBe(host === codex ? "talonic" : "plugin:talonic-agent:talonic")
        const args = Object.fromEntries(
          Object.entries(handler.input).map(([key, value]) => {
            const path = /^\$\{([\w.]+)\}$/.exec(value)?.[1]
            if (!path) return [key, value]
            const resolved = path
              .split(".")
              .reduce<unknown>((obj, part) => (obj as Record<string, unknown>)?.[part], payload)
            if (resolved === undefined) throw Error("Missing hook field " + path)
            return [key, resolved]
          }),
        )
        if (args.wait_seconds) {
          expect(Number(args.wait_seconds) + 8).toBeLessThan(handler.timeout)
          if (host === codex) expect(handler.timeout).toBeLessThan(60)
        }
        return { name: handler.tool, arguments: args }
      }),
  )
}

afterEach(() => vi.unstubAllGlobals())

// Run through real MCP dispatch and input validation, mocking only the platform.
async function invoke(request: ReturnType<typeof expand>[number], fetch: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", fetch)
  const server = createServer({ apiKey: "tlnc_test", includeThreadTools: true })
  const client = new Client({ name: "test", version: "1" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  try {
    await server.connect(a)
    await client.connect(b)
    const result = await client.callTool(request)
    expect(result.isError).not.toBe(true)
    return JSON.parse((result.content as { text: string }[])[0]!.text)
  } finally {
    await client.close()
    await server.close()
  }
}

it.each([
  ["Codex", "Bash", "command", "command", "npm test"],
  ["Claude", "Bash", "command", "command", "npm test"],
  ["Claude", "PowerShell", "command", "command", "Get-Date"],
  ["Claude", "Edit", "file_path", "file_path", "a.ts"],
  ["Claude", "Write", "file_path", "file_path", "a.ts"],
  ["Claude", "Read", "file_path", "file_path", "a.ts"],
  ["Claude", "NotebookEdit", "notebook_path", "file_path", "a.ipynb"],
  ["Claude", "WebFetch", "url", "url", "https://example.test/"],
])(
  "%s %s expands with just the target and respects a remote denial",
  async (client, tool, input, key, target) => {
    const host = client === "Codex" ? codex : claude
    const requests = expand(host, "PermissionRequest", {
      tool_name: tool,
      tool_input: { [input]: target, content: "private" },
    })
    expect(requests).toHaveLength(1)
    expect(requests[0]!.name).toBe("talonic_thread_permission")
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(ok({ status: "pending", id: "p" }))
      .mockResolvedValueOnce(ok({ status: "decided", id: "p", decision: "deny" }))
    expect(await invoke(requests[0]!, fetch)).toMatchObject({
      hookSpecificOutput: { decision: { behavior: "deny" } },
    })
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
      tool,
      [key]: target,
      cwd: session.cwd,
      session: "s1",
      wait_seconds: 0,
      ...(host === codex ? { model: "test" } : {}),
    })
    expect(fetch.mock.calls).toHaveLength(2)
  },
)

it("keeps unfamiliar tools and patch permissions local", () => {
  for (const host of [codex, claude]) {
    for (const tool_name of ["mcp__test__Bash", "apply_patch", "Other"]) {
      expect(expand(host, "PermissionRequest", { tool_name, tool_input: {} })).toEqual([])
    }
  }
})

it("leaves oversized commands and offline approvals to the terminal", async () => {
  const fetch = vi.fn().mockRejectedValue(new Error("offline"))
  for (const command of ["x".repeat(8001), "npm test"]) {
    const [request] = expand(codex, "PermissionRequest", {
      tool_name: "Bash",
      tool_input: { command },
    })
    expect(await invoke(request!, fetch)).toEqual({})
  }
  expect(fetch).toHaveBeenCalledTimes(1)
})

for (const [name, host] of [
  ["Codex", codex],
  ["Claude", claude],
] as const) {
  it(name + " observes prompts and edits without forwarding their contents", () => {
    for (const hook of ["UserPromptSubmit", "PostToolUse"]) {
      expect(
        expand(host, hook, {
          prompt: "private",
          turn_id: "t1",
          tool_name: host === codex ? "apply_patch" : "Edit",
          tool_input: { command: "private" },
        }),
      ).toEqual([
        {
          name: "talonic_thread_work_session",
          arguments: {
            session: "s1",
            project: session.cwd,
            hook,
            ...(host === codex && hook === "UserPromptSubmit" ? { turn_id: "t1" } : {}),
          },
        },
      ])
    }
    expect(expand(host, "PostToolUse", { tool_name: "Bash" })).toEqual([])
  })

  it(name + " delivers a reply using its own Stop contract", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(ok({ next: { id: "n" } }))
      .mockResolvedValueOnce(ok({ id: "n", status: "decided", choice: "Run tests" }))
    const [stop] = expand(host, "Stop", { last_assistant_message: "Done" })
    const text = "The user replied in Talonic — Run tests"
    expect(await invoke(stop!, fetch)).toEqual(
      host === codex
        ? { decision: "block", reason: text }
        : { hookSpecificOutput: { hookEventName: "Stop", additionalContext: text } },
    )
    const sent = JSON.parse(fetch.mock.calls[0]![1].body)
    expect(sent).toMatchObject({ observation: "turn_end", last_message: "Done" })
    if (host === claude) expect(sent.news).toBe(true)
    else expect(sent).not.toHaveProperty("news")
  })
}

it("records a Codex Stop with no final message without opening a card", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(ok({}))
  const [stop] = expand(codex, "Stop", { last_assistant_message: null })
  expect(await invoke(stop!, fetch)).toEqual({})
  expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
    session: "s1",
    project: session.cwd,
    observation: "turn_end",
    model: "test",
  })
})

it("Codex only continues for a verified card reply even if the API sends unsolicited workspace context", async () => {
  const [stop] = expand(codex, "Stop", { last_assistant_message: "Done" })
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(ok({ context: "Workspace update" }))
    .mockResolvedValueOnce(ok({ context: "Workspace update", next: { id: "n" } }))
    .mockResolvedValueOnce(ok({ id: "n", status: "decided", choice: "Continue" }))
  expect(await invoke(stop!, fetch)).toEqual({})
  expect(await invoke(stop!, fetch)).toEqual({
    decision: "block",
    reason: "The user replied in Talonic — Continue",
  })
})

it("adds only a background watcher and cancellation alongside the Claude MCP hooks", () => {
  const commands = (host: Hooks) =>
    Object.entries(host).flatMap(([event, groups]) =>
      groups.flatMap((g) =>
        g.hooks.filter((h) => h.type === "command").map((h) => ({ event, ...h })),
      ),
    )
  expect(commands(codex)).toEqual([])
  expect(commands(claude)).toEqual([
    expect.objectContaining({ event: "UserPromptSubmit", async: true, onFailure: "continue" }),
    expect.objectContaining({
      event: "Stop",
      asyncRewake: true,
      onFailure: "continue",
      command: expect.stringContaining("tee-replies.mjs"),
    }),
  ])
})

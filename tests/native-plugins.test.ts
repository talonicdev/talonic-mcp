import { existsSync, readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"))
const base = "./plugins/talonic-agent"
const plugin = read(base + "/plugin.json")

it("installs the same hosted plugin in Codex and Copilot", () => {
  expect(read(".agents/plugins/marketplace.json").plugins[0].source.path).toBe(base)
  expect(read(".github/plugin/marketplace.json").plugins[0]).toMatchObject({
    name: plugin.name,
    version: plugin.version,
    source: base,
  })
  expect(read(base + "/mcp.json").mcpServers).toEqual({
    talonic: {
      type: "streamable-http",
      url: "https://mcp.talonic.com/mcp",
      headers: { "X-Talonic-Plugin-Version": plugin.version },
    },
  })
})

it("keeps lifecycle calls in a separate opt-in plugin using the existing connection", () => {
  expect(plugin.hooks).toBeUndefined()
  expect(plugin.extensions["com.openai"].hooks).toBeUndefined()
  expect(existsSync(base + "/codex/hooks.json")).toBe(false)
  const activity = read(".agents/plugins/marketplace.json").plugins.find(
    (entry: { name: string }) => entry.name === "talonic-activity",
  ).source.path
  expect(existsSync(activity + "/mcp.json")).toBe(false)
  const manifest = read(activity + "/plugin.json")
  expect(manifest.name).toBe("talonic-activity")
  const { hooks } = read(activity + "/" + manifest.extensions["com.openai"].hooks)
  expect(Object.keys(hooks).sort()).toEqual(["PermissionRequest", "Stop", "UserPromptSubmit"])
  // An approval Codex asks for goes to the person's thread through the same connection, with the call it is for.
  expect(hooks.PermissionRequest).toEqual([
    {
      hooks: [
        {
          type: "mcp_tool",
          server: "talonic",
          tool: "talonic_thread_permission",
          input: {
            tool: "${tool_name}",
            command: "${tool_input.command}",
            file_path: "${tool_input.file_path}",
            url: "${tool_input.url}",
            description: "${tool_input.description}",
            cwd: "${cwd}",
            session: "${session_id}",
            wait_seconds: "240",
            model: "${model}",
          },
          timeout: 600,
        },
      ],
    },
  ])
  for (const hook of ["Stop", "UserPromptSubmit"]) {
    expect(hooks[hook]).toEqual([
      {
        hooks: [
          {
            type: "mcp_tool",
            server: "talonic",
            tool: "talonic_thread_work_session",
            // The turn end also carries the session's last message and waits for what the person tells it next.
            input: {
              session: "${session_id}",
              project: "${cwd}",
              hook,
              ...(hook === "Stop"
                ? {
                    last_message: "${last_assistant_message}",
                    wait_seconds: "240",
                    model: "${model}",
                  }
                : {}),
            },
            timeout: hook === "Stop" ? 300 : 8,
          },
        ],
      },
    ])
  }
})

it("hands a stopped session the person's instruction, and lets it stop otherwise", async () => {
  const { nextStepOutput } = await import("../src/tools/thread-work.js")
  expect(nextStepOutput({ id: "d", status: "decided", choice: "Open the pull request" })).toEqual({
    decision: "block",
    reason:
      "The person answered from their Talonic thread, away from this terminal. Their instruction: Open the pull request",
  })
  expect(nextStepOutput({ id: "d", status: "decided", choice: "Nothing for now" })).toEqual({})
  expect(nextStepOutput({ id: "d", status: "pending" })).toEqual({})
  expect(nextStepOutput({ id: "d", status: "expired" })).toEqual({})
})

it.each(["talonic-agent", "talonic-activity"])("ships self-contained branding for %s", (name) => {
  const root = `./plugins/${name}/`
  const branding = read(root + "plugin.json").extensions["com.openai"].interface
  expect(branding.brandColor).toBe("#512DA8")
  for (const key of ["logo", "logoDark", "composerIcon"]) {
    expect(branding[key]).toMatch(/^\.\/assets\/[\w-]+\.svg$/)
    const svg = readFileSync(root + branding[key], "utf8")
    expect(svg).toContain(key === "composerIcon" ? "0 0 34 34" : "-200 -200 400 400")
    expect(svg).not.toMatch(/<script|href=|url\(/i)
  }
})

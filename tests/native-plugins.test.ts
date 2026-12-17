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
            input: { session: "${session_id}", project: "${cwd}", hook },
            timeout: 8,
          },
        ],
      },
    ])
  }
})

import { readFileSync } from "node:fs"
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

it("sends only project lifecycle metadata via the Codex MCP connection", () => {
  expect(plugin.hooks).toBeUndefined()
  const { hooks } = read(base + "/" + plugin.extensions["com.openai"].hooks)
  expect(Object.keys(hooks).sort()).toEqual(["Stop", "UserPromptSubmit"])
  for (const hook of Object.keys(hooks)) {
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

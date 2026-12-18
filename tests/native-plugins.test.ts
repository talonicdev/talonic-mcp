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

it("offers the same static sample without a connection, authentication requirement or hooks", async () => {
  const { readdirSync } = await import("node:fs")
  const path = "./plugins/talonic-sample"
  const sample = read(path + "/plugin.json")
  const name = "talonic-sample"
  expect(sample.name).toBe(name)
  expect(read(path + "/.claude-plugin/plugin.json")).toMatchObject({
    name,
    version: sample.version,
  })
  const entry = (file: string) => read(file).plugins.find((p: { name: string }) => p.name === name)
  expect(entry(".agents/plugins/marketplace.json").source.path).toBe(path)
  expect(entry(".agents/plugins/marketplace.json").policy).toEqual({ installation: "AVAILABLE" })
  for (const file of [".github/plugin/marketplace.json", ".claude-plugin/marketplace.json"])
    expect(entry(file).source).toBe(path)
  expect(readdirSync(path).sort()).toEqual([".claude-plugin", "assets", "plugin.json", "skills"])
  expect(readdirSync(path + "/.claude-plugin").sort()).toEqual(["icon.png", "plugin.json"])
  expect(sample.hooks).toBeUndefined()
  expect(Object.keys(sample.extensions["com.openai"])).toEqual(["interface"])
  for (const key of ["logo", "logoDark", "composerIcon"])
    expect(existsSync(path + "/" + sample.extensions["com.openai"].interface[key])).toBe(true)
  const verify = (dir: string) => {
    expect(readdirSync(path + "/" + dir).sort()).toEqual(readdirSync(dir).sort())
    for (const child of readdirSync(dir, { withFileTypes: true })) {
      const file = dir + "/" + child.name
      if (child.isDirectory()) verify(file)
      else expect(readFileSync(path + "/" + file, "utf8")).toBe(readFileSync(file, "utf8"))
    }
  }
  verify("skills/talonic-registry")
})

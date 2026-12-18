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
  expect(Object.keys(hooks).sort()).toEqual([
    "PermissionRequest",
    "PostToolUse",
    "Stop",
    "UserPromptSubmit",
  ])
})

it("hands a stopped session the person's instruction, and lets it stop otherwise", async () => {
  const { nextStepOutput } = await import("../src/tools/thread-work.js")
  expect(nextStepOutput({ id: "d", status: "decided", choice: "Open the pull request" })).toEqual({
    decision: "block",
    reason: "The user replied in Talonic — Open the pull request",
  })
  expect(nextStepOutput({ id: "d", status: "decided", choice: "Nothing for now" })).toEqual({})
  expect(nextStepOutput({ id: "d", status: "pending" })).toEqual({})
  expect(nextStepOutput({ id: "d", status: "expired" })).toEqual({})
})

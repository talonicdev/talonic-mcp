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

it.each(["talonic-agent", "talonic-sample"])("includes listing metadata for %s", (name) => {
  const root = `./plugins/${name}/`
  const listing = read(root + "plugin.json").extensions["com.openai"].interface
  for (const [field, limit] of [
    ["displayName", 30],
    ["shortDescription", 30],
    ["longDescription", 4000],
  ] as const) {
    expect(listing[field].trim().length).toBeGreaterThan(0)
    expect(listing[field].length).toBeLessThanOrEqual(limit)
  }
  if (name === "talonic-agent") {
    for (const key of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"]) {
      expect(new URL(listing[key]).origin).toBe("https://talonic.com")
    }
  }
  const svg = readFileSync(root + listing.composerIcon, "utf8")
  const width = Number(svg.match(/\bwidth="(\d+)"/)?.[1])
  const height = Number(svg.match(/\bheight="(\d+)"/)?.[1])
  expect(width).toBeGreaterThanOrEqual(48)
  expect(width).toBe(height)
})

it("ships the same investigation and weekly check instructions in both clients", () => {
  for (const skill of ["talonic-investigate", "talonic-reusable-check"]) {
    const file = `skills/${skill}/SKILL.md`
    const text = readFileSync(`${base}/${file}`, "utf8")
    expect(readFileSync(`claude-code/talonic-agent/${file}`, "utf8")).toBe(text)
    expect(text).toContain("direct tools")
    if (skill === "talonic-reusable-check") expect(text).toContain("weekly_csv")
  }
})

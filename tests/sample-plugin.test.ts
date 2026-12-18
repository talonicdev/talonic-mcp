import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"))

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

it("resolves every task and its evidence from an installed skill directory alone", () => {
  const plugin = "plugins/talonic-sample"
  const root = plugin + "/skills/talonic-registry/"
  const manifest = read(plugin + "/plugin.json")
  for (const path of [".github/plugin/marketplace.json", ".claude-plugin/marketplace.json"]) {
    const entry = read(path).plugins.find((p: { name: string }) => p.name === manifest.name)
    expect(entry.description).toBe(manifest.description)
    if (path.startsWith(".github")) expect(entry.version).toBe(manifest.version)
  }
  expect(read(plugin + "/.claude-plugin/plugin.json").description).toBe(manifest.description)
  expect(readFileSync(root + "SKILL.md", "utf8")).toContain("](tasks.json)")
  const local = read(root + "tasks.json")
  const published = read("tasks.json")
  expect(local.tasks).toHaveLength(published.tasks.length)
  expect(JSON.stringify(local)).not.toMatch(/https?:\/\//)
  for (const [i, entry] of local.tasks.entries()) {
    const item = published.tasks[i]
    expect(entry).toMatchObject({
      id: item.id,
      task: item.task,
      tool: item.tool,
      synthetic: true,
      snapshot: item.snapshot,
    })
    for (const key of ["example", "source"]) {
      if (!item[key]) {
        expect(entry[key]).toBeUndefined()
        continue
      }
      const file = entry[key]
      expect(file.path).toMatch(/^references\/[a-z_]+\.json$/)
      expect(file.sha256).toBe(item[key].sha256)
      const bytes = readFileSync(root + file.path)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(file.sha256)
      if (key === "example")
        expect(JSON.parse(bytes.toString()).result).toMatchObject({
          synthetic: true,
          snapshot: item.snapshot,
        })
    }
  }
})

import { readFileSync } from "node:fs"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { it, expect } from "vitest"
import { createServer } from "../src/server-factory"
import { createPreviewServer } from "../src/preview/server"

const guide = "https://talonic.com/docs/data-registry"

it.each(["sample", "approvals", "workspace", "with-history"])(
  "exposes the public guide on %s initialization",
  async (mode) => {
    const server =
      mode === "workspace" || mode === "with-history"
        ? createServer({ apiKey: "tlnc_test", includeThreadTools: mode === "with-history" })
        : createPreviewServer(mode === "approvals")
    const client = new Client({ name: "discovery", version: "1" })
    const [a, b] = InMemoryTransport.createLinkedPair()
    try {
      await server.connect(a)
      await client.connect(b)
      const registry = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"))
      expect(client.getServerVersion()).toMatchObject({ title: "Talonic", icons: registry.icons })
      expect(client.getServerVersion()?.websiteUrl).toBe(guide)
      expect(client.getInstructions()?.slice(0, 200)).toContain(guide)
      expect(client.getInstructions()?.slice(0, 200)).toContain("Accept: text/markdown")
      const uri = "talonic://docs/registry"
      expect(client.getInstructions()).toContain(uri)
      const listed = await client.listResources()
      expect(listed.resources.filter((item) => item.uri === uri)).toHaveLength(1)
      const response = await client.readResource({ uri })
      const content = response.contents[0]
      if (!content || !("text" in content)) throw Error("Missing registry documentation")
      expect(content.mimeType).toBe("text/markdown")
      const text = String(content.text)
      expect(text).not.toContain("tlnc_test")
      const names = (await client.listTools()).tools.map((t) => t.name)
      const examples = [...text.matchAll(/Tool: `(talonic_\w+)`\n```json\n([^\n]+)\n```/g)]
      expect(examples).toHaveLength(mode === "workspace" ? 4 : 5)
      expect(text.includes("talonic_monitor_mcp")).toBe(mode !== "workspace")
      for (const [, name, args] of examples) {
        expect(names).toContain(name)
        if (mode === "sample") {
          const r = await client.callTool({ name: name!, arguments: JSON.parse(args!) })
          expect(r.isError).not.toBe(true)
          expect(r.structuredContent).toMatchObject({ synthetic: true })
        }
      }
    } finally {
      await client.close()
      await server.close()
    }
  },
)

it("points repository agents and shipped skills at live documentation", () => {
  for (const name of ["README.md", "AGENTS.md", "CLAUDE.md"]) {
    expect(readFileSync(name, "utf8")).toContain(guide)
  }
  for (const base of ["plugins/talonic-agent", "claude-code/talonic-agent"]) {
    const read = (name: string) =>
      readFileSync(base + "/skills/talonic-" + name + "/SKILL.md", "utf8")
    for (const anchor of ["inventory", "search", "reconcile", "history"])
      expect(read("investigate")).toContain(guide + "#" + anchor)
    expect(read("reusable-check")).toContain(guide + "#reuse")
  }
})

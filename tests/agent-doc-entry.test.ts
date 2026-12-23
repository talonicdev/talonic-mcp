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
      const menuUri = "talonic://docs/registry/quickstarts.json"
      expect(listed.resources.some((item) => item.uri === menuUri)).toBe(mode === "sample")
      if (mode === "sample") {
        const { structuredContent: menu } = await client.callTool({
          name: "talonic_explore",
          arguments: { view: "quickstarts" },
        })
        const [item] = (await client.readResource({ uri: menuUri })).contents
        if (!item || !("text" in item)) throw Error("Missing quickstarts")
        expect(menu).toEqual(JSON.parse(String(item.text)))
        expect(menu?.quickstarts).toHaveLength(7)
        expect(
          (await client.callTool({ name: "talonic_explore", arguments: { view: "../data.csv" } }))
            .isError,
        ).toBe(true)
      }
      if (mode === "approvals") {
        expect(
          (await client.callTool({ name: "talonic_explore", arguments: { view: "quickstarts" } }))
            .isError,
        ).toBe(true)
      }
      const tasksUri = "talonic://docs/registry/tasks.json"
      const sample = mode === "sample" || mode === "approvals"
      expect(client.getInstructions()?.includes('talonic_explore with {"view":"tasks"}')).toBe(
        sample,
      )
      if (!sample) {
        const opening = client.getInstructions()?.slice(0, 360)
        expect(opening).toContain('talonic_discover_data with {"view":"tables"}')
        expect(opening).toContain("Add match")
        expect(opening).toContain("{} for full inventory")
        expect(opening).toContain("Verify row access separately")
        const { tools } = await client.listTools()
        const discover = tools.find((t) => t.name === "talonic_discover_data")
        expect(discover).toBeDefined()
        expect(discover?.inputSchema.required ?? []).toEqual([])
        expect(discover?.inputSchema.properties).toHaveProperty("view")
        expect(discover?.inputSchema.properties).toHaveProperty("match")
        expect(discover?.annotations?.readOnlyHint).toBe(true)
      }
      const resources = listed.resources.filter((item) => item.uri === tasksUri)
      expect(resources).toHaveLength(sample ? 1 : 0)
      expect(client.getInstructions()?.includes(tasksUri)).toBe(sample)
      if (sample) {
        expect(resources[0]?.mimeType).toBe("application/json")
        const item = (await client.readResource({ uri: tasksUri })).contents[0]
        if (!item || !("text" in item)) throw Error("Missing sample task list")
        const index = JSON.parse(String(item.text))
        expect(index.synthetic).toBe(true)
        expect(index.tasks).toHaveLength(mode === "approvals" ? 1 : 5)
        for (const task of index.tasks) {
          const result = await client.callTool({ name: task.tool, arguments: task.arguments })
          expect(result.isError).not.toBe(true)
          expect(result.structuredContent).toMatchObject({
            synthetic: true,
            snapshot: index.snapshot,
          })
          expect(task.paginated).toBe(Array.isArray(result.structuredContent?.evidence))
        }
      } else {
        await expect(client.readResource({ uri: tasksUri })).rejects.toThrow()
      }
      const response = await client.readResource({ uri })
      const content = response.contents[0]
      if (!content || !("text" in content)) throw Error("Missing registry documentation")
      expect(content.mimeType).toBe("text/markdown")
      const text = String(content.text)
      expect(text).not.toContain("tlnc_test")
      const { tools } = await client.listTools()
      const examples = [...text.matchAll(/Tool: `(talonic_\w+)`\n```json\n([^\n]+)\n```/g)]
      expect(examples).toHaveLength(mode === "workspace" ? 4 : 5)
      expect(text.includes("talonic_monitor_mcp")).toBe(mode !== "workspace")
      if (mode === "approvals") {
        expect(text).toContain("--sample-approvals")
        expect(text).not.toContain("--try ")
        expect(text).not.toContain("without flags")
      }
      for (const [, name, args] of examples) {
        const tool = tools.find((entry) => entry.name === name)
        if (!tool) throw Error("Missing registry tool " + name)
        if (!sample) {
          expect(tool.inputSchema.examples).toBeUndefined()
          expect(JSON.stringify(tool.inputSchema)).not.toContain("Maintenance/")
          continue
        }
        expect(tool.description).toMatch(/synthetic|simulated/i)
        const inputs = tool.inputSchema.examples
        expect(inputs).toEqual([JSON.parse(args!)])
        if (!Array.isArray(inputs)) throw Error("Missing input example for " + name)
        const r = await client.callTool({ name: tool.name, arguments: inputs[0] })
        expect(r.isError).not.toBe(true)
        expect(r.structuredContent).toMatchObject({ synthetic: true })
        if (name === "talonic_reconcile_records") {
          expect(r.structuredContent?.counts).toMatchObject(
            mode === "approvals" ? { different_amount: 2 } : { matched: 32 },
          )
        }
        if (mode === "approvals" && name === "talonic_build_app_draft") {
          expect(r.structuredContent).toMatchObject({
            saved: false,
            worker: {
              arguments: {
                left: { amount: "InvoiceAmountNet" },
                right: { amount: "ApprovedNet" },
              },
            },
          })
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

it("lists the hosted server and the local package under one registry entry", () => {
  const registry = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"))
  expect(registry.remotes).toEqual([
    { type: "streamable-http", url: "https://mcp.talonic.com/mcp" },
  ])
  expect(registry.packages[0].identifier).toBe("@talonic/mcp")
  // The official registry rejects longer descriptions.
  expect(registry.description.length).toBeLessThanOrEqual(100)
})

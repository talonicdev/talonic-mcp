import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import tasks from "./preview/registry-guide.json" with { type: "json" }

export const REGISTRY_DOCS = "https://talonic.com/docs/data-registry"
export const GUIDE_HINT = `Task guides: ${REGISTRY_DOCS} (Accept: text/markdown). Offline MCP resource: talonic://docs/registry.`

// Static public examples. Reading this resource never calls the API or inspects a workspace.
export function registerRegistryGuide(server: McpServer, hasHistory: boolean): void {
  const text = [
    "# Talonic data registry for coding agents",
    "These examples use the default synthetic sample. Launch npx -y @talonic/mcp@latest without TALONIC_API_KEY and without flags. Do not send private data.",
    ...tasks
      .filter((job) => hasHistory || job.name !== "talonic_monitor_mcp")
      .map((job) =>
        [
          "## [" + job.task + "](" + job.guide + ")",
          "Tool: `" + job.name + "`",
          "```json",
          JSON.stringify(job.arguments),
          "```",
          job.description,
        ].join("\n"),
      ),
    "For the separate approval example, run npx -y @talonic/mcp@latest --check-approvals. Two differences require review (exit 2).",
    "Before connecting a workspace, ask permission. Use the signed-in reader’s actual table IDs. Workspace reads may cost credits.",
  ].join("\n\n")

  server.registerResource(
    "talonic-registry-guide",
    "talonic://docs/registry",
    {
      title: "Talonic data registry task guides",
      description: "Find guides for the registered data tools and read sample JSON locally.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.toString(), mimeType: "text/markdown", text }] }),
  )
}

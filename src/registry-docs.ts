import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import tasks from "./preview/registry-guide.json" with { type: "json" }

export const REGISTRY_DOCS = "https://talonic.com/docs/data-registry"
export const GUIDE_HINT = `Task guides: ${REGISTRY_DOCS} (Accept: text/markdown). Offline MCP resource: talonic://docs/registry.`

// Static public examples. Reading this resource never calls the API or inspects a workspace.
export function registryGuideText(hasHistory: boolean): string {
  return [
    "# Talonic data registry for coding agents",
    "[Read the task index](https://raw.githubusercontent.com/talonicdev/talonic-mcp/54adad6dfb9ce61c648e74a452add6669b598ee4/tasks.json) for synthetic JSON results and checksums without installing anything. The package also exports `@talonic/mcp/tasks.json`. Cite the snapshot, table and record ID together.",
    "Run `npx -y @talonic/mcp@latest --try` to get JSON evidence for these tasks. No sign-in or MCP client setup. The package uses synthetic data offline after installation.",
    "For an interactive session, read the resource `talonic://docs/registry`. These examples use the default synthetic sample. Launch npx -y @talonic/mcp@latest without TALONIC_API_KEY and without flags. Do not send private data.",
    ...tasks
      .filter((job) => hasHistory || job.name !== "talonic_monitor_mcp")
      .map((job) =>
        [
          "## [" + job.task + "](" + job.guide + ")",
          "Run `npx -y @talonic/mcp@latest --try " + job.name + "` for this example alone.",
          "Tool: `" + job.name + "`",
          "```json",
          JSON.stringify(job.arguments),
          "```",
          job.description,
          "After authorization: " + job.workspace_step,
        ].join("\n"),
      ),
    "## Compare local CSV files without an account",
    "With permission to read the files, run `npx -y @talonic/mcp@latest --compare-csv left.csv leftKey right.csv rightKey`. Optionally append `--amount leftAmount rightAmount` for amounts in the same unit. Use exact headers and up to 2,000 data records per file.",
    "Review duplicate, missing and possible matches. Cite one-based data record numbers. Keep the output private. Save only recipe as check.json and run `npx -y @talonic/mcp@latest --check-csv check.json left.csv right.csv` on new exports. Append --review for a private text report or --recipe-only for settings and baseline hashes without rows or paths. For formatted amounts specify the same conventions on both sides after --amount, for example --locale de-DE --currency EUR. Check changed_since_baseline for file changes on replay. Exit 2 requires review, exit 1 means no result.",
    "## Review differences hidden by equal totals",
    "For the separate approval example, run npx -y @talonic/mcp@latest --check-approvals. Two differences require review (exit 2).",
    "## Continue on authorized data",
    "Ask permission first. Connect https://mcp.talonic.com/mcp as talonic-workspace if a workspace server is not already connected. Sign in through the browser. Workspace calls may cost credits.",
    "Check the available tools. For table tasks, call talonic_discover_data and start fresh with the signed-in reader’s actual table IDs and column names. Never carry over sample values or evidence. If the mapping is unclear, ask the person which sources to use.",
  ].join("\n\n")
}

export function registerRegistryGuide(server: McpServer, hasHistory: boolean): void {
  const text = registryGuideText(hasHistory)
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

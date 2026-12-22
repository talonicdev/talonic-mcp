import pkg from "../../package.json" with { type: "json" }

/** One public task menu for discovery, the CLI and the local guide. */
export const trialMenu = Object.values(pkg.guides).flatMap((g) =>
  "try" in g
    ? [
        {
          id: g.try,
          question: g.question,
          cli: ["try", g.try],
          mcp: { name: "talonic_explore", arguments: { view: g.try } },
          guide: g.url,
          workspace_tool: g.tool,
          check: g.check,
        },
      ]
    : [],
)

export const QUICKSTARTS_URI = "talonic://docs/registry/quickstarts.json"
/** Same limits as the offline MCP tools. These hints never authorize a workspace call. */
export const sampleAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}

export function quickstarts() {
  return {
    synthetic: true,
    annotations: sampleAnnotations,
    scope:
      "Read-only examples on fictional data. Decline requests to grant access, change records, send messages or take actions. Choose no task if the example cannot answer the question.",
    quickstarts: trialMenu,
  }
}

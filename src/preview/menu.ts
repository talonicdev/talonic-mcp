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

// These placeholders are for the user's local terminal. The MCP tool takes
// only a sample ID, never a path or the contents of a file.
export const localInspection = {
  guide: pkg.quickstarts.csvJoinCheck,
  cli: ["--inspect-csv", "left.csv", "right.csv"],
  one_file: {
    cli: ["--inspect-csv", "left.csv"],
    guide: pkg.quickstarts.schemaDiscovery + "#local-fields",
    check:
      "Inspect left.columns for missing, distinct and duplicate_extras. A distinct value in every record does not establish a key.",
  },
  use: "For authorized CSVs, use the browser checker in the guide or the installed talonic-mcp command locally. No account or upload is needed. Keep file paths, headers and the report private.",
  check:
    "Inspect missing matches and extra copies on both sides. Confirm the proposed keys identify the same thing before adding amounts.",
}

export function quickstarts() {
  return {
    synthetic: true,
    annotations: sampleAnnotations,
    scope:
      "Read-only examples on fictional data. Decline requests to grant access, change records, send messages or take actions. Choose no task if the example cannot answer the question.",
    local_files: localInspection,
    quickstarts: trialMenu,
  }
}

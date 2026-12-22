import pkg from "../package.json" with { type: "json" }
import { readFileSync } from "node:fs"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"

export const SAMPLE_TASKS_URI = "talonic://docs/registry/tasks.json"

const paging =
  "For paginated tasks, append evidence from each page, passing next as offset with the same digest and inputs until next is null. Count the summary once."

// App drafts also have a next field, but it contains advice, not a cursor.
function isPaginated(tool: string) {
  return tool === "talonic_search_across_sources" || tool === "talonic_reconcile_records"
}

// This view uses the active guide. It also works when a client exposes only
// text tool results and the server has no separate tasks.json file.
export function sampleTaskMenu(
  examples: readonly { name: string; task: string; arguments: object }[],
) {
  return {
    usage: "Choose a task. Call its tool with its arguments on this sample server only. " + paging,
    tasks: examples.map(({ name, task, arguments: args }) => ({
      task,
      tool: name,
      arguments: args,
      paginated: isPaginated(name),
    })),
  }
}

// This local CLI exercise is independent of the pinned MCP task index.
// Read only the packaged synthetic files, never paths from the current directory.
export function weeklyCsvExample() {
  const read = (file: string) =>
    readFileSync(new URL("../examples/replay-check/" + file, import.meta.url), "utf8")
  return {
    synthetic: true,
    integration: pkg.examples.csv,
    guide: read("weekly.md"),
    files: {
      "invoiced.csv": read("invoiced.csv"),
      "approved.csv": read("approved.csv"),
      "revised.csv": read("revised.csv"),
    },
  }
}

export function runnableTasks() {
  // Resolve from the installed executable even when called outside the repository.
  const index: typeof import("../tasks.json") = JSON.parse(
    readFileSync(new URL("../tasks.json", import.meta.url), "utf8"),
  )
  return {
    ...index,
    usage:
      "For CLI, run cli.args, check cli.expected_exit and follow cli.result_path from the JSON root. Exit 2 means review. For MCP, omit TALONIC_API_KEY and start this executable over stdio with mcp.args. Only --sample-approvals has the approval columns. Call tool with arguments. Use mcp.paginated to identify paginated tasks. " +
      paging,
    tasks: index.tasks.map((task) => {
      const approval = task.id === "billing_approval_review"
      return {
        ...task,
        cli: approval
          ? { args: ["--check-approvals"], expected_exit: 2, result_path: [] }
          : {
              args: ["--try", task.tool],
              expected_exit: 0,
              result_path: ["examples", 0, "result"],
            },
        mcp: {
          args: [approval ? "--sample-approvals" : "--sample"],
          omit_env: ["TALONIC_API_KEY"],
          paginated: isPaginated(task.tool),
        },
      }
    }),
  }
}

// Only offline servers register this resource. The two samples reuse table names
// and the reconciliation tool but have different columns and join keys.
export function registerSampleTasks(server: McpServer, snapshot: string) {
  server.registerResource(
    "talonic-sample-tasks",
    SAMPLE_TASKS_URI,
    {
      title: "Runnable synthetic examples",
      description: "Choose a task and call its tool with the supplied arguments on this sample.",
      mimeType: "application/json",
    },
    async (uri) => {
      const index = runnableTasks()
      const tasks = index.tasks
        .filter((task) => task.snapshot === snapshot)
        .map(({ id, task, tool, arguments: args, mcp, limits }) => ({
          id,
          task,
          tool,
          arguments: args,
          paginated: mcp.paginated,
          limits,
        }))
      if (!tasks.length)
        throw Error("No matching sample tasks. Use talonic_explore on this server.")
      const text = JSON.stringify({
        version: index.version,
        synthetic: true,
        snapshot,
        boundary: index.boundary,
        usage: "Choose a task by id. Call tool with arguments on this server. " + paging,
        tasks,
        other_sample: {
          usage:
            "To try a different sample, start a separate local server without TALONIC_API_KEY and read this resource again.",
          tasks: index.tasks
            .filter((task) => task.snapshot !== snapshot)
            .map(({ id, task, mcp }) => ({ id, task, args: mcp.args })),
        },
      })
      return { contents: [{ uri: uri.toString(), mimeType: "application/json", text }] }
    },
  )
}

/** Locate a fixed example relative to the installed CLI, even outside the checkout. */
export function packageExample(period: "april" | "may", extension: "pdf" | "csv") {
  return new URL("../examples/supplier-spend/" + period + "." + extension, import.meta.url)
}

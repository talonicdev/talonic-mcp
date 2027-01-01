import { z } from "zod"
import { READ, type RouteTool } from "./_route-tools.js"

/**
 * Where the workspace stands on its way to a first result: `/v1/workspace/readiness` (`workspace:read`). Listed when
 * that read answers 2xx for the connection, so it appears once the platform serves the route.
 */
export const WORKSPACE_READINESS_TOOLS: readonly RouteTool[] = [
  {
    name: "talonic_workspace_readiness",
    title: "Where the workspace stands",
    description: [
      "Where this workspace stands on its way to a first result: live documents by processing status, captured values and how many are bound to a field, tables and data sets by standing, the data sets that cannot be built yet under each reason (with the fields they lack and how many documents do not state their key), the apps that switch themselves on grouped by the data sets they read, and the seconds from the first thing ingested to the first app row against a budget that grows with what arrived.",
      "USE WHEN: someone asks why an app or a list is empty, what is still being processed, or how long the first result took.",
      "NOT FOR: one document's state (talonic_get_document); the rows of a data set (talonic_catalog_rows).",
      "ARGS: optional partial. By default, request a complete answer. Set partial to true to keep verified results if another section cannot be read.",
      "Check unavailable before answering. A missing section or confirmation count is unknown. Never report it as zero. Access checks still apply.",
      "RETURNS: documents (total, by_status, first_at); binding (values, bound, unbound, needs_confirmation); tables by standing; the data sets by status, those waiting grouped by reason, and those that failed; apps grouped by what they read; first_app_row (started_at, reached_at, seconds, budget_seconds, arrived, state: nothing_ingested, waiting, overdue, within_budget, over_budget or unknown).",
    ].join("\n"),
    route: "GET /v1/workspace/readiness",
    input: {
      partial: z.boolean().optional().describe("Keep confirmed sections and report any gaps in unavailable. Defaults to false."),
    },
    query: ["partial"],
    annotations: READ,
  },
]

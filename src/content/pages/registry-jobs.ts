import type { ToolPage } from "../tool-reference-types"
import capabilities from "../registry-capabilities.json" with { type: "json" }
const demo = (name: string) => {
  const job = capabilities.jobs.find((item) => item.name === name)!
  return [
    {
      title: "Offline example with the local MCP server and no API key",
      language: "json",
      code: JSON.stringify(job.arguments, null, 2),
    },
  ]
}
export const REGISTRY_JOBS: Record<string, ToolPage> = {
  talonic_discover_data: {
    task: "sources",
    seoTitle: "Discover connected data and permissions with Talonic MCP",
    description:
      "List visible reference tables, columns, source connections, app availability and credential scopes before asking an agent to look up sensitive business records.",
    examples: demo("talonic_discover_data"),
    faq: [
      {
        question: "Why is the table list empty?",
        answer:
          "An empty list covers only what this reader can see. If table_access is member_required, sign in through Talonic as a workspace member and retry discovery. If table_access is unavailable, table coverage is unknown. Other authorized sources can still be used. Never paste an API key into chat.",
      },
      {
        question: "How do I interpret missing connection information?",
        answer:
          "When source_access is unavailable, the connection inventory could not be returned. When it is not_requested, this session skipped that inventory. In both cases connection coverage is unknown. Report that gap alongside any results.",
      },
      {
        question: "Can I read every listed record?",
        answer:
          "Visibility of a source does not establish access to its contents. Use the current reader's credentials for every lookup. Source history is unavailable in the offline demo.",
      },
    ],
  },
  talonic_reconcile_records: {
    task: "data",
    seoTitle: "Reconcile records across business systems with Talonic MCP",
    description:
      "Compare two tables by a shared key, check decimal amounts and find missing rows, duplicate IDs and mismatched values with source row evidence in Talonic MCP.",
    examples: demo("talonic_reconcile_records"),
    faq: [
      {
        question: "How can another reader repeat the same verified check?",
        answer:
          "Save the recipe with the two table IDs and exact column names. Each reader needs access to both tables. Run talonic-mcp --check with the recipe file. Review missing keys separately and confirm spelling variants before combining records.",
      },
      {
        question: "How do I reproduce the check?",
        answer:
          "Use the example to match work orders to issues. Expect 32 unique matches. To check amounts, run `npx -y @talonic/mcp@latest --check-approvals` offline. Expect 30 matches and two differences despite equal totals. For MCP, launch with `--sample-approvals` without a key and use the comparison arguments from talonic_explore. Save just the returned recipe as check.json. Run `npx -y @talonic/mcp@latest --check check.json` to read both tables again and return all evidence. Exit 0 means matched, 2 means review or empty, and 1 means unavailable. Pass next as offset with the same digest until next is null. Use counts once. For live records, replace both sample paths with IDs from talonic_discover_data and confirm both amount columns use the same units.",
      },
    ],
  },
  talonic_build_app_draft: {
    task: "build",
    seoTitle: "Build a reusable reconciliation app draft with Talonic MCP",
    description:
      "Turn a comparison of two tables into a reusable Talonic app draft with field bindings, an output contract and a procedure for the external decision worker.",
    examples: demo("talonic_build_app_draft"),
    faq: [
      {
        question: "Is the app running?",
        answer:
          "No. The tool returns a draft, worker instructions and a runnable recipe. Save only the recipe, then run `npx -y @talonic/mcp@latest --check check.json` to verify the comparison before installing an app. Review the bindings, configure the worker and use the app tools to save, publish and test only when authorized. Offline drafts use sample paths and require rebinding.",
      },
    ],
  },
  talonic_monitor_mcp: {
    task: "thread",
    seoTitle: "Monitor MCP connections and access with Talonic tools",
    description:
      "Review assistant connection history, last use, failed requests and revoked access in Talonic. Filter by person or state within the visibility of the caller.",
    examples: demo("talonic_monitor_mcp"),
    faq: [
      {
        question: "Does an empty result prove nobody connected?",
        answer:
          "No. The workspace may show only your own requests. Offline mode uses illustrative activity. An idle client may still be configured.",
      },
    ],
  },
  talonic_search_across_sources: {
    task: "find",
    seoTitle: "Search tables and documents together with Talonic MCP",
    description:
      "Look up a business reference in selected tables and documents. Get matching cells and source row IDs alongside document candidates to verify in Talonic MCP.",
    examples: demo("talonic_search_across_sources"),
    faq: [
      {
        question: "Does matching text prove agreement?",
        answer:
          "No. Check the original documents and compare values at the same level. The sample note is derived from the table. It cannot confirm payment or the invoice total.",
      },
    ],
  },
}

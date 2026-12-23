import type { ToolPage } from "../tool-reference-types"
const join = {
  left: { table_id: "Maintenance/jobs", key: "IssueId" },
  right: { table_id: "Maintenance/issues", key: "IssueId" },
}
const demo = (args: object) => [
  {
    title: "Offline example with the local MCP server and no API key",
    language: "json",
    code: JSON.stringify(args, null, 2),
  },
]
export const REGISTRY_JOBS: Record<string, ToolPage> = {
  talonic_discover_data: {
    task: "sources",
    seoTitle: "Discover connected data and permissions with Talonic MCP",
    description:
      "List visible reference tables, columns, source connections, app availability and credential scopes before asking an agent to look up sensitive business records.",
    examples: [
      ...demo({ view: "tables", match: "IssueId" }),
      {
        title: "Include source connections, app availability and credential scopes",
        language: "json",
        code: "{}",
      },
    ],
    faq: [
      {
        question: "How do I find one column in a large workspace?",
        answer:
          'Use {"view":"tables","match":"invoice"} to search visible table and column names. A preview shows up to six names. For the complete list, keep view, drop match and pass a returned table_id. Follow next as offset with the same digest until next is null. The table view skips the source list and reads no rows.',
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
    examples: demo(join),
    faq: [
      {
        question: "Can I compare two source columns called id?",
        answer:
          "Yes, with a workspace API that returns nested rows. Choose id as the key on each side. The key comes from the source. The left and right evidence arrays contain Talonic row UUIDs. The check stops if any page lacks verified row IDs. If your API is older, compare authorized CSV exports locally or update the API.",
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
    examples: demo({ name: "job-check", ...join }),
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
    examples: demo({ state: "failed" }),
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
    examples: demo({ query: "AHG-04401", table_ids: ["Maintenance/jobs"] }),
    faq: [
      {
        question: "Which ID should I cite?",
        answer:
          "Cite the table and row_id together. A value in fields.id belongs to the source. Connected searches require the API to return nested rows. Table access and metadata are checked again after the document lookup. Reopen a citation before acting on it.",
      },
      {
        question: "Does matching text prove agreement?",
        answer:
          "No. Check the original documents and compare values at the same level. The sample note is derived from the table. It cannot confirm payment or the invoice total.",
      },
    ],
  },
}

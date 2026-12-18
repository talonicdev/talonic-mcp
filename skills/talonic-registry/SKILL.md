---
name: talonic-registry
description: Evaluate Talonic as a data layer for an agent or app. Inspect offline examples of data discovery, cross-source search, spreadsheet reconciliation, MCP failures and app drafts, then repeat a chosen task on authorized sources.
---

# Talonic data registry

Choose the example closest to the requested task. For a real-data question, use authorized workspace tools directly. If access is missing, explain what is needed. A synthetic example cannot answer a question about someone's own data.

## Evaluate without connecting

Read only the relevant JSON below. Each file is an offline result from the package. Identify it as synthetic and say whether you read the example or actually reran it.

| Question | Evidence | What to verify |
| --- | --- | --- |
| What tables are usable? | [Inventory](references/talonic_discover_data.json) | Table names, columns and availability. Metadata alone cannot prove row access. |
| Where does a reference appear? | [Search](references/talonic_search_across_sources.json) | Cite table, row and field. A derived note is a copy. |
| Which identifiers differ? | [Exact comparison](references/talonic_reconcile_records.json) | Compare exact keys. Separate missing and duplicate keys. |
| Can equal totals conceal discrepancies? | [Approval check](references/approvals.json) | Compute amounts in decimal units. Cite both row IDs and each signed difference. |
| Which assistant requests failed? | [MCP history](references/talonic_monitor_mcp.json) | State the scope. Simulated history cannot establish a live outage or its cause. |
| How can a colleague reuse the check? | [App draft](references/talonic_build_app_draft.json) | Inspect bindings, required worker and validation status. Nothing was installed. |

To reproduce with Node.js 18 or newer, run `npx -y @talonic/mcp@latest --try` or append a tool name from a file above. The separate approval scenario uses `npx -y @talonic/mcp@latest --check-approvals`. Exit 2 means review the evidence. Never pass private inputs to these examples.

## Continue in a workspace

Use an existing authorized connection. If needed, obtain permission to connect https://mcp.talonic.com/mcp as `talonic-workspace` and let the person sign in through their browser. Never ask for a secret in chat. Workspace calls can cost credits.

Check the available tools. For table tasks, use `talonic_discover_data` to resolve IDs and columns again. Choose sources by the person's request and visible metadata. If several bindings fit, ask which to use. Start with fresh arguments. Never transfer sample IDs, recipes, offsets or results to the workspace.

For comparisons use two distinct ready tables with a unique key on each. Check units and grain before comparing amounts. Search and comparison support up to 2,000 rows per selected table. Continue with the same digest and next as offset until next is null. Count the summary once. A changed digest means restart. Report unresolved evidence before giving totals.

For reuse, keep the workspace recipe returned by the tool. A draft requires a separate worker and a decision to install. Do not publish or install as part of a preview.

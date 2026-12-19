---
name: talonic-registry
description: Evaluate Talonic offline with synthetic data. Reconcile invoice lines against approvals, compare tables by ID, trace records across sources, inspect failed MCP requests or preview an app draft without signing in.
---

# Talonic data registry

This sample includes static evidence. Read it directly without a server or login. Running commands, reading local exports and connecting a workspace are separate, optional actions. Before running any command, confirm permission and check that the installed CLI lists the option in --help. Installing via npx may use the network.

Choose the example closest to the requested task. For a real-data question, use the authorized files or workspace directly. If access is missing, explain what is needed. A synthetic example cannot answer a question about someone's own data.

## Evaluate without connecting

Use the [local task index](tasks.json) to select one of six examples by question. Read the corresponding `example.path` relative to this skill. For a separate source, use `source.path` in the same entry. The SHA-256 values cover the exact file bytes. If a checksum fails, stop using that example. The index and results work offline. Each file is an offline result from the package. Identify it as synthetic and say whether you read the example or actually reran it.

| Question | Evidence | What to verify |
| --- | --- | --- |
| What tables are usable? | [Inventory](references/talonic_discover_data.json) | Table names, columns and availability. Metadata alone cannot prove row access. |
| Where does a reference appear? | [Search](references/talonic_search_across_sources.json) | Cite table, row and field. A derived note is a copy. |
| Which identifiers differ? | [Exact comparison](references/talonic_reconcile_records.json) | Compare exact keys. Separate missing and duplicate keys. |
| Can I sign off a billing batch or explain an approval discrepancy? | [Approval check](references/approvals.json) | Use its separate [source snapshot](references/approval_source.json). Cite each invoiced minus approved difference in GBP net and both record IDs. |
| Which assistant requests failed? | [MCP history](references/talonic_monitor_mcp.json) | State the scope. Simulated history cannot establish a live outage or its cause. |
| How can a colleague reuse the check? | [App draft](references/talonic_build_app_draft.json) | Inspect bindings, required worker and validation status. Nothing was installed. |

The five default outputs share one snapshot. The approval example has different columns and a different snapshot. Its row arrays start with the record ID, followed by cells in column order. Use the ID, never the array position. Cite the snapshot, table path and record ID together. IDs can repeat in other tables and the same path can have different columns in another snapshot. The default comparison checks keys only. For billing, use approvals.json and its own source, never the default inventory. Compare amounts as exact decimals, ignoring trailing fractional zeros. Distinguish invoiced, approved and actually paid. A review result needs investigation before sign-off.

To reproduce with Node.js 18 or newer, run `npx -y @talonic/mcp@latest --try` or append a tool name from a file above. The separate approval scenario uses `npx -y @talonic/mcp@latest --check-approvals`. Exit 2 means review the evidence. Never pass private inputs to these examples.

## Compare two local exports

With the person's permission to read both CSVs and run the CLI, use `npx -y @talonic/mcp@latest --compare-csv left.csv leftKey right.csv rightKey` with the actual paths and headers. For comparable decimal amounts append `--amount leftAmount rightAmount`. These local files stay on the machine. Keep stdout private.

Use up to 2,000 records per file. Treat case and padding suggestions as possible matches only. Cite one-based data record numbers per side. Append --review for a private text report or --recipe-only for settings and baseline hashes without rows or paths. For formatted amounts specify the same conventions on both sides after --amount, for example --locale de-DE --currency EUR. Check changed_since_baseline for file changes on replay. Exit 2 means review or empty input. Exit 1 means no result. To repeat the check, save only the recipe and run `npx -y @talonic/mcp@latest --check-csv check.json left.csv right.csv` on the next exports.

## Continue in a workspace

Use an existing authorized connection. If needed, obtain permission to connect https://mcp.talonic.com/mcp as `talonic-workspace` and let the person sign in through their browser. Never ask for a secret in chat. Workspace calls can cost credits.

Check the available tools. For table tasks, use `talonic_discover_data` to resolve IDs and columns again. Choose sources by the person's request and visible metadata. If several sources fit, report what the evidence supports and what remains uncertain. Do not ask the person to map columns. Start with fresh arguments. Never transfer sample IDs, recipes, offsets or results to the workspace.

For comparisons use two distinct ready tables with a unique key on each. Check units and grain before comparing amounts. Search and comparison support up to 2,000 rows per selected table. Continue with the same digest and next as offset until next is null. Count the summary once. A changed digest means restart. Report unresolved evidence before giving totals.

For reuse, keep the workspace recipe returned by the tool. A draft requires a separate worker and a decision to install. Do not publish or install as part of a preview.

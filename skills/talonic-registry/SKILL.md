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

## Find tables and fields across business systems

Read the [schema discovery guide](https://talonic.com/docs/data-registry/discover-tables-and-permissions) for a three-table example. Start with the reader’s question. On an authorized connection, call `talonic_discover_data` with `{}` before naming any fields. Check each link against visible source records. Treat unavailable connections as unknown and stop at denied reads. For one known database, its built-in catalog may suffice.

## Discover keys before joining two local exports

With permission, use the installed CLI’s `--inspect-csv left.csv right.csv` option, when available, or open the [local CSV join checker guide](https://talonic.com/docs/workflows/check-data-quality). No upload or sign-in required. Inspect `matched_cardinality`, unmatched records and extra copies in each direction. If file names, column names or meanings are ambiguous, report the alternatives and verify them before adding amounts. A pair with no repeated keys can still drop records. Keep all local output private.

## Compare two local exports

The sample plugin only reads bundled examples. For a weekly check, the separate CLI may provide a guide and three fictional files under `weekly_csv` in `talonic-mcp --guide --json`. Keep these separate from the 32 paired IDs in the approval snapshot. If the installed CLI lacks this guide, check `--help` for the CSV commands. With permission to download and execute the package, substitute `npx -y @talonic/mcp@latest` for `talonic-mcp`.

With permission to read the files and run the CLI, use `talonic-mcp --compare-csv left.csv leftKey right.csv rightKey` with exact headers. Use two distinct UTF-8 comma-separated files with up to 2,000 records and 8 MiB each, and 1 MiB per record. These comparisons run locally without sign-in or upload. Append `--amount leftAmount rightAmount` for comparable amounts. If specifying `--locale de-DE --currency EUR`, require EUR on every amount. Verify separate currency columns independently. Never infer conversion.

Save the JSON recipe or use `--recipe-only` for settings and baseline fingerprints. Keep files and output private. Repeat with `talonic-mcp --check-csv rules.json left.csv right.csv` in the same roles. Append `--review` for a text report. Exit 0 confirms the selected fields match. On exit 2, check JSON status without output flags. Investigate `review` and withhold conclusions for `empty` or incomplete coverage. Cite one-based data records, treating case and padding suggestions as possible matches only. Reordering alone can change `changed_since_baseline`. On failure (exit 1) or missing output, stop and discard partial results.

## Continue in a workspace

Use an existing authorized connection. If needed, obtain permission to connect https://mcp.talonic.com/mcp as `talonic-workspace` and let the person sign in through their browser. Never ask for a secret in chat. Workspace calls can cost credits.

Check the available tools. For table tasks, use `talonic_discover_data` to resolve IDs and columns again. Choose sources by the person's request and visible metadata. If several sources fit, report what the evidence supports and what remains uncertain. Do not ask the person to map columns. Start with fresh arguments. Never transfer sample IDs, recipes, offsets or results to the workspace.

For comparisons use two distinct ready tables with a unique key on each. Check units and grain before comparing amounts. Search and comparison support up to 2,000 rows per selected table. Continue with the same digest and next as offset until next is null. Count the summary once. A changed digest means restart. Report unresolved evidence before giving totals.

For reuse, keep the workspace recipe returned by the tool. A draft requires a separate worker and a decision to install. Do not publish or install as part of a preview.

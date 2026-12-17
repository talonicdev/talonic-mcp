---
name: talonic-investigate
description: Reconcile records across spreadsheets, synced tables, emails and documents in Talonic, trace discrepancies to their sources, or explore a synthetic example before connecting data.
---

For a demo, use talonic_explore when available. Start with its worked evidence. Use talonic_sample_search for partial names or values and talonic_sample_trace for exact values. Follow next using offset. Count the aggregate once across pages. Label results synthetic and give the snapshot and source records. If only sample tools appear for a real request, explain the missing workspace connection. Never substitute sample facts or ask for a key in chat.

When available, use talonic_discover_data to inspect access and talonic_search_across_sources with query and table_ids. For exact one-to-one comparisons use talonic_reconcile_records with left and right objects containing table_id, key and optionally amount on both sides. Check units, duplicates and missing keys. Both tools read up to 2,000 rows per table. Follow next as offset with the same digest until next is null. Use counts once. Use talonic_monitor_mcp only for visible assistant history. Offline activity is simulated and the sample note is derived.

For real data, discover what this reader can use with talonic_list_agent_tools. Call talonic_invoke_agent_tool with name workspace_overview and args {}. If supported, inspect result.reference_tables and follow next_offset. Use list_data_flows to check sync status and list_tables to see prepared records. Respect the user's document scope. A tool unavailable under that scope stays unavailable.

Use an identifier from one record as match with the selected table_id. Compare matched_columns before choosing column. Project just the necessary fields. Follow every page before making a total. Preserve duplicate keys, unmatched rows and competing measures. Check units, period, grain and arithmetic. A duplicate attachment does not establish independent corroboration.

Use talonic_ask for document questions when appropriate and available. Questions and data reads can cost credits. If the registry tool or table arguments are unavailable, state the limits of what you checked. Cite document evidence and table name, column and row IDs. An empty filename search cannot establish absence from the workspace.

## Task guides

- [Find accessible tables](https://talonic.com/docs/data-registry#inventory)
- [Search across sources](https://talonic.com/docs/data-registry#search)
- [Compare records](https://talonic.com/docs/data-registry#reconcile)
- [Trace failed MCP requests](https://talonic.com/docs/data-registry#history)

For Markdown, request the guide with `Accept: text/markdown`. These public examples need no workspace credentials.

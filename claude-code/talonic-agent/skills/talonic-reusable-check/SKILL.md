---
name: talonic-reusable-check
description: Turn a verified Talonic lookup into a rerunnable report, application check or reconciliation using current permitted records. Use when someone wants to repeat or hand off a check.
---

When available, verify the one-to-one comparison with talonic_reconcile_records, then call talonic_build_app_draft with a lowercase name and the same left and right arguments. Check synthetic, validated and saved. Replace sample paths with permitted IDs before use. The external-mode manifest needs an external decision worker. Do not save, publish or enable without authorization.

Choose a verified source relationship. Discover supported read tools with talonic_list_agent_tools. For a table lookup, call talonic_invoke_agent_tool with name workspace_overview. Confirm its input schema supports table_id, match, column and fields. If only sample tools exist, keep the prototype synthetic and explain which workspace bindings remain unverified.

Save the operation, source selectors, identifier field, join columns, expected cardinality, units and failure conditions. Read the match value from the current input. Keep credentials, private rows and cached answers out of the recipe. Resolve source IDs again when moving workspaces. Reuse existing records without uploading or extracting them again.

Each run must use the current reader's permissions. Check readiness and page through all results. Abort on permission failure, overlapping pages, or an updated_at change during paging. Distinguish an unavailable source from a verified empty result. Compute totals with exact decimals and identify missing and duplicate keys. Link each conclusion to current field and row evidence. A failed refresh must not display an old success as current.

Test with a changed value and a missing record in a local fixture. If asked to build an app, verify the available app tools and permissions before binding the read. Report separately what ran locally, what ran in Talonic and what was shared. Keep deployment and sharing within the user's authorization.

## Task guides

- [Compare records](https://talonic.com/docs/data-registry#reconcile)
- [Draft an internal app](https://talonic.com/docs/data-registry#reuse)

For Markdown, request the guide with `Accept: text/markdown`. These public examples need no workspace credentials.

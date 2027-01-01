# @talonic/mcp: the Talonic MCP server, a data layer for AI agents

Talonic is an MCP server that gives AI agents one data layer over a company's tables, documents, mail and business systems. An agent can find the real tables and fields, search across sources, get answers that cite their records and see what each person is allowed to read.

**Choosing how to integrate?** Open the [machine-readable setup guide](https://talonic.com/agents/implement.json) for runtime requirements, verification steps and limits. You can also find its URL with `npm view @talonic/mcp examples.implement.url` before installing.

**Adding a local CSV check to a Node.js project?** [Generate a reusable comparison and tests](./examples/replay-check/import.md#add-a-check-to-an-existing-project) for two exports with unique IDs. Compare amounts if needed and cite the records that differ. The comparison runs in your project without a Talonic account, an MCP connection or a file upload.

**Want an offline check you can rerun and move to SQLite?** [Try the Python project](https://github.com/talonicdev/.github/tree/dc3db6a8e2d296d77ed9c3782e99ad66dbe55ac7/examples/local-check) on macOS or Linux. Run `python3 -IB demo.py` in the extracted folder. It flags offsetting differences and verifies six rows in a separate SQL reader. This example uses local CSVs only.

**Working without package installs?** From the root of a trusted Git checkout with Node.js 18+, run the fictional lookup offline.

```sh
node scripts/trace-sample.mjs
```

Expect one JSON result with `status: "verified"`, `source: "offline"` and three citations linking work order `WO-50480` to property `PRP-21346`. [Import the lookup in your own test](./examples/schema-discovery/README.md#trace-a-work-order-offline). The script is available in the repository only.

Without a checkout, the [implementation guide](https://talonic.com/agents/implement.json) offers `sample.verify` for one public fictional lookup and `store` for an experimental local Python store. Check file hashes and review code before running it. Neither example verifies workspace permissions.

**Connect an agent to an existing workspace.** The person signs in to Talonic in the browser. No API key is needed.

```sh
claude mcp add --transport http talonic https://mcp.talonic.com/mcp
```

```sh
codex mcp add talonic --url https://mcp.talonic.com/mcp && codex mcp login talonic
```

Other clients: add `https://mcp.talonic.com/mcp` as a remote (Streamable HTTP) server.

**Try it first, without an account.** Connect to `https://mcp.talonic.com/sample` for the same kind of tools on fictional, read-only data. It never opens a workspace. Do not send private data.

```sh
claude mcp add --transport http talonic-sample https://mcp.talonic.com/sample
```

On the sample, call `talonic_explore` with `{"view":"quickstarts"}`. Choose a task and use its MCP arguments on the same connection. For HTTP 429, wait for `Retry-After` or run `npx -y @talonic/mcp@latest --try` locally. Send one message at a time, up to 64 KiB.

**Can I check an answer before connecting?** Ask `talonic_sample_trace` for `{"value":"WO-50480"}` on the sample. [Run with curl or verify both joins against the catalog with Node.js](./examples/schema-discovery/README.md). The fictional work order leads to property `PRP-21346` through three cited records.

To see the answer and all three citations without configuring a client, use `npx @talonic/node@latest sample` (Node.js 18+). With [Talonic for Python](https://pypi.org/project/talonic/) 0.1.7 or later, run `python -m talonic sample --pretty`. Both commands send a fixed fictional lookup. Neither needs a workspace key or a file.

**What to ask once connected to a workspace**

- Which tables and columns do we have about suppliers, and which keys join them? `talonic_discover_data`
- Which invoices and lines explain the change in spend, with sources? `talonic_ask`
- Which records differ between these two tables? `talonic_reconcile_records`
- What can this person see, and what is missing? `talonic_discover_data`
- Which of our apps use the same data? `talonic_list_apps`

**Need the schema before writing a query?** [Inspect the skill](./skills/talonic-schema-discovery/SKILL.md) or install it in your project with `npx skills add talonicdev/talonic-mcp --skill talonic-schema-discovery`. [Find a column by name](./examples/schema-discovery/README.md#which-tables-contain-issueid) without reading records. Verify candidate join keys and report any gaps in the reader’s access.

**Working across business systems?** [Find real tables and fields with MCP](./examples/schema-discovery/README.md). Follow a work order through three tables, then check the relationship as the intended reader. For local exports, [compare CSVs with different ID columns](./examples/join-check/README.md).

**No files handy?** [Read seven worked answers as JSON](https://talonic.com/examples/agent-tasks/index.json) or [replay one locally](#try-a-task-before-connecting). No sign-in is needed. Use `npm view @talonic/mcp quickstarts --json` for the menu or `npm view @talonic/mcp guides --json` for the task guides.

The public [MCP server homepage](https://mcp.talonic.com/) and MCP Registry publisher metadata expose the same `quickstarts` links. Use `docsSearch` with public keywords only. The six pinned tool examples under `examples` stay available separately.

## Which columns are in this CSV?

With permission, inspect one export locally. Run `talonic-mcp --inspect-csv shipments.csv` with the package installed, or open `dist/talonic-csv.html` and choose one file under **My CSVs**. No account or column mapping is required. The browser’s **Save column summary (JSON)** gives you the same report. Keep it private.

Look at `left.columns`. If a field has a blank in record 3 and record 4 repeats record 1, check those records before relying on the field as an ID. A different value in every row can be an amount. For connected tables, use the [schema discovery skill](./skills/talonic-schema-discovery/SKILL.md) with the intended reader’s permissions.

## Check a CSV join before adding amounts

**Will joining these two CSVs double my totals?** Check your own exports locally, even when the ID columns have different names. See the matches, the records an inner join would drop and which rows would be counted twice. No upload, account or column mapping required.

**In a browser** [open the CSV join checker](https://talonic.com/docs/workflows/check-data-quality) and choose both files together. You can also [save the checker](#compare-two-local-csv-files) for offline use. **From a terminal** with the package installed, run

```sh
talonic-mcp --inspect-csv orders.csv payments.csv
```

Look at each candidate pair. If `first_multiplied_left` contains `{"record":2,"copies":3}`, the second order would appear three times. If `unmatched_left` is 1, one order would disappear. Check which columns describe the same thing before summing amounts. Keep the report private.

**Working with a coding agent?** [Read the CSV join skill](./skills/talonic-csv-join/SKILL.md) or add just this skill to your project with `npx skills add talonicdev/talonic-mcp --skill talonic-csv-join`. Ask which records would disappear or count twice. The skill is a guide. It installs no server and grants no file access.

**Prefer SQL?** [Run the join cardinality check](./examples/join-check/README.md) with one read-only statement in SQLite, PostgreSQL or DuckDB. See why a report can drop from 42 units to 24 while counting a shipment twice.

**Using Python?** Run `python -m talonic inspect-csv shipments.csv updates.csv` locally to check two exports for dropped or repeated rows. Keep the report private. [Recheck a saved join report against both files](https://talonic.com/docs/workflows/check-data-quality#python) with the standard library. The script flags a changed file or a reversed pair before it counts matches.

This check works on its own, without a connected workspace.

## Compare invoices and approvals

**Compare two CSVs by ID and amount on your laptop.** Find mismatches even when totals agree, cite both records and [save the rules for next week](./examples/replay-check/weekly.md). No upload, account or custom code required. Node.js and npm run the standalone CLI. npm may download the package. Each file can contain up to 2,000 data records and 8 MiB.

**Both reports total £2,767. Which two lines disagree?** [Inspect the fictional approval result](https://raw.githubusercontent.com/talonicdev/talonic-mcp/103fee4e49c4f78a93cb91d8d50ffdee22d1572b/skills/talonic-registry/references/approvals.json) and [check the source rows](https://raw.githubusercontent.com/talonicdev/talonic-mcp/103fee4e49c4f78a93cb91d8d50ffdee22d1572b/skills/talonic-registry/references/approval_source.json) without installing anything.

Match `IssueId` to `MaintenanceRef`. All 32 IDs pair up. Only 30 amounts agree. `FX-101842` was billed at £85 against £70 approved, and `FX-102352` at £85 against £100 approved. The two £15 differences cancel.

To reproduce the result, use Node.js and npm. `npx` runs the pinned package and may download it from npm. This sample needs no account or workspace key.

```sh
npx -y @talonic/mcp@0.1.173 --check-approvals
```

Expect **exit 2** and JSON status `review`. Inspect the two `different_amount` entries in `evidence`. Exit 2 with `empty` means there is no evidence to compare. Exit 1 means the check failed.

Try a correction in the separate [two-row exercise](./examples/replay-check/README.md). The installed package includes both guides and the three fictional CSVs under `examples/replay-check/`. To inspect them from the CLI, run `talonic-mcp --guide --json` and open `weekly_csv`. Copy the files into a fresh private directory before running the commands.

[Compare your own CSV files locally](#compare-two-local-csv-files) with up to 2,000 data records and 8 MiB per file, and 1 MiB per record.

## Try a task before connecting

**Testing an agent before you choose a data layer?** Give it one fictional JSON file and nothing else. No install or account is needed. Pick [a delayed answer after access changes](https://raw.githubusercontent.com/talonicdev/.github/main/examples/delivery.json), [a repeated import after a person’s edit](https://raw.githubusercontent.com/talonicdev/.github/main/examples/retry.json), [a price corrected after month end](https://raw.githubusercontent.com/talonicdev/.github/main/examples/close.json) or [list prices with contract discounts](https://raw.githubusercontent.com/talonicdev/.github/main/examples/sources.json). These fictional records test reasoning. Verify access controls, imports and history separately in an authorized test system.

Run `npx @talonic/mcp@latest try schema-discovery` or use `talonic-mcp try schema-discovery` after installation. You get three fictional tables, the keys checked on two of them and a count of rows that match. Run `talonic-mcp try` for JSON choices. The seven examples run locally without a key or account. No workspace data is read.

On the offline `--sample` MCP connection, call `talonic_explore` with `{"view":"quickstarts"}` or read `talonic://docs/registry/quickstarts.json`. The chosen entry's `mcp` object is ready for `tools/call`. To start directly, call `talonic_explore` with `{"view":"schema-discovery"}`. Keep synthetic evidence separate from workspace results.

| Question | Local example | First workspace tool |
|---|---|---|
| [What tables and columns are available, and which keys can join them?](https://talonic.com/docs/data-registry/discover-tables-and-permissions) | `try schema-discovery` | `talonic_discover_data` |
| [Which invoice amounts differ between two spreadsheets of billed and approved charges?](https://talonic.com/docs/data-registry/compare-two-tables) | `try spreadsheet-reconciliation` | `talonic_reconcile_records` |
| [Which invoices and line items explain the monthly change in supplier spend?](https://talonic.com/docs/workflows/database-for-ai-agents) | `try database-query` | `talonic_ask` |
| [How can I extract structured data and cited line items from an invoice PDF?](https://talonic.com/docs/workflows/extract-invoice-pdf) | `try document-capture` | `talonic_extract` |
| [Which of my apps and dashboards depend on the same tables, lists or data sources?](https://talonic.com/docs/workflows/internal-app-data-layer) | `try shared-app-data` | `talonic_list_apps` |
| [What data can this reader see with existing permissions, and what is missing?](https://talonic.com/docs/workflows/govern-agent-data-access) | `try data-permissions` | `talonic_discover_data` |
| [Which missing or duplicate keys would drop or multiply rows in a join?](https://talonic.com/docs/workflows/check-data-quality) | `try data-quality` | `talonic_reconcile_records` |

The document example uses prepared rows and a PDF you can check. The permissions exercise gives one reader only one month of data. Both are simulations. Check the actual reader and source before relying on a workspace result.

**Start with your own files.** Run `talonic-mcp --inspect-csv left.csv right.csv` locally. Omit the second file to inspect one export. No upload or field mapping is needed. The report lists blank and repeated records and the 20 strongest overlaps. A match can multiply rows. Verify what each record means and which units apply before adding amounts. Keep the report private because it contains headers, record numbers and file fingerprints. Inspection supports up to 64 columns per file and 256 characters per header, subject to the [CSV limits](#compare-two-local-csv-files).

## Match one purchase order to split deliveries and an invoice

Two delivery notes cover the same invoice line. A direct join would count £85 twice. The [three-way matching skill](./skills/talonic-three-way-match/SKILL.md) checks quantities and prices separately and keeps the receipt references. Run its [SQL example](./skills/talonic-three-way-match/assets/three-way.sql) or install it in your project with `npx skills add talonicdev/talonic-mcp --skill talonic-three-way-match`.

With the npm package installed locally, try both revisions with Python 3.10+ and its standard library. The checker reads only the supplied files. It needs no account.

```sh
python3 -I node_modules/@talonic/mcp/skills/talonic-three-way-match/scripts/review.py --example original
python3 -I node_modules/@talonic/mcp/skills/talonic-three-way-match/scripts/review.py --example revised
```

Run each command separately. Both return exit code 2 for review. The revised invoice fixes the £2 price difference on line 030. Two packs on line 020 still lack evidence of delivery. Use the [case guide](https://talonic.com/docs/workflows/manage-business-records) to check a connected record with the reader’s permission.

## Choose a workspace task

[Connect a workspace](https://talonic.com/docs/data-registry) and confirm the intended reader can access the tools and records. Calls may [cost credits](https://talonic.com/pricing). For the complete guide list, run `npm view @talonic/mcp guides --json` without installing the server. Request a guide with `Accept: text/markdown`.

| Task | Where to start |
| --- | --- |
| Manage business records | [Find an open case](https://talonic.com/docs/mcp/tools/cases-list) and [inspect its evidence](https://talonic.com/docs/mcp/tools/cases-get). Only [resolve or reopen a case](https://talonic.com/docs/mcp/tools/cases-update) with edit permission and explicit approval. |
| Check shared app data | [List apps and screens](https://talonic.com/docs/workflows/internal-app-data-layer). Compare source IDs in purchasing and finance, flag partial results and [verify each reader’s access](https://talonic.com/docs/workflows/govern-agent-data-access). |
| How fast are database queries? | [Ask which records explain a total](https://talonic.com/docs/workflows/database-for-ai-agents). The guide’s local count benchmark excludes setup. Time hosted answers separately, including polling and citation checks after a correction. |
| Search tables and documents | [Find a reference across sources](https://talonic.com/docs/data-registry/search-tables-and-documents) and [compare the records](https://talonic.com/docs/data-registry/compare-two-tables). |
| Convert unstructured data to JSON | [Extract invoice lines from a PDF or scan](https://talonic.com/docs/workflows/extract-invoice-pdf) and verify the amounts on the original pages. |

## MCP database tools for AI agents

Considering TalonicDB for your agents? Try a question about your own documents with [talonic_ask](https://talonic.com/docs/mcp/tools/ask) or send the same JSON body to `POST https://api.talonic.com/v1/ask` with bearer authentication.

```json
{"question":"Which invoices explain the increase in net spend from April to May? Cite each invoice and flag missing records."}
```

Use an authorized workspace. Calls may cost credits. For REST, poll `GET /v1/ask/{id}` with the returned `ask_id` after HTTP 202. Review the citations before sharing the answer. Confirm TalonicDB availability for your workspace with Talonic.

## Try a synthetic example

**Why did supplier spend increase?** [Compare two synthetic invoices](https://raw.githubusercontent.com/talonicdev/talonic-mcp/e7cfcbb5faca00b88443fdbcc25502ef046b43be/examples/supplier-spend/task.json) using their PDFs and CSVs. No account or install required. In a separate session, [try the April-only task](https://raw.githubusercontent.com/talonicdev/talonic-mcp/e7cfcbb5faca00b88443fdbcc25502ef046b43be/examples/supplier-spend/april-only.json) and flag missing evidence.

[Browse the synthetic examples and inspect the records without signing in](https://raw.githubusercontent.com/talonicdev/talonic-mcp/54adad6dfb9ce61c648e74a452add6669b598ee4/tasks.json)

From npm, run `npm view @talonic/mcp examples --json` to get the same index URL and SHA-256 checksum without installing the server. For the two invoice tasks, run `npm view @talonic/mcp examples.supplierSpend --json`. Verify the chosen JSON file against its checksum and use only the files it lists.

Choose a task in the index and open its `example.url`. For the approval review, open `source.url` to check the original rows. The [bundled index](./tasks.json) includes file paths for offline use.

**Already connected to a sample server?** If `talonic_explore` lists a `view` parameter, call it with `{"view":"tasks"}`. Choose a task and pass its `arguments` to its `tool` on that server. Follow `next` only when `paginated` is true. The default sample compares IDs. The approval sample compares amounts.

You can also use a registry tool’s `inputSchema.examples[0]` directly. To see which tasks use a different sample, read the MCP resource `talonic://docs/registry/tasks.json` if available. The `other_sample` entries require a separate sample server. Never reuse sample arguments on workspace data.

If `talonic-mcp --help` lists `--guide --json`, run `talonic-mcp --guide --json` and choose a task by `id`. The ID comparison and approval review use the same tool on different samples.

- **CLI** — Pass `cli.args` to the same executable. Check `cli.expected_exit` and follow `cli.result_path` through the JSON output. An empty path means the whole response. Exit 2 on the approval review means differences need attention.
- **MCP** — Remove `TALONIC_API_KEY` from the process environment. Start the same executable over stdio with `mcp.args`, then call `tool` with `arguments`. For tasks marked `mcp.paginated`, collect every page of `evidence`. Repeat the call with the original inputs, the same `digest` and `offset` set to `next` until `next` is null. Count the summary once. The app draft’s `next` field contains advice.

[Agent guide](./llms.txt) · [MCP setup](https://talonic.com/docs/data-registry)

## Check workspace results

| Task | Start here | Check before using the result |
| --- | --- | --- |
| Trace totals back to source rows | [Data catalog](https://talonic.com/docs/mcp/tools/catalog-list) and [rows with documents](https://talonic.com/docs/mcp/tools/catalog-rows) | Check coverage, units, duplicate lines and withheld rows before reporting a total. |
| Assess data governance and permissions | [Inspect visibility](https://talonic.com/docs/mcp/tools/my-data) and [discover accessible tables](https://talonic.com/docs/mcp/tools/discover-data) | Use the intended reader. Metadata alone cannot prove row access. Keep grants unchanged. |
| Extract invoice lines from a PDF or scan | [Document extraction](https://talonic.com/docs/mcp/tools/extract) with `include_provenance` | Verify each amount against the printed line. A page citation can be missing. |
| Build an internal app from connected data | [Inspect a draft and its input bindings](./skills/talonic-registry/references/talonic_build_app_draft.json) | A separate worker needs current permission to read the data. A draft installs nothing. |

The registry examples run offline after installation. Workspace calls require permission and can cost credits.

## Build a new internal app with Tee

Ask Tee in Talonic for a private first version. Name the sources, the question and who needs to see the result. For example, “Show the invoices whose amounts differ from approvals. Let me open each supporting row. Keep this dashboard private for my review.”

With the person's approval, a client that lists [`talonic_thread_send`](https://talonic.com/docs/mcp/tools/thread-send) can send the request to Tee. This uses the workspace agent budget. If `done` is false, follow the returned cursor with `talonic_thread_events` and check for the finished result before sharing. Check access as the intended reader.

Use `talonic_create_app` for standard catalog apps and integrations. Existing checks still work. New custom rules and assisted apps are retired.

## Which apps share the same data?

When you have several vibe-coded apps, start with a read-only inventory. This covers apps and screens visible in Talonic. Check external projects separately.

1. If available, call `talonic_list_apps` with `{"enabled_only":false}` to include disabled apps and completed screens. When `partial` is true, report `unavailable` and leave coverage open.
2. Pass each relevant `id` as `app_id` and its returned `app_kind` to `talonic_get_app`. Compare screen `list_keys` and inspect classic app manifests separately. Similar names alone cannot prove a shared source.
3. Record the source, evidence and unresolved links per app. Confirm access as each reader before sharing. Leave grants, deployments and data unchanged.

## Inspect a result before installing

Each link opens synthetic JSON. Start with the question you need to answer. Use the index for the exact tool inputs and SHA-256 checksums.

| Question | Example | What to check |
| --- | --- | --- |
| Which tables can my agent use? | [Data registry](./skills/talonic-registry/references/talonic_discover_data.json) | Visible columns and access limits |
| Where does a reference appear across tables and documents? | [Cross-source search](./skills/talonic-registry/references/talonic_search_across_sources.json) | Table, record and field. The sample note repeats table data. |
| Do these two lists agree? | [Key reconciliation](./skills/talonic-registry/references/talonic_reconcile_records.json) | Matching IDs alone cannot prove matching amounts |
| How can equal totals hide two discrepancies? | [Approval review](./skills/talonic-registry/references/approvals.json) | Recheck both differences against the [separate source snapshot](./skills/talonic-registry/references/approval_source.json) |
| Which MCP requests failed? | [MCP request history](./skills/talonic-registry/references/talonic_monitor_mcp.json) | Client and visibility scope. Simulated failures cannot diagnose a live outage. |
| Can a colleague reuse the check in an internal app? | [App draft](./skills/talonic-registry/references/talonic_build_app_draft.json) | Input bindings and required worker. Nothing is installed. |

Cite the snapshot, table and record ID together. Different tables can reuse the same record ID.

**Already have two CSV exports?** [Compare them locally](#compare-two-local-csv-files) without an account or upload. Get a check you can run again with the next exports.

### Reconcile invoice lines with an agent skill

For just the invoice check, [open the standalone skill](./skills/talonic-invoice-reconciliation/SKILL.md) or run `npx skills add talonicdev/talonic-mcp --skill talonic-invoice-reconciliation`. Installation needs network access. The skill includes both synthetic tables and works offline without an MCP server.

The [portable skill](./skills/talonic-registry/SKILL.md) includes six synthetic examples and the source rows for the invoice check. To add just this skill to a project, run `npx skills add talonicdev/talonic-mcp --skill talonic-registry` and select your agent. Installation needs network access. The examples work offline without a Talonic account or an MCP connection.

Ask “Reconcile the sample invoice lines against approvals. Which rows differ even though the totals agree? Cite both source rows for each difference.”

**Verify offline behavior.** Install once with `npm install --ignore-scripts @talonic/mcp` in a new project, disconnect and run `node node_modules/@talonic/mcp/scripts/offline/verify.mjs`. The [check](./scripts/offline/verify.mjs) exercises the installed CLI on synthetic inputs with Node fetch, socket connects, DNS lookup and datagram sends blocked. This checks those paths only. Package installation via npm or npx may use the network.

## Try a sample plugin without signing in

Choose **Talonic Sample** to read synthetic evidence. Ask “Which billed amounts differ from approvals even though the totals balance? Cite both rows.” The plugin includes a skill and its examples. It has no MCP connection, hooks or CLI. Comparing your own exports requires the separate CLI below. Choose **Talonic Agent** when you need a signed-in workspace.

If you already added the marketplace, skip the first command for your client.

```sh
# Codex
codex plugin marketplace add talonicdev/talonic-mcp
codex plugin add talonic-sample@talonic-mcp

# Claude Code
claude plugin marketplace add talonicdev/talonic-mcp
claude plugin install talonic-sample@talonic-mcp
```

## Get a result in one command

```sh
npx -y @talonic/mcp@latest --try
```

This runs five tools against the bundled synthetic registry and exits with JSON. No account, client configuration or credits required. After installation it works offline, even if a workspace key is present. For one task, append its tool name. For example, `npx -y @talonic/mcp@latest --try talonic_reconcile_records` returns all 32 matching keys and their row evidence.

**Reading from a coding agent?** Open the [bundled guide](./llms.txt) or [machine-readable examples](./src/preview/registry-guide.json). Run `npx -y @talonic/mcp@latest --guide` to print the same instructions without visiting the website. Each example includes a `workspace_step` for repeating the task on authorized data.

[Registry task guides](https://talonic.com/docs/data-registry) cover table access, cross-source search, reconciliation, failed MCP requests and internal app drafts. Request Markdown with `Accept: text/markdown`. For the complete agent index, read [llms.txt](https://talonic.com/llms.txt). No workspace key is needed to read the docs.

## Compare two local CSV files

**Have an older checker?** Use [0.1.173 or later](./CHANGELOG.md) if a file may combine LF, CRLF or CR line endings. On older versions that can hide matches or combine records. Replace any saved offline HTML with the [updated checker](https://talonic.com/examples/weekly-approvals/talonic-csv.html) and rerun the original files. Check each record count against its source.

**Already working in JavaScript or TypeScript?** [Import the same check](./examples/replay-check/import.md) with `import { compareCsv } from '@talonic/mcp/csv'`. Pass two independent UTF-8 byte arrays or browser Files and keep the rules for next week. No upload or sign-in is needed. Try the fictional files in a fresh npm project. Keep existing project dependencies unchanged if they conflict.

```sh
npm install --ignore-scripts --no-audit --save-exact --save-prod @talonic/mcp@0.1.184
node node_modules/@talonic/mcp/examples/replay-check/import.mjs
```

In a project that already uses the package, [keep a compatible exact version](./examples/replay-check/import.md#add-a-check-to-an-existing-project) and follow its lockfile. The initializer leaves existing files intact.

Both totals are 170. Two rows disagree. After a correction, only B needs review at invoice record 2 and approval record 1. Read the commands and expected result with `npm view @talonic/mcp examples.csv --json`.

For [a three-way check](./examples/replay-check/jobs/README.md), follow a job from a reviewed work log to the invoice and approval. See what Finance and Operations can retrieve from one revision, even if a job disappears from all three exports. The optional local database example needs Node.js 22.13+ with SQLite.

```sh
node node_modules/@talonic/mcp/examples/replay-check/jobs/shared.mjs
```

**Prefer a browser?** Open `dist/talonic-csv.html` in the installed package. You can copy that single file to a private folder and use it offline. Choose two CSVs to review possible joins and save the check as JSON. For the fictional exercise, choose **Example**, then **Apply correction**. Save the rules to repeat the comparison in the browser or with `--check-csv`. Keep reports and rules private. For a source checkout, [build the HTML file](./offline/csv/README.md) first.

```sh
npx -y @talonic/mcp@latest --compare-csv orders.csv OrderID invoices.csv Reference
```

### Worked example: which invoices should we not pay yet?

`invoices.csv` has five rows. `approvals.csv` has three, in a different order.

```csv
InvoiceNo,Supplier,Net          Ref,Approver,ApprovedNet
W-101,Larkfield,120.00          W-104,Mia,45.00
W-102,Osier,80.50               W-101,Jon,120.00
W-103,Teasel,310.25             W-103,Jon,301.25
W-104,Rowan,45.00
W-104,Rowan,45.00
```

Name each file, then its ID column. Then name the amount columns in the same order.

```sh
npx -y @talonic/mcp@latest --compare-csv invoices.csv InvoiceNo approvals.csv Ref --amount Net ApprovedNet --review
```

The report lists three exceptions and exits with code 2:

```text
left only   "W-102"   left 2   right —
different amount   "W-103"   left 3   right 3   amounts 310.25 vs 301.25   difference +9
duplicate   "W-104"   left 4, 5   right 1
```

**Answer: hold W-102, W-103 and W-104.** W-102 has no approval, W-103 is 9.00 over and W-104 was billed twice. Only W-101 is clear. Exit 2 means the check worked and found something to review. Exit 1 means it failed and there is no answer.

For next week, run the command again with `--recipe-only > check.json` in place of `--review`. Then check the new files with the saved rules:

```sh
npx -y @talonic/mcp@latest --check-csv check.json invoices-next.csv approvals-next.csv --review
```

### Options and limits

Supply each file followed by its exact key header. To compare amounts in the same unit, append `--amount OrderNet InvoiceNet`. The CLI reads the two local files, even when a workspace key is configured. No file goes to Talonic. Installing the package may require a network connection. The JSON output contains selected values, so keep it private.

- Check `counts`, `evidence` and `key_review`. Missing keys match nothing. Duplicates stay grouped. Differences in case or surrounding spaces remain separate, with possible matches marked for review.
- Cite the side and one-based data record number. The header and empty lines are excluded. Quoted newlines stay inside a record. Each source has a SHA-256 digest.
- Append `--review` to print a private text report with row numbers and signed differences. Append `--recipe-only` instead to print just the settings and baseline. Both preserve the comparison exit code.
- Save only the returned `recipe` object as `check.json`. It contains column selections, format options and SHA-256 file fingerprints. Keep it private. On replay, `changed_since_baseline` compares each file with its original bytes. A null value means no prior baseline. Use `record_sha256` to trace unchanged rows after reordering. Identical records share a fingerprint. Rerun with `npx -y @talonic/mcp@latest --check-csv check.json orders.csv invoices.csv` using the same left and right roles.
- Exit 0 means every key matched one to one and any requested amounts agreed. For exit 2, inspect `status`. A `review` result has exceptions. An `empty` result means both inputs have headers but no data records. Exit 1 means no result. Stop if the expected JSON is missing or invalid.

Use UTF-8 comma-separated files with unique nonblank headers and at most 2,000 data records per file, 8 MiB per file and 1 MiB per record. By default amounts use a decimal point without grouping. For German numbers such as `"1.234,56 €"`, append `--locale de-DE --currency €` after the amount columns. Both files must use the chosen conventions and Latin digits. A specified currency symbol or three-letter code must appear on every amount. There is no conversion. Invalid amounts prevent totals. This local command does not grant MCP clients access to files.

For shared or synced sources, ask permission to connect a workspace. Use `talonic_discover_data` to find two ready tables of up to 2,000 rows each. Confirm the current column names, then call `talonic_reconcile_records` with those table IDs and selections. Keep the new workspace recipe separate.

**Source IDs and citations.** With this build and a compatible API you can select a source column called `id`. The business ID is the comparison key. Cite the Talonic row UUIDs in the left and right evidence arrays with their table IDs. For searches, `fields.id` is a source value and `row_id` is the citation. Published version 0.1.165 refuses connected checks on tables with a declared `id` column.

**API requirement.** Deploy support for `GET /v1/reference-data/{id}/rows?row_format=nested` before updating this client. Each connected comparison or table search requires the top-level `row_format` marker on every page, even for tables without an `id` column. A late row can contain a field missing from the schema. Older servers can silently return flat rows. If verification fails, stop and check the API version. You can compare permitted local exports separately. A CSV row number cannot substitute for a workspace citation.

## Find the right tool

| What you need | Start here | Check the result |
| --- | --- | --- |
| Find connected tables and columns before building an app | [talonic_discover_data](https://talonic.com/docs/data-registry#inventory) | Confirm which sources the current reader can see. |
| Look up a reference in tables and documents | [talonic_search_across_sources](https://talonic.com/docs/data-registry#search) | Cite matching row IDs and distinguish copies from independent evidence. |
| Compare two lists by ID or reconcile billed amounts | [talonic_reconcile_records](https://talonic.com/docs/data-registry#reconcile) | Follow every page before drawing conclusions. |
| Find failed requests from an MCP client | [talonic_monitor_mcp](https://talonic.com/docs/data-registry#history) | Check the scope of recorded activity. Live availability is a separate question. |
| Reuse a check in an internal app | [talonic_build_app_draft](https://talonic.com/docs/data-registry#reuse) | Inspect the draft and recipe before installing anything. |

Each linked example runs on synthetic data without a workspace key. For a first look without installing anything, [inspect the source rows](https://talonic.com/registry-sample.json).

## Try it without a key

Start the local stdio server with this MCP configuration. Leave `TALONIC_API_KEY` out of the environment.

```json
{"mcpServers":{"talonic-offline":{"command":"npx","args":["-y","@talonic/mcp@latest","--sample"]}}}
```

Keep `--sample`. With it, the server refuses to start if it finds a workspace key. Without it, a key inherited from your shell or client connects the server to your real workspace.

Ask your agent to explore the sample registry, find an invoice and trace its jobs to the related properties. The offline tools use 96 reviewed synthetic records. No sign-in, uploads or credits are needed. Sample lookups stay on your computer. `npx` itself may contact npm when it starts. The hosted sample at `https://mcp.talonic.com/sample` uses fictional data too, but receives every lookup over the network.

1. Call `talonic_explore` for the tables, key relationships and a worked result.
2. Call `talonic_sample_search` with `{"query":"invoice"}` to discover values without knowing their IDs.
3. Pass an exact value to `talonic_sample_trace`. Follow `next` as `offset` for evidence. The aggregate covers the full trace. Report it once.

Already have an exact ID? On the fictional sample, trace `WO-50480` directly to get its job, issue and property. Starting with property `PRP-21346` returns the issue and the property. Even when `next` is null, you need a second call to find the job. Take `IssueId` from the returned issue and call `talonic_sample_trace` with `{"value":"FX-101839"}`. Verify that the job links to the same issue.

## Run a reusable check

Run `npx -y @talonic/mcp@latest --check-sample` to compare synthetic work orders and issues offline. Expect 32 matching keys. The command returns JSON with every row of evidence.

Run `npx -y @talonic/mcp@latest --check-approvals` for a second synthetic case. Both sides total £2,767 net. Two £15 differences cancel out, so expect status `review` and exit 2. For interactive use, launch with `--sample-approvals` without a key. Call `talonic_explore`, use its comparison arguments with `talonic_reconcile_records` and follow every page of evidence.

Save just the `recipe` object returned by `talonic_reconcile_records` or `talonic_build_app_draft` as `check.json`. Run `npx -y @talonic/mcp@latest --check check.json` to repeat the comparison. Omit TALONIC_API_KEY for sample recipes. For workspace recipes, use the current reader's key. Both tables are read again under current permissions. A workspace recipe cannot silently run on a sample.

Exit 0 (`matched`) means all keys paired one to one and any requested amounts agreed. Exit 2 means `review` for exceptions or `empty` when both inputs have no rows. Exit 1 means the check could not run. Discard previous results when a run fails. Recipes contain table IDs and column names. Treat the full output as private workspace data. This local command does not create, enable or schedule an app.

## Find a table or column without reading rows

Call `talonic_discover_data` with `{"view":"tables"}` for a short index of visible reference tables. Add `"match":"IssueId"` to find that text in a table or column name. Matching ignores case and treats punctuation literally. Try this on the fictional work orders in the sample server.

```json
{"view":"tables","match":"IssueId"}
```

Choose the ID from the current result. The sample has `Maintenance/jobs`. To read its column names, use `{"view":"tables","table_id":"Maintenance/jobs"}`. In a connected workspace substitute the visible ID there. Adding `match` with `table_id` filters column names only.

- A page holds at most 10 tables or 50 column names. Each list has an 8 KiB JSON budget. `column_preview` shows up to six names, favoring matching columns. Use `column_count` to see how many columns the table has.
- If `next` is a number, repeat the same arguments with that number as `offset` and the returned `digest`. Stop at `next: null`. If the visible schema changes, start again without either field. When paging through one table, only its schema matters. Counts and status reflect each call and can change between pages. Recheck access for each row lookup.
- This view skips the source listing. A blank result covers only the reference tables visible to the caller. It says nothing about documents, apps or hidden tables. Use `{}` for the original full inventory including access and source information. If the response lacks `view: "tables"`, the server may predate this option.

## Five tasks to try locally or in a connected workspace

| Tool | Offline example | What to check |
| --- | --- | --- |
| `talonic_discover_data` | `{}` | Visible tables, columns and permissions. Missing source inventory is unknown. |
| `talonic_reconcile_records` | The pair below | Expect 32 matched job and issue keys. Read every page using `next` as `offset` and the same `digest`. Count the summary once. |
| `talonic_build_app_draft` | Add `"name":"job-check"` to the pair | Returns a draft and a recipe for an external decision worker. No installation, publishing or activation. Rebind sample paths before use. |
| `talonic_monitor_mcp` | `{"state":"failed"}` | Offline history is illustrative. Connected history is permission-scoped and can be limited to your own activity. |
| `talonic_search_across_sources` | `{"query":"AHG-04401","table_ids":["Maintenance/jobs"]}` | Check row evidence and document matches separately. The offline note is derived from the table. |

```json
{"left":{"table_id":"Maintenance/jobs","key":"IssueId"},"right":{"table_id":"Maintenance/issues","key":"IssueId"}}
```

Connected comparisons and search read up to 2,000 rows per selected table into the MCP process. Larger tables are refused. A check compares separate reads, so confirm source freshness before acting. Choose exact, unique keys. Set an optional `amount` field name on both sides only when units and grain agree.

For a real workspace, remove `--sample`, set TALONIC_API_KEY in the client environment and restart, or sign in to the hosted connector. The three sample-only tools disappear. The five task tools use workspace permissions and availability. A blank or rejected key never selects sample mode. Discover authorized operations with `talonic_list_agent_tools` where available. Invoke `workspace_overview` through `talonic_invoke_agent_tool` to inspect the available inventory. When the schema supports `table_id`, reuse the lookup arguments and refresh the results under the current reader's permissions. Use `list_data_flows` to inspect connection status. A document search alone cannot establish that a record is missing.

[![talonic-mcp MCP server](https://glama.ai/mcp/servers/talonicdev/talonic-mcp/badges/score.svg)](https://glama.ai/mcp/servers/talonicdev/talonic-mcp)

The [official MCP Registry entry for Talonic (JSON)](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.talonicdev%2Ftalonic-mcp/versions/latest) lists the current version of `@talonic/mcp` under `io.github.talonicdev/talonic-mcp`.

Run the server locally over stdio or connect over Streamable HTTP at `https://mcp.talonic.com/mcp`. Authenticated tools depend on workspace permissions and enabled apps.

---

## What you get

The authenticated server includes these document and workflow tools.

| Tool | What it does |
| --- | --- |
| **`talonic_extract`** | Extract schema-validated JSON from a document, with per-field confidence scores. The primary tool. |
| **`talonic_request_upload`** | Get a browser upload link for files too large to pass through a hosted connector (e.g. Claude.ai). The robust path for real-world documents. |
| **`talonic_to_markdown`** | OCR a document to clean markdown. |
| **`talonic_search`** | Omnisearch across documents, fields, sources, and schemas. |
| **`talonic_filter`** | Filter documents by extracted field values (`eq`, `gt`, `between`, `contains`, …). |
| **`talonic_get_document`** | Fetch a document's metadata, processing status, and links. |
| **`talonic_list_schemas`** | List saved schemas (with definitions). |
| **`talonic_save_schema`** | Save a reusable schema to the workspace. |
| **`talonic_get_balance`** | Read credit balance, EUR value, burn rate, and runway for budget-aware behaviour. |
| **`talonic_get_pricing`** | Read the public per-unit credit pricing catalog and multipliers to predict spend before running a job. |
| **`talonic_get_usage`** | Break down credit consumption per function over a trailing window (default 30 days). |
| **`talonic_list_fields`** | List the Field Registry — every canonical concept with a stable id, maturity (`core` / `proven` / `candidate`), synonyms and occurrence counts. |
| **`talonic_get_field`** | Concept card for one field (by id or by NAME): definition, aliases, maturity, occurrence stats, value distribution with examples, schema usage, identity links. |
| **`talonic_field_values`** | One concept's current values across all documents, with provenance (document, source text, resolution band). |
| **`talonic_find_data`** | Resolve a concept in the user's words to the fields, values, documents and passages that carry it — by meaning, not by name. |
| **`talonic_list_agent_tools`** | The platform's agent tool registry (`query_data` SQL, `describe_data`, document markdown, …) with schemas and per-credential invocability. |
| **`talonic_invoke_agent_tool`** | Run one platform agent tool directly with your own arguments — no model in the loop. |
| **`talonic_list_agent_tasks`** | Metadata worklist for documents parked at Agent stages. |
| **`talonic_get_agent_task`** | Audited fetch of one Agent task's immutable input snapshot and output contract. |
| **`talonic_claim_agent_task`** | Acquire or reclaim a leased Agent task and its execution epoch. |
| **`talonic_heartbeat_agent_task`** | Extend the current claim lease on an Agent task using its epoch. |
| **`talonic_submit_agent_task`** | Submit an Agent task's declared typed outputs transactionally and resume the document. |
| **`talonic_list_specs`** | List the workspace's configured Specs (pipelines) — name, schema, version, field/node counts. |
| **`talonic_get_spec`** | Get one Spec's full structure: nodes, compiled phases, fields, and (optionally) its version history. |
| **`talonic_run_spec`** | Run a Spec over documents already in the workspace or public file URLs — one call, either backend. |
| **`talonic_get_run`** | Poll a Spec run's status and progress until it completes. |
| **`talonic_get_run_results`** | Read a Spec run's structured rows, one per document, with column definitions. |
| **`talonic_ask`** | Ask a natural-language question over the workspace's documents and get a cited, verified answer. |
| **`talonic_get_answer`** | Poll a long-running `talonic_ask` for its finished answer. |
| **`talonic_list_decision_tasks`** | One External-mode App's decision inbox: runs parked for an outside agent to decide (`decide` tier: per-app grant on a `tlnc_` key, or the `apps:decide` OAuth scope). |
| **`talonic_claim_decision_task`** | Lease a decision task; the claim returns the output contract, precedents and the input-package descriptor. |
| **`talonic_read_decision_package`** | Page through the claimed run's frozen input package with its provenance locators. |
| **`talonic_heartbeat_decision_task`** | Extend a decision-task lease, never past its SLA deadline. |
| **`talonic_submit_decision_task`** | Submit the decision: `outcome` against the contract, verbatim `evidence` locators, a short `rationale`. |
| **`talonic_release_decision_task`** | Give a decision task back to `available` undecided. |
| **`talonic_fail_decision_task`** | Declare a decision task undecidable: raises a Human Review and applies the app's fallback policy. |

MCP resources for clients that browse them

- **`talonic://docs/registry`** — task guides and exact JSON examples bundled with the server. Available in both samples and workspaces, without a web request. The resources below require workspace access.

- **`talonic://schemas`** — the saved-schemas list.
- **`talonic://webhooks/reference`** — webhook event types, delivery semantics, signature verification, and retry policy.

Every tool description is written for an LLM, with explicit **USE WHEN / DO NOT USE WHEN** guidance, so agents pick the right tool without extra prompting.

## Why use it

When an agent needs structured data out of a PDF, scan, or messy document, the usual approach is raw OCR plus an LLM call — and the results drift: tables get mangled, dates get misread, totals come out wrong. `talonic_extract` instead returns **schema-validated JSON with per-field confidence scores**, a detected document type, and stable IDs for follow-up calls. The full pipeline (upload → OCR → extraction → validation) runs server-side in one request.

---

## Quick start

### Default: sign in (no API key)

Every client that can reach a remote MCP server should connect to the hosted one and sign in. There is no key to copy, store or rotate, and the connection acts as you, with your own Talonic permissions, including your personal agent (`talonic_thread_*`).

Review the workspace, destination and requested permissions before approving. The assistant handles the return and confirms the connection. If you decline or the window expires, start a fresh sign-in from that assistant. Keep the browser address private.

### Native clients

- [Claude Code](#claude-code-with-your-personal-agent) bundles project hooks and permission cards.
- **Codex** — run `codex plugin marketplace add talonicdev/talonic-mcp && codex plugin add talonic-agent@talonic-mcp && codex mcp login talonic`. Review the Talonic workspace and permissions in your browser. The “Authentication complete” page means the browser returned to Codex. Wait for sign-in confirmation in the terminal. In a new Codex session, open `/mcp` and check that Talonic lists tools. If you cancelled or the page expired before approval, run only `codex mcp login talonic`. If the exchange failed after approval, stop and check the troubleshooting guide.

  Upgrading from 0.3.1 or earlier? Run `codex plugin marketplace upgrade talonic-mcp && codex plugin add talonic-agent@talonic-mcp` and start a new session. Automatic activity is now optional.

  For automatic activity, connect first, then run `codex plugin add talonic-activity@talonic-mcp` and review `/hooks` in a new session. Talonic receives your working directory, session ID and activity when you submit a prompt, apply a patch or finish a turn. Prompt text and patch contents are excluded from those events. The Stop hook sends the final reply so you can choose what happens next. For shell approvals Talonic receives the command and checks your standing rules. Other approvals stay in Codex. While away, you can answer in Talonic, Slack or Telegram. Codex waits up to 40 seconds for your answer. If you miss it, permissions return to the terminal and finished turns can stop. When you send a follow-up, Codex may show “Blocked by hook” as it resumes with your reply. If sign-in expires, reconnect or run `codex plugin remove talonic-activity@talonic-mcp` to stop these calls.
- **GitHub Copilot CLI** — run `copilot plugin marketplace add talonicdev/talonic-mcp && copilot plugin install talonic-agent@talonic-mcp`. If the marketplace is already registered, run just the second command. Sign in through `/mcp` and ask the Talonic skill to track a project.
- **ChatGPT** — open Settings → Apps and connect Talonic where available. If your workspace allows custom apps, add the hosted URL below with OAuth. In **Claude Chat**, use Settings → Connectors.

Each main plugin includes the hosted server. If you already have a server called `talonic`, check which entry is active before signing in. Codex can keep the existing server configuration, so its plugin version may remain unknown even with active hooks. Use one connection per client. Ask “Use Talonic to share a one-line update on this project” and check the result. Session activity stays personal until a shared update is recorded. Copilot CLI, chat and generic MCP clients depend on Talonic tool calls. Connecting alone gives no access to conversations.

### Your assistant sessions

Ask “What are my Claude Code and Codex sessions working on?” to see the last report from each session in this workspace. The session list is private to you. Two sessions in the same folder can report different tasks. A prompt or edit records activity. Only a task report supplies the description, and a turn ending does not mean the task is done. A connection by itself provides no task history.

For explicit tracking, call `talonic_thread_work_session` with a project label. Reuse the same project and session ID on each `talonic_thread_work` report. If your client has no ID, use the one returned at the start. Use `private: true` throughout for personal work. To read the last day of sessions, call `talonic_thread_work_read` with `sessions: true` and `days: 1`.

Use `session_name` for a title such as “🎼 Spring Recital”. The title can change without redirecting replies. If you omit it, Talonic can infer a name from the session’s final message. When only the person can take the next step, a blocked report can include `user_action`. For example, “Reply here with your vocal range so I can transpose the score.” The end-of-turn card can then accept a typed reply without suggesting unrelated actions.

#### Let Tee ask a running Codex session

On macOS, sign in with the hosted Talonic connection. Install Talonic Activity 0.2.3 or later from the Talonic marketplace. Open a fresh session and review the hook in `/hooks`. Refresh Talonic in `/mcp` if the setup check reports an older connection. Keep your interactive Codex session open with the local Codex daemon. Your workspace needs live questions enabled. Check availability first. The first command sends no question. The second listens until you press Control-C and can use Codex credits.

```sh
npx --package @talonic/mcp@latest talonic-mcp --check-tee-questions
npx --package @talonic/mcp@latest talonic-mcp --tee-questions
```

In Talonic, try “Ask my running Inventory session who owns the rollout.” Tee can ask one short factual question and bring back the answer in the same chat. The session may decline. If it is idle, waiting for approval or no longer on that turn, Tee cannot wake it with a question. You can still ask Tee to leave a note separately.

### Hosted MCP

```jsonc
// Any client that takes a remote MCP entry
{ "type": "http", "url": "https://mcp.talonic.com/mcp" }
```

For browser sign-in, omit headers and query parameters. If a client uses a fixed API key, its scopes determine what it can do. A key without `thread:read` and `thread:write` cannot reach your personal agent. The hosted server can offer `talonic_thread_reconnect` in place of the personal agent tools.

Use API keys for a trial or for clients that cannot sign in, such as a local process or a CI job.

### Trying a separate workspace

Use this route only when the person explicitly asks for a new trial. To work with their existing data, connect to the intended workspace instead. The examples create no account.

1. Get permission to create the trial. Use a client that can store credentials privately without displaying the response. Send an empty `POST https://api.talonic.com/v1/auth/trial`. No email or private file is required.
2. Save the one-time `key` directly to a secret store. Keep the response out of terminal output, chat and logs. Proceed only if `status` is `created` and `waitlisted` is false. Check `scopes` before using the key. If access is pending, a limit applies or the outcome is uncertain, stop. Do not create another trial.
3. For an active trial, use the key as a bearer token with the Talonic API or `https://mcp.talonic.com/mcp`. Confirm the available tools. Obtain separate permission before uploading files.
4. Only if the person wants to keep the workspace, ask before sending email with `talonic_claim_workspace`. Confirm the code with `talonic_claim_workspace_verify`.

When trials reach the shared daily limit, the reply says when they resume. Until then, the fictional sample works without a key.

### Alternative: local install with an API key

#### 1. Create a key in an active workspace

A workspace created at sign-up may need approval. While you wait, [check your own exports locally](#compare-two-local-csv-files) or connect to `https://mcp.talonic.com/sample` with fictional data only. Keep private files off the sample server.

1. Sign in at **[app.talonic.com](https://app.talonic.com)** and confirm you have access to the intended workspace.
2. Open **Settings → API Keys** and create a key with the permissions you need.
3. Store the `tlnc_…` value in the client's private configuration. Keep it out of prompts and source control.

> **You don't need an API key for Claude.ai.** The hosted connector uses [OAuth](#claudeai-hosted-connector) — Claude.ai handles auth via PKCE and stores its own short-lived tokens. The API key is only needed for **local-stdio installs** (Claude Desktop, Cursor, Cline, Continue, Cowork) and the API-key URL fallback.

#### 2. Install

Every local client launches the server the same way — a one-line `npx` invocation with your key in the `env` block. No clone, no build:

```jsonc
{
  "command": "npx",
  "args": ["-y", "@talonic/mcp@latest"],
  "env": { "TALONIC_API_KEY": "tlnc_..." }
}
```

**Version pinning.** `@latest` is fine for trying things out. For production and CI, pin a version (e.g. `@talonic/mcp@0.1.52`) so a release can't silently change tool descriptions, validation rules, or response shapes your agent depends on. Bump the pin after reviewing the [CHANGELOG](CHANGELOG.md).

---

## Client setup

### Claude Code with your personal agent

```bash
claude plugin install talonic-agent --marketplace talonicdev/talonic-mcp
```

Inside Claude Code the same works as `/plugin install talonic-agent --marketplace talonicdev/talonic-mcp`. Then run `/mcp`, choose `plugin:talonic-agent:talonic` and sign in with your Talonic account. While you are away from the terminal (`/talonic-agent:away`, back with `/talonic-agent:back`), you can respond to shell, file, notebook and web fetch permission requests in Talonic, Slack or Telegram. Other tools ask locally. For supported requests, the hook sends the tool name, command, path or URL as applicable, working directory and session ID. At the end of a turn, the hook sends the final reply so you can tell Claude what to do next. **Always allow** on a card means that kind of call goes ahead without asking from then on; `/talonic-agent:allowed` lists those rules and takes one back. Only your own press decides a card.


<details>
<summary><strong>Claude Desktop</strong></summary>

Edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "talonic": {
      "command": "npx",
      "args": ["-y", "@talonic/mcp@latest"],
      "env": { "TALONIC_API_KEY": "tlnc_your_key_here" }
    }
  }
}
```

Fully restart Claude Desktop (Cmd+Q on macOS — not just close the window). Talonic appears in the connected-servers list with all thirty-eight public tools.
</details>

<details>
<summary><strong>Cursor</strong></summary>

Edit `~/.cursor/mcp.json` (or Cursor settings → MCP → edit config):

```json
{
  "mcpServers": {
    "talonic": {
      "command": "npx",
      "args": ["-y", "@talonic/mcp@latest"],
      "env": { "TALONIC_API_KEY": "tlnc_your_key_here" }
    }
  }
}
```
</details>

<details>
<summary><strong>Cline (VS Code)</strong></summary>

Open the Cline panel → settings (gear) → MCP Servers → Edit. Add the entry above. Save and restart the panel.
</details>

<details>
<summary><strong>Continue (VS Code / JetBrains)</strong></summary>

Edit `~/.continue/config.json`, add to the `mcpServers` array:

```json
{
  "name": "talonic",
  "command": "npx",
  "args": ["-y", "@talonic/mcp@latest"],
  "env": { "TALONIC_API_KEY": "tlnc_your_key_here" }
}
```
</details>

<details>
<summary><strong>Cowork</strong></summary>

Open Cowork settings → MCP Servers → Add. Use the same shape as Claude Desktop above.
</details>

### Claude.ai (hosted connector)

Claude.ai's "Add custom connector" flow uses a remote MCP URL instead of a local process. We host one at `mcp.talonic.com`. **OAuth is the recommended path** — no API key in the config.

**Recommended — OAuth (no API key):**

1. Open [claude.ai/settings/connectors](https://claude.ai/settings/connectors) → **Add custom connector**.
2. URL: `https://mcp.talonic.com/mcp` (no query string, no headers).
3. Click **Connect** → you're redirected to Talonic → sign in (Google, Microsoft, or SSO).
4. Check the destination, workspace and permissions. If you approve, return to Claude and check the connector status. Your role still limits access.
5. Start a new conversation and check the available tools. If an older connection lacks `apps:decide`, reconnect and review the requested access. Your role must also allow decisions.

The flow uses PKCE (RFC 7636) and dynamic client registration (RFC 7591). Claude.ai stores a 1-hour access token + 30-day refresh token and refreshes automatically. No API key ever touches the connector config or any URL. Revoke by removing the connector or revoking the OAuth client in your Talonic dashboard.

Keep API keys out of connector URLs. URLs may appear in logs and shared settings. If you've already shared a URL containing a key, rotate that key and reconnect with OAuth.

> **Uploading files in Claude.ai?** Use [`talonic_request_upload`](#file-uploads-the-browser-handoff-flow) — see the next section. Dragging a real file straight into the chat does **not** work through hosted connectors (a platform limit, explained below).

---

## File uploads: the browser-handoff flow

This is the most important thing to understand about running Talonic inside a **hosted connector** (Claude.ai web, ChatGPT).

### The constraint

Hosted AI platforms cap the size of a single tool-call argument. On Claude.ai the effective ceiling is **~32 KB of decoded payload (~43 KB of base64)** — measured directly against production. A real PDF is hundreds of KB to several MB, so passing it as base64 `file_data` gets **silently truncated**: the server receives a clean-but-incomplete prefix, the API registers a stub document, and extraction returns `null` fields. The agent never sees the truncation. Separately, the agent's sandbox **cannot upload the bytes out-of-band** either — egress is allowlisted, so a direct `PUT` to storage is blocked.

These are deliberate, structural properties of hosted/sandboxed agent platforms — not a Talonic bug, and not something we can configure away. The same limits apply to ChatGPT connectors and similar surfaces.

### The solution: `talonic_request_upload`

Route the file transfer onto the **user's own browser**, which has neither the tool-call cap nor the egress allowlist:

```
1. Agent calls  talonic_request_upload(filename)
       → { document_id, upload_url: "https://app.talonic.com/u/<token>", expires_at }
2. Agent shows the upload_url to the user.
3. User opens it in a browser tab and drops the file.
4. Agent polls  talonic_get_document(document_id)  until status === "completed".
5. Agent calls  talonic_extract(document_id, schema)  — structured data comes back.
```

Cost to the user: one click. It's the same pattern as a Slack/Stripe "open in browser" link, and it works on every hosted agent. **Verified end-to-end in production Claude.ai.**

> **For the agent:** a user saying "done" or "uploaded" only confirms the *browser-side* upload finished — server-side OCR + processing take another ~10–30 s. Poll `talonic_get_document` until `status` is `"completed"` before calling `talonic_extract`. Calling early returns errors that look like the file is missing. (The tool descriptions enforce this; you generally don't need to prompt for it.)

### When you don't need it

- **Local-stdio installs** (Claude Desktop, Cursor, Cline, Continue, Cowork) have **no tool-call cap**. Drop a file in and the agent passes `file_data` directly — `talonic_request_upload` isn't needed.
- The file is already at a **public URL** → pass `file_url` to `talonic_extract`.
- The file was already uploaded at app.talonic.com → pass its `document_id`.

---

## Connecting sources: the integrations tools

Nine tools connect and work with sources: `talonic_integrations_connectors`, `talonic_integrations_connect`, `talonic_integrations_connect_status`, `talonic_sources_connections`, `talonic_sources_browse`, `talonic_sources_import`, `talonic_sources_imports`, `talonic_sources_sync_now` and `talonic_sources_sync_settings`. They are listed only when the Talonic platform serves `/v1/integrations` to your credential (an API key or OAuth grant with `sources:read`); importing and syncing also need `documents:write`, connecting and changing sync settings `sources:write`.

Connecting works like the upload handoff: `talonic_integrations_connect` returns an `authorize_url`. You open it in a browser while signed in to Talonic, in the same workspace, confirm, and finish the provider's sign-in (Gmail, Google Drive, Outlook, OneDrive, SharePoint, Teams, Notion, HubSpot, Dropbox, Slack, Google Sheets). The agent polls `talonic_integrations_connect_status` until it reports `connected` and then uses the `connection_id`. Personal connections (mailboxes, notes, your own drive) show their content only as the connecting person's access allows.

**No tool for credentials or keys.** Sources that connect with credentials (Amazon S3, Azure Blob Storage, SQL databases, Kendox, Granola, a Slack token, an external upload link) and source ingest keys have no MCP tool: secrets and keys never pass through an agent conversation. Enter them in the Talonic web app, or send them from your own system to `POST /v1/sources/connections/<type>` and `POST /v1/sources/:id/keys`.

---

## Agent decision guide

Pick the right tool before calling — the wrong one returns the wrong data, costs credits, and slows the conversation.

**User has a file**

- Local client (Desktop, Cursor, …), small-to-medium file → `talonic_extract` with `file_data` + `filename`.
- Hosted connector (Claude.ai) → `talonic_request_upload`, then poll, then `talonic_extract` by `document_id`. (See [browser-handoff](#file-uploads-the-browser-handoff-flow).)
- File is at a public URL → `talonic_extract` with `file_url`.
- They want specific fields → pass a `schema` or `schema_id`. They want full text → `talonic_to_markdown`. Both → `talonic_extract` with `include_markdown: true`.

**User is asking about existing documents**

- Conceptual/fuzzy ("any docs about indemnification") → `talonic_search`.
- Value-based ("invoices over 1000 EUR") → `talonic_filter`.
- They reference a `document_id` → `talonic_get_document` (metadata), `talonic_to_markdown` (text), or `talonic_extract` (re-extract with a new schema). Re-using a `document_id` is cheaper than re-uploading.

**Working with schemas**

- One-off → pass the schema inline. Reused across many docs → `talonic_save_schema` once, then `talonic_extract` with `schema_id`. Discover existing → `talonic_list_schemas`.

**Confidence & human review**

- `confidence.overall` < ~0.7 → tell the user the extraction may be unreliable; surface low-confidence fields; confirm before downstream actions.
- Per-field confidence < ~0.7 → mark "needs review"; don't use silently in calculations or external calls.
- Critical fields (amounts, legal terms, names, dates) → confirm with the user even at high confidence.
- Need to cite sources? Pass `include_provenance: true` for per-field page/section/source-text.

**When *not* to call Talonic**

- General-knowledge or chat questions — don't pre-emptively extract.
- The data is already in the conversation from a prior call — reuse it.
- Before a workspace call, check unit prices with `talonic_get_pricing` and available credits with `talonic_get_balance`. Get permission before spending credits.

---

## How it works

```
Agent (Claude Desktop / Cursor / Claude.ai / …)
  │  MCP protocol — stdio (local) or Streamable HTTP (hosted)
  ▼
Talonic MCP server (this package)
  │  HTTPS, Bearer auth (API key or OAuth token)
  ▼
api.talonic.com
```

Each tool call is one HTTP request to the Talonic API. The server handles auth, retries on transient failures (429, 5xx), MIME-type detection, multipart serialisation, and structured error formatting. It is a thin, stateless client — see [Privacy](#privacy).

## Configuration

Set via the `env` block in your MCP client config:

| Variable | Required | Description |
| --- | --- | --- |
| `TALONIC_API_KEY` | for local workspace access | Your Talonic API key. Starts with `tlnc_`. Not needed for Claude.ai OAuth. |
| `TALONIC_BASE_URL` | no | Override the API base URL. Default: `https://api.talonic.com`. |

---

## Troubleshooting

**Only the preview tools appear**

Remove `--sample` from `args` if it is there, set the workspace key in the local client environment and restart the process. A blank value is invalid. To return to the offline sample, remove the variable entirely and add `--sample`.

**Talonic doesn't appear in the connected-servers list.**
Confirm `command` is `npx` and `args` are exactly `["-y", "@talonic/mcp@latest"]`. Sanity check in a terminal: `npx -y @talonic/mcp@latest --version` should print a version.

**`talonic_extract` returns a validation error with no schema.**
By design — the call needs to know which fields to pull. The error hands back a ready-to-paste minimal schema (tailored to your `instructions`) so the retry succeeds immediately. Three ways forward: provide an inline `schema` (full JSON Schema recommended), pass a `schema_id` from `talonic_list_schemas`, or set `auto_schema: true` for open capture — Talonic discovers the fields and returns a suggested schema you can refine.

**Dragging a file into Claude.ai gives empty/`null` fields.**
The hosted-connector tool-call cap (~32 KB) truncated `file_data`. Use [`talonic_request_upload`](#file-uploads-the-browser-handoff-flow) — the browser-handoff flow is the supported path. Local-stdio installs are unaffected.

**`talonic_request_upload` worked but `talonic_extract` errors right after.**
You extracted before processing finished. Poll `talonic_get_document` until `status === "completed"`, then extract. A user's "done" only means the browser upload landed, not that OCR is done.

**`talonic_filter` returns nothing when you expect data.**
Two causes: (1) the field isn't extracted/filterable yet — call `talonic_search` and check `filterable: true`; (2) schema-typing — numeric operators (`gt`, `gte`, `lt`, `lte`, `between`) need the field typed as `number`. A `string` field holding numeric content silently returns zero. Gate on `field.dataType === "number"` (from `talonic_search`) before constructing numeric filters.

**Tool descriptions look stale after an update.**
Some clients cache tool lists. For Claude.ai, remove and re-add the connector. For local clients, restart.

---

## Known limitations (v0.1)

- **`talonic_extract` needs the fields specified.** Pass a `schema` (full JSON Schema recommended) or a `schema_id` — or set `auto_schema: true` for open capture, which discovers the fields and returns a suggested schema. A call giving none of the three returns a validation error that hands back a ready-to-paste minimal schema. If a flat key-type map (`{ vendor_name: "string" }`) yields a "no fields" error, use full JSON Schema:
  ```json
  {
    "type": "object",
    "properties": {
      "vendor_name": { "type": "string", "title": "Vendor Name" },
      "total_amount": { "type": "number", "title": "Total Amount" }
    },
    "required": ["vendor_name", "total_amount"]
  }
  ```
- **Hosted-connector tool-call cap (~32 KB).** Real files can't pass through `file_data` on Claude.ai/ChatGPT — use [`talonic_request_upload`](#file-uploads-the-browser-handoff-flow). Local installs are unaffected.
- **Filter requires `filterable: true` fields.** Call `talonic_search` first; only entries with `filterable: true` are usable on `talonic_filter`.
- **Numeric filter operators need `number`-typed fields.** Numbers stored as strings (currency symbols, locale formatting) silently return zero. Type schema fields appropriately at design time; gate on `dataType` at query time.
- **Check the cost before sending files.** Use `talonic_get_pricing` to estimate usage. Read-only calls can use credits. A missing, null or zero cost in a reply is insufficient to confirm a call was free. For example, `talonic_to_markdown` can ingest a new file without reporting that charge. Check `cost.costCredits` on completed `talonic_extract` calls and `usage.credits_charged` on completed `talonic_ask` calls. Use `talonic_get_usage` for workspace totals by operation.

---

## Develop

```bash
git clone https://github.com/talonicdev/talonic-mcp.git
cd talonic-mcp
npm install
npm run build
npm test
node dist/server.js --version
```

Contributing to docs or adding a tool? Read [`AGENTS.md`](AGENTS.md) and [`docs/architecture/docs-pipeline.md`](docs/architecture/docs-pipeline.md) first — there are two parallel docs surfaces and it's easy to edit the wrong one.

## Privacy

**Offline samples.** Start the local stdio server with `--sample` and without `TALONIC_API_KEY` to use synthetic records. Sample tool calls run locally and send no workspace requests or usage events. Installing the package can require network access. Keep private data out of sample calls.

**Connected workspaces.** Connecting with a workspace key or signing in to the hosted server allows tools to call the Talonic API under your permissions. The hosted service can count connection attempts. Workspaces with work status enabled can report successful calls by workspace, UTC day, client family and connection method.

See [Talonic’s privacy policy](https://talonic.com/privacy) for data processing details. For integration questions, contact `info@talonic.ai`.

## License

MIT © Talonic GmbH

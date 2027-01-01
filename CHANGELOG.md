# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

> Write each change here. When a push to `main` publishes, the workflow bumps the version and promotes this block to `## [<version>] - <date>` itself (`scripts/promote-changelog.mjs`); the changelog lock requires a heading for the package version.

### Added

- `talonic_process_history` reads who decided what in a process, when and why, including an archived process. It is listed with the other process tools and needs the platform release that serves `GET /v1/processes/{id}/history`.
- `talonic_sources_connections` accepts `view: "schedule"` to read only the sync schedule and health of the sources the person may see. It needs the platform release that serves this view. An earlier API version gives an error instead of the full list. Calls without `view` are unchanged.

### Changed

- `talonic_process_sign` and `talonic_process_send_back` accept the revisions from `talonic_process_sign_off` for selected items. They distinguish changed items and prompt for a history check after a lost reply. Deploy the matching process API first.
- `talonic_process_retry` and `talonic_process_retry_item` are marked destructive because mail and calls that go out again cannot be taken back. Clients that ask before destructive tools now ask before a retry.
- The delete, retry and group tools tell the agent what to show the user before the call. Drafting a process is no request to create a group.

### Fixed

- `talonic_process_group` refuses `delete: true` without a `group_id`. With a `name` it created a group before.
- After a server error or a lost answer, the retry tools tell the agent to read the run first. The earlier hint to retry once could send the same mail twice.

## [0.1.186] - 2026-12-30

### Added

- A coding assistant can attach up to five authorized originals to a tracked record with `talonic_thread_work`. Talonic stores the files in Documents and links them to the record. The hosted connector returns a one-time upload command and leaves the handoff pending until the files arrive.

### Changed

- File handoffs return verified document references. Tracking rejects local file paths in record values, and private session briefs remain private.

## [0.1.185] - 2026-12-30

### Changed

- No user-facing changes.

## [0.1.184] - 2026-12-28

### Changed

- The search example follows a document ID into a verified lookup and shows which field matches can drive a filter.
- The local three-way match report lists checks that remain open even when the supplied lines agree. It cannot verify other invoices, credit notes or rejected units.

## [0.1.183] - 2026-12-28

### Changed

- The Codex setup and troubleshooting guides explain how to confirm sign-in, when to retry and what to report if the token exchange fails.

## [0.1.182] - 2026-12-28

### Added

- The npm examples, hosted server homepage, CLI guide and registry resource now link to the same setup instructions for local data checks and the fictional MCP sample.

## [0.1.181] - 2026-12-25

### Changed

- `talonic_get_document`, `talonic_extract` and `talonic_request_upload` return the next step, including how to ask about one file only. Before, a first question could also draw on the starter documents in a new workspace.
- `talonic_get_document` says what to do with a repeated file, a file read as text only and a file that failed. Polling no longer waits for a status that never comes.
- `talonic_ask` says how to limit a question to particular files, and that a conversation does not keep that limit. For one file, the next step names the free text first.
- With no tables visible, `talonic_discover_data` suggests one first task and says which arguments reading a file needs. A connection that cannot add files gets no upload suggestion.
- A refused `talonic_request_upload` says what to do next, for example when a permission or credits are missing.

## [0.1.180] - 2026-12-23

### Added

- Waitlisted agents can check workspace access with `talonic_get_access` and request a notification with `talonic_ask_for_access`. Both use the existing workspace key.

## [0.1.179] - 2026-12-23

### Added

- Look up a column in the fictional sample without opening a record. The schema discovery skill explains how to narrow a search, and the Node example accepts `--fields` to check both tables that contain `IssueId`.

### Changed

- The sample explains when to connect to an existing workspace and when to request a separate trial. It asks for permission, explains how to protect the one-time key and leaves workspace creation to the caller.

## [0.1.178] - 2026-12-23

### Added

- Find visible reference tables and columns with `talonic_discover_data` and `{"view":"tables"}`. Filter names and page through the results without listing source connections or reading rows. The original `{}` call is unchanged.
- The CSV samples now show how to inspect a single file locally with `--inspect-csv left.csv`.

### Fixed

- Hosted samples describe their fictional data and warn against sending private records. They no longer claim the request stayed on your device.

## [0.1.177] - 2026-12-23

### Added

- Open one local CSV in the browser checker to see column names, blanks and repeated values. Save the same JSON report as `--inspect-csv` or add a second file to check a potential join.

### Fixed

- A saved copy of the checker can now open selected CSVs and rules in WebKit. It still works offline.

## [0.1.176] - 2026-12-22

### Added

- Check an order against partial deliveries and one invoice revision with the three-way matching skill, its local Python checker and a worked SQL query. The checker keeps receipt references and shows which differences remain after a correction.

### Fixed

- Keep the three totals in the offline CSV checker legible on phones. Narrow comparisons put each amount beside its label so the final digit no longer wraps on an ordinary five-figure total.

## [0.1.175] - 2026-12-22

### Fixed

- Point new custom app requests to Tee. The catalog tool explains which modes still apply and when a request needs a different path. Existing checks and supported integrations remain available.

## [0.1.174] - 2026-12-22

### Added

- A schema discovery skill for finding visible fields, checking proposed joins and reporting gaps in a reader’s access.

### Changed

- Show how to verify the same fictional work order with Node.js or Python without signing in. Link directly to the guide to building an app with Tee.

## [0.1.173] - 2026-12-22

### Fixed

- Read CSV files with mixed line endings correctly in `--inspect-csv`, `--compare-csv`, the CSV import and the browser checker. Before, a file that used more than one kind of line ending could report missing matches or too few records without an error. Files with one kind of line ending give the same results as before.

## [0.1.172] - 2026-12-22

### Added

- Verify a work order against three linked public records with the Node.js schema discovery example. The Talonic website can run the same read-only check on `/sample` without signing in.

## [0.1.171] - 2026-12-22

### Security

- Update `ws`, `csv-parse` and `cross-spawn` to releases without known advisories. `npm audit` no longer reports them on install.

## [0.1.170] - 2026-12-22

### Added

- Compare two CSV exports in a Node or browser project with the typed `@talonic/mcp/csv` import. It uses the CLI rules and report format. The import and browser have [extra limits on wide files](./examples/replay-check/import.md).
- Follow a job through work orders, approvals and invoices in six fictional examples. Rerun a correction and see which jobs still need review in two views of the same records.

### Changed

- The setup guide explains that a new workspace may need approval and shows how to check files locally while you wait.

## [0.1.169] - 2026-12-22

### Added

- Try the fictional examples over MCP without installing or signing in at `https://mcp.talonic.com/sample`. It is read-only, ignores credentials and never opens a workspace. When the sample is busy, HTTP 429 includes a retry delay and a local option.
- Find the hosted server, as well as the npm package, in the MCP Registry.
- Use the portable `talonic-csv-join` skill to check which records a join would skip or repeat before summing amounts. It needs no workspace connection.
- Read the current task menu, schema guide and CSV join check from the public server homepage, the MCP Registry or `npm view @talonic/mcp quickstarts --json` before connecting a workspace.
- Try seven tasks locally with `talonic-mcp try` or `talonic_explore` on the offline sample. Each result starts with a worked answer, links the evidence and names the next workspace check.
- Follow a work order through three related tables in `examples/schema-discovery`. Inspect the fields, verify one relationship and check access as the intended reader.
- Check join cardinality using the two fictional exports and the SQL statement in `examples/join-check`. The example traces both double counting and missing records.
- Try schema discovery, reconciliation or data quality to see how to continue with your own CSVs without an account.
- Inspect one or two CSV files with `--inspect-csv` before choosing key columns. The offline browser checker accepts both files at once. Save a private JSON report showing the records that a join would drop or repeat. Nothing is uploaded.

## [0.1.168] - 2026-12-22

### Added

- The README walks through one complete invoice check, with the input rows, the command, the report and which invoices to hold.
- The reusable check skill offers to save a finished check in the project, with its rules, a short guide and one line in `AGENTS.md` or `CLAUDE.md`. It asks first.

### Fixed

- Successful tool calls count for every hosted connection. Before, only connections with a personal agent were counted. The count holds no tool names, inputs or results.

## [0.1.167] - 2026-12-21

### Added

- Compare and search source columns named `id` separately from the row UUIDs used for citations. Connected comparisons, saved checks and table searches now require API support for `row_format=nested` on every page. Upgrade the API first. The client rechecks all selected tables after reading the last input.

## [0.1.166] - 2026-12-21

### Added

- Open `dist/talonic-csv.html` from the installed package or build the standalone browser CSV checker with `npm run build:csv`. It shares the CLI's comparison rules and saved recipe format. Use it without a workspace or terminal after download.
- Try a weekly approval check with the packaged CSVs and guide in `examples/replay-check/`. The standalone CLI also exposes the guide and files as `weekly_csv` in `--guide --json`, separately from the six synthetic MCP tasks.

### Fixed

- The offline preview now carries the comparison task into signup for the standard and approvals samples and for `--try talonic_reconcile_records`. The link includes no sample records or workspace details.

## [0.1.165] - 2026-12-20

### Changed

- No user-facing changes.

## [0.1.164] - 2026-12-20

### Changed

- No user-facing changes.

## [0.1.163] - 2026-12-19

### Changed

- No user-facing changes.

## [0.1.162] - 2026-12-19

### Changed

- No user-facing changes.

## [0.1.161] - 2026-12-19

- Group simultaneous completions across Talonic, Slack, Telegram and Teams. Support pinned Away and session-scoped continuation in the Codex and Claude Code plugins at 0.4.8.
- Collect independent replies concurrently and show a verified Codex start or an uncertain handoff on the original card.

## [0.1.160] - 2026-12-19

- Give connected sessions a private project name and ask directly when the person needs to supply an answer or take a step themselves. The Codex and Claude Code plugins are now at 0.4.7.

## [0.1.159] - 2026-12-19

- Inspect six synthetic examples with `npm view @talonic/mcp examples --json` before installation. The index includes source links and checksums.
- Use `--try` to run a synthetic example offline or `--guide --json` to list the CLI and MCP instructions. The container includes the same index.
- The offline server starts with a runnable tool call for clients without resource access. Request `{"view":"tasks"}` from `talonic_explore` for five sample calls. The tool schemas and the `talonic://docs/registry/tasks.json` resource use the active sample’s columns.
- Compare local CSV files by key with `--compare-csv`. Use the separate approval example to see amount differences even when totals agree.

## [0.1.158] - 2026-12-19

- Let the macOS listener pick up new Tee replies as soon as they arrive. Keep periodic checks if notifications are unavailable.

## [0.1.157] - 2026-12-19

- Send your actual Tee reply as Codex input so it stays in the conversation through compaction. Skip the turn if the reply is missing or the session has moved on.

## [0.1.156] - 2026-12-19

- Verify reply access separately in each terminal, show whether the local Tee listener is running and rotate checks across signed-in workspaces.
- Claude Code plugin 0.4.6 keeps the hosted connection settings stable when the plugin version changes. An existing versioned connection may need one final sign-in.

## [0.1.155] - 2026-12-19

- Let new personal replies in Talonic, Slack, Telegram and Teams reach eligible open Codex and Claude Code sessions on macOS. Opt in with `--tee-replies`. Claude Code plugin 0.4.5 adds an optional background hook.

## [0.1.154] - 2026-12-19

- Check the NodeTerm connection and optionally start an idle Codex turn for a new Slack reply to that session’s Talonic card on macOS.

## [0.1.153] - 2026-12-19

- Speed up Claude Code connections and keep-alive checks by deferring workspace lookups until the client needs them.

## [0.1.152] - 2026-12-19

- Give queued instructions more time to reach the next prompt. Keep live replies that arrive with the last in-flight read when a session finishes. Permission deadlines stay unchanged.

## [0.1.151] - 2026-12-19

- Connect before slow workspace reports finish. Keep full tool discovery and permission checks on their regular requests.
- Shorten terminal fallback notices and explain session cards, quiet time and confirmed permissions.

## [0.1.150] - 2026-12-19

- Use “Allow once” for one request across reconnects and simultaneous sessions. If delivery cannot be confirmed, the terminal asks locally.

## [0.1.149] - 2026-12-19

- Recheck expiring connections with Talonic. Share one retry of a dropped access check across windows and keep automatic hooks local when the check times out.
- Stop polling when an assistant disconnects, ignore late approvals and let only an explicit reply continue a Codex turn. Questions use one reply window.
- Codex Agent 0.4.6 and Claude Code 0.4.4 now distinguish a stale window from a sign-in failure.

## [0.1.148] - 2026-12-19

- Keep Codex turn endings compatible with servers that accept only an explicit opt-in for workspace notes.
- Share simultaneous account checks for the same credential. Session and permission hooks check thread access without waiting for unrelated apps or activity reporting.
- Retry a dropped reply read once within the existing wait, without creating a second card. Ignore replies for a different request and explain when a card has expired.
- Route session questions using the same two-minute quiet window as permissions and next steps. Explicit Away mode still takes precedence.
- Ask your personal agent to track any topic across connected sessions. Relevant observations become records you can search, ask about or use in apps. Stop collection at any time and keep the history.

## [0.1.147] - 2026-12-18

- Match permission fields to the tool in Codex Activity 0.2.2 and Claude Code 0.4.2. Unsupported approvals stay local.
- Track Codex patch events without patch text, bound the wait for replies and reserve Codex Stop continuations for explicit replies. Claude Code receives follow-ups as additional context.

## [0.1.146] - 2026-12-18

- Discover classic apps and personal agent screens together. Inspect screen metadata and linked list keys without returning runtime tickets.
- Find editable lists, page through visible rows, save versioned changes and inspect row history using the caller’s permissions.

## [0.1.145] - 2026-12-18

- Added Talonic icons to MCP and Codex plugin metadata and clarified the browser return, cancellation and reconnect steps for supported assistants.

## [0.1.144] - 2026-12-17

### Changed

- No user-facing changes.

## [0.1.143] - 2026-12-17

### Changed

- No user-facing changes.

## [0.1.142] - 2026-12-17

### Changed

- No user-facing changes.

## [0.1.141] - 2026-12-17

### Changed

- No user-facing changes.

## [0.1.140] - 2026-12-17

### Changed

- No user-facing changes.

## [0.1.139] - 2026-12-16

### Changed

- No user-facing changes.

## [0.1.138] - 2026-12-16

### Added

- **Governed growth reads** (Talonic-internal, probe-gated with the other growth tools): `talonic_growth_recent_signups`, `talonic_growth_signup_dropoffs`, `talonic_growth_product_use`, `talonic_growth_website_days`, `talonic_growth_free_tool_days`, `talonic_growth_signup_clicks`, `talonic_growth_revenue`, `talonic_growth_commercial_changes`, `talonic_growth_data_health`, `talonic_growth_exceptions` (what needs attention, and what could not be judged), `talonic_growth_brief` and `talonic_growth_experiments`. Until the platform serves a route, its tool answers `{ available: false }` instead of an error.

### Changed

- Growth tools over the newer platform reads say when their data is still being prepared, and give the platform's reason when access is refused.

## [0.1.137] - 2026-12-16

### Changed

- The keyless sample now says how to continue with your own data. `talonic_explore` returns `own_data`: sign in at `mcp.talonic.com` with an existing account, or the sign-up link for a new one. The server instructions point there instead of asking for an API key and a restart.

## [0.1.136] - 2026-12-16

### Added

- Read your own assistant sessions separately with `talonic_thread_work_read` and `sessions: true`. Assistants without native IDs can reuse the ID returned when they start reporting.

## [0.1.135] - 2026-12-16

### Added

- Read a stored schema result with `talonic_get_extraction` and `request_id`. Extraction responses accept per-field confidence basis and result links. Busy requests and temporary key-store failures keep the original retry key and show the retry delay.

### Fixed

- Strict MCP clients can poll `talonic_get_document` through extraction and completion with document metadata, links and SDK response headers.

## [0.1.134] - 2026-12-16

### Added

- Try a synthetic invoice with offsetting approval differences via `--check-approvals` or the offline MCP server with `--sample-approvals`. Saved recipes preserve the selected sample.

## [0.1.133] - 2026-12-16

### Changed

- No user-facing changes.

## [0.1.132] - 2026-12-15

### Changed

- No user-facing changes.

## [0.1.131] - 2026-12-15

### Added

- `talonic_workspace_readiness`: where the workspace stands on its way to a first result (`GET /v1/workspace/readiness`): documents by status, values bound, data sets by standing and what waits and why, apps grouped by what they read, and the time to the first app row against its budget. Listed once the route answers for the connection (probe on the route itself).

## [0.1.130] - 2026-12-15

- **Growth journey tools** (Talonic-internal, probe-gated with the other growth tools): `talonic_growth_signup_attempts`, `talonic_growth_dropoffs`, `talonic_growth_lifecycle_dropoffs`, `talonic_growth_cohorts`, `talonic_growth_engagement`, `talonic_growth_changes`, `talonic_growth_people`, `talonic_growth_workspace` over the new `/v1/growth/*` reads: signup attempts and where they stop, drop-offs after an account exists, weekly cohorts, DAU/WAU/MAU and stickiness, what changed week over week, and one person or workspace. On a deployment without these routes yet they answer "not available on this Talonic deployment yet" instead of an error. Absent from the public docs by design.

## [0.1.129] - 2026-12-15

### Fixed

- Extraction now sends requested field evidence and caller retry keys to the API. The connector bundles @talonic/node 0.1.25 from the SDK GitHub release.

## [0.1.128] - 2026-12-15

### Changed

- No user-facing changes.

## [0.1.127] - 2026-12-15

- Explore a synthetic registry offline over stdio when TALONIC_API_KEY is absent. Search and trace linked records with evidence. Authenticated tools remain separate. Add investigation and reusable-check skills for Claude Code and Codex.

## [0.1.126] - 2026-12-15

- Talonic Agent 0.4.0 for Codex and Copilot. Codex setup includes sign-in. Automatic Codex activity moves to the optional Talonic Activity plugin so disconnected sessions can run quietly.

## [0.1.125] - 2026-12-14

- **Keep a trial workspace.** `talonic_claim_workspace` and `talonic_claim_workspace_verify`: an agent that started a free trial workspace for itself (`POST /v1/auth/trial`) lets the person keep it with their email and the six-digit code mailed to them.

## [0.1.124] - 2026-12-14

### Changed

- No user-facing changes.

## [0.1.123] - 2026-12-14

### Changed

- No user-facing changes.

## [0.1.122] - 2026-12-14

- Talonic Agent 0.3.1 reports its version for personal connection checks. Persistent clients also report the assistant release when available. Claude reconnect guidance links to Connectors.

## [0.1.121] - 2026-12-14

- Claude Code plugin 0.3.0 records successful edit and turn-end timestamps for matching project sessions. No file names, commands, prompts or output are included in observations. Update the plugin to enable the new hooks.
- Person and team reads include visible assistant requests even when project status is unknown.

## [0.1.120] - 2026-12-14

### Added

- When work tracking is enabled, connected assistants with thread access record private daily counts of successful Talonic tool calls. Ask for your own activity with `talonic_thread_work_read` and `activity: true`. Counts exclude project tracking operations and contain no browser pages, prompts, tool inputs or outputs.

## [0.1.119] - 2026-12-14

### Added

- `talonic_thread_connections` shows recent assistant requests and their outcomes within the workspace's sharing rules.
- Assistants can report shared projects as active when work starts and update them when blocked or finished. Session-only projects stay visible to their owner until a report is shared.

### Fixed

- Client names in non-Latin scripts survive HTTP header encoding.

## [0.1.118] - 2026-12-13

### Added

- `talonic_thread_work`, `talonic_thread_work_session`, `talonic_thread_work_read`: an assistant keeps the status of the person's projects current for their workspace, is given the workspace's standards for the project, and reads where colleagues' work stands.
- `talonic_my_data_work_status`: owners and admins read or set whether their workspace keeps project status.
- The talonic-agent plugin for Claude Code notes the project being worked on with each message and tells the person once that their projects are kept track of.

## [0.1.117] - 2026-12-13

### Fixed

- `talonic_thread_send_files` hands in files of any size up to 25 MB from the hosted connector. Given a `path` it cannot read, it now returns one upload command for the assistant to run on the person's machine, where it used to answer "path works only in a local install" and leave only inline base64, which a tool call cannot carry for a real document.

## [0.1.116] - 2026-12-12

### Changed

- No user-facing changes.

## [0.1.115] - 2026-12-09

### Changed

- No user-facing changes.

## [0.1.114] - 2026-12-09

### Fixed

- **The Claude Code plugin installs beside the prospect-pages plugin.** Its marketplace was also named `talonic`, so `claude plugin install talonic-agent --marketplace talonicdev/talonic-mcp` refused to add it; it is now `talonic-mcp`.

## [0.1.113] - 2026-12-08

### Added

- **Claude Code asks you in your Talonic thread.** New tools `talonic_thread_permission` (behind Claude Code's permission hook), `talonic_thread_ask_me`, `talonic_thread_decision`, `talonic_thread_away`, `talonic_thread_decision_rules` and `talonic_thread_revoke_rule`. While the person is away from the terminal, permission requests and questions come to their thread as cards with buttons (web, Slack, Telegram); only their press decides. "Always allow" sets a standing rule, so they are asked less over time. A long wait writes a keep-alive into the call's own stream.
- **The `talonic-agent` Claude Code plugin** (`claude plugin install talonic-agent --marketplace talonicdev/talonic-mcp`): the hosted server, the permission hook, and `/talonic-agent:away`, `/talonic-agent:back`, `/talonic-agent:allowed`.

## [0.1.112] - 2026-12-05

### Added

- **A connection made before the personal agent now says so.** An OAuth grant without `thread:read` used to list no thread tools and no reason. It now lists `talonic_thread_reconnect`, whose description tells the person to reconnect Talonic once. Calling it (or any `talonic_thread_*` tool) on such a grant answers HTTP 403 with `WWW-Authenticate: Bearer error="insufficient_scope"` naming the connector's full scope set, so a client that supports step-up authorization re-consents by itself.

## [0.1.111] - 2026-12-05

### Added

- **`talonic_thread_open_asks`**: lists what colleagues sent the person through their agents that still waits for them (requests, tasks, messages), soonest due first, over the platform's new `GET /v1/thread/asks`. Read without an agent turn, so "what should I work on" answers at once.

## [0.1.110] - 2026-12-05

### Changed

- **The hosted connector reaches the personal agent.** It now also requests `thread:read` and `thread:write`, so an OAuth session passes the thread probe and lists the `talonic_thread_*` tools. The platform caps both by the signed-in person's live permissions. Connections made before this release keep their old grant until they reconnect.

## [0.1.109] - 2026-12-03

### Added

- Four `talonic_process_*` tools for the Process Plane: `talonic_process_publish_approval` (where a change stands before it goes live), `talonic_process_decide_change` (approve or turn down the waiting change, as one of its approvers), `talonic_process_hand_in_places` (where the user hands documents in and what each place asks) and `talonic_process_copy` (a process as a new draft). Handing a file in stays on the app's Hand in page.
- The pinned public API spec (`scripts/openapi-routes.pinned.json`) is updated from production.

## [0.1.108] - 2026-11-30

### Added

- **Collections configuration and automatic sorting.** Nine probe-gated `talonic_collections_*` tools, listed when `GET /v1/collections/config` answers for the connection: `talonic_collections_get_config`, `talonic_collections_propose` (a first draft from the workspace's own documents; saves nothing) and `talonic_collections_apply_config` (previews by default: every problem at once, what would be created, changed and removed, and how many documents each limit hides from how many people; `dry_run: false` saves, `prune` removes keyed collections the document does not name), `talonic_collections_explain_document` (why a document sits where it does), `talonic_collections_set_labels`, `talonic_collections_move_document`, `talonic_collections_set_parties`, and `talonic_collections_list_directory` / `talonic_collections_save_directory` (who is who, and corrections). Apply and directory corrections carry `destructiveHint`. Needs the platform release with the collections tree.

### Changed

- **Route guard covers route-bound tools.** `scripts/check-routes.mjs` now also reads `route: "VERB /v1/…"` rows (tool groups and route-tool families), which it skipped before; every existing one is in the spec.

## [0.1.107] - 2026-11-26

### Added

- **Author Specs.** Six `talonic_spec_*` tools over the new `/v1/specs` authoring routes: `talonic_spec_create` (from a document, a Spec JSON export or a schema), `talonic_spec_edit` (read, replace under its revision, rename), `talonic_spec_check`, `talonic_spec_test` (a preview run on samples that is never delivered), `talonic_spec_publish` and `talonic_spec_rollback` (with a `preview` diff). Publish and rollback carry `destructiveHint`. Listed only when the platform serves `GET /v1/specs/authoring` to the credential; the platform checks `specs:*` scopes and the person's Spec editor permissions on every call.
- **Connect and work with sources.** Nine integrations tools over the platform's `/v1/integrations` and `/v1/sources` routes: `talonic_integrations_connectors`, `talonic_integrations_connect` (a browser handoff: returns the `authorize_url` the person opens while signed in to Talonic, with the authorization id and expiry), `talonic_integrations_connect_status`, `talonic_sources_connections`, `talonic_sources_browse`, `talonic_sources_import`, `talonic_sources_imports`, `talonic_sources_sync_now` and `talonic_sources_sync_settings` (read, or change the interval and scope). Listed only where the platform serves `GET /v1/integrations/connectors` to the credential. The hosted connector now requests `sources:read`, `sources:write` and `documents:write`. No tool takes credentials or mints an ingest key: secrets and keys never pass through an agent conversation.
- **Workspace operations: Spec runs, ingest, document organising, collections, saved filters, document types.** Sixty probe-gated tools in seven families, each family listed only when a read of it answers for the connection. `talonic_pipeline_*` (add documents to a Spec run, start, retry failures, rebuild the review queue, field states, value history, assembled groups and their base document, business-rule holds and a one-run override, reconciliation cases and their export), `talonic_ingest_*` (processing queue, duplicate files, skipped duplicates and processing one anyway, optional ingest steps), `talonic_documents_*` (tags on one or up to 1000 documents, facets, batch ids from rows or CSV text, the readable-name rule: draft, try, save, coverage, apply to all), `talonic_collections_*` (collections, rules, hand-added documents, assignments), `talonic_saved_filters_*` and `talonic_document_types_*` (types and the proposals waiting for a decision). Deletes, removals, tag replacement, the readable-name rule and its backfill, review-queue rebuild and assembly rerun carry `destructiveHint`. The hosted server now also advertises `runs:read`, `runs:write`, `reviews:write`, `documents:write`, `workspace:read` and `workspace:write`.
- **Workspace administration.** Thirty probe-gated tools in three groups. `talonic_team_*` (12, listed when the caller may manage the team): members, people waiting to join (approve, decline), invitations, a member's current access, custom roles, groups, and access changes in two steps (`talonic_team_propose_access_change` shows the before and after and changes nothing; `talonic_team_confirm_access_change`, marked destructive, makes it), plus recent access activity. `talonic_records_*` (12, listed when the caller holds the data permission): retention policies, documents waiting for a disposition decision, legal holds (place, add documents), the audit log and its verification, erasure requests (open and read; nothing is erased) and storage usage. `talonic_workspace_*` (6, any member): billing snapshot, the buy-credits and payment-portal links for a person to open, a support ticket with its reference, and the scheduled workspace deletion (read, cancel). Releasing holds, approving dispositions, approving or executing erasure, workspace exports, scheduling deletion, direct role edits and member removal stay in the web app.
- **App workflow tools** (`src/tools/app-workflows.ts`), listed per app only where its probe answers 200: Receivables (`talonic_ar_*`: cockpit, cash-application and bill-ready previews, the apply tools that record them, TMW mapping), Spend Audit (`talonic_spend_audit_*`: the audit, options, assumptions, to-dos, publish / read / revoke the share link), business objects (`talonic_objects_recent`, `talonic_objects_by_type`, `talonic_object_get`, `talonic_object_record_decision`), Payables Desk (`talonic_payables_desk_*`), workbook capture (`talonic_workbook_*`), record-set grid pages and cell provenance, and the missing parts of Accounts Payable, Compliance, Money Found, Price Baseline, Contract Check and Chart Extraction. Previews are read-only tools of their own; recording, saving and publishing are separate write tools.
- **Build and inspect a process in full.** Sixteen more `talonic_process_*` tools over further `/v1/processes` routes: `talonic_process_details` (rename, folder, tags), `talonic_process_export`, `talonic_process_resources`, `talonic_process_extract_pipeline`, `talonic_process_try`, `talonic_process_form_preview`, `talonic_process_examples` (list, keep, remove), `talonic_process_evaluate`, `talonic_process_scripts`, `talonic_process_script_draft`, `talonic_process_script_test`, `talonic_process_script_approve`, `talonic_process_sign_off`, `talonic_process_retry_item`, `talonic_process_group` (create, change, members, delete), `talonic_process_build_lookup_data`. Script approval and groups carry `destructiveHint`. The hosted connector now also requests `processes:read` and `processes:write`, the scopes the newer process routes take.
- **Data product tools.** Fourteen probe-gated `talonic_data_product_*` tools: replace a shared data product's definition (409 `revision_conflict` when it changed since you read it), list, add and remove the runs a product reads, list the fields where runs disagree per document, get a suggested value per disagreeing field with confidence and a short reason (writes nothing), decide one field or every field only one run filled, issue and re-issue row IDs, and read or set sequence counters. Adding or removing runs, issuing IDs and setting counters need an Admin of the workspace. Listed only when `GET /v1/data-products` answers for the credential.
- **Data policy tools.** Four probe-gated `talonic_data_policy_*` tools: check, preview on one record set, publish (409 `revision_conflict`, 400 `POLICY_SCRIPT_SYNTAX_ERROR`) and run a policy on a completed structuring run. All need an Admin of the workspace. Listed only when `GET /v1/data-policies` answers for the credential.
- **Workspace data catalog and suggestions.** Nine probe-gated tools: `talonic_catalog_list`, `talonic_catalog_get` and `talonic_catalog_rows` (rows with their source documents, filtered by `where`, with a `withheld` count), and `talonic_suggestion_*` to list and answer questions about the workspace's data and to decide suggested field mappings and matches between tables. Listed only when `GET /v1/catalog` answers for the credential.
- **Schema review and link keys.** Probe-gated `talonic_schema_review_queue`, `talonic_schema_review_approve`, `talonic_schema_review_reject` (the decision records who and when) and `talonic_link_key_set` (needs an Admin of the workspace; turning a key on links existing documents in the background). Listed only when `GET /v1/schema-graph/review-queue` answers for the credential.
- **OAuth scopes for these tools.** The hosted server also advertises `products:read`, `products:write`, `specs:read`, `specs:write`, `runs:write`, `records:read`, `records:write`, `reviews:read` and `reviews:write`; the platform's OAuth scope list must contain them before a release that advertises them.
- **Review and cases tools (listed only where the credential reaches them).** Twenty `talonic_review_*` tools: list, claim a batch for the person behind the credential, keep or release claims, claim one item, inspect the evidence and the cited page, compare a document with its reference values, resolve, propose a correction, recommend, the decision log as the receipt, review progress, notes; plus bulk approval, comparing sources and choosing the value to keep, benchmark lists and field accuracy, and deciding flagged values. Eleven `talonic_cases_*` tools: list and read cases with the quoted passage behind every link, rename or resolve, the case story, references to decide and their resolve / reject, referenced documents not uploaded, a document's neighbours, and case templates. Decision writes send a derived `Idempotency-Key`, so retrying the same call never applies it twice; every write accepts `idempotency_key`. Probes: `GET /v1/field-reviews/summary` and `GET /v1/relation-claims/cases?limit=1`. The hosted server's `scopes_supported` is unchanged; requesting the catalog scopes these tools name (`reviews:*`, `cases:*`) is a follow-up coordinated with the platform's scope catalog.
- **Your own thread, turns and data.** Twelve `talonic_thread_*` tools over `/v1/thread`: read the thread and its events by cursor, send a message (with an optional retry key; waits briefly for the answer), hand in files, decide a held action, list and approve or decline prepared drafts (an email, a process start, a share; each decision names the version shown and never runs twice), read, decide and close screens, and check a stated figure. `talonic_agent_get_turn`, `talonic_agent_confirm_turn` and `talonic_agent_home_page` read and decide the person's own paused agent steps and home page. Five `talonic_my_data_*` tools read what the person brought in and who sees it, share or stop sharing a source or items, and list and decide field requests. Every call acts as the person the key or token belongs to; each group is listed only when its probe passes for that person.
- **One reference page per tool.** Every customer-facing tool in the groups above has a generated page at `talonic.com/docs/mcp/tools/<name>` and a line on Tools by task, in seven new tasks (connect sources, organise documents, author a Spec, data products and policies, your thread, team and records administration, plus app workflows under Apps). Talonic-internal tools and the app workflow tools that extend Accounts Payable and Price Baseline stay out of the MCP docs.

## [0.1.106] - 2026-11-25

### Changed

- No user-facing changes.

## [0.1.105] - 2026-11-25

### Changed

- No user-facing changes.

## [0.1.104] - 2026-11-25

### Fixed

- **Contract parties tools work again.** 0.1.103 sent seven route strings the platform no longer serves; `GET /v1/parties/issues` and `GET /v1/parties/contracts` fell into `GET /v1/parties/:id` and came back as "party not found". The tools now use the current routes, where a contract is a data-product row (`product_id` + `row_id`):
  - `talonic_parties_issues` lists the parties needing attention (`GET /v1/parties?attention=true`). The `code` filter is gone (the API has none); each party's issues come with `talonic_parties_party`.
  - `talonic_parties_contract` takes `product_id` + `row_id` (was `contract_id`) and reads `GET /v1/parties/rows/:productId/:rowId`.
  - `talonic_parties_contracts` now lists one party's contracts (`party_id`, paged; `GET /v1/parties/:id/contracts`). The workspace-wide contract list has no API equivalent: use `talonic_parties_issues` / `talonic_parties_search` and open contracts from a party.
  - `talonic_parties_set_role` adds a role with `product_id` + `row_id` (was `contract_id`; `POST /v1/parties/rows/:productId/:rowId/roles`). The change branch (`role_id`, `PATCH /v1/parties/roles/:roleId`) is unchanged. Role `our_party` is accepted.
  - `talonic_parties_confirm` confirms the role ids it is given (`role_ids[]`, one `PATCH` each, per-id results). The bulk confirm by `min_confidence` has no API equivalent and is gone.
  - `talonic_parties_read` reads one contract's documents (`product_id` + `row_id`; `POST …/read`) and waits on that row until the read is `done` or `failed`; `status: true` without a contract reports the workspace's read queue. The bulk queue (`contract_ids`, `only_unread`, `force`, `dry_run`) has no API equivalent; refilling every contract from the data is the new `talonic_parties_sync`.

### Added

- `talonic_parties_documents`, `talonic_parties_history` (a party's documents and history, paged), `talonic_parties_names` (aliases and former names: add, confirm / reject, remove), `talonic_parties_directory_link` (link to or unlink from the CRM directory), `talonic_parties_address_choice` (CRM or contract address for letters), `talonic_parties_sync` (refill from the data products, optional wait). `talonic_parties_party` takes `overview` and `product_id`; `talonic_parties_search` takes `scope`, `product_id` and `offset`. Eighteen parties tools in all, still listed only where the Parties app is on.
- `talonic_find_data` takes `account` (one portfolio company, by name or alias) and `concepts[]`, matching the platform's `find_data`; a test holds the tool's parameters to the platform's schema.
- Rendered docs pages for the 21 `talonic_process_*` tools (nav under Tools); before, they existed only in the unrendered `docs/sections.json`.
- **MCP docs reorganised** (`@talonic/mcp/content`, rendered at talonic.com/docs/mcp): an overview of what an agent can do; one Connect page with a section per client (Claude.ai and Claude Desktop, ChatGPT, Claude Code, Cursor, Cline, Continue, Cowork; `MCP_CLIENTS` is exported so the site can show them as tabs); Tools by task; Files and uploads; four recipes (set up a workspace end to end, process an inbox, audit invoices, answer a contract question); Run Talonic tasks from your own agent; Troubleshooting and Limits. Every old page slug still resolves. `MCP_PATHS` is exported with the intended URL of every section.
- **Generated tool reference.** One page per public tool (the 40 listed in every session and the 21 process tools), rendered from a real `tools/list` snapshot (`npm run docs:gen`) plus hand-written copy in `src/content/tool-pages.ts`; app-gated and internal tools are never listed. `docs/sections.json` is now generated from the rendered sections too.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **CI refuses a tool whose route is not in the public API.** `npm run check:routes` checks every `/v1/...` route string in `src/tools/**` against the live spec (`api.talonic.com/v1/docs/openapi.json`, pinned fallback), verb included, and refuses a literal in a uuid path slot; `tests/tools/route-branches.test.ts` calls every tool and every argument-picked branch. Known gaps are listed with a reason in `scripts/route-gaps.json`.
- `tests/content/tool-sections.test.ts` fails when a tool is documented only in `docs/sections.json`.
- Tool counts in `AGENTS.md` and `STATUS.md` are generated from `tools/list` (`scripts/tool-inventory.mjs`) and test-locked; public, optional (app-gated) and internal groups are counted apart.
- The changelog lock requires a `## [x.y.z]` heading for the package version; the publish workflow promotes `[Unreleased]` when it bumps.
- Tool and docs text for `talonic_find_data`, the parties tools and `talonic_process_create` no longer describes internal mechanics.

## [0.1.103] - 2026-11-24

### Added

- **Build, check, publish and set up a process.** Fifteen more `talonic_process_*` tools over the new `/v1/processes` routes: `talonic_process_create` (a draft from a description or an n8n workflow), `talonic_process_change` (an instruction in plain words; a change that reduces governance returns `needs_confirmation` and saves nothing until the user agreed), `talonic_process_get`, `talonic_process_check`, `talonic_process_test_run`, `talonic_process_publish`, `talonic_process_versions`, `talonic_process_rollback`, `talonic_process_delete`, `talonic_process_item`, `talonic_process_retry`, `talonic_process_send_back`, `talonic_process_setup` (people, mailboxes, secret names, look-up data), `talonic_process_mailbox_ownership`, `talonic_process_address`. Publish, rollback, delete and address carry `destructiveHint`. No tool stores or reads a secret's value, and connecting a mailbox stays in the web app.
- **Apps toolset: build, run and review an app.** Twenty-five tools over `/v1/apps/*`, `/v1/runs/*` and `/v1/reviews/*`, listed when the credential can read the workspace's apps: `talonic_create_app`, `talonic_get_app`, `talonic_get_app_logic`, `talonic_get_app_fields`, `talonic_save_app_draft`, `talonic_interpret_app_rules`, `talonic_propose_app_edit`, `talonic_apply_app_edit`, `talonic_list_app_versions`, `talonic_publish_app`, `talonic_enable_app`, `talonic_disable_app`, `talonic_get_app_acceptance`, `talonic_save_app_acceptance`, `talonic_check_app_acceptance`, `talonic_run_app`, `talonic_list_app_runs`, `talonic_get_app_run`, `talonic_get_run_record`, `talonic_get_run_verdicts`, `talonic_list_app_reviews`, `talonic_raise_app_review`, `talonic_resolve_app_review`, `talonic_interview_app_review`, `talonic_list_app_precedents`. Ported from the 2026-08 `feat/apps-toolset` branch and re-checked against the current routes: app ids are UUIDs, `autonomous` is a mode, lists page by `offset`, review feedback uses `partial`, run options travel in the body.
- **Drive a rule-finding round from outside.** Six `talonic_mining_*` tools for autonomous apps: list, read and start rounds, list a claimed round's tools, call one (busy rounds retried, long calls polled), and read a call that outlived the wait. The round is claimed, kept and closed with the existing decision-task tools, which a workspace with an autonomous app now also lists. The three driver tools need the `decide` access the decision-task tools need.

- **Probe-gated tool groups** (`src/tools/_groups.ts`), each listed only when its probe passes for the connection, each with a docs page under "App and Admin Tools":
  - Documents, extractions, jobs and schemas (14): `talonic_list_documents`, `talonic_reextract_document`, `talonic_delete_document`, `talonic_list_extractions`, `talonic_get_extraction`, `talonic_get_extraction_data`, `talonic_correct_extraction`, `talonic_list_jobs`, `talonic_get_job`, `talonic_get_job_results`, `talonic_create_job` (refuses a whole-workspace job unless `all_documents: true`), `talonic_cancel_job`, `talonic_update_schema`, `talonic_delete_schema`. Deletes and the schema replace carry `destructiveHint`.
  - `talonic_list_events` over `GET /v1/events` (`after` / `since` / `next_cursor`).
  - `talonic_aggregate_catalog` and `talonic_aggregate` over `/v1/aggregate` (supersedes PR #57: probes the catalog GET instead of taking the one-in-flight POST slot; refuses offset-less timestamps, inverted windows and bad or repeated query ids before calling).
  - Workspace administration (11): API keys list / create / revoke, account snapshot, webhooks list / get / create / update / delete, webhook event types, buy-credits link.
  - Contract Desk (16) and Transport Folders (13): work lists, evidence, decide / undo, assign / confirm and their withdrawals, the load's document set as an embedded PDF (up to 8 MB).
  - Compliance (39), Money Found (5), Customs declaration (3).

## [0.1.102] - 2026-11-22

### Added

- `talonic_process_list`, `talonic_process_run`, `talonic_process_status`, `talonic_process_runs`, `talonic_process_waiting_for_me`, `talonic_process_sign`: the Process Plane over `/v1/processes` (list processes, start one for an item by field names and get its reply, where runs stand, what waits for the caller, sign a step). Listed only when the caller holds the Process Plane view permission; the platform checks run and sign permissions and assignment on every call.

## [0.1.101] - 2026-11-21

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Cards in the Ink design.** Ink's palette and type (`--void-*` tokens from the platform's `ink/restructure`: accent #512DA8 / #C9B6F5, neutral surfaces, quieter dividers and chips) replace the generic indigo/grey for all ten cards, in light and dark. The answer card renders its markdown as prose (bold, lists, code, https links, tables, escape-first so model text can never become markup), drops the boxed raw-markdown block, the ask/conversation ids and the token count, shows a "Verified" style verdict, numbered sources, and one quiet meta line (credits · queries · seconds).

## [0.1.100] - 2026-11-21

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Questions steer to `talonic_ask` at the moment the model reaches for SQL.** Results of `query_data`, `describe_data`, `workspace_overview` and `plan_fields` via `talonic_invoke_agent_tool` carry one extra content item (`structuredContent.next_step`) saying that `talonic_ask` does the same work server-side in one cited call. An unknown-field refusal (the model guessed a `field_key`, as in the 2026-11-20 claude.ai session) adds that `talonic_ask` resolves field names itself. `content[0]` stays parseable JSON.

## [0.1.99] - 2026-11-21

### Security

- Runtime dependencies patched (`npm audit --omit=dev`: 9 advisories → 0, one critical). Minimum versions raised to `@modelcontextprotocol/sdk` ^1.32.2 and `zod` ^4.6.7 so installs never resolve the vulnerable ranges; transitive fixes (`proxy-addr`, `body-parser`, `fast-uri`, `hono`, `qs`, …) come through the lockfile. Dev-only `vitest` advisories need a major upgrade and stay open.

### Fixed

- The repo no longer tracks a `node_modules` symlink committed by mistake in 0.1.96; `.gitignore` ignores the path whether it is a directory or a link.

## [0.1.98] - 2026-11-21

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Questions go to `talonic_ask`.** In claude.ai the model answered a simple question by exploring the workspace itself: accounts, the field registry (13,000+ mostly one-off candidate fields), specs, schemas, `workspace_overview`, then a chain of `query_data` SQL attempts, about 20 calls and over a minute. `talonic_ask` runs that same toolset server-side and returns one cited answer, but the model skipped it because it costs credits and the SQL route is free. The server instructions and `talonic_ask` now name it the default for any question about document contents; `talonic_invoke_agent_tool`, `talonic_list_agent_tools`, `talonic_list_fields`, `talonic_list_specs`, `talonic_list_schemas` and `talonic_list_accounts` say they are not a warm-up for answering one. `talonic_list_fields` tells the model to pass `maturity: core|proven`.
- **Readable tool titles.** Claude shows each call as "Talonic: <title>"; titles drop the repeated "Talonic" and internal wording ("Invoke Platform Agent Tool" → "Query workspace data", "Poll a Spec run" → "Check run progress", …).
- **Cards show the spinning Talonic mark while loading** (Ink's mark and loop; still under `prefers-reduced-motion`).

## [0.1.97] - 2026-11-20

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Inline cards only for answers.** Once cards rendered in Claude (0.1.96), every tool call drew one, so a single question filled the chat with 20+ full-height cards of field lists, specs, schemas and raw SQL rows. Only ten tools now declare a card: `talonic_extract`, `talonic_ask`, `talonic_get_answer`, `talonic_get_run_results`, `talonic_request_upload`, `talonic_get_balance`, `talonic_get_usage`, `talonic_get_pricing`, `talonic_save_schema`, `talonic_create_account`. Lookups the model makes for itself show only the collapsed tool-call row. The run-results card shows 12 rows and 6 columns at most.

## [0.1.96] - 2026-11-20

### Added

- `talonic_list_apps`: the workspace's apps with id, description, mode and enabled state; supplies the `app_id` the decision-task tools need (no tool returned it before).
- `talonic_get_schema`: one saved schema's field definition. It was only in the `talonic://schemas` resource, which claude.ai never shows the model.

### Fixed

- **Cards render in Claude.** Every widget declared `_meta.ui.domain: "https://talonic.com"`; Claude validates that value against `{sha256(connector URL)[:32]}.claudemcpcontent.com` and showed "There was a problem displaying content from Talonic" instead of the card. The field is gone (ChatGPT keeps `openai/widgetDomain`). Widgets now also speak the MCP Apps protocol: `ui/initialize` → `ui/notifications/initialized`, render on `ui/notifications/tool-result` (structuredContent, or JSON text as fallback), report height via `ui/notifications/size-changed`, follow the host theme from `hostContext`, show tool errors instead of a blank card, and answer host requests. Locked by `tests/widgets/render/mcp-apps-host.test.ts`.
- **Actionable tool errors.** A raw-fetch API failure came back as `Unexpected error: Talonic API error: HTTP 402 {json}`. Errors now keep their status and end with a "Next step" line (reconnect, top up credits, missing permission, look the id up again, retry once); timeouts and network failures say so.
- **App tools no longer vanish mid-session.** One generic per-token probe cache replaces ten copies: a timeout, network error, 5xx or 429 reuses the last known answer and is not cached, instead of dropping a whole app's tools for five minutes.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Agent-task (5) and decision-task (7) tools are listed on the hosted server only where the workspace uses them** (an Agent task exists / an External-mode app exists). A normal claude.ai user now sees 28 tools (was 38) and a 71 KB `tools/list` (was 99 KB). Local installs keep them by default (`includeAgentTaskTools`, `includeDecisionTaskTools`).
- Server instructions open with a which-tool-for-which-question table and only describe flows whose tools are registered.
- `talonic_list_agent_tools` no longer offers `find_data` (it has its own tool).
- Tool results are compact JSON, capped at 100,000 characters with a note to page or filter.
- UUID arguments emit `format: "uuid"` instead of zod's inlined regex.
- Every argument of every tool has a description (39 were missing). Internal vocabulary (rail, materialize, planes, resolution band, Sources-IAM) and one customer's ERP vocabulary in `talonic_contracts_processes` replaced by plain descriptions.

## [0.1.95] - 2026-11-17

### Added

- `talonic_portfolio_companies`, `talonic_portfolio_company`, `talonic_portfolio_conflicts`, `talonic_portfolio_refresh`: the Portfolio app (KPI table per portfolio company and the conflicts between its documents), listed when the workspace has the app.
- **Row-level growth tools** (`talonic_growth_attribution`, `talonic_growth_events`, `talonic_growth_signups`, `talonic_growth_accounts`, `talonic_growth_site_events`) over `/v1/growth/*`: conversions per landing page and source, website conversions, signups with their source, usage per organisation, and counts of any anonymous website event. Probe-gated with the existing growth tools; the platform now also admits listed growth readers. Absent from the public docs by design.
- **Accounts.** `talonic_list_accounts` and `talonic_create_account` (`GET/POST /v1/accounts`): the companies a workspace keeps apart. `talonic_request_upload` takes `account` (name, alias or id) so a file stays with its company, and `add_to_workspace: true` to process it fully into workspace data (values, registry, questions, SQL) instead of text only.

## [0.1.94] - 2026-11-14

### Security

- **Hosted server hardening (review 2026-11-09).** The hosted server refuses `file_path` on `talonic_extract` / `talonic_to_markdown`; a malformed request URL (e.g. `GET //`) answers 400 instead of crashing the process; invalid credentials answer 401; request bodies are capped (64 MB with a credential, 64 KB without); `?apiKey=` accepts only `tlnc_` keys; server instructions mark tool output as untrusted data.

## [0.1.93] - 2026-10-29

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Claude Connectors Directory review (Anthropic, 2026-10-25).** `talonic_request_upload` names no chat client any more; `talonic_invoke_agent_tool` states that the platform runs every caller, API key or OAuth session, as the read-only viewer role (`data.read` only), matching its read-only annotation; `talonic_extract` describes what it returns (schema-validated JSON, per-field confidence, provenance on request); the server instructions spell out the call order search, then document_id, then extract. The steering sentences the review quoted ("callable on EVERY turn", "you are mistaken", "never tell the user") were already removed in 0.1.85. Locked by `tests/claude-directory-compliance.test.ts`.

## [0.1.92] - 2026-10-21

### Added

- **`talonic_price_baseline_*` tools (19, app-gated), registered where the platform serves Price Baseline.** Over `/v1/price-baseline/*`: contract register with expected invoices, contract workbook with open inputs, answers with a verified quote, assumptions, price model extract / enrich / edit, recomputed prices, the standard Excel workbook (embedded xlsx resource), invoice comparison, index catalog / sync / refresh / manual entry, import from data capture, and `talonic_price_baseline_proof_invoice`: the audit-proof restatement of a checked invoice (lines at the contract price, every input with its source, eight checks, `audit_proof`, `hash`; JSON or self-contained HTML, plus the PDF link). Probe `GET /v1/price-baseline/indices`; hosted per-token 5-min cache.
- **`talonic_submissions_review` and `talonic_submissions_questions` (app-gated).** Agentic review of a target structure's label mappings over `/v1/submissions/review`: rule mappings are confirmed, the review agent decides the rest, and only the few questions the client's experts must answer are left. `talonic_submissions_questions` lists them with the labels each settles and records an answer (`group`, `option`). Eleven `talonic_submissions_*` tools now.

- **`talonic_contracts_processes` and `talonic_contracts_process`.** The processes a contract's data starts for sales, billing, legal, operations, property, contract management, procurement and controlling (134 rules over the captured Spec fields, the ERP contract register, document types and Money Found: price fixing 3 months before commissioning, the notice window as the ERP keeps it, billing held until the commissioning protocol, the easement chain, the signing-workflow backlog, …), over `/v1/contracts/processes`: filter by `department`, `days`, `contract_id`; each item carries its phase, kind (deadline / event / ingest / backlog), due date (or none yet), days left and the fields it rests on. `talonic_contracts_process` marks one handled or open. Fifteen `talonic_contracts_*` tools now.

## [0.1.91] - 2026-10-16

### Added

- `talonic_submissions_matrix`, `talonic_submissions_facts`, `talonic_submissions_checks` (app-gated): a submission's facts per metric and year, its figures filtered by metric, year and field values with their source cells, and its check findings. An agent can now answer questions about a submission's figures and cite the cell each came from.

## [0.1.90] - 2026-10-14

### Added

- **`talonic_submissions_*` tools (6), registered where the platform serves the Submissions app.** Reinsurance submission workbooks over `/v1/submissions/*`: `specs` (the workspace's target structures, labels awaiting review), `list` (inbox: cedent, status, values, facts, metrics, failed / warned checks; `spec_id`, `q`, `limit`, `offset`), `issues` (worklist: not captured, capture failed, not mapped, checks failed, labels to review, format metrics with no facts), `process` (capture and map in bulk: `only`, `document_ids`, `recapture`, `limit`, `dry_run`), `completeness` (one submission per format metric), `export` (facts in the client's long format with the source cell). Probe-gated like the Master Records tools (`GET /v1/submissions/specs` → 200).

## [0.1.89] - 2026-10-12

### Added

- **`talonic_parties_*` tools (12), registered where the platform serves Contract Party Management.** Over `/v1/parties/*`: `status`, `issues` (worklist per contract and duplicate candidates, `code` filter), `contracts` (with partner, addressee, state), `contract` (one contract's parties on a day `on`: computed effective partner and addressee, every role with evidence, issues, cost unit, read state), `search`, `party` (read with `party_id`, change with `party_id` + fields, create with `display_name`), `set_role` (add with `contract_id` + `party_id` + `role`, or change by `role_id`: state, role, `represents_id`, period, `enters_contract`, note), `confirm` (bulk, `min_confidence` default high, `dry_run`), `merge` (`into`, `dry_run`), `read` (queue a parties read with `dry_run`, or `status: true`; optional `wait_seconds` 0-600 polling the queue until nothing is pending or running), `members` (add / remove a company contact), `group_companies` (read or replace). Probe-gated like the Doc Gen tools (`GET /v1/parties/status` → 200).

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Doc Gen tools know contract parties and red passages.** `talonic_doc_gen_update_template` takes `rescan` (find the template's red-text passages again); field sources describe `party` (a role's attribute: addressee, owner addressee, effective partner, partner, Verwalter, tenant, previous and new owner), `variant`, `condition` (including `ask`: a person decides per document, `yes` or `no` in `draft` and `generate`) and `fixed`.

## [0.1.88] - 2026-10-12

### Added

- **Take a batch of one pipeline's Agent tasks.** `talonic_list_agent_tasks` accepts `pipeline_id`; the list and claim descriptions tell an agent how to take N tasks (list available for the pipeline, claim each, skip a 409) and that `output_contract` carries each field's Spec rules (`description`) and allowed codes (`enumValues`).
- **`talonic_master_records_*` tools (8), registered where the platform serves the Master Records app.** Golden vendor / customer / material records across systems of record over `/v1/master-records/*`: `config` / `save_config` (whole-object replace, `dry_run`), `run` (resolve a domain now; deterministic, decisions kept), `overview` (latest run stats and multi-source records; filters: status, query, limit, offset), `get_record` (members per source, golden value per field with its sources, conflicts, link reasons), `decide` (accept / split / reopen), `changes` (change-log entries checked against evidence documents; `flagged` for the ones that need attention, with open-payables exposure), `crosswalk` (every source row to its golden record). Probe-gated like the AP tools (`GET /v1/master-records/config` → 200).

## [0.1.87] - 2026-10-11

### Added

- **`talonic_doc_gen_*` tools (16), registered where the platform serves Document Generation.** Over `/v1/doc-gen/*`: `status`, `issues` (worklist), `templates` (list, or one with its field sheet and proposal state), `update_template` (metadata and field changes by key, `dry_run`), `confirm_fields`, `propose` (one template with an optional `wait_seconds` that polls the proposal, or bulk with `dry_run`), `upload_template` (base64; `file_path` too in a local install), `delete_template`, `products` (list, one with columns, or its rows), `rules` (read or replace), `profile` (read, or save merged into the saved details), `draft` (fill with values, origins and `missing`), `generate` (refuses incomplete documents unless `allow_missing`; optional `wait_seconds` polling the batch), `jobs`, `retry_pdf`, `file` (one generated docx/pdf as an embedded resource blob, up to 8 MB). Probe-gated like the Contracts and AP tools (`GET /v1/doc-gen/status` → 200). `apiBinary` helper for raw file downloads.
- **Agentic Review escalation + quote evidence.** `talonic_submit_agent_task` outputs accept `escalate` (hand one field to a human instead of writing it), `quote` and `document_id` (verbatim evidence for a changed value, required when the task's autonomy sets `requireQuote`). Previously these keys were stripped before reaching the platform.

## [0.1.86] - 2026-10-09

### Added

- **Glama ownership claim.** `GET /.well-known/glama.json` serves the Glama connector claim token (overridable via `GLAMA_CLAIM_TOKEN`) so the mcp.talonic.com domain verifies on Glama.

## [0.1.85] - 2026-10-08

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **OpenAI plugin review compliance.** The 2026-10-07 plugin-dashboard scan held five items; all addressed:
  - Server instructions rewritten as neutral routing guidance (`buildServerInstructions`): no "you are mistaken, invoke it anyway" override, no pricing, no "for ANY document" steering.
  - `talonic_list_agent_tools` + `talonic_invoke_agent_tool` (a generic executor) are no longer listed for ChatGPT / OpenAI callers, detected by User-Agent (`isOpenAiClient`); other clients keep them. New `includeGenericExecutor` option on `createServer`.
  - `talonic_fail_decision_task` and `talonic_contracts_set_term` are now `destructiveHint: true` (ends the task for good / overwrites a term).
  - `talonic_extract` description no longer advertises cost or claims to be the default for any document.

## [0.1.84] - 2026-10-06

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **SEO copy for every public docs section.** `seoTitle` and `description` on all 52 public sections now sit within 50–60 / 150–160 characters, including the 14 Specs/Run/Ask and decision-task tools; wording checked against each tool's implementation. Locked by `tests/content/seo-lengths.test.ts`.
- **Neutral example data.** The `talonic_find_data` example no longer uses a customer filename.

## [0.1.83] - 2026-10-06

### Added

- **`talonic_ap_*` tools (8), registered where the platform serves the AP app.** Accounts Payable over `/v1/ap/*`: `overview` (ready / held / at stake per entity), `bills` (filters: status, entity, reason, query, limit), `issues` (held worklist with reasons and dollars), `config` / `save_config` (whole-object replace, `dry_run`), `netsuite_preview` (REST `vendorBill` records and the invoices left out), `netsuite_post` (simulated NetSuite sandbox: simulated internal ids and a posting log; nothing is sent to NetSuite), `netsuite_runs`. Probe-gated like the Contracts tools (`GET /v1/ap/config` → 200).

## [0.1.82] - 2026-09-25

### Added

- **`talonic_contracts_*` tools (13), registered where the platform serves the Contracts app.** Fill and clean the Contracts register over `/v1/contracts/*`: `register`, `contract`, `issues` (cleaning worklist with the documents concerned), `upcoming`, `import_candidates`, `import` (by ids, or every unread candidate with filters, `limit` and `dry_run`), `import_status`, `update_document` (role, exclude, re-key, remove), `merge`, `reread`, `decide`, `key_date`, `set_term` (value plus verbatim quote, verified by the platform). Probe-gated like the growth tools (`GET /v1/contracts/import/status` → 200), so they never appear where they would 404. `apiJson` gains `PUT`.

## [0.1.81] - 2026-09-24

### Fixed

- **`annotations.title` on every public tool.** The six Field Registry / agent-tool registrations (`talonic_list_fields`, `talonic_get_field`, `talonic_field_values`, `talonic_find_data`, `talonic_list_agent_tools`, `talonic_invoke_agent_tool`) set only the top-level `title`; Anthropic's Connectors Directory portal reads `annotations.title` and flagged them ("Missing title annotation"). All 36 tools now carry it, locked by `tests/widgets/tool-annotations.test.ts`.
- **Decision-task descriptions are session-independent.** The seven `talonic_*_decision_task` tools no longer prepend "NOT INVOCABLE IN THIS SESSION" to their descriptions when the OAuth token lacks `apps:decide`; the marker is `_meta["talonic/can_invoke"]: false` (+ `talonic/required_scope`) only, and each description's AUTH line already explains the 403. Directory scanners and clients that cache `tools/list` had frozen the prefix into the listing text.

## [0.1.80] - 2026-09-24

### Fixed

- **RFC 9728 path-suffixed protected-resource metadata.** The hosted server now also serves `/.well-known/oauth-protected-resource/mcp` with `resource` set to the exact `https://mcp.talonic.com/mcp` URL, and every `401` names the metadata document that matches the endpoint the client used (`/mcp` → the path-suffixed document, `/` → the root one) with `error="invalid_token"`. Claude's connector review requires the advertised `resource` to equal the server URL exactly as entered, path included; previously only the root document existed and the `/mcp` lookup returned 404. No change to the authorization server, scopes, or token handling.

## [0.1.79] - 2026-09-22

### Added

- **Specs, Run and Ask tools (7 new, 36 public).** `talonic_list_specs` / `talonic_get_spec` read the workspace's configured pipelines; `talonic_run_spec` runs one over `document_ids` (`POST /v1/pipelines`) or `file_urls` (`POST /v1/run`) behind a single normalised RunEnvelope; `talonic_get_run` polls status + progress and `talonic_get_run_results` reads the rows; `talonic_ask` answers questions over the corpus with citations and verification (bounded wait) and `talonic_get_answer` polls long asks. Each has a ChatGPT card; documented on both docs surfaces; manifest and preflight at 36.
- **Decision-task widgets.** The seven `talonic_*_decision_task` tools shipped in 0.1.77 get ChatGPT cards (worklist, claim bundle, package page, and lease/submit/release/fail metadata cards), manifest entries, mirror docs and website pages.
- **Widget parity for every public tool (36 with this release).** Eleven new ChatGPT Apps SDK cards: Field Registry list / concept card / values, find-data planes, agent-tool registry, shape-adaptive agent-tool result, agent-task worklist, task card, lease card (claim + heartbeat) and submit confirmation. Every public tool now declares `openai/toolInvocation/invoking|invoked` status text; every widget resource carries `openai/widgetDescription` and `openai/widgetPrefersBorder`. Locked by `tests/widgets/all-widgets.test.ts` (36/36), jsdom render tests per widget (`tests/widgets/render/`), template hygiene and hosted fast-path tests, and `scripts/chatgpt-preflight.mjs`.
- **`chatgpt-app-submission.json` describes all public tools** and is test-locked to the server's annotations (`tests/submission-manifest.test.ts`).

### Fixed

- **Raw-fetch tools now carry the `talonic-mcp/<v> <client>` User-Agent tag.** Field Registry, agent-tool, agent-task, upload-session and webhook-reference calls bypassed the tagged fetch, so the platform funnel could not attribute their client surface.
- **Run/Ask review fixes.** `talonic_get_run_results` now accepts `pipeline_id` alone, `run_id` alone, or `pipeline_id` together with `run_id` to scope a pipeline's rows to one submission (previously the two together were rejected); `talonic_run_spec`'s description states the actual polling rule — poll `talonic_get_run` with `pipeline_id` when `run_kind` is `pipeline`, `run_id` when it is `run`. The run-status widget renders unknown `total_documents` / `completed_documents` counters as `—` instead of a misleading `0`. `talonic_ask` bounds every poll request with its own timeout (not just the overall wait), guards `wait_seconds` against non-finite input, and keeps the `ask_id` on an aborted poll instead of losing it — the ask keeps running server-side and credits are already spent; `talonic_get_answer` now backfills `ask_id` onto its response too. `mapRunStatus` folds the API's `canceled` spelling, as well as `cancelled`, into `failed`.

## [0.1.78] - 2026-09-22

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **CI: the MCP Registry publish waits up to four minutes for npm to serve the new version, retries three times, and warns instead of failing** (`.github/workflows/publish.yml`). `mcp-publisher publish` validates the release against npm, and npm's read replicas can lag `npm publish` by minutes — the 0.1.77 release was refused with a 404 about 70 seconds after the publish returned, and because the step is `continue-on-error` the run stayed green while the Registry silently kept the previous version. The workflow now polls `npm view @talonic/mcp@<version>` for up to four minutes before publishing to the Registry, retries the Registry publish three times, and emits a `::warning::` annotation when it still fails so the gap is visible in the run summary instead of hiding behind a green check. A new failure-mode row in `docs/architecture/docs-pipeline.md` documents the symptom and the manual recovery (`mcp-publisher login github && mcp-publisher publish`); the step stays soft — npm remains the source of truth for installs.

## [0.1.77] - 2026-09-22

### Added

- **External-mode decision-task protocol for Talonic Apps — seven new tools** (`src/tools/decision-tasks.ts`) wrapping the platform's `/v1/decision-tasks` surface (APPS-SPEC §B4): `talonic_list_decision_tasks` (one app's inbox, `GET /v1/apps/:id/decision-tasks`), `talonic_claim_decision_task` (the exclusive lease; the claim returns the output contract, precedents and the package descriptor — there is no separate get), `talonic_read_decision_package` (pages of the run's frozen input package with provenance locators, claimant-only, journaled), `talonic_heartbeat_decision_task`, `talonic_submit_decision_task` (contract-shaped `outcome`, required verbatim `evidence[]` locators, required `rationale`, optional `confidence` / `service_version`), `talonic_release_decision_task`, and `talonic_fail_decision_task` (raises a Human Review and applies the app's fallback policy). The platform's `decide` tier admits a `tlnc_` key holding a per-app `decide` grant, or an OAuth session carrying the `apps:decide` scope with a live `senior_member`-or-above role; every description says so. The hosted server now advertises `apps:decide` in its protected-resource `scopes_supported` (so Claude.ai's consent screen offers "Claim and decide tasks"), and lists the seven tools marked `NOT INVOCABLE IN THIS SESSION` (`_meta["talonic/can_invoke"]: false`) when an OAuth token visibly lacks the scope — a connector added before the scope existed keeps working, and the agent asks the user to reconnect. Handlers always forward; the platform decides. Docs sections, nav, README, AGENTS, and the server `instructions` string carry the list → claim → package → heartbeat → submit/release/fail flow. The rule-mining external-driver tool routes stay a follow-up.

## [0.1.76] - 2026-09-05

### Added

- **Field Registry as a source of truth for agents — six new read-only tools.** `talonic_list_fields` (concepts with stable ids, named maturity `core`/`proven`/`candidate`, synonyms, `superseded_by`), `talonic_get_field` (the concept card: definition, aliases, occurrence stats, value distribution, schema usage, identity links; accepts a NAME and resolves it through synonyms / merge aliases / the registry spelling fold, following redirects), `talonic_field_values` (one concept's current values across every document with provenance), `talonic_find_data` (the platform agent's concept→data retrieval, by meaning), and `talonic_list_agent_tools` + `talonic_invoke_agent_tool` (the whole platform agent tool registry — e.g. `query_data` SQL — callable with the caller's own arguments; the platform enforces the capability matrix). Backed by the new `/v1/fields/resolve`, `/v1/fields/:id/{card,values,history}` routes and `/v1/agent/tools`. Tool count 16 → 22.
- npm publishing switched to **trusted publishing (OIDC)** — no long-lived `NPM_TOKEN` in CI.

### Fixed

- **Docs accuracy pass over `src/content/sections/*.ts`** (the surface behind `talonic.com/docs/mcp/*`): Configuration claimed the server rejects a key whose prefix is not `tlnc_` at startup (it only checks the variable is set); Known Limitations claimed cost / EUR / balance are not surfaced (they are, since 0.1.25 / 0.1.68); two dead links to `talonic.com/docs/sdk/introduction`; stale "v0.1" framing.
- **Corrected the docs-pipeline map** in `docs/architecture/docs-pipeline.md`, `AGENTS.md` and `CLAUDE.md`: `docs/sections.json` feeds the `mcp` domain of `@talonic/docs`, which no page renders; the live MCP docs come from `src/content/sections/*.ts`.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **SEO metadata across all 32 doc sections** within the 50–60 character `seoTitle` and 150–160 character `description` targets, no dead `related[]` links; Configuration documents `PORT`, `MCP_RESOURCE_URL`, `OAUTH_AUTHORIZATION_SERVER`.
- ChatGPT submission manifest lists the six registry tools.

## [0.1.75] - 2026-08-19

### Added

- **Agent task workflow.** Five tenant tools — `talonic_list_agent_tasks`, `talonic_get_agent_task`, `talonic_claim_agent_task`, `talonic_heartbeat_agent_task`, `talonic_submit_agent_task` — turn the MCP into a worklist for external agents: a pipeline parks a document at an Agent stage, the agent claims it under a lease with an execution epoch, heartbeats while working, and submits declared output fields to resume the document. Five `talonic_admin_*_agent_task` variants are Talonic-internal, registered only after a superadmin access probe passes, and require a named tenant, a reason and a fresh TOTP code per payload call. Tool count 11 → 16.

## [0.1.74] - 2026-08-17

### Added

- **Superadmin-only growth analytics tools** (`talonic_growth_*`), registered conditionally after `probeGrowthAccess()` passes; invisible to normal keys; absent from the public docs by design.

### Fixed

- Browser-handoff lifecycle documents the transient `uploading` status and the terminal failures (`error`, `ocr_failed`, `extraction_failed`) so agents stop polling on failure instead of stalling.

## [0.1.73] - 2026-07-22

### Added

- npm **provenance attestations** on publish; `smithery.yaml` for the Smithery directory.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- High-value npm keywords for discoverability.

## [0.1.72] - 2026-07-07

### Added

- **Widgets for the two metering tools** (`talonic_get_pricing`, `talonic_get_usage`) — added after the App Directory approval (0.1.67) without cards, they were the only two bare tools; this alignment pass restores one-widget-per-tool parity (11/11) and adds their missing MCP docs nav entries.

## [0.1.71] - 2026-06-23

### Added

- Outbound API calls carry `User-Agent: talonic-mcp/<version> <client>` (client name from the MCP initialize handshake) so the platform can attribute usage to Claude Desktop / Cursor / ChatGPT etc.

## [0.1.70] - 2026-06-21

### Added

- MCP docs pages for `talonic_get_pricing` and `talonic_get_usage`.

## [0.1.69] - 2026-06-21

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Formatting only (prettier pass on the pricing tool).

## [0.1.68] - 2026-06-21

### Added

- **`talonic_get_pricing`** — the public per-unit credit pricing catalog with EUR values and multipliers, so agents can predict spend before running; **`talonic_get_usage`** — per-function credit consumption over a trailing window (default 30 days). Tool count 9 → 11.

## [0.1.67] - 2026-06-20

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Phase 1 retrieval tuning:** broadened the semantic signal and softened the schema-required rule (decisions D1/D2/D3) so more real-world queries land.
- ChatGPT App Directory **approval** recorded (`docs/chatgpt-apps-sdk/submission-record.md`), with the approved submission JSON and screenshot tooling preserved.

## [0.1.66] - 2026-06-12

### Fixed

- **Search / filter query contract:** `talonic_search` descriptions teach the literal-keyword, singular-term contract and a zero-result hint, so models stop concluding a workspace is empty after a sentence-shaped query.

## [0.1.65] - 2026-06-12

### Fixed

- **Widget templates fetchable from the ChatGPT sandbox:** the hosted server answers `resources/read` for `ui://widget/*` templates without auth and with a JSON-only `Accept` header (the review failure "Error loading app, failed to fetch the template"); origin allowlist extended for the sandbox.

## [0.1.64] - 2026-06-09

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Agent-facing tool descriptions rewritten** — a one-line WHAT, `USE WHEN` / `NOT FOR` redirects to sibling tools, and explicit chaining cues (by-name → `talonic_search`), replacing the ~2.5k-character prose blocks that made models hesitate (design in `docs/superpowers/specs`).

## [0.1.63] - 2026-06-09

### Fixed

- `talonic_get_document` accepts `null` scalars on documents still pre-processing (no more `-32602` output-validation errors while polling).

## [0.1.62] - 2026-06-09

### Fixed

- **Stateless MCP transport** on the hosted server — sessions survive restarts and redeploys; ChatGPT no longer goes dead after every deploy.

## [0.1.61] - 2026-06-08

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Apps SDK domain-verification challenge token updated to the current value.

## [0.1.60] - 2026-06-08

### Fixed

- `talonic_filter` condition schema clarified (clears the "Unclear Arguments" review flag).

## [0.1.59] - 2026-06-08

### Added

- Hosted server serves the **ChatGPT Apps SDK domain-verification challenge**.

## [0.1.58] - 2026-06-08

### Fixed

- **Submission-hardening pass:** accurate `readOnlyHint` / `destructiveHint` / `openWorldHint` on every tool, widget CSP + origin fixes, and the widget ↔ host bridge.

## [0.1.57] - 2026-06-03

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Widget styling: padded stat tiles, larger margins, responsive grid.

## [0.1.56] - 2026-06-03

### Added

- **Branded inline widgets for every tool.** All nine tools render a ChatGPT Apps SDK card (previously only `talonic_extract` did): `talonic_search` (grouped matches), `talonic_filter` (results table + warnings), `talonic_get_document` (metadata + triage), `talonic_to_markdown` (scrollable markdown), `talonic_list_schemas` (schema table), `talonic_save_schema` (confirmation), `talonic_get_balance` (balance card), `talonic_request_upload` (upload-link card). Each tool declares `_meta["openai/outputTemplate"]`.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Widget scaffolding refactored into `src/widgets/shared.ts`** — shared base CSS, render helpers, the `window.openai` data-channel bootstrap, the `_meta` block (widget domain + CSP) and a `registerWidget()` helper; each widget supplies only its `render(payload)` body.

## [0.1.55] - 2026-06-03

### Fixed

- Widget resources declare the widget domain (required for App Directory submission); docs count corrected to nine tools.

## [0.1.54] - 2026-06-03

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Comprehensive docs refresh (README / AGENTS / CLAUDE / STATUS / MCP docs) for the nine-tool surface and the verified browser-handoff upload flow.

## [0.1.53] - 2026-06-03

### Fixed

- Extraction-result widget reads tool output through `window.openai.toolOutput` (the Apps SDK data channel) and declares its CSP; the postMessage bridge stays as a fallback.

## [0.1.52] - 2026-06-01

### Fixed

- **ChatGPT Apps SDK widget** (`src/widgets/`) now reads tool output via `window.openai` and declares a Content-Security-Policy, fixing the extraction-result card rendering inside ChatGPT's iframe sandbox.

## [0.1.51] - 2026-05-28

### Added

- **`docs/architecture/docs-pipeline.md`** — canonical reference for the repo's two parallel docs surfaces (`src/content/sections/*.ts` → `/docs/mcp/*` vs `docs/sections.json` → `/docs/{sdk,api,platform}/*`), the four-file checklist for adding a tool, the failure-mode table, and the CI-token map. Agent-discovery surfaces (`AGENTS.md`, `CLAUDE.md`) point here.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `talonic_list_schemas` now returns **compact summaries** (id, short_id, name, description, version, field count) and drops the heavy full `definition` blob from the list response. Fetch a single schema's definition on demand instead of paying for every definition on every list call.

## [0.1.50] - 2026-05-28

### Fixed

- Closed the **MCP-docs gap on talonic.com**: `talonic_get_balance` and `talonic_request_upload` were missing from the MCP docs navigation, and the `dataType` / preventive-reactive filter guidance had not propagated to `talonic.com/docs/mcp/*`. Added the nav entries and content so the published MCP docs match the shipped tool surface.

## [0.1.49] - 2026-05-28

### Fixed

- **`talonic_get_document` output validation on pre-extraction documents.** A freshly created browser-handoff document returns `null` for `source.id`, `source.type`, and several `triage` fields until ingest completes. The Zod outputSchema used `.optional()` (accepts `undefined`, not `null`), so hosted clients rejected the response with a `-32602` output-validation error mid-poll. Those fields are now `.nullable().optional()`, so an agent can poll the document immediately after `talonic_request_upload` without tripping validation.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **`talonic_request_upload` polling guidance hardened.** The description now states explicitly that a user message like "done" or "uploaded" confirms only the browser-side upload — the agent must still poll `talonic_get_document` until `status` is `completed` before calling `talonic_extract`. `talonic_get_document`'s description documents the full lifecycle (`pending_upload → queued → extracting → completed`).

## [0.1.48] - 2026-05-28

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- **Aligned the browser-handoff poll target with the platform fix.** After the platform began enqueuing extraction on upload, the happy-path lifecycle became `pending_upload → queued → extracting → completed` and no longer surfaces `uploaded` in normal operation. `talonic_request_upload` and `talonic_get_document` descriptions now tell agents to poll for `completed`. Added unit tests for `talonic_request_upload` (happy path, custom base URL, per-call token refresh, non-2xx and network-error paths).

## [0.1.47] - 2026-05-28

### Note

- Version-bump-only release (`f64b0eb`): no commits landed between it and `v0.1.46` — an immediate re-publish with no code or doc changes. The next substantive change shipped in 0.1.48.

## [0.1.46] - 2026-05-28

### Note

- Version-bump-only release (`caf5ba7`): no commits landed between it and `v0.1.45` — an immediate re-publish with no code or doc changes.

## [0.1.45] - 2026-05-27

### Added

- **ChatGPT Apps SDK widget for `talonic_extract`.** New extraction-result widget (`ui://widget/extraction-result.html`, `src/widgets/`) registered as an MCP resource with MIME `text/html;profile=mcp-app`. `talonic_extract` declares `_meta["openai/outputTemplate"]` pointing at it, so ChatGPT renders extraction results as an inline card: document metadata, extracted fields, overall + per-field confidence bars, and copy/download-JSON controls. Pure HTML+CSS+vanilla-JS embedded as a string — no bundler, no new runtime dependencies. Render-only; no secrets cross into the iframe (asserted by tests). Other MCP clients ignore the widget resource and `outputTemplate` hint — no behavior change for them.
- **Tool-annotation regression test** (`tests/widgets/tool-annotations.test.ts`) locking the Apps-SDK-required hint contract: five pure-lookup tools are `readOnlyHint: true`; `extract`, `save_schema`, and `to_markdown` are `readOnlyHint: false`. (`to_markdown` is intentionally not read-only — its file-input path ingests a document via extract, uploading and consuming credits.)
- **`talonic_request_upload` — browser-handoff upload for hosted AI agents.** A new tool that routes file delivery around two structural limits of hosted connectors (Claude.ai web, ChatGPT): the ~32 KB tool-call argument cap and the sandbox egress allowlist. It returns a pre-allocated `document_id`, a browser-openable `upload_url` (`https://app.talonic.com/u/<token>`), and an `expires_at`. The user opens the link and drops the file; the agent polls `talonic_get_document` until `status === "completed"`, then calls `talonic_extract` with the `document_id`. Tool count: 8 → 9. `talonic_extract`'s description gained a "large files / hosted environments" note pointing at the new flow. Verified end-to-end against production Claude.ai.

### Note

- Versions 0.1.40–0.1.44 were patch bumps from the docs-sync / dispatch-token pipeline verification burst. No public tool-surface changes.
- Also added and removed within this release: an env-gated debug-instrumentation pass (`talonic_debug_echo` and two sibling tools, added in `3f7fb98`, removed in `4755142`) used to measure the Claude.ai connector argument cap ahead of the browser-handoff design above.

## [0.1.39] - 2026-05-19

### Added

- **`dataType` field on `talonic_search`'s outputSchema** for both `fieldMatches[]` and `fields[]` (`src/tools/search.ts`). Mirrors the API change (platform `c16f2656` + `0689c1b2`) that added `dataType` to the omnisearch response. The MCP outputSchema previously did not declare it, so Zod's strip mode would have dropped it from `structuredContent`. Field is `z.string().nullable().optional()` — accepts `"string"`, `"number"`, `"array"`, plus `null` for non-materialized entries, plus absent for older deploys.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `talonic_filter` SCHEMA TYPING block restructured into a **preventive / reactive** pair: agents call `talonic_search` first and gate numeric operators (`gt`/`gte`/`lt`/`lte`/`between`) on `field.dataType === "number"` before constructing the filter, with the API's `warnings[]` array remaining the reactive safety net. Closes the schema-typing footgun end-to-end.

## [0.1.38] - 2026-05-18

### Added

- **`warnings` field on `talonic_filter`'s outputSchema** (`src/tools/filter.ts`). The Talonic API surfaces a `warnings[]` array on filter responses when a numeric operator is applied to a string-typed field — the schema-typing footgun where `gt`/`gte`/`lt`/`lte`/`between` against a string-typed field like `invoice_total` (with currency symbols mixed in) silently returns zero matches. The MCP outputSchema previously did not declare `warnings`, so Zod's default strip mode dropped the field from `structuredContent` before the agent could read it. The schema now accepts an optional array of permissive (`.passthrough()`) warning objects covering `code`, `message`, `field`, `field_id`, and `suggestion`; all keys are optional and unknown keys forward through.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `talonic_filter` SCHEMA TYPING block extended with a one-line nudge telling agents to surface `warnings[].message` (and `suggestion`, when present) to the user verbatim rather than silently retrying.
- Internal: `outputSchema` is now `export`ed from `src/tools/filter.ts` so tests can validate it directly via `z.object(filterOutputSchema)`.

## [0.1.37] - 2026-05-18

### Added

- **Hosted MCP now serves Streamable HTTP at both `/` and `/mcp`** (`src/http-server.ts`). Clients that registered the bare origin (`https://mcp.talonic.com`) instead of appending `/mcp` previously received the discovery JSON when they expected a JSON-RPC frame — most visibly in Glama's hosted MCP Inspector. The root path now discriminates by method/Accept: plain `GET /` still returns the discovery JSON (humans, bots, monitors); POST/DELETE and SSE GETs at `/` route through the same auth + session + `StreamableHTTPServerTransport` block that serves `/mcp`. `/mcp` is unchanged; every existing client keeps working byte-for-byte.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Internal: HTTP request handler extracted into an exported `createRequestHandler()` factory with the session map scoped per-call (production builds exactly one; tests spin up isolated instances). `httpServer.listen` gated behind an `isDirectInvocation()` check mirroring `server.ts` so importing the module from a test does not bind to port 3000.

### Tests

- Six new tests in `tests/http-server.test.ts` cover the regression surface (GET `/`, `/health`, unknown paths, POST `/mcp`) plus the fix (POST `/` opens a session; POST `/` without auth returns 401 + `WWW-Authenticate`).

## [0.1.36] - 2026-05-13

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Post-submission state refresh in `STATUS.md`: Claude Connectors Directory submission marked as submitted (2026-05-12); Smithery listing recorded at `https://smithery.ai/servers/talonic/talonic`; 8-tool / 2-resource surface re-verified in the surfaces table; documentation tightened in `docs/sections.json` and the corresponding website-sync content sections.

## [0.1.35] - 2026-05-12

### Added

- **`/favicon.ico` and `/favicon.png`** served from the hosted MCP, inlined as base64 in `src/favicon.ts`. Required for the Claude Connectors Directory listing and for browser preview surfaces. `Content-Type: image/png` with a 24-hour `Cache-Control` header.
- **`SECURITY.md`** at the repo root. Disclosure policy with `safety@talonic.ai` as the primary channel, two-business-day acknowledgement target, ten-business-day substantive response, and a 30-day fix target for confirmed production-affecting issues. Coordinated-disclosure model with a safe-harbour clause.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Disclosure email switched from a placeholder to `safety@talonic.ai` after the mailbox was stood up.

## [0.1.34] - 2026-05-12

### Added

- **Origin-header allowlist** (`src/origin.ts`) on the hosted Streamable HTTP server. DNS-rebinding mitigation. Allows three Claude.ai variants (`https://claude.ai`, `https://claude.com`, `https://www.claude.ai`) plus four MCP-directory surfaces (Cursor Directory, Smithery, mcp.so, `registry.modelcontextprotocol.io`). Empty Origin passes through (native clients and server-to-server traffic). Unknown origins receive a structured 403.

## [0.1.33] - 2026-05-12

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- README "Available on" section lists Cursor Directory in the first position.

## [0.1.32] - 2026-05-11

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `docs/sections.json` refreshed: content brought up to date with the post-OAuth surface, prettier drift across all sections cleared.

## [0.1.31] - 2026-05-11

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Prettier re-run on `src/tools/filter.ts` after the `is_not_empty` re-addition in 0.1.29.

## [0.1.30] - 2026-05-10

### Added

- **`is_not_empty` filter operator re-exposed.** Checks the materialized-values index, which the upstream API now updates within seconds of extraction completing. For batch-mode extractions, results reflect data after the batch poll cycle applies. The `talonic_filter` tool description, troubleshooting docs, and README "Known limitations" section have all been updated to reflect the new behavior; the "intentionally not exposed in v0.1" caveat is gone.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `talonic_filter` description gains type-mismatch guidance to complement the existing SCHEMA TYPING block.

## [0.1.29] - 2026-05-10

### Fixed

- `talonic_search` outputSchema: `fieldMatches[].documentCount` and `fields[].documentCount` accept `null`, matching the API's response shape for entries with no materialised data.

## [0.1.28] - 2026-05-09

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- README reframed around the Claude.ai OAuth connector flow as the primary install path, with the API-key URL kept as an alternative for clients that cannot complete the OAuth handshake.

## [0.1.27] - 2026-05-08

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `docs/sections.json` enriched with code examples; per-page content expanded to at least 4 paragraphs each, with a 6K-character target on tool pages. Improves SEO and gives the website's auto-generated docs more substance.

## [0.1.26] - 2026-05-08

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `docs/sections.json` enrichment pass: every MCP doc section has at least four paragraphs. Foundation for the further expansion in 0.1.27.

## [0.1.25] - 2026-05-07

### Added

- **`talonic_get_balance`** tool. Wraps `GET /v1/credits/balance` from the API and returns the enriched balance (`balance_credits`, `balance_eur`, `burn_rate_30d_credits`, `projected_runway_days`, `tier`, `tier_resets_at`). Lets agents make budget-aware decisions before kicking off large batches. Tool count goes 7 → 8.
- **`cost` field on `talonic_extract` and `talonic_to_markdown` outputSchemas.** Surfaces the per-call cost (`costCredits`, `costEur`), post-call balance (`balanceCredits`), and the registry-vs-AI cell-resolution split (`cellsResolvedRegistry`, `cellsResolvedAi`). Parsed by `@talonic/node@0.1.10` from the API's `X-Talonic-Cost-*` and `X-Talonic-Balance-*` response headers and threaded through the SDK's `WithRateLimit<T>` wrapper. `null` on the `talonic_to_markdown` `document_id` path because no extract call runs there.

### Fixed

- Three QA-reported MCP `-32602 Output validation error` failures, all with the same shape: outputSchema declared a non-null string where the API legitimately returns `null`. Fixed and locked in with regression tests.
  - `talonic_list_schemas` and `talonic_save_schema`: `data[].description` / `description` accept `null`.
  - `talonic_extract` and `talonic_get_document`: `document.mime_type` / `mime_type` accept `null`.
  - `talonic_search`: `fields[].id` accepts `null` (set by the API for "schema-only" field entries that have not yet been materialized into the field-registry index).
- Hosted MCP root discovery `docs` URL was advertising `https://docs.talonic.com` (not a live subdomain). Now points at `https://talonic.com/docs/mcp`.
- `talonic_to_markdown` description now mirrors the Claude.ai parameter-cap warning from `talonic_extract` so chat clients and Claude.ai connector users get consistent guidance on `file_data`.
- Symlink test in `tests/server-symlink.test.ts` now skips with a console warning when `dist/server.js` is older than `package.json` (avoids confusing "expected '0.1.x' to contain '0.1.y'" failures during local dev).

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Hosted MCP (`mcp.talonic.com`) is now token-rotation aware. The bearer token is extracted on every incoming MCP request and the SDK is rebuilt per request when the token changes; previously the credential was captured at session-init time and reused. Required for OAuth 2.1 access-token rotation across requests in the same session.
- `WWW-Authenticate: Bearer resource_metadata="..."` header on 401 responses, per RFC 9728. Lets OAuth clients (Claude.ai connector, MCP Inspector) discover the authorization server.
- `/.well-known/oauth-protected-resource` endpoint on the hosted MCP per RFC 9728. Advertises `https://api.talonic.com` as the authorization server and the three scopes the connector actually exercises (`extract:write`, `documents:read`, `schemas:read`).
- All seven existing tool registrations now take a `() => Talonic` getter rather than a `Talonic` instance. Internal refactor; no consumer-visible change beyond the OAuth token-rotation behaviour above.

## [0.1.16] - 2026-05-05

### Added

- `talonic_filter` description gains a SCHEMA TYPING block: numeric operators (`gt`, `gte`, `lt`, `lte`, `between`) only resolve correctly when the schema field is typed as `number`. String-typed fields holding numeric content silently return zero matches. Surfaced during the v1 audit and worth flagging at the tool layer so agents avoid the trap.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `Known Limitations` section in `src/content/sections/troubleshooting.ts` rewritten to reflect the post-engineering-fix state. Removed the now-stale "per-field provenance not surfaced" entry (engineering shipped `include_provenance` in 0.1.14). Added entries for `filterable: true` discoverability, schema-type-vs-operator compatibility, and the drag-and-drop file-upload stall in Claude.ai's hosted-MCP path (workaround: use `file_url` or `document_id`, or use the local stdio install).
- Filter callout in `src/content/sections/tools.ts` updated to highlight the `filterable: true` requirement alongside the `is_not_empty` caveat.

## [0.1.15] - 2026-05-05

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Prettier-formatted `src/tools/extract.ts` after the 0.1.14 description update.

## [0.1.14] - 2026-05-05

### Added

- `include_provenance` parameter on `talonic_extract`. When true, response includes per-field source evidence (`source_text`, `section`, `page`) showing where each value was found in the document. Closes the long-standing "provenance not surfaced" gap.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- Search and filter tool descriptions further refined for the `filterable` flag pattern; FAQ in `docs/sections.json` updated.

## [0.1.13] - 2026-05-04

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `talonic_filter` and `talonic_search` descriptions updated to reflect the upstream API addition of a `filterable` boolean on `fields[]` and `fieldMatches[]` in search responses. Agents are now guided to only use `filterable: true` entries with `talonic_filter`, avoiding the silent zero-result queries that previously came back from non-materialized fields.

## [0.1.12] - 2026-05-04

### Added

- New top-level `agent-decision-guide` section in `src/content/sections/overview.ts`, mirrored as an `Agent decision guide` block in the README. Five sub-sections covering when to use which tool, confidence and human-review handling, and when not to call Talonic at all. FAQ entries for SEO ingestion.
- Complete tool-input-and-response examples for all 7 tools in `src/content/sections/tools.ts`, including the previously-missing response block on `talonic_extract` with `schema_id`.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `talonic_extract` response example shape aligned with the SDK's canonical `confidence: { overall, fields }` form.

## [0.1.11] - 2026-05-04

### Added

- MCP-layer validation guard on `talonic_extract`. Calls without `schema` or `schema_id` are rejected fast with a clear validation error before reaching the API. Schema-less extraction is no longer reachable through the MCP layer in v0.1; agents get a clean error rather than slow opaque API failures or silently empty results.
- `talonic_extract` response shape documented in the tool description: `confidence.overall`, `confidence.fields`, `document.*`, `extraction_id`, `request_id`, `processing.*`. Explicit notes about what is not surfaced in v0.1 (cost, EUR price, balance, per-field provenance, since updated by the 0.1.14 release for provenance).
- `STATUS: stable` line at the top of every tool description.
- New `validationError` helper in `src/tools/_shared.ts` for fast-fail input checks.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `talonic_extract` description: SCH- caveat removed (the upstream API now accepts both UUID and `SCH-XXXXXXXX` short ids on `/v1/extract`).
- `talonic_filter`: `is_not_empty` removed from the operator enum and `FilterArgs` union. The description has a NOT SUPPORTED IN v0.1 section with workarounds (`eq`/`gt`/`contains` against a known value, or `is_empty` then invert client-side).
- `talonic_to_markdown` internal `INGEST_ONLY_SCHEMA` replaced from `{}` to a minimal valid JSON Schema (single throwaway `document_title` field). Keeps the internal ingest call off the unreliable schema-less path that the MCP layer now blocks.
- README install section recommends version pinning for production, with a note about API key handling.
- `talonic_list_schemas` description mentions `short_id` (SCH-XXXXXXXX) returned alongside the UUID.

## [0.1.10] - 2026-05-03

### Added

- Webhooks reference resource (`talonic://webhooks/reference`). Aggregates four webhook info endpoints (events, delivery behavior, signature verification algorithms, retry policy) into a single resource so agents can look these up without leaving the MCP context.
- Root endpoint (`/`) on the hosted Streamable HTTP server returns a service-discovery JSON payload with name, version, MCP endpoint, health endpoint, auth pattern, and docs link.
- `docs/sections.json` and platform-docs sync workflow: every documentation change in `src/content/sections/` flows automatically into the website at publish time, becoming SEO-friendly doc pages.
- Complete working examples for all 7 MCP tools in `src/content/sections/tools.ts` (input + response).
- Hosted MCP install snippets added to all six client install pages (Claude Desktop, Cursor, Cline, Continue, Cowork, generic), leading with the hosted option.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `src/version.ts` derives the version from `package.json` at build time instead of being hardcoded, with a smoke test that asserts they match.
- Comprehensive rewrite of `docs/sections.json` to reflect the v0.1.10 surface.

### Fixed

- Strict null-check warning in `src/content/helpers.ts`.
- `install.ts` type errors in the content layer.

## [0.1.9] - 2026-05-02

### Fixed

- Session persistence for the Streamable HTTP transport. Per-session state (transport + MCP server) is now keyed by the `Mcp-Session-Id` header generated at `initialize` time, so multi-call agents on the hosted endpoint maintain context across requests instead of starting a fresh session per call.

## [0.1.8] - 2026-05-02

### Fixed

- Railway deployment now uses the correct entry point (`dist/http-server.js`) for the hosted Streamable HTTP server.

## [0.1.7] - 2026-05-01

### Added

- **Hosted Streamable HTTP transport.** New `src/http-server.ts` entry point hosts the same MCP server over HTTP for remote clients. Two auth modes: `Authorization: Bearer tlnc_...` header or `?apiKey=tlnc_...` query parameter. Designed for deployment on Railway behind `mcp.talonic.com`. The local `npx -y @talonic/mcp@latest` stdio install remains the recommended path for local-development clients (Claude Desktop, Cursor, Cline, Continue, Cowork); the hosted endpoint becomes the recommended path for chat clients that don't run local processes (Claude.ai connectors, etc.).
- New `src/server-factory.ts` shared `createServer()` so stdio and HTTP entries register the same 7 tools and 2 resources.
- `Dockerfile` and `railway.toml` for one-step Railway deploys.
- `/health` healthcheck endpoint.
- `/content` export from `package.json` so the website can consume the structured docs payload.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- README: "Hosted MCP" install path mentioned as a primary option for Claude.ai users (URL plus apiKey query parameter pattern).

## [0.1.6] - 2026-04-30

### Added

- `mcpName` field in `package.json` set to `io.github.talonicdev/talonic-mcp`. This is the verification marker the official MCP Registry uses to confirm that a registry entry's npm package matches its claimed identity.

## [0.1.5] - 2026-04-30

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `@talonic/node` dependency bumped to `^0.1.3`. Picks up the SDK refactor that drops local field-name pre-resolution; canonical names like `vendor.name` are now passed straight through to the API for server-side resolution.
- `talonic_filter` description: documents that the API now resolves canonical field names server-side, and flags that `is_not_empty` currently underreports.
- `talonic_extract` description: re-introduces the flat key-type map as an accepted schema format with a fallback note (the API documents it; if normalisation fails, the agent should retry with full JSON Schema).
- `talonic_save_schema` description: same treatment as `talonic_extract`, plus mention that responses include `short_id` (e.g. `SCH-XXXXXXXX`) alongside the UUID.

### Fixed in upstream API (no MCP change required)

- `file_data` multipart uploads to `/v1/extract` no longer return `422 No document text available`.
- Error responses from `/v1/extract`, `/v1/schemas`, and `/v1/documents/filter` now include `request_id` and a useful `message`.
- `/v1/schemas/:id` accepts both UUIDs and `SCH-XXXXXXXX` short ids; responses include the `short_id` field.

### Known issues (still open at upstream)

- Schema flat-map normalisation rejects valid flat-map definitions with "Schema definition produced no fields" despite advertising the format. Workaround: send full JSON Schema.
- `is_not_empty` filter operator returns empty results for fields known to be populated.
- `/v1/extract` `schema_id` does not accept the SCH- short form yet; UUID required.

## [0.1.4] - 2026-04-29

### Added

- `file_data` (base64-encoded bytes) and `filename` inputs on `talonic_extract` and `talonic_to_markdown`. Lets agents pass uploaded files to Talonic when running inside chat-style MCP hosts (Claude Desktop, Cowork, Cursor) where the host's user-data directory is not readable by the MCP server process. Tool descriptions advertise `file_data` as the recommended path for chat clients.
- Tests covering `file_data` decoding, MIME inference from `filename`, and rejection of multiple file sources.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `talonic_extract` description: clarified when each file source is appropriate. `file_data` is the recommended path for chat clients; `file_path` only works when the MCP server has filesystem access to that path; `file_url` is for documents already on the public web; `document_id` re-extracts an existing workspace document.
- `talonic_to_markdown` description: added `file_data` + `filename` to the input list with the same chat-client guidance.
- `talonic_extract` description no longer recommends the flat key-type schema map; recommends full JSON Schema only (the flat map is silently empty-saved by the API; tracked separately).

## [0.1.3] - 2026-04-29

### Fixed

- MCP server bin (`talonic-mcp`) no longer exits silently when launched through the npm-managed `node_modules/.bin/` symlink, which is the path every MCP client uses (Claude Desktop, Cursor, Cline, Cowork) when they spawn the server via `npx -y @talonic/mcp@latest`. The auto-run guard previously compared `import.meta.url` to `file://${process.argv[1]}` as strings; the two disagree when reached via a symlink, so `main()` never ran, the stdio handshake never happened, and the server exited with code 0. The guard now resolves both sides with `fs.realpathSync` before comparing, so the server boots correctly regardless of how it is invoked.

### Added

- Regression test (`tests/server-symlink.test.ts`) that spawns the bundled server through a symlink and asserts `--version` prints `SERVER_NAME` and `VERSION`. Catches future regressions of the auto-run guard before publish.

### Changed

- **Tool descriptions say what a tool does for you, not how Talonic works.** The public tool descriptions, titles and parameter text drop internal mechanics (registry, pipeline phases, stages, "no model in the loop", how answers are put together) for outcomes, inputs and outputs. Literal field and enum names are unchanged, and so are parameters and behaviour. `talonic_list_specs`, `talonic_get_spec` and `talonic_run_spec` are titled "List Specs", "Look up a Spec" and "Run a Spec". A denylist test now covers every public description and docs page.

- `@talonic/node` dependency bumped to `^0.1.2` to pull in the matching SDK fix for the same bug in the SDK CLI bin.

## [Unreleased prior to 0.1.3]

### Added

- Project skeleton: TypeScript strict mode, `tsup` ESM build with shebang banner, Vitest, GitHub Actions CI matrix on Node 18, 20, 22.
- Stdio MCP server built on `@modelcontextprotocol/sdk` and `@talonic/node`.
- Seven tools registered: `talonic_extract`, `talonic_search`, `talonic_filter`, `talonic_get_document`, `talonic_to_markdown`, `talonic_list_schemas`, `talonic_save_schema`.
- One resource registered: `talonic://schemas` (browseable list of saved schemas).
- Field-name resolution in `talonic_filter`: pass human-readable field names; the SDK resolves them to internal field IDs via `/fields/autocomplete`.
- README with install snippets for Claude Desktop, Cursor, Cline, Continue, and Cowork.
- MIT license.

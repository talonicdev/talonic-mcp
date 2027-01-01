# A quiet terminal and a reachable session

The Codex listener contract below describes the current implementation. Persistent connections, pause controls and execution receipts remain proposals.

## Codex reply delivery

With the macOS listener enabled, `talonic_thread_work_read` returns private signals without the instructions. The listener checks the hosted connection, trusted prompt hook, native session, project, attachment and idle state. It accepts only replies newer than startup and less than two minutes old. The target session rechecks the signal through its own connection.

The listener uses `talonic_thread_work_session` with `hook: "TeePickup"` and a nested address. The platform atomically collects one person's reply through `POST /v1/thread/work/session/reply`. The ordinary prompt hook competes for the same answer. The listener rechecks local activity before submitting the instruction in `turn/start` as user text. Workspace notes stay in hook context. An absent, malformed or mismatched answer never starts a turn. A lost acknowledgement or a session that changed after collection can require a new reply. Never replay a previous click automatically.

“Picked up by Tee” means the server released the answer. Only Codex can confirm that a turn ran. The task emoji on the card is display text. A button forwards its own label. Neither changes permissions.

Verify the release with the focused Codex listener and thread work tests, then check the published route before updating the listener. For a local delivery check, use a temporary Codex home, two app-server clients and a loopback model. Confirm the original client sees one turn, force compaction and verify the next model request still includes the answer in user input. This check covers the local handoff. A live chat delivery requires a fresh user reply.

## Optional activity when a tool finishes

A successful personal tool returns its result immediately. The hook in `src/tool-activity.ts` starts at most one `POST /v1/thread/work` to update Tee’s private count in TalonicDB. The body contains only the registered tool name in `activity_tool`. Tool input, output, page text and session details stay out of that request. A changed or unreadable credential cancels the count before dispatch. The platform checks the original credential, active member and workspace reporting setting on the write.

Each server can have four reports underway and each process can have 32. Each request gets a ten-second abort signal. There is no backlog or retry. A busy client, network failure or process exit can leave counts low. An uncertain acknowledgement might already represent a committed increment. Never replay the tool or the count to compensate.

The workspace-only `/v1/mcp/outcomes` count keeps its two-second deadline. Explicit session hooks, decisions, permissions and activity reads keep their existing response contracts. A hook that receives a one-time instruction must still wait for the platform. Compare activity latency separately from session registration or reply pickup.

Use `tests/tool-activity.test.ts` to verify the payload, released slots, in-flight limits, credential changes and tool results with a controlled transport. Before release check a private count and a disabled workspace through the real client. A local transport test cannot verify the deployed path.

## What the person sees

After sign-in, show the connected client, workspace, project and a test delivery. Show exactly which features work for this session. Keep session activity personal by default. Give the user separate controls for project sharing, sending final replies and receiving remote requests. A pause must stop collection at the client.

Keep one live card per session. A second terminal in the same folder gets its own card. Group them under the project and distinguish them by client, task and last activity. Show an observed turn end as “Last reply 2 min ago”. Only mark work complete on an explicit result.

> 🧪 **Parser · Codex**
>
> Needs permission to run tests in the parser project
>
> `npm test`
>
> **Allow once** · **Deny** · **View details**

> 📥 **Parser · Claude Code**
>
> The import fix is ready. Two tests still fail.
>
> **Fix the tests** · **Leave idle** · **Reply**

Show the actual requested action, folder, requested access and any applicable standing rule before approval. Keep the exact action available for review. A generated summary can accompany it. Keep commands and final messages out of lock-screen notifications. Show **Received** when the service accepts a response, **Delivered** when the client acknowledges it and **Running** only after the client reports work. Update the same card on every surface.

## Delivery by client

| Client | Current branch | Next implementation |
| --- | --- | --- |
| Codex Activity | Prompt, patch and turn observations. Shell permission cards. A reply inside the 40-second window can continue a turn, with Codex’s own block label. | Pilot sessions launched through a Talonic integration with the [Codex app server](https://developers.openai.com/codex/app-server/). Use its approval requests for decisions, turn/start for idle threads and turn/steer for an active turn after confirming the turn ID. Do not assume control of arbitrary terminals. |
| Claude Code | Matched tool permissions, edit and prompt observations, and Stop feedback via [additional context](https://code.claude.com/docs/en/hooks). | Evaluate [Channels and permission relay](https://code.claude.com/docs/en/channels) for opted-in sessions where distribution and workspace policy permit it. Retain hooks for other sessions. |
| Other MCP clients | Explicit tool calls can report status. | Advertise remote actions only after verifying a host capability that can deliver them. Otherwise offer **Copy reply** or **Open session** where available. |

Use one delivery path per action. Once a client has live delivery, its Stop hook should only record the turn end. A disconnected session should show when it last checked in. An unavailable client must never look like it accepted a reply.

## Implementation order

1. **Ship a compatible pair.** Deploy the MCP handler before the manifests. Test clean installation, upgrade and hook trust review with real client versions. Keep one connection per client. Test a revoked login and a missing activity tool. Show one reconnect action in Talonic and suppress repeated delivery attempts where the client permits it.
2. **Separate observation from interaction.** Queue minimal events locally with a stable event ID, workspace, client installation, native session, project, turn and sequence. Exclude prompt text, patches, commands and terminal output from that queue. Use a short retention window and bounded retries. Deduplicate events on receipt. Apply newer observations without overwriting an explicit task result. Keep session identity separate from the display folder name.
3. **Make decisions single-use.** Bind each request to the signed-in person, workspace, client, session, turn, request ID and exact action. First valid answer wins across terminal, web, Slack and Telegram. Close every copy when answered, cancelled, disconnected or expired. Ignore stale actions. Verify the scope of existing standing rules before rollout. The platform currently groups coding clients under one decision source. Make any cross-client rule explicit.
4. **Prove delivery.** Start with one Codex app-server session and one Claude Code session. Test two sessions in the same project, simultaneous local and remote answers, an idle reply after five minutes, a new local prompt during delivery, sleep and reconnect, and changed permissions. An expired permission must require a fresh request. Queue a normal message only with visible delivery state and an option to cancel.

## Live questions from Tee

The CLI only listens when explicitly started with `--tee-questions`. The Mac must already have a local Codex daemon, the trusted Talonic Activity hook and personal OAuth for the hosted Talonic server. `--check-tee-questions` checks for a compatible connection without claiming or delivering a question. Stop with Control-C.

Tee chooses a recent session from this person's private session list. The listener uses `talonic_thread_work_session` with `hook: TeeQuestion` and a nested `question`. It requests signals and compares a request-specific target digest with loaded session IDs. A matching project name alone cannot select a session. It reopens signals over the target connection and checks the active turn before and after claiming. Only `turn/steer` for that exact turn is allowed. The fixed notice contains two validated IDs. Question text, project names and other assistant output do not become user instructions. The listener never reads turn items, starts a turn, interrupts an approval or approves work.

Codex sends `UserPromptSubmit` again for `turn/steer`. The listener accepts the trusted prompt hook from a versioned Talonic Activity installation starting at 0.2.3. The hook template sends session and turn IDs to the connector without the prompt. The listener and connector compute SHA-256 over the same UTF-8 JSON array `["talonic.codex.turn.v1", session, turn]`. Only the digest goes to the API as `turn_key` beside the existing session and project. The claim reserves the digest in the private question on TalonicDB. The matching hook consumes it once before any ordinary prompt effects. A read requires that receipt and the same original session, project and prompt. Unknown versions, missing receipts and changed turns cannot release the question. Verify the connection with `--check-tee-questions` after upgrading and reviewing the hook. The check sends no question.

The session reads the question once, then declines or returns up to 640 characters of known facts. The API rechecks the acting person, workspace, session, tracking, and running Tee exchange. Pickup expires after 15 seconds and answers after 75 seconds in total. The service may narrow these windows. A successful steer acknowledges only a notice. Only a confirmed answer counts as a reply. A missed deadline, revoked access or uncertain transport cannot trigger an automatic second send or a note. Existing session reports, idle replies from the person and permission cards use their own protocols.

## Release checks

Proposed targets for the pilot are zero hook errors during the supported client matrix, zero duplicate actions, zero silent approvals on failure, under 100 ms p95 added time for passive events with a local queue, and under two seconds p95 from a click to client acknowledgement while connected. Measure those stages separately using timing and outcome codes. Keep raw conversation and command content out of diagnostics.

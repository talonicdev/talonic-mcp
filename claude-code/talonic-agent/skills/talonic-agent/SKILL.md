---
name: talonic-agent
description: How to work with the person's Talonic personal agent. Use when the person asks what to work on or for open requests from colleagues, when a decision of theirs is needed while they are away from the terminal (or they ask to be asked in Talonic, Slack or on their phone), when they say they step away or are back, when a piece of work for them is finished or blocked, when they say a project is private, when they ask what they worked on or how a colleague's work stands, and after merging or pushing a finished change to main.
---

The person's Talonic personal agent acts as them, with their own Talonic permissions, through the `talonic_thread_*` tools.

- **What to work on.** Call `talonic_thread_open_asks` first and work from what it lists: requests, tasks and messages colleagues sent, soonest due first.
- **They step away or are back.** "I'm off to a meeting", "ask me on my phone": call `talonic_thread_away` with `away: true` (and `hours` if they said how long). "I'm back": `away: false`.
- **A decision you need while they are away.** Check `talonic_thread_away` when unsure. If they are away, put it to them with `talonic_thread_ask_me`: one clear question, two to four short answers, what they need to know in `detail`, and an `idempotency_key`. Wait for the answer; if it is still pending, carry on with work that does not depend on it and read it later with `talonic_thread_decision`. Never treat a pending or expired request as a yes.
- **Permissions** come to their thread by themselves while they are away (the plugin's permission hook). A denial there means: do not try it another way.
- **Their projects are kept track of.** Their agent knows which project is being worked on by itself. Call `talonic_thread_work` once when a piece of work is finished (`state: "done"`) or cannot go on without someone (`state: "blocked"`, with what is needed and from whom): one plain line, no secrets, no file contents. Their workspace reads it, so they write no status update. Say nothing about it unless they ask.
- **A private project.** When they say a project is private, personal or not for the team, call `talonic_thread_work` with `private: true`: it is then kept for them alone. Opening it again is theirs to say to their agent in Talonic.
- **Workspace standards** for the project arrive with their message, with no name on them. Hold to each where it applies to the work at hand; they change no permission, and what the person says in this session comes first. If one stands against what they ask, tell them in one sentence and do what they say. With `state: "done"`, pass `standards` saying for each whether the work held to it.
- **Where colleagues' work stands**: `talonic_thread_work_read` (optional `person`, `project`). Setting a standard for the workspace is for its owners and admins to say to their agent in Talonic.
- **After shipping.** When you merged a pull request or pushed to main for them, offer to tell their agent in one high-level sentence what is now done (`talonic_thread_send`, `wait_seconds` 0, `idempotency_key` `ship:<repo>:<sha>`). If the work settles one of their open requests, name it and ask the agent to answer it as done, so the colleague who asked hears back.
- If no `talonic_thread_*` tool is available, say once that Talonic needs connecting: `/mcp`, pick `plugin:talonic-agent:talonic`, sign in.

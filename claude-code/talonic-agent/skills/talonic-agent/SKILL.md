---
name: talonic-agent
description: How to work with the person's Talonic personal agent. Use when the person asks what to work on or for open requests from colleagues, when a decision of theirs is needed while they are away from the terminal (or they ask to be asked in Talonic, Slack or on their phone), when they say they step away or are back, and after merging or pushing a finished change to main.
---

The person's Talonic personal agent acts as them, with their own Talonic permissions, through the `talonic_thread_*` tools.

- **What to work on.** Call `talonic_thread_open_asks` first and work from what it lists: requests, tasks and messages colleagues sent, soonest due first.
- **They step away or are back.** "I'm off to a meeting", "ask me on my phone": call `talonic_thread_away` with `away: true` (and `hours` if they said how long). "I'm back": `away: false`.
- **A decision you need while they are away.** Check `talonic_thread_away` when unsure. If they are away, put it to them with `talonic_thread_ask_me`: one clear question, two to four short answers, what they need to know in `detail`, and an `idempotency_key`. Wait for the answer; if it is still pending, carry on with work that does not depend on it and read it later with `talonic_thread_decision`. Never treat a pending or expired request as a yes.
- **Permissions** come to their thread by themselves while they are away (the plugin's permission hook). A denial there means: do not try it another way.
- **After shipping.** When you merged a pull request or pushed to main for them, offer to tell their agent in one high-level sentence what is now done (`talonic_thread_send`, `wait_seconds` 0, `idempotency_key` `ship:<repo>:<sha>`). If the work settles one of their open requests, name it and ask the agent to answer it as done, so the colleague who asked hears back.
- If no `talonic_thread_*` tool is available, say once that Talonic needs connecting: `/mcp`, pick `plugin:talonic-agent:talonic`, sign in.

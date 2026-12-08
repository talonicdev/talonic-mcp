---
name: away
description: Mark yourself away from the terminal, so Claude Code's permission requests and decisions come to your Talonic thread (web, Slack, Telegram) instead of waiting here. Optional argument, how many hours (default 12).
disable-model-invocation: true
---

Call `talonic_thread_away` with `away: true`, and `hours` set to the number in "$ARGUMENTS" if there is one.

Then say in one line until when permissions and questions go to their Talonic thread, and that they answer with the buttons on the card. If the tool is missing or fails, say once that Talonic needs connecting: run `/mcp`, pick `plugin:talonic-agent:talonic`, and sign in.

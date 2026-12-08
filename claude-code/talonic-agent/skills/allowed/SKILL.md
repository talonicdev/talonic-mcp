---
name: allowed
description: Show what Claude Code may do without asking you (your Always allow rules), and take one back.
disable-model-invocation: true
---

Call `talonic_thread_decision_rules` and show the rules as a short list: what each covers and how often it was used.

If "$ARGUMENTS" names one to take back, call `talonic_thread_revoke_rule` with its id and confirm in one line. Take back only what the person named.

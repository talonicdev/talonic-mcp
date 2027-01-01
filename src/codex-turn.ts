import { createHash } from "node:crypto"

// A question notice raises UserPromptSubmit on the same turn. The listener
// and that hook must agree without reading or forwarding any prompt text.
export function codexTurnKey(session: string, turn: string) {
  return createHash("sha256")
    .update(JSON.stringify(["talonic.codex.turn.v1", session, turn]))
    .digest("hex")
}

import { spawn } from "node:child_process"
import { randomUUID, createHash } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { it, expect, vi } from "vitest"
import { watchClaude, listenerStatus } from "../src/claude-replies.js"

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
it.skipIf(process.platform === "win32")(
  "wakes just the matching Stop, or cancels silently after local input",
  async () => {
    const home = mkdtempSync("/tmp/tee-")
    const session = randomUUID(),
      id = randomUUID()
    const listen = await watchClaude(join(home, ".talonic", "tee-replies"))
    const hook = (event: string) => {
      const child = spawn(process.execPath, ["claude-code/talonic-agent/hooks/tee-replies.mjs"], {
        env: { HOME: home },
      })
      let stderr = ""
      child.stderr.on("data", (chunk) => (stderr += chunk))
      child.stdin.end(
        JSON.stringify({
          hook_event_name: event,
          session_id: session,
          cwd: "/work/notes",
          last_assistant_message: "never repeat this",
        }),
      )
      return new Promise((resolve) => child.on("close", (code) => resolve({ code, stderr })))
    }
    try {
      const first = hook("Stop")
      await vi.waitFor(() => expect(listen.count).toBe(1))
      await hook("UserPromptSubmit")
      expect(await first).toEqual({ code: 0, stderr: "" })
      expect(listen.count).toBe(0)
      const stop = hook("Stop")
      await vi.waitFor(() => expect(listen.count).toBe(1))
      const row = {
        target: sha(id + ":" + sha(session)),
        id,
        project: "notes",
        decided_at: new Date(Date.now() + 1000).toISOString(),
        turn_ended_at: new Date().toISOString(),
      }
      const claim = vi.fn(() => true)
      expect(listen.wake({ ...row, target: "wrong" }, claim)).toBe(false)
      expect(listen.wake({ ...row, project: "elsewhere" }, claim)).toBe(false)
      expect(listen.wake({ ...row, turn_ended_at: new Date(1).toISOString() }, claim)).toBe(false)
      expect(claim).not.toHaveBeenCalled()
      expect(listen.wake(row, claim)).toBe(true)
      expect(listen.wake(row, claim)).toBe(false)
      expect(await stop).toEqual({ code: 2, stderr: expect.stringContaining(session) })
      expect(((await stop) as any).stderr).not.toContain("never repeat")
    } finally {
      listen.close()
      rmSync(home, { recursive: true, force: true })
    }
  },
)

it.skipIf(process.platform === "win32")(
  "reports live status separately from connections without registering a wake-up",
  async () => {
    const root = mkdtempSync("/tmp/tee-")
    let state: "tee starting" | "tee ready" | "tee paused" | "claude ready" = "tee starting"
    const listen = await watchClaude(root, () => state)
    try {
      expect(await listenerStatus(root)).toContain("starting")
      state = "tee ready"
      expect(await listenerStatus(root)).toContain("Tee is listening")
      state = "tee paused"
      expect(await listenerStatus(root)).toContain("paused")
      state = "claude ready"
      expect(await listenerStatus(root)).toContain("Claude Code listener")
      expect(listen.count).toBe(0)
      listen.close()
      expect(await listenerStatus(root)).toContain("No Tee listener")
    } finally {
      listen.close()
      rmSync(root, { recursive: true, force: true })
    }
  },
)

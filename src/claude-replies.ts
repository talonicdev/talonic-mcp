import { lstatSync, mkdirSync } from "node:fs"
import { createServer, type Socket } from "node:net"
import { join } from "node:path"
import { homedir } from "node:os"
import { createHash } from "node:crypto"

const hash = (v: string) => createHash("sha256").update(v).digest("hex")

// Only an open Stop hook can receive this one-bit wake-up. The hook
// retrieves the actual instruction through its own signed-in MCP server.
export async function watchClaude(root = join(homedir(), ".talonic", "tee-replies")) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const dir = lstatSync(root)
  if (!dir.isDirectory() || dir.uid !== process.getuid?.() || dir.mode & 0o077)
    throw Error("Private listener directory required")
  const waiting = new Map<string, { socket: Socket; folder: string; since: number }>()
  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy())
    socket.setTimeout(3000, () => socket.destroy())
    let input = ""
    socket.setEncoding("utf8")
    socket.on("data", (chunk) => {
      input += chunk
      if (input.length > 147) return void socket.destroy()
      if (!input.endsWith("\n")) return
      const match = /^(Stop|UserPromptSubmit) ([a-f0-9]{64}) ([a-f0-9]{64})\n$/.exec(input)
      if (!match) return void socket.destroy()
      const key = match[2]!
      waiting.get(key)?.socket.destroy()
      waiting.delete(key)
      if (match[1] !== "Stop") return void socket.end()
      socket.setTimeout(3550000)
      waiting.set(key, { socket, folder: match[3]!, since: Date.now() })
      socket.on("close", () => {
        if (waiting.get(key)?.socket === socket) waiting.delete(key)
      })
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(join(root, "listen-" + process.pid + ".sock"), () => resolve())
  })
  return {
    get count() {
      return waiting.size
    },
    wake(
      reply: {
        id: string
        target: string
        project: string
        decided_at: string
        turn_ended_at: string
      },
      claim: (id: string, at: number) => boolean,
    ) {
      for (const [key, watcher] of waiting) {
        const at = Date.parse(reply.decided_at)
        if (
          hash(reply.id + ":" + key) !== reply.target ||
          hash(reply.project) !== watcher.folder ||
          Math.abs(Date.parse(reply.turn_ended_at) - watcher.since) > 15000 ||
          at <= watcher.since ||
          watcher.socket.destroyed
        )
          continue
        if (!claim(reply.id, at)) return false
        waiting.delete(key)
        watcher.socket.end("wake\n")
        return true
      }
      return false
    },
    close() {
      for (const { socket } of waiting.values()) socket.destroy()
      server.close()
    },
  }
}

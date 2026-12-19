import { lstatSync, mkdirSync, readdirSync } from "node:fs"
import { connect, createServer, type Socket } from "node:net"
import { join } from "node:path"
import { homedir } from "node:os"
import { createHash } from "node:crypto"

const hash = (v: string) => createHash("sha256").update(v).digest("hex")

const defaultRoot = () => join(homedir(), ".talonic", "tee-replies")
type Health = `${"tee" | "claude"} ${"starting" | "ready" | "paused"}`

function privateRoot(root: string) {
  const dir = lstatSync(root)
  return dir.isDirectory() && dir.uid === process.getuid?.() && !(dir.mode & 0o077)
}

// Check the running process, not merely a socket file left by a crash.
// Never send session information or echo arbitrary socket output.
async function probe(path: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = connect(path, () => socket.write("status\n"))
    let data = ""
    const timer = setTimeout(() => socket.destroy(), 700)
    socket.on("error", () => socket.destroy())
    socket.on("data", (chunk) => {
      data += chunk
      if (data.length > 20) socket.destroy()
    })
    socket.on("close", () => {
      clearTimeout(timer)
      resolve(/^(tee|claude) (starting|ready|paused)\n$/.test(data) ? data.trim() : "unknown")
    })
  })
}

export async function listenerStatus(root = defaultRoot(), claudeOnly = false) {
  try {
    if (!privateRoot(root)) return "Tee could not verify the local listener directory."
    const names = readdirSync(root).filter((name) => {
      const pid = /^listen-([1-9]\d{0,7})\.sock$/.exec(name)?.[1]
      if (!pid) return false
      try {
        process.kill(Number(pid), 0)
        return lstatSync(join(root, name)).isSocket()
      } catch {
        return false
      }
    })
    const states = await Promise.all(names.map((name) => probe(join(root, name))))
    if (states.includes("tee ready"))
      return "Tee is listening for new replies in Codex and Claude Code."
    if (states.includes("claude ready"))
      return "A Claude Code listener is running. Full Tee pickup is unconfirmed."
    if (states.includes("unknown")) return "A local listener could not confirm its status."
    if (states.length) return "A listener is starting or paused. Check its terminal."
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return "Local listener status unavailable."
  }
  return (
    "No " +
    (claudeOnly ? "Claude Code" : "Tee") +
    " listener detected. Queued replies can wait for a prompt. To opt in, run npx -y @talonic/mcp@latest " +
    (claudeOnly ? "--claude-replies" : "--tee-replies") +
    " (turns can use credits)."
  )
}

// Only an open Stop hook can receive this one-bit wake-up. The hook
// retrieves the actual instruction through its own signed-in MCP server.
export async function watchClaude(
  root = defaultRoot(),
  health: () => Health = () => "tee starting",
) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  if (!privateRoot(root)) throw Error("Private listener directory required")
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
      if (input === "status\n") return void socket.end(health() + "\n")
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

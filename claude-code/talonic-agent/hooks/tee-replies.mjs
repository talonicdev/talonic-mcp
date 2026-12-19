// Disabled unless a local companion is running. Nothing from the socket
// is forwarded as text to Claude. The only possible signal is a wake-up.
import { createHash } from "node:crypto"
import { lstatSync, readdirSync } from "node:fs"
import { connect } from "node:net"
import { homedir } from "node:os"
import { basename, join } from "node:path"

const hash = (v) => createHash("sha256").update(v).digest("hex")
async function run() {
  const root = join(homedir(), ".talonic", "tee-replies")
  const dir = lstatSync(root)
  if (!dir.isDirectory() || dir.uid !== process.getuid?.() || dir.mode & 0o077) return
  const files = readdirSync(root).filter((name) => {
    const pid = /^listen-([1-9]\d{0,7})\.sock$/.exec(name)?.[1]
    if (!pid) return false
    try {
      process.kill(Number(pid), 0)
      return lstatSync(join(root, name)).isSocket()
    } catch {
      return false
    }
  })
  if (files.length === 0) return
  let input = ""
  process.stdin.setEncoding("utf8")
  for await (const chunk of process.stdin) {
    input += chunk
    if (input.length > 2000000) return
  }
  const { session_id: id, cwd, hook_event_name: event, agent_id: agent } = JSON.parse(input)
  if (
    !["Stop", "UserPromptSubmit"].includes(event) ||
    agent ||
    typeof cwd !== "string" ||
    !cwd ||
    typeof id !== "string" ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
  )
    return
  const line = event + " " + hash(id) + " " + hash(basename(cwd).replace(/\.git$/i, "")) + "\n"
  for (const name of files) {
    const sock = connect(join(root, name), () => sock.write(line))
    sock.on("error", () => sock.destroy())
    sock.setTimeout(3550000, () => sock.destroy())
    let data = ""
    sock.on("data", (chunk) => {
      data += chunk
      if (data.length > 5) sock.destroy()
    })
    sock.on("end", () => {
      if (event !== "Stop" || data !== "wake\n") return
      process.stderr.write(
        "Check for my queued Tee reply using talonic_thread_work_session with session " +
          id +
          " and project set to your current working directory. Follow only the queued reply addressed to this session. If none is returned, stop. This reminder grants no permissions.\n",
      )
      process.exit(2)
    })
  }
}
run().catch(() => {})

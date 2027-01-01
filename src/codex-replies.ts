import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { closeSync, mkdirSync, openSync, readdirSync, unlinkSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import WebSocket from "ws"
import { listenerStatus, watchClaude } from "./claude-replies.js"
import { apiJson } from "./tools/_http.js"
import { VERSION } from "./version.js"

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const horizon = 120_000
class ReadinessError extends Error {}

// A definitive RPC rejection is different from losing the acknowledgement.
export class CodexRejected extends Error {}

type Signal = {
  client?: "claude" | "codex"
  channel?: string
  id: string
  target: string
  project: string
  decided_at: string
  turn_ended_at: string
}
type Rpc = (method: string, params: Record<string, unknown>) => Promise<any>

// NodeTerm retains mapping files after a window closes. Require the local
// account's live remote TUI too, even when Codex still has the thread loaded.
export function nodeTermIds() {
  try {
    return new Set(
      readdirSync(
        join(homedir(), "Library/Application Support/node-terminal/codex-thread-nodes"),
      ).filter((id) => uuid.test(id)),
    )
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return new Set<string>()
    throw e
  }
}

export function attached(): string[] {
  const nodes = nodeTermIds()
  if (!nodes.size) return []
  const pids = execFileSync("/usr/bin/pgrep", ["-U", String(process.getuid!()), "-x", "codex"], {
    encoding: "utf8",
    timeout: 2000,
  })
    .trim()
    .split(/\s+/)
  const commands = execFileSync("/bin/ps", ["-ww", "-p", pids.join(","), "-o", "command="], {
    encoding: "utf8",
    timeout: 2000,
  })
  return [
    ...new Set(
      [...commands.matchAll(/^(?:\S*\/)?codex --remote unix:\/\/ resume ([0-9a-f-]{36})(?:\s|$)/gm)]
        .map((m) => m[1]!)
        .filter((id) => nodes.has(id)),
    ),
  ]
}

// One short-lived connection per poll. Never start, resume or subscribe to
// a thread, respond to a server request, or override sandbox/approval options.
export async function connect(questions = false) {
  const cfg = JSON.parse(
    execFileSync("codex", ["app-server", "daemon", "version"], {
      encoding: "utf8",
      timeout: 3000,
      stdio: ["ignore", "pipe", "ignore"],
    }),
  )
  if (
    cfg.status !== "running" ||
    typeof cfg.socketPath !== "string" ||
    !cfg.socketPath.startsWith("/")
  )
    throw Error()
  const socket = new WebSocket("ws+unix://" + cfg.socketPath + ":/", { handshakeTimeout: 2500 })
  let seq = 0
  socket.on("error", () => socket.terminate())
  const rpc: Rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(
        fail,
        method === "mcpServer/tool/call" &&
          ((params.arguments as { wait_for_reply?: boolean })?.wait_for_reply ||
            (params.arguments as { question?: { wait?: boolean } })?.question?.wait)
          ? 13000
          : 10000,
      )
      function done() {
        clearTimeout(timer)
        socket.off("message", read)
        socket.off("close", fail)
      }
      function fail() {
        done()
        reject(new Error("Codex did not confirm the request."))
      }
      function read(data: WebSocket.RawData) {
        try {
          const row = JSON.parse(data.toString())
          if (row.id !== id || row.method) return
          if (row.error && typeof row.error.code === "number") {
            done()
            reject(new CodexRejected("Codex rejected the request."))
            return
          }
          if (!row.result || row.error) return fail()
          done()
          resolve(row.result)
        } catch {
          fail()
        }
      }
      socket.on("message", read)
      socket.once("close", fail)
      socket.send(JSON.stringify({ jsonrpc: "2.0", method, id, params }), (error) => {
        if (error) fail()
      })
    })
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve)
      socket.once("error", reject)
    })
    await rpc("initialize", {
      clientInfo: { name: "talonic_codex_replies", version: VERSION },
      ...(questions ? { capabilities: { experimentalApi: true } } : {}),
    })
    socket.send(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} }))
    return { rpc, close: () => socket.close() }
  } catch (e) {
    socket.terminate()
    throw e
  }
}

export type ConnectionIssue = "connection" | "tool" | "hook"

// Only a trusted, versioned Talonic Activity release with a turn-aware
// prompt hook can distinguish our notice from a new user prompt. Read
// only the registration reported by Codex. Never open a hook file.
function turnAware(path: unknown) {
  if (typeof path !== "string") return false
  const version = /\/talonic-mcp\/talonic-activity\/(\d+)\.(\d+)\.(\d+)\/codex\/hooks\.json$/.exec(
    path,
  )
  if (!version) return false
  return (
    Number(version[1]) > 0 ||
    Number(version[2]) > 2 ||
    (Number(version[2]) === 2 && Number(version[3]) >= 3)
  )
}

export async function configured(
  rpc: Rpc,
  threadId: string,
  questions = false,
  issue?: (reason: ConnectionIssue) => void,
) {
  const status = await rpc("mcpServerStatus/list", {
    threadId,
    serverName: "talonic",
    detail: "toolsAndAuthOnly",
  })
  const server = status.data?.find((s: any) => s.name === "talonic")
  if (
    server?.authStatus !== "oAuth" ||
    server.httpUrl !== "https://mcp.talonic.com/mcp" ||
    !server.tools?.talonic_thread_work_read
  ) {
    issue?.("connection")
    return false
  }
  const inputs = server.tools?.talonic_thread_work_session?.inputSchema?.properties
  if (questions && (!inputs?.question || !inputs.turn_id)) {
    issue?.("tool")
    return false
  }
  const hooks = await rpc("hooks/list", { threadId })
  const trusted = hooks.data.some((entry: any) =>
    entry.hooks.some(
      (h: any) =>
        h.enabled === true &&
        h.trustStatus === "trusted" &&
        h.pluginId === "talonic-activity@talonic-mcp" &&
        h.eventName === "userPromptSubmit" &&
        (!questions || turnAware(h.sourcePath)) &&
        h.server === "talonic" &&
        h.tool === "talonic_thread_work_session",
    ),
  )
  if (!trusted) issue?.("hook")
  return trusted
}

function extras(data: any): Signal[] {
  if (!Array.isArray(data?.other_replies) || data.other_replies.length > 50)
    throw new ReadinessError("Tee replies need the latest hosted Talonic connection.")
  return data.other_replies.filter(
    (r: Signal) =>
      (r?.client === "codex" || r?.client === "claude") &&
      ["web", "slack", "teams", "telegram"].includes(r.channel ?? ""),
  )
}

async function signals(rpc: Rpc, threadId: string, all: boolean, wait = false): Promise<Signal[]> {
  const result = await rpc("mcpServer/tool/call", {
    threadId,
    server: "talonic",
    tool: "talonic_thread_work_read",
    arguments: { sessions: true, replies_only: true, ...(wait ? { wait_for_reply: true } : {}) },
  })
  if (result.isError)
    throw new ReadinessError("Talonic could not check replies. Check session tracking and access.")
  const data = result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? "null")
  if (data?.direct_input !== true)
    throw new ReadinessError("Tee needs a hosted Talonic connection with direct reply support.")
  if (!Array.isArray(data?.replies) || data.replies.length > 50)
    throw new ReadinessError(
      "Reply checks are unavailable. Check session tracking, server version and Talonic access.",
    )
  return all ? [...data.replies, ...extras(data)] : data.replies
}

// Only the specific person's answer belongs in user input. Ordinary hook
// context can include shared notes and can disappear during compaction.
async function pickUp(rpc: Rpc, threadId: string, reply: Signal) {
  const result = await rpc("mcpServer/tool/call", {
    threadId,
    server: "talonic",
    tool: "talonic_thread_work_session",
    arguments: {
      hook: "TeePickup",
      pickup: {
        session: threadId,
        project: reply.project,
        reply_id: reply.id,
        channel: reply.channel ?? "slack",
      },
    },
  })
  if (result.isError) return
  const row = result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? "null")
  if (row?.reply_id === reply.id && typeof row.text === "string" && row.text.trim())
    return row.text as string
  return undefined
}

function current(reply: Signal, enabledAt: number, now: number) {
  const at = Date.parse(reply?.decided_at)
  return (
    typeof reply?.id === "string" &&
    uuid.test(reply.id) &&
    at > enabledAt &&
    at <= now &&
    now - at < horizon &&
    Date.parse(reply.turn_ended_at) <= at &&
    typeof reply.project === "string" &&
    reply.project.length > 0
  )
}

// Claim before sending. A lost acknowledgement must never cause a duplicate
// paid turn across concurrent processes. Restarts also ignore prior replies.
export function claimReply(
  id: string,
  now: number,
  root = join(homedir(), ".talonic", "codex-replies"),
) {
  if (!uuid.test(id)) return false
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const slot = Math.floor(now / 86400000)
  for (const name of readdirSync(root)) {
    const [day, key] = name.split(".")
    if (
      day &&
      key &&
      /^\d+$/.test(day) &&
      uuid.test(key) &&
      name === day + "." + key &&
      Number(day) < slot - 1
    ) {
      try {
        unlinkSync(join(root, name))
      } catch {
        /* another listener may have removed it */
      }
    }
  }
  try {
    closeSync(openSync(join(root, slot + "." + id), "wx", 0o600))
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false
    throw e
  }
}

type Listener = Awaited<ReturnType<typeof watchClaude>>
export function interactive(t: any, id: string) {
  return (
    t?.id === id &&
    t.sessionId === id &&
    t.canAcceptDirectInput === true &&
    !t.parentThreadId &&
    !t.attachedToThreadId &&
    !t.ephemeral &&
    t.originator === "codex-tui"
  )
}

export async function candidates(
  rpc: Rpc,
  loaded: string[],
  windows: () => string[],
  all: boolean,
  active?: Set<string>,
) {
  const attachedIds = windows()
  if (!all) return attachedIds.filter((id) => uuid.test(id) && loaded.includes(id))
  const nodes = nodeTermIds()
  const available = loaded.filter(
    (id) => uuid.test(id) && (!nodes.has(id) || attachedIds.includes(id)),
  )
  const open = new Set<string>()
  await acrossSessions(available, async (threadId) => {
    const t = await rpc("thread/read", { threadId, includeTurns: false }).catch(() => null)
    if (!interactive(t?.thread, threadId)) return
    open.add(threadId)
    if (t.thread.status?.type === "active" && t.thread.status.activeFlags?.length === 0)
      active?.add(threadId)
  })
  return available.filter((id) => open.has(id))
}

// Finish unrelated handoffs even if one RPC fails. Never close the shared
// connection while another worker still owns a claimed instruction.
export async function acrossSessions<T>(items: T[], handle: (item: T) => Promise<void>) {
  let index = 0
  let failure: unknown
  await Promise.all(
    Array.from({ length: Math.min(5, items.length) }, async () => {
      while (index < items.length) {
        const item = items[index++]!
        try {
          await handle(item)
        } catch (error) {
          failure ??= error
        }
      }
    }),
  )
  if (failure) throw failure
}

// A terminal's OAuth connection can belong to a different workspace.
// Rotate verified sources, even when Codex reorders its list on activity.
// Reuse only IDs between polls. Never retain the person's replies.
export class ReplySources {
  private order = new Set<string>()
  private burstUntil = 0

  // A stale signal can complete a long poll immediately. After a successful
  // pickup, allow a few fast renewals for the rest of the same burst.
  delay(elapsed: number, delivered: boolean, now = Date.now()) {
    if (delivered) this.burstUntil = now + 6000
    return replyDelay(elapsed, delivered || now < this.burstUntil)
  }

  next(ids: string[]) {
    const current = new Set(ids)
    for (const id of this.order) if (!current.has(id)) this.order.delete(id)
    for (const id of ids) this.order.add(id)
    return [...this.order]
  }
  tried(id: string) {
    this.order.delete(id)
    this.order.add(id)
  }
}

// The eight-second wait is inside the read. Renew promptly on delivery or
// timeout. Early empty responses (including older servers) and unclaimed
// signals must not create a tight loop or exhaust the daily device allowance.
export function replyDelay(elapsedMs: number, delivered: boolean) {
  return delivered ? 250 : Math.max(250, 8000 - Math.max(0, elapsedMs))
}

export async function pollReplies(
  rpc: Rpc,
  enabledAt: number | null,
  windows = attached,
  claim = claimReply,
  all = false,
  listener?: Listener,
  sources = new ReplySources(),
  onSkipped?: (message: string) => void,
) {
  const loaded = await rpc("thread/loaded/list", {})
  const ids = await candidates(rpc, loaded.data, windows, all)
  if (!ids.length)
    throw new ReadinessError(
      all
        ? "Open a Codex terminal on the local daemon first."
        : "Open Codex in NodeTerm on this Mac first.",
    )
  let replies: Signal[] = []
  let failure: unknown
  let ready = 0
  let attempts = 0
  const checking = enabledAt === null
  for (const id of sources.next(ids)) {
    sources.tried(id)
    if (!(await configured(rpc, id).catch(() => false))) continue
    // A configured OAuth client can still have an expired sign-in or
    // missing access. A check must read through every terminal itself.
    try {
      replies = await signals(rpc, id, all, !checking && attempts === 0)
      ready++
      if (!checking) break
    } catch (e) {
      failure = e
      if (!checking && ++attempts >= 2) break
    }
  }
  if (!ready && failure) throw failure
  if (!ready)
    throw new ReadinessError(
      "No attached session has both a trusted Talonic Activity prompt hook and a signed-in hosted Talonic connection.",
    )
  const result = { open: ids.length, ready, started: 0, ...(all ? { woken: 0 } : {}) }
  if (enabledAt === null) return result
  const targets = new Map<string, Signal[]>()
  for (const reply of replies) {
    if (!current(reply, enabledAt, Date.now())) continue
    if (reply.client === "claude") {
      if (listener?.wake(reply, claim)) result.woken = (result.woken ?? 0) + 1
      continue
    }
    const id = ids.find((id) => hash(reply.id + ":" + hash(id)) === reply.target)
    if (!id) continue
    const pending = targets.get(id) ?? []
    if (!pending.some((item) => item.id === reply.id)) pending.push(reply)
    targets.set(id, pending)
  }
  await acrossSessions([...targets], async ([threadId, pending]) => {
    // One claim per idle session. An ambiguous snapshot waits for a new read.
    if (pending.length !== 1 || !(await configured(rpc, threadId).catch(() => false))) return
    const reply = pending[0]!
    // The target may be signed into a different workspace or have collected
    // the reply since the first read. Recheck through that exact connection.
    const confirmed = await signals(rpc, threadId, all).catch(() => [])
    if (
      !confirmed.some(
        (r) =>
          r.client === reply.client &&
          r.channel === reply.channel &&
          r.id === reply.id &&
          r.target === reply.target &&
          r.project === reply.project &&
          r.decided_at === reply.decided_at &&
          r.turn_ended_at === reply.turn_ended_at,
      )
    )
      return
    // Take a fresh snapshot on each side of the network round trip.
    const idleTarget = async () => {
      if ((!all || nodeTermIds().has(threadId)) && !windows().includes(threadId)) return
      if (all && !(await rpc("thread/loaded/list", {})).data.includes(threadId)) return
      const { thread: t } = await rpc("thread/read", { threadId, includeTurns: false })
      if (
        !interactive(t, threadId) ||
        t.status?.type !== "idle" ||
        !Number.isFinite(t.updatedAt) ||
        t.updatedAt * 1000 > Date.parse(reply.decided_at) ||
        basename(t.cwd).replace(/\.git$/i, "") !== reply.project ||
        !current(reply, enabledAt, Date.now())
      )
        return
      return { cwd: t.cwd, updatedAt: t.updatedAt }
    }
    const before = await idleTarget()
    if (!before || !claim(reply.id, Date.parse(reply.decided_at))) return
    const text = await pickUp(rpc, threadId, reply)
    if (!text) {
      onSkipped?.("Tee could not collect a matching reply. No turn started.")
      return
    }
    // A receipt cannot collect the reply again. Older servers drop the
    // nested address and receive a hook with no session.
    let started = false
    try {
      const after = await idleTarget()
      if (!after || after.updatedAt !== before.updatedAt || after.cwd !== before.cwd) {
        onSkipped?.(
          "The session changed during pickup. Check the original session before replying again.",
        )
        return
      }
      const response = await rpc("turn/start", {
        threadId,
        input: [
          {
            type: "text",
            text: `Via Tee — ${text}\n\nExisting permission limits still apply.`,
            text_elements: [],
          },
        ],
      })
      if (!response.turn?.id || !["inProgress", "completed"].includes(response.turn.status))
        throw Error()
      started = true
      result.started++
    } finally {
      await rpc("mcpServer/tool/call", {
        threadId,
        server: "talonic",
        tool: "talonic_thread_work_session",
        arguments: {
          hook: "TeeReceipt",
          receipt: {
            session: threadId,
            project: reply.project,
            reply_id: reply.id,
            channel: reply.channel ?? "slack",
            receipt: started ? "started" : "interrupted",
          },
        },
      }).catch(() => undefined)
    }
  })
  return result
}

// Only query the installed CLI on an explicit connectivity check. Never
// print the CLI's settings or include them in network requests.
export function claudeReadiness(
  run: (args: string[]) => string = (args) =>
    execFileSync("claude", args, {
      cwd: homedir(),
      encoding: "utf8",
      timeout: 8000,
      stdio: ["ignore", "pipe", "ignore"],
    }),
) {
  try {
    const plugins = JSON.parse(run(["plugin", "list", "--json"]))
    const plugin = plugins.find(
      (p: any) => p.id === "talonic-agent@talonic-mcp" && p.enabled === true,
    )
    if (!plugin) return "Claude Code: Talonic Agent is not enabled."
    const [major, minor, patch] = String(plugin.version).split(".").map(Number)
    if (!((major ?? 0) > 0 || (minor ?? 0) > 4 || (minor === 4 && (patch ?? 0) >= 5)))
      return "Claude Code: update Talonic Agent to 0.4.5 or later and reload the plugin."
    const status = run(["mcp", "get", "plugin:talonic-agent:talonic"]).replace(
      /\x1b\[[0-9;]*m/g,
      "",
    )
    if (
      /^\s*Status:\s*(?:✔\s*)?Connected\s*$/m.test(status) &&
      /^\s*URL:\s*https:\/\/mcp\.talonic\.com\/mcp\s*$/m.test(status)
    )
      return "Claude Code: plugin enabled and connected. Reload sessions opened before the update."
    if (/Needs authentication/i.test(status)) return "Claude Code: sign in to Talonic from /mcp."
  } catch {
    /* The Claude CLI is optional. */
  }
  return "Claude Code: connection unverified. Check /mcp in Claude Code."
}

export async function codexReplies(
  enabled: boolean,
  out: (line: string) => void,
  err: (line: string) => void,
  all = false,
  claudeOnlyKey?: string,
) {
  if (process.platform !== "darwin") {
    err("Automatic reply checks require macOS.")
    return 1
  }
  const since = enabled ? Date.now() : null
  let state: "starting" | "ready" | "paused" = "starting"
  if (all && !enabled) {
    out(await listenerStatus(undefined, !!claudeOnlyKey))
    out(claudeReadiness())
  }
  const listener =
    all && enabled
      ? await watchClaude(undefined, () => `${claudeOnlyKey ? "claude" : "tee"} ${state}`).catch(
          () => null,
        )
      : undefined
  if (listener === null) {
    err("Could not open a private Tee listener on this Mac.")
    return 1
  }
  if (listener) {
    const stop = () => {
      listener.close()
      process.exit(0)
    }
    process.once("SIGINT", stop)
    process.once("SIGTERM", stop)
  }
  if (enabled && all)
    out(
      "Listening for new Tee replies in " +
        (claudeOnlyKey ? "Claude Code" : "Codex and Claude Code") +
        ". Turns can use credits. Press Control-C to stop.",
    )
  else if (enabled)
    out(
      "Listening for new Slack replies to open NodeTerm Codex sessions. Turns can use credits. Press Control-C to stop.",
    )
  const sources = new ReplySources()
  let delay = 12000
  do {
    const startedAt = performance.now()
    try {
      if (claudeOnlyKey) {
        const rows = extras(
          await apiJson(() => claudeOnlyKey, undefined, "GET", "/v1/thread/work", {
            params: { sessions: true, replies_only: true },
            ...(enabled ? { headers: { Prefer: "wait=8" } } : {}),
            signal: AbortSignal.timeout(10000),
          }),
        )
        if (since === null) {
          out("Tee reply checks are available. No sessions were started.")
          return 0
        }
        if (state !== "ready") out("Connected. Waiting for replies.")
        state = "ready"
        let woken = false
        for (const row of rows)
          if (
            row.client === "claude" &&
            current(row, since, Date.now()) &&
            listener?.wake(row, claimReply)
          ) {
            woken = true
            out("Signalled an open Claude Code hook. Check the original session for progress.")
          }
        delay = sources.delay(performance.now() - startedAt, woken)
      } else {
        const link = await connect()
        try {
          const result = await pollReplies(
            link.rpc,
            since,
            attached,
            claimReply,
            all,
            listener,
            sources,
            err,
          )
          if (!enabled) {
            out(
              "Tee verified reply access in " +
                result.ready +
                " of " +
                result.open +
                (all
                  ? " loaded Codex terminals. No turns started."
                  : " open NodeTerm sessions. No turns started."),
            )
            if (result.ready !== result.open) {
              err(
                "Some terminals could not read replies. Check /mcp and the Talonic Activity prompt hook in /hooks.",
              )
              return 1
            }
            return 0
          }
          if (state !== "ready") out("Connected. Waiting for replies.")
          state = "ready"
          if (result.woken)
            out("Signalled an open Claude Code hook. Check the original session for progress.")
          if (result.started)
            out(
              "Codex accepted " +
                result.started +
                " turn request(s). Check the original session for progress.",
            )
          delay = sources.delay(performance.now() - startedAt, !!(result.started || result.woken))
        } finally {
          link.close()
        }
      }
    } catch (e) {
      if (state !== "paused")
        err(
          e instanceof ReadinessError
            ? e.message
            : all
              ? "Could not check Tee replies. Check your Talonic connection and the original session before retrying."
              : "Could not confirm pickup. Check NodeTerm, Codex sign-in, Talonic Activity and the hosted Talonic connection. Check the original session before retrying.",
        )
      if (!enabled) return 1
      state = "paused"
      delay = Math.min(30000, Math.max(12000, delay * 2))
    }
    await sleep(delay)
  } while (enabled)
  return 0
}

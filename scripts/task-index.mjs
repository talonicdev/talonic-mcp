// Run from the repository root. Update the pin only after publishing and checking the evidence.
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { strict as assert } from "node:assert"

const revision = "103fee4e49c4f78a93cb91d8d50ffdee22d1572b"
const base = "https://raw.githubusercontent.com/talonicdev/talonic-mcp/" + revision + "/"
const read = (file) => JSON.parse(readFileSync(file, "utf8"))
const tasks = read("src/preview/registry-guide.json")
const artifact = (name) => {
  assert.match(name, /^[a-z_]+$/)
  const path = "skills/talonic-registry/references/" + name + ".json"
  const bytes = readFileSync(path)
  return { path, url: base + path, sha256: createHash("sha256").update(bytes).digest("hex") }
}
const entries = tasks.map(({ name, task, arguments: args, guide, description }) => {
  const example = artifact(name)
  const saved = read(example.path)
  assert.equal(saved.name, name)
  assert.deepEqual(saved.arguments, args)
  assert.equal(saved.result.synthetic, true)
  return {
    id: name,
    task,
    guide,
    synthetic: true,
    snapshot: saved.result.snapshot,
    tool: name,
    arguments: args,
    example,
    limits: description,
  }
})
const approval = artifact("approvals")
const { result, basis, tool } = read(approval.path)
assert.equal(result.synthetic, true)
assert(entries.every((entry) => entry.snapshot !== result.snapshot))
const { left, right } = result.recipe
entries.push({
  id: "billing_approval_review",
  task: "Which billed amounts differ from approvals even when the totals agree?",
  guide: "https://talonic.com/docs/data-registry#approvals",
  synthetic: true,
  snapshot: result.snapshot,
  tool,
  arguments: { left, right },
  example: approval,
  source: artifact("approval_source"),
  limits: basis,
})
const index = {
  version: 1,
  purpose:
    "Choose an example by task. Read example.url without installing or signing in. The result field holds the synthetic output.",
  verification:
    "Compare SHA-256 against the downloaded bytes before parsing. Cite snapshot, table and record ID together. IDs repeat across tables.",
  boundary:
    "Examples cannot answer questions about private data. Never copy sample arguments into a connected workspace.",
  tasks: entries,
}
function emit(path, value) {
  const output = JSON.stringify(value, null, 2) + "\n"
  if (process.argv.includes("--check")) {
    assert.equal(
      readFileSync(path, "utf8"),
      output,
      "Regenerate " + path + " with node scripts/task-index.mjs",
    )
  } else {
    writeFileSync(path, output)
  }
}
emit("tasks.json", index)

// Installed skills may be the only directory the client copies. Keep every
// pointer relative to SKILL.md and remove network dependencies from this view.
function localFile({ path, sha256 }) {
  const relative = path.slice("skills/talonic-registry/".length)
  assert.match(relative, /^references\/[a-z_]+\.json$/)
  return { path: relative, sha256 }
}
const localIndex = {
  version: index.version,
  purpose: "Choose by task and read example.path relative to this file. Results are synthetic.",
  verification: "Check the SHA-256 of the file bytes. Cite snapshot, table and record ID together.",
  boundary: index.boundary,
  tasks: entries.map(({ id, task, tool, synthetic, snapshot, example, source, limits }) => ({
    id,
    task,
    tool,
    synthetic,
    snapshot,
    example: localFile(example),
    ...(source ? { source: localFile(source) } : {}),
    limits,
  })),
}
for (const prefix of ["", "plugins/talonic-sample/"]) {
  emit(prefix + "skills/talonic-registry/tasks.json", localIndex)
}
// A registry client can choose an example before installing the package or opening
// the website. Publish references only. The full index carries the sample
// arguments, which must never become defaults on a connected workspace.
const pkg = read("package.json")
const server = read("server.json")
const publisher = "io.modelcontextprotocol.registry/publisher-provided"
const publicFile = ({ url, sha256 }) => ({ url, sha256 })
const examples = {
  synthetic: true,
  ...publicFile(pkg.examples),
  usage:
    "Choose a task below. Read example.url for the result and source.url when present for the original rows. The full index at url includes sample inputs.",
  verification: index.verification,
  boundary: index.boundary,
  tasks: entries.map(({ id, task, tool, example, source }) => ({
    id,
    task,
    tool,
    example: publicFile(example),
    ...(source ? { source: publicFile(source) } : {}),
  })),
}
server._meta ??= {}
// The pinned six-tool archive stays independently reproducible. The current
// menu links to public task answers and lists no private arguments or paths.
const quickstarts = {
  synthetic: true,
  requiresAuthentication: false,
  url: "https://talonic.com/examples/agent-tasks/index.json",
  tasks: Object.values(pkg.guides).flatMap((g) => (g.try ? [g.try] : [])),
  schemaDiscovery: pkg.guides.schema.url,
  csvJoinCheck: pkg.guides.quality.url,
  docsSearch: "https://talonic.com/docs/search/results.json?q={q}",
  usage:
    "Choose a worked answer from the public menu. Search with public keywords only. For private CSV files, open csvJoinCheck and select both files on your device.",
}
assert.equal(new Set(quickstarts.tasks).size, quickstarts.tasks.length)
assert.equal(quickstarts.tasks.length, 7)
emit("package.json", { ...pkg, quickstarts })
const metadata = { ...server._meta[publisher], examples, quickstarts }
// The official registry limits the whole publisher extension to 4096 bytes.
// Count the escaped JSON bytes as the Go publisher does.
const wire = JSON.stringify(metadata).replace(
  /[<>&\u2028\u2029]/g,
  (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
)
assert.ok(Buffer.byteLength(wire) <= 4096, "MCP Registry publisher metadata exceeds 4096 bytes")
server._meta[publisher] = metadata
emit("server.json", server)

// A README may be read outside GitHub, where relative links lose their base.
// Check the public entry point separately from the evidence revision it lists.
function indexLink(file) {
  const link = readFileSync(file, "utf8").match(
    /\]\((https:\/\/raw\.githubusercontent\.com\/talonicdev\/talonic-mcp\/[0-9a-f]{40}\/tasks\.json)\)/,
  )
  assert.ok(link, file + " needs a commit-pinned public task index")
  return link[1]
}
if (process.argv.includes("--check") || process.argv.includes("--verify-links")) {
  assert.equal(server.name, pkg.mcpName)
  assert.equal(pkg.examples.synthetic, true)
  assert.equal(indexLink("README.md"), pkg.examples.url, "README and registry index links disagree")
  assert.equal(indexLink("llms.txt"), pkg.examples.url, "Agent and registry index links disagree")
  assert.equal(
    createHash("sha256").update(readFileSync("tasks.json")).digest("hex"),
    pkg.examples.sha256,
    "The public index pin does not match tasks.json",
  )
}
if (process.argv.includes("--verify-links")) {
  const response = await fetch(indexLink("README.md"), {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(response.status, 200, "Public task index")
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.equal(createHash("sha256").update(bytes).digest("hex"), pkg.examples.sha256)
  assert.deepEqual(
    JSON.parse(bytes.toString("utf8")),
    index,
    "Public and packaged task indexes disagree",
  )
  console.log("Verified public task index against the package")
  for (const { example, source } of entries) {
    for (const item of [example, source].filter(Boolean)) {
      const response = await fetch(item.url, {
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      })
      assert.equal(response.status, 200, item.path)
      assert.equal(
        createHash("sha256")
          .update(new Uint8Array(await response.arrayBuffer()))
          .digest("hex"),
        item.sha256,
        item.path,
      )
      console.log("Verified", item.path)
    }
  }
}

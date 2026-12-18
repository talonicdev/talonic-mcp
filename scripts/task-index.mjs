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
const output = JSON.stringify(index, null, 2) + "\n"
if (process.argv.includes("--check")) {
  assert.equal(
    readFileSync("tasks.json", "utf8"),
    output,
    "Regenerate tasks.json with node scripts/task-index.mjs",
  )
} else {
  writeFileSync("tasks.json", output)
}
if (process.argv.includes("--verify-links")) {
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

import { createRequire } from "node:module"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { execFileSync, spawnSync } from "node:child_process"
import assert from "node:assert/strict"
const require = createRequire(import.meta.url)
const index = require("@talonic/mcp/tasks.json")
const root = dirname(require.resolve("@talonic/mcp/tasks.json"))
const read = (p) => readFileSync(join(root, p))
// Source builds may clear dist/. The npm tarball must still carry the standalone checker.
const browser = read("dist/talonic-csv.html").toString()
const [, inline] = browser.match(/<script>([\s\S]+?)<\/script>/) ?? []
assert(inline)
assert(
  browser.includes(
    "script-src 'sha256-" + createHash("sha256").update(inline).digest("base64") + "'",
  ),
)
assert(browser.includes("connect-src 'none'"))
assert.doesNotMatch(browser, /@@[A-Z]+@@|<script[^>]+src=/i)
assert(read("README.md").toString().includes("dist/talonic-csv.html"))
assert(read("offline/csv/README.md").toString().includes("build:csv"))
console.log("Packed offline browser file matches its embedded script hash")
// npm view reads the published manifest, independently of CLI installation.
const manifest = JSON.parse(read("package.json"))
const { examples: preview } = manifest
assert.equal(preview.synthetic, true)
assert.match(
  preview.url,
  /^https:\/\/raw\.githubusercontent\.com\/talonicdev\/talonic-mcp\/[a-f0-9]{40}\/tasks\.json$/,
)
assert.equal(preview.sha256, createHash("sha256").update(read("tasks.json")).digest("hex"))
// npm 10 can concatenate the description once per search term. Keep the
// command delimited even when the next copy begins immediately after it.
assert.match(manifest.description.repeat(2), /\bnpm view @talonic\/mcp examples --json\s/)
for (const path of ["README.md", "llms.txt"]) {
  assert(
    read(path)
      .toString()
      .includes("](" + preview.url + ")"),
    path,
  )
}
const guideTools = {
  database: "talonic_ask",
  permissions: "talonic_discover_data",
  search: "talonic_search_across_sources",
  capture: "talonic_extract",
  reconciliation: "talonic_reconcile_records",
  apps: "talonic_list_apps",
  draft: "talonic_build_app_draft",
}
for (const [key, tool] of Object.entries(guideTools)) {
  const entry = manifest.guides[key]
  assert.equal(entry.tool, tool)
  assert.match(entry.url, /^https:\/\/talonic\.com\/docs\/(workflows|data-registry)\/[a-z-]+$/)
  assert(entry.question.endsWith("?") && entry.check.length > 10)
  for (const file of ["README.md", "llms.txt"]) {
    const doc = read(file).toString()
    assert(doc.includes("npm view @talonic/mcp guides --json"))
    assert(doc.includes("](" + entry.url + ")"), key)
  }
}
const cli = (...args) =>
  execFileSync(
    process.execPath,
    ["--require", join(root, "scripts/offline/block.cjs"), join(root, "dist/server.js"), ...args],
    { env: {}, encoding: "utf8", timeout: 15000 },
  )
const local = JSON.parse(read("skills/talonic-registry/tasks.json"))
assert.deepEqual(
  index.tasks.map((t) => t.id),
  local.tasks.map((t) => t.id),
)
const names = require("@talonic/mcp/registry-guide.json").map((task) => task.name)
assert(names.length > 0)
assert.deepEqual(index.tasks.map((t) => t.id).sort(), [...names, "billing_approval_review"].sort())
for (const entry of index.tasks)
  for (const kind of ["example", "source"]) {
    if (!entry[kind]) continue
    const ref = entry[kind],
      copy = local.tasks.find((t) => t.id === entry.id)[kind]
    assert.equal("skills/talonic-registry/" + copy.path, ref.path)
    assert.equal(copy.sha256, ref.sha256)
    assert.equal(createHash("sha256").update(read(ref.path)).digest("hex"), ref.sha256)
  }
console.log("Verified both indexes, examples and approval source")
const runnable = JSON.parse(cli("--guide", "--json"))
const weekly = runnable.weekly_csv
assert.equal(weekly.synthetic, true)
assert.equal(weekly.guide, read("examples/replay-check/weekly.md").toString())
assert.deepEqual(Object.keys(weekly.files).sort(), ["approved.csv", "invoiced.csv", "revised.csv"])
for (const [file, contents] of Object.entries(weekly.files)) {
  assert.equal(contents, read("examples/replay-check/" + file).toString())
}
for (const file of ["README.md", "llms.txt"]) {
  assert(read(file).toString().includes("examples/replay-check/weekly.md"))
}
console.log("Weekly guide and three local inputs match the installed CLI")

assert.deepEqual(
  runnable.tasks.map(({ cli, mcp, ...task }) => task),
  index.tasks,
)

// Resolve the SDK from the isolated installation, even when it is nested.
const installed = createRequire(join(root, "package.json"))
const { Client } = installed("@modelcontextprotocol/sdk/client/index.js")
const { StdioClientTransport } = installed("@modelcontextprotocol/sdk/client/stdio.js")
const executable = [
  "--require",
  join(root, "scripts/offline/block.cjs"),
  join(root, "dist/server.js"),
]

async function checkMcp(task, expected) {
  const { args, omit_env, paginated } = task.mcp
  assert.deepEqual(omit_env, ["TALONIC_API_KEY"])
  assert.deepEqual(args, [
    task.id === "billing_approval_review" ? "--sample-approvals" : "--sample",
  ])
  const client = new Client({ name: "installed-discovery-check", version: "1" })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [...executable, ...args],
    env: {},
  })
  const call = async (tool, input) => {
    const reply = await client.callTool({ name: tool, arguments: input })
    assert(!reply.isError, task.id)
    const result = reply.structuredContent
    assert.equal(result.synthetic, true)
    assert.equal(result.snapshot, task.snapshot)
    return result
  }
  try {
    await client.connect(transport)
    // The sample handshake is compiled by tsup. An old build can otherwise
    // disagree with the tarball after a release version change.
    assert.equal(client.getServerVersion()?.version, manifest.version, task.id)
    const uri = "talonic://docs/registry/tasks.json"
    assert(client.getInstructions().includes(uri))
    const { resources } = await client.listResources()
    assert.equal(resources.find((r) => r.uri === uri)?.mimeType, "application/json")
    const [resource] = (await client.readResource({ uri })).contents
    assert.equal(resource.mimeType, "application/json")
    const sample = JSON.parse(resource.text)
    assert.equal(sample.snapshot, task.snapshot)
    assert.equal(sample.synthetic, true)
    const here = runnable.tasks.filter((entry) => entry.snapshot === sample.snapshot)
    const other = runnable.tasks.filter((entry) => entry.snapshot !== sample.snapshot)
    assert.deepEqual(
      sample.tasks.map((entry) => entry.id),
      here.map((entry) => entry.id),
    )
    assert.deepEqual(
      sample.other_sample.tasks,
      other.map(({ id, task, mcp }) => ({ id, task, args: mcp.args })),
    )
    const example = sample.tasks.find((entry) => entry.id === task.id)
    assert.equal(example.tool, task.tool)
    assert.deepEqual(example.arguments, task.arguments)
    assert.equal(example.paginated, paginated)
    const { tools } = await client.listTools()
    const tool = tools.find((entry) => entry.name === example.tool)
    assert.deepEqual(tool.inputSchema.examples, [example.arguments], task.id)
    const first = await call(tool.name, tool.inputSchema.examples[0])
    assert.equal(paginated, Array.isArray(first.evidence))
    if (paginated) {
      while (first.next !== null) {
        assert.equal(first.next, first.evidence.length)
        assert(first.next < first.total)
        const page = await call(example.tool, {
          ...example.arguments,
          offset: first.next,
          digest: first.digest,
        })
        assert.equal(page.digest, first.digest)
        assert.equal(page.total, first.total)
        assert(page.evidence.length > 0)
        first.evidence.push(...page.evidence)
        first.next = page.next
      }
      assert.equal(first.evidence.length, first.total)
    }
    // The approval example is a complete CLI report. MCP adds paging and scope.
    for (const [field, value] of Object.entries(expected)) {
      assert.deepEqual(first[field], value, task.id + " MCP field " + field)
    }
  } finally {
    await client.close()
  }
}

for (const task of runnable.tasks) {
  const approval = task.id === "billing_approval_review"
  assert.deepEqual(task.cli.args, approval ? ["--check-approvals"] : ["--try", task.tool])
  assert.equal(task.cli.expected_exit, approval ? 2 : 0)
  const run = spawnSync(process.execPath, [...executable, ...task.cli.args], {
    env: {},
    encoding: "utf8",
    timeout: 15000,
  })
  assert.equal(run.status, task.cli.expected_exit, run.stderr)
  const actual = task.cli.result_path.reduce((value, key) => value[key], JSON.parse(run.stdout))
  if (approval) delete actual.checked_at
  const expected = JSON.parse(read(task.example.path)).result
  assert.deepEqual(actual, expected, task.id + " CLI result")
  await checkMcp(task, expected)
  console.log("CLI and MCP resource reproduced", task.id)
}
const examples = JSON.parse(cli("--try")).examples
assert.deepEqual(
  examples.map((example) => example.name),
  names,
)
for (const x of examples) {
  const ref = index.tasks.find((t) => t.id === x.name).example
  assert.deepEqual(x, JSON.parse(read(ref.path)))
}
console.log("All CLI examples reproduced")
assert.equal(cli("--guide"), read("llms.txt").toString())
console.log("Agent guide matches installed CLI")

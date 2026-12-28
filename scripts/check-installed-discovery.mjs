import { createRequire } from "node:module"
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { execFileSync, spawnSync } from "node:child_process"
import assert from "node:assert/strict"
const require = createRequire(import.meta.url)
const index = require("@talonic/mcp/tasks.json")
const root = dirname(require.resolve("@talonic/mcp/tasks.json"))
const read = (p) => readFileSync(join(root, p))
// Include only the reviewed runtime entries, declarations and local browser artifact.
// tsup names the common declaration after its content. Require one copy and
// ensure both entry points refer to it so the browser and Node types agree.
const typeChunk = read("dist/csv.d.ts").toString().match(/\.\/(csv-files-[A-Za-z0-9_-]+)\.js/)?.[1]
assert(typeChunk, "The CSV declarations must reference a single shared type file")
assert(read("dist/csv-browser.d.ts").toString().includes("./" + typeChunk + ".js"))
assert.deepEqual(readdirSync(join(root, "dist")).sort(), [
  "content.d.ts",
  "content.js",
  "csv-browser.d.ts",
  "csv-browser.js",
  typeChunk + ".d.ts",
  "csv.d.ts",
  "csv.js",
  "http-server.js",
  "index.d.ts",
  "index.js",
  "server.js",
  "talonic-csv.html",
])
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
assert(browser.includes('id="pairInput"') && browser.includes('id="saveCheck"'))
assert(read("examples/join-check/check-join.sql").toString().includes("units_after_join"))
// Verify the installed example without contacting the public service during npm checks.
const example = "examples/schema-discovery/check.mjs"
const sampleGuide = read("examples/schema-discovery/README.md").toString()
assert(sampleGuide.includes(example))
assert(sampleGuide.includes(example + " --fields"))
// Extra inputs must fail before any connection. The public example has a fixed question.
const disallowed = spawnSync(process.execPath, [
  "--require", join(root, "scripts/offline/block.cjs"), join(root, example), "--fields", "private.csv",
], {encoding: "utf8", timeout: 5000})
assert.equal(disallowed.status, 1)
assert.match(disallowed.stderr, /Only --fields is accepted/)
assert(!disallowed.stderr.includes("private.csv"))
for (const command of ["npx @talonic/node@latest sample", "python -m talonic sample --pretty"]) {
  assert(sampleGuide.includes(command))
  assert(read("README.md").toString().includes(command))
}
assert(read(example).toString().includes("https://mcp.talonic.com/sample"))
execFileSync(process.execPath, ["--check", join(root, example)])
const inspected = JSON.parse(
  execFileSync(
    process.execPath,
    [
      "--require",
      join(root, "scripts/offline/block.cjs"),
      join(root, "dist/server.js"),
      "--inspect-csv",
      join(root, "examples/join-check/shipments.csv"),
      join(root, "examples/join-check/updates.csv"),
    ],
    { env: {}, encoding: "utf8", timeout: 15000 },
  ),
)
assert.equal(inspected.overlapping_pairs, 1)
const [pair] = inspected.candidates
assert.equal(pair.matched_cardinality, "one_to_many")
assert.equal(pair.inner_join_rows, 3)
assert.deepEqual(pair.first_multiplied_left, [{ record: 1, copies: 2 }])
assert.deepEqual(pair.first_unmatched_left, [3, 4])
assert.deepEqual(pair.first_unmatched_right, [4])
console.log("Packed offline browser file matches its embedded script hash")
// npm view reads the published manifest, independently of CLI installation.
const manifest = JSON.parse(read("package.json"))
const { examples: preview } = manifest
assert.equal(preview.synthetic, true)
assert.equal(preview.implement.url, "https://talonic.com/agents/implement.json")
for (const path of ["README.md", "llms.txt"]) {
  assert(read(path).toString().slice(0, 1024).includes("](" + preview.implement.url + ")"), path)
}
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
  quality: "talonic_reconcile_records",
  schema: "talonic_discover_data",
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
// The two commands in the schema guide must also work without the new task menu.
const guide = read("examples/schema-discovery/README.md").toString()
assert(guide.includes("--try talonic_discover_data") && guide.includes("--check-sample"))
const inventory = JSON.parse(cli("--try", "talonic_discover_data")).examples
assert.equal(inventory.length, 1)
assert.equal(inventory[0].name, "talonic_discover_data")
assert.equal(inventory[0].result.synthetic, true)
assert.deepEqual(inventory[0].result.tables.map((t) => t.id).sort(), [
  "Maintenance/issues",
  "Maintenance/jobs",
  "Property/properties",
])
const firstLink = JSON.parse(cli("--check-sample"))
assert.equal(firstLink.synthetic, true)
assert.equal(firstLink.counts.matched, 32)
assert.equal(firstLink.comparison.complete_one_to_one, true)
assert.equal(firstLink.comparison.basis, "key_only")
assert.equal(firstLink.snapshot, inventory[0].result.snapshot)
assert.deepEqual(firstLink.recipe.left, { table_id: "Maintenance/jobs", key: "IssueId" })
assert.deepEqual(firstLink.recipe.right, { table_id: "Maintenance/issues", key: "IssueId" })
const exampleDoc = read("examples/join-check/README.md").toString()
assert(exampleDoc.includes("--inspect-csv shipments.csv updates.csv"))
for (const doc of [guide, exampleDoc]) assert(doc.includes("When to use a different tool"))
const { MCP_SCHEMA_DISCOVERY_SKILL: schemaSkill } = await import("@talonic/mcp/content")
const schemaGuide = read("skills/talonic-schema-discovery/SKILL.md").toString()
assert.equal(schemaSkill.name, "talonic-schema-discovery")
assert.equal(
  schemaGuide,
  `---\nname: ${schemaSkill.name}\ndescription: ${JSON.stringify(schemaSkill.description)}\nlicense: ${schemaSkill.license}\n---\n\n${schemaSkill.body}`,
)
assert(read("skills/talonic-schema-discovery/agents/openai.yaml").toString().includes("$talonic-schema-discovery"))
for (const term of ["talonic_discover_data", "talonic_sample_trace", "WO-50480", "FX-101839", "PRP-21346"]) {
  assert(schemaGuide.includes(term), term)
}

const joinSkill = read("skills/talonic-csv-join/SKILL.md").toString()
const joinPrompt = read("skills/talonic-csv-join/agents/openai.yaml").toString()
assert(joinPrompt.includes("$talonic-csv-join"))
assert(joinSkill.startsWith("---\nname: talonic-csv-join\n"))
assert(cli("--help").includes("--inspect-csv"))
const offlineMenu = JSON.parse(cli("try"))
const { quickstarts } = offlineMenu
for (const url of [manifest.quickstarts.csvJoinCheck, manifest.quickstarts.schemaDiscovery])
  assert(joinSkill.includes("(" + url + ")"))
assert.deepEqual(
  manifest.quickstarts.tasks,
  quickstarts.map((task) => task.id),
)
assert.equal(manifest.quickstarts.requiresAuthentication, false)
assert.equal(manifest.quickstarts.synthetic, true)
assert.equal(manifest.quickstarts.csvJoinCheck, manifest.guides.quality.url)
assert.equal(manifest.quickstarts.schemaDiscovery, manifest.guides.schema.url)
for (const name of ["README.md", "llms.txt"]) {
  const page = read(name).toString()
  assert(page.includes(manifest.quickstarts.url))
  assert(page.includes("npm view @talonic/mcp quickstarts --json"))
}
assert.deepEqual(quickstarts, JSON.parse(cli("--guide", "--json")).quickstarts)
assert.equal(new Set(quickstarts.map((t) => t.id)).size, 7)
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
for (const path of ["README.md", "llms.txt"]) {
  const instructions = read(path).toString()
  assert(instructions.includes("A workspace created at sign-up may need approval."), path)
  const trial = instructions.indexOf("POST https://api.talonic.com/v1/auth/trial")
  assert(trial >= 0 && /permission/i.test(instructions.slice(Math.max(0, trial - 210), trial)), path)
  assert(instructions.includes("shared daily limit, the reply says when they resume"), path)
  assert(instructions.includes("the fictional sample works without a key"), path)
  assert.doesNotMatch(instructions, /curl[^\n]*\/v1\/auth\/trial/i)
  assert.doesNotMatch(instructions, /50 extractions\/day|Get an API key \(30 seconds\)/i)
}
assert.deepEqual(weekly.integration, preview.csv)
assert.equal(weekly.guide, read("examples/replay-check/weekly.md").toString())
assert.deepEqual(Object.keys(weekly.files).sort(), ["approved.csv", "invoiced.csv", "revised.csv"])
for (const [file, contents] of Object.entries(weekly.files)) {
  assert.equal(contents, read("examples/replay-check/" + file).toString())
}
for (const file of ["README.md", "llms.txt"]) {
  assert(read(file).toString().includes("examples/replay-check/weekly.md"))
}
console.log("Weekly guide and three local inputs match the installed CLI")

// Verify the command and import in npm metadata from outside the source checkout.
const csvExample = "examples/replay-check/import.mjs"
assert.equal(preview.csv.run, "node node_modules/@talonic/mcp/" + csvExample)
assert.equal(preview.csv.import, "import { compareCsv } from '@talonic/mcp/csv'")
for (const path of ["README.md", "llms.txt", "examples/replay-check/weekly.md"]) {
  const copy = read(path).toString()
  assert(copy.includes("@talonic/mcp/csv") && copy.includes(preview.csv.run), path)
}
const runImport = (args) =>
  execFileSync(
    process.execPath,
    ["--require", join(root, "scripts/offline/block.cjs"), ...args, join(root, csvExample)],
    { env: {}, encoding: "utf8", timeout: 15000 },
  )
const firstRun = runImport([])
assert.equal(runImport(["--conditions=browser"]), firstRun)
const [original, corrected] = firstRun
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
assert.deepEqual(
  original.review.map((row) => row.key),
  ["A", "B"],
)
assert.deepEqual(corrected.changed, { left: false, right: true })
assert.deepEqual(corrected.review, [
  { key: "B", state: "different_amount", left: ["2"], right: ["1"], amounts: ["85", "100"] },
])
console.log("Packed JavaScript example agrees across Node and browser exports offline")

// SQLite is optional. Only the shared-view exercise needs Node 22.13+.
const [major, minor] = process.versions.node.split(".").map(Number)
if ((major === 22 && minor >= 13) || major >= 24) {
  const jobs = "examples/replay-check/jobs/shared.mjs"
  assert.equal(preview.csv.jobs, "node node_modules/@talonic/mcp/" + jobs)
  for (const path of ["README.md", "llms.txt", "examples/replay-check/jobs/README.md"])
    assert(read(path).toString().includes(preview.csv.jobs), path)
  const output = execFileSync(
    process.execPath,
    ["--require", join(root, "scripts/offline/block.cjs"), join(root, jobs), "--json"],
    { env: {}, encoding: "utf8", timeout: 15000 },
  )
  const { synthetic, expectedJobs, snapshots } = JSON.parse(output)
  assert.equal(synthetic, true)
  assert.deepEqual(expectedJobs, ["J-101", "J-102"])
  assert.equal(snapshots[1].inputs.approvals, read("examples/replay-check/jobs/job-revised.csv").toString())
  assert(Object.values(snapshots[4].inputs).every((csv) => !csv.includes("J-102")))
  assert.equal(snapshots[4].finance[0].id, "J-102")
  assert.deepEqual(
    snapshots.map(({ finance }) => finance.length),
    [2, 1, 1, 1, 1, 0],
  )
  assert.deepEqual(snapshots[1].operations.records, {
    log: ["2"],
    approvals: ["1"],
    invoices: ["2"],
  })
  console.log("Both SQLite views use the same revision across six offline scenarios")
}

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

const sampleClient = new Client({ name: "offline-task-check", version: "1" })
try {
  await sampleClient.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [
        "--require",
        join(root, "scripts/offline/block.cjs"),
        join(root, "dist/server.js"),
        "--sample",
      ],
      env: {},
    }),
  )
  const uri = "talonic://docs/registry/quickstarts.json"
  const [{ text }] = (await sampleClient.readResource({ uri })).contents
  assert.deepEqual(JSON.parse(text), offlineMenu)
  // Run the two lookups printed in the installed skill against the packaged sample.
  const lookup = async (args) => {
    assert(schemaGuide.includes(JSON.stringify(args)))
    assert(sampleGuide.includes(JSON.stringify(args)))
    const answer = await sampleClient.callTool({ name: "talonic_discover_data", arguments: args })
    const data = answer.structuredContent
    assert(!answer.isError && data?.synthetic && data.next === null)
    for (const key of ["rows", "sources", "access"]) assert(!(key in data))
    return data
  }
  const found = await lookup({ view: "tables", match: "IssueId" })
  const ids = found.tables.map(t => t.id)
  assert.deepEqual(ids, ["Maintenance/issues", "Maintenance/jobs"])
  assert(found.tables.every(t => t.column_preview.includes("IssueId")))
  for (const guide of [schemaGuide, sampleGuide]) {
    assert(guide.includes("`tables[].id` into `table_id`"))
    assert(guide.includes("without `match`, `offset` or `digest`"))
  }
  const details = await lookup({ view: "tables", table_id: ids[1] })
  assert(details.columns.includes("IssueId") && details.columns.includes("JobRef"))
  console.log("The installed skill found IssueId in two tables without a record lookup")
  assert.match(offlineMenu.scope, /Read-only/)
  const menu = await sampleClient.callTool({
    name: "talonic_explore",
    arguments: { view: "quickstarts" },
  })
  assert.deepEqual(menu.structuredContent, JSON.parse(text))
  for (const item of quickstarts) {
    assert.deepEqual(item.cli, ["try", item.id])
    const receipt = JSON.parse(cli(...item.cli))
    assert.equal(receipt.synthetic, true)
    assert.equal(receipt.task, item.id)
    assert.equal(receipt.workspace.guide, item.guide)
    assert.equal(receipt.workspace.tool, item.workspace_tool)
    assert.ok(receipt.result.check)
    assert.ok(receipt.result.answer)
    if (receipt.result.local) {
      assert.deepEqual(receipt.own_data.local_files, offlineMenu.local_files)
      assert.deepEqual(receipt.result.local, offlineMenu.local_files.cli)
      assert.equal(receipt.own_data.local_files.guide, manifest.quickstarts.csvJoinCheck)
    }
    assert.deepEqual(item.mcp, { name: "talonic_explore", arguments: { view: item.id } })
    const answer = await sampleClient.callTool(item.mcp)
    assert.equal(!!answer.isError, false)
    assert.deepEqual(answer.structuredContent, receipt)
    assert.deepEqual(JSON.parse(answer.content[0].text), receipt)
  }
  console.log("Seven installed offline tasks match across CLI and MCP")
} finally {
  await sampleClient.close()
}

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

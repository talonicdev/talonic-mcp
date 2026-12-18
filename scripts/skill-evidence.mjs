// Rebuild the portable examples from the bundled CLI. Only offline scenarios
// are accepted. The wall clock and package version are not evidence.
import { spawnSync } from "node:child_process"
import { cpSync, readFileSync, writeFileSync } from "node:fs"
function run(flag, expected) {
  const result = spawnSync(process.execPath, ["dist/server.js", flag], {
    encoding: "utf8",
    env: {},
  })
  if (result.status !== expected) throw Error("Unexpected sample exit for " + flag)
  const data = JSON.parse(result.stdout)
  if (data.synthetic !== true) throw Error("Expected synthetic output")
  return data
}
function save(name, value) {
  if (!/^[a-z_]+$/.test(name)) throw Error("Invalid example name")
  writeFileSync(
    "skills/talonic-registry/references/" + name + ".json",
    JSON.stringify(value, null, 2) + "\n",
  )
}
for (const example of run("--try", 0).examples) save(example.name, example)
const { checked_at, ...report } = run("--check-approvals", 2)
const source = JSON.parse(readFileSync("src/preview/approval-sample.json", "utf8"))
save("approvals", {
  name: "talonic_reconcile_records",
  scenario:
    "Separate approval snapshot. The five default examples do not contain the approval columns.",
  source: "approval_source.json",
  citations:
    "Use the recipe table_id to find a table by path. Each row starts with its record ID, then cells in columns order. Record IDs are not array offsets.",
  amounts: {
    left: "invoiced",
    right: "approved",
    unit: source.measure.unit,
    difference: "invoiced minus approved",
  },
  result: report,
})
save("approval_source", source)

// Both plugin clients copy only the plugin directory during installation.
cpSync("skills/talonic-registry", "plugins/talonic-sample/skills/talonic-registry", {
  recursive: true,
})

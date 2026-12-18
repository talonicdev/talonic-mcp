// Rebuild the portable examples from the bundled CLI. Only offline scenarios
// are accepted. The wall clock and package version are not evidence.
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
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
save("approvals", report)

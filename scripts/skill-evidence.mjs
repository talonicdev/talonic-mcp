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
// This fixture is GBP net. Fail generation if the unit or precision changes.
function pence(amount) {
  if (source.measure.unit !== "GBP net" || !/^-?\d+(?:\.\d{1,2})?$/.test(amount))
    throw Error("Expected GBP in pounds and pence")
  const [whole, fraction = ""] = amount.split(".")
  return BigInt(whole + fraction.padEnd(2, "0"))
}
function cite(side, entry) {
  const binding = report.recipe[side]
  return { table: binding.table_id, record_id: entry[side][0], column: binding.amount }
}
save("approvals", {
  name: "billing_approval_review",
  tool: "talonic_reconcile_records",
  synthetic: true,
  basis:
    "Match both identifier and amount. Review means at least one exception needs investigation. No payment evidence is present.",
  verification:
    "SHA-256 of UTF-8 JSON.stringify with original field order. For snapshot use the parsed source object. For digest use [[result.recipe.left,result.recipe.right],result.evidence].",
  exceptions: report.evidence
    .filter((row) => row.state !== "matched")
    .map((row) => {
      if (row.state !== "different_amount") throw Error("Review new exception type")
      const delta = pence(row.amounts[0]) - pence(row.amounts[1])
      const digits = (delta < 0n ? -delta : delta).toString().padStart(3, "0")
      return {
        key: row.key,
        snapshot: report.snapshot,
        invoiced: cite("left", row),
        approved: cite("right", row),
        invoiced_minus_approved_gbp_net:
          (delta < 0n ? "-" : "+") + digits.slice(0, -2) + "." + digits.slice(-2),
      }
    }),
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

// Refresh both task indexes before copying the rest of the portable skill.
await import("./task-index.mjs")

// Both plugin clients copy only the plugin directory during installation.
cpSync("skills/talonic-registry", "plugins/talonic-sample/skills/talonic-registry", {
  recursive: true,
})

// The website and coding clients read the same instructions.
const { MCP_SCHEMA_DISCOVERY_SKILL: skill } = await import("../dist/content.js")
writeFileSync(
  "skills/talonic-schema-discovery/SKILL.md",
  `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\nlicense: ${skill.license}\n---\n\n${skill.body}`,
)

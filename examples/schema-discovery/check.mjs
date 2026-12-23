// Node.js 18+. Use the fixed fictional column or work order only.
import assert from "node:assert/strict"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const fieldsOnly = process.argv.length === 3 && process.argv[2] === "--fields"
if (process.argv.length !== 2 && !fieldsOnly)
  throw Error("Only --fields is accepted. Do not pass files, credentials or workspace values.")
const endpoint = new URL("https://mcp.talonic.com/sample")
const client = new Client({ name: "schema-discovery-example", version: "1.0.0" })
const options = { timeout: 15_000 }

async function read(name, args) {
  const result = await client.callTool({ name, arguments: args }, undefined, options)
  assert(!result.isError && result.structuredContent?.synthetic === true, "Expected fictional data")
  return result.structuredContent
}

async function check() {
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: { credentials: "omit", redirect: "error" },
    }),
    options,
  )
  const { tools } = await client.listTools({}, options)
  const required = fieldsOnly
    ? ["talonic_discover_data"]
    : ["talonic_discover_data", "talonic_sample_trace"]
  for (const name of required) {
    assert(
      tools.find((t) => t.name === name)?.annotations?.readOnlyHint,
      "Expected a read-only sample tool",
    )
  }
  if (fieldsOnly) {
    const properties = tools.find((t) => t.name === "talonic_discover_data").inputSchema.properties
    assert(properties?.view && properties.match, "This server does not offer a field lookup")
    const field = "IssueId"
    const found = await read("talonic_discover_data", { view: "tables", match: field })
    assert(
      found.view === "tables" && found.total === 2 && found.next === null,
      "Expected the complete sample lookup",
    )
    const tables = found.tables
      .map((t) => {
        assert(t.column_preview.includes(field), "Expected an exact column name")
        return t.id
      })
      .sort()
    assert.deepEqual(tables, ["Maintenance/issues", "Maintenance/jobs"])
    console.log(JSON.stringify({ synthetic: true, source: endpoint.href, field, tables }, null, 2))
    return
  }
  const catalog = await read("talonic_discover_data", {})
  const order = "WO-50480"
  const trace = await read("talonic_sample_trace", { value: order })
  assert(
    catalog.snapshot && catalog.snapshot === trace.snapshot,
    "The sample changed. Start again.",
  )
  assert(
    trace.direct === 1 && trace.total === 3 && trace.next === null && trace.evidence?.length === 3,
    "Incomplete trace",
  )
  const [job, issue, property] = trace.evidence
  assert.deepEqual(
    trace.evidence.map(({ path, record }) => [path, record]),
    [
      ["Maintenance/jobs", 1],
      ["Maintenance/issues", 1],
      ["Property/properties", 448],
    ],
    "Unexpected source records",
  )
  // Verify both fields of each link against the catalog and the cited cells.
  function field(row, name) {
    const table = catalog.tables.find((t) => t.id === row.path)
    assert(table?.status === "ready" && table.columns.includes(name), "Field unavailable")
    const value = row.cells[name]
    assert(typeof value === "string" && value.trim(), "Missing field value")
    return value
  }
  function follow(row, ref, target, key) {
    assert.deepEqual(
      target.via,
      { path: row.path, record: row.record, ref, key },
      "Unexpected relationship",
    )
    assert.equal(field(row, ref), field(target, key), "Records do not match")
  }
  assert.equal(field(job, "JobRef"), order)
  follow(job, "IssueId", issue, "IssueId")
  follow(issue, "PropertyRef", property, "Property ID")
  assert.equal(field(issue, "IssueId"), "FX-101839")
  assert.equal(field(property, "Property ID"), "PRP-21346")
  console.log(
    JSON.stringify(
      {
        synthetic: true,
        source: endpoint.href,
        work_order: order,
        property: field(property, "Property ID"),
        evidence: trace.evidence.map(({ path, record, via }) => ({ path, record, via })),
      },
      null,
      2,
    ),
  )
}

try {
  await check()
} finally {
  await client.close()
}

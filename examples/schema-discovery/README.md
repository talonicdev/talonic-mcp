# Find real tables and fields across business systems with MCP

Which property is work order `WO-50480` for? The jobs table has no property column. Guessing a column name would give the agent the wrong query.

## Trace a work order offline

From a trusted [repository checkout](https://github.com/talonicdev/talonic-mcp) with Node.js 18+, run the following command at the repository root. It needs no package install, build, network or credentials.

```sh
node scripts/trace-sample.mjs
```

Require exit 0, `status` equal to `verified`, `synthetic` equal to `true` and `source` equal to `offline`. Look for work order `WO-50480`, issue `FX-101839`, property `PRP-21346` and the three source record IDs `1`, `1`, `448`. These IDs stay with their tables. Keep the snapshot with the citations. It identifies the parsed sample serialized with `JSON.stringify`. The file hash also includes whitespace and can differ.

For a second lookup, save this as `lookup.mjs` at the repository root and run `node lookup.mjs`.

```js
import { traceSample } from "./scripts/trace-sample.mjs"

const result = traceSample("WO-50472")
if (result.status !== "verified") throw Error("No verified sample answer")
console.log(result.property, result.citations)
```

The second order leads to `PRP-20444`, property record `148`. The module reads only `src/preview/sample.json` relative to the script. Keep both files in their original layout. They come from GitHub and are outside the npm package. An unknown reference, missing file or changed snapshot returns `unverified` without an answer. Withhold the answer in that case. An unverified result cannot establish that an order is absent. The CLI accepts no arguments. Treat missing output or a nonzero exit as a failed check.

This exercise verifies links in the fictional snapshot. For the live sample, use the next section. A private workspace requires separate authorization.

## Get the answer without setting up a client

Choose the client you already use. Both clients use the same public sample. They send a fixed fictional work order and need no workspace key or local data.

**Node.js 18 or newer**

```sh
npx @talonic/node@latest sample
```

**Python 3.10 or newer** in a virtual environment

```sh
python -m pip install "talonic>=0.1.7"
python -m talonic sample --pretty
```

Check that `synthetic` is true. Read `issue` (`FX-101839`) and `property` (`PRP-21346`), then follow the three entries in `evidence` below. Stop if a record or link is missing. This exercise cannot show what someone can read in a workspace.

## Ask the hosted MCP sample

Which tables and columns connect the job to its property? The public [sample server](https://mcp.talonic.com/) accepts this read-only request with fictional data. Keep private values out of the sample.

```sh
curl -fsS https://mcp.talonic.com/sample \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"talonic_sample_trace","arguments":{"value":"WO-50480"}}}'
```

Look for `result.structuredContent.evidence` in the response. The property is `PRP-21346`, record 448. The link uses two differently named columns, `PropertyRef` and `Property ID`. A record ID can be larger than the number of rows.

## Which tables contain IssueId?

If you only need column names, stop after this step. On the fictional sample, call `talonic_discover_data` with `{"view":"tables","match":"IssueId"}`. The two exact matches are `Maintenance/issues` and `Maintenance/jobs`. The following example makes one tool call and reads no records.

```sh
npm install --ignore-scripts @talonic/mcp
node node_modules/@talonic/mcp/examples/schema-discovery/check.mjs --fields
```

To list the columns of the second table, call the same tool with `{"view":"tables","table_id":"Maintenance/jobs"}`. Copy the chosen `tables[].id` into `table_id`. Start the new lookup without `match`, `offset` or `digest`. Use the new digest if there are more pages of columns.

## Verify the field names and both joins

The [Node.js example](./check.mjs) connects to the sample, reads its catalog with `talonic_discover_data`, then calls `talonic_sample_trace`. It checks that both answers refer to the same fictional dataset, each field exists and the two pairs of values agree. If a check fails it exits with an error. It takes no input and needs no account. Run in an empty directory with Node.js 18 or newer.

```sh
npm install --ignore-scripts @talonic/mcp
node node_modules/@talonic/mcp/examples/schema-discovery/check.mjs
```

## Inspect the sample offline

Read the [sample inventory](../../skills/talonic-registry/references/talonic_discover_data.json) and [key comparison](../../skills/talonic-registry/references/talonic_reconcile_records.json) directly. Or, with Node.js 18 or newer, run these two commands without setting an API key. The first download needs network access. Both commands use fictional records.

```sh
npx -y @talonic/mcp@latest --try talonic_discover_data
npx -y @talonic/mcp@latest --check-sample
```

Look at the returned table IDs, status and field names. In the [three source tables](https://talonic.com/registry-sample.json), each row starts with a record ID. The remaining values follow the listed columns.

| Table | Record ID | Check | Follow |
| --- | ---: | --- | --- |
| `Maintenance/jobs` | 1 | `JobRef` is `WO-50480` | `IssueId` is `FX-101839` |
| `Maintenance/issues` | 1 | `IssueId` is `FX-101839` | `PropertyRef` is `PRP-21346` |
| `Property/properties` | 448 | `Property ID` is `PRP-21346` | This is the property for that work order. |

The comparison checks the **first** relationship. All 32 jobs match an issue by `IssueId`. Check the second link separately. Different field names can identify the same property. Several issues can also point to one property. Check how many records match before adding any amounts.

## Ask about your own systems

With permission, connect the [Talonic MCP server](https://talonic.com/docs/data-registry/discover-tables-and-permissions) as the intended reader. Ask your agent to find the table IDs and fields needed to answer the question, check access, then cite the records behind each link. You can start without supplying a schema.

1. Check the current inputs of `talonic_discover_data`. If it accepts `view`, use `{"view":"tables"}` and add `match` for a known name. Inspect the returned table IDs, status and exact columns. When `next` is a number, pass it as `offset` with the returned `digest` and the same arguments until `next` is null. Use `{}` for a full inventory or on older servers. A null `sources` value means the list of connections is unknown.
2. Check what each row represents. Metadata visibility does not establish access to a record. Stop at a denied read and explain what remains unverified.
3. For an expected one-to-one link between two ready tables of up to 2,000 rows each, use `talonic_reconcile_records`. The sample arguments below work on the sample server. Use current authorized table IDs and field names on the connected server.

```json
{
  "left": { "table_id": "Maintenance/jobs", "key": "IssueId" },
  "right": { "table_id": "Maintenance/issues", "key": "IssueId" }
}
```

Follow `next` as `offset` with the same digest and inputs until `next` is null. Count the summary once. A key match does not establish that amounts agree or that all records exist in both systems. Recheck if the source changes.

## When to use a different tool

One database with a known schema may need only its native catalog and a read-only query. With two local exports, [compare CSVs with different ID columns](../join-check/README.md) before connecting anything. Use the connected workflow for questions that span systems and need evidence tied to the current reader.

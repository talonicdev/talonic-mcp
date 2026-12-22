# Compare CSV files in JavaScript or TypeScript

Run the [example](./import.mjs) with the three fictional exports included in the package.

```sh
npm install --ignore-scripts --save-exact @talonic/mcp@0.1.173
node node_modules/@talonic/mcp/examples/replay-check/import.mjs
```

Both totals are 170. The first run flags A and B. After the correction only B differs, at invoice record 2 and approval record 1.

## Using your own exports

Use the ESM import in a Node project. The installed package includes TypeScript declarations. The browser entry accepts selected Files in a secure context through a bundler that resolves the `browser` condition. The comparison reads only the inputs you pass. It never opens a path, contacts a server or starts MCP.

```js
import { readFile } from "node:fs/promises"
import { compareCsv } from "@talonic/mcp/csv"

const invoices = await readFile("invoiced.csv")
const first = await compareCsv(invoices, await readFile("approved.csv"), {
  left: { key: "ID", amount: "InvoiceNet" },
  right: { key: "Ref", amount: "ApprovedNet" },
})
const next = await compareCsv(invoices, await readFile("revised.csv"), first.report.recipe)
for (const { report, sameBytes } of [first, next]) {
  if (sameBytes || report.status === "empty") throw Error("Check the two source exports.")
  console.log(report.status, report.evidence.filter(row => row.state !== "matched"))
}
```

- Pass two independent UTF-8 byte arrays, Buffers or Files. A repeated input object or two files with the same name and contents are rejected. `sameBytes` flags identical bytes from separate inputs. Check that the sources are independent.
- Use exact column names. Omit both amount columns for a key-only check. For localized values add `locale` and, when all amounts include it, `currency` to the rules. Duplicates, missing keys and invalid amounts require review. Missing evidence cannot justify a total.
- `report.status` is `review`, `matched` or `empty`. Evidence cites one-based data records, excluding headers and empty lines. Two exports can omit the same job. Verify the expected list, time period and units separately.
- Save `report.recipe` privately to reuse the CLI or browser rules. `changed_since_baseline` compares file fingerprints. A reorder can change the fingerprint without changing a value. Keep reports private.
- Invalid inputs reject the promise with `CsvInputError`. Each file is limited to 2,000 data records, 8 MiB and 1 MiB per record. The import and browser also limit width to 512 columns, 400,000 commas and 32 million bytes of repeated encoded headers per file. Use the CLI for wider exports.

See [the CLI walkthrough](./weekly.md) for the corresponding command and exit codes.

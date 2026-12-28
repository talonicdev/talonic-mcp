# Compare CSV files in JavaScript or TypeScript

Try the [example](./import.mjs) in a fresh npm project. It uses three fictional exports. The [machine-readable setup guide](https://talonic.com/agents/implement.json) includes a direct import check and a project starter under `embed`. Both examples below use the same library version so you can continue in the same project.

```sh
npm install --ignore-scripts --no-audit --save-exact --save-prod @talonic/mcp@0.1.184
node node_modules/@talonic/mcp/examples/replay-check/import.mjs
```

Both totals are 170. The first run flags A and B. After the correction only B differs, at invoice record 2 and approval record 1.

The starter checks IDs and optional amounts. A matching amount cannot establish currency, unit, whether every row was supplied or whether a payment was approved. Verify those separately.

## Add a check to an existing project

For recurring comparisons, save [the standalone initializer](https://github.com/talonicdev/talonic-mcp/blob/784d3db111787b7974bbc8b8ecf90cf64a3aa1dc/examples/replay-check/init-talonic-compare.mjs) from this repository in a tools directory. Use Node.js 22.13 or later. The initializer linked here is independent of the copy bundled with an earlier release. Use a trusted npm project with a package.json and permission to add files.

An existing exact `@talonic/mcp` pin of `0.1.181`, `0.1.182`, `0.1.183` or `0.1.184` stays in place. The command returns that `version` and no install command. Keep the existing package manager and lockfile. A new project without a pin starts at `0.1.184`. An earlier generated folder waiting for its first install keeps its original version. Ranges, tags and untested versions need review.

With a local repository checkout, run `node /path/to/talonic-mcp/examples/replay-check/init-talonic-compare.mjs .` from the target project. To fetch just the initializer into a temporary directory on macOS or Linux, verify the reviewed bytes before running them.

```sh
(
  set -eu
  tmp=$(mktemp -d)
  file="$tmp/init-talonic-compare.mjs"
  curl -fsS https://raw.githubusercontent.com/talonicdev/talonic-mcp/784d3db111787b7974bbc8b8ecf90cf64a3aa1dc/examples/replay-check/init-talonic-compare.mjs -o "$file"
  node --input-type=module -e '
    import { readFileSync } from "node:fs"
    import { createHash } from "node:crypto"
    const sha = createHash("sha256").update(readFileSync(process.argv[1])).digest("hex")
    if (sha !== "3a0e8e52aa17a912f20351c3272a6c026da227c9b08a0b0e505a7105c188dffb") throw Error("Initializer changed. Review before running.")
  ' "$file"
  node "$file" .
)
```

It creates `talonic-compare/compare.mjs` and `talonic-compare/check.mjs` and prints one JSON object. No prompt, install, sign-in or upload occurs. Run the returned `npm_install` argument list in `cwd` if present and authorized. If the exact dependency is already declared, use the project's normal lockfile install. Then run the returned `check` command. For a new production dependency in a project with no earlier setup, run

```sh
npm install --ignore-scripts --no-audit --save-exact --save-prod @talonic/mcp@0.1.184
node talonic-compare/check.mjs
```

Use `--dev-only` on the initializer only for a development check. Production installs can omit dev dependencies. A repeated run leaves matching files unchanged. Exit 3 means a conflict with existing files, dependency declarations or package manager settings. For a different package manager, pin the library with that manager before running the initializer. The starter checks common project markers through a Git submodule up to the nearest Git directory or the user’s home boundary. Always confirm the installation command fits the workspace. Inspect the conflict and preserve local edits. If the project has moved to another tested version, generate a fresh copy in a separate directory with that exact pin. Review the differences and test the caller before adopting any changes. Exit 0 from generation still reports `verified: false`. Keep the lockfile and check the actual caller in a clean checkout.

Run the check after every dependency change. It compares the declared and resolved versions and exercises the import. The caller itself does not check the installed version on each comparison. A version label cannot establish package integrity. Use the reviewed lockfile for that.

In an ES module in the project root, use exact column names for independent UTF-8 exports with one record per ID.

```js
import { compareFiles } from "./talonic-compare/compare.mjs"

try {
  const result = await compareFiles("invoiced.csv", "approved.csv", {
    left: { key: "ID", amount: "InvoiceNet" },
    right: { key: "Ref", amount: "ApprovedNet" },
  })
  if (result.ok !== true) process.exitCode = 2
} catch {
  process.exitCode = 1
}
```

Exit 1 means no result. Exit 2 requires review. Only `ok: true` confirms a match under these rules. Withhold on errors or identical bytes. Inspect `result.report.evidence` privately. Omit both amounts to compare only keys. Use the direct import below for locale, currency and saved recipes. Neither method establishes completeness of the exports.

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

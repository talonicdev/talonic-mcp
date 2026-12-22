# Give a colleague a weekly CSV check

## Run the command-line example

You can compare invoices with approvals on a laptop without maintaining a script or opening a Talonic account. The same saved settings work when next week’s files arrive. A person still needs to confirm that both exports cover the intended period and currency.

Use Node.js 22 and npm. Copy [invoiced.csv](./invoiced.csv), [approved.csv](./approved.csv) and [revised.csv](./revised.csv) into a fresh private folder. Open a terminal there. npm may download the pinned package. The comparison runs locally and sends neither file to Talonic. If you already installed version 0.1.173 or later of the CLI, replace `npx -y @talonic/mcp@0.1.173` with `talonic-mcp` to run offline. On Windows, use Command Prompt for the redirection step.

**Run each command separately.** All three examples intentionally exit with code 2 because the invoices need review. Some shells stop on that code. Exit 1 means the command failed. Stop and discard any partial output.

## Save the rules once

Choose a new filename. The shell replaces any existing file at the output path.

```sh
npx -y @talonic/mcp@0.1.173 --compare-csv invoiced.csv ID approved.csv Ref --amount InvoiceNet ApprovedNet --recipe-only > rules.json
```

Open `rules.json` and check that it contains the two key names, amount columns and baseline file fingerprints. Keep it private. The recipe saves settings. It doesn’t store the invoice rows or schedule a job.

## Check the first report

```sh
npx -y @talonic/mcp@0.1.173 --check-csv rules.json invoiced.csv approved.csv --review
```

Both totals are 170. Invoice A is 15 above approval and B is 15 below. Investigate both differences even though they cancel out.

## Hand over the next run

Give the authorized reviewer the settings and this command. Keep the invoices on the left. Replace only the filenames when the columns and formats stay the same.

```sh
npx -y @talonic/mcp@0.1.173 --check-csv rules.json invoiced.csv revised.csv --review
```

Only the approvals file changed. A now matches. B is still 15 below approval. Its invoice is data record 2 and its approval moved to record 1. Count records after the header, skipping empty lines. Quoted newlines stay inside a record.

## Decide whether to use the result

Check the number of records on both sides against the original exports. A quoted note can span two lines in a single record. If one file mixes line endings, use version 0.1.173 or later and rerun both originals. Changing just the line endings can change the file fingerprints even if the parsed values stay the same.

- Exit 0 means the supplied keys and requested amounts agree. Check period coverage separately. Rows absent from both exports can escape a pairwise comparison.
- Exit 2 means review or empty input. Inspect the report for duplicate or missing keys. Withhold a conclusion if coverage is incomplete. Keep the report private.
- Exit 1, missing output or an unexpected exit code means stop. Never carry forward a previous result.

Use distinct UTF-8 comma-separated files with unique nonblank headers. The limit per file is 2,000 data records and 8 MiB, with up to 1 MiB per record. These examples use ungrouped amounts with decimal points in a common unit. If the columns or amount format change, review the new mapping and save a new recipe.

## Handle currency and empty reports

For exports that both use amounts like `"£1,025.25"`, add `--locale en-GB --currency "£"` after the two amount headers when saving the rules. Every amount must carry that symbol. A euro amount in a pound check is invalid and prevents totals. If currency lives in a separate column, confirm the unit independently before comparing. The check performs no currency conversion. The plain numeric exercise above needs neither flag.

The `--review` flag prints plain text. When both exports contain only headers, it says “Empty input. No agreement established.” For automation, omit `--review` to read JSON. On exit 2, inspect `status` for `empty` or `review`. The `--recipe-only` output contains settings and fingerprints, so use a separate comparison to inspect the outcome.

## Run the JavaScript example

With `@talonic/mcp` installed in your project, run `node node_modules/@talonic/mcp/examples/replay-check/import.mjs`. Both reports show the rows that need review. The first has A and B. After the correction only B remains, at invoice record 2 and approval record 1. The example runs locally and writes no files.

Open [the example](./import.mjs) to reuse `compareCsv` from `@talonic/mcp/csv`. Supply two independent byte arrays or Files. Save `report.recipe` privately for the next pair of inputs. Inspect `sameBytes`, the status and the evidence before relying on a check. A missing record on both sides needs a separate expected list.

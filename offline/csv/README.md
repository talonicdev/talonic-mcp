# Local CSV checker

This source builds a standalone HTML file. The page includes its own font, logo, worker and CSV parser. Open it in a current desktop browser. It works offline and needs no server, file access permission outside the selected files or workspace credentials.

From the repository root with Node.js 22, run the following commands separately.

```sh
npm ci --ignore-scripts
npm run build:csv
```

The output is `dist/talonic-csv.html`. A normal package build cleans `dist`. The npm prepack step rebuilds this file after that cleanup, including during publication. If lifecycle scripts are disabled, run `npm run build:csv` after the package build and before packing. Distribute the reviewed, byte-identical file. The script hash in the embedded content security policy depends on the bundle. Disable transformations or script injection by intermediaries. The artifact has no production tracking code. There is no hosted link or automatic data transfer.

## Data contract

With two selected amount columns, a review can include `unpaired_amounts`. Its `left` and `right` maps use the one-based record numbers in the evidence. Each value is the selected amount after parsing the requested format, or `null` for invalid input or more than 256 characters after parsing. The table and text report show these as unavailable. Each side contains at most one entry per data record, up to 2,000 entries. A missing entry means no amount is available in this map. The field is absent from key-only checks, fully paired checks and older reports. Keep reports private. Never sum repeated IDs or infer that two one-sided rows are a pair.

The offline table and text report show these individual amounts in parentheses after each record number. Paired values stay in `amounts`. Counts, totals, record limits, saved rules and file fingerprints keep their existing meaning. Recheck a correction using the saved rule and confirm both sources before acting.

- Choose one CSV to inspect its fields and download `columns.json`. This is the single-file `--inspect-csv` result. `left.columns` counts distinct nonblank values, blanks and repeats after the first. The first five blank record numbers and pairs of original and repeated records help locate issues without printing cell values. Treat column names as private, untrusted text.
- Choose two files together to inspect possible joins and save a private JSON report. Matched cardinality runs from the first file to the second. It describes only the matched records. Check the unmatched counts separately. Each pair shows how many extra copies of records each side contributes. Up to five record numbers and copy counts per side explain the multiplication. The report matches the CLI inspection for the same file order. It includes headers and file fingerprints. Choose **Example**, then **Apply correction** to inspect the two fictional invoices before and after the approvals are reordered. The sample files in this page share the weekly example's bytes. Save a private recipe with **Save rules**. Use **My CSVs** to choose two exports, then confirm the columns for an exact comparison. Load a recipe to lock the same selections against replacement files.
- The worker uses the same key grouping, exact decimals, evidence, amount totals and recipe schema as the CLI. CSV parsing uses the browser build of the same pinned parser. Each JSON report uses the CLI record numbering and includes file and record fingerprints. Files with the same name and bytes are refused to avoid comparing an export with itself. Identical bytes under different names get a warning. A browser cannot check inode identity.
- A page opened from disk reads each selected file within the size limits before transferring its bytes to the worker. This avoids relying on the worker to open a file chosen in WebKit. An old read cannot publish a result after the selection changes.
- The caller selects each file. A recipe never supplies file paths. Input changes invalidate the old result and cancel the outstanding comparison. A file changed on disk must be reselected. A stored baseline describes the original input bytes and survives replay. A reorder alone can change the input hash.
- Only compare exports with a common period and unit. Currency in a separate column must be checked independently. Two incomplete exports can omit the same row. The CLI's limits of 2,000 records, 8 MiB per file, 1 MiB per record and 16 KiB per recipe apply. To bound memory the browser also limits each file to 512 columns, 400,000 commas and 32 MB of serialized header bytes counted once per record.
- Rule files contain column names and hashes. Reports include keyed values. Keep downloads private. Closing the page clears its in-memory workspace. It does not erase the user's downloads.

## Verification

Run the focused tests `tests/offline-csv.test.ts` and `tests/local-csv.test.ts`. Check the downloaded page in an offline browser. Confirm both sample totals are 170 before the correction, the second is 185 afterwards, and B has moved to approval record 1. Compare the downloaded JSON against the CLI output with the same recipe. Verify that changing a file or a selection removes the old report and a missing header blocks replay.

Use a downloaded page in WebKit as well as an HTTP preview. On disk, choose one CSV, add another, then reload saved rules and compare. Check that selecting the same file twice still blocks the comparison.

The Talonic mark comes from the website navigation. The font license and library notices are embedded in the download. The browser build is independent of the hosted server and does not add any MCP method.

On **My CSVs**, select a single file containing a blank, literal zero and a duplicate ID. Compare **Save column summary (JSON)** with `talonic-mcp --inspect-csv file.csv`. Replacing the input, loading rules, switching to the example or clearing the check must remove the old summary and its download. Choose **Add another CSV** to check the pair.

Selecting two exports shows exact nonblank overlaps without a mapping. The optional profile supports 64 columns per file with at most 256 characters per header. It shows at most 20 pairs and the first five record examples per issue. A value overlap cannot establish a relationship or a unit. **Check keys** checks a candidate without amounts. Replacing either file or loading rules clears the suggestions. A saved mapping takes precedence. Manual comparison still accepts wider files within the limits above.

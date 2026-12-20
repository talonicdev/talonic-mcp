# Local CSV checker

This source builds a standalone HTML file. The page includes its own font, logo, worker and CSV parser. Open it in a current desktop browser. It works offline and needs no server, file access permission outside the selected files or workspace credentials.

From the repository root with Node.js 22, run the following commands separately.

```sh
npm ci --ignore-scripts
npm run build:csv
```

The output is `dist/talonic-csv.html`. A normal package build cleans `dist`. The npm prepack step rebuilds this file after that cleanup, including during publication. If lifecycle scripts are disabled, run `npm run build:csv` after the package build and before packing. Distribute the reviewed, byte-identical file. The script hash in the embedded content security policy depends on the bundle. Disable transformations or script injection by intermediaries. The artifact has no production tracking code. There is no hosted link or automatic data transfer.

## Data contract

- Click **Apply correction** to inspect the two fictional invoices before and after the approvals are reordered. The sample files in this page share the weekly example's bytes. Save a private recipe with **Save rules**. Use **My CSVs** to choose two exports and map exact columns. Load a recipe to lock the same selections against replacement files.
- The worker uses the same key grouping, exact decimals, evidence, amount totals and recipe schema as the CLI. CSV parsing uses the browser build of the same pinned parser. Each JSON report uses the CLI record numbering and includes file and record fingerprints. Files with the same name and bytes are refused to avoid comparing an export with itself. Identical bytes under different names get a warning. A browser cannot check inode identity.
- The caller selects each file. A recipe never supplies file paths. Input changes invalidate the old result and cancel the outstanding comparison. A file changed on disk must be reselected. A stored baseline describes the original input bytes and survives replay. A reorder alone can change the input hash.
- Only compare exports with a common period and unit. Currency in a separate column must be checked independently. Two incomplete exports can omit the same row. The CLI's limits of 2,000 records, 8 MiB per file, 1 MiB per record and 16 KiB per recipe apply. To bound memory the browser also limits each file to 512 columns, 400,000 commas and 32 MB of serialized header bytes counted once per record.
- Rule files contain column names and hashes. Reports include keyed values. Keep downloads private. Closing the page clears its in-memory workspace. It does not erase the user's downloads.

## Verification

Run the focused tests `tests/offline-csv.test.ts` and `tests/local-csv.test.ts`. Check the downloaded page in an offline browser. Confirm both sample totals are 170 before the correction, the second is 185 afterwards, and B has moved to approval record 1. Compare the downloaded JSON against the CLI output with the same recipe. Verify that changing a file or a selection removes the old report and a missing header blocks replay.

The Talonic mark comes from the website navigation. The font license and library notices are embedded in the download. The browser build is independent of the hosted server and does not add any MCP method.

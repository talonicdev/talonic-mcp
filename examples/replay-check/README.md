# Which approval still needs review?

To repeat the check from an npm project, [generate a caller module and tests](./import.md#add-a-check-to-an-existing-project).

For a plain text report without writing code, [follow the weekly check](./weekly.md). The steps below show how to read the JSON evidence.

Both files total 170. Each invoice is for 85, but A was approved for 70 and B for 100. Save the check and run it again after a correction. These two fictional records are separate from the [sample with 32 matched IDs](../../README.md).

Copy [invoiced.csv](./invoiced.csv), [approved.csv](./approved.csv) and [revised.csv](./revised.csv) into a new directory. Open a terminal there with Node.js and npm. `npx` runs the pinned package and may download it from npm. The comparison runs locally without a Talonic account or upload.

Use two distinct UTF-8 CSV files with unique, nonblank headers. Each file can contain up to 2,000 data records and 8 MiB, with up to 1 MiB per record. Compare amounts in the same unit.

**Run each command separately.** Both comparisons intentionally exit with code 2, which can stop a script. Check the JSON before continuing. Use fresh output filenames if you repeat the exercise.

## 1. Compare the original exports

```sh
npx -y @talonic/mcp@0.1.173 --compare-csv invoiced.csv ID approved.csv Ref --amount InvoiceNet ApprovedNet > first.json
```

Open `first.json`. Expect `status` of `review` and `counts.different_amount` of 2. In `evidence`, A is 15 above approval and B is 15 below. The differences cancel in the total.

## 2. Save the recipe

```sh
node -e "const {recipe}=require('./first.json'); require('node:fs').writeFileSync('recipe.json', JSON.stringify(recipe), {flag:'wx'})"
```

Keep the original files. The recipe saves the column choices and baseline file fingerprints. It creates no schedule. With real exports, keep the files, results and recipe private.

## 3. Check the corrected approvals

```sh
npx -y @talonic/mcp@0.1.173 --check-csv recipe.json invoiced.csv revised.csv > second.json
```

In `second.json`, expect `review` again, with one match and one amount difference. The invoices still total 170. Approvals now total 185.

| ID | Invoiced | Original approval | Revised approval | Evidence in the second run |
| --- | ---: | ---: | ---: | --- |
| A | 85 | 70 | 85 | Matched. Left record 1, right record 2. |
| B | 85 | 100 | 100 | Still 15 below approval. Left record 2, right record 1. |

Data records start at 1 after the header. Only `changed_since_baseline.right` is true. Reordering alone can also change the file fingerprint. To see the difference, make a copy of `revised.csv` with A back at 70, keeping B first. Rerun step 3 with that copy and a new output file. Both differences return. Use the ID and `record_sha256` to trace B through the move.

## What should an automated check do?

| Exit | JSON status | Action |
| --- | --- | --- |
| 0 | `matched` | All keys paired one to one and the requested amounts agreed. Confirm coverage and units. |
| 2 | `review` | Inspect exceptions. A duplicate key or a missing key also needs review. Keep unresolved records open. |
| 2 | `empty` | Both files had headers but no data records. Withhold a conclusion and request the exports. |
| 1 | No result | Check the error and fix the input. A file without a header fails. |

Stop on missing or invalid JSON, unexpected exit codes, or a status that disagrees with the exit code. Never reuse an earlier result after a failed run. If only one file has rows, expect `review` and investigate the missing data before comparing amounts.

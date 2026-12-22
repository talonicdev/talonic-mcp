# Which repair jobs need another look?

A reviewed work log, invoices and approvals each total €330. The two jobs have different approvals. Run the example to see two readers work from one revision after a correction. The records are fictional.

```sh
node node_modules/@talonic/mcp/examples/replay-check/jobs/shared.mjs
```

This optional example needs Node.js 22.13+ with built-in SQLite. It may print a SQLite warning. Add `--json` for all six snapshots. [import.mjs](../import.mjs) runs the simpler two-file check without SQLite.

The JSON includes the two expected jobs and the exact fictional CSV inputs for each revision. In the omitted case, compare the roster with the three files. A pairwise comparison alone misses J-102. Keep real inputs and reports private.

| Revision | Jobs for Finance | What Operations can check for J-102 |
| --- | --- | --- |
| Original | J-101 and J-102 | The log shows €185. The approval shows €200 in record 2. |
| Corrected | J-102 | J-101 was corrected. J-102 moved to approval record 1. Its invoice and log are still record 2. |
| Missing | J-102 | Its log is missing. |
| Duplicate | J-102 | Two logs give the same amount. Identify the correct source. |
| Omitted | J-102 | All three exports dropped the job. The independent job list still requires it. |
| Matched | None | One record per source agrees for each expected job. No payment is authorized. |

## Follow the records

1. Inspect [the checked log](./job-log.csv), [approvals](./job-approvals.csv), [corrected approvals](./job-revised.csv), [invoices](./job-invoices.csv) and [rules](./job-rules.json). Each line reference in the log points to an original transcription. Record numbers in a comparison start at 1 after the CSV header.
2. [review.mjs](./review.mjs) runs `compareCsv` twice, holding the log on the left. It checks every job against the independent two-job roster and stops on blank or unknown IDs. It reuses the first approval recipe to notice a changed file.
3. [shared.mjs](./shared.mjs) replaces the in-memory table in a transaction. The Finance query selects open jobs. The Operations query looks up J-102 and its source records by ID. Both reads use the same revision. The script stops if either reader sees an unexpected result.

## Use your own project

Start with the two-file example and your own reviewed exports. The log needs `JobID` and `Logged_EUR`. Approvals need `JobID` and `Approved_EUR`. Use the same currency and period in every file, with ungrouped decimal amounts. Do not mix units. Keep IDs as text and confirm the expected job list separately.

To adapt the three-way example, replace the fictional roster with an authorized, independent list and update the columns for all three sources. Verify source independence and current access as each reader. Keep reports and files private. These in-memory queries do not exercise hosted access control or measure hosted latency.

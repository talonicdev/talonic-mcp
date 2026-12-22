# Compare two CSV files with different ID columns

Do the identifiers refer to the same shipments? Will joining the files double an amount or drop a record? You can check both exports locally without renaming columns, uploading a file or creating an account.

## Start with your own files

Open the [local CSV join checker](https://talonic.com/docs/workflows/check-data-quality) or save its standalone HTML file and open it offline. Choose both files together. It accepts UTF-8 CSVs with headers up to 2,000 data records, 64 columns and 8 MiB per file.

Run the command below from the example folder with Talonic CLI 0.1.173 or later. This version reads files that mix LF, CRLF and CR record separators, including exports edited on different operating systems.

```sh
talonic-mcp --inspect-csv shipments.csv updates.csv
```

The example checks `Code` against `Reference`. The first shipment would appear twice and shipments 3 and 4 would disappear. Update 4 has no shipment. Record numbers start at 1 after the header. Check `first_multiplied_left`, `first_unmatched_left` and `first_unmatched_right` against the original CSVs. A likely key still needs a meaning check. Keep any downloaded reports private.

## Check join cardinality in SQL

A shipment can have several status updates. Will an inner join on shipment code count some units twice?

Run this read-only example in a terminal with SQLite installed. It creates no tables and uses no credentials.

```sh
sqlite3 -header -column :memory: < check-join.sql
```

The same statement works in PostgreSQL and DuckDB. Its two inputs are the fictional [shipments](shipments.csv) and [status updates](updates.csv), numbered from 1 after the headers. Each source row has a unique, non-null record number. Match the exact codes and skip blank keys.

| Shipment record | Units | Copies in the join | Units after join | Effect |
| --- | ---: | ---: | ---: | --- |
| 1 | 10 | 2 | 20 | repeated |
| 2 | 4 | 1 | 4 | once |
| 3 | 20 | 0 | 0 | dropped |
| 4 | 8 | 0 | 0 | dropped |

The original total is **42**. The joined total is **24**. Shipment A matches updates 2 and 3. That adds ten units through join fanout. The blank code and C lose 28 units. Update 4 has no shipment. A smaller total can still include double counting.

To check the files without supplying column names, open the standalone CSV checker from the installed package or run this command with the current CLI.

```sh
talonic-mcp --inspect-csv shipments.csv updates.csv
```

Look for three joined rows, one extra copy from the first file, two unmatched shipments and one unmatched update. Check that the chosen columns refer to the same entity. Keep the two shipment updates separate until you know which event is relevant. The files provide no timestamp for ordering them.

When adapting the query, keep the reader's existing permissions and compare snapshots from the same period. Give each source row a stable reference. Check collation, whitespace, missing values and units on the real exports. A match on a small example cannot prove the relationship in a live database.


## When to use a different tool

Use a spreadsheet diff for edited cells in two versions of the same sheet. For fuzzy matching, composite keys or larger files, run an explicit query or script. The local checker compares exact keys in one column on each side.

For [connected business systems](../schema-discovery/README.md), look up real table and field names with the intended reader’s permissions before checking a relationship. For a recurring one-to-one amount comparison, [save the rules and recheck the next exports](../replay-check/README.md).

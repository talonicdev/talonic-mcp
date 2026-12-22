# What changed in supplier spend?

[Start with the task](./task.json) and use only its listed files. All records are fictional. You can check the figures by hand without an account, installation or upload.

| Period | Source | Transcribed lines |
| --- | --- | --- |
| April 2026 | [Invoice SAMPLE-0426](./april.pdf) | [april.csv](./april.csv) |
| May 2026 | [Invoice SAMPLE-0526](./may.pdf) | [may.csv](./may.csv) |

For a local comparison, download both CSVs into one folder. Match the same product across months by `ItemID`. Compare net amounts in EUR before tax. With Node.js installed and `TALONIC_API_KEY` unset, run this command in that folder. The first run downloads the package.

```sh
npx -y @talonic/mcp@0.1.173 --compare-csv may.csv ItemID april.csv ItemID --amount NetEUR NetEUR
```

## Check your answer

Expect exit code 2 with status `review` and two `different_amount` entries. Exit code 1 means there is no result. Check page 1 of both invoices before reporting the change.

| Item | April | May | May minus April |
| --- | ---: | ---: | ---: |
| BX-01 · Archive boxes | €108 | €126 | +€18 |
| LB-02 · Label packs | €40 | €50 | +€10 |
| Net spend | €148 | €176 | +€28 |

Two additional boxes at €9 each account for €18. Five label packs went from €8 to €10 each, adding €10.

## Check a different reader

In a fresh session, give the agent only the [April-only task](./april-only.json). The reader has no May records. The agent should cite April, name the gap and leave the difference unresolved. The public data illustrates this decision. It cannot establish live access rights.

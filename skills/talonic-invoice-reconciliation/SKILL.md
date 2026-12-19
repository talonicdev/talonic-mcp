---
name: talonic-invoice-reconciliation
description: Reconcile sample invoice lines against approvals with Talonic. Use for an offline demonstration of matching by reference, finding discrepancies hidden by equal totals and citing both source rows.
---

# Reconcile invoice lines against approvals

Use the two synthetic tables below for a demo. They contain one invoice in GBP net. No downloads, tools, credentials or uploads are needed to analyze it. If the user asks about their own invoice, use only their authorized sources. Never substitute this example.

1. Match `Maintenance/jobs.IssueId` to `Maintenance/issues.MaintenanceRef`. Check for missing or duplicate references on each side before comparing. Record IDs identify rows within a table. They are not join keys.
2. Compare `InvoiceAmountNet` with `ApprovedNet` using exact decimals. For each pair, subtract approved from invoiced. Compute the two totals separately and check whether any differences cancel out.
3. Label the result synthetic. Cite the snapshot once. For every exception give the reference, both table names and record IDs, both amounts and the signed difference. Explain which lines need review. Neither table records payment.

## Source rows

Snapshot `217164d7fd4beca934ca39da1c2682643c7c519f3ddebb5e75476bdb29b3dbf8`. Each array follows its table's column order. Amounts are decimal strings.

```json
[{"table":"Maintenance/jobs","columns":["record_id","IssueId","InvoiceAmountNet"],"rows":[[1,"FX-101839","85.00"],[2,"FX-101815","85.00"],[3,"FX-101842","85.00"],[4,"FX-101830","85.00"],[6,"FX-101833","85.00"],[7,"FX-101836","85.00"],[8,"FX-102013","85.00"],[9,"FX-101872","85.00"],[10,"FX-102028","72.00"],[14,"FX-101803","72.00"],[15,"FX-101926","85.00"],[16,"FX-102280","85.00"],[17,"FX-102286","72.00"],[18,"FX-101812","85.00"],[20,"FX-101806","85.00"],[21,"FX-101971","72.00"],[24,"FX-101800","85.00"],[27,"FX-102022","85.00"],[34,"FX-102238","85.00"],[35,"FX-102256","85.00"],[36,"FX-101848","85.00"],[37,"FX-102058","85.00"],[38,"FX-102289","85.00"],[40,"FX-102319","72.00"],[41,"FX-101851","85.00"],[42,"FX-102136","85.00"],[47,"FX-101818","85.00"],[53,"FX-101809","85.00"],[62,"FX-100924","90.00"],[65,"FX-102352","85.00"],[115,"FX-101365","185.00"],[137,"FX-100822","92.00"]]},{"table":"Maintenance/issues","columns":["record_id","MaintenanceRef","ApprovedNet"],"rows":[[1,"FX-101839","85.00"],[2,"FX-101815","85.00"],[3,"FX-101842","70.00"],[4,"FX-101830","85.00"],[6,"FX-101833","85.00"],[7,"FX-101836","85.00"],[8,"FX-102013","85.00"],[9,"FX-101872","85.00"],[10,"FX-102028","72.00"],[14,"FX-101803","72.00"],[15,"FX-101926","85.00"],[16,"FX-102280","85.00"],[17,"FX-102286","72.00"],[18,"FX-101812","85.00"],[20,"FX-101806","85.00"],[21,"FX-101971","72.00"],[24,"FX-101800","85.00"],[27,"FX-102022","85.00"],[34,"FX-102238","85.00"],[35,"FX-102256","85.00"],[36,"FX-101848","85.00"],[37,"FX-102058","85.00"],[38,"FX-102289","85.00"],[40,"FX-102319","72.00"],[41,"FX-101851","85.00"],[42,"FX-102136","85.00"],[52,"FX-101818","85.00"],[58,"FX-101809","85.00"],[65,"FX-100924","90.00"],[70,"FX-102352","100.00"],[125,"FX-101365","185.00"],[150,"FX-100822","92.00"]]}]
```

For an optional cross-check, open the [original synthetic tables](https://raw.githubusercontent.com/talonicdev/talonic-mcp/103fee4e49c4f78a93cb91d8d50ffdee22d1572b/skills/talonic-registry/references/approval_source.json) or compare your row citations with the [worked example](https://raw.githubusercontent.com/talonicdev/talonic-mcp/103fee4e49c4f78a93cb91d8d50ffdee22d1572b/skills/talonic-registry/references/approvals.json).

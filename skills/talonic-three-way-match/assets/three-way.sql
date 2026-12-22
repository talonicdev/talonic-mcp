-- Fictional PO-2071, supplier PAPER-7, invoice INV-301 revision 1. GBP pence.
-- Run this single statement as written. Check keys, currency, units, scope,
-- source revisions and unique document lines before adapting it to any views.
-- Expect 3 rows. Sum billed_minor once per order line to get 12400.
WITH
purchase(order_line, ordered, order_unit_minor) AS (
  VALUES ('010', 10, 850), ('020', 5, 340), ('030', 4, 500)
),
deliveries(receipt_id, receipt_line, order_line, units) AS (
  VALUES ('DN-43', '1', '010', 6), ('DN-43', '2', '030', 4),
         ('DN-44', '1', '010', 4), ('DN-44', '2', '020', 3)
),
bill(invoice_line, order_line, billed, billed_unit_minor) AS (
  VALUES ('1', '030', 4, 550), ('2', '010', 10, 850), ('3', '020', 5, 340)
),
-- Begin comparison after validating exactly one order and one invoice revision.
receipts_by_line AS (
  SELECT order_line, COUNT(*) AS receipt_rows, SUM(units) AS received
  FROM deliveries
  GROUP BY order_line
)
SELECT p.order_line, p.ordered, p.order_unit_minor, r.receipt_rows, r.received,
       b.invoice_line, b.billed, b.billed_unit_minor,
       b.billed - r.received AS billed_minus_received,
       b.billed_unit_minor - p.order_unit_minor AS unit_delta_minor,
       b.billed * b.billed_unit_minor AS billed_minor,
       b.billed * (b.billed_unit_minor - p.order_unit_minor) AS price_effect_minor
FROM purchase p
LEFT JOIN receipts_by_line r ON r.order_line = p.order_line
LEFT JOIN bill b ON b.order_line = p.order_line
ORDER BY p.order_line;

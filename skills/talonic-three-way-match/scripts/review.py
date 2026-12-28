"""Read one PO, its deliveries and one invoice revision. Python 3.10+, standard library."""

import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3

ASSETS = Path(__file__).resolve().parents[1] / "assets"
KEYS = "supplier_id order_id order_line item_id unit"
HEADERS = {
    "order": KEYS + " quantity currency unit_price",
    "receipts": KEYS + " receipt_id receipt_line quantity",
    "invoice": KEYS + " invoice_id revision invoice_line quantity currency unit_price",
}
MAX_BYTES = 4 * 1024 * 1024
MAX_ROWS = 2000


class ReviewError(ValueError):
    """Stop instead of silently dropping a record or choosing a revision."""


def cents(text, where, *, allow_zero=False):
    if not re.fullmatch(r"[0-9]{1,6}(?:\.[0-9]{1,2})?", text):
        raise ReviewError(
            f"{where} needs a decimal with at most six digits before the point and two after"
        )
    whole, _, part = text.partition(".")
    value = int(whole) * 100 + int(part.ljust(2, "0"))
    if value == 0 and not allow_zero:
        raise ReviewError(f"{where} must be positive")
    return value


def load(role, path):
    if not path.is_file():
        raise ReviewError(f"{role} needs a regular file")
    with path.open("rb") as f:
        raw = f.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ReviewError(f"{role} exceeds 4 MiB")
    reader = csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
    names = HEADERS[role].split()
    if next(reader, None) != names:
        raise ReviewError(f"{role} needs this exact header: {','.join(names)}")
    records, seen = [], {}
    for number, values in enumerate(reader, 1):
        where = f"{role} record {number}"
        if number > MAX_ROWS:
            raise ReviewError(f"{role} exceeds {MAX_ROWS} data records")
        if len(values) != len(names):
            raise ReviewError(f"{where} has the wrong number of fields")
        row = dict(zip(names, values))
        for key, text in row.items():
            if not text or len(text) > 128 or text.strip() != text or not text.isprintable():
                raise ReviewError(f"{where} has an invalid {key}")
        if (
            not re.fullmatch(r"[0-9]{1,7}", row["quantity"])
            or not 1 <= int(row["quantity"]) <= 1_000_000
        ):
            raise ReviewError(f"{where} needs 1 to 1000000 whole units")
        row["qty"] = int(row["quantity"])
        row["record"] = number
        if role != "receipts":
            row["minor"] = cents(row["unit_price"], where + " unit_price")
            if row["currency"] not in ("GBP", "EUR", "USD"):
                raise ReviewError(f"{where} needs GBP, EUR or USD")
        # A delivery note can cover several lines. Its line ID distinguishes them.
        keys = [("order line", row["order_line"])]
        if role == "receipts":
            keys = [("receipt line", (row["receipt_id"], row["receipt_line"]))]
        if role == "invoice":
            keys.append(("invoice line", row["invoice_line"]))
        for key in keys:
            if key in seen:
                raise ReviewError(f"{role} records {seen[key]} and {number} repeat a {key[0]}")
            seen[key] = number
        records.append(row)
    return records, {"records": len(records), "sha256": hashlib.sha256(raw).hexdigest()}


def validate(orders, receipts, invoices):
    if not orders:
        raise ReviewError("No order lines. Coverage is unknown")
    if len({(r["supplier_id"], r["order_id"], r["currency"]) for r in orders}) != 1:
        raise ReviewError("Use one supplier, order and currency")
    if len({(r["invoice_id"], r["revision"]) for r in invoices}) > 1:
        raise ReviewError("Select one invoice and one active revision")
    ordered = {r["order_line"]: r for r in orders}
    for role, records in (("receipts", receipts), ("invoice", invoices)):
        for row in records:
            line = ordered.get(row["order_line"])
            where = f"{role} record {row['record']}"
            if line is None:
                raise ReviewError(f"{where} has no corresponding order line")
            for key in KEYS.split() + (["currency"] if role == "invoice" else []):
                if row[key] != line[key]:
                    raise ReviewError(
                        f"{where} disagrees with order record {line['record']} on {key}"
                    )


def compare(orders, receipts, invoices):
    # Only the fictional input rows are replaced. Values from CSV are bound as data.
    sql = (ASSETS / "three-way.sql").read_text(encoding="utf-8")
    marker = "-- Begin comparison after validating exactly one order and one invoice revision.\n"
    if sql.count(marker) != 1:
        raise ReviewError("Check the bundled SQL version")
    query = "WITH\n" + sql.partition(marker)[2]
    db = sqlite3.connect(":memory:")
    try:
        db.row_factory = sqlite3.Row
        db.execute("CREATE TABLE purchase(order_line TEXT PRIMARY KEY, ordered, order_unit_minor)")
        db.execute("CREATE TABLE deliveries(receipt_id, receipt_line, order_line TEXT, units)")
        db.execute(
            "CREATE TABLE bill(invoice_line, order_line TEXT PRIMARY KEY, billed, billed_unit_minor)"
        )
        db.executemany("INSERT INTO purchase VALUES (:order_line,:qty,:minor)", orders)
        db.executemany(
            "INSERT INTO deliveries VALUES (:receipt_id,:receipt_line,:order_line,:qty)", receipts
        )
        db.executemany("INSERT INTO bill VALUES (:invoice_line,:order_line,:qty,:minor)", invoices)
        db.execute("PRAGMA query_only=ON")
        return [dict(row) for row in db.execute(query)]
    finally:
        db.close()


def review(files, tolerance=None):
    rows, sources = {}, {}
    for role, path in zip(HEADERS, files, strict=True):
        rows[role], sources[role] = load(role, path)
    orders, receipts, invoices = (rows[role] for role in HEADERS)
    validate(orders, receipts, invoices)
    first = orders[0]
    scope = {k: first[k] for k in ("supplier_id", "order_id", "currency")}
    if invoices:
        scope.update(invoice_id=invoices[0]["invoice_id"], revision=invoices[0]["revision"])
    ordered = {r["order_line"]: r for r in orders}
    billed = {r["order_line"]: r for r in invoices}
    evidence = {k: [] for k in ordered}
    for r in receipts:
        evidence[r["order_line"]].append(
            {k: r[k] for k in ("record", "receipt_id", "receipt_line", "qty")}
        )
    lines = compare(orders, receipts, invoices)
    if [r["order_line"] for r in lines] != sorted(ordered):
        raise ReviewError("Cannot verify all order lines")
    for line in lines:
        key = line["order_line"]
        line.update(
            item_id=ordered[key]["item_id"],
            unit=ordered[key]["unit"],
            order_record=ordered[key]["record"],
            invoice_record=billed.get(key, {}).get("record"),
            receipts=evidence[key],
        )
        problems = []
        for field in ("received", "billed"):
            qty = line[field]
            if qty is None:
                problems.append(
                    "missing_receipt" if field == "received" else "missing_invoice_line"
                )
            elif qty != line["ordered"]:
                problems.append(
                    field + ("_below_order" if qty < line["ordered"] else "_above_order")
                )
        gap = line["billed_minus_received"]
        if gap:
            problems.append("billed_above_received" if gap > 0 else "billed_below_received")
        delta = line["unit_delta_minor"]
        if delta:
            problems.append("unit_price_difference")
            if tolerance is not None:
                line["within_unit_tolerance"] = abs(delta) <= tolerance
        line["issues"] = problems
    exceptions = [r["order_line"] for r in lines if r["issues"]]
    return {
        "status": "review" if exceptions else "agrees_on_supplied_lines",
        "unchecked": ["other_invoices", "credit_notes", "rejected_units"],
        "scope": scope,
        "sources": sources,
        "unit_tolerance_minor": tolerance,
        "review_lines": exceptions,
        "lines": lines,
        "limit": "Check access, completeness and current revisions separately. "
        "This compares one invoice at a time. Check other invoices on the same order, "
        "credit notes and rejected units before relying on the quantities. "
        "No payment or case decision.",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--example", choices=("original", "revised"))
    source.add_argument("--csv", nargs=3, type=Path, metavar=("ORDER", "RECEIPTS", "INVOICE"))
    parser.add_argument(
        "--unit-tolerance", help="Explicit absolute price difference per unit, e.g. 0.02"
    )
    args = parser.parse_args()
    files = args.csv
    if args.example:
        bill = "invoice.csv" if args.example == "original" else "revised.csv"
        files = [ASSETS / name for name in ("order.csv", "receipts.csv", bill)]
    try:
        tolerance = (
            None
            if args.unit_tolerance is None
            else cents(args.unit_tolerance, "Unit tolerance", allow_zero=True)
        )
        result = review(files, tolerance)
    except ReviewError as exc:
        result = {"status": "invalid", "reason": str(exc)}
    except (OSError, UnicodeError, csv.Error, sqlite3.Error):
        result = {"status": "invalid", "reason": "Check the three UTF-8 CSV files and bundled SQL"}
    print(json.dumps({**result, "example": args.example}, indent=2))
    return {"agrees_on_supplied_lines": 0, "review": 2, "invalid": 1}[result["status"]]


if __name__ == "__main__":
    raise SystemExit(main())

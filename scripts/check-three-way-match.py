"""Exercise the installed skill, without network access or workspace credentials."""

import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile

root = Path(sys.argv[1]).resolve()
assets = root / "assets"
reader = root / "scripts" / "review.py"
assert "name: talonic-three-way-match" in (root / "SKILL.md").read_text(encoding="utf-8")
assert "$talonic-three-way-match" in (root / "agents/openai.yaml").read_text(encoding="utf-8")


def run(expected, *args):
    process = subprocess.run(
        [sys.executable, "-I", "-B", reader, *args],
        capture_output=True,
        text=True,
        timeout=15,
    )
    assert process.returncode == expected, (expected, process.stdout, process.stderr)
    report = json.loads(process.stdout)
    assert report["status"] == ["agrees_on_supplied_lines", "invalid", "review"][expected]
    if expected in (0, 2):
        assert report["unchecked"] == ["other_invoices", "credit_notes", "rejected_units"]
        assert "No payment or case decision" in report["limit"]
    return report


original = run(2, "--example", "original")
assert original["review_lines"] == ["020", "030"]
cartons, packs, labels = original["lines"]
assert sum(x["billed_minor"] for x in original["lines"]) == 12400
assert cartons["order_line"] == "010" and cartons["billed_minor"] == 8500
assert cartons["invoice_record"] == 2 and cartons["order_record"] == 1
assert [r["record"] for r in cartons["receipts"]] == [1, 3]
assert cartons["receipt_rows"] == 2 and cartons["received"] == 10
assert packs["billed_minus_received"] == 2 and packs["unit_delta_minor"] == 0
assert labels["unit_delta_minor"] == 50 and labels["price_effect_minor"] == 200
assert (
    original["sources"]["order"]["sha256"]
    == hashlib.sha256((assets / "order.csv").read_bytes()).hexdigest()
)

# Running the SQL alone must agree with the files shipped in the skill.
db = sqlite3.connect(":memory:")
try:
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA query_only=ON")
    rows = db.execute((assets / "three-way.sql").read_text(encoding="utf-8")).fetchall()
    for row, line in zip(rows, original["lines"], strict=True):
        assert dict(row) == {key: line[key] for key in row.keys()}
finally:
    db.close()

revised = run(2, "--example", "revised")
assert revised["review_lines"] == ["020"]
assert revised["lines"][2]["invoice_record"] == 3
assert revised["sources"]["invoice"]["sha256"] != original["sources"]["invoice"]["sha256"]
for value, inside in [("0.49", False), ("0.50", True)]:
    result = run(2, "--example", "original", "--unit-tolerance", value)
    assert result["lines"][2]["within_unit_tolerance"] is inside
    assert result["review_lines"] == original["review_lines"]


def lines(name):
    return (assets / name).read_text(encoding="utf-8").splitlines()


with tempfile.TemporaryDirectory() as folder:
    order = lines("order.csv")
    notes = lines("receipts.csv")
    bill = lines("invoice.csv")
    correction = lines("revised.csv")

    def check(code, orders=order, deliveries=notes, invoices=bill):
        paths = []
        for i, contents in enumerate([orders, deliveries, invoices]):
            path = Path(folder) / f"export {i}.csv"
            path.write_bytes(("\ufeff" + "\r\n".join(contents) + "\r\n").encode())
            paths.append(path)
        result = run(code, "--csv", *paths)
        assert result["example"] is None
        return result

    complete = notes + [notes[-1].replace("DN-44,2,3", "DN-45,1,2")]
    # Two separate invoices can each agree with the same deliveries.
    first = check(0, deliveries=complete, invoices=correction)
    other = [r.replace("INV-301", "INV-302") for r in correction]
    second = check(0, deliveries=complete, invoices=other)
    assert first["review_lines"] == second["review_lines"] == []
    assert first["scope"]["invoice_id"] != second["scope"]["invoice_id"]
    assert first["sources"]["receipts"] == second["sources"]["receipts"]
    assert sum(r["lines"][0]["billed"] for r in (first, second)) > first["lines"][0]["received"]
    check(1, deliveries=complete, invoices=correction + other[1:])
    # Opposite differences can give the expected invoice total but two wrong prices.
    offset = [s.replace("8.50", "8.53").replace("3.40", "3.34") for s in correction]
    same_total = check(2, deliveries=complete, invoices=offset)
    assert sum(line["billed_minor"] for line in same_total["lines"]) == 12200
    assert [line["price_effect_minor"] for line in same_total["lines"]] == [30, -30, 0]
    assert same_total["review_lines"] == ["010", "020"]
    duplicate = check(1, deliveries=notes + [notes[1]])
    assert "1 and 5" in duplicate["reason"] and "lines" not in duplicate
    check(1, deliveries=notes + [notes[1].replace(",010,BOX,carton,", ",020,FOLDER,pack,")])
    check(1, deliveries=notes + [""])
    check(1, deliveries=[n.replace("010,", "10,") for n in notes])
    check(1, deliveries=[n.replace("PAPER-7", "PAPER-8") for n in notes])
    check(1, deliveries=[n.replace("BOX,carton", "BOX,pack") for n in notes])
    check(1, orders=order + [order[-1]])
    check(1, orders=order[:1])
    check(1, invoices=[bill[0], bill[1], bill[2], correction[2]])
    check(1, invoices=[s.replace("GBP", "EUR") for s in bill])
    check(1, invoices=[s.replace("8.50", "8.504") for s in bill])
    check(1, invoices=[s.replace("8.50", "") for s in bill])
    check(1, invoices=[s.replace("4,GBP", "-4,GBP") for s in bill])
    no_receipts = check(2, deliveries=notes[:1])
    assert no_receipts["lines"][0]["received"] is None
    assert "missing_receipt" in no_receipts["lines"][0]["issues"]
    assert check(2, invoices=bill[:1])["lines"][1]["issues"] == [
        "received_below_order",
        "missing_invoice_line",
    ]
    short_bill = [s.replace("5,GBP,3.40", "3,GBP,3.40") for s in correction]
    assert check(2, invoices=short_bill)["lines"][1]["issues"] == [
        "received_below_order",
        "billed_below_order",
    ]

print(
    "Three-way check verified. Split receipts, correction, missing evidence, tolerance, and invalid exports."
)

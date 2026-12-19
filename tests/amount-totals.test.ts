import { expect, it } from "vitest"
import { amountTotals } from "../src/tools/amount-totals"
import { compare } from "../src/tools/registry-jobs"

it("sums signed decimals without rounding large identifiers or losing leading fractional zeros", () => {
  expect(
    amountTotals(
      [{ amounts: ["-0.09", "0.1"] }, { amounts: ["9007199254740993.09", "9007199254740992.99"] }],
      true,
    ),
  ).toEqual({ left: "9007199254740993", right: "9007199254740993.09", left_minus_right: "-0.09" })
})
it("withholds totals if even one key cannot be paired or measured", () => {
  const binding = { key: "code", amount: "sum", table_id: "a" }
  const good = { id: "1", cells: { code: "A", sum: "1.00" } }
  for (const cells of [
    { code: "", sum: "1" },
    { code: "A", sum: "1" },
    { code: "B", sum: "1" },
    { code: "C", sum: "invalid" },
  ]) {
    const r = compare(
      binding,
      { ...binding, table_id: "b" },
      [good, { id: "2", cells }],
      [good, { id: "2", cells: { code: "C", sum: "1" } }],
    )
    expect(r.comparison.complete_one_to_one).toBe(false)
    expect(r.comparison.amounts?.totals).toBeNull()
  }
})

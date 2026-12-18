// Inputs are already canonical decimal strings from the exact-key comparator.
// Use one integer scale. Never turn partial evidence into a monetary total.
export function amountTotals(rows: { amounts?: (string | null)[] }[], complete: boolean) {
  const values = rows.flatMap((row) => row.amounts ?? [])
  if (
    !complete ||
    !rows.length ||
    values.length !== 2 * rows.length ||
    !values.every((n): n is string => n !== null && n.length <= 256)
  )
    return null
  const digits = values.reduce((d, n) => Math.max(d, n.split(".")[1]?.length ?? 0), 0)
  const scaled = (n: string) => {
    const [whole, fraction = ""] = n.split(".")
    return BigInt(whole + fraction.padEnd(digits, "0"))
  }
  const format = (n: bigint) => {
    const abs = (n < 0n ? -n : n).toString().padStart(digits + 1, "0")
    const fraction = digits ? abs.slice(-digits).replace(/0+$/, "") : ""
    return (
      (n < 0n ? "-" : "") + abs.slice(0, abs.length - digits) + (fraction ? "." + fraction : "")
    )
  }
  let left = 0n,
    right = 0n
  for (let i = 0; i < values.length; i += 2) {
    left += scaled(values[i]!)
    right += scaled(values[i + 1]!)
  }
  return { left: format(left), right: format(right), left_minus_right: format(left - right) }
}

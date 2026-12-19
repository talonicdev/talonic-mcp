/** Parse an explicitly selected locale into an exact decimal string. Never
 * infer a decimal or grouping separator from the file or the machine. */
export function amountReader(locale?: string, currency?: string) {
  const format = locale ? new Intl.NumberFormat(locale, { useGrouping: true }) : null
  if (
    locale &&
    (!Intl.NumberFormat.supportedLocalesOf([locale]).length ||
      format?.resolvedOptions().numberingSystem !== "latn")
  )
    throw Error("Unsupported locale")
  const parts = format?.formatToParts(1234567890123.5) ?? []
  const decimal = parts.find((p) => p.type === "decimal")?.value ?? "."
  const group = parts.find((p) => p.type === "group")?.value
  const widths = parts
    .filter((p) => p.type === "integer")
    .map((p) => p.value.length)
    .reverse()
  return (value: string): string | null => {
    let text = value.trim()
    if (currency) {
      if (text.startsWith(currency)) text = text.slice(currency.length).trim()
      else if (text.endsWith(currency)) text = text.slice(0, -currency.length).trim()
      else return null
    }
    const sign = /^[+-]/.test(text) ? text[0]! : ""
    const [whole, fraction, ...extra] = text.slice(sign.length).split(decimal)
    if (!whole || extra.length || (fraction !== undefined && !/^\d+$/.test(fraction))) return null
    const chunks = group ? whole.split(group) : [whole]
    if (chunks.some((c) => !/^\d+$/.test(c))) return null
    if (chunks.length > 1) {
      if (
        chunks[0]!.length > widths[1]! ||
        chunks.at(-1)!.length !== widths[0] ||
        chunks.slice(1, -1).some((c) => c.length !== widths[1])
      )
        return null
    }
    return sign + chunks.join("") + (fraction === undefined ? "" : "." + fraction)
  }
}

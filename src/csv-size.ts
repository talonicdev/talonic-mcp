export const maxBytes = 8 * 1024 * 1024
export const maxRuleBytes = 16 * 1024

export function sizeError(label: string, limit: number) {
  return (
    label +
    " is too large. Maximum " +
    (limit === maxBytes ? "8 MiB per export." : "16 KiB for rules.")
  )
}

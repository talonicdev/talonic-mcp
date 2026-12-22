import { createHash } from "node:crypto"
import { parse } from "csv-parse/sync"
import { compareInputs, type CsvInput, type CsvRules, type CsvComparison } from "./csv-files.js"

export { InputError as CsvInputError } from "./csv-check.js"
export type { CsvRecipe, CsvReport } from "./csv-check.js"
export type { CsvInput, CsvRules, CsvComparison } from "./csv-files.js"

function digest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex")
}

/**
 * Compare independent UTF-8 CSV bytes or Files locally. No paths or credentials.
 * Check sameBytes, report.status and report.evidence before acting. Reuse
 * report.recipe with new exports to compare against the original fingerprints.
 */
export function compareCsv(
  left: CsvInput,
  right: CsvInput,
  rules: CsvRules,
): Promise<CsvComparison> {
  return compareInputs(left, right, rules, { parse, digest })
}

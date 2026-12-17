import { z } from "zod"
import { apiJson } from "./_http.js"

const field = z.string().min(1).max(200)
export const logicalInput = z
  .object({ key: field, amount: field.optional(), unit: field.optional() })
  .strict()
const hex = z.string().regex(/^[0-9a-f]{64}$/)
const count = z.number().int().nonnegative()
const response = z.object({
  key_review: z.object({ missing: count, possible_groups: count, guidance: z.string() }).optional(),
  binding: z.enum(["verified", "caller"]),
  coverage: z.literal("complete"),
  scope: z.string(),
  sources: z.array(
    z.object({
      id: z.string().uuid(),
      row_count: count,
      updated: z.string(),
      synced: z.string().nullable(),
      version: hex,
    }),
  ),
  bindings: z.array(
    z.object({
      table_id: z.string().uuid(),
      key: field.optional(),
      amount: field.optional(),
      unit: field.optional(),
    }),
  ),
  status: z.enum(["empty", "matched", "review", "searched"]),
  counts: z.record(z.string(), count),
  digest: hex,
  total: count,
  next: count.nullable(),
  evidence: z.array(z.record(z.string(), z.unknown())),
})
export type Selection = z.infer<typeof logicalInput> & { table_id?: string }
type Request = {
  operation: "search" | "compare"
  inputs: Partial<Selection>[]
  query?: string
  offset?: number
  digest?: string
}
export type Inspect = (body: Request) => Promise<z.infer<typeof response>>

export const inspector =
  (token: () => string, base: string | undefined): Inspect =>
  async (body) => {
    const page = response.parse(
      await apiJson(token, base, "POST", "/v1/reference-data/inspect", { body }),
    )
    const end = (body.offset ?? 0) + page.evidence.length
    const search = body.operation === "search"
    if (
      page.binding !== "caller" ||
      (body.digest && body.digest !== page.digest) ||
      end > page.total ||
      (end < page.total && !page.evidence.length) ||
      page.next !== (end < page.total ? end : null) ||
      page.sources.length !== body.inputs.length ||
      page.bindings.length !== body.inputs.length ||
      page.sources.some(
        (t, i) =>
          t.id !== page.bindings[i]?.table_id ||
          (body.inputs[i]?.table_id && body.inputs[i]?.table_id?.toLowerCase() !== t.id),
      ) ||
      search !== (page.status === "searched") ||
      (!search &&
        (Object.values(page.counts).reduce((a, b) => a + b, 0) !== page.total ||
          (page.status === "empty") !== (page.total === 0) ||
          (page.status === "matched" &&
            (!page.total ||
              page.counts.matched !== page.total ||
              page.sources.some((s) => s.row_count !== page.total) ||
              page.evidence.some((e) => e.state !== "matched")))))
    )
      throw Error("Incomplete or changed registry evidence. Discard all pages and restart.")
    return page
  }

// The CLI emits exactly once, after all pages pass. An MCP request only returns one page.
export async function fullCheck(inspect: Inspect, request: Request) {
  const first = await inspect(request)
  const evidence = [...first.evidence]
  let offset = first.next
  while (offset !== null) {
    const part = await inspect({ ...request, offset, digest: first.digest })
    if (
      part.digest !== first.digest ||
      JSON.stringify(part.sources) !== JSON.stringify(first.sources) ||
      JSON.stringify(part.bindings) !== JSON.stringify(first.bindings) ||
      part.status !== first.status ||
      part.total !== first.total ||
      JSON.stringify(part.counts) !== JSON.stringify(first.counts)
    )
      throw Error("Registry check changed. Discard the result.")
    evidence.push(...part.evidence)
    offset = part.next
  }
  return { ...first, evidence, next: null }
}

import { expect, it } from "vitest"
import { TOOL_PAGES } from "../../src/content/tool-pages"
import { zUuid } from "../../src/tools/_shared"

it("uses the same valid document ID from lookup through a scoped question", () => {
  const example = (tool: string) => JSON.parse(TOOL_PAGES[tool]!.examples![0]!.code)
  const id = example("talonic_get_document").document_id
  expect(zUuid().parse(id)).toBe(id)
  expect(example("talonic_to_markdown").document_id).toBe(id)
  expect(example("talonic_ask").scope.document_ids).toEqual([id])
})

it("uses full UUIDs for document IDs in the first-file examples", () => {
  for (const name of ["talonic_search", "talonic_extract", "talonic_request_upload"]) {
    const examples = TOOL_PAGES[name]!.examples!
    const output = JSON.parse(examples.find((item) => item.title === "Tool response")!.code)
    const id = output.document_id ?? output.document?.id ?? output.documents?.[0]?.id
    expect(zUuid().safeParse(id).success, name).toBe(true)
  }
})

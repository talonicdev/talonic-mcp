import { expect, it } from "vitest"
import { z } from "zod"
import { TOOL_PAGES } from "../../src/content/tool-pages"
import { zUuid } from "../../src/tools/_shared"
import { outputSchema as documentOutput } from "../../src/tools/get-document"
import { outputSchema as searchOutput } from "../../src/tools/search"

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

it("shows only declared search keys and carries the chosen id into lookup", () => {
  const examples = TOOL_PAGES.talonic_search!.examples!
  const reply = JSON.parse(examples.find((item) => item.title === "Tool response")!.code)
  // Parsing alone drops unknown keys such as documents[].filename.
  const parsed = z.object(searchOutput).parse(reply)
  expect(parsed).toStrictEqual(reply)
  expect(parsed.fieldMatches[0]).toMatchObject({
    filterable: false,
    resolvedFieldId: null,
    dataType: null,
  })
  const followup = TOOL_PAGES.talonic_get_document!.examples!
  const lookup = JSON.parse(followup.find((item) => item.title === "Tool input")!.code)
  const file = JSON.parse(followup.find((item) => item.title === "Tool response")!.code)
  expect(parsed.documents[0]!.id).toBe(lookup.document_id)
  expect(z.object(documentOutput).parse(file)).toStrictEqual(file)
  expect(file.id).toBe(lookup.document_id)
})

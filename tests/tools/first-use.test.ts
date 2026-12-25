import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { afterEach, expect, it, vi } from "vitest"
import { createServer } from "../../src/server-factory"
import { tableDiscovery } from "../../src/table-discovery"

const id = "00000000-0000-4000-8000-00000000000b"
const scope = `{"document_ids":["${id}"]}`
const document = { id, filename: "invoice.csv" }
const file = {
  file_data: Buffer.from("item,amount\nA,100\n").toString("base64"),
  filename: "invoice.csv",
}
let client: Client | undefined
afterEach(async () => {
  await client?.close()
  vi.unstubAllGlobals()
})

async function reply(name: string, args: Record<string, unknown>, body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body, { status })),
  )
  const server = createServer({ apiKey: "tlnc_test" })
  client = new Client({ name: "first-use", version: "0" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  const result = await client.callTool({ name, arguments: args })
  expect(result.isError).toBeFalsy()
  return (result.structuredContent as { next_step: string }).next_step
}

it("names the file for a follow-up question once it is read", async () => {
  const done = { status: "complete", extraction_id: "e", request_id: "r", document, data: { a: 1 } }
  const next = await reply("talonic_extract", { ...file, schema: { a: "number" } }, done)
  expect(next.indexOf("If data already answers")).toBeLessThan(next.indexOf("talonic_ask"))
  expect(next).toContain(scope)
})

it("names the file while it is still being read, after the wait", async () => {
  const body = { status: "processing", request_id: "r", document, poll_url: "/v1/documents/x" }
  const next = await reply("talonic_extract", { ...file, auto_schema: true }, body, 202)
  expect(next.indexOf("talonic_get_document")).toBeLessThan(next.indexOf(scope))
})

it("gives an upload link the step that fits how far the file is processed", async () => {
  const body = { document_id: id, upload_url: "https://example.test/u", expires_at: "2026-12-26" }
  const args = { filename: "invoice.csv" }
  const full = await reply("talonic_request_upload", { ...args, add_to_workspace: true }, body)
  expect(full).toContain(scope)
  await client?.close()
  const text = await reply("talonic_request_upload", args, body)
  expect(text).toContain("talonic_extract")
  expect(text).not.toContain("talonic_ask")
})

it("suggests a first task only when no tables are visible", () => {
  expect(tableDiscovery([], "w", {}).note).toContain("auto_schema: true")
  const table = { id, name: "T", columns: ["a"], status: "ready", row_count: 1, source_type: "api" }
  expect(tableDiscovery([table], "w", {}).note).not.toContain("talonic_extract")
})

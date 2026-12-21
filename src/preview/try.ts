import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { z } from "zod"
import tasks from "./registry-guide.json" with { type: "json" }
import { createPreviewServer, previewHandoff } from "./server.js"
import { VERSION } from "../version.js"

// The allowlist and arguments come exclusively from the shipped guide. No workspace
// factory, user data, filesystem reads, HTTP transport or credentials in this path.
export async function tryRegistry(name?: string) {
  const selected = tasks.filter((task) => name === undefined || name === task.name)
  if (!selected.length) throw Error("Unknown task")
  const server = createPreviewServer()
  const client = new Client({ name: "talonic-offline-example", version: VERSION })
  const [a, b] = InMemoryTransport.createLinkedPair()
  try {
    await server.connect(b)
    await client.connect(a)
    const examples = []
    for (const task of selected) {
      const result = await runExample(client, task)
      examples.push({ ...task, result })
    }
    return {
      synthetic: true,
      version: VERSION,
      examples,
      own_data: previewHandoff(name === "talonic_reconcile_records" ? "reconcile" : undefined),
    }
  } finally {
    await client.close()
    await server.close()
  }
}

const sampleSchema = z.object({ synthetic: z.literal(true) }).passthrough()
const pageSchema = sampleSchema.extend({
  digest: z.string(),
  total: z.number().int().nonnegative(),
  next: z.number().int().positive().nullable(),
  evidence: z.array(z.unknown()),
})

async function runExample(client: Client, task: (typeof tasks)[number]) {
  const call = async (args: Record<string, unknown>) => {
    const reply = await client.callTool({ name: task.name, arguments: args })
    const content = Array.isArray(reply.content) && reply.content[0]
    if (reply.isError || content?.type !== "text") throw Error("Sample call failed")
    return sampleSchema.parse(JSON.parse(content.text))
  }
  const sample = await call(task.arguments)
  if (!("evidence" in sample)) return sample
  const first = pageSchema.parse(sample)
  const { digest, total, evidence } = first
  if (!digest || total === undefined) throw Error("Missing evidence metadata")
  let offset = first.next
  while (offset != null) {
    if (offset !== evidence.length || offset >= total) throw Error("Invalid sample cursor")
    const page = pageSchema.parse(await call({ ...task.arguments, offset, digest }))
    if (page.digest !== digest || page.total !== total || !page.evidence?.length)
      throw Error("Inconsistent sample")
    evidence.push(...page.evidence)
    offset = page.next
  }
  if (evidence.length !== total) throw Error("Incomplete sample")
  return { ...first, next: null }
}

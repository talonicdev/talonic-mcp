import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { expect, it, vi, afterEach } from "vitest"
import { createServer } from "../../src/server-factory"

afterEach(() => vi.unstubAllGlobals())

it.each([true, false])(
  "validates SDK metadata on the wire (headers present: %s)",
  async (present) => {
    const headers: Record<string, string> = present
      ? {
          "x-ratelimit-limit": "50",
          "x-ratelimit-remaining": "40",
          "x-ratelimit-reset": "1700000000",
          "x-talonic-cost-credits": "3",
        }
      : {}
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: [] }, { headers })),
    )
    const server = createServer({ apiKey: "tlnc_test", baseUrl: "https://api.example.test" })
    const client = new Client({ name: "local-test", version: "1" })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    await client.connect(b)
    try {
      const result = await client.callTool({ name: "talonic_list_schemas", arguments: {} })
      expect(result.isError).not.toBe(true)
      expect(result.structuredContent).toMatchObject({
        data: [],
        rateLimit: present
          ? { limit: 50, remaining: 40, resetAt: "2023-11-14T22:13:20.000Z" }
          : null,
        cost: present ? { costCredits: 3 } : null,
      })
    } finally {
      await client.close()
      await server.close()
    }
  },
)

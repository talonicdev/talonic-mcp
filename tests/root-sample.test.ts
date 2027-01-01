import { readFileSync } from "node:fs"
import { afterEach, expect, it, vi } from "vitest"
import { main } from "../src/server"

afterEach(() => vi.unstubAllGlobals())

it("keeps the repository sample distinct and refuses an inherited workspace key", async () => {
  const config = JSON.parse(readFileSync(new URL("../mcp.json", import.meta.url), "utf8"))
  expect(config).toEqual({
    mcpServers: {
      "talonic-sample": { command: "npx", args: ["-y", "@talonic/mcp@latest", "--sample"] },
    },
  })
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const out = vi.fn()
  const err = vi.fn()
  const args = config.mcpServers["talonic-sample"].args.slice(2)
  expect(await main(args, { TALONIC_API_KEY: "tlnc_synthetic" }, out, err)).toBe(1)
  expect(err).toHaveBeenCalledWith("Run --sample alone without TALONIC_API_KEY.")
  expect(fetch).not.toHaveBeenCalled()
  expect(out).not.toHaveBeenCalled()
})

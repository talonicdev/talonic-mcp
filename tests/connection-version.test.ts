import { probeTokenAccepted } from "../src/http-server.js"
import { expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { makeTaggedFetch } from "../src/server-factory.js"

it("keeps the plugin version aligned with its manifest and excludes arbitrary header values", async () => {
  const read = (file: string) =>
    JSON.parse(readFileSync("claude-code/talonic-agent/" + file, "utf8"))
  const plugin = read(".mcp.json").mcpServers.talonic.headers["X-Talonic-Plugin-Version"]
  expect(plugin).toBe(read(".claude-plugin/plugin.json").version)
  const base = vi.fn(async (_url: any, _init?: RequestInit) => new Response("{}"))
  const send = makeTaggedFetch(
    () => "Claude",
    base as typeof fetch,
    () => ({ plugin, assistant: "1.2.3 /home/path" }),
  )
  await send("https://example.test")
  const headers = new Headers(base.mock.calls[0][1]?.headers)
  expect(headers.get("x-talonic-plugin-version")).toBe(plugin)
  expect(headers.has("x-talonic-assistant-version")).toBe(false)
})

it("reports hosted releases on the existing OAuth probe without sending the client's name", async () => {
  const mock = vi.fn(async (_url: any, _init?: RequestInit) => new Response("{}"))
  vi.stubGlobal("fetch", mock)
  try {
    expect(
      await probeTokenAccepted("oauth", "0.3.1", {
        method: "initialize",
        params: { clientInfo: { name: "private", version: "2.3.4" } },
      }),
    ).toBe(true)
    expect(mock).toHaveBeenCalledTimes(1)
    const headers = new Headers(mock.mock.calls[0][1]?.headers)
    expect(headers.get("user-agent")).toMatch(/^talonic-mcp\/[^ ]+$/)
    expect(headers.get("x-talonic-assistant-version")).toBe("2.3.4")
    expect(headers.get("x-talonic-plugin-version")).toBe("0.3.1")
  } finally {
    vi.unstubAllGlobals()
  }
})

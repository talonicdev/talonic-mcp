import { probeTokenAccepted } from "../src/http-server.js"
import { expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { makeTaggedFetch } from "../src/server-factory.js"

it("keeps the Claude Code connection identity stable across plugin updates", () => {
  // Claude Code distinguishes sign-ins by the connection settings, including
  // headers. Even a change to an informational version can cause a new login.
  expect(JSON.parse(readFileSync("claude-code/talonic-agent/.mcp.json", "utf8"))).toEqual({
    mcpServers: { talonic: { type: "http", url: "https://mcp.talonic.com/mcp" } },
  })
})

it("forwards explicitly supplied plugin versions and excludes arbitrary header values", async () => {
  const plugin = "1.2.3"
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
    expect(headers.get("x-talonic-access-check")).toBe("1")
    expect(headers.get("x-talonic-assistant-version")).toBe("2.3.4")
    expect(headers.get("x-talonic-plugin-version")).toBe("0.3.1")
  } finally {
    vi.unstubAllGlobals()
  }
})

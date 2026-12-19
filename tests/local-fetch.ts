import { afterEach } from "vitest"

// Test handlers may intentionally catch upstream errors. Fail at the test
// boundary too so a forgotten stub cannot silently exercise a real account.
const nativeFetch = globalThis.fetch
let blocked = 0
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    blocked++
    throw new Error("Stub external fetch in tests")
  }
  return nativeFetch(input, init)
}

afterEach(() => {
  const count = blocked
  blocked = 0
  if (count) throw new Error(`Blocked ${count} unmocked external fetch calls`)
})

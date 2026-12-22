import { parse } from "csv-parse/browser/esm/sync"
import { InputError } from "./csv-check.js"

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  if (!globalThis.crypto?.subtle)
    throw new InputError(
      "This browser cannot verify file fingerprints. Use a secure browser context or the CLI.",
    )
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("")
}

export const browserRuntime = { parse, digest }

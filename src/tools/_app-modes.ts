import { createHash } from "node:crypto"
import { buildUrl, probeAccessState, type ProbeAnswer } from "./_http.js"

type Availability = { read: ProbeAnswer; external: ProbeAnswer; autonomous: ProbeAnswer }
const running = new Map<string, Promise<Availability>>()

/** Listing hints only. A server that ignores part=modes returns its usual
 * manifests, with the same mode field. Keep only the three answers. */
async function discover(token: string, baseUrl?: string): Promise<Availability> {
  let external: ProbeAnswer = "unknown"
  let autonomous: ProbeAnswer = "unknown"
  const read = await probeAccessState(
    token,
    baseUrl,
    "/v1/apps",
    (body) => {
      const result = body as { apps?: unknown; partial?: boolean } | null
      const apps = result?.apps
      if (
        Array.isArray(apps) &&
        !result?.partial &&
        apps.every((app) => typeof app?.mode === "string")
      ) {
        external = apps.some((app) => app.mode === "external")
        autonomous = apps.some((app) => app.mode === "autonomous")
      }
      // The build tools ask only whether the request was admitted.
      return true
    },
    { part: "modes" },
  )
  return read === true ? { read, external, autonomous } : { read, external: read, autonomous: read }
}

/** Hosted and stdio discovery start the checks together. Share only the
 * outstanding read for this credential and API, never a previous response.
 * Existing per-tool cache lifetimes and call-time authorization still apply. */
export function appAvailability(token: string, baseUrl?: string): Promise<Availability> {
  const key = createHash("sha256")
    .update(JSON.stringify([buildUrl(baseUrl, "/v1/apps"), token]))
    .digest("hex")
  const active = running.get(key)
  if (active) return active
  const read = discover(token, baseUrl).finally(() => running.delete(key))
  running.set(key, read)
  return read
}

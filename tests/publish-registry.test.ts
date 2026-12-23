import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { describe, expect, it } from "vitest"

// Exercise the release script in an isolated checkout with no credentials,
// network, real publisher or delays. The Git ancestry and JSON checks are real.
function run(scenario: string, version = "1.2.3") {
  const script = resolve("scripts/publish-registry.sh")
  const dir = mkdtempSync(join(tmpdir(), "mcp-release-"))
  const env = {
    PATH: dir + ":" + process.env.PATH,
    HOME: dir,
    TMPDIR: dir,
    GIT_CONFIG_NOSYSTEM: "1",
    GITHUB_REF: "refs/heads/main",
    GITHUB_REPOSITORY: "talonicdev/talonic-mcp",
    SCENARIO: scenario,
  }
  const opts = { cwd: dir, env, encoding: "utf8" } as const
  const put = (name: string, data: string) => writeFileSync(join(dir, name), data, { mode: 0o700 })
  const mock = (name: string, body: string) =>
    put(name, "#!/usr/bin/env bash\nset -eu\n" + body + "\n")
  try {
    const server = {
      name: "io.github.talonicdev/talonic-mcp",
      version: "1.2.3",
      remotes: [{ type: "streamable-http", url: "https://example.invalid/mcp" }],
      packages: [
        {
          identifier: "@talonic/mcp",
          registryType: "npm",
          version: "1.2.3",
          transport: { type: "stdio" },
        },
      ],
    }
    const pkg = { name: "@talonic/mcp", version: "1.2.3", mcpName: server.name }
    put("server.json", JSON.stringify(server))
    put("package.json", JSON.stringify(pkg))
    execFileSync("git", ["init", "-q"], opts)
    execFileSync("git", ["add", "server.json", "package.json"], opts)
    execFileSync(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture"],
      opts,
    )
    const gitHead = execFileSync("git", ["rev-parse", "HEAD"], opts).trim()
    put(
      "npm.json",
      JSON.stringify({
        ...pkg,
        gitHead,
        dist: { tarball: "https://registry.npmjs.org/@talonic/mcp/-/mcp-1.2.3.tgz" },
      }),
    )
    if (scenario === "changed")
      put("server.json", JSON.stringify({ ...server, description: "Different" }))
    put(
      "listed.json",
      JSON.stringify({
        server,
        _meta: {
          "io.modelcontextprotocol.registry/official": {
            status: scenario === "inactive" ? "deleted" : "active",
          },
        },
      }),
    )
    put("calls", "")
    mock("sleep", "exit 0")
    mock("sha256sum", '[[ "$SCENARIO" != bad_checksum ]]')
    mock(
      "mcp-publisher",
      `echo "$1" >> calls
if [[ "$1" == login ]]; then [[ "$2" == github-oidc ]]; exit 0; fi
[[ "$1" == publish ]]
if [[ "$SCENARIO" == refused ]]; then exit 1; fi
if [[ "$SCENARIO" == delayed && ! -f retried ]]; then touch retried; exit 1; fi
touch accepted
[[ "$SCENARIO" != lost_reply ]]`,
    )
    execFileSync("tar", ["-czf", "publisher.tgz", "mcp-publisher"], opts)
    mock(
      "curl",
      `while (( $# > 1 )); do
  if [[ "$1" == -o ]]; then shift; out=$1; fi
  shift
done
case "$1" in
  https://registry.npmjs.org/@talonic%2fmcp/1.2.3)
    [[ "$SCENARIO" != missing_npm ]] || exit 22
    cp npm.json "$out" ;;
  https://registry.npmjs.org/@talonic/mcp/-/mcp-1.2.3.tgz)
    if [[ "$SCENARIO" == delayed && ! -f propagated ]]; then touch propagated; exit 22; fi ;;
  https://registry.modelcontextprotocol.io/*/versions/1.2.3)
    if [[ "$SCENARIO" == outage ]]; then echo 503
    elif [[ "$SCENARIO" == inactive || "$SCENARIO" == exists || ( -f accepted && "$SCENARIO" != invisible ) ]]; then
      cp listed.json "$out"; echo 200
    else
      echo '{"status":404}' > "$out"; echo 404
    fi ;;
  https://github.com/modelcontextprotocol/registry/releases/download/*)
    cp publisher.tgz "$out" ;;
  *) exit 99 ;;
esac`,
    )
    const result = spawnSync("bash", [script, version], { ...opts, timeout: 10000 })
    if (result.error) throw result.error
    const calls = readFileSync(join(dir, "calls"), "utf8").split("\n").filter(Boolean)
    return { code: result.status, calls, output: result.stdout + result.stderr }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe.skipIf(process.platform === "win32")("MCP Registry release", () => {
  it("waits for the tarball and retries a refused publication", () => {
    const r = run("delayed")
    expect(r.output).toContain("Waiting for")
    expect(r.calls).toEqual(["login", "publish", "publish"])
    expect(r.code).toBe(0)
  })
  it("does not submit an existing release again", () => {
    expect(run("exists")).toMatchObject({ code: 0, calls: [] })
  })
  it("checks the listing if the publisher loses its reply", () => {
    expect(run("lost_reply")).toMatchObject({ code: 0, calls: ["login", "publish"] })
  })
  it("refuses a different release version", () => {
    expect(run("exists", "1.2.4")).toMatchObject({ code: 1, calls: [] })
  })
  it.each(["missing_npm", "changed", "inactive", "outage", "bad_checksum"])(
    "fails before login on %s",
    (key) => {
      expect(run(key)).toMatchObject({ code: 1, calls: [] })
    },
  )
  it("fails after bounded refusals", () => {
    const r = run("refused")
    expect(r.code).toBe(1)
    expect(r.calls.filter((x) => x === "publish")).toHaveLength(8)
  })
  it("reports an accepted but invisible version without republishing", () => {
    expect(run("invisible")).toMatchObject({ code: 1, calls: ["login", "publish"] })
  })
})

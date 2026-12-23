#!/usr/bin/env bash
# Run from the repository root on the GitHub-hosted Ubuntu runner. Only the
# registry is written here. This script never bumps a version or publishes npm.
set -euo pipefail

fail() { echo "::error::$*" >&2; exit 1; }
version=${1:-}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail 'Expected an exact release version.'
[[ "${GITHUB_REF:-}" == refs/heads/main && "${GITHUB_REPOSITORY:-}" == talonicdev/talonic-mcp ]] ||
  fail 'Publish the official listing from main only.'

name=io.github.talonicdev/talonic-mcp
jq -e --arg v "$version" --arg n "$name" '
  .name == $n and .version == $v and (.packages | length == 1) and
  .packages[0].registryType == "npm" and .packages[0].identifier == "@talonic/mcp" and
  .packages[0].version == $v
' server.json >/dev/null || fail 'This server.json does not match the requested version.'
jq -e --arg v "$version" '.name == "@talonic/mcp" and .version == $v' package.json >/dev/null ||
  fail 'This checkout is for a different npm version.'

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
npm="https://registry.npmjs.org/@talonic%2fmcp/$version"
tarball="https://registry.npmjs.org/@talonic/mcp/-/mcp-$version.tgz"
listing="https://registry.modelcontextprotocol.io/v0.1/servers/io.github.talonicdev%2Ftalonic-mcp/versions/$version"
fetch() { curl --fail --silent --show-error --connect-timeout 5 --max-time 12 "$@"; }

# The npm version document and tarball can reach different replicas at
# different times. Never turn a timeout into permission to publish.
ready=false
for attempt in {1..30}; do
  if fetch -o "$tmp/npm.json" "$npm" && fetch -I -o /dev/null "$tarball"; then
    ready=true
    break
  fi
  echo "Waiting for @talonic/mcp@$version on npm ($attempt/30)"
  if (( attempt < 30 )); then sleep 15; fi
done
[[ "$ready" == true ]] || fail 'npm availability unconfirmed. Retry only the registry after propagation.'
head=$(jq -er --arg v "$version" --arg n "$name" --arg url "$tarball" '
  select(.name == "@talonic/mcp" and .version == $v and .mcpName == $n and .dist.tarball == $url)
  | .gitHead | select(test("^[a-f0-9]{40}$"))
' "$tmp/npm.json") || fail 'Unexpected npm identity or source revision.'
git merge-base --is-ancestor "$head" HEAD || fail 'The npm commit is not in this checkout.'
git show "$head:server.json" | cmp - server.json ||
  fail 'The listing must match the source of the published npm version.'

# Only an explicit missing version permits a write. Neither a read outage nor
# an unexpected listing is evidence that this version needs publishing.
listed() {
  local status
  status=$(curl --silent --show-error --connect-timeout 5 --max-time 12 --retry 2 \
    -o "$tmp/listed.json" -w '%{http_code}' "$listing") || fail 'Registry read failed.'
  if [[ "$status" == 404 ]] && jq -e '.status == 404' "$tmp/listed.json" >/dev/null; then
    return 1
  fi
  [[ "$status" == 200 ]] || fail "Could not check the public listing (HTTP $status)."
  jq -e --slurpfile local server.json '
    .server as $s | $local[0] as $l |
    ._meta["io.modelcontextprotocol.registry/official"].status == "active" and
    $s.name == $l.name and $s.version == $l.version and $s.remotes == $l.remotes and
    ($s.packages | length == 1) and $s.packages[0].registryType == "npm" and
    $s.packages[0].identifier == $l.packages[0].identifier and
    $s.packages[0].version == $l.version and $s.packages[0].transport == $l.packages[0].transport
  ' "$tmp/listed.json" >/dev/null || fail 'Unexpected or inactive public listing.'
}
if listed; then
  echo "Registry already serves $name $version."
  exit 0
fi

# Same publisher as the public release workflow. Pin the downloaded bytes
# before running a program with access to the runner's identity.
fetch -L --retry 2 -o "$tmp/publisher.tgz" \
  https://github.com/modelcontextprotocol/registry/releases/download/v1.7.9/mcp-publisher_linux_amd64.tar.gz
echo "ab128162b0616090b47cf245afe0a23f3ef08936fdce19074f5ba0a4469281ac  $tmp/publisher.tgz" | sha256sum --check
tar -xzf "$tmp/publisher.tgz" -C "$tmp" mcp-publisher
"$tmp/mcp-publisher" login github-oidc
# The Registry itself may still see a stale npm replica.
for attempt in {1..8}; do
  if "$tmp/mcp-publisher" publish; then
    break
  fi
  if listed; then exit 0; fi
  if (( attempt == 8 )); then fail "Registry refused $name $version."; fi
  sleep 30
done
# Poll only the read endpoint after an accepted write.
for attempt in {1..12}; do
  if listed; then
    echo "Verified $name $version in the MCP Registry."
    exit 0
  fi
  if (( attempt < 12 )); then sleep 10; fi
done
fail 'The Registry accepted the write but the public listing could not be verified.'

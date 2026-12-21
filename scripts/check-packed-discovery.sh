#!/usr/bin/env bash
# Run after npm run build. Install outside the checkout so missing package
# files or dependencies cannot silently resolve against the source tree.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Exercise the release prepack step explicitly while keeping other scripts disabled.
npm run prepack
npm pack --silent --ignore-scripts --pack-destination "$tmp"
cp scripts/check-installed-discovery.mjs "$tmp/"
cd "$tmp"
printf '%s\n' '{"private":true,"name":"discovery-check"}' > package.json
npm install --ignore-scripts --no-audit --no-fund ./*.tgz
node check-installed-discovery.mjs
node node_modules/@talonic/mcp/scripts/offline/verify.mjs

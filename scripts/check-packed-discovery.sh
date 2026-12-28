#!/usr/bin/env bash
# Run after npm run build. Install outside the checkout so missing package
# files or dependencies cannot silently resolve against the source tree.
set -euo pipefail
# This first-use path must also work in a checkout without installed dependencies.
node --require ./scripts/offline/block.cjs scripts/check-trace-sample.mjs
tmp=$(mktemp -d)
repo="$PWD"
trap 'rm -rf "$tmp"' EXIT
# Exercise the release prepack step explicitly while keeping other scripts disabled.
npm run prepack
npm pack --silent --ignore-scripts --pack-destination "$tmp"
compiler="$PWD/node_modules/.bin/tsc"
cp scripts/check-installed-discovery.mjs scripts/check-csv-starter.mjs scripts/check-csv-consumer.mts "$tmp/"
cd "$tmp"
printf '%s\n' '{"private":true,"name":"discovery-check"}' > package.json
npm install --ignore-scripts --no-audit --no-fund ./*.tgz
"$compiler" --strict --noEmit --target es2022 --lib es2022 --module nodenext check-csv-consumer.mts
node check-installed-discovery.mjs
node check-csv-starter.mjs
python3 -I "$repo/scripts/check-three-way-match.py" "$tmp/node_modules/@talonic/mcp/skills/talonic-three-way-match"
node node_modules/@talonic/mcp/scripts/offline/verify.mjs

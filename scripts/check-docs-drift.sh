#!/usr/bin/env bash
# The pull-request merge tree and the published push must use the same check.
# Compare the PR's test merge with its base, or the end of the push with its start.
set -euo pipefail

before=${1:-}
if [[ -z "$before" || "$before" == 0000000000000000000000000000000000000000 ]]; then
  before=HEAD~1
fi
before=$(git rev-parse --verify --end-of-options "$before^{commit}")
range="$before..HEAD"

changed=$(git diff --name-only --no-renames "$range" -- src/tools/ src/http-server.ts src/server-factory.ts src/resources/)
if [[ -z "$changed" ]]; then
  echo "No documentable source paths changed."
  exit 0
fi
mirror=$(git diff --name-only --no-renames --diff-filter=AM "$range" -- docs/sections.json)
if [[ "$mirror" == docs/sections.json ]]; then
  echo "docs/sections.json updated alongside source."
  exit 0
fi

# Retain the existing explicit exception for changes with no public effect.
exception=$(git log --format=%H -1 -i --fixed-strings --grep='[skip docs]' "$range")
if [[ -n "$exception" ]]; then
  echo "Found [skip docs]. Retain the marker in the final commit if squashing."
  exit 0
fi
echo "::error::Documentable source paths changed but docs/sections.json was not updated."
echo "Update the relevant src/content/sections/*.ts, then rebuild and regenerate the mirror."
echo "Run npm run build && node scripts/gen-docs.mjs --mirror"
echo "Only for changes with no documentation impact, include [skip docs] in the commit message."
exit 1

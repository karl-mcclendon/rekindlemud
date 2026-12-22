#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
commit=$(git rev-parse HEAD)
if [[ "$(git branch --show-current)" != main || "$(git ls-remote origin refs/heads/main | cut -f1)" != "$commit" ]]; then
  echo "Deploy from main after pushing the commit to origin." >&2
  exit 1
fi
export GH_REPO=karl-mcclendon/rekindlemud-ops
url=$(gh workflow run alpha.yml --ref main -f operation=deploy -f commit="$commit")
echo "Deploying $commit at $url"
exec deploy/wait.sh "$url" deploy

#!/bin/bash
set -eu
export GIT_TERMINAL_PROMPT=0
test "$(git branch --show-current)" = main
git fetch -q --no-tags origin refs/heads/main:refs/remotes/origin/main
sha=$(git rev-parse origin/main)
if [ -f .private/deployed-sha ] && [ "$(cat .private/deployed-sha)" = "$sha" ]; then
  exit 0
fi
git diff --quiet && git diff --cached --quiet || exit 1
git merge --ff-only "$sha"
test "$(git rev-parse HEAD)" = "$sha"
docker compose up -d --force-recreate
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:10310/health >/dev/null
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:10311/health >/dev/null
echo "$sha" > .private/deployed-sha
echo "$(date -u) deployed $sha"

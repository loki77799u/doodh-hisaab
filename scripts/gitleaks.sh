#!/usr/bin/env sh
# Full-history secret scan with gitleaks (every commit on every branch), plus the working tree.
# Uses a local gitleaks if installed, otherwise the official Docker image. Findings are redacted.
#   scripts/gitleaks.sh            # history + working tree (.env and other gitignored files are skipped)
set -eu
cd "$(dirname "$0")/.."
VERSION=v8.24.0
if command -v gitleaks >/dev/null 2>&1; then
  run() { gitleaks "$@"; }
  SRC=.
else
  run() { docker run --rm -v "$PWD:/repo" -w /repo "zricethezav/gitleaks:$VERSION" "$@"; }
  SRC=/repo
fi
echo "gitleaks: scanning git history…"
run git "$SRC" --config "$SRC/.gitleaks.toml" --redact --no-banner --log-opts="--all"
echo "gitleaks: scanning tracked files in the working tree…"
# Only files git tracks or would track: .env, node_modules and data/ are excluded by .gitignore.
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
git ls-files -co --exclude-standard -z | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp "$2" "$1/$2"' _ "$TMP" {}
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks dir "$TMP" --config .gitleaks.toml --redact --no-banner
else
  docker run --rm -v "$TMP:/scan" -v "$PWD/.gitleaks.toml:/gitleaks.toml:ro" "zricethezav/gitleaks:$VERSION" dir /scan --config /gitleaks.toml --redact --no-banner
fi
echo "gitleaks: clean"

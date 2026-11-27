#!/usr/bin/env bash
# Looks for API keys and other secrets before they reach git.
#   scripts/check-secrets.sh --staged   scan what is about to be committed (pre-commit hook)
#   scripts/check-secrets.sh --all      scan every commit in history plus tracked files
# Exits 1 and prints file and line hints (never the full value) when something looks like a secret.
set -euo pipefail

mode="${1:---staged}"
cd "$(git rev-parse --show-toplevel)"

# Patterns for real-looking secrets. Placeholders such as "your-key-here" or ${VAR:-} do not match.
patterns=(
  'sk-(proj-)?[A-Za-z0-9_-]{20,}'                     # OpenAI-style keys
  'sk_[a-z0-9]{6,}_[A-Za-z0-9]{16,}'                  # Sarvam-style keys
  'gh[pousr]_[A-Za-z0-9]{30,}'                        # GitHub tokens
  'AKIA[0-9A-Z]{16}'                                  # AWS access key ids
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'                # private keys
  '(API_KEY|APIKEY|SECRET|TOKEN|subscription-key)["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"']?[A-Za-z0-9_.-]{20,}'
)
joined="$(IFS='|'; echo "${patterns[*]}")"
# Values that are clearly placeholders (e.g. in .env.example) are not secrets.
placeholder='[:=][[:space:]]*["'"'"']?(your[-_]|<|changeme|xxx|placeholder|replace)'
found=0

mask() { sed -E 's/([A-Za-z0-9_.-]{6})[A-Za-z0-9_.-]{8,}/\1…(hidden)/g'; }

if [[ "$mode" == "--staged" ]]; then
  # Block any staged .env file except .env.example.
  if git diff --cached --name-only | grep -E '(^|/)\.env($|\.)' | grep -vE '\.env\.example$' >/dev/null; then
    echo "check-secrets: a .env file is staged. Unstage it: git restore --staged .env" >&2
    found=1
  fi
  hits="$(git diff --cached -U0 --no-color | grep -E '^\+' | grep -vE '^\+\+\+' | grep -nE -- "$joined" | grep -viE -- "$placeholder" || true)"
  if [[ -n "$hits" ]]; then
    echo "check-secrets: possible secret in staged changes:" >&2
    echo "$hits" | mask >&2
    found=1
  fi
elif [[ "$mode" == "--all" ]]; then
  if git log --all --format='%h' -- .env | grep -q .; then
    echo "check-secrets: .env appears in git history:" >&2
    git log --all --oneline -- .env >&2
    found=1
  fi
  hits="$(git log -p --all --no-color | grep -E '^\+' | grep -vE '^\+\+\+' | grep -nE -- "$joined" | grep -viE -- "$placeholder" || true)"
  if [[ -n "$hits" ]]; then
    echo "check-secrets: possible secret in git history:" >&2
    echo "$hits" | mask >&2
    found=1
  fi
  tree="$(git grep -nIE -- "$joined" | grep -viE -- "$placeholder" || true)"
  if [[ -n "$tree" ]]; then
    echo "check-secrets: possible secret in tracked files:" >&2
    echo "$tree" | mask >&2
    found=1
  fi
else
  echo "usage: $0 [--staged|--all]" >&2
  exit 2
fi

if [[ "$found" -eq 0 ]]; then
  echo "check-secrets: clean ($mode)"
fi
exit "$found"

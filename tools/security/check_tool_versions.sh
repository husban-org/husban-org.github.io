#!/usr/bin/env bash
# Prints the tool versions pinned in .github/workflows next to the newest release of each.
# Read only: it asks github.com for the "latest release" redirect and changes nothing.
# Why: Dependabot does not see tools that a workflow downloads with curl. Run this about once a month.
#   bash tools/security/check_tool_versions.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

check() { # name, repo, workflow env variable
  local name="$1" repo="$2" var="$3" pinned latest
  pinned="$(grep -rhoE "^[[:space:]]*${var}: \"[^\"]+\"" .github/workflows | head -n1 | sed -E 's/.*"([^"]+)".*/\1/')"
  latest="$(curl -fsSI --proto '=https' "https://github.com/${repo}/releases/latest" | tr -d '\r' | sed -nE 's#^[Ll]ocation: .*/tag/v?(.*)$#\1#p')"
  if [ -z "$pinned" ] || [ -z "$latest" ]; then
    printf '%-11s could not read (pinned=%s latest=%s)\n' "$name" "${pinned:-?}" "${latest:-?}"
  elif [ "$pinned" = "$latest" ]; then
    printf '%-11s %s  up to date\n' "$name" "$pinned"
  else
    printf '%-11s pinned %s, newest %s  <- read the release notes, then update the version and its SHA256 in the workflow\n' "$name" "$pinned" "$latest"
  fi
}

check gitleaks   gitleaks/gitleaks   GITLEAKS_VERSION
check actionlint rhysd/actionlint    ACTIONLINT_VERSION
check shellcheck koalaman/shellcheck SHELLCHECK_VERSION
check ruff       astral-sh/ruff      RUFF_VERSION
# trivy: a newer version is NOT automatically safe to take. Read the security advisory GHSA-69fq-xp46-6x23 and verify the checksum and signature first.
check trivy      aquasecurity/trivy  TRIVY_VERSION

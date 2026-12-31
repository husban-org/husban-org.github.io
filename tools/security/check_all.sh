#!/usr/bin/env bash
# Runs every local safety check in one go and prints the result in Bangla.
#   bash tools/security/check_all.sh
# It only reads. It changes no file in the repo and prints no secret value:
# gitleaks writes its report to a temp file, and only file, line and rule name are shown.
# Tool folder: ~/husban-security-bin (override with BIN_DIR=/path).
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

BIN_DIR="${BIN_DIR:-$HOME/husban-security-bin}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
GOOD=0
BAD=0

ok()  { GOOD=$((GOOD + 1)); printf '  ঠিক আছে: %s\n' "$1"; }
bad() { BAD=$((BAD + 1));  printf '  লাল: %s\n' "$1"; shift; for l in "$@"; do printf '       %s\n' "$l"; done; }
need() { [ -x "$BIN_DIR/$1" ] || { bad "$1 পাওয়া যায়নি ($BIN_DIR/$1), তাই এই যাচাই হয়নি"; return 1; }; }

# gitleaks: $1 = dir or git, $2 = config, $3 = label
leaks() {
  local mode="$1" cfg="$2" label="$3" rc
  need gitleaks || return
  "$BIN_DIR/gitleaks" "$mode" --no-banner --redact --no-color --log-level error \
    --config "$cfg" --report-format json --report-path "$TMP/leaks.json" . >/dev/null 2>"$TMP/leaks.err"
  rc=$?
  if [ "$rc" -eq 0 ]; then ok "$label: কোনো গোপন কী পাওয়া যায়নি"
  elif [ "$rc" -eq 1 ] && [ -s "$TMP/leaks.json" ]; then
    mapfile -t lines < <(python3 -I -c '
import json,sys
for f in json.load(open(sys.argv[1]))[:20]:
    print("%s লাইন %s, নিয়ম %s" % (f.get("File"), f.get("StartLine"), f.get("RuleID")))
' "$TMP/leaks.json")
    bad "$label: গোপন কী পাওয়া গেছে (মান ছাপা হয়নি, শুধু জায়গা)" "${lines[@]}"
  else bad "$label: gitleaks চলেনি (exit $rc)"; fi
}

# run a tool; show the first lines of its output only when it fails
tool() { # label, command...
  local label="$1"; shift
  if "$@" >"$TMP/out.txt" 2>&1; then ok "$label: ভুল নেই"
  else mapfile -t lines < <(head -n 6 "$TMP/out.txt" | cut -c1-160); bad "$label: ভুল পাওয়া গেছে" "${lines[@]}"; fi
}

echo "১. গোপন কী খোঁজা (gitleaks)"
leaks dir "$PWD/.github/gitleaks.toml" "বর্তমান ফাইল"
leaks git "$PWD/.github/gitleaks.toml" "পুরো ইতিহাস"
leaks dir "$PWD/.github/gitleaks-warn.toml" "বর্তমান ফাইল (সতর্কতার নিয়ম)"

echo "২. কোড ও ওয়ার্কফ্লো পরীক্ষা"
if need actionlint; then tool "actionlint (ওয়ার্কফ্লো ফাইল)" "$BIN_DIR/actionlint" .github/workflows/*.yml; fi
if need shellcheck; then tool "shellcheck (শেল স্ক্রিপ্ট)" "$BIN_DIR/shellcheck" publish.sh serve.sh tools/security/*.sh; fi
if need ruff; then tool "ruff (পাইথন ফাইল)" "$BIN_DIR/ruff" check --no-cache --config .github/ruff.toml tools/*.py; fi

echo "৩. কুরআনের লেখা"
if [ -f tools/check_quran_text.py ]; then
  tool "কুরআন চেকার (নতুন ভাঙা অক্ষর)" python3 -I tools/check_quran_text.py
else
  echo "  দেখা হয়নি: এই শাখায় tools/check_quran_text.py নেই"
fi

echo "৪. ওয়ার্কফ্লোর নিয়ম"
wf_problems=()
for f in .github/workflows/*.yml; do
  n="$(basename "$f")"
  # every "uses:" must point to a full 40 character commit
  while IFS= read -r l; do
    grep -Eq '@[0-9a-f]{40}([[:space:]]|$)' <<<"$l" || wf_problems+=("$n: SHA দিয়ে বাঁধা নয়: $(printf '%s' "$l" | sed -E 's/^[[:space:]-]*//' | cut -c1-80)")
  done < <(grep -E '^[[:space:]-]*uses:' "$f")
  grep -Eq '^[[:space:]]*runs-on:[[:space:]]*ubuntu-24\.04[[:space:]]*$' "$f" || wf_problems+=("$n: runs-on ubuntu-24.04 নয়")
  grep -Eq '^permissions:' "$f" || wf_problems+=("$n: permissions নেই")
  grep -Eq 'timeout-minutes:' "$f" || wf_problems+=("$n: timeout-minutes নেই")
  grep -Eq '^concurrency:' "$f" || wf_problems+=("$n: concurrency নেই")
  grep -Eq 'pull_request_target' "$f" && wf_problems+=("$n: pull_request_target আছে")
  grep -Eq '\$\{\{[[:space:]]*github\.event' "$f" && wf_problems+=("$n: github.event সরাসরি ব্যবহার হয়েছে")
  grep -Eq 'contents:[[:space:]]*write' "$f" && wf_problems+=("$n: contents: write আছে")
  # every downloaded tool needs a 64 character sha256
  while IFS= read -r l; do
    grep -Eq '"[0-9a-f]{64}"' <<<"$l" || wf_problems+=("$n: চেকসাম ঠিক নয়: $(printf '%s' "$l" | sed -E 's/^[[:space:]]*//' | cut -c1-60)")
  done < <(grep -E '^[[:space:]]*[A-Z_]+_SHA256:' "$f")
done
if [ "${#wf_problems[@]}" -eq 0 ]; then ok "সব action SHA দিয়ে বাঁধা, সব টুলের চেকসাম আছে, permissions ও সময়সীমা আছে"
else bad "ওয়ার্কফ্লোর নিয়ম ভাঙা" "${wf_problems[@]}"; fi

echo "৫. রেপোর অবস্থা"
if git ls-files --error-unmatch spec >/dev/null 2>&1; then
  echo "  সতর্কতা: spec/ এর ফাইল এখনো গিটে ট্র্যাক হচ্ছে (git rm -r --cached spec/ বাকি)"
else ok "spec/ গিটে ট্র্যাক হচ্ছে না"; fi
if grep -Eq '(^|/)(\.env[^/]*|[^/]*\.pem|[^/]*\.key)$' < <(git ls-files); then
  bad "গিটে .env, .pem বা .key ফাইল ট্র্যাক হচ্ছে"
else ok ".env, .pem, .key ফাইল ট্র্যাক হচ্ছে না"; fi

echo
if [ "$BAD" -eq 0 ]; then echo "সারাংশ: সব ঠিক আছে ($GOOD টি যাচাই পাস)"; exit 0
else echo "সারাংশ: $BAD টি লাল, $GOOD টি ঠিক। লাল অংশের কারণ ওপরে লেখা"; exit 1; fi

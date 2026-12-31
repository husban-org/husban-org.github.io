#!/usr/bin/env bash
# Pre-commit hook: runs "gitleaks git --pre-commit --staged" (the current form of "protect --staged") before every commit.
# The OWNER runs this once, after reading it:   bash tools/security/install_hooks.sh
# It writes ONE file, .git/hooks/pre-commit (git does not track .git/hooks, so nothing is committed).
# It refuses to overwrite a pre-commit hook that is not ours.
# Remove it with:  rm .git/hooks/pre-commit
set -euo pipefail
cd "$(dirname "$0")/../.."

HOOK=".git/hooks/pre-commit"
MARK="# husban-gitleaks-hook"

if [ -e "$HOOK" ] && ! grep -q "$MARK" "$HOOK"; then
  echo "আগে থেকেই অন্য একটি pre-commit হুক আছে: $HOOK। কিছু বদলানো হয়নি।"
  echo "Another pre-commit hook already exists at $HOOK. Nothing changed."
  exit 1
fi

cat > "$HOOK" <<'EOF'
#!/usr/bin/env bash
# husban-gitleaks-hook
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
bin="${GITLEAKS_BIN:-$HOME/husban-security-bin/gitleaks}"
if [ ! -x "$bin" ]; then
  echo "gitleaks পাওয়া যায়নি: $bin (GITLEAKS_BIN দিয়ে পথ দিন)। এই কমিট যাচাই হয়নি।" >&2
  exit 0   # a missing tool must not block daily work; the CI scan still runs
fi
if [ ! -f "$root/.github/gitleaks.toml" ]; then
  echo "gitleaks.toml এই শাখায় নেই। এই কমিট যাচাই হয়নি।" >&2
  exit 0   # same rule: a missing config must not block daily work; the CI scan still runs
fi
# --redact keeps values out of the output.
# warning-only rules: print, never block
"$bin" git --pre-commit --staged --redact --no-banner --config "$root/.github/gitleaks-warn.toml" \
  || echo "সতর্কতা: gitleaks-warn.toml এর নিয়মে কিছু মিলেছে (কমিট থামানো হয়নি)।" >&2
exec "$bin" git --pre-commit --staged --redact --no-banner --config "$root/.github/gitleaks.toml"
EOF
chmod +x "$HOOK"
echo "হুক বসেছে: $HOOK"
echo "পরীক্ষা: নকল টোকেন সহ একটি ফাইল stage করে git commit দিন, কমিট থামা উচিত।"

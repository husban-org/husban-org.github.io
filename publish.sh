#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

MSG="${1:-}"
if [ -z "$MSG" ]; then
  echo "ব্যবহার: ./publish.sh \"কমিট মেসেজ\""
  echo "উদাহরণ: ./publish.sh \"v1.63.51 ফিক্স\""
  exit 1
fi

echo "== স্ট্যাটাস =="
git status -sb
echo

echo "== add =="
git add -A

echo "== commit =="
if git diff --cached --quiet; then
  echo "কমিট করার মতো নতুন বদল নেই (আগের কমিটই পুশ হবে)।"
else
  git commit -m "$MSG"
fi

echo "== push 1/2: Public (লোকাল -> GitHub public) =="
git push origin main

echo "== push 2/2: Private (লোকাল -> GitHub private) =="
git push private main

# লোকাল private ক্লোনটাও সিঙ্ক রাখি (থাকলে)
PRIVATE_LOCAL="/home/shaan/Projects/husban-private"
if [ -d "$PRIVATE_LOCAL/.git" ]; then
  echo "== লোকাল private ক্লোন সিঙ্ক =="
  git -C "$PRIVATE_LOCAL" pull --ff-only origin main >/dev/null 2>&1 || true
fi

echo
echo "✅ পাবলিশ হয়ে গেছে (Public → Private)। GitHub Pages কয়েক মিনিটের মধ্যে আপডেট হবে: https://husban.org"

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PORT="${1:-8750}"
echo "Husban local server: http://127.0.0.1:${PORT}"
echo "বন্ধ করতে Ctrl+C চাপুন।"
python3 -m http.server "$PORT" --bind 0.0.0.0

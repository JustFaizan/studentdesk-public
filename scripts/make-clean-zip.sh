#!/usr/bin/env bash
# Builds a clean source zip: no secrets, no build output, no dependencies, no Lovable leftovers.
set -euo pipefail
cd "$(dirname "$0")/.."

if grep -rIniE "lovable|gpt-?eng|gptengineer|__l5e" . \
     --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.output --exclude=make-clean-zip.sh >/dev/null; then
  echo "Found Lovable/GPT Engineer references - aborting:" >&2
  grep -rIniE "lovable|gpt-?eng|gptengineer|__l5e" . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.output --exclude=make-clean-zip.sh >&2
  exit 1
fi

OUT="${1:-studentdesk-clean.zip}"
rm -f "$OUT"
zip -qr "$OUT" . \
  -x "node_modules/*" ".output/*" ".nitro/*" ".wrangler/*" ".tanstack/*" "dist/*" ".git/*" \
     ".env" ".env.local" ".env.*.local" "*.log" ".DS_Store" "$OUT"
echo "Created $OUT ($(du -h "$OUT" | cut -f1)) - .env was NOT included."

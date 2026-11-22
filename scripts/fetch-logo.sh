#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
URL="https://www.jakartamrt.co.id/assets/logo-white-DZ62P-M6.png"
DIR="src/assets/brand"
OUT="$DIR/logo-white.png"
mkdir -p "$DIR"
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
curl -fsSL "$URL" -o "$TMP"
SIZE=$(wc -c < "$TMP" | tr -d ' ')
[ "$SIZE" -le 204800 ] || { echo "logo too large: $SIZE bytes" >&2; exit 1; }
[ "$(head -c 8 "$TMP" | od -An -tx1 | tr -d ' \n')" = "89504e470d0a1a0a" ] || { echo "not a PNG" >&2; exit 1; }
mv "$TMP" "$OUT"
SHA=$(shasum -a 256 "$OUT" | cut -d' ' -f1)
printf '{\n  "url": "%s",\n  "accessed": "%s",\n  "sha256": "%s",\n  "note": "public site logo file referenced by docs/DESIGN.md Brand table"\n}\n' "$URL" "$(date +%Y-%m-%d)" "$SHA" > "$DIR/logo-white.provenance.json"
echo "ok $SIZE bytes $SHA"

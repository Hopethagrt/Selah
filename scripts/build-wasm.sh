#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$ROOT_DIR/public/wasm"

if ! command -v wasm-pack >/dev/null 2>&1; then
  echo "wasm-pack not found. Install with: cargo install wasm-pack" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
(
  cd "$ROOT_DIR"
  wasm-pack build crates/selahcue-wasm \
    --target web \
    --release \
    --out-dir ../../public/wasm \
    --out-name selahcue_wasm
)

rm -f "$OUT_DIR/.gitignore" "$OUT_DIR/package.json"
echo "Built selahcue_wasm -> $OUT_DIR"

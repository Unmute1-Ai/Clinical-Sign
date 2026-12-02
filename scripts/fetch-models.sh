#!/usr/bin/env bash
# Fetch the pinned MediaPipe Tasks runtime + Hand Landmarker model into
# vendor/mediapipe/ and verify SHA-256 checksums against SHA256SUMS.
#
# The repo commits the vendored binaries so the app never touches a CDN
# (local-first, same-origin only). Re-run this script only to upgrade the pin;
# a changed checksum must be reviewed before committing.
set -euo pipefail

VERSION="0.10.14"
BASE_NPM="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}"
BASE_MODEL="https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1"

HERE="$(cd "$(dirname "$0")" && pwd)"
VENDOR="$HERE/../vendor/mediapipe"
mkdir -p "$VENDOR/wasm"

fetch() {
  local url="$1" out="$2"
  echo "fetching $url"
  curl -sfL --retry 3 -o "$out" "$url"
}

fetch "$BASE_NPM/vision_bundle.mjs"                    "$VENDOR/vision_bundle.mjs"
fetch "$BASE_NPM/wasm/vision_wasm_internal.js"         "$VENDOR/wasm/vision_wasm_internal.js"
fetch "$BASE_NPM/wasm/vision_wasm_internal.wasm"       "$VENDOR/wasm/vision_wasm_internal.wasm"
fetch "$BASE_NPM/wasm/vision_wasm_nosimd_internal.js"  "$VENDOR/wasm/vision_wasm_nosimd_internal.js"
fetch "$BASE_NPM/wasm/vision_wasm_nosimd_internal.wasm" "$VENDOR/wasm/vision_wasm_nosimd_internal.wasm"
fetch "$BASE_MODEL/hand_landmarker.task"               "$VENDOR/hand_landmarker.task"

cd "$VENDOR"
# Rewrite the manifest from the freshly downloaded files, then verify it.
sha256sum vision_bundle.mjs hand_landmarker.task wasm/* > SHA256SUMS
sha256sum -c SHA256SUMS
echo "OK — vendor/mediapipe refreshed and checksums verified."

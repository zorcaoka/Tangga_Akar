#!/bin/bash
# Render the game's sounds offline for one revision and write WAV + PNG + report.
# usage: tools/loop/audio/render.sh <git-ref|WORKTREE> <out-dir>
# Output: <out>/<scene>.wav, <out>/<scene>.png, <out>/report.json, <out>/report.md
set -e
REF="$1"; OUT="$(realpath -m "$2")"
ROOT="$(git rev-parse --show-toplevel)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
if [ "$REF" = "WORKTREE" ]; then cp -r "$ROOT/src" "$TMP/"; else git -C "$ROOT" archive "$REF" src | tar -x -C "$TMP"; fi
mkdir -p "$TMP/tools/loop/audio"; cp "$ROOT/tools/loop/audio/harness.ts" "$TMP/tools/loop/audio/"; ln -s "$ROOT/node_modules" "$TMP/node_modules"
"$ROOT/node_modules/.bin/esbuild" "$TMP/tools/loop/audio/harness.ts" --bundle --format=iife --outfile="$TMP/h.js" --log-level=error
mkdir -p "$OUT"
NODE_PATH="$(npm root -g)" node "$ROOT/tools/loop/audio/render.cjs" "$TMP/h.js" "$OUT"

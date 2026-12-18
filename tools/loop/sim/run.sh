#!/bin/bash
# usage: tools/loop/sim/run.sh <src-root> <out.json> [seeds] [runs-per-campaign]
# Bundles tools/loop/sim/bot.ts against <src-root>/src (repo dir, or an extracted git ref) and runs
# every policy in parallel in Node, then prints the summary (report.py).
set -e
ROOT="$(git rev-parse --show-toplevel)"
SRC="$(realpath "$1")"; OUT="$(realpath -m "$2")"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/tools/loop/sim"; cp "$ROOT"/tools/loop/sim/*.ts "$TMP/tools/loop/sim/"
cp -r "$SRC/src" "$TMP/src"; ln -s "$ROOT/node_modules" "$TMP/node_modules"
"$ROOT/node_modules/.bin/esbuild" "$TMP/tools/loop/sim/bot.ts" --bundle --platform=node --format=cjs --log-level=error --outfile="$TMP/bot.cjs"
for p in runner careful greedy casual; do node "$TMP/bot.cjs" "${3:-12}" "${4:-3}" $p > "$TMP/$p.json" 2>"$TMP/$p.log" & done
wait
python3 -c "import json,sys; print(json.dumps(sum((json.load(open(f)) for f in sys.argv[1:]), [])))" "$TMP"/{runner,careful,greedy,casual}.json > "$OUT"
python3 "$ROOT/tools/loop/sim/report.py" "$OUT" "${OUT%.json}.md"

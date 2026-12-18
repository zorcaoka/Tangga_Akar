#!/bin/bash
# Bangun satu revisi game dan ambil screenshot adegan tetap.
# usage: tools/loop/snap.sh <git-ref|WORKTREE> <out-dir> <port>
#   WORKTREE = pakai isi working tree saat ini (perubahan belum di-commit).
# Hook debug (__sim/__eng) hanya disisipkan di salinan sementara, TIDAK pernah di repo.
set -e
REF="$1"; OUT="$(realpath -m "$2")"; PORT="${3:-4700}"
ROOT="$(git rev-parse --show-toplevel)"
TMP="$(mktemp -d)"
if [ "$REF" = "WORKTREE" ]; then
  cp -r "$ROOT/src" "$ROOT/public" "$ROOT/index.html" "$ROOT/vite.config.ts" "$ROOT/package.json" "$ROOT/tsconfig.json" "$TMP/" 2>/dev/null || true
else
  git -C "$ROOT" archive "$REF" | tar -x -C "$TMP"
fi
ln -s "$ROOT/node_modules" "$TMP/node_modules"
python3 - "$TMP/src/game/engine.ts" <<'P'
import sys
p=sys.argv[1]; s=open(p).read()
a="    this.world.ensureChunks(0);"
assert a in s, 'anchor not found'
s=s.replace(a,a+"\n    (window as any).__sim = this.sim; (window as any).__eng = this;",1)
open(p,'w').write(s)
P
(cd "$TMP" && npx vite build >/dev/null 2>&1) || { echo "BUILD FAILED for $REF"; exit 1; }
(cd "$TMP" && setsid npx vite preview --port "$PORT" --strictPort >/dev/null 2>&1 & echo $! > "$TMP/.pid")
sleep 0.3
PGID="$(cat "$TMP/.pid")"
trap 'kill -- -"$PGID" 2>/dev/null || true; pkill -f "vite preview --port $PORT " 2>/dev/null || true; rm -rf "$TMP"' EXIT
for i in $(seq 1 30); do curl -s -o /dev/null "http://localhost:$PORT/" && break; sleep 0.5; done
mkdir -p "$OUT"
NODE_PATH="$(npm root -g)" node "$ROOT/tools/loop/shots.cjs" "http://localhost:$PORT/" "$OUT"
echo "shots in $OUT"

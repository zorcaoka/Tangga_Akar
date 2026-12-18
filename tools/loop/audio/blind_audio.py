#!/usr/bin/env python3
"""Blind A/B pack for the audio lane.
usage: tools/loop/audio/blind_audio.py <render-old> <render-new> <out-dir> [scene-prefix ...]
Copies PNGs + report.md of each side into out-dir/X and out-dir/Y (random order).
The key goes to out-dir/.key (the judge must NOT open it). With prefixes, only those scenes are copied."""
import os, random, shutil, sys, json
old, new, out = sys.argv[1:4]
only = sys.argv[4:]
flip = random.random() < 0.5
pairs = {'X': new if flip else old, 'Y': old if flip else new}
for k, src in pairs.items():
    d = os.path.join(out, k); shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    for f in sorted(os.listdir(src)):
        if f.endswith('.png') and (not only or any(f.startswith(p) for p in only)):
            shutil.copy(os.path.join(src, f), d)
    shutil.copy(os.path.join(src, 'report.md'), d)
json.dump({'new': 'X' if flip else 'Y'}, open(os.path.join(out, '.key'), 'w'))
print('X and Y written to', out)

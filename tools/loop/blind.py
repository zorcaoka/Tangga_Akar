#!/usr/bin/env python3
"""Acak pasangan A/B untuk juri buta.
usage: tools/loop/blind.py <dir-old> <dir-new> <out-dir>
Menulis out-dir/X/*.png dan out-dir/Y/*.png, kunci di out-dir/.key (JANGAN dibuka juri)."""
import os, random, shutil, sys, json
old, new, out = sys.argv[1:4]
flip = random.random() < 0.5
pairs = {'X': new if flip else old, 'Y': old if flip else new}
for k, src in pairs.items():
    d = os.path.join(out, k); os.makedirs(d, exist_ok=True)
    for f in sorted(os.listdir(src)):
        if f.endswith('.png'): shutil.copy(os.path.join(src, f), d)
json.dump({'new': 'X' if flip else 'Y'}, open(os.path.join(out, '.key'), 'w'))
print('X and Y written to', out)

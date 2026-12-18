#!/usr/bin/env python3
"""Summarise bot.ts output. usage: report.py <runs.json> [out.md]"""
import json, sys, statistics as st
rows = json.load(open(sys.argv[1]))
F = ['maxStep','timeSec','burns','coinsEarned','cratesDelivered','oresMined','rocks','rockSecTotal','rockSecMax',
     'stations','surges','closeCalls','meanGap','pctTimeCrit','pctTimeIdleSafe','choicesPerMin','eventGapMean','eventGapMax','hammerEnd','oilOuts','darkSec','firstBurnSec']
out = []
for pol in dict.fromkeys(r['policy'] for r in rows):
    rs = [r for r in rows if r['policy'] == pol]
    out.append(f"## policy {pol}  (n={len(rs)} runs)")
    ends = {}
    for r in rs: ends[r['end']] = ends.get(r['end'], 0) + 1
    out.append("end causes: " + ", ".join(f"{k} {v}" for k, v in sorted(ends.items())))
    out.append(f"distinct layouts (first 400 steps): {len(set(r.get('layout','') for r in rs))}/{len(rs)}; maxStep stdev {st.pstdev([r['maxStep'] for r in rs]):.0f}")
    out.append("| metric | mean | p10 | median | p90 |")
    out.append("|---|---|---|---|---|")
    for f in F:
        v = sorted(r.get(f, 0) for r in rs)
        q = lambda p: v[min(len(v)-1, int(p*len(v)))]
        out.append(f"| {f} | {st.mean(v):.1f} | {q(.1):.1f} | {st.median(v):.1f} | {q(.9):.1f} |")
    byrun = {}
    for r in rs: byrun.setdefault(r['runNo'], []).append(r)
    out.append("progression (run#: mean maxStep / coins / hammer / rockSecMax): " + "; ".join(
        f"{k+1}: {st.mean(x['maxStep'] for x in v):.0f}/{st.mean(x['coinsEarned'] for x in v):.0f}/{st.mean(x['hammerEnd'] for x in v):.1f}/{st.mean(x['rockSecMax'] for x in v):.0f}s" for k, v in sorted(byrun.items())))
    out.append("")
txt = "\n".join(out)
print(txt)
if len(sys.argv) > 2: open(sys.argv[2], 'w').write(txt)

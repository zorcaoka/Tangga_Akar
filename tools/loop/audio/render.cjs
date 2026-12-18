// Drives harness bundle in headless Chromium; writes WAV/PNG per scene + report.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [bundle, out] = process.argv.slice(2);

function wav(L, R, sr) {
  const n = L.length;
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  const q = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32767)));
  for (let i = 0; i < n; i++) { b.writeInt16LE(q(L[i]), 44 + i * 4); b.writeInt16LE(q(R[i]), 46 + i * 4); }
  return b;
}

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto('about:blank');
  await p.addScriptTag({ content: fs.readFileSync(bundle, 'utf8') });
  await p.waitForFunction(() => window.harnessReady, null, { timeout: 10000 });
  const res = await p.evaluate(() => window.runAll());
  const reps = [];
  for (const r of res) {
    fs.writeFileSync(path.join(out, r.rep.scene + '.wav'), wav(r.L, r.R, 44100));
    fs.writeFileSync(path.join(out, r.rep.scene + '.png'), Buffer.from(r.png.split(',')[1], 'base64'));
    reps.push(r.rep);
  }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(reps, null, 1));
  let md = '| scene | peak dBFS | RMS dBFS | max 50ms RMS dBFS | clipped | audible s | centroid Hz | <100 / 100-400 / 400-1.6k / 1.6-6k / >6k Hz % | sources | max voices |\n|---|---|---|---|---|---|---|---|---|---|\n';
  for (const r of reps) md += `| ${r.scene} | ${r.peakDbfs} | ${r.rmsDbfs} | ${r.maxShortTermRms50msDbfs} | ${r.clippedSamples} | ${r.audibleSec} | ${r.spectralCentroidHz} | ${Object.values(r.bandEnergyPct).join(' / ')} | ${r.sourcesStarted} | ${r.maxSimultaneousVoices} @${r.busiestAtSec}s |\n`;
  md += '\nScene descriptions (what each sound is meant to be):\n\n' + reps.map((r) => `- ${r.scene}: ${r.description}`).join('\n') + '\n';
  fs.writeFileSync(path.join(out, 'report.md'), md);
  if (errs.length) console.log('page errors:', errs);
  console.log(md);
  await b.close();
})();

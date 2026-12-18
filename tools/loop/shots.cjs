// Adegan tetap untuk perbandingan visual (desktop 960x600 dan HP 390x844, deviceScaleFactor 1).
// Juga mencatat FPS kasar & waktu Hero2D.update (catatan: GL software di sandbox, bukan GPU nyata).
const { chromium } = require('playwright');
// Math.random deterministik (mulberry32) agar build lama & baru memakai layout/acak yang sama.
const seedRandom = () => { let a = 1; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const [url, out] = process.argv.slice(2);
const SCENES = [
  ['01-title', async () => {}],
  ['02-climb', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('tp', 60); }); await hold(p, 'ArrowUp', 1500); }],
  ['03-rock', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('rockTp'); }); await p.mouse.click(480, 300); await p.waitForTimeout(120); }],
  ['04-ore', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('oreTp'); }); }],
  ['05-lava', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('tp', 140); __eng.dev('lavaClose'); }); }],
  ['06-station', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('station'); }); }],
  ['07-gameover', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('tp', 30); __eng.dev('gameover'); }); }],
];
// Urutan frame (gerak) untuk juri: beberapa screenshot berturut-turut setelah satu aksi, hanya desktop.
const SEQS = [
  ['s1-smash', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('rockTp'); __eng.camSmooth.init = false; }); await p.waitForTimeout(900);
    await p.evaluate(() => { const t = __sim.hammerTarget(); if (t) __sim.rockHp.set(t.n, 1); __sim.hammerHit(); }); }],
  ['s2-hit', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('rockTp', 1); __eng.camSmooth.init = false; }); await p.waitForTimeout(900);
    await p.evaluate(() => { const t = __sim.hammerTarget(); if (t) __sim.rockHp.set(t.n, 8); __sim.hammerHit(); }); }],
  ['s3-fall', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('tp', 60); __eng.camSmooth.init = false; }); await p.waitForTimeout(700);
    await p.evaluate(() => { __eng.dev('fall'); });
    await p.waitForFunction(() => __sim.fallS && __sim.fallS.ph >= 1, null, { timeout: 30000, polling: 16 }); }],
  ['s4-lava', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('tp', 140); __eng.dev('lavaClose'); __eng.camSmooth.init = false; }); await p.waitForTimeout(600);
    await p.evaluate(() => { __sim.lavaStep = __sim.idx + 0.5; }); await p.waitForTimeout(60); }],
  ['s5-climb', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('tp', 30); __eng.camSmooth.init = false; __sim.storyText = null; }); await p.waitForTimeout(1500);
    await p.keyboard.down('ArrowUp'); await p.waitForTimeout(900); }],
  ['s6-mine', async (p) => { await p.evaluate(() => { __sim.start(); __eng.dev('oreTp'); __eng.camSmooth.init = false; __sim.storyText = null; }); await p.waitForTimeout(1200);
    await p.evaluate(() => { const t = __sim.hammerTarget(); if (t) __sim.oreHp.set(t.n, 1); __sim.hammerHit(); }); }],
];
const SEQ_FRAMES = 5;
async function load(p) {
  for (let i = 0; ; i++) {
    try {
      await p.goto(url + '?seed=1');
      await p.waitForFunction(() => window.__sim, null, { timeout: 30000 });
      return;
    } catch (e) { if (i >= 2) throw e; }
  }
}
async function hold(p, key, ms) { await p.keyboard.down(key); await p.waitForTimeout(ms); await p.keyboard.up(key); }
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const metrics = {};
  for (const [vw, vh, tag] of [[960, 600, 'desk'], [390, 844, 'phone']]) {
    for (const [name, fn] of SCENES) {
      const p = await b.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, hasTouch: tag === 'phone' });
      await p.addInitScript(seedRandom);
    await p.addInitScript(() => { try { localStorage.setItem('tangga-akar-tutorial-done', '1'); } catch (e) {} });
      const errs = [];
      p.on('pageerror', (e) => errs.push(String(e)));
      await load(p);
      await p.waitForTimeout(1200);
      try { await fn(p); } catch (e) { errs.push('scene: ' + e); }
      await p.waitForTimeout(900);
      await p.screenshot({ path: `${out}/${tag}-${name}.png` });
      if (name === '02-climb') {
        metrics[tag] = await p.evaluate(async () => {
          let f = 0; const t0 = performance.now();
          await new Promise((r) => { const t = () => { f++; performance.now() - t0 < 2000 ? requestAnimationFrame(t) : r(); }; requestAnimationFrame(t); });
          return { fps: +(f / ((performance.now() - t0) / 1000)).toFixed(1) };
        });
      }
      if (errs.length) metrics[`${tag}-${name}-errors`] = errs;
      await p.close();
    }
  }
  for (const [name, fn] of SEQS) {
    const p = await b.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
    await p.addInitScript(seedRandom);
    await p.addInitScript(() => { try { localStorage.setItem('tangga-akar-tutorial-done', '1'); } catch (e) {} });
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e)));
    await load(p);
    await p.waitForTimeout(1200);
    try { await fn(p); await p.evaluate(() => { __sim.storyText = null; __sim.hudDirty = true; }); } catch (e) { errs.push('seq: ' + e); }
    const gap = name.includes('mine') || name.includes('smash') ? 350 : 40; // serpihan/bongkah butuh waktu (sim lambat di sandbox)
    for (let i = 1; i <= SEQ_FRAMES; i++) {
      await p.screenshot({ path: `${out}/seq-${name}-f${i}.png` });
      await p.waitForTimeout(gap);
    }
    if (errs.length) metrics[`seq-${name}-errors`] = errs;
    await p.close();
  }
  require('fs').writeFileSync(`${out}/metrics.json`, JSON.stringify(metrics, null, 1));
  console.log(JSON.stringify(metrics));
  await b.close();
})();

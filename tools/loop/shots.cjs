// Adegan tetap untuk perbandingan visual (desktop 960x600 dan HP 390x844, deviceScaleFactor 1).
// Juga mencatat FPS kasar & waktu Hero2D.update (catatan: GL software di sandbox, bukan GPU nyata).
const { chromium } = require('playwright');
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
async function hold(p, key, ms) { await p.keyboard.down(key); await p.waitForTimeout(ms); await p.keyboard.up(key); }
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const metrics = {};
  for (const [vw, vh, tag] of [[960, 600, 'desk'], [390, 844, 'phone']]) {
    for (const [name, fn] of SCENES) {
      const p = await b.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, hasTouch: tag === 'phone' });
      await p.addInitScript(() => { try { localStorage.setItem('tangga-akar-tutorial-done', '1'); } catch (e) {} });
      const errs = [];
      p.on('pageerror', (e) => errs.push(String(e)));
      await p.goto(url + '?seed=1');
      await p.waitForFunction(() => window.__sim, null, { timeout: 15000 });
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
  require('fs').writeFileSync(`${out}/metrics.json`, JSON.stringify(metrics, null, 1));
  console.log(JSON.stringify(metrics));
  await b.close();
})();

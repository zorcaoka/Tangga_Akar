import * as THREE from 'three';
import { TAU, rngFor } from './constants';

export interface SharedTextures {
  bark: THREE.CanvasTexture;
  stone: THREE.CanvasTexture;
  crack: THREE.CanvasTexture;
  brick: THREE.CanvasTexture;
  windowPane: THREE.CanvasTexture;
  crate: THREE.CanvasTexture;
  glow: THREE.CanvasTexture;
  halo: THREE.CanvasTexture;
  shadowBack: THREE.CanvasTexture;
  stationSign: THREE.CanvasTexture;
  dispose: () => void;
}

export function createCanvasTexture(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void,
  rep: [number, number] = [1, 1],
  anisotropy = 4,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rep[0], rep[1]);
  tex.anisotropy = anisotropy;
  return tex;
}

export function createSharedTextures(maxAnisotropy: number): SharedTextures {
  const aniso = Math.min(4, Math.max(1, maxAnisotropy));
  const r0 = rngFor(7);

  const bark = createCanvasTexture(
    512,
    256,
    (g, w, h) => {
      g.fillStyle = '#8a8a8a';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) {
        const y = r0() * h;
        const l = 40 + r0() * 200;
        const x = r0() * w;
        const v = r0() < 0.5 ? 30 + r0() * 60 : 170 + r0() * 80;
        g.strokeStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
        g.lineWidth = 1 + r0() * 3;
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 1; k < 8; k++) g.lineTo(x + (l * k) / 8, y + Math.sin(k + y) * 3);
        g.stroke();
        if (x + l > w) {
          g.beginPath();
          g.moveTo(x - w, y);
          g.lineTo(x - w + l, y);
          g.stroke();
        }
      }
      for (let i = 0; i < 40; i++) {
        g.fillStyle = 'rgba(0,0,0,.5)';
        g.beginPath();
        g.ellipse(r0() * w, r0() * h, 4 + r0() * 10, 1 + r0() * 2, 0, 0, TAU);
        g.fill();
      }
    },
    [1, 1],
    aniso,
  );

  const stone = createCanvasTexture(
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#9b9b9b';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const v = (110 + r0() * 120) | 0;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(r0() * w, r0() * h, 1 + r0() * 3, 1 + r0() * 2);
      }
      g.strokeStyle = '#333';
      for (let i = 0; i < 6; i++) {
        g.lineWidth = 1;
        g.beginPath();
        let x = r0() * w;
        let y = r0() * h;
        g.moveTo(x, y);
        for (let k = 0; k < 5; k++) {
          x += (r0() - 0.5) * 30;
          y += (r0() - 0.5) * 30;
          g.lineTo(x, y);
        }
        g.stroke();
      }
    },
    [1, 1],
    aniso,
  );

  const crack = createCanvasTexture(
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#626262';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#080808';
      for (let i = 0; i < 10; i++) {
        g.lineWidth = 2 + (i % 3);
        g.beginPath();
        let x = r0() * w;
        let y = r0() * h;
        g.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
          x += (r0() - 0.5) * 38;
          y += (r0() - 0.5) * 38;
          g.lineTo(x, y);
        }
        g.stroke();
      }
    },
    [1, 1],
    aniso,
  );

  const brick = createCanvasTexture(
    512,
    256,
    (g, w, h) => {
      g.fillStyle = '#0a0a0a';
      g.fillRect(0, 0, w, h);
      const bh = 32;
      const bw = 64;
      for (let r = 0; r < h / bh; r++) {
        for (let c = -1; c < w / bw + 1; c++) {
          const x = c * bw + (r % 2) * (bw / 2);
          const v = (48 + r0() * 72) | 0;
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
          g.fillStyle = 'rgba(255,255,255,.18)';
          g.fillRect(x + 3, r * bh + 3, bw - 6, 2);
          g.fillStyle = 'rgba(0,0,0,.42)';
          for (let k = 0; k < 8; k++) {
            g.fillRect(x + 3 + r0() * (bw - 8), r * bh + 5 + r0() * (bh - 10), 2, 2);
          }
        }
      }
    },
    [10, 2],
    aniso,
  );

  const windowPane = createCanvasTexture(
    128,
    256,
    (g, w, h) => {
      g.fillStyle = '#060606';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 48; i++) {
        g.fillStyle = '#fff';
        g.fillRect((r0() * w) | 0, (r0() * h * 0.52) | 0, 1, 1);
      }
      g.fillStyle = '#000';
      g.fillRect(w * 0.62, 0, w * 0.2, h);
      g.fillStyle = '#dcdcdc';
      g.fillRect(w * 0.65, 0, w * 0.14, h);
      g.fillStyle = '#000';
      for (let y = h * 0.2; y < h; y += h * 0.085) {
        g.fillRect(w * 0.65, y, w * 0.14, 3);
      }
      g.fillStyle = '#000';
      g.fillRect(0, h * 0.96, w, h);
    },
    [1, 1],
    aniso,
  );

  const crate = createCanvasTexture(
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#b9aa90';
      g.fillRect(0, 0, w, h);
      const rCrate = rngFor(5);
      for (let i = 0; i < 5; i++) {
        g.fillStyle = i % 2 ? '#a89979' : '#c4b69d';
        g.fillRect(0, i * 26, w, 24);
      }
      for (let i = 0; i < 70; i++) {
        g.strokeStyle = `rgba(40,30,20,${0.15 + rCrate() * 0.25})`;
        g.lineWidth = 1;
        const y = rCrate() * h;
        const x = rCrate() * w;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 10 + rCrate() * 30, y + (rCrate() - 0.5) * 3);
        g.stroke();
      }
      g.fillStyle = '#2a241c';
      for (let i = 0; i <= 5; i++) g.fillRect(0, i * 26 - 1, w, 3);
      g.strokeStyle = '#2a241c';
      g.lineWidth = 8;
      g.strokeRect(4, 4, w - 8, h - 8);
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(8, 8);
      g.lineTo(w - 8, h - 8);
      g.moveTo(w - 8, 8);
      g.lineTo(8, h - 8);
      g.stroke();
      g.fillStyle = '#111';
      for (const [x, y] of [
        [12, 12],
        [w - 12, 12],
        [12, h - 12],
        [w - 12, h - 12],
      ]) {
        g.beginPath();
        g.arc(x, y, 3, 0, TAU);
        g.fill();
      }
    },
    [1, 1],
    aniso,
  );

  const glow = createCanvasTexture(
    64,
    64,
    (g) => {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,.45)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    },
    [1, 1],
    1,
  );

  const halo = createCanvasTexture(
    64,
    64,
    (g) => {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,.22)');
      grad.addColorStop(0.28, 'rgba(255,255,255,.05)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    },
    [1, 1],
    1,
  );

  const shadowBack = createCanvasTexture(
    64,
    64,
    (g) => {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(0,0,0,.92)');
      grad.addColorStop(0.55, 'rgba(0,0,0,.6)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    },
    [1, 1],
    1,
  );

  const stationSign = createCanvasTexture(
    128,
    64,
    (c, w, h) => {
      c.fillStyle = '#d8d8d8';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#111';
      c.font = 'bold 34px monospace';
      c.textAlign = 'center';
      c.fillText('POS', w / 2, 28);
      c.fillRect(14, 36, w - 28, 6);
      c.fillRect(14, 48, w - 28, 4);
    },
    [1, 1],
    aniso,
  );

  const all = [bark, stone, crack, brick, windowPane, crate, glow, halo, shadowBack, stationSign];
  return {
    bark,
    stone,
    crack,
    brick,
    windowPane,
    crate,
    glow,
    halo,
    shadowBack,
    stationSign,
    dispose: () => {
      for (const tex of all) tex.dispose();
    },
  };
}

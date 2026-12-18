import * as THREE from 'three';
import { clamp, lerp, smoothstep01 } from './constants';
import type { HeroPoseInput } from './types';
import { isReducedMotion } from './prefs';

// Skala dunia (input/output pose, ukuran sprite di layar) tetap 1.2. Kanvas raster CPU diperkecil
// sebesar HERO_RES agar biaya per frame turun ~44% (ukuran tampil dijaga lewat HERO_WORLD_W/H).
export const HERO_IO = 1.2;
export const HERO_RES = 0.75;
export const HERO_SCALE = HERO_IO * HERO_RES;
export const HERO_W = 264;
export const HERO_H = 324;
export const HERO_AX = 132;
export const HERO_AY = 174;
export const HERO_WORLD_W = HERO_W / HERO_RES;
export const HERO_WORLD_H = HERO_H / HERO_RES;
export const HERO_QOFF = (HERO_AY - HERO_H / 2) / HERO_RES;

// Panjang tiap ruas kaki saat berjalan/berdiri (paha = betis). Saat jatuh/menggantung memakai 36
// agar kunci pose lama tetap terjangkau.
const HERO_LEG_WALK = 27;
const HERO_LEG_FULL = 36;
const HERO_HIP_STRAIGHT = 0.95; // tinggi pinggul dibanding kaki lurus saat menapak (kaki tumpu hampir lurus)
// Gerakan acak: tangan menyentuh pohon, dan menoleh ke belakang.
const GUIDE_MIN_GAP = 5;
const GUIDE_GAP_RANGE = 6;
const GUIDE_DUR_MIN = 1.5;
const GUIDE_DUR_RANGE = 1.5;
const TURN_MIN_GAP = 4;
const TURN_GAP_RANGE = 7;
const TURN_DUR_MIN = 1.8;
const TURN_DUR_RANGE = 0.8;

const IDLE_RASTER_EVERY = 3;

// Jejak ayunan palu: digambar SETELAH outline sebagai garis 1px putih di piksel transparan saja,
// agar tetap tipis & tajam (tidak menggumpal oleh outline).
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const smear = { on: false, gx: 0, gy: 0, ha: 0, k: 0 };

function plotAir(x: number, y: number): void {
  const [px, py] = xfp(x * HERO_SCALE, y * HERO_SCALE);
  const rx = Math.round(HERO_AX + px);
  const ry = Math.round(HERO_AY - py);
  if (rx < 0 || ry < 0 || rx >= HERO_W || ry >= HERO_H) return;
  const j = (HERO_H - 1 - ry) * HERO_W + rx;
  if (buf[j * 4 + 3] !== 0) return;
  buf[j * 4] = buf[j * 4 + 1] = buf[j * 4 + 2] = buf[j * 4 + 3] = 255;
} // saat diam & tenang, raster ulang tiap N frame

const buf = new Uint8Array(HERO_W * HERO_H * 4);
const idb = new Uint16Array(HERO_W * HERO_H);
const alphaSnap = new Uint8Array(HERO_W * HERO_H);
// Kotak kotor (kolom/baris buffer) dari piksel yang ditulis wr() frame ini: lintasan ink & outline
// hanya menyapu area ini, bukan seluruh kanvas (hasil piksel identik, biaya CPU jauh lebih kecil).
let dC0 = HERO_W;
let dC1 = -1;
let dR0 = HERO_H;
let dR1 = -1;
const polyXs = new Float64Array(64);
const gmap = new Map<string, number>();
let cid = 0;

interface RollTransform {
  a: number;
  c: number;
  s: number;
  px: number;
  py: number;
}

let xf: RollTransform | null = null;

const ss = (a: number, b: number, x: number): number => smoothstep01((x - a) / (b - a));

const rot = (x: number, y: number, a: number): [number, number] => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
};

const xfp = (x: number, y: number): [number, number] => {
  if (!xf) return [x, y];
  const dx = x - xf.px;
  const dy = y - xf.py;
  return [xf.px + dx * xf.c - dy * xf.s, xf.py + dx * xf.s + dy * xf.c];
};

interface ShapeOpts {
  noid?: boolean | number;
  grp?: string;
  flat?: boolean | number;
  rot?: number;
}

const newId = (k: ShapeOpts): number => {
  if (k.noid) return 0;
  if (k.grp) {
    const existing = gmap.get(k.grp);
    if (existing) return existing;
    const next = ++cid;
    gmap.set(k.grp, next);
    return next;
  }
  return ++cid;
};

function bit(v: number, x: number, y: number): number {
  if (v >= 0.82) return 1;
  if (v >= 0.64) return (x + y) & 3 ? 1 : 0;
  if (v >= 0.46) return (x ^ y) & 1;
  if (v >= 0.3) return (x - y) & 3 ? 0 : 1;
  return 0;
}

function wr(x: number, y: number, f: number, id = 0): void {
  const cx = HERO_AX + x;
  const cy = HERO_AY - y;
  if (cx < 0 || cy < 0 || cx >= HERO_W || cy >= HERO_H) return;
  const j = (HERO_H - 1 - cy) * HERO_W + cx;
  const i = j * 4;
  const v = bit(f, cx, cy) ? 255 : 0;
  buf[i] = buf[i + 1] = buf[i + 2] = v;
  buf[i + 3] = 255;
  if (id) idb[j] = id;
  const row = HERO_H - 1 - cy;
  if (cx < dC0) dC0 = cx;
  if (cx > dC1) dC1 = cx;
  if (row < dR0) dR0 = row;
  if (row > dR1) dR1 = row;
}

function capPx(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r0: number,
  r1: number,
  base: number,
  k: ShapeOpts,
): void {
  if (xf) {
    [ax, ay] = xfp(ax, ay);
    [bx, by] = xfp(bx, by);
  }
  const r = Math.max(r0, r1);
  const id = newId(k);
  const x0 = Math.floor(Math.min(ax, bx) - r);
  const x1 = Math.ceil(Math.max(ax, bx) + r);
  const y0 = Math.floor(Math.min(ay, by) - r);
  const y1 = Math.ceil(Math.max(ay, by) + r);
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1e-6;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
      const cx = ax + dx * t;
      const cy = ay + dy * t;
      const rr = r0 + (r1 - r0) * t;
      const vx = (px - cx) / rr;
      const vy = (py - cy) / rr;
      const d2 = vx * vx + vy * vy;
      if (d2 > 1) continue;
      if (k.flat) {
        wr(x, y, base, id);
        continue;
      }
      const sh = 0.42 * vx + 0.62 * vy + 0.66 * Math.sqrt(1 - d2);
      wr(x, y, sh > 0.3 ? base : base - 0.2, id);
    }
  }
}

const cap = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r0: number,
  r1: number,
  base: number,
  k: ShapeOpts = {},
): void =>
  capPx(
    ax * HERO_SCALE,
    ay * HERO_SCALE,
    bx * HERO_SCALE,
    by * HERO_SCALE,
    r0 * HERO_SCALE,
    r1 * HERO_SCALE,
    base,
    k,
  );

const line = (ax: number, ay: number, bx: number, by: number, f: number, th = 1): void => {
  const r = Math.max(0.5, th / 2) + 0.01;
  capPx(ax * HERO_SCALE, ay * HERO_SCALE, bx * HERO_SCALE, by * HERO_SCALE, r, r, f, {
    flat: true,
    noid: true,
  });
};

const circ = (cx: number, cy: number, r: number, base: number, k: ShapeOpts = {}): void =>
  cap(cx, cy, cx, cy, r, r, base, k);

function poly(points: [number, number][], base: number, k: ShapeOpts = {}): void {
  const pts = points.map(([x, y]) => xfp(x * HERO_SCALE, y * HERO_SCALE));
  const id = newId(k);
  let x0 = 1e9;
  let x1 = -1e9;
  let y0 = 1e9;
  let y1 = -1e9;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  // Scanline: titik potong tepi dihitung sekali per baris (rumus & aturan genap-ganjil sama dengan
  // uji titik-dalam-poligon per piksel sebelumnya, jadi pikselnya identik).
  const n = pts.length;
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    const py = y + 0.5;
    let cnt = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = pts[i][1];
      const yj = pts[j][1];
      if (yi > py !== yj > py && cnt < polyXs.length) {
        const xi = pts[i][0];
        const xj = pts[j][0];
        const v = ((xj - xi) * (py - yi)) / (yj - yi) + xi;
        let q = cnt++;
        while (q > 0 && polyXs[q - 1] > v) {
          polyXs[q] = polyXs[q - 1];
          q--;
        }
        polyXs[q] = v;
      }
    }
    if (cnt === 0) continue;
    let ptr = 0;
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
      const px = x + 0.5;
      while (ptr < cnt && polyXs[ptr] <= px) ptr++;
      if (ptr & 1) wr(x, y, base, id);
    }
  }
}

function ell(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  base: number,
  k: ShapeOpts = {},
): void {
  cx *= HERO_SCALE;
  cy *= HERO_SCALE;
  rx *= HERO_SCALE;
  ry *= HERO_SCALE;
  [cx, cy] = xfp(cx, cy);
  const a = (k.rot || 0) + (xf ? xf.a : 0);
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const rad = Math.max(rx, ry) + 1;
  const id = newId(k);

  for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
    for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
      const px = x + 0.5 - cx;
      const py = y + 0.5 - cy;
      const u = (px * ca + py * sa) / rx;
      const v = (-px * sa + py * ca) / ry;
      const d2 = u * u + v * v;
      if (d2 > 1) continue;
      if (k.flat) {
        wr(x, y, base, id);
        continue;
      }
      const sh = 0.42 * u + 0.62 * v + 0.66 * Math.sqrt(1 - d2);
      wr(x, y, sh > 0.3 ? base : base - 0.2, id);
    }
  }
}

function ink(): void {
  for (let y = dR0; y <= dR1; y++) {
    for (let x = dC0; x <= dC1; x++) {
      const j = y * HERO_W + x;
      const d = idb[j];
      if (!d) continue;
      const l = x > 0 ? idb[j - 1] : 0;
      const r = x < HERO_W - 1 ? idb[j + 1] : 0;
      const u = y > 0 ? idb[j - HERO_W] : 0;
      const b = y < HERO_H - 1 ? idb[j + HERO_W] : 0;
      if ((l && l < d) || (r && r < d) || (u && u < d) || (b && b < d)) {
        buf[j * 4] = buf[j * 4 + 1] = buf[j * 4 + 2] = 0;
      }
    }
  }
}

function roundedRect(
  cx: number,
  cy: number,
  w: number,
  h: number,
  r: number,
  a = 0,
): [number, number][] {
  const pts: [number, number][] = [];
  const hw = w / 2 - r;
  const hh = h / 2 - r;
  const corners: [number, number, number][] = [
    [1, 1, 0],
    [-1, 1, 90],
    [-1, -1, 180],
    [1, -1, 270],
  ];
  for (const [sx, sy, a0] of corners) {
    for (let i = 0; i <= 3; i++) {
      const t = ((a0 + i * 30) * Math.PI) / 180;
      const [x, y] = rot(sx * hw + Math.cos(t) * r, sy * hh + Math.sin(t) * r, a);
      pts.push([cx + x, cy + y]);
    }
  }
  return pts;
}

class Spring2D {
  public x: number;
  public y: number;
  public vx = 0;
  public vy = 0;

  constructor(x = 0, y = 0) {
    this.x = x;
    this.y = y;
  }

  public step(tx: number, ty: number, k: number, c: number, dt: number): void {
    dt = Math.min(dt, 0.033);
    const n = Math.ceil(dt / 0.008);
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vx += ((tx - this.x) * k - this.vx * c) * h;
      this.vy += ((ty - this.y) * k - this.vy * c) * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
    }
  }
}

function solveIK(
  hx: number,
  hy: number,
  ax: number,
  ay: number,
  l1: number,
  l2: number,
  pick: 'fwd' | 'up' | 'down' | [number, number],
): { k: [number, number]; e: [number, number] } {
  let dx = ax - hx;
  let dy = ay - hy;
  let d = Math.hypot(dx, dy) || 1e-3;
  const dm = l1 + l2 - 0.5;
  if (d > dm) {
    dx *= dm / d;
    dy *= dm / d;
    d = dm;
  }
  const lo = Math.abs(l1 - l2) + 1;
  if (d < lo) {
    dx *= lo / d;
    dy *= lo / d;
    d = lo;
  }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / d;
  const uy = dy / d;
  const k1: [number, number] = [hx + ux * a - uy * h, hy + uy * a + ux * h];
  const k2: [number, number] = [hx + ux * a + uy * h, hy + uy * a - ux * h];
  const k = Array.isArray(pick)
    ? k1[0] * pick[0] + k1[1] * pick[1] >= k2[0] * pick[0] + k2[1] * pick[1]
      ? k1
      : k2
    : pick === 'fwd'
      ? k1[0] > k2[0]
        ? k1
        : k2
      : pick === 'up'
        ? k1[1] > k2[1]
          ? k1
          : k2
        : k1[1] < k2[1]
          ? k1
          : k2;
  return { k, e: [hx + dx, hy + dy] };
}

function reach(
  sx: number,
  sy: number,
  hx: number,
  hy: number,
  maxd: number,
): [number, number] {
  const d = Math.hypot(hx - sx, hy - sy);
  return d > maxd ? [sx + ((hx - sx) * maxd) / d, sy + ((hy - sy) * maxd) / d] : [hx, hy];
}

interface FallPoseKey {
  h: [number, number];
  lean: number;
  t: [[number, number], [number, number]];
  p: [number, number];
  n: [number, number];
  f: [number, number];
}

type SeqNode = [number, FallPoseKey | null, string?];

const fmix = (
  a: FallPoseKey | null,
  b: FallPoseKey | null,
  w: number,
  nv: number,
  fn: (k: FallPoseKey) => number,
): number => lerp(a ? fn(a) : nv, b ? fn(b) : nv, w);

const bezier = (
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  t: number,
): [number, number] => {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
};

const FOOT: [number, number][] = [
  [-17, 0],
  [-17.5, 7],
  [-14.5, 18.5],
  [-5, 18.5],
  [-4.5, 13],
  [-3, 8.5],
  [1.5, 6],
  [3.5, 3],
  [3, 0],
];

function drawBoot(toe: [number, number], pitch: number, tone: number, far = false): void {
  const p = (x: number, y: number): [number, number] => {
    const [rx, ry] = rot(x, y, -pitch);
    return [toe[0] + rx, toe[1] + ry];
  };
  poly(
    FOOT.map(([x, y]) => p(x, y)),
    tone,
  );
  poly([p(-17, 0), p(3, 0), p(3.2, 2.4), p(-16.8, 3)], 0.05, { noid: 1 });
  poly([p(-17.6, 0), p(-13, 0), p(-13, 4), p(-17.6, 5)], 0.05, { noid: 1 });
  line(...p(-14.5, 15.5), ...p(-5, 15.5), 0.05, 1.2);
  line(...p(-4.4, 11), ...p(-1.5, 8), 0.05);
  line(...p(-4.2, 13.5), ...p(-0.5, 10.2), 0.05);
  line(...p(-12, 5.5), ...p(1, 5.5), 0.86);
  if (!far) {
    line(...p(-14.2, 11.2), ...p(-4.6, 11.2), 0.05, 1.4);
    circ(...p(-9.5, 11.2), 1.1, 0.9, { flat: 1, noid: 1 });
  }
}

function drawLeg(
  hip: [number, number],
  knee: [number, number],
  ankle: [number, number],
  toe: [number, number],
  pitch: number,
  far: boolean,
  footVelX = 0,
  legTotal = 71,
): void {
  const g = far ? 'legF' : 'legN';
  const pantTone = far ? 0.36 : 0.48;
  const wrapTone = far ? 0.44 : 0.58;

  // Hitung rasio tekukan lutut untuk tonjolan & lipatan celana dinamis
  const limbDist = Math.hypot(ankle[0] - hip[0], ankle[1] - hip[1]);
  const bend = clamp(1 - limbDist / legTotal, 0, 0.78);

  const tdx = knee[0] - hip[0];
  const tdy = knee[1] - hip[1];
  const td = Math.hypot(tdx, tdy) || 1;
  const tnx = -tdy / td;
  const tny = tdx / td;

  // Paha celana longgar yang menggembung alami saat lutut ditekuk
  cap(hip[0], hip[1], knee[0], knee[1], 9.8, 7.6 + bend * 1.8, pantTone, { grp: g });
  if (!far) {
    line(
      hip[0] + tnx * 1.6,
      hip[1] + tny * 1.6 - 4,
      knee[0] + tnx * 2.2,
      knee[1] + tny * 2.2 + 2,
      0.05,
      1.1,
    );
  }

  const dx = ankle[0] - knee[0];
  const dy = ankle[1] - knee[1];
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;

  // Betis atas celana hingga manset terlipat (puttees mulai di bawahnya)
  const cuffT = 0.44;
  const cuff: [number, number] = [knee[0] + dx * cuffT, knee[1] + dy * cuffT];
  cap(knee[0], knee[1], cuff[0], cuff[1], 7.8 + bend * 1.4, 7.1, pantTone, { grp: g });
  cap(cuff[0], cuff[1], ankle[0], ankle[1], 5.8, 4.7, wrapTone, { grp: g });

  // Lipatan kerut celana di belakang/depan lutut saat menekuk
  if (bend > 0.08) {
    const kx = knee[0];
    const ky = knee[1];
    line(
      kx - tnx * 2.4,
      ky - tny * 2.4,
      kx - tnx * (5.8 + bend * 3.0),
      ky - tny * (5.8 + bend * 3.0) + 1.5,
      0.05,
      1.3,
    );
    line(
      kx - tnx * 1.5,
      ky - tny * 1.5 - 3,
      kx - tnx * (5.0 + bend * 2.4),
      ky - tny * (5.0 + bend * 2.4) - 2,
      0.05,
      1.1,
    );
    if (!far) {
      line(
        kx + tnx * (4.6 - bend),
        ky + tny * (4.6 - bend) + 3.5,
        kx + tnx * (5.6 - bend),
        ky + tny * (5.6 - bend) - 2.5,
        0.72,
        1.1,
      );
    }
  }

  // Garis tepi manset celana yang dimasukkan di atas balutan betis
  line(cuff[0] - nx * 7.2, cuff[1] - ny * 7.2, cuff[0] + nx * 7.2, cuff[1] + ny * 7.2, 0.05, 1.6);
  if (!far) {
    line(
      cuff[0] - nx * 6.0 - (dx / d) * 1.4,
      cuff[1] - ny * 6.0 - (dy / d) * 1.4,
      cuff[0] + nx * 6.0 - (dx / d) * 1.4,
      cuff[1] + ny * 6.0 - (dy / d) * 1.4,
      0.74,
      1.0,
    );
  }

  // Balutan kain betis (puttees)
  for (const t of far ? [0.6, 0.78] : [0.58, 0.72, 0.85]) {
    const cx = knee[0] + dx * t;
    const cy = knee[1] + dy * t;
    line(cx - nx * 5.2, cy - ny * 5.2, cx + nx * 5.2, cy + ny * 5.2, 0.05);
  }

  // Aksesoris tali pengikat kulit betis/pergelangan + ujung tali menjuntai yang bereaksi dengan gerak kaki
  if (!far) {
    const sPos: [number, number] = [knee[0] + dx * 0.52, knee[1] + dy * 0.52];
    line(sPos[0] - nx * 5.8, sPos[1] - ny * 5.8, sPos[0] + nx * 5.8, sPos[1] + ny * 5.8, 0.05, 2.0);
    circ(sPos[0] + nx * 2.4, sPos[1] + ny * 2.4, 1.35, 0.88, { flat: 1, noid: 1 });
    const drag = clamp(-footVelX * 0.055, -7.5, 7.5);
    const flare = clamp(Math.abs(pitch) * 4.5, 0, 3.5);
    const tailTip: [number, number] = [
      sPos[0] - nx * (3.2 + flare) + drag,
      sPos[1] - ny * (2.0 + flare) - 9.5 + Math.abs(drag) * 0.25,
    ];
    line(sPos[0] - nx * 2.5, sPos[1] - ny * 2.5, tailTip[0], tailTip[1], 0.05, 1.5);
    line(sPos[0] - nx * 2.0, sPos[1] - ny * 2.0, tailTip[0] + 0.8, tailTip[1] + 0.5, 0.62, 1.0);
  }

  drawBoot(toe, pitch, far ? 0.56 : 0.74, far);
}

function drawCrateSprite(
  cx: number,
  cy: number,
  ang: number,
  sz = 1,
  tone = 0.72,
  q = 1,
  special = 0,
): void {
  const w = 19 * sz;
  const h = 17 * sz;
  const p = (u: number, v: number): [number, number] => {
    const [x, y] = rot(u, v, ang);
    return [cx + x, cy + y];
  };
  poly(roundedRect(cx, cy, w, h, 1.2, ang), tone);
  // Subtle wood highlight along top slat
  poly([p(-w / 2 + 1, h / 2 - 3.5), p(w / 2 - 1, h / 2 - 3.5), p(w / 2 - 1, h / 2 - 1), p(-w / 2 + 1, h / 2 - 1)], Math.min(0.95, tone + 0.18), { noid: 1 });
  for (const rowY of [-h / 6, h / 6]) {
    line(...p(-w / 2 + 1, rowY), ...p(w / 2 - 1, rowY), 0.14);
  }
  line(...p(-w / 2 + 2, -h / 2 + 2), ...p(w / 2 - 2, h / 2 - 2), 0.18);
  line(...p(-w / 2 + 2, h / 2 - 2), ...p(w / 2 - 2, -h / 2 + 2), 0.22);
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const nail = p(u * (w / 2 - 2), v * (h / 2 - 2));
    circ(nail[0], nail[1], 0.9, 0.06, { flat: 1 });
  }
  // P14: tanda sifat khusus, kecil dan 1-bit. Rapuh = silang putih; getar = garis bergelombang.
  if (special === 1) {
    line(...p(-w * 0.22, -h * 0.22), ...p(w * 0.22, h * 0.22), 0.97, 1.6);
    line(...p(-w * 0.22, h * 0.22), ...p(w * 0.22, -h * 0.22), 0.97, 1.6);
  } else if (special === 2) {
    let prev = p(-w * 0.34, 0);
    for (let i = 1; i <= 6; i++) {
      const u = -w * 0.34 + (w * 0.68 * i) / 6;
      const nxt = p(u, (i % 2 ? 1 : -1) * h * 0.14);
      line(...prev, ...nxt, 0.97, 1.4);
      prev = nxt;
    }
  }
  if (q < 0.9) {
    line(...p(-w / 2 + 3, 1), ...p(-1, -3), 0.03, 1.3);
    line(...p(-1, -3), ...p(w / 2 - 3, 3), 0.03, 1.3);
    line(...p(2, h / 2 - 2), ...p(4, -2), 0.03, 1.1);
    if (q < 0.5) line(...p(-4, h / 2 - 1), ...p(-6, -h / 2 + 2), 0.03, 1.3);
  }
  const c = [
    p(-w / 2, -h / 2),
    p(w / 2, -h / 2),
    p(w / 2, h / 2),
    p(-w / 2, h / 2),
  ];
  for (let i = 0; i < 4; i++) {
    line(...c[i], ...c[(i + 1) % 4], 0.08, 1.4);
  }
}

function layoutCrates(sizes: number[]): { u: number; v: number; sz: number; col: number }[] {
  const out: { u: number; v: number; sz: number; col: number }[] = [];
  let col = 0;
  let cur = 0;
  for (const sz of sizes) {
    const h = 16.5 * sz + 0.5;
    if (cur > 0 && cur + h > 76) {
      col++;
      cur = 0;
    }
    const vCenter = 8 + cur + h / 2;
    out.push({
      u: -21 - vCenter * 0.13 - col * 19 + (((out.length * 7 + col * 3) % 3) - 1) * 0.7,
      v: vCenter,
      sz,
      col,
    });
    cur += h;
  }
  return out;
}

interface LegPose {
  toe: [number, number];
  pitch: number;
  a: [number, number];
  k: [number, number];
  e: [number, number];
}

export class Hero2D {
  public readonly tex: THREE.DataTexture;
  public readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  public readonly lantern = { x: 14, y: 120 };
  public centerOffsetY = 96;

  private readonly sp = {
    hem: new Spring2D(),
    hemB: new Spring2D(),
    hemM: new Spring2D(),
    sash: new Spring2D(),
    cape: new Spring2D(),
    tip: new Spring2D(-14, 13),
    pole: new Spring2D(),
    hN: new Spring2D(11, 24),
    hF: new Spring2D(10, 4),
  };

  private readonly lan = {
    th: 0,
    w: 0,
    px: null as [number, number] | null,
    vx: 0,
    ax: 0,
  };

  private hx: number | null = null;
  private hy: number | null = null;
  private phx = 0;
  private phy = 0;
  private vx = 0;
  private vy = 0;

  private relax = 9;
  private restPitch = 0;
  private startPitch = 0;
  private supPitch = 0;
  private landPitch = 0;
  private prevFacing: 1 | -1 = 1;
  private act: 'lantern' | 'look' | null = null;
  private actT = 0;
  private nextAct = 2.4;
  private guideT = -1;
  private guideDur = 0;
  private nextGuide = 4;
  private turnT = -1;
  private turnDur = 0;
  private nextTurn = 3;
  private blinkT = 0;
  private nextBlink = 2;

  private legStair: [number, number] = [0, -1];
  private stepId = -1;
  private done = true;
  private sw = 0;
  private ss = -1;
  private se = 0;
  private ssw = -1;
  private dir = 1;
  private restLeg = 1;
  private prevToeX: [number, number] = [0, 0];
  private toeVelX: [number, number] = [0, 0];
  private hasRendered = false;
  private idleSkip = 0;

  constructor(camera: THREE.PerspectiveCamera, scene: THREE.Scene) {
    this.tex = new THREE.DataTexture(buf, HERO_W, HERO_H, THREE.RGBAFormat);
    this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;

    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: this.tex,
        alphaTest: 0.5,
        fog: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    this.quad.frustumCulled = false;
    camera.add(this.quad);
    if (!camera.parent) scene.add(camera);
  }

  public resetPose(): void {
    this.hx = null;
    this.hy = null;
    this.phx = 0;
    this.phy = 0;
    this.vx = 0;
    this.vy = 0;
    this.relax = 9;
    this.restPitch = 0;
    this.startPitch = 0;
    this.supPitch = 0;
    this.landPitch = 0;
    this.prevFacing = 1;
    this.act = null;
    this.actT = 0;
    this.nextAct = 2.4;
    this.legStair = [0, -1];
    this.stepId = -1;
    this.done = true;
    this.sw = 0;
    this.ss = -1;
    this.se = 0;
    this.ssw = -1;
    this.dir = 1;
    this.restLeg = 1;
    this.prevToeX = [0, 0];
    this.toeVelX = [0, 0];
    this.lan.th = 0;
    this.lan.w = 0;
    this.lan.px = null;
    this.lan.vx = 0;
    this.lan.ax = 0;
    for (const s of [
      this.sp.hem,
      this.sp.hemB,
      this.sp.hemM,
      this.sp.sash,
      this.sp.cape,
      this.sp.pole,
    ]) {
      s.x = 0;
      s.y = 0;
      s.vx = 0;
      s.vy = 0;
    }
    this.sp.tip.x = -14;
    this.sp.tip.y = 13;
    this.sp.tip.vx = 0;
    this.sp.tip.vy = 0;
    this.sp.hN.x = 11;
    this.sp.hN.y = 24;
    this.sp.hN.vx = 0;
    this.sp.hN.vy = 0;
    this.sp.hF.x = 10;
    this.sp.hF.y = 4;
    this.sp.hF.vx = 0;
    this.sp.hF.vy = 0;
    this.hasRendered = false;
    this.idleSkip = 0;
  }

  public update(dt: number, t: number, c: HeroPoseInput, preferLowRate = false): void {
    if (dt <= 0 && this.hasRendered) {
      return;
    }
    const st = (k: number) => {
      const p = c.stair(k);
      return { x: p.x / HERO_IO, y: p.y / HERO_IO };
    };

    const facing = c.facing ?? 1;
    if (facing !== this.prevFacing) {
      this.prevFacing = facing;
      if (this.hx !== null && this.phx !== null) {
        this.hx = -this.hx;
        this.phx = -this.phx;
        this.vx = -this.vx;
      }
      this.sp.cape.x = -this.sp.cape.x;
      this.sp.cape.vx = -this.sp.cape.vx;
      this.sp.hem.x = -this.sp.hem.x;
      this.sp.hem.vx = -this.sp.hem.vx;
      this.sp.hemB.x = -this.sp.hemB.x;
      this.sp.hemB.vx = -this.sp.hemB.vx;
      this.sp.hemM.x = -this.sp.hemM.x;
      this.sp.hemM.vx = -this.sp.hemM.vx;
      this.sp.sash.x = -this.sp.sash.x;
      this.sp.sash.vx = -this.sp.sash.vx;
      this.sp.pole.x = -this.sp.pole.x;
      this.sp.pole.vx = -this.sp.pole.vx;
      this.prevToeX = [-this.prevToeX[0], -this.prevToeX[1]];
      this.toeVelX = [-this.toeVelX[0], -this.toeVelX[1]];
      this.lan.th = -this.lan.th;
      this.lan.w = -this.lan.w;
      this.lan.vx = -this.lan.vx;
      this.lan.ax = -this.lan.ax;
      this.lan.px = null;
    }

    const { idx, from, prog } = c;
    const moving = prog < 1;

    if (prog >= 1 && !this.done) {
      this.legStair[this.sw] = this.se;
      this.done = true;
      this.relax = 0;
      this.landPitch = this.supPitch;
      this.restPitch = this.supPitch;
    }

    if (c.stepId !== this.stepId) {
      this.stepId = c.stepId;
      if (!this.done) {
        this.legStair[this.sw] = this.se;
        this.landPitch = this.supPitch;
        this.restPitch = this.supPitch;
      }
      const dir = Math.sign(idx - from) || 1;
      const ssn = from;
      const se = idx;
      let sw = this.legStair[0] !== ssn ? 0 : 1;
      if (this.legStair[0] !== ssn && this.legStair[1] !== ssn) {
        sw = Math.abs(this.legStair[0] - ssn) > Math.abs(this.legStair[1] - ssn) ? 0 : 1;
        this.legStair[1 - sw] = ssn;
      }
      this.sw = sw;
      this.ss = ssn;
      this.se = se;
      this.ssw = this.legStair[sw];
      this.dir = dir;
      this.done = false;
      this.startPitch = this.restPitch;
      this.restLeg = 1 - sw;
    }

    if (moving) {
      this.act = null;
      this.nextAct = 2.4;
    } else {
      this.relax += dt;
    }
    this.restPitch = moving ? this.restPitch : this.landPitch * Math.max(0, 1 - this.relax / 0.32);

    const qs = c.quals;
    const sizes = c.sizes;
    const load = sizes.length;
    const tr = c.tilt * 0.45;
    const pk = c.pick;
    const F = c.fall;
    const E = c.edge;
    const dz = c.dizzy;
    const wob = Math.min(1.3, Math.abs(tr) / 0.45);
    const wt = c.weight || load;
    // Beban berat terasa di badan: lutut menekuk, badan membungkuk, kepala tertunduk, napas berat.
    const heavy = load > 0 && !F ? smoothstep01(clamp((wt - 1.5) / 9, 0, 1)) : 0;
    let cr = 0;
    if (pk) {
      const p = pk.p;
      cr =
        p < 0.2
          ? smoothstep01(p / 0.2)
          : p < 0.4
            ? 1
            : p < 0.65
              ? lerp(1, 0.35, smoothstep01((p - 0.4) / 0.25))
              : lerp(0.35, 0, smoothstep01((p - 0.65) / 0.2));
    }
    const hit = c.hit;
    // Ayunan palu: t=0 saat klik = hantaman, lalu palu terangkat lagi menunggu klik berikutnya.
    const swT = c.swing ?? null;
    const swW = swT === null ? 0 : swT < 0.45 ? 1 : 1 - smoothstep01((swT - 0.45) / 0.25);
    const swR = swT === null ? 0 : smoothstep01(Math.min(1, swT / 0.22));
    // Bobot hantaman: badan condong & pinggul turun sesaat setelah palu mengenai batu.
    const swImp = swT === null || swT >= 0.24 ? 0 : 1 - smoothstep01(swT / 0.24);

    let env = 0;
    if (!moving) {
      if (!this.act) {
        this.nextAct -= dt;
        if (this.nextAct <= 0) {
          this.act = Math.random() < 0.55 ? 'lantern' : 'look';
          this.actT = 0;
        }
      } else {
        this.actT += dt;
        const dur = this.act === 'lantern' ? 3 : 2.4;
        env = smoothstep01(this.actT / 0.55) * (1 - smoothstep01((this.actT - (dur - 0.55)) / 0.55));
        if (this.actT > dur) {
          this.act = null;
          this.nextAct = 3.2 + Math.random() * 3;
        }
      }
    }

    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blinkT = 0.13;
      this.nextBlink = 2 + Math.random() * 3.5;
    }
    this.blinkT -= dt;

    // Gerakan acak: menggeser kepala menoleh ke kanan dan ke kiri (kapan saja) dan tangan menyentuh pohon (saat naik).
    const calmPose = !c.fall && !c.edge && !pk && hit <= 0.05 && swW <= 0.02;
    if (this.turnT < 0) {
      this.nextTurn -= dt;
      if (this.nextTurn <= 0 && calmPose) {
        this.turnT = 0;
        this.turnDur = TURN_DUR_MIN + Math.random() * TURN_DUR_RANGE;
      }
    } else {
      this.turnT += dt;
      if (this.turnT >= this.turnDur || !calmPose) {
        this.turnT = -1;
        this.nextTurn = TURN_MIN_GAP + Math.random() * TURN_GAP_RANGE;
      }
    }
    let headShift = 0;
    if (this.turnT >= 0 && this.turnDur > 0) {
      const u = clamp(this.turnT / this.turnDur, 0, 1);
      if (u < 0.2) {
        headShift = smoothstep01(u / 0.2);
      } else if (u < 0.36) {
        headShift = 1;
      } else if (u < 0.64) {
        headShift = 1 - 2 * smoothstep01((u - 0.36) / 0.28);
      } else if (u < 0.8) {
        headShift = -1;
      } else {
        headShift = -1 + smoothstep01((u - 0.8) / 0.2);
      }
    }

    if (this.guideT < 0) {
      if (moving) this.nextGuide -= dt;
      if (this.nextGuide <= 0 && moving && calmPose) {
        this.guideT = 0;
        this.guideDur = GUIDE_DUR_MIN + Math.random() * GUIDE_DUR_RANGE;
      }
    } else {
      this.guideT += dt;
      if (this.guideT >= this.guideDur || !calmPose) {
        this.guideT = -1;
        this.nextGuide = GUIDE_MIN_GAP + Math.random() * GUIDE_GAP_RANGE;
      }
    }
    const ghBase =
      this.guideT < 0
        ? 0
        : smoothstep01(Math.min(1, this.guideT / 0.35)) *
          (1 - smoothstep01((this.guideT - (this.guideDur - 0.4)) / 0.4));
    const gh = Math.max(ghBase, clamp(c.cling ?? 0, 0, 1));

    const jk = c.jump ?? null;
    const air = jk === null ? 0 : Math.sin(Math.PI * clamp(jk, 0, 1));

    // Legs
    const legs: LegPose[] = [
      { toe: [0, 0], pitch: 0, a: [0, 0], k: [0, 0], e: [0, 0] },
      { toe: [0, 0], pitch: 0, a: [0, 0], k: [0, 0], e: [0, 0] },
    ];

    let stepLift = 0;
    let stepS = 0;
    let swAx0 = 0;
    let swAx1 = 0;
    let swAy0 = 0;
    let swAy1 = 0;
    if (!this.done) {
      const a0 = st(this.ssw);
      const a1 = st(this.se);
      const sup = st(this.ss);
      const contIn = Boolean(c.contIn);
      const contOut = Boolean(c.contOut);
      const s =
        contIn && contOut
          ? prog
          : contIn
            ? ss(0, 0.94, prog)
            : contOut
              ? ss(0.04, 1, prog)
              : ss(0.02, 0.94, prog);
      stepS = s;
      const xs = ss(0.04, 0.96, s);
      const ys = this.dir > 0 ? ss(0.0, 0.92, s) : ss(0.14, 0.96, s);
      const preLift = prog > 0.65 ? (prog - 0.65) / 0.35 : 0;
      const preEase = preLift * preLift;
      const supToeOff = lerp(12.5, this.dir > 0 ? 17 : 15, preEase);
      const swStartOff = this.ssw !== this.ss ? (this.dir > 0 ? 17 : 15) : 12.5;
      const swToeOff = lerp(swStartOff, 12.5, xs);
      const spanSteps = Math.abs(this.se - this.ssw);
      const clearancePeak = this.dir > 0 ? (spanSteps >= 2 ? 13.5 : 8.5) : 9.0;
      stepLift = clearancePeak * Math.sin(Math.PI * s);
      const toe: [number, number] = [
        lerp(a0.x, a1.x, xs) + swToeOff,
        lerp(a0.y, a1.y, ys) + stepLift,
      ];
      const pitch =
        s < 0.25
          ? lerp(this.startPitch, 0, ss(0, 0.25, s)) +
            Math.sin((s / 0.25) * Math.PI) * (this.dir > 0 ? 0.3 : 0.2)
          : -Math.sin(((s - 0.25) / 0.75) * Math.PI) * (this.dir > 0 ? 0.22 : 0.18);
      this.supPitch = (this.dir > 0 ? 0.48 : 0.36) * preEase;
      legs[this.sw].toe = toe;
      legs[this.sw].pitch = pitch;
      legs[1 - this.sw].toe = [sup.x + supToeOff, sup.y];
      legs[1 - this.sw].pitch = this.supPitch;
      swAx0 = a0.x + swStartOff - 9.5;
      swAx1 = a1.x + 12.5 - 9.5;
      swAy0 = a0.y + 11;
      swAy1 = a1.y + 11;
    } else {
      const p0 = st(this.legStair[0]);
      const p1 = st(this.legStair[1]);
      const same = this.legStair[0] === this.legStair[1];
      for (let i = 0; i < 2; i++) {
        const p = i === 0 ? p0 : p1;
        const other = i === 0 ? p1 : p0;
        const isBack = !same && p.x < other.x;
        const toeOff = isBack ? (this.dir > 0 ? 17 : 15) : 12.5;
        legs[i].toe = [p.x + toeOff, p.y];
        legs[i].pitch = i === this.restLeg ? this.restPitch : 0;
      }
      this.supPitch = this.restPitch;
    }

    // Tergelincir kosmetik di tebing: satu kaki meluncur turun sedikit lalu pulih.
    const slipK = clamp(c.slip ?? 0, 0, 1);
    if (slipK > 0 && !c.fall && this.done) {
      legs[1].toe = [legs[1].toe[0] - 3 * slipK, legs[1].toe[1] - 4 * slipK];
    }

    // Fall keyframes
    let fa: FallPoseKey | null = null;
    let fb: FallPoseKey | null = null;
    let fwBlend = 0;
    let fw = 0;
    let roll = 0;

    if (F) {
      this.done = true;
      this.stepId = c.stepId;
      this.legStair = [idx, idx - 1];
      this.relax = 9;
      for (let i = 0; i < 2; i++) {
        const p = st(this.legStair[i]);
        legs[i].toe = [p.x + 14, p.y];
        legs[i].pitch = 0;
      }

      const s0 = st(idx);
      const s1 = st(idx + 1);
      const m = Math.abs(s1.x - s0.x) > 1 ? clamp((s1.y - s0.y) / (s1.x - s0.x), -0.8, 0.8) : 0;
      const al = Math.atan(m);
      const floorY = (x: number): number => s0.y + m * (x - s0.x) + 3;
      const key = (
        hx: number,
        hy: number,
        lean: number,
        t0: [number, number],
        p0: number,
        t1: [number, number],
        p1: number,
        n: [number, number],
        f: [number, number],
      ): FallPoseKey => ({ h: [hx, hy], lean, t: [t0, t1], p: [p0, p1], n, f });

      const kp = {
        stumble: key(24, floorY(24) + 47, 0.85, [36, floorY(36) + 9], -0.25, [-10, floorY(-10)], 1, [64, floorY(64) + 34], [58, floorY(58) + 28]),
        prone: key(6, floorY(6) + 14, 1.5 - al, [-58, floorY(-58) + 2], 1.8, [-52, floorY(-52) + 1], 1.7, [74, floorY(74) + 4], [66, floorY(66) + 3]),
        push: key(4, floorY(4) + 27, 1.05 - al * 0.6, [-46, floorY(-46) + 2], 1.7, [-40, floorY(-40) + 1], 1.6, [46, floorY(46) + 2], [40, floorY(40) + 2]),
        kneel: key(6, floorY(6) + 34, 0.35, [26, floorY(26)], 0, [-26, floorY(-26) + 2], 1.5, [30, floorY(30) + 40], [24, floorY(24) + 36]),
        slip: key(0, floorY(0) + 50, -0.45, [42, floorY(42) + 30], -0.8, [-2, floorY(-2)], 0.3, [26, floorY(0) + 118], [-18, floorY(0) + 112]),
        sit: key(-10, floorY(-10) + 14, -0.55, [52, floorY(52) + 17], -1.2, [46, floorY(46) + 19], -1, [-28, floorY(-28) + 3], [-34, floorY(-34) + 2]),
        tuck: key(0, floorY(0) + 28, 0.25, [18, floorY(0) + 34], -0.5, [14, floorY(0) + 31], -0.5, [36, floorY(0) + 44], [32, floorY(0) + 40]),
        back: key(2, floorY(2) + 17, -1.5 - al, [70, floorY(70) + 17], -1.35, [64, floorY(64) + 15], -1.3, [-48, floorY(-48) + 3], [-40, floorY(-40) + 4]),
      };

      const kk = clamp(F.k || 0, 0, 1);
      const seqList: SeqNode[][] =
        F.mode > 0
          ? [
              [
                [0, null],
                [0.38, kp.stumble],
                [1, kp.prone, 'g'],
              ],
              [[0, kp.prone]],
              [[0, kp.prone]],
              [
                [0, kp.prone],
                [0.3, kp.push],
                [0.62, kp.kneel],
                [1, null],
              ],
            ]
          : [
              [
                [0, null],
                [0.4, kp.slip],
                [1, kp.sit, 'g'],
              ],
              [
                [0, kp.sit],
                [0.18, kp.tuck],
                [0.82, kp.tuck],
                [1, kp.back],
              ],
              [[0, kp.back]],
              [
                [0, kp.back],
                [0.32, kp.sit],
                [0.66, kp.kneel],
                [1, null],
              ],
            ];
      const seq = seqList[F.ph] ?? seqList[0];
      let i = 0;
      while (i < seq.length - 1 && kk > seq[i + 1][0]) i++;
      const aNode = seq[i];
      const bNode = seq[Math.min(i + 1, seq.length - 1)];
      const u = bNode === aNode ? 0 : clamp((kk - aNode[0]) / (bNode[0] - aNode[0]), 0, 1);
      fa = aNode[1];
      fb = bNode[1];
      fwBlend = bNode[2] === 'g' ? u * u : smoothstep01(u);
      fw = 1 - ((fa ? 0 : 1 - fwBlend) + (fb ? 0 : fwBlend));
      roll = F.roll || 0;

      for (let li = 0; li < 2; li++) {
        const l = legs[li];
        l.toe = [
          fmix(fa, fb, fwBlend, l.toe[0], (k) => k.t[li][0]),
          fmix(fa, fb, fwBlend, l.toe[1], (k) => k.t[li][1]),
        ];
        l.pitch = fmix(fa, fb, fwBlend, l.pitch, (k) => k.p[li]);
      }
    }

    // Pose di tepi lubang: danger (condong menunggu) dan menggantung lalu naik.
    let hb = 0;
    let de = 0;
    const hands: [number, number] = [0, 0];
    const hangHip: [number, number] = [0, 0];
    if (E && !F) {
      if (E.mode === 'danger') {
        de = smoothstep01(Math.min(1, E.k * 8));
      } else {
        const ek = clamp(E.k, 0, 1);
        const p0 = st(c.from);
        const p1 = st(idx);
        this.done = true;
        this.stepId = c.stepId;
        this.legStair = [idx, idx];
        this.relax = 0;
        hb = ek < 0.22 ? smoothstep01(ek / 0.22) : ek < 0.72 ? 1 : 1 - smoothstep01((ek - 0.72) / 0.28);
        const rise = smoothstep01((ek - 0.35) / 0.48);
        hands[0] = p1.x - 2;
        hands[1] = p1.y + 2;
        hangHip[0] = lerp(hands[0] - 8, p1.x + 6, rise);
        hangHip[1] = lerp(hands[1] - 58, p1.y + 44, rise);
        const u = smoothstep01(ek);
        const scr = Math.sin(t * 13) * 4 * (ek > 0.25 && ek < 0.85 ? 1 : 0);
        for (let i = 0; i < 2; i++) {
          const baseX = lerp(p0.x, p1.x, u) + 14;
          const baseY = lerp(p0.y, p1.y, u);
          const hangToeX = lerp(hangHip[0] + 6, p1.x + 12, rise) + (i ? -5 : 5) + scr * (i ? -1 : 1);
          const hangToeY = lerp(hangHip[1] - 46, p1.y + 2, rise) + (i ? 4 : 0) + Math.abs(scr);
          legs[i].toe = [
            lerp(baseX, hangToeX, hb),
            lerp(baseY, hangToeY, hb),
          ];
          legs[i].pitch = lerp(0, lerp(-0.48 + (i ? 0.24 : 0), 0, rise), hb);
        }
      }
    }

    if (air > 0 && !F && !E) {
      // Loncat: kedua kaki ditekuk ke atas.
      for (let i = 0; i < 2; i++) {
        legs[i].toe[0] += (i ? -5 : 7) * air;
        legs[i].toe[1] += (i ? 19 : 15) * air;
        legs[i].pitch += (i ? -0.3 : -0.45) * air;
      }
    }
    for (let i = 0; i < 2; i++) {
      const l = legs[i];
      const [ox, oy] = rot(-9.5, 11, -l.pitch);
      l.a = [l.toe[0] + ox, l.toe[1] + oy];
      const tvx = clamp((l.toe[0] - this.prevToeX[i]) / Math.max(dt, 1e-3), -260, 260);
      this.toeVelX[i] = this.hasRendered ? lerp(this.toeVelX[i], tvx, 0.35) : 0;
      this.prevToeX[i] = l.toe[0];
    }

    const L1 = lerp(HERO_LEG_WALK, HERO_LEG_FULL, clamp(fw + hb, 0, 1));
    const L2 = L1;
    const LL = L1 + L2;
    const Lr = 0.95 * (L1 + L2);
    const activeWalk = !this.done && !F && !E;
    const hxBase = activeWalk
      ? (legs[1 - this.sw].a[0] + lerp(swAx0, swAx1, smoothstep01(stepS))) / 2 +
        10 +
        1.8 * Math.sin(Math.PI * prog)
      : (legs[0].a[0] + legs[1].a[0]) / 2 + 10;
    let hxT =
      hxBase +
      7 * cr +
      Math.sin(t * 7) * 1.5 * wob * (load ? 1 : 0) +
      Math.sin(t * 3.2) * 4 * dz;
    let capY = 1e9;
    for (const l of legs) {
      capY = Math.min(capY, l.a[1] + Math.sqrt(Math.max(1, Lr * Lr - Math.pow(hxT - l.a[0], 2))));
    }
    const swGroundY = activeWalk ? lerp(swAy0, swAy1, smoothstep01(stepS)) : legs[0].a[1];
    const supGroundY = activeWalk ? legs[1 - this.sw].a[1] : legs[1].a[1];
    const avgGroundY = (swGroundY + supGroundY) / 2;
    const maxGroundY = Math.max(swGroundY, supGroundY);
    const pelvisBob = activeWalk ? 1.8 * Math.sin(Math.PI * prog * 2 - Math.PI / 2) : 0;
    // Kaki tumpu hampir lurus; kaki ayun menekuk ke depan saat terangkat. Pinggul naik mengikuti
    // kaki yang baru mendarat dengan halus (handoff), sehingga kiri-kanan bergantian lurus.
    const handoff = activeWalk ? smoothstep01((stepS - 0.5) / 0.5) : 0;
    const gWalk = lerp(supGroundY, swGroundY, handoff);
    const want = activeWalk
      ? gWalk + HERO_HIP_STRAIGHT * LL + pelvisBob
      : Math.max(maxGroundY + 0.8 * LL, avgGroundY + 0.9 * LL) + pelvisBob;
    let hyT =
      Math.min(want, capY) -
      8 * hit -
      27 * cr -
      5 * swImp -
      5 * wob * (load ? 1 : 0) -
      10 * heavy -
      7 * dz * (0.5 + 0.5 * Math.sin(t * 3.2)) +
      Math.sin(t * 2.1) * 0.6;

    if (F) {
      hxT = fmix(fa, fb, fwBlend, hxT, (k) => k.h[0]);
      hyT = fmix(fa, fb, fwBlend, hyT, (k) => k.h[1]);
    }
    if (hb > 0) {
      hxT = lerp(hxT, hangHip[0], hb);
      hyT = lerp(hyT, hangHip[1], hb);
    }
    if (de > 0) hxT += 6 * de;
    if (this.hx === null || this.hy === null) {
      this.hx = hxT;
      this.hy = hyT;
      this.phx = hxT;
      this.phy = hyT;
    }

    const dampK = 1 - Math.exp(-dt * 28);
    this.hx += (hxT - this.hx) * dampK;
    this.hy += (hyT - this.hy) * dampK;
    this.vx = lerp(this.vx, (this.hx - this.phx) / Math.max(dt, 1e-3), 0.3);
    this.vy = lerp(this.vy, (this.hy - this.phy) / Math.max(dt, 1e-3), 0.3);
    this.phx = this.hx;
    this.phy = this.hy;
    const hip: [number, number] = [Math.round(this.hx), Math.round(this.hy)];
    this.centerOffsetY = (hip[1] + 24) * HERO_IO;

    // Torso & head: semua transformasi kepala mengikuti kemiringan badan (pa = -lean - tr)
    const headUp = (this.act === 'look' ? 0.48 * env : 0) + (this.act === 'lantern' ? 0.44 * env : 0);
    let lean =
      (this.dir > 0 ? 0.17 : 0.05) +
      (this.dir > 0 ? 0.05 : 0.03) * Math.sin(Math.PI * prog) * (moving ? 1 : 0) -
      0.4 * hit -
      (this.act === 'look' ? 0.1 * env : 0) +
      Math.sin(t * 1.1) * 0.01 +
      0.008 * wt +
      0.22 * heavy -
      tr * 0.6 +
      0.5 * cr +
      0.22 * swImp -
      0.16 * swW * swR +
      Math.sin(t * 3.2) * 0.08 * dz;
    if (F) {
      lean =
        fmix(fa, fb, fwBlend, lean, (k) => k.lean) +
        (fb === null || fa === null ? 0 : Math.sin(t * 23) * 0.03 * (F.ph === 0 ? 1 : 0));
    }
    if (hb > 0) lean = lerp(lean, 0.04 + Math.sin(t * 9) * 0.03, hb);
    if (de > 0) lean += 0.32 * de + Math.sin(t * 31) * 0.015 * de;
    const limpK = clamp(c.limp ?? 0, 0, 1);
    if (limpK > 0) lean = lerp(lean, 0.3 + Math.sin(t * 1.7) * 0.04, limpK);

    for (const [li, l] of legs.entries()) {
      if (limpK > 0) {
        // Kaki menggantung lemas dan berayun pelan.
        const sway = Math.sin(t * 1.9 + li * 1.6) * 4;
        l.a[0] = lerp(l.a[0], hip[0] + 2 + li * 4 + sway, limpK);
        l.a[1] = lerp(l.a[1], hip[1] - (L1 + L2) * 0.9, limpK);
      }
      const r = solveIK(
        hip[0],
        hip[1],
        l.a[0],
        l.a[1],
        L1,
        L2,
        F && !(lean > 0 || l.a[1] < hip[1] - 30) ? 'up' : 'fwd',
      );
      l.k = r.k;
      l.e = r.e;
    }

    const pa = -lean - tr;
    const TP = (u: number, v: number): [number, number] => {
      const [rx, ry] = rot(u, v, pa);
      return [hip[0] + rx, hip[1] + ry];
    };
    const tiredK = clamp(c.tired ?? 0, 0, 1);
    const breath = Math.round(
      Math.sin(t * (2.1 + tiredK * 3.4 + heavy * 1.2)) * (0.9 + tiredK * 1.6 + heavy * 0.9),
    );
    const sh = TP(0, 42 + breath);
    const neck = TP(2, 44 + breath);
    const headStab = lean * 0.34 * (1 - fw) * (1 - hb) * (1 - 0.7 * heavy);
    const phi = pa + headStab + headUp * 0.6;
    const headOff = rot(3, 13, phi);
    const headShiftOff = rot(headShift * 4.5, -Math.abs(headShift) * 0.5, phi);
    const dizzyOff = rot(Math.sin(t * 3.2 + 1) * 3 * dz, 0, pa);
    const hc: [number, number] = [
      Math.round(neck[0] + headOff[0] + headShiftOff[0] + dizzyOff[0]),
      Math.round(neck[1] + headOff[1] + headShiftOff[1] + dizzyOff[1] - tiredK * 2.5 - limpK * 6 - heavy * 3),
    ];
    const HP = (u: number, v: number): [number, number] => {
      const [x, y] = rot(u, v, phi);
      return [hc[0] + x, hc[1] + y];
    };

    // Lantern pole & pendulum (melengkung tinggi dari rangka ransel ke depan atas tudung)
    this.sp.pole.step(clamp(-this.vx * 0.035, -9, 9), clamp(-this.vy * 0.02, -6, 6), 130, 9, dt);
    const poleHookBase = TP(13, 102);
    const poleE: [number, number] = [
      poleHookBase[0] + this.sp.pole.x,
      poleHookBase[1] + this.sp.pole.y,
    ];
    const poleTipBase = TP(18, 104);
    const poleTip: [number, number] = [
      poleTipBase[0] + this.sp.pole.x,
      poleTipBase[1] + this.sp.pole.y,
    ];
    const p0 = TP(-18, 15);
    const p1 = TP(-25, 58);
    const p2Base = TP(-18, 105);
    const p2: [number, number] = [p2Base[0] + this.sp.pole.x * 0.5, p2Base[1] + this.sp.pole.y * 0.5];
    const pv: [number, number] = [poleE[0], poleE[1] - 2];
    const lLen = 11.5;
    const ln = this.lan;
    const pva: [number, number] = [pv[0] + c.rootX / HERO_IO, pv[1] - c.rootY / HERO_IO];
    if (ln.px) {
      const vx = (pva[0] - ln.px[0]) / Math.max(dt, 1e-3);
      const a_ = clamp((vx - ln.vx) / Math.max(dt, 1e-3), -4000, 4000);
      ln.ax = lerp(ln.ax, a_, 0.5);
      ln.vx = vx;
    }
    ln.px = pva;
    {
      const stepDt = Math.min(dt, 0.033);
      const n = Math.ceil(stepDt / 0.006);
      const h = stepDt / n;
      for (let i = 0; i < n; i++) {
        ln.w += (-(900 / lLen) * Math.sin(ln.th) - 1.4 * ln.w - (ln.ax / lLen) * Math.cos(ln.th)) * h;
        ln.th = clamp(ln.th + ln.w * h, -1.2, 1.2);
      }
    }
    if (hit > 0.05) ln.w += hit * 6 * dt * 10;
    const lc: [number, number] = [
      pv[0] + Math.sin(ln.th) * (lLen + 7),
      pv[1] - Math.cos(ln.th) * (lLen + 7),
    ];
    this.lantern.x = lc[0] * HERO_IO;
    this.lantern.y = lc[1] * HERO_IO;

    // Arms: pose utama memegang tali selempang depan (tN) & lengan jauh berayun natural (tF)
    const sn = TP(2, 39 + breath);
    const sf = TP(-3, 40 + breath);
    const ph = moving ? Math.sin(Math.PI * prog) : 0;
    const sg = this.sw === 0 ? 1 : -1;
    const swing = ph * sg;

    const strapAnchor = TP(6.5 - 0.5 * swing, 25.5 + breath * 0.4 + 0.8 * Math.abs(ph));
    let tN: [number, number] = strapAnchor;
    let tF: [number, number] = moving
      ? TP(9 + 7.5 * swing, 6 + 2.5 * Math.abs(swing) + breath * 0.4)
      : TP(9.5, 6.5 + breath * 0.4);

    if (this.act === 'lantern') {
      tN = [lerp(tN[0], lc[0] - 8, env), lerp(tN[1], lc[1] - 11, env)];
    }
    if (load > 0 && (wob > 0.25 || load > 6)) {
      const w = clamp(Math.abs(tr) / 0.45, 0, 1);
      const balMix = wob > 0.25 ? 1 : smoothstep01((load - 6) / 4);
      const balN = TP(6 + 6 * w * Math.sign(tr), 19 + 15 * w + Math.sin(t * 17) * 1.5 * w);
      const balF = TP(8 + 6 * w * Math.sign(tr), 17 + 16 * w - Math.sin(t * 17) * 1.5 * w);
      tN = [lerp(tN[0], balN[0], balMix), lerp(tN[1], balN[1], balMix)];
      tF = [lerp(tF[0], balF[0], balMix), lerp(tF[1], balF[1], balMix)];
    }
    if (load > 0 && wob > 0.3) {
      const f = Math.sin(t * 13) * 3 * wob;
      tN[1] += 8 * (wob - 0.3) + f;
      tF[1] += 12 * (wob - 0.3) - f;
      tN[0] += 6 * wob * Math.sign(-tr);
      tF[0] += 9 * wob * Math.sign(-tr);
    }
    if (gh > 0.01) {
      // Tangan dekat menyentuh batang pohon di depan sebagai panduan (meluncur pelan saat naik).
      const gx = 31 + 3 * Math.sin(t * 2.4);
      const gy = 33 + 3 * Math.sin(t * 1.7 + 1);
      const gp = TP(gx, gy);
      tN = [lerp(tN[0], gp[0], gh), lerp(tN[1], gp[1], gh)];
    }
    if (air > 0.01) {
      tN[0] += 9 * air;
      tN[1] += 14 * air;
      tF[0] += 7 * air;
      tF[1] += 18 * air;
    }
    if (F) {
      tN = [
        fmix(fa, fb, fwBlend, tN[0], (k) => k.n[0]),
        fmix(fa, fb, fwBlend, tN[1], (k) => k.n[1]),
      ];
      tF = [
        fmix(fa, fb, fwBlend, tF[0], (k) => k.f[0]),
        fmix(fa, fb, fwBlend, tF[1], (k) => k.f[1]),
      ];
      if (fb && fb.n[1] > hip[1] + 60) {
        tN[0] += Math.sin(t * 21) * 5;
        tF[0] -= Math.sin(t * 19) * 5;
      }
    }
    if (hb > 0) {
      tN = [lerp(tN[0], hands[0] + 3, hb), lerp(tN[1], hands[1] + 1, hb)];
      tF = [lerp(tF[0], hands[0] - 3, hb), lerp(tF[1], hands[1], hb)];
    }
    if (de > 0) {
      const edgeN = TP(22, 26);
      const edgeF = TP(18, 22);
      tN = [lerp(tN[0], edgeN[0], de), lerp(tN[1], edgeN[1], de)];
      tF = [lerp(tF[0], edgeF[0], de), lerp(tF[1], edgeF[1], de)];
    }
    tN[0] -= 8 * hit;
    tN[1] += 24 * hit;
    tF[0] -= 10 * hit;
    tF[1] += 20 * hit;

    let cpos: [number, number] | null = null;
    let cang = 0;
    if (pk && pk.crate) {
      const p = pk.p;
      const g: [number, number] = [(pk.cx ?? 0) / HERO_IO + 4, (pk.cy ?? 0) / HERO_IO + 9];
      const chest: [number, number] = TP(18, 31);
      const over = TP(-10, 76);
      const slotSpec = layoutCrates([...sizes, pk.sz || 1])[load];
      const slot = TP(slotSpec.u, slotSpec.v);

      if (p < 0.4) {
        cpos = [g[0], g[1] + 1.2 * Math.sin(p * 30) * (p > 0.2 ? 1 : 0)];
        cang = 0;
      } else if (p < 0.65) {
        const q = smoothstep01((p - 0.4) / 0.25);
        cpos = [lerp(g[0], chest[0], q), lerp(g[1], chest[1], q) + 6 * Math.sin(Math.PI * q)];
        cang = lerp(0, -0.1, q);
      } else if (p < 0.88) {
        const q = smoothstep01((p - 0.65) / 0.23);
        cpos = [lerp(chest[0], over[0], q), lerp(chest[1], over[1], q) + 10 * Math.sin(Math.PI * q)];
        cang = lerp(-0.1, pa + 0.14, q);
      } else {
        const q = smoothstep01((p - 0.88) / 0.12);
        cpos = [lerp(over[0], slot[0], q), lerp(over[1], slot[1], q)];
        cang = pa + 0.14;
      }
      const wgt = p < 0.2 ? smoothstep01(p / 0.2) : p < 0.8 ? 1 : 1 - smoothstep01((p - 0.8) / 0.18);
      tN = [lerp(tN[0], cpos[0] + 5, wgt), lerp(tN[1], cpos[1] + 3, wgt)];
      tF = [lerp(tF[0], cpos[0] - 5, wgt), lerp(tF[1], cpos[1] - 1, wgt)];
    } else if (pk) {
      const wgt = Math.sin(Math.PI * clamp(pk.p, 0, 1));
      const putN = TP(29, -4);
      const putF = TP(23, -8);
      tN = [lerp(tN[0], putN[0], wgt), lerp(tN[1], putN[1], wgt)];
      tF = [lerp(tF[0], putF[0], wgt), lerp(tF[1], putF[1], wgt)];
    }

    if (swW > 0.01) {
      const strike = TP(34, 14);
      const raised = TP(-20, 64);
      const hx = lerp(strike[0], raised[0], swR);
      const hy = lerp(strike[1], raised[1], swR);
      tN = [lerp(tN[0], hx + 2, swW), lerp(tN[1], hy + 1, swW)];
      tF = [lerp(tF[0], hx - 3, swW), lerp(tF[1], hy - 2, swW)];
    }

    const grippingStrap =
      !F &&
      !E &&
      !pk &&
      swW <= 0.02 &&
      gh <= 0.05 &&
      !(load > 0 && (wob > 0.25 || load > 6)) &&
      this.act !== 'lantern' &&
      hit <= 0.05;
    this.sp.hN.step(
      tN[0] - hip[0],
      tN[1] - hip[1],
      grippingStrap ? 720 : 360,
      grippingStrap ? 54 : 38,
      dt,
    );
    this.sp.hF.step(tF[0] - hip[0], tF[1] - hip[1], 360, 38, dt);
    const hN = reach(sn[0], sn[1], hip[0] + this.sp.hN.x, hip[1] + this.sp.hN.y, 46);
    const hF = reach(sf[0], sf[1], hip[0] + this.sp.hF.x, hip[1] + this.sp.hF.y, 46);

    // Cloak, parted robe skirt, belt sash & hood springs (berinteraksi dengan lutut/kaki)
    const frontK = legs[0].k[0] > legs[1].k[0] ? legs[0].k : legs[1].k;
    const backK = legs[0].k[0] < legs[1].k[0] ? legs[0].k : legs[1].k;
    const nearK = legs[0].k;
    const legSpread = Math.max(0, frontK[0] - backK[0]);
    const frontLift = Math.max(0, frontK[1] - (hip[1] - 30));
    const nearLift = Math.max(0, nearK[1] - (hip[1] - 29));
    const nearReach = Math.max(0, nearK[0] - (hip[0] + 15));
    const clothLive = (1 - fw) * (1 - hb * 0.4);
    this.sp.hem.step(
      Math.max(0, frontK[0] - (hip[0] + 10)) * 0.65 * clothLive - clamp(this.vx * 0.018, -3, 3),
      frontLift * 0.48 * clothLive,
      230,
      18,
      dt,
    );
    this.sp.hemB.step(
      (-Math.max(0, hip[0] - 8 - backK[0]) * 0.45 - legSpread * 0.14) * clothLive -
        clamp(this.vx * 0.025, -4, 4),
      Math.max(0, backK[1] - (hip[1] - 32)) * 0.25 * clothLive + Math.sin(t * 1.7) * 0.7,
      170,
      14,
      dt,
    );
    this.sp.hemM.step(
      (legSpread * 0.28 + Math.max(0, frontK[0] - (hip[0] + 10)) * 0.22) * clothLive,
      (frontLift * 0.55 + Math.min(10, legSpread * 0.22)) * clothLive,
      210,
      17,
      dt,
    );
    this.sp.sash.step(
      (nearReach * 0.36 + nearLift * 0.28) * clothLive - clamp(this.vx * 0.04, -5, 5),
      nearLift * 0.35 * clothLive + Math.sin(t * 1.9) * 0.6,
      190,
      13,
      dt,
    );
    this.sp.cape.step(
      clamp(-this.vx * 0.05, -10, 4) - 3 * hit,
      clamp(this.vy * 0.03, -5, 5) + Math.sin(t * 1.3),
      90,
      7,
      dt,
    );
    this.sp.tip.step(
      -15 - 3.5 * Math.sin(Math.PI * prog) * (moving ? 1 : 0) - headUp * 5 - headShift * 2.0,
      13 - (moving ? 1.5 : 0) - headUp * 4,
      150,
      11,
      dt,
    );

    // Skip heavy CPU pixel raster pass every second idle frame when standing still
    const isCalmIdle =
      this.hasRendered &&
      !moving &&
      !pk &&
      !F &&
      !E &&
      hit <= 0.01 &&
      swW <= 0.01 &&
      dz <= 0.01 &&
      Math.abs(tr) < 0.04 &&
      (preferLowRate || load === 0);
    // Pose nyaris tak berubah: raster hanya setiap ke-3 frame (tiap ke-2 bila membawa muatan).
    if (isCalmIdle) {
      this.idleSkip++;
      if (this.idleSkip < (load === 0 ? IDLE_RASTER_EVERY : 2)) return;
    }
    this.idleSkip = 0;

    // =============== 1-BIT RASTER PASS ===============
    buf.fill(0);
    idb.fill(0);
    dC0 = HERO_W;
    dC1 = -1;
    dR0 = HERO_H;
    dR1 = -1;
    smear.on = false;
    cid = 0;
    gmap.clear();

    xf =
      Math.abs(roll) > 0.01
        ? {
            a: -roll,
            c: Math.cos(-roll),
            s: Math.sin(-roll),
            px: (hip[0] + 12) * HERO_SCALE,
            py: (hip[1] + 18) * HERO_SCALE,
          }
        : null;

    const cp = this.sp.cape;
    const kav: [number, number] = [
      (legs[0].k[0] + legs[1].k[0]) / 2 - hip[0],
      (legs[0].k[1] + legs[1].k[1]) / 2 - hip[1],
    ];
    const kd = Math.hypot(kav[0], kav[1]) || 1;
    const td: [number, number] = [kav[0] / kd, kav[1] / kd];
    const tp_: [number, number] = [-td[1], td[0]];
    const hm = (u: number, v: number, ox = 0, oy = 0): [number, number] => [
      lerp(hip[0] + u, hip[0] - v * td[0] + u * tp_[0], fw) + ox,
      lerp(hip[1] + v, hip[1] - v * td[1] + u * tp_[1], fw) + oy,
    ];

    // 1. Back tattered cape
    poly(
      [
        TP(-10, 42),
        TP(-18, 26),
        TP(-20, 4),
        hm(-28, -44, cp.x, cp.y),
        hm(-23, -38, cp.x * 0.9, cp.y * 0.9),
        hm(-19, -50, cp.x * 0.85, cp.y),
        hm(-14, -40, cp.x * 0.7, cp.y * 0.8),
        hm(-10, -47, cp.x * 0.6, cp.y * 0.7),
        hm(-5, -36, cp.x * 0.4, cp.y * 0.5),
        hm(0, -34),
        TP(0, 14),
        TP(-2, 40),
      ],
      0.2,
    );
    // Jubah belakang = massa hitam; lipatan robek digambar sebagai garis terang tipis.
    line(...TP(-9, 32), ...hm(-21, -46, cp.x * 0.85, cp.y), 0.7);
    line(...TP(-7, 18), ...hm(-11, -44, cp.x * 0.6, cp.y * 0.7), 0.7);

    // 2. Wooden backpack frame (behind crates & robe)
    {
      cap(...TP(-12, 8), ...TP(-23, 62), 2.2, 2.0, 0.52, { grp: 'packframe' });
      cap(...TP(-17, 6), ...TP(-29, 59), 2.0, 1.8, 0.42, { grp: 'packframe' });
      cap(...TP(-9, 54), ...TP(-31, 49), 1.9, 1.8, 0.62, { grp: 'packframe' });
      cap(...TP(-9, 32), ...TP(-27, 28), 1.8, 1.7, 0.56, { grp: 'packframe' });
      cap(...TP(-9, 12), ...TP(-25, 9), 1.9, 1.8, 0.52, { grp: 'packframe' });
      // Tail dangling timbers & rope ties
      line(...TP(-23, 6), ...TP(-24, -4), 0.72, 1.3);
      line(...TP(-26, 9), ...TP(-29, -2), 0.56, 1.1);
      circ(...TP(-26, 50), 2.1, 0.88, { flat: 1 });
      circ(...TP(-26, 50), 0.8, 0.05, { flat: 1, noid: 1 });
    }

    // 3. Carried crates on wooden pack frame
    {
      const n = load;
      const layout = layoutCrates(sizes);
      const mc = layout.reduce((m, o) => Math.max(m, o.col), 0);
      for (let col = mc; col >= 0; col--) {
        for (let i = 0; i < n; i++) {
          const o = layout[i];
          if (o.col !== col) continue;
          const q = TP(o.u, o.v + Math.sin(t * 1.5 + i) * 0.2);
          drawCrateSprite(
            q[0],
            q[1],
            pa + 0.14 + (((i * 37) % 7) - 3) * 0.012,
            o.sz,
            Math.max(0.4, 0.84 - col * 0.14 - 0.26 * (1 - (qs[i] ?? 1))),
            qs[i] ?? 1,
            c.specials?.[i] ?? 0,
          );
        }
      }
      if (n > 0) {
        const top = Math.min(
          98,
          layout.reduce((m, o) => Math.max(m, o.v + 9 * o.sz), 0),
        );
        // Crossed rope lashings across stacked crates
        line(...TP(-9, 44), ...TP(-34, top), 0.95, 1.5);
        line(...TP(-9, 25), ...TP(-35, Math.min(top, 54)), 0.95, 1.5);
        line(...TP(-12, Math.min(top, 64)), ...TP(-33, 14), 0.95, 1.3);
        line(...TP(-8, 18), ...TP(-34, 15), 0.95, 1.5);
      }
    }

    // 4. Tall curved wooden lantern pole (arches over hood)
    {
      let prev = p0;
      for (let i = 1; i <= 15; i++) {
        const q = bezier(p0, p1, p2, poleTip, i / 15);
        const r = lerp(2.2, 1.35, i / 15);
        cap(prev[0], prev[1], q[0], q[1], r, r * 0.95, 0.72, { grp: 'pole' });
        prev = q;
      }
      // Lashing cord wraps at backpack frame & hook ring
      for (const f of [0.1, 0.14, 0.34, 0.37, 0.91]) {
        const q = bezier(p0, p1, p2, poleTip, f);
        circ(q[0], q[1], 2.2, 0.92, { flat: 1, noid: 1 });
        circ(q[0], q[1], 1.1, 0.06, { flat: 1, noid: 1 });
      }
      circ(poleE[0], poleE[1], 2.4, 0.95, { flat: 1 });
      circ(poleE[0], poleE[1], 0.9, 0.05, { flat: 1, noid: 1 });
      line(poleE[0], poleE[1] - 1, pv[0], pv[1], 0.05, 1.2);
    }

    // Geometri belahan jubah bawah agar interaksi celana & lutut terlihat alami
    const hemB = hm(-21, -36, this.sp.hemB.x, this.sp.hemB.y);
    const hemF = hm(17, -33, this.sp.hem.x, this.sp.hem.y);
    const slitGap = clamp(3 + this.sp.hemM.x * 0.65, 2.5, 13) * (1 - fw * 0.75);
    const slitLift = clamp(this.sp.hemM.y, 0, 18) * (1 - fw * 0.75);
    const slitApex = hm(3 + this.sp.hemM.x * 0.12, -14 + slitLift * 0.9);
    const slitL = hm(
      -1 - slitGap * 0.4,
      -35 + slitLift * 0.3,
      this.sp.hemB.x * 0.4,
      this.sp.hemB.y * 0.6,
    );
    const slitR = hm(
      7 + slitGap * 0.45,
      -34 + slitLift * 0.45,
      this.sp.hem.x * 0.75,
      this.sp.hem.y * 0.8,
    );
    const dentB = [0, -6, -2, -7, -1];
    const hemBackP: [number, number][] = [0.22, 0.48, 0.74].map((f, i) => [
      lerp(hemB[0], slitL[0], f),
      lerp(hemB[1], slitL[1], f) + dentB[i + 1] * (1 - fw * 0.7) - 2 * Math.sin(Math.PI * f),
    ]);
    const dentF = [0, -5, -2, -5, 0];
    const hemFrontP: [number, number][] = [0.25, 0.52, 0.78].map((f, i) => [
      lerp(slitR[0], hemF[0], f),
      lerp(slitR[1], hemF[1], f) + dentF[i + 1] * (1 - fw * 0.7) - 1.5 * Math.sin(Math.PI * f),
    ]);

    // Lapisan dalam jubah gelap di belakang kedua kaki
    poly([TP(-12, 9), hemB, slitL, slitApex, slitR, hemF, TP(13, 8)], 0.22, { grp: 'robeBack' });

    // 5a. Kaki jauh (celana + puttees + boot)
    {
      const l = legs[1];
      drawLeg(
        [hip[0] - 2, hip[1] + 1],
        [Math.round(l.k[0]), Math.round(l.k[1])],
        [Math.round(l.e[0]), Math.round(l.e[1])],
        [Math.round(l.toe[0]), Math.round(l.toe[1])],
        l.pitch,
        true,
        this.toeVelX[1],
        LL * 0.99,
      );
    }

    // 5b. Sayap depan belahan jubah (di antara kaki jauh dan kaki dekat agar lutut dekat tampak melangkah keluar)
    {
      poly([TP(6, 9), slitApex, slitR, ...hemFrontP, hemF, TP(13, 8)], 0.64, { grp: 'robeFront' });
      poly(
        [TP(7, 12), slitApex, slitR, hemFrontP[1], hemF, TP(13, 8), TP(12, 14)],
        0.72,
        { grp: 'robeFront' },
      );
      line(...slitApex, ...slitR, 0.05, 1.3);
      line(...TP(8, 9), ...hemFrontP[1], 0.05, 1.2);
    }

    // 5c. Kaki dekat (celana longgar, lipatan lutut, manset, balutan betis & tali kulit menjuntai)
    {
      const l = legs[0];
      drawLeg(
        hip,
        [Math.round(l.k[0]), Math.round(l.k[1])],
        [Math.round(l.e[0]), Math.round(l.e[1])],
        [Math.round(l.toe[0]), Math.round(l.toe[1])],
        l.pitch,
        false,
        this.toeVelX[0],
        LL * 0.99,
      );
    }

    // 6. Upper robe, parted back skirt, chest wrap, belt pouch, sash & shoulder straps
    {
      // Badan atas + sayap belakang belahan jubah
      poly(
        [
          TP(-13, 41),
          TP(-15, 25),
          TP(-12, 9),
          hemB,
          ...hemBackP,
          slitL,
          slitApex,
          TP(5, 9),
          TP(13, 8),
          TP(13, 25),
          TP(9, 41),
          TP(2, 44),
        ],
        0.42,
        { grp: 'robe' },
      );

      // Darker left/back robe shade fold
      poly(
        [TP(-13, 41), TP(-15, 25), TP(-12, 9), hemB, hemBackP[0], hemBackP[1], TP(-3, 12), TP(-5, 27), TP(-5, 40)],
        0.2,
        { grp: 'robe' },
      );
      // Highlight upper chest fold
      poly(
        [TP(3, 39), TP(7, 25), TP(9, 10), TP(13, 8), TP(13, 25), TP(9, 41)],
        0.72,
        { grp: 'robe' },
      );

      // Deep vertical tattered robe creases following back skirt panel
      line(...TP(-8, 8), ...hemBackP[0], 0.05, 1.3);
      line(...TP(-4, 9), ...hemBackP[2], 0.05, 1.2);
      line(...TP(1, 9), ...slitApex, 0.05, 1.4);
      line(...slitApex, ...slitL, 0.05, 1.3);

      // Diagonal upper chest fold
      line(...TP(5, 40), ...TP(-9, 13), 0.05, 1.6);
      line(...TP(1, 38), ...TP(-11, 20), 0.74, 1.1);

      // Leather waist belt, buckle, hip pouch & dynamic hanging sash tails near thigh
      poly([TP(-13, 12), TP(13, 11), TP(13, 6.5), TP(-13, 7)], 0.05);
      line(...TP(-12, 9.5), ...TP(12, 9), 0.56, 1.1);
      const bk = TP(7, 9);
      poly(roundedRect(bk[0], bk[1], 5.5, 6, 0.9, pa), 0.92);
      poly(roundedRect(bk[0], bk[1], 2.5, 3, 0.4, pa), 0.05, { noid: 1 });

      // Kantong kulit di pinggang (bergeser ringan mengikuti gerakan paha/sash)
      const pouchB = TP(-5, 6.5);
      const pouchC: [number, number] = [
        pouchB[0] + this.sp.sash.x * 0.25,
        pouchB[1] + this.sp.sash.y * 0.2,
      ];
      poly(roundedRect(pouchC[0], pouchC[1], 6.4, 7.2, 1.3, pa + this.sp.sash.x * 0.02), 0.36);
      line(pouchC[0] - 2.6, pouchC[1] + 0.8, pouchC[0] + 2.6, pouchC[1] + 0.8, 0.05, 1.2);
      circ(pouchC[0] + 0.4, pouchC[1] - 0.6, 0.9, 0.9, { flat: 1, noid: 1 });

      // Dua ujung selempang sabuk yang terdorong lutut dekat & inersia langkah
      const sashTipA = hm(1 + this.sp.sash.x, -16 + this.sp.sash.y);
      const sashTipB = hm(-2 + this.sp.sash.x * 0.85, -13 + this.sp.sash.y * 0.85);
      poly([TP(0, 7), TP(4, 7), sashTipA, sashTipB], 0.42);
      line(...TP(2, 7), ...sashTipA, 0.05, 1.2);
      line(...TP(3.5, 7), ...(hm(2.5 + this.sp.sash.x * 0.9, -15 + this.sp.sash.y * 0.9)), 0.72, 1.0);

      // Prominent backpack shoulder straps (near strap gripped by hand + far edge strap)
      cap(...TP(-4, 41), ...TP(8.5, 27), 2.5, 2.4, 0.84, { grp: 'strapN' });
      cap(...TP(8.5, 27), ...TP(3.5, 11.5), 2.4, 2.0, 0.84, { grp: 'strapN' });
      line(...TP(-2.5, 40), ...TP(9.5, 27), 0.05, 1.1);
      line(...TP(9.5, 27), ...TP(4.5, 12), 0.05, 1.1);
      // Far shoulder strap peek
      cap(...TP(7.5, 40), ...TP(12, 27), 2.0, 1.8, 0.74, { grp: 'strapF' });
    }

    if (cpos && pk) {
      drawCrateSprite(
        cpos[0],
        cpos[1],
        cang,
        pk.sz || 1,
        0.92 - 0.3 * (1 - (pk.q ?? 1)),
        pk.q ?? 1,
      );
    }

    // Palu di tangan (digambar sebelum lengan agar tangan menutup gagangnya).
    if (swW > 0.05) {
      const ha = lerp(-0.45, 2.75, swR);
      const dx = Math.cos(ha);
      const dy = Math.sin(ha);
      const gx = (hN[0] + hF[0]) / 2;
      const gy = (hN[1] + hF[1]) / 2;
      cap(gx - dx * 8, gy - dy * 8, gx + dx * 21, gy + dy * 21, 1.7, 1.7, 0.5, { flat: 1 });
      const cx2 = gx + dx * 22;
      const cy2 = gy + dy * 22;
      cap(cx2 - -dy * 6, cy2 - dx * 6, cx2 + -dy * 6, cy2 + dx * 6, 4.4, 4.4, 0.92, { flat: 1 });
      if (swT !== null && swT < 0.16) {
        smear.on = true;
        smear.gx = gx;
        smear.gy = gy;
        smear.ha = ha;
        smear.k = 1 - swT / 0.16;
      }
    }

    // 7. Arms with wide flaring tattered sleeves (far then near)
    const armElbowDir: [number, number] = [-Math.cos(pa), -Math.sin(pa)];
    const arms: [[number, number], [number, number], number, number, string, boolean][] = [
      [sf, hF, 0.44, 0.66, 'armF', false],
      [sn, hN, 0.6, 0.88, 'armN', true],
    ];
    for (const [s0, h0, sleeveTone, handTone, g, isNear] of arms) {
      const r = solveIK(s0[0], s0[1], h0[0], h0[1], 24, 23, armElbowDir);
      const ux = h0[0] - r.k[0];
      const uy = h0[1] - r.k[1];
      const ud = Math.hypot(ux, uy) || 1;
      const fx = ux / ud;
      const fy = uy / ud;
      const nx = -fy;
      const ny = fx;

      // Upper sleeve
      cap(s0[0], s0[1], r.k[0], r.k[1], 7.4, 6.8, sleeveTone, { grp: g });

      // Flaring tattered bell sleeve from elbow to jagged cuff
      const cuffBase: [number, number] = [h0[0] - fx * 3.5, h0[1] - fy * 3.5];
      const cuffW = isNear ? 7.8 : 7.0;
      const elbW = 6.2;
      poly(
        [
          [r.k[0] - nx * elbW, r.k[1] - ny * elbW],
          [r.k[0] + nx * elbW, r.k[1] + ny * elbW],
          [cuffBase[0] + nx * cuffW + fx * 2, cuffBase[1] + ny * cuffW + fy * 2],
          [cuffBase[0] + nx * (cuffW * 0.45) - fx * 1.5, cuffBase[1] + ny * (cuffW * 0.45) - fy * 1.5],
          [cuffBase[0] + fx * 3.2, cuffBase[1] + fy * 3.2],
          [cuffBase[0] - nx * (cuffW * 0.45) - fx * 1.5, cuffBase[1] - ny * (cuffW * 0.45) - fy * 1.5],
          [cuffBase[0] - nx * cuffW + fx * 2.5, cuffBase[1] - ny * cuffW + fy * 2.5],
        ],
        sleeveTone,
        { grp: g },
      );

      // Sleeve fold lines & dark cuff opening
      line(
        r.k[0] - nx * 2,
        r.k[1] - ny * 2,
        cuffBase[0] - nx * 2.5,
        cuffBase[1] - ny * 2.5,
        0.05,
        1.2,
      );
      line(
        cuffBase[0] - nx * (cuffW - 1),
        cuffBase[1] - ny * (cuffW - 1),
        cuffBase[0] + nx * (cuffW - 1),
        cuffBase[1] + ny * (cuffW - 1),
        0.05,
        1.6,
      );

      // Gloved / curled hand emerging from sleeve cuff
      circ(h0[0], h0[1], 3.8, handTone, { flat: 1 });
      line(
        h0[0] + fx * 1.2 - nx * 1.8,
        h0[1] + fy * 1.2 - ny * 1.8,
        h0[0] + fx * 2.4 + nx * 1.4,
        h0[1] + fy * 2.4 + ny * 1.4,
        0.05,
      );
      if (isNear && load <= 6 && wob <= 0.25 && !F && !E && !pk && this.act !== 'lantern') {
        // Finger knuckle crease gripping shoulder strap
        const [kx, ky] = rot(1.5, 0, pa);
        const [ox, oy] = rot(0, 1.0, pa);
        line(h0[0] - kx + ox, h0[1] - ky + oy, h0[0] + kx + ox, h0[1] + ky + oy, 0.05, 1.1);
        line(h0[0] - kx - ox, h0[1] - ky - oy, h0[0] + kx - ox, h0[1] + ky - oy, 0.05, 1.1);
      }
    }

    // 8. Jagged layered shoulder mantle & draped neck cowl
    {
      poly(
        [
          TP(-15, 43 + breath),
          TP(-17, 34 + breath),
          TP(-13, 30 + breath),
          TP(-10, 35 + breath),
          TP(-6, 29 + breath),
          TP(-1, 34 + breath),
          TP(4, 28 + breath),
          TP(8, 34 + breath),
          TP(13, 30 + breath),
          TP(15, 36 + breath),
          TP(10, 44 + breath),
          TP(0, 46 + breath),
        ],
        0.58,
        { grp: 'mantle' },
      );
      line(...TP(-11, 42 + breath), ...TP(-6, 31 + breath), 0.05);
      line(...TP(-3, 43 + breath), ...TP(4, 30 + breath), 0.05);
      line(...TP(4, 42 + breath), ...TP(12, 32 + breath), 0.05);

      // Draped cowl/scarf rings around the neck
      ell(...TP(1, 44.5 + breath), 11, 5.2, 0.56, { rot: pa, grp: 'cowl' });
      ell(...TP(2.5, 47.5 + breath), 10, 4.4, 0.68, { rot: pa, grp: 'cowl' });
      line(...TP(-7, 45 + breath), ...TP(11, 46 + breath), 0.05, 1.4);
      line(...TP(-5, 48 + breath), ...TP(10, 48.5 + breath), 0.05, 1.2);
    }

    // 9. Pointed draped hood, pitch-black face & glowing white eyes (mengikuti phi penuh)
    {
      const tp = HP(this.sp.tip.x, this.sp.tip.y);
      poly(
        [
          HP(-13, -11),
          HP(-15.5, 1),
          HP(-12, 11),
          tp,
          HP(-4, 17),
          HP(6, 15.5),
          HP(16.5, 6),
          HP(13.5, -2),
          HP(9.5, -11.5),
          HP(-1, -13.5),
        ],
        0.86,
        { grp: 'hood' },
      );
      // Shaded back/tail of hood
      poly(
        [
          HP(-13, -11),
          HP(-15.5, 1),
          HP(-12, 11),
          tp,
          HP(-4, 17),
          HP(-5, 7),
          HP(-8, -5),
          HP(-5, -12.5),
        ],
        0.6,
        { grp: 'hood' },
      );
      // Bright crest highlight along top crown & overhanging brow peak
      poly(
        [HP(-7, 15.5), HP(-4, 17.5), HP(6, 15.5), HP(16.5, 6), HP(12.5, 6), HP(4.5, 13), HP(-4, 14)],
        0.86,
        { grp: 'hood' },
      );
      line(...HP(-8, 12), tp[0], tp[1], 0.05, 1.3);
      line(...HP(-13, -1), ...HP(-6, 11), 0.05, 1.2);
      line(...HP(-10, -9), ...HP(-4, 6), 0.05, 1.2);
      line(...HP(-2, -12), ...HP(7, -11), 0.05, 1.2);

      // Pitch-black face cavity
      poly(
        [HP(0, -10.5), HP(-1.5, -2), HP(0, 6.5), HP(6, 11), HP(13.5, 5.5), HP(13, -4.5), HP(9, -10.5)],
        0,
      );

      // Glowing white eyes inside the shadow (selalu tertransformasi via HP & phi)
      const look = this.act ? env * 1.1 : 0;
      const eyeShift = headShift > 0 ? headShift * 1.3 : headShift * 2.4;
      const eL = HP(5.2 + eyeShift, 0.8 + look);
      const eR = HP(10.6 + eyeShift, 0.2 + look);

      if (fw > 0.3 || dz > 0.25 || c.pain) {
        for (const ec of [eL, eR]) {
          const [ax, ay] = rot(-1.6, -1.5, phi);
          const [bx, by] = rot(1.6, 1.5, phi);
          const [cx, cy] = rot(-1.6, 1.5, phi);
          const [dx, dy] = rot(1.6, -1.5, phi);
          line(ec[0] + ax, ec[1] + ay, ec[0] + bx, ec[1] + by, 1, 1.2);
          line(ec[0] + cx, ec[1] + cy, ec[0] + dx, ec[1] + dy, 1, 1.2);
        }
      } else if (this.blinkT <= 0) {
        ell(eL[0], eL[1], 1.75, 1.15, 1, { flat: 1, noid: 1, rot: phi - 0.12 });
        ell(eR[0], eR[1], 1.65, 1.1, 1, { flat: 1, noid: 1, rot: phi + 0.12 });
      } else {
        const [ox, oy] = rot(1.5, 0, phi);
        line(eL[0] - ox, eL[1] - oy, eL[0] + ox, eL[1] + oy, 1, 1.0);
        line(eR[0] - ox, eR[1] - oy, eR[0] + ox, eR[1] + oy, 1, 1.0);
      }
    }

    // 10. Ornate hanging lantern
    {
      const a = ln.th;
      const p = (u: number, v: number): [number, number] => [
        lc[0] + Math.cos(a) * u - Math.sin(a) * v,
        lc[1] + Math.sin(a) * u + Math.cos(a) * v,
      ];
      // Chain link & top suspension ring
      line(pv[0], pv[1], ...p(0, 10), 0.92, 1.2);
      circ(...p(0, 11.2), 1.8, 0.95, { flat: 1, noid: 1 });
      circ(...p(0, 11.2), 0.7, 0.05, { flat: 1, noid: 1 });

      // Lantern top dome cap
      poly([p(-5.5, 6.8), p(5.5, 6.8), p(3, 10), p(-3, 10)], 0.05);
      line(...p(-4.5, 7.8), ...p(4.5, 7.8), 0.88, 1.1);

      // Glowing inner glass cage
      ell(lc[0], lc[1], 6.4, 7.2, 0.95, { flat: 1, rot: a });
      // Teardrop flame highlight core
      ell(lc[0], lc[1] - 0.5, 2.3, 3.6, 1, { flat: 1, noid: 1, rot: a });
      // Curved cage ribs & horizontal band
      for (const q of [-4.2, 0, 4.2]) {
        line(...p(q * 0.75, -6.5), ...p(q, 0), 0.05, 1.0);
        line(...p(q, 0), ...p(q * 0.75, 6.5), 0.05, 1.0);
      }
      line(...p(-6.5, 0), ...p(6.5, 0), 0.05, 1.1);
      // Base collar & bottom finial
      poly(roundedRect(...p(0, -7.8), 9.2, 2.6, 0.8, a), 0.05);
      line(...p(-3.5, -7.8), ...p(3.5, -7.8), 0.86, 1.0);
      poly([p(-2.4, -9), p(2.4, -9), p(0, -11.5)], 0.05);
    }

    // 11. Dizzy stars (mengikuti pusat mahkota kepala HP)
    if (dz > 0.05) {
      for (let i = 0; i < 3; i++) {
        const a = t * 6 + i * 2.094;
        const [sx, sy] = HP(Math.cos(a) * 16, 21 + Math.sin(a) * 4);
        if (Math.sin(a) > -0.2 || i === 0) {
          circ(sx, sy, 1.7, 1, { flat: 1 });
          line(sx - 3, sy, sx + 3, sy, 1, 1);
          line(sx, sy - 3, sx, sy + 3, 1, 1);
        }
      }
    }

    const lcPost = xfp(lc[0] * HERO_SCALE, lc[1] * HERO_SCALE);

    ink();
    xf = null;

    // 3-pass silhouette outline: 1px black then 2px white (rim tebal agar siluet terbaca di HP)
    // Hanya di sekitar kotak kotor: tiap lintasan menumbuhkan siluet 1 px, jadi kotak ikut melebar 1 px.
    for (let pass = 0; pass < 3 && dR1 >= 0; pass++) {
      const ov = pass < 1 ? 0 : 255;
      const r0 = Math.max(0, dR0 - 1);
      const r1 = Math.min(HERO_H - 1, dR1 + 1);
      const c0 = Math.max(0, dC0 - 1);
      const c1 = Math.min(HERO_W - 1, dC1 + 1);
      const s1 = (Math.min(HERO_H - 1, r1 + 1) + 1) * HERO_W;
      for (let i = Math.max(0, r0 - 1) * HERO_W; i < s1; i++) alphaSnap[i] = buf[i * 4 + 3];
      dR0 = r0;
      dR1 = r1;
      dC0 = c0;
      dC1 = c1;
      for (let y = r0; y <= r1; y++) {
        for (let x = c0; x <= c1; x++) {
          const i = y * HERO_W + x;
          if (alphaSnap[i]) continue;
          if (
            (x > 0 && alphaSnap[i - 1]) ||
            (x < HERO_W - 1 && alphaSnap[i + 1]) ||
            (y > 0 && alphaSnap[i - HERO_W]) ||
            (y < HERO_H - 1 && alphaSnap[i + HERO_W])
          ) {
            buf[i * 4] = buf[i * 4 + 1] = buf[i * 4 + 2] = ov;
            buf[i * 4 + 3] = 255;
          }
        }
      }
    }

    // Halo lentera 1-bit: dither Bayer 4x4 yang memudar dari lentera, hanya di piksel transparan.
    // Berkedip pelan seperti api (tanpa kedip bila reduce-motion).
    {
      const fl = isReducedMotion() ? 1 : 0.92 + 0.08 * Math.sin(t * 9.1) * Math.sin(t * 5.3 + 1);
      const R = 30 * fl;
      const R2 = R * R;
      const cxp = HERO_AX + lcPost[0];
      const cyp = HERO_AY - lcPost[1];
      const x0 = Math.max(0, Math.floor(cxp - R));
      const x1 = Math.min(HERO_W - 1, Math.ceil(cxp + R));
      const y0 = Math.max(0, Math.floor(cyp - R));
      const y1 = Math.min(HERO_H - 1, Math.ceil(cyp + R));
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - cyp;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cxp;
          const d2 = dx * dx + dy * dy;
          if (d2 >= R2) continue;
          const j = (HERO_H - 1 - y) * HERO_W + x;
          if (buf[j * 4 + 3] !== 0) continue;
          const f = 1 - Math.sqrt(d2) / R;
          if (BAYER4[(y & 3) * 4 + (x & 3)] >= f * f * 0.62) continue;
          const p = j * 4;
          buf[p] = buf[p + 1] = buf[p + 2] = buf[p + 3] = 255;
        }
      }
    }

    if (smear.on && !isReducedMotion()) {
      // Busur kecepatan di belakang kepala palu + garis kejut di titik pukul.
      const { gx, gy, ha, k } = smear;
      for (let a = 0; a < 3; a++) {
        const rr = 25 + a * 4.5;
        const span = (2.1 - a * 0.45) * k;
        const st = 0.9 / (rr * HERO_SCALE);
        for (let u = 0.32 + a * 0.08; u < 0.32 + span; u += st) {
          plotAir(gx + Math.cos(ha + u) * rr, gy + Math.sin(ha + u) * rr);
        }
      }
      if (k > 0.4) {
        const hx = gx + Math.cos(ha) * 22;
        const hy = gy + Math.sin(ha) * 22;
        for (let r = 0; r < 5; r++) {
          const a3 = ha - 1.1 + r * 0.55;
          for (let d = 9; d < 9 + 9 * k; d += 0.8) plotAir(hx + Math.cos(a3) * d, hy + Math.sin(a3) * d);
        }
      }
    }

    this.hasRendered = true;
    this.tex.needsUpdate = true;
  }

  public dispose(): void {
    this.tex.dispose();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
}

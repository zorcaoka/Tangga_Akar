import * as THREE from 'three';
import { clamp, lerp, smoothstep01 } from './constants';
import type { HeroPoseInput } from './types';

export const HERO_SCALE = 1.2;
export const HERO_W = 352;
export const HERO_H = 432;
export const HERO_AX = 176;
export const HERO_AY = 232;
export const HERO_QOFF = HERO_AY - HERO_H / 2;

const buf = new Uint8Array(HERO_W * HERO_H * 4);
const idb = new Uint16Array(HERO_W * HERO_H);
const alphaSnap = new Uint8Array(HERO_W * HERO_H);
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

function inPoly(pts: [number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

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
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
      if (inPoly(pts, x + 0.5, y + 0.5)) wr(x, y, base, id);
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
  for (let y = 0; y < HERO_H; y++) {
    for (let x = 0; x < HERO_W; x++) {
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
  pick: 'fwd' | 'up' | 'down',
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
  const k =
    pick === 'fwd'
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

function drawBoot(toe: [number, number], pitch: number, tone: number): void {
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
  line(...p(-12, 5.5), ...p(1, 5.5), 0.05);
}

function drawLeg(
  hip: [number, number],
  knee: [number, number],
  ankle: [number, number],
  toe: [number, number],
  pitch: number,
  far: boolean,
): void {
  const b = far ? 0.55 : 0.74;
  const g = far ? 'legF' : 'legN';
  cap(hip[0], hip[1], knee[0], knee[1], 9, 7, b, { grp: g });
  cap(knee[0], knee[1], ankle[0], ankle[1], 6.8, 5, b, { grp: g });
  const dx = ankle[0] - knee[0];
  const dy = ankle[1] - knee[1];
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  if (!far) circ(knee[0] + 1, knee[1], 3.6, 0.95);
  for (const t of far ? [0.6, 0.78] : [0.48, 0.62, 0.76]) {
    const cx = knee[0] + dx * t;
    const cy = knee[1] + dy * t;
    line(cx - nx * 5.5, cy - ny * 5.5, cx + nx * 5.5, cy + ny * 5.5, 0.05);
  }
  drawBoot(toe, pitch, far ? 0.74 : 0.95);
}

function drawCrateSprite(
  cx: number,
  cy: number,
  ang: number,
  sz = 1,
  tone = 0.74,
  q = 1,
): void {
  const w = 19 * sz;
  const h = 17 * sz;
  const p = (u: number, v: number): [number, number] => {
    const [x, y] = rot(u, v, ang);
    return [cx + x, cy + y];
  };
  poly(roundedRect(cx, cy, w, h, 1.2, ang), tone);
  for (const rowY of [-h / 6, h / 6]) {
    line(...p(-w / 2 + 1, rowY), ...p(w / 2 - 1, rowY), 0.16);
  }
  line(...p(-w / 2 + 2, -h / 2 + 2), ...p(w / 2 - 2, h / 2 - 2), 0.2);
  line(...p(-w / 2 + 2, h / 2 - 2), ...p(w / 2 - 2, -h / 2 + 2), 0.24);
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const nail = p(u * (w / 2 - 2), v * (h / 2 - 2));
    circ(nail[0], nail[1], 0.9, 0.06, { flat: 1 });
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
    const h = 17 * sz + 0.6;
    if (cur > 0 && cur + h > 96) {
      col++;
      cur = 0;
    }
    out.push({
      u: -38 - col * 21 + (((out.length * 7 + col * 3) % 3) - 1) * 0.9,
      v: 6.5 + cur + h / 2,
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
  public readonly lantern = { x: 10, y: 120 };
  public centerOffsetY = 96;

  private readonly sp = {
    hem: new Spring2D(),
    hemB: new Spring2D(),
    cape: new Spring2D(),
    tip: new Spring2D(-6, 27),
    pole: new Spring2D(),
    hN: new Spring2D(8, 40),
    hF: new Spring2D(8, 40),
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
  private act: 'lantern' | 'look' | null = null;
  private actT = 0;
  private nextAct = 2.4;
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
  private hasRendered = false;
  private idleFrameToggle = false;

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
    this.lan.th = 0;
    this.lan.w = 0;
    this.lan.px = null;
    this.lan.vx = 0;
    this.lan.ax = 0;
    this.hasRendered = false;
    this.idleFrameToggle = false;
  }

  public update(dt: number, t: number, c: HeroPoseInput, preferLowRate = false): void {
    if (dt <= 0 && this.hasRendered) {
      return;
    }
    const st = (k: number) => {
      const p = c.stair(k);
      return { x: p.x / HERO_SCALE, y: p.y / HERO_SCALE };
    };

    const { idx, from, prog } = c;
    const moving = prog < 1;

    if (prog >= 1 && !this.done) {
      this.legStair[this.sw] = this.se;
      this.done = true;
      this.relax = 0;
    }

    if (c.stepId !== this.stepId) {
      this.stepId = c.stepId;
      if (!this.done) this.legStair[this.sw] = this.se;
      const dir = Math.sign(idx - from) || 1;
      const ssn = dir > 0 ? from : idx;
      const se = dir > 0 ? idx : idx + dir;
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
    this.restPitch = moving ? this.restPitch : 0.65 * Math.max(0, 1 - this.relax / 0.35);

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

    // Legs
    const legs: LegPose[] = [
      { toe: [0, 0], pitch: 0, a: [0, 0], k: [0, 0], e: [0, 0] },
      { toe: [0, 0], pitch: 0, a: [0, 0], k: [0, 0], e: [0, 0] },
    ];

    if (!this.done) {
      const a0 = st(this.ssw);
      const a1 = st(this.se);
      const sup = st(this.ss);
      const s = ss(0.04, 0.86, prog);
      const xs = this.dir > 0 ? ss(0.12, 1, s) : smoothstep01(s * 1.5);
      const ys = this.dir > 0 ? smoothstep01(s * 1.7) : ss(0.4, 1, s);
      const toe: [number, number] = [
        lerp(a0.x, a1.x, xs) + 14,
        lerp(a0.y, a1.y, ys) + (this.dir > 0 ? 7 : 5) * Math.sin(Math.PI * s),
      ];
      const pitch = this.startPitch * (1 - smoothstep01(s * 1.5)) - 0.16 * Math.sin(Math.PI * s);
      legs[this.sw].toe = toe;
      legs[this.sw].pitch = pitch;
      legs[1 - this.sw].toe = [sup.x + 14, sup.y];
      legs[1 - this.sw].pitch = 0.65 * ss(0.45, 0.95, prog);
    } else {
      for (let i = 0; i < 2; i++) {
        const p = st(this.legStair[i]);
        legs[i].toe = [p.x + 14, p.y];
        legs[i].pitch = i === this.restLeg ? this.restPitch : 0;
      }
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
        prone: key(6, floorY(6) + 11, 1.5 - al, [-58, floorY(-58) + 2], 1.8, [-52, floorY(-52) + 1], 1.7, [74, floorY(74) + 4], [66, floorY(66) + 3]),
        push: key(4, floorY(4) + 27, 1.05 - al * 0.6, [-46, floorY(-46) + 2], 1.7, [-40, floorY(-40) + 1], 1.6, [46, floorY(46) + 2], [40, floorY(40) + 2]),
        kneel: key(6, floorY(6) + 34, 0.35, [26, floorY(26)], 0, [-26, floorY(-26) + 2], 1.5, [30, floorY(30) + 40], [24, floorY(24) + 36]),
        slip: key(0, floorY(0) + 50, -0.45, [42, floorY(42) + 30], -0.8, [-2, floorY(-2)], 0.3, [26, floorY(0) + 118], [-18, floorY(0) + 112]),
        sit: key(-10, floorY(-10) + 13, -0.55, [52, floorY(52) + 17], -1.2, [46, floorY(46) + 19], -1, [-28, floorY(-28) + 3], [-34, floorY(-34) + 2]),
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
    // hb = bobot pose menggantung, de = bobot condong. Nilai posisi di sini perlu disetel saat playtest.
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

    for (const l of legs) {
      const [ox, oy] = rot(-9.5, 11, -l.pitch);
      l.a = [l.toe[0] + ox, l.toe[1] + oy];
    }

    const L1 = 36;
    const L2 = 36;
    const Lr = 0.97 * (L1 + L2);
    let hxT =
      (legs[0].a[0] + legs[1].a[0]) / 2 +
      10 +
      4 * Math.sin(Math.PI * prog) * (moving ? 1 : 0) +
      7 * cr +
      Math.sin(t * 7) * 1.5 * wob * (load ? 1 : 0) +
      Math.sin(t * 3.2) * 4 * dz;
    let capY = 1e9;
    for (const l of legs) {
      capY = Math.min(capY, l.a[1] + Math.sqrt(Math.max(1, Lr * Lr - Math.pow(hxT - l.a[0], 2))));
    }
    const want = Math.max(legs[0].a[1], legs[1].a[1]) + 64;
    let hyT =
      Math.min(want, capY) -
      8 * hit -
      27 * cr -
      5 * wob * (load ? 1 : 0) -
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

    const dampK = 1 - Math.exp(-dt * 38);
    this.hx += (hxT - this.hx) * dampK;
    this.hy += (hyT - this.hy) * dampK;
    this.vx = lerp(this.vx, (this.hx - this.phx) / Math.max(dt, 1e-3), 0.3);
    this.vy = lerp(this.vy, (this.hy - this.phy) / Math.max(dt, 1e-3), 0.3);
    this.phx = this.hx;
    this.phy = this.hy;
    const hip: [number, number] = [Math.round(this.hx), Math.round(this.hy)];
    this.centerOffsetY = (hip[1] + 24) * HERO_SCALE;

    // Torso & head
    const headUp = (this.act === 'look' ? 0.55 * env : 0) + (this.act === 'lantern' ? 0.5 * env : 0);
    let lean =
      (this.dir > 0 ? 0.17 : 0.06) +
      0.1 * Math.sin(Math.PI * prog) * (moving ? 1 : 0) -
      0.4 * hit -
      (this.act === 'look' ? 0.12 * env : 0) +
      Math.sin(t * 1.1) * 0.01 +
      0.008 * wt -
      tr * 0.6 +
      0.5 * cr +
      Math.sin(t * 3.2) * 0.08 * dz;
    if (F) {
      lean =
        fmix(fa, fb, fwBlend, lean, (k) => k.lean) +
        (fb === null || fa === null ? 0 : Math.sin(t * 23) * 0.03 * (F.ph === 0 ? 1 : 0));
    }
    if (hb > 0) lean = lerp(lean, 0.04 + Math.sin(t * 9) * 0.03, hb);
    if (de > 0) lean += 0.32 * de + Math.sin(t * 31) * 0.015 * de;

    for (const l of legs) {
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

    const ax = Math.sin(lean);
    const ay = Math.cos(lean);
    const fx = Math.cos(lean);
    const fy = -Math.sin(lean);
    const T = (u: number, v: number): [number, number] => [hip[0] + ax * v + fx * u, hip[1] + ay * v + fy * u];
    const breath = Math.round(Math.sin(t * 2.1) * 0.9);
    const sh = T(0, 42);
    sh[1] += breath;
    const neck = T(2, 44);
    neck[1] += breath;
    const headRot = rot(3, 13, headUp * 0.6);
    const hc: [number, number] = [
      Math.round(neck[0] + headRot[0] - tr * 6 + Math.sin(t * 3.2 + 1) * 3 * dz),
      Math.round(neck[1] + headRot[1]),
    ];
    const TP = (u: number, v: number): [number, number] => {
      const [x, y] = T(u, v);
      const [rx, ry] = rot(x - hip[0], y - hip[1], -tr);
      return [hip[0] + rx, hip[1] + ry];
    };
    const pa = -lean - tr;
    const phi = headUp * 0.6;
    const HP = (u: number, v: number): [number, number] => {
      const [x, y] = rot(u, v, phi);
      return [hc[0] + x, hc[1] + y];
    };

    // Lantern pole & pendulum
    this.sp.pole.step(clamp(-this.vx * 0.035, -9, 9), clamp(-this.vy * 0.02, -6, 6), 130, 9, dt);
    const poleE = TP(10, 104);
    poleE[0] += this.sp.pole.x;
    poleE[1] += this.sp.pole.y;
    const p0 = TP(-23, 22);
    const p1 = TP(-40, 62);
    const p2Base = TP(-30, 106);
    const p2: [number, number] = [p2Base[0] + this.sp.pole.x * 0.5, p2Base[1] + this.sp.pole.y * 0.5];
    const pv: [number, number] = [poleE[0] + 3, poleE[1] - 2];
    const lLen = 15;
    const ln = this.lan;
    const pva: [number, number] = [pv[0] + c.rootX / HERO_SCALE, pv[1] - c.rootY / HERO_SCALE];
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
    this.lantern.x = lc[0] * HERO_SCALE;
    this.lantern.y = lc[1] * HERO_SCALE;

    // Arms
    const sn: [number, number] = [sh[0] + 2, sh[1] - 3];
    const sf: [number, number] = [sh[0] - 3, sh[1] - 2];
    const ph = moving ? Math.sin(Math.PI * prog) : 0;
    const sg = this.sw === 0 ? 1 : -1;
    let tN: [number, number] = [
      sn[0] + 7 + 12 * ph * sg * this.dir,
      sn[1] - 37 + 5 * Math.abs(ph),
    ];
    let tF: [number, number] = [
      sf[0] + 7 - 12 * ph * sg * this.dir,
      sf[1] - 37 + 5 * Math.abs(ph),
    ];
    if (!moving) {
      tN = [sn[0] + 9, sn[1] - 31];
      tF = [sf[0] + 10, sf[1] - 33];
    }
    if (this.act === 'lantern') {
      tN = [lerp(tN[0], lc[0] - 10, env), lerp(tN[1], lc[1] - 12, env)];
    }
    if (load > 0) {
      const w = Math.abs(tr) / 0.45;
      tN = [
        sn[0] + 7 + 5 * w * Math.sign(tr),
        sn[1] - 24 + 16 * w + Math.sin(t * 17) * 1.5 * w,
      ];
      tF = [
        sf[0] + 9 + 5 * w * Math.sign(tr),
        sf[1] - 26 + 18 * w - Math.sin(t * 17) * 1.5 * w,
      ];
    }
    if (load > 0 && wob > 0.3) {
      const f = Math.sin(t * 13) * 3 * wob;
      tN[1] += 8 * (wob - 0.3) + f;
      tF[1] += 12 * (wob - 0.3) - f;
      tN[0] += 6 * wob * Math.sign(-tr);
      tF[0] += 9 * wob * Math.sign(-tr);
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
      tN = [lerp(tN[0], sn[0] + 22, de), lerp(tN[1], sn[1] - 14, de)];
      tF = [lerp(tF[0], sf[0] + 18, de), lerp(tF[1], sf[1] - 18, de)];
    }
    tN[0] -= 8 * hit;
    tN[1] += 24 * hit;
    tF[0] -= 10 * hit;
    tF[1] += 20 * hit;

    let cpos: [number, number] | null = null;
    let cang = 0;
    if (pk && pk.crate) {
      const p = pk.p;
      const g: [number, number] = [(pk.cx ?? 0) / HERO_SCALE + 4, (pk.cy ?? 0) / HERO_SCALE + 9];
      const chest: [number, number] = [hip[0] + 19, hip[1] + 31];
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
        cang = lerp(-0.1, pa, q);
      } else {
        const q = smoothstep01((p - 0.88) / 0.12);
        cpos = [lerp(over[0], slot[0], q), lerp(over[1], slot[1], q)];
        cang = pa;
      }
      const wgt = p < 0.2 ? smoothstep01(p / 0.2) : p < 0.8 ? 1 : 1 - smoothstep01((p - 0.8) / 0.18);
      tN = [lerp(tN[0], cpos[0] + 5, wgt), lerp(tN[1], cpos[1] + 3, wgt)];
      tF = [lerp(tF[0], cpos[0] - 5, wgt), lerp(tF[1], cpos[1] - 1, wgt)];
    } else if (pk) {
      const wgt = Math.sin(Math.PI * clamp(pk.p, 0, 1));
      tN = [lerp(tN[0], hip[0] + 30, wgt), lerp(tN[1], hip[1] - 4, wgt)];
      tF = [lerp(tF[0], hip[0] + 24, wgt), lerp(tF[1], hip[1] - 8, wgt)];
    }

    this.sp.hN.step(tN[0], tN[1], 240, 28, dt);
    this.sp.hF.step(tF[0], tF[1], 240, 28, dt);
    const hN = reach(sn[0], sn[1], this.sp.hN.x, this.sp.hN.y, 50);
    const hF = reach(sf[0], sf[1], this.sp.hF.x, this.sp.hF.y, 50);

    // Cloak & hood springs
    const kn = legs[0].k[0] > legs[1].k[0] ? legs[0].k : legs[1].k;
    this.sp.hem.step(
      Math.max(0, kn[0] - (hip[0] + 12)) * 0.5 * (1 - fw),
      Math.max(0, kn[1] - (hip[1] - 28)) * 0.3 * (1 - fw),
      220,
      18,
      dt,
    );
    this.sp.hemB.step(
      -Math.max(0, kn[0] - (hip[0] + 12)) * 0.25 * (1 - fw) - this.vx * 0.02,
      Math.sin(t * 1.7) * 0.8,
      160,
      14,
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
      -6 - 4 * Math.sin(Math.PI * prog) * (moving ? 1 : 0) - headUp * 8,
      27 - (moving ? 2 : 0) - headUp * 6,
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
      dz <= 0.01 &&
      Math.abs(tr) < 0.04 &&
      (preferLowRate || load === 0);
    if (isCalmIdle) {
      this.idleFrameToggle = !this.idleFrameToggle;
      if (this.idleFrameToggle) return;
    } else {
      this.idleFrameToggle = false;
    }

    // =============== 1-BIT RASTER PASS ===============
    buf.fill(0);
    idb.fill(0);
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

    // Back cape
    poly(
      [
        T(-10, 42),
        T(-17, 27),
        T(-18, 8),
        hm(-26, -45, cp.x, cp.y),
        hm(-22, -41, cp.x * 0.95, cp.y),
        hm(-18, -51, cp.x * 0.9, cp.y),
        hm(-12, -44, cp.x * 0.7, cp.y * 0.7),
        hm(-8, -42, cp.x * 0.5, cp.y * 0.6),
        hm(-1, -33),
        T(-1, 14),
        T(-2, 40),
      ],
      0.38,
    );
    line(...T(-9, 32), ...hm(-21, -44, cp.x, cp.y), 0.05);
    line(...T(-8, 18), ...hm(-12, -46, cp.x * 0.7, cp.y * 0.8), 0.05);

    // Legs (far first)
    for (const i of [1, 0]) {
      const l = legs[i];
      const far = i === 1;
      drawLeg(
        far ? [hip[0] - 2, hip[1] + 1] : hip,
        [Math.round(l.k[0]), Math.round(l.k[1])],
        [Math.round(l.e[0]), Math.round(l.e[1])],
        [Math.round(l.toe[0]), Math.round(l.toe[1])],
        l.pitch,
        far,
      );
    }

    // Carried crates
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
            pa + (((i * 37) % 7) - 3) * 0.012,
            o.sz,
            Math.max(0.4, 0.95 - col * 0.14 - 0.3 * (1 - (qs[i] ?? 1))),
            qs[i] ?? 1,
          );
        }
      }
      if (n > 0) {
        const top = Math.min(
          100,
          layout.reduce((m, o) => Math.max(m, o.v + 9 * o.sz), 0),
        );
        line(...TP(-6, 44), ...TP(-37, top), 0.95, 1.6);
        line(...TP(-5, 24), ...TP(-37, 22), 0.95, 1.6);
      }
    }

    // Backpack, bedroll & mug
    {
      const pkPos = TP(-17, 28);
      poly(roundedRect(...TP(-27, 20), 9, 15, 3.5, pa), 0.55);
      poly(roundedRect(pkPos[0], pkPos[1], 27, 37, 8, pa), 0.38);
      line(...TP(-9, 12), ...TP(-9, 42), 0.95, 2.2);
      line(...TP(-25, 12), ...TP(-25, 42), 0.95, 2.2);
      poly(roundedRect(...TP(-17, 43), 29, 11, 4, pa), 0.74);
      line(...TP(-30, 39), ...TP(-4, 39), 0.05, 1.2);
      for (const u of [-9, -25]) {
        const q = TP(u, 36);
        poly(roundedRect(q[0], q[1], 4.5, 4.5, 0.8, pa), 0.95);
        circ(q[0], q[1], 0.9, 0.05, { flat: 1, noid: 1 });
      }
      poly(roundedRect(...TP(-17, 17), 17, 12, 3, pa), 0.74);
      line(...TP(-23, 19), ...TP(-11, 19), 0.05);
      circ(...TP(-17, 20.5), 1.3, 0.05, { flat: 1, noid: 1 });

      const rc = TP(-16, 53);
      circ(rc[0], rc[1], 9.5, 0.95, { flat: 1 });
      let px = rc[0];
      let py = rc[1];
      for (let a = 0; a < 13; a += 0.35) {
        const r = 1 + a * 0.55;
        const nx = rc[0] + Math.cos(a + lean) * r;
        const ny = rc[1] + Math.sin(a + lean) * r;
        line(px, py, nx, ny, 0.05);
        px = nx;
        py = ny;
      }
      for (const s of [-1, 1]) {
        line(...TP(-16 + s * 6, 44), ...TP(-16 + s * 6, 62), 0.05, 1.6);
      }
      const cu = TP(-29, 6);
      cap(cu[0], cu[1], cu[0], cu[1] - 6, 3.6, 3.2, 0.74);
      line(cu[0] - 3, cu[1] + 1, cu[0] + 3, cu[1] + 1, 0.05);
    }

    // Lantern pole
    {
      let prev = p0;
      for (let i = 1; i <= 14; i++) {
        const q = bezier(p0, p1, p2, poleE, i / 14);
        cap(prev[0], prev[1], q[0], q[1], 2, 2, 0.95, { grp: 'pole', flat: 1 });
        prev = q;
      }
      for (let i = 0; i < 3; i++) {
        const q = bezier(p0, p1, p2, poleE, 0.08 + i * 0.04);
        circ(q[0], q[1], 2.6, 0.05, { flat: 1, noid: 1 });
      }
      for (const f of [0.45, 0.7]) {
        const q = bezier(p0, p1, p2, poleE, f);
        circ(q[0], q[1], 1, 0.05, { flat: 1, noid: 1 });
      }
      circ(poleE[0], poleE[1], 2.8, 0.95, { flat: 1 });
      line(poleE[0] - 2, poleE[1] - 2, pv[0], pv[1], 0.05, 1.2);
    }

    // Front cloak & belt
    const hemB = hm(-19, -31, this.sp.hemB.x, this.sp.hemB.y);
    const hemF = hm(16, -32, this.sp.hem.x, this.sp.hem.y);
    const hemP: [number, number][] = [0.16, 0.3, 0.44, 0.58, 0.72, 0.86].map((f, i) => [
      lerp(hemB[0], hemF[0], f),
      lerp(hemB[1], hemF[1], f) - 4 * Math.sin(Math.PI * f) + (i % 2 ? 3.5 : 0),
    ]);
    poly(
      [
        T(-12, 41),
        T(-14, 26),
        T(-11, 9),
        hemB,
        ...hemP,
        hemF,
        T(12, 9),
        T(13, 26),
        T(9, 41),
        T(2, 44),
      ],
      0.95,
      { grp: 'robe' },
    );
    poly(
      [T(-12, 41), T(-14, 26), T(-11, 9), hemB, hemP[0], hemP[1], T(-5, 12), T(-7, 26), T(-6, 40)],
      0.72,
      { grp: 'robe' },
    );
    line(...T(-4, 9), ...hemP[1], 0.05);
    line(...T(3, 9), ...hemP[3], 0.05);
    line(...T(8, 10), ...hemP[5], 0.05);
    line(...T(6, 38), ...T(8, 24), 0.05);
    line(...T(1, 42), ...T(3, 13), 0.05);
    poly([T(-12, 10), T(13, 10), T(13, 5), T(-12, 5)], 0.05);
    poly(roundedRect(...T(8, 7.5), 6, 6.5, 1, -lean), 0.95);
    poly(roundedRect(...T(8, 7.5), 3, 3.5, 0.5, -lean), 0.05, { noid: 1 });
    poly(roundedRect(...T(-3, 0), 8, 9, 2, -lean), 0.55);
    line(...T(-7, 2.5), ...T(1, 2.5), 0.05);
    circ(...T(-3, 2.5), 1, 0.95, { flat: 1, noid: 1 });
    line(...T(3, 40), ...T(-12, 14), 0.05, 2);

    if (cpos && pk) {
      drawCrateSprite(
        cpos[0],
        cpos[1],
        cang,
        pk.sz || 1,
        0.95 - 0.3 * (1 - (pk.q ?? 1)),
        pk.q ?? 1,
      );
    }

    // Arms (far then near)
    const arms: [[number, number], [number, number], number, number, string][] = [
      [sf, hF, 0.52, 0.74, 'armF'],
      [sn, hN, 0.74, 0.95, 'armN'],
    ];
    for (const [s0, h0, b, hb, g] of arms) {
      const r = solveIK(s0[0], s0[1], h0[0], h0[1], 27, 26, 'down');
      cap(s0[0], s0[1], r.k[0], r.k[1], 7, 6, b, { grp: g });
      cap(r.k[0], r.k[1], h0[0], h0[1], 6.5, 5, b, { grp: g });
      const ux = h0[0] - r.k[0];
      const uy = h0[1] - r.k[1];
      const ud = Math.hypot(ux, uy) || 1;
      const mx = h0[0] - (ux / ud) * 5;
      const my = h0[1] - (uy / ud) * 5;
      const nx = -uy / ud;
      const ny = ux / ud;
      line(mx - nx * 5.5, my - ny * 5.5, mx + nx * 5.5, my + ny * 5.5, 0.05, 1.4);
      line(r.k[0] - 3, r.k[1] + 4, r.k[0] + 3, r.k[1] - 4, 0.05);
      circ(h0[0], h0[1], 4, hb, { flat: 1 });
      line(
        h0[0] + (ux / ud) * 1.5 - nx * 2,
        h0[1] + (uy / ud) * 1.5 - ny * 2,
        h0[0] + (ux / ud) * 3 + nx * 1,
        h0[1] + (uy / ud) * 3 + ny * 1,
        0.05,
      );
    }

    // Shoulder mantle
    ell(sh[0] + 2, sh[1] + 3, 14, 7, 0.95, { rot: -lean * 0.6 });
    line(sh[0] - 8, sh[1] + 2, sh[0] + 4, sh[1] - 3, 0.05);
    line(sh[0] - 3, sh[1] + 5, sh[0] + 8, sh[1] + 1, 0.05);

    // Hood & eyes
    {
      const tp: [number, number] = [
        Math.round(hc[0] + this.sp.tip.x),
        Math.round(hc[1] + this.sp.tip.y),
      ];
      poly(
        [
          HP(-14, -13),
          HP(-16, 2),
          HP(-12, 13),
          tp,
          HP(3, 18),
          HP(11, 11),
          HP(14, 0),
          HP(13, -9),
          HP(7, -15),
          HP(-3, -16),
        ],
        0.95,
        { grp: 'hood' },
      );
      poly(
        [
          HP(-14, -13),
          HP(-16, 2),
          HP(-12, 13),
          tp,
          HP(-2, 17),
          HP(-6, 8),
          HP(-8, -4),
          HP(-6, -14),
        ],
        0.72,
        { grp: 'hood' },
      );
      line(...HP(-9, 12), tp[0], tp[1] - 1, 0.05);
      line(...HP(-14, -2), ...HP(-8, 10), 0.05);
      line(...HP(-11, -10), ...HP(-6, 5), 0.05);
      line(...HP(-3, -15), ...HP(5, -13), 0.05);
      poly(
        [HP(1, -12), HP(-1, -3), HP(0.5, 7), HP(5, 13), HP(11, 12), HP(15, 4), HP(15, -8), HP(11, -13)],
        0,
      );

      const eyeAnchor = HP(8.5, 2.5);
      const e = xfp(eyeAnchor[0] * HERO_SCALE, eyeAnchor[1] * HERO_SCALE);
      const ex = Math.round(e[0]);
      const ey = Math.round(e[1]);
      const look = this.act ? Math.round(env * 1) : 0;

      if (fw > 0.3 || dz > 0.25 || c.pain) {
        for (const o of [-5, 3]) {
          for (const [dx, dy] of [
            [0, 0],
            [2, 0],
            [1, 1],
            [0, 2],
            [2, 2],
          ]) {
            wr(ex + o + dx - 1, ey + dy - 1, 1);
          }
        }
      } else if (this.blinkT <= 0) {
        for (const o of [-5, 3]) {
          for (let dy = -1; dy <= 1; dy++) {
            wr(ex + o, ey + look + dy, 1);
            wr(ex + o + 1, ey + look + dy, 1);
          }
        }
      } else {
        for (const o of [-5, 3]) {
          wr(ex + o, ey, 1);
          wr(ex + o + 1, ey, 1);
        }
      }
    }

    // Hanging lantern
    {
      const a = ln.th;
      const p = (u: number, v: number): [number, number] => [
        lc[0] + Math.cos(a) * u - Math.sin(a) * v,
        lc[1] + Math.sin(a) * u + Math.cos(a) * v,
      ];
      line(pv[0], pv[1], ...p(0, 9), 0.05);
      circ(lc[0], lc[1], 8, 1, { flat: 1 });
      for (const q of [-4.5, 0, 4.5]) line(...p(q, -7), ...p(q * 0.7, 7), 0.05);
      line(...p(-8, 0), ...p(8, 0), 0.05);
      poly([p(-6.5, 7), p(6.5, 7), p(3, 11), p(-3, 11)], 0.05);
      poly(roundedRect(...p(0, -8.5), 10, 3, 1, a), 0.05);
      const g = p(0, 12.5);
      circ(g[0], g[1], 2.2, 0.05, { flat: 1 });
      circ(g[0], g[1], 1, 0.95, { flat: 1, noid: 1 });
    }

    // Dizzy stars
    if (dz > 0.05) {
      for (let i = 0; i < 3; i++) {
        const a = t * 6 + i * 2.094;
        const x = hc[0] + Math.cos(a) * 16;
        const y = hc[1] + 21 + Math.sin(a) * 4;
        if (Math.sin(a) > -0.2 || i === 0) {
          circ(x, y, 1.7, 1, { flat: 1 });
          line(x - 3, y, x + 3, y, 1, 1);
          line(x, y - 3, x, y + 3, 1, 1);
        }
      }
    }

    ink();
    xf = null;

    // 3-pass silhouette outline: 2px black then 1px white
    for (let pass = 0; pass < 3; pass++) {
      const ov = pass < 2 ? 0 : 255;
      for (let i = 0; i < HERO_W * HERO_H; i++) alphaSnap[i] = buf[i * 4 + 3];
      for (let y = 0; y < HERO_H; y++) {
        for (let x = 0; x < HERO_W; x++) {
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

    this.hasRendered = true;
    this.tex.needsUpdate = true;
  }

  public dispose(): void {
    this.tex.dispose();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
}

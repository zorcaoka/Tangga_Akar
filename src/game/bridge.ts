import * as THREE from 'three';
import {
  GAP_LOG_OFFSET,
  STEP_H,
  gapNear,
  gapRange,
  getLayoutSalt,
  polar,
  stepAngle,
} from './constants';
import type { WorldMaterials } from './materials';

// Keadaan satu balok akar: s = indeks tangga awal balok (bergeser naik tiap dorongan),
// from/t = animasi dorongan (t 0..1).
export interface BridgeLog {
  s: number;
  from: number;
  t: number;
}

interface BridgeView {
  group: THREE.Group;
  boxes: THREE.Mesh[];
}

// Menampilkan balok akar yang bisa digeser untuk menjembatani jurang. Mesh dibuat hanya untuk jurang
// di dekat pemain dan dibuang bila jauh.
export class RootBridges {
  private readonly scene: THREE.Scene;
  private readonly geo = new THREE.BoxGeometry(2.7, 0.52, 0.92);
  private readonly mat: THREE.Material;
  private readonly views = new Map<number, BridgeView>();
  private readonly tmp = new THREE.Vector3();
  private lastSalt = -1; // per-run layout: chasm lengths change between runs

  constructor(scene: THREE.Scene, materials: WorldMaterials) {
    this.scene = scene;
    this.mat = materials.bark;
  }

  public update(playerIdx: number, logs: Map<number, BridgeLog>): void {
    if (getLayoutSalt() !== this.lastSalt) {
      this.lastSalt = getLayoutSalt();
      for (const v of this.views.values()) this.scene.remove(v.group);
      this.views.clear();
    }
    const wanted = new Set<number>();
    for (let d = -30; d <= 45; d += 6) {
      const n = gapNear(playerIdx + d);
      if (n >= 0) wanted.add(n);
    }
    for (const n of wanted) {
      if (!this.views.has(n)) this.create(n);
    }
    for (const [n, v] of this.views) {
      if (!wanted.has(n)) {
        this.scene.remove(v.group);
        this.views.delete(n);
        continue;
      }
      const r = gapRange(n);
      if (!r) continue;
      const [g, len] = r;
      const log = logs.get(n) ?? { s: g - len, from: g - len, t: 1 };
      const e = log.t >= 1 ? 1 : log.t * log.t * (3 - 2 * log.t);
      const s = log.from + (log.s - log.from) * e;
      // Selama belum pas, balok berada di sisi luar jalur; saat mencapai jurang ia turun ke jalur.
      const aligned = log.s >= g;
      const off = aligned ? GAP_LOG_OFFSET * (1 - e) : GAP_LOG_OFFSET;
      for (let i = 0; i < v.boxes.length; i++) {
        const k = s + i;
        const kk = Math.floor(k);
        const frac = k - kk;
        const a0 = stepAngle(kk);
        const a1 = stepAngle(kk + 1);
        const y = ((kk + 1) * STEP_H) * (1 - frac) + ((kk + 2) * STEP_H) * frac - 0.26;
        polar(3.25 + off, a0 + (a1 - a0) * frac, y, this.tmp);
        const b = v.boxes[i];
        b.position.copy(this.tmp);
        b.rotation.y = -(a0 + (a1 - a0) * frac);
      }
    }
  }

  private create(n: number): void {
    const r = gapRange(n);
    if (!r) return;
    const group = new THREE.Group();
    const boxes: THREE.Mesh[] = [];
    for (let i = 0; i < r[1]; i++) {
      const m = new THREE.Mesh(this.geo, this.mat);
      m.frustumCulled = false;
      group.add(m);
      boxes.push(m);
    }
    this.scene.add(group);
    this.views.set(n, { group, boxes });
  }

  public dispose(): void {
    for (const v of this.views.values()) this.scene.remove(v.group);
    this.views.clear();
    this.geo.dispose();
  }
}

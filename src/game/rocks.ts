import * as THREE from 'three';
import {
  ORE_SPECS,
  PATH_R,
  ROCK_MATERIALS,
  STEP_H,
  oreIndexAt,
  oreKind,
  rockIndexAt,
  rockTier,
  stepAngle,
  trunkRadius,
} from './constants';
import type { GameSimulation } from './simulation';
import { isReducedMotion } from './prefs';

interface RockView {
  group: THREE.Group;
  kind: 'rock' | 'ore';
  n: number;
  base: THREE.Vector3;
  full: number;
  ang: number;
}

const DEBRIS_N = 18;

// Tampilan batu penghalang, simpul tambang di dinding pohon, palu, dan serpihan. Mesh dibuat hanya
// untuk yang dekat pemain. Tanpa alokasi per frame kecuali saat kejadian (batu/simpul muncul).
export class RockField {
  private readonly scene: THREE.Scene;
  private readonly views = new Map<string, RockView>();
  private readonly rockGeo = new THREE.IcosahedronGeometry(0.62, 1);
  private readonly crystalGeo = new THREE.ConeGeometry(0.14, 0.62, 4);
  private readonly lumpGeo = new THREE.IcosahedronGeometry(0.2, 0);
  private readonly rockMats: THREE.MeshStandardMaterial[];
  private readonly crystalMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private readonly chipMat = new THREE.MeshBasicMaterial({ color: 0xe6e2d8, depthTest: false });
  private readonly goldMat = new THREE.MeshBasicMaterial({ color: 0xf2d27a });
  private readonly nodeBaseMat = new THREE.MeshStandardMaterial({ color: 0x3a3632, emissive: 0x1a1816, roughness: 1, flatShading: true });
  private readonly hammer = new THREE.Group();
  private readonly hammerPivot = new THREE.Group();
  private readonly hammerMat = new THREE.MeshStandardMaterial({ color: 0xb08a5a, emissive: 0x6a4a2a, roughness: 0.8 });
  private readonly headMat = new THREE.MeshStandardMaterial({ color: 0xe6e6ea, emissive: 0x909096, roughness: 0.4, metalness: 0.3 });
  private readonly debris: THREE.Mesh[] = [];
  private readonly debrisVel: THREE.Vector3[] = [];
  private readonly debrisLife: number[] = [];
  private lastIdx = -9999;
  private lastSeq = 0;
  private swingT = 99;
  private swingTarget = new THREE.Vector3();
  private swingAng = 0;
  private swingRock = true;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.rockMats = ROCK_MATERIALS.map(
      (m) => new THREE.MeshStandardMaterial({ color: m.shade, emissive: m.shade, emissiveIntensity: 0.85, roughness: 0.95, flatShading: true }),
    );
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.95, 0.1), this.hammerMat);
    handle.position.y = 0.45;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.26), this.headMat);
    head.position.y = 0.95;
    this.hammerPivot.add(handle, head);
    this.hammer.add(this.hammerPivot);
    this.hammer.visible = false;
    scene.add(this.hammer);
    for (let i = 0; i < DEBRIS_N; i++) {
      const m = new THREE.Mesh(this.lumpGeo, this.rockMats[0]);
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 50; // serpihan tampil di depan badan hero
      scene.add(m);
      this.debris.push(m);
      this.debrisVel.push(new THREE.Vector3());
      this.debrisLife.push(0);
    }
  }

  private get reduce(): boolean {
    return isReducedMotion();
  }

  // Posisi dunia di atas target (batu/simpul) untuk penanda jumlah pukulan.
  public labelPos(kind: 'rock' | 'ore', n: number, out: THREE.Vector3): boolean {
    const v = this.views.get(`${kind === 'rock' ? 'r' : 'o'}${n}`);
    if (!v) return false;
    out.copy(v.base);
    out.y += kind === 'rock' ? 1.25 : 0.95;
    return true;
  }

  private build(kind: 'rock' | 'ore', n: number): RockView {
    const group = new THREE.Group();
    const base = new THREE.Vector3();
    let k: number;
    let full = 1;
    if (kind === 'rock') {
      const tier = rockTier(n);
      full = ROCK_MATERIALS[tier].hp;
      const mat = this.rockMats[tier];
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(this.rockGeo, mat);
        m.scale.set(1.9 - i * 0.3, 1.35 + i * 0.15, 1.6 - i * 0.1);
        m.position.set((i - 1) * 0.5, 0.22 + (i === 1 ? 0.28 : 0), (i - 1) * 0.12);
        m.rotation.set(i * 1.3, i * 2.1, 0);
        m.frustumCulled = false;
        group.add(m);
      }
      k = rockStepOf(n);
      const a = stepAngle(k);
      base.set(PATH_R * Math.cos(a), (k + 1) * STEP_H, PATH_R * Math.sin(a));
      group.rotation.y = -a;
    } else {
      const kd = oreKind(n);
      full = ORE_SPECS[kd].hp;
      k = oreStepOf(n);
      const a = stepAngle(k);
      const y = (k + 1) * STEP_H + 0.85;
      const r = trunkRadius(y) + 0.3;
      base.set(r * Math.cos(a), y, r * Math.sin(a));
      group.rotation.y = -a;
      const bed = new THREE.Mesh(this.rockGeo, this.nodeBaseMat);
      bed.scale.set(0.9, 1.1, 1.2);
      group.scale.setScalar(1.0);
      bed.frustumCulled = false;
      group.add(bed);
      const mat = kd === 'gold' ? this.goldMat : this.crystalMat;
      for (let i = 0; i < 4; i++) {
        const m = kd === 'gold' ? new THREE.Mesh(this.lumpGeo, mat) : new THREE.Mesh(this.crystalGeo, mat);
        m.position.set(0.28 + (i % 2) * 0.05, (i - 1.5) * 0.17, (i % 3 - 1) * 0.16);
        m.rotation.set(0.3 * i, 0.5 * i, kd === 'gold' ? 0.4 * i : -1.2 + 0.2 * i);
        if (kd === 'gold') m.scale.setScalar(1.1 + 0.2 * (i % 2));
        m.frustumCulled = false;
        group.add(m);
      }
    }
    group.position.copy(base);
    this.scene.add(group);
    return { group, kind, n, base, full, ang: stepAngle(k) };
  }

  public update(dt: number, sim: GameSimulation): void {
    const idx = sim.idx;
    if (idx !== this.lastIdx) {
      this.lastIdx = idx;
      const want = new Set<string>();
      for (let k = Math.max(0, idx - 12); k <= idx + 36; k++) {
        const rn = rockIndexAt(k);
        if (rn >= 0 && !sim.rocksDone.has(rn)) want.add(`r${rn}`);
        const on = oreIndexAt(k);
        if (on >= 0 && !sim.oresMined.has(on)) want.add(`o${on}`);
      }
      for (const key of want) {
        if (!this.views.has(key)) {
          const n = Number(key.slice(1));
          this.views.set(key, this.build(key[0] === 'r' ? 'rock' : 'ore', n));
        }
      }
      for (const [key, v] of this.views) {
        if (!want.has(key)) this.remove(key, v);
      }
    }

    // Peristiwa klik baru dari simulasi.
    const hit = sim.lastHit;
    if (hit.seq !== this.lastSeq) {
      this.lastSeq = hit.seq;
      const v = this.views.get(`${hit.kind === 'rock' ? 'r' : 'o'}${hit.n}`);
      if (v) {
        this.swingT = 0;
        this.swingRock = hit.kind === 'rock';
        this.swingTarget.copy(v.base);
        this.swingAng = v.ang;
        const mat = hit.kind === 'rock' ? this.rockMats[rockTier(hit.n)] : null;
        const ore = hit.kind === 'ore' ? oreKind(hit.n) : null;
        // Tiap pukulan melontarkan beberapa serpihan kecil; pecah total = semburan penuh.
        this.burst(v, mat, ore, hit.broke ? DEBRIS_N : this.reduce ? 2 : 5, !hit.broke);
      }
    }
    // Batu/simpul yang sudah hancur dihapus (saat run diulang, dibangun lagi lewat idx berubah).
    for (const [key, v] of this.views) {
      const done = v.kind === 'rock' ? sim.rocksDone.has(v.n) : sim.oresMined.has(v.n);
      if (done) this.remove(key, v);
      else {
        const left = (v.kind === 'rock' ? sim.rockHp.get(v.n) : sim.oreHp.get(v.n)) ?? v.full;
        const f = Math.max(0.12, left / v.full);
        const sc = v.kind === 'rock' ? 0.55 + 0.45 * f : 0.7 + 0.3 * f;
        v.group.scale.setScalar(sc);
        // Getar singkat tepat setelah kena palu.
        const recent = hit.n === v.n && (hit.kind === 'rock') === (v.kind === 'rock') && hit.t < 0.14 && !this.reduce;
        const sh = recent ? Math.sin(hit.t * 90) * 0.05 * (1 - hit.t / 0.14) : 0;
        v.group.position.set(v.base.x + sh, v.base.y, v.base.z + sh);
      }
    }
    // Reset mendadak (run baru): jika sim.rocksDone kosong tapi view kosong, update idx lama menjaga; paksa bangun ulang.
    if (sim.rocksDone.size === 0 && sim.oresMined.size === 0 && this.views.size === 0) this.lastIdx = -9999;

    this.updateHammer(dt);
    this.updateDebris(dt);
  }

  private updateHammer(dt: number): void {
    if (this.swingT >= 0.3) {
      this.hammer.visible = false;
      return;
    }
    this.swingT += dt;
    const t = Math.min(1, this.swingT / 0.3);
    // naik 0 -> 0.45 (ayun ke belakang), turun cepat 0.45 -> 0.7 (menghantam), pulih.
    const ang = t < 0.45 ? 0.9 - (t / 0.45) * 0.0 : t < 0.7 ? 0.9 - ((t - 0.45) / 0.25) * 2.1 : -1.2 + ((t - 0.7) / 0.3) * 0.4;
    this.hammer.visible = true;
    this.hammer.position.copy(this.swingTarget);
    this.hammer.position.y += this.swingRock ? 0.25 : 0;
    this.hammer.rotation.y = this.swingRock ? -this.swingAng : -this.swingAng + Math.PI / 2;
    this.hammerPivot.position.set(0, 0, 0.75);
    this.hammerPivot.rotation.x = ang;
  }

  private burst(v: RockView, mat: THREE.Material | null, ore: 'crystal' | 'gold' | null, count: number, small: boolean): void {
    // Serpihan kecil memakai warna terang agar terbaca di latar gelap (1-bit).
    const m = small && !ore ? this.chipMat : mat ?? (ore === 'gold' ? this.goldMat : this.crystalMat);
    let used = 0;
    for (let i = 0; i < this.debris.length && used < count; i++) {
      const d = this.debris[i];
      if (this.debrisLife[i] > 0) continue;
      d.material = m;
      d.position.copy(v.base);
      d.position.y += small ? 0.95 : 0.4;
      // Arah ke pemain: batu = turun tangga (tangen), tambang = keluar dari batang (radial).
      const tx = v.kind === 'rock' ? -Math.sin(v.ang) : Math.cos(v.ang);
      const tz = v.kind === 'rock' ? Math.cos(v.ang) : Math.sin(v.ang);
      if (small) {
        d.position.x -= tx * 0.5;
        d.position.z -= tz * 0.5;
      }
      d.scale.setScalar(small ? 0.45 + Math.random() * 0.45 : 0.5 + Math.random() * 0.7);
      d.visible = true;
      this.debrisLife[i] = this.reduce ? 0.3 : small ? 0.6 : 0.9;
      this.debrisVel[i].set((Math.random() - 0.5) * 3, 1.8 + Math.random() * 2.2, (Math.random() - 0.5) * 3);
      if (small) {
        // Ke arah menjauhi pemain (ke atas-depan batu) agar tidak tertutup badan hero, dan lebih tinggi.
        this.debrisVel[i].x -= tx * 2.6;
        this.debrisVel[i].z -= tz * 2.6;
        this.debrisVel[i].y += 1.6;
      }
      used++;
    }
  }

  private updateDebris(dt: number): void {
    for (let i = 0; i < this.debris.length; i++) {
      if (this.debrisLife[i] <= 0) continue;
      this.debrisLife[i] -= dt;
      const d = this.debris[i];
      if (this.debrisLife[i] <= 0) {
        d.visible = false;
        continue;
      }
      this.debrisVel[i].y -= 9 * dt;
      d.position.x += this.debrisVel[i].x * dt;
      d.position.y += this.debrisVel[i].y * dt;
      d.position.z += this.debrisVel[i].z * dt;
      d.rotation.x += 6 * dt;
    }
  }

  private remove(key: string, v: RockView): void {
    this.scene.remove(v.group);
    this.views.delete(key);
  }

  public dispose(): void {
    for (const v of this.views.values()) this.scene.remove(v.group);
    this.views.clear();
    this.scene.remove(this.hammer);
    for (const d of this.debris) this.scene.remove(d);
    this.rockGeo.dispose();
    this.crystalGeo.dispose();
    this.lumpGeo.dispose();
    for (const m of this.rockMats) m.dispose();
    this.crystalMat.dispose();
    this.goldMat.dispose();
    this.chipMat.dispose();
    this.nodeBaseMat.dispose();
    this.hammerMat.dispose();
    this.headMat.dispose();
  }
}

import { oreStep, rockStep } from './constants';
const rockStepOf = (n: number): number => rockStep(n) ?? 0;
const oreStepOf = (n: number): number => oreStep(n) ?? 0;

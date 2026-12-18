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
const PUFF_N = 14;

// Tekstur procedural kecil untuk efek benturan (bintang kilat, cincin kejut, kepulan debu).
function fxTexture(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 64): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (g) draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  return t;
}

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
  private readonly starTex = fxTexture((g, n) => {
    const c = n / 2;
    g.fillStyle = '#fff';
    g.beginPath();
    const spikes = 9;
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * Math.PI * 2 + 0.2;
      const r = i % 2 === 0 ? c * (0.62 + ((i * 37) % 5) * 0.09) : c * 0.2;
      g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  });
  private readonly ringTex = fxTexture((g, n) => {
    g.strokeStyle = '#fff';
    g.lineWidth = n * 0.07;
    g.beginPath();
    g.arc(n / 2, n / 2, n * 0.43, 0, Math.PI * 2);
    g.stroke();
  });
  // Kepulan debu: isi terang + tepi hitam agar terbaca di latar gelap maupun salju/lava putih.
  private readonly puffTex = fxTexture((g, n) => {
    g.fillStyle = '#000';
    g.beginPath();
    g.arc(n / 2, n / 2, n * 0.48, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(n / 2, n / 2, n * 0.38, 0, Math.PI * 2);
    g.fill();
  }, 32);
  // Bara: berlian putih bertepi hitam.
  private readonly emberTex = fxTexture((g, n) => {
    const c = n / 2;
    for (const [col, r] of [['#000', 0.5], ['#fff', 0.3]] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(c, c - n * r);
      g.lineTo(c + n * r * 0.6, c);
      g.lineTo(c, c + n * r);
      g.lineTo(c - n * r * 0.6, c);
      g.closePath();
      g.fill();
    }
  }, 16);
  private readonly starMat = new THREE.SpriteMaterial({ map: this.starTex, depthTest: false, transparent: true });
  private readonly ringMat = new THREE.SpriteMaterial({ map: this.ringTex, depthTest: false, transparent: true });
  private readonly puffMat = new THREE.SpriteMaterial({ map: this.puffTex, color: 0xd8d4cc, depthWrite: false, transparent: true, alphaTest: 0.5 });
  private readonly emberMat = new THREE.SpriteMaterial({ map: this.emberTex, depthTest: false, transparent: true, alphaTest: 0.5 });
  private readonly embers: THREE.Sprite[] = [];
  private readonly emberVel: THREE.Vector3[] = [];
  private readonly emberLife: number[] = [];
  private readonly star = new THREE.Sprite(this.starMat);
  private readonly ring = new THREE.Sprite(this.ringMat);
  private readonly puffs: THREE.Sprite[] = [];
  private readonly puffVel: THREE.Vector3[] = [];
  private readonly puffLife: number[] = [];
  private readonly puffMax: number[] = [];
  private readonly puffSize: number[] = [];
  private readonly debrisGrav: number[] = [];
  private readonly debrisFloor: number[] = []; // tinggi lantai untuk memantul (-Infinity = tanpa)
  // Kilau kristal: bintang 4 sudut yang berdenyut di sekitar simpul tambang (beda dari ledakan batu).
  private readonly twinkleTex = fxTexture((g, n) => {
    const c = n / 2;
    // bintang 4 sudut: hitam (tepi) lalu putih di dalamnya
    for (const [tip, inner, col] of [[c, n * 0.16, '#000'], [c - 3, n * 0.08, '#fff']] as const) {
      g.fillStyle = col;
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 - Math.PI / 2;
        const r = k % 2 === 0 ? tip : inner;
        g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
    }
  }, 32);
  private readonly twinkleMat = new THREE.SpriteMaterial({ map: this.twinkleTex, depthTest: false, transparent: true, alphaTest: 0.5 });
  private readonly twinkles: THREE.Sprite[] = [];
  private readonly twinkleT: number[] = [];
  private readonly twinkleDur: number[] = [];
  private readonly twinkleSize: number[] = [];
  private fxT = 99; // waktu sejak benturan terakhir (efek kilat)
  private fxBig = false;
  private lastIdx = -9999;
  private lastSalt = -1; // per-run layout: rebuild every view when the run's layout changes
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
      this.debrisGrav.push(9);
      this.debrisFloor.push(-Infinity);
    }
    for (let i = 0; i < 7; i++) {
      const sp = new THREE.Sprite(this.twinkleMat);
      sp.visible = false;
      sp.frustumCulled = false;
      sp.renderOrder = 62;
      scene.add(sp);
      this.twinkles.push(sp);
      this.twinkleT.push(99);
      this.twinkleDur.push(1);
      this.twinkleSize.push(1);
    }
    for (const sp of [this.star, this.ring]) {
      sp.visible = false;
      sp.renderOrder = 60;
      sp.frustumCulled = false;
      scene.add(sp);
    }
    for (let i = 0; i < PUFF_N; i++) {
      const sp = new THREE.Sprite(this.puffMat);
      sp.visible = false;
      sp.frustumCulled = false;
      sp.renderOrder = 49;
      scene.add(sp);
      this.puffs.push(sp);
      this.puffVel.push(new THREE.Vector3());
      this.puffLife.push(0);
      this.puffMax.push(1);
      this.puffSize.push(1);
    }
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(this.emberMat);
      sp.visible = false;
      sp.frustumCulled = false;
      sp.renderOrder = 61;
      scene.add(sp);
      this.embers.push(sp);
      this.emberVel.push(new THREE.Vector3());
      this.emberLife.push(0);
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
    if (getLayoutSalt() !== this.lastSalt) {
      this.lastSalt = getLayoutSalt();
      for (const [key, v] of this.views) this.remove(key, v);
      this.lastIdx = -9999;
    }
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
        this.impact(v, hit.broke);
        if (ore) this.sparkle(v, hit.broke ? this.twinkles.length : 1);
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
        // Squash: tertekan ke bawah dan melebar sesaat setelah dihantam, lalu memantul kembali.
        const hitMe = hit.n === v.n && (hit.kind === 'rock') === (v.kind === 'rock');
        const q = hitMe && hit.t < 0.18 && !this.reduce ? 1 - hit.t / 0.18 : 0;
        const k = q * q * Math.cos(hit.t * 26);
        v.group.scale.set(sc * (1 + 0.14 * k), sc * (1 - 0.2 * k), sc * (1 + 0.14 * k));
        // Getar singkat tepat setelah kena palu.
        const recent = hit.n === v.n && (hit.kind === 'rock') === (v.kind === 'rock') && hit.t < 0.14 && !this.reduce;
        const sh = recent ? Math.sin(hit.t * 90) * 0.05 * (1 - hit.t / 0.14) : 0;
        v.group.position.set(v.base.x + sh, v.base.y, v.base.z + sh);
      }
    }
    // Reset mendadak (run baru): jika sim.rocksDone empty tapi view empty, update idx lama menjaga; paksa bangun ulang.
    if (sim.rocksDone.size === 0 && sim.oresMined.size === 0 && this.views.size === 0) this.lastIdx = -9999;

    this.updateHammer(dt);
    this.updateDebris(dt);
    this.updateImpact(dt);
  }

  // Titik benturan: sisi batu yang menghadap pemain (batu) / muka simpul (tambang).
  private impact(v: RockView, big: boolean): void {
    const tx = v.kind === 'rock' ? -Math.sin(v.ang) : Math.cos(v.ang);
    const tz = v.kind === 'rock' ? Math.cos(v.ang) : Math.sin(v.ang);
    const px = v.base.x - (v.kind === 'rock' ? tx * 0.55 : -tx * 0.25);
    const pz = v.base.z - (v.kind === 'rock' ? tz * 0.55 : -tz * 0.25);
    const py = v.base.y + (v.kind === 'rock' ? 0.75 : 0.1);
    this.fxT = 0;
    this.fxBig = big;
    this.star.position.set(px, py, pz);
    this.ring.position.set(px, py, pz);
    this.star.material.rotation = Math.random() * Math.PI;
    const n = big ? 8 : this.reduce ? 0 : 2;
    for (let j = 0; j < n; j++) {
      const a = (j / Math.max(1, n)) * Math.PI * 2 + Math.random() * 0.6;
      const sp = big ? 1.1 + Math.random() * 0.9 : 0.6;
      this.spawnPuff(px, (big ? v.base.y + 0.15 : py) + Math.random() * 0.2, pz, Math.cos(a) * sp, (big ? 0.35 : 0.6) + Math.random() * 0.4, Math.sin(a) * sp, (big ? 0.7 : 0.35) + Math.random() * 0.25, big ? 1 : 0.5);
    }
  }

  private sparkle(v: RockView, n: number): void {
    const rx = Math.cos(v.ang);
    const rz = Math.sin(v.ang);
    for (let j = 0, i = 0; i < this.twinkles.length && j < n; i++) {
      if (n < this.twinkles.length && this.twinkleT[i] < this.twinkleDur[i]) continue;
      const sp = this.twinkles[i];
      const a = Math.random() * Math.PI * 2;
      const r = n === 1 ? 0.25 : 0.35 + Math.random() * 0.75;
      // tersebar di bidang muka simpul (tegak lurus arah radial)
      sp.position.set(v.base.x + rx * 0.35 - rz * Math.cos(a) * r, v.base.y + Math.sin(a) * r * 0.9, v.base.z + rz * 0.35 + rx * Math.cos(a) * r);
      this.twinkleT[i] = -j * 0.05; // muncul bergiliran
      this.twinkleDur[i] = (this.reduce ? 0.25 : 0.45) + Math.random() * 0.3;
      this.twinkleSize[i] = n === 1 ? 0.45 : 0.4 + Math.random() * 0.45;
      sp.visible = false;
      j++;
    }
  }

  private spawnPuff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    for (let i = 0; i < PUFF_N; i++) {
      if (this.puffLife[i] > 0) continue;
      this.puffs[i].position.set(x, y, z);
      this.puffVel[i].set(vx, vy, vz);
      this.puffLife[i] = life;
      this.puffMax[i] = life;
      this.puffSize[i] = size;
      this.puffs[i].visible = true;
      return;
    }
  }

  // Debu menyembur di kaki pemain (mendarat setelah jatuh, tiap tangga saat terguling). power 0..1.
  public dustAt(p: THREE.Vector3, power: number): void {
    const n = Math.round((this.reduce ? 2 : 3) + power * 5);
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + Math.random() * 0.5;
      const sp = 0.8 + power * 1.6 + Math.random() * 0.5;
      this.spawnPuff(p.x, p.y + 0.12, p.z, Math.cos(a) * sp, 0.15 + Math.random() * 0.35, Math.sin(a) * sp, 0.45 + power * 0.4 + Math.random() * 0.2, 0.55 + power * 0.6);
    }
    if (power > 0.6) {
      // kerikil kecil terpental dari pijakan
      let used = 0;
      for (let i = 0; i < this.debris.length && used < 5; i++) {
        if (this.debrisLife[i] > 0) continue;
        const d = this.debris[i];
        d.material = this.chipMat;
        d.position.set(p.x, p.y + 0.15, p.z);
        d.scale.setScalar(0.3 + Math.random() * 0.3);
        d.visible = true;
        this.debrisLife[i] = 0.5;
        this.debrisGrav[i] = 9;
        this.debrisFloor[i] = -Infinity;
        this.debrisVel[i].set((Math.random() - 0.5) * 3.5, 2 + Math.random() * 1.5, (Math.random() - 0.5) * 3.5);
        used++;
      }
    }
  }

  // Bara api memercik naik dari badan pemain saat terkena lava.
  public embersAt(p: THREE.Vector3): void {
    const n = this.reduce ? 5 : this.embers.length;
    for (let i = 0; i < n; i++) {
      const e = this.embers[i];
      e.position.set(p.x + (Math.random() - 0.5) * 1.4, p.y + 0.3 + Math.random() * 1.6, p.z + (Math.random() - 0.5) * 1.4);
      const s = 0.26 + Math.random() * 0.22;
      e.scale.set(s, s * 1.4, 1);
      e.visible = true;
      this.emberLife[i] = 0.8 + Math.random() * 0.7;
      this.emberVel[i].set((Math.random() - 0.5) * 3.2, 2.2 + Math.random() * 3, (Math.random() - 0.5) * 3.2);
    }
  }

  private updateImpact(dt: number): void {
    for (let i = 0; i < this.twinkles.length; i++) {
      if (this.twinkleT[i] >= this.twinkleDur[i]) continue;
      this.twinkleT[i] += dt;
      const sp = this.twinkles[i];
      const u = this.twinkleT[i] / this.twinkleDur[i];
      if (u < 0 || u >= 1) {
        sp.visible = false;
        continue;
      }
      // mekar cepat, berkedip sekali, lalu menciut
      const pulse = Math.sin(u * Math.PI) * (this.reduce ? 1 : 0.8 + 0.2 * Math.cos(u * 18));
      const s = this.twinkleSize[i] * pulse;
      sp.scale.set(s, s, 1);
      sp.visible = s > 0.02;
    }
    if (this.fxT < 99) this.fxT += dt;
    // Kilat bintang: 2-3 frame penuh lalu menciut (impact frame). Reduce-motion: kecil & tanpa cincin.
    const flashDur = this.fxBig ? 0.13 : 0.075;
    if (this.fxT < flashDur) {
      const u = this.fxT / flashDur;
      const base = this.fxBig ? 1.9 : 0.95;
      const s = (this.reduce ? 0.6 : 1) * base * (u < 0.35 ? 1 : 1 - (u - 0.35) / 0.65 * 0.85);
      this.star.scale.set(s, s, 1);
      this.star.visible = true;
    } else this.star.visible = false;
    const ringDur = 0.26;
    if (this.fxBig && !this.reduce && this.fxT < ringDur) {
      const u = this.fxT / ringDur;
      const s = 0.7 + 2.4 * (1 - (1 - u) * (1 - u));
      this.ring.scale.set(s, s, 1);
      this.ringMat.opacity = 1 - u * u;
      this.ring.visible = true;
    } else this.ring.visible = false;
    for (let i = 0; i < this.embers.length; i++) {
      if (this.emberLife[i] <= 0) continue;
      this.emberLife[i] -= dt;
      const e = this.embers[i];
      if (this.emberLife[i] <= 0) {
        e.visible = false;
        continue;
      }
      // naik terbawa panas sambil bergoyang
      this.emberVel[i].y += 1.5 * dt;
      this.emberVel[i].x += Math.sin(this.emberLife[i] * 17 + i) * 6 * dt;
      e.position.addScaledVector(this.emberVel[i], dt);
      if (this.emberLife[i] < 0.2) e.scale.multiplyScalar(0.9);
    }
    for (let i = 0; i < PUFF_N; i++) {
      if (this.puffLife[i] <= 0) continue;
      this.puffLife[i] -= dt;
      const sp = this.puffs[i];
      if (this.puffLife[i] <= 0) {
        sp.visible = false;
        continue;
      }
      const u = 1 - this.puffLife[i] / this.puffMax[i];
      const damp = Math.exp(-dt * 4);
      this.puffVel[i].x *= damp;
      this.puffVel[i].z *= damp;
      this.puffVel[i].y = this.puffVel[i].y * damp + 0.25 * dt;
      sp.position.addScaledVector(this.puffVel[i], dt);
      const tail = u > 0.7 ? (1 - u) / 0.3 : 1; // kepulan menipis di akhir
      const s = (0.55 + u * 1.1) * this.puffSize[i] * tail;
      sp.scale.set(s, s, 1);
    }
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
      this.debrisFloor[i] = small || this.reduce ? -Infinity : v.base.y - 0.15;
      d.position.y += small ? 0.95 : 0.4;
      // Arah ke pemain: batu = turun tangga (tangen), tambang = keluar dari batang (radial).
      const tx = v.kind === 'rock' ? -Math.sin(v.ang) : Math.cos(v.ang);
      const tz = v.kind === 'rock' ? Math.cos(v.ang) : Math.sin(v.ang);
      if (small) {
        d.position.x -= tx * 0.5;
        d.position.z -= tz * 0.5;
      }
      d.scale.setScalar(small ? 0.45 + Math.random() * 0.45 : 0.6 + Math.random() * 0.8);
      d.visible = true;
      this.debrisLife[i] = this.reduce ? 0.3 : small ? 0.6 : 1.3;
      this.debrisGrav[i] = small ? 9 : 14;
      const spread = small ? 3 : 5;
      this.debrisVel[i].set((Math.random() - 0.5) * spread, (small ? 1.8 : 3) + Math.random() * 2.2, (Math.random() - 0.5) * spread);
      if (!small) {
        // bongkah besar terlempar menjauhi pemain agar tidak menutupi badan hero
        this.debrisVel[i].x -= tx * 1.8;
        this.debrisVel[i].z -= tz * 1.8;
      } else {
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
      this.debrisVel[i].y -= this.debrisGrav[i] * dt;
      d.position.x += this.debrisVel[i].x * dt;
      d.position.y += this.debrisVel[i].y * dt;
      d.position.z += this.debrisVel[i].z * dt;
      if (d.position.y < this.debrisFloor[i] && this.debrisVel[i].y < 0) {
        // pantul di anak tangga: kehilangan tenaga, bergulir lalu diam
        d.position.y = this.debrisFloor[i];
        this.debrisVel[i].y *= -0.42;
        this.debrisVel[i].x *= 0.6;
        this.debrisVel[i].z *= 0.6;
        if (this.debrisVel[i].y < 0.6) this.debrisVel[i].y = 0;
      }
      d.rotation.x += 6 * dt * Math.min(1, Math.abs(this.debrisVel[i].x) + Math.abs(this.debrisVel[i].y));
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
    this.scene.remove(...this.twinkles);
    this.twinkleMat.dispose();
    this.twinkleTex.dispose();
    this.scene.remove(this.star, this.ring, ...this.puffs, ...this.embers);
    for (const m of [this.starMat, this.ringMat, this.puffMat, this.emberMat]) m.dispose();
    for (const t of [this.starTex, this.ringTex, this.puffTex, this.emberTex]) t.dispose();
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

import { getLayoutSalt, oreStep, rockStep } from './constants';
const rockStepOf = (n: number): number => rockStep(n) ?? 0;
const oreStepOf = (n: number): number => oreStep(n) ?? 0;

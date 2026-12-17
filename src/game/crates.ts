import * as THREE from 'three';
import {
  CRATE_BASE_SIZE,
  CRATE_DEBRIS_GRAVITY,
  CRATE_DEBRIS_MAX_LIFE,
  CRATE_DEBRIS_MIN_LIFE,
  CRATE_DEBRIS_POOL_SIZE,
  CRATE_TIERS,
  RARITY_ITEMS,
  SPT,
  STATION_INTERVAL,
  TAU,
  hash3,
  isGapStep,
  isRockStep,
  pickItemName,
  polar,
  rngFor,
  rollCrateSpecial,
  rollRarity,
  stairPosition,
  stepAngle,
} from './constants';
import type { SharedTextures } from './textures';
import type { CrateSpecialType, WorldCrate, WorldOilPickup } from './types';

interface StationExtra {
  group: THREE.Group | null;
  st: number | null;
}

interface DebrisParticle {
  active: boolean;
  k: number;
  x: number;
  y: number;
  z: number;
  baseY: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  size: number;
  sx: number;
  sy: number;
  sz: number;
  life: number;
  maxLife: number;
}

export class CrateManager {
  public readonly crates = new Map<number, WorldCrate>();
  public readonly taken = new Set<string>();
  public readonly oilPickups = new Map<number, WorldOilPickup>();
  // 0..1, diisi engine: botol minyak berpendar lebih kuat saat dunia gelap total.
  public oilBeacon = 0;
  public readonly takenOil = new Set<string>();

  private readonly extras = new Map<number, StationExtra>();
  private readonly scene: THREE.Scene;
  private readonly textures: SharedTextures;
  private readonly crateGeo: THREE.BoxGeometry;
  private readonly crackGeo: THREE.BufferGeometry;
  private readonly crackMat: THREE.LineBasicMaterial;
  private readonly crateMats: THREE.MeshStandardMaterial[];
  private readonly crateMatsDamaged: THREE.MeshStandardMaterial[];
  private readonly oilBodyGeo: THREE.CylinderGeometry;
  private readonly oilNeckGeo: THREE.CylinderGeometry;
  private readonly oilBandGeo: THREE.CylinderGeometry;
  private readonly oilBodyMat: THREE.MeshStandardMaterial;
  private readonly oilBandMat: THREE.MeshBasicMaterial;
  private readonly stationWoodMat: THREE.MeshStandardMaterial;
  private readonly stationSignMat: THREE.MeshStandardMaterial;
  private readonly stationLampMat: THREE.MeshBasicMaterial;
  private readonly debrisGeo: THREE.BoxGeometry;
  private readonly debrisMat: THREE.MeshBasicMaterial;
  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly debrisPool: DebrisParticle[];
  private readonly debrisColors = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xb4b4b4),
    new THREE.Color(0x7a7a7a),
  ] as const;
  private readonly dummyObj = new THREE.Object3D();
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly reducedMotionQuery: MediaQueryList | null =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  private debrisCursor = 0;
  private debrisHasActive = false;
  private debrisMatrixDirty = false;
  private debrisColorDirty = false;
  private readonly onLanded: () => void;

  constructor(scene: THREE.Scene, textures: SharedTextures, onLanded: () => void) {
    this.scene = scene;
    this.textures = textures;
    this.onLanded = onLanded;

    this.crateGeo = new THREE.BoxGeometry(CRATE_BASE_SIZE, CRATE_BASE_SIZE, CRATE_BASE_SIZE);
    // Garis retak peti FRAGILE (P14): zigzag di sisi atas dan keempat sisi samping, sedikit di luar permukaan.
    {
      const h = CRATE_BASE_SIZE / 2 + 0.004;
      const w = CRATE_BASE_SIZE * 0.34;
      const pts: number[] = [];
      const zig = (f: (a: number, b: number) => [number, number, number]) => {
        const path: [number, number][] = [[-w, 0.02], [-w * 0.45, -0.07], [-w * 0.1, 0.06], [w * 0.35, -0.05], [w, 0.04]];
        for (let i = 0; i < path.length - 1; i++) {
          pts.push(...f(path[i][0], path[i][1]), ...f(path[i + 1][0], path[i + 1][1]));
        }
      };
      zig((a, b) => [a, h, b]);
      zig((a, b) => [a, b, h]);
      zig((a, b) => [a, b, -h]);
      zig((a, b) => [h, b, a]);
      zig((a, b) => [-h, b, a]);
      this.crackGeo = new THREE.BufferGeometry();
      this.crackGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.crackMat = new THREE.LineBasicMaterial({ color: 0xffffff });
    }
    this.crateMats = CRATE_TIERS.map(
      (tier) =>
        new THREE.MeshStandardMaterial({
          map: textures.crate,
          roughness: 0.9,
          bumpMap: textures.crate,
          bumpScale: 1.2,
          color: tier.color,
        }),
    );
    this.crateMatsDamaged = CRATE_TIERS.map((tier, idx) => {
      const m = this.crateMats[idx].clone();
      m.color = new THREE.Color(tier.color).multiplyScalar(0.62);
      return m;
    });

    this.oilBodyGeo = new THREE.CylinderGeometry(0.12, 0.14, 0.28, 8);
    this.oilNeckGeo = new THREE.CylinderGeometry(0.055, 0.08, 0.1, 8);
    this.oilBandGeo = new THREE.CylinderGeometry(0.126, 0.126, 0.08, 8);
    this.oilBodyMat = new THREE.MeshStandardMaterial({
      color: 0xe8e8e8,
      emissive: 0x383838,
      roughness: 0.45,
      flatShading: true,
    });
    this.oilBandMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.stationWoodMat = new THREE.MeshStandardMaterial({
      color: 0xb9aa90,
      roughness: 0.9,
      map: textures.crate,
    });
    this.stationSignMat = new THREE.MeshStandardMaterial({
      map: textures.stationSign,
      roughness: 0.9,
    });
    this.stationLampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.debrisGeo = new THREE.BoxGeometry(1, 1, 1);
    this.debrisMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    this.debrisMesh = new THREE.InstancedMesh(
      this.debrisGeo,
      this.debrisMat,
      CRATE_DEBRIS_POOL_SIZE,
    );
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = false;
    this.debrisMesh.receiveShadow = false;

    this.debrisPool = Array.from({ length: CRATE_DEBRIS_POOL_SIZE }, (_, i) => {
      this.debrisMesh.setMatrixAt(i, this.zeroMat);
      this.debrisMesh.setColorAt(i, this.debrisColors[0]);
      return {
        active: false,
        k: 0,
        x: 0,
        y: 0,
        z: 0,
        baseY: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        size: 0.08,
        sx: 1,
        sy: 1,
        sz: 1,
        life: 0,
        maxLife: CRATE_DEBRIS_MAX_LIFE,
      };
    });
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) {
      this.debrisMesh.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.debrisMesh);
  }

  public addCrate(
    k: number,
    id: string | null,
    fallH = 0,
    tier = 1,
    q = 1,
    rar = 1,
    name: string = RARITY_ITEMS[0][0],
    special: CrateSpecialType | null = null,
  ): WorldCrate | null {
    if (
      k < 0 ||
      this.crates.has(k) ||
      this.oilPickups.has(k) ||
      k % STATION_INTERVAL === 0 ||
      isGapStep(k) ||
      isRockStep(k)
    ) {
      return null;
    }

    const spec = CRATE_TIERS[tier];
    const mat = (q < 0.9 ? this.crateMatsDamaged : this.crateMats)[tier];
    const mesh = new THREE.Mesh(this.crateGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const p = stairPosition(k);
    const restY = p.y + (CRATE_BASE_SIZE * spec.scale) / 2;
    mesh.scale.setScalar(spec.scale);
    mesh.position.set(p.x, restY + fallH, p.z);
    mesh.rotation.set(
      (hash3(k, 3, 1) - 0.5) * 0.14,
      -stepAngle(k) + (hash3(k, 1, 2) - 0.5) * 0.7,
      (hash3(k, 2, 3) - 0.5) * 0.14,
    );

    const crate: WorldCrate = {
      k,
      id,
      tier,
      q,
      rar,
      name,
      special,
      mesh,
      restY,
      baseX: p.x,
      baseZ: p.z,
      fall: fallH > 0,
      vy: 0,
      spin: (Math.random() - 0.5) * 5,
      glow: null,
      glow2: null,
      crack: null,
    };

    // P14: peti FRAGILE di tanah diberi garis retak putih yang berkedip pelan (geometri/material dibagi
    // antar peti dan tidak dibuang per peti).
    if (special === 'fragile') {
      const crack = new THREE.LineSegments(this.crackGeo, this.crackMat);
      mesh.add(crack);
      crate.crack = crack;
    }

    if (rar >= 2 || special) {
      const effRar = Math.max(rar, special ? 2 : 1);
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.textures.glow,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          transparent: true,
          opacity: 0.2 + 0.1 * effRar,
        }),
      );
      sp.scale.setScalar(1.5 + 0.8 * effRar);
      sp.position.y = 0.05;
      mesh.add(sp);
      crate.glow = sp;

      if (rar >= 4) {
        const sp2 = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.textures.glow,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false,
            transparent: true,
            opacity: 0.5,
          }),
        );
        sp2.scale.setScalar(0.9);
        mesh.add(sp2);
        crate.glow2 = sp2;
      }
    }

    this.scene.add(mesh);
    this.crates.set(k, crate);
    return crate;
  }

  public addOilPickup(k: number, id: string): WorldOilPickup | null {
    if (
      k < 4 ||
      k % STATION_INTERVAL === 0 ||
      this.crates.has(k) ||
      this.oilPickups.has(k) ||
      this.takenOil.has(id)
    ) {
      return null;
    }

    const g = new THREE.Group();
    const body = new THREE.Mesh(this.oilBodyGeo, this.oilBodyMat);
    body.castShadow = true;
    body.receiveShadow = true;
    body.position.y = 0.14;
    g.add(body);

    const band = new THREE.Mesh(this.oilBandGeo, this.oilBandMat);
    band.position.y = 0.16;
    g.add(band);

    const neck = new THREE.Mesh(this.oilNeckGeo, this.oilBandMat);
    neck.position.y = 0.31;
    g.add(neck);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.textures.glow,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        transparent: true,
        opacity: 0.45,
      }),
    );
    glow.scale.setScalar(1.55);
    glow.position.y = 0.22;
    g.add(glow);

    const p = stairPosition(k);
    const baseY = p.y + 0.04;
    g.position.set(p.x, baseY, p.z);
    this.scene.add(g);

    const item: WorldOilPickup = { k, id, mesh: g, baseY, glow };
    this.oilPickups.set(k, item);
    return item;
  }

  public removeOilPickup(item: WorldOilPickup): void {
    item.glow.material.dispose();
    this.scene.remove(item.mesh);
    this.oilPickups.delete(item.k);
  }

  public removeCrate(crate: WorldCrate): void {
    if (crate.glow) crate.glow.material.dispose();
    if (crate.glow2) crate.glow2.material.dispose();
    this.scene.remove(crate.mesh);
    this.crates.delete(crate.k);
  }

  public dropNear(
    k: number,
    item: { t: number; q: number; r: number; n: string; sp: CrateSpecialType | null },
    fallH: number,
  ): boolean {
    for (let r = 0; r < 10; r++) {
      for (const s of [1, -1]) {
        const kk = k + s * r;
        if (
          kk >= 0 &&
          kk % STATION_INTERVAL !== 0 &&
          !this.crates.has(kk) &&
          !this.oilPickups.has(kk) &&
          this.addCrate(kk, null, fallH, item.t, item.q, item.r, item.n, item.sp)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  public update(dt: number, elapsed: number, playerIdx: number): void {
    for (const c of this.crates.values()) {
      if (c.glow) {
        const effRar = Math.max(c.rar, c.special ? 2 : 1);
        const pulse = 0.75 + 0.25 * Math.sin(elapsed * (2 + effRar * 0.6) + c.k * 1.7);
        const baseScale = 1.5 + 0.8 * effRar;
        c.glow.material.opacity = (0.2 + 0.1 * effRar) * pulse;
        c.glow.scale.setScalar(baseScale * (0.9 + 0.15 * pulse));
        if (c.glow2) {
          c.glow2.material.opacity = 0.35 + 0.3 * Math.sin(elapsed * 5 + c.k);
          c.glow2.scale.setScalar(0.8 + 0.25 * Math.sin(elapsed * 7 + c.k));
        }
      }

      if (c.crack) c.crack.visible = !c.fall && Math.floor(elapsed * 1.6 + c.k) % 2 === 0;

      if (!c.fall && c.special === 'vib') {
        c.mesh.position.x = c.baseX + Math.sin(elapsed * 28 + c.k) * 0.014;
        c.mesh.position.z = c.baseZ + Math.cos(elapsed * 25 + c.k) * 0.014;
      }

      if (c.fall) {
        c.vy += 14 * dt;
        c.mesh.position.y -= c.vy * dt;
        c.mesh.rotation.x += c.spin * dt;
        c.mesh.rotation.z += c.spin * 0.6 * dt;
        if (c.mesh.position.y <= c.restY) {
          c.mesh.position.y = c.restY;
          c.fall = false;
          c.mesh.rotation.x = (Math.random() - 0.5) * 0.12;
          c.mesh.rotation.z = (Math.random() - 0.5) * 0.12;
          this.spawnLandingDebris(c);
          if (Math.abs(c.k - playerIdx) < 7) {
            this.onLanded();
          }
        }
      }
    }

    for (const oil of this.oilPickups.values()) {
      const bob = Math.sin(elapsed * 3.1 + oil.k) * 0.045;
      oil.mesh.position.y = oil.baseY + bob;
      oil.mesh.rotation.y = elapsed * 1.1 + oil.k;
      const pulse = 0.72 + 0.28 * Math.sin(elapsed * 4.2 + oil.k);
      oil.glow.material.opacity = 0.35 + 0.25 * pulse + 0.4 * this.oilBeacon;
      oil.glow.scale.setScalar(1.35 + 0.35 * pulse + 0.9 * this.oilBeacon);
    }

    this.updateDebris(dt);
  }

  private spawnLandingDebris(crate: WorldCrate): void {
    const count = crate.tier >= 2 ? 10 : crate.tier === 1 ? 8 : 6;
    const intensity = crate.tier >= 2 ? 1.3 : crate.tier === 1 ? 1.0 : 0.8;
    const reduced = Boolean(this.reducedMotionQuery?.matches);
    const velScale = reduced ? 0.35 : 1;
    const sizeScale = reduced ? 0.65 : 1;

    const spec = CRATE_TIERS[crate.tier] ?? CRATE_TIERS[0];
    const halfSize = CRATE_BASE_SIZE * spec.scale * 0.5;
    const stairY = crate.restY - halfSize;

    for (let j = 0; j < count; j++) {
      const slot = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % CRATE_DEBRIS_POOL_SIZE;
      const p = this.debrisPool[slot];

      const ang = (j / count) * TAU + (Math.random() - 0.5) * 0.55;
      const rOff = halfSize * (0.45 + Math.random() * 0.55);
      const isSplinter = (j & 1) === 1;

      p.active = true;
      p.k = crate.k;
      p.x = crate.mesh.position.x + Math.cos(ang) * rOff;
      p.z = crate.mesh.position.z + Math.sin(ang) * rOff;
      p.baseY = stairY + 0.025;
      p.y = p.baseY + Math.random() * 0.06;

      const radSpd = (1.15 + Math.random() * 1.45) * intensity * velScale;
      p.vx = Math.cos(ang) * radSpd;
      p.vz = Math.sin(ang) * radSpd;
      p.vy = (1.55 + Math.random() * 1.85) * intensity * velScale;

      p.rx = Math.random() * TAU;
      p.ry = Math.random() * TAU;
      p.rz = Math.random() * TAU;
      p.vrx = (Math.random() - 0.5) * 11 * velScale;
      p.vry = (Math.random() - 0.5) * 11 * velScale;

      p.sx = isSplinter ? 1.85 : 1.0;
      p.sy = isSplinter ? 0.42 : 0.88;
      p.sz = isSplinter ? 0.68 : 1.0;
      p.size =
        (isSplinter ? 0.07 + Math.random() * 0.04 : 0.085 + Math.random() * 0.045) *
        (0.85 + 0.25 * intensity) *
        sizeScale;

      p.maxLife =
        CRATE_DEBRIS_MIN_LIFE +
        Math.random() * (CRATE_DEBRIS_MAX_LIFE - CRATE_DEBRIS_MIN_LIFE);
      p.life = p.maxLife;

      this.dummyObj.position.set(p.x, p.y, p.z);
      this.dummyObj.rotation.set(p.rx, p.ry, p.rz);
      this.dummyObj.scale.set(p.size * p.sx, p.size * p.sy, p.size * p.sz);
      this.dummyObj.updateMatrix();
      this.debrisMesh.setMatrixAt(slot, this.dummyObj.matrix);
      this.debrisMesh.setColorAt(slot, this.debrisColors[j % this.debrisColors.length]);
    }

    this.debrisHasActive = true;
    this.debrisMatrixDirty = true;
    this.debrisColorDirty = true;
  }

  private updateDebris(dt: number): void {
    if (this.debrisHasActive) {
      let anyActive = false;
      for (let i = 0; i < CRATE_DEBRIS_POOL_SIZE; i++) {
        const p = this.debrisPool[i];
        if (!p.active) continue;
        if (dt > 0) {
          p.life -= dt;
          if (p.life <= 0) {
            p.active = false;
            this.debrisMesh.setMatrixAt(i, this.zeroMat);
            this.debrisMatrixDirty = true;
            continue;
          }
          p.vy -= CRATE_DEBRIS_GRAVITY * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          if (p.y < p.baseY) {
            p.y = p.baseY;
            p.vy = Math.abs(p.vy) * 0.22;
            p.vx *= 0.65;
            p.vz *= 0.65;
          }
          p.rx += p.vrx * dt;
          p.ry += p.vry * dt;

          const lifeFrac = p.life / p.maxLife;
          const shrink = lifeFrac > 0.35 ? 1 : lifeFrac / 0.35;
          this.dummyObj.position.set(p.x, p.y, p.z);
          this.dummyObj.rotation.set(p.rx, p.ry, p.rz);
          this.dummyObj.scale.set(
            p.size * p.sx * shrink,
            p.size * p.sy * shrink,
            p.size * p.sz * shrink,
          );
          this.dummyObj.updateMatrix();
          this.debrisMesh.setMatrixAt(i, this.dummyObj.matrix);
          this.debrisMatrixDirty = true;
        }
        anyActive = true;
      }
      this.debrisHasActive = anyActive;
    }

    if (this.debrisMatrixDirty) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
      this.debrisMatrixDirty = false;
    }
    if (this.debrisColorDirty && this.debrisMesh.instanceColor) {
      this.debrisMesh.instanceColor.needsUpdate = true;
      this.debrisColorDirty = false;
    }
  }

  private clearDebris(chunkIdx?: number): void {
    let anyChanged = false;
    let anyActive = false;
    for (let i = 0; i < CRATE_DEBRIS_POOL_SIZE; i++) {
      const p = this.debrisPool[i];
      if (!p.active) continue;
      if (chunkIdx === undefined || Math.floor(p.k / SPT) === chunkIdx) {
        p.active = false;
        this.debrisMesh.setMatrixAt(i, this.zeroMat);
        anyChanged = true;
      } else {
        anyActive = true;
      }
    }
    if (chunkIdx === undefined) {
      this.debrisCursor = 0;
      this.debrisHasActive = false;
      this.debrisMatrixDirty = false;
    } else {
      this.debrisHasActive = anyActive;
    }
    if (anyChanged) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private makeStation(k: number): THREE.Group {
    const g = new THREE.Group();
    const b = stairPosition(k);
    const a = stepAngle(k);

    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.07, 2.1, 6),
      this.stationWoodMat,
    );
    post.position.set(0, 1.05, 0);
    g.add(post);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.08), this.stationWoodMat);
    arm.position.set(-0.4, 2.0, 0);
    g.add(arm);

    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 0.05), this.stationSignMat);
    sign.position.set(-0.55, 1.7, 0);
    g.add(sign);

    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), this.stationLampMat);
    lan.position.set(-0.8, 1.88, 0);
    g.add(lan);

    for (const [x, y, z] of [
      [0.4, 0.19, 0],
      [0.4, 0.19, 0.45],
      [0.4, 0.57, 0.2],
    ]) {
      const c = new THREE.Mesh(this.crateGeo, this.crateMats[1]);
      c.scale.setScalar(1.1);
      c.position.set(x, y, z);
      c.rotation.y = (x + z) * 2;
      g.add(c);
    }

    const pos = polar(4.9, a, b.y);
    g.position.copy(pos);
    g.rotation.y = -a;
    return g;
  }

  public populateChunk(c: number): void {
    const rng = rngFor(c * 71 + 9);
    const ex: StationExtra = { group: null, st: null };
    const count = c === 0 ? 3 : 4;
    const list: number[] = [];
    for (let j = 0; j < count; j++) {
      list.push(c === 0 && j === 0 ? 3 : c * SPT + 3 + Math.floor(rng() * (SPT - 4)));
    }
    list.forEach((k, j) => {
      const id = `${c}:${j}`;
      const r = rng();
      const tier = r < 0.5 ? 0 : r < 0.82 ? 1 : 2;
      const ra = rollRarity(rng());
      const nm = pickItemName(ra, rng());
      const sp = rollCrateSpecial(k, rng());
      if (!this.taken.has(id)) {
        this.addCrate(k, id, 0, tier, 1, ra, nm, sp);
      }
    });

    // Spawn 1–2 lantern oil flasks per chunk starting near upper chunk 0 / chunk 1+
    const oilCount = c === 0 ? 1 : c >= 3 ? 2 : 1;
    for (let oi = 0; oi < oilCount; oi++) {
      const baseK = c === 0 ? 14 : c * SPT + 5 + oi * 10;
      const candidate = baseK + Math.floor(rng() * 5);
      const oilId = `oil:${c}:${oi}`;
      for (let off = 0; off < 6; off++) {
        const k = candidate + off;
        if (k % STATION_INTERVAL !== 0 && !this.crates.has(k) && !this.oilPickups.has(k)) {
          if (this.addOilPickup(k, oilId)) break;
        }
      }
    }

    const ks = Math.ceil((c * SPT + 1) / STATION_INTERVAL) * STATION_INTERVAL;
    if (ks < (c + 1) * SPT && ks > 0) {
      const g = this.makeStation(ks);
      this.scene.add(g);
      ex.group = g;
      ex.st = ks;
    }
    this.extras.set(c, ex);
  }

  public depopulateChunk(c: number): void {
    const ex = this.extras.get(c);
    if (ex?.group) {
      this.scene.remove(ex.group);
      ex.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.geometry !== this.crateGeo) {
          obj.geometry.dispose();
        }
      });
    }
    this.extras.delete(c);
    for (const cr of [...this.crates.values()]) {
      if (Math.floor(cr.k / SPT) === c) {
        this.removeCrate(cr);
      }
    }
    for (const oil of [...this.oilPickups.values()]) {
      if (Math.floor(oil.k / SPT) === c) {
        this.removeOilPickup(oil);
      }
    }
    this.clearDebris(c);
  }

  public clearAll(): void {
    this.taken.clear();
    this.takenOil.clear();
    for (const cr of [...this.crates.values()]) {
      this.removeCrate(cr);
    }
    for (const oil of [...this.oilPickups.values()]) {
      this.removeOilPickup(oil);
    }
    this.clearDebris();
  }

  public dispose(): void {
    for (const c of [...this.extras.keys()]) {
      this.depopulateChunk(c);
    }
    for (const cr of [...this.crates.values()]) {
      this.removeCrate(cr);
    }
    for (const oil of [...this.oilPickups.values()]) {
      this.removeOilPickup(oil);
    }
    this.clearDebris();
    this.scene.remove(this.debrisMesh);
    this.debrisMesh.dispose();
    this.debrisGeo.dispose();
    this.debrisMat.dispose();
    this.crateGeo.dispose();
    this.crackGeo.dispose();
    this.crackMat.dispose();
    this.oilBodyGeo.dispose();
    this.oilNeckGeo.dispose();
    this.oilBandGeo.dispose();
    this.oilBodyMat.dispose();
    this.oilBandMat.dispose();
    for (const m of this.crateMats) m.dispose();
    for (const m of this.crateMatsDamaged) m.dispose();
    this.stationWoodMat.dispose();
    this.stationSignMat.dispose();
    this.stationLampMat.dispose();
  }
}

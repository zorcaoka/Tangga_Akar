import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CHUNK_H,
  DT,
  SPT,
  STEP_H,
  TAU,
  WALL_R,
  hash3,
  polar,
  rngFor,
  stairHazardType,
  stepAngle,
  trunkRadius,
} from './constants';
import type { WorldMaterials } from './materials';
import type { FragileStone, StairHazardType } from './types';

export interface TowerWindow {
  group: THREE.Group;
  pane: THREE.Mesh;
  wh: [number, number];
  ang: number;
  wy: number;
}

export interface HazardStairEntry {
  mesh: THREE.Group;
  type: StairHazardType;
}

// Penanda checkpoint: tiang lentera putih terang (tidak terpengaruh cahaya) di tepi tangga pos.
const MARK_MAT = new THREE.MeshBasicMaterial({ color: 0xffffff });
function makeCheckpointMarker(k: number): THREE.Group {
  const a = stepAngle(k);
  const top = (k + 1) * STEP_H;
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.8, 0.1), MARK_MAT);
  post.position.y = 0.9;
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), MARK_MAT);
  lamp.position.y = 2.05;
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.04), MARK_MAT);
  flag.position.set(0.5, 1.45, 0);
  g.add(post, lamp, flag);
  g.position.copy(polar(5.0, a, top));
  g.rotation.y = -a;
  return g;
}

export interface ChunkData {
  chunkIndex: number;
  group: THREE.Group;
  windows: TowerWindow[];
  hazardMeshes: Map<number, HazardStairEntry>;
}

function taperTube(
  pts: THREE.Vector3[],
  r0: number,
  r1: number,
  seg = 28,
  rs = 6,
  wob = 0,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const frames = curve.computeFrenetFrames(seg, false);
  const len = curve.getLength();
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, p);
    const n = frames.normals[i];
    const b = frames.binormals[i];
    for (let j = 0; j <= rs; j++) {
      const v = (j / rs) * TAU;
      const r = (r0 + (r1 - r0) * t) * (1 + wob * (hash3(i, j, r0 * 9) - 0.5));
      const cx = -r * Math.cos(v);
      const cy = r * Math.sin(v);
      pos.push(p.x + cx * n.x + cy * b.x, p.y + cx * n.y + cy * b.y, p.z + cx * n.z + cy * b.z);
      uv.push((t * len) / 3, j / rs);
    }
  }

  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rs; j++) {
      const a = i * (rs + 1) + j;
      const b = a + rs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function rockBox(w: number, h: number, d: number, seed: number, amt = 0.08): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, 3, 2, 3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    const k = [Math.round(x * 50), Math.round(y * 50), Math.round(z * 50)];
    const ex = Math.abs(x) / (w / 2);
    const ey = Math.abs(y) / (h / 2);
    const ez = Math.abs(z) / (d / 2);
    const corner = Number(ex > 0.99) + Number(ey > 0.99) + Number(ez > 0.99);
    const s = amt * (corner >= 2 ? 1.6 : 0.6);
    x += (hash3(k[0], k[1], k[2] + seed) - 0.5) * s;
    y += (hash3(k[1], k[2], k[0] + seed) - 0.5) * s;
    z += (hash3(k[2], k[0], k[1] + seed) - 0.5) * s;
    if (corner >= 2) {
      x *= 0.94;
      z *= 0.94;
      y *= 0.92;
    }
    p.setXYZ(i, x, y, z);
  }
  const nonIndexed = g.toNonIndexed();
  g.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function mushroomGeo(r: number, h: number, seed: number): THREE.BufferGeometry {
  const cap = new THREE.SphereGeometry(r, 12, 6, 0, TAU, 0, Math.PI * 0.5);
  cap.scale(1, 0.55 + hash3(seed, 1, 2) * 0.25, 1);
  cap.translate(0, h, 0);

  const under = new THREE.CircleGeometry(r * 0.97, 12);
  under.rotateX(Math.PI / 2);
  under.translate(0, h + 0.002, 0);

  const stem = new THREE.CylinderGeometry(r * 0.22, r * 0.3, h, 6);
  stem.translate(0, h / 2, 0);

  const merged = mergeGeometries([cap, under, stem]);
  cap.dispose();
  under.dispose();
  stem.dispose();
  return merged;
}

function shroomCluster(
  list: THREE.BufferGeometry[],
  pos: THREE.Vector3,
  dir: THREE.Vector3,
  rng: () => number,
  count: number,
  scale = 1,
): void {
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const r = (0.07 + rng() * 0.16) * scale;
    const h = r * (1.2 + rng() * 1.6);
    const d = dir
      .clone()
      .multiplyScalar(0.7)
      .add(up)
      .add(new THREE.Vector3(rng() - 0.5, 0, rng() - 0.5).multiplyScalar(0.6))
      .normalize();
    const g = mushroomGeo(r, h, i + rng() * 9);
    const q = new THREE.Quaternion().setFromUnitVectors(up, d);
    const off = new THREE.Vector3(
      (rng() - 0.5) * 0.5,
      (rng() - 0.5) * 0.35,
      (rng() - 0.5) * 0.5,
    ).multiplyScalar(scale);
    g.applyMatrix4(new THREE.Matrix4().compose(pos.clone().add(off), q, new THREE.Vector3(1, 1, 1)));
    list.push(g);
  }
}

function mergeNormalized(geometries: THREE.BufferGeometry[], keepUv: boolean): THREE.BufferGeometry | null {
  if (!geometries.length) return null;
  const prepared = geometries.map((g) => {
    if (!keepUv) {
      g.deleteAttribute('uv');
      g.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2),
      );
    }
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    return out;
  });
  const merged = mergeGeometries(prepared);
  for (const g of prepared) g.dispose();
  return merged;
}

export class WorldManager {
  public readonly chunks = new Map<number, ChunkData>();
  private readonly scene: THREE.Scene;
  private readonly materials: WorldMaterials;
  private readonly onPopulate: (chunkIndex: number) => void;
  private readonly onDepopulate: (chunkIndex: number) => void;
  // Seed dan status batu rapuh milik simulasi. Dibaca saat chunk dibangun.
  public runSeed = 0;
  private fragile: Map<number, FragileStone> = new Map();

  // Pos yang sudah menjadi checkpoint. Penanda dibangun ulang saat chunk dibuat lagi.
  private checkpoints = new Set<number>();

  public setCheckpoint(k: number): void {
    this.checkpoints.add(k);
    const chunk = this.chunks.get(Math.floor(k / SPT));
    if (chunk) chunk.group.add(makeCheckpointMarker(k));
  }

  public clearCheckpoints(): void {
    this.checkpoints.clear();
  }

  public bindRun(seed: number, fragile: Map<number, FragileStone>): void {
    this.runSeed = seed;
    this.fragile = fragile;
  }

  constructor(
    scene: THREE.Scene,
    materials: WorldMaterials,
    onPopulate: (chunkIndex: number) => void,
    onDepopulate: (chunkIndex: number) => void,
  ) {
    this.scene = scene;
    this.materials = materials;
    this.onPopulate = onPopulate;
    this.onDepopulate = onDepopulate;
  }

  private buildChunk(c: number): ChunkData {
    const rng = rngFor(c * 31 + 5);
    const grp = new THREE.Group();
    const windows: TowerWindow[] = [];
    const hazardMeshes = new Map<number, HazardStairEntry>();
    const y0 = c * CHUNK_H;
    const y1 = y0 + CHUNK_H;
    const barkG: THREE.BufferGeometry[] = [];
    const darkG: THREE.BufferGeometry[] = [];
    const stoneG: THREE.BufferGeometry[] = [];
    const mossG: THREE.BufferGeometry[] = [];
    const shG: THREE.BufferGeometry[] = [];

    // Trunk twisted fibers
    const ns = 30;
    const ya = c === 0 ? -0.6 : y0 - 0.25;
    const yb = y1 + 0.25;
    const segs = 14;
    for (let k = 0; k < ns; k++) {
      const pts: THREE.Vector3[] = [];
      const ph0 = (k / ns) * TAU;
      const rad = 0.26 + hash3(k, 3, 1) * 0.2;
      for (let s = 0; s <= segs; s++) {
        const y = ya + ((yb - ya) * s) / segs;
        const ph = ph0 + y * 0.11 + 0.25 * Math.sin(y * 0.45 + k * 2.1);
        const r = trunkRadius(y) * (0.88 + 0.13 * Math.sin(k * 1.7 + y * 0.6));
        pts.push(polar(r, ph, y));
      }
      barkG.push(taperTube(pts, rad, rad, 36, 7, 0.25));
    }

    for (let k = 0; k < 14; k++) {
      const pts: THREE.Vector3[] = [];
      const ph0 = hash3(k, c, 9) * TAU;
      const rad = 0.07 + hash3(k, 5, c) * 0.07;
      for (let s = 0; s <= segs; s++) {
        const y = ya + ((yb - ya) * s) / segs;
        const ph = ph0 - y * 0.2 + 0.3 * Math.sin(y * 0.8 + k);
        pts.push(polar(trunkRadius(y) * 1.02 + 0.1, ph, y));
      }
      barkG.push(taperTube(pts, rad, rad, 40, 5));
    }

    {
      const prof: THREE.Vector2[] = [];
      for (let s = 0; s <= 12; s++) {
        const y = ya + ((yb - ya) * s) / 12;
        prof.push(new THREE.Vector2(trunkRadius(y) * 0.86, y));
      }
      darkG.push(new THREE.LatheGeometry(prof, 24));
    }

    // Spiral stone steps (including cracked and mossy hazard steps after 30)
    for (let i = c * SPT; i < (c + 1) * SPT; i++) {
      const a = stepAngle(i);
      const top = (i + 1) * STEP_H;
      const s = i * 13 + 7;
      const hType = stairHazardType(i, this.runSeed);
      const main = rockBox(3.0, 0.62, 1.0, s, 0.1);
      main.translate(3.25, top - 0.31, 0);
      const tail = rockBox(1.05, 0.5, 0.92, s + 3, 0.12);
      tail.translate(
        4.95 + hash3(s, 1, 1) * 0.15,
        top - 0.3 - hash3(s, 2, 2) * 0.06,
        (hash3(s, 3, 3) - 0.5) * 0.1,
      );
      const m = new THREE.Matrix4().makeRotationY(-a + (hash3(s, 4, 4) - 0.5) * 0.06);
      main.applyMatrix4(m);
      tail.applyMatrix4(m);

      const fs = hType === 'fragile' ? this.fragile.get(i) : undefined;
      if (fs?.collapsed) {
        // Batu sudah roboh dalam run ini: tinggal lubang.
        main.dispose();
        tail.dispose();
      } else if (hType) {
        const hg = new THREE.Group();
        const mergedStep = mergeGeometries([main, tail]);
        main.dispose();
        tail.dispose();
        const stMesh = new THREE.Mesh(
          mergedStep,
          fs && fs.hits >= 1 ? this.materials.crackStair : this.materials.stone,
        );
        stMesh.castShadow = true;
        stMesh.receiveShadow = true;
        hg.add(stMesh);

        if (hType === 'moss') {
          const capGeo = rockBox(2.7, 0.12, 0.92, s + 9, 0.05);
          capGeo.translate(3.3, top + 0.02, 0);
          capGeo.applyMatrix4(m);
          const capMesh = new THREE.Mesh(capGeo, this.materials.mossStair);
          capMesh.receiveShadow = true;
          hg.add(capMesh);
        }

        grp.add(hg);
        hazardMeshes.set(i, { mesh: hg, type: hType });
      } else {
        stoneG.push(main, tail);
      }

      if (this.checkpoints.has(i)) grp.add(makeCheckpointMarker(i));

      const nd = Math.floor(rng() * 4);
      for (let k = 0; k < nd; k++) {
        const len = 0.25 + rng() * 0.8;
        const cg = new THREE.ConeGeometry(0.04 + rng() * 0.05, len, 5);
        cg.rotateX(Math.PI);
        const p = polar(4.2 + rng() * 1.3, a + (rng() - 0.5) * DT * 0.8, top - 0.62 - len / 2);
        cg.translate(p.x, p.y, p.z);
        mossG.push(cg);
      }

      if (rng() < 0.42 && top > 1.2) {
        const da = (rng() - 0.5) * DT * 0.6;
        const tr = trunkRadius(top);
        const pts = [
          polar(tr * 0.85, a + da - 0.12, top + 1.3),
          polar(tr + 0.35, a + da - 0.05, top + 0.35),
          polar(3.1, a + da, top + 0.07),
          polar(4.4, a + da + 0.03, top + 0.07),
          polar(5.6, a + da + 0.05, top - 0.2),
          polar(5.75, a + da + 0.06, top - 1.3 - rng()),
        ];
        barkG.push(taperTube(pts, 0.16 + rng() * 0.06, 0.03, 40, 6, 0.2));
        if (rng() < 0.5) {
          const p = polar(4.6, a + da + 0.05, top + 0.05);
          shroomCluster(shG, p, p.clone().setY(0).normalize(), rng, 2 + ((rng() * 3) | 0), 0.7);
        }
      }

      if (rng() < 0.12) {
        const p = polar(trunkRadius(top) + 0.2, a, top + 0.05);
        shroomCluster(shG, p, p.clone().setY(0).normalize(), rng, 3 + ((rng() * 3) | 0), 0.8);
      }
    }

    // Trunk mushrooms
    for (let k = 0; k < 5; k++) {
      const y = y0 + rng() * CHUNK_H;
      const a = rng() * TAU;
      const r = trunkRadius(y) * 0.98;
      const p = polar(r, a, y);
      shroomCluster(shG, p, p.clone().setY(0).normalize(), rng, 3 + ((rng() * 4) | 0), 1);
    }

    // Base floor, giant roots, and scatter rocks for chunk 0
    if (c === 0) {
      const ground = new THREE.CircleGeometry(WALL_R, 48);
      ground.rotateX(-Math.PI / 2);
      ground.translate(0, -0.02, 0);
      mossG.push(ground);

      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * TAU + rng() * 0.3;
        const len = 5 + rng() * 7;
        const pts: THREE.Vector3[] = [];
        for (let s = 0; s <= 6; s++) {
          const t = s / 6;
          const r = 2.2 + t * len;
          const y = 1.6 * Math.pow(1 - t, 1.6) - 0.05 + Math.sin(t * 9 + k) * 0.12;
          pts.push(polar(r, a + Math.sin(t * 4 + k) * 0.25, y));
        }
        barkG.push(taperTube(pts, 0.55 + rng() * 0.3, 0.06, 40, 8, 0.3));
      }

      for (let k = 0; k < 60; k++) {
        const g = new THREE.IcosahedronGeometry(0.2 + rng() * 0.6, 0);
        g.scale(1, 0.55, 1);
        const p = polar(4 + rng() * 16, rng() * TAU, 0);
        g.translate(p.x, 0.05, p.z);
        stoneG.push(g);
      }

      for (let k = 0; k < 9; k++) {
        const p = polar(3.5 + rng() * 5, rng() * TAU, 0.05);
        shroomCluster(shG, p, new THREE.Vector3(0, 1, 0), rng, 3 + ((rng() * 5) | 0), 1.4);
      }
    }

    const barkM = mergeNormalized(barkG, true);
    if (barkM) {
      const bm = new THREE.Mesh(barkM, this.materials.bark);
      bm.castShadow = true;
      bm.receiveShadow = true;
      grp.add(bm);
    }

    const darkM = mergeNormalized(darkG, true);
    if (darkM) {
      const dm = new THREE.Mesh(darkM, this.materials.barkDark);
      dm.receiveShadow = true;
      grp.add(dm);
    }

    const stoneM = mergeNormalized(stoneG, true);
    if (stoneM) {
      const sm = new THREE.Mesh(stoneM, this.materials.stone);
      sm.castShadow = true;
      sm.receiveShadow = true;
      grp.add(sm);
    }

    const mossM = mergeNormalized(mossG, false);
    if (mossM) {
      const mm = new THREE.Mesh(mossM, this.materials.moss);
      mm.receiveShadow = true;
      grp.add(mm);
    }

    const shM = mergeNormalized(shG, false);
    if (shM) {
      const shm = new THREE.Mesh(shM, this.materials.shroom);
      shm.receiveShadow = true;
      grp.add(shm);
    }

    // Tower exterior wall + 2 arched moonlit windows
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(WALL_R, WALL_R, CHUNK_H + 0.02, 64, 1, true),
      this.materials.wall,
    );
    wall.position.y = y0 + CHUNK_H / 2;
    grp.add(wall);

    for (let k = 0; k < 2; k++) {
      const a = c * 1.7 + k * Math.PI + rng() * 0.6;
      const wy = y0 + 1.5 + rng() * 2;
      const w = 3.2;
      const h = 6;
      const sh = new THREE.Shape();
      sh.moveTo(-w / 2, 0);
      sh.lineTo(w / 2, 0);
      sh.lineTo(w / 2, h - w / 2);
      sh.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
      sh.lineTo(-w / 2, 0);

      const pane = new THREE.Mesh(new THREE.ShapeGeometry(sh, 16), this.materials.win);
      const uvA = pane.geometry.attributes.uv;
      const pA = pane.geometry.attributes.position;
      for (let i = 0; i < uvA.count; i++) {
        uvA.setXY(i, (pA.getX(i) + w / 2) / w, pA.getY(i) / h);
      }

      const fr = new THREE.Shape();
      const w2 = w / 2 + 0.32;
      fr.moveTo(-w2, -0.3);
      fr.lineTo(w2, -0.3);
      fr.lineTo(w2, h - w / 2);
      fr.absarc(0, h - w / 2, w2, 0, Math.PI, false);
      fr.lineTo(-w2, -0.3);
      fr.holes.push(sh);

      const frame = new THREE.Mesh(
        new THREE.ExtrudeGeometry(fr, { depth: 0.5, bevelEnabled: false, curveSegments: 16 }),
        this.materials.stone,
      );
      frame.position.z = -0.25;

      const wg = new THREE.Group();
      wg.add(pane, frame);
      const p = polar(WALL_R - 0.08, a, wy);
      wg.position.copy(p);
      wg.lookAt(0, wy, 0);
      grp.add(wg);
      windows.push({ group: wg, pane, wh: [w, h], ang: a, wy });
    }

    return { chunkIndex: c, group: grp, windows, hazardMeshes };
  }

  public getHazardMesh(stepIdx: number): HazardStairEntry | null {
    const c = Math.floor(stepIdx / SPT);
    const chunk = this.chunks.get(c);
    return chunk?.hazardMeshes.get(stepIdx) ?? null;
  }

  // Tampilan retak untuk batu rapuh yang sudah diinjak.
  public setHazardLook(stepIdx: number, cracked: boolean): void {
    const m = this.getHazardMesh(stepIdx)?.mesh.children[0];
    if (m instanceof THREE.Mesh) {
      m.material = cracked ? this.materials.crackStair : this.materials.stone;
    }
  }

  public ensureChunks(idx: number): void {
    const pc = Math.floor(idx / SPT);
    for (let c = Math.max(0, pc - 1); c <= pc + 2; c++) {
      if (!this.chunks.has(c)) {
        const chunk = this.buildChunk(c);
        this.chunks.set(c, chunk);
        this.scene.add(chunk.group);
        this.onPopulate(c);
      }
    }
    for (const [c, chunk] of this.chunks) {
      if (c < pc - 1 || c > pc + 2) {
        this.disposeChunk(chunk);
        this.chunks.delete(c);
        this.onDepopulate(c);
      }
    }
  }

  public reset(idx: number): void {
    for (const [c, chunk] of this.chunks) {
      this.disposeChunk(chunk);
      this.chunks.delete(c);
      this.onDepopulate(c);
    }
    this.ensureChunks(idx);
  }

  private disposeChunk(chunk: ChunkData): void {
    this.scene.remove(chunk.group);
    chunk.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
  }

  public dispose(): void {
    for (const chunk of this.chunks.values()) {
      this.disposeChunk(chunk);
    }
    this.chunks.clear();
  }
}

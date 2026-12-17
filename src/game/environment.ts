import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DT,
  SPT,
  STEP_H,
  TAU,
  clamp,
  PATH_R,
  getAltitudeTier,
  lerp,
  polar,
  rngFor,
  smoothrange,
  smoothstep01,
  stairPosition,
  stepAngle,
  RESCUE_ARM_THICK,
  RESCUE_HAND_SCALE,
  RESCUE_PALM_BEHIND,
  RESCUE_PALM_OFFSET,
  WALL_R,
  trunkRadius,
} from './constants';
import { CyclopsArm, type CyclopsHoldPose } from './cyclopsArm';
import type { WorldMaterials } from './materials';
import type { SharedTextures } from './textures';
import type { ChunkData, TowerWindow } from './world';

const CW = 192;
const CH = 384;

// Tangan Cyclops hanya kosmetik (tanpa tabrakan dan tanpa efek gameplay).
const ARM_REACH_DUR = 4.4;
const ARM_REACH_DIST = 11;

export type CyclopsArmPhase = 'idle' | 'reach';

export interface CyclopsUpdateCallbacks {
  onPeek: () => void;
  onGazeStart: () => void;
  onArmReach: () => void;
}

export class CyclopsWatcher {
  public readonly texture: THREE.CanvasTexture;
  public gazeTimer = 0;
  public armPhase: CyclopsArmPhase = 'idle';
  // Penyelamatan (jatuh ke-4): engine mengisi target, tangan menjulur dari jendela terdekat ke target.
  // ext 0..1 = seberapa jauh tangan menjulur ke target, grip 0..1 = seberapa menggenggam.
  public readonly rescue = { on: false, ext: 0, grip: 0, lift: 0, target: new THREE.Vector3() };
  public readonly wristOut = new THREE.Vector3(); // posisi pergelangan, dipakai engine untuk membawa hero
  private rescueWasOn = false;
  private readonly grip = new THREE.Vector3();
  private readonly holdDir = new THREE.Vector3();
  private readonly holdFacing = new THREE.Vector3(0, 0, 1);
  private readonly camRight = new THREE.Vector3(1, 0, 0);
  private readonly holdOpts: CyclopsHoldPose = {
    handScale: RESCUE_HAND_SCALE,
    thick: RESCUE_ARM_THICK,
    palmFacing: new THREE.Vector3(0, 0, 1),
    palmDir: new THREE.Vector3(-1, 0.22, 0).normalize(),
    handSide: -1,
  };

  private readonly arm: CyclopsArm;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly stars: [number, number][];
  private readonly spots: [number, number, number][];
  private readonly veins: [number, number[]][];

  private vis = 0;
  private mode: 'hide' | 'peek' = 'hide';
  private timer = 4;
  private blink = 0;
  private blinkT = 0;
  private nextBlink = 1.5;
  private px = 0;
  private py = 0;
  private dil = 0;
  private acc = 0;
  private drawn = false;
  private gazeCd = 5;
  private armCd = 11;
  private armTimer = 0;
  private armSeed = 0;
  private activeWin: TowerWindow | null = null;

  public getActiveWindow(): TowerWindow | null {
    return this.activeWin;
  }

  // ---- Dagang: Cyclops bisa disuap saat sedang mengintip ----
  public fedT = 0; // sisa detik kenyang (tidak menatap, mata mengantuk)
  public holdPeek = false; // true selama menu suap terbuka: jangan menghilang
  private eatT = 0;

  public offerReady(): boolean {
    return (
      this.mode === 'peek' &&
      this.vis > 0.85 &&
      this.armPhase === 'idle' &&
      this.activeWin !== null &&
      !this.rescue.on
    );
  }

  public feed(sec: number, mood: 'happy' | 'neutral' | 'angry', eatSec: number): void {
    this.eatT = eatSec;
    if (mood === 'angry') {
      this.fedT = 0;
      this.gazeCd = 0;
      return;
    }
    this.fedT = sec;
    this.gazeTimer = 0;
    this.gazeCd = Math.max(this.gazeCd, sec);
    this.armCd = Math.max(this.armCd, 3);
    if (this.activeWin && this.armPhase === 'idle') {
      this.armPhase = 'reach'; // tangan terjulur menerima (animasi kosmetik yang sudah ada)
      this.armTimer = ARM_REACH_DUR;
      this.armSeed = Math.random() * TAU;
    }
  }

  private readonly cv3 = new THREE.Vector3();
  private readonly cv4 = new THREE.Vector3();
  private readonly ray = new THREE.Raycaster();
  private readonly rayDir = new THREE.Vector3();
  private readonly winOrigin = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private readonly wristPos = new THREE.Vector3();
  private readonly radialOut = new THREE.Vector3();

  constructor(scene: THREE.Scene, materials: WorldMaterials) {
    this.arm = new CyclopsArm(scene, materials);

    this.canvas = document.createElement('canvas');
    this.canvas.width = CW;
    this.canvas.height = CH;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to create 2D context for cyclops');
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(this.canvas);

    const r = rngFor(41);
    this.stars = Array.from({ length: 46 }, () => [r() * CW, r() * CH * 0.55]);
    this.spots = Array.from({ length: 26 }, () => [r() * 2 - 1, r() * 2 - 1, 4 + r() * 12]);
    this.veins = Array.from({ length: 9 }, () => [
      r() * TAU,
      Array.from({ length: 4 }, () => (r() - 0.5) * 0.5),
    ]);
    this.draw();
  }

  private draw(): void {
    const g = this.ctx;
    const w = CW;
    const h = CH;
    g.fillStyle = '#161616';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff';
    for (const [x, y] of this.stars) g.fillRect(x | 0, y | 0, 2, 2);

    if (this.vis > 0.005) {
      const v = this.vis;
      const ox = (1 - v * v * (3 - 2 * v)) * w * 1.1;
      const fx = w * 0.5 + ox;
      const fy = h * 0.52;
      const gazing = this.gazeTimer > 0 || this.armPhase !== 'idle';

      g.fillStyle = '#777';
      g.beginPath();
      g.ellipse(fx + w * 0.12, fy + h * 0.08, w * 0.78, h * 0.5, 0, 0, TAU);
      g.fill();

      g.fillStyle = '#5c5c5c';
      for (const [u, q, r] of this.spots) {
        g.beginPath();
        g.arc(fx + w * 0.12 + u * w * 0.65, fy + h * 0.08 + q * h * 0.42, r, 0, TAU);
        g.fill();
      }

      g.strokeStyle = '#333';
      g.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.ellipse(
          fx,
          fy,
          w * (0.38 + i * 0.07),
          w * (0.29 + i * 0.06),
          0,
          Math.PI * (1.12 + i * 0.03),
          Math.PI * (1.88 - i * 0.03),
        );
        g.stroke();
      }
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.ellipse(
          fx,
          fy + w * 0.02,
          w * (0.36 + i * 0.06),
          w * (0.27 + i * 0.05),
          0,
          Math.PI * (0.2 + i * 0.04),
          Math.PI * (0.8 - i * 0.04),
        );
        g.stroke();
      }

      g.fillStyle = '#262626';
      g.beginPath();
      g.moveTo(fx - w * 0.42, fy - w * 0.3);
      g.quadraticCurveTo(fx - w * 0.05, fy - w * 0.5, fx + w * 0.42, fy - w * 0.36);
      g.lineTo(fx + w * 0.4, fy - w * 0.27);
      g.quadraticCurveTo(fx, fy - w * 0.38, fx - w * 0.4, fy - w * 0.22);
      g.fill();

      g.fillStyle = '#1c1c1c';
      g.beginPath();
      g.ellipse(fx, fy, w * 0.34, w * 0.25, 0, 0, TAU);
      g.fill();

      g.save();
      g.beginPath();
      g.ellipse(fx, fy, w * 0.3, w * 0.2, 0, 0, TAU);
      g.clip();
      g.fillStyle = gazing ? '#ffffff' : '#f2f2f2';
      g.fillRect(fx - w * 0.31, fy - w * 0.21, w * 0.62, w * 0.42);

      g.strokeStyle = gazing ? '#333' : '#777';
      g.lineWidth = gazing ? 2.4 : 1.6;
      for (const [a, jitter] of this.veins) {
        g.beginPath();
        let x = fx + Math.cos(a) * w * 0.3;
        let y = fy + Math.sin(a) * w * 0.2;
        g.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          const r = 0.3 - (k + 1) * 0.045;
          const b = a + jitter[k];
          x = fx + Math.cos(b) * w * r;
          y = fy + Math.sin(b) * w * r * 0.66;
          g.lineTo(x, y);
        }
        g.stroke();
      }

      const ix = fx + this.px * w * 0.14;
      const iy = fy - this.py * w * 0.07;
      const ir = w * 0.12;
      g.fillStyle = '#555';
      g.beginPath();
      g.arc(ix, iy, ir, 0, TAU);
      g.fill();

      g.strokeStyle = '#2a2a2a';
      g.lineWidth = 2;
      for (let a = 0; a < TAU; a += TAU / 14) {
        g.beginPath();
        g.moveTo(ix + Math.cos(a) * ir * 0.45, iy + Math.sin(a) * ir * 0.45);
        g.lineTo(ix + Math.cos(a) * ir * 0.95, iy + Math.sin(a) * ir * 0.95);
        g.stroke();
      }

      const dil = gazing ? 1 : this.dil;
      g.fillStyle = '#000';
      g.beginPath();
      g.ellipse(ix, iy, ir * (0.18 + 0.38 * dil), ir * 0.86, 0, 0, TAU);
      g.fill();

      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(ix - ir * 0.4, iy - ir * 0.42, ir * (gazing ? 0.24 : 0.16), 0, TAU);
      g.fill();

      const b = gazing ? 0 : this.blink;
      if (b > 0) {
        g.fillStyle = '#777';
        g.fillRect(fx - w * 0.32, fy - w * 0.22, w * 0.64, w * 0.44 * b * 0.58);
        g.fillRect(fx - w * 0.32, fy + w * 0.22 - w * 0.44 * b * 0.42, w * 0.64, w * 0.44 * b * 0.42);
        g.fillStyle = '#1c1c1c';
        g.fillRect(fx - w * 0.32, fy - w * 0.22 + w * 0.44 * b * 0.58 - 2, w * 0.64, 3);
      }
      g.restore();

      g.strokeStyle = '#1c1c1c';
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(fx, fy, w * 0.3, w * 0.2, 0, 0, TAU);
      g.stroke();

      // Hide sill fingers only when the giant arm is actively outside the window
      if (this.armPhase === 'idle') {
        g.fillStyle = '#6a6a6a';
        g.strokeStyle = '#222';
        g.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          const x = w * 0.12 + i * w * 0.17 + ox * 0.6;
          const y = h * 0.93;
          g.beginPath();
          g.ellipse(x, y, w * 0.07, h * 0.06, -0.2, 0, TAU);
          g.fill();
          g.stroke();

          g.fillStyle = '#eee';
          g.beginPath();
          g.moveTo(x - w * 0.03, y - h * 0.05);
          g.lineTo(x + w * 0.01, y - h * 0.1);
          g.lineTo(x + w * 0.04, y - h * 0.045);
          g.fill();
          g.fillStyle = '#6a6a6a';
        }
      }
    }

    this.texture.needsUpdate = true;
  }

  // Jendela terdekat dari titik p. Jendela di sisi seberang batang pohon diberi penalti besar
  // supaya lengan tidak menembus batang pohon, sambil tetap memilih sisi ruang terbuka kamera.
  private pickWindowNear(
    chunks: Map<number, ChunkData>,
    p: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
  ): TowerWindow | null {
    let best: TowerWindow | null = null;
    let bestScore = Infinity;
    const pl = Math.hypot(p.x, p.z) || 1;
    const px = p.x / pl;
    const pz = p.z / pl;
    const cl = Math.hypot(camera.position.x, camera.position.z) || 1;
    const cx = camera.position.x / cl;
    const cz = camera.position.z / cl;
    // Arah kanan layar (sisi ruang terbuka di luar spiral) agar lengan menjulur alami dari sisi kanan.
    const rx = cz;
    const rz = -cx;
    for (const chunk of chunks.values()) {
      for (const win of chunk.windows) {
        win.group.getWorldPosition(this.cv3);
        const wl = Math.hypot(this.cv3.x, this.cv3.z) || 1;
        const wx = this.cv3.x / wl;
        const wz = this.cv3.z / wl;
        const sameHemisphere = wx * px + wz * pz;
        const oppositePenalty = Math.max(0, 0.25 - sameHemisphere) * 42;
        const camFront = Math.max(0, wx * cx + wz * cz);
        const camPenalty = camFront * camFront * 6;
        const rightBias = wx * rx + wz * rz;
        const score =
          this.cv3.distanceTo(p) + oppositePenalty + camPenalty - 2.5 * rightBias;
        if (score < bestScore) {
          bestScore = score;
          best = win;
        }
      }
    }
    return best;
  }

  private pickWindow(
    chunks: Map<number, ChunkData>,
    camera: THREE.PerspectiveCamera,
  ): TowerWindow | null {
    const candidates: { dist: number; win: TowerWindow; pos: THREE.Vector3 }[] = [];
    const chunkGroups: THREE.Object3D[] = [];

    for (const chunk of chunks.values()) {
      chunkGroups.push(chunk.group);
      for (const win of chunk.windows) {
        win.group.getWorldPosition(this.cv3);
        this.cv3.y += win.wh[1] * 0.5;
        this.cv4.copy(this.cv3).project(camera);
        if (
          this.cv4.z < 1 &&
          Math.abs(this.cv4.x) < 0.92 &&
          this.cv4.y < 0.85 &&
          this.cv4.y > -0.65
        ) {
          candidates.push({
            dist: this.cv3.distanceTo(camera.position),
            win,
            pos: this.cv3.clone(),
          });
        }
      }
    }

    candidates.sort((a, b) => a.dist - b.dist);
    for (const cand of candidates) {
      this.rayDir.copy(cand.pos).sub(camera.position).normalize();
      this.ray.set(camera.position, this.rayDir);
      this.ray.far = cand.dist + 0.5;
      const hit = this.ray
        .intersectObjects(chunkGroups, true)
        .find(
          (h) =>
            h.object.visible &&
            !(h.object instanceof THREE.Points || h.object instanceof THREE.Line),
        );
      if (hit && hit.object === cand.win.pane) {
        return cand.win;
      }
    }
    return null;
  }

  private computeWindowShoulder(win: TowerWindow): void {
    win.group.getWorldPosition(this.winOrigin);
    // Start slightly inside the lower window opening so the arm emerges cleanly from the frame
    this.radialOut.set(this.winOrigin.x, 0, this.winOrigin.z).normalize();
    this.winOrigin.addScaledVector(this.radialOut, 0.9);
    this.winOrigin.y += 1.05;
  }

  public update(
    dt: number,
    elapsed: number,
    root: THREE.Vector3,
    chunks: Map<number, ChunkData>,
    camera: THREE.PerspectiveCamera,
    materials: WorldMaterials,
    opts: {
      started: boolean;
      playerIdx: number;
      estStepDur: number;
      stationHere: boolean;
      putting: boolean;
      isFalling: boolean;
    },
    callbacks: CyclopsUpdateCallbacks,
  ): void {
    if (this.activeWin && !(this.activeWin.group.parent && this.activeWin.group.parent.parent)) {
      this.activeWin = null;
      this.mode = 'hide';
      this.vis = 0;
      this.gazeTimer = 0;
      this.armPhase = 'idle';
      this.arm.root.visible = false;
    }

    if (this.rescue.on) {
      // Pastikan jendela dekat target aktif; mata menyala dan tidak menghilang selama penyelamatan.
      const near = this.pickWindowNear(chunks, this.rescue.target, camera);
      if (near && near !== this.activeWin) {
        if (this.activeWin) this.activeWin.pane.material = materials.win;
        this.activeWin = near;
        near.pane.material = materials.cyc;
      }
      this.mode = 'peek';
      this.timer = Math.max(this.timer, 2);
      this.armPhase = 'reach';
      this.gazeTimer = 0;
    } else if (this.rescueWasOn) {
      this.armPhase = 'idle';
      this.arm.root.visible = false;
      this.armCd = 10;
    }
    this.rescueWasOn = this.rescue.on;

    if (this.holdPeek && this.mode === 'peek') this.timer = Math.max(this.timer, 1.5);
    if (this.fedT > 0) {
      this.fedT = Math.max(0, this.fedT - dt);
      this.gazeCd = Math.max(this.gazeCd, 2);
      this.gazeTimer = 0;
    }

    const tier = getAltitudeTier(opts.playerIdx);
    this.timer -= dt;
    if (this.mode === 'hide') {
      this.vis = Math.max(0, this.vis - dt / 0.7);
      this.gazeTimer = 0;
      if (this.armPhase !== 'idle') {
        this.armPhase = 'idle';
        this.arm.root.visible = false;
      }
      if (this.vis <= 0 && this.activeWin) {
        this.activeWin.pane.material = materials.win;
        this.activeWin = null;
      }
      if (this.timer <= 0) {
        const w = this.pickWindow(chunks, camera);
        if (w) {
          this.activeWin = w;
          w.pane.material = materials.cyc;
          this.mode = 'peek';
          this.timer = Math.max(6.5, 9 + Math.random() * 5 - tier * 0.6);
          this.gazeCd = Math.max(1.4, 2.5 + Math.random() * 2 - tier * 0.35);
          this.armCd = Math.max(3.2, 5.5 + Math.random() * 3.5 - tier * 0.7);
          callbacks.onPeek();
        } else {
          this.timer = 1.2;
        }
      }
    } else {
      this.vis = Math.min(1, this.vis + dt / 2.0);
      if (this.timer <= 0 && this.armPhase === 'idle') {
        this.mode = 'hide';
        this.timer = Math.max(2.6, 6 + Math.random() * 8 - tier * 1.1);
      }
    }

    this.nextBlink -= dt;
    if (
      this.nextBlink <= 0 &&
      this.vis > 0.6 &&
      this.gazeTimer <= 0 &&
      this.armPhase === 'idle'
    ) {
      this.blinkT = 0.22;
      this.nextBlink = 1.4 + Math.random() * 3.2;
      if (Math.random() < 0.25) this.nextBlink = 0.3;
    }
    if (this.blinkT > 0) {
      this.blinkT -= dt;
      const q = 1 - Math.abs((this.blinkT / 0.22) * 2 - 1);
      this.blink = Math.min(1, q * 1.6);
    } else {
      this.blink = 0;
    }
    // Mengunyah: kelopak naik-turun cepat; setelah itu mata mengantuk selama kenyang.
    if (this.eatT > 0) {
      this.eatT -= dt;
      this.blink = Math.max(this.blink, 0.5 + 0.5 * Math.sin(elapsed * 16));
    } else if (this.fedT > 0) {
      this.blink = Math.max(this.blink, 0.55);
    }

    // Piercing gaze event
    if (opts.started && this.activeWin && this.vis > 0.85 && this.armPhase === 'idle') {
      if (this.gazeTimer > 0) {
        this.gazeTimer = Math.max(0, this.gazeTimer - dt);
      } else {
        this.gazeCd -= dt;
        if (this.gazeCd <= 0 && !opts.stationHere) {
          this.gazeTimer = 2.6 + tier * 0.25;
          this.gazeCd = Math.max(3.8, 7.5 + Math.random() * 4 - tier * 1.15);
          callbacks.onGazeStart();
        }
      }
    }

    // Tangan Cyclops: kosmetik murni, seperti kelelawar. Menjulur dari jendela ke arah pohon,
    // bergoyang pelan, lalu menarik diri. Tidak menargetkan pemain, tanpa tabrakan, tanpa efek gameplay.
    const armAllowed = opts.started && this.activeWin && this.vis > 0.9 && opts.playerIdx >= 10;
    if (!this.rescue.on && !armAllowed && this.armPhase !== 'idle') {
      this.armPhase = 'idle';
      this.arm.root.visible = false;
    }
    if (this.rescue.on && this.activeWin) {
      this.computeWindowShoulder(this.activeWin);
      // Titik genggam G = pusat badan pemain. Tangan meraih dengan lengkungan polar agar tidak pernah
      // menembus batang pohon, lalu membungkus badan dari sisi ruang terbuka (+camRight) dengan
      // ibu jari di atas dan empat jari melingkar ke depan sprite pemain.
      const ext = clamp(this.rescue.ext, 0, 1);
      const grip = this.rescue.grip;
      const tArc = lerp(0.12, 1, ext);
      if (tArc >= 0.999) {
        this.grip.copy(this.rescue.target);
      } else {
        const r0 = Math.hypot(this.winOrigin.x, this.winOrigin.z);
        const r1 = Math.hypot(this.rescue.target.x, this.rescue.target.z);
        const a0 = Math.atan2(this.winOrigin.z, this.winOrigin.x);
        const a1 = Math.atan2(this.rescue.target.z, this.rescue.target.x);
        let da = a1 - a0;
        while (da > Math.PI) da -= TAU;
        while (da < -Math.PI) da += TAU;
        const gy = lerp(this.winOrigin.y, this.rescue.target.y, tArc);
        const arcR = Math.max(lerp(r0, r1, tArc), trunkRadius(gy) + 1.8);
        polar(arcR, a0 + da * tArc, gy, this.grip);
      }
      this.grip.y += this.rescue.lift + Math.sin(elapsed * 2.4) * 0.04 * grip;

      this.holdFacing.copy(camera.position).sub(this.rescue.target);
      this.holdFacing.y = 0;
      if (this.holdFacing.lengthSq() < 1e-4) this.holdFacing.set(0, 0, 1);
      this.holdFacing.normalize();

      // Screen-right (up x holdFacing): selalu mengarah ke sisi luar spiral (aman dari batang pohon)
      this.camRight.set(this.holdFacing.z, 0, -this.holdFacing.x).normalize();
      this.holdDir.set(-this.camRight.x, 0.22, -this.camRight.z).normalize();

      this.wristPos
        .copy(this.grip)
        .addScaledVector(this.holdDir, -RESCUE_PALM_OFFSET)
        .addScaledVector(this.holdFacing, -RESCUE_PALM_BEHIND);
      this.targetPos
        .copy(this.grip)
        .addScaledVector(this.holdDir, 1.0)
        .addScaledVector(this.holdFacing, -RESCUE_PALM_BEHIND);
      this.holdOpts.palmFacing.copy(this.holdFacing);
      this.holdOpts.palmDir?.copy(this.holdDir);
      this.holdOpts.handSide = -1;

      const spread = lerp(0.85, 0.08, grip);
      const curl = lerp(0.14, 0.82, grip);
      this.arm.root.visible = true;
      this.arm.pose(this.winOrigin, this.wristPos, this.targetPos, spread, curl, 0, elapsed, this.holdOpts);
      this.wristOut.copy(this.grip);
    } else if (armAllowed && this.activeWin) {
      if (this.armPhase === 'idle') {
        this.armCd -= dt;
        if (this.armCd <= 0 && !opts.stationHere && !opts.putting && !opts.isFalling) {
          this.armPhase = 'reach';
          this.armTimer = ARM_REACH_DUR;
          this.armSeed = Math.random() * TAU;
          this.timer = Math.max(this.timer, ARM_REACH_DUR + 1);
          callbacks.onArmReach();
        }
      } else {
        this.armTimer -= dt;
        const p = 1 - clamp(this.armTimer / ARM_REACH_DUR, 0, 1);
        this.computeWindowShoulder(this.activeWin);
        // Titik tuju: dari jendela menuju pohon, bukan posisi pemain.
        this.radialOut.set(this.winOrigin.x, 0, this.winOrigin.z).normalize();
        this.targetPos.copy(this.winOrigin).addScaledVector(this.radialOut, -ARM_REACH_DIST);
        this.targetPos.y += 0.3 + Math.sin(this.armSeed) * 0.5;

        const ext = p < 0.3 ? smoothrange(0, 0.3, p) : p > 0.72 ? 1 - smoothrange(0.72, 1, p) : 1;
        const sway = Math.sin(elapsed * 1.1 + this.armSeed) * 0.45 * ext;
        this.wristPos.copy(this.winOrigin).lerp(this.targetPos, lerp(0.14, 0.72, ext));
        this.wristPos.y += Math.sin(elapsed * 1.6 + this.armSeed) * 0.22;
        this.wristPos.x += -this.radialOut.z * sway;
        this.wristPos.z += this.radialOut.x * sway;

        const spread = lerp(0.2, 0.75, ext) + Math.sin(elapsed * 2.2) * 0.08;
        const curl = 0.22 + Math.sin(elapsed * 2.6 + this.armSeed) * 0.14;
        const roll = Math.sin(elapsed * 1.4 + this.armSeed) * 0.3;

        this.arm.root.visible = true;
        this.arm.pose(this.winOrigin, this.wristPos, this.targetPos, spread, curl, roll, elapsed);

        if (this.armTimer <= 0) {
          this.armPhase = 'idle';
          this.arm.root.visible = false;
          this.armCd = Math.max(8, 14 + Math.random() * 10 - tier * 1.5);
        }
      }
    }

    if (this.activeWin) {
      this.cv3.copy(root);
      this.activeWin.group.worldToLocal(this.cv3);
      const [, hh] = this.activeWin.wh;
      const tx = clamp(this.cv3.x / 8, -1, 1);
      const ty = clamp((this.cv3.y - hh / 2) / 6, -1, 1);
      this.px += (tx - this.px) * Math.min(1, dt * 3);
      this.py += (ty - this.py) * Math.min(1, dt * 3);
    }

    this.dil +=
      ((opts.isFalling || this.gazeTimer > 0 ? 1 : 0) - this.dil) *
      Math.min(1, dt * 2.5);
    this.acc += dt;
    if (this.acc > 0.05 && (this.vis > 0 || this.drawn)) {
      this.acc = 0;
      this.draw();
      this.drawn = this.vis > 0;
    }
  }

  public reset(materials: WorldMaterials): void {
    if (this.activeWin) {
      this.activeWin.pane.material = materials.win;
      this.activeWin = null;
    }
    this.vis = 0;
    this.mode = 'hide';
    this.timer = 4;
    this.drawn = false;
    this.gazeTimer = 0;
    this.gazeCd = 5;
    this.armPhase = 'idle';
    this.armTimer = 0;
    this.armCd = 11;
    this.arm.root.visible = false;
    this.draw();
  }

  public devTrigger(action: 'peek' | 'arm' | 'gaze'): void {
    switch (action) {
      case 'peek':
        if (this.mode === 'hide') this.timer = 0;
        break;
      case 'arm':
        this.armCd = 0;
        break;
      case 'gaze':
        this.gazeCd = 0;
        break;
    }
  }

  public dispose(): void {
    this.arm.dispose();
    this.texture.dispose();
  }
}

const DROP_COUNT = 24;
const SPLASH_COUNT = 48;

export class RainDrops {
  private readonly drops = Array.from({ length: DROP_COUNT }, () => ({
    on: false,
    x: 0,
    y: 0,
    z: 0,
    v: 0,
  }));
  private readonly splashes = Array.from({ length: SPLASH_COUNT }, () => ({
    life: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  }));
  private readonly dGeo = new THREE.BufferGeometry();
  private readonly dArr = new Float32Array(DROP_COUNT * 6);
  private readonly dpGeo = new THREE.BufferGeometry();
  private readonly dpArr = new Float32Array(DROP_COUNT * 4 * 3);
  private readonly sGeo = new THREE.BufferGeometry();
  private readonly sArr = new Float32Array(SPLASH_COUNT * 3);
  private readonly lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, fog: true });
  private readonly dropPtMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 2.5,
    sizeAttenuation: false,
  });
  private readonly splashPtMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 2,
    sizeAttenuation: false,
  });
  private readonly dLines: THREE.LineSegments;
  private readonly dPts: THREE.Points;
  private readonly sPts: THREE.Points;
  private readonly scene: THREE.Scene;
  private readonly rayVec = new THREE.Vector3();
  private dropTimer = 0.5;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.dGeo.setAttribute('position', new THREE.BufferAttribute(this.dArr, 3));
    this.dpGeo.setAttribute('position', new THREE.BufferAttribute(this.dpArr, 3));
    for (let i = 0; i < SPLASH_COUNT; i++) this.sArr[i * 3 + 1] = -999;
    this.sGeo.setAttribute('position', new THREE.BufferAttribute(this.sArr, 3));

    this.dLines = new THREE.LineSegments(this.dGeo, this.lineMat);
    this.dLines.frustumCulled = false;
    this.dPts = new THREE.Points(this.dpGeo, this.dropPtMat);
    this.dPts.frustumCulled = false;
    this.sPts = new THREE.Points(this.sGeo, this.splashPtMat);
    this.sPts.frustumCulled = false;

    scene.add(this.dLines, this.dPts, this.sPts);
  }

  private stairTop(r: number, th: number, ym: number): number {
    if (r < 1.9 || r > 5.5) return -1;
    const tn = ((-th % TAU) + TAU) % TAU;
    const k0 = Math.round(tn / DT) % SPT;
    let m = Math.floor((ym / STEP_H - k0 - 1) / SPT);
    while (m >= 0) {
      const top = (k0 + SPT * m + 1) * STEP_H;
      if (top <= ym + 0.02) return top;
      m--;
    }
    return -1;
  }

  public update(dt: number, camY: number, camera: THREE.PerspectiveCamera): void {
    this.dropTimer -= dt;
    if (this.dropTimer <= 0) {
      this.dropTimer = 0.3 + Math.random() * 0.8;
      const d = this.drops.find((q) => !q.on);
      if (d) {
        this.rayVec
          .set((Math.random() * 2 - 1) * 0.92, 1.08, 0.5)
          .unproject(camera)
          .sub(camera.position)
          .normalize()
          .multiplyScalar(7.5 + Math.random() * 7)
          .add(camera.position);
        d.on = true;
        d.x = this.rayVec.x;
        d.y = this.rayVec.y;
        d.z = this.rayVec.z;
        d.v = 0;
      }
    }

    for (let i = 0; i < DROP_COUNT; i++) {
      const d = this.drops[i];
      if (d.on) {
        const yp = d.y;
        d.v += 10 * dt;
        d.y -= d.v * dt;
        const r = Math.hypot(d.x, d.z);
        const th = Math.atan2(d.z, d.x);
        const top = this.stairTop(r, th, yp);
        if ((top >= 0 && d.y <= top) || d.y < 0) {
          const ly = top >= 0 && d.y <= top ? top : 0;
          d.on = false;
          if (Math.abs(ly - camY) < 6) {
            for (let k = 0; k < 5; k++) {
              const q = this.splashes.find((z) => z.life <= 0);
              if (q) {
                q.life = 0.4;
                q.x = d.x;
                q.y = ly + 0.03;
                q.z = d.z;
                const an = Math.random() * TAU;
                const sp = 0.4 + Math.random() * 0.7;
                q.vx = Math.cos(an) * sp;
                q.vz = Math.sin(an) * sp;
                q.vy = 1.4 + Math.random() * 1.6;
              }
            }
          }
        } else if (d.y < camY - 8) {
          d.on = false;
        }
      }

      const len = d.on ? 0.12 + d.v * 0.035 : 0;
      if (d.on) {
        this.dArr.set([d.x, d.y, d.z, d.x, d.y + len, d.z], i * 6);
        for (let k = 0; k < 4; k++) {
          this.dpArr.set([d.x, d.y + k * len * 0.33, d.z], (i * 4 + k) * 3);
        }
      } else {
        this.dArr.set([0, -999, 0, 0, -999, 0], i * 6);
        for (let k = 0; k < 4; k++) {
          this.dpArr.set([0, -999, 0], (i * 4 + k) * 3);
        }
      }
    }

    (this.dpGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.dGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    for (let i = 0; i < SPLASH_COUNT; i++) {
      const q = this.splashes[i];
      if (q.life > 0) {
        q.life -= dt;
        q.vy -= 9 * dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.z += q.vz * dt;
        if (q.life > 0) {
          this.sArr.set([q.x, q.y, q.z], i * 3);
        } else {
          this.sArr.set([0, -999, 0], i * 3);
        }
      }
    }
    (this.sGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.scene.remove(this.dLines, this.dPts, this.sPts);
    this.dGeo.dispose();
    this.dpGeo.dispose();
    this.sGeo.dispose();
    this.lineMat.dispose();
    this.dropPtMat.dispose();
    this.splashPtMat.dispose();
  }
}

interface BatPivot {
  sx: number;
  arm: THREE.Group;
  tip: THREE.Group;
}

interface BatEntity {
  g: THREE.Group;
  pivots: BatPivot[];
  active: boolean;
  wait: number;
  life: number;
  maxLife: number;
  ang: number;
  rad: number;
  y: number;
  dir: 1 | -1;
  angSpeed: number;
  radAmp: number;
  radFreq: number;
  yDrift: number;
  yAmp: number;
  yFreq: number;
  ph: number;
  fr: number;
}

function makeSimpleWing(pts: [number, number, number][], sx: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const p of pts) pos.push(...p);
  const idx = sx > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const nonIndexed = g.toNonIndexed();
  g.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

const BAT_COUNT = 3;

export class BatFlock {
  private readonly bats: BatEntity[] = [];
  private readonly scene: THREE.Scene;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly batMat = new THREE.MeshStandardMaterial({
    color: 0xd0d0d0,
    emissive: 0x1e1e1e,
    roughness: 0.9,
    flatShading: true,
    side: THREE.DoubleSide,
  });

  private readonly lookVec = new THREE.Vector3();
  private readonly diffVec = new THREE.Vector3();
  private readonly posVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, initialCamY: number) {
    this.scene = scene;
    for (let i = 0; i < BAT_COUNT; i++) {
      const { g, pivots } = this.buildBatMesh();
      g.scale.setScalar(0.78 + (i % 2) * 0.16);
      g.visible = false;
      scene.add(g);
      this.bats.push({
        g,
        pivots,
        active: false,
        wait: 2.2 + i * 3.8 + Math.random() * 3.5,
        life: 0,
        maxLife: 1.5,
        ang: 0,
        rad: 8,
        y: initialCamY,
        dir: 1,
        angSpeed: 1.2,
        radAmp: 1.4,
        radFreq: 4,
        yDrift: 0,
        yAmp: 0.8,
        yFreq: 5,
        ph: Math.random() * TAU,
        fr: 20,
      });
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private buildBatMesh(): { g: THREE.Group; pivots: BatPivot[] } {
    const g = new THREE.Group();

    // Sleek, simple angular body + pointed ears for clean 1-bit silhouette
    const bodyG = this.trackGeo(new THREE.OctahedronGeometry(0.085, 0));
    bodyG.scale(0.75, 0.65, 1.85);
    const body = new THREE.Mesh(bodyG, this.batMat);
    g.add(body);

    for (const sx of [1, -1]) {
      const earG = this.trackGeo(new THREE.ConeGeometry(0.025, 0.08, 3));
      const ear = new THREE.Mesh(earG, this.batMat);
      ear.position.set(sx * 0.032, 0.068, 0.09);
      ear.rotation.set(0.25, 0, -sx * 0.35);
      g.add(ear);
    }

    const pivots = [1, -1].map((sx) => {
      const arm = new THREE.Group();
      arm.position.set(sx * 0.04, 0.01, 0.04);
      g.add(arm);

      const innerGeo = this.trackGeo(
        makeSimpleWing(
          [
            [0, 0, 0.04],
            [sx * 0.24, 0.02, 0.06],
            [sx * 0.21, -0.02, -0.17],
            [0, -0.01, -0.14],
          ],
          sx,
        ),
      );
      arm.add(new THREE.Mesh(innerGeo, this.batMat));

      const tip = new THREE.Group();
      tip.position.set(sx * 0.24, 0.02, 0.06);
      arm.add(tip);

      const outerGeo = this.trackGeo(
        makeSimpleWing(
          [
            [0, 0, 0],
            [sx * 0.34, -0.02, -0.08],
            [sx * 0.17, -0.04, -0.24],
            [-sx * 0.03, -0.04, -0.23],
          ],
          sx,
        ),
      );
      tip.add(new THREE.Mesh(outerGeo, this.batMat));

      return { sx, arm, tip };
    });

    return { g, pivots };
  }

  private spawnBat(b: BatEntity, camY: number, camera: THREE.PerspectiveCamera): void {
    const camAz = Math.atan2(camera.position.z, camera.position.x);
    b.dir = Math.random() < 0.5 ? 1 : -1;
    b.active = true;
    b.life = 0;
    b.maxLife = 1.0 + Math.random() * 1.1;
    b.ang = camAz - b.dir * (0.78 + Math.random() * 0.42);
    b.rad = 5.4 + Math.random() * 7.8;
    b.y = camY - 2.2 + Math.random() * 5.8;
    b.angSpeed = 0.95 + Math.random() * 0.85;
    b.radAmp = 0.8 + Math.random() * 1.6;
    b.radFreq = 3.2 + Math.random() * 3.8;
    b.yDrift = (Math.random() - 0.5) * 2.4;
    b.yAmp = 0.45 + Math.random() * 0.95;
    b.yFreq = 4.5 + Math.random() * 4.5;
    b.ph = Math.random() * TAU;
    b.fr = 18 + Math.random() * 7;
    b.g.visible = true;
  }

  public update(dt: number, elapsed: number, camY: number, camera: THREE.PerspectiveCamera): void {
    for (const b of this.bats) {
      if (!b.active) {
        b.wait -= dt;
        if (b.wait <= 0) {
          this.spawnBat(b, camY, camera);
        } else {
          continue;
        }
      }

      b.life += dt;
      if (b.life >= b.maxLife) {
        b.active = false;
        b.g.visible = false;
        b.wait = 4.5 + Math.random() * 9.5;
        continue;
      }

      const burst = 1 + 0.35 * Math.sin(b.life * 6.5 + b.ph);
      const w = b.dir * b.angSpeed * burst;
      b.ang += w * dt;
      b.y += b.yDrift * dt;

      const rad = b.rad + Math.sin(b.life * b.radFreq + b.ph) * b.radAmp;
      const yOsc = Math.sin(b.life * b.yFreq + b.ph) * b.yAmp;

      const phase = elapsed * b.fr + b.ph;
      const glide = smoothrange(-0.65, -0.88, Math.sin(b.life * 3.2 + b.ph));
      const flap = lerp(Math.sin(phase) * 0.72, 0.16, glide);
      const tipFold = lerp(-Math.max(0, Math.sin(phase)) * 0.65, -0.1, glide);
      const bob = -Math.sin(phase - 0.4) * 0.05 * (1 - glide);

      polar(rad, b.ang, b.y + yOsc + bob, this.posVec);
      b.g.position.copy(this.posVec);

      this.diffVec.copy(b.g.position).sub(camera.position);
      if (this.diffVec.length() < 6.5) {
        b.g.position.copy(camera.position).addScaledVector(this.diffVec.normalize(), 6.5);
      }

      const tx = -Math.sin(b.ang) * b.dir;
      const tz = Math.cos(b.ang) * b.dir;
      const climb =
        b.yDrift * 0.28 + Math.cos(b.life * b.yFreq + b.ph) * b.yAmp * 0.35;
      this.lookVec.set(b.g.position.x + tx, b.g.position.y + climb, b.g.position.z + tz);
      b.g.lookAt(this.lookVec);
      b.g.rotateZ((-0.38 - 0.2 * Math.sin(b.life * 5 + b.ph)) * b.dir);

      for (const p of b.pivots) {
        p.arm.rotation.z = p.sx * flap;
        p.tip.rotation.z = p.sx * tipFold;
      }
    }
  }

  public dispose(): void {
    for (const b of this.bats) this.scene.remove(b.g);
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    this.batMat.dispose();
  }
}

const FAIRY_COUNT = 1; // dikurangi dari 3: satu bola saja
const FAIRY_WAIT_MIN = 50; // jeda antar-kemunculan bola peri (dtk), dulu 2,8
const FAIRY_WAIT_RANGE = 50; // tambahan acak, dulu 6
const FAIRY_TRAIL_COUNT = 3; // ekor lebih pendek agar ringan

interface FairyEntity {
  g: THREE.Group;
  core: THREE.Mesh;
  innerGlow: THREE.Sprite;
  outerGlow: THREE.Sprite;
  trails: THREE.Sprite[];
  trailPos: THREE.Vector3[];
  active: boolean;
  wait: number;
  life: number;
  maxLife: number;
  ang: number;
  rad: number;
  y: number;
  dir: 1 | -1;
  angSpeed: number;
  radAmp: number;
  radFreq: number;
  yDrift: number;
  yAmp: number;
  yFreq: number;
  ph: number;
  pulseFreq: number;
  baseScale: number;
}

export class FairyFlock {
  private readonly fairies: FairyEntity[] = [];
  private readonly scene: THREE.Scene;
  private readonly coreGeo = new THREE.SphereGeometry(0.11, 10, 8);
  private readonly coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  private readonly diffVec = new THREE.Vector3();
  private readonly posVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, textures: SharedTextures, initialCamY: number) {
    this.scene = scene;
    for (let i = 0; i < FAIRY_COUNT; i++) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(this.coreGeo, this.coreMat);
      g.add(core);

      const innerGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: textures.glow,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          transparent: true,
          opacity: 0.9,
        }),
      );
      innerGlow.scale.setScalar(0.65);
      g.add(innerGlow);

      const outerGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: textures.glow,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          transparent: true,
          opacity: 0.48,
        }),
      );
      outerGlow.scale.setScalar(1.45);
      g.add(outerGlow);

      g.visible = false;
      scene.add(g);

      const trails: THREE.Sprite[] = [];
      const trailPos: THREE.Vector3[] = [];
      for (let j = 0; j < FAIRY_TRAIL_COUNT; j++) {
        const ts = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: textures.glow,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false,
            transparent: true,
            opacity: 0.55,
          }),
        );
        ts.visible = false;
        scene.add(ts);
        trails.push(ts);
        trailPos.push(new THREE.Vector3(0, initialCamY, 0));
      }

      this.fairies.push({
        g,
        core,
        innerGlow,
        outerGlow,
        trails,
        trailPos,
        active: false,
        wait: 25 + i * 10 + Math.random() * 20,
        life: 0,
        maxLife: 0.85,
        ang: 0,
        rad: 8,
        y: initialCamY,
        dir: 1,
        angSpeed: 2.8,
        radAmp: 1.0,
        radFreq: 7,
        yDrift: 0,
        yAmp: 0.6,
        yFreq: 9,
        ph: Math.random() * TAU,
        pulseFreq: 14,
        baseScale: 0.9 + (i % 2) * 0.18,
      });
    }
  }

  private spawnFairy(f: FairyEntity, camY: number, camera: THREE.PerspectiveCamera): void {
    const camAz = Math.atan2(camera.position.z, camera.position.x);
    f.dir = Math.random() < 0.5 ? 1 : -1;
    f.active = true;
    f.life = 0;
    f.maxLife = 0.68 + Math.random() * 0.48;
    f.ang = camAz - f.dir * (0.85 + Math.random() * 0.35);
    f.rad = 5.0 + Math.random() * 7.6;
    f.y = camY - 1.8 + Math.random() * 5.2;
    f.angSpeed = 2.45 + Math.random() * 1.55;
    f.radAmp = 0.7 + Math.random() * 1.15;
    f.radFreq = 6.2 + Math.random() * 4.5;
    f.yDrift = (Math.random() - 0.5) * 3.6;
    f.yAmp = 0.35 + Math.random() * 0.8;
    f.yFreq = 7.5 + Math.random() * 5.5;
    f.ph = Math.random() * TAU;
    f.pulseFreq = 12 + Math.random() * 8;

    const rad = f.rad + Math.sin(f.ph) * f.radAmp;
    const yOsc = Math.sin(f.ph) * f.yAmp;
    polar(rad, f.ang, f.y + yOsc, this.posVec);
    f.g.position.copy(this.posVec);
    this.diffVec.copy(f.g.position).sub(camera.position);
    if (this.diffVec.length() < 6.2) {
      f.g.position.copy(camera.position).addScaledVector(this.diffVec.normalize(), 6.2);
    }

    for (let j = 0; j < FAIRY_TRAIL_COUNT; j++) {
      f.trailPos[j].copy(f.g.position);
      f.trails[j].position.copy(f.g.position);
      f.trails[j].visible = true;
    }
    f.g.visible = true;
  }

  public update(dt: number, elapsed: number, camY: number, camera: THREE.PerspectiveCamera): void {
    for (const f of this.fairies) {
      if (!f.active) {
        f.wait -= dt;
        if (f.wait <= 0) {
          this.spawnFairy(f, camY, camera);
        } else {
          continue;
        }
      }

      f.life += dt;
      if (f.life >= f.maxLife) {
        f.active = false;
        f.g.visible = false;
        for (const t of f.trails) t.visible = false;
        f.wait = FAIRY_WAIT_MIN + Math.random() * FAIRY_WAIT_RANGE;
        continue;
      }

      const burst = 1 + 0.25 * Math.sin(f.life * 9.5 + f.ph);
      f.ang += f.dir * f.angSpeed * burst * dt;
      f.y += f.yDrift * dt;

      const rad = f.rad + Math.sin(f.life * f.radFreq + f.ph) * f.radAmp;
      const yOsc = Math.sin(f.life * f.yFreq + f.ph) * f.yAmp;

      polar(rad, f.ang, f.y + yOsc, this.posVec);
      f.g.position.copy(this.posVec);

      this.diffVec.copy(f.g.position).sub(camera.position);
      if (this.diffVec.length() < 6.2) {
        f.g.position.copy(camera.position).addScaledVector(this.diffVec.normalize(), 6.2);
      }

      const fade =
        smoothstep01(f.life / 0.08) * smoothstep01((f.maxLife - f.life) / 0.12);
      const pulse = 0.88 + 0.2 * Math.sin(elapsed * f.pulseFreq + f.ph);
      f.core.scale.setScalar(f.baseScale * fade * (0.94 + 0.1 * Math.sin(elapsed * f.pulseFreq + f.ph)));
      f.innerGlow.scale.setScalar(0.68 * f.baseScale * pulse * fade);
      f.innerGlow.material.opacity = 0.9 * fade;
      f.outerGlow.scale.setScalar(1.48 * f.baseScale * (1.12 - 0.14 * pulse) * fade);
      f.outerGlow.material.opacity = 0.48 * fade;

      const k0 = 1 - Math.exp(-75 * dt);
      f.trailPos[0].lerp(f.g.position, k0);
      for (let j = 1; j < FAIRY_TRAIL_COUNT; j++) {
        const kj = 1 - Math.exp(-(65 - j * 8) * dt);
        f.trailPos[j].lerp(f.trailPos[j - 1], kj);
      }
      for (let j = 0; j < FAIRY_TRAIL_COUNT; j++) {
        const ratio = 1 - j / FAIRY_TRAIL_COUNT;
        const ts = f.trails[j];
        ts.position.copy(f.trailPos[j]);
        ts.scale.setScalar((0.15 + 0.3 * ratio) * f.baseScale * fade);
        ts.material.opacity = (0.14 + 0.5 * ratio) * fade;
      }
    }
  }

  public dispose(): void {
    for (const f of this.fairies) {
      this.scene.remove(f.g);
      f.innerGlow.material.dispose();
      f.outerGlow.material.dispose();
      for (const t of f.trails) {
        this.scene.remove(t);
        t.material.dispose();
      }
    }
    this.coreGeo.dispose();
    this.coreMat.dispose();
  }
}

const DUST_COUNT = 110;

export class DustField {
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 1.5,
    sizeAttenuation: false,
    fog: true,
  });
  private readonly pts: THREE.Points;
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const dpos = new Float32Array(DUST_COUNT * 3);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < DUST_COUNT; i++) {
      polar(3 + Math.random() * 6, Math.random() * TAU, Math.random() * 14 - 4, tmp);
      dpos.set([tmp.x, tmp.y, tmp.z], i * 3);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    this.pts = new THREE.Points(this.geo, this.mat);
    scene.add(this.pts);
  }

  public update(dt: number, elapsed: number, camY: number): void {
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < DUST_COUNT; i++) {
      let yy = pos.getY(i) + Math.sin(elapsed * 0.7 + i) * 0.002 + dt * 0.04;
      if (yy > camY + 8) yy -= 14;
      if (yy < camY - 6) yy += 14;
      pos.setY(i, yy);
    }
    pos.needsUpdate = true;
  }

  public dispose(): void {
    this.scene.remove(this.pts);
    this.geo.dispose();
    this.mat.dispose();
  }
}

const LAVA_BUBBLE_COUNT = 14;
const LAVA_EMBER_COUNT = 64;
const LAVA_EMBER_BURST = 28; // bara yang disemburkan saat pemain terkena lava
const LAVA_SPRITE_SPARK_COUNT = 12;

interface LavaBubble {
  mesh: THREE.Mesh;
  ang: number;
  rad: number;
  phase: number;
  speed: number;
  maxScale: number;
}

interface LavaEmber {
  x: number;
  y: number;
  z: number;
  rad: number;
  ang: number;
  angVel: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface LavaSparkSprite {
  sprite: THREE.Sprite;
  rad: number;
  ang: number;
  angVel: number;
  yOff: number;
  vy: number;
  phase: number;
  baseScale: number;
}

export class LavaFloor {
  private readonly scene: THREE.Scene;
  private readonly group = new THREE.Group();
  private readonly surfGeo: THREE.RingGeometry;
  private readonly surfMat: THREE.ShaderMaterial;
  private readonly surfMesh: THREE.Mesh;

  private readonly bubbleGeo: THREE.IcosahedronGeometry;
  private readonly bubbleMat: THREE.MeshBasicMaterial;
  private readonly bubbles: LavaBubble[] = [];

  private readonly emberGeo = new THREE.BufferGeometry();
  private readonly emberArr = new Float32Array(LAVA_EMBER_COUNT * 3);
  private readonly emberMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 2.8,
    sizeAttenuation: false,
    fog: false,
  });
  private readonly emberPts: THREE.Points;
  private readonly embers: LavaEmber[] = [];

  private readonly sparkSprites: LavaSparkSprite[] = [];
  private readonly tmpPos = new THREE.Vector3();

  constructor(scene: THREE.Scene, textures: SharedTextures) {
    this.scene = scene;

    this.surfGeo = new THREE.RingGeometry(0.4, WALL_R + 0.5, 48, 18);
    this.surfGeo.rotateX(-Math.PI / 2);

    this.surfMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uGlow: { value: 0.5 },
      },
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldXZ;
        void main() {
          vec3 p = position;
          float r = length(p.xz);
          float w1 = sin(p.x * 0.55 + uTime * 2.1) * cos(p.z * 0.55 - uTime * 1.65) * 0.16;
          float w2 = sin(r * 1.25 - uTime * 2.9) * 0.085;
          float w3 = cos((p.x - p.z) * 0.9 + uTime * 2.4) * 0.06;
          p.y += w1 + w2 + w3;
          vWorldXZ = vec3(p.x, p.y, p.z);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uGlow;
        varying vec3 vWorldXZ;
        void main() {
          vec2 p = vWorldXZ.xz;
          float r = length(p);
          float t = uTime;
          float f1 = sin(p.x * 0.85 + t * 1.35) * cos(p.y * 0.85 - t * 1.15);
          float f2 = sin((p.x + p.y) * 1.45 - t * 2.05) * cos((p.x - p.y) * 1.35 + t * 1.65);
          float f3 = sin(p.x * 2.4 - p.y * 1.9 + t * 2.6) * 0.5;
          float cell = abs(f1 * 0.52 + f2 * 0.36 + f3 * 0.12);
          float vBase = clamp(1.0 - cell * 1.35, 0.0, 1.0);
          float vein = vBase * vBase;
          float crust = smoothstep(0.35, 0.85, cell);
          float crest = smoothstep(0.05, 0.24, vWorldXZ.y);
          float dr = (r - 2.15) * 1.4;
          float trunkRing = exp(-(dr * dr)) * 0.65;
          float wallRing = smoothstep(17.5, 20.0, r) * 0.45;
          float lum = mix(0.14, 0.42, 1.0 - crust) + vein * 0.72 + crest * 0.28 + trunkRing + wallRing;
          lum *= mix(0.62, 1.18, uGlow);
          lum = clamp(lum, 0.1, 1.0);
          gl_FragColor = vec4(vec3(lum), 1.0);
        }
      `,
      side: THREE.DoubleSide,
      fog: false,
    });

    this.surfMesh = new THREE.Mesh(this.surfGeo, this.surfMat);
    this.surfMesh.frustumCulled = false;
    this.group.add(this.surfMesh);

    this.bubbleGeo = new THREE.IcosahedronGeometry(0.34, 0);
    this.bubbleMat = new THREE.MeshBasicMaterial({
      color: 0xf4f4f4,
      fog: false,
    });
    for (let i = 0; i < LAVA_BUBBLE_COUNT; i++) {
      const mesh = new THREE.Mesh(this.bubbleGeo, this.bubbleMat);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.bubbles.push({
        mesh,
        ang: (i / LAVA_BUBBLE_COUNT) * TAU + Math.random() * 0.4,
        rad: 2.3 + Math.random() * 7.8,
        phase: Math.random(),
        speed: 0.42 + Math.random() * 0.48,
        maxScale: 0.65 + Math.random() * 0.95,
      });
    }

    scene.add(this.group);

    for (let i = 0; i < LAVA_EMBER_COUNT; i++) {
      const ang = Math.random() * TAU;
      const rad = 2.0 + Math.random() * 9.5;
      this.embers.push({
        x: 0,
        y: -999,
        z: 0,
        rad,
        ang,
        angVel: (Math.random() < 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.75),
        vy: 1.8 + Math.random() * 2.6,
        life: Math.random() * 3.5,
        maxLife: 2.4 + Math.random() * 2.4,
      });
      this.emberArr[i * 3 + 1] = -999;
    }
    this.emberGeo.setAttribute('position', new THREE.BufferAttribute(this.emberArr, 3));
    this.emberPts = new THREE.Points(this.emberGeo, this.emberMat);
    this.emberPts.frustumCulled = false;
    scene.add(this.emberPts);

    for (let i = 0; i < LAVA_SPRITE_SPARK_COUNT; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: textures.glow,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          transparent: true,
          opacity: 0.65,
        }),
      );
      sprite.frustumCulled = false;
      scene.add(sprite);
      this.sparkSprites.push({
        sprite,
        rad: 2.2 + Math.random() * 6.8,
        ang: (i / LAVA_SPRITE_SPARK_COUNT) * TAU,
        angVel: (Math.random() < 0.5 ? 1 : -1) * (0.4 + Math.random() * 0.7),
        yOff: Math.random() * 11,
        vy: 1.6 + Math.random() * 2.2,
        phase: Math.random() * TAU,
        baseScale: 0.42 + Math.random() * 0.52,
      });
    }
  }

  // Memicu semburan bara dari permukaan lava dekat pemain (dipanggil saat terkena lava).
  public burst(playerAng: number, lavaY: number): void {
    const n = Math.min(LAVA_EMBER_BURST, LAVA_EMBER_COUNT);
    for (let i = 0; i < n; i++) {
      const e = this.embers[i];
      e.life = 0;
      e.maxLife = 1.6 + Math.random() * 1.8;
      e.ang = playerAng + (Math.random() - 0.5) * 0.9;
      e.rad = PATH_R * (0.55 + Math.random() * 0.45);
      e.y = lavaY + Math.random() * 0.4;
      e.vy = 3.4 + Math.random() * 3.6;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    lavaY: number,
    playerY: number,
    visible: boolean,
  ): void {
    this.group.visible = visible;
    this.emberPts.visible = visible;
    for (const s of this.sparkSprites) s.sprite.visible = visible;
    if (!visible) return;

    this.group.position.y = lavaY;
    const dist = Math.max(0, playerY - lavaY);
    const closeness = clamp(1 - dist / 16, 0, 1);

    this.surfMat.uniforms.uTime.value = elapsed;
    this.surfMat.uniforms.uGlow.value = closeness;

    for (const b of this.bubbles) {
      b.phase += dt * b.speed * (1 + closeness * 0.5);
      if (b.phase >= 1) {
        b.phase -= 1;
        b.ang = Math.random() * TAU;
        b.rad = 2.2 + Math.random() * 8.2;
      }
      const p = b.phase;
      const dome = p < 0.78 ? smoothstep01(p / 0.78) : 1 - smoothstep01((p - 0.78) / 0.22);
      const s = b.maxScale * dome;
      polar(b.rad, b.ang, dome * 0.14, this.tmpPos);
      b.mesh.position.copy(this.tmpPos);
      b.mesh.scale.set(s * 1.15, Math.max(0.05, s * 0.72), s * 1.15);
    }

    const speedBoost = 1 + closeness * 0.85;
    for (let i = 0; i < LAVA_EMBER_COUNT; i++) {
      const e = this.embers[i];
      e.life += dt;
      if (e.life >= e.maxLife || e.y < lavaY - 1 || e.y > playerY + 8) {
        e.life = 0;
        e.maxLife = 2.2 + Math.random() * 2.4;
        e.ang = Math.random() * TAU;
        e.rad = 1.9 + Math.random() * 9.5;
        e.y = lavaY + Math.random() * 0.5;
        e.vy = (1.9 + Math.random() * 2.5) * speedBoost;
      } else {
        e.ang += e.angVel * dt;
        e.y += e.vy * dt;
      }
      const swayRad = e.rad + Math.sin(elapsed * 2.4 + i) * 0.35;
      polar(swayRad, e.ang, e.y, this.tmpPos);
      this.emberArr.set([this.tmpPos.x, this.tmpPos.y, this.tmpPos.z], i * 3);
    }
    (this.emberGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    const maxSparkH = Math.max(9, dist + 5);
    for (const sp of this.sparkSprites) {
      sp.yOff += sp.vy * speedBoost * dt;
      sp.ang += sp.angVel * dt;
      if (sp.yOff > maxSparkH) {
        sp.yOff = Math.random() * 0.6;
        sp.ang = Math.random() * TAU;
        sp.rad = 2.1 + Math.random() * 7.2;
      }
      const lifeRatio = clamp(sp.yOff / maxSparkH, 0, 1);
      const fade = smoothstep01(sp.yOff / 0.8) * (1 - smoothstep01((lifeRatio - 0.65) / 0.35));
      const pulse = 0.85 + 0.25 * Math.sin(elapsed * 9 + sp.phase);
      polar(sp.rad + Math.sin(elapsed * 2 + sp.phase) * 0.3, sp.ang, lavaY + sp.yOff, this.tmpPos);
      sp.sprite.position.copy(this.tmpPos);
      sp.sprite.scale.setScalar(sp.baseScale * (0.65 + closeness * 0.75) * pulse * fade);
      sp.sprite.material.opacity = (0.35 + closeness * 0.55) * fade;
    }
  }

  public dispose(): void {
    this.scene.remove(this.group, this.emberPts);
    this.surfGeo.dispose();
    this.surfMat.dispose();
    this.bubbleGeo.dispose();
    this.bubbleMat.dispose();
    this.emberGeo.dispose();
    this.emberMat.dispose();
    for (const s of this.sparkSprites) {
      this.scene.remove(s.sprite);
      s.sprite.material.dispose();
    }
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DT,
  PATH_R,
  SPT,
  STEP_H,
  TAU,
  WALL_R,
  clamp,
  easeInOutQuad,
  getAltitudeTier,
  lerp,
  polar,
  rngFor,
  smoothrange,
  stairHazardType,
  stairPosition,
  stepAngle,
  trunkRadius,
} from './constants';
import { CyclopsArm } from './cyclopsArm';
import type { WorldMaterials } from './materials';
import type { ChunkData, TowerWindow } from './world';

const CW = 192;
const CH = 384;

const WARN_DUR = 2.0;
const TELEGRAPH_DUR = 1.75;
const SNAP_DUR = 0.72;
const RECOIL_DUR = 0.95;

export type CyclopsGrabPhase = 'idle' | 'warning' | 'telegraph' | 'snap' | 'recoil';

export interface CyclopsUpdateCallbacks {
  onPeek: () => void;
  onGazeStart: () => void;
  onGrabWarning: (escapeStep: number) => void;
  onGrabCancelHidden: () => void;
  onGrabTelegraph: () => void;
  onGrabDodge: () => void;
  onGrabHit: () => void;
}

export class CyclopsWatcher {
  public readonly texture: THREE.CanvasTexture;
  public gazeTimer = 0;
  public grabPhase: CyclopsGrabPhase = 'idle';
  public grabTimer = 0;
  public grabTargetK = -1;
  public escapeStep = -1;
  public playerHidden = false;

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
  private grabCd = 11;
  private activeWin: TowerWindow | null = null;

  private readonly cv3 = new THREE.Vector3();
  private readonly cv4 = new THREE.Vector3();
  private readonly ray = new THREE.Raycaster();
  private readonly rayDir = new THREE.Vector3();
  private readonly winOrigin = new THREE.Vector3();
  private readonly winEye = new THREE.Vector3();
  private readonly heroChest = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private readonly wristPos = new THREE.Vector3();
  private readonly radialOut = new THREE.Vector3();
  private readonly tmpStepPos = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpSide = new THREE.Vector3();
  private readonly tmpApex = new THREE.Vector3();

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
      const gazing = this.gazeTimer > 0 || this.grabPhase !== 'idle';
      const warning = this.grabPhase === 'warning';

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
      g.lineWidth = warning ? 3.0 : gazing ? 2.4 : 1.6;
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
      const ir = w * (warning ? 0.14 : 0.12);
      g.fillStyle = warning ? '#222' : '#555';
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
      if (this.grabPhase === 'idle' || this.grabPhase === 'warning') {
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

  public getActiveWindowOrigin(out: THREE.Vector3): boolean {
    if (!this.activeWin) return false;
    this.computeWindowShoulder(this.activeWin);
    out.copy(this.winOrigin);
    return true;
  }

  private computeWindowEye(win: TowerWindow, out: THREE.Vector3): void {
    win.group.getWorldPosition(out);
    this.radialOut.set(out.x, 0, out.z).normalize();
    out.addScaledVector(this.radialOut, -0.2);
    out.y += win.wh[1] * 0.48;
  }

  private isPointHiddenFromWindow(pt: THREE.Vector3, win: TowerWindow): boolean {
    this.computeWindowEye(win, this.winEye);
    const ax = this.winEye.x;
    const az = this.winEye.z;
    const bx = pt.x;
    const bz = pt.z;
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-6 ? clamp(-(ax * dx + az * dz) / lenSq, 0, 1) : 0;
    if (t <= 0.08 || t >= 0.98) return false;
    const cx = ax + dx * t;
    const cz = az + dz * t;
    const cy = lerp(this.winEye.y, pt.y, t);
    const closestR = Math.hypot(cx, cz);
    const occludeR = trunkRadius(cy) + 0.08;
    return closestR <= occludeR;
  }

  private isStepHiddenFromWindow(k: number, win: TowerWindow): boolean {
    stairPosition(k, this.tmpStepPos);
    this.tmpStepPos.y += 0.85;
    return this.isPointHiddenFromWindow(this.tmpStepPos, win);
  }

  private findEscapeStep(playerIdx: number, win: TowerWindow, maxReachSteps: number): number | null {
    let fallbackCrack: number | null = null;
    for (let d = 1; d <= maxReachSteps; d++) {
      for (const sgn of [1, -1] as const) {
        const k = playerIdx + d * sgn;
        if (k < 0) continue;
        if (this.isStepHiddenFromWindow(k, win)) {
          if (stairHazardType(k) !== 'crack') {
            return k;
          }
          if (fallbackCrack === null) fallbackCrack = k;
        }
      }
    }
    return fallbackCrack;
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
      this.grabPhase = 'idle';
      this.escapeStep = -1;
      this.playerHidden = false;
      this.arm.root.visible = false;
    }

    const tier = getAltitudeTier(opts.playerIdx);
    this.timer -= dt;
    if (this.mode === 'hide') {
      this.vis = Math.max(0, this.vis - dt / 0.7);
      this.gazeTimer = 0;
      if (this.grabPhase !== 'idle') {
        this.grabPhase = 'idle';
        this.escapeStep = -1;
        this.playerHidden = false;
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
          this.grabCd = Math.max(3.2, 5.5 + Math.random() * 3.5 - tier * 0.7);
          callbacks.onPeek();
        } else {
          this.timer = 1.2;
        }
      }
    } else {
      this.vis = Math.min(1, this.vis + dt / 2.0);
      if (this.timer <= 0 && this.grabPhase === 'idle') {
        this.mode = 'hide';
        this.timer = Math.max(2.6, 6 + Math.random() * 8 - tier * 1.1);
      }
    }

    this.nextBlink -= dt;
    if (
      this.nextBlink <= 0 &&
      this.vis > 0.6 &&
      this.gazeTimer <= 0 &&
      this.grabPhase === 'idle'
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

    // Piercing gaze event
    if (opts.started && this.activeWin && this.vis > 0.85 && this.grabPhase === 'idle') {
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

    this.heroChest.copy(root);
    this.heroChest.y += 0.85;

    // Giant arm grab sequence with 2s pre-grab warning & hiding behind trunk
    if (opts.started && this.activeWin && this.vis > 0.9 && opts.playerIdx >= 10) {
      if (this.grabPhase === 'idle') {
        this.grabCd -= dt;
        if (this.grabCd <= 0 && !opts.stationHere && !opts.putting && !opts.isFalling) {
          const currentlyHidden =
            this.isPointHiddenFromWindow(this.heroChest, this.activeWin) ||
            this.isStepHiddenFromWindow(opts.playerIdx, this.activeWin);
          const maxReach = clamp(Math.floor(1.85 / Math.max(0.28, opts.estStepDur)), 2, 5);
          const esc = currentlyHidden
            ? null
            : this.findEscapeStep(opts.playerIdx, this.activeWin, maxReach);
          if (esc !== null) {
            this.grabPhase = 'warning';
            this.grabTimer = WARN_DUR;
            this.escapeStep = esc;
            this.playerHidden = false;
            this.gazeTimer = 0;
            this.arm.root.visible = false;
            this.timer = Math.max(this.timer, 5);
            callbacks.onGrabWarning(esc);
          } else {
            this.grabCd = 1.0;
          }
        }
      } else if (this.grabPhase === 'warning') {
        this.grabTimer -= dt;
        this.arm.root.visible = false;
        this.timer = Math.max(this.timer, 4);
        this.playerHidden =
          this.isPointHiddenFromWindow(this.heroChest, this.activeWin) ||
          this.isStepHiddenFromWindow(opts.playerIdx, this.activeWin);

        if (this.grabTimer <= 0) {
          if (this.playerHidden || opts.stationHere) {
            this.grabPhase = 'idle';
            this.escapeStep = -1;
            this.playerHidden = false;
            this.grabCd = Math.max(5.2, 9 + Math.random() * 4 - tier * 1.25);
            callbacks.onGrabCancelHidden();
          } else {
            this.grabPhase = 'telegraph';
            this.grabTimer = TELEGRAPH_DUR;
            this.grabTargetK = opts.playerIdx;
            this.escapeStep = -1;
            this.playerHidden = false;
            callbacks.onGrabTelegraph();
          }
        }
      } else if (this.grabPhase === 'telegraph') {
        this.grabTimer -= dt;
        const p = 1 - clamp(this.grabTimer / TELEGRAPH_DUR, 0, 1);
        this.computeWindowShoulder(this.activeWin);
        stairPosition(this.grabTargetK, this.targetPos);
        this.targetPos.y += 0.82;

        // Start emerging from the window sill (>= 0.14) so span is always well-defined
        const reach =
          p < 0.72
            ? lerp(0.14, 0.78, smoothrange(0, 0.72, p))
            : lerp(0.78, 0.92, smoothrange(0.72, 1, p));
        const hover = Math.sin(p * Math.PI) * 1.05 + Math.sin(elapsed * 19) * 0.1;
        const sway = Math.sin(elapsed * 9) * 0.34 * (1 - p * 0.5);

        this.wristPos.copy(this.winOrigin).lerp(this.targetPos, reach);
        this.wristPos.y += hover;
        const tAng = stepAngle(this.grabTargetK);
        this.wristPos.x += Math.cos(tAng) * sway;
        this.wristPos.z += Math.sin(tAng) * sway;

        const spread = smoothrange(0.15, 0.85, p);
        const preCurl = p > 0.82 ? smoothrange(0.82, 1, p) * 0.2 : 0;
        const roll = Math.sin(elapsed * 7) * 0.24;

        this.arm.root.visible = true;
        this.arm.pose(this.winOrigin, this.wristPos, this.targetPos, spread, preCurl, roll, elapsed);

        if (this.grabTimer <= 0) {
          const hiddenNow =
            this.isPointHiddenFromWindow(this.heroChest, this.activeWin) ||
            this.isStepHiddenFromWindow(opts.playerIdx, this.activeWin);
          if (Math.abs(opts.playerIdx - this.grabTargetK) <= 1 && !opts.stationHere && !hiddenNow) {
            this.grabPhase = 'snap';
            this.grabTimer = SNAP_DUR;
            callbacks.onGrabHit();
            return;
          }
          this.grabPhase = 'recoil';
          this.grabTimer = RECOIL_DUR;
          callbacks.onGrabDodge();
        }
      } else if (this.grabPhase === 'snap') {
        this.grabTimer -= dt;
        const p = clamp(1 - this.grabTimer / SNAP_DUR, 0, 1);
        this.computeWindowShoulder(this.activeWin);
        stairPosition(this.grabTargetK, this.targetPos);
        this.targetPos.y += 0.72;

        if (p < 0.24) {
          const sp = smoothrange(0, 0.24, p);
          this.wristPos.copy(this.targetPos);
          this.wristPos.y += (1 - sp) * 0.35;
          this.arm.pose(
            this.winOrigin,
            this.wristPos,
            this.targetPos,
            1 - sp,
            sp,
            lerp(0.22, -0.32, sp),
            elapsed,
          );
        } else {
          const rp = easeInOutQuad((p - 0.24) / 0.76);
          this.wristPos.copy(this.targetPos).lerp(this.winOrigin, lerp(0, 0.86, rp));
          this.wristPos.y += Math.sin(rp * Math.PI) * 0.45;
          this.arm.pose(
            this.winOrigin,
            this.wristPos,
            this.targetPos,
            0,
            1,
            -0.32 + rp * 0.45,
            elapsed,
          );
        }

        if (this.grabTimer <= 0) {
          this.grabPhase = 'idle';
          this.arm.root.visible = false;
          this.grabCd = Math.max(5.6, 11 + Math.random() * 5 - tier * 1.4);
        }
      } else if (this.grabPhase === 'recoil') {
        this.grabTimer -= dt;
        const p = clamp(1 - this.grabTimer / RECOIL_DUR, 0, 1);
        this.computeWindowShoulder(this.activeWin);
        stairPosition(this.grabTargetK, this.targetPos);
        this.targetPos.y += 0.72;

        // Outward side normal for violent bounce-back arc away from trunk & target
        this.tmpDir.subVectors(this.targetPos, this.winOrigin);
        this.tmpSide.set(-this.tmpDir.z, 0, this.tmpDir.x);
        if (this.tmpSide.lengthSq() < 1e-4) this.tmpSide.set(1, 0, 0);
        else this.tmpSide.normalize();
        const midDot =
          this.tmpSide.x * ((this.winOrigin.x + this.targetPos.x) * 0.5) +
          this.tmpSide.z * ((this.winOrigin.z + this.targetPos.z) * 0.5);
        if (midDot < 0) this.tmpSide.multiplyScalar(-1);

        let spread = 0.4;
        let curl = 0.5;
        let roll = 0;

        if (p < 0.16) {
          // Lunge and slam empty / hit boundary
          const sp = smoothrange(0, 0.16, p);
          this.wristPos.copy(this.targetPos);
          this.wristPos.y += (1 - sp) * 0.22;
          spread = lerp(0.8, 0.12, sp);
          curl = lerp(0.2, 0.86, sp);
          roll = lerp(0.15, -0.36, sp);
        } else if (p < 0.58) {
          // Violent elastic bounce-back ("terpental") with splayed fingers & shock tremor
          const bt = (p - 0.16) / 0.42;
          const arc = Math.sin(bt * Math.PI);
          const tremor = Math.sin(bt * 28) * (1 - bt) * 0.28;
          this.wristPos.copy(this.targetPos).lerp(this.winOrigin, smoothrange(0.16, 0.58, p) * 0.48);
          this.wristPos.y += arc * 2.1 + tremor * 0.6;
          this.wristPos.addScaledVector(this.tmpSide, arc * 1.65 + tremor);
          const openF = smoothrange(0.16, 0.34, p);
          spread = lerp(0.12, 1.25, openF);
          curl = lerp(0.86, 0.05, openF);
          roll = lerp(-0.36, 0.95, bt) + tremor * 1.4;
        } else {
          // Flailing retreat back into window
          const rt = easeInOutQuad((p - 0.58) / 0.42);
          this.tmpApex.copy(this.targetPos).lerp(this.winOrigin, 0.48);
          this.wristPos.copy(this.tmpApex).lerp(this.winOrigin, lerp(0, 0.92, rt));
          this.wristPos.y += Math.sin((1 - rt) * Math.PI * 0.5) * 0.45;
          spread = lerp(1.25, 0.28, rt);
          curl = 0.14 + Math.sin(elapsed * 22) * 0.12;
          roll = lerp(0.95, 0.1, rt);
        }

        this.arm.root.visible = true;
        this.arm.pose(this.winOrigin, this.wristPos, this.targetPos, spread, curl, roll, elapsed);

        if (this.grabTimer <= 0) {
          this.grabPhase = 'idle';
          this.arm.root.visible = false;
          this.grabCd = Math.max(5.4, 10 + Math.random() * 5 - tier * 1.35);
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
      ((opts.isFalling || this.gazeTimer > 0 || this.grabPhase === 'warning' ? 1 : 0) - this.dil) *
      Math.min(1, dt * 2.5);
    this.acc += dt;
    if (this.acc > 0.05 && (this.vis > 0 || this.drawn)) {
      this.acc = 0;
      this.draw();
      this.drawn = this.vis > 0;
    }
  }

  public updateGameOverSnap(dt: number, elapsed: number): void {
    if (this.grabPhase !== 'snap' || !this.activeWin) return;
    this.grabTimer = Math.max(0, this.grabTimer - dt);
    const p = clamp(1 - this.grabTimer / SNAP_DUR, 0, 1);
    this.computeWindowShoulder(this.activeWin);
    stairPosition(this.grabTargetK, this.targetPos);
    this.targetPos.y += 0.72;
    const rp = easeInOutQuad(clamp((p - 0.24) / 0.76, 0, 1));
    this.wristPos.copy(this.targetPos).lerp(this.winOrigin, lerp(0, 0.86, rp));
    this.arm.pose(this.winOrigin, this.wristPos, this.targetPos, 0, 1, -0.32 + rp * 0.45, elapsed);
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
    this.grabPhase = 'idle';
    this.grabTimer = 0;
    this.grabCd = 11;
    this.escapeStep = -1;
    this.playerHidden = false;
    this.arm.root.visible = false;
    this.draw();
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
  hand: THREE.Group;
}

interface BatEntity {
  g: THREE.Group;
  pivots: BatPivot[];
  ang: number;
  rad: number;
  w: number;
  yo: number;
  y: number;
  ph: number;
  fr: number;
}

function makeScallopedQuad(
  p00: [number, number, number],
  p10: [number, number, number],
  p01: [number, number, number],
  p11: [number, number, number],
  scallop: number,
  camber: number,
  sx: number,
  segU = 5,
  segV = 4,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const arch = Math.sin(Math.PI * v) * camber;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const topX = lerp(p00[0], p10[0], u);
      const topY = lerp(p00[1], p10[1], u);
      const topZ = lerp(p00[2], p10[2], u);
      const botX = lerp(p01[0], p11[0], u);
      const botY = lerp(p01[1], p11[1], u);
      const botZ = lerp(p01[2], p11[2], u);
      const sc = Math.sin(Math.PI * u) * scallop * (v * v);
      const x = lerp(topX, botX, v) - sx * sc * 0.12;
      const y = lerp(topY, botY, v) + arch * Math.sin(Math.PI * (0.15 + 0.7 * u)) + sc * 0.18;
      const z = lerp(topZ, botZ, v) + sc;
      pos.push(x, y, z);
      uv.push(u, v);
    }
  }

  const row = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      if (sx > 0) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makeWingSpar(
  a: [number, number, number],
  b: [number, number, number],
  r0: number,
  r1: number,
): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(va.x, va.y, va.z);
  const nonIndexed = g.index ? g.toNonIndexed() : g;
  if (nonIndexed !== g) g.dispose();
  return nonIndexed;
}

function mergeAndDispose(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepped = parts.map((p) => {
    const out = p.index ? p.toNonIndexed() : p;
    if (out !== p) p.dispose();
    return out;
  });
  const merged = mergeGeometries(prepped);
  for (const p of prepped) p.dispose();
  return merged;
}

export class BatFlock {
  private readonly bats: BatEntity[] = [];
  private readonly scene: THREE.Scene;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly batBodyMat = new THREE.MeshStandardMaterial({
    color: 0xdedede,
    emissive: 0x3a3a3a,
    roughness: 0.88,
    flatShading: true,
  });
  private readonly batBoneMat = new THREE.MeshStandardMaterial({
    color: 0xebebeb,
    emissive: 0x484848,
    roughness: 0.8,
  });
  private readonly batWingMat = new THREE.MeshStandardMaterial({
    color: 0xb2b2b2,
    emissive: 0x282828,
    roughness: 0.92,
    side: THREE.DoubleSide,
  });

  private readonly lookVec = new THREE.Vector3();
  private readonly diffVec = new THREE.Vector3();
  private readonly posVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, initialCamY: number) {
    this.scene = scene;
    for (let i = 0; i < 6; i++) {
      const { g, pivots } = this.buildBatMesh();
      g.scale.setScalar(0.86 + (i % 3) * 0.16);
      scene.add(g);
      this.bats.push({
        g,
        pivots,
        ang: Math.random() * TAU,
        rad: 6.5 + Math.random() * 9,
        w: (0.18 + Math.random() * 0.25) * (Math.random() < 0.5 ? -1 : 1),
        yo: -4 + Math.random() * 10,
        y: initialCamY + i,
        ph: Math.random() * 9,
        fr: 10.5 + Math.random() * 3.5,
      });
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private buildBatMesh(): { g: THREE.Group; pivots: BatPivot[] } {
    const g = new THREE.Group();

    const torsoG = this.trackGeo(new THREE.SphereGeometry(0.095, 10, 8));
    const tp = torsoG.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      let x = tp.getX(i);
      let y = tp.getY(i);
      let z = tp.getZ(i);
      const taper = z < 0 ? 1 + z * 2.6 : 1 - z * 1.1;
      x *= 0.86 * Math.max(0.42, taper);
      y *= 0.78 * Math.max(0.45, taper);
      z *= 1.65;
      tp.setXYZ(i, x, y, z);
    }
    torsoG.computeVertexNormals();
    const torso = new THREE.Mesh(torsoG, this.batBodyMat);
    torso.position.set(0, 0, -0.01);
    g.add(torso);

    const head = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.064, 9, 7)),
      this.batBodyMat,
    );
    head.scale.set(0.92, 0.88, 1.08);
    head.position.set(0, 0.028, 0.145);
    g.add(head);

    const snout = new THREE.Mesh(
      this.trackGeo(new THREE.ConeGeometry(0.032, 0.065, 6)),
      this.batBodyMat,
    );
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.016, 0.21);
    g.add(snout);

    for (const sx of [1, -1]) {
      const earG = this.trackGeo(new THREE.ConeGeometry(0.028, 0.095, 5));
      earG.scale(1, 1, 0.52);
      const ear = new THREE.Mesh(earG, this.batBoneMat);
      ear.position.set(sx * 0.038, 0.092, 0.145);
      ear.rotation.set(0.26, sx * 0.18, -sx * 0.34);
      g.add(ear);
    }

    const tailMem = this.trackGeo(
      mergeAndDispose([
        makeScallopedQuad([0, -0.005, -0.13], [0.052, -0.012, -0.22], [0, -0.012, -0.235], [0.052, -0.012, -0.22], 0.028, 0.006, 1, 3, 2),
        makeScallopedQuad([0, -0.005, -0.13], [-0.052, -0.012, -0.22], [0, -0.012, -0.235], [-0.052, -0.012, -0.22], 0.028, 0.006, -1, 3, 2),
      ]),
    );
    const tailBones = this.trackGeo(
      mergeAndDispose([
        makeWingSpar([0.03, -0.01, -0.12], [0.054, -0.014, -0.23], 0.009, 0.005),
        makeWingSpar([-0.03, -0.01, -0.12], [-0.054, -0.014, -0.23], 0.009, 0.005),
      ]),
    );
    g.add(new THREE.Mesh(tailMem, this.batWingMat), new THREE.Mesh(tailBones, this.batBoneMat));

    const pivots = [1, -1].map((sx) => {
      const armPivot = new THREE.Group();
      armPivot.position.set(sx * 0.055, 0.026, 0.055);
      g.add(armPivot);

      const wrist: [number, number, number] = [sx * 0.31, 0.036, 0.075];
      const elbowRear: [number, number, number] = [sx * 0.27, -0.026, -0.19];
      const innerMem = this.trackGeo(
        makeScallopedQuad([0, 0.006, 0.06], wrist, [0, -0.018, -0.15], elbowRear, 0.055, 0.028, sx, 5, 4),
      );
      armPivot.add(new THREE.Mesh(innerMem, this.batWingMat));

      const armBones = this.trackGeo(
        mergeAndDispose([
          makeWingSpar([0, 0, 0], wrist, 0.015, 0.011),
          makeWingSpar(wrist, [wrist[0] + sx * 0.018, wrist[1] + 0.026, wrist[2] + 0.035], 0.008, 0.003),
        ]),
      );
      armPivot.add(new THREE.Mesh(armBones, this.batBoneMat));

      const handPivot = new THREE.Group();
      handPivot.position.set(...wrist);
      armPivot.add(handPivot);

      const fTip: [number, number, number] = [sx * 0.52, -0.012, -0.065];
      const fMid: [number, number, number] = [sx * 0.39, -0.038, -0.245];
      const fInn: [number, number, number] = [sx * 0.13, -0.048, -0.305];
      const fRoot: [number, number, number] = [-sx * 0.04, -0.062, -0.265];

      const outerMem = this.trackGeo(
        mergeAndDispose([
          makeScallopedQuad([0, 0, 0], fTip, fMid, fTip, 0.048, 0.022, sx, 5, 4),
          makeScallopedQuad([0, 0, 0], fMid, fInn, fMid, 0.062, 0.02, sx, 5, 4),
          makeScallopedQuad([0, 0, 0], fInn, fRoot, fInn, 0.058, 0.016, sx, 4, 4),
        ]),
      );
      handPivot.add(new THREE.Mesh(outerMem, this.batWingMat));

      const fingerBones = this.trackGeo(
        mergeAndDispose([
          makeWingSpar([0, 0, 0], fTip, 0.01, 0.004),
          makeWingSpar([0, 0, 0], fMid, 0.009, 0.0035),
          makeWingSpar([0, 0, 0], fInn, 0.008, 0.0035),
        ]),
      );
      handPivot.add(new THREE.Mesh(fingerBones, this.batBoneMat));

      return { sx, arm: armPivot, hand: handPivot };
    });

    return { g, pivots };
  }

  public update(dt: number, elapsed: number, camY: number, camera: THREE.PerspectiveCamera): void {
    for (const b of this.bats) {
      const w = b.w * (1 + 0.5 * Math.sin(elapsed * 0.6 + b.ph));
      b.ang += w * dt;
      const rad = b.rad + Math.sin(elapsed * 0.45 + b.ph) * 2.2;
      const glide = smoothrange(-0.55, -0.82, Math.sin(elapsed * 0.85 + b.ph));
      const phase = elapsed * b.fr + b.ph;
      const raw = Math.sin(phase) + 0.22 * Math.sin(2 * phase);
      const flap = lerp(raw * 0.62, 0.14, glide);
      const upstroke = Math.max(0, Math.sin(phase));
      const handFold = lerp(-upstroke * 0.52 + Math.max(0, -Math.sin(phase)) * 0.14, -0.08, glide);
      const handSweep = lerp(-upstroke * 0.22, -0.16, glide);
      const bob = -Math.sin(phase - 0.55) * 0.045 * (1 - glide);

      b.y += (camY + b.yo + Math.sin(elapsed * 1.3 + b.ph) * 1.4 - b.y) * Math.min(1, dt * 0.8);
      polar(rad, b.ang, b.y + bob, this.posVec);
      b.g.position.copy(this.posVec);

      this.diffVec.copy(b.g.position).sub(camera.position);
      if (this.diffVec.length() < 7) {
        b.g.position.copy(camera.position).addScaledVector(this.diffVec.normalize(), 7);
      }

      const dir = Math.sign(w);
      const tx = -Math.sin(b.ang) * dir;
      const tz = Math.cos(b.ang) * dir;
      const climb =
        Math.cos(elapsed * 1.3 + b.ph) * 0.25 + Math.cos(phase - 0.55) * 0.12 * (1 - glide);
      this.lookVec.set(b.g.position.x + tx, b.g.position.y + climb, b.g.position.z + tz);
      b.g.lookAt(this.lookVec);
      b.g.rotateZ((-0.28 - 0.14 * glide) * dir);

      for (const p of b.pivots) {
        p.arm.rotation.z = p.sx * flap;
        p.arm.rotation.y = p.sx * lerp(0.06 * Math.sin(phase), -0.08, glide);
        p.hand.rotation.z = p.sx * handFold;
        p.hand.rotation.y = p.sx * handSweep;
      }
    }
  }

  public dispose(): void {
    for (const b of this.bats) this.scene.remove(b.g);
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    this.batBodyMat.dispose();
    this.batBoneMat.dispose();
    this.batWingMat.dispose();
  }
}

interface SnakeEntity {
  g: THREE.Group;
  segs: THREE.Mesh[];
  head: THREE.Mesh;
  tongue: THREE.LineSegments;
  pts: THREE.Vector3[];
  mode: 'stair' | 'tree';
  u: number;
  dir: number;
  spd: number;
  baseR: number;
  y: number;
  ang: number;
  va: number;
  waveFreq: number;
  phase: number;
}

const stairSurfaceY = (u: number): number => {
  const k = Math.floor(u);
  const f = u - k;
  return (k + 1 + smoothrange(0.35, 0.65, f)) * STEP_H;
};

export class SnakeFlock {
  private readonly snakes: SnakeEntity[] = [];
  private readonly scene: THREE.Scene;
  private readonly lightMat = new THREE.MeshStandardMaterial({
    color: 0xeaeaea,
    emissive: 0x363636,
    roughness: 0.78,
    flatShading: true,
  });
  private readonly darkMat = new THREE.MeshStandardMaterial({
    color: 0x383838,
    emissive: 0x121212,
    roughness: 0.88,
    flatShading: true,
  });
  private readonly eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private readonly tongueMat = new THREE.LineBasicMaterial({ color: 0xffffff });
  private readonly segGeo = new THREE.SphereGeometry(1, 8, 6);
  private readonly headGeo = new THREE.SphereGeometry(1, 9, 7);
  private readonly tongueGeo = new THREE.BufferGeometry();
  private readonly midVec = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.tongueGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 0, 0.06, 0, -0.005, 0.17, 0, -0.005, 0.17, 0.024, -0.008, 0.23, 0, -0.005, 0.17, -0.024, -0.008, 0.23],
        3,
      ),
    );

    for (let i = 0; i < 6; i++) {
      const onStair = i % 2 === 0;
      const built = this.buildSnakeMesh();
      this.snakes.push({
        ...built,
        mode: onStair ? 'stair' : 'tree',
        u: 2 + i * 4.5,
        dir: i % 4 < 2 ? 1 : -1,
        spd: onStair ? 0.55 + (i % 3) * 0.16 : 0.26 + (i % 3) * 0.08,
        baseR: onStair ? (i === 0 ? 2.85 : i === 2 ? 4.05 : 3.2) : 0,
        y: 1.5 + i * 2.4,
        ang: (i * 1.9) % TAU,
        va: (i % 2 ? 1 : -1) * (0.14 + (i % 3) * 0.04),
        waveFreq: 3.4 + (i % 3) * 0.7,
        phase: i * 1.7,
      });
    }
  }

  private buildSnakeMesh() {
    const count = 16;
    const g = new THREE.Group();
    const segs: THREE.Mesh[] = [];
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1);
      const thick =
        i === 0
          ? 0.046
          : 0.056 * Math.sin(Math.PI * Math.min(1, 0.16 + f * 0.84)) * (1 - f * 0.52) + 0.011;
      const mat = i % 3 === 1 ? this.darkMat : this.lightMat;
      const m = new THREE.Mesh(this.segGeo, mat);
      m.userData.rx = thick;
      m.userData.ry = thick * 0.76;
      g.add(m);
      segs.push(m);
    }

    const head = new THREE.Mesh(this.headGeo, this.lightMat);
    head.scale.set(0.066, 0.042, 0.095);
    for (const sx of [1, -1]) {
      const eye = new THREE.Mesh(this.segGeo, this.eyeMat);
      eye.scale.setScalar(0.014);
      eye.position.set(sx * 0.044, 0.022, 0.028);
      head.add(eye);
    }
    const tongue = new THREE.LineSegments(this.tongueGeo, this.tongueMat);
    head.add(tongue);
    g.add(head);

    this.scene.add(g);
    return {
      g,
      segs,
      head,
      tongue,
      pts: Array.from({ length: count + 1 }, () => new THREE.Vector3()),
    };
  }

  public update(dt: number, elapsed: number, playerIdx: number, camY: number): void {
    for (const s of this.snakes) {
      const count = s.segs.length;
      if (s.mode === 'stair') {
        if (s.u < playerIdx - 10) {
          s.u = playerIdx + 8 + Math.random() * 6;
          s.dir = -1;
        } else if (s.u > playerIdx + 16) {
          s.u = Math.max(1, playerIdx - 5);
          s.dir = 1;
        }
        if (s.u <= 0.6 && s.dir < 0) s.dir = 1;

        const nearPlayer = Math.abs(s.u - playerIdx) < 2.2;
        s.u += s.dir * s.spd * (nearPlayer ? 1.25 : 1) * dt;

        for (let i = 0; i <= count; i++) {
          const ui = Math.max(0, s.u - s.dir * i * 0.19);
          const sideDodge = Math.abs(ui - playerIdx) < 2.2 ? (s.baseR < PATH_R ? -0.55 : 0.55) : 0;
          const slither = Math.sin(ui * 5.2 - elapsed * s.waveFreq + s.phase) * 0.38;
          const r = clamp(s.baseR + sideDodge + slither, 2.25, 4.55);
          const y = stairSurfaceY(ui) + 0.042;
          polar(r, stepAngle(ui), y, s.pts[i]);
        }
      } else {
        if (s.y < camY - 8) {
          s.y = camY + 8 + Math.random() * 3;
          s.dir = -1;
        } else if (s.y > camY + 11) {
          s.y = Math.max(0.6, camY - 6);
          s.dir = 1;
        }
        if (s.y <= 0.5 && s.dir < 0) s.dir = 1;

        s.y += s.dir * s.spd * dt;
        s.ang += s.va * dt;

        for (let i = 0; i <= count; i++) {
          const sy = Math.max(0.2, s.y - s.dir * i * 0.115);
          const wave = Math.sin(elapsed * s.waveFreq - i * 0.62 + s.phase) * 0.13;
          const sa = s.ang - i * s.va * 0.28 + wave;
          const sr = trunkRadius(sy) + 0.075;
          polar(sr, sa, sy, s.pts[i]);
        }
      }

      for (let i = 0; i < count; i++) {
        const a = s.pts[i];
        const b = s.pts[i + 1];
        const seg = s.segs[i];
        this.midVec.addVectors(a, b).multiplyScalar(0.5);
        seg.position.copy(this.midVec);
        seg.lookAt(b);
        const len = Math.max(0.02, a.distanceTo(b) * 0.68);
        seg.scale.set(seg.userData.rx as number, seg.userData.ry as number, len);
      }

      s.head.position.copy(s.pts[0]);
      this.midVec.copy(s.pts[0]).multiplyScalar(2).sub(s.pts[1]);
      s.head.lookAt(this.midVec);
      const flick = Math.sin(elapsed * 2.3 + s.phase) > 0.78 ? 0.5 + 0.5 * Math.sin(elapsed * 38) : 0;
      s.tongue.visible = flick > 0.05;
      s.tongue.scale.z = 0.35 + 0.75 * flick;
    }
  }

  public dispose(): void {
    for (const s of this.snakes) this.scene.remove(s.g);
    this.segGeo.dispose();
    this.headGeo.dispose();
    this.tongueGeo.dispose();
    this.lightMat.dispose();
    this.darkMat.dispose();
    this.eyeMat.dispose();
    this.tongueMat.dispose();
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

const WIND_COUNT = 28;

export class WindField {
  private readonly particles = Array.from({ length: WIND_COUNT }, () => ({
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
  }));
  private readonly geo = new THREE.BufferGeometry();
  private readonly arr = new Float32Array(WIND_COUNT * 6);
  private readonly mat = new THREE.LineBasicMaterial({ color: 0xffffff, fog: true });
  private readonly mesh: THREE.LineSegments;
  private readonly scene: THREE.Scene;
  private readonly tmpStair = new THREE.Vector3();
  private readonly tmpTang = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.arr, 3));
    this.mesh = new THREE.LineSegments(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  public update(dt: number, activeWindDir: -1 | 1 | null, playerIdx: number, facing: number): void {
    if (activeWindDir !== null && Math.random() < 0.75) {
      const wp = this.particles.find((p) => p.life <= 0);
      if (wp) {
        stairPosition(playerIdx, this.tmpStair);
        const a = stepAngle(playerIdx);
        this.tmpTang.set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(activeWindDir * facing);
        wp.life = 0.45 + Math.random() * 0.25;
        wp.x = this.tmpStair.x - this.tmpTang.x * 3.5 + (Math.random() - 0.5) * 2.2;
        wp.y = this.tmpStair.y + 0.3 + Math.random() * 2.1;
        wp.z = this.tmpStair.z - this.tmpTang.z * 3.5 + (Math.random() - 0.5) * 2.2;
        wp.vx = this.tmpTang.x * 13;
        wp.vy = (Math.random() - 0.5) * 0.6;
        wp.vz = this.tmpTang.z * 13;
      }
    }

    for (let i = 0; i < WIND_COUNT; i++) {
      const p = this.particles[i];
      if (p.life > 0) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        this.arr.set(
          [p.x, p.y, p.z, p.x - p.vx * 0.06, p.y - p.vy * 0.06, p.z - p.vz * 0.06],
          i * 6,
        );
      } else {
        this.arr.set([0, -999, 0, 0, -999, 0], i * 6);
      }
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.scene.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
  }
}

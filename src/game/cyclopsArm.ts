import * as THREE from 'three';
import { clamp, lerp, trunkRadius } from './constants';
import type { WorldMaterials } from './materials';

interface FingerJoints {
  base: THREE.Group;
  mid: THREE.Group;
  tip: THREE.Group;
  knuckle: THREE.Mesh;
  ridge: THREE.Mesh;
  baseX: number;
  baseY: number;
  restZ: number;
  idx: number;
}

export interface CyclopsHoldPose {
  handScale: number;
  thick: number;
  palmFacing: THREE.Vector3;
  palmDir?: THREE.Vector3;
  handSide?: 1 | -1;
}

function createSculptedPalmGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.62, 0.43, 0.86, 12, 4);
  g.translate(0, 0.43, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const t = clamp(y / 0.86, 0, 1);
    const nx = x / 0.62;

    // Flatten palm front-to-back, slightly thicker at wrist heel
    z *= lerp(0.56, 0.43, t);

    // Cup the inner palm (+Z concave) and round the dorsal back (-Z convex)
    const center = Math.max(0, 1 - nx * nx * 1.35);
    const midArch = Math.sin(t * Math.PI);
    z -= center * midArch * (z >= 0 ? 0.085 : 0.065);

    // Subtle knuckle arch across top of palm (higher in center, sloping toward edges)
    if (t > 0.72) {
      const arch = (1 - Math.min(1, nx * nx) * 0.85) * 0.055;
      y += arch * ((t - 0.72) / 0.28);
    }

    // Soften top & bottom rim bevels so the palm doesn't read as a flat cylinder
    const rim = Math.min(t, 1 - t);
    if (rim < 0.08) {
      x *= 0.94;
      z *= 0.88;
    }

    pos.setXYZ(i, x, y, z);
  }
  const nonIndexed = g.toNonIndexed();
  g.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

export class CyclopsArm {
  public readonly root: THREE.Group;
  private readonly scene: THREE.Scene;
  private readonly geometries: THREE.BufferGeometry[] = [];

  private readonly upperPivot: THREE.Group;
  private readonly upperTube: THREE.Mesh;
  private readonly upperRidges: THREE.Mesh[] = [];
  private readonly elbowJoint: THREE.Mesh;
  private readonly forePivot: THREE.Group;
  private readonly foreTube: THREE.Mesh;
  private readonly foreRidges: THREE.Mesh[] = [];
  private readonly wrist: THREE.Group;
  private readonly thenar: THREE.Mesh;
  private readonly hypothenar: THREE.Mesh;
  private readonly fingers: FingerJoints[] = [];
  private readonly thumbMeta: THREE.Group;
  private readonly thumbTip: THREE.Group;
  private activeSide: 1 | -1 = 1;

  private readonly cSpan = new THREE.Vector3();
  private readonly cDir = new THREE.Vector3();
  private readonly cSide = new THREE.Vector3();
  private readonly cMid = new THREE.Vector3();
  private readonly cElbow = new THREE.Vector3();
  private readonly cUSpan = new THREE.Vector3();
  private readonly cFSpan = new THREE.Vector3();
  private readonly cToTarget = new THREE.Vector3();
  private readonly cX = new THREE.Vector3();
  private readonly cY = new THREE.Vector3();
  private readonly cZ = new THREE.Vector3();
  private readonly cPalmAim = new THREE.Vector3();
  private readonly cBasis = new THREE.Matrix4();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly cWrist = new THREE.Vector3();
  private readonly cOut = new THREE.Vector3();
  private readonly cTipCheck = new THREE.Vector3();

  constructor(scene: THREE.Scene, materials: WorldMaterials) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.visible = false;

    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    const cast = (m: THREE.Mesh): THREE.Mesh => {
      m.castShadow = true;
      return m;
    };

    // Upper arm (segment tube scaled separately from dorsal spines)
    this.upperPivot = new THREE.Group();
    const upperGeo = track(new THREE.CylinderGeometry(0.54, 0.74, 1, 8));
    upperGeo.translate(0, 0.5, 0);
    this.upperTube = cast(new THREE.Mesh(upperGeo, materials.claw));
    this.upperPivot.add(this.upperTube);

    const upperSpikeGeo = track(new THREE.ConeGeometry(0.15, 0.46, 5));
    upperSpikeGeo.rotateX(-Math.PI * 0.62);
    for (let i = 0; i < 3; i++) {
      const spike = cast(new THREE.Mesh(upperSpikeGeo, materials.clawNail));
      spike.position.set(0, 0, -0.58);
      this.upperPivot.add(spike);
      this.upperRidges.push(spike);
    }
    this.root.add(this.upperPivot);

    // Elbow joint
    const elbowGeo = track(new THREE.SphereGeometry(0.62, 9, 7));
    this.elbowJoint = cast(new THREE.Mesh(elbowGeo, materials.claw));
    this.root.add(this.elbowJoint);

    // Forearm (tube scaled independently of dorsal ridges)
    this.forePivot = new THREE.Group();
    const foreGeo = track(new THREE.CylinderGeometry(0.38, 0.56, 1, 8));
    foreGeo.translate(0, 0.5, 0);
    this.foreTube = cast(new THREE.Mesh(foreGeo, materials.claw));
    this.forePivot.add(this.foreTube);

    const foreSpikeGeo = track(new THREE.ConeGeometry(0.13, 0.4, 5));
    foreSpikeGeo.rotateX(-Math.PI * 0.6);
    for (let i = 0; i < 3; i++) {
      const ridge = cast(new THREE.Mesh(foreSpikeGeo, materials.clawNail));
      ridge.position.set(0, 0, -0.45);
      this.forePivot.add(ridge);
      this.foreRidges.push(ridge);
    }
    this.root.add(this.forePivot);

    // Sculpted wrist & cupped palm (+Y = fingers, +Z = inner palm)
    this.wrist = new THREE.Group();
    const wristBall = cast(
      new THREE.Mesh(track(new THREE.SphereGeometry(0.42, 9, 7)), materials.claw),
    );
    wristBall.scale.set(1.12, 0.78, 0.72);
    this.wrist.add(wristBall);

    const palmGeo = track(createSculptedPalmGeometry());
    this.wrist.add(cast(new THREE.Mesh(palmGeo, materials.claw)));

    // Fleshy thumb (thenar) & outer heel (hypothenar) pads
    this.thenar = cast(
      new THREE.Mesh(track(new THREE.SphereGeometry(0.28, 8, 6)), materials.claw),
    );
    this.thenar.scale.set(0.95, 1.32, 0.85);
    this.thenar.position.set(-0.34, 0.28, 0.14);
    this.wrist.add(this.thenar);

    this.hypothenar = cast(
      new THREE.Mesh(track(new THREE.SphereGeometry(0.22, 7, 6)), materials.claw),
    );
    this.hypothenar.scale.set(0.85, 1.42, 0.82);
    this.hypothenar.position.set(0.38, 0.34, 0.10);
    this.wrist.add(this.hypothenar);

    const knuckleGeo = track(new THREE.SphereGeometry(0.145, 7, 6));
    const ridgeGeo = track(new THREE.CylinderGeometry(0.075, 0.055, 0.52, 5));
    ridgeGeo.translate(0, 0.26, 0);
    const fingerScales = [0.92, 1.08, 1.0, 0.82];

    for (let i = 0; i < 4; i++) {
      const sc = fingerScales[i];
      const baseX = (i - 1.5) * 0.29;
      const baseY = 0.84 - Math.abs(i - 1.25) * 0.04;
      const restZ = (1.5 - i) * 0.085;

      const ridge = cast(new THREE.Mesh(ridgeGeo, materials.claw));
      ridge.position.set(baseX * 0.76, 0.22, -0.17);
      ridge.rotation.z = -baseX * 0.22;
      ridge.rotation.x = 0.08;
      this.wrist.add(ridge);

      const knuckle = cast(new THREE.Mesh(knuckleGeo, materials.claw));
      knuckle.position.set(baseX, baseY, 0.04);
      this.wrist.add(knuckle);

      const fPivot = new THREE.Group();
      fPivot.position.set(baseX, baseY, 0.06);
      fPivot.rotation.z = restZ;

      const len1 = 0.54 * sc;
      const seg1Geo = track(new THREE.CylinderGeometry(0.094, 0.118, len1, 6));
      seg1Geo.translate(0, len1 * 0.5, 0);
      fPivot.add(cast(new THREE.Mesh(seg1Geo, materials.claw)));

      const joint1 = cast(
        new THREE.Mesh(track(new THREE.SphereGeometry(0.098, 6, 5)), materials.claw),
      );
      joint1.position.y = len1;
      fPivot.add(joint1);

      const midPivot = new THREE.Group();
      midPivot.position.y = len1;

      const len2 = 0.44 * sc;
      const seg2Geo = track(new THREE.CylinderGeometry(0.072, 0.094, len2, 6));
      seg2Geo.translate(0, len2 * 0.5, 0);
      midPivot.add(cast(new THREE.Mesh(seg2Geo, materials.claw)));

      const joint2 = cast(
        new THREE.Mesh(track(new THREE.SphereGeometry(0.076, 6, 5)), materials.claw),
      );
      joint2.position.y = len2;
      midPivot.add(joint2);

      const tipPivot = new THREE.Group();
      tipPivot.position.y = len2;

      const len3 = 0.25 * sc;
      const seg3Geo = track(new THREE.CylinderGeometry(0.052, 0.072, len3, 6));
      seg3Geo.translate(0, len3 * 0.5, 0);
      tipPivot.add(cast(new THREE.Mesh(seg3Geo, materials.claw)));

      const clawLen = 0.38 * sc;
      const clawGeo = track(new THREE.ConeGeometry(0.056, clawLen, 5));
      clawGeo.translate(0, clawLen * 0.5, 0);
      const clawMesh = cast(new THREE.Mesh(clawGeo, materials.clawNail));
      clawMesh.position.set(0, len3 * 0.9, 0.015);
      clawMesh.rotation.x = 0.28;
      tipPivot.add(clawMesh);

      midPivot.add(tipPivot);
      fPivot.add(midPivot);
      this.wrist.add(fPivot);
      this.fingers.push({
        base: fPivot,
        mid: midPivot,
        tip: tipPivot,
        knuckle,
        ridge,
        baseX,
        baseY,
        restZ,
        idx: i,
      });
    }

    // Opposable 2-joint thumb
    this.thumbMeta = new THREE.Group();
    this.thumbMeta.position.set(-0.48, 0.28, 0.14);
    const tSeg1Geo = track(new THREE.CylinderGeometry(0.098, 0.125, 0.44, 6));
    tSeg1Geo.translate(0, 0.22, 0);
    this.thumbMeta.add(cast(new THREE.Mesh(tSeg1Geo, materials.claw)));

    const tJoint = cast(
      new THREE.Mesh(track(new THREE.SphereGeometry(0.102, 6, 5)), materials.claw),
    );
    tJoint.position.y = 0.44;
    this.thumbMeta.add(tJoint);

    this.thumbTip = new THREE.Group();
    this.thumbTip.position.y = 0.44;
    const tSeg2Geo = track(new THREE.CylinderGeometry(0.068, 0.094, 0.30, 6));
    tSeg2Geo.translate(0, 0.15, 0);
    this.thumbTip.add(cast(new THREE.Mesh(tSeg2Geo, materials.claw)));

    const tClawGeo = track(new THREE.ConeGeometry(0.066, 0.36, 5));
    tClawGeo.translate(0, 0.18, 0);
    const tClaw = cast(new THREE.Mesh(tClawGeo, materials.clawNail));
    tClaw.position.set(0, 0.27, 0.02);
    tClaw.rotation.x = 0.3;
    this.thumbTip.add(tClaw);

    this.thumbMeta.add(this.thumbTip);
    this.wrist.add(this.thumbMeta);

    this.root.add(this.wrist);
    this.scene.add(this.root);
  }

  private applyHandSide(side: 1 | -1): void {
    if (this.activeSide === side) return;
    this.activeSide = side;
    this.thenar.position.x = -0.34 * side;
    this.hypothenar.position.x = 0.38 * side;
    this.thumbMeta.position.x = -0.48 * side;
    for (const fg of this.fingers) {
      fg.knuckle.position.x = fg.baseX * side;
      fg.base.position.x = fg.baseX * side;
      fg.ridge.position.x = fg.baseX * 0.76 * side;
      fg.ridge.rotation.z = -fg.baseX * 0.22 * side;
    }
  }

  private trunkClearance(y: number, margin: number): number {
    return trunkRadius(y) + 0.45 + margin;
  }

  private pushOutOfTrunk(pt: THREE.Vector3, margin: number, fallbackX: number, fallbackZ: number): void {
    const minR = this.trunkClearance(pt.y, margin);
    const r = Math.hypot(pt.x, pt.z);
    if (r < minR) {
      if (r > 1e-4) {
        const s = minR / r;
        pt.x *= s;
        pt.z *= s;
      } else {
        const fLen = Math.hypot(fallbackX, fallbackZ) || 1;
        pt.x = (fallbackX / fLen) * minR;
        pt.z = (fallbackZ / fLen) * minR;
      }
    }
  }

  private segmentDeficitXZ(
    a: THREE.Vector3,
    b: THREE.Vector3,
    margin: number,
  ): { deficit: number; t: number; cx: number; cz: number } {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-6 ? clamp(-(a.x * dx + a.z * dz) / lenSq, 0, 1) : 0;
    const cx = a.x + dx * t;
    const cz = a.z + dz * t;
    const cy = lerp(a.y, b.y, t);
    const r = Math.hypot(cx, cz);
    const minR = this.trunkClearance(cy, margin);
    return { deficit: minR - r, t, cx, cz };
  }

  public pose(
    winPos: THREE.Vector3,
    wristPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    spread: number,
    curl: number,
    roll: number,
    elapsed: number,
    hold?: CyclopsHoldPose,
  ): void {
    // Mode menggenggam (penyelamatan): tangan dibesarkan dan lengan ditebalkan agar cukup besar untuk
    // membungkus pemain; telapak menghadap arah kamera sehingga jari melengkung melewati depan badan.
    const hs = hold ? hold.handScale : 1;
    const th = hold ? hold.thick : 1;
    const side: 1 | -1 = hold?.handSide ?? 1;
    this.applyHandSide(side);
    this.wrist.scale.setScalar(hs);
    this.cWrist.copy(wristPos);
    this.cSpan.subVectors(this.cWrist, winPos);
    const rawDist = this.cSpan.length();
    if (rawDist < 0.05) {
      this.cDir.set(-winPos.x, 0, -winPos.z).normalize();
      if (this.cDir.lengthSq() < 0.01) this.cDir.set(0, 0, 1);
    } else {
      this.cDir.copy(this.cSpan).multiplyScalar(1 / rawDist);
    }

    // Bow elbow outward into open tower air so the arm avoids clipping the tree trunk
    this.cSide.set(-this.cDir.z, 0, this.cDir.x);
    if (this.cSide.lengthSq() < 1e-4) this.cSide.set(1, 0, 0);
    else this.cSide.normalize();

    this.cMid.addVectors(winPos, this.cWrist).multiplyScalar(0.5);
    this.cMid.y = 0;
    // Siku selalu ditekuk menjauhi batang pohon pusat (0, 0), termasuk saat menggenggam.
    const bendSign =
      this.cMid.lengthSq() > 0.25
        ? this.cSide.dot(this.cMid) >= 0
          ? 1
          : -1
        : hold && this.cSide.dot(hold.palmFacing) < 0
          ? -1
          : 1;
    const outX = this.cSide.x * bendSign;
    const outZ = this.cSide.z * bendSign;

    // Enforce tree trunk boundary on wrist position (accounting for bark + arm thickness)
    this.pushOutOfTrunk(this.cWrist, hold ? 0.38 : 0.48 * th, outX, outZ);

    const d = Math.max(1.2, winPos.distanceTo(this.cWrist));
    const arch = Math.min(3.4, d * 0.34) * (1.15 - 0.42 * curl);
    this.cElbow
      .copy(winPos)
      .lerp(this.cWrist, 0.46)
      .addScaledVector(this.upVec, arch * 0.68)
      .addScaledVector(this.cSide, arch * 0.72 * bendSign);

    const elbowMargin = 0.22 + 0.72 * th;
    const upperMargin = 0.18 + 0.74 * th;
    const foreMargin = 0.16 + 0.6 * th;

    // Iteratively enforce trunk boundary on elbow and both arm segments
    for (let iter = 0; iter < 8; iter++) {
      this.pushOutOfTrunk(this.cElbow, elbowMargin, outX, outZ);

      const uHit = this.segmentDeficitXZ(winPos, this.cElbow, upperMargin);
      if (uHit.deficit > 0 && uHit.t > 0.04) {
        const pushLen = (uHit.deficit + 0.18) / Math.max(0.28, uHit.t);
        const hr = Math.hypot(uHit.cx, uHit.cz);
        const px = hr > 1e-4 ? uHit.cx / hr : outX;
        const pz = hr > 1e-4 ? uHit.cz / hr : outZ;
        const sameSide = px * outX + pz * outZ >= -0.1;
        const dx = sameSide ? px * 0.65 + outX * 0.35 : outX;
        const dz = sameSide ? pz * 0.65 + outZ * 0.35 : outZ;
        const dl = Math.hypot(dx, dz) || 1;
        this.cElbow.x += (dx / dl) * pushLen;
        this.cElbow.z += (dz / dl) * pushLen;
      }

      const fHit = this.segmentDeficitXZ(this.cElbow, this.cWrist, foreMargin);
      if (fHit.deficit > 0 && fHit.t < 0.96) {
        const pushLen = (fHit.deficit + 0.18) / Math.max(0.28, 1 - fHit.t);
        const hr = Math.hypot(fHit.cx, fHit.cz);
        const px = hr > 1e-4 ? fHit.cx / hr : outX;
        const pz = hr > 1e-4 ? fHit.cz / hr : outZ;
        const sameSide = px * outX + pz * outZ >= -0.1;
        const dx = sameSide ? px * 0.65 + outX * 0.35 : outX;
        const dz = sameSide ? pz * 0.65 + outZ * 0.35 : outZ;
        const dl = Math.hypot(dx, dz) || 1;
        this.cElbow.x += (dx / dl) * pushLen;
        this.cElbow.z += (dz / dl) * pushLen;
      }
    }
    this.pushOutOfTrunk(this.cElbow, elbowMargin, outX, outZ);

    // Pose upper arm segment and reposition unstretched spikes
    this.cUSpan.subVectors(this.cElbow, winPos);
    const uLen = Math.max(0.25, this.cUSpan.length());
    this.cUSpan.multiplyScalar(1 / uLen);
    this.upperPivot.position.copy(winPos);
    this.upperTube.scale.set(th, uLen, th);
    this.upperPivot.quaternion.setFromUnitVectors(this.upVec, this.cUSpan);
    for (let i = 0; i < this.upperRidges.length; i++) {
      this.upperRidges[i].position.y = uLen * (0.28 + i * 0.24);
    }

    this.elbowJoint.position.copy(this.cElbow);
    this.elbowJoint.scale.setScalar(th);

    // Pose forearm segment and reposition unstretched spikes
    this.cFSpan.subVectors(this.cWrist, this.cElbow);
    const fLen = Math.max(0.25, this.cFSpan.length());
    this.cFSpan.multiplyScalar(1 / fLen);
    this.forePivot.position.copy(this.cElbow);
    this.foreTube.scale.set(th, fLen, th);
    this.forePivot.quaternion.setFromUnitVectors(this.upVec, this.cFSpan);
    for (let i = 0; i < this.foreRidges.length; i++) {
      this.foreRidges[i].position.y = fLen * (0.25 + i * 0.26);
    }

    // Build orthonormal hand basis: +Y reaches along palm/fingers, +Z palm faces target/camera
    if (hold?.palmDir) {
      this.cY.copy(hold.palmDir).normalize();
    } else {
      this.cToTarget.subVectors(targetPos, this.cWrist);
      const toTargetLen = this.cToTarget.length();
      if (toTargetLen > 0.15) {
        this.cToTarget.multiplyScalar(1 / toTargetLen);
        this.cY.copy(this.cToTarget).multiplyScalar(0.62).addScaledVector(this.cFSpan, 0.38).normalize();
      } else {
        this.cY.copy(this.cFSpan);
      }

      // Prevent extended claws from poking inside the tree trunk (cosmetic reach mode)
      this.cTipCheck.copy(this.cWrist).addScaledVector(this.cY, 1.45);
      const tipR = Math.hypot(this.cTipCheck.x, this.cTipCheck.z);
      const tipMinR = this.trunkClearance(this.cTipCheck.y, 0.34);
      if (tipR < tipMinR) {
        const nLen = Math.hypot(this.cWrist.x, this.cWrist.z);
        if (nLen > 1e-4) {
          this.cOut.set(this.cWrist.x / nLen, 0, this.cWrist.z / nLen);
          const inward = this.cY.dot(this.cOut);
          if (inward < 0.08) {
            this.cY.addScaledVector(this.cOut, 0.08 - inward).normalize();
          }
        }
      }
    }

    if (hold) {
      this.cPalmAim.copy(hold.palmFacing);
    } else {
      this.cToTarget.subVectors(targetPos, this.cWrist);
      const toTargetLen = this.cToTarget.length();
      if (toTargetLen > 0.15) {
        this.cPalmAim.copy(this.cToTarget).multiplyScalar(0.75 / toTargetLen);
        this.cPalmAim.y -= 0.72;
      } else {
        this.cPalmAim.set(0, -1, 0);
      }
    }

    // Orthogonalize palm aim against reach vector (+Y)
    const projY = this.cPalmAim.dot(this.cY);
    this.cZ.copy(this.cPalmAim).addScaledVector(this.cY, -projY);
    if (this.cZ.lengthSq() < 1e-4) {
      this.cZ.set(-this.cY.z, 0, this.cY.x);
      if (this.cZ.lengthSq() < 1e-4) this.cZ.set(0, 0, 1);
    }
    this.cZ.normalize();

    this.cX.crossVectors(this.cY, this.cZ).normalize();
    this.cZ.crossVectors(this.cX, this.cY).normalize();

    this.cBasis.makeBasis(this.cX, this.cY, this.cZ);
    this.wrist.position.copy(this.cWrist);
    this.wrist.quaternion.setFromRotationMatrix(this.cBasis);
    this.wrist.rotateY(roll);

    // Articulated 3-phalanx finger curl and splay
    for (const fg of this.fingers) {
      const wave = Math.sin(elapsed * 15 + fg.idx * 1.1) * 0.08 * (1 - curl);
      const localCurl = clamp(curl * 1.12 - fg.idx * 0.04, 0, 1);
      fg.base.rotation.z = fg.restZ * side * (1 + spread * 1.55);
      fg.base.rotation.x = lerp(-0.36, 1.04, localCurl) + wave;
      fg.mid.rotation.x = lerp(-0.22, 1.24, localCurl) + wave * 0.8;
      fg.tip.rotation.x = lerp(-0.15, 1.08, localCurl);
    }

    // Opposable thumb closes around the upper-front edge of the grip pocket
    this.thumbMeta.rotation.order = 'YXZ';
    this.thumbMeta.rotation.y = lerp(-0.32, 0.56, curl) * side;
    this.thumbMeta.rotation.x = lerp(-0.22, 0.76, curl);
    this.thumbMeta.rotation.z = lerp(0.92, 0.34, curl) * side;
    this.thumbTip.rotation.x = lerp(-0.15, 0.94, curl);
  }

  public dispose(): void {
    this.scene.remove(this.root);
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
  }
}

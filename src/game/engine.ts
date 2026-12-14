import * as THREE from 'three';
import { AudioEngine } from './audio';
import {
  CRATE_BASE_SIZE,
  CRATE_TIERS,
  FIXED_DT,
  MAX_FRAME_DT,
  OIL_PICKUP_AMOUNT,
  PATH_R,
  SHAKE_DECAY,
  SHAKE_MAX_OFFSET,
  STEP_DIST,
  STEP_H,
  WALL_R,
  clamp,
  cratePrice,
  easeInOutQuad,
  polar,
  qualityLabel,
  rarityStars,
  stairPosition,
  stepAngle,
} from './constants';
import { CrateManager } from './crates';
import {
  BatFlock,
  CyclopsWatcher,
  DustField,
  RainDrops,
  SnakeFlock,
  WindField,
} from './environment';
import { HERO_H, HERO_QOFF, HERO_W, Hero2D } from './hero2d';
import { createWorldMaterials } from './materials';
import { GameSimulation } from './simulation';
import { loadSaveData } from './storage';
import { createSharedTextures } from './textures';
import type {
  CrateTipData,
  CyclopsWarnPinData,
  EscapePinData,
  HudSnapshot,
  OverlayFrameData,
  UpgradeKey,
} from './types';
import { WorldManager } from './world';

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export interface GameEngineCallbacks {
  onHudChange: (snapshot: HudSnapshot) => void;
  onOverlayFrame: (overlay: OverlayFrameData) => void;
}

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: GameEngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly fog: THREE.Fog;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly postScene: THREE.Scene;
  private readonly postCam: THREE.OrthographicCamera;
  private readonly postMat: THREE.ShaderMaterial;
  private readonly postMesh: THREE.Mesh;
  private rt: THREE.WebGLRenderTarget | null = null;

  private readonly audio: AudioEngine;
  private readonly textures: ReturnType<typeof createSharedTextures>;
  private readonly materials: ReturnType<typeof createWorldMaterials>;
  private readonly cyclops: CyclopsWatcher;
  private readonly crates: CrateManager;
  private readonly world: WorldManager;
  private readonly hero: Hero2D;
  private readonly halo: THREE.Sprite;
  private readonly backShadow: THREE.Sprite;
  private readonly moon: THREE.DirectionalLight;
  private readonly lamp: THREE.PointLight;
  private readonly bounceLight: THREE.PointLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly drops: RainDrops;
  private readonly bats: BatFlock;
  private readonly snakes: SnakeFlock;
  private readonly dust: DustField;
  private readonly windField: WindField;
  private readonly sim: GameSimulation;

  private readonly view = { w: 1, h: 1 };
  private readonly camSmooth = { a: 0, y: 0, init: false };
  private upSign: 1 | -1 = 1;
  private heroScr = { x: 0, y: 0 };

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpRoot = new THREE.Vector3();
  private readonly tmpCamPos = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpMoonPos = new THREE.Vector3();
  private readonly tmpTip = new THREE.Vector3();
  private readonly tmpWinPos = new THREE.Vector3();

  private readonly rawMode: boolean;
  private readonly clock = new THREE.Clock();
  private elapsed = 0;
  private accumulator = 0;
  private frameId = 0;
  private disposed = false;
  private shadowCounter = 0;
  private lastShadowStepId = -1;
  private needsInitialShadow = true;
  private trauma = 0;
  private hitstopMs = 0;
  private readonly reducedMotionQuery: MediaQueryList | null =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  constructor(container: HTMLElement, callbacks: GameEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.rawMode = window.location.hash === '#raw';
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;display:block;image-rendering:pixelated;image-rendering:crisp-edges;';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.fog = new THREE.Fog(0x000000, 11, 34);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(44, 1, 0.1, 60);

    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tC: { value: null },
        tD: { value: null },
        res: { value: new THREE.Vector2() },
        near: { value: this.camera.near },
        far: { value: this.camera.far },
      },
      vertexShader: `void main(){gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
uniform sampler2D tC,tD;uniform vec2 res;uniform float near,far;
float ld(float z){float n=z*2.-1.;return 2.*near*far/(far+near-n*(far-near));}
float b2(vec2 a){a=floor(a);return fract(dot(a,vec2(.5,a.y*.75)));}
float b4(vec2 a){return b2(.5*a)*.25+b2(a);}
float b8(vec2 a){return b4(.5*a)*.25+b2(a);}
float L(vec2 uv){return dot(texture2D(tC,uv).rgb,vec3(.299,.587,.114));}
void main(){
  vec2 px=1./res,uv=gl_FragCoord.xy*px;
  float l=pow(clamp(L(uv),0.,1.),.48);
  l=smoothstep(.12,.85,l);
  float d=ld(texture2D(tD,uv).r);
  float dl=ld(texture2D(tD,uv-vec2(px.x,0.)).r),dr=ld(texture2D(tD,uv+vec2(px.x,0.)).r);
  float dd=ld(texture2D(tD,uv-vec2(0.,px.y)).r),du=ld(texture2D(tD,uv+vec2(0.,px.y)).r);
  float th=.035*d+.04;
  float behind=d-min(min(dl,dr),min(du,dd));
  float front=max(max(dl,dr),max(du,dd))-d;
  float v=step(b8(gl_FragCoord.xy)+.002,l);
  if(behind>th) v=0.;
  else if(front>th&&du>d+th&&l>.12) v=1.;
  gl_FragColor=vec4(vec3(v),1.);
}`,
      depthTest: false,
      depthWrite: false,
    });

    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const postGeo = new THREE.BufferGeometry();
    postGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    this.postMesh = new THREE.Mesh(postGeo, this.postMat);
    this.postScene.add(this.postMesh);

    this.moon = new THREE.DirectionalLight(0xffffff, 1.05);
    this.lamp = new THREE.PointLight(0xffffff, 7.2, 13.5, 1.35);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(512, 512);
    this.lamp.shadow.camera.near = 0.45;
    this.lamp.shadow.camera.far = 14;
    this.lamp.shadow.bias = -0.003;
    this.bounceLight = new THREE.PointLight(0xffffff, 2.2, 8.5, 1.4);
    this.hemi = new THREE.HemisphereLight(0xdadada, 0x262626, 0.28);
    this.scene.add(this.moon, this.moon.target, this.lamp, this.bounceLight, this.hemi);

    const saved = loadSaveData();
    this.audio = new AudioEngine(saved.audio);
    this.textures = createSharedTextures(this.renderer.capabilities.getMaxAnisotropy());
    const placeholderCycTex = new THREE.CanvasTexture(document.createElement('canvas'));
    this.materials = createWorldMaterials(this.textures, placeholderCycTex);
    this.cyclops = new CyclopsWatcher(this.scene, this.materials);
    this.materials.cyc.map = this.cyclops.texture;
    this.materials.cyc.needsUpdate = true;
    placeholderCycTex.dispose();

    this.crates = new CrateManager(this.scene, this.textures, () => this.audio.playWoodTap(0.7));
    this.world = new WorldManager(
      this.scene,
      this.materials,
      (c) => this.crates.populateChunk(c),
      (c) => this.crates.depopulateChunk(c),
    );

    this.hero = new Hero2D(this.camera, this.scene);
    this.halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.textures.halo,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.halo.frustumCulled = false;
    this.camera.add(this.halo);

    this.backShadow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        color: 0x000000,
        map: this.textures.shadowBack,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    this.backShadow.frustumCulled = false;
    this.camera.add(this.backShadow);

    this.drops = new RainDrops(this.scene);
    this.bats = new BatFlock(this.scene, 2.3);
    this.snakes = new SnakeFlock(this.scene);
    this.dust = new DustField(this.scene);
    this.windField = new WindField(this.scene);

    this.sim = new GameSimulation(
      this.audio,
      this.world,
      this.crates,
      this.cyclops,
      this.materials,
    );

    this.world.ensureChunks(0);
    this.handleResize();

    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('blur', this.handleWindowBlur);

    // Pre-compile shaders on hardware GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.callbacks.onHudChange(this.sim.getHudSnapshot());
    this.scheduleNextTick(true);
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const wPx = Math.max(1, window.innerWidth);
    const hPx = Math.max(1, window.innerHeight);
    const px = Math.max(1, hPx / 600);
    const w = Math.max(1, Math.round(wPx / px));
    const h = Math.max(1, Math.round(hPx / px));

    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = Math.max(
      44,
      (2 * Math.atan(Math.tan(0.3) / (w / h)) * 180) / Math.PI,
    );
    this.camera.updateProjectionMatrix();

    if (this.rt) this.rt.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: new THREE.DepthTexture(w, h),
    });

    this.postMat.uniforms.tC.value = this.rt.texture;
    this.postMat.uniforms.tD.value = this.rt.depthTexture;
    this.postMat.uniforms.res.value.set(w, h);
    this.view.w = w;
    this.view.h = h;
    this.needsInitialShadow = true;
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.sim.clearInputs();
      if (this.sim.flow === 'playing') {
        this.sim.pause(true);
        this.pushHudIfNeeded();
      }
    }
  };

  private handleWindowBlur = (): void => {
    this.sim.clearInputs();
    if (this.sim.flow === 'playing') {
      this.sim.pause(true);
      this.pushHudIfNeeded();
    }
  };

  private pushHudIfNeeded(): void {
    if (this.sim.consumeDirty()) {
      const snapshot = this.sim.getHudSnapshot();
      const rawPickup = this.sim.consumePendingPickup();
      if (rawPickup) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        this.tmpTip.set(rawPickup.worldX, rawPickup.worldY, rawPickup.worldZ);
        this.tmpTip.project(this.camera);
        const behindCam = this.tmpTip.z > 1;
        let sx = ((this.tmpTip.x + 1) / 2) * vw;
        let sy = ((1 - this.tmpTip.y) / 2) * vh;
        if (behindCam) {
          sx = this.heroScr.x;
          sy = this.heroScr.y - 40;
        }
        snapshot.pickupEvent = {
          id: rawPickup.id,
          name: rawPickup.name,
          stars: rawPickup.stars,
          screenX: clamp(sx, 84, Math.max(84, vw - 84)),
          screenY: clamp(sy, 110, Math.max(110, vh - 140)),
        };
      }
      snapshot.pointsEvent = this.sim.consumePendingPointsGain();
      this.callbacks.onHudChange(snapshot);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextTick(immediate = false): void {
    if (this.disposed) return;
    if (this.isSoftwareGl && !immediate) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private updateLighting(activeDt: number): void {
    const f = this.sim.oil / 100;
    const flicker =
      Math.sin(this.elapsed * 17) * 0.35 +
      Math.sin(this.elapsed * 5.3) * 0.45 +
      (this.sim.wind ? Math.sin(this.elapsed * 34) * 0.55 : 0);

    if (this.sim.oil <= 0) {
      this.lamp.intensity = 1.2 + Math.sin(this.elapsed * 29) * 0.35;
      this.lamp.distance = 4.9;
      this.bounceLight.intensity = 0.4;
      this.bounceLight.distance = 3.5;
      this.fog.near = 4.4;
      this.fog.far = 15.0;
    } else {
      this.lamp.intensity = 2.6 + 5.2 * f + flicker;
      this.lamp.distance = 7.2 + 6.5 * f;
      this.bounceLight.intensity = 0.85 + 1.65 * f + flicker * 0.25;
      this.bounceLight.distance = 5.2 + 3.5 * f;
      this.fog.near = 8.0 + 4.0 * f;
      this.fog.far = 23.0 + 12.0 * f;
    }

    // Aim moonlight from the closest tower window to sweep across roots and bark
    let winAng = this.camSmooth.a - 0.45;
    let winY = this.camSmooth.y + 8.5;
    let bestDy = 1e9;
    for (const chunk of this.world.chunks.values()) {
      for (const win of chunk.windows) {
        const dy = Math.abs(win.wy - (this.camSmooth.y + 1.5));
        if (dy < bestDy) {
          bestDy = dy;
          winAng = win.ang;
          winY = win.wy + 2.5;
        }
      }
    }
    polar(WALL_R - 2, winAng, winY, this.tmpMoonPos);
    this.moon.position.copy(this.tmpMoonPos);
    this.moon.target.position.set(0, this.camSmooth.y + 1, 0);
    this.moon.target.updateMatrixWorld();

    // Update shadow map adaptively when active instead of every idle/paused frame
    if (this.needsInitialShadow) {
      this.needsInitialShadow = false;
      this.renderer.shadowMap.needsUpdate = true;
    } else if (activeDt > 0) {
      const armActive =
        this.cyclops.grabPhase === 'telegraph' ||
        this.cyclops.grabPhase === 'snap' ||
        this.cyclops.grabPhase === 'recoil';
      const stepMoved = this.sim.stepId !== this.lastShadowStepId || this.sim.prog < 1;
      const cadence = this.isSoftwareGl ? 4 : 2;
      if (stepMoved || armActive || this.shadowCounter++ % cadence === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.lastShadowStepId = this.sim.stepId;
    }
  }

  private updateHero(dt: number, root: THREE.Vector3): void {
    const tanH = Math.tan((this.camera.fov * Math.PI) / 360);
    const { w, h } = this.view;

    const proj = (v: THREE.Vector3) => {
      this.tmpVec.copy(v).applyMatrix4(this.camera.matrixWorldInverse);
      const k = h / 2 / (tanH * -this.tmpVec.z);
      return {
        x: w / 2 + this.tmpVec.x * k,
        y: h / 2 - this.tmpVec.y * k,
        z: -this.tmpVec.z,
      };
    };

    const rProj = proj(root);
    const rx = Math.round(rProj.x);
    const ry = Math.round(rProj.y);

    const n1 = proj(stairPosition(this.sim.idx + 1));
    const n0 = proj(stairPosition(this.sim.idx));
    const ux = n1.x - n0.x;
    if (Math.abs(ux) > 6) {
      this.upSign = ux > 0 ? 1 : -1;
    }
    const facing = (this.upSign * this.sim.moveDir) as 1 | -1;
    this.sim.facing = facing;

    const stair = (k: number) => {
      const p = proj(stairPosition(k));
      return { x: (p.x - rx) * facing, y: ry - p.y };
    };

    let pick: {
      p: number;
      crate: boolean;
      cx?: number;
      cy?: number;
      sz?: number;
      q?: number;
    } | null = null;
    if (this.sim.picking) {
      const q = stair(this.sim.picking.cr.k);
      pick = {
        p: this.sim.picking.t / this.sim.picking.dur,
        crate: true,
        cx: q.x,
        cy: q.y,
        sz: CRATE_TIERS[this.sim.picking.cr.tier].scale,
        q: this.sim.picking.cr.q,
      };
    } else if (this.sim.putting) {
      pick = { p: this.sim.putting.t / this.sim.putting.dur, crate: false };
    }

    this.hero.update(
      dt,
      this.elapsed,
      {
        idx: this.sim.idx,
        from: this.sim.from,
        prog: this.sim.prog,
        hit: this.sim.hit,
        stepId: this.sim.stepId,
        sizes: this.sim.cargo.map((o) => CRATE_TIERS[o.t].scale),
        quals: this.sim.cargo.map((o) => o.q),
        weight: this.sim.totalWeight(),
        tilt: this.sim.fallS ? 0 : this.sim.bal.b * facing,
        fall: this.sim.fallS
          ? {
              mode: this.sim.fallS.dir,
              ph: this.sim.fallS.ph,
              k: this.sim.fallS.k,
              roll: this.sim.fallS.roll,
            }
          : null,
        dizzy: this.sim.fallS ? 0 : this.sim.dizzy,
        pain: Boolean(this.sim.fallS) || this.sim.flow === 'gameover',
        pick,
        rootX: rProj.x * facing,
        rootY: rProj.y,
        stair,
      },
      this.isSoftwareGl || this.sim.flow !== 'playing',
    );

    const zc = rProj.z;
    const zq = zc - 2.6;
    const nx = ((rx - w / 2) / (h / 2)) * tanH;
    const ny = (-(ry - h / 2) / (h / 2)) * tanH;
    const wq = (2 * tanH * zq) / h;
    const wo = (2 * tanH * zc) / h;

    this.hero.quad.position.set(nx * zq, ny * zq + HERO_QOFF * wq, -zq);
    this.hero.quad.scale.set(HERO_W * wq * facing, HERO_H * wq, 1);

    const lx = this.hero.lantern.x * facing;
    const ly = this.hero.lantern.y;
    this.tmpVec.set(nx * zc + lx * wo, ny * zc + ly * wo, -zc);
    this.camera.localToWorld(this.tmpVec);
    this.lamp.position.copy(this.tmpVec);
    this.bounceLight.position.set(
      this.tmpVec.x * 0.68,
      this.tmpVec.y + 0.25,
      this.tmpVec.z * 0.68,
    );

    const oilScale = this.sim.oil <= 0 ? 0.22 : 0.45 + 0.55 * (this.sim.oil / 100);
    this.backShadow.position.set(
      nx * zq,
      ny * zq + (HERO_QOFF + HERO_H * 0.06) * wq,
      -zq - 0.03,
    );
    this.backShadow.scale.set(HERO_W * wq * 1.35, HERO_H * wq * 1.25, 1);

    this.halo.position.set(nx * zq + lx * wq, ny * zq + ly * wq, -zq - 0.08);
    this.halo.scale.setScalar(
      120 * wq * oilScale * (1 + Math.sin(this.elapsed * 17) * 0.03),
    );

    const sc = window.innerHeight / h;
    this.heroScr.x = rx * sc;
    this.heroScr.y = (ry - 150) * sc;
  }

  private buildOverlayData(): OverlayFrameData {
    const tips: CrateTipData[] = [];
    const active = this.sim.flow === 'playing';
    const readyToPick =
      active &&
      this.sim.prog >= 1 &&
      !this.sim.picking &&
      !this.sim.putting &&
      !this.sim.fallS;
    const adj = readyToPick ? this.sim.adjCrate() : null;
    const adjOil = readyToPick ? this.sim.adjOil() : null;

    if (active) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      for (const c of this.crates.crates.values()) {
        if (c.fall || !c.mesh.visible || Math.abs(c.k - this.sim.idx) > 10) continue;
        this.tmpTip.copy(c.mesh.position);
        this.tmpTip.y += (CRATE_BASE_SIZE * CRATE_TIERS[c.tier].scale) / 2 + 0.08;
        this.tmpTip.project(this.camera);
        if (
          this.tmpTip.z > 1 ||
          Math.abs(this.tmpTip.x) > 1.05 ||
          Math.abs(this.tmpTip.y) > 1
        ) {
          continue;
        }
        const d = Math.abs(c.k - this.sim.idx);
        const near = Boolean(adj && adj.c === c);
        tips.push({
          kind: 'crate',
          k: c.k,
          dd: c.k - this.sim.idx,
          name: c.name.toUpperCase(),
          starsText: rarityStars(c.rar),
          tierLabel: CRATE_TIERS[c.tier].label,
          qualityText: qualityLabel(c.q),
          special: c.special,
          price: cratePrice({ t: c.tier, q: c.q, r: c.rar, sp: c.special }),
          distanceMeters: +(d * STEP_DIST).toFixed(1),
          rar: c.rar,
          near,
          far: !near && d > 3,
          screenX: ((this.tmpTip.x + 1) / 2) * vw,
          screenY: ((1 - this.tmpTip.y) / 2) * vh,
        });
      }

      for (const oil of this.crates.oilPickups.values()) {
        if (!oil.mesh.visible || Math.abs(oil.k - this.sim.idx) > 10) continue;
        this.tmpTip.copy(oil.mesh.position);
        this.tmpTip.y += 0.42;
        this.tmpTip.project(this.camera);
        if (
          this.tmpTip.z > 1 ||
          Math.abs(this.tmpTip.x) > 1.05 ||
          Math.abs(this.tmpTip.y) > 1
        ) {
          continue;
        }
        const d = Math.abs(oil.k - this.sim.idx);
        const near = Boolean(adjOil && adjOil.o === oil && !adj);
        tips.push({
          kind: 'oil',
          k: oil.k,
          dd: oil.k - this.sim.idx,
          name: 'MINYAK LENTERA',
          starsText: `+${OIL_PICKUP_AMOUNT}%`,
          tierLabel: 'botol',
          qualityText: 'isi ulang',
          special: null,
          price: 0,
          distanceMeters: +(d * STEP_DIST).toFixed(1),
          rar: 3,
          near,
          far: !near && d > 4,
          screenX: ((this.tmpTip.x + 1) / 2) * vw,
          screenY: ((1 - this.tmpTip.y) / 2) * vh,
        });
      }

      tips.sort((a, b) => Math.abs(a.dd) - Math.abs(b.dd));
      if (tips.length > 4) tips.length = 4;
    }

    const nearTip = tips.find((t) => t.near) ?? null;

    let escapePin: EscapePinData | null = null;
    if (active && this.cyclops.grabPhase === 'warning' && this.cyclops.escapeStep >= 0) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const escStep = this.cyclops.escapeStep;
      stairPosition(escStep, this.tmpTip);
      this.tmpTip.y += 0.35;
      this.tmpTip.project(this.camera);
      const behindCam = this.tmpTip.z > 1;
      let sx = ((this.tmpTip.x + 1) / 2) * vw;
      let sy = ((1 - this.tmpTip.y) / 2) * vh;
      if (behindCam) {
        sx = vw - sx;
        sy = vh - 135;
      }
      const onScreen =
        !behindCam && sx >= 40 && sx <= vw - 40 && sy >= 90 && sy <= vh - 130;
      escapePin = {
        step: escStep,
        dir: escStep >= this.sim.idx ? 'up' : 'down',
        hidden: this.cyclops.playerHidden,
        screenX: clamp(sx, 78, Math.max(78, vw - 78)),
        screenY: clamp(sy, 118, Math.max(118, vh - 140)),
        onScreen,
      };
    }

    let cyclopsWarnPin: CyclopsWarnPinData | null = null;
    if (
      active &&
      this.cyclops.grabPhase === 'warning' &&
      this.cyclops.getActiveWindowOrigin(this.tmpWinPos)
    ) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      this.tmpWinPos.y += 1.15;
      this.tmpVec.copy(this.tmpWinPos).applyMatrix4(this.camera.matrixWorldInverse);
      this.tmpTip.copy(this.tmpWinPos).project(this.camera);

      const inFront = this.tmpVec.z < -0.25;
      let rawX = ((this.tmpTip.x + 1) / 2) * vw;
      let rawY = ((1 - this.tmpTip.y) / 2) * vh;
      if (!inFront) {
        const len = Math.hypot(this.tmpVec.x, this.tmpVec.y) || 1;
        rawX = vw * 0.5 + (this.tmpVec.x / len) * vw;
        rawY = vh * 0.5 - (this.tmpVec.y / len) * vh;
      }

      const onScreen =
        inFront && rawX >= 52 && rawX <= vw - 52 && rawY >= 88 && rawY <= vh - 125;

      const minX = 92;
      const maxX = Math.max(minX, vw - 92);
      const minY = 104;
      const maxY = Math.max(minY, vh - 138);
      let pinX = clamp(rawX, minX, maxX);
      let pinY = clamp(rawY, minY, maxY);

      if (escapePin && Math.hypot(pinX - escapePin.screenX, pinY - escapePin.screenY) < 92) {
        pinY = pinY > minY + 64 ? pinY - 62 : Math.min(maxY, pinY + 62);
      }

      const heroChestX = clamp(this.heroScr.x, 40, vw - 40);
      const heroChestY = clamp(this.heroScr.y + 85 * (vh / this.view.h), 90, vh - 120);
      const arrowDeg = (Math.atan2(heroChestY - pinY, heroChestX - pinX) * 180) / Math.PI;

      const srcDx = rawX - heroChestX;
      const srcDy = rawY - heroChestY;
      const horiz = Math.abs(srcDx) > 36 ? (srcDx < 0 ? 'KIRI' : 'KANAN') : '';
      const vert = Math.abs(srcDy) > 78 ? (srcDy < 0 ? 'ATAS' : 'BAWAH') : '';
      const dirLabel =
        horiz && vert ? `${horiz} ${vert}` : horiz || vert || (srcDx < 0 ? 'KIRI' : 'KANAN');

      cyclopsWarnPin = {
        screenX: pinX,
        screenY: pinY,
        onScreen,
        arrowDeg,
        dirLabel,
        secLeft: Math.max(0, this.cyclops.grabTimer),
      };
    }

    return {
      heroX: this.heroScr.x,
      heroY: this.heroScr.y,
      facing: this.sim.facing,
      gaugePct: 50 + clamp(this.sim.bal.b, -1, 1) * 46,
      oilPct: this.sim.oil,
      cyclopsWarnSec:
        this.cyclops.grabPhase === 'warning' ? Math.max(0, this.cyclops.grabTimer) : 0,
      cyclopsWarnPin,
      escapePin,
      tips,
      nearDd: nearTip ? nearTip.dd : null,
      nearKind: nearTip ? nearTip.kind : null,
      nearX: nearTip ? nearTip.screenX : 0,
      nearY: nearTip ? nearTip.screenY : 0,
    };
  }

  private tick = (): void => {
    if (this.disposed) return;

    const rawDt = this.clock.getDelta();
    if (this.sim.pendingTrauma > 0) {
      this.trauma = Math.min(1, this.trauma + this.sim.pendingTrauma);
      this.sim.pendingTrauma = 0;
    }
    if (this.sim.pendingHitStopMs > 0) {
      this.hitstopMs = Math.max(this.hitstopMs, this.sim.pendingHitStopMs);
      this.sim.pendingHitStopMs = 0;
    }

    const isPlaying = this.sim.flow === 'playing';
    const isTitle = this.sim.flow === 'title';
    const isPaused = this.sim.flow === 'paused';
    const isGameOver = this.sim.flow === 'gameover';

    let hitstopActive = false;
    if (!isPaused && this.hitstopMs > 0) {
      hitstopActive = true;
      this.hitstopMs = Math.max(0, this.hitstopMs - rawDt * 1000);
    }

    const frameDt = Math.min(rawDt, MAX_FRAME_DT);
    const activeDt = !hitstopActive && (isPlaying || isTitle) ? frameDt : 0;

    if (isPlaying) {
      this.elapsed += activeDt;
      this.accumulator += activeDt;
      while (this.accumulator >= FIXED_DT) {
        this.sim.fixedUpdate(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
      this.crates.update(activeDt, this.elapsed, this.sim.idx);
    } else if (isTitle) {
      this.elapsed += activeDt;
    } else {
      this.accumulator = 0;
    }

    // Interpolated camera & visual world update
    const e = easeInOutQuad(this.sim.prog);
    const aFrom = stepAngle(this.sim.from);
    const yFrom = (this.sim.from + 1) * STEP_H;
    const aTo = stepAngle(this.sim.idx);
    const yTo = (this.sim.idx + 1) * STEP_H;
    const a = aFrom + (aTo - aFrom) * e;
    const y = yFrom + (yTo - yFrom) * e;

    const ca = aTo;
    const cy = yTo;
    if (!this.camSmooth.init) {
      this.camSmooth.a = ca;
      this.camSmooth.y = cy;
      this.camSmooth.init = true;
    }
    const camAlpha = 1 - Math.exp(-activeDt * 4);
    this.camSmooth.a += (ca - this.camSmooth.a) * camAlpha;
    this.camSmooth.y += (cy - this.camSmooth.y) * camAlpha;

    polar(12.2, this.camSmooth.a + 0.55, this.camSmooth.y + 1.65, this.tmpCamPos);
    this.tmpLook.set(0, this.camSmooth.y + 1.0, 0);

    if (this.trauma > 0 && !isPaused) {
      const shakePower = this.trauma * this.trauma;
      const motionScale = this.reducedMotionQuery?.matches ? 0.25 : 1;
      const amp = SHAKE_MAX_OFFSET * shakePower * motionScale;
      const sx = (Math.random() * 2 - 1) * amp;
      const sy = (Math.random() * 2 - 1) * amp;
      const sz = (Math.random() * 2 - 1) * amp * 0.5;
      this.tmpCamPos.x += sx;
      this.tmpCamPos.y += sy;
      this.tmpCamPos.z += sz;
      this.tmpLook.x += sx;
      this.tmpLook.y += sy;
      this.tmpLook.z += sz;
      this.trauma = Math.max(0, this.trauma - frameDt * SHAKE_DECAY);
    }

    this.camera.position.copy(this.tmpCamPos);
    this.camera.lookAt(this.tmpLook);
    this.camera.updateMatrixWorld(true);

    polar(PATH_R, a, y, this.tmpRoot);
    this.updateLighting(activeDt);

    if (activeDt > 0) {
      this.drops.update(activeDt, this.camSmooth.y, this.camera);
      this.cyclops.update(
        activeDt,
        this.elapsed,
        this.tmpRoot,
        this.world.chunks,
        this.camera,
        this.materials,
        {
          started: isPlaying,
          playerIdx: this.sim.idx,
          estStepDur: this.sim.getEstStepDur(),
          stationHere: this.sim.stationHere(),
          putting: Boolean(this.sim.putting),
          isFalling: Boolean(this.sim.fallS),
        },
        {
          onPeek: () => {
            this.audio.playGrowl();
            if (this.sim.flow === 'playing') {
              this.sim.addLog('Ada yang mengintip dari balik jendela...');
            }
          },
          onGazeStart: () => {
            this.audio.playGrowl();
            if (this.sim.flow === 'playing') {
              this.sim.addLog('Mata Cyclops berkilat! Jangan bergerak terlalu cepat!');
            }
          },
          onGrabWarning: (escapeStep: number) => {
            this.audio.playCyclopsWarn();
            if (this.sim.flow === 'playing') {
              const dirTxt = escapeStep >= this.sim.idx ? 'naik' : 'turun';
              this.sim.addLog(
                `AWAS! Tangan Cyclops akan keluar 2d! Sembunyi di tangga #${escapeStep} (${dirTxt})!`,
              );
            }
          },
          onGrabCancelHidden: () => {
            this.audio.playWoodTap(0.5);
            if (this.sim.flow === 'playing') {
              this.sim.addLog('Berhasil bersembunyi di balik pohon! Tangan Cyclops urung keluar.');
              this.sim.recordCyclopsDodge();
            }
          },
          onGrabTelegraph: () => {
            this.audio.playGrowl();
            if (this.sim.flow === 'playing') {
              this.sim.addLog('TANGAN CYCLOPS MENJULUR! Cepat menjauh atau sembunyi!');
            }
          },
          onGrabDodge: () => {
            this.audio.playThud();
            this.audio.playScrape();
            this.sim.hit = Math.max(this.sim.hit, 0.55);
            if (this.sim.flow === 'playing') {
              this.sim.addLog('Lolos! Tangan Cyclops menghantam kosong dan terpental!');
              this.sim.recordCyclopsDodge();
            }
          },
          onGrabHit: () => {
            this.sim.triggerGameOver();
          },
        },
      );
      this.sim.syncCyclopsStatus();
      this.bats.update(activeDt, this.elapsed, this.camSmooth.y, this.camera);
      this.snakes.update(activeDt, this.elapsed, this.sim.idx, this.camSmooth.y);
      this.windField.update(
        activeDt,
        this.sim.wind ? this.sim.wind.dir : null,
        this.sim.idx,
        this.sim.facing,
      );
      this.dust.update(activeDt, this.elapsed, this.camSmooth.y);
      this.updateHero(activeDt, this.tmpRoot);
    } else if (isGameOver) {
      const goDt = hitstopActive ? 0 : frameDt;
      this.elapsed += goDt;
      if (goDt > 0) {
        this.cyclops.updateGameOverSnap(goDt, this.elapsed);
      }
      this.updateHero(0, this.tmpRoot);
    } else {
      this.updateHero(0, this.tmpRoot);
    }

    this.pushHudIfNeeded();
    this.callbacks.onOverlayFrame(this.buildOverlayData());

    if (this.rawMode || !this.rt) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    } else {
      this.renderer.setRenderTarget(this.rt);
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.postScene, this.postCam);
    }

    this.scheduleNextTick(false);
  };

  // Public control bridge for React HUD & input listeners
  public start(): void {
    this.sim.start();
    this.pushHudIfNeeded();
  }

  public pause(): void {
    this.sim.pause(false);
    this.pushHudIfNeeded();
  }

  public resume(): void {
    this.sim.resume();
    this.pushHudIfNeeded();
  }

  public togglePause(): void {
    this.sim.togglePause();
    this.pushHudIfNeeded();
  }

  public restartRun(): void {
    this.hero.resetPose();
    this.camSmooth.init = false;
    this.needsInitialShadow = true;
    this.trauma = 0;
    this.hitstopMs = 0;
    this.sim.restartRun();
    this.pushHudIfNeeded();
  }

  public step(d: 1 | -1): void {
    this.sim.step(d);
    this.pushHudIfNeeded();
  }

  public setMoveHold(d: -1 | 0 | 1): void {
    this.sim.setMoveHold(d);
  }

  public setBalanceInput(left: boolean, right: boolean): void {
    this.sim.setBalanceInput(left, right);
  }

  public clearInputs(): void {
    this.sim.clearInputs();
  }

  public doTake(): void {
    this.sim.doTake();
    this.pushHudIfNeeded();
  }

  public doAction(): void {
    this.sim.doAction();
    this.pushHudIfNeeded();
  }

  public openStationFromKey(): void {
    this.sim.openStationFromKey();
    this.pushHudIfNeeded();
  }

  public closeStation(): void {
    this.sim.closeStation();
    this.pushHudIfNeeded();
  }

  public toggleContract(): void {
    this.sim.toggleContract();
    this.pushHudIfNeeded();
  }

  public buyUpgrade(key: UpgradeKey): void {
    this.sim.buyUpgrade(key);
    this.pushHudIfNeeded();
  }

  public setMuted(muted: boolean): void {
    this.sim.setMuted(muted);
    this.pushHudIfNeeded();
  }

  public setSfxVolume(volume: number): void {
    this.sim.setSfxVolume(volume);
    this.pushHudIfNeeded();
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public getFlow(): HudSnapshot['flow'] {
    return this.sim.flow;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('blur', this.handleWindowBlur);

    this.world.dispose();
    this.crates.dispose();
    this.drops.dispose();
    this.bats.dispose();
    this.snakes.dispose();
    this.dust.dispose();
    this.windField.dispose();
    this.cyclops.dispose();
    this.hero.dispose();
    this.halo.material.dispose();
    this.backShadow.material.dispose();
    this.materials.dispose();
    this.textures.dispose();
    this.postMesh.geometry.dispose();
    this.postMat.dispose();
    if (this.rt) this.rt.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

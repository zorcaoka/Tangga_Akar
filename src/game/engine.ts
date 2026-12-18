import * as THREE from 'three';
import { isReducedMotion } from './prefs';
import { AudioEngine } from './audio';
import {
  CRATE_BASE_SIZE,
  CRATE_TIERS,
  ORE_SPECS,
  type ConsumableId,
  FIXED_DT,
  getAltitudeTier,
  LAVA_CLOSE_STEPS,
  LAVA_CRIT_STEPS,
  MAX_FRAME_DT,
  MAX_LOAD,
  OIL_PICKUP_AMOUNT,
  PATH_R,
  ALLY_DARK_RELIEF,
  ALLY_LIGHT_BONUS,
  DYNRES_UP_MAX_WINDOWS,
  LAMP_FLICKER_MULT,
  CLIFF_SLIP_DUR,
  CLIFF_SLIP_EVERY_MAX,
  CLIFF_SLIP_EVERY_MIN,
  CLIFF_TIRED_IDLE_SEC,
  TIRED_IDLE_SEC,
  DYNRES_ENABLED,
  DYNRES_FAST_DT,
  DYNRES_SCALES,
  DYNRES_SLOW_DT,
  DYNRES_WARMUP_FRAMES,
  DYNRES_WINDOW_FRAMES,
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
  RESCUE_FALLEN_LIFT,
  RESCUE_HERO_LIFT,
  RESCUE_LIFT_HEIGHT,
  RESCUE_SPRITE_DEPTH,
  smoothstep01,
  stairPosition,
  stepAngle,
} from './constants';
import { CrateManager } from './crates';
import {
  BatFlock,
  CyclopsWatcher,
  DustField,
  FairyFlock,
  LavaFloor,
  RainDrops,
} from './environment';
import { HERO_QOFF, HERO_WORLD_H, HERO_WORLD_W, Hero2D } from './hero2d';
import { createWorldMaterials } from './materials';
import { RootBridges } from './bridge';
import { RockField } from './rocks';
import { AllyFx } from './ally';
import { GameSimulation } from './simulation';
import { loadSaveData } from './storage';
import { createSharedTextures } from './textures';
import type {
  CrateTipData,
  HudSnapshot,
  OverlayFrameData,
  UpgradeKey,
  ContractId,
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

// Jeda minimum antar frame di perangkat sentuh (~30 FPS pada layar 60 Hz, dengan toleransi jitter rAF).
const MOBILE_FRAME_MIN_MS = 28;
// Jumlah interval rAF (median) untuk menaksir refresh rate layar non-sentuh.
const RAF_SAMPLE_FRAMES = 61;
// Jeda minimum antar render saat permainan dijeda.
const PAUSED_FRAME_MIN_MS = 100;
// Kualitas adaptif (lihat sampleFrameBudget).
const PERF_WARMUP_FRAMES = 120;
const PERF_WINDOW_FRAMES = 60;
const PERF_SLOW_RATIO = 1.3; // rata-rata jeda > 1.3x target -> mode hemat
const PERF_FAST_RATIO = 1.1; // < 1.1x target selama beberapa jendela -> kembali normal

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: GameEngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private cling = 0;
  private tiredK = 0;
  private limpK = 0;
  private slipK = 0;
  private slipT = -1;
  private slipNext = 4;
  private sq = 0;
  private sqV = 0;
  private sqPrevProg = 1;
  private sqPrevHit = 0;
  private lastLavaCd = 0;
  private readonly tmpGlow = new THREE.Vector3();
  private readonly dynEnabled =
    DYNRES_ENABLED || (typeof location !== 'undefined' && location.search.includes('dynres'));
  private dynLevel = 0;
  private dynFastNeeded = 3; // jendela cepat berturut-turut sebelum resolusi dinaikkan lagi
  private dynAcc = 0;
  private dynN = 0;
  private dynFrames = 0;
  private dynFastRuns = 0;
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
  private readonly bridges: RootBridges;
  private readonly rocks: RockField;
  private readonly allyFx: AllyFx;
  private readonly world: WorldManager;
  private readonly hero: Hero2D;
  private readonly halo: THREE.Sprite;
  private readonly backShadow: THREE.Sprite;
  private readonly moon: THREE.DirectionalLight;
  private readonly lamp: THREE.PointLight;
  private readonly bounceLight: THREE.PointLight;
  private readonly lavaLight: THREE.PointLight;
  // 0..1: seberapa gelap total saat minyak habis (memudar halus, tanpa kedip).
  private darkK = 0;
  private readonly hemi: THREE.HemisphereLight;
  private readonly drops: RainDrops;
  private readonly bats: BatFlock;
  private readonly fairies: FairyFlock;
  private readonly dust: DustField;
  private readonly lavaFloor: LavaFloor;
  private readonly sim: GameSimulation;

  private readonly view = { w: 1, h: 1 };
  private readonly camSmooth = { a: 0, y: 0, init: false };
  private readonly stepCurve = { stepId: -1, p: 0, e: 0, m: 0 };
  private upSign: 1 | -1 = 1;
  private heroScr = { x: 0, y: 0 };

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpRoot = new THREE.Vector3();
  private readonly heroGround = new THREE.Vector3(); // pijakan pemain saat meloncat
  private heroLift = false;
  private readonly tmpRescue = new THREE.Vector3();
  private rescueCarrying = false;
  private rescueCarryOffset = RESCUE_HERO_LIFT;
  private readonly tmpCamPos = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpMoonPos = new THREE.Vector3();
  private readonly tmpTip = new THREE.Vector3();

  private readonly rawMode: boolean;
  private readonly clock = new THREE.Clock();
  private elapsed = 0;
  private accumulator = 0;
  private frameId = 0;
  private disposed = false;
  private shadowCounter = 0;
  private shadowThin = false;
  // Kualitas adaptif: true bila rata-rata jeda frame jauh di atas target (HP 30 FPS / lainnya 60 FPS).
  private perfSlow = false;
  private perfAcc = 0;
  private perfN = 0;
  private perfFrames = 0;
  private perfFastRuns = 0;
  private perfFastNeeded = 2;
  private lastShadowStepId = -1;
  private needsInitialShadow = true;
  private trauma = 0;
  private kickY = 0; // pegas kamera: menunduk saat mendarat keras / terlempar lava
  private kickV = 0;
  private lastFallPh = -1;
  private lastFallStep = -1;
  private hitstopMs = 0;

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
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;display:block;image-rendering:pixelated;image-rendering:crisp-edges;';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.fog = new THREE.Fog(0x000000, 7, 19);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(44, 1, 0.1, 60);

    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tC: { value: null },
        tD: { value: null },
        res: { value: new THREE.Vector2() },
        near: { value: this.camera.near },
        far: { value: this.camera.far },
        uDark: { value: 0 },
        uLava: { value: new THREE.Vector3(0, -2, 0) },
        uLamp: { value: new THREE.Vector3(0.5, 0.5, 0) },
      },
      vertexShader: `void main(){gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
#define DARK_MULT 0.9
uniform sampler2D tC,tD;uniform vec2 res;uniform float near,far,uDark;uniform vec3 uLava,uLamp;
float ld(float z){float n=z*2.-1.;return 2.*near*far/(far+near-n*(far-near));}
float b2(vec2 a){a=floor(a);return fract(dot(a,vec2(.5,a.y*.75)));}
float b4(vec2 a){return b2(.5*a)*.25+b2(a);}
float L(vec2 uv){return dot(texture2D(tC,uv).rgb,vec3(.299,.587,.114));}
void main(){
  vec2 px=1./res,uv=gl_FragCoord.xy*px;
  float raw=clamp(L(uv),0.,1.);
  raw*=1.-DARK_MULT*uDark;
  // Pendar: lava memancar dari bawah layar, lentera punya halo lembut (keduanya ikut didither).
  float lavaD=uv.y-uLava.y;
  raw*=1.+uLava.z*.6*smoothstep(.26,.0,lavaD); // panas lava menguatkan yang sudah terang; hitam tetap hitam
  vec2 lq=(uv-uLamp.xy)*vec2(res.x/res.y,1.);
  raw+=uLamp.z*.0*exp(-dot(lq,lq)*38.); // halo lentera dimatikan: mengangkat latar sekitar hero sehingga hero tenggelam
  raw=clamp(raw,0.,1.);
  float l=pow(raw,.48);
  l=smoothstep(.10,.84,l);
  float bands=floor(l*4.+.3)/4.;
  float d=ld(texture2D(tD,uv).r);
  float dl=ld(texture2D(tD,uv-vec2(px.x,0.)).r),dr=ld(texture2D(tD,uv+vec2(px.x,0.)).r);
  float dd=ld(texture2D(tD,uv-vec2(0.,px.y)).r),du=ld(texture2D(tD,uv+vec2(0.,px.y)).r);
  float th=.024*d+.024;
  float behind=d-min(min(dl,dr),min(du,dd));
  float front=max(max(dl,dr),max(du,dd))-d;
  float q=mix(l,bands,.62);
  float v=step(b4(floor(gl_FragCoord.xy*.5))+.012,q);
  if(raw>.95) v=1.;
  else if(raw<.01) v=0.;
  if(behind>th) v=0.;
  else if(front>th&&du>d+th&&l>.10) v=1.;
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

    this.moon = new THREE.DirectionalLight(0xffffff, 0.78);
    this.lamp = new THREE.PointLight(0xffffff, 7.6, 13.5, 1.35);
    this.lamp.castShadow = true;
    // 256 per sisi kubus: atlas bayangan 1024x512 (bukan 2048x1024) = isi/bandwidth tiap update 4x lebih kecil.
    this.lamp.shadow.mapSize.set(256, 256);
    this.lamp.shadow.camera.near = 0.45;
    this.lamp.shadow.camera.far = 14;
    this.lamp.shadow.bias = -0.003;
    this.bounceLight = new THREE.PointLight(0xffffff, 2.0, 8.0, 1.4);
    this.lavaLight = new THREE.PointLight(0xffffff, 2.8, 24.0, 1.15);
    this.hemi = new THREE.HemisphereLight(0xb0b0b0, 0x141414, 0.16);
    this.scene.add(
      this.moon,
      this.moon.target,
      this.lamp,
      this.bounceLight,
      this.lavaLight,
      this.hemi,
    );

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
    this.bridges = new RootBridges(this.scene, this.materials);
    this.rocks = new RockField(this.scene);
    this.allyFx = new AllyFx(this.scene);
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
    this.fairies = new FairyFlock(this.scene, this.textures, 2.3);
    this.dust = new DustField(this.scene);
    this.lavaFloor = new LavaFloor(this.scene, this.textures);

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

  // Geraman Cyclops: panning mengikuti posisi jendela di layar, volume menurun dengan jarak vertikal.
  private playCyclopsGrowl(): void {
    const win = this.cyclops.getActiveWindow();
    if (!win) {
      this.audio.playGrowl();
      return;
    }
    win.group.getWorldPosition(this.tmpGlow);
    const dy = Math.abs(this.tmpGlow.y - this.tmpRoot.y);
    this.tmpGlow.project(this.camera);
    this.audio.playGrowl(clamp(this.tmpGlow.x, -1, 1) * 0.9, clamp(1 - dy / 16, 0.35, 1));
  }

  // Resolusi dinamis: turunkan resolusi internal bila FPS jatuh, naikkan lagi bila stabil.
  private sampleDynamicResolution(rawDt: number): void {
    if (!this.dynEnabled || this.isSoftwareGl || this.disposed || document.hidden) return;
    this.dynFrames++;
    if (this.dynFrames < DYNRES_WARMUP_FRAMES) return;
    this.dynAcc += Math.min(rawDt, 0.1);
    if (++this.dynN < DYNRES_WINDOW_FRAMES) return;
    const avg = this.dynAcc / this.dynN;
    this.dynAcc = 0;
    this.dynN = 0;
    const max = DYNRES_SCALES.length - 1;
    if (avg > DYNRES_SLOW_DT && this.dynLevel < max) {
      this.dynLevel++;
      this.dynFastRuns = 0;
      // Backoff: setiap kali harus turun lagi, naik kembali butuh lebih lama (cegah bolak-balik).
      this.dynFastNeeded = Math.min(DYNRES_UP_MAX_WINDOWS, this.dynFastNeeded * 2);
      this.handleResize();
    } else if (avg < DYNRES_FAST_DT && this.dynLevel > 0) {
      if (++this.dynFastRuns >= this.dynFastNeeded) {
        this.dynLevel--;
        this.dynFastRuns = 0;
        this.handleResize();
      }
    } else {
      this.dynFastRuns = 0;
    }
  }

  // Ukur jeda frame nyata saat bermain (jendela 60 frame). Bila jauh di atas target, kurangi update peta
  // bayangan; kembali normal setelah beberapa jendela cepat berturut-turut (backoff mencegah bolak-balik).
  private sampleFrameBudget(rawDt: number): void {
    if (this.isSoftwareGl || this.disposed || document.hidden || this.sim.flow !== 'playing') {
      this.perfAcc = 0;
      this.perfN = 0;
      return;
    }
    if (++this.perfFrames < PERF_WARMUP_FRAMES) return;
    this.perfAcc += Math.min(rawDt, 0.2);
    if (++this.perfN < PERF_WINDOW_FRAMES) return;
    const avg = this.perfAcc / this.perfN;
    this.perfAcc = 0;
    this.perfN = 0;
    const target = this.capFps ? 1 / 30 : 1 / 60;
    if (!this.perfSlow) {
      if (avg > target * PERF_SLOW_RATIO) {
        this.perfSlow = true;
        this.perfFastRuns = 0;
      }
    } else if (avg < target * PERF_FAST_RATIO) {
      if (++this.perfFastRuns >= this.perfFastNeeded) {
        this.perfSlow = false;
        this.perfFastRuns = 0;
        this.perfFastNeeded = Math.min(16, this.perfFastNeeded * 2);
      }
    } else {
      this.perfFastRuns = 0;
    }
  }

  // Deteksi perangkat sentuh utama (HP/tablet): pointer kasar tanpa hover.
  private readonly capFps: boolean =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(hover: hover)').matches;
  private lastFrameMs = 0;
  // Layar refresh tinggi (desktop 120/144/240 Hz): ukur interval rAF di awal, lalu render tiap frame
  // ke-N agar ~60 FPS (144 Hz -> 72, 120/240 Hz -> 60). 60/75/90 Hz tidak dibatasi.
  private readonly rafIntervals = new Float32Array(RAF_SAMPLE_FRAMES);
  private rafSampleN = 0;
  private lastRafMs = 0;
  private frameDiv = 1;
  private frameSkip = 0;
  private lastPausedMs = 0;

  private skipHighRefresh(): boolean {
    if (this.rafSampleN < RAF_SAMPLE_FRAMES) {
      const nowMs = performance.now();
      const d = nowMs - this.lastRafMs;
      this.lastRafMs = nowMs;
      if (d > 0 && d < 100) {
        this.rafIntervals[this.rafSampleN++] = d;
        if (this.rafSampleN === RAF_SAMPLE_FRAMES) {
          this.rafIntervals.sort();
          const hz = 1000 / this.rafIntervals[RAF_SAMPLE_FRAMES >> 1];
          this.frameDiv = Math.max(1, Math.floor(hz / 60 + 0.2));
        }
      }
      return false;
    }
    return this.frameDiv > 1 && ++this.frameSkip % this.frameDiv !== 0;
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const wPx = Math.max(1, window.innerWidth);
    const hPx = Math.max(1, window.innerHeight);
    const px = Math.max(1, hPx / 600) * DYNRES_SCALES[this.dynLevel];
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
      snapshot.achievementEvents = this.sim.consumePendingAchievements();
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
      Math.sin(this.elapsed * 5.3) * 0.45;

    if (this.sim.oil <= 0) {
      this.lamp.intensity = 1.8 + Math.sin(this.elapsed * 29) * 0.35;
      this.lamp.distance = 5.5;
      this.bounceLight.intensity = 0.35;
      this.bounceLight.distance = 3.6;
      this.fog.near = 6.5;
      this.fog.far = 15.5;
    } else {
      this.lamp.intensity = 3.2 + 4.4 * f + flicker * LAMP_FLICKER_MULT;
      this.lamp.distance = (7.0 + 6.5 * f) * (this.sim.ally?.state === 'follow' ? 1 + ALLY_LIGHT_BONUS : 1);
      this.bounceLight.intensity = 0.65 + 1.35 * f + flicker * LAMP_FLICKER_MULT * 0.24;
      this.bounceLight.distance = 4.5 + 3.5 * f;
      this.fog.near = 7.5 + 3.5 * f;
      this.fog.far = 16.5 + 10.5 * f;
    }

    // Gelap total saat minyak habis: lampu, cahaya pantul, ambient, dan bulan memudar ke nol,
    // kabut merapat, dan shader menurunkan sisa cahaya. Hanya botol minyak dan lava yang tetap berpendar.
    if (activeDt > 0) {
      const target = this.sim.oil <= 0 ? (this.sim.ally?.state === 'follow' ? 1 - ALLY_DARK_RELIEF : 1) : 0;
      this.darkK += (target - this.darkK) * Math.min(1, activeDt * 1.8);
      if (Math.abs(target - this.darkK) < 0.002) this.darkK = target;
    }
    const dk = this.darkK;
    if (dk > 0) {
      this.lamp.intensity *= 1 - dk;
      this.bounceLight.intensity *= 1 - dk;
      this.fog.near = this.fog.near + (1.0 - this.fog.near) * dk;
      this.fog.far = this.fog.far + (5.0 - this.fog.far) * dk;
    }
    this.hemi.intensity = 0.16 * (1 - dk);
    this.moon.intensity = 0.78 * (1 - dk);
    this.postMat.uniforms.uDark.value = dk;
    this.crates.oilBeacon = dk;

    // Cahaya lava menyinari tangga dan akar dari bawah saat permukaan magma mendekat.
    if (this.sim.flow === 'home') {
      this.lavaLight.intensity = 0;
    } else {
      const gap = Math.max(0, this.sim.getLavaGapSteps());
      const closeness = clamp(1 - gap / (LAVA_CLOSE_STEPS * 1.4), 0, 1);
      const lavaPulse = 0.85 + 0.15 * Math.sin(this.elapsed * 6.5);
      polar(PATH_R * 0.72, this.camSmooth.a, this.sim.lavaY + 1.6, this.tmpMoonPos);
      this.lavaLight.position.copy(this.tmpMoonPos);
      this.lavaLight.intensity = (2.2 + closeness * 6.0) * lavaPulse * (1 - 0.65 * dk);
      this.lavaLight.distance = 8 + closeness * 7; // jatuh cepat: tepi bawah terang, sisanya gelap (bukan abu merata)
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
      const armActive = this.cyclops.armPhase !== 'idle';
      const newStep = this.sim.stepId !== this.lastShadowStepId;
      const moving = this.sim.prog < 1;
      // Perangkat yang tertinggal dari target FPS: peta bayangan kubus (6 render adegan) saat melangkah
      // cukup tiap frame kedua, dan saat diam tiap frame keempat. Langkah baru & tangan Cyclops tetap segera.
      const thin = this.perfSlow && !newStep && !armActive && (this.shadowThin = !this.shadowThin);
      const cadence = this.isSoftwareGl || this.perfSlow ? 4 : 2;
      if (!thin && (newStep || moving || armActive || this.shadowCounter++ % cadence === 0)) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.lastShadowStepId = this.sim.stepId;
    }
  }

  // Isi target tangan Cyclops dari tahap penyelamatan di simulasi (jatuh ke-4).
  private updateRescueArm(): void {
    const rs = this.sim.rescue;
    const r = this.cyclops.rescue;
    this.rescueCarrying = false;
    if (!rs || rs.stage === 'carry') {
      r.on = false;
      return;
    }
    const k = clamp(rs.t / rs.dur, 0, 1);
    const fallenPhase = rs.stage === 'reach' || rs.stage === 'lift';
    const liftOffset = fallenPhase ? RESCUE_FALLEN_LIFT : RESCUE_HERO_LIFT;
    this.rescueCarryOffset = liftOffset;
    r.on = true;
    stairPosition(fallenPhase ? rs.from : rs.to, r.target);
    r.target.y += liftOffset;
    if (rs.stage === 'reach') {
      r.ext = 0.1 + 0.9 * smoothstep01(k / 0.78);
      r.grip = smoothstep01((k - 0.65) / 0.35);
      r.lift = 0;
    } else if (rs.stage === 'lift') {
      // Angkat dulu dari pijakan, baru ditarik ke arah jendela.
      const up = smoothstep01(k / 0.45);
      const pull = smoothstep01((k - 0.3) / 0.7);
      r.ext = 1 - 0.15 * pull;
      r.grip = 1;
      r.lift = RESCUE_LIFT_HEIGHT * up;
      this.rescueCarrying = true;
    } else if (rs.stage === 'place') {
      // Kebalikannya: dibawa mendekat, lalu diturunkan pelan ke pijakan.
      const come = smoothstep01(k / 0.6);
      const down = smoothstep01((k - 0.45) / 0.55);
      r.ext = 0.85 + 0.15 * come;
      r.grip = 1;
      r.lift = RESCUE_LIFT_HEIGHT * (1 - down);
      this.rescueCarrying = true;
    } else {
      // Buka genggaman terlebih dahulu di pos, lalu tarik tangan menjauh ke jendela.
      r.grip = 1 - smoothstep01(k / 0.35);
      r.ext = 1 - 0.9 * smoothstep01((k - 0.25) / 0.75);
      r.lift = 0;
    }
  }

  private updateHero(
    dt: number,
    root: THREE.Vector3,
    renderProg = this.sim.prog,
    contOut = false,
  ): void {
    const tanH = Math.tan((this.camera.fov * Math.PI) / 360);
    // Sprite hero dirender dalam piksel tetap. Saat resolusi dinamis menurunkan resolusi internal,
    // seluruh hitungan hero memakai satuan piksel tingkat 0 agar ukurannya di layar tidak membesar.
    const dynK = DYNRES_SCALES[this.dynLevel];
    const w = this.view.w * dynK;
    const h = this.view.h * dynK;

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
    const zc = rProj.z;

    const n1 = proj(stairPosition(this.sim.idx + 1));
    const n0 = proj(stairPosition(this.sim.idx));
    const ux = n1.x - n0.x;
    if (Math.abs(ux) > 6) {
      this.upSign = ux > 0 ? 1 : -1;
    }
    const facing = (this.upSign * this.sim.moveDir) as 1 | -1;
    this.sim.facing = facing;

    // Sprite pemain menempatkan kakinya relatif terhadap tangga. Saat digenggam tangan Cyclops (root
    // melayang), acuan tangga diambil dari tangga aslinya supaya badan ikut terangkat bersama root
    // dan kaki tidak "menempel" di tangga yang ditinggalkan.
    let sx = rx;
    let sy = ry;
    if (this.rescueCarrying) {
      const base = proj(stairPosition(this.sim.idx));
      sx = Math.round(base.x);
      sy = Math.round(base.y);
    } else if (this.heroLift) {
      // Meloncat: badan terangkat bersama root, kaki tetap dirujuk ke pijakan di bawahnya.
      const base = proj(this.heroGround);
      sx = Math.round(base.x);
      sy = Math.round(base.y);
    }
    const stair = (k: number) => {
      const p = proj(stairPosition(k));
      return { x: (p.x - sx) * facing, y: sy - p.y };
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
        prog: renderProg,
        hit: this.sim.hit,
        stepId: this.sim.stepId,
        facing,
        jump: this.sim.fallS ? null : this.sim.hopProgress(),
        cling: this.cling,
        tired: this.tiredK,
        slip: this.slipK,
        limp: this.limpK,
        contIn: this.sim.stepContIn,
        contOut,
        sizes: this.sim.cargo.map((o) => CRATE_TIERS[o.t].scale),
        quals: this.sim.cargo.map((o) => o.q),
        specials: this.sim.cargo.map((o) => (o.sp === 'fragile' ? 1 : o.sp === 'vib' ? 2 : 0)),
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
        edge: null,
        pain: Boolean(this.sim.fallS) || this.sim.flow === 'gameover',
        pick,
        swing:
          this.sim.flow === 'playing' && this.sim.prog >= 1 && !pick && this.sim.lastHit.seq > 0 && this.sim.lastHit.t < 0.7
            ? this.sim.lastHit.t
            : null,
        rootX: rProj.x * facing,
        rootY: rProj.y,
        stair,
      },
      this.isSoftwareGl || this.sim.flow !== 'playing',
    );

    const zq = zc - 2.6;
    const nx = ((rx - w / 2) / (h / 2)) * tanH;
    const ny = (-(ry - h / 2) / (h / 2)) * tanH;
    const wq = (2 * tanH * zq) / h;
    const wo = (2 * tanH * zc) / h;

    // Saat jatuh, sprite ditempatkan di kedalaman akar agar tangga di depannya menutupi badan yang
    // terperosok. Ukuran di layar tidak berubah karena ukuran sprite tidak bergantung kedalaman.
    // Selama penyelamatan sprite berada tepat di depan titik genggam agar jari tangan Cyclops yang
    // melengkung terlihat menutupi badan pemain (bukan tersembunyi di belakang sprite).
    const zd =
      this.sim.fallS !== null
        ? zc - 0.06
        : this.cyclops.rescue.on
          ? zc - RESCUE_SPRITE_DEPTH
          : zq;
    const wd = (2 * tanH * zd) / h;
    this.hero.quad.position.set(nx * zd, ny * zd + HERO_QOFF * wd, -zd);
    this.hero.quad.scale.set(HERO_WORLD_W * wd * facing, HERO_WORLD_H * wd, 1);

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

    const oilScale =
      (this.sim.oil <= 0 ? 0.22 : 0.45 + 0.55 * (this.sim.oil / 100)) * (1 - this.darkK);
    // Sprite hero ikut menggelap, tersisa siluet samar.
    const heroShade = 1 - 0.6 * this.darkK;
    this.hero.quad.material.color.setScalar(heroShade);
    this.backShadow.position.set(
      nx * zq,
      ny * zq + this.hero.centerOffsetY * wq,
      -zq - 0.03,
    );
    this.backShadow.scale.set(HERO_WORLD_W * wq * 1.7, 272 * wq * 1.5, 1);

    this.halo.position.set(nx * zq + lx * wq, ny * zq + ly * wq, -zq - 0.08);
    this.halo.scale.setScalar(
      58 * wq * oilScale * (1 + Math.sin(this.elapsed * 17) * 0.03),
    );

    // Pendar post-process: posisi layar lentera dan permukaan lava (UV 0..1).
    this.tmpGlow.copy(this.lamp.position).project(this.camera);
    this.postMat.uniforms.uLamp.value.set(
      this.tmpGlow.x * 0.5 + 0.5,
      this.tmpGlow.y * 0.5 + 0.5,
      this.sim.flow === 'playing' || this.sim.flow === 'station' ? oilScale : 0,
    );
    if (this.sim.flow === 'home') {
      this.postMat.uniforms.uLava.value.z = 0;
    } else {
      this.tmpGlow.set(0, this.sim.lavaY, 0).project(this.camera);
      const gap = Math.max(0, this.sim.getLavaGapSteps());
      const close = clamp(1 - gap / (LAVA_CLOSE_STEPS * 1.6), 0, 1);
      this.postMat.uniforms.uLava.value.set(
        0,
        this.tmpGlow.y * 0.5 + 0.5,
        0.35 + 0.65 * close,
      );
    }

    // Tebing samping: menempel (halus), capek bila diam lama, tergelincir kosmetik acak.
    if (dt > 0) {
      const inCliff = this.sim.inCliff && !this.sim.fallS;
      this.cling += ((inCliff ? 1 : 0) - this.cling) * Math.min(1, dt * 6);
      const thr = inCliff ? CLIFF_TIRED_IDLE_SEC : TIRED_IDLE_SEC;
      const tiredTarget = this.sim.flow === 'playing' ? clamp((this.sim.idleT - thr) / 1.5, 0, 1) : 0;
      this.tiredK += (tiredTarget - this.tiredK) * Math.min(1, dt * 3);
      const rs = this.sim.rescue?.stage;
      const limpTarget = rs === 'lift' || rs === 'carry' || rs === 'place' ? 1 : 0;
      this.limpK += (limpTarget - this.limpK) * Math.min(1, dt * 5);
      if (this.slipT >= 0) {
        this.slipT += dt;
        const u = this.slipT / CLIFF_SLIP_DUR;
        if (u >= 1) {
          this.slipT = -1;
          this.slipK = 0;
          this.slipNext = CLIFF_SLIP_EVERY_MIN + Math.random() * (CLIFF_SLIP_EVERY_MAX - CLIFF_SLIP_EVERY_MIN);
        } else {
          this.slipK = Math.sin(Math.PI * u);
        }
      } else if (inCliff) {
        this.slipNext -= dt;
        if (this.slipNext <= 0 && !isReducedMotion()) this.slipT = 0;
      }
    }

    // Squash & stretch: memantul saat mendarat, memanjang saat mulai melangkah, tertekan saat kena lava.
    if (dt > 0) {
      const rm = isReducedMotion() ? 0 : 1;
      if (this.sqPrevProg < 1 && renderProg >= 1) this.sqV -= 2.4 * rm;
      else if (this.sqPrevProg >= 1 && renderProg > 0 && renderProg < 1) this.sqV += 1.3 * rm;
      if (this.sim.hit > 0.95 && this.sqPrevHit <= 0.95) this.sqV -= 4.5 * rm;
      this.sqPrevProg = renderProg;
      this.sqPrevHit = this.sim.hit;
      this.sqV += (-this.sq * 190 - this.sqV * 15) * Math.min(dt, 0.05);
      this.sq = clamp(this.sq + this.sqV * Math.min(dt, 0.05), -0.12, 0.1);
    }
    if (this.sq !== 0 && !this.sim.fallS && !this.rescueCarrying) {
      const k = 1 + this.sq;
      // Skala dari telapak kaki: dasar sprite tetap, tinggi/lebar berubah (volume dijaga).
      this.hero.quad.scale.set(HERO_WORLD_W * wd * facing / Math.sqrt(k), HERO_WORLD_H * wd * k, 1);
      this.hero.quad.position.y += (HERO_WORLD_H * wd * (k - 1)) / 2;
    }

    const sc = window.innerHeight / h;
    this.heroScr.x = rx * sc;
    this.heroScr.y = (ry - (this.hero.centerOffsetY + 44)) * sc;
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
    const canPickCrate = Boolean(adj && this.sim.load < MAX_LOAD);
    const canPickOil = Boolean(adjOil && (!adj || this.sim.load >= MAX_LOAD));

    if (readyToPick) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (canPickCrate && adj) {
        const c = adj.c;
        this.tmpTip.copy(c.mesh.position);
        this.tmpTip.y += (CRATE_BASE_SIZE * CRATE_TIERS[c.tier].scale) / 2 + 0.08;
        this.tmpTip.project(this.camera);
        if (
          this.tmpTip.z <= 1 &&
          Math.abs(this.tmpTip.x) <= 1.05 &&
          Math.abs(this.tmpTip.y) <= 1
        ) {
          const d = Math.abs(c.k - this.sim.idx);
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
            near: true,
            far: false,
            screenX: ((this.tmpTip.x + 1) / 2) * vw,
            screenY: ((1 - this.tmpTip.y) / 2) * vh,
          });
        }
      } else if (canPickOil && adjOil) {
        const oil = adjOil.o;
        this.tmpTip.copy(oil.mesh.position);
        this.tmpTip.y += 0.42;
        this.tmpTip.project(this.camera);
        if (
          this.tmpTip.z <= 1 &&
          Math.abs(this.tmpTip.x) <= 1.05 &&
          Math.abs(this.tmpTip.y) <= 1
        ) {
          const d = Math.abs(oil.k - this.sim.idx);
          tips.push({
            kind: 'oil',
            k: oil.k,
            dd: oil.k - this.sim.idx,
            name: 'LANTERN OIL',
            starsText: `+${OIL_PICKUP_AMOUNT}%`,
            tierLabel: 'botol',
            qualityText: 'refill',
            special: null,
            price: 0,
            distanceMeters: +(d * STEP_DIST).toFixed(1),
            rar: 3,
            near: true,
            far: false,
            screenX: ((this.tmpTip.x + 1) / 2) * vw,
            screenY: ((1 - this.tmpTip.y) / 2) * vh,
          });
        }
      }
    }

    const nearTip = tips[0] ?? null;

    let oreTipOn = false;
    let oreTipX = 0;
    let oreTipY = 0;
    let oreTipText = '';
    const no = active && !this.sim.fallS ? this.sim.nearbyOre() : null;
    if (no && this.rocks.labelPos('ore', no.n, this.tmpTip)) {
      this.tmpTip.y += 0.5;
      this.tmpTip.project(this.camera);
      if (this.tmpTip.z <= 1 && Math.abs(this.tmpTip.x) <= 1.05 && Math.abs(this.tmpTip.y) <= 1) {
        oreTipOn = true;
        oreTipX = ((this.tmpTip.x + 1) / 2) * window.innerWidth;
        oreTipY = ((1 - this.tmpTip.y) / 2) * window.innerHeight;
        const sp = ORE_SPECS[no.kind];
        oreTipText = `◆ ${sp.name.toUpperCase()}\nCan be mined · ${no.dist === 0 ? 'click / E' : no.dist > 0 ? `${no.dist} step(s) away` : 'behind you'}\nHeavy: takes ${sp.slots} bag slots`;
      }
    }

    let mineOn = false;
    let mineX = 0;
    let mineY = 0;
    const mt = active ? this.sim.hammerTarget() : null;
    if (mt && this.rocks.labelPos(mt.kind, mt.n, this.tmpTip)) {
      this.tmpTip.project(this.camera);
      if (this.tmpTip.z <= 1 && Math.abs(this.tmpTip.x) <= 1.05 && Math.abs(this.tmpTip.y) <= 1) {
        mineOn = true;
        // Digeser ke kanan-atas supaya tidak menutupi tubuh hero yang berdiri di depan batu.
        mineX = ((this.tmpTip.x + 1) / 2) * window.innerWidth + 48;
        mineY = ((1 - this.tmpTip.y) / 2) * window.innerHeight - 70;
      }
    }

    return {
      lavaGapSteps: Math.max(0, +this.sim.getLavaGapSteps().toFixed(1)),
      lavaActive: this.sim.lavaActive,
      heroX: this.heroScr.x,
      heroY: this.heroScr.y,
      facing: this.sim.facing,
      gaugePct: 50 + clamp(this.sim.bal.b, -1, 1) * 46,
      oilPct: this.sim.oil,
      tips,
      nearDd: nearTip ? nearTip.dd : null,
      nearKind: nearTip ? nearTip.kind : null,
      nearX: nearTip ? nearTip.screenX : 0,
      nearY: nearTip ? nearTip.screenY : 0,
      mineOn,
      mineX,
      mineY,
      oreTipOn,
      oreTipX,
      oreTipY,
      oreTipText,
    };
  }

  private tick = (): void => {
    if (this.disposed) return;

    // Perangkat sentuh/HP: batasi ke ~30 FPS (lewati setiap frame kedua) agar CPU raster hero & GPU
    // tidak kewalahan. Dilewati sebelum clock.getDelta supaya dt simulasi tetap akurat.
    if (this.capFps) {
      const nowMs = performance.now();
      if (nowMs - this.lastFrameMs < MOBILE_FRAME_MIN_MS) {
        this.scheduleNextTick();
        return;
      }
      this.lastFrameMs = nowMs;
    } else if (!this.isSoftwareGl && this.skipHighRefresh()) {
      this.scheduleNextTick();
      return;
    }
    // Dijeda: adegan beku di balik menu, cukup ~10 FPS (hemat baterai & panas HP).
    if (this.sim.flow === 'paused') {
      const nowMs = performance.now();
      if (nowMs - this.lastPausedMs < PAUSED_FRAME_MIN_MS) {
        this.scheduleNextTick();
        return;
      }
      this.lastPausedMs = nowMs;
    }

    const rawDt = this.clock.getDelta();
    this.sampleDynamicResolution(rawDt);
    this.sampleFrameBudget(rawDt);
    if (this.sim.pendingTrauma > 0) {
      this.trauma = Math.min(1, this.trauma + this.sim.pendingTrauma);
      this.sim.pendingTrauma = 0;
    }
    if (this.sim.pendingHitStopMs > 0) {
      this.hitstopMs = Math.max(this.hitstopMs, this.sim.pendingHitStopMs);
      this.sim.pendingHitStopMs = 0;
    }

    const isPlaying = this.sim.flow === 'playing';
    const isStation = this.sim.flow === 'station';
    const isTitle = this.sim.flow === 'title';
    const isPaused = this.sim.flow === 'paused';
    const isGameOver = this.sim.flow === 'gameover';

    let hitstopActive = false;
    if (!isPaused && this.hitstopMs > 0) {
      hitstopActive = true;
      this.hitstopMs = Math.max(0, this.hitstopMs - rawDt * 1000);
    }

    const frameDt = Math.min(rawDt, MAX_FRAME_DT);
    const activeDt = !hitstopActive && (isPlaying || isTitle || isStation) ? frameDt : 0;

    if (isPlaying || isStation) {
      this.elapsed += activeDt;
      this.accumulator += activeDt;
      while (this.accumulator >= FIXED_DT) {
        this.sim.fixedUpdate(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
      this.crates.update(activeDt, this.elapsed, this.sim.idx);
      this.updateAmbientAudio(isPlaying);
      this.bridges.update(this.sim.idx, this.sim.bridges);
      this.rocks.update(activeDt, this.sim);
      this.allyFx.update(this.elapsed, this.sim.ally, this.lamp.position);
      if (isPlaying && this.sim.lavaActive && !this.sim.fallS) {
        const gap = this.sim.getLavaGapSteps();
        if (gap <= LAVA_CRIT_STEPS) {
          const proximity = clamp(1 - gap / LAVA_CRIT_STEPS, 0, 1);
          this.trauma = Math.max(this.trauma, 0.08 + 0.12 * proximity);
        }
      }
    } else if (isTitle) {
      this.elapsed += activeDt;
      this.updateAmbientAudio(false);
    } else {
      this.accumulator = 0;
      this.updateAmbientAudio(false);
    }

    // Interpolated camera & visual world update
    const canSubstepInterp =
      isPlaying &&
      this.sim.prog < 1 &&
      !this.sim.fallS &&
      !this.sim.picking &&
      !this.sim.putting &&
      !this.sim.rescue &&
      this.sim.stepDur > 0;
    const renderProg = canSubstepInterp
      ? clamp(this.sim.prog + this.accumulator / this.sim.stepDur, 0, 1)
      : this.sim.prog;
    const contOut = this.sim.isStepContinuingOut();

    if (this.sim.stepId !== this.stepCurve.stepId) {
      this.stepCurve.stepId = this.sim.stepId;
      if (renderProg >= 1) {
        this.stepCurve.p = 1;
        this.stepCurve.e = 1;
        this.stepCurve.m = 0;
      } else {
        this.stepCurve.p = 0;
        this.stepCurve.e = 0;
        this.stepCurve.m = !this.sim.fallS && this.sim.stepContIn ? 0.85 : 0;
      }
    }

    let e: number;
    if (this.sim.fallS) {
      e = easeInOutQuad(renderProg);
      this.stepCurve.p = renderProg;
      this.stepCurve.e = e;
    } else if (renderProg >= 1 - 1e-4) {
      e = 1;
      this.stepCurve.p = 1;
      this.stepCurve.e = 1;
      this.stepCurve.m = contOut ? 0.85 : 0;
    } else if (renderProg > this.stepCurve.p) {
      const v1 = contOut ? 0.85 : 0;
      const e0 = this.stepCurve.e;
      const m0 = this.stepCurve.m;
      const h = Math.max(1e-4, 1 - this.stepCurve.p);
      const u = clamp((renderProg - this.stepCurve.p) / h, 0, 1);
      const u2 = u * u;
      const u3 = u2 * u;
      const nextE = clamp(
        (2 * u3 - 3 * u2 + 1) * e0 +
          (u3 - 2 * u2 + u) * (h * m0) +
          (-2 * u3 + 3 * u2) +
          (u3 - u2) * (h * v1),
        e0,
        1,
      );
      const nextM = clamp(
        ((6 * u2 - 6 * u) * e0 +
          (3 * u2 - 4 * u + 1) * (h * m0) +
          (-6 * u2 + 6 * u) +
          (3 * u2 - 2 * u) * (h * v1)) /
          h,
        0,
        2.2,
      );
      this.stepCurve.p = renderProg;
      this.stepCurve.e = nextE;
      this.stepCurve.m = nextM;
      e = nextE;
    } else {
      e = this.stepCurve.e;
    }

    const aFrom = stepAngle(this.sim.from);
    const yFrom = (this.sim.from + 1) * STEP_H;
    const aTo = stepAngle(this.sim.idx);
    const yTo = (this.sim.idx + 1) * STEP_H;
    const a = aFrom + (aTo - aFrom) * e;
    const y = yFrom + (yTo - yFrom) * e;

    const ca = a;
    const cy = y;
    if (!this.camSmooth.init) {
      this.camSmooth.a = ca;
      this.camSmooth.y = cy;
      this.camSmooth.init = true;
    }
    const camAlpha = 1 - Math.exp(-activeDt * 6.5);
    this.camSmooth.a += (ca - this.camSmooth.a) * camAlpha;
    this.camSmooth.y += (cy - this.camSmooth.y) * camAlpha;

    polar(12.2, this.camSmooth.a + 0.55, this.camSmooth.y + 1.65, this.tmpCamPos);
    const portraitBias = Math.min(1, Math.max(0, (1.0 - this.camera.aspect) / 0.6)) * 0.85;
    this.tmpLook
      .set(0, this.camSmooth.y + 1.0, 0)
      .lerp(polar(PATH_R, a, y + 1.0, this.tmpRoot), portraitBias);

    if (this.trauma > 0 && !isPaused) {
      const shakePower = this.trauma * this.trauma;
      const motionScale = isReducedMotion() ? 0.25 : 1;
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

    if (!isPaused && (this.kickY !== 0 || this.kickV !== 0)) {
      // Pegas teredam: hentakan vertikal singkat lalu kembali (pada hit-stop tetap jalan, terasa "berat").
      this.kickV += (-70 * this.kickY - 11 * this.kickV) * frameDt;
      this.kickY += this.kickV * frameDt;
      if (Math.abs(this.kickY) < 1e-4 && Math.abs(this.kickV) < 1e-3) this.kickY = this.kickV = 0;
      const k = this.kickY * (isReducedMotion() ? 0.25 : 1);
      this.tmpCamPos.y += k;
      this.tmpLook.y += k * 0.6;
    }
    this.camera.position.copy(this.tmpCamPos);
    this.camera.lookAt(this.tmpLook);
    this.camera.updateMatrixWorld(true);

    polar(PATH_R, a, y, this.tmpRoot);
    this.heroGround.copy(this.tmpRoot);
    const hopH = this.sim.hopHeight();
    this.heroLift = hopH > 0.001;
    if (this.heroLift) this.tmpRoot.y += hopH;
    this.updateLighting(activeDt);

    if (activeDt > 0) {
      this.drops.update(activeDt, this.camSmooth.y, this.camera);
      this.updateRescueArm();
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
            this.playCyclopsGrowl();
            if (this.sim.flow === 'playing') {
              this.sim.addLog('Something is peeking from behind the window...');
            }
          },
          onGazeStart: () => {
            this.playCyclopsGrowl();
            if (this.sim.flow === 'playing') {
              this.sim.recordCyclopsGaze();
            }
          },
          onArmReach: () => {
            if (this.sim.flow === 'playing') {
              this.audio.playWoodTap(0.4);
            }
          },
        },
      );
      this.bats.update(activeDt, this.elapsed, this.camSmooth.y, this.camera);
      this.fairies.update(activeDt, this.elapsed, this.camSmooth.y, this.camera);
      if (this.sim.lavaHitCooldown > 2.1 && this.lastLavaCd <= 2.1) {
        this.lavaFloor.burst(this.camSmooth.a, this.sim.lavaY);
        this.rocks.embersAt(this.heroGround);
        this.kickV += 3.2;
      }
      this.lastLavaCd = this.sim.lavaHitCooldown;
      this.lavaFloor.update(
        activeDt,
        this.elapsed,
        this.sim.lavaY,
        this.tmpRoot.y,
        this.sim.flow !== 'home',
      );
      const fs = this.sim.fallS;
      const fph = fs ? fs.ph : -1;
      if (fph === 1 && this.lastFallPh === 0) {
        this.rocks.dustAt(this.heroGround, 1);
        this.kickV -= 4.2;
      } else if (fph === 1 && this.sim.stepId !== this.lastFallStep) {
        this.rocks.dustAt(this.heroGround, 0.25);
        this.kickV -= 1.2;
      }
      this.lastFallPh = fph;
      this.lastFallStep = this.sim.stepId;
      this.dust.update(activeDt, this.elapsed, this.camSmooth.y);
      if (this.rescueCarrying) {
        // Hero ikut terangkat di genggaman tangan Cyclops.
        this.tmpRoot.copy(this.tmpRescue.copy(this.cyclops.wristOut));
        this.tmpRoot.y -= this.rescueCarryOffset;
      }
      this.updateHero(activeDt, this.tmpRoot, renderProg, contOut);
    } else if (isGameOver) {
      const goDt = hitstopActive ? 0 : frameDt;
      this.elapsed += goDt;
      this.lavaFloor.update(goDt, this.elapsed, this.sim.lavaY, this.tmpRoot.y, true);
      this.updateHero(0, this.tmpRoot, renderProg, contOut);
    } else {
      this.lavaFloor.update(0, this.elapsed, this.sim.lavaY, this.tmpRoot.y, this.sim.flow !== 'home');
      this.updateHero(0, this.tmpRoot, renderProg, contOut);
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

  public startDaily(): void {
    this.sim.startDaily();
    this.pushHudIfNeeded();
  }

  public leaveDaily(): void {
    this.hero.resetPose();
    this.camSmooth.init = false;
    this.stepCurve.stepId = -1;
    this.needsInitialShadow = true;
    this.sim.leaveDaily();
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

  // Musik ambient + detak jantung (P18/P10). Hanya mengubah parameter audio; tanpa alokasi per frame
  // selain jadwal detak yang jarang. Musik aktif hanya saat bermain; jeda/game over memicu fade out.
  private updateAmbientAudio(active: boolean): void {
    const oil = this.sim.oil;
    this.audio.setMusicState(active, getAltitudeTier(this.sim.idx), oil / 100);
    this.audio.tickHeartbeat(active && !this.sim.fallS, oil);
  }

  public clearRunHistory(): void {
    this.sim.clearRunHistory();
    this.pushHudIfNeeded();
  }

  public restartRun(): void {
    this.hero.resetPose();
    this.camSmooth.init = false;
    this.stepCurve.stepId = -1;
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

  public hammerClick(): void {
    this.sim.hammerHit();
    this.pushHudIfNeeded();
  }

  public buyHammer(): void {
    this.sim.buyHammer();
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

  public toggleContract(id: ContractId): void {
    this.sim.toggleContract(id);
    this.pushHudIfNeeded();
  }

  public sortCargo(): void {
    this.sim.sortCargo();
  }

  public discardCargo(index: number): void {
    this.sim.discardCargo(index);
  }

  public sellStack(key: string, all = false): void {
    this.sim.sellStack(key, all);
  }

  public sellAll(): void {
    this.sim.sellAll();
  }

  public buyMaterial(name: string): void {
    this.sim.buyMaterial(name);
    this.pushHudIfNeeded();
  }

  public usePortal(): void {
    this.sim.usePortal();
    this.pushHudIfNeeded();
  }

  public leaveHome(): void {
    this.sim.leaveHome();
    this.pushHudIfNeeded();
  }

  public craft(id: string): void {
    this.sim.craft(id);
    this.pushHudIfNeeded();
  }

  public buyItem(id: ConsumableId): void {
    this.sim.buyItem(id);
    this.pushHudIfNeeded();
  }

  public useItem(id: ConsumableId): void {
    this.sim.useItem(id);
    this.pushHudIfNeeded();
  }

  public buySkill(key: UpgradeKey): void {
    this.sim.buySkill(key);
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

  public playRecapTick(): void {
    this.audio.playWoodTap(0.45);
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public getFlow(): HudSnapshot['flow'] {
    return this.sim.flow;
  }

  public dev(action: string, n = 0): void {
    this.sim.dev(action, n);
    this.pushHudIfNeeded();
  }

  // Info render untuk Panel Dev: resolusi internal dan status resolusi dinamis.
  public getRenderInfo(): string {
    return `${this.view.w}x${this.view.h} · dynamic resolution ${this.dynEnabled ? `on (level ${this.dynLevel})` : 'off'}`;
  }

  public devSlip(): void {
    this.slipT = 0;
  }

  public devCyclops(action: 'peek' | 'arm' | 'gaze'): void {
    this.cyclops.devTrigger(action);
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
    this.bridges.dispose();
    this.rocks.dispose();
    this.allyFx.dispose();
    this.drops.dispose();
    this.bats.dispose();
    this.fairies.dispose();
    this.dust.dispose();
    this.lavaFloor.dispose();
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

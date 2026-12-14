import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import type { ScenePhase, SceneViewState, VisualRacerSeed } from "@/lib/race-core";
import { CarAssetCache, createCarModel, type CarModel } from "./car-models";

/**
 * SPEEDRACER hyper-realistic night-city circuit renderer.
 *
 * The track is a generated centreline: seeded straights, sweepers, chicanes and
 * a hairpin, integrated by heading so it always progresses forward and can never
 * cross itself. Built along that spline:
 *  - a crowned multi-lane wet asphalt highway with a dedicated puddle/wheel-track
 *    roughness map, normal map, double-yellow centreline, cat's-eye reflectors
 *    and shoulder rumble strips,
 *  - raised concrete kerbs, continuous urban sidewalks, concrete Jersey barriers
 *    and glowing corner chevron boards on tight turns,
 *  - multi-tiered architectural skyscrapers (podium base + main shaft + setback
 *    crown + rooftop penthouse + aviation beacons) with 1024px interior-lit
 *    curtain-wall facades,
 *  - overhead highway sign gantries, concrete/steel viaduct overpasses, twin-arm
 *    streetlights with wet road reflection pools, and a distant mountain + city
 *    horizon ring.
 */

export const START_Z = 30;
export type CameraMode = "chase" | "close" | "hood" | "far";
export const CAMERA_MODES: CameraMode[] = ["chase", "close", "hood", "far"];

const DS = 2.5; // centreline sample spacing in metres
const ROAD_HALF = 11;
const ROAD_WIDTH = ROAD_HALF * 2;
const FOG_COLOR = 0x090d1a;
const LANE_SETS: Record<number, number[]> = {
  1: [0],
  2: [-2.4, 2.4],
  3: [-2.4, 2.4, -7.2],
  4: [-2.4, 2.4, -7.2, 7.2],
};

const SIGN_DEFS: { text: string; sub: string; color: string; accent: string }[] = [
  { text: "SPEEDRACER", sub: "MIDNIGHT CIRCUIT // WPM LEAGUE", color: "#ff2d7a", accent: "#ffd4e4" },
  { text: "BAYSHORE EXPWY", sub: "DOWNTOWN EXIT 4B // KEEP LEFT", color: "#1ed690", accent: "#d8fff0" },
  { text: "NITRO DISTRICT", sub: "HIGH SPEED TUNNEL AHEAD", color: "#25e6ff", accent: "#d5fbff" },
  { text: "APEX SECTOR", sub: "CHICANE WARNING // REDUCE SPEED", color: "#ff8a18", accent: "#ffe4c4" },
  { text: "METROPOLIS", sub: "FINANCIAL CORE // ALL LANES", color: "#8c6bff", accent: "#e6dcff" },
  { text: "REDLINE BAY", sub: "HARBOR BRIDGE // 1.2 KM", color: "#ff3c6e", accent: "#ffd0dc" },
];

type FacadePalette = {
  baseWall: string;
  mullion: string;
  spandrel: string;
  litChance: number;
  glow: number;
  warmRooms: string[];
  coolRooms: string[];
  accentStrip: string;
};

const FACADE_PALETTES: FacadePalette[] = [
  {
    // Modern Blue-Steel Glass Curtain Wall Tower
    baseWall: "#060b14",
    mullion: "#131c2b",
    spandrel: "#09101d",
    litChance: 0.56,
    glow: 1.05,
    warmRooms: ["#ffe2b0", "#ffcc84", "#fff0d4", "#f7b96b"],
    coolRooms: ["#9ce3ff", "#c4f0ff", "#78b8ff", "#d9f4ff"],
    accentStrip: "#22e5ff",
  },
  {
    // Executive Amber & Bronze High-Rise
    baseWall: "#09080f",
    mullion: "#1c1824",
    spandrel: "#110e18",
    litChance: 0.52,
    glow: 1.0,
    warmRooms: ["#ffd596", "#ffbe6b", "#ffe9c7", "#ff9e54"],
    coolRooms: ["#b5d8ff", "#e0f2ff", "#ffd0e8"],
    accentStrip: "#ff2d7a",
  },
  {
    // Neo-Tokyo Cyber Corporate Tower
    baseWall: "#050912",
    mullion: "#141d2e",
    spandrel: "#0a1220",
    litChance: 0.6,
    glow: 1.08,
    warmRooms: ["#ffe8be", "#ffd08a", "#fff3db"],
    coolRooms: ["#80eeff", "#b8f6ff", "#a994ff", "#64c8ff"],
    accentStrip: "#ffe14d",
  },
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nonIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.index ? g.toNonIndexed() : g;
}

function ctx2d(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return ctx;
}

export type RaceRendererOptions = {
  canvas: HTMLCanvasElement;
  racers: VisualRacerSeed[];
  getViewState: () => SceneViewState;
  raceDistance?: number;
  cameraMode?: CameraMode;
  onReady?: () => void;
  onError?: (error: Error) => void;
  reducedMotion?: boolean;
};

type CarVisual = {
  model: CarModel;
  lane: number;
  vis: number;
  s: number;
  lastS: number;
  initialized: boolean;
  finished: boolean;
  coast: number;
  extra: number;
  speed: number;
  spin: number;
  heading: number;
  curvature: number;
  pos: THREE.Vector3;
};

export class RaceRenderer {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private getViewState: () => SceneViewState;
  private seeds: VisualRacerSeed[];
  private cars: CarVisual[] = [];
  private assets: CarAssetCache;
  private reducedMotion: boolean;
  private lowPower: boolean;
  private onReady?: () => void;
  private onError?: (error: Error) => void;

  private raceDist: number;
  private cameraMode: CameraMode;

  // centreline (typed arrays for speed)
  private sx!: Float32Array;
  private sz!: Float32Array;
  private sh!: Float32Array;
  private sk!: Float32Array;
  private samples = 0;
  private trackLength = 0;

  private raf = 0;
  private lastTime = 0;
  private started = false;
  private disposed = false;
  private phase: ScenePhase = "countdown";
  private snap = true;
  private firstFrame = true;
  private instantFollow = false;

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private speedNorm = 0;
  private bank = 0;

  private sun!: THREE.DirectionalLight;
  private chaseLight!: THREE.DirectionalLight;
  private skyGroup = new THREE.Group();
  private rain?: THREE.LineSegments;
  private rainBase?: Float32Array;
  private rainCount = 0;
  private spray?: THREE.Points;
  private sprayData?: Float32Array;
  private sprayLife?: Float32Array;
  private sprayCount = 0;
  private signMaterials: THREE.MeshBasicMaterial[] = [];

  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private fxaa: ShaderPass | null = null;
  private cine: ShaderPass | null = null;
  private bloomOn = false;
  private fxaaOn = false;
  private shadowsOn = false;

  private currentRatio = 1;
  private ratioCap = 2;
  private frameAccum = 0;
  private frameCount = 0;
  private envTarget?: THREE.WebGLRenderTarget;
  private resizeObserver?: ResizeObserver;
  private onWindowResize?: () => void;
  private onContextLost?: (event: Event) => void;

  constructor(options: RaceRendererOptions) {
    this.canvas = options.canvas;
    this.getViewState = options.getViewState;
    this.seeds = options.racers;
    this.onReady = options.onReady;
    this.onError = options.onError;
    this.reducedMotion = Boolean(options.reducedMotion);
    this.cameraMode = options.cameraMode ?? "chase";
    this.raceDist = Math.max(240, options.raceDistance ?? 1500);

    const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
    const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 8 : 8;
    this.lowPower = coarse || cores <= 4;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false, // FXAA handles it so we can keep the pixel budget
      alpha: false,
      powerPreference: "high-performance",
      stencil: false,
      depth: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setClearColor(FOG_COLOR, 1);
    this.ratioCap = this.lowPower ? 1.15 : 1.75;
    this.currentRatio = Math.min(window.devicePixelRatio || 1, this.ratioCap);
    this.renderer.setPixelRatio(this.currentRatio);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0044);
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 2400);

    this.assets = new CarAssetCache();

    this.buildTrack();
    this.buildComposer();
    this.buildEnvironmentMap();
    this.buildWorld();
    this.buildCars();
    this.buildWeather();

    this.shadowsOn = !this.lowPower;
    this.renderer.shadowMap.enabled = this.shadowsOn;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.onContextLost = (event: Event) => {
      event.preventDefault();
      this.fatal(new Error("WebGL context lost"));
    };
    this.canvas.addEventListener("webglcontextlost", this.onContextLost, false);
    this.onWindowResize = () => this.resize();
    window.addEventListener("resize", this.onWindowResize, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas);
    }
    this.resize();

    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.animate);
  }

  // ── centreline ────────────────────────────────────────────────────────────
  private buildTrack(): void {
    const rnd = mulberry32(20260419);
    type Seg = { len: number; curv: number };
    const segs: Seg[] = [{ len: 80, curv: 0 }];
    let heading = 0;
    let total = 80;
    let guard = 0;
    const target = this.raceDist + 140;

    while (total < target && guard < 400) {
      guard += 1;
      let dir = rnd() < 0.5 ? 1 : -1;
      if (heading > 0.5) dir = -1;
      else if (heading < -0.5) dir = 1;
      const radius = 26 + rnd() * 56;
      const maxAngle = heading * dir > 0 ? 34 : 62;
      const angle = ((14 + rnd() * maxAngle) * Math.PI) / 180;
      const arc = radius * angle;
      segs.push({ len: arc, curv: dir / radius });
      heading += dir * angle;
      total += arc;

      const straight = 42 + rnd() * 76;
      segs.push({ len: straight, curv: 0 });
      total += straight;

      if (rnd() < 0.24) {
        const r2 = 22 + rnd() * 16;
        const a2 = ((16 + rnd() * 16) * Math.PI) / 180;
        segs.push({ len: r2 * a2, curv: -dir / r2 });
        heading -= dir * a2;
        total += r2 * a2;
        const r3 = 22 + rnd() * 16;
        segs.push({ len: r3 * a2, curv: dir / r3 });
        heading += dir * a2;
        total += r3 * a2;
        const s2 = 36 + rnd() * 40;
        segs.push({ len: s2, curv: 0 });
        total += s2;
      }
    }
    segs.push({ len: 120, curv: 0 });

    const count = Math.max(16, Math.ceil(segs.reduce((a, s) => a + s.len, 0) / DS) + 2);
    this.sx = new Float32Array(count);
    this.sz = new Float32Array(count);
    this.sh = new Float32Array(count);
    this.sk = new Float32Array(count);

    let x = 0;
    let z = START_Z;
    let h = 0;
    let i = 0;
    const push = (curv: number) => {
      if (i >= count) return;
      this.sx[i] = x;
      this.sz[i] = z;
      this.sh[i] = h;
      this.sk[i] = curv;
      i += 1;
    };
    for (const seg of segs) {
      const steps = Math.max(1, Math.round(seg.len / DS));
      const ds = seg.len / steps;
      for (let k = 0; k < steps && i < count; k += 1) {
        push(seg.curv);
        h += seg.curv * ds;
        x += Math.sin(h) * ds;
        z -= Math.cos(h) * ds;
      }
    }
    push(0);
    this.samples = i;
    this.trackLength = (this.samples - 1) * DS;
  }

  private sampleAt(s: number, outPos: THREE.Vector3): { heading: number; curvature: number } {
    const maxS = this.trackLength;
    const clamped = Math.max(0, Math.min(maxS, s));
    const f = clamped / DS;
    const i = Math.min(this.samples - 2, Math.floor(f));
    const t = f - i;
    const x0 = this.sx[i];
    const x1 = this.sx[i + 1];
    const z0 = this.sz[i];
    const z1 = this.sz[i + 1];
    const h0 = this.sh[i];
    const h1 = this.sh[i + 1];
    outPos.set(x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t);
    return { heading: h0 + (h1 - h0) * t, curvature: this.sk[i] + (this.sk[i + 1] - this.sk[i]) * t };
  }

  private rightVector(heading: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.cos(heading), 0, Math.sin(heading));
  }

  private forwardVector(heading: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(heading), 0, -Math.cos(heading));
  }

  // ── post processing ───────────────────────────────────────────────────────
  private buildComposer(): void {
    try {
      const composer = new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene, this.camera));

      const bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.52, 0.65, 0.78);
      composer.addPass(bloom);
      this.bloom = bloom;
      this.bloomOn = !this.lowPower;

      const fxaa = new ShaderPass(FXAAShader);
      composer.addPass(fxaa);
      this.fxaa = fxaa;
      this.fxaaOn = true;

      const cine = new ShaderPass({
        uniforms: {
          tDiffuse: { value: null },
          uTime: { value: 0 },
          uVignette: { value: 1.04 },
          uAberration: { value: 0.0014 },
          uGrain: { value: 0.028 },
          uSpeed: { value: 0 },
        },
        vertexShader: `varying vec2 vUvC; void main(){ vUvC = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform float uTime;
          uniform float uVignette;
          uniform float uAberration;
          uniform float uGrain;
          uniform float uSpeed;
          varying vec2 vUvC;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          void main(){
            vec2 uv = vUvC;
            vec2 d = uv - 0.5;
            float r2 = dot(d, d);
            float ab = uAberration * (1.0 + uSpeed * 2.2);
            vec3 col;
            col.r = texture2D(tDiffuse, uv + d * ab).r;
            col.g = texture2D(tDiffuse, uv).g;
            col.b = texture2D(tDiffuse, uv - d * ab).b;
            float vig = smoothstep(0.95, 0.18, r2 * uVignette);
            col *= mix(0.66, 1.0, vig);
            float g = hash(uv * vec2(1024.0, 768.0) + fract(uTime) * 91.7) - 0.5;
            col += g * uGrain;
            gl_FragColor = vec4(col, 1.0);
          }`,
      });
      composer.addPass(cine);
      this.cine = cine;

      composer.addPass(new OutputPass());
      this.composer = composer;
    } catch (error) {
      console.warn("[speedracer] post processing unavailable", error);
      this.composer = null;
      this.bloom = null;
      this.fxaa = null;
      this.cine = null;
    }
  }

  // ── environment map ───────────────────────────────────────────────────────
  private buildEnvironmentMap(): void {
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x0c1326);
    const panel = (color: number, x: number, y: number, z: number, w: number, h: number, rx = 0, ry = 0) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }),
      );
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      env.add(mesh);
    };
    // Warm sodium streetlamps overhead + cyan/magenta city neon reflections on flanks
    panel(0xffd79a, -9, 14, -4, 18, 6, Math.PI / 2, 0);
    panel(0xffd79a, 9, 14, 4, 18, 6, Math.PI / 2, 0);
    panel(0xfff0d8, 0, 18, 0, 28, 8, Math.PI / 2, 0);
    panel(0xff2d7a, -15, 6, -2, 12, 16, 0, Math.PI / 2);
    panel(0x22e5ff, 15, 6, -2, 12, 16, 0, -Math.PI / 2);
    panel(0x3a68ff, 0, 5, -20, 36, 14);
    panel(0x9ab0d8, 0, 0, 0, 50, 50, -Math.PI / 2, 0);
    panel(0xff8a2a, -9, 10, -15, 8, 7);
    panel(0x7ce8ff, 0, 12, 19, 24, 12);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    try {
      const target = pmrem.fromScene(env, 0.035, 0.1, 90);
      this.envTarget = target;
      this.scene.environment = target.texture;
    } catch (error) {
      console.warn("[speedracer] env map failed", error);
    } finally {
      pmrem.dispose();
      env.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const m = obj.material;
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
    }
  }

  // ── hyper-realistic road & architectural textures ─────────────────────────
  private roadTextures(): { map: THREE.Texture; roughnessMap: THREE.Texture } {
    const S = 1024;
    const ctx = ctx2d(S, S);
    const rCtx = ctx2d(S, S);

    // Base dark wet basalt asphalt
    ctx.fillStyle = "#0b0d13";
    ctx.fillRect(0, 0, S, S);

    // Base damp roughness (medium-low roughness ~115/255 = 0.45)
    rCtx.fillStyle = "rgb(118,118,118)";
    rCtx.fillRect(0, 0, S, S);

    const rnd = mulberry32(90210);

    // Course asphalt stone aggregate & micro-variation
    for (let i = 0; i < 6500; i += 1) {
      const gx = rnd() * S;
      const gy = rnd() * S;
      const rad = 0.6 + rnd() * 2.2;
      const v = 14 + Math.floor(rnd() * 28);
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 7},${0.22 + rnd() * 0.38})`;
      ctx.fillRect(gx, gy, rad, rad * 1.4);
    }

    // Wet puddles & glossy tire tracks on roughnessMap (dark = mirror-like low roughness)
    const xFor = (x: number) => (x / ROAD_WIDTH + 0.5) * S;
    for (const laneX of [-7.2, -2.4, 2.4, 7.2]) {
      for (const trackOffset of [-0.75, 0.75]) {
        const cx = xFor(laneX + trackOffset);
        const g = ctx.createLinearGradient(cx - 28, 0, cx + 28, 0);
        g.addColorStop(0, "rgba(15,20,30,0)");
        g.addColorStop(0.5, "rgba(6,8,14,0.42)");
        g.addColorStop(1, "rgba(15,20,30,0)");
        ctx.fillStyle = g;
        ctx.fillRect(cx - 28, 0, 56, S);

        const rg = rCtx.createLinearGradient(cx - 32, 0, cx + 32, 0);
        rg.addColorStop(0, "rgba(25,25,25,0)");
        rg.addColorStop(0.5, "rgba(18,18,18,0.82)");
        rg.addColorStop(1, "rgba(25,25,25,0)");
        rCtx.fillStyle = rg;
        rCtx.fillRect(cx - 32, 0, 64, S);
      }
    }

    // Organic rain puddles scattered across the road surface
    for (let p = 0; p < 28; p += 1) {
      const px = (0.08 + rnd() * 0.84) * S;
      const py = rnd() * S;
      const rx = 26 + rnd() * 68;
      const ry = 45 + rnd() * 120;
      const pg = rCtx.createRadialGradient(px, py, 4, px, py, Math.max(rx, ry));
      pg.addColorStop(0, "rgba(12,12,12,0.92)");
      pg.addColorStop(0.65, "rgba(24,24,24,0.55)");
      pg.addColorStop(1, "rgba(118,118,118,0)");
      rCtx.save();
      rCtx.translate(px, py);
      rCtx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
      rCtx.fillStyle = pg;
      rCtx.beginPath();
      rCtx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
      rCtx.fill();
      rCtx.restore();
    }

    // Bitumen tar-sealed road cracks & expansion joints
    ctx.strokeStyle = "rgba(3,4,7,0.72)";
    rCtx.strokeStyle = "rgba(15,15,15,0.85)";
    for (let c = 0; c < 14; c += 1) {
      ctx.lineWidth = 1.5 + rnd() * 2;
      rCtx.lineWidth = 3;
      let cx = rnd() * S;
      let cy = rnd() * S;
      ctx.beginPath();
      rCtx.beginPath();
      ctx.moveTo(cx, cy);
      rCtx.moveTo(cx, cy);
      for (let s = 0; s < 8; s += 1) {
        cx += (rnd() - 0.5) * 34;
        cy += 22 + rnd() * 38;
        ctx.lineTo(cx, cy);
        rCtx.lineTo(cx, cy);
      }
      ctx.stroke();
      rCtx.stroke();
    }

    // Shoulder rumble strips + drainage grating outside the fog lines
    for (const side of [-1, 1]) {
      const sx = xFor(side * 10.55);
      ctx.fillStyle = "rgba(255,180,48,0.28)";
      for (let y = 0; y < S; y += 32) {
        ctx.fillRect(sx - 9, y, 18, 12);
      }
    }

    // Crisp white outer fog lines
    ctx.fillStyle = "rgba(232,240,255,0.82)";
    rCtx.fillStyle = "rgb(145,145,145)";
    for (const x of [-10.15, 10.15]) {
      ctx.fillRect(xFor(x) - 5, 0, 10, S);
      rCtx.fillRect(xFor(x) - 5, 0, 10, S);
    }

    // Double amber-yellow highway center line
    const center = xFor(0);
    ctx.fillStyle = "rgba(246,182,42,0.88)";
    ctx.fillRect(center - 9, 0, 5, S);
    ctx.fillRect(center + 4, 0, 5, S);

    // Dashed lane dividers + reflective cat's-eye studs
    ctx.fillStyle = "rgba(226,236,255,0.76)";
    for (const x of [-4.8, 4.8]) {
      const lx = xFor(x);
      ctx.fillRect(lx - 4, 40, 8, 220);
      ctx.fillRect(lx - 4, 552, 8, 220);
      // Cat's-eye reflector between dashes
      ctx.fillStyle = "#7ce8ff";
      ctx.fillRect(lx - 5, 390, 10, 16);
      ctx.fillRect(lx - 5, 902, 10, 16);
      ctx.fillStyle = "rgba(226,236,255,0.76)";
    }

    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const map = new THREE.CanvasTexture(ctx.canvas);
    map.wrapS = THREE.ClampToEdgeWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = aniso;

    const roughnessMap = new THREE.CanvasTexture(rCtx.canvas);
    roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.anisotropy = aniso;

    return { map, roughnessMap };
  }

  private sidewalkTexture(): THREE.Texture {
    const S = 512;
    const ctx = ctx2d(S, S);
    ctx.fillStyle = "#121621";
    ctx.fillRect(0, 0, S, S);
    const rnd = mulberry32(8181);
    for (let i = 0; i < 1800; i += 1) {
      const v = 20 + Math.floor(rnd() * 22);
      ctx.fillStyle = `rgba(${v},${v + 3},${v + 8},0.35)`;
      ctx.fillRect(rnd() * S, rnd() * S, 2, 2);
    }
    // Concrete paving slab grid + drainage channel
    ctx.strokeStyle = "rgba(4,6,11,0.75)";
    ctx.lineWidth = 3;
    for (let y = 0; y < S; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(S, y);
      ctx.stroke();
    }
    for (let x = 0; x < S; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, S);
      ctx.stroke();
    }
    // Tactile yellow curb strip on inner edge
    ctx.fillStyle = "rgba(235,178,42,0.55)";
    ctx.fillRect(0, 0, 22, S);
    ctx.fillRect(S - 22, 0, 22, S);

    const t = new THREE.CanvasTexture(ctx.canvas);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    return t;
  }

  private asphaltNormal(): THREE.Texture {
    const size = 256;
    const height = new Float32Array(size * size);
    const rnd = mulberry32(4242);
    for (let i = 0; i < height.length; i += 1) height[i] = rnd();
    const blurred = new Float32Array(size * size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            sum += height[((y + dy + size) % size) * size + ((x + dx + size) % size)];
          }
        }
        blurred[y * size + x] = sum / 9;
      }
    }
    const ctx = ctx2d(size, size);
    const img = ctx.createImageData(size, size);
    const strength = 2.8;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const l = blurred[y * size + ((x - 1 + size) % size)];
        const r = blurred[y * size + ((x + 1) % size)];
        const u = blurred[((y - 1 + size) % size) * size + x];
        const d = blurred[((y + 1) % size) * size + x];
        const nx = (l - r) * strength;
        const ny = (u - d) * strength;
        const nz = 1;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        const o = (y * size + x) * 4;
        img.data[o] = ((nx / len) * 0.5 + 0.5) * 255;
        img.data[o + 1] = ((ny / len) * 0.5 + 0.5) * 255;
        img.data[o + 2] = ((nz / len) * 0.5 + 0.5) * 255;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(ctx.canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(8, 8);
    return t;
  }

  private kerbTexture(): THREE.Texture {
    const ctx = ctx2d(64, 256);
    for (let i = 0; i < 16; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? "#eef1f7" : "#d92030";
      ctx.fillRect(0, i * 16, 64, 16);
      // subtle grime along the inner lip
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(0, i * 16, 12, 16);
    }
    const t = new THREE.CanvasTexture(ctx.canvas);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private chevronTexture(): THREE.Texture {
    const ctx = ctx2d(256, 128);
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#ffe14d";
    ctx.lineWidth = 22;
    for (let x = -64; x < 320; x += 84) {
      ctx.beginPath();
      ctx.moveTo(x, 12);
      ctx.lineTo(x + 42, 64);
      ctx.lineTo(x, 116);
      ctx.stroke();
    }
    ctx.strokeStyle = "#ff5c2a";
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 120);
    const t = new THREE.CanvasTexture(ctx.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private checkerTexture(): THREE.Texture {
    const ctx = ctx2d(256, 64);
    const cell = 32;
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        ctx.fillStyle = (x + y) % 2 === 0 ? "#f2f4f8" : "#090b10";
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }
    const t = new THREE.CanvasTexture(ctx.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private signMaterial(text: string, color: string, accent: string, subText = "MIDNIGHT CIRCUIT"): THREE.MeshBasicMaterial {
    const ctx = ctx2d(768, 224);
    // Dark highway sign board backing with metallic frame
    ctx.fillStyle = "rgba(7, 12, 22, 0.92)";
    ctx.fillRect(8, 8, 752, 208);
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.strokeRect(12, 12, 744, 200);

    // Top sub-header
    ctx.font = `700 22px "Arial", sans-serif`;
    ctx.fillStyle = "rgba(220,235,255,0.78)";
    ctx.textAlign = "left";
    ctx.fillText(subText, 36, 44);

    // Main title
    const fs = 88;
    ctx.font = `italic 900 ${fs}px "Arial Black", Impact, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.shadowColor = color;
    ctx.shadowBlur = 32;
    ctx.lineWidth = 8;
    ctx.strokeStyle = color;
    ctx.strokeText(text, 384, 122);
    ctx.shadowBlur = 12;
    ctx.fillStyle = accent;
    ctx.fillText(text, 384, 122);

    // Bottom lane arrows
    ctx.shadowBlur = 18;
    ctx.fillStyle = color;
    ctx.fillRect(36, 184, 696, 6);
    const t = new THREE.CanvasTexture(ctx.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: t,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.signMaterials.push(mat);
    return mat;
  }

  /**
   * 1024×1024 architectural curtain-wall skyscraper textures with realistic
   * interior room depth, ceiling light strips, window mullions, spandrel glass
   * bands, structural columns, and lit street-level retail storefronts.
   */
  private buildingMaterials(): THREE.MeshStandardMaterial[] {
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return FACADE_PALETTES.map((p, index) => {
      const S = 1024;
      const albedo = ctx2d(S, S);
      const emissive = ctx2d(S, S);

      albedo.fillStyle = p.baseWall;
      albedo.fillRect(0, 0, S, S);
      emissive.fillStyle = "#000000";
      emissive.fillRect(0, 0, S, S);

      const rnd = mulberry32(7200 + index * 131);
      const cols = 16;
      const rows = 24;
      const cw = S / cols;
      const ch = S / rows;

      for (let row = 0; row < rows; row += 1) {
        const isGroundLobby = row >= rows - 2;
        const isMechanicalFloor = row === 6 || row === 15;
        // Horizontal spandrel slab between floors
        albedo.fillStyle = p.spandrel;
        albedo.fillRect(0, row * ch, S, ch * 0.24);

        // Entire floor office lighting streak probability
        const floorStreak = rnd() < 0.25;

        for (let col = 0; col < cols; col += 1) {
          const x = col * cw;
          const y = row * ch;
          const padX = cw * 0.11;
          const padY = ch * 0.24;
          const ww = cw - padX * 2;
          const wh = ch - padY - ch * 0.08;

          if (isMechanicalFloor) {
            // Dark louvered mechanical floor with subtle amber/cyan indicator strip
            albedo.fillStyle = "#05070d";
            albedo.fillRect(x + padX, y + padY, ww, wh);
            if (col % 4 === 0) {
              emissive.fillStyle = p.accentStrip;
              emissive.globalAlpha = 0.45;
              emissive.fillRect(x + padX, y + padY + wh * 0.42, ww, 3);
              emissive.globalAlpha = 1;
            }
            continue;
          }

          const lit = isGroundLobby ? rnd() < 0.85 : floorStreak ? rnd() < 0.82 : rnd() < p.litChance;
          if (lit) {
            const useCool = rnd() < 0.36;
            const pool = useCool ? p.coolRooms : p.warmRooms;
            const roomCol = pool[Math.floor(rnd() * pool.length)];
            const brightness = isGroundLobby ? 0.92 : 0.48 + rnd() * 0.52;

            // Interior depth gradient (bright ceiling fluorescent, darker floor)
            const grad = emissive.createLinearGradient(x, y + padY, x, y + padY + wh);
            grad.addColorStop(0, roomCol);
            grad.addColorStop(0.55, roomCol);
            grad.addColorStop(1, "#141824");

            emissive.save();
            emissive.globalAlpha = brightness;
            emissive.fillStyle = grad;
            emissive.fillRect(x + padX, y + padY, ww, wh);

            // Ceiling light fixture bar inside the room
            emissive.fillStyle = "#ffffff";
            emissive.globalAlpha = brightness * 0.85;
            emissive.fillRect(x + padX + ww * 0.12, y + padY + 2, ww * 0.76, 3);

            // Occasional Venetian blinds / interior partition silhouette
            if (!isGroundLobby && rnd() < 0.35) {
              emissive.fillStyle = "rgba(6, 9, 16, 0.55)";
              emissive.fillRect(x + padX, y + padY, ww, wh * (0.3 + rnd() * 0.4));
            }
            emissive.restore();

            albedo.fillStyle = "#1a2538";
            albedo.fillRect(x + padX, y + padY, ww, wh);
          } else {
            // Unlit reflective dark glass pane
            const darkGrad = albedo.createLinearGradient(x, y + padY, x, y + padY + wh);
            darkGrad.addColorStop(0, "#0f1726");
            darkGrad.addColorStop(1, "#070b14");
            albedo.fillStyle = darkGrad;
            albedo.fillRect(x + padX, y + padY, ww, wh);
          }

          // Vertical window mullion sub-divider
          albedo.fillStyle = p.mullion;
          albedo.fillRect(x + cw * 0.5 - 1, y + padY, 2, wh);
        }
      }

      // Heavy structural steel pilasters every 4 columns
      albedo.fillStyle = "#04060b";
      emissive.fillStyle = "#000000";
      for (let col = 0; col <= cols; col += 4) {
        albedo.fillRect(col * cw - 4, 0, 8, S);
        emissive.fillRect(col * cw - 4, 0, 8, S);
      }

      const map = new THREE.CanvasTexture(albedo.canvas);
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = aniso;

      const emMap = new THREE.CanvasTexture(emissive.canvas);
      emMap.wrapS = THREE.RepeatWrapping;
      emMap.wrapT = THREE.RepeatWrapping;
      emMap.colorSpace = THREE.SRGBColorSpace;
      emMap.anisotropy = aniso;

      return new THREE.MeshStandardMaterial({
        map,
        emissiveMap: emMap,
        emissive: 0xffffff,
        emissiveIntensity: p.glow,
        roughness: 0.32,
        metalness: 0.68,
        envMapIntensity: 0.9,
      });
    });
  }

  /**
   * Build a multi-tiered skyscraper prototype geometry with world-space UVs so
   * windows never stretch regardless of tower height or footprint.
   */
  private createSkyscraperArchetype(style: number): { facade: THREE.BufferGeometry; trim: THREE.BufferGeometry } {
    const facadeParts: THREE.BufferGeometry[] = [];
    const trimParts: THREE.BufferGeometry[] = [];

    const addTier = (w: number, h: number, d: number, yCenter: number, withLedge = true) => {
      const g = new THREE.BoxGeometry(w, h, d);
      // Scale UVs in metres so each window cell is ~3.2m wide × 3.8m tall
      const uv = g.getAttribute("uv") as THREE.BufferAttribute;
      const nor = g.getAttribute("normal") as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i += 1) {
        const nx = Math.abs(nor.getX(i));
        const ny = Math.abs(nor.getY(i));
        if (ny > 0.5) {
          uv.setXY(i, 0.02, 0.02); // dark roof
        } else {
          const span = nx > 0.5 ? d : w;
          uv.setXY(i, uv.getX(i) * (span / 32), uv.getY(i) * (h / 48));
        }
      }
      uv.needsUpdate = true;
      g.translate(0, yCenter, 0);
      facadeParts.push(nonIndexed(g));

      if (withLedge) {
        const ledge = new THREE.BoxGeometry(w + 0.7, 0.45, d + 0.7);
        ledge.translate(0, yCenter + h / 2 + 0.2, 0);
        trimParts.push(nonIndexed(ledge));
      }
    };

    if (style === 0) {
      // Archetype 0: Tall Setback Glass Skyscraper (68m) with illuminated crown & spire
      addTier(20, 10, 18, 5, true); // street podium
      addTier(16.5, 38, 15, 29, true); // main curtain-wall shaft
      addTier(13, 16, 12, 56, true); // upper setback
      addTier(8.5, 4.5, 8.5, 66.2, false); // mechanical penthouse
      const spire = new THREE.CylinderGeometry(0.12, 0.35, 11, 8);
      spire.translate(0, 73.5, 0);
      trimParts.push(nonIndexed(spire));
    } else if (style === 1) {
      // Archetype 1: Wide Corporate Block + Twin Penthouse Towers (52m)
      addTier(24, 12, 18, 6, true);
      addTier(21, 30, 16, 27, true);
      addTier(16, 10, 13, 47, true);
      // Rooftop HVAC units
      for (const sx of [-4, 4]) {
        const hvac = new THREE.BoxGeometry(4.2, 2.6, 5.5);
        hvac.translate(sx, 53.3, 0);
        trimParts.push(nonIndexed(hvac));
      }
    } else {
      // Archetype 2: Slender Stepped Supertall Tower (86m)
      addTier(19, 11, 19, 5.5, true);
      addTier(15.5, 44, 15.5, 33, true);
      addTier(12, 22, 12, 66, true);
      addTier(8, 8, 8, 81, true);
      const spire = new THREE.CylinderGeometry(0.1, 0.3, 14, 8);
      spire.translate(0, 92, 0);
      trimParts.push(nonIndexed(spire));
    }

    return {
      facade: mergeGeometries(facadeParts, false) ?? facadeParts[0],
      trim: mergeGeometries(trimParts, false) ?? trimParts[0],
    };
  }

  // ── ribbon builder ────────────────────────────────────────────────────────
  private ribbon(
    offsets: [number, number][],
    yFn: (i: number, k: number) => number,
    vScale: number,
    step = 1,
  ): THREE.BufferGeometry {
    const n = this.samples;
    const k = offsets.length;
    const pos = new Float32Array(n * k * 3);
    const uv = new Float32Array(n * k * 2);
    const p = new THREE.Vector3();
    const right = new THREE.Vector3();
    for (let i = 0; i < n; i += 1) {
      const s = i * DS;
      p.set(this.sx[i], 0, this.sz[i]);
      this.rightVector(this.sh[i], right);
      for (let j = 0; j < k; j += 1) {
        const off = offsets[j][0];
        const idx = i * k + j;
        pos[idx * 3] = p.x + right.x * off;
        pos[idx * 3 + 1] = yFn(i, j);
        pos[idx * 3 + 2] = p.z + right.z * off;
        uv[idx * 2] = offsets[j][1];
        uv[idx * 2 + 1] = s / vScale;
      }
    }
    const indices: number[] = [];
    for (let i = 0; i < n - step; i += step) {
      for (let j = 0; j < k - 1; j += 1) {
        const a = i * k + j;
        const b = i * k + j + 1;
        const c = (i + step) * k + j + 1;
        const d = (i + step) * k + j;
        indices.push(a, b, c, a, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return nonIndexed(g);
  }

  // ── world ─────────────────────────────────────────────────────────────────
  private buildWorld(): void {
    const scene = this.scene;

    const hemi = new THREE.HemisphereLight(0x6e85ee, 0x101424, 0.62);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xb8ccff, 1.25);
    sun.position.set(-18, 36, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.lowPower ? 1024 : 2048, this.lowPower ? 1024 : 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 95;
    sun.shadow.camera.left = -20;
    sun.shadow.camera.right = 20;
    sun.shadow.camera.top = 20;
    sun.shadow.camera.bottom = -20;
    sun.shadow.bias = -0.0012;
    sun.shadow.normalBias = 0.035;
    scene.add(sun);
    scene.add(sun.target);
    this.sun = sun;

    const chase = new THREE.DirectionalLight(0xd4e2ff, 0.95);
    chase.position.set(0, 7, 6);
    scene.add(chase);
    scene.add(chase.target);
    this.chaseLight = chase;

    const rim = new THREE.DirectionalLight(0xff4d94, 0.35);
    rim.position.set(26, 14, -34);
    scene.add(rim);

    // ── sky + horizon mountains ─────────────────────────────────────────────
    const skyMat = new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      fog: false,
      side: THREE.BackSide,
      uniforms: {
        cTop: { value: new THREE.Color(0x02040a) },
        cMid: { value: new THREE.Color(0x0b1228) },
        cLow: { value: new THREE.Color(0x28183e) },
      },
      vertexShader: `varying float vH; void main(){ vH = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 cTop; uniform vec3 cMid; uniform vec3 cLow; varying float vH; void main(){ vec3 c = mix(cLow, cMid, smoothstep(-0.04, 0.18, vH)); c = mix(c, cTop, smoothstep(0.18, 0.85, vH)); gl_FragColor = vec4(c, 1.0); }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 20), skyMat);
    dome.renderOrder = -20;
    dome.frustumCulled = false;
    this.skyGroup.add(dome);

    // 360-degree distant mountain range silhouette around the horizon
    const mSegs = 96;
    const mRadius = 920;
    const mPos: number[] = [];
    const mrnd = mulberry32(6060);
    const heights: number[] = [];
    for (let i = 0; i < mSegs; i += 1) {
      const a = (i / mSegs) * Math.PI * 2;
      const h =
        28 +
        Math.sin(a * 3) * 26 +
        Math.cos(a * 7 + 1.1) * 18 +
        Math.sin(a * 13 + 0.4) * 10 +
        mrnd() * 7;
      heights.push(Math.max(8, h));
    }
    for (let i = 0; i < mSegs; i += 1) {
      const i2 = (i + 1) % mSegs;
      const a0 = (i / mSegs) * Math.PI * 2;
      const a1 = (i2 / mSegs) * Math.PI * 2;
      const x0 = Math.cos(a0) * mRadius;
      const z0 = Math.sin(a0) * mRadius;
      const x1 = Math.cos(a1) * mRadius;
      const z1 = Math.sin(a1) * mRadius;
      mPos.push(x0, -12, z0, x1, -12, z1, x1, heights[i2], z1);
      mPos.push(x0, -12, z0, x1, heights[i2], z1, x0, heights[i], z0);
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute("position", new THREE.Float32BufferAttribute(mPos, 3));
    const mountains = new THREE.Mesh(
      mGeo,
      new THREE.MeshBasicMaterial({ color: 0x050711, side: THREE.DoubleSide, fog: false, depthWrite: false }),
    );
    mountains.renderOrder = -18;
    mountains.frustumCulled = false;
    this.skyGroup.add(mountains);

    const starCount = this.lowPower ? 200 : 480;
    const starPos = new Float32Array(starCount * 3);
    const srnd = mulberry32(777);
    for (let i = 0; i < starCount; i += 1) {
      const th = srnd() * Math.PI * 2;
      const y = 0.14 + srnd() * 0.84;
      const rxz = Math.sqrt(Math.max(0, 1 - y * y));
      starPos[i * 3] = Math.cos(th) * rxz * 1000;
      starPos[i * 3 + 1] = y * 1000;
      starPos[i * 3 + 2] = Math.sin(th) * rxz * 1000;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xd2deff,
        size: 1.8,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    );
    stars.frustumCulled = false;
    this.skyGroup.add(stars);

    const moon = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.assets.glow,
        color: 0xdce6ff,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    );
    moon.position.set(-320, 250, -620);
    moon.scale.set(200, 200, 1);
    this.skyGroup.add(moon);

    for (const spec of [
      { color: 0xff2d7a, x: 70, y: 28, z: -520, w: 780, h: 300, o: 0.26 },
      { color: 0x22c8ff, x: -140, y: 22, z: -480, w: 660, h: 250, o: 0.22 },
      { color: 0xff9d3b, x: -20, y: 16, z: -540, w: 540, h: 180, o: 0.16 },
    ]) {
      const haze = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.assets.glow,
          color: spec.color,
          transparent: true,
          opacity: spec.o,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
          fog: false,
        }),
      );
      haze.position.set(spec.x, spec.y, spec.z);
      haze.scale.set(spec.w, spec.h, 1);
      this.skyGroup.add(haze);
    }
    scene.add(this.skyGroup);

    // ── ground, multi-vertex crowned wet road & sidewalks ───────────────────
    const normalMap = this.asphaltNormal();
    const { map: roadMap, roughnessMap: roadRoughness } = this.roadTextures();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(4600, 4600),
      new THREE.MeshStandardMaterial({
        color: 0x05070e,
        roughness: 0.92,
        metalness: 0.08,
        envMapIntensity: 0.2,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.06;
    ground.receiveShadow = true;
    scene.add(ground);

    // 7-vertex crowned road ribbon so reflections roll smoothly across the lanes
    const roadOffsets: [number, number][] = [
      [-ROAD_HALF, 0.0],
      [-ROAD_HALF * 0.66, 0.17],
      [-ROAD_HALF * 0.33, 0.33],
      [0, 0.5],
      [ROAD_HALF * 0.33, 0.67],
      [ROAD_HALF * 0.66, 0.83],
      [ROAD_HALF, 1.0],
    ];
    const crownProfile = [0, 0.025, 0.042, 0.05, 0.042, 0.025, 0];
    const road = new THREE.Mesh(
      this.ribbon(roadOffsets, (_i, j) => crownProfile[j] ?? 0, 14),
      new THREE.MeshStandardMaterial({
        map: roadMap,
        roughnessMap: roadRoughness,
        normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughness: 0.72,
        metalness: 0.38,
        envMapIntensity: 1.25,
      }),
    );
    road.receiveShadow = true;
    scene.add(road);

    // Continuous raised urban sidewalks on both sides of the circuit
    const sidewalkTex = this.sidewalkTexture();
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalkTex,
      normalMap,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughness: 0.62,
      metalness: 0.18,
      envMapIntensity: 0.45,
    });
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(
        this.ribbon(
          [
            [side * (ROAD_HALF + 0.45), 0],
            [side * (ROAD_HALF + 10.5), 1],
          ],
          () => 0.14,
          10,
          2,
        ),
        sidewalkMat,
      );
      sw.receiveShadow = true;
      scene.add(sw);
    }

    // Raised red/white racing kerbs along the road shoulders
    const kerbMat = new THREE.MeshStandardMaterial({
      map: this.kerbTexture(),
      roughness: 0.48,
      metalness: 0.12,
      emissive: 0x1a0408,
      emissiveIntensity: 0.28,
    });
    for (const side of [-1, 1]) {
      const kerb = new THREE.Mesh(
        this.ribbon(
          [
            [side * (ROAD_HALF - 0.8), 0],
            [side * ROAD_HALF, 1],
          ],
          (_i, j) => (j === 0 ? 0.015 : 0.07),
          4,
        ),
        kerbMat,
      );
      kerb.receiveShadow = true;
      scene.add(kerb);
    }

    // ── sculpted concrete Jersey barriers + neon light tubes ────────────────
    const barrierMat = new THREE.MeshStandardMaterial({
      color: 0x121622,
      roughness: 0.48,
      metalness: 0.42,
      envMapIntensity: 0.7,
    });
    const railColors = [0x35e7ff, 0xff2d7a];
    for (let si = 0; si < 2; si += 1) {
      const side = si === 0 ? -1 : 1;
      const x = side * (ROAD_HALF + 0.42);
      const barrier = new THREE.Mesh(
        this.ribbon(
          [
            [x, 0],
            [x + side * 0.48, 1],
          ],
          (_i, j) => (j === 0 ? 0.08 : 0.98),
          999,
          2,
        ),
        barrierMat,
      );
      scene.add(barrier);

      const rail = new THREE.Mesh(
        this.ribbon(
          [
            [x - side * 0.02, 0],
            [x - side * 0.02, 1],
          ],
          (_i, j) => (j === 0 ? 0.98 : 1.06),
          999,
          2,
        ),
        new THREE.MeshBasicMaterial({ color: railColors[si], toneMapped: false }),
      );
      scene.add(rail);

      const low = new THREE.Mesh(
        this.ribbon(
          [
            [side * (ROAD_HALF + 0.05), 0],
            [side * (ROAD_HALF + 0.05), 1],
          ],
          (_i, j) => (j === 0 ? 0.24 : 0.31),
          999,
          2,
        ),
        new THREE.MeshBasicMaterial({ color: railColors[si], transparent: true, opacity: 0.6, toneMapped: false }),
      );
      scene.add(low);
    }

    // ── street furniture, corner chevrons, overpasses & city ────────────────
    this.buildFurniture(scene);
    this.buildCity(scene);

    // ── start/finish lines and highway gantries ─────────────────────────────
    const checker = this.checkerTexture();
    const lineMat = new THREE.MeshBasicMaterial({ map: checker, toneMapped: false });
    this.addLine(scene, 2, lineMat);
    this.addLine(scene, this.raceDist, lineMat);
    this.addGantry(scene, 3.5, null, 0x35e7ff);
    this.addGantry(
      scene,
      this.raceDist,
      this.signMaterial("FINISH LINE", "#ff2d7a", "#ffffff", "OFFICIAL TIMING GATE // WPM VERIFIED"),
      0xff2d7a,
    );
    this.addGantry(
      scene,
      this.raceDist * 0.32,
      this.signMaterial("BAYSHORE EXPWY", "#1ed690", "#e9fff6", "DOWNTOWN // HARBOR TUNNEL"),
      0x25e6ff,
    );
    this.addGantry(
      scene,
      this.raceDist * 0.66,
      this.signMaterial("SPEEDRACER", "#25e6ff", "#e9fcff", "SECTOR 2 // HIGH SPEED ZONE"),
      0xff2d7a,
    );
  }

  private addLine(scene: THREE.Scene, s: number, mat: THREE.Material): void {
    const p = new THREE.Vector3();
    const { heading } = this.sampleAt(s, p);
    const geo = new THREE.PlaneGeometry(ROAD_WIDTH - 1.6, 2.4);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(p.x, 0.06, p.z);
    mesh.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), -heading);
    scene.add(mesh);
  }

  private addGantry(scene: THREE.Scene, s: number, banner: THREE.MeshBasicMaterial | null, neon: number): void {
    const p = new THREE.Vector3();
    const { heading } = this.sampleAt(s, p);
    const g = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x121621, roughness: 0.38, metalness: 0.82, envMapIntensity: 0.9 });
    const span = ROAD_HALF + 1.4;
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.65, 10.2, 0.7), metal);
      pillar.position.set(side * span, 5.1, 0);
      g.add(pillar);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.8, 0.72, 0.72), metal);
    beam.position.y = 9.9;
    g.add(beam);
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(span * 2 - 0.6, 0.085, 0.14),
      new THREE.MeshBasicMaterial({ color: neon, toneMapped: false }),
    );
    rail.position.set(0, 9.5, 0.36);
    g.add(rail);
    if (banner) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 3.2), banner);
      b.position.set(0, 7.75, 0.4);
      b.renderOrder = 2;
      g.add(b);
    }
    g.position.set(p.x, 0, p.z);
    g.rotation.y = -heading;
    scene.add(g);
  }

  private buildFurniture(scene: THREE.Scene): void {
    const postGeo = new THREE.CylinderGeometry(0.13, 0.2, 8.6, 8);
    const armGeo = new THREE.BoxGeometry(3.2, 0.14, 0.18);
    const headGeo = new THREE.BoxGeometry(0.95, 0.14, 0.4);
    const guardGeo = new THREE.BoxGeometry(0.18, 0.92, 0.18);
    const poolGeo = new THREE.PlaneGeometry(8.5, 19);

    const postMat = new THREE.MeshStandardMaterial({ color: 0x1a2030, roughness: 0.38, metalness: 0.78, envMapIntensity: 0.95 });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xffebd2, toneMapped: false });
    const poolMat = new THREE.MeshBasicMaterial({
      map: this.assets.glow,
      color: 0xffd8a8,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // Place dual-sided streetlamps every 36m on BOTH sides of the boulevard
    const lampEvery = 36;
    const guardEvery = 10;
    const lampRows = Math.ceil(this.trackLength / lampEvery) + 2;
    const maxLamps = lampRows * 2;
    const guardCount = Math.ceil(this.trackLength / guardEvery) * 2 + 4;

    const posts = new THREE.InstancedMesh(postGeo, postMat, maxLamps);
    const arms = new THREE.InstancedMesh(armGeo, postMat, maxLamps);
    const heads = new THREE.InstancedMesh(headGeo, headMat, maxLamps);
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, maxLamps);
    const guards = new THREE.InstancedMesh(guardGeo, postMat, guardCount);
    posts.frustumCulled = false;
    arms.frustumCulled = false;
    heads.frustumCulled = false;
    pools.frustumCulled = false;
    guards.frustumCulled = false;

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const right = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    let lampIdx = 0;
    for (let i = 0; i < lampRows; i += 1) {
      const s = 14 + i * lampEvery;
      if (s > this.trackLength) break;
      const { heading } = this.sampleAt(s, p);
      this.rightVector(heading, right);
      q.setFromAxisAngle(yAxis, -heading);
      const qFlat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, -heading));

      for (const side of [-1, 1]) {
        if (lampIdx >= maxLamps) break;
        const bx = p.x + right.x * side * (ROAD_HALF + 2.2);
        const bz = p.z + right.z * side * (ROAD_HALF + 2.2);
        pos.set(bx, 4.3, bz);
        m.compose(pos, q, scale);
        posts.setMatrixAt(lampIdx, m);

        pos.set(bx - right.x * side * 1.45, 8.45, bz - right.z * side * 1.45);
        m.compose(pos, q, scale);
        arms.setMatrixAt(lampIdx, m);

        pos.set(bx - right.x * side * 2.8, 8.3, bz - right.z * side * 2.8);
        m.compose(pos, q, scale);
        heads.setMatrixAt(lampIdx, m);

        pos.set(bx - right.x * side * 3.1, 0.065, bz - right.z * side * 3.1);
        m.compose(pos, qFlat, scale);
        pools.setMatrixAt(lampIdx, m);
        lampIdx += 1;
      }
    }
    posts.count = lampIdx;
    arms.count = lampIdx;
    heads.count = lampIdx;
    pools.count = lampIdx;
    posts.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;

    let gIdx = 0;
    for (let s = 0; s < this.trackLength && gIdx < guardCount; s += guardEvery) {
      const { heading } = this.sampleAt(s, p);
      this.rightVector(heading, right);
      q.setFromAxisAngle(yAxis, -heading);
      for (const side of [-1, 1]) {
        if (gIdx >= guardCount) break;
        pos.set(p.x + right.x * side * (ROAD_HALF + 0.72), 0.5, p.z + right.z * side * (ROAD_HALF + 0.72));
        m.compose(pos, q, scale);
        guards.setMatrixAt(gIdx, m);
        gIdx += 1;
      }
    }
    guards.count = gIdx;
    guards.instanceMatrix.needsUpdate = true;
    scene.add(posts, arms, heads, pools, guards);

    // ── Corner Chevron Warning Signs on the outside of sharp turns ──────────
    const chevPositions: { x: number; z: number; rotY: number }[] = [];
    for (let s = 30; s < this.trackLength - 30; s += 16) {
      const { heading, curvature } = this.sampleAt(s, p);
      if (Math.abs(curvature) < 0.014) continue;
      this.rightVector(heading, right);
      // Outside of the corner: if turning right (curvature > 0), outside is left (-1)
      const outside = curvature > 0 ? -1 : 1;
      chevPositions.push({
        x: p.x + right.x * outside * (ROAD_HALF + 1.15),
        z: p.z + right.z * outside * (ROAD_HALF + 1.15),
        rotY: -heading + (outside < 0 ? 0.35 : -0.35),
      });
    }
    if (chevPositions.length > 0) {
      const chevGeo = new THREE.BoxGeometry(2.4, 1.15, 0.14);
      const chevMat = new THREE.MeshBasicMaterial({ map: this.chevronTexture(), toneMapped: false });
      const chevInst = new THREE.InstancedMesh(chevGeo, chevMat, chevPositions.length);
      chevInst.frustumCulled = false;
      chevPositions.forEach((c, idx) => {
        q.setFromAxisAngle(yAxis, c.rotY);
        pos.set(c.x, 1.55, c.z);
        m.compose(pos, q, scale);
        chevInst.setMatrixAt(idx, m);
      });
      chevInst.instanceMatrix.needsUpdate = true;
      scene.add(chevInst);
    }

    // ── Roadside Billboards & Elevated Highway Overpasses ───────────────────
    const signGeo = new THREE.PlaneGeometry(14, 4.0);
    for (let i = 0; i < 10; i += 1) {
      const s = 75 + i * (this.trackLength / 11);
      if (s > this.trackLength - 40) break;
      const { heading } = this.sampleAt(s, p);
      this.rightVector(heading, right);
      const side = i % 2 === 0 ? -1 : 1;
      const def = SIGN_DEFS[i % SIGN_DEFS.length];
      const mesh = new THREE.Mesh(signGeo, this.signMaterial(def.text, def.color, def.accent, def.sub));
      mesh.position.set(
        p.x + right.x * side * (ROAD_HALF + 5.8),
        10.2 + (i % 3) * 2.2,
        p.z + right.z * side * (ROAD_HALF + 5.8),
      );
      mesh.rotation.y = -heading + (side < 0 ? Math.PI / 2.2 : -Math.PI / 2.2);
      mesh.renderOrder = 2;
      scene.add(mesh);
    }

    // Elevated concrete/steel viaduct overpasses crossing the circuit
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x151926,
      roughness: 0.65,
      metalness: 0.3,
      envMapIntensity: 0.5,
    });
    for (const frac of [0.22, 0.54, 0.84]) {
      const s = this.raceDist * frac;
      const { heading } = this.sampleAt(s, p);
      const overpass = new THREE.Group();
      const spanW = (ROAD_HALF + 9) * 2;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(spanW, 1.8, 9.5), concreteMat);
      deck.position.y = 12.2;
      overpass.add(deck);

      for (const side of [-1, 1]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, 12.2, 6.5), concreteMat);
        pier.position.set(side * (ROAD_HALF + 6.2), 6.1, 0);
        overpass.add(pier);
      }
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(spanW - 2, 0.14, 0.2),
        new THREE.MeshBasicMaterial({ color: 0x25e6ff, toneMapped: false }),
      );
      strip.position.set(0, 11.25, 4.8);
      overpass.add(strip);

      overpass.position.set(p.x, 0, p.z);
      overpass.rotation.y = -heading + 0.18;
      scene.add(overpass);
    }
  }

  private buildCity(scene: THREE.Scene): void {
    const facadeMats = this.buildingMaterials();
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x121724,
      roughness: 0.45,
      metalness: 0.65,
      emissive: 0x162238,
      emissiveIntensity: 0.35,
      envMapIntensity: 0.85,
    });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a4b, toneMapped: false });

    const archetypes = [
      this.createSkyscraperArchetype(0),
      this.createSkyscraperArchetype(1),
      this.createSkyscraperArchetype(2),
    ];

    type Placement = {
      arch: number;
      mat: number;
      x: number;
      z: number;
      scaleX: number;
      scaleY: number;
      scaleZ: number;
      heading: number;
      roofY: number;
    };

    const placements: Placement[] = [];
    const rnd = mulberry32(1337);
    const every = 24;
    const p = new THREE.Vector3();
    const right = new THREE.Vector3();

    for (let s = 6; s < this.trackLength; s += every) {
      const { heading } = this.sampleAt(s, p);
      this.rightVector(heading, right);

      for (const side of [-1, 1]) {
        // Row 1: Continuous street-wall skyscrapers right behind the sidewalk promenade
        const arch1 = Math.floor(rnd() * 3);
        const mat1 = Math.floor(rnd() * 3);
        const sx1 = 0.82 + rnd() * 0.38;
        const sy1 = 0.65 + rnd() * 0.72;
        const sz1 = 0.82 + rnd() * 0.38;
        const offset1 = ROAD_HALF + 16.5 + rnd() * 4.5;
        const baseHeights = [68, 52, 86];
        placements.push({
          arch: arch1,
          mat: mat1,
          x: p.x + right.x * side * offset1,
          z: p.z + right.z * side * offset1,
          scaleX: sx1,
          scaleY: sy1,
          scaleZ: sz1,
          heading: -heading + (side < 0 ? 0 : Math.PI),
          roofY: baseHeights[arch1] * sy1,
        });

        // Row 2: Taller mid-block high-rises behind Row 1 for deep parallax
        if (rnd() < 0.75) {
          const arch2 = (arch1 + 1 + Math.floor(rnd() * 2)) % 3;
          const mat2 = (mat1 + 1) % 3;
          const sx2 = 0.95 + rnd() * 0.45;
          const sy2 = 0.95 + rnd() * 0.85;
          const sz2 = 0.95 + rnd() * 0.45;
          const offset2 = ROAD_HALF + 42 + rnd() * 18;
          const jitter = (rnd() - 0.5) * 10;
          placements.push({
            arch: arch2,
            mat: mat2,
            x: p.x + right.x * side * offset2 + Math.sin(heading) * jitter,
            z: p.z + right.z * side * offset2 - Math.cos(heading) * jitter,
            scaleX: sx2,
            scaleY: sy2,
            scaleZ: sz2,
            heading: -heading + (rnd() - 0.5) * 0.18,
            roofY: baseHeights[arch2] * sy2,
          });
        }
      }
    }

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    // Group instances by (archetype, material) -> at most 9 InstancedMeshes for the entire city!
    for (let archIdx = 0; archIdx < 3; archIdx += 1) {
      const arch = archetypes[archIdx];
      const archList = placements.filter((b) => b.arch === archIdx);
      if (archList.length === 0) continue;

      // Trim mesh shared across all materials of this archetype
      const trimInst = new THREE.InstancedMesh(arch.trim, trimMat, archList.length);
      trimInst.frustumCulled = false;
      archList.forEach((b, i) => {
        q.setFromAxisAngle(yAxis, b.heading);
        pos.set(b.x, 0, b.z);
        scale.set(b.scaleX, b.scaleY, b.scaleZ);
        m.compose(pos, q, scale);
        trimInst.setMatrixAt(i, m);
      });
      trimInst.instanceMatrix.needsUpdate = true;
      scene.add(trimInst);

      for (let matIdx = 0; matIdx < 3; matIdx += 1) {
        const list = archList.filter((b) => b.mat === matIdx);
        if (list.length === 0) continue;
        const inst = new THREE.InstancedMesh(arch.facade, facadeMats[matIdx], list.length);
        inst.frustumCulled = false;
        list.forEach((b, i) => {
          q.setFromAxisAngle(yAxis, b.heading);
          pos.set(b.x, 0, b.z);
          scale.set(b.scaleX, b.scaleY, b.scaleZ);
          m.compose(pos, q, scale);
          inst.setMatrixAt(i, m);
        });
        inst.instanceMatrix.needsUpdate = true;
        scene.add(inst);
      }
    }

    // Red rooftop aviation warning beacons atop the skyscrapers
    const beaconGeo = new THREE.SphereGeometry(0.42, 8, 8);
    const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconMat, placements.length);
    beaconInst.frustumCulled = false;
    placements.forEach((b, i) => {
      pos.set(b.x, b.roofY + 2.2, b.z);
      q.identity();
      scale.set(1, 1, 1);
      m.compose(pos, q, scale);
      beaconInst.setMatrixAt(i, m);
    });
    beaconInst.instanceMatrix.needsUpdate = true;
    scene.add(beaconInst);

    // Distant skyline ring so the horizon is packed with depth
    const farGeo: THREE.BufferGeometry[] = [];
    const frnd = mulberry32(5150);
    for (let i = 0; i < 36; i += 1) {
      const s = (i / 36) * this.trackLength;
      const { heading } = this.sampleAt(s, p);
      this.rightVector(heading, right);
      const side = i % 2 === 0 ? -1 : 1;
      const w = 28 + frnd() * 34;
      const h = 110 + frnd() * 160;
      const g = new THREE.BoxGeometry(w, h, w * 0.82);
      g.translate(
        p.x + right.x * side * (115 + frnd() * 180),
        h / 2 - 6,
        p.z + right.z * side * (115 + frnd() * 180),
      );
      farGeo.push(nonIndexed(g));
    }
    const far = new THREE.Mesh(
      mergeGeometries(farGeo, false) ?? farGeo[0],
      new THREE.MeshStandardMaterial({
        color: 0x060a16,
        roughness: 0.85,
        metalness: 0.18,
        emissive: 0x0d1636,
        emissiveIntensity: 0.45,
      }),
    );
    scene.add(far);
  }

  // ── cars ──────────────────────────────────────────────────────────────────
  private buildCars(): void {
    const lanes = LANE_SETS[Math.min(4, Math.max(1, this.seeds.length))] ?? LANE_SETS[4];
    this.seeds.forEach((seed, index) => {
      const model = createCarModel(seed.carId, seed.colorIndex, this.assets);
      this.scene.add(model.group);
      const lane = lanes[index % lanes.length];
      const p = new THREE.Vector3();
      this.sampleAt(0, p);
      model.group.position.copy(p);
      this.cars.push({
        model,
        lane,
        vis: 0,
        s: 0,
        lastS: 0,
        initialized: false,
        finished: false,
        coast: 0,
        extra: 0,
        speed: 0,
        spin: 0,
        heading: 0,
        curvature: 0,
        pos: new THREE.Vector3(),
      });
    });
  }

  // ── weather ───────────────────────────────────────────────────────────────
  private buildWeather(): void {
    const count = this.lowPower ? 240 : 620;
    this.rainCount = count;
    const positions = new Float32Array(count * 6);
    const base = new Float32Array(count * 3);
    const rnd = mulberry32(31337);
    for (let i = 0; i < count; i += 1) {
      base[i * 3] = (rnd() - 0.5) * 54;
      base[i * 3 + 1] = rnd() * 26;
      base[i * 3 + 2] = 16 - rnd() * 76;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.rain = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({
        color: 0xc4d8ff,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    );
    this.rain.frustumCulled = false;
    this.rainBase = base;
    this.rain.renderOrder = 3;
    this.scene.add(this.rain);
    this.writeRain(0);

    // wheel spray
    const sprayCount = this.lowPower ? 120 : 320;
    this.sprayCount = sprayCount;
    const sp = new Float32Array(sprayCount * 3);
    this.sprayData = new Float32Array(sprayCount * 4);
    this.sprayVel = new Float32Array(sprayCount * 3);
    this.sprayLife = new Float32Array(sprayCount);
    for (let i = 0; i < sprayCount; i += 1) sp[i * 3 + 1] = -50;
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    this.spray = new THREE.Points(
      sgeo,
      new THREE.PointsMaterial({
        color: 0xdce8ff,
        size: 0.34,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
        toneMapped: false,
        fog: false,
      }),
    );
    this.spray.frustumCulled = false;
    this.scene.add(this.spray);
  }

  private rainSpeed = 0;

  private writeRain(dt: number): void {
    if (!this.rain || !this.rainBase) return;
    const attr = this.rain.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const base = this.rainBase;
    const fall = 22 * dt;
    const drift = dt * (24 + this.rainSpeed * 0.85);
    for (let i = 0; i < this.rainCount; i += 1) {
      let x = base[i * 3] + dt * 2.4;
      let y = base[i * 3 + 1] - fall;
      let z = base[i * 3 + 2] + drift;
      if (x > 27) x -= 54;
      if (y < 0) y += 26;
      if (z > 16) z -= 92;
      base[i * 3] = x;
      base[i * 3 + 1] = y;
      base[i * 3 + 2] = z;
      const o = i * 6;
      arr[o] = x;
      arr[o + 1] = y;
      arr[o + 2] = z;
      arr[o + 3] = x - 0.06;
      arr[o + 4] = y + 0.6;
      arr[o + 5] = z + 0.14;
    }
    attr.needsUpdate = true;
  }

  private updateSpray(dt: number): void {
    if (!this.spray || !this.sprayData) return;
    const attr = this.spray.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const data = this.sprayData;
    let cursor = this.sprayCursor;

    for (let i = 0; i < this.sprayCount; i += 1) {
      const o = i * 4;
      if (data[o + 3] > 0) {
        data[o + 3] -= dt;
        data[o] += this.sprayVel[i * 3] * dt;
        data[o + 1] += this.sprayVel[i * 3 + 1] * dt;
        data[o + 2] += this.sprayVel[i * 3 + 2] * dt;
        this.sprayVel[i * 3 + 1] -= 7 * dt;
        if (data[o + 1] < 0.02) data[o + 3] = 0;
      }
      if (data[o + 3] > 0) {
        arr[i * 3] = data[o];
        arr[i * 3 + 1] = data[o + 1];
        arr[i * 3 + 2] = data[o + 2];
      } else {
        arr[i * 3 + 1] = -60;
      }
    }

    for (const car of this.cars) {
      if (car.speed < 14) continue;
      const emits = car.speed > 55 ? 3 : 2;
      for (let e = 0; e < emits; e += 1) {
        const i = cursor % this.sprayCount;
        cursor += 1;
        const o = i * 4;
        const back = this.tmpA.set(Math.sin(car.heading), 0, -Math.cos(car.heading)).multiplyScalar(2.1);
        const side = this.tmpB.set(Math.cos(car.heading), 0, Math.sin(car.heading)).multiplyScalar((Math.random() - 0.5) * 1.7);
        data[o] = car.pos.x - back.x + side.x;
        data[o + 1] = 0.18 + Math.random() * 0.2;
        data[o + 2] = car.pos.z - back.z + side.z;
        data[o + 3] = 0.45 + Math.random() * 0.4;
        this.sprayVel[i * 3] = -back.x * car.speed * 0.16 + (Math.random() - 0.5) * 2;
        this.sprayVel[i * 3 + 1] = 1.6 + Math.random() * 2.4;
        this.sprayVel[i * 3 + 2] = -back.z * car.speed * 0.16 + (Math.random() - 0.5) * 2;
      }
    }
    this.sprayCursor = cursor;
    attr.needsUpdate = true;
  }

  private sprayVel = new Float32Array(0);
  private sprayCursor = 0;

  // ── lifecycle ─────────────────────────────────────────────────────────────
  private resize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    this.renderer.setPixelRatio(this.currentRatio);
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    if (this.fxaa) {
      const res = this.fxaa.material.uniforms["resolution"] as { value: THREE.Vector2 } | undefined;
      if (res) res.value.set(1 / (w * this.currentRatio), 1 / (h * this.currentRatio));
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setCameraMode(mode: CameraMode): void {
    if (mode === this.cameraMode) return;
    this.cameraMode = mode;
    this.snap = true;
  }

  cycleCamera(): CameraMode {
    const i = CAMERA_MODES.indexOf(this.cameraMode);
    const next = CAMERA_MODES[(i + 1) % CAMERA_MODES.length];
    this.setCameraMode(next);
    return next;
  }

  setInstantFollow(on: boolean): void {
    this.instantFollow = on;
  }

  debugInfo(): {
    samples: number;
    trackLength: number;
    raceDist: number;
    maxCurvature: number;
    minRadius: number;
    turns: number;
    reversals: number;
    lateralRange: number;
    cars: { s: number; x: number; z: number; heading: number; speed: number }[];
  } {
    let maxCurv = 0;
    let turns = 0;
    let reversals = 0;
    let lastSign = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < this.samples; i += 1) {
      const k = this.sk[i];
      if (Math.abs(k) > maxCurv) maxCurv = Math.abs(k);
      if (Math.abs(k) > 1e-4) {
        turns += 1;
        const sign = Math.sign(k);
        if (lastSign !== 0 && sign !== lastSign) reversals += 1;
        lastSign = sign;
      }
      if (this.sx[i] < minX) minX = this.sx[i];
      if (this.sx[i] > maxX) maxX = this.sx[i];
    }
    return {
      samples: this.samples,
      trackLength: Math.round(this.trackLength),
      raceDist: Math.round(this.raceDist),
      maxCurvature: Number(maxCurv.toFixed(4)),
      minRadius: maxCurv > 0 ? Math.round(1 / maxCurv) : 0,
      turns,
      reversals,
      lateralRange: Math.round(maxX - minX),
      cars: this.cars.map((c) => ({
        s: Math.round(c.s),
        x: Number(c.pos.x.toFixed(2)),
        z: Number(c.pos.z.toFixed(2)),
        heading: Number(c.heading.toFixed(3)),
        speed: Number(c.speed.toFixed(1)),
      })),
    };
  }

  renderOnce(): void {
    if (this.disposed) return;
    if (this.bloomOn && this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  private fatal(error: Error): void {
    if (this.disposed) return;
    if (this.onError) this.onError(error);
    else console.error("[speedracer] renderer", error);
    this.dispose();
  }

  dispose(): void {
    if (this.disposed) {
      cancelAnimationFrame(this.raf);
      return;
    }
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    if (this.onContextLost) this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    if (this.onWindowResize) window.removeEventListener("resize", this.onWindowResize);
    this.resizeObserver?.disconnect();

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    const walk = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry instanceof THREE.BufferGeometry) geos.add(mesh.geometry);
        const mat = (obj as unknown as { material?: THREE.Material | THREE.Material[] }).material;
        if (!mat) return;
        (Array.isArray(mat) ? mat : [mat]).forEach((mm) => {
          if (!mm) return;
          mats.add(mm);
          const rec = mm as unknown as Record<string, unknown>;
          for (const key of ["map", "normalMap", "emissiveMap", "alphaMap", "roughnessMap", "metalnessMap"]) {
            const t = rec[key];
            if (t instanceof THREE.Texture) texs.add(t);
          }
        });
      });
    };
    walk(this.scene);
    geos.forEach((g) => g.dispose());
    mats.forEach((mm) => mm.dispose());
    texs.forEach((t) => t.dispose());
    this.signMaterials.forEach((mm) => mm.dispose());
    this.assets.dispose();
    this.envTarget?.dispose();
    this.bloom?.dispose();
    this.composer?.dispose?.();
    this.composer = null;
    this.renderer.dispose();
  }

  // ── frame ─────────────────────────────────────────────────────────────────
  private animate = (time: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.animate);
    const rawDt = Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    if (rawDt <= 0) return;
    const dt = rawDt;
    const nowSec = time / 1000;

    const view = this.getViewState();
    if (view.phase !== this.phase) {
      if (view.phase === "racing" && this.phase === "countdown") this.snap = true;
      this.phase = view.phase;
    }

    this.updateCars(view, dt, nowSec);
    this.updateCamera(view, dt, nowSec);
    this.updateWorld();
    this.writeRain(dt);
    if (!this.lowPower) this.updateSpray(dt);

    if (this.bloomOn && this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);

    if (this.cine) {
      this.cine.uniforms["uTime"].value = nowSec;
      this.cine.uniforms["uSpeed"].value = this.speedNorm;
    }
    this.updateQuality(rawDt);

    if (!this.started) {
      this.started = true;
      this.onReady?.();
    }
  };

  private updateCars(view: SceneViewState, dt: number, nowSec: number): void {
    const p = new THREE.Vector3();
    const right = new THREE.Vector3();
    for (let i = 0; i < this.cars.length; i += 1) {
      const car = this.cars[i];
      const target = view.targets[i];
      const tp = Math.max(0, Math.min(1, target?.progress ?? 0));
      const finished = Boolean(target?.finished);

      if (!car.initialized) {
        car.initialized = true;
        car.vis = tp;
      } else {
        const k = this.instantFollow ? 1 : 1 - Math.exp(-dt * (finished ? 10 : 9.5));
        car.vis += (tp - car.vis) * k;
      }
      car.vis = Math.max(0, Math.min(1, car.vis));

      if (finished && !car.finished) {
        car.finished = true;
        car.coast = Math.max(26, car.speed);
      }
      if (car.finished) {
        car.extra += car.coast * dt;
        car.coast *= Math.exp(-dt * 1.2);
        if (car.coast < 0.4) car.coast = 0;
        car.extra = Math.min(car.extra, 120);
      }

      const s = this.raceDist * car.vis + car.extra;
      const rawSpeed = dt > 0 ? Math.max(0, (s - car.lastS) / dt) : 0;
      car.lastS = s;
      car.s = s;
      car.speed += (rawSpeed - car.speed) * (1 - Math.exp(-dt * 5.5));

      const { heading, curvature } = this.sampleAt(s, p);
      this.rightVector(heading, right);
      car.heading = heading;
      car.curvature = curvature;
      car.pos.set(p.x + right.x * car.lane, 0.04, p.z + right.z * car.lane);

      const speedN = Math.min(1, car.speed / 62);
      car.spin += (car.speed / 0.36) * dt;
      const bob = speedN * 0.012 * Math.sin(nowSec * 16 + i * 1.7);
      const g = car.model.group;
      g.position.set(car.pos.x, car.pos.y + bob, car.pos.z);
      g.rotation.set(0, -heading, 0);
      const lean = THREE.MathUtils.clamp(-curvature * car.speed * 0.05, -0.09, 0.09);
      g.rotation.z = lean + Math.sin(nowSec * 1.3 + i) * 0.003;
      g.rotation.x = THREE.MathUtils.clamp(-speedN * 0.012, -0.02, 0.02);

      const steer = THREE.MathUtils.clamp(-curvature * 26, -0.42, 0.42);
      for (const pivot of car.model.frontPivots) pivot.rotation.y = steer;
      for (const wheel of car.model.wheels) wheel.rotation.x = -car.spin;

      const under = car.model.underglow.material as THREE.MeshBasicMaterial;
      under.opacity = 0.54 + speedN * 0.22 + Math.sin(nowSec * 3.2 + i * 1.3) * 0.05;
    }
    this.rainSpeed = this.cars[0]?.speed ?? 0;
  }

  private updateCamera(view: SceneViewState, dt: number, nowSec: number): void {
    const player = this.cars[0];
    if (!player) return;

    const h = player.heading;
    const fwd = this.forwardVector(h, this.tmpA);
    const right = this.rightVector(h, this.tmpB);
    const px = player.pos.x;
    const pz = player.pos.z;

    let dist = 8.4;
    let height = 3.5;
    let lookAhead = 13;
    let lookHeight = 0.55;
    let fov = 62;
    let lateral = 0.5;

    if (view.phase === "countdown") {
      const orbit = this.reducedMotion ? 0 : Math.sin(nowSec * 0.5) * 0.7;
      this.camPos.set(px - fwd.x * 8.6 + right.x * (2.6 + orbit), 1.62, pz - fwd.z * 8.6 + right.z * (2.6 + orbit));
      this.camLook.set(px + fwd.x * 2, 0.9, pz + fwd.z * 2);
      fov = 46;
    } else {
      switch (this.cameraMode) {
        case "close":
          dist = 5.6;
          height = 2.35;
          lookAhead = 15;
          lookHeight = 0.7;
          fov = 70;
          lateral = 0.32;
          break;
        case "hood":
          dist = -1.5;
          height = 1.18;
          lookAhead = 26;
          lookHeight = 0.75;
          fov = 80;
          lateral = 0.26;
          break;
        case "far":
          dist = 13.5;
          height = 5.6;
          lookAhead = 10;
          lookHeight = 0.5;
          fov = 56;
          lateral = 0.75;
          break;
        case "chase":
        default:
          dist = 8.4;
          height = 3.5;
          lookAhead = 13;
          lookHeight = 0.55;
          fov = 62;
          lateral = 0.5;
          break;
      }
      const sn = this.speedNorm;
      fov += sn * 14;
      dist -= sn * 0.5;
      const tx = px - fwd.x * dist + right.x * lateral;
      const ty = height + sn * 0.1;
      const tz = pz - fwd.z * dist + right.z * lateral;
      const lx = px + fwd.x * (lookAhead + sn * 5) + right.x * lateral * 0.5;
      const ly = lookHeight;
      const lz = pz + fwd.z * (lookAhead + sn * 5) + right.z * lateral * 0.5;

      if (this.snap || this.firstFrame || this.instantFollow) {
        this.camPos.set(tx, ty + (view.phase === "racing" && this.snap ? 0.9 : 0), tz);
        this.camLook.set(lx, ly, lz);
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
        this.snap = false;
      } else {
        const kp = 1 - Math.exp(-dt * 6.5);
        this.camPos.x += (tx - this.camPos.x) * kp;
        this.camPos.y += (ty - this.camPos.y) * kp;
        this.camPos.z = tz;
        const kl = 1 - Math.exp(-dt * 8);
        this.camLook.x += (lx - this.camLook.x) * kl;
        this.camLook.y += (ly - this.camLook.y) * kl;
        this.camLook.z = lz;
        const kf = 1 - Math.exp(-dt * 3.4);
        const nf = this.camera.fov + (fov - this.camera.fov) * kf;
        if (Math.abs(nf - this.camera.fov) > 0.004) {
          this.camera.fov = nf;
          this.camera.updateProjectionMatrix();
        }
      }
    }
    this.firstFrame = false;

    const rawSn = Math.max(0, Math.min(1, player.speed / 95));
    this.speedNorm += (rawSn - this.speedNorm) * (1 - Math.exp(-dt * 3));

    const targetBank = THREE.MathUtils.clamp(-player.curvature * player.speed * 0.028, -0.16, 0.16);
    this.bank += (targetBank - this.bank) * (1 - Math.exp(-dt * 3.2));

    this.camera.position.copy(this.camPos);
    let shakeX = 0;
    let shakeY = 0;
    if (!this.reducedMotion && view.phase === "racing" && !view.playerFinished && this.cameraMode !== "hood") {
      const amp = this.speedNorm * this.speedNorm * 0.05 + this.speedNorm * 0.007;
      shakeX = amp * (Math.sin(nowSec * 51.3 + 1.3) + Math.sin(nowSec * 29.7 + 0.4) * 0.6);
      shakeY = amp * (Math.sin(nowSec * 46.1 + 2.1) + Math.sin(nowSec * 26.3 + 1.1) * 0.6);
    }
    this.camera.position.x += shakeX;
    this.camera.position.y += shakeY;
    this.camera.lookAt(this.camLook);
    this.camera.rotateZ(this.bank * (this.cameraMode === "hood" ? 0.5 : 1));

    this.sun.position.set(this.camera.position.x - 16, 36, this.camera.position.z + 14);
    this.sun.target.position.set(px, 0, pz);
    this.sun.target.updateMatrixWorld();
    this.chaseLight.position.set(this.camera.position.x, this.camera.position.y + 4.5, this.camera.position.z + 2.5);
    this.chaseLight.target.position.set(px, 0.6, pz - 6);
    this.chaseLight.target.updateMatrixWorld();
  }

  private updateWorld(): void {
    this.skyGroup.position.set(this.camera.position.x, 0, this.camera.position.z);
    if (this.rain) this.rain.position.set(this.camera.position.x, 0, this.camera.position.z);
  }

  private updateQuality(dt: number): void {
    if (dt <= 0 || dt > 0.12) return;
    this.frameAccum += dt;
    this.frameCount += 1;
    if (this.frameCount < 90) return;
    const avg = this.frameAccum / this.frameCount;
    this.frameAccum = 0;
    this.frameCount = 0;
    if (avg > 0.026 && this.currentRatio > 0.85) {
      this.currentRatio = Math.max(0.8, this.currentRatio - 0.22);
      this.resize();
      return;
    }
    if (avg > 0.032 && this.bloomOn) {
      this.bloomOn = false;
      return;
    }
    if (avg > 0.04 && this.shadowsOn) {
      this.shadowsOn = false;
      this.renderer.shadowMap.enabled = false;
      this.sun.castShadow = false;
      return;
    }
    if (avg > 0.05 && this.fxaaOn) {
      this.fxaaOn = false;
      if (this.fxaa) this.fxaa.enabled = false;
    }
  }
}

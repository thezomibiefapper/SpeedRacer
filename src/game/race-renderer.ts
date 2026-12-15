import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { getCar } from "@/lib/cars";
import { METERS_PER_CHAR, type SceneViewState, type VisualRacerSeed } from "@/lib/race-core";
import { CarAssetCache, createCarModel, type CarModel } from "./car-models";
import { BIOMES, type BiomeConfig, type BiomeId } from "./biomes";
import { buildBiomeWorldScenery, MeteorSystem } from "./biome-scenery";
export type CameraMode = "chase" | "close" | "hood" | "far";

/**
 * Calibrated Need for Speed Filmic Speed-Grade ShaderPass (GPU-only).
 * Adds subtle speed-linked peripheral chromatic edge polish, crisp shadow/highlight
 * contrast, soft cinematic vignette, and subtle tunnel/backfire exposure reactivity.
 */
const NFS_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSpeed01: { value: 0 },
    uBackfire: { value: 0 },
    uTunnel: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeed01;
    uniform float uBackfire;
    uniform float uTunnel;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // Subtle Frostbite-style radial edge dispersion only at high velocity (center stays razor-sharp)
      float caAmt = (0.0005 + uSpeed01 * uSpeed01 * 0.0028) * smoothstep(0.06, 0.42, r2);
      vec2 dir = centered * caAmt;
      float r = texture2D(tDiffuse, vUv + dir).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - dir).b;
      vec3 col = vec3(r, g, b);

      // Neutral crisp color contrast without reddish corner cast
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.98, 0.99, 1.03);
      vec3 highTint = mix(vec3(1.01, 1.01, 1.01), vec3(0.99, 1.01, 1.03), uTunnel);
      col *= mix(shadowTint, highTint, smoothstep(0.08, 0.75, luma));

      // Tiny energy pulse on gear-shift exhaust pop
      col *= 1.0 + uBackfire * 0.035;

      // Subtle clean optical falloff (keeps corners clear and bright)
      float vig = 1.0 - smoothstep(0.34, 0.85, r2) * (0.12 + uSpeed01 * 0.04);
      col *= vig;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const ROAD_WIDTH = 20;
const ROAD_HALF = ROAD_WIDTH / 2;
const SIDEWALK_WIDTH = 5.4;
const BARRIER_HALF = ROAD_HALF + 0.52;
const START_OFFSET = 44;
const LEAD_TAIL = 210;
const RUNOUT = 320;
const SEGMENT_LEN = 3.5;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function canvasCtx(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return ctx;
}

function nonIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.index ? g.toNonIndexed() : g;
}

function mergeAll(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = geos.map(nonIndexed);
  if (list.length === 1) return list[0];
  return mergeGeometries(list, false) ?? new THREE.BufferGeometry();
}

function boxGeo(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d));
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const raw = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    return /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(raw);
  } catch {
    return false;
  }
}

// ── 3D Expressway Spine (horizontal sweep + gentle viaduct elevation + banking) ──
type TrackSample = {
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  ry: number;
  rz: number;
  heading: number;
  curvature: number;
  pitch: number;
  bank: number;
};

type TrackTable = {
  s0: number;
  step: number;
  count: number;
  sx: Float32Array;
  sy: Float32Array;
  sz: Float32Array;
  heading: Float32Array;
  curvature: Float32Array;
  pitch: Float32Array;
  bank: Float32Array;
};

/**
 * Curvature kappa(s) in rad/m. Launch straight stays clean so the grid & finish
 * read crisply, then opens into sweeping metropolitan highway S-bends.
 */
function roadCurvature(s: number): number {
  const ramp = smoothstep(55, 195, s);
  return (
    ramp *
    (0.00145 * Math.sin(s * 0.0031) +
      0.00095 * Math.sin(s * 0.0076 + 1.15) +
      0.00048 * Math.cos(s * 0.0124 - 0.55))
  );
}

/**
 * Gentle highway elevation profile y(s) in meters.
 * Flat across the launch grid, then rolling viaduct climbs and coastal dips.
 */
function roadElevation(s: number): number {
  const ramp = smoothstep(35, 220, s);
  const wave =
    3.6 * Math.sin(s * 0.0024 - 0.3) +
    1.85 * Math.sin(s * 0.0056 + 1.1) +
    0.75 * Math.cos(s * 0.0098);
  return Math.max(0, ramp * (wave + 4.4));
}

function buildTrackTable(s0: number, s1: number, step = 1): TrackTable {
  const count = Math.ceil((s1 - s0) / step) + 1;
  const sx = new Float32Array(count);
  const sy = new Float32Array(count);
  const sz = new Float32Array(count);
  const heading = new Float32Array(count);
  const curvature = new Float32Array(count);
  const pitch = new Float32Array(count);
  const bank = new Float32Array(count);

  const zeroIndex = Math.round((0 - s0) / step);
  let x = 0;
  let z = 0;
  let th = 0;
  for (let i = zeroIndex; i < count; i += 1) {
    const s = s0 + i * step;
    sx[i] = x;
    sy[i] = roadElevation(s);
    sz[i] = z;
    heading[i] = th;
    const k = roadCurvature(s);
    curvature[i] = k;
    bank[i] = clamp(-k * 16, -0.048, 0.048);
    if (i < count - 1) {
      const thMid = th + 0.5 * roadCurvature(s + step * 0.5) * step;
      x += Math.sin(thMid) * step;
      z -= Math.cos(thMid) * step;
      th += roadCurvature(s + step * 0.5) * step;
    }
  }
  x = 0;
  z = 0;
  th = 0;
  for (let i = zeroIndex - 1; i >= 0; i -= 1) {
    const s = s0 + i * step;
    const thMid = th - 0.5 * roadCurvature(s + step * 0.5) * step;
    x -= Math.sin(thMid) * step;
    z += Math.cos(thMid) * step;
    th -= roadCurvature(s + step * 0.5) * step;
    sx[i] = x;
    sy[i] = roadElevation(s);
    sz[i] = z;
    heading[i] = th;
    const k = roadCurvature(s);
    curvature[i] = k;
    bank[i] = clamp(-k * 16, -0.048, 0.048);
  }

  for (let i = 0; i < count; i += 1) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(count - 1, i + 1);
    const ds = Math.max(0.001, (i1 - i0) * step);
    pitch[i] = Math.atan2(sy[i1] - sy[i0], ds);
  }

  return { s0, step, count, sx, sy, sz, heading, curvature, pitch, bank };
}

function sampleTrackInto(table: TrackTable, s: number, out: TrackSample): TrackSample {
  const f = (s - table.s0) / table.step;
  const i = clamp(Math.floor(f), 0, table.count - 2);
  const u = clamp(f - i, 0, 1);

  const x = lerp(table.sx[i], table.sx[i + 1], u);
  const y = lerp(table.sy[i], table.sy[i + 1], u);
  const z = lerp(table.sz[i], table.sz[i + 1], u);
  const h = lerp(table.heading[i], table.heading[i + 1], u);
  const k = lerp(table.curvature[i], table.curvature[i + 1], u);
  const p = lerp(table.pitch[i], table.pitch[i + 1], u);
  const b = lerp(table.bank[i], table.bank[i + 1], u);

  const cosP = Math.cos(p);
  const sinH = Math.sin(h);
  const cosH = Math.cos(h);
  const cosB = Math.cos(b);
  const sinB = Math.sin(b);

  out.s = s;
  out.x = x;
  out.y = y;
  out.z = z;
  out.tx = sinH * cosP;
  out.ty = Math.sin(p);
  out.tz = -cosH * cosP;
  // Right vector tilted by road superelevation bank
  out.rx = cosH * cosB;
  out.ry = sinB;
  out.rz = sinH * cosB;
  out.heading = h;
  out.curvature = k;
  out.pitch = p;
  out.bank = b;
  return out;
}

// ── Procedural PBR Textures ──────────────────────────────────────────────────

/**
 * 2048x1024 PBR Wet Expressway Asphalt:
 * - Multi-scale bitumen & mineral aggregate
 * - Polished dark wheel-track channels per lane
 * - Organic rainwater puddles (low roughness, flattened normal)
 * - Crisp thermoplastic highway markings, rumble shoulders, tar seam repairs
 */
function buildAsphaltPbr(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const W = 1024;
  const H = 1024;
  const rand = mulberry32(4217);

  const cMap = canvasCtx(W, H);
  const cRough = canvasCtx(W, H);
  const cHeight = canvasCtx(W, H);

  // Base damp dark asphalt
  cMap.fillStyle = "#191c24";
  cMap.fillRect(0, 0, W, H);
  // Base roughness ~0.68 (greyscale 174)
  cRough.fillStyle = "rgb(174,174,174)";
  cRough.fillRect(0, 0, W, H);
  cHeight.fillStyle = "rgb(128,128,128)";
  cHeight.fillRect(0, 0, W, H);

  // Subtle cross-road drainage wear gradient (slightly rougher near shoulders)
  const shoulderGrad = cMap.createLinearGradient(0, 0, W, 0);
  shoulderGrad.addColorStop(0, "rgba(8,10,14,0.45)");
  shoulderGrad.addColorStop(0.08, "rgba(18,21,28,0)");
  shoulderGrad.addColorStop(0.5, "rgba(255,255,255,0.03)");
  shoulderGrad.addColorStop(0.92, "rgba(18,21,28,0)");
  shoulderGrad.addColorStop(1, "rgba(8,10,14,0.45)");
  cMap.fillStyle = shoulderGrad;
  cMap.fillRect(0, 0, W, H);

  // 4 lanes: worn polished tire-track channels (darker + smoother in roughness)
  const laneCenters = [0.165, 0.388, 0.612, 0.835];
  for (const lc of laneCenters) {
    for (const trackOff of [-0.044, 0.044]) {
      const tx = (lc + trackOff) * W;
      const gCol = cMap.createLinearGradient(tx - 34, 0, tx + 34, 0);
      gCol.addColorStop(0, "rgba(6,8,12,0)");
      gCol.addColorStop(0.5, "rgba(6,8,12,0.34)");
      gCol.addColorStop(1, "rgba(6,8,12,0)");
      cMap.fillStyle = gCol;
      cMap.fillRect(tx - 34, 0, 68, H);

      const gR = cRough.createLinearGradient(tx - 34, 0, tx + 34, 0);
      gR.addColorStop(0, "rgba(88,88,88,0)");
      gR.addColorStop(0.5, "rgba(72,72,72,0.68)");
      gR.addColorStop(1, "rgba(88,88,88,0)");
      cRough.fillStyle = gR;
      cRough.fillRect(tx - 34, 0, 68, H);
    }
  }

  // Coarse & fine asphalt mineral aggregate
  for (let i = 0; i < 42000; i += 1) {
    const x = rand() * W;
    const y = rand() * H;
    const s = rand() < 0.72 ? 1.4 : 2.6;
    const v = 18 + Math.floor(rand() * 34);
    cMap.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    cMap.fillRect(x, y, s, s);

    const hv = 104 + Math.floor(rand() * 48);
    cHeight.fillStyle = `rgb(${hv},${hv},${hv})`;
    cHeight.fillRect(x, y, s, s);
  }

  // Subtle longitudinal paver joints & bitumen tar repairs
  cMap.strokeStyle = "rgba(8,9,13,0.55)";
  cRough.strokeStyle = "rgba(55,55,55,0.75)";
  for (const xFrac of [0.275, 0.5, 0.725]) {
    cMap.lineWidth = 3;
    cMap.beginPath();
    cMap.moveTo(xFrac * W, 0);
    cMap.lineTo(xFrac * W, H);
    cMap.stroke();

    cRough.lineWidth = 4;
    cRough.beginPath();
    cRough.moveTo(xFrac * W, 0);
    cRough.lineTo(xFrac * W, H);
    cRough.stroke();
  }
  // Organic sealed tar cracks
  for (let i = 0; i < 9; i += 1) {
    let cx = (0.08 + rand() * 0.84) * W;
    let cy = rand() * H;
    cMap.strokeStyle = "rgba(7,8,11,0.72)";
    cMap.lineWidth = 1.6;
    cRough.strokeStyle = "rgba(48,48,48,0.85)";
    cRough.lineWidth = 2.4;
    cMap.beginPath();
    cRough.beginPath();
    cMap.moveTo(cx, cy);
    cRough.moveTo(cx, cy);
    for (let step = 0; step < 9; step += 1) {
      cx += (rand() - 0.5) * 32;
      cy += 14 + rand() * 24;
      cMap.lineTo(cx, cy);
      cRough.lineTo(cx, cy);
    }
    cMap.stroke();
    cRough.stroke();
  }

  // Subtle transverse expansion seams (gives crisp forward motion reference!)
  for (const yFrac of [0.02, 0.52]) {
    const yy = yFrac * H;
    cMap.fillStyle = "rgba(6,8,12,0.58)";
    cMap.fillRect(0, yy, W, 3);
    cMap.fillStyle = "rgba(62,68,80,0.16)";
    cMap.fillRect(0, yy + 3, W, 2);
    cHeight.fillStyle = "rgb(82,82,82)";
    cHeight.fillRect(0, yy, W, 3);
  }

  // Organic rain puddles (mirror-slick low roughness + darkened wet tint + flattened height)
  for (let i = 0; i < 24; i += 1) {
    const px = (0.07 + rand() * 0.86) * W;
    const py = rand() * H;
    const rx = 28 + rand() * 72;
    const ry = 65 + rand() * 160;
    for (const dy of [-H, 0, H]) {
      const gR = cRough.createRadialGradient(px, py + dy, 4, px, py + dy, ry);
      gR.addColorStop(0, "rgba(22,22,22,0.92)");
      gR.addColorStop(0.55, "rgba(38,38,38,0.7)");
      gR.addColorStop(1, "rgba(174,174,174,0)");
      cRough.save();
      cRough.translate(px, py + dy);
      cRough.scale(rx / ry, 1);
      cRough.fillStyle = gR;
      cRough.beginPath();
      cRough.arc(0, 0, ry, 0, Math.PI * 2);
      cRough.fill();
      cRough.restore();

      // Puddles slightly darken asphalt albedo
      const gC = cMap.createRadialGradient(px, py + dy, 4, px, py + dy, ry);
      gC.addColorStop(0, "rgba(6,9,16,0.42)");
      gC.addColorStop(0.7, "rgba(8,11,18,0.16)");
      gC.addColorStop(1, "rgba(8,11,18,0)");
      cMap.save();
      cMap.translate(px, py + dy);
      cMap.scale(rx / ry, 1);
      cMap.fillStyle = gC;
      cMap.beginPath();
      cMap.arc(0, 0, ry, 0, Math.PI * 2);
      cMap.fill();
      cMap.restore();

      // Flatten height inside water film
      const gH = cHeight.createRadialGradient(px, py + dy, 4, px, py + dy, ry);
      gH.addColorStop(0, "rgba(128,128,128,0.88)");
      gH.addColorStop(0.6, "rgba(128,128,128,0.5)");
      gH.addColorStop(1, "rgba(128,128,128,0)");
      cHeight.save();
      cHeight.translate(px, py + dy);
      cHeight.scale(rx / ry, 1);
      cHeight.fillStyle = gH;
      cHeight.beginPath();
      cHeight.arc(0, 0, ry, 0, Math.PI * 2);
      cHeight.fill();
      cHeight.restore();
    }
  }

  // Shoulder rumble-strip indents along outer edges
  for (const sx of [0.036, 0.964]) {
    for (let y = 8; y < H; y += 22) {
      cMap.fillStyle = "rgba(5,7,10,0.55)";
      cMap.fillRect(sx * W - 9, y, 18, 8);
      cHeight.fillStyle = "rgb(74,74,74)";
      cHeight.fillRect(sx * W - 9, y, 18, 8);
    }
  }

  // Crisp highway thermoplastic markings (solid white edge lines + dashed lane lines + double amber center line)
  cMap.fillStyle = "rgba(232,238,246,0.9)";
  cMap.fillRect(W * 0.064, 0, 9, H);
  cMap.fillRect(W * 0.936 - 9, 0, 9, H);

  // Dashed lane dividers between lanes 1/2 and 3/4
  cMap.fillStyle = "rgba(226,232,242,0.86)";
  for (const xFrac of [0.275, 0.725]) {
    for (let y = 26; y < H; y += 256) {
      cMap.fillRect(xFrac * W - 4, y, 8, 124);
    }
  }

  // Center expressway double amber-gold divider (authentic Tokyo/coastal highway feel)
  cMap.fillStyle = "rgba(235,176,56,0.88)";
  cMap.fillRect(W * 0.5 - 10, 0, 7, H);
  cMap.fillRect(W * 0.5 + 3, 0, 7, H);

  // Subtle grit wear over painted lines so they feel bonded to real asphalt
  for (let i = 0; i < 4500; i += 1) {
    const x = rand() * W;
    const y = rand() * H;
    cMap.fillStyle = "rgba(20,23,30,0.22)";
    cMap.fillRect(x, y, 2, 2);
  }

  // Convert height canvas into a proper tangent-space Normal Map
  const hData = cHeight.getImageData(0, 0, W, H).data;
  const cNorm = canvasCtx(W, H);
  const nImg = cNorm.createImageData(W, H);
  const nData = nImg.data;
  const strength = 2.6;
  for (let y = 0; y < H; y += 1) {
    const ym = (y - 1 + H) % H;
    const yp = (y + 1) % H;
    for (let x = 0; x < W; x += 1) {
      const xm = (x - 1 + W) % W;
      const xp = (x + 1) % W;
      const hl = hData[(y * W + xm) * 4] / 255;
      const hr = hData[(y * W + xp) * 4] / 255;
      const hu = hData[(ym * W + x) * 4] / 255;
      const hd = hData[(yp * W + x) * 4] / 255;
      const dx = (hl - hr) * strength;
      const dy = (hu - hd) * strength;
      const dz = 1;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const idx = (y * W + x) * 4;
      nData[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }
  cNorm.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(cMap.canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(cRough.canvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  const normalMap = new THREE.CanvasTexture(cNorm.canvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = maxAniso;

  return { map, roughnessMap, normalMap };
}

/** Weathered poured concrete texture for Jersey barriers, curbs, and overpass piers. */
function buildConcreteTexture(maxAniso: number): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const W = 512;
  const H = 256;
  const rand = mulberry32(9901);
  const cMap = canvasCtx(W, H);
  const cRough = canvasCtx(W, H);

  cMap.fillStyle = "#4c525e";
  cMap.fillRect(0, 0, W, H);
  cRough.fillStyle = "rgb(205,205,205)";
  cRough.fillRect(0, 0, W, H);

  // Subtle vertical rain staining + splash grime near bottom
  const grime = cMap.createLinearGradient(0, 0, 0, H);
  grime.addColorStop(0, "rgba(180,192,210,0.1)");
  grime.addColorStop(0.6, "rgba(25,28,34,0.08)");
  grime.addColorStop(1, "rgba(10,12,16,0.58)");
  cMap.fillStyle = grime;
  cMap.fillRect(0, 0, W, H);

  // Precast vertical expansion seams + tie-rod holes
  for (let x = 0; x < W; x += 128) {
    cMap.fillStyle = "rgba(12,14,18,0.6)";
    cMap.fillRect(x, 0, 3, H);
    cMap.fillStyle = "rgba(210,220,235,0.1)";
    cMap.fillRect(x + 3, 0, 2, H);
    for (const ty of [72, 168]) {
      cMap.fillStyle = "rgba(18,20,26,0.65)";
      cMap.beginPath();
      cMap.arc(x + 36, ty, 3, 0, Math.PI * 2);
      cMap.arc(x + 92, ty, 3, 0, Math.PI * 2);
      cMap.fill();
    }
  }

  // Mineral speckle
  for (let i = 0; i < 6500; i += 1) {
    const x = rand() * W;
    const y = rand() * H;
    const d = 56 + Math.floor(rand() * 36);
    cMap.fillStyle = `rgba(${d},${d + 3},${d + 7},0.35)`;
    cMap.fillRect(x, y, 2, 2);
    const r = 160 + Math.floor(rand() * 75);
    cRough.fillStyle = `rgb(${r},${r},${r})`;
    cRough.fillRect(x, y, 3, 3);
  }

  const map = new THREE.CanvasTexture(cMap.canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(cRough.canvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;
  return { map, roughnessMap };
}

/** Wet tiled urban sidewalk texture with paver seams and damp reflections. */
function buildSidewalkTexture(maxAniso: number): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const W = 512;
  const H = 512;
  const rand = mulberry32(7731);
  const cMap = canvasCtx(W, H);
  const cRough = canvasCtx(W, H);

  cMap.fillStyle = "#2b303a";
  cMap.fillRect(0, 0, W, H);
  cRough.fillStyle = "rgb(150,150,150)";
  cRough.fillRect(0, 0, W, H);

  // Paver grid
  const step = 64;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      const v = 36 + Math.floor(rand() * 14);
      cMap.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
      cMap.fillRect(x + 2, y + 2, step - 4, step - 4);
      const r = 95 + Math.floor(rand() * 85);
      cRough.fillStyle = `rgb(${r},${r},${r})`;
      cRough.fillRect(x + 2, y + 2, step - 4, step - 4);
    }
  }
  // Tactile curb yellow strip on inner edge
  cMap.fillStyle = "rgba(185,152,62,0.52)";
  cMap.fillRect(18, 0, 12, H);

  const map = new THREE.CanvasTexture(cMap.canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(cRough.canvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;
  return { map, roughnessMap };
}

/**
 * 5 Distinct High-Detail Procedural Architectural PBR Facade Material Sets:
 * 0: Sleek Glass Curtain-Wall Corporate Tower
 * 1: Warm Limestone / Architectural Concrete Residential High-Rise
 * 2: Dark Bronze & Champagne Financial Tower
 * 3: Brutalist Concrete & Ribbon-Window Tech Tower
 * 4: Illuminated Street-Level Storefront & Lobby Podium
 */
function buildFacadeMaterialSet(
  variant: 0 | 1 | 2 | 3 | 4,
  seed: number,
  maxAniso: number,
): { mat: THREE.MeshStandardMaterial; textures: THREE.Texture[] } {
  const W = 512;
  const H = 1024;
  const rand = mulberry32(seed);
  const cMap = canvasCtx(W, H);
  const cEmi = canvasCtx(W, H);
  const cRough = canvasCtx(W, H);

  const bases = [
    { wall: "#182130", mullion: "#2e3c52", spandrel: "#111722", glass: "#0b1424", roughWall: 145, roughGlass: 34 },
    { wall: "#30333b", mullion: "#22252c", spandrel: "#3a3d46", glass: "#0d121b", roughWall: 215, roughGlass: 48 },
    { wall: "#211e21", mullion: "#453b34", spandrel: "#171416", glass: "#121016", roughWall: 155, roughGlass: 36 },
    { wall: "#2c313b", mullion: "#1b1f27", spandrel: "#3a404c", glass: "#0a111d", roughWall: 210, roughGlass: 44 },
    { wall: "#1c202a", mullion: "#2c3240", spandrel: "#141822", glass: "#0c121e", roughWall: 170, roughGlass: 38 },
  ][variant];

  cMap.fillStyle = bases.wall;
  cMap.fillRect(0, 0, W, H);
  cEmi.fillStyle = "#000000";
  cEmi.fillRect(0, 0, W, H);
  cRough.fillStyle = `rgb(${bases.roughWall},${bases.roughWall},${bases.roughWall})`;
  cRough.fillRect(0, 0, W, H);

  // Subtle architectural stone/panel texture noise
  for (let i = 0; i < 3200; i += 1) {
    const x = rand() * W;
    const y = rand() * H;
    cMap.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.05)";
    cMap.fillRect(x, y, 4, 3);
  }

  const rows = variant === 4 ? 12 : variant === 1 ? 22 : 28;
  const cols = variant === 3 ? 6 : variant === 4 ? 4 : 8;
  const rowH = H / rows;
  const colW = W / cols;

  const warmPalettes = [
    ["#ffdfb0", "#ffd18a", "#ffe9c6"],
    ["#ffd294", "#ffbe6b", "#ffebd0"],
    ["#ffe2b5", "#f5c484", "#d8e6f8"],
    ["#d2e6ff", "#ffdba8", "#e8f0ff"],
    ["#ffdfad", "#fff0d6", "#cde4ff"],
  ][variant];

  for (let r = 0; r < rows; r += 1) {
    const y0 = r * rowH;
    // Mechanical louver floor every ~9 floors
    const isMech = variant !== 4 && r > 2 && r < rows - 2 && r % 9 === 0;
    // Street-level double-height illuminated lobby/retail on bottom rows
    const isStreetLevel = r >= rows - 2;
    const floorLitBias = isStreetLevel ? 0.82 : isMech ? 0.0 : rand() < 0.24 ? 0.08 : 0.28 + rand() * 0.45;

    // Horizontal structural spandrel beam
    const spandrelH = variant === 3 ? rowH * 0.42 : variant === 1 ? rowH * 0.34 : rowH * 0.24;
    cMap.fillStyle = bases.spandrel;
    cMap.fillRect(0, y0, W, spandrelH);

    if (isMech) {
      // Dark architectural louver slats
      cMap.fillStyle = "#0e121a";
      cMap.fillRect(0, y0 + spandrelH, W, rowH - spandrelH);
      cMap.fillStyle = "rgba(110,126,150,0.14)";
      for (let ly = y0 + spandrelH + 3; ly < y0 + rowH - 2; ly += 5) {
        cMap.fillRect(4, ly, W - 8, 1.5);
      }
      continue;
    }

    const wy = y0 + spandrelH + 2;
    const wh = Math.max(4, rowH - spandrelH - 4);

    for (let c = 0; c < cols; c += 1) {
      const x0 = c * colW;
      const padX = variant === 3 ? 2 : variant === 0 ? 3 : 6;
      const wx = x0 + padX;
      const ww = colW - padX * 2;

      // Dark reflective glass pane
      cMap.fillStyle = bases.glass;
      cMap.fillRect(wx, wy, ww, wh);
      cRough.fillStyle = `rgb(${bases.roughGlass},${bases.roughGlass},${bases.roughGlass})`;
      cRough.fillRect(wx, wy, ww, wh);

      // Subtle exterior sky reflection gradient on unlit glass
      const refl = cMap.createLinearGradient(wx, wy, wx, wy + wh);
      refl.addColorStop(0, "rgba(110,145,205,0.16)");
      refl.addColorStop(0.55, "rgba(30,45,74,0.06)");
      refl.addColorStop(1, "rgba(10,14,24,0.1)");
      cMap.fillStyle = refl;
      cMap.fillRect(wx, wy, ww, wh);

      // Interior room illumination (varied brightness, ceiling fixture bands, partial blinds)
      const isLit = rand() < floorLitBias;
      if (isLit) {
        const colHex = warmPalettes[Math.floor(rand() * warmPalettes.length)];
        const intensity = isStreetLevel ? 0.72 + rand() * 0.25 : 0.28 + rand() * 0.62;
        const grad = cEmi.createLinearGradient(wx, wy, wx, wy + wh);
        // Brighter ceiling light tubes tapering down into room depth
        grad.addColorStop(0, colHex);
        grad.addColorStop(0.32, colHex);
        grad.addColorStop(1, "rgba(24,20,26,0.45)");

        cEmi.save();
        cEmi.globalAlpha = intensity;
        cEmi.fillStyle = grad;
        cEmi.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);

        // Occasional window blinds / interior desk silhouette for authentic depth
        if (!isStreetLevel && rand() < 0.42) {
          cEmi.globalAlpha = 0.55;
          cEmi.fillStyle = "#080a10";
          const blindH = wh * (0.25 + rand() * 0.38);
          cEmi.fillRect(wx + 1, wy + 1, ww - 2, blindH);
        } else if (rand() < 0.55) {
          cEmi.globalAlpha = 0.35;
          cEmi.fillStyle = "#090c14";
          cEmi.fillRect(wx + 1, wy + wh * 0.68, ww - 2, wh * 0.32);
        }
        cEmi.restore();

        cMap.save();
        cMap.globalAlpha = intensity * 0.55;
        cMap.fillStyle = colHex;
        cMap.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        cMap.restore();
      }

      // Vertical anodized aluminum mullions
      cMap.fillStyle = bases.mullion;
      cMap.fillRect(x0, y0, Math.max(2, padX * 0.6), rowH);
    }

    // Subtle balcony rail / shadow under ledge for residential variant
    if (variant === 1 && !isStreetLevel) {
      cMap.fillStyle = "rgba(8,10,15,0.5)";
      cMap.fillRect(0, y0 + spandrelH, W, 3);
    }
  }

  // Street-level architectural storefront fascia band on bottom of tower
  cMap.fillStyle = "#0c1018";
  cMap.fillRect(0, H - rowH * 2.15, W, 10);

  const map = new THREE.CanvasTexture(cMap.canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(cEmi.canvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = maxAniso;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(cRough.canvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    roughnessMap,
    roughness: 1.0,
    metalness: variant === 0 || variant === 2 ? 0.52 : 0.22,
    emissive: new THREE.Color(0xffffff),
    emissiveMap,
    emissiveIntensity: variant === 4 ? 1.35 : 0.95,
    envMapIntensity: 1.25,
  });

  return { mat, textures: [map, emissiveMap, roughnessMap] };
}

/** Realistic highway overhead directional gantry sign (authentic expressway green/blue). */
function buildHighwaySignTexture(
  routeCode: string,
  title: string,
  subtitle: string,
  theme: "green" | "blue",
): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const ctx = canvasCtx(W, H);

  ctx.fillStyle = theme === "green" ? "#0b422d" : "#0e305e";
  ctx.fillRect(0, 0, W, H);

  // Subtle retroreflective metal sheen
  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, "rgba(255,255,255,0.12)");
  sheen.addColorStop(0.5, "rgba(255,255,255,0)");
  sheen.addColorStop(1, "rgba(0,0,0,0.22)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // Clean outer white retroreflective highway border
  ctx.strokeStyle = "#e6eef6";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(14, 14, W - 28, H - 28, 16);
  ctx.stroke();

  // Route shield badge on left
  ctx.fillStyle = "#f0f5fa";
  ctx.beginPath();
  ctx.roundRect(42, 46, 136, 164, 14);
  ctx.fill();
  ctx.fillStyle = theme === "green" ? "#0b422d" : "#0e305e";
  ctx.font = "900 26px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("EXPWY", 110, 86);
  ctx.font = "900 72px system-ui, sans-serif";
  ctx.fillText(routeCode, 110, 178);

  // Main destination text
  ctx.textAlign = "left";
  ctx.fillStyle = "#f4f8fc";
  ctx.font = "800 62px system-ui, -apple-system, sans-serif";
  ctx.fillText(title, 212, 118);

  ctx.fillStyle = "#cfe0ee";
  ctx.font = "600 34px system-ui, -apple-system, sans-serif";
  ctx.fillText(subtitle, 212, 172);

  // Downward lane arrows on right side
  ctx.fillStyle = "#f4f8fc";
  for (const ax of [830, 925]) {
    ctx.fillRect(ax - 7, 132, 14, 48);
    ctx.beginPath();
    ctx.moveTo(ax - 22, 172);
    ctx.lineTo(ax + 22, 172);
    ctx.lineTo(ax, 206);
    ctx.closePath();
    ctx.fill();
  }

  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Crisp checkered start/finish gantry & asphalt banner texture. */
function buildCheckeredTexture(cols: number, rows: number): THREE.CanvasTexture {
  const size = 512;
  const ctx = canvasCtx(size, size / 4);
  const cw = size / cols;
  const ch = size / 4 / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      ctx.fillStyle = (r + c) % 2 === 0 ? "#e6ecf4" : "#11151d";
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Subtle elongated wet road reflection streak directly beneath overhead streetlamps. */
function buildWetReflectionStreakTexture(): THREE.CanvasTexture {
  const ctx = canvasCtx(128, 512);
  const g = ctx.createRadialGradient(64, 256, 4, 64, 256, 64);
  g.addColorStop(0, "rgba(255,222,175,0.85)");
  g.addColorStop(0.35, "rgba(255,205,150,0.34)");
  g.addColorStop(1, "rgba(255,190,130,0)");
  ctx.save();
  ctx.translate(64, 256);
  ctx.scale(0.65, 3.8);
  ctx.translate(-64, -256);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 512);
  ctx.restore();
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Glazed ceramic highway tunnel wall tiles with lower curb grime & amber safety stripe. */
function buildTunnelTileTexture(maxAniso: number): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const W = 512;
  const H = 512;
  const rand = mulberry32(31415);
  const cMap = canvasCtx(W, H);
  const cRough = canvasCtx(W, H);

  cMap.fillStyle = "#525b68";
  cMap.fillRect(0, 0, W, H);
  cRough.fillStyle = "rgb(95,95,95)";
  cRough.fillRect(0, 0, W, H);

  // Tiled ceramic blocks
  const tw = 64;
  const th = 32;
  for (let y = 0; y < H; y += th) {
    for (let x = 0; x < W; x += tw) {
      const v = 78 + Math.floor(rand() * 18);
      cMap.fillStyle = `rgb(${v},${v + 5},${v + 12})`;
      cMap.fillRect(x + 2, y + 2, tw - 4, th - 4);
      const r = 68 + Math.floor(rand() * 44);
      cRough.fillStyle = `rgb(${r},${r},${r})`;
      cRough.fillRect(x + 2, y + 2, tw - 4, th - 4);
    }
  }

  // Dark exhaust soot on upper vault & wet grime near lower road splash zone
  const grime = cMap.createLinearGradient(0, 0, 0, H);
  grime.addColorStop(0, "rgba(10,12,16,0.72)");
  grime.addColorStop(0.28, "rgba(18,22,28,0.16)");
  grime.addColorStop(0.75, "rgba(18,22,28,0.12)");
  grime.addColorStop(1, "rgba(8,10,14,0.82)");
  cMap.fillStyle = grime;
  cMap.fillRect(0, 0, W, H);

  // Retroreflective amber & white tunnel clearance stripe along mid-lower wall
  cMap.fillStyle = "#e8a234";
  cMap.fillRect(0, H * 0.72, W, 14);
  cMap.fillStyle = "#e2eaf4";
  cMap.fillRect(0, H * 0.72 - 5, W, 3);

  const map = new THREE.CanvasTexture(cMap.canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(cRough.canvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;
  return { map, roughnessMap };
}

/** High-contrast reflective highway curve chevron warning board texture. */
function buildChevronTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const ctx = canvasCtx(W, H);
  ctx.fillStyle = "#11141b";
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "#f4b938";
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, W - 16, H - 16);

  ctx.fillStyle = "#ffbe3b";
  ctx.beginPath();
  ctx.moveTo(64, 34);
  ctx.lineTo(136, 34);
  ctx.lineTo(206, 128);
  ctx.lineTo(136, 222);
  ctx.lineTo(64, 222);
  ctx.lineTo(134, 128);
  ctx.closePath();
  ctx.fill();

  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Biome-Aware PMREM Environment Map.
 * Adapts reflections to match scorching daylight sun, icy glacier sky,
 * deep-space nebulae, alien bioluminescence, or midnight metropolis light strips.
 */
function buildBiomeEnvironment(renderer: THREE.WebGLRenderer, biome: BiomeConfig): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(biome.bgHex);

  const domeGeo = new THREE.SphereGeometry(40, 24, 16);
  const gCol = new THREE.Color(biome.groundHex);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uZenith: { value: new THREE.Vector3(...biome.skyZenith) },
      uHorizon: { value: new THREE.Vector3(...biome.skyHorizon) },
      uGlowA: { value: new THREE.Vector3(...biome.skyGlowA) },
      uGlowB: { value: new THREE.Vector3(...biome.skyGlowB) },
      uGround: { value: new THREE.Vector3(gCol.r, gCol.g, gCol.b) },
      uSunDir: { value: new THREE.Vector3(...biome.sunDir).normalize() },
      uSunCol: { value: new THREE.Vector3(...biome.sunColor) },
      uDaylight: { value: biome.daylight ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGlowA;
      uniform vec3 uGlowB;
      uniform vec3 uGround;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform float uDaylight;
      varying vec3 vPos;
      void main() {
        float y = vPos.y;
        vec3 cityGlow = mix(uGlowA, uGlowB, smoothstep(-0.6, 0.6, vPos.x));
        vec3 col = y >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.52))
          : mix(uHorizon * 0.55, uGround * 0.65, clamp(-y * 2.5, 0.0, 1.0));
        float band = exp(-pow((y - 0.045) * 7.5, 2.0));
        col += cityGlow * band * mix(0.65, 0.35, uDaylight);
        float sDot = max(dot(vPos, uSunDir), 0.0);
        col += uSunCol * pow(sDot, mix(14.0, 8.0, uDaylight)) * mix(0.6, 2.4, uDaylight);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const disposables: { dispose(): void }[] = [domeGeo, domeMat];

  if (biome.daylight) {
    // High-energy sunlit sky reflection disc for authentic daylight clearcoat highlights
    const sunOrbGeo = new THREE.SphereGeometry(6.5, 16, 12);
    const sunOrbMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(biome.sunColor[0] * 3.8, biome.sunColor[1] * 3.6, biome.sunColor[2] * 3.2),
    });
    const sunOrb = new THREE.Mesh(sunOrbGeo, sunOrbMat);
    sunOrb.position.set(biome.sunDir[0] * 26, Math.max(8, biome.sunDir[1] * 26), biome.sunDir[2] * 26);
    envScene.add(sunOrb);
    disposables.push(sunOrbGeo, sunOrbMat);
  } else {
    // Overhead luminaire / nebula reflection strips for dramatic specular gloss on dark/cosmic maps
    const warmMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(biome.skyGlowA[0] * 3.2 + 0.6, biome.skyGlowA[1] * 3.2 + 0.5, biome.skyGlowA[2] * 3.2 + 0.5),
    });
    const coolMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(biome.skyGlowB[0] * 2.8 + 0.5, biome.skyGlowB[1] * 2.8 + 0.6, biome.skyGlowB[2] * 2.8 + 0.9),
    });
    const stripGeo = new THREE.BoxGeometry(1.4, 0.42, 30);
    const sLeft = new THREE.Mesh(stripGeo, warmMat);
    sLeft.position.set(-10, 12, 0);
    const sRight = new THREE.Mesh(stripGeo, warmMat);
    sRight.position.set(10, 12, 0);
    const sTopGeo = new THREE.BoxGeometry(6.5, 0.5, 32);
    const sTop = new THREE.Mesh(sTopGeo, coolMat);
    sTop.position.set(0, 18, 0);
    envScene.add(sLeft, sRight, sTop);
    disposables.push(stripGeo, sTopGeo, warmMat, coolMat);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.032);
  pmrem.dispose();

  for (const d of disposables) d.dispose();
  return rt;
}

/**
 * 6 Richly Sculpted Multi-Part Architectural Building Geometries (unit-normalized
 * to base 1x1x1 with y in [0, 1] so InstancedMesh scales cleanly without stretching caps).
 */
function buildBuildingArchetypes(): {
  body: THREE.BufferGeometry[];
  trim: THREE.BufferGeometry[];
  roofLight: THREE.BufferGeometry[];
} {
  const body: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const roofLight: THREE.BufferGeometry[] = [];

  // 0: Stepped Setback Corporate Skyscraper (podium + mid shaft + upper crown + spire)
  {
    const b: THREE.BufferGeometry[] = [
      boxGeo(1.0, 0.22, 1.0, 0, 0.11, 0),
      boxGeo(0.86, 0.48, 0.86, 0, 0.46, 0),
      boxGeo(0.68, 0.3, 0.68, 0, 0.85, 0),
    ];
    const t: THREE.BufferGeometry[] = [
      boxGeo(1.03, 0.018, 1.03, 0, 0.22, 0),
      boxGeo(0.89, 0.018, 0.89, 0, 0.7, 0),
      boxGeo(0.71, 0.02, 0.71, 0, 1.0, 0),
      boxGeo(0.42, 0.06, 0.42, 0, 1.03, 0),
      boxGeo(0.025, 0.14, 0.025, 0, 1.12, 0),
    ];
    const l: THREE.BufferGeometry[] = [boxGeo(0.045, 0.018, 0.045, 0, 1.19, 0)];
    body.push(mergeAll(b));
    trim.push(mergeAll(t));
    roofLight.push(mergeAll(l));
  }

  // 1: Modernist Curtain-Wall Tower with Exterior Structural Fins & Parapet
  {
    const b: THREE.BufferGeometry[] = [boxGeo(0.94, 1.0, 0.94, 0, 0.5, 0)];
    const t: THREE.BufferGeometry[] = [
      boxGeo(1.0, 0.025, 1.0, 0, 0.012, 0),
      boxGeo(1.0, 0.032, 1.0, 0, 0.995, 0),
      boxGeo(0.55, 0.055, 0.55, 0, 1.03, 0),
    ];
    // Corner architectural piers
    for (const sx of [-0.47, 0.47]) {
      for (const sz of [-0.47, 0.47]) {
        t.push(boxGeo(0.075, 1.0, 0.075, sx, 0.5, sz));
      }
    }
    const l: THREE.BufferGeometry[] = [boxGeo(0.98, 0.01, 0.98, 0, 0.975, 0)];
    body.push(mergeAll(b));
    trim.push(mergeAll(t));
    roofLight.push(mergeAll(l));
  }

  // 2: Balcony-Tiered Urban Residential / Hotel Block with Rooftop HVAC & Water Tower
  {
    const b: THREE.BufferGeometry[] = [boxGeo(0.92, 0.98, 0.88, 0, 0.49, 0)];
    const t: THREE.BufferGeometry[] = [
      boxGeo(1.02, 0.025, 0.98, 0, 0.16, 0),
      boxGeo(1.0, 0.015, 0.96, 0, 0.36, 0),
      boxGeo(1.0, 0.015, 0.96, 0, 0.56, 0),
      boxGeo(1.0, 0.015, 0.96, 0, 0.76, 0),
      boxGeo(0.98, 0.03, 0.94, 0, 0.985, 0),
      boxGeo(0.28, 0.07, 0.28, -0.22, 1.02, -0.1),
      boxGeo(0.22, 0.055, 0.34, 0.22, 1.015, 0.14),
    ];
    const l: THREE.BufferGeometry[] = [boxGeo(0.04, 0.016, 0.04, -0.22, 1.06, -0.1)];
    body.push(mergeAll(b));
    trim.push(mergeAll(t));
    roofLight.push(mergeAll(l));
  }

  // 3: Twin-Wing Office Complex with Recessed Central Atrium & Helipad Roof
  {
    const b: THREE.BufferGeometry[] = [
      boxGeo(0.42, 1.0, 0.96, -0.29, 0.5, 0),
      boxGeo(0.42, 1.0, 0.96, 0.29, 0.5, 0),
      boxGeo(0.24, 0.92, 0.74, 0, 0.46, 0),
    ];
    const t: THREE.BufferGeometry[] = [
      boxGeo(1.02, 0.025, 1.0, 0, 0.14, 0),
      boxGeo(0.46, 0.025, 0.99, -0.29, 1.0, 0),
      boxGeo(0.46, 0.025, 0.99, 0.29, 1.0, 0),
      boxGeo(0.68, 0.03, 0.68, 0, 1.02, 0),
    ];
    const l: THREE.BufferGeometry[] = [
      boxGeo(0.04, 0.014, 0.04, -0.45, 1.02, -0.45),
      boxGeo(0.04, 0.014, 0.04, 0.45, 1.02, 0.45),
    ];
    body.push(mergeAll(b));
    trim.push(mergeAll(t));
    roofLight.push(mergeAll(l));
  }

  // 4: Streetwall Commercial Mid-Rise with Illuminated Ground Arcade & Entry Canopy
  {
    const b: THREE.BufferGeometry[] = [
      boxGeo(1.0, 0.24, 1.0, 0, 0.12, 0),
      boxGeo(0.95, 0.76, 0.92, 0, 0.62, 0),
    ];
    const t: THREE.BufferGeometry[] = [
      boxGeo(1.08, 0.03, 1.08, 0, 0.24, 0),
      boxGeo(1.0, 0.035, 0.98, 0, 1.0, 0),
      boxGeo(0.62, 0.06, 0.44, 0, 1.03, 0),
    ];
    const l: THREE.BufferGeometry[] = [boxGeo(1.04, 0.012, 1.04, 0, 0.225, 0)];
    body.push(mergeAll(b));
    trim.push(mergeAll(t));
    roofLight.push(mergeAll(l));
  }

  // 5: Tapered Landmark Supertall (skyline focal point)
  {
    const b: THREE.BufferGeometry[] = [
      boxGeo(1.0, 0.38, 1.0, 0, 0.19, 0),
      boxGeo(0.84, 0.34, 0.84, 0, 0.55, 0),
      boxGeo(0.66, 0.28, 0.66, 0, 0.86, 0),
    ];
    const t: THREE.BufferGeometry[] = [
      boxGeo(0.88, 0.018, 0.88, 0, 0.38, 0),
      boxGeo(0.7, 0.018, 0.7, 0, 0.72, 0),
      boxGeo(0.5, 0.06, 0.5, 0, 1.02, 0),
      boxGeo(0.022, 0.19, 0.022, -0.08, 1.13, 0),
      boxGeo(0.022, 0.14, 0.022, 0.08, 1.1, 0),
    ];
    const l: THREE.BufferGeometry[] = [
      boxGeo(0.04, 0.016, 0.04, -0.08, 1.22, 0),
      boxGeo(0.04, 0.016, 0.04, 0.08, 1.17, 0),
    ];
    body.push(mergeAll(b));
    trim.push(mergeAll(t));
    roofLight.push(mergeAll(l));
  }

  return { body, trim, roofLight };
}

// ── Car Physics State ────────────────────────────────────────────────────────
type CarVisual = {
  seed: VisualRacerSeed;
  model: CarModel;
  /** Base lane center offset in meters. */
  baseLane: number;
  /** Current lateral offset (baseLane + dynamic racing-line apex shift). */
  lane: number;
  laneVel: number;
  /** True longitudinal track coordinate in meters. */
  s: number;
  /** Smoothed forward velocity in m/s. */
  v: number;
  /** Smoothed longitudinal acceleration in m/s^2. */
  accel: number;
  /** Smoothed target progress tracked for velocity prediction. */
  lastTargetS: number;
  targetVel: number;
  /** Accumulated wheel rotation in radians. */
  spin: number;
  /** Sprung chassis suspension states. */
  pitch: number;
  pitchVel: number;
  roll: number;
  rollVel: number;
  heave: number;
  heaveVel: number;
  steer: number;
  slipAngle: number;
  brakeAmount: number;
  squatKick: number;
  gear: number;
  backfire: number;
  lastKeySeen: number;
  /** Cached world coordinates for camera & lighting without GC. */
  worldPos: THREE.Vector3;
  heading: number;
  roadPitch: number;
  roadBank: number;
  curvature: number;
};

type LampNode = {
  s: number;
  x: number;
  y: number;
  z: number;
};

export type RaceRendererOptions = {
  canvas: HTMLCanvasElement;
  racers: VisualRacerSeed[];
  raceDistance?: number;
  biome?: BiomeId;
  getViewState: () => SceneViewState;
  onReady?: () => void;
  onError?: (err: unknown) => void;
  reducedMotion?: boolean;
};

export class RaceRenderer {
  private canvas: HTMLCanvasElement;
  private racers: VisualRacerSeed[];
  private raceDist: number;
  private biome: BiomeConfig;
  private getViewState: () => SceneViewState;
  private reducedMotion: boolean;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private isSoftwareGl = false;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envTarget: THREE.WebGLRenderTarget | null = null;

  private table: TrackTable;
  private cars: CarVisual[] = [];
  private carAssets: CarAssetCache;
  private lamps: LampNode[] = [];
  private meteors: MeteorSystem | null = null;

  // Landmark s-ranges so streetlamps/trees/buildings respect bridge & tunnel clearances
  private bridgeRange: [number, number] | null = null;
  private tunnelRange: [number, number] | null = null;
  private tunnelFactor = 0;

  // Live shader uniforms (updated in place with zero GC)
  private skyUniforms = {
    uTime: { value: 0 },
    uZenith: { value: new THREE.Vector3() },
    uMidSky: { value: new THREE.Vector3() },
    uHorizon: { value: new THREE.Vector3() },
    uGlowA: { value: new THREE.Vector3() },
    uGlowB: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3() },
    uSunColor: { value: new THREE.Vector3() },
    uSunSize: { value: 0.9991 },
    uSunHaloPow: { value: 12.0 },
    uSunHaloStr: { value: 0.34 },
    uCloudDensity: { value: 0.78 },
    uStarStr: { value: 0.55 },
    uNebulaStr: { value: 0.0 },
    uPlanetMode: { value: 0.0 },
  };
  private roadUniforms = {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3() },
    uPlayerForward: { value: new THREE.Vector3(0, 0, -1) },
    uPlayerBrake: { value: 0.45 },
    uSpeed01: { value: 0 },
    uBackfire: { value: 0 },
    uWetness: { value: 1.0 },
  };

  // Subtle camera-space atmospheric weather particles (rain / snow / desert dust / alien spores / stardust)
  private rainLines: THREE.LineSegments | null = null;
  private rainMat: THREE.LineBasicMaterial | null = null;
  private rainPos: Float32Array | null = null;
  private rainSeeds: Float32Array | null = null;
  private rainCount = 0;

  // Dynamic lights anchored to player car
  private keyLight!: THREE.DirectionalLight;
  private keyTarget = new THREE.Object3D();
  private headSpotL!: THREE.SpotLight;
  private headSpotR!: THREE.SpotLight;
  private headTargetL = new THREE.Object3D();
  private headTargetR = new THREE.Object3D();
  private overheadLightA!: THREE.PointLight;
  private overheadLightB!: THREE.PointLight;

  // Sky dome follows camera horizontally so horizon never shifts
  private skyMesh!: THREE.Mesh;

  // Camera state (full 3D damped + longitudinal acceleration lag)
  private cameraMode: CameraMode = "chase";
  private instantFollow = false;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camReady = false;
  private camLag = 0;
  private camLatTrail = 0;
  private camRoll = 0;
  private currentFov = 55;

  // Reusable scratch objects (zero per-frame allocations)
  private scratchSample: TrackSample = {
    s: 0, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: -1, rx: 1, ry: 0, rz: 0,
    heading: 0, curvature: 0, pitch: 0, bank: 0,
  };
  private scratchCamSample: TrackSample = {
    s: 0, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: -1, rx: 1, ry: 0, rz: 0,
    heading: 0, curvature: 0, pitch: 0, bank: 0,
  };
  private scratchTargetPos = new THREE.Vector3();
  private scratchLookPos = new THREE.Vector3();
  private scratchForward = new THREE.Vector3();
  private scratchRight = new THREE.Vector3();

  // Disposal tracking
  private disposables: { dispose(): void }[] = [];
  private rafId = 0;
  private timerId = 0;
  private disposed = false;
  private contextLost = false;
  private lastTime = 0;
  private elapsed = 0;
  private resizeObserver: ResizeObserver | null = null;

  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(options: RaceRendererOptions) {
    this.canvas = options.canvas;
    this.racers = options.racers;
    this.raceDist = Math.max(600, options.raceDistance ?? 180 * METERS_PER_CHAR);
    this.biome = BIOMES[options.biome ?? "neon_city"] ?? BIOMES.neon_city;
    this.getViewState = options.getViewState;
    this.reducedMotion = Boolean(options.reducedMotion);

    // Populate biome sky & road uniforms
    this.skyUniforms.uZenith.value.set(...this.biome.skyZenith);
    this.skyUniforms.uMidSky.value.set(...this.biome.skyMid);
    this.skyUniforms.uHorizon.value.set(...this.biome.skyHorizon);
    this.skyUniforms.uGlowA.value.set(...this.biome.skyGlowA);
    this.skyUniforms.uGlowB.value.set(...this.biome.skyGlowB);
    this.skyUniforms.uSunDir.value.set(...this.biome.sunDir).normalize();
    this.skyUniforms.uSunColor.value.set(...this.biome.sunColor);
    this.skyUniforms.uSunSize.value = this.biome.sunSize;
    this.skyUniforms.uSunHaloPow.value = this.biome.sunHaloPower;
    this.skyUniforms.uSunHaloStr.value = this.biome.sunHaloStrength;
    this.skyUniforms.uCloudDensity.value = this.biome.cloudDensity;
    this.skyUniforms.uStarStr.value = this.biome.starStrength;
    this.skyUniforms.uNebulaStr.value = this.biome.nebulaStrength;
    this.skyUniforms.uPlanetMode.value = this.biome.planetMode;
    this.roadUniforms.uWetness.value = this.biome.roadWetness;

    // Probe WebGL renderer capabilities cleanly
    const probe = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
      stencil: false,
    });
    this.renderer = probe;
    this.isSoftwareGl = detectSoftwareGl(this.renderer.getContext());

    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.biome.exposure;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.biome.bgHex);
    this.scene.fog = new THREE.FogExp2(this.biome.fogHex, this.biome.fogDensity);

    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.25, 960);
    this.camera.rotation.order = "YXZ";

    // Build track spine with elevation & banking
    const sStart = -LEAD_TAIL;
    const sEnd = START_OFFSET + this.raceDist + RUNOUT;
    this.table = buildTrackTable(sStart, sEnd, 1);

    // Compute iconic Need for Speed landmark stretches where supported by the biome
    if (this.biome.hasBridge && this.raceDist >= 420) {
      const b0 = START_OFFSET + Math.round(Math.min(210, this.raceDist * 0.2));
      const bLen = Math.min(180, Math.round(this.raceDist * 0.24));
      this.bridgeRange = [b0, b0 + bLen];
    }
    if (this.biome.hasTunnel && this.raceDist >= 540) {
      const t0 = START_OFFSET + Math.round(this.raceDist * 0.56);
      const tLen = Math.min(168, Math.round(this.raceDist * 0.2));
      this.tunnelRange = [t0, t0 + tLen];
    }

    // Environment reflections & lighting tailored to biome
    this.envTarget = buildBiomeEnvironment(this.renderer, this.biome);
    this.scene.environment = this.envTarget.texture;
    this.buildSkyAndGround();
    this.buildLighting();

    // Build world: highway deck, landmarks, biome scenery, weather, and falling meteors
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.buildExpressway(sStart, sEnd, maxAniso);
    this.buildNeedForSpeedLandmarks(maxAniso);
    if (this.biome.hasStreetlights) {
      this.buildStreetlights(sStart, sEnd);
    }
    this.buildGantriesAndOverpasses(sStart, sEnd);
    if (this.biome.id === "neon_city") {
      this.buildCityscape(sStart, sEnd, maxAniso);
    } else {
      buildBiomeWorldScenery({
        biome: this.biome,
        scene: this.scene,
        sStart,
        sEnd,
        roadHalf: ROAD_HALF,
        sample: (s) => sampleTrackInto(this.table, s, this.scratchSample),
        trackDisposable: (d) => this.trackDisposable(d),
      });
    }
    this.buildMidnightRain();
    this.meteors = new MeteorSystem(this.scene, this.biome, (d) => this.trackDisposable(d), this.reducedMotion);

    // Build Need for Speed widebody cars with grounded suspension rigs
    this.carAssets = new CarAssetCache();
    this.buildCars();

    // Post-processing on real GPUs only (calibrated bloom + NFS Filmic Speed-Grade + ACES OutputPass)
    if (!this.isSoftwareGl) {
      const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
      const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w / 2, h / 2),
        this.biome.bloomStrength,
        0.36,
        this.biome.bloomThreshold,
      );
      this.composer.addPass(this.bloomPass);
      this.gradePass = new ShaderPass(NFS_GRADE_SHADER);
      this.composer.addPass(this.gradePass);
      this.composer.addPass(new OutputPass());
    }

    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
    };
    this.canvas.addEventListener("webglcontextlost", this.onContextLostBound, false);
    this.canvas.addEventListener("webglcontextrestored", this.onContextRestoredBound, false);

    this.resize();
    if (typeof ResizeObserver !== "undefined" && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas.parentElement);
    }

    // Prime initial frame so car & camera start settled on grid
    this.stepFrame(0.016, true);
    options.onReady?.();

    this.lastTime = performance.now();
    this.scheduleNext();
  }

  private isInTunnel(s: number, pad = 0): boolean {
    if (!this.tunnelRange) return false;
    return s >= this.tunnelRange[0] - pad && s <= this.tunnelRange[1] + pad;
  }

  private isOnBridge(s: number, pad = 0): boolean {
    if (!this.bridgeRange) return false;
    return s >= this.bridgeRange[0] - pad && s <= this.bridgeRange[1] + pad;
  }

  private trackDisposable<T extends { dispose(): void }>(d: T): T {
    this.disposables.push(d);
    return d;
  }

  // ── Multi-Biome Celestial Sky Shader (Blazing Sun, Nebulae, Planets & Clouds) ─
  private buildSkyAndGround(): void {
    const skyGeo = this.trackDisposable(new THREE.SphereGeometry(820, 32, 24));
    const skyMat = this.trackDisposable(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: this.skyUniforms,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uZenith;
          uniform vec3 uMidSky;
          uniform vec3 uHorizon;
          uniform vec3 uGlowA;
          uniform vec3 uGlowB;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform float uSunSize;
          uniform float uSunHaloPow;
          uniform float uSunHaloStr;
          uniform float uCloudDensity;
          uniform float uStarStr;
          uniform float uNebulaStr;
          uniform float uPlanetMode;
          varying vec3 vDir;

          float hash2(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
              mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float a = 0.52;
            for (int i = 0; i < 4; i++) {
              v += a * vnoise(p);
              p = p * 2.04 + vec2(17.3, 9.2);
              a *= 0.5;
            }
            return v;
          }

          void main() {
            float y = vDir.y;

            vec3 col = mix(uHorizon, uMidSky, smoothstep(0.0, 0.24, max(y, 0.0)));
            col = mix(col, uZenith, smoothstep(0.2, 0.78, max(y, 0.0)));

            // Subtle horizon atmospheric scattering (keeps distant skyline sharp)
            float hazeBand = exp(-pow((y - 0.025) * 11.5, 2.0));
            vec3 horizonGlow = mix(uGlowA, uGlowB, smoothstep(-0.7, 0.7, vDir.x));
            col += horizonGlow * hazeBand * 0.22;

            // Cosmic nebula clouds & arctic aurora bands
            if (uNebulaStr > 0.01 && y > -0.05) {
              vec2 nebUv = vDir.xz / (abs(y) + 0.35) * 1.45 + vec2(uTime * 0.004, -uTime * 0.003);
              float n1 = fbm(nebUv);
              float n2 = fbm(nebUv * 1.9 + vec2(4.2, -3.1));
              float nebMask = smoothstep(0.36, 0.78, n1 * 0.65 + n2 * 0.45) * smoothstep(-0.02, 0.28, y);
              vec3 nebCol = mix(uGlowA, uGlowB, n2);
              col += nebCol * nebMask * uNebulaStr * 0.68;
            }

            // Crisp deep-space & night starfield
            if (uStarStr > 0.01 && y > 0.03) {
              vec2 grid = floor(vDir.xz / max(0.18, y + 0.08) * 195.0);
              float st = hash2(grid);
              if (st > 0.991) {
                float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + st * 420.0);
                float bright = smoothstep(0.03, 0.32, y) * (0.4 + 0.6 * fract(st * 173.3)) * twinkle;
                col += vec3(0.9, 0.95, 1.0) * bright * uStarStr;
              }
            }

            // Primary Sun / Moon Disc + Intense Atmospheric Corona Halo
            float sunDot = max(dot(vDir, uSunDir), 0.0);
            col += uSunColor * pow(sunDot, uSunHaloPow) * uSunHaloStr;
            col += uSunColor * smoothstep(uSunSize, min(0.99992, uSunSize + 0.0014), sunDot) * 1.85;

            // Celestial Landmark Planets (Orbital Ringed Gas Giant / Blue Earth / Twin Alien Moons)
            if (uPlanetMode > 0.5 && uPlanetMode < 1.5) {
              // Deep Space: Giant Ringed Gas Giant looming ahead-left
              vec3 pDir = normalize(vec3(-0.32, 0.27, -0.91));
              float pDot = dot(vDir, pDir);
              if (pDot > 0.976) {
                float edge = smoothstep(0.976, 0.9795, pDot);
                float bands = 0.5 + 0.5 * sin((vDir.y - pDir.y) * 95.0 + fbm(vDir.xy * 18.0) * 3.0);
                vec3 pCol = mix(vec3(0.45, 0.24, 0.62), vec3(0.92, 0.68, 0.45), bands);
                float shade = smoothstep(-0.18, 0.22, dot(normalize(vDir - pDir), uSunDir));
                col = mix(col, pCol * (0.28 + 0.85 * shade), edge);
              }
              // Diagonal planetary ring arc
              vec3 rel = vDir - pDir;
              float ringDist = length(vec2(rel.x * 0.72 + rel.y * 0.65, (rel.y * 0.72 - rel.x * 0.65) * 4.8));
              if (ringDist > 0.16 && ringDist < 0.34 && pDot < 0.9775) {
                float rAlpha = smoothstep(0.16, 0.19, ringDist) * smoothstep(0.34, 0.29, ringDist) * 0.62;
                col += vec3(0.75, 0.68, 0.95) * rAlpha;
              }
            } else if (uPlanetMode > 1.5 && uPlanetMode < 2.5) {
              // Lunar Crater: Glowing Blue Earth floating above the lunar horizon
              vec3 eDir = normalize(vec3(0.28, 0.29, -0.915));
              float eDot = dot(vDir, eDir);
              if (eDot > 0.985) {
                float edge = smoothstep(0.985, 0.9875, eDot);
                float clouds = fbm((vDir.xy - eDir.xy) * 28.0 + vec2(uTime * 0.01, 0.0));
                vec3 ocean = mix(vec3(0.08, 0.32, 0.78), vec3(0.18, 0.58, 0.42), smoothstep(0.48, 0.62, clouds));
                vec3 earthCol = mix(ocean, vec3(0.95, 0.98, 1.0), smoothstep(0.56, 0.74, clouds));
                float rim = smoothstep(0.992, 0.985, eDot);
                earthCol += vec3(0.35, 0.72, 1.0) * rim * 0.85;
                col = mix(col, earthCol, edge);
              }
            } else if (uPlanetMode > 2.5) {
              // Xeno Planet: Twin Bioluminescent Alien Moons
              vec3 m1 = normalize(vec3(-0.34, 0.32, -0.88));
              float d1 = dot(vDir, m1);
              if (d1 > 0.986) {
                float e1 = smoothstep(0.986, 0.9885, d1);
                float tex = fbm((vDir.xy - m1.xy) * 26.0);
                col = mix(col, mix(vec3(0.14, 0.72, 0.62), vec3(0.75, 1.0, 0.86), tex), e1);
              }
              vec3 m2 = normalize(vec3(-0.18, 0.22, -0.955));
              float d2 = dot(vDir, m2);
              if (d2 > 0.9945) {
                float e2 = smoothstep(0.9945, 0.996, d2);
                col = mix(col, vec3(0.95, 0.42, 0.88), e2);
              }
            }

            // Layered drifting atmospheric clouds (sunlit bright or moonlit dramatic)
            if (uCloudDensity > 0.02 && y > 0.02) {
              vec2 cloudUv = vDir.xz / (y + 0.18) * 1.35 + vec2(uTime * 0.008, -uTime * 0.005);
              float c1 = fbm(cloudUv);
              float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.012, 0.0));
              float density = smoothstep(0.42, 0.82, c1 * 0.72 + c2 * 0.36) * smoothstep(0.02, 0.22, y) * smoothstep(0.92, 0.3, y);
              vec3 cloudBase = mix(uMidSky * 0.7, uHorizon * 0.88, 0.45);
              vec3 cloudRim = uSunColor * pow(sunDot, 7.0) * 0.28;
              vec3 cloudUnderGlow = horizonGlow * exp(-y * 5.0) * 0.16;
              vec3 cloudCol = cloudBase + cloudRim + cloudUnderGlow;
              col = mix(col, cloudCol, density * uCloudDensity * 0.78);
            }

            if (y < 0.0) {
              col = mix(uHorizon * 0.55, uZenith * 0.4, smoothstep(0.0, -0.22, y));
            }
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.frustumCulled = false;
    this.scene.add(this.skyMesh);

    // Wide biome terrain / bay / lunar dust / cosmic void plane beneath highway
    const groundGeo = this.trackDisposable(new THREE.PlaneGeometry(7800, 7800));
    const groundMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: this.biome.groundHex,
        roughness: this.biome.groundRoughness,
        metalness: this.biome.groundMetalness,
        envMapIntensity: this.biome.daylight ? 1.15 : 1.55,
      }),
    );
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -1.6, -this.raceDist * 0.5);
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  // ── Calibrated Biome-Adaptive Lighting Rig (Blazing Sun or Midnight Neon) ─
  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight(
      this.biome.hemiSkyHex,
      this.biome.hemiGroundHex,
      this.biome.hemiIntensity,
    );
    this.scene.add(hemi);

    // Directional Sun / Moon key casting crisp grounded shadows under cars
    this.keyLight = new THREE.DirectionalLight(this.biome.keyHex, this.biome.keyIntensity);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 120;
    const d = 26;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.025;
    this.keyLight.target = this.keyTarget;
    this.scene.add(this.keyLight, this.keyTarget);

    // Biome rim fill (desert orange, arctic ice, alien magenta, midnight amber)
    const rim = new THREE.DirectionalLight(this.biome.rimHex, this.biome.rimIntensity);
    rim.position.set(45, 22, 65);
    this.scene.add(rim);

    // 2 Real player headlights illuminating dark/stormy roads ahead
    this.headSpotL = new THREE.SpotLight(0xe6f1ff, this.biome.headlightIntensity, 62, 0.46, 0.85, 1.65);
    this.headSpotR = new THREE.SpotLight(0xe6f1ff, this.biome.headlightIntensity, 62, 0.46, 0.85, 1.65);
    this.headSpotL.target = this.headTargetL;
    this.headSpotR.target = this.headTargetR;
    this.scene.add(this.headSpotL, this.headSpotR, this.headTargetL, this.headTargetR);

    // 2 Dynamic overhead streetlamp PointLights recycled to nearest poles above player
    this.overheadLightA = new THREE.PointLight(0xffd29a, this.biome.overheadLampIntensity, 36, 1.8);
    this.overheadLightB = new THREE.PointLight(0xffd29a, this.biome.overheadLampIntensity, 36, 1.8);
    this.scene.add(this.overheadLightA, this.overheadLightB);
  }

  // ── Ribbon Geometry Helper Following True 3D Spine (x, y, z, bank) ────────
  private buildProfileRibbon(
    sStart: number,
    sEnd: number,
    step: number,
    profile: [number, number, number][], // [lateralOffset, heightOffset, uCoord]
    vPerMeter: number,
  ): THREE.BufferGeometry {
    const stations = Math.ceil((sEnd - sStart) / step) + 1;
    const cols = profile.length;
    const positions = new Float32Array(stations * cols * 3);
    const uvs = new Float32Array(stations * cols * 2);
    const indices: number[] = [];

    const samp: TrackSample = { ...this.scratchSample };
    for (let i = 0; i < stations; i += 1) {
      const s = Math.min(sEnd, sStart + i * step);
      sampleTrackInto(this.table, s, samp);
      const upX = -samp.ry * Math.cos(samp.heading);
      const upY = Math.cos(samp.bank);
      const upZ = -samp.ry * Math.sin(samp.heading);

      for (let j = 0; j < cols; j += 1) {
        const [lat, h, u] = profile[j];
        const idx = (i * cols + j) * 3;
        positions[idx] = samp.x + samp.rx * lat + upX * h;
        positions[idx + 1] = samp.y + samp.ry * lat + upY * h;
        positions[idx + 2] = samp.z + samp.rz * lat + upZ * h;

        const uvIdx = (i * cols + j) * 2;
        uvs[uvIdx] = u;
        uvs[uvIdx + 1] = (s - sStart) * vPerMeter;
      }

      if (i < stations - 1) {
        for (let j = 0; j < cols - 1; j += 1) {
          const a = i * cols + j;
          const b = i * cols + j + 1;
          const c = (i + 1) * cols + j + 1;
          const d = (i + 1) * cols + j;
          indices.push(a, b, c, a, c, d);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return this.trackDisposable(geo);
  }

  // ── Expressway Road Deck, Curbs, Sculpted Jersey Barriers & Cat's-Eyes ────
  private buildExpressway(sStart: number, sEnd: number, maxAniso: number): void {
    const asphaltPbr = buildAsphaltPbr(maxAniso);
    this.trackDisposable(asphaltPbr.map);
    this.trackDisposable(asphaltPbr.roughnessMap);
    this.trackDisposable(asphaltPbr.normalMap);

    // Wet PBR Asphalt Road Deck (subtle 3cm drainage crown across lanes)
    const roadProfile: [number, number, number][] = [
      [-ROAD_HALF, -0.02, 0.0],
      [-ROAD_HALF * 0.5, 0.015, 0.25],
      [0, 0.025, 0.5],
      [ROAD_HALF * 0.5, 0.015, 0.75],
      [ROAD_HALF, -0.02, 1.0],
    ];
    const roadGeo = this.buildProfileRibbon(sStart, sEnd, SEGMENT_LEN, roadProfile, 1 / 16);
    const roadMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: this.biome.roadTintHex,
        map: asphaltPbr.map,
        roughnessMap: asphaltPbr.roughnessMap,
        normalMap: asphaltPbr.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 1.0,
        metalness: 0.16 * this.biome.roadWetness,
        envMapIntensity: 0.75 + 1.2 * this.biome.roadWetness,
      }),
    );
    // Custom GLSL Wet-Road Fresnel Puddle Reflections, Rain Ripples & Live Taillight Mirror
    roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.roadUniforms.uTime;
      shader.uniforms.uPlayerPos = this.roadUniforms.uPlayerPos;
      shader.uniforms.uPlayerForward = this.roadUniforms.uPlayerForward;
      shader.uniforms.uPlayerBrake = this.roadUniforms.uPlayerBrake;
      shader.uniforms.uSpeed01 = this.roadUniforms.uSpeed01;
      shader.uniforms.uBackfire = this.roadUniforms.uBackfire;
      shader.uniforms.uWetness = this.roadUniforms.uWetness;

      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vWorldPos;
          varying vec2 vRoadUv;`,
        )
        .replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vRoadUv = uv;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform float uTime;
          uniform vec3 uPlayerPos;
          uniform vec3 uPlayerForward;
          uniform float uPlayerBrake;
          uniform float uSpeed01;
          uniform float uBackfire;
          uniform float uWetness;
          varying vec3 vWorldPos;
          varying vec2 vRoadUv;`,
        )
        .replace(
          "#include <opaque_fragment>",
          `
          // Physically plausible wet tarmac Fresnel reflections modulated by biome wetness & real puddle roughness
          float wetness = smoothstep(0.68, 0.14, roughnessFactor) * uWetness;
          vec3 viewDirW = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - clamp(viewDirW.y, 0.0, 1.0), 3.1);

          // Subtle animated raindrop micro-ripples on glassy rainwater puddles
          float ripA = sin(vWorldPos.x * 5.8 + uTime * 4.2) * cos(vWorldPos.z * 5.4 - uTime * 3.7);
          float ripB = sin((vWorldPos.x - vWorldPos.z) * 9.5 + uTime * 6.1);
          float ripple = 0.86 + 0.14 * (ripA * 0.6 + ripB * 0.4);

          // Shimmering skyline & streetlamp reflection ribbons along wet highway shoulders & puddles
          float edgeMask = smoothstep(0.08, 0.44, abs(vRoadUv.x - 0.5));
          float lampWave = 0.5 + 0.5 * sin(vRoadUv.y * 1.45);
          vec3 skyReflCol = mix(
            vec3(0.24, 0.34, 0.55),
            mix(vec3(0.65, 0.42, 0.24), vec3(0.42, 0.18, 0.34), smoothstep(0.35, 0.85, fract(vRoadUv.y * 0.09))),
            edgeMask * (0.55 + 0.45 * lampWave)
          );
          outgoingLight += skyReflCol * wetness * fresnel * ripple * 0.46;

          // Live crimson taillight, brake-light & gear-shift backfire mirror reflection on wet road behind player
          vec2 relXZ = vWorldPos.xz - uPlayerPos.xz;
          vec2 fwdXZ = normalize(uPlayerForward.xz + vec2(0.00001));
          vec2 rightXZ = vec2(-fwdXZ.y, fwdXZ.x);
          float along = dot(relXZ, fwdXZ);
          float across = dot(relXZ, rightXZ);
          float behindMask = smoothstep(-0.9, -2.1, along) * exp(-max(0.0, -along - 2.0) * 0.22);
          float tailL = exp(-pow((across + 0.78) * 1.65, 2.0));
          float tailR = exp(-pow((across - 0.78) * 1.65, 2.0));
          float tailStrength = (0.38 + uPlayerBrake * 0.85) * behindMask * (tailL + tailR);
          vec3 tailRefl = vec3(1.15, 0.07, 0.12) * tailStrength * (0.24 + 0.76 * wetness) * (0.35 + 0.65 * fresnel) * ripple * (0.35 + 0.65 * uWetness);

          // Exhaust shift-backfire hot amber-blue tarmac flash right behind tailpipes
          float bfMask = smoothstep(-1.4, -2.3, along) * exp(-max(0.0, -along - 2.3) * 0.55) * exp(-across * across * 1.4);
          vec3 bfRefl = vec3(0.95, 0.55, 1.2) * uBackfire * bfMask * (0.3 + 0.7 * wetness);

          outgoingLight += tailRefl + bfRefl;
          #include <opaque_fragment>`,
        );
    };
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.scene.add(roadMesh);

    // Concrete textures for sculpted Jersey barriers, curbs, and deck fascia
    const concretePbr = buildConcreteTexture(maxAniso);
    this.trackDisposable(concretePbr.map);
    this.trackDisposable(concretePbr.roughnessMap);
    const concreteMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: this.biome.barrierHex,
        map: concretePbr.map,
        roughnessMap: concretePbr.roughnessMap,
        roughness: 0.92,
        metalness: 0.06,
        envMapIntensity: 0.75,
      }),
    );

    const railMetalMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0x8f9aa8,
        metalness: 0.86,
        roughness: 0.28,
        envMapIntensity: 1.4,
      }),
    );

    // Sculpted New-Jersey Profile Concrete Barriers + Galvanized Steel Crash Rails
    for (const side of [-1, 1] as const) {
      const inner = side * ROAD_HALF;
      const sgn = side;
      // Authentic sloped Jersey concrete profile + viaduct side skirt
      const jerseyProfile: [number, number, number][] =
        side === 1
          ? [
              [inner, -0.04, 0.0],
              [inner + sgn * 0.08, 0.14, 0.12],
              [inner + sgn * 0.26, 0.34, 0.28],
              [inner + sgn * 0.34, 0.92, 0.62],
              [inner + sgn * 0.62, 0.92, 0.78],
              [inner + sgn * 0.72, 0.18, 0.94],
              [inner + sgn * 0.72, -1.7, 1.0],
            ]
          : [
              [inner + sgn * 0.72, -1.7, 1.0],
              [inner + sgn * 0.72, 0.18, 0.94],
              [inner + sgn * 0.62, 0.92, 0.78],
              [inner + sgn * 0.34, 0.92, 0.62],
              [inner + sgn * 0.26, 0.34, 0.28],
              [inner + sgn * 0.08, 0.14, 0.12],
              [inner, -0.04, 0.0],
            ];
      const barrierGeo = this.buildProfileRibbon(sStart, sEnd, SEGMENT_LEN, jerseyProfile, 1 / 8);
      const barrierMesh = new THREE.Mesh(barrierGeo, concreteMat);
      barrierMesh.receiveShadow = true;
      barrierMesh.castShadow = !this.isSoftwareGl;
      this.scene.add(barrierMesh);

      // Galvanized steel upper safety rail along barrier top
      const railLat = side * (ROAD_HALF + 0.48);
      const railProfile: [number, number, number][] =
        side === 1
          ? [
              [railLat - 0.05, 1.15, 0],
              [railLat - 0.05, 1.24, 0.35],
              [railLat + 0.05, 1.24, 0.65],
              [railLat + 0.05, 1.15, 1],
            ]
          : [
              [railLat + 0.05, 1.15, 1],
              [railLat + 0.05, 1.24, 0.65],
              [railLat - 0.05, 1.24, 0.35],
              [railLat - 0.05, 1.15, 0],
            ];
      const railGeo = this.buildProfileRibbon(sStart, sEnd, SEGMENT_LEN * 2, railProfile, 1 / 6);
      this.scene.add(new THREE.Mesh(railGeo, railMetalMat));
    }

    // Wet Paved Sidewalks outside the barriers
    const sidewalkPbr = buildSidewalkTexture(maxAniso);
    this.trackDisposable(sidewalkPbr.map);
    this.trackDisposable(sidewalkPbr.roughnessMap);
    const sidewalkMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: this.biome.sidewalkHex,
        map: sidewalkPbr.map,
        roughnessMap: sidewalkPbr.roughnessMap,
        roughness: 0.85,
        metalness: 0.1,
        envMapIntensity: 1.1,
      }),
    );

    for (const side of [-1, 1] as const) {
      const swIn = side * (ROAD_HALF + 0.72);
      const swOut = side * (ROAD_HALF + 0.72 + SIDEWALK_WIDTH);
      const swProfile: [number, number, number][] =
        side === 1
          ? [
              [swIn, 0.18, 0],
              [swOut, 0.18, 1],
              [swOut, -1.7, 1.3],
            ]
          : [
              [swOut, -1.7, 1.3],
              [swOut, 0.18, 1],
              [swIn, 0.18, 0],
            ];
      const swGeo = this.buildProfileRibbon(sStart, sEnd, SEGMENT_LEN * 2, swProfile, 1 / 6);
      const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
      swMesh.receiveShadow = true;
      this.scene.add(swMesh);
    }

    // Start & Finish Checkered Asphalt Strips
    const checkTex = this.trackDisposable(buildCheckeredTexture(16, 4));
    const checkMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        map: checkTex,
        roughness: 0.42,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const stripGeo = this.trackDisposable(new THREE.PlaneGeometry(ROAD_WIDTH - 1.6, 3.2));
    stripGeo.rotateX(-Math.PI / 2);
    const samp: TrackSample = { ...this.scratchSample };
    for (const lineS of [START_OFFSET, START_OFFSET + this.raceDist]) {
      sampleTrackInto(this.table, lineS, samp);
      const strip = new THREE.Mesh(stripGeo, checkMat);
      strip.position.set(samp.x, samp.y + 0.04, samp.z);
      strip.rotation.order = "YXZ";
      strip.rotation.set(samp.pitch, -samp.heading, samp.bank);
      this.scene.add(strip);
    }

    // Raised Reflective Cat's-Eye Road Studs + Barrier Retro-Reflectors (InstancedMesh)
    this.buildRoadStudsAndPosts(sStart, sEnd, railMetalMat);
  }

  private buildRoadStudsAndPosts(sStart: number, sEnd: number, metalMat: THREE.Material): void {
    const studStep = 14;
    const countPerLine = Math.floor((sEnd - sStart) / studStep);
    const whiteStudGeo = this.trackDisposable(new THREE.BoxGeometry(0.14, 0.032, 0.22));
    const whiteStudMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xdbe6f6,
        emissive: new THREE.Color(0xc2dcff),
        emissiveIntensity: 1.55,
        roughness: 0.2,
      }),
    );
    const amberStudMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: this.biome.studAccentHex,
        emissive: new THREE.Color(this.biome.studAccentHex),
        emissiveIntensity: 1.85,
        roughness: 0.2,
      }),
    );

    const whiteStuds = new THREE.InstancedMesh(whiteStudGeo, whiteStudMat, countPerLine * 2);
    const amberStuds = new THREE.InstancedMesh(whiteStudGeo, amberStudMat, countPerLine * 3);

    // Barrier top-rail stanchion posts
    const postStep = 10;
    const postRows = Math.floor((sEnd - sStart) / postStep);
    const postGeo = this.trackDisposable(new THREE.BoxGeometry(0.075, 0.34, 0.075));
    const posts = new THREE.InstancedMesh(postGeo, metalMat, postRows * 2);

    const dummy = new THREE.Object3D();
    dummy.rotation.order = "YXZ";
    const samp: TrackSample = { ...this.scratchSample };

    let wi = 0;
    let ai = 0;
    for (let i = 0; i < countPerLine; i += 1) {
      const s = sStart + i * studStep;
      sampleTrackInto(this.table, s, samp);
      dummy.rotation.set(samp.pitch, -samp.heading, samp.bank);

      // White lane-divider studs
      for (const lat of [-ROAD_WIDTH * 0.225, ROAD_WIDTH * 0.225]) {
        dummy.position.set(samp.x + samp.rx * lat, samp.y + samp.ry * lat + 0.025, samp.z + samp.rz * lat);
        dummy.updateMatrix();
        whiteStuds.setMatrixAt(wi++, dummy.matrix);
      }

      // Center amber cat's-eyes + side barrier safety reflectors
      dummy.position.set(samp.x, samp.y + 0.035, samp.z);
      dummy.updateMatrix();
      amberStuds.setMatrixAt(ai++, dummy.matrix);

      for (const side of [-1, 1]) {
        const bLat = side * (ROAD_HALF + 0.31);
        dummy.position.set(samp.x + samp.rx * bLat, samp.y + samp.ry * bLat + 0.72, samp.z + samp.rz * bLat);
        dummy.updateMatrix();
        amberStuds.setMatrixAt(ai++, dummy.matrix);
      }
    }
    whiteStuds.count = wi;
    amberStuds.count = ai;
    whiteStuds.instanceMatrix.needsUpdate = true;
    amberStuds.instanceMatrix.needsUpdate = true;
    this.scene.add(whiteStuds, amberStuds);

    let pi = 0;
    for (let i = 0; i < postRows; i += 1) {
      const s = sStart + i * postStep;
      sampleTrackInto(this.table, s, samp);
      dummy.rotation.set(samp.pitch, -samp.heading, samp.bank);
      for (const side of [-1, 1]) {
        const lat = side * (ROAD_HALF + 0.48);
        dummy.position.set(samp.x + samp.rx * lat, samp.y + samp.ry * lat + 1.04, samp.z + samp.rz * lat);
        dummy.updateMatrix();
        posts.setMatrixAt(pi++, dummy.matrix);
      }
    }
    posts.count = pi;
    posts.instanceMatrix.needsUpdate = true;
    this.scene.add(posts);
  }

  // ── Iconic Need for Speed Landmarks: Cable-Stayed Bridge, Tiled Tunnel & Chevrons ──
  private buildNeedForSpeedLandmarks(maxAniso: number): void {
    const samp: TrackSample = { ...this.scratchSample };

    // 1. Cable-Stayed Bay Suspension Bridge (twin 44m illuminated steel pylons + stay cables)
    if (this.bridgeRange) {
      const [bStart, bEnd] = this.bridgeRange;
      const towerSList = [bStart + (bEnd - bStart) * 0.28, bStart + (bEnd - bStart) * 0.72];

      const pylonMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          color: 0x3b4454,
          metalness: 0.82,
          roughness: 0.34,
          envMapIntensity: 1.35,
        }),
      );
      const cableMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          color: 0xa4b4cc,
          metalness: 0.88,
          roughness: 0.25,
          envMapIntensity: 1.4,
        }),
      );
      const pylonAccentMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          color: 0xffe4b8,
          emissive: new THREE.Color(0xffb866),
          emissiveIntensity: 2.3,
          roughness: 0.2,
        }),
      );
      const beaconMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          color: 0xff3b52,
          emissive: new THREE.Color(0xff2542),
          emissiveIntensity: 3.2,
        }),
      );

      // Build A-frame steel pylon geometry straddling the highway
      const pylonLat = ROAD_HALF + 2.6;
      const pylonH = 44;
      const pylonParts: THREE.BufferGeometry[] = [
        // Twin leaning main legs
        boxGeo(1.65, pylonH, 1.9, -pylonLat + 0.9, pylonH * 0.5 - 2, 0, 0, 0, -0.055),
        boxGeo(1.65, pylonH, 1.9, pylonLat - 0.9, pylonH * 0.5 - 2, 0, 0, 0, 0.055),
        // Upper & lower cross portals
        boxGeo(pylonLat * 2 - 2.6, 1.8, 1.65, 0, 18.5, 0),
        boxGeo(pylonLat * 2 - 4.4, 2.2, 1.85, 0, 34.5, 0),
        boxGeo(pylonLat * 2 - 5.2, 1.2, 1.5, 0, 41.2, 0),
        // Deep foundation piers down into the midnight bay
        boxGeo(2.8, 8.5, 4.2, -pylonLat - 0.2, -4.0, 0),
        boxGeo(2.8, 8.5, 4.2, pylonLat + 0.2, -4.0, 0),
      ];
      const pylonGeo = this.trackDisposable(mergeAll(pylonParts));

      const accentParts: THREE.BufferGeometry[] = [
        boxGeo(0.24, pylonH - 6, 0.24, -pylonLat + 1.55, pylonH * 0.5, 0.98, 0, 0, -0.055),
        boxGeo(0.24, pylonH - 6, 0.24, pylonLat - 1.55, pylonH * 0.5, 0.98, 0, 0, 0.055),
        boxGeo(pylonLat * 2 - 4.8, 0.28, 0.28, 0, 34.5, 0.98),
      ];
      const accentGeo = this.trackDisposable(mergeAll(accentParts));

      const beaconGeo = this.trackDisposable(new THREE.BoxGeometry(0.55, 0.55, 0.55));

      // Fan of diagonal suspension stay cables (built in tower local space along Z)
      const cableParts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1] as const) {
        const anchorX = side * (pylonLat - 1.7);
        const deckX = side * (ROAD_HALF + 0.8);
        for (const dirZ of [-1, 1] as const) {
          for (let c = 0; c < 6; c += 1) {
            const topY = 23 + c * 3.1;
            const deckZ = dirZ * (10 + c * 7.8);
            const dx = deckX - anchorX;
            const dy = 1.2 - topY;
            const dz = deckZ;
            const len = Math.hypot(dx, dy, dz);
            const cyl = new THREE.CylinderGeometry(0.065, 0.065, len, 5);
            const midX = (anchorX + deckX) * 0.5;
            const midY = (topY + 1.2) * 0.5;
            const midZ = deckZ * 0.5;
            const quat = new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              new THREE.Vector3(dx, dy, dz).normalize(),
            );
            const mat4 = new THREE.Matrix4().compose(
              new THREE.Vector3(midX, midY, midZ),
              quat,
              new THREE.Vector3(1, 1, 1),
            );
            cyl.applyMatrix4(mat4);
            cableParts.push(cyl);
          }
        }
      }
      const cableGeo = this.trackDisposable(mergeAll(cableParts));

      for (const ts of towerSList) {
        sampleTrackInto(this.table, ts, samp);
        const towerGrp = new THREE.Group();
        towerGrp.position.set(samp.x, samp.y, samp.z);
        towerGrp.rotation.order = "YXZ";
        towerGrp.rotation.set(0, -samp.heading, 0);

        towerGrp.add(new THREE.Mesh(pylonGeo, pylonMat));
        towerGrp.add(new THREE.Mesh(accentGeo, pylonAccentMat));
        towerGrp.add(new THREE.Mesh(cableGeo, cableMat));

        for (const sx of [-(pylonLat - 2.2), pylonLat - 2.2]) {
          const b = new THREE.Mesh(beaconGeo, beaconMat);
          b.position.set(sx, pylonH - 1.5, 0);
          towerGrp.add(b);
        }
        this.scene.add(towerGrp);
      }

      // Continuous ice-blue architectural bridge railing light strip along the suspension span
      const railGlowMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          color: 0xd8f3ff,
          emissive: new THREE.Color(0x38d2ff),
          emissiveIntensity: 1.9,
          roughness: 0.2,
        }),
      );
      for (const side of [-1, 1] as const) {
        const rx = side * (ROAD_HALF + 0.52);
        const stripProf: [number, number, number][] =
          side === 1
            ? [
                [rx - 0.04, 1.3, 0],
                [rx - 0.04, 1.42, 1],
              ]
            : [
                [rx + 0.04, 1.42, 1],
                [rx + 0.04, 1.3, 0],
              ];
        const stripGeo = this.buildProfileRibbon(bStart, bEnd, SEGMENT_LEN * 2, stripProf, 1 / 10);
        this.scene.add(new THREE.Mesh(stripGeo, railGlowMat));
      }
    }

    // 2. Tiled Coastal Expressway Tunnel with Rhythmic Overhead Linear LEDs
    if (this.tunnelRange) {
      const [tStart, tEnd] = this.tunnelRange;
      const tilePbr = buildTunnelTileTexture(maxAniso);
      this.trackDisposable(tilePbr.map);
      this.trackDisposable(tilePbr.roughnessMap);

      const tunnelWallMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          map: tilePbr.map,
          roughnessMap: tilePbr.roughnessMap,
          roughness: 0.72,
          metalness: 0.14,
          envMapIntensity: 1.15,
          side: THREE.DoubleSide,
        }),
      );
      const tunnelRoofMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          color: 0x1a1f28,
          roughness: 0.88,
          metalness: 0.12,
          side: THREE.DoubleSide,
        }),
      );

      // Inner tunnel walls + chamfered ceiling arch following exact 3D track curve & bank
      const wallLat = ROAD_HALF + 0.78;
      const innerShellProfile: [number, number, number][] = [
        [-wallLat, -0.2, 0.0],
        [-wallLat, 5.4, 0.35],
        [-wallLat + 2.4, 7.6, 0.52],
        [wallLat - 2.4, 7.6, 0.68],
        [wallLat, 5.4, 0.85],
        [wallLat, -0.2, 1.0],
      ];
      const innerGeo = this.buildProfileRibbon(tStart, tEnd, SEGMENT_LEN, innerShellProfile, 1 / 8);
      this.scene.add(new THREE.Mesh(innerGeo, tunnelWallMat));

      // Outer concrete tunnel carapace so tunnel looks solid from the exterior approach
      const outerLat = ROAD_HALF + 2.2;
      const outerProfile: [number, number, number][] = [
        [outerLat, -1.6, 0.0],
        [outerLat, 8.8, 0.3],
        [-outerLat, 8.8, 0.7],
        [-outerLat, -1.6, 1.0],
      ];
      const outerGeo = this.buildProfileRibbon(tStart, tEnd, SEGMENT_LEN * 2, outerProfile, 1 / 12);
      this.scene.add(new THREE.Mesh(outerGeo, tunnelRoofMat));

      // Rhythmic bright overhead linear LED ceiling bays + green emergency exit markers
      const ledSpacing = 12;
      const ledRows = Math.floor((tEnd - tStart) / ledSpacing);
      const ledGeo = this.trackDisposable(new THREE.BoxGeometry(0.45, 0.14, 5.4));
      const ledMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          color: 0xf4faff,
          emissive: new THREE.Color(0xd8ecff),
          emissiveIntensity: 3.4,
          roughness: 0.12,
        }),
      );
      const exitGeo = this.trackDisposable(new THREE.BoxGeometry(0.08, 0.52, 0.95));
      const exitMat = this.trackDisposable(
        new THREE.MeshStandardMaterial({
          color: 0x3eff8a,
          emissive: new THREE.Color(0x18e06c),
          emissiveIntensity: 2.2,
        }),
      );

      const ledInst = new THREE.InstancedMesh(ledGeo, ledMat, Math.max(1, ledRows * 2));
      const exitInst = new THREE.InstancedMesh(exitGeo, exitMat, Math.max(1, Math.ceil(ledRows / 3) * 2));
      const dummy = new THREE.Object3D();
      dummy.rotation.order = "YXZ";
      let li = 0;
      let ei = 0;

      for (let i = 0; i < ledRows; i += 1) {
        const s = tStart + 6 + i * ledSpacing;
        sampleTrackInto(this.table, s, samp);
        dummy.rotation.set(samp.pitch, -samp.heading, samp.bank);

        for (const lat of [-4.8, 4.8]) {
          dummy.position.set(samp.x + samp.rx * lat, samp.y + samp.ry * lat + 7.45, samp.z + samp.rz * lat);
          dummy.updateMatrix();
          ledInst.setMatrixAt(li++, dummy.matrix);
        }
        // Record tunnel ceiling lights for dynamic PointLight sweep
        this.lamps.push({ s, x: samp.x, y: samp.y + 7.0, z: samp.z });

        if (i % 3 === 1) {
          for (const side of [-1, 1] as const) {
            const lat = side * (wallLat - 0.12);
            dummy.position.set(samp.x + samp.rx * lat, samp.y + samp.ry * lat + 2.4, samp.z + samp.rz * lat);
            dummy.updateMatrix();
            exitInst.setMatrixAt(ei++, dummy.matrix);
          }
        }
      }
      ledInst.count = li;
      exitInst.count = ei;
      ledInst.instanceMatrix.needsUpdate = true;
      exitInst.instanceMatrix.needsUpdate = true;
      this.scene.add(ledInst, exitInst);
    }

    // 3. Reflective Corner Chevron Warning Boards on Sweeping Bends
    this.buildCornerChevrons();
  }

  private buildCornerChevrons(): void {
    const chevTex = this.trackDisposable(buildChevronTexture());
    const chevMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        map: chevTex,
        emissiveMap: chevTex,
        emissive: new THREE.Color(0xffc95c),
        emissiveIntensity: 0.72,
        roughness: 0.28,
        metalness: 0.25,
      }),
    );
    const boardGeo = this.trackDisposable(new THREE.BoxGeometry(0.88, 0.88, 0.08));
    const samp: TrackSample = { ...this.scratchSample };

    const placements: { x: number; y: number; z: number; rotY: number; flipX: number }[] = [];
    for (let s = START_OFFSET + 45; s < START_OFFSET + this.raceDist + 60; s += 16) {
      if (this.isInTunnel(s, 4)) continue;
      sampleTrackInto(this.table, s, samp);
      if (Math.abs(samp.curvature) < 0.00072) continue;
      // Outer side of turn: curvature > 0 turns right, so outer barrier is on the left (-1)
      const outerSide = samp.curvature > 0 ? -1 : 1;
      const lat = outerSide * (ROAD_HALF + 0.48);
      placements.push({
        x: samp.x + samp.rx * lat,
        y: samp.y + samp.ry * lat + 1.56,
        z: samp.z + samp.rz * lat,
        rotY: -samp.heading + outerSide * 0.28,
        flipX: outerSide < 0 ? 1 : -1,
      });
    }
    if (placements.length === 0) return;

    const inst = new THREE.InstancedMesh(boardGeo, chevMat, placements.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.set(p.flipX, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.scene.add(inst);
  }

  // ── Arched Cobra-Head Expressway Streetlights + Subtle Wet Road Reflections ─
  private buildStreetlights(sStart: number, sEnd: number): void {
    const spacing = 36;
    const count = Math.floor((sEnd - sStart) / spacing);

    // Composite tapered pole + swept davit arm + cobra luminaire housing
    const poleParts: THREE.BufferGeometry[] = [];
    const mast = new THREE.CylinderGeometry(0.09, 0.16, 10.6, 10);
    mast.translate(0, 5.3, 0);
    poleParts.push(mast);
    // Base flange plate
    poleParts.push(boxGeo(0.46, 0.22, 0.46, 0, 0.11, 0));
    // Swept cantilevered davit arm extending inward (-X in local coords)
    const arm1 = boxGeo(1.75, 0.13, 0.14, -0.78, 10.75, 0, 0, 0, -0.18);
    const arm2 = boxGeo(2.05, 0.12, 0.14, -2.55, 11.05, 0, 0, 0, -0.04);
    const head = boxGeo(1.15, 0.18, 0.42, -3.55, 11.08, 0);
    poleParts.push(arm1, arm2, head);
    const poleGeo = this.trackDisposable(mergeAll(poleParts));

    const poleMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0x5c6675,
        metalness: 0.82,
        roughness: 0.34,
        envMapIntensity: 1.25,
      }),
    );

    const bulbGeo = this.trackDisposable(new THREE.BoxGeometry(0.88, 0.06, 0.3));
    const bulbMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xfff0d6,
        emissive: new THREE.Color(0xffd59c),
        emissiveIntensity: 3.4,
        roughness: 0.1,
      }),
    );

    // Subtle elongated wet reflection streak aligned with the road under each lamp
    const reflTex = this.trackDisposable(buildWetReflectionStreakTexture());
    const reflGeo = this.trackDisposable(new THREE.PlaneGeometry(3.4, 18));
    reflGeo.rotateX(-Math.PI / 2);
    const reflMat = this.trackDisposable(
      new THREE.MeshBasicMaterial({
        map: reflTex,
        color: 0xffd5a2,
        transparent: true,
        opacity: 0.11,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );

    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, count * 2);
    const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, count * 2);
    const reflInst = new THREE.InstancedMesh(reflGeo, reflMat, count * 2);

    const dummy = new THREE.Object3D();
    dummy.rotation.order = "YXZ";
    const samp: TrackSample = { ...this.scratchSample };

    let idx = 0;
    for (let i = 0; i < count; i += 1) {
      const s = sStart + i * spacing;
      // Keep highway poles cleanly outside the enclosed expressway tunnel
      if (this.isInTunnel(s, 10)) continue;
      sampleTrackInto(this.table, s, samp);
      for (const side of [-1, 1] as const) {
        const baseLat = side * (ROAD_HALF + 0.95);
        const bx = samp.x + samp.rx * baseLat;
        const by = samp.y + samp.ry * baseLat;
        const bz = samp.z + samp.rz * baseLat;

        // Pole faces inward toward road center
        dummy.position.set(bx, by, bz);
        dummy.rotation.set(0, -samp.heading + (side === 1 ? 0 : Math.PI), 0);
        dummy.updateMatrix();
        poleInst.setMatrixAt(idx, dummy.matrix);

        // Luminaire bulb offset inward by 3.55m
        const lampLat = baseLat - side * 3.55;
        const lx = samp.x + samp.rx * lampLat;
        const ly = samp.y + samp.ry * lampLat + 10.98;
        const lz = samp.z + samp.rz * lampLat;
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, -samp.heading, 0);
        dummy.updateMatrix();
        bulbInst.setMatrixAt(idx, dummy.matrix);

        // Record luminaire world coords for dynamic overhead PointLight recycling
        if (side === 1 || i % 2 === 1) {
          this.lamps.push({ s, x: lx, y: ly - 0.6, z: lz });
        }

        // Subtle wet specular reflection on asphalt below lamp
        const rLat = side * (ROAD_HALF - 2.6);
        dummy.position.set(samp.x + samp.rx * rLat, samp.y + samp.ry * rLat + 0.035, samp.z + samp.rz * rLat);
        dummy.rotation.set(samp.pitch, -samp.heading, samp.bank);
        dummy.updateMatrix();
        reflInst.setMatrixAt(idx, dummy.matrix);

        idx += 1;
      }
    }
    poleInst.count = idx;
    bulbInst.count = idx;
    reflInst.count = idx;
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    reflInst.instanceMatrix.needsUpdate = true;
    this.scene.add(poleInst, bulbInst, reflInst);
  }

  // ── Authentic Steel-Truss Highway Gantries & Architectural Overpasses ─────
  private buildGantriesAndOverpasses(sStart: number, sEnd: number): void {
    const steelMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0x3b4452,
        metalness: 0.78,
        roughness: 0.38,
        envMapIntensity: 1.2,
      }),
    );
    const concreteMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0x3c424d,
        roughness: 0.9,
        metalness: 0.06,
      }),
    );

    const signSpecs: { route: string; title: string; sub: string; theme: "green" | "blue" }[] = [
      { route: "C1", title: "BAYSHORE EXPWY", sub: "WESTBOUND  ·  INNER LOOP", theme: "green" },
      { route: "W4", title: "HARBOR TUNNEL", sub: "AIRPORT  ·  1.2 KM AHEAD", theme: "blue" },
      { route: "E2", title: "MIDTOWN VIADUCT", sub: "FINANCIAL DIST  ·  EXIT 14", theme: "green" },
      { route: "C2", title: "WATERFRONT LOOP", sub: "PORT BRIDGE  ·  KEEP CENTER", theme: "blue" },
    ];

    const samp: TrackSample = { ...this.scratchSample };

    // Build start & finish architectural overhead gantries (+ highway exit signs in neon_city)
    const gantryPositions: { s: number; kind: "start" | "finish" | "sign"; signIdx: number }[] = [
      { s: START_OFFSET, kind: "start", signIdx: 0 },
      { s: START_OFFSET + this.raceDist, kind: "finish", signIdx: 0 },
    ];
    if (this.biome.id === "neon_city") {
      let signCounter = 0;
      for (let s = START_OFFSET + 230; s < START_OFFSET + this.raceDist - 180; s += 280) {
        gantryPositions.push({ s, kind: "sign", signIdx: signCounter % signSpecs.length });
        signCounter += 1;
      }
    }

    const span = ROAD_WIDTH + 3.2;
    const h = 8.8;
    const trussParts: THREE.BufferGeometry[] = [
      boxGeo(0.55, h, 0.55, -span / 2, h / 2, 0),
      boxGeo(0.55, h, 0.55, span / 2, h / 2, 0),
      boxGeo(span + 0.6, 0.24, 0.24, 0, h - 0.1, -0.35),
      boxGeo(span + 0.6, 0.24, 0.24, 0, h - 0.1, 0.35),
      boxGeo(span + 0.6, 0.24, 0.24, 0, h - 1.35, -0.35),
      boxGeo(span + 0.6, 0.24, 0.24, 0, h - 1.35, 0.35),
    ];
    for (let x = -span / 2 + 1.2; x <= span / 2 - 1.2; x += 2.2) {
      trussParts.push(boxGeo(0.11, 1.25, 0.11, x, h - 0.72, -0.35));
      trussParts.push(boxGeo(0.11, 1.25, 0.11, x, h - 0.72, 0.35));
      trussParts.push(boxGeo(0.1, 1.65, 0.1, x + 0.6, h - 0.72, -0.35, 0, 0, 0.65));
    }
    const trussGeo = this.trackDisposable(mergeAll(trussParts));

    const signTextures = signSpecs.map((sp) =>
      this.trackDisposable(buildHighwaySignTexture(sp.route, sp.title, sp.sub, sp.theme)),
    );
    const checkBannerTex = this.trackDisposable(buildCheckeredTexture(20, 4));

    const signBoardGeo = this.trackDisposable(new THREE.BoxGeometry(11.6, 2.75, 0.18));
    const bannerGeo = this.trackDisposable(new THREE.BoxGeometry(13.5, 1.65, 0.22));
    const ledStripGeo = this.trackDisposable(new THREE.BoxGeometry(11.4, 0.08, 0.12));
    const lampMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xf4f8ff,
        emissive: new THREE.Color(0xdbe8ff),
        emissiveIntensity: 2.2,
      }),
    );

    for (const g of gantryPositions) {
      sampleTrackInto(this.table, g.s, samp);
      const grp = new THREE.Group();
      grp.position.set(samp.x, samp.y, samp.z);
      grp.rotation.order = "YXZ";
      grp.rotation.set(0, -samp.heading, 0);

      grp.add(new THREE.Mesh(trussGeo, steelMat));

      if (g.kind === "sign") {
        const sMat = this.trackDisposable(
          new THREE.MeshStandardMaterial({
            map: signTextures[g.signIdx],
            roughness: 0.35,
            metalness: 0.18,
            emissiveMap: signTextures[g.signIdx],
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: 0.38,
          }),
        );
        const board = new THREE.Mesh(signBoardGeo, sMat);
        board.position.set(0, h - 0.55, 0.52);
        grp.add(board);

        // Overhead sign illuminator bar
        const bar = new THREE.Mesh(ledStripGeo, lampMat);
        bar.position.set(0, h + 0.92, 0.98);
        grp.add(bar);
      } else {
        const bMat = this.trackDisposable(
          new THREE.MeshStandardMaterial({
            map: checkBannerTex,
            roughness: 0.3,
            emissiveMap: checkBannerTex,
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: g.kind === "finish" ? 0.55 : 0.35,
          }),
        );
        const banner = new THREE.Mesh(bannerGeo, bMat);
        banner.position.set(0, h - 0.55, 0.52);
        grp.add(banner);
      }

      this.scene.add(grp);
    }

    if (this.biome.id !== "neon_city") return;

    // Elevated Concrete & Steel Cross-Bridges (dramatic rhythm & architectural scale in city)
    const bridgeParts: THREE.BufferGeometry[] = [
      boxGeo(86, 2.4, 9.6, 0, 13.4, 0), // main box girder deck
      boxGeo(86, 1.05, 0.45, 0, 15.1, -4.55), // parapet wall
      boxGeo(86, 1.05, 0.45, 0, 15.1, 4.55),
      boxGeo(2.2, 13.8, 3.6, -(ROAD_HALF + 6.8), 6.2, 0), // massive concrete piers
      boxGeo(2.2, 13.8, 3.6, ROAD_HALF + 6.8, 6.2, 0),
    ];
    const bridgeGeo = this.trackDisposable(mergeAll(bridgeParts));
    const soffitLampGeo = this.trackDisposable(new THREE.BoxGeometry(1.6, 0.12, 0.4));
    const soffitMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xffecd0,
        emissive: new THREE.Color(0xffd299),
        emissiveIntensity: 2.5,
      }),
    );

    for (let s = Math.max(sStart + 180, START_OFFSET + 380); s < sEnd - 220; s += 540) {
      if (this.isInTunnel(s, 35) || this.isOnBridge(s, 35)) continue;
      sampleTrackInto(this.table, s, samp);
      const bridge = new THREE.Group();
      bridge.position.set(samp.x, samp.y, samp.z);
      bridge.rotation.order = "YXZ";
      bridge.rotation.set(0, -samp.heading + 0.08, 0);
      bridge.add(new THREE.Mesh(bridgeGeo, concreteMat));
      for (const lx of [-6, 0, 6]) {
        const l = new THREE.Mesh(soffitLampGeo, soffitMat);
        l.position.set(lx, 12.12, 0);
        bridge.add(l);
      }
      this.scene.add(bridge);
    }
  }

  // ── Multi-Layered Architectural Cityscape, Trees & Urban Skyline ──────────
  private buildCityscape(sStart: number, sEnd: number, maxAniso: number): void {
    const rand = mulberry32(202604);
    const archetypes = buildBuildingArchetypes();
    archetypes.body.forEach((g) => this.trackDisposable(g));
    archetypes.trim.forEach((g) => this.trackDisposable(g));
    archetypes.roofLight.forEach((g) => this.trackDisposable(g));

    // 5 Distinct High-Detail PBR Architectural Facade Materials
    const facadeSets = ([0, 1, 2, 3, 4] as const).map((v) => buildFacadeMaterialSet(v, 500 + v * 137, maxAniso));
    facadeSets.forEach((fs) => {
      this.trackDisposable(fs.mat);
      fs.textures.forEach((t) => this.trackDisposable(t));
    });

    const trimMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0x262d3a,
        roughness: 0.62,
        metalness: 0.45,
        envMapIntensity: 1.0,
      }),
    );
    const beaconMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 2.35,
        roughness: 0.2,
      }),
    );

    // Curated architectural crown light palette (aviation red, warm gold, ice cyan, subtle Palm City coral)
    const crownColors = [
      new THREE.Color(0xff384f),
      new THREE.Color(0xffc978),
      new THREE.Color(0x52d4ff),
      new THREE.Color(0xff528b),
    ];

    type Placement = {
      x: number;
      y: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
      tint: THREE.Color;
      crownCol: THREE.Color;
      archetype: number;
      facade: number;
    };

    const buckets: Placement[][] = Array.from({ length: archetypes.body.length }, () => []);
    const samp: TrackSample = { ...this.scratchSample };

    const tintPalette = [
      0xdce6f7,
      0xc7d4ea,
      0xe6dfd6,
      0xd4dbe6,
      0xcfd8e3,
      0xdfd5cc,
      0xc0cadb,
    ];

    // Layer 1: Streetwall foreground buildings with organic cross-street gaps & waterfront bridge vista
    for (const side of [-1, 1] as const) {
      let s = sStart + 18 + rand() * 14;
      let blockBuildings = 0;
      const blockLen = 3 + Math.floor(rand() * 3);
      while (s < sEnd - 25) {
        const depth = 16 + rand() * 16;
        const width = 16 + rand() * 16;
        // Open up the right waterfront view across the suspension bridge span!
        if (this.isOnBridge(s, 20) && side === 1) {
          s += 28;
          continue;
        }
        const setback = BARRIER_HALF + SIDEWALK_WIDTH + 1.8 + rand() * 7.5;
        sampleTrackInto(this.table, s, samp);

        const lat = side * (setback + depth * 0.5);
        const h = 24 + Math.pow(rand(), 1.35) * 86;
        const archetype = h < 40 && rand() < 0.55 ? 4 : Math.floor(rand() * 5);
        const facade = archetype === 4 ? 4 : Math.floor(rand() * 4);
        const crownCol = crownColors[Math.floor(rand() * crownColors.length)];

        buckets[archetype].push({
          x: samp.x + samp.rx * lat,
          y: Math.min(samp.y - 2.0, -1.6),
          z: samp.z + samp.rz * lat,
          rotY: -samp.heading + (side === 1 ? -Math.PI / 2 : Math.PI / 2),
          sx: depth,
          sy: h + Math.max(0, samp.y + 1.6),
          sz: width,
          tint: new THREE.Color(tintPalette[Math.floor(rand() * tintPalette.length)]),
          crownCol,
          archetype,
          facade,
        });

        blockBuildings += 1;
        if (blockBuildings >= blockLen) {
          s += width + 18 + rand() * 18;
          blockBuildings = 0;
        } else {
          s += width + 2.5 + rand() * 5.5;
        }
      }
    }

    // Layer 2: Mid-ground High-Rise Towers (54m–118m off highway)
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd; s += 38 + rand() * 26) {
        if (this.isOnBridge(s, 14) && side === 1) continue;
        sampleTrackInto(this.table, s, samp);
        const lat = side * (56 + rand() * 58);
        const sx = 22 + rand() * 24;
        const sz = 22 + rand() * 26;
        const sy = 64 + Math.pow(rand(), 1.25) * 148;
        const archetype = sy > 125 ? 5 : Math.floor(rand() * 4);
        const facade = Math.floor(rand() * 4);
        const crownCol = crownColors[Math.floor(rand() * crownColors.length)];

        buckets[archetype].push({
          x: samp.x + samp.rx * lat,
          y: -1.8,
          z: samp.z + samp.rz * lat,
          rotY: -samp.heading + (rand() < 0.5 ? 0 : Math.PI / 2),
          sx,
          sy,
          sz,
          tint: new THREE.Color(tintPalette[Math.floor(rand() * tintPalette.length)]).multiplyScalar(0.86),
          crownCol,
          archetype,
          facade,
        });
      }
    }

    // Layer 3: Far Metropolitan Skyline Ridge (125m–295m off highway)
    const farMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0x151e30,
        roughness: 0.78,
        metalness: 0.25,
        emissive: new THREE.Color(0x28324a),
        emissiveIntensity: 0.24,
      }),
    );
    const farCount = Math.floor((sEnd - sStart) / 34) * 2;
    const farGeo = this.trackDisposable(boxGeo(1, 1, 1, 0, 0.5, 0));
    const farInst = new THREE.InstancedMesh(farGeo, farMat, farCount);
    const dummy = new THREE.Object3D();
    let fi = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && fi < farCount; s += 36 + rand() * 28) {
        sampleTrackInto(this.table, s, samp);
        const lat = side * (135 + rand() * 155);
        const w = 28 + rand() * 38;
        const d = 28 + rand() * 38;
        const h = 75 + Math.pow(rand(), 1.2) * 195;
        dummy.position.set(samp.x + samp.rx * lat, -2, samp.z + samp.rz * lat);
        dummy.rotation.set(0, -samp.heading, 0);
        dummy.scale.set(w, h, d);
        dummy.updateMatrix();
        farInst.setMatrixAt(fi++, dummy.matrix);
      }
    }
    farInst.count = fi;
    farInst.instanceMatrix.needsUpdate = true;
    this.scene.add(farInst);

    // Emit instanced meshes grouped by (archetype, facade) for ultra-low draw calls
    for (let arch = 0; arch < archetypes.body.length; arch += 1) {
      const list = buckets[arch];
      if (list.length === 0) continue;

      const trimInst = new THREE.InstancedMesh(archetypes.trim[arch], trimMat, list.length);
      const lightInst = new THREE.InstancedMesh(archetypes.roofLight[arch], beaconMat, list.length);

      const byFacade: Placement[][] = Array.from({ length: facadeSets.length }, () => []);
      for (let i = 0; i < list.length; i += 1) {
        const p = list[i];
        byFacade[p.facade].push(p);
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(p.sx, p.sy, p.sz);
        dummy.updateMatrix();
        trimInst.setMatrixAt(i, dummy.matrix);
        lightInst.setMatrixAt(i, dummy.matrix);
        lightInst.setColorAt(i, p.crownCol);
      }
      trimInst.instanceMatrix.needsUpdate = true;
      lightInst.instanceMatrix.needsUpdate = true;
      if (lightInst.instanceColor) lightInst.instanceColor.needsUpdate = true;
      this.scene.add(trimInst, lightInst);

      for (let f = 0; f < byFacade.length; f += 1) {
        const sub = byFacade[f];
        if (sub.length === 0) continue;
        const bodyInst = new THREE.InstancedMesh(archetypes.body[arch], facadeSets[f].mat, sub.length);
        for (let i = 0; i < sub.length; i += 1) {
          const p = sub[i];
          dummy.position.set(p.x, p.y, p.z);
          dummy.rotation.set(0, p.rotY, 0);
          dummy.scale.set(p.sx, p.sy, p.sz);
          dummy.updateMatrix();
          bodyInst.setMatrixAt(i, dummy.matrix);
          bodyInst.setColorAt(i, p.tint);
        }
        bodyInst.instanceMatrix.needsUpdate = true;
        if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
        this.scene.add(bodyInst);
      }
    }

    // Coastal Palm Trees & Urban Boulevard Trees along sidewalks (iconic Palm City night feel!)
    this.buildStreetTreesAndPalms(sStart, sEnd);
  }

  private buildStreetTreesAndPalms(sStart: number, sEnd: number): void {
    const rand = mulberry32(8192);
    const step = 24;
    const maxCount = Math.floor((sEnd - sStart) / step) * 2;

    // Sculpted coastal palm tree geometry (curved segmented trunk + 9 arching layered fronds)
    const palmTrunkParts: THREE.BufferGeometry[] = [];
    let cx = 0;
    let cy = 0;
    for (let seg = 0; seg < 6; seg += 1) {
      const segH = 1.45;
      const rBot = 0.23 - seg * 0.022;
      const rTop = 0.21 - seg * 0.022;
      const tilt = 0.04 + seg * 0.032;
      const c = new THREE.CylinderGeometry(rTop, rBot, segH + 0.05, 7);
      c.rotateZ(-tilt);
      c.translate(cx + Math.sin(tilt) * segH * 0.5, cy + segH * 0.5, 0);
      palmTrunkParts.push(c);
      cx += Math.sin(tilt) * segH;
      cy += Math.cos(tilt) * segH;
    }
    const palmTrunkGeo = this.trackDisposable(mergeAll(palmTrunkParts));

    const frondParts: THREE.BufferGeometry[] = [];
    for (let f = 0; f < 9; f += 1) {
      const ang = (f / 9) * Math.PI * 2 + (f % 2) * 0.16;
      const droop = f % 2 === 0 ? 0.34 : 0.58;
      const len = f % 2 === 0 ? 3.3 : 2.85;
      // Two-segment arching palm frond
      const inner = boxGeo(0.55, 0.06, len * 0.52, 0, 0, len * 0.26, -0.25 + droop * 0.4, 0, 0);
      const outer = boxGeo(0.38, 0.05, len * 0.55, 0, -0.32, len * 0.72, 0.38 + droop * 0.65, 0, 0);
      inner.rotateY(ang);
      outer.rotateY(ang);
      inner.translate(cx, cy + 0.15, 0);
      outer.translate(cx, cy + 0.15, 0);
      frondParts.push(inner, outer);
    }
    const palmFrondGeo = this.trackDisposable(mergeAll(frondParts));

    // Urban broadleaf street tree geometry
    const planterGeo = this.trackDisposable(boxGeo(1.75, 0.55, 1.75, 0, 0.275, 0));
    const trunkGeo = this.trackDisposable(new THREE.CylinderGeometry(0.12, 0.19, 3.1, 7));
    trunkGeo.translate(0, 1.75, 0);
    const crownParts = [
      new THREE.IcosahedronGeometry(1.45, 1).translate(0, 3.9, 0),
      new THREE.IcosahedronGeometry(1.15, 1).translate(0.75, 3.45, 0.35),
      new THREE.IcosahedronGeometry(1.1, 1).translate(-0.7, 3.55, -0.3),
      new THREE.IcosahedronGeometry(1.05, 1).translate(0.15, 4.65, -0.25),
    ];
    const crownGeo = this.trackDisposable(mergeAll(crownParts));

    const planterMat = this.trackDisposable(new THREE.MeshStandardMaterial({ color: 0x3b404b, roughness: 0.92 }));
    const trunkMat = this.trackDisposable(new THREE.MeshStandardMaterial({ color: 0x302722, roughness: 0.94 }));
    const frondMat = this.trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0x1a3026,
        roughness: 0.82,
        metalness: 0.04,
      }),
    );

    const planters = new THREE.InstancedMesh(planterGeo, planterMat, maxCount);
    const palmTrunks = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, maxCount);
    const palmFronds = new THREE.InstancedMesh(palmFrondGeo, frondMat, maxCount);
    const treeTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, maxCount);
    const treeCrowns = new THREE.InstancedMesh(crownGeo, frondMat, maxCount);

    const dummy = new THREE.Object3D();
    const samp: TrackSample = { ...this.scratchSample };
    let pi = 0;
    let palmi = 0;
    let treei = 0;

    for (let s = sStart + 18; s < sEnd - 30 && pi < maxCount; s += step) {
      if (this.isInTunnel(s, 12) || this.isOnBridge(s, 8)) continue;
      sampleTrackInto(this.table, s, samp);
      for (const side of [-1, 1] as const) {
        if (rand() < 0.24 || pi >= maxCount) continue;
        const lat = side * (ROAD_HALF + 3.45);
        const px = samp.x + samp.rx * lat;
        const py = samp.y + samp.ry * lat + 0.16;
        const pz = samp.z + samp.rz * lat;

        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, -samp.heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        planters.setMatrixAt(pi++, dummy.matrix);

        if (rand() < 0.62) {
          // Coastal palm curving gracefully slightly toward the boulevard
          const sc = 0.85 + rand() * 0.42;
          dummy.rotation.set(0, -samp.heading + (side === 1 ? Math.PI : 0) + (rand() - 0.5) * 0.5, 0);
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          palmTrunks.setMatrixAt(palmi, dummy.matrix);
          palmFronds.setMatrixAt(palmi, dummy.matrix);
          palmi += 1;
        } else {
          const sc = 0.84 + rand() * 0.38;
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          treeTrunks.setMatrixAt(treei, dummy.matrix);
          treeCrowns.setMatrixAt(treei, dummy.matrix);
          treei += 1;
        }
      }
    }
    planters.count = pi;
    palmTrunks.count = palmi;
    palmFronds.count = palmi;
    treeTrunks.count = treei;
    treeCrowns.count = treei;
    planters.instanceMatrix.needsUpdate = true;
    palmTrunks.instanceMatrix.needsUpdate = true;
    palmFronds.instanceMatrix.needsUpdate = true;
    treeTrunks.instanceMatrix.needsUpdate = true;
    treeCrowns.instanceMatrix.needsUpdate = true;
    this.scene.add(planters, palmTrunks, palmFronds, treeTrunks, treeCrowns);
  }

  // ── Multi-Biome Atmospheric Weather (Rain / Snow / Desert Dust / Spores / Stardust) ─
  private buildMidnightRain(): void {
    if (this.reducedMotion || this.biome.weather === "none") return;
    const weather = this.biome.weather;
    const count = weather === "snow" ? 210 : weather === "dust" ? 180 : weather === "spores" ? 240 : 300;
    this.rainCount = count;
    const positions = new Float32Array(count * 6);
    const seeds = new Float32Array(count * 4);
    const rand = mulberry32(424242);
    for (let i = 0; i < count; i += 1) {
      seeds[i * 4] = (rand() - 0.5) * 44; // local x
      seeds[i * 4 + 1] = rand() * 20; // local y
      seeds[i * 4 + 2] = (rand() - 0.5) * 52; // local z
      if (weather === "snow") seeds[i * 4 + 3] = 3.2 + rand() * 2.8;
      else if (weather === "dust") seeds[i * 4 + 3] = 4.5 + rand() * 5.0;
      else if (weather === "spores") seeds[i * 4 + 3] = -(1.4 + rand() * 2.2); // rising bioluminescent spores
      else if (weather === "stardust") seeds[i * 4 + 3] = 1.6 + rand() * 2.4;
      else seeds[i * 4 + 3] = 24 + rand() * 14; // fast rainfall
    }
    const geo = this.trackDisposable(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.rainPos = positions;
    this.rainSeeds = seeds;

    const colorHex =
      weather === "snow"
        ? 0xf4fbff
        : weather === "dust"
          ? 0xf5cf96
          : weather === "spores"
            ? 0x4affd4
            : weather === "stardust"
              ? 0xb8d4ff
              : 0xa6caf5;
    const baseOpacity =
      weather === "snow"
        ? 0.36
        : weather === "dust"
          ? 0.22
          : weather === "spores"
            ? 0.48
            : weather === "stardust"
              ? 0.32
              : 0.2;

    this.rainMat = this.trackDisposable(
      new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
      }),
    );
    this.rainLines = new THREE.LineSegments(geo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);
  }

  private updateRain(dt: number): void {
    if (!this.rainLines || !this.rainPos || !this.rainSeeds || !this.rainMat) return;
    const weather = this.biome.weather;
    const fade = 1 - this.tunnelFactor;
    this.rainLines.visible = fade > 0.04;
    if (!this.rainLines.visible) return;
    const baseOp =
      weather === "snow" ? 0.36 : weather === "dust" ? 0.22 : weather === "spores" ? 0.48 : weather === "stardust" ? 0.32 : 0.2;
    this.rainMat.opacity = baseOp * fade;

    const cx = this.camera.position.x;
    const cy = this.camera.position.y;
    const cz = this.camera.position.z;
    const pos = this.rainPos;
    const seeds = this.rainSeeds;

    const streakY = weather === "rain" ? 0.85 : weather === "snow" ? 0.14 : weather === "spores" ? 0.16 : 0.08;
    const streakX = weather === "dust" ? 0.95 : weather === "snow" ? 0.12 : weather === "rain" ? 0.18 : 0.08;
    const streakZ = weather === "stardust" ? 0.55 : 0;

    for (let i = 0; i < this.rainCount; i += 1) {
      const si = i * 4;
      if (weather === "dust") {
        seeds[si] += seeds[si + 3] * dt * 2.1;
      } else {
        let ly = seeds[si + 1] - seeds[si + 3] * dt;
        if (ly < -3) ly += 22;
        if (ly > 20) ly -= 22;
        seeds[si + 1] = ly;
        if (weather === "snow" || weather === "spores") {
          seeds[si] += Math.sin(this.elapsed * 1.4 + i) * dt * 0.9;
        }
      }

      const wx = cx + ((((seeds[si] - cx) % 44) + 66) % 44) - 22;
      const wy = cy + seeds[si + 1] - 2;
      const wz = cz + ((((seeds[si + 2] - cz) % 52) + 78) % 52) - 26;

      const pi = i * 6;
      pos[pi] = wx;
      pos[pi + 1] = wy;
      pos[pi + 2] = wz;
      pos[pi + 3] = wx - streakX;
      pos[pi + 4] = wy + streakY;
      pos[pi + 5] = wz + streakZ;
    }
    const attr = this.rainLines.geometry.getAttribute("position") as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  // ── Cars ──────────────────────────────────────────────────────────────────
  private buildCars(): void {
    const laneSlots =
      this.racers.length === 1
        ? [0]
        : this.racers.length === 2
          ? [-2.35, 2.35]
          : this.racers.length === 3
            ? [-4.4, 0, 4.4]
            : [-6.5, -2.2, 2.2, 6.5];

    this.racers.forEach((seed, idx) => {
      const model = createCarModel(seed.carId, seed.colorIndex, this.carAssets);
      model.group.rotation.order = "YXZ";
      model.chassis.rotation.order = "YXZ";
      this.scene.add(model.group);

      const baseLane = laneSlots[idx % laneSlots.length];
      // Stagger grid slightly like a real street launch
      const startS = START_OFFSET - 3.6 - (idx % 2) * 1.4;
      const samp = sampleTrackInto(this.table, startS, this.scratchSample);

      this.cars.push({
        seed,
        model,
        baseLane,
        lane: baseLane,
        laneVel: 0,
        s: startS,
        v: 0,
        accel: 0,
        lastTargetS: startS,
        targetVel: 0,
        spin: 0,
        pitch: 0,
        pitchVel: 0,
        roll: 0,
        rollVel: 0,
        heave: 0,
        heaveVel: 0,
        steer: 0,
        slipAngle: 0,
        brakeAmount: 0.45, // hold brake lights on starting grid!
        squatKick: 0,
        gear: 1,
        backfire: 0,
        lastKeySeen: 0,
        worldPos: new THREE.Vector3(samp.x + samp.rx * baseLane, samp.y + samp.ry * baseLane, samp.z + samp.rz * baseLane),
        heading: samp.heading,
        roadPitch: samp.pitch,
        roadBank: samp.bank,
        curvature: samp.curvature,
      });
    });
  }

  // ── Grounded Mechanical Driving Physics & Suspension Loop ─────────────────
  private updateCars(view: SceneViewState, dt: number, nowSec: number, snap: boolean): void {
    const perfNow = performance.now();
    const playerKeyAt = view.playerKeyAt ?? 0;
    const playerTypoAt = view.playerTypoAt ?? 0;

    for (let i = 0; i < this.cars.length; i += 1) {
      const car = this.cars[i];
      const target = view.targets[i];
      const progress = clamp(target?.progress ?? 0, 0, 1);
      const finished = Boolean(target?.finished);

      let targetS: number;
      if (view.phase === "countdown") {
        targetS = START_OFFSET - 3.6 - (i % 2) * 1.4;
      } else if (finished) {
        // Coast smoothly past finish line instead of slamming into an invisible wall
        targetS = Math.max(car.s + car.v * dt * 0.96, START_OFFSET + this.raceDist + 65 + i * 6);
      } else {
        targetS = START_OFFSET + progress * this.raceDist;
      }

      const prevV = car.v;

      if (snap || this.instantFollow) {
        car.s = targetS;
        car.v = view.phase === "racing" ? 38 : 0;
        car.accel = 0;
        car.lastTargetS = targetS;
        car.targetVel = car.v;
      } else if (view.phase === "countdown") {
        car.s = lerp(car.s, targetS, 1 - Math.exp(-dt * 8));
        car.v = 0;
        car.accel = 0;
        car.lastTargetS = targetS;
        car.targetVel = 0;
        // Subtle idle engine vibration on the starting grid
        car.heave = Math.sin(nowSec * 34 + i * 2.1) * 0.004;
        car.brakeAmount = 0.72; // holding brake pedal waiting for green light
      } else {
        // Estimate smooth desired velocity from target progress rate
        const rawDelta = targetS - car.lastTargetS;
        if (rawDelta > 0.001) {
          const instVel = clamp(rawDelta / Math.max(dt, 0.016), 0, 125);
          car.targetVel = lerp(car.targetVel, instVel, 1 - Math.exp(-dt * 6.5));
          car.lastTargetS = targetS;
        } else {
          // Decay expected cruising speed gradually when no new keystroke arrives
          car.targetVel *= Math.exp(-dt * (i === 0 ? 3.2 : 2.2));
        }

        // Detect player keystroke impulse & typo braking
        let typoBraking = false;
        if (i === 0) {
          if (playerKeyAt > car.lastKeySeen) {
            car.lastKeySeen = playerKeyAt;
            car.squatKick = Math.min(1.0, car.squatKick + 0.42);
          }
          typoBraking = playerTypoAt > 0 && perfNow - playerTypoAt < 460;
        }
        car.squatKick *= Math.exp(-dt * 8.5);

        // Critically-damped spring-damper longitudinal controller:
        // Gives weighty acceleration, smooth momentum carryover, and real braking!
        const errorS = targetS - car.s;
        const kp = i === 0 ? 18.5 : 14.0;
        const kd = i === 0 ? 7.6 : 6.6;
        let desiredAccel = kp * errorS + kd * (car.targetVel - car.v);

        if (typoBraking) {
          // Hard brake tap on typo: real deceleration & nose-dive
          desiredAccel = Math.min(desiredAccel, -32);
        }
        desiredAccel = clamp(desiredAccel, -46, 52);

        car.v = clamp(car.v + desiredAccel * dt, 0, 132);
        // Never drift backwards past start or far ahead of target progress
        car.s += car.v * dt;
        if (!finished && car.s > targetS + 3.2) {
          car.s = lerp(car.s, targetS + 3.2, 1 - Math.exp(-dt * 12));
          car.v = Math.min(car.v, car.targetVel);
        }
        if (car.s < START_OFFSET - 8) car.s = START_OFFSET - 8;

        const rawAccel = (car.v - prevV) / Math.max(dt, 0.001);
        car.accel = lerp(car.accel, clamp(rawAccel, -45, 45), 1 - Math.exp(-dt * 10));

        // Brake lights flare on typo, hard deceleration, or standstill
        const brakeTarget = typoBraking
          ? 1.0
          : car.accel < -5.5
            ? clamp((-car.accel - 5.5) / 22, 0, 1)
            : car.v < 1.2 && !finished
              ? 0.55
              : 0;
        car.brakeAmount = lerp(car.brakeAmount, brakeTarget, 1 - Math.exp(-dt * 14));
      }

      // Sample 3D expressway geometry at car's exact s position
      const samp = sampleTrackInto(this.table, car.s, this.scratchSample);

      // Subtle natural racing-line apex tuck (clamped inside lane so cars never clip)
      const apexOffset = clamp(samp.curvature * 580, -0.78, 0.78);
      const targetLane = clamp(car.baseLane + apexOffset, -ROAD_HALF + 2.1, ROAD_HALF - 2.1);
      const laneForce = (targetLane - car.lane) * 9.5 - car.laneVel * 5.4;
      car.laneVel += laneForce * dt;
      car.lane += car.laneVel * dt;

      // Exact physical wheel rotation (zero tire-slip ice-skating!)
      car.spin += (car.v / car.model.wheelRadius) * dt;

      // Speed-dependent lateral G & chassis body roll + subtle rear slip angle
      const speed01 = clamp(car.v / 85, 0, 1.25);
      const lateralG = car.v * car.v * samp.curvature; // positive turning right
      const targetSlip = clamp(lateralG * 0.0038 + car.laneVel * 0.012, -0.055, 0.055);
      car.slipAngle = lerp(car.slipAngle, targetSlip, 1 - Math.exp(-dt * 9));

      // Front steering knuckle angle matches curvature + lateral lane velocity
      const targetSteer = clamp(-samp.curvature * 24 - car.laneVel * 0.075 + car.slipAngle * 0.35, -0.38, 0.38);
      car.steer = lerp(car.steer, targetSteer, 1 - Math.exp(-dt * 14));

      // Sprung Chassis Pitch (squat on throttle/keystroke, dive on brake/typo)
      const targetPitch = clamp(
        car.accel * 0.00145 + car.squatKick * 0.015 - car.brakeAmount * 0.026,
        -0.042,
        0.036,
      );
      const pitchAccel = (targetPitch - car.pitch) * 68 - car.pitchVel * 11.5;
      car.pitchVel += pitchAccel * dt;
      car.pitch += car.pitchVel * dt;

      // Sprung Chassis Roll (lean outward into high-speed corners)
      const targetRoll = clamp(lateralG * 0.0042 - car.laneVel * 0.018, -0.055, 0.055);
      const rollAccel = (targetRoll - car.roll) * 62 - car.rollVel * 10.5;
      car.rollVel += rollAccel * dt;
      car.roll += car.rollVel * dt;

      // Road-surface micro-suspension heave (absorbs asphalt joints & speed texture!)
      if (view.phase !== "countdown") {
        const jointPulse = Math.sin(car.s * (Math.PI * 2 / 16)) * 0.0055 * speed01;
        const grainRipple =
          (Math.sin(car.s * 1.45 + i) * 0.003 + Math.sin(car.s * 3.7 + i * 2) * 0.0018) * speed01;
        const squatDrop = -Math.max(0, car.accel) * 0.00045 - car.squatKick * 0.008;
        const targetHeave = jointPulse + grainRipple + squatDrop;
        const heaveAccel = (targetHeave - car.heave) * 145 - car.heaveVel * 16;
        car.heaveVel += heaveAccel * dt;
        car.heave += car.heaveVel * dt;
      }

      // Compute exact road surface height at car's lateral position (accounting for subtle crown)
      const crownY = 0.025 * (1 - clamp(Math.abs(car.lane) / ROAD_HALF, 0, 1));
      const wx = samp.x + samp.rx * car.lane;
      const wy = samp.y + samp.ry * car.lane + crownY;
      const wz = samp.z + samp.rz * car.lane;

      car.worldPos.set(wx, wy, wz);
      car.heading = samp.heading;
      car.roadPitch = samp.pitch;
      car.roadBank = samp.bank;
      car.curvature = samp.curvature;

      // Root group sits FLUSH on road surface (wheels stay 100% glued to tarmac!)
      const g = car.model.group;
      g.position.set(wx, wy, wz);
      g.rotation.set(samp.pitch, -samp.heading - car.slipAngle, samp.bank);

      // Sprung chassis handles suspension heave, acceleration squat, brake dive, and corner roll!
      const ch = car.model.chassis;
      ch.position.y = clamp(car.heave, -0.045, 0.035);
      ch.rotation.set(car.pitch, 0, car.roll);

      // Spin all 4 wheels & steer front knuckles
      for (const w of car.model.wheels) {
        w.rotation.x = -car.spin;
      }
      for (const p of car.model.frontPivots) {
        p.rotation.y = car.steer;
      }
      car.model.setBrake(car.brakeAmount);

      // Simulate 6-speed gearbox upshifts -> brief crisp exhaust backfire flame inside titanium tips
      const nextGear = clamp(Math.floor(car.v / 14.5) + 1, 1, 6);
      if (view.phase === "racing" && !snap) {
        if (nextGear > car.gear && car.v > 14) {
          car.backfire = 1.0;
        } else if (i === 0 && car.squatKick > 0.85 && car.v > 24 && car.backfire < 0.05) {
          car.backfire = 0.72;
        }
      }
      car.gear = nextGear;
      car.backfire = Math.max(0, car.backfire - dt * 10.5);
      car.model.setBackfire(car.backfire);
    }
  }

  // ── Dynamic Lighting Follow (Shadows, Headlights & Overhead Streetlamps) ──
  private updateDynamicLights(): void {
    const player = this.cars[0];
    if (!player) return;

    const px = player.worldPos.x;
    const py = player.worldPos.y;
    const pz = player.worldPos.z;

    // Anchor sky dome horizontally so horizon stays infinite
    this.skyMesh.position.set(px, 0, pz);

    // Move shadow-casting directional key light smoothly with player car using biome sun/moon angle
    this.keyTarget.position.set(px, py, pz);
    this.keyLight.position.set(
      px + this.biome.keyOffset[0],
      py + this.biome.keyOffset[1],
      pz + this.biome.keyOffset[2],
    );

    // Update real player headlight SpotLights pointing down the road ahead
    const sinH = Math.sin(player.heading);
    const cosH = Math.cos(player.heading);
    const cosP = Math.cos(player.roadPitch);
    const sinP = Math.sin(player.roadPitch);
    this.scratchForward.set(sinH * cosP, sinP, -cosH * cosP);
    this.scratchRight.set(cosH, 0, sinH);

    const noseDist = player.model.length * 0.48;
    const latOffset = player.model.width * 0.3;
    const lampY = py + 0.66;

    this.headSpotL.position.set(
      px + this.scratchForward.x * noseDist - this.scratchRight.x * latOffset,
      lampY + this.scratchForward.y * noseDist,
      pz + this.scratchForward.z * noseDist - this.scratchRight.z * latOffset,
    );
    this.headTargetL.position.set(
      px + this.scratchForward.x * 26 - this.scratchRight.x * (latOffset + 1.1),
      py + this.scratchForward.y * 26 - 0.5,
      pz + this.scratchForward.z * 26 - this.scratchRight.z * (latOffset + 1.1),
    );

    this.headSpotR.position.set(
      px + this.scratchForward.x * noseDist + this.scratchRight.x * latOffset,
      lampY + this.scratchForward.y * noseDist,
      pz + this.scratchForward.z * noseDist + this.scratchRight.z * latOffset,
    );
    this.headTargetR.position.set(
      px + this.scratchForward.x * 26 + this.scratchRight.x * (latOffset + 1.1),
      py + this.scratchForward.y * 26 - 0.5,
      pz + this.scratchForward.z * 26 + this.scratchRight.z * (latOffset + 1.1),
    );

    // Recycle the two overhead streetlamp PointLights to the 2 lamps closest to player.s
    if (this.lamps.length >= 2 && this.biome.overheadLampIntensity > 0) {
      let bestA = this.lamps[0];
      let bestB = this.lamps[1];
      let distA = Infinity;
      let distB = Infinity;
      for (let i = 0; i < this.lamps.length; i += 1) {
        const l = this.lamps[i];
        const d = Math.abs(l.s - (player.s + 6));
        if (d < distA) {
          distB = distA;
          bestB = bestA;
          distA = d;
          bestA = l;
        } else if (d < distB) {
          distB = d;
          bestB = l;
        }
      }
      this.overheadLightA.position.set(bestA.x, bestA.y, bestA.z);
      this.overheadLightB.position.set(bestB.x, bestB.y, bestB.z);

      const targetTunnel = this.isInTunnel(player.s, -2) ? 1 : 0;
      this.tunnelFactor = lerp(this.tunnelFactor, targetTunnel, 0.14);
      const coolTone = this.tunnelFactor;
      this.overheadLightA.color.setRGB(lerp(1.0, 0.86, coolTone), lerp(0.82, 0.93, coolTone), lerp(0.6, 1.0, coolTone));
      this.overheadLightB.color.copy(this.overheadLightA.color);
      this.overheadLightA.intensity = lerp(this.biome.overheadLampIntensity, 36, coolTone);
      this.overheadLightB.intensity = lerp(this.biome.overheadLampIntensity, 36, coolTone);
    } else {
      this.tunnelFactor = 0;
      this.overheadLightA.intensity = 0;
      this.overheadLightB.intensity = 0;
    }

    const speed01 = clamp(player.v / 85, 0, 1.25);
    this.skyUniforms.uTime.value = this.elapsed;
    this.roadUniforms.uTime.value = this.elapsed;
    this.roadUniforms.uPlayerPos.value.copy(player.worldPos);
    this.roadUniforms.uPlayerForward.value.copy(this.scratchForward);
    this.roadUniforms.uPlayerBrake.value = player.brakeAmount;
    this.roadUniforms.uSpeed01.value = speed01;
    this.roadUniforms.uBackfire.value = player.backfire;

    if (this.gradePass) {
      this.gradePass.uniforms.uSpeed01.value = speed01;
      this.gradePass.uniforms.uBackfire.value = player.backfire;
      this.gradePass.uniforms.uTunnel.value = this.tunnelFactor;
    }
  }

  // ── Track-Relative Damped Chase Camera (Zero Rigid Z-Lock!) ───────────────
  private updateCamera(view: SceneViewState, dt: number, nowSec: number, snap: boolean): void {
    const player = this.cars[0];
    if (!player) return;

    const speed01 = clamp(player.v / 85, 0, 1.3);

    // Longitudinal acceleration spring: car pulls forward slightly under hard throttle!
    const targetLag =
      this.cameraMode === "hood"
        ? 0
        : clamp(player.accel * 0.036 + player.squatKick * 0.42 - player.brakeAmount * 0.55, -0.75, 1.35);
    this.camLag = snap ? targetLag : lerp(this.camLag, targetLag, 1 - Math.exp(-dt * 4.8));

    // Lateral corner swing-out so you see the car's three-quarter profile & turning wheels
    const targetLatTrail =
      this.cameraMode === "hood" ? 0 : clamp(-player.curvature * player.v * 14.5 - player.laneVel * 0.24, -1.35, 1.35);
    this.camLatTrail = snap ? targetLatTrail : lerp(this.camLatTrail, targetLatTrail, 1 - Math.exp(-dt * 4.2));

    let backDist = 6.9;
    let camHeight = 2.25;
    let lookAhead = 22;
    let lookHeight = 1.05;
    let baseFov = 54;
    let fovBoost = 13;

    if (this.cameraMode === "close") {
      backDist = 5.15;
      camHeight = 1.72;
      lookAhead = 24;
      lookHeight = 0.92;
      baseFov = 58;
      fovBoost = 14;
    } else if (this.cameraMode === "far") {
      backDist = 9.4;
      camHeight = 3.25;
      lookAhead = 28;
      lookHeight = 1.15;
      baseFov = 52;
      fovBoost = 11;
    } else if (this.cameraMode === "hood") {
      backDist = -0.35;
      camHeight = 1.14;
      lookAhead = 34;
      lookHeight = 0.95;
      baseFov = 62;
      fovBoost = 12;
    }

    if (view.phase === "countdown" && this.cameraMode !== "hood") {
      // Dramatic low hero framing on the launch grid
      backDist += 0.65;
      camHeight -= 0.16;
    }

    const totalBack = backDist + this.camLag;
    const camSample = sampleTrackInto(this.table, player.s - totalBack, this.scratchCamSample);
    const camLat = player.lane + this.camLatTrail;

    // Subtle high-speed pavement rumble (disabled if reducedMotion)
    const shakeScale = this.reducedMotion || view.phase === "countdown" ? 0 : speed01 * speed01 * 0.022;
    const shakeX = Math.sin(nowSec * 41.3) * shakeScale;
    const shakeY = Math.cos(nowSec * 53.7) * shakeScale * 0.7;

    if (this.cameraMode === "hood") {
      const sinH = Math.sin(player.heading);
      const cosH = Math.cos(player.heading);
      this.scratchTargetPos.set(
        player.worldPos.x + sinH * 0.35 + shakeX * 0.4,
        player.worldPos.y + camHeight + player.heave * 0.8 + shakeY * 0.4,
        player.worldPos.z - cosH * 0.35,
      );
    } else {
      this.scratchTargetPos.set(
        camSample.x + camSample.rx * camLat + shakeX,
        camSample.y + camSample.ry * camLat + camHeight + shakeY,
        camSample.z + camSample.rz * camLat,
      );
    }

    // Look target smoothly leads down the highway ahead of the car
    const lookSample = sampleTrackInto(this.table, player.s + lookAhead, this.scratchSample);
    const lookLat = lerp(player.lane, player.lane * 0.65, 0.35);
    this.scratchLookPos.set(
      lookSample.x + lookSample.rx * lookLat,
      lookSample.y + lookSample.ry * lookLat + lookHeight,
      lookSample.z + lookSample.rz * lookLat,
    );

    if (!this.camReady || snap || this.instantFollow || this.cameraMode === "hood") {
      this.camPos.copy(this.scratchTargetPos);
      this.camLook.copy(this.scratchLookPos);
      this.camReady = true;
    } else {
      // Full 3D frame-rate-independent damping on X, Y, AND Z!
      const posAlpha = 1 - Math.exp(-dt * 11.5);
      const lookAlpha = 1 - Math.exp(-dt * 14.0);
      this.camPos.lerp(this.scratchTargetPos, posAlpha);
      this.camLook.lerp(this.scratchLookPos, lookAlpha);
    }

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // Subtle horizon roll into sweeping corners
    const targetRoll = this.reducedMotion ? 0 : clamp(-player.curvature * player.v * 0.36, -0.032, 0.032);
    this.camRoll = snap ? targetRoll : lerp(this.camRoll, targetRoll, 1 - Math.exp(-dt * 6));
    this.camera.rotation.z += this.camRoll;

    // Smooth speed-responsive FOV widening
    const targetFov = baseFov + clamp(speed01, 0, 1.15) * fovBoost;
    this.currentFov = snap ? targetFov : lerp(this.currentFov, targetFov, 1 - Math.exp(-dt * 5.2));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  // ── Main Frame & Loop Scheduling ──────────────────────────────────────────
  private stepFrame(dt: number, snap = false): void {
    this.elapsed += dt;
    const view = this.getViewState();
    this.updateCars(view, dt, this.elapsed, snap);
    this.updateDynamicLights();
    this.updateCamera(view, dt, this.elapsed, snap);
    this.updateRain(dt);
    const player = this.cars[0];
    if (player && this.meteors) {
      this.meteors.update(dt, player.worldPos.x, player.worldPos.z);
    }

    if (!this.contextLost) {
      if (this.composer && !this.isSoftwareGl) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }
  }

  private scheduleNext(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.rafId = requestAnimationFrame(() => {
        this.timerId = window.setTimeout(() => this.tick(), 0);
      });
    } else {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = clamp((now - this.lastTime) / 1000, 0.001, 0.05);
    this.lastTime = now;
    this.stepFrame(dt, false);
    this.scheduleNext();
  }

  // ── Public API ────────────────────────────────────────────────────────────
  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  public setInstantFollow(on: boolean): void {
    this.instantFollow = on;
  }

  public renderOnce(): void {
    if (this.disposed) return;
    this.stepFrame(0.016, true);
  }

  public resize(): void {
    if (this.disposed) return;
    const parent = this.canvas.parentElement;
    const w = Math.max(1, parent?.clientWidth ?? window.innerWidth);
    const h = Math.max(1, parent?.clientHeight ?? window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w / 2, h / 2);
    }
  }

  public debugInfo(): unknown {
    const p = this.cars[0];
    const spec = p ? getCar(p.seed.carId) : null;
    return {
      softwareGl: this.isSoftwareGl,
      cameraMode: this.cameraMode,
      fov: Math.round(this.currentFov * 10) / 10,
      playerCar: spec?.name ?? null,
      playerS: p ? Math.round(p.s * 10) / 10 : 0,
      playerSpeed: p ? Math.round(p.v * 10) / 10 : 0,
      playerAccel: p ? Math.round(p.accel * 10) / 10 : 0,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timerId);
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener("webglcontextlost", this.onContextLostBound, false);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestoredBound, false);

    this.cars.forEach((c) => c.model.dispose());
    this.cars = [];
    this.carAssets.dispose();
    this.envTarget?.dispose();
    this.composer?.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.renderer.dispose();
  }
}

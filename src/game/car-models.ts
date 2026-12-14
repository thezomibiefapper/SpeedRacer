import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CARS_BY_ID, clampColorIndex, type CarId, type CarSpec } from "@/lib/cars";

/**
 * Procedural car builder with separated sprung chassis and unsprung wheels.
 *
 * The root `group` sits flush on the asphalt surface (y = 0 at tire contact
 * patch). Wheels & steering knuckles attach directly to `group` at y = wheelRadius
 * so rubber stays physically planted on the road, while `chassis` carries the
 * lofted bodywork, cabin, aero kit, and lights so the suspension can squat,
 * dive, heave, and roll independently of the tyres.
 */

export const WHEEL_COLORS: Record<CarId, string> = {
  aventador: "#c8a352",
  m4: "#c7ceda",
  gt3: "#d4ae5e",
  gtr: "#9fa8b6",
  "720s": "#5d6570",
  r8: "#cdd2da",
};

export const CALIPER_COLORS: Record<CarId, string> = {
  aventador: "#e82c4e",
  m4: "#1e96ff",
  gt3: "#f0c62b",
  gtr: "#ef6c1a",
  "720s": "#e63946",
  r8: "#1e96ff",
};

type Geo = THREE.BufferGeometry;
type Pt = [number, number];

// ── small utilities ─────────────────────────────────────────────────────────
function nonIndexed(g: Geo): Geo {
  return g.index ? g.toNonIndexed() : g;
}

function mergeAll(geos: Geo[]): Geo | null {
  const list = geos.filter(Boolean).map(nonIndexed);
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];
  return mergeGeometries(list, false);
}

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Geo {
  const g = new THREE.BoxGeometry(Math.max(0.001, w), Math.max(0.001, h), Math.max(0.001, d));
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function cylZ(rTop: number, rBot: number, len: number, x: number, y: number, z: number, seg = 12, rx = 0): Geo {
  const g = new THREE.CylinderGeometry(Math.max(0.001, rTop), Math.max(0.001, rBot), Math.max(0.001, len), seg);
  g.rotateX(Math.PI / 2);
  if (rx) g.rotateZ(rx);
  g.translate(x, y, z);
  return g;
}

/** Intersect a closed polyline with a vertical line, returning [minY, maxY]. */
function sampleProfile(profile: Pt[], nx: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  const n = profile.length;
  for (let i = 0; i < n; i += 1) {
    const a = profile[i];
    const b = profile[(i + 1) % n];
    const x0 = a[0];
    const x1 = b[0];
    if ((x0 <= nx && x1 >= nx) || (x1 <= nx && x0 >= nx)) {
      const t = x1 === x0 ? 0 : (nx - x0) / (x1 - x0);
      const y = a[1] + (b[1] - a[1]) * t;
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0.2, 0.8];
  return [lo, hi];
}

function lerpKeys(keys: [number, number][], x: number): number {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i += 1) {
    if (x <= keys[i][0]) {
      const [x0, y0] = keys[i - 1];
      const [x1, y1] = keys[i];
      const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return keys[keys.length - 1][1];
}

type LoftOptions = {
  /** Sampled from nose (nx = +0.5) to tail (nx = -0.5). */
  stations: number;
  ring: number;
  halfWidth: (nx: number) => number;
  bottom: (nx: number) => number;
  top: (nx: number) => number;
  /** 0 = slab sides, 1 = very rounded. */
  roundness?: number;
};

/** Build a closed lofted shell along Z (nose at -Z). */
function loft(length: number, opts: LoftOptions): Geo {
  const N = Math.max(4, opts.stations);
  const K = Math.max(8, opts.ring);
  const roundness = opts.roundness ?? 0.5;

  const positions: number[] = [];
  const uvs: number[] = [];
  const rings: THREE.Vector3[][] = [];

  for (let i = 0; i < N; i += 1) {
    const t = i / (N - 1);
    const nx = 0.5 - t; // +0.5 nose -> -0.5 tail
    const z = -nx * length;
    const hw = Math.max(0.02, opts.halfWidth(nx));
    const yb = opts.bottom(nx);
    const yt = Math.max(yb + 0.05, opts.top(nx));
    const h = yt - yb;

    const shoulder = yb + h * (0.52 + roundness * 0.1);
    const belt = yb + h * (0.8 - roundness * 0.06);
    const ctrl: THREE.Vector3[] = [
      new THREE.Vector3(-hw * 0.9, yb, z),
      new THREE.Vector3(-hw, yb + h * 0.16, z),
      new THREE.Vector3(-hw * (1 + 0.03 * roundness), shoulder, z),
      new THREE.Vector3(-hw * (0.97 - 0.06 * roundness), belt, z),
      new THREE.Vector3(-hw * (0.66 - 0.1 * roundness), yt - h * 0.03, z),
      new THREE.Vector3(0, yt, z),
      new THREE.Vector3(hw * (0.66 - 0.1 * roundness), yt - h * 0.03, z),
      new THREE.Vector3(hw * (0.97 - 0.06 * roundness), belt, z),
      new THREE.Vector3(hw * (1 + 0.03 * roundness), shoulder, z),
      new THREE.Vector3(hw, yb + h * 0.16, z),
      new THREE.Vector3(hw * 0.9, yb, z),
      new THREE.Vector3(0, yb - 0.005, z),
    ];
    const curve = new THREE.CatmullRomCurve3(ctrl, true, "catmullrom", 0.4);
    const ring: THREE.Vector3[] = [];
    for (let k = 0; k < K; k += 1) {
      const p = curve.getPoint(k / K);
      ring.push(new THREE.Vector3(p.x, p.y, z));
      positions.push(p.x, p.y, z);
      uvs.push(k / K, t);
    }
    rings.push(ring);
  }

  const indices: number[] = [];
  for (let i = 0; i < N - 1; i += 1) {
    for (let k = 0; k < K; k += 1) {
      const k2 = (k + 1) % K;
      const a = i * K + k;
      const b = i * K + k2;
      const c = (i + 1) * K + k2;
      const d = (i + 1) * K + k;
      indices.push(a, b, c, a, c, d);
    }
  }
  // End caps
  const noseCenter = positions.length / 3;
  const n0 = rings[0];
  const c0 = new THREE.Vector3();
  n0.forEach((p) => c0.add(p));
  c0.multiplyScalar(1 / n0.length);
  positions.push(c0.x, c0.y, c0.z);
  uvs.push(0.5, 0);
  for (let k = 0; k < K; k += 1) indices.push(noseCenter, k, (k + 1) % K);

  const tailRingStart = (N - 1) * K;
  const tailCenter = positions.length / 3;
  const n1 = rings[N - 1];
  const c1 = new THREE.Vector3();
  n1.forEach((p) => c1.add(p));
  c1.multiplyScalar(1 / n1.length);
  positions.push(c1.x, c1.y, c1.z);
  uvs.push(0.5, 1);
  for (let k = 0; k < K; k += 1) indices.push(tailCenter, tailRingStart + ((k + 1) % K), tailRingStart + k);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Guarantee outward-facing normals regardless of winding assumptions.
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  let maxX = -Infinity;
  let maxIdx = 0;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    if (x > maxX) {
      maxX = x;
      maxIdx = i;
    }
  }
  if (nor.getX(maxIdx) < 0) {
    const idx = geo.getIndex();
    if (idx) {
      const arr = idx.array as Uint32Array | Uint16Array;
      for (let i = 0; i < arr.length; i += 3) {
        const tmp = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = tmp;
      }
      idx.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }
  return nonIndexed(geo);
}

// ── textures ────────────────────────────────────────────────────────────────
function canvasCtx(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return ctx;
}

/**
 * Tight car-footprint ambient occlusion shadow texture:
 * crisp dark core under the chassis plus extra contact darkening under the four tyres.
 */
function contactShadowTexture(): THREE.Texture {
  const w = 256;
  const h = 512;
  const ctx = canvasCtx(w, h);
  ctx.clearRect(0, 0, w, h);

  // Outer soft ambient occlusion drop
  ctx.save();
  ctx.filter = "blur(20px)";
  ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
  ctx.beginPath();
  ctx.roundRect(38, 34, w - 76, h - 68, 42);
  ctx.fill();
  ctx.restore();

  // Dense core directly beneath floor pan
  ctx.save();
  ctx.filter = "blur(10px)";
  ctx.fillStyle = "rgba(0, 0, 0, 0.92)";
  ctx.beginPath();
  ctx.roundRect(54, 62, w - 108, h - 124, 28);
  ctx.fill();
  ctx.restore();

  // Four dark tyre contact patches for unmistakable grounding
  ctx.save();
  ctx.filter = "blur(6px)";
  ctx.fillStyle = "rgba(0, 0, 0, 0.98)";
  const patches: [number, number][] = [
    [54, 118],
    [w - 54, 118],
    [54, h - 118],
    [w - 54, h - 118],
  ];
  for (const [px, py] of patches) {
    ctx.beginPath();
    ctx.ellipse(px, py, 20, 40, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Directional performance tyre tread so wheel rotation reads clearly on asphalt. */
function tyreTexture(): THREE.Texture {
  const size = 256;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#141519";
  ctx.fillRect(0, 0, size, size);

  // Circumferential drainage grooves
  ctx.fillStyle = "#060708";
  for (const x of [0.22, 0.42, 0.58, 0.78]) {
    ctx.fillRect(x * size - 4, 0, 8, size);
  }

  // Angled shoulder tread blocks (high enough contrast to read rotation cleanly)
  ctx.strokeStyle = "#282b33";
  ctx.lineWidth = 4;
  for (let y = 0; y < size; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size * 0.2, y + 8);
    ctx.moveTo(size, y);
    ctx.lineTo(size * 0.8, y + 8);
    ctx.stroke();

    ctx.strokeStyle = "#1f222a";
    ctx.beginPath();
    ctx.moveTo(size * 0.26, y + 2);
    ctx.lineTo(size * 0.4, y + 9);
    ctx.moveTo(size * 0.74, y + 2);
    ctx.lineTo(size * 0.6, y + 9);
    ctx.stroke();
    ctx.strokeStyle = "#282b33";
  }

  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Subtle woven carbon-fiber texture for splitters, skirts, diffusers, and wings. */
function carbonTexture(): THREE.Texture {
  const size = 64;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#111318";
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = diag ? "#1b1e26" : "#0b0c10";
      ctx.fillRect(x, y, 4, 4);
      ctx.fillStyle = diag ? "#0e1015" : "#20242e";
      ctx.fillRect(x + 4, y + 4, 4, 4);
    }
  }
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Grille / intake honeycomb mesh texture. */
function meshTexture(): THREE.Texture {
  const size = 128;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#060709";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(170,182,200,0.45)";
  ctx.lineWidth = 2.5;
  for (let y = 6; y < size; y += 12) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let x = 6; x < size; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CarAssetCache {
  readonly shadow: THREE.Texture;
  readonly tyre: THREE.Texture;
  readonly carbon: THREE.Texture;
  readonly mesh: THREE.Texture;

  constructor() {
    this.shadow = contactShadowTexture();
    this.tyre = tyreTexture();
    this.carbon = carbonTexture();
    this.mesh = meshTexture();
  }

  dispose(): void {
    this.shadow.dispose();
    this.tyre.dispose();
    this.carbon.dispose();
    this.mesh.dispose();
  }
}

// ── wheels ──────────────────────────────────────────────────────────────────
function wheelParts(radius: number, width: number) {
  const r = radius;
  const w = width;
  const rimR = r * 0.69;
  const half = w / 2;

  const tyre: Geo[] = [];
  const outer = new THREE.CylinderGeometry(r, r, w, 34, 1, true);
  outer.rotateZ(Math.PI / 2);
  tyre.push(nonIndexed(outer));
  for (const s of [-1, 1]) {
    const face = new THREE.RingGeometry(rimR * 1.01, r, 34, 1);
    face.rotateY(Math.PI / 2);
    face.translate(s * half, 0, 0);
    tyre.push(nonIndexed(face));
    // Slight tyre shoulder bevel ring
    const shoulder = new THREE.TorusGeometry(r * 0.96, w * 0.045, 6, 30);
    shoulder.rotateY(Math.PI / 2);
    shoulder.translate(s * half * 0.94, 0, 0);
    tyre.push(nonIndexed(shoulder));
  }

  const metal: Geo[] = [];
  const barrel = new THREE.CylinderGeometry(rimR * 0.91, rimR * 0.91, w * 0.96, 28, 1, true);
  barrel.rotateZ(Math.PI / 2);
  metal.push(nonIndexed(barrel));
  for (const s of [-1, 1]) {
    const lip = new THREE.TorusGeometry(rimR * 0.95, w * 0.052, 6, 30);
    lip.rotateY(Math.PI / 2);
    lip.translate(s * half * 0.93, 0, 0);
    metal.push(nonIndexed(lip));
    // Split 5-spoke performance alloy pattern (reads wheel rotation vividly)
    for (let i = 0; i < 5; i += 1) {
      for (const spread of [-0.11, 0.11]) {
        const a = (i / 5) * Math.PI * 2 + spread;
        const spoke = new THREE.BoxGeometry(w * 0.14, rimR * 0.92, w * 0.068);
        spoke.rotateX(a);
        spoke.translate(s * half * 0.85, Math.cos(a) * rimR * 0.46, Math.sin(a) * rimR * 0.46);
        metal.push(nonIndexed(spoke));
      }
    }
    const hub = new THREE.CylinderGeometry(rimR * 0.2, rimR * 0.22, w * 0.22, 16);
    hub.rotateZ(Math.PI / 2);
    hub.translate(s * half * 0.9, 0, 0);
    metal.push(nonIndexed(hub));
  }

  const accent: Geo[] = [];
  const disc = new THREE.CylinderGeometry(r * 0.56, r * 0.56, w * 0.1, 28);
  disc.rotateZ(Math.PI / 2);
  accent.push(nonIndexed(disc));
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const vein = new THREE.BoxGeometry(w * 0.12, r * 0.022, r * 0.3);
    vein.rotateX(a);
    vein.translate(0, Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4);
    accent.push(nonIndexed(vein));
  }

  return {
    tyre: mergeAll(tyre) ?? new THREE.BufferGeometry(),
    metal: mergeAll(metal) ?? new THREE.BufferGeometry(),
    disc: mergeAll(accent) ?? new THREE.BufferGeometry(),
  };
}

export type CarModel = {
  /** Root group planted flush on the asphalt at y = roadY. */
  group: THREE.Group;
  /** Sprung chassis group (moves vertically and pitches/rolls independently of the wheels). */
  chassis: THREE.Group;
  /** Spin these around local X to roll the tyres at exact physical distance. */
  wheels: THREE.Object3D[];
  /** Steer these around local Y (front axle knuckles). */
  frontPivots: THREE.Object3D[];
  /** Exact tyre radius for slip-free spin integration. */
  wheelRadius: number;
  length: number;
  width: number;
  paint: THREE.MeshPhysicalMaterial;
  /** Modulate rear brake-light intensity (0 = cruising, 1 = full braking). */
  setBrake(amount: number): void;
  dispose(): void;
};

export function createCarModel(carId: CarId, colorIndex: number, assets: CarAssetCache): CarModel {
  const car: CarSpec = CARS_BY_ID[carId];
  const shape = car.shape;
  const color = car.colors[clampColorIndex(carId, colorIndex)];
  const L = shape.length;
  const W = shape.width;
  const r = shape.wheelRadius;

  const group = new THREE.Group();
  group.name = `car-${carId}`;

  const chassis = new THREE.Group();
  chassis.name = `chassis-${carId}`;
  group.add(chassis);

  // ── materials ─────────────────────────────────────────────────────────────
  const paint = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color.hex),
    metalness: 0.68,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.95,
  });
  const hexLower = color.hex.toLowerCase();
  if (hexLower === "#e8edf4" || hexLower === "#c9c7bd" || hexLower === "#f2f4f8") {
    paint.metalness = 0.24;
    paint.roughness = 0.28;
    paint.envMapIntensity = 1.55;
  }
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x050912,
    metalness: 0.85,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.4,
  });
  const carbon = new THREE.MeshStandardMaterial({
    map: assets.carbon,
    color: 0x1c2029,
    metalness: 0.45,
    roughness: 0.36,
    envMapIntensity: 1.15,
  });
  const rubber = new THREE.MeshStandardMaterial({
    map: assets.tyre,
    bumpMap: assets.tyre,
    bumpScale: 0.015,
    color: 0x262930,
    metalness: 0.04,
    roughness: 0.86,
  });
  const linerMat = new THREE.MeshStandardMaterial({
    color: 0x07080b,
    metalness: 0.05,
    roughness: 0.96,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xc2ccd9,
    metalness: 0.96,
    roughness: 0.14,
    envMapIntensity: 2.1,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x0b0d13,
    metalness: 0.38,
    roughness: 0.65,
  });
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0xe6f0ff,
    metalness: 0.15,
    roughness: 0.06,
    clearcoat: 1.0,
    envMapIntensity: 1.8,
    emissive: 0xcce0ff,
    emissiveIntensity: 0.65,
  });
  const headCore = new THREE.MeshStandardMaterial({
    color: 0xf4f9ff,
    emissive: new THREE.Color(0xeef6ff),
    emissiveIntensity: 3.0,
    roughness: 0.1,
    metalness: 0.0,
  });
  const tailCore = new THREE.MeshStandardMaterial({
    color: 0x620510,
    emissive: new THREE.Color(0xff1428),
    emissiveIntensity: 1.85,
    roughness: 0.12,
    metalness: 0.05,
  });
  const amber = new THREE.MeshStandardMaterial({
    color: 0x663800,
    emissive: new THREE.Color(0xff9a1a),
    emissiveIntensity: 1.25,
    roughness: 0.18,
  });
  const grilleMat = new THREE.MeshStandardMaterial({
    map: assets.mesh,
    color: 0x242a34,
    metalness: 0.72,
    roughness: 0.45,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(WHEEL_COLORS[carId]),
    metalness: 0.92,
    roughness: 0.18,
    envMapIntensity: 1.9,
  });
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x5c6470,
    metalness: 0.85,
    roughness: 0.34,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(CALIPER_COLORS[carId]),
    metalness: 0.35,
    roughness: 0.32,
  });

  const paintParts: Geo[] = [];
  const glassParts: Geo[] = [];
  const carbonParts: Geo[] = [];
  const darkParts: Geo[] = [];
  const chromeParts: Geo[] = [];
  const lensParts: Geo[] = [];
  const headParts: Geo[] = [];
  const tailParts: Geo[] = [];
  const amberParts: Geo[] = [];
  const grilleParts: Geo[] = [];

  // ── the lofted body shell ─────────────────────────────────────────────────
  const axleFrontNx = shape.frontAxle;
  const axleRearNx = shape.rearAxle;
  const archR = r + 0.085;
  const archHalf = archR / L;

  const widthKeys: [number, number][] = [
    [-0.5, 0.8],
    [-0.44, 0.93],
    [-0.3, 1.0],
    [-0.05, 1.0],
    [0.2, 0.99],
    [0.34, 0.92],
    [0.45, 0.74],
    [0.5, 0.58],
  ];

  const bottomOf = (nx: number): number => {
    const [lo] = sampleProfile(shape.body, nx);
    for (const axle of [axleFrontNx, -axleRearNx]) {
      const dz = Math.abs(nx - axle);
      if (dz < archHalf) {
        const zMet = dz * L;
        const archY = r + Math.sqrt(Math.max(0, archR * archR - zMet * zMet));
        return Math.max(lo, archY - 0.02);
      }
    }
    return lo;
  };

  const halfWidthOf = (nx: number): number => {
    const base = (W / 2 - 0.04) * lerpKeys(widthKeys, nx);
    let flare = 0;
    for (const axle of [axleFrontNx, -axleRearNx]) {
      const d = Math.abs(nx - axle) * L;
      flare = Math.max(flare, Math.exp(-(d * d) / (2 * 0.34 * 0.34)) * 0.075);
    }
    return Math.max(0.05, base + flare * (W / 2));
  };

  paintParts.push(
    loft(L, {
      stations: 34,
      ring: 24,
      halfWidth: halfWidthOf,
      bottom: bottomOf,
      top: (nx) => sampleProfile(shape.body, nx)[1],
      roundness: carId === "720s" || carId === "gt3" ? 0.72 : 0.45,
    }),
  );

  // Underbody tray
  darkParts.push(box(W * 0.86, 0.06, L * 0.9, 0, 0.19, 0));

  // ── greenhouse ────────────────────────────────────────────────────────────
  const cabinHalf = W * 0.33;
  glassParts.push(
    loft(L, {
      stations: 22,
      ring: 18,
      halfWidth: (nx) => {
        const [lo, hi] = sampleProfile(shape.cabin, nx);
        if (hi - lo < 0.06) return 0.02;
        return cabinHalf * lerpKeys([[-0.4, 0.92], [-0.2, 1.0], [0.05, 1.0], [0.25, 0.86]], nx);
      },
      bottom: (nx) => sampleProfile(shape.cabin, nx)[0] + 0.012,
      top: (nx) => Math.max(sampleProfile(shape.cabin, nx)[0] + 0.07, sampleProfile(shape.cabin, nx)[1]),
      roundness: 0.95,
    }),
  );
  const roofPeak = shape.cabin.reduce((best, p, i, arr) => (p[1] > arr[best][1] ? i : best), 0);
  const roofNx = shape.cabin[roofPeak][0];
  const roofY = shape.cabin[roofPeak][1];
  paintParts.push(box(cabinHalf * 1.5, 0.07, L * 0.3, 0, roofY + 0.035, -roofNx * L));
  for (const sx of [-1, 1]) {
    paintParts.push(box(0.06, 0.3, 0.09, sx * cabinHalf * 0.98, roofY - 0.14, -roofNx * L + L * 0.11, 0.42));
    paintParts.push(box(0.06, 0.28, 0.09, sx * cabinHalf * 0.98, roofY - 0.13, -roofNx * L - L * 0.12, -0.4));
  }

  // ── shut lines, handles, mirrors, wipers ──────────────────────────────────
  const beltY = (nx: number) => sampleProfile(shape.body, nx)[1];
  for (const sx of [-1, 1]) {
    darkParts.push(box(0.018, 0.42, 0.02, sx * (W / 2 - 0.02), 0.52, -L * 0.02));
    darkParts.push(box(0.018, 0.4, 0.02, sx * (W / 2 - 0.02), 0.52, L * 0.2));
    paintParts.push(box(0.035, 0.05, L * 0.56, sx * (W / 2 - 0.005), beltY(0) - 0.16, L * 0.02));
    chromeParts.push(box(0.03, 0.035, 0.16, sx * (W / 2 + 0.005), beltY(0.05) - 0.1, L * 0.06));
    amberParts.push(box(0.02, 0.04, 0.1, sx * (W / 2 - 0.01), 0.5, -L * 0.3));
    const mirrorY = beltY(-0.02) + 0.06;
    paintParts.push(box(0.05, 0.03, 0.05, sx * (cabinHalf + 0.05), mirrorY, -L * 0.1));
    paintParts.push(box(0.16, 0.075, 0.11, sx * (cabinHalf + 0.14), mirrorY + 0.03, -L * 0.105));
    darkParts.push(box(0.005, 0.055, 0.09, sx * (cabinHalf + 0.22), mirrorY + 0.03, -L * 0.105));
    chromeParts.push(box(0.018, 0.014, L * 0.15, sx * W * 0.13, beltY(0.16) + 0.01, -L * 0.26, 0, 0, -sx * 0.14));
  }
  chromeParts.push(cylZ(0.05, 0.05, 0.02, W / 2 - 0.01, beltY(-0.16) - 0.12, L * 0.16, 10));
  if (carId !== "gt3" && carId !== "aventador") {
    darkParts.push(box(0.05, 0.09, 0.2, 0, roofY + 0.07, -roofNx * L + L * 0.1));
  }

  // ── front end ─────────────────────────────────────────────────────────────
  const noseZ = -L / 2;
  const noseY = sampleProfile(shape.body, 0.5)[1];
  carbonParts.push(box(W * 0.9, 0.045, 0.44, 0, 0.17, noseZ + 0.18));
  carbonParts.push(box(W * 0.92, 0.02, 0.06, 0, 0.2, noseZ + 0.4));
  if (shape.front === "kidney") {
    for (const sx of [-1, 1]) {
      grilleParts.push(box(W * 0.155, 0.3, 0.06, sx * W * 0.115, noseY - 0.24, noseZ + 0.06, 0.2));
      chromeParts.push(box(W * 0.165, 0.022, 0.07, sx * W * 0.115, noseY - 0.1, noseZ + 0.05, 0.2));
      chromeParts.push(box(W * 0.165, 0.022, 0.07, sx * W * 0.115, noseY - 0.36, noseZ + 0.09, 0.2));
    }
    grilleParts.push(box(W * 0.5, 0.1, 0.05, 0, 0.3, noseZ + 0.14));
  } else if (shape.front === "intake") {
    grilleParts.push(box(W * 0.5, 0.16, 0.06, 0, 0.31, noseZ + 0.12));
    for (const sx of [-1, 1]) grilleParts.push(box(W * 0.16, 0.15, 0.05, sx * W * 0.31, 0.38, noseZ + 0.1));
  } else {
    grilleParts.push(box(W * 0.44, 0.12, 0.06, 0, 0.29, noseZ + 0.11));
    for (const sx of [-1, 1]) {
      grilleParts.push(box(W * 0.2, 0.18, 0.05, sx * W * 0.34, 0.42, noseZ + 0.09));
      carbonParts.push(box(W * 0.13, 0.02, 0.22, sx * W * 0.4, 0.36, noseZ + 0.24, 0, 0, sx * 0.2));
      carbonParts.push(box(W * 0.11, 0.02, 0.18, sx * W * 0.4, 0.29, noseZ + 0.28, 0, 0, sx * 0.28));
    }
  }
  if (carId === "gtr") carbonParts.push(box(W * 0.14, 0.09, 0.08, 0, noseY - 0.05, noseZ + 0.06));

  // ── sides: skirts, blades, vents ──────────────────────────────────────────
  for (const sx of [-1, 1]) {
    carbonParts.push(box(W * 0.05, 0.11, L * 0.44, sx * (W / 2 - 0.03), 0.21, L * 0.02));
    if (shape.sideBlade) {
      paintParts.push(box(W * 0.045, 0.34, L * 0.26, sx * (W / 2 - 0.015), 0.6, L * 0.08));
      carbonParts.push(box(W * 0.05, 0.3, L * 0.1, sx * (W / 2 - 0.01), 0.58, L * 0.22));
    }
    carbonParts.push(box(0.03, 0.09, L * 0.1, sx * (W / 2 - 0.02), beltY(axleFrontNx) - 0.18, -axleFrontNx * L + L * 0.1));
  }
  if (shape.ventedHood) {
    const hoodY = sampleProfile(shape.body, 0.32)[1];
    for (const sx of [-1, 1]) {
      carbonParts.push(box(W * 0.17, 0.032, L * 0.15, sx * W * 0.16, hoodY + 0.035, -L * 0.3, -0.07));
      darkParts.push(box(W * 0.15, 0.02, L * 0.13, sx * W * 0.16, hoodY + 0.05, -L * 0.3, -0.07));
    }
  }

  // ── rear end ──────────────────────────────────────────────────────────────
  const tailZ = L / 2;
  carbonParts.push(box(W * 0.76, 0.17, 0.28, 0, 0.24, tailZ - 0.06));
  for (let i = -3; i <= 3; i += 1) carbonParts.push(box(0.032, 0.2, 0.26, i * W * 0.1, 0.22, tailZ - 0.05));
  for (const sx of [-1, 1]) {
    chromeParts.push(cylZ(0.052, 0.06, 0.24, sx * W * 0.22, 0.3, tailZ + 0.02, 14));
    chromeParts.push(cylZ(0.044, 0.05, 0.22, sx * W * 0.3, 0.3, tailZ + 0.01, 14));
    darkParts.push(box(W * 0.14, 0.07, 0.05, sx * W * 0.36, 0.44, tailZ + 0.01));
  }
  darkParts.push(box(W * 0.28, 0.11, 0.04, 0, 0.42, tailZ + 0.02));
  // Subtle illuminated license plate backing
  chromeParts.push(box(W * 0.21, 0.075, 0.012, 0, 0.42, tailZ + 0.042));

  // ── wing ──────────────────────────────────────────────────────────────────
  const deckY = shape.body.filter((p) => p[0] <= -0.26).reduce((m, p) => Math.max(m, p[1]), 0.8) || 0.82;
  if (shape.spoiler === "wing" || shape.spoiler === "whale") {
    const wingY = shape.wingY ?? deckY + 0.22;
    const chord = shape.wingChord ?? 0.32;
    const width = (shape.wingWidth ?? 0.92) * W;
    const wingZ = tailZ - chord * 0.3;
    const plate = new THREE.Shape();
    plate.moveTo(-chord / 2, -0.03);
    plate.quadraticCurveTo(0, 0.055, chord / 2, -0.032);
    plate.lineTo(chord / 2, -0.058);
    plate.quadraticCurveTo(0, 0.008, -chord / 2, -0.058);
    plate.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(plate, {
      depth: width,
      steps: 1,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    wingGeo.rotateY(-Math.PI / 2);
    wingGeo.translate(width / 2, wingY, wingZ);
    carbonParts.push(nonIndexed(wingGeo));
    for (const sx of [-1, 1]) {
      carbonParts.push(box(0.032, shape.spoiler === "whale" ? 0.15 : 0.24, chord * 1.2, sx * (width / 2), wingY + 0.02, wingZ));
      carbonParts.push(box(0.055, Math.max(0.06, wingY - deckY - 0.02), chord * 0.55, sx * W * 0.27, deckY + (wingY - deckY) / 2, wingZ + chord * 0.18));
    }
  } else {
    const chord = shape.wingChord ?? 0.22;
    const width = (shape.wingWidth ?? 0.84) * W;
    const wingY = shape.wingY ?? deckY + 0.05;
    carbonParts.push(box(width, 0.05, chord, 0, wingY, tailZ - chord * 0.55, -0.18));
  }

  // ── lights ────────────────────────────────────────────────────────────────
  const hx = W * 0.3;
  const hy = shape.headY;
  const hz = noseZ + 0.055;
  for (const sx of [-1, 1]) {
    darkParts.push(box(W * 0.22, 0.14, 0.1, sx * hx, hy, hz + 0.03));
  }
  const lb = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0): Geo => box(w, h, d, x, y, z, 0, 0, rz);
  switch (shape.headlight) {
    case "round":
      for (const sx of [-1, 1]) {
        lensParts.push(new THREE.SphereGeometry(0.098, 16, 12).scale(1, 0.86, 0.55).translate(sx * hx, hy, hz));
        const ring = new THREE.TorusGeometry(0.088, 0.014, 6, 20);
        ring.translate(sx * hx, hy, hz - 0.02);
        chromeParts.push(nonIndexed(ring));
        headParts.push(lb(0.05, 0.035, 0.02, sx * hx, hy, hz - 0.05));
      }
      break;
    case "bar":
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.19, 0.05, 0.03, sx * hx, hy, hz, sx * 0.1));
        headParts.push(lb(W * 0.17, 0.022, 0.02, sx * hx, hy - 0.005, hz - 0.02, sx * 0.1));
      }
      break;
    case "y":
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.19, 0.036, 0.03, sx * hx, hy + 0.025, hz, sx * 0.22));
        lensParts.push(lb(W * 0.1, 0.03, 0.03, sx * (hx + 0.05), hy - 0.045, hz, -sx * 0.45));
        headParts.push(lb(W * 0.15, 0.02, 0.02, sx * hx, hy + 0.02, hz - 0.02, sx * 0.22));
      }
      break;
    case "square":
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.2, 0.115, 0.035, sx * hx, hy, hz));
        headParts.push(lb(W * 0.16, 0.07, 0.02, sx * hx, hy, hz - 0.02));
        lensParts.push(lb(W * 0.04, 0.09, 0.03, sx * (hx - W * 0.07), hy, hz - 0.004));
      }
      break;
    case "twin":
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.135, 0.034, 0.03, sx * hx, hy + 0.045, hz, sx * 0.1));
        lensParts.push(lb(W * 0.135, 0.034, 0.03, sx * hx, hy - 0.04, hz, sx * 0.1));
        headParts.push(lb(W * 0.11, 0.02, 0.02, sx * hx, hy + 0.045, hz - 0.02, sx * 0.1));
      }
      break;
    case "slit":
    default:
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.23, 0.032, 0.028, sx * hx, hy, hz, sx * 0.16));
        lensParts.push(lb(0.03, 0.115, 0.028, sx * (hx + W * 0.1), hy - 0.05, hz - 0.008, -sx * 0.2));
        headParts.push(lb(W * 0.19, 0.018, 0.02, sx * hx, hy, hz - 0.02, sx * 0.16));
      }
      break;
  }

  const ty = shape.tailY;
  const tz = tailZ + 0.03;
  for (const sx of [-1, 1]) darkParts.push(box(W * 0.3, 0.13, 0.06, sx * W * 0.28, ty, tz - 0.01));
  switch (shape.tail) {
    case "y":
      tailParts.push(box(W * 0.7, 0.042, 0.03, 0, ty, tz));
      for (const sx of [-1, 1]) {
        tailParts.push(lb(W * 0.1, 0.085, 0.03, sx * W * 0.33, ty + 0.03, tz, sx * 0.5));
        tailParts.push(lb(W * 0.11, 0.034, 0.03, sx * W * 0.15, ty - 0.06, tz, -sx * 0.3));
      }
      break;
    case "bar":
      tailParts.push(box(W * 0.78, 0.052, 0.035, 0, ty, tz));
      break;
    case "round":
      for (const sx of [-1, 1]) {
        const g = new THREE.CylinderGeometry(0.072, 0.072, 0.045, 16);
        g.rotateX(Math.PI / 2);
        g.translate(sx * hx, ty, tz - 0.008);
        tailParts.push(g);
        const ring = new THREE.TorusGeometry(0.064, 0.01, 6, 18);
        ring.translate(sx * hx, ty, tz + 0.012);
        chromeParts.push(nonIndexed(ring));
      }
      break;
    case "quad":
      for (const sx of [-1, 1]) {
        for (const dx of [0.23, 0.35]) {
          const g = new THREE.SphereGeometry(0.062, 14, 10);
          g.scale(1, 1, 0.5);
          g.translate(sx * W * dx, ty, tz);
          tailParts.push(g);
        }
      }
      break;
    case "twin":
      for (const sx of [-1, 1]) tailParts.push(box(W * 0.26, 0.058, 0.032, sx * W * 0.26, ty, tz));
      break;
    case "slit":
    default:
      for (const sx of [-1, 1]) {
        tailParts.push(lb(W * 0.24, 0.044, 0.028, sx * W * 0.27, ty, tz, sx * 0.1));
        tailParts.push(lb(0.032, 0.095, 0.028, sx * W * 0.36, ty - 0.05, tz - 0.008));
      }
      tailParts.push(box(W * 0.2, 0.024, 0.028, 0, ty + 0.01, tz));
      break;
  }

  // ── assemble sprung chassis ───────────────────────────────────────────────
  const addToChassis = (geos: Geo[], material: THREE.Material, name: string, shadows = true) => {
    const merged = mergeAll(geos);
    if (!merged) return null;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    chassis.add(mesh);
    return mesh;
  };

  addToChassis(paintParts, paint, "body");
  addToChassis(glassParts, glass, "glass", false);
  addToChassis(carbonParts, carbon, "carbon");
  addToChassis(darkParts, dark, "dark");
  addToChassis(chromeParts, chrome, "chrome", false);
  addToChassis(lensParts, lens, "lens", false);
  addToChassis(headParts, headCore, "headcore", false);
  addToChassis(tailParts, tailCore, "tailcore", false);
  addToChassis(amberParts, amber, "markers", false);
  addToChassis(grilleParts, grilleMat, "grille", false);

  // ── unsprung wheels (planted directly on root group) + chassis arches ────
  const parts = wheelParts(r, shape.tireWidth);
  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  const archGeos: Geo[] = [];
  const linerGeos: Geo[] = [];

  for (const sx of [-1, 1]) {
    for (const [zAxle, isFront] of [[-axleFrontNx * L, true], [axleRearNx * L, false]] as [number, boolean][]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (W / 2 - 0.1), r, zAxle);
      const spinner = new THREE.Group();
      const tyre = new THREE.Mesh(parts.tyre, rubber);
      tyre.castShadow = true;
      const rim = new THREE.Mesh(parts.metal, rimMat);
      rim.castShadow = true;
      const disc = new THREE.Mesh(parts.disc, discMat);
      spinner.add(tyre, rim, disc);
      const caliper = new THREE.Mesh(parts.disc, caliperMat);
      caliper.scale.set(0.4, 0.44, 0.44);
      caliper.position.set(-sx * shape.tireWidth * 0.3, r * 0.22, 0);
      pivot.add(spinner, caliper);
      // Wheels attach directly to root `group` so tyres never lift off asphalt!
      group.add(pivot);
      wheels.push(spinner);
      if (isFront) frontPivots.push(pivot);

      // Wheel well liner & painted lip move with the sprung chassis
      const liner = new THREE.CylinderGeometry(archR * 0.99, archR * 0.99, shape.tireWidth + 0.14, 18, 1, true, 0, Math.PI);
      liner.rotateZ(Math.PI / 2);
      liner.translate(sx * (W / 2 - 0.1), r, zAxle);
      linerGeos.push(nonIndexed(liner));

      const lip = new THREE.TorusGeometry(archR, 0.028, 6, 26, Math.PI);
      lip.rotateY(Math.PI / 2);
      lip.rotateX(Math.PI);
      lip.translate(sx * (W / 2 - 0.1), r, zAxle);
      archGeos.push(nonIndexed(lip));
    }
  }
  addToChassis(archGeos, paint, "archlip");
  addToChassis(linerGeos, linerMat, "liner", false);

  // ── tight grounded ambient-occlusion contact shadow ──────────────────────
  const shadowMat = new THREE.MeshBasicMaterial({
    map: assets.shadow,
    color: 0x000000,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.24, L * 1.1), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.018;
  shadow.renderOrder = 1;
  group.add(shadow);

  const setBrake = (amount: number) => {
    const a = Math.max(0, Math.min(1, amount));
    tailCore.emissiveIntensity = 1.85 + a * 3.2;
  };

  const dispose = () => {
    const seenGeo = new Set<unknown>();
    const seenMat = new Set<unknown>();
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry instanceof THREE.BufferGeometry && !seenGeo.has(mesh.geometry)) {
        mesh.geometry.dispose();
        seenGeo.add(mesh.geometry);
      }
      const mat = (obj as unknown as { material?: THREE.Material | THREE.Material[] }).material;
      if (!mat) return;
      (Array.isArray(mat) ? mat : [mat]).forEach((m) => {
        if (m && !seenMat.has(m)) {
          m.dispose();
          seenMat.add(m);
        }
      });
    });
  };

  return {
    group,
    chassis,
    wheels,
    frontPivots,
    wheelRadius: r,
    length: L,
    width: W,
    paint,
    setBrake,
    dispose,
  };
}

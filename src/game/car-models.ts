import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CARS_BY_ID, clampColorIndex, type CarId, type CarSpec } from "@/lib/cars";

/**
 * Procedural car builder.
 *
 * The shell is a LOFT, not an extrusion: the side silhouette is sampled at 30
 * stations along the length and each station gets its own rounded cross section
 * whose width, floor height and roof height are driven by the car's real
 * proportions. That produces a nose that tapers, haunches that flare over the
 * arches, a cabin that narrows toward the roof, and genuine wheel arch openings
 * cut into the body. Add panel shut lines, light housings, a carbon aero kit,
 * 3D wheels with discs and calipers, and clearcoat paint, and the car stops
 * reading as a toy.
 */

export const WHEEL_COLORS: Record<CarId, string> = {
  aventador: "#c9a24a",
  m4: "#c3cad6",
  gt3: "#d6ae5c",
  gtr: "#9aa3b0",
  "720s": "#565d66",
  r8: "#caced6",
};

export const CALIPER_COLORS: Record<CarId, string> = {
  aventador: "#ff2d7a",
  m4: "#22e5ff",
  gt3: "#ffe14d",
  gtr: "#ff7a18",
  "720s": "#ff3c6e",
  r8: "#22e5ff",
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
    const nx = 0.5 - t; // +0.5 nose → -0.5 tail
    const z = -nx * length;
    const hw = Math.max(0.02, opts.halfWidth(nx));
    const yb = opts.bottom(nx);
    const yt = Math.max(yb + 0.05, opts.top(nx));
    const h = yt - yb;

    // Cross section control points: flat floor, bulging flank, tapered roof.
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

  // Guarantee outward facing normals regardless of winding assumptions.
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

function glowTexture(): THREE.Texture {
  const ctx = canvasCtx(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.2, "rgba(255,255,255,0.66)");
  g.addColorStop(0.48, "rgba(255,255,255,0.2)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function beamTexture(): THREE.Texture {
  const ctx = canvasCtx(64, 256);
  const v = ctx.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, "rgba(255,255,255,0.9)");
  v.addColorStop(0.4, "rgba(255,255,255,0.34)");
  v.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, 64, 256);
  ctx.globalCompositeOperation = "destination-in";
  const h = ctx.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, "rgba(255,255,255,0)");
  h.addColorStop(0.5, "rgba(255,255,255,1)");
  h.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shadowTexture(): THREE.Texture {
  const ctx = canvasCtx(256, 256);
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  g.addColorStop(0, "rgba(0,0,0,0.85)");
  g.addColorStop(0.55, "rgba(0,0,0,0.45)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function tyreTexture(): THREE.Texture {
  const size = 256;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#0b0b0d";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(255,255,255,0.055)";
  ctx.lineWidth = 3;
  for (let i = 0; i < size; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.16);
  ctx.lineTo(size, size * 0.16);
  ctx.moveTo(0, size * 0.84);
  ctx.lineTo(size, size * 0.84);
  ctx.stroke();
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Grille / intake mesh texture. */
function meshTexture(): THREE.Texture {
  const size = 128;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#050506";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(190,200,215,0.5)";
  ctx.lineWidth = 3;
  for (let y = 6; y < size; y += 12) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CarAssetCache {
  readonly glow: THREE.Texture;
  readonly beam: THREE.Texture;
  readonly shadow: THREE.Texture;
  readonly tyre: THREE.Texture;
  readonly mesh: THREE.Texture;

  constructor() {
    this.glow = glowTexture();
    this.beam = beamTexture();
    this.shadow = shadowTexture();
    this.tyre = tyreTexture();
    this.mesh = meshTexture();
  }

  dispose(): void {
    this.glow.dispose();
    this.beam.dispose();
    this.shadow.dispose();
    this.tyre.dispose();
    this.mesh.dispose();
  }
}

// ── wheels ──────────────────────────────────────────────────────────────────
function wheelParts(radius: number, width: number) {
  const r = radius;
  const w = width;
  const rimR = r * 0.68;
  const half = w / 2;

  const tyre: Geo[] = [];
  const outer = new THREE.CylinderGeometry(r, r, w, 34, 1, true);
  outer.rotateZ(Math.PI / 2);
  tyre.push(nonIndexed(outer));
  for (const s of [-1, 1]) {
    const face = new THREE.RingGeometry(rimR * 1.02, r, 34, 1);
    face.rotateY(Math.PI / 2);
    face.translate(s * half, 0, 0);
    tyre.push(nonIndexed(face));
  }

  const metal: Geo[] = [];
  const barrel = new THREE.CylinderGeometry(rimR * 0.9, rimR * 0.9, w * 0.96, 28, 1, true);
  barrel.rotateZ(Math.PI / 2);
  metal.push(nonIndexed(barrel));
  for (const s of [-1, 1]) {
    const lip = new THREE.TorusGeometry(rimR * 0.94, w * 0.05, 6, 30);
    lip.rotateY(Math.PI / 2);
    lip.translate(s * half * 0.92, 0, 0);
    metal.push(nonIndexed(lip));
    for (let i = 0; i < 5; i += 1) {
      for (const spread of [-0.1, 0.1]) {
        const a = (i / 5) * Math.PI * 2 + spread;
        const spoke = new THREE.BoxGeometry(w * 0.13, rimR * 0.92, w * 0.06);
        spoke.rotateX(a);
        spoke.translate(s * half * 0.84, Math.cos(a) * rimR * 0.46, Math.sin(a) * rimR * 0.46);
        metal.push(nonIndexed(spoke));
      }
    }
    const hub = new THREE.CylinderGeometry(rimR * 0.19, rimR * 0.21, w * 0.2, 16);
    hub.rotateZ(Math.PI / 2);
    hub.translate(s * half * 0.9, 0, 0);
    metal.push(nonIndexed(hub));
  }

  const accent: Geo[] = [];
  const disc = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w * 0.1, 28);
  disc.rotateZ(Math.PI / 2);
  accent.push(nonIndexed(disc));
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const vein = new THREE.BoxGeometry(w * 0.12, r * 0.02, r * 0.3);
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
  group: THREE.Group;
  /** Spin these to roll the wheels. */
  wheels: THREE.Object3D[];
  /** Steer these (front axle pivots). */
  frontPivots: THREE.Object3D[];
  underglow: THREE.Mesh;
  beam: THREE.Mesh;
  paint: THREE.MeshPhysicalMaterial;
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

  // ── materials ─────────────────────────────────────────────────────────────
  const paint = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color.hex),
    metalness: 0.62,
    roughness: 0.26,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 2.3,
  });
  if (color.hex.toLowerCase() === "#e8edf4" || color.hex.toLowerCase() === "#c9c7bd") {
    paint.metalness = 0.25;
    paint.roughness = 0.34;
    paint.envMapIntensity = 1.7;
  }
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x060a12,
    metalness: 0.92,
    roughness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.8,
  });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x0a0b0f, metalness: 0.55, roughness: 0.42, envMapIntensity: 1.1 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x050507, metalness: 0.05, roughness: 0.95 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xa8b2c2, metalness: 0.96, roughness: 0.14, envMapIntensity: 2.4 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x090a0e, metalness: 0.4, roughness: 0.7 });
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0xdfeaff,
    metalness: 0.2,
    roughness: 0.08,
    clearcoat: 1,
    envMapIntensity: 2,
    emissive: 0xbcd4ff,
    emissiveIntensity: 0.5,
  });
  const tailLens = new THREE.MeshPhysicalMaterial({
    color: 0x3a0410,
    metalness: 0.2,
    roughness: 0.1,
    clearcoat: 1,
    envMapIntensity: 1.6,
    emissive: 0xff1e38,
    emissiveIntensity: 1.5,
  });
  const headCore = new THREE.MeshBasicMaterial({ color: 0xf2f8ff, toneMapped: false });
  const tailCore = new THREE.MeshBasicMaterial({ color: 0xff2436, toneMapped: false });
  const amber = new THREE.MeshBasicMaterial({ color: 0xffa021, toneMapped: false });
  const grilleMat = new THREE.MeshStandardMaterial({ map: assets.mesh, color: 0x2a2f38, metalness: 0.7, roughness: 0.5 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(WHEEL_COLORS[carId]),
    metalness: 0.94,
    roughness: 0.2,
    envMapIntensity: 2,
  });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x41474f, metalness: 0.8, roughness: 0.38 });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(CALIPER_COLORS[carId]),
    metalness: 0.4,
    roughness: 0.35,
    emissive: new THREE.Color(CALIPER_COLORS[carId]),
    emissiveIntensity: 0.2,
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
  const archHalf = archR / L; // in nx units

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
    // Wheel arch relief: lift the floor over each axle.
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
    // Flared haunches over the arches.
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

  // Underbody so nothing shows through from below.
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
  // Body coloured roof band and pillars over the glass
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
    // door seam + hood seam as thin dark grooves
    darkParts.push(box(0.018, 0.42, 0.02, sx * (W / 2 - 0.02), 0.52, -L * 0.02));
    darkParts.push(box(0.018, 0.4, 0.02, sx * (W / 2 - 0.02), 0.52, L * 0.2));
    // shoulder crease
    paintParts.push(box(0.035, 0.05, L * 0.56, sx * (W / 2 - 0.005), beltY(0) - 0.16, L * 0.02));
    // door handle
    chromeParts.push(box(0.03, 0.035, 0.16, sx * (W / 2 + 0.005), beltY(0.05) - 0.1, L * 0.06));
    // side marker
    amberParts.push(box(0.02, 0.04, 0.1, sx * (W / 2 - 0.01), 0.5, -L * 0.3));
    // mirror
    const mirrorY = beltY(-0.02) + 0.06;
    paintParts.push(box(0.05, 0.03, 0.05, sx * (cabinHalf + 0.05), mirrorY, -L * 0.1));
    paintParts.push(box(0.16, 0.075, 0.11, sx * (cabinHalf + 0.14), mirrorY + 0.03, -L * 0.105));
    darkParts.push(box(0.005, 0.055, 0.09, sx * (cabinHalf + 0.22), mirrorY + 0.03, -L * 0.105));
    // wiper
    chromeParts.push(box(0.018, 0.014, L * 0.15, sx * W * 0.13, beltY(0.16) + 0.01, -L * 0.26, 0, 0, -sx * 0.14));
  }
  // fuel cap and shark fin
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
    // front fender vent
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
    darkParts.push(box(W * 0.14, 0.07, 0.05, sx * W * 0.36, 0.44, tailZ + 0.01));
  }
  darkParts.push(box(W * 0.26, 0.1, 0.04, 0, 0.4, tailZ + 0.02)); // plate recess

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
    wingGeo.translate(0, wingY, 0);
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
    // dark housing behind every lens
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
        lensParts.push(lb(W * 0.1, 0.085, 0.03, sx * W * 0.33, ty + 0.03, tz, sx * 0.5));
        lensParts.push(lb(W * 0.11, 0.034, 0.03, sx * W * 0.15, ty - 0.06, tz, -sx * 0.3));
      }
      break;
    case "bar":
      tailParts.push(box(W * 0.76, 0.055, 0.035, 0, ty, tz));
      break;
    case "round":
      for (const sx of [-1, 1]) {
        const g = new THREE.CylinderGeometry(0.07, 0.07, 0.045, 16);
        g.rotateX(Math.PI / 2);
        g.translate(sx * hx, ty, tz - 0.008);
        tailParts.push(g);
        const ring = new THREE.TorusGeometry(0.062, 0.01, 6, 18);
        ring.translate(sx * hx, ty, tz + 0.012);
        chromeParts.push(nonIndexed(ring));
      }
      break;
    case "quad":
      for (const sx of [-1, 1]) {
        for (const dx of [0.23, 0.35]) {
          const g = new THREE.SphereGeometry(0.06, 14, 10);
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

  // ── assemble ──────────────────────────────────────────────────────────────
  const add = (geos: Geo[], material: THREE.Material, name: string, shadows = true) => {
    const merged = mergeAll(geos);
    if (!merged) return null;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = shadows;
    mesh.receiveShadow = false;
    group.add(mesh);
    return mesh;
  };

  add(paintParts, paint, "body");
  add(glassParts, glass, "glass");
  add(carbonParts, carbon, "carbon");
  add(darkParts, dark, "dark");
  add(chromeParts, chrome, "chrome");
  add(lensParts, carId === "gt3" || shape.tail === "round" ? lens : lens, "lens");
  add(headParts, headCore, "headcore", false);
  add(tailParts, tailCore, "tailcore", false);
  add(amberParts, amber, "markers", false);
  add(grilleParts, grilleMat, "grille");
  void tailLens;

  // ── wheels, arches, liners ────────────────────────────────────────────────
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
      group.add(pivot);
      wheels.push(spinner);
      if (isFront) frontPivots.push(pivot);

      // dark wheel well liner so the arch never shows sky
      const liner = new THREE.CylinderGeometry(archR * 0.99, archR * 0.99, shape.tireWidth + 0.14, 18, 1, true, 0, Math.PI);
      liner.rotateZ(Math.PI / 2);
      liner.translate(sx * (W / 2 - 0.1), r, zAxle);
      linerGeos.push(nonIndexed(liner));

      // painted arch lip
      const lip = new THREE.TorusGeometry(archR, 0.028, 6, 26, Math.PI);
      lip.rotateY(Math.PI / 2);
      lip.rotateX(Math.PI);
      lip.translate(sx * (W / 2 - 0.1), r, zAxle);
      archGeos.push(nonIndexed(lip));
    }
  }
  add(archGeos, paint, "archlip");
  add(linerGeos, rubber, "liner", false);

  // ── underglow, shadow, beams ──────────────────────────────────────────────
  const underMat = new THREE.MeshBasicMaterial({
    map: assets.glow,
    color: new THREE.Color(color.accent),
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const underglow = new THREE.Mesh(new THREE.PlaneGeometry(W * 2.2, L * 1.45), underMat);
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.035;
  underglow.renderOrder = 1;
  group.add(underglow);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: assets.shadow,
    color: 0x000000,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    toneMapped: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.55, L * 1.2), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  group.add(shadow);

  const beamNear = noseZ + 0.1;
  const beamFar = noseZ - 22;
  const beamPos: number[] = [];
  const beamUv: number[] = [];
  for (const sx of [-1, 1]) {
    const cx = sx * hx;
    const quad: [number, number, number, number, number][] = [
      [cx - 0.34, 0.045, beamNear, 0, 1],
      [cx + 0.34, 0.045, beamNear, 1, 1],
      [cx + 3.1, 0.045, beamFar, 1, 0],
      [cx - 0.34, 0.045, beamNear, 0, 1],
      [cx + 3.1, 0.045, beamFar, 1, 0],
      [cx - 3.1, 0.045, beamFar, 0, 0],
    ];
    for (const [x, y, z, u, v] of quad) {
      beamPos.push(x, y, z);
      beamUv.push(u, v);
    }
  }
  const beamGeo = new THREE.BufferGeometry();
  beamGeo.setAttribute("position", new THREE.Float32BufferAttribute(beamPos, 3));
  beamGeo.setAttribute("uv", new THREE.Float32BufferAttribute(beamUv, 2));
  const beamMat = new THREE.MeshBasicMaterial({
    map: assets.beam,
    color: 0xc6dcff,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.renderOrder = 1;
  group.add(beam);

  const headSpriteMat = new THREE.SpriteMaterial({
    map: assets.glow,
    color: 0xe2eeff,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  for (const sx of [-1, 1]) {
    const s = new THREE.Sprite(headSpriteMat);
    s.position.set(sx * hx, hy * 0.9, noseZ + 0.02);
    s.scale.set(0.78, 0.6, 1);
    group.add(s);
  }
  const tailSpriteMat = new THREE.SpriteMaterial({
    map: assets.glow,
    color: 0xff2138,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const tailSprite = new THREE.Sprite(tailSpriteMat);
  tailSprite.position.set(0, ty, tailZ + 0.12);
  tailSprite.scale.set(2.3, 0.9, 1);
  group.add(tailSprite);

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

  return { group, wheels, frontPivots, underglow, beam, paint, dispose };
}

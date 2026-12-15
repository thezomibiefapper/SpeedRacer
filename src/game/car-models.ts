import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CARS_BY_ID, clampColorIndex, type CarId, type CarSpec } from "@/lib/cars";

/**
 * Need for Speed inspired procedural widebody supercar & street-tuner builder.
 *
 * Hierarchy:
 * - `group` (root): sits flush on the asphalt (y = 0 at tire contact patch).
 *   Unsprung wheels, steering knuckles, brake assemblies, and tight AO contact
 *   shadow attach here so tyres stay 100% locked to the road surface.
 * - `chassis` (child of `group`): sprung lofted bodywork, widebody overfenders,
 *   carbon aero splitters/diffusers/swan-neck GT wing, burnt-titanium exhausts
 *   with shift-backfire cones, rear louver engine bay, custom license plate,
 *   and LED lightbars, squatting, diving, rolling, and absorbing pavement joints.
 */

export const WHEEL_COLORS: Record<CarId, string> = {
  aventador: "#d4af5a",
  m4: "#cfd6e3",
  gt3: "#d9b462",
  gtr: "#c9a554",
  "720s": "#646d7a",
  r8: "#d5dbe6",
};

export const CALIPER_COLORS: Record<CarId, string> = {
  aventador: "#ff2442",
  m4: "#1d9bf0",
  gt3: "#f5c418",
  gtr: "#ff6b1a",
  "720s": "#ff2e4d",
  r8: "#1d9bf0",
};

const PLATE_TEXT: Record<CarId, string> = {
  gtr: "R34 GODZ",
  m4: "M4 NIGHT",
  r8: "V10 APEX",
  gt3: "GT3 RS",
  "720s": "720 V8",
  aventador: "SVJ V12",
};

type Geo = THREE.BufferGeometry;
type Pt = [number, number];

// ── geometry helpers ────────────────────────────────────────────────────────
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

function cylZ(rTop: number, rBot: number, len: number, x: number, y: number, z: number, seg = 14, rx = 0): Geo {
  const g = new THREE.CylinderGeometry(Math.max(0.001, rTop), Math.max(0.001, rBot), Math.max(0.001, len), seg);
  g.rotateX(Math.PI / 2);
  if (rx) g.rotateZ(rx);
  g.translate(x, y, z);
  return g;
}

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
  stations: number;
  ring: number;
  halfWidth: (nx: number) => number;
  bottom: (nx: number) => number;
  top: (nx: number) => number;
  roundness?: number;
};

function loft(length: number, opts: LoftOptions): Geo {
  const N = Math.max(4, opts.stations);
  const K = Math.max(8, opts.ring);
  const roundness = opts.roundness ?? 0.5;

  const positions: number[] = [];
  const uvs: number[] = [];
  const rings: THREE.Vector3[][] = [];

  for (let i = 0; i < N; i += 1) {
    const t = i / (N - 1);
    const nx = 0.5 - t;
    const z = -nx * length;
    const hw = Math.max(0.02, opts.halfWidth(nx));
    const yb = opts.bottom(nx);
    const yt = Math.max(yb + 0.05, opts.top(nx));
    const h = yt - yb;

    // Sculpted widebody shoulder & taut rocker undercut
    const shoulder = yb + h * (0.54 + roundness * 0.08);
    const belt = yb + h * (0.82 - roundness * 0.05);
    const ctrl: THREE.Vector3[] = [
      new THREE.Vector3(-hw * 0.92, yb, z),
      new THREE.Vector3(-hw * 1.02, yb + h * 0.16, z),
      new THREE.Vector3(-hw * (1.03 + 0.03 * roundness), shoulder, z),
      new THREE.Vector3(-hw * (0.97 - 0.05 * roundness), belt, z),
      new THREE.Vector3(-hw * (0.68 - 0.09 * roundness), yt - h * 0.025, z),
      new THREE.Vector3(0, yt, z),
      new THREE.Vector3(hw * (0.68 - 0.09 * roundness), yt - h * 0.025, z),
      new THREE.Vector3(hw * (0.97 - 0.05 * roundness), belt, z),
      new THREE.Vector3(hw * (1.03 + 0.03 * roundness), shoulder, z),
      new THREE.Vector3(hw * 1.02, yb + h * 0.16, z),
      new THREE.Vector3(hw * 0.92, yb, z),
      new THREE.Vector3(0, yb - 0.005, z),
    ];
    const curve = new THREE.CatmullRomCurve3(ctrl, true, "catmullrom", 0.42);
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

// ── procedural textures ─────────────────────────────────────────────────────
function canvasCtx(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return ctx;
}

function contactShadowTexture(): THREE.Texture {
  const w = 256;
  const h = 512;
  const ctx = canvasCtx(w, h);
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.filter = "blur(22px)";
  ctx.fillStyle = "rgba(0, 0, 0, 0.78)";
  ctx.beginPath();
  ctx.roundRect(34, 30, w - 68, h - 60, 42);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.filter = "blur(10px)";
  ctx.fillStyle = "rgba(0, 0, 0, 0.94)";
  ctx.beginPath();
  ctx.roundRect(50, 56, w - 100, h - 112, 26);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.filter = "blur(6px)";
  ctx.fillStyle = "rgba(0, 0, 0, 1)";
  for (const [px, py] of [
    [52, 114],
    [w - 52, 114],
    [52, h - 114],
    [w - 52, h - 114],
  ] as [number, number][]) {
    ctx.beginPath();
    ctx.ellipse(px, py, 22, 42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function tyreTexture(): THREE.Texture {
  const size = 256;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#121318";
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = "#050608";
  for (const x of [0.21, 0.41, 0.59, 0.79]) {
    ctx.fillRect(x * size - 4, 0, 8, size);
  }

  ctx.strokeStyle = "#2c303a";
  ctx.lineWidth = 4;
  for (let y = 0; y < size; y += 14) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size * 0.2, y + 7);
    ctx.moveTo(size, y);
    ctx.lineTo(size * 0.8, y + 7);
    ctx.stroke();

    ctx.strokeStyle = "#222630";
    ctx.beginPath();
    ctx.moveTo(size * 0.26, y + 2);
    ctx.lineTo(size * 0.39, y + 8);
    ctx.moveTo(size * 0.74, y + 2);
    ctx.lineTo(size * 0.61, y + 8);
    ctx.stroke();
    ctx.strokeStyle = "#2c303a";
  }

  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Sidewall racing stencil ring so wheel rotation pops visibly in chase cam. */
function sidewallTexture(): THREE.Texture {
  const size = 256;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#121318";
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.strokeStyle = "rgba(235,240,248,0.68)";
  ctx.lineWidth = 4.5;
  for (const baseAngle of [0, Math.PI]) {
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.42, baseAngle - 0.55, baseAngle + 0.55);
    ctx.stroke();
  }
  ctx.restore();

  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function carbonTexture(): THREE.Texture {
  const size = 64;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#0f1117";
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = diag ? "#1d212b" : "#0a0c10";
      ctx.fillRect(x, y, 4, 4);
      ctx.fillStyle = diag ? "#0d0f15" : "#242936";
      ctx.fillRect(x + 4, y + 4, 4, 4);
    }
  }
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 8);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function meshTexture(): THREE.Texture {
  const size = 128;
  const ctx = canvasCtx(size, size);
  ctx.fillStyle = "#050608";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(175,190,210,0.48)";
  ctx.lineWidth = 2.5;
  for (let y = 6; y < size; y += 11) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let x = 6; x < size; x += 12) {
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

function licensePlateTexture(label: string): THREE.Texture {
  const w = 256;
  const h = 96;
  const ctx = canvasCtx(w, h);
  ctx.fillStyle = "#0e121c";
  ctx.fillRect(0, 0, w, h);

  // Subtle metallic sunset-strip NFS header bar
  const bar = ctx.createLinearGradient(0, 0, w, 0);
  bar.addColorStop(0, "#ff2d7a");
  bar.addColorStop(0.55, "#ff7a18");
  bar.addColorStop(1, "#22e5ff");
  ctx.fillStyle = bar;
  ctx.fillRect(8, 8, w - 16, 12);

  ctx.strokeStyle = "rgba(235,242,252,0.75)";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  ctx.fillStyle = "#eef4fc";
  ctx.font = "900 40px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, w / 2, h * 0.62);

  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CarAssetCache {
  readonly shadow: THREE.Texture;
  readonly tyre: THREE.Texture;
  readonly sidewall: THREE.Texture;
  readonly carbon: THREE.Texture;
  readonly mesh: THREE.Texture;
  readonly plates: Record<CarId, THREE.Texture>;

  constructor() {
    this.shadow = contactShadowTexture();
    this.tyre = tyreTexture();
    this.sidewall = sidewallTexture();
    this.carbon = carbonTexture();
    this.mesh = meshTexture();
    this.plates = {
      gtr: licensePlateTexture(PLATE_TEXT.gtr),
      m4: licensePlateTexture(PLATE_TEXT.m4),
      r8: licensePlateTexture(PLATE_TEXT.r8),
      gt3: licensePlateTexture(PLATE_TEXT.gt3),
      "720s": licensePlateTexture(PLATE_TEXT["720s"]),
      aventador: licensePlateTexture(PLATE_TEXT.aventador),
    };
  }

  dispose(): void {
    this.shadow.dispose();
    this.tyre.dispose();
    this.sidewall.dispose();
    this.carbon.dispose();
    this.mesh.dispose();
    Object.values(this.plates).forEach((t) => t.dispose());
  }
}

// ── deep-dish concave NFS racing wheels ─────────────────────────────────────
function wheelParts(radius: number, width: number) {
  const r = radius;
  const w = width;
  const rimR = r * 0.72;
  const half = w / 2;

  const tyreOuter = new THREE.CylinderGeometry(r, r, w, 36, 1, true);
  tyreOuter.rotateZ(Math.PI / 2);

  const sidewallGeos: Geo[] = [];
  for (const s of [-1, 1]) {
    const face = new THREE.RingGeometry(rimR * 1.0, r, 36, 1);
    face.rotateY(s === 1 ? Math.PI / 2 : -Math.PI / 2);
    face.translate(s * half, 0, 0);
    sidewallGeos.push(nonIndexed(face));
  }

  const lipGeos: Geo[] = [];
  const spokeGeos: Geo[] = [];

  const barrel = new THREE.CylinderGeometry(rimR * 0.94, rimR * 0.94, w * 0.96, 30, 1, true);
  barrel.rotateZ(Math.PI / 2);
  lipGeos.push(nonIndexed(barrel));

  for (const s of [-1, 1]) {
    // Deep machined chrome outer step-lip
    const outerLip = new THREE.TorusGeometry(rimR * 0.97, w * 0.056, 8, 32);
    outerLip.rotateY(Math.PI / 2);
    outerLip.translate(s * half * 0.95, 0, 0);
    lipGeos.push(nonIndexed(outerLip));

    // Concave split 5-spoke Y-pattern (recessed hub for authentic NFS deep-dish stance!)
    for (let i = 0; i < 5; i += 1) {
      for (const spread of [-0.14, 0.14]) {
        const a = (i / 5) * Math.PI * 2 + spread;
        const spoke = new THREE.BoxGeometry(w * 0.13, rimR * 0.94, w * 0.062);
        // Angle spoke inward toward recessed center hub
        spoke.rotateZ(s * 0.18);
        spoke.rotateX(a);
        spoke.translate(s * half * 0.72, Math.cos(a) * rimR * 0.46, Math.sin(a) * rimR * 0.46);
        spokeGeos.push(nonIndexed(spoke));
      }
    }
    const hub = new THREE.CylinderGeometry(rimR * 0.21, rimR * 0.23, w * 0.2, 16);
    hub.rotateZ(Math.PI / 2);
    hub.translate(s * half * 0.62, 0, 0);
    spokeGeos.push(nonIndexed(hub));
  }

  const discGeos: Geo[] = [];
  const disc = new THREE.CylinderGeometry(r * 0.59, r * 0.59, w * 0.09, 28);
  disc.rotateZ(Math.PI / 2);
  discGeos.push(nonIndexed(disc));
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2;
    const slot = new THREE.BoxGeometry(w * 0.11, r * 0.018, r * 0.28);
    slot.rotateX(a);
    slot.translate(0, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42);
    discGeos.push(nonIndexed(slot));
  }

  return {
    tyre: nonIndexed(tyreOuter),
    sidewall: mergeAll(sidewallGeos) ?? new THREE.BufferGeometry(),
    lip: mergeAll(lipGeos) ?? new THREE.BufferGeometry(),
    spokes: mergeAll(spokeGeos) ?? new THREE.BufferGeometry(),
    disc: mergeAll(discGeos) ?? new THREE.BufferGeometry(),
  };
}

export type CarModel = {
  group: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  wheelRadius: number;
  length: number;
  width: number;
  paint: THREE.MeshPhysicalMaterial;
  /** Modulate rear brake-light & heated rotor glow (0 = cruise, 1 = full brake). */
  setBrake(amount: number): void;
  /** Brief titanium exhaust backfire pop on hard gear shifts (0 = off, 1 = peak flash). */
  setBackfire(intensity: number): void;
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

  // ── Frostbite / NFS-grade automotive materials ────────────────────────────
  const paint = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color.hex),
    metalness: 0.74,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.035,
    envMapIntensity: 2.35,
  });
  const hexLower = color.hex.toLowerCase();
  if (hexLower === "#e8edf4" || hexLower === "#c9c7bd" || hexLower === "#f2f4f8") {
    paint.metalness = 0.28;
    paint.roughness = 0.24;
    paint.envMapIntensity = 1.85;
  }

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x050912,
    metalness: 0.9,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.75,
  });
  const carbon = new THREE.MeshPhysicalMaterial({
    map: assets.carbon,
    color: 0x1a1e28,
    metalness: 0.42,
    roughness: 0.3,
    clearcoat: 0.85,
    clearcoatRoughness: 0.09,
    envMapIntensity: 1.45,
  });
  const rubber = new THREE.MeshStandardMaterial({
    map: assets.tyre,
    bumpMap: assets.tyre,
    bumpScale: 0.018,
    color: 0x262932,
    metalness: 0.04,
    roughness: 0.85,
  });
  const sidewallMat = new THREE.MeshStandardMaterial({
    map: assets.sidewall,
    color: 0xffffff,
    metalness: 0.04,
    roughness: 0.88,
  });
  const linerMat = new THREE.MeshStandardMaterial({
    color: 0x06070a,
    metalness: 0.05,
    roughness: 0.96,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd4dde8,
    metalness: 0.98,
    roughness: 0.1,
    envMapIntensity: 2.4,
  });
  // Heat-blued titanium exhaust tips (signature NFS tuner detail!)
  const titaniumBlue = new THREE.MeshPhysicalMaterial({
    color: 0x5c80d6,
    metalness: 0.96,
    roughness: 0.16,
    iridescence: 0.85,
    iridescenceIOR: 1.4,
    envMapIntensity: 2.2,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x0a0c12,
    metalness: 0.4,
    roughness: 0.62,
  });
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0xeaf2ff,
    metalness: 0.12,
    roughness: 0.05,
    clearcoat: 1.0,
    envMapIntensity: 2.0,
    emissive: 0xd0e4ff,
    emissiveIntensity: 0.75,
  });
  const headCore = new THREE.MeshStandardMaterial({
    color: 0xf6faff,
    emissive: new THREE.Color(0xf0f7ff),
    emissiveIntensity: 3.4,
    roughness: 0.08,
  });
  const tailCore = new THREE.MeshStandardMaterial({
    color: 0x6a0410,
    emissive: new THREE.Color(0xff1428),
    emissiveIntensity: 2.1,
    roughness: 0.1,
  });
  const rainLightMat = new THREE.MeshStandardMaterial({
    color: 0x5a040d,
    emissive: new THREE.Color(0xff182e),
    emissiveIntensity: 2.4,
    roughness: 0.12,
  });
  const amber = new THREE.MeshStandardMaterial({
    color: 0x6b3a00,
    emissive: new THREE.Color(0xff9c1a),
    emissiveIntensity: 1.35,
    roughness: 0.16,
  });
  const grilleMat = new THREE.MeshStandardMaterial({
    map: assets.mesh,
    color: 0x242a36,
    metalness: 0.74,
    roughness: 0.42,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(WHEEL_COLORS[carId]),
    metalness: 0.94,
    roughness: 0.16,
    envMapIntensity: 2.2,
  });
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x646e7c,
    metalness: 0.88,
    roughness: 0.3,
    emissive: new THREE.Color(0xff3808),
    emissiveIntensity: 0,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(CALIPER_COLORS[carId]),
    metalness: 0.38,
    roughness: 0.28,
  });
  const plateMat = new THREE.MeshStandardMaterial({
    map: assets.plates[carId],
    emissiveMap: assets.plates[carId],
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.45,
    roughness: 0.28,
    metalness: 0.2,
  });
  const backfireMat = new THREE.MeshBasicMaterial({
    color: 0x70c6ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const paintParts: Geo[] = [];
  const glassParts: Geo[] = [];
  const carbonParts: Geo[] = [];
  const darkParts: Geo[] = [];
  const chromeParts: Geo[] = [];
  const tiParts: Geo[] = [];
  const lensParts: Geo[] = [];
  const headParts: Geo[] = [];
  const tailParts: Geo[] = [];
  const rainParts: Geo[] = [];
  const amberParts: Geo[] = [];
  const grilleParts: Geo[] = [];

  // ── widebody lofted body shell ────────────────────────────────────────────
  const axleFrontNx = shape.frontAxle;
  const axleRearNx = shape.rearAxle;
  const archR = r + 0.085;
  const archHalf = archR / L;

  const widthKeys: [number, number][] = [
    [-0.5, 0.84],
    [-0.44, 0.97],
    [-0.3, 1.04],
    [-0.05, 1.01],
    [0.2, 1.0],
    [0.34, 0.95],
    [0.45, 0.77],
    [0.5, 0.6],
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
    const base = (W / 2 - 0.03) * lerpKeys(widthKeys, nx);
    // Aggressive NFS widebody haunch flare over front and especially rear arches
    let flare = 0;
    const dFront = Math.abs(nx - axleFrontNx) * L;
    const dRear = Math.abs(nx + axleRearNx) * L;
    flare = Math.max(
      Math.exp(-(dFront * dFront) / (2 * 0.36 * 0.36)) * 0.085,
      Math.exp(-(dRear * dRear) / (2 * 0.42 * 0.42)) * 0.115,
    );
    return Math.max(0.05, base + flare * (W / 2));
  };

  paintParts.push(
    loft(L, {
      stations: 36,
      ring: 26,
      halfWidth: halfWidthOf,
      bottom: bottomOf,
      top: (nx) => sampleProfile(shape.body, nx)[1],
      roundness: carId === "720s" || carId === "gt3" ? 0.72 : 0.46,
    }),
  );

  // Full carbon flat undertray
  darkParts.push(box(W * 0.9, 0.06, L * 0.92, 0, 0.175, 0));

  // ── greenhouse + carbon roof + mid-engine louver bay ──────────────────────
  const cabinHalf = W * 0.335;
  glassParts.push(
    loft(L, {
      stations: 24,
      ring: 20,
      halfWidth: (nx) => {
        const [lo, hi] = sampleProfile(shape.cabin, nx);
        if (hi - lo < 0.06) return 0.02;
        return cabinHalf * lerpKeys([[-0.4, 0.93], [-0.2, 1.0], [0.05, 1.0], [0.25, 0.86]], nx);
      },
      bottom: (nx) => sampleProfile(shape.cabin, nx)[0] + 0.012,
      top: (nx) => Math.max(sampleProfile(shape.cabin, nx)[0] + 0.07, sampleProfile(shape.cabin, nx)[1]),
      roundness: 0.95,
    }),
  );
  const roofPeak = shape.cabin.reduce((best, p, i, arr) => (p[1] > arr[best][1] ? i : best), 0);
  const roofNx = shape.cabin[roofPeak][0];
  const roofY = shape.cabin[roofPeak][1];
  // Exposed woven carbon roof panel (classic NFS Street-Tuner & GT3/M4 CS look!)
  carbonParts.push(box(cabinHalf * 1.48, 0.068, L * 0.3, 0, roofY + 0.034, -roofNx * L));
  for (const sx of [-1, 1]) {
    paintParts.push(box(0.062, 0.3, 0.09, sx * cabinHalf * 0.98, roofY - 0.14, -roofNx * L + L * 0.11, 0.42));
    paintParts.push(box(0.062, 0.28, 0.09, sx * cabinHalf * 0.98, roofY - 0.13, -roofNx * L - L * 0.12, -0.4));
  }
  // Third high-mount LED brake light strip across top of rear window
  tailParts.push(box(cabinHalf * 0.9, 0.022, 0.03, 0, roofY - 0.01, -roofNx * L + L * 0.175));

  // Visible metallic engine plenum + rear glass louvers for mid-engine supercars
  if (carId === "aventador" || carId === "r8" || carId === "720s") {
    const deckY = sampleProfile(shape.body, -0.22)[1];
    chromeParts.push(box(W * 0.22, 0.06, L * 0.2, -W * 0.11, deckY - 0.02, L * 0.21));
    chromeParts.push(box(W * 0.22, 0.06, L * 0.2, W * 0.11, deckY - 0.02, L * 0.21));
    for (let lv = 0; lv < 4; lv += 1) {
      carbonParts.push(box(W * 0.46, 0.022, 0.07, 0, deckY + 0.045 - lv * 0.015, L * 0.15 + lv * 0.15, -0.18));
    }
  }
  // Roof scoop on GT3 / Aventador
  if (carId === "aventador" || carId === "gt3") {
    carbonParts.push(box(0.28, 0.075, 0.56, 0, roofY + 0.082, -roofNx * L + 0.08));
    darkParts.push(box(0.22, 0.048, 0.06, 0, roofY + 0.082, -roofNx * L - 0.19));
  }

  // ── shut lines, sculpted mirrors, aero side skirts & fender vents ─────────
  const beltY = (nx: number) => sampleProfile(shape.body, nx)[1];
  for (const sx of [-1, 1]) {
    darkParts.push(box(0.018, 0.42, 0.02, sx * (W / 2 - 0.01), 0.52, -L * 0.02));
    darkParts.push(box(0.018, 0.4, 0.02, sx * (W / 2 - 0.01), 0.52, L * 0.2));
    paintParts.push(box(0.042, 0.055, L * 0.58, sx * (W / 2 + 0.004), beltY(0) - 0.15, L * 0.02));
    chromeParts.push(box(0.03, 0.035, 0.16, sx * (W / 2 + 0.012), beltY(0.05) - 0.1, L * 0.06));
    amberParts.push(box(0.02, 0.038, 0.11, sx * (W / 2 + 0.008), 0.5, -L * 0.3));
    const mirrorY = beltY(-0.02) + 0.06;
    carbonParts.push(box(0.05, 0.03, 0.05, sx * (cabinHalf + 0.05), mirrorY, -L * 0.1));
    carbonParts.push(box(0.17, 0.075, 0.115, sx * (cabinHalf + 0.145), mirrorY + 0.03, -L * 0.105));
    darkParts.push(box(0.005, 0.055, 0.09, sx * (cabinHalf + 0.23), mirrorY + 0.03, -L * 0.105));
    chromeParts.push(box(0.018, 0.014, L * 0.15, sx * W * 0.13, beltY(0.16) + 0.01, -L * 0.26, 0, 0, -sx * 0.14));

    // Aggressive NFS widebody carbon side skirts + rear aero flick winglet
    carbonParts.push(box(W * 0.09, 0.045, L * 0.48, sx * (W / 2 + 0.02), 0.175, L * 0.02));
    carbonParts.push(box(0.028, 0.14, 0.24, sx * (W / 2 + 0.055), 0.23, L * 0.2, 0, 0, -sx * 0.1));
    // Front fender extractor vent behind front wheel arch
    darkParts.push(box(0.036, 0.16, L * 0.11, sx * (W / 2 + 0.01), beltY(axleFrontNx) - 0.2, -axleFrontNx * L + L * 0.13));
    carbonParts.push(box(0.044, 0.022, L * 0.11, sx * (W / 2 + 0.012), beltY(axleFrontNx) - 0.14, -axleFrontNx * L + L * 0.13));
    // Rear quarter brake-cooling intake scoop
    darkParts.push(box(0.04, 0.18, L * 0.1, sx * (W / 2 + 0.02), beltY(-axleRearNx) - 0.24, axleRearNx * L - L * 0.14));
  }
  chromeParts.push(cylZ(0.05, 0.05, 0.02, W / 2 + 0.005, beltY(-0.16) - 0.12, L * 0.16, 10));

  // ── front end: deep carbon splitter, tie-rods, canards & wide grilles ─────
  const noseZ = -L / 2;
  const noseY = sampleProfile(shape.body, 0.5)[1];
  carbonParts.push(box(W * 0.98, 0.042, 0.52, 0, 0.155, noseZ + 0.15));
  carbonParts.push(box(W * 1.0, 0.022, 0.06, 0, 0.19, noseZ + 0.4));
  // Splitter support struts & dual dive-plane canards
  for (const sx of [-1, 1]) {
    chromeParts.push(box(0.014, 0.15, 0.014, sx * W * 0.22, 0.23, noseZ - 0.05, -0.18));
    carbonParts.push(box(W * 0.11, 0.022, 0.22, sx * (W * 0.47), 0.34, noseZ + 0.22, 0, 0, sx * 0.24));
    carbonParts.push(box(W * 0.09, 0.02, 0.18, sx * (W * 0.46), 0.25, noseZ + 0.27, 0, 0, sx * 0.3));
  }

  if (shape.front === "kidney") {
    for (const sx of [-1, 1]) {
      grilleParts.push(box(W * 0.155, 0.3, 0.06, sx * W * 0.115, noseY - 0.24, noseZ + 0.06, 0.2));
      chromeParts.push(box(W * 0.165, 0.022, 0.07, sx * W * 0.115, noseY - 0.1, noseZ + 0.05, 0.2));
      chromeParts.push(box(W * 0.165, 0.022, 0.07, sx * W * 0.115, noseY - 0.36, noseZ + 0.09, 0.2));
    }
    grilleParts.push(box(W * 0.52, 0.11, 0.05, 0, 0.29, noseZ + 0.14));
  } else if (shape.front === "intake") {
    grilleParts.push(box(W * 0.54, 0.17, 0.06, 0, 0.3, noseZ + 0.12));
    for (const sx of [-1, 1]) grilleParts.push(box(W * 0.17, 0.16, 0.05, sx * W * 0.32, 0.37, noseZ + 0.1));
  } else {
    grilleParts.push(box(W * 0.46, 0.13, 0.06, 0, 0.28, noseZ + 0.11));
    for (const sx of [-1, 1]) {
      grilleParts.push(box(W * 0.21, 0.18, 0.05, sx * W * 0.35, 0.41, noseZ + 0.09));
    }
  }
  if (carId === "gtr") carbonParts.push(box(W * 0.15, 0.09, 0.08, 0, noseY - 0.05, noseZ + 0.06));

  if (shape.sideBlade) {
    for (const sx of [-1, 1]) {
      carbonParts.push(box(W * 0.05, 0.36, L * 0.27, sx * (W / 2 + 0.01), 0.6, L * 0.08));
    }
  }
  if (shape.ventedHood) {
    const hoodY = sampleProfile(shape.body, 0.32)[1];
    for (const sx of [-1, 1]) {
      carbonParts.push(box(W * 0.18, 0.036, L * 0.17, sx * W * 0.17, hoodY + 0.036, -L * 0.3, -0.07));
      darkParts.push(box(W * 0.15, 0.022, L * 0.14, sx * W * 0.17, hoodY + 0.052, -L * 0.3, -0.07));
    }
  }

  // ── rear end: multi-blade carbon diffuser, F1 rain light, burnt-titanium exhausts ─
  const tailZ = L / 2;
  carbonParts.push(box(W * 0.86, 0.19, 0.32, 0, 0.23, tailZ - 0.04));
  // 6 aggressive vertical carbon diffuser strake fins
  for (let i = -3; i <= 3; i += 1) {
    carbonParts.push(box(0.034, 0.23, 0.34, i * W * 0.115, 0.21, tailZ - 0.02));
  }
  // Central F1 diffuser rain-light LED
  rainParts.push(box(0.085, 0.075, 0.03, 0, 0.26, tailZ + 0.135));

  // Oversized heat-blued burnt-titanium quad exhaust pipes + hidden shift backfire cones
  const backfireMeshes: THREE.Mesh[] = [];
  const exhaustXs =
    carId === "aventador" || carId === "gt3"
      ? [-W * 0.09, W * 0.09, -W * 0.17, W * 0.17]
      : [-W * 0.22, -W * 0.31, W * 0.22, W * 0.31];
  const flameGeo = new THREE.ConeGeometry(0.068, 0.44, 10, 1, true);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.22);

  for (const ex of exhaustXs) {
    chromeParts.push(cylZ(0.058, 0.064, 0.24, ex, 0.28, tailZ + 0.04, 14));
    tiParts.push(cylZ(0.052, 0.056, 0.08, ex, 0.28, tailZ + 0.145, 14));
    darkParts.push(cylZ(0.044, 0.044, 0.04, ex, 0.28, tailZ + 0.175, 12));

    const flame = new THREE.Mesh(flameGeo, backfireMat);
    flame.position.set(ex, 0.28, tailZ + 0.16);
    flame.visible = false;
    chassis.add(flame);
    backfireMeshes.push(flame);
  }

  for (const sx of [-1, 1]) {
    // Rear bumper corner heat extractor vents
    grilleParts.push(box(W * 0.15, 0.14, 0.05, sx * W * 0.38, 0.48, tailZ + 0.015));
  }

  // Custom illuminated NFS license plate
  darkParts.push(box(W * 0.3, 0.125, 0.04, 0, 0.45, tailZ + 0.015));
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.24, 0.092), plateMat);
  plateMesh.position.set(0, 0.45, tailZ + 0.042);
  chassis.add(plateMesh);

  // ── swan-neck carbon GT wing / aggressive street spoiler ──────────────────
  const deckY = shape.body.filter((p) => p[0] <= -0.26).reduce((m, p) => Math.max(m, p[1]), 0.8) || 0.82;
  if (shape.spoiler === "wing" || shape.spoiler === "whale") {
    const wingY = (shape.wingY ?? deckY + 0.22) + 0.05;
    const chord = (shape.wingChord ?? 0.32) * 1.1;
    const width = (shape.wingWidth ?? 0.94) * W * 1.04;
    const wingZ = tailZ - chord * 0.25;
    const plate = new THREE.Shape();
    plate.moveTo(-chord / 2, -0.028);
    plate.quadraticCurveTo(0, 0.062, chord / 2, -0.032);
    plate.lineTo(chord / 2, -0.06);
    plate.quadraticCurveTo(0, 0.01, -chord / 2, -0.06);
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
      // Aggressive sculpted carbon endplates
      carbonParts.push(box(0.032, shape.spoiler === "whale" ? 0.18 : 0.28, chord * 1.32, sx * (width / 2), wingY + 0.02, wingZ + 0.02));
      // Machined aluminum swan-neck uprights
      chromeParts.push(box(0.044, Math.max(0.08, wingY - deckY + 0.02), chord * 0.42, sx * W * 0.25, deckY + (wingY - deckY) / 2, wingZ + chord * 0.14, 0.14));
    }
  } else {
    const chord = (shape.wingChord ?? 0.24) * 1.15;
    const width = (shape.wingWidth ?? 0.88) * W * 1.02;
    const wingY = shape.wingY ?? deckY + 0.06;
    carbonParts.push(box(width, 0.052, chord, 0, wingY, tailZ - chord * 0.5, -0.22));
    for (const sx of [-1, 1]) {
      carbonParts.push(box(0.03, 0.11, chord * 1.08, sx * (width / 2), wingY + 0.02, tailZ - chord * 0.5));
    }
  }

  // ── razor-sharp LED headlights & signature taillights ─────────────────────
  const hx = W * 0.31;
  const hy = shape.headY;
  const hz = noseZ + 0.05;
  for (const sx of [-1, 1]) {
    darkParts.push(box(W * 0.24, 0.15, 0.1, sx * hx, hy, hz + 0.03));
  }
  const lb = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0): Geo => box(w, h, d, x, y, z, 0, 0, rz);
  switch (shape.headlight) {
    case "round":
      for (const sx of [-1, 1]) {
        lensParts.push(new THREE.SphereGeometry(0.1, 16, 12).scale(1, 0.86, 0.55).translate(sx * hx, hy, hz));
        const ring = new THREE.TorusGeometry(0.09, 0.015, 6, 20);
        ring.translate(sx * hx, hy, hz - 0.02);
        chromeParts.push(nonIndexed(ring));
        headParts.push(lb(0.055, 0.038, 0.02, sx * hx, hy, hz - 0.05));
      }
      break;
    case "bar":
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.2, 0.052, 0.03, sx * hx, hy, hz, sx * 0.1));
        headParts.push(lb(W * 0.18, 0.024, 0.02, sx * hx, hy - 0.004, hz - 0.02, sx * 0.1));
      }
      break;
    case "y":
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.2, 0.038, 0.03, sx * hx, hy + 0.025, hz, sx * 0.22));
        lensParts.push(lb(W * 0.11, 0.032, 0.03, sx * (hx + 0.05), hy - 0.045, hz, -sx * 0.45));
        headParts.push(lb(W * 0.16, 0.022, 0.02, sx * hx, hy + 0.02, hz - 0.02, sx * 0.22));
      }
      break;
    case "square":
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.21, 0.12, 0.035, sx * hx, hy, hz));
        headParts.push(lb(W * 0.17, 0.072, 0.02, sx * hx, hy, hz - 0.02));
      }
      break;
    case "twin":
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.145, 0.036, 0.03, sx * hx, hy + 0.045, hz, sx * 0.1));
        lensParts.push(lb(W * 0.145, 0.036, 0.03, sx * hx, hy - 0.04, hz, sx * 0.1));
        headParts.push(lb(W * 0.12, 0.022, 0.02, sx * hx, hy + 0.045, hz - 0.02, sx * 0.1));
      }
      break;
    case "slit":
    default:
      for (const sx of [-1, 1]) {
        lensParts.push(lb(W * 0.24, 0.034, 0.028, sx * hx, hy, hz, sx * 0.16));
        lensParts.push(lb(0.032, 0.12, 0.028, sx * (hx + W * 0.1), hy - 0.05, hz - 0.008, -sx * 0.2));
        headParts.push(lb(W * 0.2, 0.02, 0.02, sx * hx, hy, hz - 0.02, sx * 0.16));
      }
      break;
  }

  const ty = shape.tailY;
  const tz = tailZ + 0.032;
  // Smoked full-width rear taillight housing fascia
  darkParts.push(box(W * 0.88, 0.145, 0.06, 0, ty, tz - 0.015));
  switch (shape.tail) {
    case "y":
      tailParts.push(box(W * 0.74, 0.044, 0.032, 0, ty, tz));
      for (const sx of [-1, 1]) {
        tailParts.push(lb(W * 0.11, 0.09, 0.032, sx * W * 0.34, ty + 0.03, tz, sx * 0.5));
        tailParts.push(lb(W * 0.12, 0.036, 0.032, sx * W * 0.15, ty - 0.055, tz, -sx * 0.3));
      }
      break;
    case "bar":
      tailParts.push(box(W * 0.82, 0.052, 0.036, 0, ty, tz));
      break;
    case "round":
      for (const sx of [-1, 1]) {
        const g = new THREE.CylinderGeometry(0.075, 0.075, 0.045, 16);
        g.rotateX(Math.PI / 2);
        g.translate(sx * hx, ty, tz - 0.006);
        tailParts.push(g);
        const ring = new THREE.TorusGeometry(0.066, 0.011, 6, 18);
        ring.translate(sx * hx, ty, tz + 0.014);
        chromeParts.push(nonIndexed(ring));
      }
      break;
    case "quad":
      // Iconic R34 GT-R quad halo burner rings!
      for (const sx of [-1, 1]) {
        for (const [dx, rad] of [[0.23, 0.058], [0.36, 0.074]] as [number, number][]) {
          const halo = new THREE.TorusGeometry(rad, 0.018, 8, 22);
          halo.translate(sx * W * dx, ty, tz + 0.008);
          tailParts.push(nonIndexed(halo));
          const inner = new THREE.CylinderGeometry(rad * 0.55, rad * 0.55, 0.025, 14);
          inner.rotateX(Math.PI / 2);
          inner.translate(sx * W * dx, ty, tz - 0.004);
          tailParts.push(nonIndexed(inner));
        }
      }
      break;
    case "twin":
      for (const sx of [-1, 1]) {
        tailParts.push(box(W * 0.28, 0.054, 0.034, sx * W * 0.27, ty + 0.01, tz));
        tailParts.push(box(W * 0.22, 0.024, 0.034, sx * W * 0.29, ty - 0.042, tz));
      }
      break;
    case "slit":
    default:
      for (const sx of [-1, 1]) {
        tailParts.push(lb(W * 0.26, 0.046, 0.03, sx * W * 0.28, ty, tz, sx * 0.1));
        tailParts.push(lb(0.034, 0.095, 0.03, sx * W * 0.38, ty - 0.05, tz - 0.006));
      }
      tailParts.push(box(W * 0.22, 0.026, 0.03, 0, ty + 0.01, tz));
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
  addToChassis(tiParts, titaniumBlue, "titanium", false);
  addToChassis(lensParts, lens, "lens", false);
  addToChassis(headParts, headCore, "headcore", false);
  addToChassis(tailParts, tailCore, "tailcore", false);
  addToChassis(rainParts, rainLightMat, "rainlight", false);
  addToChassis(amberParts, amber, "markers", false);
  addToChassis(grilleParts, grilleMat, "grille", false);

  // ── unsprung deep-dish wheels & widebody arch lips ────────────────────────
  const parts = wheelParts(r, shape.tireWidth * 1.08);
  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  const archGeos: Geo[] = [];
  const linerGeos: Geo[] = [];

  for (const sx of [-1, 1]) {
    for (const [zAxle, isFront] of [[-axleFrontNx * L, true], [axleRearNx * L, false]] as [number, boolean][]) {
      const pivot = new THREE.Group();
      const trackHalf = W / 2 - 0.065;
      pivot.position.set(sx * trackHalf, r, zAxle);
      const spinner = new THREE.Group();
      const tyre = new THREE.Mesh(parts.tyre, rubber);
      tyre.castShadow = true;
      const sidewall = new THREE.Mesh(parts.sidewall, sidewallMat);
      const lip = new THREE.Mesh(parts.lip, chrome);
      const spokes = new THREE.Mesh(parts.spokes, rimMat);
      spokes.castShadow = true;
      const disc = new THREE.Mesh(parts.disc, discMat);
      spinner.add(tyre, sidewall, lip, spokes, disc);

      const caliper = new THREE.Mesh(parts.disc, caliperMat);
      caliper.scale.set(0.42, 0.46, 0.46);
      caliper.position.set(-sx * shape.tireWidth * 0.28, r * 0.22, 0);
      pivot.add(spinner, caliper);
      group.add(pivot);
      wheels.push(spinner);
      if (isFront) frontPivots.push(pivot);

      const liner = new THREE.CylinderGeometry(archR * 0.99, archR * 0.99, shape.tireWidth + 0.18, 18, 1, true, 0, Math.PI);
      liner.rotateZ(Math.PI / 2);
      liner.translate(sx * trackHalf, r, zAxle);
      linerGeos.push(nonIndexed(liner));

      // Widebody overfender arch lip
      const lipArch = new THREE.TorusGeometry(archR, 0.036, 6, 28, Math.PI);
      lipArch.rotateY(Math.PI / 2);
      lipArch.rotateX(Math.PI);
      lipArch.translate(sx * (trackHalf + 0.025), r, zAxle);
      archGeos.push(nonIndexed(lipArch));
    }
  }
  addToChassis(archGeos, paint, "archlip");
  addToChassis(linerGeos, linerMat, "liner", false);

  // ── tight grounded ambient-occlusion contact shadow ──────────────────────
  const shadowMat = new THREE.MeshBasicMaterial({
    map: assets.shadow,
    color: 0x000000,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.28, L * 1.12), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.018;
  shadow.renderOrder = 1;
  group.add(shadow);

  const setBrake = (amount: number) => {
    const a = Math.max(0, Math.min(1, amount));
    tailCore.emissiveIntensity = 2.1 + a * 3.8;
    discMat.emissiveIntensity = a > 0.35 ? (a - 0.35) * 1.65 : 0;
  };

  const setBackfire = (intensity: number) => {
    const v = Math.max(0, Math.min(1, intensity));
    const show = v > 0.04;
    backfireMat.opacity = v * 0.9;
    backfireMat.color.setRGB(0.45 + v * 0.55, 0.68 + v * 0.25, 1.0);
    for (let i = 0; i < backfireMeshes.length; i += 1) {
      const m = backfireMeshes[i];
      m.visible = show;
      if (show) {
        const s = 0.55 + v * 0.75;
        m.scale.set(0.85, 0.85, s);
      }
    }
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
    setBackfire,
    dispose,
  };
}

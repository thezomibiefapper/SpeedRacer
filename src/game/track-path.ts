/**
 * Shared 2D/3D expressway curvature & path table helper used by both
 * RaceRenderer (3D world) and RaceMinimap (GTA-style sky-view 2D radar)
 * so the top-down map mirrors every real corner of the highway.
 */

export const TRACK_START_OFFSET = 44;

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

/** Curvature kappa(s) in rad/m — identical to the 3D highway spine. */
export function expresswayCurvature(s: number): number {
  const ramp = smoothstep(55, 195, s);
  return (
    ramp *
    (0.00145 * Math.sin(s * 0.0031) +
      0.00095 * Math.sin(s * 0.0076 + 1.15) +
      0.00048 * Math.cos(s * 0.0124 - 0.55))
  );
}

export type Path2DTable = {
  s0: number;
  step: number;
  count: number;
  sx: Float32Array;
  sz: Float32Array;
  heading: Float32Array;
};

export function buildPath2DTable(s0: number, s1: number, step = 2): Path2DTable {
  const count = Math.ceil((s1 - s0) / step) + 1;
  const sx = new Float32Array(count);
  const sz = new Float32Array(count);
  const heading = new Float32Array(count);

  const zeroIndex = clamp(Math.round((0 - s0) / step), 0, count - 1);
  let x = 0;
  let z = 0;
  let th = 0;

  for (let i = zeroIndex; i < count; i += 1) {
    const s = s0 + i * step;
    sx[i] = x;
    sz[i] = z;
    heading[i] = th;
    if (i < count - 1) {
      const thMid = th + 0.5 * expresswayCurvature(s + step * 0.5) * step;
      x += Math.sin(thMid) * step;
      z -= Math.cos(thMid) * step;
      th += expresswayCurvature(s + step * 0.5) * step;
    }
  }

  x = 0;
  z = 0;
  th = 0;
  for (let i = zeroIndex - 1; i >= 0; i -= 1) {
    const s = s0 + i * step;
    const thMid = th - 0.5 * expresswayCurvature(s + step * 0.5) * step;
    x -= Math.sin(thMid) * step;
    z += Math.cos(thMid) * step;
    th -= expresswayCurvature(s + step * 0.5) * step;
    sx[i] = x;
    sz[i] = z;
    heading[i] = th;
  }

  return { s0, step, count, sx, sz, heading };
}

export function samplePath2D(
  table: Path2DTable,
  s: number,
  out: { x: number; z: number; heading: number },
): void {
  const f = (s - table.s0) / table.step;
  const i = clamp(Math.floor(f), 0, table.count - 2);
  const u = clamp(f - i, 0, 1);
  out.x = lerp(table.sx[i], table.sx[i + 1], u);
  out.z = lerp(table.sz[i], table.sz[i + 1], u);
  out.heading = lerp(table.heading[i], table.heading[i + 1], u);
}

export function laneSlotsForCount(count: number): number[] {
  if (count <= 1) return [0];
  if (count === 2) return [-2.35, 2.35];
  if (count === 3) return [-4.4, 0, 4.4];
  return [-6.5, -2.2, 2.2, 6.5];
}

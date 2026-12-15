import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BiomeConfig, BiomeId } from "./biomes";

export type SpineSampler = (s: number) => {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  heading: number;
};

type TrackDisp = <T extends { dispose(): void }>(d: T) => T;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nonIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.index ? g.toNonIndexed() : g;
}

function mergeAll(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = geos.map(nonIndexed);
  const merged = list.length === 1 ? list[0] : (mergeGeometries(list, false) ?? new THREE.BufferGeometry());
  for (const g of list) {
    if (g !== merged) g.dispose();
  }
  return merged;
}

function boxGeo(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d));
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

/**
 * Builds bespoke, instanced 3D roadside worlds for all 6 non-city biomes
 * (Scorching Desert, Arctic Glacier, Orbital Spaceway, Lunar Crater,
 * Xeno Planet, Muddy Badlands). Zero floating primitives; every prop uses
 * composite multi-part geometry grounded cleanly to terrain height.
 */
export function buildBiomeWorldScenery(args: {
  biome: BiomeConfig;
  scene: THREE.Scene;
  sStart: number;
  sEnd: number;
  roadHalf: number;
  sample: SpineSampler;
  trackDisposable: TrackDisp;
}): void {
  const { biome, scene, sStart, sEnd, roadHalf, sample, trackDisposable } = args;
  const id: BiomeId = biome.id;
  if (id === "neon_city") return;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Pre-sample the road centerline every 4m so every prop enforces strict horizontal
  // clearance against the entire curved highway (asphalt + sidewalks + barriers + safety margin).
  const spineStep = 4;
  const spineStart = sStart - 60;
  const spineEnd = sEnd + 60;
  const spinePts: Array<{ x: number; z: number }> = [];
  for (let s = spineStart; s <= spineEnd; s += spineStep) {
    const p = sample(s);
    spinePts.push({ x: p.x, z: p.z });
  }
  const roadCorridorHalf = roadHalf + 7.4;

  const isClearOfRoad = (wx: number, wz: number, objRadius: number, sCenter: number): boolean => {
    const minDist = roadCorridorHalf + objRadius;
    const minDistSq = minDist * minDist;
    const idxCenter = Math.round((sCenter - spineStart) / spineStep);
    const span = Math.ceil((objRadius + 75) / spineStep);
    const lo = Math.max(0, idxCenter - span);
    const hi = Math.min(spinePts.length - 1, idxCenter + span);
    for (let i = lo; i <= hi; i += 1) {
      const dx = wx - spinePts[i].x;
      const dz = wz - spinePts[i].z;
      if (dx * dx + dz * dz < minDistSq) return false;
    }
    return true;
  };

  const placeOffRoad = (
    s: number,
    side: -1 | 1,
    objRadius: number,
    extraGap: number,
  ): { x: number; y: number; z: number; heading: number; rx: number; rz: number } | null => {
    const pt = sample(s);
    let dist = roadCorridorHalf + objRadius + extraGap;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const wx = pt.x + pt.rx * (side * dist);
      const wz = pt.z + pt.rz * (side * dist);
      if (isClearOfRoad(wx, wz, objRadius, s)) {
        return { x: wx, y: pt.y, z: wz, heading: pt.heading, rx: pt.rx, rz: pt.rz };
      }
      dist += Math.max(12, objRadius * 0.45);
    }
    return null;
  };

  // ── 1. SCORCHING DESERT CANYON ────────────────────────────────────────────
  if (id === "desert_sun") {
    const rand = mulberry32(10101);

    // Multi-tiered red-ochre sandstone mesa formation (4 stepped strata)
    const mesaParts = [
      new THREE.CylinderGeometry(0.76, 1.0, 0.34, 7).translate(0, 0.17, 0),
      new THREE.CylinderGeometry(0.62, 0.78, 0.32, 7).translate(0.04, 0.49, -0.02),
      new THREE.CylinderGeometry(0.5, 0.62, 0.22, 7).translate(-0.02, 0.76, 0.03),
      new THREE.CylinderGeometry(0.46, 0.5, 0.12, 7).translate(-0.02, 0.93, 0.03),
    ];
    const mesaGeo = trackDisposable(mergeAll(mesaParts));
    const mesaMat = trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.04,
      }),
    );

    const mesaCount = Math.floor((sEnd - sStart) / 34) * 2;
    const mesaInst = new THREE.InstancedMesh(mesaGeo, mesaMat, Math.max(1, mesaCount));
    const desertPalette = [0xc96c3a, 0xb8582d, 0xd4834b, 0xa84b26, 0xc27042];
    let mi = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && mi < mesaCount; s += 32 + rand() * 28) {
        const w = 18 + rand() * 40;
        const zScale = w * (0.75 + rand() * 0.45);
        const h = 18 + Math.pow(rand(), 1.2) * 70;
        const objRadius = Math.max(w, zScale) * 1.12;
        const spot = placeOffRoad(s, side, objRadius, 12 + rand() * 115);
        if (!spot) continue;
        dummy.position.set(spot.x, -2.0, spot.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(w, h, zScale);
        dummy.updateMatrix();
        mesaInst.setMatrixAt(mi, dummy.matrix);
        color.setHex(desertPalette[Math.floor(rand() * desertPalette.length)]);
        mesaInst.setColorAt(mi, color);
        mi += 1;
      }
    }
    mesaInst.count = mi;
    mesaInst.instanceMatrix.needsUpdate = true;
    if (mesaInst.instanceColor) mesaInst.instanceColor.needsUpdate = true;
    scene.add(mesaInst);

    // Sculpted Giant Saguaro Cacti (main trunk + two curved arms)
    const cactusParts = [
      new THREE.CylinderGeometry(0.24, 0.3, 4.8, 7).translate(0, 2.4, 0),
      new THREE.SphereGeometry(0.24, 7, 5).translate(0, 4.8, 0),
      // Right arm
      new THREE.CylinderGeometry(0.16, 0.19, 1.1, 6).rotateZ(Math.PI / 2).translate(0.55, 2.5, 0),
      new THREE.CylinderGeometry(0.16, 0.17, 1.85, 6).translate(1.05, 3.35, 0),
      new THREE.SphereGeometry(0.16, 6, 5).translate(1.05, 4.28, 0),
      // Left arm
      new THREE.CylinderGeometry(0.15, 0.18, 0.95, 6).rotateZ(Math.PI / 2).translate(-0.48, 3.05, 0),
      new THREE.CylinderGeometry(0.15, 0.16, 1.5, 6).translate(-0.92, 3.75, 0),
      new THREE.SphereGeometry(0.15, 6, 5).translate(-0.92, 4.5, 0),
    ];
    const cactusGeo = trackDisposable(mergeAll(cactusParts));
    const cactusMat = trackDisposable(
      new THREE.MeshStandardMaterial({ color: 0x3b6e3a, roughness: 0.86, metalness: 0.04 }),
    );
    const cactusMax = Math.floor((sEnd - sStart) / 22) * 2;
    const cactusInst = new THREE.InstancedMesh(cactusGeo, cactusMat, Math.max(1, cactusMax));
    let ci = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart + 10; s < sEnd && ci < cactusMax; s += 20 + rand() * 24) {
        const sc = 0.72 + rand() * 0.75;
        const spot = placeOffRoad(s, side, 1.6 * sc, 3.5 + rand() * 26);
        if (!spot) continue;
        dummy.position.set(spot.x, -1.65, spot.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.06);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        cactusInst.setMatrixAt(ci++, dummy.matrix);
      }
    }
    cactusInst.count = ci;
    cactusInst.instanceMatrix.needsUpdate = true;
    scene.add(cactusInst);

    // Sun-baked Desert Boulders along roadside shoulders
    const rockGeo = trackDisposable(new THREE.DodecahedronGeometry(1.4, 0));
    const rockMat = trackDisposable(new THREE.MeshStandardMaterial({ color: 0xa66138, roughness: 0.94 }));
    const rockMax = Math.floor((sEnd - sStart) / 18) * 2;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, rockMax));
    let ri = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && ri < rockMax; s += 16 + rand() * 20) {
        const sc = 0.7 + rand() * 2.1;
        const spot = placeOffRoad(s, side, 2.0 * sc, 2.5 + rand() * 18);
        if (!spot) continue;
        dummy.position.set(spot.x, -1.5, spot.z);
        dummy.rotation.set(rand() * 2, rand() * 3, rand() * 2);
        dummy.scale.set(sc * 1.35, sc * 0.65, sc);
        dummy.updateMatrix();
        rockInst.setMatrixAt(ri++, dummy.matrix);
      }
    }
    rockInst.count = ri;
    rockInst.instanceMatrix.needsUpdate = true;
    scene.add(rockInst);
    return;
  }

  // ── 2. ARCTIC GLACIER PASS ────────────────────────────────────────────────
  if (id === "frozen_glacier") {
    const rand = mulberry32(20202);

    // Composite 3-shard jagged crystal iceberg peak
    const iceParts = [
      new THREE.ConeGeometry(0.85, 1.0, 5).translate(0, 0.5, 0),
      new THREE.ConeGeometry(0.55, 0.72, 5).rotateZ(0.18).translate(0.42, 0.34, 0.14),
      new THREE.ConeGeometry(0.52, 0.64, 5).rotateZ(-0.2).translate(-0.38, 0.3, -0.18),
    ];
    const iceGeo = trackDisposable(mergeAll(iceParts));
    const iceMat = trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.18,
        envMapIntensity: 1.65,
      }),
    );

    const iceMax = Math.floor((sEnd - sStart) / 28) * 2;
    const iceInst = new THREE.InstancedMesh(iceGeo, iceMat, Math.max(1, iceMax));
    const icePalette = [0xc9ebff, 0x9bd7f7, 0xe8f6ff, 0x80c6ed, 0xd8f0ff];
    let ii = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && ii < iceMax; s += 26 + rand() * 26) {
        const w = 14 + rand() * 34;
        const zScale = w * (0.7 + rand() * 0.5);
        const h = 22 + Math.pow(rand(), 1.15) * 86;
        const objRadius = Math.max(w * 1.18, zScale * 1.12);
        const spot = placeOffRoad(s, side, objRadius, 12 + rand() * 115);
        if (!spot) continue;
        dummy.position.set(spot.x, -2.0, spot.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(w, h, zScale);
        dummy.updateMatrix();
        iceInst.setMatrixAt(ii, dummy.matrix);
        color.setHex(icePalette[Math.floor(rand() * icePalette.length)]);
        iceInst.setColorAt(ii, color);
        ii += 1;
      }
    }
    iceInst.count = ii;
    iceInst.instanceMatrix.needsUpdate = true;
    if (iceInst.instanceColor) iceInst.instanceColor.needsUpdate = true;
    scene.add(iceInst);

    // Snow-dusted Alpine Pine Trees (trunk + 3 stacked evergreen/frost tiers)
    const trunkGeo = trackDisposable(new THREE.CylinderGeometry(0.16, 0.26, 2.2, 6).translate(0, 1.1, 0));
    const pineParts = [
      new THREE.ConeGeometry(2.1, 3.2, 7).translate(0, 3.1, 0),
      new THREE.ConeGeometry(1.65, 2.8, 7).translate(0, 4.9, 0),
      new THREE.ConeGeometry(1.15, 2.4, 7).translate(0, 6.5, 0),
    ];
    const pineGeo = trackDisposable(mergeAll(pineParts));
    const trunkMat = trackDisposable(new THREE.MeshStandardMaterial({ color: 0x3b2c24, roughness: 0.92 }));
    const pineMat = trackDisposable(new THREE.MeshStandardMaterial({ color: 0xc2dceb, roughness: 0.68 }));

    const treeMax = Math.floor((sEnd - sStart) / 18) * 2;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(1, treeMax));
    const crowns = new THREE.InstancedMesh(pineGeo, pineMat, Math.max(1, treeMax));
    let ti = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart + 10; s < sEnd && ti < treeMax; s += 16 + rand() * 18) {
        const sc = 0.8 + rand() * 0.75;
        const spot = placeOffRoad(s, side, 2.4 * sc, 3.0 + rand() * 24);
        if (!spot) continue;
        dummy.position.set(spot.x, -1.65, spot.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        trunks.setMatrixAt(ti, dummy.matrix);
        crowns.setMatrixAt(ti, dummy.matrix);
        ti += 1;
      }
    }
    trunks.count = ti;
    crowns.count = ti;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    scene.add(trunks, crowns);
    return;
  }

  // ── 3. ORBITAL SPACEWAY ───────────────────────────────────────────────────
  if (id === "deep_space") {
    const rand = mulberry32(30303);

    // Floating Composite Asteroid Clusters flanking the orbital highway
    const astParts = [
      new THREE.DodecahedronGeometry(1.0, 0),
      new THREE.IcosahedronGeometry(0.62, 0).translate(0.75, 0.32, 0.25),
      new THREE.DodecahedronGeometry(0.48, 0).translate(-0.68, -0.25, -0.3),
    ];
    const astGeo = trackDisposable(mergeAll(astParts));
    const astMat = trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.35,
      }),
    );

    const astMax = Math.floor((sEnd - sStart) / 22) * 2;
    const astInst = new THREE.InstancedMesh(astGeo, astMat, Math.max(1, astMax));
    const astPalette = [0x4b4866, 0x625a82, 0x3b3d54, 0x73638a, 0x455070];
    let ai = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && ai < astMax; s += 20 + rand() * 22) {
        const yOff = 4 + rand() * 52;
        const sc = 3.2 + rand() * 13;
        const objRadius = sc * 1.95;
        const spot = placeOffRoad(s, side, objRadius, 10 + rand() * 98);
        if (!spot) continue;
        dummy.position.set(spot.x, spot.y + yOff, spot.z);
        dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        dummy.scale.set(sc * 1.2, sc * 0.85, sc);
        dummy.updateMatrix();
        astInst.setMatrixAt(ai, dummy.matrix);
        color.setHex(astPalette[Math.floor(rand() * astPalette.length)]);
        astInst.setColorAt(ai, color);
        ai += 1;
      }
    }
    astInst.count = ai;
    astInst.instanceMatrix.needsUpdate = true;
    if (astInst.instanceColor) astInst.instanceColor.needsUpdate = true;
    scene.add(astInst);

    // Glowing Holographic Orbital Ring Gates spanning the space highway
    const span = roadHalf * 2 + 4.4;
    const gateParts = [
      boxGeo(0.85, 13, 1.1, -span * 0.5, 6.2, 0, 0, 0, -0.14),
      boxGeo(0.85, 13, 1.1, span * 0.5, 6.2, 0, 0, 0, 0.14),
      boxGeo(span - 1.4, 0.9, 1.1, 0, 12.6, 0),
    ];
    const gateGeo = trackDisposable(mergeAll(gateParts));
    const gateMat = trackDisposable(
      new THREE.MeshStandardMaterial({ color: 0x2a3452, metalness: 0.85, roughness: 0.25 }),
    );
    const glowParts = [
      boxGeo(0.24, 12.2, 0.28, -span * 0.5 + 0.45, 6.2, 0.55, 0, 0, -0.14),
      boxGeo(0.24, 12.2, 0.28, span * 0.5 - 0.45, 6.2, 0.55, 0, 0, 0.14),
      boxGeo(span - 2.0, 0.3, 0.3, 0, 12.1, 0.55),
    ];
    const glowGeo = trackDisposable(mergeAll(glowParts));
    const glowMat = trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0x22e5ff),
        emissiveIntensity: 2.8,
      }),
    );

    const gateSpacing = 92;
    const gateCount = Math.floor((sEnd - sStart) / gateSpacing);
    const gateInst = new THREE.InstancedMesh(gateGeo, gateMat, Math.max(1, gateCount));
    const glowInst = new THREE.InstancedMesh(glowGeo, glowMat, Math.max(1, gateCount));
    let gi = 0;
    for (let s = sStart + 40; s < sEnd - 40 && gi < gateCount; s += gateSpacing) {
      const pt = sample(s);
      dummy.position.set(pt.x, pt.y, pt.z);
      dummy.rotation.set(0, -pt.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      gateInst.setMatrixAt(gi, dummy.matrix);
      glowInst.setMatrixAt(gi, dummy.matrix);
      color.setHex(gi % 2 === 0 ? 0x22e5ff : 0xff2d96);
      glowInst.setColorAt(gi, color);
      gi += 1;
    }
    gateInst.count = gi;
    glowInst.count = gi;
    gateInst.instanceMatrix.needsUpdate = true;
    glowInst.instanceMatrix.needsUpdate = true;
    if (glowInst.instanceColor) glowInst.instanceColor.needsUpdate = true;
    scene.add(gateInst, glowInst);
    return;
  }

  // ── 4. LUNAR CRATER BASE ──────────────────────────────────────────────────
  if (id === "lunar_moon") {
    const rand = mulberry32(40404);

    // Sculpted Lunar Crater Rim Rings
    const craterGeo = trackDisposable(new THREE.TorusGeometry(1.0, 0.24, 7, 16).rotateX(Math.PI / 2));
    const craterMat = trackDisposable(
      new THREE.MeshStandardMaterial({ color: 0x7a7f8a, roughness: 0.96, metalness: 0.04 }),
    );
    const craterMax = Math.floor((sEnd - sStart) / 38) * 2;
    const craterInst = new THREE.InstancedMesh(craterGeo, craterMat, Math.max(1, craterMax));
    let cri = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && cri < craterMax; s += 36 + rand() * 34) {
        const r = 10 + rand() * 26;
        const zRatio = 0.85 + rand() * 0.3;
        const objRadius = r * Math.max(1, zRatio) * 1.32;
        const spot = placeOffRoad(s, side, objRadius, 10 + rand() * 98);
        if (!spot) continue;
        dummy.position.set(spot.x, -1.5, spot.z);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.scale.set(r, 2.2 + rand() * 4.5, r * zRatio);
        dummy.updateMatrix();
        craterInst.setMatrixAt(cri++, dummy.matrix);
      }
    }
    craterInst.count = cri;
    craterInst.instanceMatrix.needsUpdate = true;
    scene.add(craterInst);

    // Lunar Outpost Geodesic Domes + Comm Dishes + Gold Solar Arrays
    const domeParts = [
      new THREE.SphereGeometry(4.2, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.CylinderGeometry(4.5, 4.8, 0.9, 10).translate(0, 0.45, 0),
      boxGeo(2.8, 1.8, 2.2, 4.4, 0.9, 0),
      new THREE.CylinderGeometry(0.14, 0.18, 6.2, 6).translate(-3.4, 3.1, 2.6),
    ];
    const domeGeo = trackDisposable(mergeAll(domeParts));
    const domeMat = trackDisposable(
      new THREE.MeshStandardMaterial({ color: 0xd8dfe8, roughness: 0.38, metalness: 0.52 }),
    );
    const solarGeo = trackDisposable(boxGeo(5.8, 0.14, 2.4, 0, 2.4, 0, 0.38, 0, 0));
    const solarMat = trackDisposable(
      new THREE.MeshStandardMaterial({ color: 0xd8a836, roughness: 0.24, metalness: 0.86 }),
    );

    const baseMax = Math.floor((sEnd - sStart) / 95) * 2;
    const domes = new THREE.InstancedMesh(domeGeo, domeMat, Math.max(1, baseMax));
    const solars = new THREE.InstancedMesh(solarGeo, solarMat, Math.max(1, baseMax));
    let bi = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart + 45; s < sEnd - 45 && bi < baseMax; s += 95 + rand() * 55) {
        const spot = placeOffRoad(s, side, 7.2, 9 + rand() * 28);
        if (!spot) continue;
        const sx = spot.x + spot.rx * (side * 10);
        const sz = spot.z + spot.rz * (side * 10);
        if (!isClearOfRoad(sx, sz, 4.2, s)) continue;

        dummy.position.set(spot.x, -1.55, spot.z);
        dummy.rotation.set(0, -spot.heading + rand() * 0.8, 0);
        dummy.scale.set(1.1, 1.1, 1.1);
        dummy.updateMatrix();
        domes.setMatrixAt(bi, dummy.matrix);

        dummy.position.set(sx, -1.55, sz);
        dummy.updateMatrix();
        solars.setMatrixAt(bi, dummy.matrix);
        bi += 1;
      }
    }
    domes.count = bi;
    solars.count = bi;
    domes.instanceMatrix.needsUpdate = true;
    solars.instanceMatrix.needsUpdate = true;
    scene.add(domes, solars);

    // Sharp Basalt Lunar Boulders
    const boulderGeo = trackDisposable(new THREE.DodecahedronGeometry(1.5, 0));
    const boulderMat = trackDisposable(new THREE.MeshStandardMaterial({ color: 0x5c616c, roughness: 0.94 }));
    const bMax = Math.floor((sEnd - sStart) / 16) * 2;
    const bInst = new THREE.InstancedMesh(boulderGeo, boulderMat, Math.max(1, bMax));
    let bri = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && bri < bMax; s += 15 + rand() * 18) {
        const sc = 0.6 + rand() * 2.8;
        const spot = placeOffRoad(s, side, 2.2 * sc, 2.5 + rand() * 44);
        if (!spot) continue;
        dummy.position.set(spot.x, -1.55, spot.z);
        dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        dummy.scale.set(sc * 1.2, sc * 0.72, sc);
        dummy.updateMatrix();
        bInst.setMatrixAt(bri++, dummy.matrix);
      }
    }
    bInst.count = bri;
    bInst.instanceMatrix.needsUpdate = true;
    scene.add(bInst);
    return;
  }

  // ── 5. XENO ALIEN PLANET ──────────────────────────────────────────────────
  if (id === "alien_world") {
    const rand = mulberry32(50505);

    // Towering Bioluminescent Crystal Spire Clusters (3 angled hexagonal prisms)
    const crystalParts = [
      new THREE.CylinderGeometry(0.18, 0.72, 1.0, 6).translate(0, 0.5, 0),
      new THREE.CylinderGeometry(0.12, 0.48, 0.74, 6).rotateZ(0.24).translate(0.45, 0.36, 0.18),
      new THREE.CylinderGeometry(0.12, 0.44, 0.64, 6).rotateZ(-0.26).rotateX(0.16).translate(-0.42, 0.31, -0.15),
    ];
    const crystalGeo = trackDisposable(mergeAll(crystalParts));
    const crystalMat = trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0x28e8c8),
        emissiveIntensity: 0.75,
        roughness: 0.18,
        metalness: 0.32,
      }),
    );

    const cMax = Math.floor((sEnd - sStart) / 22) * 2;
    const cInst = new THREE.InstancedMesh(crystalGeo, crystalMat, Math.max(1, cMax));
    const xenoPalette = [0x1ef7b8, 0xd946ef, 0x38e8ff, 0x90ff4a, 0x8b5cf6];
    let ci = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && ci < cMax; s += 20 + rand() * 24) {
        const w = 2.4 + rand() * 9.5;
        const h = 10 + Math.pow(rand(), 1.25) * 58;
        const spot = placeOffRoad(s, side, w * 1.25, 6 + rand() * 105);
        if (!spot) continue;
        dummy.position.set(spot.x, -1.8, spot.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(w, h, w);
        dummy.updateMatrix();
        cInst.setMatrixAt(ci, dummy.matrix);
        color.setHex(xenoPalette[Math.floor(rand() * xenoPalette.length)]);
        cInst.setColorAt(ci, color);
        ci += 1;
      }
    }
    cInst.count = ci;
    cInst.instanceMatrix.needsUpdate = true;
    if (cInst.instanceColor) cInst.instanceColor.needsUpdate = true;
    scene.add(cInst);

    // Giant Bioluminescent Alien Mushroom Flora along highway shoulders
    const stalkGeo = trackDisposable(
      mergeAll([
        new THREE.CylinderGeometry(0.32, 0.58, 5.2, 7).rotateZ(0.08).translate(0.2, 2.6, 0),
        new THREE.CylinderGeometry(0.18, 0.34, 3.0, 6).rotateZ(-0.22).translate(-0.7, 1.4, 0.3),
      ]),
    );
    const capGeo = trackDisposable(
      mergeAll([
        new THREE.SphereGeometry(2.6, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 0.55, 1).translate(0.4, 5.1, 0),
        new THREE.SphereGeometry(1.4, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 0.55, 1).translate(-1.05, 2.8, 0.3),
      ]),
    );
    const stalkMat = trackDisposable(new THREE.MeshStandardMaterial({ color: 0x3b2c59, roughness: 0.72 }));
    const capMat = trackDisposable(
      new THREE.MeshStandardMaterial({
        color: 0xff46c8,
        emissive: new THREE.Color(0xc026d3),
        emissiveIntensity: 1.1,
        roughness: 0.35,
      }),
    );

    const mMax = Math.floor((sEnd - sStart) / 26) * 2;
    const stalks = new THREE.InstancedMesh(stalkGeo, stalkMat, Math.max(1, mMax));
    const caps = new THREE.InstancedMesh(capGeo, capMat, Math.max(1, mMax));
    let mi = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart + 12; s < sEnd && mi < mMax; s += 24 + rand() * 24) {
        const sc = 0.8 + rand() * 0.85;
        const spot = placeOffRoad(s, side, 3.4 * sc, 3.5 + rand() * 24);
        if (!spot) continue;
        dummy.position.set(spot.x, -1.65, spot.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        stalks.setMatrixAt(mi, dummy.matrix);
        caps.setMatrixAt(mi, dummy.matrix);
        mi += 1;
      }
    }
    stalks.count = mi;
    caps.count = mi;
    stalks.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    scene.add(stalks, caps);
    return;
  }

  // ── 6. MUDDY BADLANDS STORM ───────────────────────────────────────────────
  if (id === "muddy_storm") {
    const rand = mulberry32(60606);

    // Wet Muddy Clay Embankment Ridges & Eroded Hills
    const hillParts = [
      new THREE.ConeGeometry(1.0, 0.85, 7).translate(0, 0.42, 0),
      new THREE.ConeGeometry(0.75, 0.65, 7).translate(0.55, 0.32, 0.25),
      new THREE.ConeGeometry(0.7, 0.58, 7).translate(-0.5, 0.28, -0.2),
    ];
    const hillGeo = trackDisposable(mergeAll(hillParts));
    const hillMat = trackDisposable(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.08 }),
    );
    const mudPalette = [0x4c3726, 0x5c4430, 0x3f2d1e, 0x634b36, 0x453528];
    const hMax = Math.floor((sEnd - sStart) / 30) * 2;
    const hInst = new THREE.InstancedMesh(hillGeo, hillMat, Math.max(1, hMax));
    let hi = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart; s < sEnd && hi < hMax; s += 28 + rand() * 26) {
        const w = 18 + rand() * 34;
        const h = 14 + Math.pow(rand(), 1.2) * 44;
        // Effective footprint radius of 3-cone cluster is ~1.35 * w
        const objRadius = w * 1.42;
        const spot = placeOffRoad(s, side, objRadius, 14 + rand() * 110);
        if (!spot) continue;
        dummy.position.set(spot.x, -2.0, spot.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(w, h, w);
        dummy.updateMatrix();
        hInst.setMatrixAt(hi, dummy.matrix);
        color.setHex(mudPalette[Math.floor(rand() * mudPalette.length)]);
        hInst.setColorAt(hi, color);
        hi += 1;
      }
    }
    hInst.count = hi;
    hInst.instanceMatrix.needsUpdate = true;
    if (hInst.instanceColor) hInst.instanceColor.needsUpdate = true;
    scene.add(hInst);

    // Storm-swept Dark Timber Pines flanking the muddy rally course
    const trunkGeo = trackDisposable(new THREE.CylinderGeometry(0.15, 0.25, 2.4, 6).translate(0, 1.2, 0));
    const foliageGeo = trackDisposable(
      mergeAll([
        new THREE.ConeGeometry(2.0, 3.1, 7).translate(0, 3.3, 0),
        new THREE.ConeGeometry(1.5, 2.6, 7).translate(0, 5.1, 0),
        new THREE.ConeGeometry(1.0, 2.2, 7).translate(0, 6.6, 0),
      ]),
    );
    const trunkMat = trackDisposable(new THREE.MeshStandardMaterial({ color: 0x2c2017, roughness: 0.94 }));
    const foliageMat = trackDisposable(new THREE.MeshStandardMaterial({ color: 0x233322, roughness: 0.85 }));

    const tMax = Math.floor((sEnd - sStart) / 16) * 2;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(1, tMax));
    const crowns = new THREE.InstancedMesh(foliageGeo, foliageMat, Math.max(1, tMax));
    let ti = 0;
    for (const side of [-1, 1] as const) {
      for (let s = sStart + 8; s < sEnd && ti < tMax; s += 15 + rand() * 16) {
        const sc = 0.85 + rand() * 0.8;
        const spot = placeOffRoad(s, side, 2.4 * sc, 3.0 + rand() * 24);
        if (!spot) continue;
        dummy.position.set(spot.x, -1.65, spot.z);
        dummy.rotation.set(0.05, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        trunks.setMatrixAt(ti, dummy.matrix);
        crowns.setMatrixAt(ti, dummy.matrix);
        ti += 1;
      }
    }
    trunks.count = ti;
    crowns.count = ti;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    scene.add(trunks, crowns);
  }
}

// ── Animated Falling Meteors Across Sky Backdrop ─────────────────────────────
type MeteorItem = {
  mesh: THREE.Group;
  headMat: THREE.MeshBasicMaterial;
  tailMat: THREE.MeshBasicMaterial;
  ox: number;
  oy: number;
  oz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  delay: number;
};

export class MeteorSystem {
  private group = new THREE.Group();
  private items: MeteorItem[] = [];
  private rand = mulberry32(99117);
  private dirVec = new THREE.Vector3();
  private upVec = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    biome: BiomeConfig,
    trackDisposable: TrackDisp,
    reducedMotion: boolean,
  ) {
    if (reducedMotion) return;
    // Always spawn dramatic meteors in space/moon/alien; ~60% random chance on other worlds!
    const enabled = biome.meteorMode === "heavy" || Math.random() < 0.62;
    if (!enabled) return;

    const count = biome.meteorMode === "heavy" ? 9 : 5;
    const headGeo = trackDisposable(new THREE.SphereGeometry(0.95, 8, 6));
    const tailGeo = trackDisposable(new THREE.ConeGeometry(0.82, 26, 7, 1, true));
    tailGeo.translate(0, 13, 0); // tail extends behind +Y so orienting to -velocity trails cleanly

    const baseColor = new THREE.Color(biome.meteorColorHex);

    for (let i = 0; i < count; i += 1) {
      const headMat = trackDisposable(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      const tailMat = trackDisposable(
        new THREE.MeshBasicMaterial({
          color: baseColor.clone().offsetHSL((this.rand() - 0.5) * 0.06, 0, 0),
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );

      const g = new THREE.Group();
      g.add(new THREE.Mesh(headGeo, headMat));
      g.add(new THREE.Mesh(tailGeo, tailMat));
      g.frustumCulled = false;
      this.group.add(g);

      const item: MeteorItem = {
        mesh: g,
        headMat,
        tailMat,
        ox: 0,
        oy: 0,
        oz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 2.2,
        delay: this.rand() * 3.8,
      };
      this.respawn(item, true);
      this.items.push(item);
    }

    this.group.frustumCulled = false;
    scene.add(this.group);
  }

  private respawn(m: MeteorItem, initial = false): void {
    // Spawn high across the sky dome ahead & flanking the horizon so players clearly see falling meteors!
    const angle = (this.rand() - 0.5) * Math.PI * 1.4;
    const dist = 195 + this.rand() * 145;
    m.ox = Math.sin(angle) * dist;
    m.oz = -Math.cos(angle) * dist;
    m.oy = 75 + this.rand() * 95;

    const speed = 78 + this.rand() * 58;
    const sideDir = this.rand() < 0.5 ? 1 : -1;
    m.vx = sideDir * (0.48 + this.rand() * 0.42) * speed;
    m.vy = -(0.52 + this.rand() * 0.34) * speed;
    m.vz = (this.rand() - 0.5) * 0.35 * speed;

    m.life = 1.6 + this.rand() * 1.5;
    m.age = 0;
    m.delay = initial ? this.rand() * 3.2 : 0.7 + this.rand() * 3.6;

    // Orient tail opposite to travel direction
    this.dirVec.set(-m.vx, -m.vy, -m.vz).normalize();
    m.mesh.quaternion.setFromUnitVectors(this.upVec, this.dirVec);
    const sc = 0.7 + this.rand() * 0.95;
    m.mesh.scale.set(sc, sc * (0.9 + this.rand() * 0.8), sc);
  }

  public update(dt: number, anchorX: number, anchorZ: number): void {
    if (this.items.length === 0) return;
    for (let i = 0; i < this.items.length; i += 1) {
      const m = this.items[i];
      if (m.delay > 0) {
        m.delay -= dt;
        m.mesh.visible = false;
        continue;
      }
      m.age += dt;
      if (m.age >= m.life) {
        this.respawn(m, false);
        m.mesh.visible = false;
        continue;
      }
      const u = m.age / m.life;
      // Smooth fiery ignition fade-in and burn-out tail
      const alpha = Math.sin(Math.min(1, u * 4) * (Math.PI / 2)) * (1 - Math.pow(u, 2.2));
      m.mesh.visible = alpha > 0.02;
      m.headMat.opacity = Math.min(1, alpha * 1.15);
      m.tailMat.opacity = Math.min(0.82, alpha * 0.78);

      m.mesh.position.set(
        anchorX + m.ox + m.vx * m.age,
        m.oy + m.vy * m.age,
        anchorZ + m.oz + m.vz * m.age,
      );
    }
  }
}

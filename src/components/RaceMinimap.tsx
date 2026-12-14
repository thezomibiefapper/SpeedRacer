"use client";

import { useEffect, useMemo, useRef } from "react";
import type { SceneViewState, VisualRacerSeed } from "@/lib/race-core";
import {
  TRACK_START_OFFSET,
  buildPath2DTable,
  laneSlotsForCount,
  samplePath2D,
} from "@/game/track-path";

type RaceMinimapProps = {
  racers: VisualRacerSeed[];
  getViewState: () => SceneViewState;
  raceDistance: number;
};

const ROAD_HALF_WIDTH = 9.2;
const METERS_PER_PIXEL = 1.15; // Sky-view scale: ~155m forward, ~65m behind on a 180px radar

export default function RaceMinimap({
  racers,
  getViewState,
  raceDistance,
}: RaceMinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const distLabelRef = useRef<HTMLSpanElement | null>(null);

  const safeDistance = Math.max(120, raceDistance);

  const pathTable = useMemo(
    () => buildPath2DTable(-120, TRACK_START_OFFSET + safeDistance + 220, 2),
    [safeDistance],
  );

  const lanes = useMemo(() => laneSlotsForCount(racers.length), [racers.length]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = 176;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    // Smoothly interpolated longitudinal track positions per car
    const smoothS = racers.map(() => TRACK_START_OFFSET);
    const finishS = TRACK_START_OFFSET + safeDistance;

    const tmpSample = { x: 0, z: 0, heading: 0 };
    const tmpCar = { x: 0, z: 0, heading: 0 };

    let raf = 0;
    let lastTs = performance.now();
    let lastDistText = "";

    const worldToRadar = (
      wx: number,
      wz: number,
      px: number,
      pz: number,
      cosH: number,
      sinH: number,
      cx: number,
      cy: number,
    ): [number, number] => {
      const dx = wx - px;
      const dz = wz - pz;
      // Local track forward is (sin(h), -cos(h)), right is (cos(h), sin(h))
      const localRight = dx * cosH + dz * sinH;
      const localFwd = dx * sinH - dz * cosH;
      return [
        cx + localRight / METERS_PER_PIXEL,
        cy - localFwd / METERS_PER_PIXEL,
      ];
    };

    const frame = (ts: number) => {
      raf = window.requestAnimationFrame(frame);
      const dt = Math.min(0.08, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const view = getViewState();
      const followRate = 1 - Math.exp(-dt * 9.5);

      for (let i = 0; i < racers.length; i += 1) {
        const target = view.targets[i];
        const prog = target ? Math.max(0, Math.min(1, target.progress)) : 0;
        const targetS = TRACK_START_OFFSET + prog * safeDistance;
        smoothS[i] += (targetS - smoothS[i]) * followRate;
      }

      const playerS = smoothS[0] ?? TRACK_START_OFFSET;
      const playerLane = lanes[0] ?? 0;

      // Sample player world position & heading
      samplePath2D(pathTable, playerS, tmpSample);
      const pHeading = tmpSample.heading;
      const cosH = Math.cos(pHeading);
      const sinH = Math.sin(pHeading);
      const playerX = tmpSample.x + cosH * playerLane;
      const playerZ = tmpSample.z + sinH * playerLane;

      // Update distance-to-finish readout without React re-renders
      const remainingMeters = Math.max(0, Math.round(finishS - playerS));
      const nextDistText = remainingMeters === 0 ? "FIN" : `${remainingMeters}M`;
      if (distLabelRef.current && nextDistText !== lastDistText) {
        lastDistText = nextDistText;
        distLabelRef.current.textContent = nextDistText;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const W = size;
      const H = size;
      const cx = W * 0.5;
      const cy = H * 0.67;

      // 1. Dark GTA satellite radar background
      ctx.fillStyle = "#060913";
      ctx.fillRect(0, 0, W, H);

      // Subtle atmospheric night-city tint gradient
      const bgGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, W * 0.72);
      bgGrad.addColorStop(0, "rgba(24, 42, 74, 0.36)");
      bgGrad.addColorStop(0.65, "rgba(10, 16, 30, 0.22)");
      bgGrad.addColorStop(1, "rgba(4, 6, 12, 0.72)");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // 2. Rotating world-space midnight city-block grid (creates crisp sky-view motion)
      const gridStep = 42;
      const baseGx = Math.floor(playerX / gridStep) * gridStep;
      const baseGz = Math.floor(playerZ / gridStep) * gridStep;

      ctx.strokeStyle = "rgba(120, 168, 220, 0.085)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = baseGx - gridStep * 5; gx <= baseGx + gridStep * 5; gx += gridStep) {
        const [x0, y0] = worldToRadar(gx, baseGz - gridStep * 5, playerX, playerZ, cosH, sinH, cx, cy);
        const [x1, y1] = worldToRadar(gx, baseGz + gridStep * 5, playerX, playerZ, cosH, sinH, cx, cy);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      for (let gz = baseGz - gridStep * 5; gz <= baseGz + gridStep * 5; gz += gridStep) {
        const [x0, y0] = worldToRadar(baseGx - gridStep * 5, gz, playerX, playerZ, cosH, sinH, cx, cy);
        const [x1, y1] = worldToRadar(baseGx + gridStep * 5, gz, playerX, playerZ, cosH, sinH, cx, cy);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();

      // Subtle dark-navy city block pads flanking the grid
      ctx.fillStyle = "rgba(18, 28, 48, 0.28)";
      for (let ix = -4; ix <= 4; ix += 1) {
        for (let iz = -4; iz <= 4; iz += 1) {
          const bx = baseGx + ix * gridStep + 6;
          const bz = baseGz + iz * gridStep + 6;
          const [rx, ry] = worldToRadar(bx, bz, playerX, playerZ, cosH, sinH, cx, cy);
          if (rx < -30 || rx > W + 30 || ry < -30 || ry > H + 30) continue;
          ctx.save();
          ctx.translate(rx, ry);
          ctx.rotate(-pHeading);
          ctx.fillRect(0, 0, (gridStep - 12) / METERS_PER_PIXEL, (gridStep - 12) / METERS_PER_PIXEL);
          ctx.restore();
        }
      }

      // 3. Curved expressway ribbon sampled directly from shared track spine
      const sMin = Math.max(-100, playerS - 95);
      const sMax = Math.min(finishS + 140, playerS + 195);
      const sampleStep = 4;

      const leftEdge: [number, number][] = [];
      const rightEdge: [number, number][] = [];
      const centerPts: [number, number][] = [];

      for (let s = sMin; s <= sMax; s += sampleStep) {
        samplePath2D(pathTable, s, tmpCar);
        const c = Math.cos(tmpCar.heading);
        const sn = Math.sin(tmpCar.heading);
        const lx = tmpCar.x - c * ROAD_HALF_WIDTH;
        const lz = tmpCar.z - sn * ROAD_HALF_WIDTH;
        const rx = tmpCar.x + c * ROAD_HALF_WIDTH;
        const rz = tmpCar.z + sn * ROAD_HALF_WIDTH;

        leftEdge.push(worldToRadar(lx, lz, playerX, playerZ, cosH, sinH, cx, cy));
        rightEdge.push(worldToRadar(rx, rz, playerX, playerZ, cosH, sinH, cx, cy));
        centerPts.push(worldToRadar(tmpCar.x, tmpCar.z, playerX, playerZ, cosH, sinH, cx, cy));
      }

      if (leftEdge.length >= 2) {
        // Road polygon fill (GTA light-slate asphalt on dark midnight map)
        ctx.beginPath();
        ctx.moveTo(leftEdge[0][0], leftEdge[0][1]);
        for (let i = 1; i < leftEdge.length; i += 1) {
          ctx.lineTo(leftEdge[i][0], leftEdge[i][1]);
        }
        for (let i = rightEdge.length - 1; i >= 0; i -= 1) {
          ctx.lineTo(rightEdge[i][0], rightEdge[i][1]);
        }
        ctx.closePath();
        ctx.fillStyle = "rgba(44, 58, 84, 0.92)";
        ctx.fill();

        // Crisp neon-ice shoulder rails
        ctx.strokeStyle = "rgba(34, 229, 255, 0.62)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(leftEdge[0][0], leftEdge[0][1]);
        for (let i = 1; i < leftEdge.length; i += 1) ctx.lineTo(leftEdge[i][0], leftEdge[i][1]);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(rightEdge[0][0], rightEdge[0][1]);
        for (let i = 1; i < rightEdge.length; i += 1) ctx.lineTo(rightEdge[i][0], rightEdge[i][1]);
        ctx.stroke();

        // Dashed GPS center guide line
        ctx.save();
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(centerPts[0][0], centerPts[0][1]);
        for (let i = 1; i < centerPts.length; i += 1) ctx.lineTo(centerPts[i][0], centerPts[i][1]);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Start & Checkered Finish line strips when visible on radar
      const drawTrackBar = (barS: number, checkered: boolean) => {
        if (barS < sMin || barS > sMax) return;
        samplePath2D(pathTable, barS, tmpCar);
        const c = Math.cos(tmpCar.heading);
        const sn = Math.sin(tmpCar.heading);
        const [x0, y0] = worldToRadar(
          tmpCar.x - c * ROAD_HALF_WIDTH,
          tmpCar.z - sn * ROAD_HALF_WIDTH,
          playerX,
          playerZ,
          cosH,
          sinH,
          cx,
          cy,
        );
        const [x1, y1] = worldToRadar(
          tmpCar.x + c * ROAD_HALF_WIDTH,
          tmpCar.z + sn * ROAD_HALF_WIDTH,
          playerX,
          playerZ,
          cosH,
          sinH,
          cx,
          cy,
        );
        if (checkered) {
          const segs = 6;
          for (let k = 0; k < segs; k += 1) {
            const t0 = k / segs;
            const t1 = (k + 1) / segs;
            ctx.strokeStyle = k % 2 === 0 ? "#ffffff" : "#ff2d7a";
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0);
            ctx.lineTo(x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1);
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      };

      drawTrackBar(TRACK_START_OFFSET, false);
      drawTrackBar(finishS, true);

      // 5. Subtle forward radar headlight vision cone from player
      const coneGrad = ctx.createLinearGradient(cx, cy, cx, cy - 68);
      coneGrad.addColorStop(0, "rgba(34, 229, 255, 0.24)");
      coneGrad.addColorStop(1, "rgba(34, 229, 255, 0)");
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - 24, cy - 66);
      ctx.lineTo(cx + 24, cy - 66);
      ctx.closePath();
      ctx.fill();

      // 6. Rival car blips (exact relative positions; edge-clamped when off-radar like GTA V)
      const pad = 12;
      for (let i = 1; i < racers.length; i += 1) {
        const rival = racers[i];
        const rS = smoothS[i] ?? TRACK_START_OFFSET;
        const rLane = lanes[i] ?? 0;

        samplePath2D(pathTable, rS, tmpCar);
        const rc = Math.cos(tmpCar.heading);
        const rs = Math.sin(tmpCar.heading);
        const wx = tmpCar.x + rc * rLane;
        const wz = tmpCar.z + rs * rLane;

        const [rx, ry] = worldToRadar(wx, wz, playerX, playerZ, cosH, sinH, cx, cy);
        const inBounds = rx >= pad && rx <= W - pad && ry >= pad + 12 && ry <= H - pad - 12;

        if (inBounds) {
          // Glow halo
          ctx.beginPath();
          ctx.arc(rx, ry, 7.5, 0, Math.PI * 2);
          ctx.fillStyle = `${rival.accentHex}38`;
          ctx.fill();

          // GTA circular rival blip with crisp dark ring + bright fill
          ctx.beginPath();
          ctx.arc(rx, ry, 4.4, 0, Math.PI * 2);
          ctx.fillStyle = rival.accentHex;
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();
        } else {
          // Edge-clamped directional caret pointing to off-screen rival
          const dx = rx - cx;
          const dy = ry - cy;
          const angle = Math.atan2(dy, dx);
          const halfW = W * 0.5 - pad;
          const halfHTop = cy - (pad + 14);
          const halfHBot = H - (pad + 14) - cy;
          const scaleX = Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : 999;
          const scaleY =
            dy < -0.001
              ? halfHTop / Math.abs(dy)
              : dy > 0.001
                ? halfHBot / Math.abs(dy)
                : 999;
          const scale = Math.min(scaleX, scaleY);
          const ex = cx + dx * scale;
          const ey = cy + dy * scale;

          ctx.save();
          ctx.translate(ex, ey);
          ctx.rotate(angle);
          ctx.beginPath();
          ctx.moveTo(5.5, 0);
          ctx.lineTo(-4, -3.8);
          ctx.lineTo(-2.2, 0);
          ctx.lineTo(-4, 3.8);
          ctx.closePath();
          ctx.fillStyle = rival.accentHex;
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();
          ctx.restore();
        }
      }

      // 7. Player GTA navigation arrow at (cx, cy) facing straight UP
      ctx.save();
      ctx.translate(cx, cy);
      // Soft heat-pink aura
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 45, 122, 0.25)";
      ctx.fill();

      // Sharp GTA player chevron
      ctx.beginPath();
      ctx.moveTo(0, -8.5);
      ctx.lineTo(6.5, 6.2);
      ctx.lineTo(0, 3.2);
      ctx.lineTo(-6.5, 6.2);
      ctx.closePath();
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#ff2d7a";
      ctx.stroke();
      ctx.restore();

      // 8. Orbiting North ('N') compass indicator along top-outer rim
      const northAngle = -Math.PI / 2 - pHeading;
      const nDist = Math.min(W, H) * 0.43;
      const nx = Math.max(14, Math.min(W - 14, cx + Math.cos(northAngle) * nDist));
      const ny = Math.max(18, Math.min(H - 22, cy + Math.sin(northAngle) * nDist));

      ctx.beginPath();
      ctx.arc(nx, ny, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(6, 9, 18, 0.92)";
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = "700 8px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("N", nx, ny + 0.5);

      // 9. Inner edge depth vignette
      const edgeGrad = ctx.createRadialGradient(cx, H * 0.5, W * 0.36, cx, H * 0.5, W * 0.72);
      edgeGrad.addColorStop(0, "rgba(0,0,0,0)");
      edgeGrad.addColorStop(1, "rgba(3,5,10,0.68)");
      ctx.fillStyle = edgeGrad;
      ctx.fillRect(0, 0, W, H);

      ctx.restore();
    };

    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
  }, [getViewState, lanes, pathTable, racers, safeDistance]);

  return (
    <div
      className="pointer-events-none relative overflow-hidden rounded-2xl border border-white/15 bg-[#050812]/88 p-1.5 shadow-[0_18px_48px_-12px_rgba(0,0,0,0.92)] backdrop-blur-md"
      aria-label="Sky view race radar"
    >
      {/* Motorsport corner accents */}
      <span className="pointer-events-none absolute left-0 top-0 h-4 w-4 rounded-tl-2xl border-l-2 border-t-2 border-heat/80" />
      <span className="pointer-events-none absolute bottom-0 right-0 h-4 w-4 rounded-br-2xl border-b-2 border-r-2 border-ice/75" />

      <div className="relative h-[132px] w-[132px] overflow-hidden rounded-xl border border-white/10 sm:h-[156px] sm:w-[156px] lg:h-[176px] lg:w-[176px]">
        <canvas ref={canvasRef} className="block h-full w-full" />

        {/* Sleek top overlay strip */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent px-2.5 pb-2 pt-1.5">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-ice/90">
            <span className="h-1.5 w-1.5 rounded-full bg-ice shadow-[0_0_8px_#22e5ff]" />
            GPS
          </span>
          <span
            ref={distLabelRef}
            className="font-brand text-[11px] font-bold tracking-[0.08em] tabular-nums text-white/90"
          >
            {Math.round(safeDistance)}M
          </span>
        </div>

        {/* Subtle bottom scanbar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-black/75 to-transparent" />
      </div>
    </div>
  );
}

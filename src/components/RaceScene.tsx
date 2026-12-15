"use client";

import { useEffect, useRef, useState } from "react";
import type { SceneViewState, VisualRacerSeed } from "@/lib/race-core";
import type { BiomeId } from "@/game/biomes";
import type { CameraMode } from "@/game/race-renderer";

export type RendererHandle = {
  setCameraMode(mode: CameraMode): void;
  setInstantFollow(on: boolean): void;
  renderOnce(): void;
  debugInfo(): unknown;
  dispose(): void;
};

type Props = {
  racers: VisualRacerSeed[];
  getViewState: () => SceneViewState;
  raceDistance?: number;
  biome?: BiomeId;
  cameraMode?: CameraMode;
  instantFollow?: boolean;
  onRenderer?: (handle: RendererHandle | null) => void;
  onReady?: () => void;
};

/**
 * Host for the 3D renderer. Three.js lives in its own chunk and is only fetched
 * once a race screen mounts, so the landing page never pays for it. If WebGL is
 * unavailable the race keeps running on a CSS backdrop instead of failing.
 */
export default function RaceScene({
  racers,
  getViewState,
  raceDistance,
  biome = "neon_city",
  cameraMode = "chase",
  instantFollow = false,
  onRenderer,
  onReady,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);
  const stateRef = useRef(getViewState);
  const readyRef = useRef(onReady);
  const racersRef = useRef(racers);
  const distanceRef = useRef(raceDistance);
  const rendererRef = useRef<RendererHandle | null>(null);
  const onRendererRef = useRef(onRenderer);
  useEffect(() => {
    stateRef.current = getViewState;
    readyRef.current = onReady;
    racersRef.current = racers;
    distanceRef.current = raceDistance;
    onRendererRef.current = onRenderer;
  });

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const mod = await import("@/game/race-renderer");
        if (cancelled || !canvasRef.current) return;
        const renderer = new mod.RaceRenderer({
          canvas: canvasRef.current,
          racers: racersRef.current,
          raceDistance: distanceRef.current,
          biome,
          getViewState: () => stateRef.current(),
          onReady: () => readyRef.current?.(),
          onError: (error) => {
            console.error("[speedracer] renderer", error);
            if (!cancelled) setFailed(true);
          },
          reducedMotion:
            typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        });
        if (cancelled) {
          renderer.dispose();
          return;
        }
        rendererRef.current = renderer;
        onRendererRef.current?.(renderer);
      } catch (error) {
        console.error("[speedracer] scene init failed", error);
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      onRendererRef.current?.(null);
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, [biome]);

  useEffect(() => {
    rendererRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    rendererRef.current?.setInstantFollow(instantFollow);
  }, [instantFollow]);

  return (
    <div className="absolute inset-0 overflow-hidden">
      <canvas ref={canvasRef} className="block h-full w-full touch-none" aria-hidden="true" tabIndex={-1} />
      {failed ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_50%_18%,#3d1c52_0%,#150f2a_45%,#05060b_100%)]">
          <p className="max-w-xs px-6 text-center text-[11px] font-semibold uppercase tracking-[0.24em] text-white/55">
            3D garage offline. The race is still live.
          </p>
        </div>
      ) : null}
    </div>
  );
}

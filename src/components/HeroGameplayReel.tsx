"use client";

import { useEffect, useRef, useState } from "react";
import { getCarColor, type CarId } from "@/lib/cars";
import type { SceneViewState, VisualRacerSeed } from "@/lib/race-core";

export type ReelCue = "3" | "2" | "1" | "GO!";

function makeDemoRacer(
  id: string,
  name: string,
  carId: CarId,
  colorIndex: number,
  isPlayer: boolean,
): VisualRacerSeed {
  const c = getCarColor(carId, colorIndex);
  return {
    id,
    name,
    carId,
    colorIndex,
    colorHex: c.hex,
    accentHex: c.accent,
    isPlayer,
    isBot: !isPlayer,
  };
}

const DEMO_RACERS: VisualRacerSeed[] = [
  makeDemoRacer("hero-p1", "You", "aventador", 1, true),
  makeDemoRacer("hero-p2", "Rival 1", "gtr", 0, false),
  makeDemoRacer("hero-p3", "Rival 2", "gt3", 0, false),
  makeDemoRacer("hero-p4", "Rival 3", "720s", 0, false),
];

const LOOP_MS = 4000;
const COUNTDOWN_END_MS = 1650;

/**
 * Live 4-second looping 3D gameplay backdrop for the homepage hero.
 * Plays a real Need for Speed midnight highway launch cycle (3 -> 2 -> 1 -> GO!
 * full-throttle sprint with brake flares, suspension squat, and shift backfire pops),
 * then smoothly resets to the grid every 4 seconds.
 */
export default function HeroGameplayReel({
  paused = false,
  onCueChange,
}: {
  paused?: boolean;
  onCueChange?: (cue: ReelCue) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  const inViewRef = useRef(true);
  const onCueRef = useRef(onCueChange);
  const [cue, setCue] = useState<ReelCue>("3");
  const [shutter, setShutter] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    onCueRef.current = onCueChange;
  }, [onCueChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let disposed = false;
    let renderer: import("@/game/race-renderer").RaceRenderer | null = null;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    // Track loop state in a ref-like closure so RaceRenderer pulls at 60fps with zero React churn
    let cycleStart = performance.now();
    let lastCycleIdx = -1;
    let lastCue: ReelCue = "3";
    let lastKeyPulse = 0;

    const io = new IntersectionObserver(
      (entries) => {
        inViewRef.current = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 },
    );
    io.observe(container);

    const viewState: SceneViewState = {
      phase: "countdown",
      playerFinished: false,
      playerWpm: 0,
      targets: DEMO_RACERS.map(() => ({ progress: 0, finished: false })),
      playerKeyAt: 0,
      playerTypoAt: 0,
    };

    const getViewState = (): SceneViewState => {
      if (reduced) {
        viewState.phase = "countdown";
        for (let i = 0; i < viewState.targets.length; i += 1) {
          viewState.targets[i].progress = 0;
          viewState.targets[i].finished = false;
        }
        return viewState;
      }

      const now = performance.now();
      if (pausedRef.current || !inViewRef.current) {
        // Freeze cycle clock smoothly while out of view or modal is open
        cycleStart = now - (((now - cycleStart) % LOOP_MS) + LOOP_MS) % LOOP_MS;
        return viewState;
      }

      const elapsedTotal = now - cycleStart;
      const cycleIdx = Math.floor(elapsedTotal / LOOP_MS);
      const t = elapsedTotal % LOOP_MS;

      // Clean instant reset to starting grid at each 4-second loop boundary
      if (cycleIdx !== lastCycleIdx) {
        lastCycleIdx = cycleIdx;
        renderer?.setInstantFollow(true);
        window.setTimeout(() => {
          if (!disposed) renderer?.setInstantFollow(false);
        }, 60);
      }

      // Brief cinema shutter dip at the very end of the 4s loop to hide the grid reset
      const wantsShutter = t > LOOP_MS - 200 || t < 110;
      setShutter((prev) => (prev === wantsShutter ? prev : wantsShutter));

      let nextCue: ReelCue;
      if (t < 550) nextCue = "3";
      else if (t < 1100) nextCue = "2";
      else if (t < COUNTDOWN_END_MS) nextCue = "1";
      else nextCue = "GO!";

      if (nextCue !== lastCue) {
        lastCue = nextCue;
        setCue(nextCue);
        onCueRef.current?.(nextCue);
      }

      if (t < COUNTDOWN_END_MS) {
        viewState.phase = "countdown";
        for (let i = 0; i < viewState.targets.length; i += 1) {
          viewState.targets[i].progress = 0;
          viewState.targets[i].finished = false;
        }
      } else {
        viewState.phase = "racing";
        const raceT = Math.min(1, (t - COUNTDOWN_END_MS) / (LOOP_MS - COUNTDOWN_END_MS));
        // Punchy launch acceleration curve so cars visibly squat, shift & tear through the wet highway
        const ease = raceT * raceT * (2.2 - 1.2 * raceT);
        viewState.targets[0].progress = ease * 0.215; // Player surges slightly ahead
        viewState.targets[1].progress = ease * 0.195;
        viewState.targets[2].progress = ease * 0.184;
        viewState.targets[3].progress = ease * 0.172;

        // Rhythmic throttle pulses so you see real chassis squat & gear-shift exhaust backfire pops
        if (now - lastKeyPulse > 230) {
          lastKeyPulse = now;
          viewState.playerKeyAt = now;
        }
      }
      return viewState;
    };

    void import("@/game/race-renderer").then(({ RaceRenderer }) => {
      if (disposed || !canvasRef.current) return;
      try {
        renderer = new RaceRenderer({
          canvas: canvasRef.current,
          racers: DEMO_RACERS,
          raceDistance: 720,
          getViewState,
          reducedMotion: reduced,
          onReady: () => {
            if (!disposed) {
              renderer?.setCameraMode("close");
              setReady(true);
            }
          },
        });
      } catch {
        // Fallback gradient stays visible if WebGL is unavailable
      }
    });

    return () => {
      disposed = true;
      io.disconnect();
      renderer?.dispose();
    };
  }, []);

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {/* Live 3D Need for Speed midnight highway canvas */}
      <canvas
        ref={canvasRef}
        className={`h-full w-full object-cover transition-opacity duration-500 ${ready ? "opacity-100" : "opacity-0"}`}
      />

      {/* Subtle cinema shutter fade between 4-second loops */}
      <div
        className={`absolute inset-0 bg-[#05060b] transition-opacity duration-200 ${
          shutter ? "opacity-55" : "opacity-0"
        }`}
      />

      {/* Cinematic broadcast 3 · 2 · 1 · GO! cue floating cleanly over the open road */}
      {ready ? (
        <div className="pointer-events-none absolute right-[8%] top-[16%] hidden select-none lg:flex lg:flex-col lg:items-end">
          <span
            key={cue}
            className={`animate-count font-brand text-[4.5rem] font-bold italic leading-none tracking-tight ${
              cue === "GO!"
                ? "text-ice drop-shadow-[0_0_32px_rgba(34,229,255,0.85)]"
                : cue === "1"
                  ? "text-gold drop-shadow-[0_0_28px_rgba(255,225,77,0.75)]"
                  : "text-white/85 drop-shadow-[0_0_24px_rgba(255,45,122,0.55)]"
            }`}
          >
            {cue}
          </span>
        </div>
      ) : null}
    </div>
  );
}

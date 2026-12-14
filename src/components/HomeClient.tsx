"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CARS,
  CARS_BY_ID,
  clampColorIndex,
  getNextLockedCar,
  getUnlockedCars,
  isCarUnlocked,
  type CarId,
  type CarSpec,
} from "@/lib/cars";
import {
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  RIVAL_COUNTS,
  resolveAdaptivePace,
  sanitizeName,
  type DifficultyId,
  type Identity,
  type RivalCount,
} from "@/lib/race-core";
import type { BoardData } from "@/lib/leaderboard";
import {
  mergeServerSpeedStats,
  readProfile,
  readSoloSettings,
  saveRoomIdentityFor,
  writeProfile,
  writeSoloSettings,
  type PlayerSpeedStats,
  type SoloPaceMode,
} from "@/lib/client-store";
import { getRaceAudio } from "@/game/audio";
import AuthPanel from "./AuthPanel";
import HeroGameplayReel, { type ReelCue } from "./HeroGameplayReel";
import Leaderboard from "./Leaderboard";
import Logo from "./Logo";

export type HeaderAccount = { displayName: string; handle: string; avatarUrl: string | null };

type ModalKind = "settings" | "multi" | null;
type PaceMode = SoloPaceMode;

const CUE_SEQUENCE: ReelCue[] = ["3", "2", "1", "GO!"];

export default function HomeClient({ board, account }: { board: BoardData; account: HeaderAccount | null }) {
  const router = useRouter();
  const stats = board.stats;
  const [carId, setCarId] = useState<CarId>("gtr");
  const [colorIndex, setColorIndex] = useState(0);
  const [name, setName] = useState("");
  const [modal, setModal] = useState<ModalKind>(null);
  const [paceMode, setPaceMode] = useState<PaceMode>("adaptive");
  const [rivals, setRivals] = useState<RivalCount>(3);
  const [capacity, setCapacity] = useState(2);
  const [creating, setCreating] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [reelCue, setReelCue] = useState<ReelCue>("3");
  const [speedStats, setSpeedStats] = useState<PlayerSpeedStats>({
    bestWpm: 0,
    recentWpms: [],
    nearbyAvgWpm: 0,
    racesCompleted: 0,
  });
  const [sliderIndex, setSliderIndex] = useState(0);
  const [ready, setReady] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const car = CARS_BY_ID[carId] ?? CARS[0];

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const serverBest = board.personal?.bestWpm ?? 0;
      const serverRecent = (board.personal?.recent ?? []).filter((r) => !r.dnf).map((r) => r.wpm);
      const merged = mergeServerSpeedStats(serverBest, serverRecent);
      setSpeedStats(merged);

      const savedSettings = readSoloSettings();
      setPaceMode(savedSettings.paceMode);
      setRivals(savedSettings.rivals);

      const profile = readProfile();
      if (profile) {
        setName(profile.name);
        if (isCarUnlocked(profile.carId, merged.bestWpm)) {
          setCarId(profile.carId);
          setColorIndex(clampColorIndex(profile.carId, profile.colorIndex));
          const idx = CARS.findIndex((c) => c.id === profile.carId);
          if (idx >= 0) setSliderIndex(idx);
        } else {
          const unlocked = getUnlockedCars(merged.bestWpm);
          const fallbackCar = unlocked[unlocked.length - 1]?.id ?? "gtr";
          setCarId(fallbackCar);
          setColorIndex(0);
        }
      } else if (account) {
        setName(account.displayName);
      }
      setReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [account, board.personal]);

  useEffect(() => {
    if (!modal) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !creating && !launching) setModal(null);
    };
    window.addEventListener("keydown", onKey);
    const timer = window.setTimeout(() => dialogRef.current?.focus(), 30);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [modal, creating, launching]);

  const openModal = useCallback((kind: ModalKind) => {
    setModalError(null);
    setModal(kind);
    getRaceAudio().unlock();
  }, []);

  const changeCar = () => {
    if (creating || launching) return;
    setModal(null);
    window.requestAnimationFrame(() => {
      document.getElementById("garage")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const scrollToSlide = useCallback((index: number) => {
    const clamped = Math.max(0, Math.min(CARS.length - 1, index));
    setSliderIndex(clamped);
    const el = cardRefs.current[clamped];
    const container = sliderRef.current;
    if (el && container) {
      const targetLeft = el.offsetLeft - (container.clientWidth - el.clientWidth) / 2;
      container.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
    }
  }, []);

  const handleSliderScroll = useCallback(() => {
    const container = sliderRef.current;
    if (!container) return;
    const center = container.scrollLeft + container.clientWidth / 2;
    let closest = 0;
    let minDist = Infinity;
    cardRefs.current.forEach((el, idx) => {
      if (!el) return;
      const cardCenter = el.offsetLeft + el.clientWidth / 2;
      const d = Math.abs(center - cardCenter);
      if (d < minDist) {
        minDist = d;
        closest = idx;
      }
    });
    setSliderIndex(closest);
  }, []);

  const selectCar = (id: CarId, index: number) => {
    scrollToSlide(index);
    const spec = CARS_BY_ID[id];
    if (!isCarUnlocked(id, speedStats.bestWpm)) {
      getRaceAudio().typo();
      const needed = Math.max(1, spec.unlockWpm - speedStats.bestWpm);
      setLockNotice(
        `${spec.brand} ${spec.name} unlocks at ${spec.unlockWpm} WPM. Your best is ${speedStats.bestWpm} WPM (${needed} WPM to go).`,
      );
      return;
    }
    setLockNotice(null);
    setCarId(id);
    setColorIndex((prev) => clampColorIndex(id, prev));
    getRaceAudio().ui("click");
  };

  const pickColor = (id: CarId, index: number, cardIdx: number) => {
    if (!isCarUnlocked(id, speedStats.bestWpm)) {
      selectCar(id, cardIdx);
      return;
    }
    setLockNotice(null);
    setCarId(id);
    setColorIndex(clampColorIndex(id, index));
  };

  const cleanName = () => sanitizeName(name, "Racer");

  const adaptive = resolveAdaptivePace(speedStats.nearbyAvgWpm);
  const activeDifficulty: DifficultyId = paceMode === "adaptive" ? adaptive.difficulty : paceMode;
  const activeTargetWpm: number =
    paceMode === "adaptive" ? adaptive.targetWpm : DIFFICULTIES[paceMode].wpm;

  const updatePaceMode = (next: PaceMode) => {
    setPaceMode(next);
    writeSoloSettings({ paceMode: next, rivals });
  };

  const updateRivals = (next: RivalCount) => {
    setRivals(next);
    writeSoloSettings({ paceMode, rivals: next });
  };

  const startSolo = (overrideCar?: CarId, overrideColor?: number) => {
    if (launching) return;
    getRaceAudio().unlock();
    setLaunching(true);
    const clean = cleanName();
    const chosenCar = overrideCar ?? carId;
    const safeCar = isCarUnlocked(chosenCar, speedStats.bestWpm) ? chosenCar : "gtr";
    const safeColor = clampColorIndex(safeCar, overrideColor ?? colorIndex);
    writeProfile({ name: clean, carId: safeCar, colorIndex: safeColor });
    writeSoloSettings({ paceMode, rivals });
    const params = new URLSearchParams({
      car: safeCar,
      color: String(safeColor),
      difficulty: activeDifficulty,
      rivals: String(rivals),
      name: clean,
      adaptive: paceMode === "adaptive" ? "1" : "0",
      targetWpm: String(activeTargetWpm),
    });
    router.push(`/solo?${params.toString()}`);
  };

  const createGrid = async () => {
    if (creating) return;
    const clean = cleanName();
    const safeCar = isCarUnlocked(carId, speedStats.bestWpm) ? carId : "gtr";
    setCreating(true);
    setModalError(null);
    try {
      const response = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: clean,
          carId: safeCar,
          colorIndex: clampColorIndex(safeCar, colorIndex),
          capacity,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { code?: string; playerId?: string; token?: string; error?: string }
        | null;
      if (!response.ok || !data?.code || !data.playerId || !data.token) {
        setModalError(data?.error ?? "Could not open a grid. Try again.");
        return;
      }
      const identity: Identity = {
        playerId: data.playerId,
        token: data.token,
        name: clean,
        carId: safeCar,
        colorIndex: clampColorIndex(safeCar, colorIndex),
      };
      saveRoomIdentityFor(data.code, identity);
      writeProfile({ name: clean, carId: safeCar, colorIndex: clampColorIndex(safeCar, colorIndex) });
      router.push(`/race/${data.code}`);
    } catch {
      setModalError("Network problem. Check your connection and try again.");
    } finally {
      setCreating(false);
    }
  };

  const closeModal = () => {
    if (creating || launching) return;
    setModal(null);
  };

  const unlockedCars = getUnlockedCars(speedStats.bestWpm);
  const nextLocked = getNextLockedCar(speedStats.bestWpm);

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-[#05060b] text-slate-100">
      {/* ── HERO WITH LIVE 4-SECOND 3-2-1 LOOPING GAMEPLAY REEL ──────────── */}
      <section className="relative flex min-h-[min(100svh,840px)] flex-col overflow-hidden">
        {/* Ambient fallback + live 3D 4-second looping gameplay background */}
        <div className="hero-fallback absolute inset-0" />
        <HeroGameplayReel paused={modal !== null} onCueChange={setReelCue} />

        {/* Measured contrast scrim so foreground type & neon CTAs stay razor-sharp while live cars shine through */}
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(102deg,rgba(5,6,11,0.92)_0%,rgba(5,6,11,0.74)_42%,rgba(5,6,11,0.34)_72%,rgba(5,6,11,0.62)_100%)]" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#05060b]/85 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#05060b] via-[#05060b]/80 to-transparent" />

        {/* Clean 3-zone top bar */}
        <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between gap-8 px-5 py-4 sm:px-8 sm:py-5">
          <Link href="/" aria-label="SPEEDRACER home" className="shrink-0">
            <Logo size="md" />
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-white/75 md:flex">
            <a className="whitespace-nowrap transition hover:text-white" href="#garage">
              Garage
            </a>
            <a className="whitespace-nowrap transition hover:text-white" href="#modes">
              Race Modes
            </a>
            <a className="whitespace-nowrap transition hover:text-white" href="#leaderboard">
              Records
            </a>
            <button
              type="button"
              onClick={() => openModal("settings")}
              className="whitespace-nowrap transition hover:text-white"
            >
              Settings
            </button>
          </nav>

          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => openModal("settings")}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/14 bg-white/[0.06] text-white/80 backdrop-blur-md transition hover:border-white/30 hover:text-white md:hidden"
              aria-label="Open race settings"
            >
              <SettingsIcon />
            </button>
            <AuthPanel />
          </div>
        </header>

        {/* Above-the-fold 2-column hero: left headline + BOTH neon CTAs immediately visible; right 100% FREE focal showcase */}
        <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 items-center px-5 pb-10 pt-4 sm:px-8 sm:pb-12">
          <div className="grid w-full items-center gap-10 lg:grid-cols-[1.18fr_0.82fr] lg:gap-12">
            {/* Left column */}
            <div className="max-w-2xl">
              <p className="kicker animate-rise text-ice" style={{ animationDelay: "30ms" }}>
                Midnight Street Typing League
              </p>

              <h1
                className="animate-rise mt-3 font-brand text-[clamp(2.8rem,5.2vw,4.85rem)] font-bold italic uppercase leading-[0.94] tracking-[-0.02em] text-balance"
                style={{ animationDelay: "90ms" }}
              >
                <span className="block text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.55)]">Type Fast.</span>
                <span className="block bg-gradient-to-r from-[#ff2d7a] via-[#ff7a18] to-[#ffe14d] bg-clip-text text-transparent drop-shadow-[0_0_32px_rgba(255,45,122,0.45)]">
                  Drive Faster.
                </span>
              </h1>

              <p
                className="animate-rise mt-4 max-w-xl text-base leading-relaxed text-white/75"
                style={{ animationDelay: "150ms" }}
              >
                Widebody supercars tearing down a rain-drenched midnight expressway. Every clean keystroke surges you
                ahead of adaptive AI rivals, or share one link to launch live against friends.
              </p>

              {/* Both primary buttons immediately visible above the fold with electric neon aura */}
              <div
                className="animate-rise mt-7 flex flex-wrap items-center gap-4"
                style={{ animationDelay: "210ms" }}
              >
                <span className="neon-aura-heat w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={launching}
                    className="btn btn-heat btn-lg w-full sm:w-auto"
                    onClick={() => startSolo()}
                  >
                    <PlayIcon />
                    {launching ? "Launching..." : "Race vs Computer"}
                  </button>
                </span>

                <span className="neon-aura-ice w-full sm:w-auto">
                  <button
                    type="button"
                    className="btn btn-ice btn-lg w-full sm:w-auto"
                    onClick={() => openModal("multi")}
                  >
                    <InviteIcon />
                    Multiplayer Invite
                  </button>
                </span>
              </div>

              {/* Clean unboxed inline pace summary + settings shortcut */}
              <div
                className="animate-rise mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white/65"
                style={{ animationDelay: "250ms" }}
              >
                <span>
                  Solo setup:{" "}
                  <strong className="font-semibold text-white">
                    {paceMode === "adaptive" ? adaptive.badge : `${DIFFICULTIES[paceMode].label} · ${rivals} AI`}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-white/25">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => openModal("settings")}
                  className="inline-flex items-center gap-1.5 font-medium text-ice transition hover:text-white"
                >
                  <SettingsIcon />
                  <span>Customize rivals</span>
                </button>
              </div>

              {/* Compact, high-contrast tabular stats row */}
              <div
                className="animate-rise mt-7 grid max-w-xl grid-cols-2 gap-x-6 gap-y-4 border-t border-white/12 pt-5 sm:grid-cols-4"
                style={{ animationDelay: "300ms" }}
              >
                <HeroStat label="Runs Logged" value={stats.totalRaces > 0 ? stats.totalRaces.toLocaleString("en-US") : "0"} />
                <HeroStat label="Top WPM" value={stats.bestWpm > 0 ? `${stats.bestWpm}` : "0"} />
                <HeroStat label="Ranked Drivers" value={stats.racers > 0 ? stats.racers.toLocaleString("en-US") : "0"} />
                <HeroStat label="Cars Unlocked" value={`${unlockedCars.length}/6`} />
              </div>
            </div>

            {/* Right column: Big, bold "100% FREE" centerpiece + live 3-2-1-GO reel sync */}
            <div
              className="animate-rise flex flex-col items-start lg:items-end lg:text-right"
              style={{ animationDelay: "180ms" }}
            >
              <div className="relative">
                {/* Ambient neon glow behind 100% FREE */}
                <div
                  className="pointer-events-none absolute -inset-10 rounded-full bg-[radial-gradient(circle,rgba(34,229,255,0.22)_0%,rgba(255,45,122,0.16)_48%,transparent_72%)] blur-2xl"
                  aria-hidden="true"
                />

                <div className="relative">
                  <p className="font-brand text-[clamp(4.4rem,8.4vw,7.4rem)] font-bold italic leading-[0.84] tracking-[-0.04em] text-white drop-shadow-[0_0_38px_rgba(34,229,255,0.45)] tabular-nums">
                    100<span className="text-ice">%</span>
                  </p>
                  <p className="mt-1 font-brand text-[clamp(3.2rem,6vw,5.4rem)] font-bold italic uppercase leading-[0.86] tracking-[0.02em] bg-gradient-to-r from-[#ff2d7a] via-[#ff7a18] to-[#ffe14d] bg-clip-text text-transparent drop-shadow-[0_0_36px_rgba(255,45,122,0.65)]">
                    FREE
                  </p>
                </div>

                <p className="relative mt-4 text-sm font-medium text-white/85 sm:text-[15px]">
                  No paywalls · No downloads · Play instantly in browser
                </p>

                {/* Live synced 3 · 2 · 1 · GO! indicator matching the looping 3D race background */}
                <div className="relative mt-5 inline-flex items-center gap-3 border-t border-white/15 pt-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-white/55">
                  <span>Live Loop</span>
                  <span aria-hidden="true" className="text-white/25">
                    ·
                  </span>
                  <div className="flex items-center gap-2.5 font-brand text-sm font-bold italic tabular-nums">
                    {CUE_SEQUENCE.map((step) => {
                      const active = reelCue === step;
                      return (
                        <span
                          key={step}
                          className={`transition-all duration-150 ${
                            active
                              ? step === "GO!"
                                ? "scale-110 text-ice drop-shadow-[0_0_14px_rgba(34,229,255,0.9)]"
                                : "scale-110 text-heat drop-shadow-[0_0_14px_rgba(255,45,122,0.85)]"
                              : "text-white/30"
                          }`}
                        >
                          {step}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── CORE HIGHLIGHTS ──────────────────────────────────────────────── */}
      <section className="relative border-y border-white/8 bg-[#070912] py-12">
        <div className="mx-auto grid w-full max-w-7xl gap-5 px-5 sm:grid-cols-2 sm:px-8 lg:grid-cols-4">
          {[
            {
              title: "Adaptive AI Pace",
              body: "Starts approachable at 28 WPM and automatically scales rival speeds to match your rolling average.",
              icon: <TrackIcon />,
            },
            {
              title: "WPM Car Unlocks",
              body: "Unlock faster supercars by hitting real milestones: 40 WPM for the R8, 55 for the GT3 RS, 70 for the 720S, and 85 for the SVJ.",
              icon: <LockIcon />,
            },
            {
              title: "Precision Typing Lock",
              body: "Wrong keys trigger hard braking and flash red—clean streaks keep your turbo spooled and shifting.",
              icon: <FlagIcon />,
            },
            {
              title: "Live Engine Audio",
              body: "Synthesized exhaust note, crisp gear shifts, turbo spool, and finish-line stadium audio built in.",
              icon: <WaveIcon />,
            },
          ].map((item) => (
            <div key={item.title} className="flex gap-3.5 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
              <span className="mt-0.5 shrink-0 text-heat">{item.icon}</span>
              <div>
                <h3 className="font-brand text-base font-bold uppercase tracking-[0.02em] text-white">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-white/60">{item.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── GARAGE: HORIZONTAL SHOWROOM SLIDER WITH REAL CAR PHOTOS ──────── */}
      <section id="garage" className="relative scroll-mt-4 py-18 sm:py-22">
        <div className="pointer-events-none absolute left-1/2 top-0 h-[400px] w-[820px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(255,45,122,0.1),transparent_65%)]" />
        <div className="relative mx-auto w-full max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <p className="kicker text-ice">01. Choose Your Machine</p>
              <h2 className="mt-2 font-brand text-[clamp(2rem,3.8vw,3.2rem)] font-bold italic uppercase leading-[0.95] text-white text-balance">
                Slide the Garage. <span className="text-heat text-glow-heat">Earn the Keys.</span>
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
                <p className="text-xs font-medium text-white/50">Best Speed</p>
                <p className="mt-0.5 font-brand text-2xl font-bold leading-none text-white tabular-nums">
                  {speedStats.bestWpm} <span className="text-xs font-semibold text-heat">WPM</span>
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
                <p className="text-xs font-medium text-white/50">Rolling Avg</p>
                <p className="mt-0.5 font-brand text-2xl font-bold leading-none text-white tabular-nums">
                  {speedStats.nearbyAvgWpm > 0 ? speedStats.nearbyAvgWpm : 28}{" "}
                  <span className="text-xs font-semibold text-ice">WPM</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => scrollToSlide(sliderIndex - 1)}
                  disabled={sliderIndex <= 0}
                  aria-label="Previous car"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/14 bg-white/[0.04] text-white transition hover:border-heat/60 disabled:opacity-35"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <path d="M15 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSlide(sliderIndex + 1)}
                  disabled={sliderIndex >= CARS.length - 1}
                  aria-label="Next car"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/14 bg-white/[0.04] text-white transition hover:border-heat/60 disabled:opacity-35"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* WPM Unlock Milestone Progress Bar */}
          <div className="mt-6 rounded-2xl border border-white/10 bg-[#090c16] p-4 sm:px-6 sm:py-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-white">
                Garage Progression · {unlockedCars.length} of {CARS.length} Unlocked
              </span>
              <span className="text-white/65">
                {nextLocked ? (
                  <>
                    Next unlock:{" "}
                    <strong className="text-white">
                      {nextLocked.brand} {nextLocked.name}
                    </strong>{" "}
                    at <strong className="text-heat">{nextLocked.unlockWpm} WPM</strong> (
                    {Math.max(1, nextLocked.unlockWpm - speedStats.bestWpm)} WPM to go)
                  </>
                ) : (
                  <strong className="text-gold">All 6 supercars unlocked. You own the garage.</strong>
                )}
              </span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-ice via-heat to-gold transition-all duration-300"
                style={{ width: `${Math.max(6, Math.min(100, (speedStats.bestWpm / 85) * 100))}%` }}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-white/50 tabular-nums">
              <span>Starter (0 WPM)</span>
              <span className={speedStats.bestWpm >= 40 ? "text-ice" : ""}>R8 V10 (40 WPM)</span>
              <span className={speedStats.bestWpm >= 55 ? "text-ice" : ""}>911 GT3 RS (55 WPM)</span>
              <span className={speedStats.bestWpm >= 70 ? "text-heat" : ""}>720S (70 WPM)</span>
              <span className={speedStats.bestWpm >= 85 ? "text-gold" : ""}>Aventador SVJ (85 WPM)</span>
            </div>
          </div>

          {lockNotice ? (
            <div
              role="status"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-200"
            >
              <span>{lockNotice}</span>
              <button
                type="button"
                onClick={() => startSolo()}
                className="shrink-0 rounded-lg border border-amber-300/40 bg-amber-400/20 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-400/30"
              >
                Race to unlock
              </button>
            </div>
          ) : null}

          {/* Horizontal Single-Row Car Slider */}
          <div
            ref={sliderRef}
            onScroll={handleSliderScroll}
            className="no-scrollbar mt-7 flex snap-x snap-mandatory gap-5 overflow-x-auto pb-4 pt-1"
            role="region"
            aria-label="Choose your car horizontal slider"
          >
            {CARS.map((spec, index) => {
              const unlocked = isCarUnlocked(spec.id, speedStats.bestWpm);
              return (
                <div
                  key={spec.id}
                  ref={(el) => {
                    cardRefs.current[index] = el;
                  }}
                  className="w-[85vw] max-w-[380px] shrink-0 snap-center sm:w-[368px]"
                >
                  <CarCard
                    car={spec}
                    index={index}
                    selected={spec.id === carId}
                    unlocked={unlocked}
                    bestWpm={speedStats.bestWpm}
                    colorIndex={spec.id === carId ? colorIndex : 0}
                    onSelect={() => selectCar(spec.id, index)}
                    onColor={(cIdx) => pickColor(spec.id, cIdx, index)}
                  />
                </div>
              );
            })}
          </div>

          {/* Interactive Slider Controls */}
          <div className="mt-3 flex flex-col items-center justify-between gap-4 sm:flex-row">
            <div className="flex flex-wrap items-center gap-1.5">
              {CARS.map((spec, idx) => {
                const unlocked = isCarUnlocked(spec.id, speedStats.bestWpm);
                const isSelected = spec.id === carId;
                const isCurrentSlide = idx === sliderIndex;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => scrollToSlide(idx)}
                    className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      isSelected
                        ? "border-heat bg-heat/20 text-white"
                        : isCurrentSlide
                          ? "border-ice/50 bg-white/10 text-white"
                          : "border-white/10 bg-white/[0.02] text-white/55 hover:text-white"
                    }`}
                  >
                    <span className="tabular-nums">{String(idx + 1).padStart(2, "0")}</span>
                    <span className="hidden sm:inline">{spec.name.split(" ")[0]}</span>
                    {!unlocked ? <span className="text-amber-300/85">({spec.unlockWpm})</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="flex w-full max-w-xs items-center gap-3">
              <span className="text-xs font-medium text-white/50">Browse</span>
              <input
                type="range"
                min={0}
                max={CARS.length - 1}
                step={1}
                value={sliderIndex}
                aria-label="Slide through garage cars"
                onChange={(e) => scrollToSlide(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-white/15 accent-heat"
              />
              <span className="font-brand text-xs font-bold text-white/75 tabular-nums">
                {String(sliderIndex + 1).padStart(2, "0")}/{String(CARS.length).padStart(2, "0")}
              </span>
            </div>
          </div>

          {/* Equipped Car Strip */}
          <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.025] px-5 py-4 sm:flex-row sm:items-center">
            <p className="text-sm leading-relaxed text-white/65">
              <span className="font-semibold text-white/90">Equipped:</span>{" "}
              <span className="font-semibold text-white">
                {car.brand} {car.name}
              </span>{" "}
              in <span className="text-white">{car.colors[clampColorIndex(carId, colorIndex)].name}</span> ·{" "}
              {car.specs.power} · {car.specs.zeroTo100} (0–100) · {car.specs.drivetrain}
            </p>
            <span className="neon-aura-heat shrink-0">
              <button type="button" className="btn btn-heat btn-sm" onClick={() => startSolo()}>
                Race This Car
              </button>
            </span>
          </div>
        </div>
      </section>

      {/* ── MODES ────────────────────────────────────────────────────────── */}
      <section id="modes" className="relative scroll-mt-4 border-y border-white/8 bg-[linear-gradient(180deg,#070912_0%,#05060b_100%)] py-18 sm:py-22">
        <div className="mx-auto w-full max-w-7xl px-5 sm:px-8">
          <p className="kicker text-ice">02. Race Modes</p>
          <div className="mt-2 flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <h2 className="font-brand text-[clamp(2rem,3.8vw,3.2rem)] font-bold italic uppercase leading-[0.95] text-white text-balance">
              Two Ways to <span className="text-heat text-glow-heat">Settle It.</span>
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-white/60 sm:text-[15px]">
              Same wet midnight highway, same precision rules. Race adaptive AI rivals solo or send an invite link to
              launch live with friends.
            </p>
          </div>

          <div className="mt-9 grid gap-5 lg:grid-cols-2">
            <ModePanel
              tone="heat"
              index="01"
              eyebrow="Solo · Adaptive AI Rivals"
              title="Night Sprint"
              copy="Launches immediately against rivals calibrated to your rolling average WPM—starts friendly and climbs as you sharpen your speed."
              bullets={[
                "Starts at Easy (28 WPM) and adapts dynamically after every run",
                "Hit 40, 55, 70, and 85 WPM to unlock every supercar in the garage",
                "Every completed run logs automatically to the permanent board",
              ]}
              cta="Race vs Computer"
              onClick={() => startSolo()}
            />
            <ModePanel
              tone="ice"
              index="02"
              eyebrow="Multiplayer · Private Invite Link"
              title="Grid Call"
              copy="Open a private grid and drop the link to friends. Once every seat locks in, the lights count down three, two, one simultaneously."
              bullets={[
                "Instant browser link—no sign-ups or room codes needed",
                "Two to four drivers racing side-by-side on identical text",
                "One-click rematch keeps the entire crew on the same grid",
              ]}
              cta="Open Private Grid"
              onClick={() => openModal("multi")}
            />
          </div>
        </div>
      </section>

      {/* ── LEADERBOARD ──────────────────────────────────────────────────── */}
      <section id="leaderboard" className="relative scroll-mt-4 py-18 sm:py-22">
        <div className="mx-auto w-full max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div>
              <p className="kicker text-ice">03. Records</p>
              <h2 className="mt-2 font-brand text-[clamp(2rem,3.8vw,3.2rem)] font-bold italic uppercase leading-[0.95] text-white text-balance">
                The Board is <span className="text-heat text-glow-heat">Permanent.</span>
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-white/60 sm:text-[15px]">
              Signed in or guest, every clean finish counts. Track peak WPM, accuracy, and wins—sign in to carry one
              profile across devices.
            </p>
          </div>

          <Leaderboard
            allTime={board.allTime}
            weekly={board.weekly}
            rankers={board.rankers}
            stats={stats}
            account={account}
            personal={board.personal}
            onFirstRun={() => startSolo()}
          />
        </div>
      </section>

      {/* ── FOOTER ───────────────────────────────────────────────────────── */}
      <footer className="border-t border-white/8 bg-[#04050a] py-12">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-5 sm:px-8 md:flex-row md:items-start md:justify-between">
          <div className="max-w-md">
            <Logo size="md" />
            <p className="mt-3 text-xs leading-relaxed text-white/45">
              SPEEDRACER is a 100% free independent browser racing project. Not affiliated with or endorsed by any
              vehicle manufacturer.
            </p>
          </div>
          <div className="flex flex-wrap gap-x-7 gap-y-2 text-sm font-medium text-white/60">
            <button type="button" className="transition hover:text-white" onClick={() => startSolo()}>
              Race vs Computer
            </button>
            <button type="button" className="transition hover:text-white" onClick={() => openModal("settings")}>
              Race Settings
            </button>
            <button type="button" className="transition hover:text-white" onClick={() => openModal("multi")}>
              Multiplayer Invite
            </button>
            <a className="transition hover:text-white" href="#garage">
              Garage
            </a>
          </div>
        </div>
      </footer>

      {/* ── MODALS ───────────────────────────────────────────────────────── */}
      {modal ? (
        <div
          className="animate-fade fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#03040a]/85 p-3 backdrop-blur-md sm:items-center sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="race-modal-title"
            tabIndex={-1}
            className="panel-solid animate-pop relative my-auto w-full max-w-lg rounded-3xl p-6 shadow-[0_40px_120px_-24px_rgba(255,45,122,0.4)] focus:outline-none sm:p-7"
          >
            <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-[radial-gradient(circle,rgba(255,45,122,0.2),transparent_65%)]" />
            <button
              type="button"
              onClick={closeModal}
              className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-black/35 text-white/65 transition hover:border-heat/50 hover:text-white"
              aria-label="Close"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
            </button>

            {modal === "settings" ? (
              <div className="relative space-y-5">
                <div>
                  <p className="kicker text-heat">Race Settings</p>
                  <h2 id="race-modal-title" className="mt-1.5 font-brand text-3xl font-bold italic uppercase leading-none text-white">
                    Tune Your <span className="text-heat">Run.</span>
                  </h2>
                </div>

                <div>
                  <label htmlFor="solo-name" className="block text-xs font-semibold uppercase tracking-[0.14em] text-white/60">
                    Driver Callsign
                  </label>
                  <input
                    id="solo-name"
                    value={name}
                    onChange={(event) => {
                      const next = event.target.value.slice(0, 16);
                      setName(next);
                      writeProfile({ name: next, carId, colorIndex });
                    }}
                    maxLength={16}
                    placeholder={account?.displayName ?? "Racer"}
                    autoComplete="off"
                    className="field mt-2"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-white/60">AI Opponent Pace</span>
                    <span className="text-xs font-semibold text-ice tabular-nums">
                      {paceMode === "adaptive" ? `Auto (~${adaptive.targetWpm} WPM)` : `${DIFFICULTIES[paceMode].wpm} WPM`}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-5 gap-1.5 rounded-2xl border border-white/10 bg-black/40 p-1.5">
                    {(["adaptive", ...DIFFICULTY_ORDER] as PaceMode[]).map((modeOption) => {
                      const active = paceMode === modeOption;
                      const label = modeOption === "adaptive" ? "Auto" : DIFFICULTIES[modeOption].label;
                      return (
                        <button
                          key={modeOption}
                          type="button"
                          onClick={() => updatePaceMode(modeOption)}
                          aria-pressed={active}
                          className={`rounded-xl px-2 py-2 text-xs font-semibold transition ${
                            active
                              ? "bg-heat text-black shadow-[0_6px_20px_-6px_rgba(255,45,122,0.85)]"
                              : "text-white/65 hover:bg-white/[0.06] hover:text-white"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-white/55">
                    {paceMode === "adaptive"
                      ? speedStats.nearbyAvgWpm > 0
                        ? `Adapts automatically to your ${speedStats.nearbyAvgWpm} WPM rolling average after each run.`
                        : "Starts at Easy (28 WPM) and automatically scales to your speed."
                      : DIFFICULTIES[paceMode].blurb}
                  </p>
                </div>

                <div>
                  <span className="block text-xs font-semibold uppercase tracking-[0.14em] text-white/60">Opponents</span>
                  <div className="mt-2 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-black/40 p-1.5">
                    {RIVAL_COUNTS.map((count: RivalCount) => {
                      const active = rivals === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          onClick={() => updateRivals(count)}
                          aria-pressed={active}
                          className={`rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                            active ? "bg-ice text-black" : "text-white/65 hover:bg-white/[0.06] hover:text-white"
                          }`}
                        >
                          {count === 1 ? "1v1 Duel" : "Full 4-Car Grid"}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <span
                    className="h-8 w-1.5 rounded-full"
                    style={{ backgroundColor: car.colors[clampColorIndex(carId, colorIndex)].hex }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-white/50">Equipped Car</p>
                    <p className="truncate font-brand text-lg font-bold leading-tight text-white">
                      {car.brand} {car.name}
                    </p>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={changeCar}>
                    Garage
                  </button>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button type="button" onClick={closeModal} className="btn btn-ghost flex-1">
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => startSolo()}
                    disabled={launching || !ready}
                    className="btn btn-heat flex-1"
                  >
                    {launching ? "Launching..." : "Race Now"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="relative">
                <p className="kicker text-ice">Private Multiplayer Grid</p>
                <h2 id="race-modal-title" className="mt-2 font-brand text-3xl font-bold italic uppercase leading-tight text-white sm:text-4xl">
                  Call Your <span className="text-heat">Crew.</span>
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-white/65">
                  Get a private invite link to share. When your friends join and fill the grid, the lights count down
                  three, two, one simultaneously on every screen.
                </p>

                <label htmlFor="multi-name" className="mt-5 block text-xs font-semibold uppercase tracking-[0.14em] text-white/60">
                  Host Name
                </label>
                <input
                  id="multi-name"
                  value={name}
                  onChange={(event) => setName(event.target.value.slice(0, 16))}
                  maxLength={16}
                  placeholder={account?.displayName ?? "Racer"}
                  autoComplete="off"
                  className="field mt-2"
                />

                <div className="mt-4 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <span
                    className="h-9 w-1.5 rounded-full"
                    style={{
                      backgroundColor: car.colors[clampColorIndex(carId, colorIndex)].accent,
                      boxShadow: `0 0 14px ${car.colors[clampColorIndex(carId, colorIndex)].accent}`,
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-white/50">Your Car</p>
                    <p className="truncate font-brand text-lg font-bold leading-tight text-white">
                      {car.brand} {car.name}
                    </p>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={changeCar}>
                    Change
                  </button>
                </div>

                <p className="mt-5 text-xs font-semibold uppercase tracking-[0.14em] text-white/60">Grid Size</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[2, 3, 4].map((size) => {
                    const active = capacity === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setCapacity(size)}
                        aria-pressed={active}
                        className={`rounded-xl border px-3 py-2.5 text-center transition ${
                          active
                            ? "border-heat/70 bg-heat/15 text-white"
                            : "border-white/10 bg-black/30 text-white/65 hover:border-white/25"
                        }`}
                      >
                        <span className="block font-brand text-2xl font-bold leading-none tabular-nums">{size}</span>
                        <span className="mt-1 block text-xs text-white/55">drivers</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-xs leading-relaxed text-white/55">
                  {capacity === 2
                    ? "You and one friend. The countdown fires the moment they lock in."
                    : `You plus up to ${capacity - 1} friends. Launch automatically when full or start early once two cars join.`}
                </p>

                {modalError ? (
                  <p role="alert" className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-sm font-medium text-rose-200">
                    {modalError}
                  </p>
                ) : null}

                <button
                  type="button"
                  onClick={() => void createGrid()}
                  disabled={creating || !ready}
                  className="btn btn-heat btn-lg btn-block mt-5"
                >
                  {creating ? "Opening Grid..." : "Create Private Grid"}
                </button>
                <p className="mt-3 text-center text-xs text-white/45">
                  100% free invite link · No sign-up needed
                </p>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ── UI Icons & Subcomponents ────────────────────────────────────────────────

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
      <path d="M7 4.5v15l13-7.5-13-7.5z" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function InviteIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13a5 5 0 007.1 0l2.4-2.4a5 5 0 00-7.1-7.1L11 4.9" />
      <path d="M14 11a5 5 0 00-7.1 0L4.5 13.4a5 5 0 007.1 7.1L13 19.1" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 018 0v3" />
    </svg>
  );
}

function TrackIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 20c0-5 4-4 4-8S3 6 3 4" />
      <path d="M13 20c0-5 8-4 8-9s-8-4-8-7" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 21V4M5 5h11l-1.5 3L16 11H5" />
    </svg>
  );
}

function WaveIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M3 12h2l2-6 3 14 3-11 2 5h6" />
    </svg>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-brand text-2xl font-bold leading-none text-white sm:text-3xl tabular-nums">{value}</p>
      <p className="mt-1.5 text-xs font-medium text-white/55">{label}</p>
    </div>
  );
}

function StatBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-[62px] text-xs font-medium text-white/55">{label}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <span
          className="block h-full rounded-full bg-gradient-to-r from-heat via-ember to-gold"
          style={{ width: `${Math.max(8, Math.min(100, value))}%` }}
        />
      </span>
      <span className="w-7 text-right font-brand text-sm font-bold leading-none text-white/85 tabular-nums">{value}</span>
    </div>
  );
}

function CarCard({
  car,
  index,
  selected,
  unlocked,
  bestWpm,
  colorIndex,
  onSelect,
  onColor,
}: {
  car: CarSpec;
  index: number;
  selected: boolean;
  unlocked: boolean;
  bestWpm: number;
  colorIndex: number;
  onSelect: () => void;
  onColor: (colorIndex: number) => void;
}) {
  const activeColor = car.colors[clampColorIndex(car.id, colorIndex)];
  const unlockPct = car.unlockWpm <= 0 ? 100 : Math.max(0, Math.min(100, Math.round((bestWpm / car.unlockWpm) * 100)));

  return (
    <article
      className={`group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-[#090c15] transition duration-300 ${
        selected
          ? "-translate-y-0.5 border-heat shadow-[0_0_52px_-18px_rgba(255,45,122,0.8)]"
          : unlocked
            ? "border-white/10 hover:-translate-y-0.5 hover:border-white/25"
            : "border-white/8 opacity-90 hover:border-amber-400/40"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={
          unlocked
            ? `Select the ${car.brand} ${car.name}`
            : `${car.brand} ${car.name} locked, requires ${car.unlockWpm} WPM`
        }
        className="absolute inset-0 z-10 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ice"
      />

      {/* Photorealistic midnight wet-asphalt car showcase */}
      <div
        className="pointer-events-none relative aspect-[16/10] w-full overflow-hidden"
        style={{ backgroundImage: `linear-gradient(145deg, ${activeColor.hex}55 0%, #0b0e18 65%, #060810 100%)` }}
      >
        <img
          src={`/images/cars/${car.id}.jpg`}
          alt={`${car.brand} ${car.name} on rain-wet midnight street`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          width={960}
          height={600}
          className={`h-full w-full object-cover transition duration-700 ease-out ${
            unlocked ? "group-hover:scale-[1.04]" : "scale-[1.01] saturate-[0.3] brightness-[0.48]"
          }`}
        />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#090c15] via-[#090c15]/70 to-transparent" />
        <div className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/65 to-transparent" />

        {/* Clean unboxed top metadata */}
        <div className="absolute inset-x-4 top-3 flex items-center justify-between text-xs font-semibold text-white/85">
          <span className="font-brand text-sm font-bold tabular-nums">{String(index + 1).padStart(2, "0")}</span>
          <span className="tracking-[0.12em] uppercase text-white/80">Class {car.classLabel}</span>
        </div>

        {!unlocked ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 p-4 text-center backdrop-blur-[2px]">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-amber-400/45 bg-black/75 text-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.3)]">
              <LockIcon />
            </span>
            <p className="mt-2 font-brand text-sm font-bold uppercase tracking-[0.12em] text-amber-300">
              Requires {car.unlockWpm} WPM
            </p>
            <p className="mt-0.5 text-xs font-medium text-white/75 tabular-nums">
              Your best: {bestWpm} WPM ({Math.max(1, car.unlockWpm - bestWpm)} to go)
            </p>
            <div className="mt-2.5 h-1.5 w-36 overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-heat" style={{ width: `${unlockPct}%` }} />
            </div>
          </div>
        ) : null}

        {/* Clean bottom metadata bar */}
        <div className="absolute inset-x-4 bottom-2.5 flex items-center justify-between text-xs font-semibold">
          <span className="uppercase tracking-[0.12em] text-white/75">{car.brand}</span>
          <span
            className={
              selected ? "text-heat" : unlocked ? "text-emerald-300" : "text-amber-300"
            }
          >
            {selected ? "Equipped" : unlocked ? "Unlocked" : `${car.unlockWpm} WPM`}
          </span>
        </div>
      </div>

      <div className="pointer-events-none relative z-20 flex flex-1 flex-col p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-brand text-xl font-bold uppercase leading-tight text-white">{car.name}</h3>
          <span className="shrink-0 text-xs font-semibold text-white/55 tabular-nums">{car.specs.topSpeed}</span>
        </div>
        <p className="mt-2 line-clamp-2 min-h-[2.6rem] text-sm leading-relaxed text-white/55">{car.tagline}</p>

        <div className="pointer-events-auto mt-4 flex flex-wrap items-center gap-2">
          {car.colors.map((color, colorIdx) => {
            const active = selected && clampColorIndex(car.id, colorIndex) === colorIdx;
            return (
              <button
                key={color.name}
                type="button"
                title={color.name}
                aria-label={`${car.name} in ${color.name}`}
                aria-pressed={active}
                onClick={() => onColor(colorIdx)}
                className={`relative h-6 w-6 rounded-full border-2 transition ${
                  active ? "scale-110 border-white" : "border-white/20 hover:border-white/60"
                }`}
                style={{ backgroundColor: color.hex }}
              >
                <span
                  className="absolute -bottom-1 left-1/2 h-1 w-1.5 -translate-x-1/2 rounded-full"
                  style={{ backgroundColor: color.accent }}
                />
              </button>
            );
          })}
          <span className="ml-1 text-xs font-medium text-white/55">{activeColor.name}</span>
        </div>

        <div className="mt-4 space-y-2">
          <StatBar label="Launch" value={car.rating.launch} />
          <StatBar label="Top End" value={car.rating.topEnd} />
          <StatBar label="Grip" value={car.rating.grip} />
        </div>

        <div className="mt-4 flex items-end justify-between gap-2 border-t border-white/10 pt-3.5">
          <div>
            <p className="text-xs text-white/45">Power</p>
            <p className="font-brand text-base font-bold leading-tight text-white tabular-nums">{car.specs.power}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-white/45">0–100 km/h</p>
            <p className="font-brand text-base font-bold leading-tight text-white tabular-nums">{car.specs.zeroTo100}</p>
          </div>
        </div>
      </div>
    </article>
  );
}

function ModePanel({
  tone,
  index,
  eyebrow,
  title,
  copy,
  bullets,
  cta,
  onClick,
}: {
  tone: "heat" | "ice";
  index: string;
  eyebrow: string;
  title: string;
  copy: string;
  bullets: string[];
  cta: string;
  onClick: () => void;
}) {
  const heat = tone === "heat";
  return (
    <div
      className={`diag-lines relative overflow-hidden rounded-3xl border p-6 sm:p-8 ${
        heat
          ? "border-heat/25 bg-[linear-gradient(140deg,rgba(255,45,122,0.14)_0%,rgba(11,13,22,0.92)_46%,rgba(7,8,15,0.96)_100%)]"
          : "border-ice/25 bg-[linear-gradient(140deg,rgba(34,229,255,0.12)_0%,rgba(11,13,22,0.92)_46%,rgba(7,8,15,0.96)_100%)]"
      }`}
    >
      <span
        className={`pointer-events-none absolute -right-3 -top-6 font-brand text-[8rem] font-bold leading-none sm:text-[10rem] ${
          heat ? "text-heat/10" : "text-ice/10"
        }`}
        aria-hidden="true"
      >
        {index}
      </span>
      <div className="relative max-w-md">
        <p className={`kicker ${heat ? "text-heat" : "text-ice"}`}>{eyebrow}</p>
        <h3 className="mt-2 font-brand text-3xl font-bold italic uppercase leading-tight text-white sm:text-4xl">
          {title}
        </h3>
        <p className="mt-3 text-sm leading-relaxed text-white/65 sm:text-[15px]">{copy}</p>
        <ul className="mt-5 space-y-2.5">
          {bullets.map((bullet) => (
            <li key={bullet} className="flex gap-2.5 text-sm leading-snug text-white/75">
              <span className={heat ? "text-heat" : "text-ice"}>
                <CheckIcon />
              </span>
              {bullet}
            </li>
          ))}
        </ul>
        <span className={`mt-7 w-full sm:w-auto ${heat ? "neon-aura-heat" : "neon-aura-ice"}`}>
          <button type="button" onClick={onClick} className={`btn btn-lg w-full sm:w-auto ${heat ? "btn-heat" : "btn-ice"}`}>
            {cta}
            <ArrowIcon />
          </button>
        </span>
      </div>
    </div>
  );
}

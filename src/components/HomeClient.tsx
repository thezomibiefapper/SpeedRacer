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
  saveRoomIdentityFor,
  writeProfile,
  type PlayerSpeedStats,
} from "@/lib/client-store";
import { getRaceAudio } from "@/game/audio";
import AuthPanel from "./AuthPanel";
import Leaderboard from "./Leaderboard";
import Logo from "./Logo";

export type HeaderAccount = { displayName: string; handle: string; avatarUrl: string | null };

type ModalKind = "solo" | "multi" | null;
type PaceMode = "adaptive" | DifficultyId;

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

      const profile = readProfile();
      if (profile) {
        setName(profile.name);
        // Only equip the saved car if it is unlocked at their current best WPM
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

  const startSolo = () => {
    if (launching) return;
    setLaunching(true);
    const clean = cleanName();
    const safeCar = isCarUnlocked(carId, speedStats.bestWpm) ? carId : "gtr";
    writeProfile({ name: clean, carId: safeCar, colorIndex });
    const params = new URLSearchParams({
      car: safeCar,
      color: String(clampColorIndex(safeCar, colorIndex)),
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
        body: JSON.stringify({ name: clean, carId: safeCar, colorIndex: clampColorIndex(safeCar, colorIndex), capacity }),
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
    <div className="relative min-h-dvh overflow-x-hidden bg-[#05060b]">
      {/* ── HERO ─────────────────────────────────────────────────────────── */}
      <section className="relative flex min-h-[100svh] flex-col overflow-hidden">
        <div className="hero-fallback absolute inset-0" />
        <img
          src="/images/hero.webp"
          alt=""
          className="hero-media"
          width={1920}
          height={1080}
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
        <video
          className="hero-media"
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          poster="/media/hero-poster.jpg"
          aria-hidden="true"
          tabIndex={-1}
        >
          <source src="/media/hero.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 bg-[linear-gradient(100deg,rgba(4,5,11,0.95)_0%,rgba(4,5,11,0.76)_36%,rgba(4,5,11,0.22)_66%,rgba(4,5,11,0.55)_100%)]" />
        <div className="absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-[#05060b] via-[#05060b]/85 to-transparent" />
        <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 to-transparent" />

        <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-5 py-5 sm:px-8 sm:py-6">
          <Link href="/" aria-label="SPEEDRACER home">
            <Logo size="md" />
          </Link>
          <nav className="hidden items-center gap-7 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/55 lg:flex">
            <a className="transition hover:text-white" href="#garage">
              Garage
            </a>
            <a className="transition hover:text-white" href="#modes">
              Race modes
            </a>
            <a className="transition hover:text-white" href="#leaderboard">
              Records
            </a>
          </nav>
          <div className="flex items-center gap-3">
            <a href="#garage" className="btn btn-ghost btn-sm hidden md:inline-flex">
              Choose your car
            </a>
            <AuthPanel />
          </div>
        </header>

        <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-end px-5 pb-14 pt-6 sm:px-8 sm:pb-20">
          <div className="max-w-4xl">
            <p className="kicker animate-rise text-heat" style={{ animationDelay: "40ms" }}>
              Night league <span className="text-white/30">{"//"}</span> Season one
            </p>
            <h1 className="animate-rise mt-4 font-brand font-bold uppercase leading-[0.84]" style={{ animationDelay: "110ms" }}>
              <span className="block text-[clamp(3.2rem,10.5vw,8.6rem)] text-white">Type fast.</span>
              <span className="block bg-gradient-to-r from-heat via-ember to-gold bg-clip-text text-[clamp(3.2rem,10.5vw,8.6rem)] text-transparent drop-shadow-[0_0_44px_rgba(255,45,122,0.3)]">
                Drive faster.
              </span>
            </h1>
            <p className="animate-rise mt-6 max-w-xl text-[15px] leading-relaxed text-white/70 sm:text-base" style={{ animationDelay: "190ms" }}>
              Six supercars, a wet neon metropolis highway with real corners, and rivals that adapt to your typing pace.
              Start against easy competition, build your WPM to unlock faster machines, or send a link to race your
              friends live.
            </p>

            <div className="animate-rise mt-8 flex flex-col gap-3 sm:flex-row sm:items-center" style={{ animationDelay: "260ms" }}>
              <button type="button" className="btn btn-heat btn-lg w-full sm:w-auto" onClick={() => openModal("solo")}>
                <PlayIcon />
                Race the computer
              </button>
              <button type="button" className="btn btn-ice btn-lg w-full sm:w-auto" onClick={() => openModal("multi")}>
                <InviteIcon />
                Multiplayer invite
              </button>
              <span className="hidden items-center gap-2 pl-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40 lg:flex">
                <span className="h-1.5 w-1.5 rounded-full bg-heat pulse-dot" />
                {adaptive.badge}
              </span>
            </div>

            <div
              className="animate-rise mt-10 grid max-w-2xl grid-cols-2 gap-x-6 gap-y-4 border-t border-white/10 pt-5 sm:grid-cols-4"
              style={{ animationDelay: "330ms" }}
            >
              <HeroStat label="Runs logged" value={stats.totalRaces > 0 ? stats.totalRaces.toLocaleString("en-US") : "0"} />
              <HeroStat label="Fastest wpm" value={stats.bestWpm > 0 ? `${stats.bestWpm}` : "0"} />
              <HeroStat label="Ranked racers" value={stats.racers > 0 ? stats.racers.toLocaleString("en-US") : "0"} />
              <HeroStat label="Unlocked cars" value={`${unlockedCars.length}/06`} />
            </div>
          </div>
        </div>

        <a
          href="#garage"
          className="absolute bottom-6 right-6 z-10 hidden items-center gap-3 text-[9px] font-semibold uppercase tracking-[0.26em] text-white/35 transition hover:text-white/70 lg:flex"
        >
          Scroll
          <span className="relative block h-10 w-px overflow-hidden bg-white/15">
            <span className="absolute inset-x-0 top-0 h-4 animate-[float-y_2.4s_ease-in-out_infinite] bg-heat" />
          </span>
        </a>
      </section>

      {/* ── FEATURES ─────────────────────────────────────────────────────── */}
      <section className="relative border-y border-white/6 bg-[#070812] py-12 sm:py-14">
        <div className="mx-auto grid w-full max-w-7xl gap-4 px-5 sm:grid-cols-2 sm:px-8 lg:grid-cols-4">
          {[
            {
              title: "Adaptive AI pace",
              body: "Starts with easy 28 WPM rivals on your first run, then scales automatically to match your nearby average typing speed.",
              icon: <TrackIcon />,
            },
            {
              title: "Speed-locked garage",
              body: "Earn faster supercars by hitting real WPM milestones: 40 WPM for the R8, 55 for the GT3 RS, 70 for the 720S, and 85 for the SVJ.",
              icon: <LockIcon />,
            },
            {
              title: "Strict typing lock",
              body: "A wrong key is rejected. The car stops, the letter stays red, and nothing moves until you fix it.",
              icon: <FlagIcon />,
            },
            {
              title: "Live engine audio",
              body: "Synthesised V12 note, gear changes, turbo whine and a crowd that cheers the winner and groans for a loss.",
              icon: <WaveIcon />,
            },
          ].map((item) => (
            <div key={item.title} className="flex gap-3 rounded-2xl border border-white/7 bg-white/[0.02] px-4 py-4">
              <span className="mt-0.5 text-heat">{item.icon}</span>
              <span>
                <span className="block font-brand text-base font-bold uppercase tracking-[0.02em] text-white">{item.title}</span>
                <span className="mt-1 block text-[12.5px] leading-relaxed text-white/50">{item.body}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* ── GARAGE: SINGLE HORIZONTAL SLIDER WITH WPM UNLOCKS ────────────── */}
      <section id="garage" className="relative scroll-mt-4 py-20 sm:py-24">
        <div className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(255,45,122,0.1),transparent_65%)]" />
        <div className="relative mx-auto w-full max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div>
              <p className="kicker text-ice">01 / Choose your car</p>
              <h2 className="mt-2.5 font-brand text-[clamp(2.4rem,5.6vw,4.8rem)] font-bold uppercase leading-[0.88] text-white">
                Slide the garage. <span className="text-heat text-glow-heat">Earn the keys.</span>
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
                <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/40">Your best speed</p>
                <p className="font-brand text-2xl font-bold leading-none text-white">
                  {speedStats.bestWpm} <span className="text-xs font-semibold text-heat">WPM</span>
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
                <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/40">Nearby average</p>
                <p className="font-brand text-2xl font-bold leading-none text-white">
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
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/12 bg-black/50 text-white transition hover:border-heat/60 disabled:opacity-35"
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
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/12 bg-black/50 text-white transition hover:border-heat/60 disabled:opacity-35"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* WPM Unlock Milestone Progress Bar */}
          <div className="mt-6 rounded-2xl border border-white/8 bg-[#090c16] p-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold uppercase tracking-[0.18em] text-white/75">
                Garage Progression · {unlockedCars.length} of {CARS.length} Unlocked
              </span>
              <span className="text-white/55">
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
                  <strong className="text-gold">All 6 supercars unlocked! You own the garage.</strong>
                )}
              </span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/8">
              <div
                className="h-full rounded-full bg-gradient-to-r from-ice via-heat to-gold transition-all duration-300"
                style={{ width: `${Math.max(6, Math.min(100, (speedStats.bestWpm / 85) * 100))}%` }}
              />
            </div>
            <div className="mt-2.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">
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
              className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-200"
            >
              <span>{lockNotice}</span>
              <button
                type="button"
                onClick={() => openModal("solo")}
                className="shrink-0 rounded-lg border border-amber-300/40 bg-amber-400/20 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-white hover:bg-amber-400/30"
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
                  className="w-[85vw] max-w-[370px] shrink-0 snap-center sm:w-[356px]"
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

          {/* Interactive Horizontal Slider Scrub Bar & Slot Pills */}
          <div className="mt-3 flex flex-col items-center justify-between gap-4 sm:flex-row">
            <div className="flex items-center gap-2">
              {CARS.map((spec, idx) => {
                const unlocked = isCarUnlocked(spec.id, speedStats.bestWpm);
                const isSelected = spec.id === carId;
                const isCurrentSlide = idx === sliderIndex;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => scrollToSlide(idx)}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] transition ${
                      isSelected
                        ? "border-heat bg-heat/20 text-white"
                        : isCurrentSlide
                          ? "border-ice/50 bg-white/10 text-white"
                          : "border-white/10 bg-white/[0.02] text-white/45 hover:text-white/80"
                    }`}
                  >
                    <span>{String(idx + 1).padStart(2, "0")}</span>
                    <span className="hidden sm:inline">{spec.name.split(" ")[0]}</span>
                    {!unlocked ? <span className="text-[9px] text-amber-300/80">({spec.unlockWpm})</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="flex w-full max-w-xs items-center gap-3">
              <span className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/40">Slide</span>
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
              <span className="font-brand text-xs font-bold text-white/65">
                {String(sliderIndex + 1).padStart(2, "0")}/{String(CARS.length).padStart(2, "0")}
              </span>
            </div>
          </div>

          <div className="mt-6 flex flex-col items-start justify-between gap-3 rounded-2xl border border-white/8 bg-white/[0.02] px-4 py-4 sm:flex-row sm:items-center sm:px-5">
            <p className="text-xs leading-relaxed text-white/50">
              <span className="font-semibold uppercase tracking-[0.16em] text-white/80">Equipped machine:</span>{" "}
              <span className="text-white">
                {car.brand} {car.name}
              </span>{" "}
              in <span className="text-white">{car.colors[clampColorIndex(carId, colorIndex)].name}</span>. {car.specs.power},{" "}
              {car.specs.zeroTo100} to 100, {car.specs.drivetrain}.
            </p>
            <button type="button" className="btn btn-heat btn-sm shrink-0" onClick={() => openModal("solo")}>
              Race this car
            </button>
          </div>
        </div>
      </section>

      {/* ── MODES ────────────────────────────────────────────────────────── */}
      <section id="modes" className="relative scroll-mt-4 border-y border-white/6 bg-[linear-gradient(180deg,#070812_0%,#05060b_100%)] py-20 sm:py-24">
        <div className="mx-auto w-full max-w-7xl px-5 sm:px-8">
          <p className="kicker text-ice">02 / Race modes</p>
          <div className="mt-2.5 flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <h2 className="font-brand text-[clamp(2.4rem,5.6vw,4.8rem)] font-bold uppercase leading-[0.88] text-white">
              Two ways to <span className="text-heat text-glow-heat">settle it.</span>
            </h2>
            <p className="max-w-sm text-sm leading-relaxed text-white/50">
              Same circuit, same rules, different pressure. One adapts dynamically to your typing speed. The other pits
              you live against your friends.
            </p>
          </div>

          <div className="mt-9 grid gap-4 lg:grid-cols-2 lg:gap-5">
            <ModePanel
              tone="heat"
              index="01"
              eyebrow="Solo · Adaptive AI rivals"
              title="Night sprint"
              copy="Starts with easy 28 WPM competition so you can find your line, then automatically adjusts rival speeds to match your nearby average WPM after every race."
              bullets={[
                "Starts Easy (28 WPM) and scales to your nearby average speed",
                "Hit 40, 55, 70 and 85 WPM to unlock locked supercars",
                "Every finished run is saved to the permanent leaderboard",
              ]}
              cta="Race vs computer"
              onClick={() => openModal("solo")}
            />
            <ModePanel
              tone="ice"
              index="02"
              eyebrow="Multiplayer · Private link"
              title="Grid call"
              copy="Open a private grid and send the link. When your friends take the last seat the countdown arms itself, and everyone launches on the same three, two, one."
              bullets={[
                "One link, no accounts, no codes to read out",
                "Two to four racers on identical text",
                "Rematch keeps the same grid",
              ]}
              cta="Open a private grid"
              onClick={() => openModal("multi")}
            />
          </div>
        </div>
      </section>

      {/* ── LEADERBOARD ──────────────────────────────────────────────────── */}
      <section id="leaderboard" className="relative scroll-mt-4 py-20 sm:py-24">
        <div className="mx-auto w-full max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div>
              <p className="kicker text-ice">03 / Records</p>
              <h2 className="mt-2.5 font-brand text-[clamp(2.4rem,5.6vw,4.8rem)] font-bold uppercase leading-[0.88] text-white">
                The board is <span className="text-heat text-glow-heat">permanent.</span>
              </h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-white/50">
              Signed in or not, your runs are stored. Fastest speed, best accuracy, most wins. Sign in with Google to
              keep one record across every device.
            </p>
          </div>

          <Leaderboard
            allTime={board.allTime}
            weekly={board.weekly}
            rankers={board.rankers}
            stats={stats}
            account={account}
            personal={board.personal}
            onFirstRun={() => openModal("solo")}
          />
        </div>
      </section>

      {/* ── FOOTER ───────────────────────────────────────────────────────── */}
      <footer className="border-t border-white/8 bg-[#04050a] py-10">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-5 sm:px-8 md:flex-row md:items-start md:justify-between">
          <div className="max-w-lg">
            <Logo size="md" />
            <p className="mt-3 text-xs leading-relaxed text-white/35">
              SPEEDRACER is an independent fan project. It is not affiliated with, sponsored by, or endorsed by any
              vehicle manufacturer. The cars are original designs built in code and no manufacturer badges appear
              anywhere on this site.
            </p>
          </div>
          <div className="flex flex-col gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">
            <button type="button" className="text-left transition hover:text-white" onClick={() => openModal("solo")}>
              Race the computer
            </button>
            <button type="button" className="text-left transition hover:text-white" onClick={() => openModal("multi")}>
              Host a private grid
            </button>
            <a className="transition hover:text-white" href="#garage">
              Back to the garage
            </a>
          </div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/25">
            Built with Next.js, Three.js and PostgreSQL
          </p>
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
            className="panel-solid animate-pop relative my-auto w-full max-w-lg rounded-3xl p-5 shadow-[0_40px_120px_-24px_rgba(255,45,122,0.4)] focus:outline-none sm:p-7"
          >
            <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-[radial-gradient(circle,rgba(255,45,122,0.22),transparent_65%)]" />
            <button
              type="button"
              onClick={closeModal}
              className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/30 text-white/60 transition hover:border-heat/50 hover:text-white"
              aria-label="Close"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
            </button>

            {modal === "solo" ? (
              <div className="relative">
                <p className="kicker text-heat">Solo night sprint</p>
                <h2 id="race-modal-title" className="mt-2 font-brand text-4xl font-bold uppercase leading-[0.92] text-white sm:text-[2.9rem]">
                  Line up the <span className="text-heat">grid.</span>
                </h2>

                <div className="mt-5 flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.025] px-3.5 py-3">
                  <span
                    className="h-9 w-1.5 rounded-full"
                    style={{
                      backgroundColor: car.colors[clampColorIndex(carId, colorIndex)].accent,
                      boxShadow: `0 0 14px ${car.colors[clampColorIndex(carId, colorIndex)].accent}`,
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold uppercase tracking-[0.16em] text-white/45">
                      {car.brand}, class {car.classLabel}
                    </p>
                    <p className="truncate font-brand text-xl font-bold leading-tight text-white">{car.name}</p>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={changeCar}>
                    Change
                  </button>
                </div>

                <label htmlFor="solo-name" className="mt-5 block text-[9px] font-semibold uppercase tracking-[0.24em] text-white/45">
                  Racer name
                </label>
                <input
                  id="solo-name"
                  value={name}
                  onChange={(event) => setName(event.target.value.slice(0, 16))}
                  maxLength={16}
                  placeholder={account?.displayName ?? "Racer"}
                  autoComplete="off"
                  className="field mt-2"
                />

                <div className="mt-5 flex items-center justify-between">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.24em] text-white/45">Rival Pacing</p>
                  <span className="text-[10px] font-semibold text-ice">
                    {speedStats.nearbyAvgWpm > 0
                      ? `Your nearby avg: ${speedStats.nearbyAvgWpm} WPM`
                      : "First run: Starts at Easy 28 WPM"}
                  </span>
                </div>

                {/* Adaptive AI Default Option */}
                <button
                  type="button"
                  onClick={() => setPaceMode("adaptive")}
                  aria-pressed={paceMode === "adaptive"}
                  className={`mt-2 w-full rounded-xl border px-3.5 py-3 text-left transition ${
                    paceMode === "adaptive"
                      ? "border-heat/75 bg-heat/12 shadow-[0_0_28px_-12px_rgba(255,45,122,0.85)]"
                      : "border-white/10 bg-black/25 hover:border-white/25"
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-brand text-lg font-bold leading-none text-white">
                      Adaptive AI
                      <span className="rounded-full bg-heat/25 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-heat">
                        Recommended
                      </span>
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ice">
                      ~{adaptive.targetWpm} wpm
                    </span>
                  </span>
                  <span className="mt-1.5 block text-[11px] leading-snug text-white/55">
                    {speedStats.nearbyAvgWpm > 0
                      ? `Matches your recent ${speedStats.nearbyAvgWpm} WPM average (${Math.round(adaptive.targetWpm * 0.91)} to ${Math.round(adaptive.targetWpm * 1.07)} WPM rivals) and adjusts after every race.`
                      : "Starts with easy 28 WPM competition and automatically scales up as your typing speed improves."}
                  </span>
                </button>

                <div className="mt-2 grid grid-cols-2 gap-2">
                  {DIFFICULTY_ORDER.map((id) => {
                    const option = DIFFICULTIES[id];
                    const active = paceMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPaceMode(id)}
                        aria-pressed={active}
                        className={`rounded-xl border px-3 py-2 text-left transition ${
                          active
                            ? "border-heat/70 bg-heat/10 shadow-[0_0_28px_-12px_rgba(255,45,122,0.8)]"
                            : "border-white/10 bg-black/25 hover:border-white/25"
                        }`}
                      >
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="font-brand text-base font-bold leading-none text-white">{option.label}</span>
                          <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-white/40">{option.wpm} wpm</span>
                        </span>
                        <span className="mt-1 block text-[10px] leading-snug text-white/45">{option.blurb}</span>
                      </button>
                    );
                  })}
                </div>

                <p className="mt-4 text-[9px] font-semibold uppercase tracking-[0.24em] text-white/45">Rivals</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {RIVAL_COUNTS.map((count: RivalCount) => {
                    const active = rivals === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        onClick={() => setRivals(count)}
                        aria-pressed={active}
                        className={`rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition ${
                          active ? "border-ice/60 bg-ice/10 text-white" : "border-white/10 bg-black/25 text-white/60 hover:border-white/25"
                        }`}
                      >
                        {count === 1 ? "One rival, head to head" : "Three rivals, full grid"}
                      </button>
                    );
                  })}
                </div>

                <button type="button" onClick={startSolo} disabled={launching || !ready} className="btn btn-heat btn-lg btn-block mt-5">
                  {launching ? "Grid is forming" : "Start the night run"}
                </button>
              </div>
            ) : (
              <div className="relative">
                <p className="kicker text-ice">Private multiplayer grid</p>
                <h2 id="race-modal-title" className="mt-2 font-brand text-4xl font-bold uppercase leading-[0.92] text-white sm:text-[2.9rem]">
                  Call your <span className="text-heat">crew.</span>
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-white/55">
                  You get a private link to share. When your friends open it and take the last seat, the lights count down
                  three, two, one on every screen at the same moment. No accounts and no codes to read out.
                </p>

                <label htmlFor="multi-name" className="mt-5 block text-[9px] font-semibold uppercase tracking-[0.24em] text-white/45">
                  Host name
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

                <div className="mt-4 flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.025] px-3.5 py-3">
                  <span
                    className="h-9 w-1.5 rounded-full"
                    style={{
                      backgroundColor: car.colors[clampColorIndex(carId, colorIndex)].accent,
                      boxShadow: `0 0 14px ${car.colors[clampColorIndex(carId, colorIndex)].accent}`,
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/45">Your car</p>
                    <p className="truncate font-brand text-xl font-bold leading-tight text-white">
                      {car.brand} {car.name}
                    </p>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={changeCar}>
                    Change
                  </button>
                </div>

                <p className="mt-5 text-[9px] font-semibold uppercase tracking-[0.24em] text-white/45">Grid size</p>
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
                          active ? "border-heat/65 bg-heat/10 text-white" : "border-white/10 bg-black/25 text-white/60 hover:border-white/25"
                        }`}
                      >
                        <span className="block font-brand text-2xl font-bold leading-none">{size}</span>
                        <span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[0.14em] text-white/40">racers</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-white/40">
                  {capacity === 2
                    ? "You and one friend. The countdown fires the second they lock in."
                    : `You plus up to ${capacity - 1} friends. The lights go out when the last seat is taken, or you can start early once two cars are on the grid.`}
                </p>

                {modalError ? (
                  <p role="alert" className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-200">
                    {modalError}
                  </p>
                ) : null}

                <button type="button" onClick={() => void createGrid()} disabled={creating || !ready} className="btn btn-heat btn-lg btn-block mt-5">
                  {creating ? "Opening the grid" : "Create private grid"}
                </button>
                <p className="mt-3 text-center text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">
                  Invite link only, no sign up needed
                </p>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ── pieces ──────────────────────────────────────────────────────────────────
function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
      <path d="M7 4.5v15l13-7.5-13-7.5z" />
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
    <svg viewBox="0 0 24 24" className="mt-0.5 h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 018 0v3" />
    </svg>
  );
}

function TrackIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 20c0-5 4-4 4-8S3 6 3 4" />
      <path d="M13 20c0-5 8-4 8-9s-8-4-8-7" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 21V4M5 5h11l-1.5 3L16 11H5" />
    </svg>
  );
}

function WaveIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M3 12h2l2-6 3 14 3-11 2 5h6" />
    </svg>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-brand text-3xl font-bold leading-none text-white sm:text-[2.6rem]">{value}</p>
      <p className="mt-1.5 text-[9px] font-semibold uppercase tracking-[0.22em] text-white/40">{label}</p>
    </div>
  );
}

function StatBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-[54px] text-[8px] font-semibold uppercase tracking-[0.14em] text-white/35">{label}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
        <span className="block h-full rounded-full bg-gradient-to-r from-heat via-ember to-gold" style={{ width: `${Math.max(8, Math.min(100, value))}%` }} />
      </span>
      <span className="w-6 text-right font-brand text-sm font-bold leading-none text-white/70">{value}</span>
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
      className={`group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-[#080a12] transition duration-300 ${
        selected
          ? "-translate-y-0.5 border-heat shadow-[0_0_60px_-18px_rgba(255,45,122,0.8)]"
          : unlocked
            ? "border-white/10 hover:-translate-y-0.5 hover:border-white/25"
            : "border-white/6 opacity-85 hover:border-amber-400/35"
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
      <div
        className="pointer-events-none relative aspect-[16/11] w-full overflow-hidden"
        style={{ backgroundImage: `linear-gradient(150deg, ${activeColor.hex}66 0%, #0a0c15 62%, #05060b 100%)` }}
      >
        <img
          src={`/images/cars/${car.id}.webp`}
          alt=""
          loading="lazy"
          decoding="async"
          width={900}
          height={620}
          className={`h-full w-full object-cover transition duration-700 ease-out ${
            unlocked ? "group-hover:scale-[1.05]" : "scale-[1.01] saturate-[0.35] brightness-[0.55]"
          }`}
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#080a12] to-transparent" />
        <span className="absolute left-3.5 top-3.5 inline-flex items-center rounded-full border border-white/12 bg-black/50 px-2.5 py-1 font-brand text-sm font-bold leading-none text-white/80 backdrop-blur">
          {String(index + 1).padStart(2, "0")}
        </span>
        <span className="absolute right-3.5 top-3.5 rounded-full border border-white/12 bg-black/50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.16em] text-white/75 backdrop-blur">
          {car.classLabel}
        </span>

        {!unlocked ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 p-4 text-center backdrop-blur-[2px]">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-400/45 bg-black/70 text-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.3)]">
              <LockIcon />
            </span>
            <p className="mt-2 font-brand text-sm font-bold uppercase tracking-[0.16em] text-amber-300">
              Requires {car.unlockWpm} WPM
            </p>
            <p className="mt-0.5 text-[10px] font-medium text-white/65">
              Your best: {bestWpm} WPM ({Math.max(1, car.unlockWpm - bestWpm)} WPM to unlock)
            </p>
            <div className="mt-2.5 h-1.5 w-36 overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-heat" style={{ width: `${unlockPct}%` }} />
            </div>
          </div>
        ) : null}

        <span className="absolute inset-x-3.5 bottom-3 flex items-center justify-between">
          <span className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/60">{car.brand}</span>
          {selected ? (
            <span className="rounded-full border border-heat/50 bg-heat/15 px-2.5 py-1 text-[8px] font-bold uppercase tracking-[0.18em] text-heat">
              Selected
            </span>
          ) : unlocked ? (
            <span className="rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-0.5 text-[8px] font-bold uppercase tracking-[0.16em] text-emerald-300">
              Unlocked
            </span>
          ) : (
            <span className="rounded-full border border-amber-400/35 bg-amber-500/10 px-2.5 py-0.5 text-[8px] font-bold uppercase tracking-[0.16em] text-amber-300">
              {car.unlockWpm} WPM
            </span>
          )}
        </span>
      </div>

      <div className="pointer-events-none relative z-20 flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-brand text-[1.55rem] font-bold uppercase leading-none text-white">{car.name}</h3>
          <span className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/35">{car.specs.topSpeed}</span>
        </div>
        <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-white/45">{car.tagline}</p>

        <div className="pointer-events-auto mt-3.5 flex flex-wrap items-center gap-2">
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
                className={`relative h-6 w-6 rounded-full border-2 transition ${active ? "scale-110 border-white" : "border-white/15 hover:border-white/50"}`}
                style={{ backgroundColor: color.hex }}
              >
                <span className="absolute -bottom-1 left-1/2 h-1 w-1.5 -translate-x-1/2 rounded-full" style={{ backgroundColor: color.accent }} />
              </button>
            );
          })}
          <span className="ml-1 text-[10px] font-medium text-white/45">{activeColor.name}</span>
        </div>

        <div className="mt-4 space-y-2">
          <StatBar label="Launch" value={car.rating.launch} />
          <StatBar label="Top end" value={car.rating.topEnd} />
          <StatBar label="Grip" value={car.rating.grip} />
        </div>

        <div className="mt-4 flex items-end justify-between gap-2 border-t border-white/8 pt-3">
          <div>
            <p className="text-[8px] font-semibold uppercase tracking-[0.18em] text-white/35">Power</p>
            <p className="font-brand text-base font-bold leading-tight text-white">{car.specs.power}</p>
          </div>
          <div className="text-right">
            <p className="text-[8px] font-semibold uppercase tracking-[0.18em] text-white/35">0 to 100</p>
            <p className="font-brand text-base font-bold leading-tight text-white">{car.specs.zeroTo100}</p>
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
      className={`diag-lines relative overflow-hidden rounded-3xl border p-5 sm:p-8 ${
        heat
          ? "border-heat/25 bg-[linear-gradient(140deg,rgba(255,45,122,0.16)_0%,rgba(11,13,22,0.9)_46%,rgba(7,8,15,0.95)_100%)]"
          : "border-ice/25 bg-[linear-gradient(140deg,rgba(34,229,255,0.13)_0%,rgba(11,13,22,0.9)_46%,rgba(7,8,15,0.95)_100%)]"
      }`}
    >
      <span
        className={`pointer-events-none absolute -right-4 -top-8 font-brand text-[9rem] font-bold leading-none sm:text-[12rem] ${heat ? "text-heat/10" : "text-ice/10"}`}
        aria-hidden="true"
      >
        {index}
      </span>
      <div className="relative max-w-md">
        <p className={`kicker ${heat ? "text-heat" : "text-ice"}`}>{eyebrow}</p>
        <h3 className="mt-2.5 font-brand text-[2.4rem] font-bold uppercase leading-[0.9] text-white sm:text-[3rem]">{title}</h3>
        <p className="mt-3.5 text-sm leading-relaxed text-white/55">{copy}</p>
        <ul className="mt-5 space-y-2.5">
          {bullets.map((bullet) => (
            <li key={bullet} className="flex gap-2.5 text-[13px] leading-snug text-white/70">
              <span className={heat ? "text-heat" : "text-ice"}>
                <CheckIcon />
              </span>
              {bullet}
            </li>
          ))}
        </ul>
        <button type="button" onClick={onClick} className={`btn btn-lg mt-7 w-full sm:w-auto ${heat ? "btn-heat" : "btn-ice"}`}>
          {cta}
          <ArrowIcon />
        </button>
      </div>
    </div>
  );
}

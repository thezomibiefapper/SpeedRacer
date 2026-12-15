"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { CARS_BY_ID, getCarColor, type CarId } from "@/lib/cars";
import {
  BOOST_WPM_THRESHOLD,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  DNF_AFTER_LEADER_MS,
  METERS_PER_CHAR,
  RIVAL_COUNTS,
  SOLO_GO_LEAD_MS,
  accuracyPct,
  buildRivals,
  formatRaceTime,
  ordinal,
  resolveAdaptivePace,
  wpmFrom,
  type DifficultyId,
  type RivalCount,
  type RoomPhase,
  type RoomStateDto,
  type SceneViewState,
  type Tier,
  type VisualRacerSeed,
} from "@/lib/race-core";
import {
  readSoloSettings,
  readSpeedStats,
  recordCompletedRaceWpm,
  writeSoloSettings,
  type SoloPaceMode,
} from "@/lib/client-store";
import { pickText } from "@/lib/texts";
import { getRaceAudio } from "@/game/audio";
import { BIOMES, pickRandomBiome, type BiomeId } from "@/game/biomes";
import type { CameraMode } from "@/game/race-renderer";
import { CAMERA_LABELS } from "@/game/camera-labels";
import Logo from "./Logo";
import RaceMinimap from "./RaceMinimap";
import RaceScene, { type RendererHandle } from "./RaceScene";

export type RaceSeatSeed = {
  id: string;
  name: string;
  carId: CarId;
  colorIndex: number;
  isBot: boolean;
  botWpm?: number;
  botAccuracy?: number;
};

type HudPhase = "countdown" | "racing" | "finished";

type Seat = {
  id: string;
  name: string;
  carId: CarId;
  colorIndex: number;
  isPlayer: boolean;
  isBot: boolean;
  botWpm: number;
  botAccuracy: number;
  botPhase: number;
  botFreq: number;
  progress: number;
  wpm: number;
  accuracy: number;
  finishedAt: number | null;
  finishTimeMs: number | null;
  place: number | null;
  dnf: boolean;
};

type Standing = {
  id: string;
  name: string;
  carId: CarId;
  colorIndex: number;
  isPlayer: boolean;
  place: number;
  wpm: number;
  accuracy: number;
  progress: number;
  done: boolean;
  dnf: boolean;
  finishTimeMs: number | null;
};

type HudSnapshot = {
  now: number;
  phase: HudPhase;
  goAt: number | null;
  elapsedMs: number;
  playerWpm: number;
  playerAccuracy: number;
  playerPlace: number;
  playerDone: boolean;
  playerDnf: boolean;
  dnfInMs: number | null;
  showResults: boolean;
  standings: Standing[];
};

type Token = { start: number; end: number; text: string; spaceIndex: number | null };

type RaceClientProps = {
  mode: "solo" | "multiplayer";
  text: string;
  tier: Tier;
  biome?: BiomeId;
  difficulty?: DifficultyId;
  seats: RaceSeatSeed[];
  goAtLocal: number | null;
  room?: RoomStateDto | null;
  roomCode?: string;
  playerToken?: string;
  isHost?: boolean;
  rematchPending?: boolean;
  soloPaceMode?: SoloPaceMode;
  soloRivalCount?: RivalCount;
  onSoloSettingsChange?: (paceMode: SoloPaceMode, rivals: RivalCount) => void;
  onRematch?: () => void | Promise<void>;
  onServerState?: (state: RoomStateDto) => void;
  onRaceAgain?: () => void;
  onLeave: () => void;
};

declare global {
  interface Window {
    __srCapture?: { step(ms: number): void; ready: boolean; info: () => unknown };
    __srAudio?: {
      engineLevel: number;
      musicLevel: number;
      engineRunning: boolean;
      updateCount: number;
      cheerCount: number;
      groanCount: number;
      lastPhase: string;
    };
  }
}

// ── helpers ─────────────────────────────────────────────────────────────────
function prefixMatch(typed: string, target: string): number {
  const max = Math.min(typed.length, target.length);
  let i = 0;
  while (i < max && typed[i] === target[i]) i += 1;
  return i;
}

function buildSeats(
  seeds: RaceSeatSeed[],
  mode: "solo" | "multiplayer",
  room: RoomStateDto | null | undefined,
  total: number,
  restoredChars: number,
): Seat[] {
  return seeds.map((seed, index) => {
    const isPlayer = index === 0;
    const rp = mode === "multiplayer" && room ? room.players.find((p) => p.id === seed.id) : undefined;
    let progress = 0;
    let wpm = 0;
    let accuracy = 100;
    let finishedAt: number | null = null;
    let finishTimeMs: number | null = null;
    let place: number | null = null;
    let dnf = false;

    if (rp) {
      dnf = Boolean(rp.dnf);
      if (rp.finishedAt) {
        progress = rp.dnf ? Math.max(0, Math.min(total, rp.progress)) : total;
        finishedAt = Date.parse(rp.finishedAt);
        finishTimeMs = room?.goAt ? Math.max(0, finishedAt - Date.parse(room.goAt)) : null;
        place = rp.place;
        wpm = rp.wpm;
        accuracy = rp.accuracy;
      } else if (isPlayer) {
        progress = restoredChars;
      } else {
        progress = Math.max(0, Math.min(total, rp.progress));
        wpm = rp.wpm;
        accuracy = rp.accuracy || 100;
      }
    }

    return {
      id: seed.id,
      name: seed.name,
      carId: seed.carId,
      colorIndex: seed.colorIndex,
      isPlayer,
      isBot: seed.isBot,
      botWpm: seed.botWpm ?? 0,
      botAccuracy: seed.botAccuracy ?? 100,
      botPhase: index * 1.73 + 0.4,
      botFreq: 0.86 + (index % 3) * 0.19,
      progress,
      wpm,
      accuracy,
      finishedAt,
      finishTimeMs,
      place,
      dnf,
    };
  });
}

function buildHud(args: {
  now: number;
  seats: Seat[];
  goAt: number | null;
  dnfAt: number | null;
  total: number;
  showResults: boolean;
}): HudSnapshot {
  const { now, seats, goAt, dnfAt, total, showResults } = args;
  const othersHome = seats.some((s) => !s.isPlayer && s.finishedAt !== null);
  const me = seats[0];
  const started = goAt !== null && now >= goAt;
  const phase: HudPhase = showResults ? "finished" : started ? "racing" : "countdown";
  const elapsed = goAt !== null ? Math.max(0, now - goAt) : 0;
  const playerDone = me?.finishedAt !== null;
  const safeTotal = Math.max(1, total);

  const order = seats
    .map((seat, index) => ({ seat, index }))
    .sort((a, b) => {
      const af = a.seat.finishedAt !== null;
      const bf = b.seat.finishedAt !== null;
      if (af && bf) {
        const ap = a.seat.place ?? 99;
        const bp = b.seat.place ?? 99;
        if (ap !== bp) return ap - bp;
        return (a.seat.finishTimeMs ?? 9e9) - (b.seat.finishTimeMs ?? 9e9) || a.index - b.index;
      }
      if (af) return -1;
      if (bf) return 1;
      return b.seat.progress - a.seat.progress || a.index - b.index;
    });

  const standings: Standing[] = order.map(({ seat }, index) => ({
    id: seat.id,
    name: seat.name,
    carId: seat.carId,
    colorIndex: seat.colorIndex,
    isPlayer: seat.isPlayer,
    place: seat.finishedAt !== null ? (seat.place ?? index + 1) : index + 1,
    wpm: seat.wpm,
    accuracy: seat.accuracy,
    progress: Math.max(0, Math.min(1, seat.progress / safeTotal)),
    done: seat.finishedAt !== null,
    dnf: seat.dnf,
    finishTimeMs: seat.finishTimeMs,
  }));

  const mine = standings.find((s) => s.isPlayer);
  return {
    now,
    phase,
    goAt,
    elapsedMs: playerDone && me?.finishTimeMs != null ? me.finishTimeMs : elapsed,
    playerWpm: me?.wpm ?? 0,
    playerAccuracy: me?.accuracy ?? 100,
    playerPlace: mine?.place ?? 1,
    playerDone,
    playerDnf: Boolean(me?.dnf),
    dnfInMs: dnfAt !== null && !playerDone && started && othersHome ? Math.max(0, dnfAt - now) : null,
    showResults,
    standings,
  };
}

function initialTyped(mode: "solo" | "multiplayer", room: RoomStateDto | null | undefined, text: string, playerId?: string): string {
  if (mode !== "multiplayer" || !room || !playerId) return "";
  const mine = room.players.find((p) => p.id === playerId);
  if (!mine || mine.dnf || room.phase !== "racing") return "";
  return text.slice(0, Math.max(0, Math.min(text.length, mine.progress)));
}

function readFlag(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw === "1";
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // ignore
  }
}

const noopSubscribe = () => () => undefined;
const getCaptureSnapshot = () => new URLSearchParams(window.location.search).has("capture");
const getServerCaptureSnapshot = () => false;

// ── component ───────────────────────────────────────────────────────────────
export default function RaceClient({
  mode,
  text,
  seats: seatSeeds,
  difficulty,
  tier,
  biome,
  goAtLocal,
  room,
  roomCode,
  playerToken,
  isHost = false,
  rematchPending = false,
  soloPaceMode = "adaptive",
  soloRivalCount = 3,
  onSoloSettingsChange,
  onRematch,
  onServerState,
  onRaceAgain,
  onLeave,
}: RaceClientProps) {
  const total = text.length;
  // Recording harness flag. Server snapshot is false so hydration always agrees.
  const captureMode = useSyncExternalStore(noopSubscribe, getCaptureSnapshot, getServerCaptureSnapshot);

  const [boot] = useState(() => {
    const typed = initialTyped(mode, room, text, seatSeeds[0]?.id);
    return { typed, matched: prefixMatch(typed, text), seats: buildSeats(seatSeeds, mode, room, text.length, typed.length) };
  });

  const seatsRef = useRef<Seat[]>(boot.seats);
  const typedRef = useRef(boot.typed);
  const matchedRef = useRef(boot.matched);
  const keysRef = useRef({ correct: boot.matched, total: Math.max(boot.typed.length, boot.matched) });
  const goAtRef = useRef<number | null>(typeof goAtLocal === "number" ? goAtLocal : null);
  const dnfAtRef = useRef<number | null>(null);
  const rivalsDoneAtRef = useRef<number | null>(null);
  const roomRef = useRef<RoomStateDto | null | undefined>(room);
  const loggedRef = useRef(false);
  const offsetRef = useRef(0);

  // Virtual clock for the recording harness. Off by default.
  const clockRef = useRef({ base: 0, offset: 0 });
  const now = useCallback(() => (captureMode ? clockRef.current.base + clockRef.current.offset : Date.now()), [captureMode]);

  const callbacksRef = useRef({ onRematch, onServerState, onRaceAgain, onLeave });

  const viewRef = useRef<SceneViewState>({
    phase: "countdown",
    playerFinished: (boot.seats[0]?.finishedAt ?? null) !== null,
    playerWpm: 0,
    playerKeyAt: 0,
    playerTypoAt: 0,
    targets: boot.seats.map((s) => ({ progress: Math.max(0, Math.min(1, s.progress / total)), finished: s.finishedAt !== null })),
  });

  const [typed, setTyped] = useState(boot.typed);
  const [sceneReady, setSceneReady] = useState(false);
  const [focused, setFocused] = useState(false);
  const [flashError, setFlashError] = useState(0);
  const [blockedChar, setBlockedChar] = useState<string | null>(null);
  const [sfxOn, setSfxOn] = useState(true);
  const [musicOn, setMusicOn] = useState(true);
  const [trackName, setTrackName] = useState("RIO DRIFT");
  const [fallbackBiome, setFallbackBiome] = useState<BiomeId>("neon_city");
  const [focusMode, setFocusMode] = useState(false);
  const [isFull, setIsFull] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>("chase");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newlyUnlockedCars, setNewlyUnlockedCars] = useState<CarId[]>([]);
  const [updatedNearbyAvg, setUpdatedNearbyAvg] = useState<number | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(() => buildHud({ now: 0, seats: boot.seats, goAt: null, dnfAt: null, total, showResults: false }));
  const activeBiome: BiomeId = biome ?? fallbackBiome;

  const inputRef = useRef<HTMLInputElement | null>(null);
  const textBoxRef = useRef<HTMLDivElement | null>(null);
  const tokenElRef = useRef<HTMLSpanElement | null>(null);
  const lastTickRef = useRef(0);
  const hudAtRef = useRef(0);
  const resultsRef = useRef(false);
  const startedRef = useRef(false);
  const focusedOnceRef = useRef(false);
  const lastCountRef = useRef<string | null>(null);
  const audioRef = useRef<ReturnType<typeof getRaceAudio> | null>(null);
  const rendererRef = useRef<RendererHandle | null>(null);
  const tickRef = useRef<() => void>(() => undefined);
  const sendRef = useRef({ lastProgress: -1, lastAt: 0, inFlight: false });
  const recentKeysRef = useRef<number[]>([]);
  const musicOnRef = useRef(musicOn);

  useEffect(() => {
    roomRef.current = room;
    if (room && typeof room.serverNow === "number") {
      offsetRef.current = room.serverNow - Date.now();
    }
  }, [room]);

  useEffect(() => {
    callbacksRef.current = { onRematch, onServerState, onRaceAgain, onLeave };
  }, [onRematch, onServerState, onRaceAgain, onLeave]);

  useEffect(() => {
    musicOnRef.current = musicOn;
  }, [musicOn]);

  const audio = () => {
    if (!audioRef.current) audioRef.current = getRaceAudio();
    return audioRef.current;
  };

  const visualRacers = useMemo<VisualRacerSeed[]>(
    () =>
      seatSeeds.map((seed, index) => {
        const c = getCarColor(seed.carId, seed.colorIndex);
        return {
          id: seed.id,
          name: seed.name,
          carId: seed.carId,
          colorIndex: seed.colorIndex,
          colorHex: c.hex,
          accentHex: c.accent,
          isPlayer: index === 0,
          isBot: seed.isBot,
        };
      }),
    [seatSeeds],
  );
  const getViewState = useCallback(() => viewRef.current, []);

  const syncView = useCallback(() => {
    const view = viewRef.current;
    const list = seatsRef.current;
    for (let i = 0; i < list.length; i += 1) {
      const t = view.targets[i];
      if (!t) continue;
      t.progress = Math.max(0, Math.min(1, list[i].progress / total));
      t.finished = list[i].finishedAt !== null;
    }
    view.playerFinished = list[0]?.finishedAt !== null;
    view.playerWpm = list[0]?.wpm ?? 0;
  }, [total]);

  const completeSeat = useCallback(
    (seat: Seat, at: number, opts?: { dnf?: boolean }) => {
      const g = goAtRef.current;
      if (!g || seat.finishedAt !== null) return;
      const time = Math.max(0, at - g);
      const finalWpm = wpmFrom(seat.progress, time);
      const ahead = seatsRef.current.filter((s) => s !== seat && s.finishedAt !== null).length;
      if (!opts?.dnf) seat.progress = total;
      seat.finishedAt = at;
      seat.finishTimeMs = time;
      seat.wpm = finalWpm;
      seat.dnf = Boolean(opts?.dnf);
      seat.place = ahead + 1;
    },
    [total],
  );

  const logResult = useCallback(
    (me: Seat) => {
      if (loggedRef.current) return;
      loggedRef.current = true;
      void fetch("/api/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: me.name,
          carId: me.carId,
          colorIndex: me.colorIndex,
          tier,
          difficulty: difficulty ?? "pro",
          wpm: me.wpm,
          accuracy: me.accuracy,
          place: me.place ?? seatsRef.current.length,
          racers: seatsRef.current.length,
          chars: Math.trunc(me.progress),
          dnf: me.dnf,
        }),
        keepalive: true,
      }).catch(() => undefined);
    },
    [difficulty, tier],
  );

  const finishPlayer = useCallback(
    (at: number, opts?: { dnf?: boolean }) => {
      const me = seatsRef.current[0];
      if (!me || me.finishedAt !== null) return;
      me.accuracy = accuracyPct(keysRef.current.correct, keysRef.current.total);
      if (!opts?.dnf) me.progress = total;
      completeSeat(me, at, opts);
      syncView();
      inputRef.current?.blur();

      // Audio: the engine and music fade out here, then the crowd reacts.
      if (opts?.dnf) audio().dnf();
      else audio().finish((me.place ?? 9) === 1);

      if (!captureMode) {
        const { stats: nextStats, newlyUnlocked } = recordCompletedRaceWpm(me.wpm, Boolean(opts?.dnf));
        if (newlyUnlocked.length > 0) setNewlyUnlockedCars(newlyUnlocked);
        setUpdatedNearbyAvg(nextStats.nearbyAvgWpm);
      }

      if (mode === "solo") {
        logResult(me);
        return;
      }
      if (!roomCode || !playerToken) return;
      void (async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const res = await fetch(`/api/rooms/${roomCode}/finish`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-player-token": playerToken },
              body: JSON.stringify({ wpm: me.wpm, accuracy: me.accuracy }),
              keepalive: true,
            });
            if (!res.ok) continue;
            const data = (await res.json()) as { state?: RoomStateDto };
            if (data.state) callbacksRef.current.onServerState?.(data.state);
            return;
          } catch {
            // retry once
          }
        }
      })();
    },
    [captureMode, completeSeat, logResult, mode, playerToken, roomCode, syncView, total],
  );

  // ── go signal ─────────────────────────────────────────────────────────────
  useEffect(() => {
    clockRef.current.base = Date.now();
    if (typeof goAtLocal === "number") {
      goAtRef.current = goAtLocal;
    } else {
      goAtRef.current = clockRef.current.base + SOLO_GO_LEAD_MS;
    }
    lastTickRef.current = clockRef.current.base;
  }, [goAtLocal]);

  useEffect(() => {
    if (mode !== "multiplayer" || !room?.dnfAt) {
      if (mode === "multiplayer") dnfAtRef.current = null;
      return;
    }
    dnfAtRef.current = Date.parse(room.dnfAt) - offsetRef.current;
  }, [mode, room]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSceneReady(true), 1800);
    return () => window.clearTimeout(timer);
  }, []);

  // Preferences load after mount so the first render matches the server HTML.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const a = audio();
      if (!captureMode) a.rotateTrackForNewRace();
      setSfxOn(a.sfxEnabled);
      setMusicOn(a.musicEnabled);
      setTrackName(a.currentTrackName);
      if (!biome && !captureMode) setFallbackBiome(pickRandomBiome());
      setFocusMode(readFlag("sr:focus", false));
      setCameraMode((readFlag("sr:camera", false) ? "close" : "chase") as CameraMode);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [biome, captureMode]);

  // ── audio plumbing ────────────────────────────────────────────────────────
  useEffect(() => {
    const a = audio();
    const arm = () => {
      a.unlock();
      a.startEngine();
      if (musicOnRef.current) a.startMusic();
      setTrackName(a.currentTrackName);
    };
    // Start immediately if browser carried user activation from homepage navigation
    arm();
    window.addEventListener("keydown", arm, { once: true });
    window.addEventListener("pointerdown", arm, { once: true });
    return () => {
      window.removeEventListener("keydown", arm);
      window.removeEventListener("pointerdown", arm);
      // Leaving a race must never leave the engine running.
      a.silenceAll();
    };
  }, []);

  const toggleSfx = useCallback(() => {
    const a = audio();
    const next = !a.sfxEnabled;
    a.setSfx(next);
    setSfxOn(next);
  }, []);

  const toggleMusic = useCallback(() => {
    const a = audio();
    const next = !a.musicEnabled;
    a.setMusic(next);
    setMusicOn(next);
    setTrackName(a.currentTrackName);
  }, []);

  const skipTrack = useCallback(() => {
    const a = audio();
    a.unlock();
    const nextName = a.nextTrack();
    setTrackName(nextName);
    if (!a.musicEnabled) {
      a.setMusic(true);
      setMusicOn(true);
    }
  }, []);

  // ── merge multiplayer snapshots ───────────────────────────────────────────
  useEffect(() => {
    if (mode !== "multiplayer" || !room) return;
    const list = seatsRef.current;
    const serverGo = room.goAt ? Date.parse(room.goAt) : null;
    for (const p of room.players) {
      const seat = list.find((s) => s.id === p.id);
      if (!seat) continue;
      const fin = p.finishedAt ? Date.parse(p.finishedAt) : null;
      const time = fin !== null && serverGo !== null ? Math.max(0, fin - serverGo) : null;
      if (seat.isPlayer) {
        if (fin !== null) {
          if (seat.finishedAt === null) seat.finishedAt = fin;
          seat.progress = p.dnf ? Math.min(total, seat.progress) : total;
          seat.dnf = Boolean(p.dnf);
          seat.finishTimeMs = time ?? seat.finishTimeMs;
          seat.wpm = p.wpm || seat.wpm;
          seat.accuracy = p.accuracy || seat.accuracy;
          seat.place = p.place ?? seat.place;
        }
        continue;
      }
      if (fin !== null) {
        if (seat.finishedAt === null) {
          seat.finishedAt = fin;
          seat.progress = p.dnf ? Math.min(total, p.progress) : total;
          seat.dnf = Boolean(p.dnf);
          seat.finishTimeMs = time;
          seat.wpm = p.wpm;
          seat.accuracy = p.accuracy || seat.accuracy;
        }
        seat.place = p.place ?? seat.place;
      } else if (seat.finishedAt === null) {
        seat.progress = Math.max(seat.progress, Math.max(0, Math.min(total, p.progress)));
        seat.wpm = p.wpm;
        seat.accuracy = p.accuracy || seat.accuracy;
      }
    }
  }, [room, mode, total]);

  // ── engine tick ───────────────────────────────────────────────────────────
  useEffect(() => {
    const tick = () => {
      const t = now();
      const g = goAtRef.current;
      const list = seatsRef.current;
      const me = list[0];
      let show = resultsRef.current;
      const a = audio();

      if (g !== null && t >= g) {
        if (!startedRef.current) {
          startedRef.current = true;
          hudAtRef.current = 0;
          if (!captureMode) a.go();
        }
        const elapsed = t - g;
        const dt = Math.max(0, Math.min(160, t - lastTickRef.current));
        lastTickRef.current = t;

        // Rival cars, human or simulated.
        for (let i = 1; i < list.length; i += 1) {
          const seat = list[i];
          if (!seat.isBot || seat.finishedAt !== null) continue;
          const cpm = (seat.botWpm * 5) / 60000;
          const rhythm =
            1 +
            0.22 * Math.sin(elapsed * 0.0018 * seat.botFreq + seat.botPhase) +
            0.08 * Math.sin(elapsed * 0.0009 * seat.botFreq + seat.botPhase * 2.3);
          seat.progress = Math.min(total, seat.progress + cpm * dt * Math.max(0.45, Math.min(1.3, rhythm)));
          if (seat.progress >= total - 0.0001) {
            seat.accuracy = seat.botAccuracy;
            completeSeat(seat, t);
          } else {
            seat.wpm = wpmFrom(seat.progress, elapsed);
          }
        }

        // Recording harness drives the car automatically.
        if (captureMode && me && me.finishedAt === null) {
          const chars = Math.max(0, Math.floor(((elapsed - 250) / 1000) * 7.9));
          const value = text.slice(0, Math.min(total, chars));
          if (value !== typedRef.current) {
            typedRef.current = value;
            matchedRef.current = prefixMatch(value, text);
            keysRef.current.correct = matchedRef.current;
            keysRef.current.total = Math.max(keysRef.current.total, value.length);
            setTyped(value);
          }
        }

        // Steward window once the rest of the grid is home.
        if (mode === "solo" && list.length > 1) {
          const rivalsHome = list.slice(1).every((s) => s.finishedAt !== null);
          if (rivalsHome && rivalsDoneAtRef.current === null) rivalsDoneAtRef.current = t;
          if (rivalsHome && dnfAtRef.current === null) dnfAtRef.current = t + DNF_AFTER_LEADER_MS;
        }

        if (me && me.finishedAt === null) {
          me.progress = matchedRef.current;
          me.wpm = wpmFrom(matchedRef.current, elapsed);
          me.accuracy = accuracyPct(keysRef.current.correct, keysRef.current.total);
          // Only the stewards can fail a racer, and only once somebody else has
          // crossed the line. Never fail a car that is simply still typing.
          const someoneHome = list.some((s) => !s.isPlayer && s.finishedAt !== null);
          const deadlineHit = dnfAtRef.current !== null && someoneHome && t >= dnfAtRef.current;
          if (deadlineHit || elapsed >= 300000) finishPlayer(t, { dnf: true });
        }

        // Upstream progress for multiplayer.
        if (mode === "multiplayer" && roomCode && playerToken && me && me.finishedAt === null) {
          const send = sendRef.current;
          const matched = matchedRef.current;
          const dueProgress = matched !== send.lastProgress && t - send.lastAt >= 115;
          const dueRefresh = t - send.lastAt >= 1400;
          if (!send.inFlight && (dueProgress || dueRefresh)) {
            send.lastProgress = matched;
            send.lastAt = t;
            send.inFlight = true;
            void fetch(`/api/rooms/${roomCode}/progress`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-player-token": playerToken },
              body: JSON.stringify({ progress: matched, wpm: me.wpm, accuracy: me.accuracy }),
              keepalive: true,
            })
              .catch(() => undefined)
              .finally(() => {
                send.inFlight = false;
              });
          }
        }

        // Engine audio tracks REAL live typing motion so the car goes completely
        // silent whenever typing slows to a halt or stops.
        const stillRacing = me !== undefined && me.finishedAt === null && !show;
        if (stillRacing && !captureMode) {
          const perfNow = performance.now();
          const recent = recentKeysRef.current;
          while (recent.length > 0 && perfNow - recent[0] > 1400) recent.shift();

          const lastKeyAt = viewRef.current.playerKeyAt ?? 0;
          const sinceKey = lastKeyAt > 0 ? perfNow - lastKeyAt : Number.POSITIVE_INFINITY;
          let liveSpeed01 = 0;

          if (matchedRef.current > 0 && sinceKey < 950) {
            const throttleFade = sinceKey <= 300 ? 1 : Math.max(0, 1 - (sinceKey - 300) / 650);
            const recentWpm = (recent.length / 5) * (60 / 1.4);
            const effectiveWpm = Math.max(recentWpm, me.wpm * 0.45) * throttleFade;
            liveSpeed01 = Math.max(0, Math.min(1, effectiveWpm / 100));
          }

          a.update({
            speed01: liveSpeed01,
            gear: Math.max(1, Math.min(6, Math.floor((liveSpeed01 * 100) / 17) + 1)),
            phase: "racing",
            boosting: liveSpeed01 >= BOOST_WPM_THRESHOLD / 100,
          });
        }

        const allDone = list.every((s) => s.finishedAt !== null);
        const ago = me && me.finishedAt !== null ? t - me.finishedAt : -1;
        const settled = me?.dnf === true || ago >= 3200;
        if (mode === "solo") show = show || allDone || settled;
        else show = show || roomRef.current?.phase === "finished" || settled;
      } else {
        lastTickRef.current = t;
        if (!captureMode && a.engineRunning && g !== null) {
          const step = Math.ceil((g - t) / 1000);
          if (step >= 1 && step <= 3 && lastCountRef.current !== String(step)) {
            lastCountRef.current = String(step);
            a.countdownTick(step as 3 | 2 | 1);
          }
        }
      }

      resultsRef.current = show;
      syncView();
      const started = g !== null && t >= g;
      viewRef.current.phase = show ? "finished" : started ? "racing" : "countdown";
      if (show && inputRef.current && document.activeElement === inputRef.current) inputRef.current.blur();

      if (t - hudAtRef.current >= 80) {
        hudAtRef.current = t;
        setHud(buildHud({ now: t, seats: list, goAt: g, dnfAt: dnfAtRef.current, total, showResults: show }));
      }
    };

    tickRef.current = tick;
    tick();
    const timer = window.setInterval(tick, 50);
    return () => window.clearInterval(timer);
  }, [captureMode, completeSeat, finishPlayer, mode, now, playerToken, roomCode, syncView, text, total]);

  // ── capture harness ───────────────────────────────────────────────────────
  const audioDebug = useMemo(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("audioDebug"),
    [],
  );
  useEffect(() => {
    if (!audioDebug) return;
    window.__srAudio = audio();
    return () => {
      delete window.__srAudio;
    };
  }, [audioDebug]);

  useEffect(() => {
    if (!captureMode) return;
    window.__srCapture = {
      ready: true,
      step(ms: number) {
        clockRef.current.offset += ms;
        tickRef.current();
      },
      info: () => rendererRef.current?.debugInfo() ?? null,
    };
    return () => {
      delete window.__srCapture;
    };
  }, [captureMode]);

  // ── focus and shortcuts ───────────────────────────────────────────────────
  useEffect(() => {
    if (hud.phase === "racing" && !focusedOnceRef.current) {
      focusedOnceRef.current = true;
      if (seatsRef.current[0]?.finishedAt === null) inputRef.current?.focus({ preventScroll: true });
    }
    if (hud.phase === "finished") inputRef.current?.blur();
  }, [hud.phase]);

  const toggleFull = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch {
      // fullscreen can be refused; the race still works
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const cycleCamera = useCallback(() => {
    setCameraMode((prev) => {
      const order: CameraMode[] = ["chase", "close", "hood", "far"];
      const next = order[(order.indexOf(prev) + 1) % order.length];
      writeFlag("sr:camera", next !== "chase");
      return next;
    });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) callbacksRef.current.onLeave();
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.activeElement === inputRef.current) return;
      const k = event.key.toLowerCase();
      if (k === "m") toggleMusic();
      else if (k === "n") toggleSfx();
      else if (k === "t") skipTrack();
      else if (k === "c") cycleCamera();
      else if (k === "f") void toggleFull();
      else if (event.key === "\\") {
        setFocusMode((prev) => {
          writeFlag("sr:focus", !prev);
          return !prev;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cycleCamera, skipTrack, toggleFull, toggleMusic, toggleSfx]);

  const focusInput = useCallback(() => {
    const me = seatsRef.current[0];
    if (!me || me.finishedAt !== null) return;
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  /** Strict typing: a wrong key is rejected outright and the car stays put. */
  const processKey = useCallback(
    (rawKey: string) => {
      const g = goAtRef.current;
      const t = now();
      if (!g || t < g) return;
      const me = seatsRef.current[0];
      if (!me || me.finishedAt !== null) return;
      const key = rawKey === "Spacebar" ? " " : rawKey;
      const a = audio();
      a.unlock();

      if (key === "Backspace" || key === "Delete") {
        const value = typedRef.current;
        if (value.length === 0) return;
        const next = value.slice(0, -1);
        typedRef.current = next;
        matchedRef.current = prefixMatch(next, text);
        keysRef.current.total += 1;
        setTyped(next);
      } else if (key.length === 1) {
        const expected = text[typedRef.current.length];
        if (expected === undefined) return;
        if (key === expected) {
          const next = typedRef.current + expected;
          typedRef.current = next;
          matchedRef.current = prefixMatch(next, text);
          keysRef.current.correct += 1;
          keysRef.current.total += 1;
          setTyped(next);
          const keyPerf = performance.now();
          viewRef.current.playerKeyAt = keyPerf;
          recentKeysRef.current.push(keyPerf);
          a.keystroke();
          if (matchedRef.current >= total) {
            me.progress = matchedRef.current;
            me.wpm = wpmFrom(matchedRef.current, Math.max(1, t - g));
            me.accuracy = accuracyPct(keysRef.current.correct, keysRef.current.total);
            syncView();
            finishPlayer(t);
            return;
          }
        } else {
          keysRef.current.total += 1;
          viewRef.current.playerTypoAt = performance.now();
          setFlashError((n) => n + 1);
          setBlockedChar(key);
          window.setTimeout(() => setBlockedChar(null), 520);
          a.typo();
        }
      } else {
        return;
      }

      me.progress = matchedRef.current;
      me.wpm = wpmFrom(matchedRef.current, Math.max(1, t - g));
      me.accuracy = accuracyPct(keysRef.current.correct, keysRef.current.total);
      syncView();
    },
    [finishPlayer, now, syncView, text, total],
  );

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const key = event.key;
    if (key === "Backspace" || key === "Delete" || key.length === 1 || key === "Spacebar") {
      event.preventDefault();
      processKey(key);
    }
  };

  // Window level fallback so typing survives a stray click or a blurred field.
  useEffect(() => {
    const onWindowKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.activeElement === inputRef.current) return;
      const key = event.key === "Spacebar" ? " " : event.key;
      if (key === "Backspace" || key === "Delete" || key.length === 1) {
        event.preventDefault();
        inputRef.current?.focus({ preventScroll: true });
        processKey(key);
      }
    };
    window.addEventListener("keydown", onWindowKey, true);
    return () => window.removeEventListener("keydown", onWindowKey, true);
  }, [processKey]);

  const syncFromInput = (value: string) => {
    const matched = prefixMatch(value.slice(0, total), text);
    if (value.length !== matched) {
      const trimmed = value.slice(0, matched);
      typedRef.current = trimmed;
      if (trimmed !== typed) setTyped(trimmed);
    } else if (value !== typedRef.current) {
      typedRef.current = value;
      setTyped(value);
    }
    matchedRef.current = matched;
  };

  const boosting = hud.phase === "racing" && !hud.playerDone && hud.playerWpm >= BOOST_WPM_THRESHOLD;

  // ── text tokens ───────────────────────────────────────────────────────────
  const tokens = useMemo<Token[]>(() => {
    const out: Token[] = [];
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      out.push({ start, end, text: m[0], spaceIndex: text[end] === " " ? end : null });
    }
    return out;
  }, [text]);

  const matched = useMemo(() => prefixMatch(typed, text), [typed, text]);
  const caretPos = hud.playerDone ? -1 : typed.length;
  let currentToken = 0;
  for (let i = 0; i < tokens.length; i += 1) if (tokens[i].start <= typed.length) currentToken = i;

  useEffect(() => {
    const boxEl = textBoxRef.current;
    const el = tokenElRef.current;
    if (!boxEl || !el) return;
    boxEl.scrollTop = Math.max(0, el.offsetTop - boxEl.clientHeight * 0.3);
  }, [typed.length, currentToken, hud.phase]);

  const remaining = hud.goAt !== null ? hud.goAt - hud.now : null;
  let countLabel: string | null = null;
  let countHint = "";
  if (hud.phase === "countdown") {
    if (remaining === null || remaining > 3000) {
      countLabel = "GET READY";
      countHint = "HANDS ON THE WHEEL";
    } else {
      countLabel = String(Math.max(1, Math.min(3, Math.ceil(remaining / 1000))));
      countHint = "WHEN THE LIGHTS GO OUT";
    }
  } else if (hud.phase === "racing" && remaining !== null && remaining > -900) {
    countLabel = "GO!";
    countHint = "TYPE TO DRIVE";
  }

  const canType = hud.phase === "racing" && !hud.playerDone;
  const accentFor = (carId: CarId, colorIndex: number) => getCarColor(carId, colorIndex).accent;
  const speedKmh = Math.round(Math.min(336, hud.playerWpm * ((METERS_PER_CHAR * 5 * 3.6) / 60)));
  const gear = Math.max(1, Math.min(6, Math.floor(hud.playerWpm / 17) + 1));
  const biomeLabel = BIOMES[activeBiome].label;
  const lengthLabel = tier === "rookie" ? "Short" : tier === "street" ? "Medium" : "Long";
  const modeLabel =
    mode === "solo"
      ? `${biomeLabel} · ${lengthLabel}`
      : `${biomeLabel}${roomCode ? ` · ${roomCode}` : ""}`;
  const dnfSeconds = hud.dnfInMs !== null ? Math.ceil(hud.dnfInMs / 1000) : null;
  const dnfUrgent = dnfSeconds !== null && dnfSeconds <= 10;
  const statusLine = hud.phase === "finished" ? "Race finished" : canType ? (focused ? "Typing active" : "Click to focus") : "Get ready";

  return (
    <div
      className="relative flex h-dvh w-full select-none flex-col overflow-hidden bg-[#06070c] text-white"
      onPointerDown={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("button, a, input")) return;
        audio().unlock();
        audio().startEngine();
        if (musicOnRef.current) audio().startMusic();
        focusInput();
      }}
    >
      <RaceScene
        racers={visualRacers}
        getViewState={getViewState}
        raceDistance={total * METERS_PER_CHAR}
        cameraMode={cameraMode}
        biome={activeBiome}
        instantFollow={captureMode}
        onRenderer={(handle) => {
          rendererRef.current = handle;
        }}
        onReady={() => setSceneReady(true)}
      />

      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(6,7,12,0.7)_0%,rgba(6,7,12,0.1)_18%,rgba(6,7,12,0)_44%,rgba(6,7,12,0.08)_76%,rgba(6,7,12,0.58)_100%)]" />
      <div className="boost-edge" data-active={boosting} />
      {flashError > 0 ? (
        <div key={flashError} className="pointer-events-none absolute inset-0 animate-fade bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(255,40,70,0.3)_100%)]" />
      ) : null}

      <div className="pointer-events-none relative z-10 flex min-h-0 flex-1 flex-col gap-1.5 p-2.5 sm:p-4">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="pointer-events-auto flex items-center gap-3">
            <Logo size="sm" />
            <span className="hidden text-xs font-medium text-white/70 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] lg:inline-block">
              {modeLabel}
            </span>
          </div>

          <div className="order-3 w-full md:order-2 md:mx-auto md:w-auto md:max-w-xl md:flex-1">
            <ProgressRail standings={hud.standings} accentFor={accentFor} />
          </div>

          <div className="pointer-events-auto relative order-2 ml-auto flex items-center gap-1.5 sm:gap-2 md:order-3">
            <div className="hidden text-right lg:block">
              <p className="text-[10px] font-medium text-white/55">Pos</p>
              <p className="font-mono text-xl font-bold leading-none text-white tabular-nums">
                {hud.playerPlace}
                <span className="ml-0.5 text-xs text-white/45">/{hud.standings.length}</span>
              </p>
            </div>
            <div className="rounded-xl border border-white/12 bg-black/55 px-3 py-1.5 text-right backdrop-blur-md">
              <p className="text-[10px] font-medium text-white/55">Time</p>
              <p className="font-mono text-xl font-bold leading-none tabular-nums text-ice sm:text-2xl">{formatRaceTime(hud.elapsedMs)}</p>
            </div>
            <IconToggle label={`Camera: ${CAMERA_LABELS[cameraMode]} (C)`} active onClick={cycleCamera} wide>
              <span className="text-[11px] font-semibold">{CAMERA_LABELS[cameraMode]}</span>
            </IconToggle>
            <IconToggle
              label={`Next track (${trackName}) (T)`}
              active={false}
              onClick={skipTrack}
            >
              <SkipTrackIcon />
            </IconToggle>
            <IconToggle
              label={musicOn ? `Mute music (${trackName}) (M)` : `Play music (${trackName}) (M)`}
              active={musicOn}
              onClick={toggleMusic}
            >
              {musicOn ? <Note /> : <NoteMuted />}
            </IconToggle>
            <IconToggle
              label="Race settings"
              active={settingsOpen}
              onClick={() => setSettingsOpen((prev) => !prev)}
            >
              <GearIcon />
            </IconToggle>
            <button
              type="button"
              onClick={() => callbacksRef.current.onLeave()}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-black/55 text-white/75 backdrop-blur-md transition hover:border-heat/60 hover:text-white sm:h-10 sm:w-auto sm:px-3.5"
              aria-label="Leave race"
            >
              <span className="hidden text-xs font-semibold sm:inline">Exit</span>
              <svg viewBox="0 0 24 24" className="h-4 w-4 sm:ml-1.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
            </button>

            {settingsOpen ? (
              <div
                onClick={(e) => e.stopPropagation()}
                className="panel-solid animate-pop absolute right-0 top-12 z-40 w-72 rounded-2xl border border-white/14 p-4 shadow-[0_24px_70px_-16px_rgba(0,0,0,0.92)]"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <p className="font-display text-sm font-semibold text-white">Race Settings</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      focusInput();
                    }}
                    className="text-xs font-medium text-white/55 hover:text-white"
                  >
                    Close
                  </button>
                </div>

                {/* Active Track & Audio controls */}
                <div className="mt-3 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium text-white/45">Now playing</p>
                    <p className="truncate text-xs font-semibold text-white">{trackName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={skipTrack}
                    className="rounded-lg border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white/85 transition hover:border-ice/50 hover:text-white"
                  >
                    Next
                  </button>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={toggleSfx}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                      sfxOn ? "border-heat/60 bg-heat/15 text-white" : "border-white/10 bg-black/40 text-white/45"
                    }`}
                  >
                    {sfxOn ? <SoundOn /> : <SoundOff />}
                    <span>SFX</span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleMusic}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                      musicOn ? "border-heat/60 bg-heat/15 text-white" : "border-white/10 bg-black/40 text-white/45"
                    }`}
                  >
                    {musicOn ? <Note /> : <NoteMuted />}
                    <span>Music</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleFull()}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                      isFull ? "border-ice/60 bg-ice/15 text-white" : "border-white/10 bg-black/40 text-white/45"
                    }`}
                  >
                    <Expand />
                    <span>Full</span>
                  </button>
                </div>

                {mode === "solo" && onSoloSettingsChange ? (
                  <div className="mt-3.5 space-y-3 border-t border-white/10 pt-3">
                    <div>
                      <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/45">AI Opponent Pace</p>
                      <div className="mt-1.5 grid grid-cols-5 gap-1 rounded-xl border border-white/10 bg-black/40 p-1">
                        {(["adaptive", ...DIFFICULTY_ORDER] as SoloPaceMode[]).map((opt) => {
                          const active = soloPaceMode === opt;
                          const short = opt === "adaptive" ? "Auto" : opt === "contender" ? "Med" : DIFFICULTIES[opt].label.slice(0, 4);
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => {
                                onSoloSettingsChange(opt, soloRivalCount);
                                setSettingsOpen(false);
                              }}
                              className={`rounded-lg py-1.5 text-[9px] font-bold uppercase tracking-[0.06em] transition ${
                                active ? "bg-heat text-black" : "text-white/55 hover:bg-white/10 hover:text-white"
                              }`}
                            >
                              {short}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/45">Opponents</p>
                      <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-black/40 p-1">
                        {RIVAL_COUNTS.map((cnt) => {
                          const active = soloRivalCount === cnt;
                          return (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => {
                                onSoloSettingsChange(soloPaceMode, cnt);
                                setSettingsOpen(false);
                              }}
                              className={`rounded-lg py-1.5 text-[10px] font-bold uppercase tracking-[0.1em] transition ${
                                active ? "bg-ice text-black" : "text-white/55 hover:bg-white/10 hover:text-white"
                              }`}
                            >
                              {cnt === 1 ? "1v1 Duel" : "3 Rivals"}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {onRaceAgain ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          onRaceAgain();
                        }}
                        className="btn btn-ghost btn-sm btn-block"
                      >
                        New Quote & Restart
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </header>

        <div className={`relative min-h-0 flex-1 ${focusMode ? "hidden xl:block" : ""}`}>
          <aside className="absolute left-0 top-1 w-[142px] space-y-1 sm:w-52">
            {hud.standings.map((s) => (
              <div
                key={s.id}
                className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 backdrop-blur-md sm:px-2.5 sm:py-2 ${
                  s.isPlayer ? "border-heat/55 bg-heat/12 shadow-[0_0_28px_-10px_rgba(255,45,122,0.75)]" : "border-white/8 bg-black/35"
                }`}
              >
                <span className="w-4 text-center font-brand text-lg font-bold leading-none text-white/80 sm:text-xl">{s.place}</span>
                <span
                  className="h-6 w-1 shrink-0 rounded-full sm:h-7"
                  style={{ backgroundColor: accentFor(s.carId, s.colorIndex), boxShadow: `0 0 10px ${accentFor(s.carId, s.colorIndex)}` }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-semibold leading-tight text-white/90 sm:text-[13px]">
                    {s.name}
                    {s.isPlayer ? <span className="ml-1 text-[8px] uppercase tracking-[0.16em] text-heat">you</span> : null}
                  </span>
                  <span className="block text-[9px] uppercase tracking-[0.12em] text-white/40">
                    {s.done ? (s.dnf ? "DNF" : `FIN ${s.finishTimeMs !== null ? formatRaceTime(s.finishTimeMs) : ""}`) : `${Math.round(s.progress * 100)}%`}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-brand text-base font-bold leading-none tabular-nums text-white sm:text-lg">{s.wpm}</span>
                  <span className="block text-[8px] font-semibold uppercase tracking-[0.14em] text-white/35">wpm</span>
                </span>
              </div>
            ))}
          </aside>

          <div className="absolute bottom-1 left-0 hidden sm:block">
            <RaceMinimap
              racers={visualRacers}
              getViewState={getViewState}
              raceDistance={total * METERS_PER_CHAR}
            />
          </div>

          <div className="absolute bottom-1 right-0 hidden lg:block">
            <Speedometer speed={speedKmh} max={336} gear={gear} wpm={hud.playerWpm} boosting={boosting} />
          </div>
        </div>

        {dnfSeconds !== null && hud.phase === "racing" ? (
          <div className="pointer-events-none relative z-10 mx-auto w-full max-w-2xl">
            <div
              className={`flex items-center justify-center gap-2.5 rounded-full border px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.2em] backdrop-blur-md ${
                dnfUrgent ? "border-heat/70 bg-heat/20 text-heat" : "border-gold/50 bg-black/50 text-gold"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${dnfUrgent ? "bg-heat pulse-dot" : "bg-gold"}`} />
              Final call. The leaderboard closes in {dnfSeconds}s{dnfUrgent ? ". Fix that mistake." : ""}
            </div>
          </div>
        ) : null}

        <div className="pointer-events-auto relative z-10 mx-auto w-full max-w-3xl">
          <div
            onPointerDown={(event) => {
              if (event.pointerType === "mouse") event.preventDefault();
              audio().unlock();
              audio().startEngine();
              if (musicOnRef.current) audio().startMusic();
              focusInput();
            }}
            className={`relative overflow-hidden rounded-2xl border bg-[#060913]/95 px-4 pb-3.5 pt-2.5 shadow-[0_24px_64px_rgba(0,0,0,0.9)] backdrop-blur-xl transition-all duration-200 sm:px-6 sm:pb-4 sm:pt-3 ${
              canType
                ? blockedChar
                  ? "border-rose-500/85 shadow-[0_0_44px_-12px_rgba(255,40,70,0.85)]"
                  : focused
                    ? "border-white/22"
                    : "border-ice/50"
                : "border-white/14"
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-xs font-medium text-white/70">
                <span className={`h-2 w-2 rounded-full ${canType ? (focused ? "bg-[#34f5c5]" : "bg-ice") : "bg-white/30"}`} />
                <span>{statusLine}</span>
                {blockedChar ? (
                  <span className="ml-1 font-semibold text-rose-400">Wrong key ({blockedChar})</span>
                ) : null}
              </span>
              <span className="flex items-center gap-3 font-mono text-xs font-medium text-white/70 tabular-nums">
                <span className="lg:hidden">{speedKmh} km/h</span>
                <span>
                  <strong className="text-sm font-bold text-white">{hud.playerWpm}</strong> WPM
                </span>
                <span>
                  <strong className="text-sm font-bold text-white">{hud.playerAccuracy}%</strong> ACC
                </span>
              </span>
            </div>

            <div
              ref={textBoxRef}
              className="hud-scroll font-typing relative overflow-hidden pr-1 text-[1.14rem] font-semibold leading-[1.72] tracking-[0.01em] text-slate-100 sm:text-[1.32rem]"
              style={{ maxHeight: focusMode ? "3.55em" : "5.35em" }}
              aria-hidden="true"
            >
              {tokens.map((tok, ti) => (
                <span key={tok.start}>
                  <span
                    ref={(el) => {
                      if (ti === currentToken && el) tokenElRef.current = el;
                    }}
                    className="inline-block whitespace-nowrap align-baseline"
                  >
                    {Array.from(tok.text).map((ch, k) => {
                      const idx = tok.start + k;
                      const wrong = idx >= matched && idx < typed.length;
                      const isNext = idx === typed.length && canType;
                      return (
                        <span key={idx}>
                          {caretPos === idx ? <span className="caret" aria-hidden="true" /> : null}
                          <span
                            className={
                              idx < matched
                                ? "text-[#34f5c5]"
                                : wrong
                                  ? "rounded-[4px] bg-rose-500/45 px-[1px] text-rose-100 ring-1 ring-rose-400"
                                  : isNext && blockedChar
                                    ? "rounded-[4px] bg-rose-500/45 px-[1px] text-rose-100 ring-1 ring-rose-400"
                                    : isNext
                                      ? "rounded-[4px] bg-[#ff2e5b]/35 px-[1px] text-white ring-1 ring-[#ff2e5b]/80"
                                      : "text-slate-100/92"
                            }
                          >
                            {ch}
                          </span>
                        </span>
                      );
                    })}
                    {caretPos === tok.end ? <span className="caret" aria-hidden="true" /> : null}
                  </span>
                  {tok.spaceIndex !== null ? (
                    <span
                      className={
                        tok.spaceIndex >= matched && tok.spaceIndex < typed.length
                          ? "rounded-sm bg-rose-500/50"
                          : tok.spaceIndex === typed.length && canType
                            ? "rounded-[3px] bg-[#ff2e5b]/35 ring-1 ring-[#ff2e5b]/80"
                            : undefined
                      }
                    >
                      {" "}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>

            <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#ff2e5b] via-[#ff6b2b] to-[#22d3ee] transition-[width] duration-150 ease-out"
                style={{ width: `${Math.max(0, Math.min(100, (matched / Math.max(1, total)) * 100))}%` }}
              />
            </div>

            <input
              ref={inputRef}
              value={typed}
              onChange={(event) => syncFromInput(event.target.value)}
              onKeyDown={handleKeyDown}
              readOnly={!canType}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onPaste={(event) => event.preventDefault()}
              onDrop={(event) => event.preventDefault()}
              aria-label="Type the race text shown above"
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
              enterKeyHint="done"
              maxLength={total}
              className="pointer-events-none absolute left-1/2 top-1/2 h-px w-px -translate-x-1/2 opacity-0"
              style={{ fontSize: "16px" }}
            />
          </div>
          <p className="mt-1.5 hidden text-center text-[11px] font-medium text-white/45 sm:block">
            C camera · F fullscreen · M music · T next track · N sound
          </p>
        </div>
      </div>

      {countLabel ? (
        <div className="pointer-events-none absolute inset-x-0 top-[16%] z-20 flex flex-col items-center">
          <div key={countLabel} className="animate-count text-center">
            <p
              className={`font-brand font-bold uppercase leading-[0.82] ${
                countLabel === "GO!"
                  ? "text-heat text-glow-heat text-8xl sm:text-[11rem]"
                  : countLabel === "GET READY"
                    ? "text-4xl tracking-[0.06em] text-white sm:text-6xl"
                    : "text-white text-8xl sm:text-[11rem]"
              }`}
            >
              {countLabel}
            </p>
          </div>
          <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.34em] text-white/60 sm:text-xs">{countHint}</p>
        </div>
      ) : null}

      {!sceneReady && hud.phase === "countdown" && !captureMode ? (
        <div className="pointer-events-none absolute inset-x-0 top-[52%] z-20 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/55 px-4 py-1.5 text-[9px] font-semibold uppercase tracking-[0.24em] text-white/60 backdrop-blur">
            <span className="inline-block h-3 w-3 animate-spin-slow rounded-full border border-ice/70 border-t-transparent" />
            Warming up the tyres
          </span>
        </div>
      ) : null}

      {hud.showResults ? (
        <ResultsPanel
          hud={hud}
          mode={mode}
          tier={tier}
          isHost={isHost}
          roomPhase={room?.phase}
          rematchPending={rematchPending}
          newlyUnlockedCars={newlyUnlockedCars}
          updatedNearbyAvg={updatedNearbyAvg}
          onRaceAgain={() => callbacksRef.current.onRaceAgain?.()}
          onRematch={() => callbacksRef.current.onRematch?.()}
          onLeave={() => callbacksRef.current.onLeave()}
          accentFor={accentFor}
        />
      ) : null}
    </div>
  );
}

// ── bits ────────────────────────────────────────────────────────────────────
function IconToggle({
  label,
  active,
  onClick,
  wide,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`flex h-9 items-center justify-center rounded-xl border backdrop-blur-md transition ${
        wide ? "px-2.5" : "w-9"
      } ${active ? "border-ice/45 bg-ice/10 text-ice" : "border-white/10 bg-black/45 text-white/45 hover:text-white"}`}
    >
      {children}
    </button>
  );
}

function SoundOn() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9v6h3.5L13 19V5L7.5 9H4z" />
      <path d="M16.5 8.5a5 5 0 010 7" />
      <path d="M19 6a8.5 8.5 0 010 12" />
    </svg>
  );
}

function SoundOff() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9v6h3.5L13 19V5L7.5 9H4z" />
      <path d="M17 9l4 6M21 9l-4 6" />
    </svg>
  );
}

function Note() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 18V6l10-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </svg>
  );
}

function NoteMuted() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 18V9.5M9 6l10-2v9.5" />
      <circle cx="6.5" cy="18" r="2.5" />
      <path d="M14.3 15.1a2.5 2.5 0 003.9 2.7" />
      <path d="M3 3l18 18" />
    </svg>
  );
}

function SkipTrackIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="5 5 15 12 5 19 5 5" />
      <line x1="19" y1="5" x2="19" y2="19" />
    </svg>
  );
}

function Expand() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5" />
    </svg>
  );
}

function ProgressRail({ standings, accentFor }: { standings: Standing[]; accentFor: (carId: CarId, colorIndex: number) => string }) {
  return (
    <div className="rounded-xl border border-white/8 bg-black/35 px-3 py-1.5 backdrop-blur-md">
      <div className="mb-1 flex items-center justify-between text-[8px] font-semibold uppercase tracking-[0.2em] text-white/35">
        <span>Grid</span>
        <span>Finish</span>
      </div>
      <div className="relative h-4">
        <div className="absolute left-0 right-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-white/10" />
        <div className="absolute right-0 top-1/2 h-3 w-3 -translate-y-1/2 translate-x-1/3 rounded-[2px] bg-[conic-gradient(#fff_90deg,#0b0d12_90deg_180deg,#fff_180deg_270deg,#0b0d12_270deg)] shadow-[0_0_10px_rgba(255,255,255,0.45)]" />
        {standings.map((s) => {
          const color = accentFor(s.carId, s.colorIndex);
          return (
            <span
              key={s.id}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[left] duration-200 ease-out"
              style={{
                left: `${Math.max(1, Math.min(99, s.progress * 100))}%`,
                width: s.isPlayer ? 12 : 8,
                height: s.isPlayer ? 12 : 8,
                backgroundColor: color,
                boxShadow: `0 0 12px ${color}, 0 0 0 ${s.isPlayer ? 2 : 0}px rgba(255,255,255,0.55)`,
              }}
              title={s.name}
            />
          );
        })}
      </div>
    </div>
  );
}

function Speedometer({ speed, max, gear, wpm, boosting }: { speed: number; max: number; gear: number; wpm: number; boosting: boolean }) {
  const cx = 120;
  const cy = 118;
  const r = 92;
  const t = Math.max(0, Math.min(1, speed / Math.max(1, max)));
  const angle = Math.PI - t * Math.PI;
  const pt = (a: number, radius: number) => [cx + Math.cos(a) * radius, cy - Math.sin(a) * radius] as const;
  const [nx, ny] = pt(angle, r * 0.78);
  const arc = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const a = Math.PI - (i / 10) * Math.PI;
    const p1 = pt(a, r - 9);
    const p2 = pt(a, i % 5 === 0 ? r - 21 : r - 15);
    return (
      <line
        key={i}
        x1={p1[0]}
        y1={p1[1]}
        x2={p2[0]}
        y2={p2[1]}
        stroke={i >= 8 ? "#ff2d7a" : "rgba(255,255,255,0.45)"}
        strokeWidth={i % 5 === 0 ? 2.2 : 1.2}
        strokeLinecap="round"
      />
    );
  });
  return (
    <div className="pointer-events-none relative w-[248px]">
      <div className="panel rounded-2xl px-4 pb-3 pt-2">
        <svg viewBox="0 0 240 136" className="w-full overflow-visible" aria-hidden="true">
          <path d={arc} fill="none" stroke="rgba(255,255,255,0.13)" strokeWidth="8" strokeLinecap="round" />
          <path
            d={arc}
            fill="none"
            stroke="url(#srSpeed)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${Math.PI * r}`}
            strokeDashoffset={`${Math.PI * r * (1 - t)}`}
            style={{ transition: "stroke-dashoffset 0.3s ease-out" }}
          />
          {ticks}
          <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#ff2d7a" strokeWidth="3" strokeLinecap="round" />
          <circle cx={cx} cy={cy} r="6" fill="#0b0d12" stroke="#ff2d7a" strokeWidth="2.5" />
          <defs>
            <linearGradient id="srSpeed" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#22e5ff" />
              <stop offset="0.6" stopColor="#ffe14d" />
              <stop offset="1" stopColor="#ff2d7a" />
            </linearGradient>
          </defs>
        </svg>
        <div className="-mt-8 flex items-end justify-between px-3 pb-1">
          <div>
            <p className="font-brand text-[3.1rem] font-bold leading-none tabular-nums text-white">{speed}</p>
            <p className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.26em] text-white/45">km/h</p>
          </div>
          <div className="text-right">
            <p className="font-brand text-3xl font-bold leading-none text-ice">{String(gear).padStart(2, "0")}</p>
            <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/40">gear</p>
            <p className={`mt-1.5 text-[10px] font-bold uppercase tracking-[0.14em] ${boosting ? "text-heat" : "text-white/60"}`}>
              {boosting ? "redline" : `${wpm} wpm`}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ResultsPanel({
  hud,
  mode,
  tier,
  isHost,
  roomPhase,
  rematchPending,
  newlyUnlockedCars,
  updatedNearbyAvg,
  onRaceAgain,
  onRematch,
  onLeave,
  accentFor,
}: {
  hud: HudSnapshot;
  mode: "solo" | "multiplayer";
  tier: Tier;
  isHost: boolean;
  roomPhase?: RoomPhase;
  rematchPending: boolean;
  newlyUnlockedCars: CarId[];
  updatedNearbyAvg: number | null;
  onRaceAgain: () => void;
  onRematch: () => void | Promise<void>;
  onLeave: () => void;
  accentFor: (carId: CarId, colorIndex: number) => string;
}) {
  const place = hud.playerPlace;
  const dnf = hud.playerDnf;
  const title = dnf
    ? "Time expired"
    : place === 1
      ? "First place."
      : place === 2
        ? "Close second."
        : place === 3
          ? "Third place."
          : "Race finished.";
  const canRematch = isHost && roomPhase === "finished" && !rematchPending;

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-[#04050b]/85 p-3 backdrop-blur-md sm:p-6">
      <div className="panel-solid animate-pop my-auto w-full max-w-2xl rounded-3xl p-5 shadow-[0_40px_120px_-20px_rgba(255,46,91,0.32)] sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="kicker text-heat">
              {dnf ? "Did not finish" : "Race complete"} · {tier === "rookie" ? "Short" : tier === "street" ? "Medium" : "Long"}
            </p>
            <h2 className="mt-1.5 font-display text-3xl font-bold leading-tight tracking-[-0.03em] text-white sm:text-4xl">{title}</h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-white/60">
              {dnf
                ? "The timer ran out before you crossed the line. Jump into a fresh run."
                : place === 1
                  ? "Clean typing from start to finish."
                  : "Tight finish. Run it back and take the lead."}
            </p>
          </div>
          <div className={`rounded-2xl border px-4 py-3 text-center ${dnf ? "border-white/12 bg-white/[0.03]" : "border-heat/40 bg-heat/10"}`}>
            <p className={`font-display text-4xl font-bold leading-none ${dnf ? "text-white/50" : "text-heat"}`}>{dnf ? "DNF" : place}</p>
            <p className="mt-1 text-[11px] font-medium text-white/60">
              {dnf ? "no finish" : `${ordinal(place)} of ${hud.standings.length}`}
            </p>
          </div>
        </div>

        {newlyUnlockedCars.length > 0 ? (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-gold/50 bg-gold/10 px-4 py-3">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-gold">New machine unlocked</p>
              <p className="mt-0.5 font-brand text-lg font-bold text-white">
                {newlyUnlockedCars.map((id) => `${CARS_BY_ID[id].brand} ${CARS_BY_ID[id].name}`).join(", ")}
              </p>
            </div>
            <span className="rounded-full border border-gold/40 bg-black/40 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-gold">
              Unlocked in garage
            </span>
          </div>
        ) : null}

        <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: "Speed", value: `${hud.playerWpm}`, unit: "wpm" },
            { label: "Accuracy", value: `${hud.playerAccuracy}`, unit: "%" },
            { label: "Race time", value: formatRaceTime(hud.elapsedMs), unit: "" },
            { label: "Position", value: dnf ? "DNF" : `P${place}`, unit: dnf ? "" : `/ ${hud.standings.length}` },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-3">
              <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/40">{stat.label}</p>
              <p className="mt-1 font-brand text-3xl font-bold leading-none text-white">
                {stat.value}
                {stat.unit ? <span className="ml-1 text-xs font-semibold tracking-normal text-white/45">{stat.unit}</span> : null}
              </p>
            </div>
          ))}
        </div>

        {mode === "solo" && updatedNearbyAvg !== null && updatedNearbyAvg > 0 ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ice/25 bg-ice/[0.06] px-3.5 py-2 text-xs">
            <span className="font-semibold text-white/75">
              Nearby average speed: <strong className="text-ice">{updatedNearbyAvg} WPM</strong>
            </span>
            <span className="text-[11px] text-white/55">
              Next race rivals will adapt to ~{resolveAdaptivePace(updatedNearbyAvg).targetWpm} WPM
            </span>
          </div>
        ) : null}

        <div className="mt-5 space-y-1.5">
          {hud.standings.map((s) => (
            <div key={s.id} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${s.isPlayer ? "border-heat/45 bg-heat/10" : "border-white/7 bg-white/[0.025]"}`}>
              <span className="w-7 text-center font-brand text-2xl font-bold leading-none text-white/80">{s.dnf ? "–" : s.place}</span>
              <span className="h-7 w-1 rounded-full" style={{ backgroundColor: accentFor(s.carId, s.colorIndex), boxShadow: `0 0 10px ${accentFor(s.carId, s.colorIndex)}` }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white">
                  {s.name}
                  {s.isPlayer ? <span className="ml-1.5 text-[9px] uppercase tracking-[0.16em] text-heat">you</span> : null}
                </span>
                <span className="text-[10px] uppercase tracking-[0.14em] text-white/40">
                  {s.done ? (s.dnf ? "Failed to finish" : "Finished") : `Racing, ${Math.round(s.progress * 100)}%`}
                </span>
              </span>
              <span className="hidden text-right sm:block">
                <span className="block font-brand text-xl font-bold leading-none text-white">{s.wpm}</span>
                <span className="text-[8px] uppercase tracking-[0.16em] text-white/35">wpm</span>
              </span>
              <span className="w-16 text-right">
                <span className="block font-mono text-xs font-semibold text-white/80">
                  {s.done && !s.dnf && s.finishTimeMs !== null ? formatRaceTime(s.finishTimeMs) : s.dnf ? "dnf" : "no time"}
                </span>
                <span className="text-[8px] uppercase tracking-[0.16em] text-white/35">{s.accuracy}% acc</span>
              </span>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          {mode === "solo" ? (
            <>
              <button type="button" className="btn btn-heat btn-lg btn-block sm:flex-1" onClick={onRaceAgain}>
                Race again
              </button>
              <button type="button" className="btn btn-ghost btn-lg btn-block sm:w-44" onClick={onLeave}>
                Garage
              </button>
            </>
          ) : (
            <>
              {isHost ? (
                <button type="button" className="btn btn-heat btn-lg btn-block sm:flex-1" onClick={() => void onRematch()} disabled={!canRematch}>
                  {rematchPending ? "Arming the lights" : "Rematch"}
                </button>
              ) : (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] px-4 py-4 text-center text-[10px] font-semibold uppercase tracking-[0.2em] text-white/55">
                  {roomPhase === "finished" ? "Waiting on the host for a rematch" : "Waiting for the rest of the grid"}
                </div>
              )}
              <button type="button" className="btn btn-ghost btn-lg btn-block sm:w-40" onClick={onLeave}>
                Leave
              </button>
            </>
          )}
        </div>
        <p className="mt-3 text-center text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">
          {mode === "solo" ? "Every run is written to the permanent leaderboard." : "Stalled racers are marked DNF by the stewards, then the board locks."}
        </p>
      </div>
    </div>
  );
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

// ── solo wrapper ────────────────────────────────────────────────────────────
export function SoloRace({
  seats,
  tier,
  difficulty,
  adaptive = true,
  rivalCount = 3,
  text,
  textId,
}: {
  seats: RaceSeatSeed[];
  tier: Tier;
  difficulty: DifficultyId;
  adaptive?: boolean;
  rivalCount?: RivalCount;
  text: string;
  textId: string;
}) {
  const router = useRouter();
  const [run, setRun] = useState(0);
  const [paceMode, setPaceMode] = useState<SoloPaceMode>(adaptive ? "adaptive" : difficulty);
  const [rivals, setRivals] = useState<RivalCount>(rivalCount);
  const [race, setRace] = useState<{
    text: string;
    id: string;
    tier: Tier;
    biome: BiomeId;
    difficulty: DifficultyId;
    seats: RaceSeatSeed[];
  }>({ text, id: textId, tier, biome: "neon_city", difficulty, seats });
  const biomeRef = useRef<BiomeId>("neon_city");

  const buildSoloRun = useCallback(
    (nextPace: SoloPaceMode, nextRivals: RivalCount, excludeId: string | null) => {
      const me = race.seats[0] ?? seats[0];
      if (!me) return;
      const nextText = pickText(undefined, excludeId);
      const nextBiome = pickRandomBiome(biomeRef.current);
      biomeRef.current = nextBiome;
      let nextDiff: DifficultyId;
      let targetWpm: number | null;
      if (nextPace === "adaptive") {
        const stats = readSpeedStats();
        const pace = resolveAdaptivePace(stats.nearbyAvgWpm);
        nextDiff = pace.difficulty;
        targetWpm = pace.targetWpm;
      } else {
        nextDiff = nextPace;
        targetWpm = DIFFICULTIES[nextPace].wpm;
      }
      const bots = buildRivals(nextRivals, nextDiff, me.carId, targetWpm);
      setRace({
        text: nextText.text,
        id: nextText.id,
        tier: nextText.tier,
        biome: nextBiome,
        difficulty: nextDiff,
        seats: [
          me,
          ...bots.map((bot) => ({
            id: bot.id,
            name: bot.name,
            carId: bot.carId,
            colorIndex: bot.colorIndex,
            isBot: true,
            botWpm: bot.botWpm,
            botAccuracy: bot.accuracy,
          })),
        ],
      });
      setRun((v) => v + 1);
    },
    [race.seats, seats],
  );

  // On initial mount, draw a fresh non-repeating quote and random 3D world biome.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.has("capture")) return;
      const saved = readSoloSettings();
      const effectivePace: SoloPaceMode = urlParams.has("adaptive")
        ? adaptive
          ? "adaptive"
          : difficulty
        : saved.paceMode;
      const effectiveRivals: RivalCount = urlParams.has("rivals") ? rivalCount : saved.rivals;
      setPaceMode(effectivePace);
      setRivals(effectiveRivals);
      buildSoloRun(effectivePace, effectiveRivals, null);
    });
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSettingsChange = useCallback(
    (nextPace: SoloPaceMode, nextRivals: RivalCount) => {
      setPaceMode(nextPace);
      setRivals(nextRivals);
      writeSoloSettings({ paceMode: nextPace, rivals: nextRivals });
      buildSoloRun(nextPace, nextRivals, race.id);
    },
    [buildSoloRun, race.id],
  );

  const raceAgain = useCallback(() => {
    buildSoloRun(paceMode, rivals, race.id);
  }, [buildSoloRun, paceMode, race.id, rivals]);

  const leave = useCallback(() => router.push("/"), [router]);

  return (
    <RaceClient
      key={run}
      mode="solo"
      text={race.text}
      tier={race.tier}
      biome={race.biome}
      difficulty={race.difficulty}
      seats={race.seats}
      goAtLocal={null}
      soloPaceMode={paceMode}
      soloRivalCount={rivals}
      onSoloSettingsChange={handleSettingsChange}
      onRaceAgain={raceAgain}
      onLeave={leave}
    />
  );
}

import { CARS, clampColorIndex, isCarId, type CarId } from "./cars";
import {
  identityKey,
  isDifficultyId,
  isRivalCount,
  type DifficultyId,
  type Identity,
  type RivalCount,
} from "./race-core";

/** Last-used racer identity for prefilling forms. */
export type PlayerProfile = { name: string; carId: CarId; colorIndex: number };

export type SoloPaceMode = "adaptive" | DifficultyId;

export type SoloSettings = {
  paceMode: SoloPaceMode;
  rivals: RivalCount;
};

export type PlayerSpeedStats = {
  bestWpm: number;
  recentWpms: number[];
  nearbyAvgWpm: number;
  racesCompleted: number;
};

const PROFILE_KEY = "sr:profile";
const SPEED_STATS_KEY = "sr:speed-stats";
const SOLO_SETTINGS_KEY = "sr:solo-settings";

function storage(kind: "local" | "session"): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readSoloSettings(): SoloSettings {
  const store = storage("local");
  if (!store) return { paceMode: "adaptive", rivals: 3 };
  try {
    const raw = store.getItem(SOLO_SETTINGS_KEY);
    if (!raw) return { paceMode: "adaptive", rivals: 3 };
    const data = JSON.parse(raw) as Partial<SoloSettings>;
    const paceMode: SoloPaceMode =
      data.paceMode === "adaptive" || isDifficultyId(data.paceMode) ? data.paceMode : "adaptive";
    const rivals: RivalCount = isRivalCount(data.rivals) ? data.rivals : 3;
    return { paceMode, rivals };
  } catch {
    return { paceMode: "adaptive", rivals: 3 };
  }
}

export function writeSoloSettings(settings: SoloSettings): void {
  const store = storage("local");
  if (!store) return;
  try {
    store.setItem(SOLO_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function readProfile(): PlayerProfile | null {
  const store = storage("local");
  if (!store) return null;
  try {
    const raw = store.getItem(PROFILE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<PlayerProfile>;
    if (!isCarId(data.carId)) return null;
    const name = typeof data.name === "string" ? data.name.slice(0, 16) : "";
    return { name, carId: data.carId, colorIndex: clampColorIndex(data.carId, Number(data.colorIndex) || 0) };
  } catch {
    return null;
  }
}

export function writeProfile(profile: PlayerProfile): void {
  const store = storage("local");
  if (!store) return;
  try {
    store.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // storage might be full or blocked; this is a nice-to-have
  }
}

function calcAvg(list: number[]): number {
  if (list.length === 0) return 0;
  const sum = list.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / list.length);
}

export function readSpeedStats(): PlayerSpeedStats {
  const store = storage("local");
  if (!store) return { bestWpm: 0, recentWpms: [], nearbyAvgWpm: 0, racesCompleted: 0 };
  try {
    const raw = store.getItem(SPEED_STATS_KEY);
    if (!raw) return { bestWpm: 0, recentWpms: [], nearbyAvgWpm: 0, racesCompleted: 0 };
    const data = JSON.parse(raw) as Partial<PlayerSpeedStats>;
    const recent = Array.isArray(data.recentWpms)
      ? data.recentWpms
          .map((n) => Math.trunc(Number(n)))
          .filter((n) => Number.isFinite(n) && n > 0 && n <= 400)
          .slice(-5)
      : [];
    const bestFromRecent = recent.reduce((m, v) => Math.max(m, v), 0);
    const bestWpm = Math.max(bestFromRecent, Math.trunc(Number(data.bestWpm) || 0));
    const racesCompleted = Math.max(recent.length, Math.trunc(Number(data.racesCompleted) || 0));
    return {
      bestWpm,
      recentWpms: recent,
      nearbyAvgWpm: calcAvg(recent),
      racesCompleted,
    };
  } catch {
    return { bestWpm: 0, recentWpms: [], nearbyAvgWpm: 0, racesCompleted: 0 };
  }
}

export function writeSpeedStats(stats: PlayerSpeedStats): void {
  const store = storage("local");
  if (!store) return;
  try {
    store.setItem(SPEED_STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

/**
 * Record a completed race WPM, updating bestWpm and the rolling 5-race nearby
 * average WPM. Returns the updated stats and any cars newly unlocked by this run.
 */
export function recordCompletedRaceWpm(
  wpm: number,
  dnf = false,
): { stats: PlayerSpeedStats; newlyUnlocked: CarId[] } {
  const prev = readSpeedStats();
  const cleanWpm = Math.max(0, Math.min(400, Math.round(Number(wpm) || 0)));
  if (dnf || cleanWpm <= 0) {
    return { stats: prev, newlyUnlocked: [] };
  }

  const nextRecent = [...prev.recentWpms, cleanWpm].slice(-5);
  const nextBest = Math.max(prev.bestWpm, cleanWpm);
  const nextStats: PlayerSpeedStats = {
    bestWpm: nextBest,
    recentWpms: nextRecent,
    nearbyAvgWpm: calcAvg(nextRecent),
    racesCompleted: prev.racesCompleted + 1,
  };
  writeSpeedStats(nextStats);

  const newlyUnlocked = CARS.filter(
    (car) => car.unlockWpm > prev.bestWpm && car.unlockWpm <= nextBest,
  ).map((car) => car.id);

  return { stats: nextStats, newlyUnlocked };
}

/**
 * Fold server-known personal stats into local stats so signed-in players keep
 * their car unlocks and adaptive pace across sessions.
 */
export function mergeServerSpeedStats(serverBestWpm: number, serverRecentWpms: number[] = []): PlayerSpeedStats {
  const local = readSpeedStats();
  const cleanServerRecent = serverRecentWpms
    .map((n) => Math.trunc(Number(n)))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 400)
    .slice(0, 5)
    .reverse();

  const recent = local.recentWpms.length > 0 ? local.recentWpms : cleanServerRecent;
  const bestWpm = Math.max(
    local.bestWpm,
    Math.trunc(Number(serverBestWpm) || 0),
    recent.reduce((m, v) => Math.max(m, v), 0),
  );
  const merged: PlayerSpeedStats = {
    bestWpm,
    recentWpms: recent,
    nearbyAvgWpm: recent.length > 0 ? calcAvg(recent) : bestWpm > 0 ? bestWpm : 0,
    racesCompleted: Math.max(local.racesCompleted, recent.length),
  };
  writeSpeedStats(merged);
  return merged;
}

/**
 * Every browser tab keeps its own racer identity in sessionStorage. That is
 * what makes two people (or two tabs on one machine) opening the same invite
 * link show up as two independent racers instead of hijacking one seat.
 */
export function readRoomIdentity(code: string): Identity | null {
  const store = storage("session");
  if (!store) return null;
  try {
    const raw = store.getItem(identityKey(code));
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<Identity>;
    if (
      typeof data.playerId !== "string" ||
      typeof data.token !== "string" ||
      typeof data.name !== "string" ||
      !isCarId(data.carId)
    ) {
      return null;
    }
    return {
      playerId: data.playerId,
      token: data.token,
      name: data.name,
      carId: data.carId,
      colorIndex: clampColorIndex(data.carId, Number(data.colorIndex) || 0),
    };
  } catch {
    return null;
  }
}

export function saveRoomIdentityFor(code: string, identity: Identity): void {
  const store = storage("session");
  if (!store) return;
  try {
    store.setItem(identityKey(code), JSON.stringify(identity));
  } catch {
    // ignore
  }
}

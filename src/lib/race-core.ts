import { CAR_IDS, clampColorIndex, isCarId, type CarId } from "./cars";
import { isTier, type Tier } from "./texts";

export { isTier };
export type { Tier };

// ── Difficulty ──────────────────────────────────────────────────────────────
export const DIFFICULTY_IDS = ["rookie", "contender", "pro", "legend"] as const;
export type DifficultyId = (typeof DIFFICULTY_IDS)[number];

export type DifficultyConfig = {
  id: DifficultyId;
  label: string;
  /** Average rival speed in words per minute. */
  wpm: number;
  tier: Tier;
  blurb: string;
};

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  rookie: {
    id: "rookie",
    label: "Easy",
    wpm: 28,
    tier: "rookie",
    blurb: "Rivals cruise around 28 WPM. Ideal starting grid to build rhythm.",
  },
  contender: {
    id: "contender",
    label: "Contender",
    wpm: 45,
    tier: "street",
    blurb: "Around 45 WPM. Street-level competition for steady typists.",
  },
  pro: {
    id: "pro",
    label: "Pro",
    wpm: 64,
    tier: "street",
    blurb: "Around 64 WPM. Fast corners and zero free positions.",
  },
  legend: {
    id: "legend",
    label: "Legend",
    wpm: 85,
    tier: "pro",
    blurb: "Around 85 WPM on endurance texts. Hypercar territory.",
  },
};

export const DIFFICULTY_ORDER: DifficultyId[] = ["rookie", "contender", "pro", "legend"];

export function isDifficultyId(value: unknown): value is DifficultyId {
  return typeof value === "string" && (DIFFICULTY_IDS as readonly string[]).includes(value);
}

/**
 * Given the player's nearby average WPM (from recent races), compute the
 * adaptive difficulty bracket and exact target rival WPM. New players (0 WPM
 * history) always start with Easy competition (28 WPM).
 */
export function resolveAdaptivePace(nearbyAvgWpm: number | null | undefined): {
  difficulty: DifficultyId;
  targetWpm: number;
  tier: Tier;
  badge: string;
} {
  const avg = typeof nearbyAvgWpm === "number" && Number.isFinite(nearbyAvgWpm) ? Math.round(nearbyAvgWpm) : 0;
  if (avg <= 0) {
    return {
      difficulty: "rookie",
      targetWpm: 28,
      tier: "rookie",
      badge: "Easy Start · 28 WPM Rivals",
    };
  }
  const clamped = Math.max(24, Math.min(135, avg));
  if (clamped < 38) {
    return {
      difficulty: "rookie",
      targetWpm: clamped,
      tier: "rookie",
      badge: `Adaptive Easy · ~${clamped} WPM`,
    };
  }
  if (clamped < 55) {
    return {
      difficulty: "contender",
      targetWpm: clamped,
      tier: "street",
      badge: `Adaptive Street · ~${clamped} WPM`,
    };
  }
  if (clamped < 75) {
    return {
      difficulty: "pro",
      targetWpm: clamped,
      tier: "street",
      badge: `Adaptive Pro · ~${clamped} WPM`,
    };
  }
  return {
    difficulty: "legend",
    targetWpm: clamped,
    tier: "pro",
    badge: `Adaptive Legend · ~${clamped} WPM`,
  };
}

export const RIVAL_COUNTS = [1, 3] as const;
export type RivalCount = (typeof RIVAL_COUNTS)[number];

export function isRivalCount(value: unknown): value is RivalCount {
  return value === 1 || value === 3;
}

// ── Rivals ──────────────────────────────────────────────────────────────────
export const BOT_ROSTER: { name: string; carId: CarId; colorIndex: number }[] = [
  { name: "Kira Vex", carId: "gtr", colorIndex: 0 },
  { name: "Ghostline", carId: "m4", colorIndex: 3 },
  { name: "Nyx", carId: "r8", colorIndex: 0 },
  { name: "Rook", carId: "gt3", colorIndex: 1 },
  { name: "Mako", carId: "720s", colorIndex: 2 },
  { name: "Zephyr", carId: "aventador", colorIndex: 1 },
  { name: "Speedracer", carId: "m4", colorIndex: 2 },
  { name: "Luz", carId: "gt3", colorIndex: 2 },
];

export type BotSeed = {
  id: string;
  name: string;
  carId: CarId;
  colorIndex: number;
  botWpm: number;
  accuracy: number;
};

/**
 * Deterministic rival line-up. When `targetWpm` is supplied (from the player's
 * nearby average speed), rivals cluster closely around `targetWpm` so the race
 * adapts dynamically to the player's skill.
 */
export function buildRivals(
  count: RivalCount,
  difficulty: DifficultyId,
  playerCarId: CarId,
  targetWpm?: number | null,
): BotSeed[] {
  const base =
    typeof targetWpm === "number" && Number.isFinite(targetWpm) && targetWpm > 0
      ? Math.max(22, Math.min(140, Math.round(targetWpm)))
      : DIFFICULTIES[difficulty].wpm;
  const paces = count === 1 ? [0.98] : [0.91, 0.99, 1.07];
  const accuracy = count === 1 ? [97] : [95, 97, 98];
  const pool = BOT_ROSTER.filter((bot) => bot.carId !== playerCarId);
  return paces.map((pace, index) => {
    const bot = pool[index % pool.length];
    return {
      id: `bot-${index}`,
      name: bot.name,
      carId: bot.carId,
      colorIndex: bot.colorIndex,
      botWpm: Math.max(18, Math.round(base * pace)),
      accuracy: accuracy[index],
    };
  });
}

// ── Names ───────────────────────────────────────────────────────────────────
export const MAX_NAME_LENGTH = 16;

/** Trim, strip control characters and cap the length. Falls back to a callsign. */
export function sanitizeName(input: unknown, fallback = "Midnight"): string {
  if (typeof input !== "string") return fallback;
  const cleaned = input
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return cleaned.length > 0 ? cleaned : fallback;
}

// ── Scoring ─────────────────────────────────────────────────────────────────
/** Standard typing-test WPM: five correct characters count as one word. */
export function wpmFrom(correctChars: number, elapsedMs: number): number {
  if (elapsedMs <= 500 || correctChars <= 0) return 0;
  const minutes = elapsedMs / 60000;
  return Math.max(0, Math.round(correctChars / 5 / minutes));
}

export function accuracyPct(correctKeystrokes: number, totalKeystrokes: number): number {
  if (totalKeystrokes <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((correctKeystrokes / totalKeystrokes) * 100)));
}

/** m:ss.t */
export function formatRaceTime(ms: number): string {
  const total = Math.max(0, ms);
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const tenths = Math.floor((total % 1000) / 100);
  return `${minutes}:${seconds.toString().padStart(2, "0")}.${tenths}`;
}

export function ordinal(place: number): string {
  const mod100 = place % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${place}TH`;
  switch (place % 10) {
    case 1:
      return `${place}ST`;
    case 2:
      return `${place}ND`;
    case 3:
      return `${place}RD`;
    default:
      return `${place}TH`;
  }
}

// ── Multiplayer wire format ─────────────────────────────────────────────────
export type RoomPhase = "lobby" | "countdown" | "racing" | "finished";

export type RoomPlayerDto = {
  id: string;
  name: string;
  carId: CarId;
  colorIndex: number;
  isHost: boolean;
  accountId: number | null;
  /** Characters correctly typed (same as progress). */
  progress: number;
  chars: number;
  wpm: number;
  accuracy: number;
  /** True when the racer never crossed the line and was marked as failed. */
  dnf: boolean;
  finishedAt: string | null;
  place: number | null;
  joinedAt: string;
};

export type RoomStateDto = {
  code: string;
  phase: RoomPhase;
  capacity: number;
  tier: Tier;
  textId: string;
  text: string;
  round: number;
  goAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** Absolute timestamp when stalled racers are marked as failed. */
  dnfAt: string | null;
  /** Server clock at the moment the response was produced. Used for sync. */
  serverNow: number;
  players: RoomPlayerDto[];
};

export type Identity = {
  playerId: string;
  token: string;
  name: string;
  carId: CarId;
  colorIndex: number;
};

export type ApiError = { error: string };

export function identityKey(code: string): string {
  return `sr:room:${code.toUpperCase()}`;
}

/** Validate the fields every join/create payload needs. */
export function readRacerPayload(input: unknown): {
  name: string;
  carId: CarId;
  colorIndex: number;
} | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  if (!isCarId(raw.carId)) return null;
  return {
    name: sanitizeName(raw.name),
    carId: raw.carId,
    colorIndex: clampColorIndex(raw.carId, Number(raw.colorIndex)),
  };
}

// ── 3D scene contract (kept dependency-free so both client and renderer share it)
export type ScenePhase = "countdown" | "racing" | "finished";

export type SceneViewState = {
  phase: ScenePhase;
  playerFinished: boolean;
  /** Real-time driving telemetry so the 3D chassis responds to throttle and typo braking. */
  playerWpm?: number;
  playerKeyAt?: number;
  playerTypoAt?: number;
  /** One entry per grid slot, in renderer (seats) order. */
  targets: { progress: number; finished: boolean }[];
};

export type VisualRacerSeed = {
  id: string;
  name: string;
  carId: CarId;
  colorIndex: number;
  colorHex: string;
  accentHex: string;
  isPlayer: boolean;
  isBot: boolean;
};

// ── Misc shared helpers ─────────────────────────────────────────────────────
export const ALL_CAR_IDS = CAR_IDS;

/**
 * World scale: every correctly typed character moves the car this many metres.
 * It is what turns words-per-minute into something that feels like a supercar.
 */
export const METERS_PER_CHAR = 11;

export const GO_LEAD_MS = 4200;
export const COUNTDOWN_LEAD_MS = 4600;
export const SOLO_GO_LEAD_MS = 4200;
export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;

/**
 * Race stewards. Once the first racer crosses the line, anyone still typing has
 * DNF_AFTER_LEADER_MS to finish before the run is marked as failed. A racer who
 * stops sending heartbeats (closed tab) is failed sooner, and a hard limit
 * guarantees a leaderboard even if nobody ever finishes.
 */
export const DNF_AFTER_LEADER_MS = 30000;
export const DNF_IDLE_MS = 25000;
export const RACE_HARD_LIMIT_MS = 300000;

/**
 * Strict typing: a wrong character stops the car and blocks further typing
 * until the mistake is deleted. There is no way to "type through" an error.
 */
export const STRICT_TYPING = true;

/** One typed character is METERS_PER_CHAR of road (see above). */
export const BOOST_WPM_THRESHOLD = 70;

export function isCarIdValue(value: unknown): value is CarId {
  return isCarId(value);
}

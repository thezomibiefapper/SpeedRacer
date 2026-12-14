import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { clampColorIndex, isCarId, type CarId } from "./cars";
import {
  COUNTDOWN_LEAD_MS,
  DNF_AFTER_LEADER_MS,
  DNF_IDLE_MS,
  MAX_PLAYERS,
  METERS_PER_CHAR,
  MIN_PLAYERS,
  RACE_HARD_LIMIT_MS,
  sanitizeName,
  wpmFrom,
  type DifficultyId,
  type RoomPhase,
  type RoomPlayerDto,
  type RoomStateDto,
  type Tier,
} from "./race-core";
import { pickText } from "./texts";

export class RoomError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "RoomError";
    this.status = status;
  }
}

export type MemoryAccount = {
  id: number;
  handle: string;
  provider: "google" | "local";
  sub: string | null;
  displayName: string;
  avatarUrl: string | null;
  email: string | null;
  bestWpm: number;
  bestAccuracy: number;
  races: number;
  wins: number;
  metersTyped: number;
  lastLoginAt: Date;
};

type MemoryPlayer = {
  id: string;
  token: string;
  accountId: number | null;
  handle: string | null;
  avatarUrl: string | null;
  name: string;
  carId: CarId;
  colorIndex: number;
  isHost: boolean;
  progress: number;
  wpm: number;
  accuracy: number;
  dnf: boolean;
  finishedAt: Date | null;
  place: number | null;
  joinedAt: Date;
  lastSeenAt: Date;
};

type MemoryRoom = {
  code: string;
  status: "lobby" | "countdown" | "racing" | "finished";
  capacity: number;
  tier: Tier;
  textId: string;
  text: string;
  round: number;
  goAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  dnfAt: Date | null;
  updatedAt: Date;
  players: MemoryPlayer[];
};

type MemoryResult = {
  id: number;
  accountId: number | null;
  handle: string | null;
  avatarUrl: string | null;
  racerName: string;
  carId: string;
  colorIndex: number;
  mode: "solo" | "multiplayer";
  tier: string;
  difficulty: string | null;
  wpm: number;
  accuracy: number;
  place: number;
  racers: number;
  dnf: boolean;
  roomCode: string | null;
  createdAt: Date;
};

type MemoryStore = {
  nextAccountId: number;
  nextResultId: number;
  accounts: Map<number, MemoryAccount>;
  rooms: Map<string, MemoryRoom>;
  results: MemoryResult[];
};

type GlobalMemoryCache = typeof globalThis & {
  __speedracerMemoryStore?: MemoryStore;
};

function getStore(): MemoryStore {
  const g = globalThis as GlobalMemoryCache;
  if (!g.__speedracerMemoryStore) {
    g.__speedracerMemoryStore = {
      nextAccountId: 1,
      nextResultId: 1,
      accounts: new Map(),
      rooms: new Map(),
      results: [],
    };
  }
  return g.__speedracerMemoryStore;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_PATTERN = /^[A-Z0-9]{4,8}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().slice(0, 8);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function makeCode(length = 5): string {
  let code = "";
  for (let i = 0; i < length; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

function randomHandle(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(6);
  let out = "";
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return `racer-${out}`;
}

function uniqueHandle(displayName: string): string {
  const store = getStore();
  const base =
    displayName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 18) || "racer";
  const taken = new Set(Array.from(store.accounts.values()).map((a) => a.handle));
  let handle = base;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (!taken.has(handle)) return handle;
    handle = `${base.slice(0, 14)}${attempt + 1}`;
  }
  return randomHandle();
}

// ── Accounts ────────────────────────────────────────────────────────────────
export function memReadAccount(id: number): MemoryAccount | null {
  return getStore().accounts.get(id) ?? null;
}

export function memFindAccountByHandle(handle: string): MemoryAccount | null {
  for (const account of getStore().accounts.values()) {
    if (account.handle === handle) return account;
  }
  return null;
}

export function memCreateLocalAccount(nameInput: string): MemoryAccount {
  const store = getStore();
  const displayName = sanitizeName(nameInput, "Racer");
  const id = store.nextAccountId++;
  const account: MemoryAccount = {
    id,
    handle: uniqueHandle(displayName),
    provider: "local",
    sub: null,
    displayName,
    avatarUrl: null,
    email: null,
    bestWpm: 0,
    bestAccuracy: 0,
    races: 0,
    wins: 0,
    metersTyped: 0,
    lastLoginAt: new Date(),
  };
  store.accounts.set(id, account);
  return account;
}

export function memUpsertGoogleAccount(profile: {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}): MemoryAccount {
  const store = getStore();
  const displayName = sanitizeName(profile.name ?? "", "Racer");
  for (const existing of store.accounts.values()) {
    if (existing.provider === "google" && existing.sub === profile.sub) {
      existing.displayName = displayName;
      existing.email = profile.email ?? existing.email;
      existing.avatarUrl = profile.picture ?? existing.avatarUrl;
      existing.lastLoginAt = new Date();
      return existing;
    }
  }
  const id = store.nextAccountId++;
  const account: MemoryAccount = {
    id,
    handle: uniqueHandle(displayName),
    provider: "google",
    sub: profile.sub,
    displayName,
    avatarUrl: profile.picture ?? null,
    email: profile.email ?? null,
    bestWpm: 0,
    bestAccuracy: 0,
    races: 0,
    wins: 0,
    metersTyped: 0,
    lastLoginAt: new Date(),
  };
  store.accounts.set(id, account);
  return account;
}

function applyAccountStats(
  accountId: number | null,
  input: { wpm: number; accuracy: number; place: number; chars: number; dnf: boolean },
): void {
  if (accountId === null) return;
  const account = getStore().accounts.get(accountId);
  if (!account) return;
  account.races += 1;
  if (input.place === 1 && !input.dnf) account.wins += 1;
  if (input.wpm > account.bestWpm) account.bestWpm = input.wpm;
  if (input.accuracy > account.bestAccuracy) account.bestAccuracy = input.accuracy;
  account.metersTyped += Math.max(0, input.chars) * METERS_PER_CHAR;
}

function pushResult(entry: Omit<MemoryResult, "id" | "createdAt">): void {
  const store = getStore();
  store.results.push({
    ...entry,
    id: store.nextResultId++,
    createdAt: new Date(),
  });
  if (store.results.length > 500) {
    store.results.splice(0, store.results.length - 500);
  }
}

// ── Rooms ───────────────────────────────────────────────────────────────────
function computePhase(room: MemoryRoom, now: number): RoomPhase {
  if (room.status === "finished") return "finished";
  if (room.status === "racing") return "racing";
  if (room.status === "countdown") {
    if (!room.goAt) return "lobby";
    return room.goAt.getTime() <= now ? "racing" : "countdown";
  }
  return "lobby";
}

function toPlayerDto(p: MemoryPlayer): RoomPlayerDto {
  return {
    id: p.id,
    name: p.name,
    carId: p.carId,
    colorIndex: p.colorIndex,
    isHost: p.isHost,
    accountId: p.accountId,
    progress: p.progress,
    chars: p.progress,
    wpm: p.wpm,
    accuracy: p.accuracy,
    dnf: p.dnf,
    finishedAt: p.finishedAt ? p.finishedAt.toISOString() : null,
    place: p.place,
    joinedAt: p.joinedAt.toISOString(),
  };
}

function toRoomState(room: MemoryRoom, now: number): RoomStateDto {
  const ordered = [...room.players].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
  return {
    code: room.code,
    phase: computePhase(room, now),
    capacity: room.capacity,
    tier: room.tier,
    textId: room.textId,
    text: room.text,
    round: room.round,
    goAt: room.goAt ? room.goAt.toISOString() : null,
    startedAt: room.startedAt ? room.startedAt.toISOString() : null,
    finishedAt: room.finishedAt ? room.finishedAt.toISOString() : null,
    dnfAt: room.dnfAt ? room.dnfAt.toISOString() : null,
    serverNow: now,
    players: ordered.map(toPlayerDto),
  };
}

function resolveStalled(room: MemoryRoom, now: number): void {
  const unfinished = room.players.filter((p) => p.finishedAt === null);
  if (unfinished.length === 0) {
    if (room.status !== "finished" && room.players.length > 0) {
      room.status = "finished";
      room.finishedAt = new Date(now);
      room.dnfAt = null;
      room.updatedAt = new Date(now);
    }
    return;
  }
  if (room.status === "lobby" || room.status === "countdown") return;

  const finishedPlayers = room.players.filter((p) => p.finishedAt !== null);
  const firstFinish = finishedPlayers.reduce<number | null>(
    (earliest, p) => (p.finishedAt === null ? earliest : Math.min(earliest ?? Infinity, p.finishedAt.getTime())),
    null,
  );
  const goAt = room.goAt ? room.goAt.getTime() : null;
  const overdueByLeader = firstFinish !== null && now - firstFinish >= DNF_AFTER_LEADER_MS;
  const beyondHardLimit = goAt !== null && now - goAt >= RACE_HARD_LIMIT_MS;
  const droppedOut = finishedPlayers.length > 0 && unfinished.some((p) => now - p.lastSeenAt.getTime() > DNF_IDLE_MS);
  if (!overdueByLeader && !beyondHardLimit && !droppedOut) return;

  let place = finishedPlayers.length;
  const unresolved = [...unfinished].sort(
    (a, b) => b.progress - a.progress || a.joinedAt.getTime() - b.joinedAt.getTime(),
  );
  for (const player of unresolved) {
    place += 1;
    const wpm = goAt !== null ? wpmFrom(player.progress, now - goAt) : player.wpm;
    player.finishedAt = new Date(now);
    player.place = place;
    player.dnf = true;
    player.wpm = wpm;
    player.lastSeenAt = new Date(now);
    pushResult({
      accountId: player.accountId,
      handle: player.handle ?? player.name,
      avatarUrl: player.avatarUrl,
      racerName: player.name,
      carId: player.carId,
      colorIndex: player.colorIndex,
      mode: "multiplayer",
      tier: room.tier,
      difficulty: null,
      wpm,
      accuracy: player.accuracy,
      place,
      racers: room.players.length,
      dnf: true,
      roomCode: room.code,
    });
    applyAccountStats(player.accountId, {
      wpm,
      accuracy: player.accuracy,
      place,
      chars: player.progress,
      dnf: true,
    });
  }
  room.status = "finished";
  room.finishedAt = new Date(now);
  room.dnfAt = null;
  room.updatedAt = new Date(now);
}

export function memLoadRoomState(codeRaw: string): RoomStateDto | null {
  const code = normalizeCode(codeRaw);
  if (!CODE_PATTERN.test(code)) return null;
  const room = getStore().rooms.get(code);
  if (!room) return null;

  const now = Date.now();
  if (room.status === "countdown" && room.goAt && room.goAt.getTime() <= now) {
    room.status = "racing";
    room.startedAt = room.goAt;
    room.updatedAt = new Date(now);
  }
  resolveStalled(room, now);
  return toRoomState(room, now);
}

export function memCreateRoom(
  input: { name: string; carId: CarId; colorIndex: number; capacity: number },
  tag: { accountId: number | null; handle: string | null; avatarUrl: string | null },
): { code: string; playerId: string; token: string; state: RoomStateDto } {
  const store = getStore();
  const capacity = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.trunc(input.capacity) || 2));
  const text = pickText("street");

  let code = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = makeCode();
    if (!store.rooms.has(candidate)) {
      code = candidate;
      break;
    }
  }
  if (!code) throw new RoomError(500, "Could not allocate a room code. Try again.");

  const now = new Date();
  const host: MemoryPlayer = {
    id: randomUUID(),
    token: randomUUID(),
    accountId: tag.accountId,
    handle: tag.handle,
    avatarUrl: tag.avatarUrl,
    name: input.name,
    carId: input.carId,
    colorIndex: input.colorIndex,
    isHost: true,
    progress: 0,
    wpm: 0,
    accuracy: 100,
    dnf: false,
    finishedAt: null,
    place: null,
    joinedAt: now,
    lastSeenAt: now,
  };

  const room: MemoryRoom = {
    code,
    status: "lobby",
    capacity,
    tier: text.tier,
    textId: text.id,
    text: text.text,
    round: 0,
    goAt: null,
    startedAt: null,
    finishedAt: null,
    dnfAt: null,
    updatedAt: now,
    players: [host],
  };

  store.rooms.set(code, room);
  return { code, playerId: host.id, token: host.token, state: toRoomState(room, now.getTime()) };
}

export function memJoinRoom(
  codeRaw: string,
  input: { name: string; carId: CarId; colorIndex: number },
  tag: { accountId: number | null; handle: string | null; avatarUrl: string | null },
): { playerId: string; token: string; state: RoomStateDto } {
  const code = normalizeCode(codeRaw);
  const room = getStore().rooms.get(code);
  if (!room) throw new RoomError(404, "That room code does not exist.");

  const now = Date.now();
  const phase = computePhase(room, now);
  if (phase !== "lobby") throw new RoomError(409, "The grid is closed. That race is already underway.");
  if (room.players.length >= room.capacity) throw new RoomError(409, "This race is full.");
  if (room.players.some((p) => p.name.toLowerCase() === input.name.toLowerCase())) {
    throw new RoomError(409, "That name is already on the grid. Try another.");
  }
  if (room.players.some((p) => p.carId === input.carId)) {
    throw new RoomError(409, "That car is already taken. Pick another machine.");
  }

  const nowDate = new Date(now);
  const player: MemoryPlayer = {
    id: randomUUID(),
    token: randomUUID(),
    accountId: tag.accountId,
    handle: tag.handle,
    avatarUrl: tag.avatarUrl,
    name: input.name,
    carId: input.carId,
    colorIndex: input.colorIndex,
    isHost: false,
    progress: 0,
    wpm: 0,
    accuracy: 100,
    dnf: false,
    finishedAt: null,
    place: null,
    joinedAt: nowDate,
    lastSeenAt: nowDate,
  };
  room.players.push(player);

  if (room.players.length >= room.capacity) {
    room.status = "countdown";
    room.goAt = new Date(now + COUNTDOWN_LEAD_MS);
    room.startedAt = null;
    room.finishedAt = null;
    room.dnfAt = null;
    room.updatedAt = nowDate;
  }
  return { playerId: player.id, token: player.token, state: toRoomState(room, now) };
}

function requireMemoryPlayer(room: MemoryRoom, token: unknown): MemoryPlayer {
  if (!isUuid(token)) throw new RoomError(401, "Missing or invalid racer token.");
  const player = room.players.find((p) => p.token === token);
  if (!player) throw new RoomError(401, "You are not on this grid.");
  return player;
}

export function memStartRoom(codeRaw: string, token: unknown): RoomStateDto {
  const code = normalizeCode(codeRaw);
  const room = getStore().rooms.get(code);
  if (!room) throw new RoomError(404, "That room code does not exist.");

  const me = requireMemoryPlayer(room, token);
  if (!me.isHost) throw new RoomError(403, "Only the host can start the race.");
  const now = Date.now();
  const phase = computePhase(room, now);
  if (phase === "countdown" || phase === "racing") return toRoomState(room, now);
  if (phase === "finished") throw new RoomError(409, "That race is over. Start a rematch instead.");
  if (room.players.length < MIN_PLAYERS) throw new RoomError(409, "You need at least two racers on the grid.");

  room.status = "countdown";
  room.goAt = new Date(now + COUNTDOWN_LEAD_MS);
  room.startedAt = null;
  room.finishedAt = null;
  room.dnfAt = null;
  room.updatedAt = new Date(now);
  return toRoomState(room, now);
}

export function memWriteProgress(
  codeRaw: string,
  token: unknown,
  input: { progress: number; wpm: number; accuracy: number },
): { ok: true } {
  const code = normalizeCode(codeRaw);
  const room = getStore().rooms.get(code);
  if (!room) throw new RoomError(401, "You are not on this grid.");
  const me = requireMemoryPlayer(room, token);

  const now = Date.now();
  const racing =
    room.status === "racing" || (room.status === "countdown" && room.goAt !== null && room.goAt.getTime() - 400 <= now);
  if (!racing) {
    if (room.status === "finished") return { ok: true };
    throw new RoomError(409, "The race has not started yet.");
  }

  const progress = Math.max(0, Math.min(room.text.length, Math.trunc(Number(input.progress) || 0)));
  const wpm = Math.max(0, Math.min(400, Math.trunc(Number(input.wpm) || 0)));
  const accuracy = Math.max(0, Math.min(100, Math.trunc(Number(input.accuracy) || 0)));

  me.progress = Math.max(me.progress, progress);
  if (!me.finishedAt) {
    me.wpm = wpm;
    me.accuracy = accuracy;
  }
  me.lastSeenAt = new Date(now);
  return { ok: true };
}

export function memFinishRoom(
  codeRaw: string,
  token: unknown,
  input: { wpm: number; accuracy: number },
): RoomStateDto {
  const code = normalizeCode(codeRaw);
  const room = getStore().rooms.get(code);
  if (!room) throw new RoomError(404, "That room code does not exist.");
  const me = requireMemoryPlayer(room, token);

  const now = Date.now();
  const phase = computePhase(room, now);
  if (phase === "lobby") throw new RoomError(409, "The race has not started yet.");
  if (me.finishedAt) return toRoomState(room, now);

  const place = room.players.filter((p) => p.finishedAt !== null).length + 1;
  const textLength = room.text.length;
  const wpm = Math.max(0, Math.min(400, Math.trunc(Number(input.wpm) || 0)));
  const accuracy = Math.max(0, Math.min(100, Math.trunc(Number(input.accuracy) || 0)));
  const finishedAt = new Date(now);

  me.progress = textLength;
  me.wpm = wpm;
  me.accuracy = accuracy;
  me.finishedAt = finishedAt;
  me.place = place;
  me.dnf = false;
  me.lastSeenAt = finishedAt;

  pushResult({
    accountId: me.accountId,
    handle: me.handle ?? me.name,
    avatarUrl: me.avatarUrl,
    racerName: me.name,
    carId: me.carId,
    colorIndex: me.colorIndex,
    mode: "multiplayer",
    tier: room.tier,
    difficulty: null,
    wpm,
    accuracy,
    place,
    racers: room.players.length,
    dnf: false,
    roomCode: code,
  });
  applyAccountStats(me.accountId, { wpm, accuracy, place, chars: textLength, dnf: false });

  if (room.players.every((p) => p.finishedAt !== null)) {
    room.status = "finished";
    room.finishedAt = finishedAt;
    room.dnfAt = null;
    room.updatedAt = finishedAt;
  } else {
    const firstFinish = room.players.reduce<number>(
      (earliest, p) => (p.finishedAt ? Math.min(earliest, p.finishedAt.getTime()) : earliest),
      now,
    );
    room.dnfAt = new Date(Math.max(now, firstFinish) + DNF_AFTER_LEADER_MS);
    room.updatedAt = finishedAt;
  }

  return toRoomState(room, now);
}

export function memRematchRoom(codeRaw: string, token: unknown): RoomStateDto {
  const code = normalizeCode(codeRaw);
  const room = getStore().rooms.get(code);
  if (!room) throw new RoomError(404, "That room code does not exist.");
  const me = requireMemoryPlayer(room, token);
  if (!me.isHost) throw new RoomError(403, "Only the host can call a rematch.");

  const now = Date.now();
  const phase = computePhase(room, now);
  if (phase === "lobby" || phase === "countdown") {
    throw new RoomError(409, "The race has not started yet.");
  }
  const unresolved = room.players.filter((p) => p.id !== me.id && p.finishedAt === null);
  if (unresolved.length > 0) {
    throw new RoomError(
      409,
      `Still waiting on ${unresolved.length} racer${unresolved.length === 1 ? "" : "s"} to cross the line.`,
    );
  }

  const text = pickText(room.tier, room.textId);
  const nowDate = new Date(now);
  for (const player of room.players) {
    player.progress = 0;
    player.wpm = 0;
    player.accuracy = 100;
    player.dnf = false;
    player.finishedAt = null;
    player.place = null;
    player.lastSeenAt = nowDate;
  }
  room.status = "countdown";
  room.goAt = new Date(now + COUNTDOWN_LEAD_MS);
  room.startedAt = null;
  room.finishedAt = null;
  room.dnfAt = null;
  room.textId = text.id;
  room.text = text.text;
  room.round += 1;
  room.updatedAt = nowDate;
  return toRoomState(room, now);
}

export function memRecordSoloResult(
  input: {
    name: string;
    carId: CarId;
    colorIndex: number;
    tier: Tier;
    difficulty: DifficultyId;
    wpm: number;
    accuracy: number;
    place: number;
    racers: number;
    chars: number;
    dnf: boolean;
  },
  tag: { accountId: number | null; handle: string | null; avatarUrl: string | null },
): void {
  const wpm = Math.max(0, Math.min(400, Math.trunc(Number(input.wpm) || 0)));
  const accuracy = Math.max(0, Math.min(100, Math.trunc(Number(input.accuracy) || 0)));
  const place = Math.max(1, Math.min(MAX_PLAYERS, Math.trunc(Number(input.place) || 1)));
  const chars = Math.max(0, Math.trunc(Number(input.chars) || 0));
  const dnf = Boolean(input.dnf);

  pushResult({
    accountId: tag.accountId,
    handle: tag.handle ?? input.name,
    avatarUrl: tag.avatarUrl,
    racerName: input.name,
    carId: input.carId,
    colorIndex: input.colorIndex,
    mode: "solo",
    tier: input.tier,
    difficulty: input.difficulty,
    wpm,
    accuracy,
    place,
    racers: Math.max(2, Math.min(MAX_PLAYERS, Math.trunc(Number(input.racers) || 4))),
    dnf,
    roomCode: null,
  });

  applyAccountStats(tag.accountId, { wpm, accuracy, place, chars, dnf });
}

// ── Leaderboard ─────────────────────────────────────────────────────────────
export function memLoadBoard(handle?: string | null) {
  const results = getStore().results;
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

  const toRow = (row: MemoryResult) => {
    if (!isCarId(row.carId)) return null;
    return {
      id: row.id,
      name: row.racerName,
      handle: row.handle,
      avatarUrl: row.avatarUrl,
      carId: row.carId,
      colorIndex: clampColorIndex(row.carId, row.colorIndex),
      wpm: row.wpm,
      accuracy: row.accuracy,
      mode: row.mode,
      tier: row.tier,
      difficulty: row.difficulty,
      place: row.place,
      racers: row.racers,
      dnf: row.dnf,
      when: row.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    };
  };

  const totalRaces = results.length;
  const bestWpm = results.reduce((m, r) => Math.max(m, r.wpm), 0);
  const avgWpm = totalRaces > 0 ? Math.round(results.reduce((s, r) => s + r.wpm, 0) / totalRaces) : 0;
  const multiplayerRaces = results.filter((r) => r.mode === "multiplayer").length;
  const racers = new Set(results.map((r) => r.handle ?? r.racerName)).size;

  const finished = results.filter((r) => !r.dnf);
  const allTime = [...finished]
    .sort((a, b) => b.wpm - a.wpm || b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 12)
    .map(toRow)
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const weekly = [...finished]
    .filter((r) => r.createdAt.getTime() > sevenDaysAgo)
    .sort((a, b) => b.wpm - a.wpm)
    .slice(0, 6)
    .map(toRow)
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const byRacer = new Map<
    string,
    { handle: string; name: string; avatarUrl: string | null; wins: number; races: number; bestWpm: number; accSum: number }
  >();
  for (const r of results) {
    const key = r.handle ?? r.racerName;
    const prev = byRacer.get(key) ?? {
      handle: key,
      name: r.racerName,
      avatarUrl: r.avatarUrl,
      wins: 0,
      races: 0,
      bestWpm: 0,
      accSum: 0,
    };
    prev.races += 1;
    if (r.place === 1 && !r.dnf) prev.wins += 1;
    if (r.wpm > prev.bestWpm) prev.bestWpm = r.wpm;
    prev.accSum += r.accuracy;
    if (r.avatarUrl) prev.avatarUrl = r.avatarUrl;
    byRacer.set(key, prev);
  }
  const rankers = Array.from(byRacer.values())
    .sort((a, b) => b.wins - a.wins || b.bestWpm - a.bestWpm)
    .slice(0, 8)
    .map((r) => ({
      handle: r.handle,
      name: r.name,
      avatarUrl: r.avatarUrl,
      wins: r.wins,
      races: r.races,
      bestWpm: r.bestWpm,
      avgAccuracy: r.races > 0 ? Math.round(r.accSum / r.races) : 0,
    }));

  let personal = null;
  if (handle) {
    const mine = results.filter((r) => r.handle === handle);
    const myBest = mine.reduce((m, r) => Math.max(m, r.wpm), 0);
    const faster = results.filter((r) => r.wpm > myBest).length;
    personal = {
      handle,
      races: mine.length,
      wins: mine.filter((r) => r.place === 1 && !r.dnf).length,
      bestWpm: myBest,
      bestAccuracy: mine.reduce((m, r) => Math.max(m, r.accuracy), 0),
      rank: faster + 1,
      recent: [...mine]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, 6)
        .map(toRow)
        .filter((r): r is NonNullable<typeof r> => r !== null),
    };
  }

  return {
    stats: { totalRaces, bestWpm, avgWpm, multiplayerRaces, racers },
    allTime,
    weekly,
    rankers,
    personal,
  };
}

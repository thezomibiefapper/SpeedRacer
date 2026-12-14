import { randomInt } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { isDatabaseConfigured, withDb, type Database } from "@/db";
import { accounts, raceResults, roomPlayers, rooms } from "@/db/schema";
import { type CarId } from "./cars";
import {
  COUNTDOWN_LEAD_MS,
  DNF_AFTER_LEADER_MS,
  DNF_IDLE_MS,
  MAX_PLAYERS,
  METERS_PER_CHAR,
  MIN_PLAYERS,
  RACE_HARD_LIMIT_MS,
  wpmFrom,
  type DifficultyId,
  type RoomPhase,
  type RoomPlayerDto,
  type RoomStateDto,
  type Tier,
} from "./race-core";
import {
  memCreateRoom,
  memFinishRoom,
  memJoinRoom,
  memLoadRoomState,
  memRecordSoloResult,
  memRematchRoom,
  memStartRoom,
  memWriteProgress,
  RoomError,
} from "./memory-store";
import { pickText } from "./texts";

export { RoomError };

type RoomRow = typeof rooms.$inferSelect;
type PlayerRow = typeof roomPlayers.$inferSelect;

/** Optional signed-in identity attached to a seat / result row. */
export type AccountTag = {
  accountId: number | null;
  handle: string | null;
  avatarUrl: string | null;
};

export const NO_ACCOUNT: AccountTag = { accountId: null, handle: null, avatarUrl: null };

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_PATTERN = /^[A-Z0-9]{4,8}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().slice(0, 8);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function makeCode(length = 5): string {
  let code = "";
  for (let i = 0; i < length; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

function computePhase(room: RoomRow, now: number): RoomPhase {
  if (room.status === "finished") return "finished";
  if (room.status === "racing") return "racing";
  if (room.status === "countdown") {
    if (!room.goAt) return "lobby";
    return room.goAt.getTime() <= now ? "racing" : "countdown";
  }
  return "lobby";
}

function toPlayerDto(p: PlayerRow): RoomPlayerDto {
  return {
    id: p.id,
    name: p.name,
    carId: p.carId as CarId,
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

function toState(room: RoomRow, players: PlayerRow[], now: number): RoomStateDto {
  return {
    code: room.code,
    phase: computePhase(room, now),
    capacity: room.capacity,
    tier: room.tier as Tier,
    textId: room.textId,
    text: room.text,
    round: room.round,
    goAt: room.goAt ? room.goAt.toISOString() : null,
    startedAt: room.startedAt ? room.startedAt.toISOString() : null,
    finishedAt: room.finishedAt ? room.finishedAt.toISOString() : null,
    dnfAt: room.dnfAt ? room.dnfAt.toISOString() : null,
    serverNow: now,
    players: players.map(toPlayerDto),
  };
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Fold a finished run into the permanent account record. */
async function applyAccountResult(
  tx: Tx,
  tag: AccountTag,
  input: { wpm: number; accuracy: number; place: number; chars: number; dnf: boolean },
): Promise<void> {
  if (tag.accountId === null) return;
  try {
    await tx
      .update(accounts)
      .set({
        races: sql`${accounts.races} + 1`,
        wins: sql`${accounts.wins} + case when ${input.place} = 1 and ${input.dnf ? "false" : "true"} then 1 else 0 end`,
        bestWpm: sql`case when ${accounts.bestWpm} < ${input.wpm} then ${input.wpm} else ${accounts.bestWpm} end`,
        bestAccuracy: sql`case when ${accounts.bestAccuracy} < ${input.accuracy} then ${input.accuracy} else ${accounts.bestAccuracy} end`,
        metersTyped: sql`${accounts.metersTyped} + ${Math.max(0, input.chars) * METERS_PER_CHAR}`,
      })
      .where(eq(accounts.id, tag.accountId));
  } catch (error) {
    console.error("[room:account-stats]", error);
  }
}

async function insertResult(
  tx: Tx,
  values: {
    tag: AccountTag;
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
  },
): Promise<void> {
  await tx.insert(raceResults).values({
    accountId: values.tag.accountId,
    handle: values.tag.handle,
    avatarUrl: values.tag.avatarUrl,
    racerName: values.racerName,
    carId: values.carId,
    colorIndex: values.colorIndex,
    mode: values.mode,
    tier: values.tier,
    difficulty: values.difficulty,
    wpm: values.wpm,
    accuracy: values.accuracy,
    place: values.place,
    racers: values.racers,
    dnf: values.dnf,
    roomCode: values.roomCode,
  });
}

/**
 * Race steward: once somebody has crossed the line, anyone who has not finished
 * within DNF_AFTER_LEADER_MS is marked as a failed run so the grid always
 * produces a leaderboard. A hard time limit covers the case where nobody
 * finishes at all, and a stale heartbeat (closed tab) fails immediately.
 */
async function resolveStalledPlayers(db: Database, roomId: number, now: number): Promise<boolean> {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
  if (!room) return false;
  const players = await db.select().from(roomPlayers).where(eq(roomPlayers.roomId, roomId));
  if (players.length === 0) return false;

  const unfinished = players.filter((p) => p.finishedAt === null);
  if (unfinished.length === 0) {
    if (room.status !== "finished") {
      await db.update(rooms).set({ status: "finished", finishedAt: new Date(now), dnfAt: null }).where(eq(rooms.id, roomId));
      return true;
    }
    return false;
  }
  if (room.status === "lobby" || room.status === "countdown") return false;

  const finishedPlayers = players.filter((p) => p.finishedAt !== null);
  const firstFinish = finishedPlayers.reduce<number | null>(
    (earliest, p) => (p.finishedAt === null ? earliest : Math.min(earliest ?? Infinity, p.finishedAt.getTime())),
    null,
  );
  const goAt = room.goAt ? room.goAt.getTime() : null;

  const overdueByLeader = firstFinish !== null && now - firstFinish >= DNF_AFTER_LEADER_MS;
  const beyondHardLimit = goAt !== null && now - goAt >= RACE_HARD_LIMIT_MS;
  const droppedOut =
    finishedPlayers.length > 0 && unfinished.some((p) => now - p.lastSeenAt.getTime() > DNF_IDLE_MS);

  if (!overdueByLeader && !beyondHardLimit && !droppedOut) return false;

  await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
    if (!locked || locked.status === "finished") return;
    const current = await tx.select().from(roomPlayers).where(eq(roomPlayers.roomId, roomId));
    let place = current.filter((p) => p.finishedAt !== null).length;
    const textLength = locked.text.length;
    const unresolved = current
      .filter((p) => p.finishedAt === null)
      .sort((a, b) => b.progress - a.progress || a.joinedAt.getTime() - b.joinedAt.getTime());

    for (const player of unresolved) {
      place += 1;
      const wpm = goAt !== null ? wpmFrom(player.progress, now - goAt) : player.wpm;
      await tx
        .update(roomPlayers)
        .set({ finishedAt: new Date(now), place, dnf: true, wpm, progress: player.progress, lastSeenAt: new Date(now) })
        .where(eq(roomPlayers.id, player.id));
      await insertResult(tx, {
        tag: { accountId: player.accountId, handle: player.name, avatarUrl: null },
        racerName: player.name,
        carId: player.carId,
        colorIndex: player.colorIndex,
        mode: "multiplayer",
        tier: locked.tier,
        difficulty: null,
        wpm,
        accuracy: player.accuracy,
        place,
        racers: current.length,
        dnf: true,
        roomCode: locked.code,
      });
      await applyAccountResult(tx, { accountId: player.accountId, handle: player.name, avatarUrl: null }, {
        wpm,
        accuracy: player.accuracy,
        place,
        chars: player.progress,
        dnf: true,
      });
    }

    const stillOpen = current.filter((p) => p.finishedAt === null && !unresolved.some((u) => u.id === p.id)).length;
    if (stillOpen === 0) {
      await tx
        .update(rooms)
        .set({ status: "finished", finishedAt: new Date(now), dnfAt: null, updatedAt: new Date(now) })
        .where(eq(rooms.id, roomId));
    }
    void textLength;
  });

  return true;
}

/** Internal room loader using an already-open request-scoped Database handle. */
async function loadRoomStateWithDb(db: Database, codeRaw: string): Promise<RoomStateDto | null> {
  const code = normalizeCode(codeRaw);
  if (!CODE_PATTERN.test(code)) return null;
  const [found] = await db.select().from(rooms).where(eq(rooms.code, code)).limit(1);
  if (!found) return null;

  const now = Date.now();
  let room = found;
  if (room.status === "countdown" && room.goAt && room.goAt.getTime() <= now) {
    await db
      .update(rooms)
      .set({ status: "racing", startedAt: room.goAt, updatedAt: new Date(now) })
      .where(eq(rooms.id, room.id));
    room = { ...room, status: "racing", startedAt: room.goAt };
  }

  const changed = await resolveStalledPlayers(db, room.id, now);
  if (changed) {
    const [refreshed] = await db.select().from(rooms).where(eq(rooms.id, room.id)).limit(1);
    if (refreshed) room = refreshed;
  }

  const players = await db
    .select()
    .from(roomPlayers)
    .where(eq(roomPlayers.roomId, room.id))
    .orderBy(roomPlayers.joinedAt);
  return toState(room, players, now);
}

/** Load a room, promote a due countdown, and sweep stalled racers. */
export async function loadRoomState(codeRaw: string): Promise<RoomStateDto | null> {
  if (!isDatabaseConfigured()) return memLoadRoomState(codeRaw);
  return withDb((db) => loadRoomStateWithDb(db, codeRaw));
}

async function freshState(db: Database, code: string): Promise<RoomStateDto> {
  const state = await loadRoomStateWithDb(db, code);
  if (!state) throw new RoomError(404, "Room not found");
  return state;
}

async function lockRoom(tx: Tx, code: string): Promise<{ room: RoomRow; players: PlayerRow[] }> {
  const [match] = await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.code, code)).limit(1);
  if (!match) throw new RoomError(404, "That room code does not exist.");
  await tx.execute(sql`select id from ${rooms} where ${rooms.id} = ${match.id} for update`);
  const [room] = await tx.select().from(rooms).where(eq(rooms.id, match.id)).limit(1);
  if (!room) throw new RoomError(404, "That room code does not exist.");
  const players = await tx
    .select()
    .from(roomPlayers)
    .where(eq(roomPlayers.roomId, room.id))
    .orderBy(roomPlayers.joinedAt);
  return { room, players };
}

async function requirePlayerByToken(tx: Tx, roomId: number, token: unknown): Promise<PlayerRow> {
  if (!isUuid(token)) throw new RoomError(401, "Missing or invalid racer token.");
  const [player] = await tx
    .select()
    .from(roomPlayers)
    .where(sql`${roomPlayers.roomId} = ${roomId} and ${roomPlayers.token} = ${token}`)
    .limit(1);
  if (!player) throw new RoomError(401, "You are not on this grid.");
  return player;
}

// ── Create ──────────────────────────────────────────────────────────────────
export async function createRoom(
  input: {
    name: string;
    carId: CarId;
    colorIndex: number;
    capacity: number;
  },
  tag: AccountTag = NO_ACCOUNT,
): Promise<{ code: string; playerId: string; token: string; state: RoomStateDto }> {
  if (!isDatabaseConfigured()) return memCreateRoom(input, tag);
  const capacity = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.trunc(input.capacity) || 2));
  const text = pickText("street");

  return withDb(async (db) => {
    let inserted: RoomRow | null = null;
    for (let attempt = 0; attempt < 8 && !inserted; attempt += 1) {
      const code = makeCode();
      const existing = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.code, code)).limit(1);
      if (existing.length > 0) continue;
      try {
        const [row] = await db
          .insert(rooms)
          .values({
            code,
            status: "lobby",
            capacity,
            tier: text.tier,
            textId: text.id,
            text: text.text,
            round: 0,
          })
          .returning();
        inserted = row;
      } catch {
        inserted = null;
      }
    }
    if (!inserted) throw new RoomError(500, "Could not allocate a room code. Try again.");

    const [host] = await db
      .insert(roomPlayers)
      .values({
        roomId: inserted.id,
        accountId: tag.accountId,
        name: input.name,
        carId: input.carId,
        colorIndex: input.colorIndex,
        isHost: true,
      })
      .returning();

    return {
      code: inserted.code,
      playerId: host.id,
      token: host.token,
      state: await freshState(db, inserted.code),
    };
  });
}

// ── Join ────────────────────────────────────────────────────────────────────
export async function joinRoom(
  codeRaw: string,
  input: { name: string; carId: CarId; colorIndex: number },
  tag: AccountTag = NO_ACCOUNT,
): Promise<{ playerId: string; token: string; state: RoomStateDto }> {
  if (!isDatabaseConfigured()) return memJoinRoom(codeRaw, input, tag);
  const code = normalizeCode(codeRaw);

  return withDb(async (db) => {
    const result = await db.transaction(async (tx) => {
      const { room, players } = await lockRoom(tx, code);
      const now = Date.now();
      const phase = computePhase(room, now);
      if (phase !== "lobby") {
        throw new RoomError(409, "The grid is closed. That race is already underway.");
      }
      if (players.length >= room.capacity) {
        throw new RoomError(409, "This race is full.");
      }
      if (players.some((p) => p.name.toLowerCase() === input.name.toLowerCase())) {
        throw new RoomError(409, "That name is already on the grid. Try another.");
      }
      if (players.some((p) => p.carId === input.carId)) {
        throw new RoomError(409, "That car is already taken. Pick another machine.");
      }

      const [player] = await tx
        .insert(roomPlayers)
        .values({
          roomId: room.id,
          accountId: tag.accountId,
          name: input.name,
          carId: input.carId,
          colorIndex: input.colorIndex,
          isHost: false,
        })
        .returning();

      // The invite link is the starting light: when the grid fills, the server
      // arms the 3-2-1 countdown for everyone at the same absolute timestamp.
      if (players.length + 1 >= room.capacity) {
        const goAt = new Date(now + COUNTDOWN_LEAD_MS);
        await tx
          .update(rooms)
          .set({
            status: "countdown",
            goAt,
            startedAt: null,
            finishedAt: null,
            dnfAt: null,
            updatedAt: new Date(now),
          })
          .where(eq(rooms.id, room.id));
      }
      return { playerId: player.id, token: player.token };
    });

    return { ...result, state: await freshState(db, code) };
  });
}

// ── Host starts early ────────────────────────────────────────────────────────
export async function startRoom(codeRaw: string, token: unknown): Promise<RoomStateDto> {
  if (!isDatabaseConfigured()) return memStartRoom(codeRaw, token);
  const code = normalizeCode(codeRaw);
  return withDb(async (db) => {
    await db.transaction(async (tx) => {
      const { room, players } = await lockRoom(tx, code);
      const me = await requirePlayerByToken(tx, room.id, token);
      if (!me.isHost) throw new RoomError(403, "Only the host can start the race.");
      const now = Date.now();
      const phase = computePhase(room, now);
      if (phase === "countdown" || phase === "racing") return;
      if (phase === "finished") throw new RoomError(409, "That race is over. Start a rematch instead.");
      if (players.length < MIN_PLAYERS) throw new RoomError(409, "You need at least two racers on the grid.");
      const goAt = new Date(now + COUNTDOWN_LEAD_MS);
      await tx
        .update(rooms)
        .set({
          status: "countdown",
          goAt,
          startedAt: null,
          finishedAt: null,
          dnfAt: null,
          updatedAt: new Date(now),
        })
        .where(eq(rooms.id, room.id));
    });
    return freshState(db, code);
  });
}

// ── Progress ────────────────────────────────────────────────────────────────
export async function writeProgress(
  codeRaw: string,
  token: unknown,
  input: { progress: number; wpm: number; accuracy: number },
): Promise<{ ok: true }> {
  if (!isDatabaseConfigured()) return memWriteProgress(codeRaw, token, input);
  const code = normalizeCode(codeRaw);
  if (!isUuid(token)) throw new RoomError(401, "Missing or invalid racer token.");

  return withDb(async (db) => {
    const [match] = await db
      .select({
        playerId: roomPlayers.id,
        roomId: rooms.id,
        roomStatus: rooms.status,
        goAt: rooms.goAt,
        textLength: sql<number>`length(${rooms.text})::int`,
      })
      .from(roomPlayers)
      .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
      .where(sql`${rooms.code} = ${code} and ${roomPlayers.token} = ${token}`)
      .limit(1);
    if (!match) throw new RoomError(401, "You are not on this grid.");

    const now = Date.now();
    const racing =
      match.roomStatus === "racing" ||
      (match.roomStatus === "countdown" && match.goAt !== null && match.goAt.getTime() - 400 <= now);
    if (!racing) {
      if (match.roomStatus === "finished") return { ok: true };
      throw new RoomError(409, "The race has not started yet.");
    }

    const progress = Math.max(0, Math.min(match.textLength, Math.trunc(Number(input.progress) || 0)));
    const wpm = Math.max(0, Math.min(400, Math.trunc(Number(input.wpm) || 0)));
    const accuracy = Math.max(0, Math.min(100, Math.trunc(Number(input.accuracy) || 0)));

    await db
      .update(roomPlayers)
      .set({
        progress: sql`greatest(${roomPlayers.progress}, ${progress})`,
        wpm: sql`case when ${roomPlayers.finishedAt} is null then ${wpm} else ${roomPlayers.wpm} end`,
        accuracy: sql`case when ${roomPlayers.finishedAt} is null then ${accuracy} else ${roomPlayers.accuracy} end`,
        lastSeenAt: new Date(now),
      })
      .where(eq(roomPlayers.id, match.playerId));

    return { ok: true };
  });
}

// ── Finish ──────────────────────────────────────────────────────────────────
export async function finishRoom(
  codeRaw: string,
  token: unknown,
  input: { wpm: number; accuracy: number },
): Promise<RoomStateDto> {
  if (!isDatabaseConfigured()) return memFinishRoom(codeRaw, token, input);
  const code = normalizeCode(codeRaw);

  return withDb(async (db) => {
    await db.transaction(async (tx) => {
      const { room, players } = await lockRoom(tx, code);
      const me = await requirePlayerByToken(tx, room.id, token);
      const now = Date.now();
      const phase = computePhase(room, now);
      if (phase === "lobby") throw new RoomError(409, "The race has not started yet.");
      if (me.finishedAt) return; // idempotent retry

      const place = players.filter((p) => p.finishedAt !== null).length + 1;
      const textLength = room.text.length;
      const wpm = Math.max(0, Math.min(400, Math.trunc(Number(input.wpm) || 0)));
      const accuracy = Math.max(0, Math.min(100, Math.trunc(Number(input.accuracy) || 0)));
      const finishedAt = new Date(now);
      const tag: AccountTag = { accountId: me.accountId, handle: me.name, avatarUrl: null };

      await tx
        .update(roomPlayers)
        .set({
          progress: textLength,
          wpm,
          accuracy,
          finishedAt,
          place,
          dnf: false,
          lastSeenAt: finishedAt,
        })
        .where(eq(roomPlayers.id, me.id));

      await insertResult(tx, {
        tag,
        racerName: me.name,
        carId: me.carId,
        colorIndex: me.colorIndex,
        mode: "multiplayer",
        tier: room.tier,
        difficulty: null,
        wpm,
        accuracy,
        place,
        racers: players.length,
        dnf: false,
        roomCode: code,
      });
      await applyAccountResult(tx, tag, { wpm, accuracy, place, chars: textLength, dnf: false });

      if (players.every((p) => p.finishedAt !== null || p.id === me.id)) {
        await tx
          .update(rooms)
          .set({ status: "finished", finishedAt, dnfAt: null, updatedAt: finishedAt })
          .where(eq(rooms.id, room.id));
      } else {
        // First car across the line starts the clock for everybody still racing.
        const firstFinish = players.reduce<number>(
          (earliest, p) => (p.finishedAt ? Math.min(earliest, p.finishedAt.getTime()) : earliest),
          now,
        );
        const deadline = Math.max(now, firstFinish) + DNF_AFTER_LEADER_MS;
        await tx
          .update(rooms)
          .set({ dnfAt: at(deadline), updatedAt: at(now) })
          .where(eq(rooms.id, room.id));
      }
    });

    return freshState(db, code);
  });
}

// ── Rematch ─────────────────────────────────────────────────────────────────
export async function rematchRoom(codeRaw: string, token: unknown): Promise<RoomStateDto> {
  if (!isDatabaseConfigured()) return memRematchRoom(codeRaw, token);
  const code = normalizeCode(codeRaw);

  return withDb(async (db) => {
    await db.transaction(async (tx) => {
      const { room, players } = await lockRoom(tx, code);
      const me = await requirePlayerByToken(tx, room.id, token);
      if (!me.isHost) throw new RoomError(403, "Only the host can call a rematch.");
      const now = Date.now();
      const phase = computePhase(room, now);
      if (phase === "lobby" || phase === "countdown") {
        throw new RoomError(409, "The race has not started yet.");
      }
      // A rematch is allowed once every seat is resolved (finished or failed).
      const unresolved = players.filter((p) => p.id !== me.id && p.finishedAt === null);
      if (unresolved.length > 0) {
        throw new RoomError(
          409,
          `Still waiting on ${unresolved.length} racer${unresolved.length === 1 ? "" : "s"} to cross the line.`,
        );
      }

      const text = pickText(room.tier as Tier, room.textId);
      const goAt = new Date(now + COUNTDOWN_LEAD_MS);

      await tx
        .update(roomPlayers)
        .set({
          progress: 0,
          wpm: 0,
          accuracy: 100,
          dnf: false,
          finishedAt: null,
          place: null,
          lastSeenAt: new Date(now),
        })
        .where(eq(roomPlayers.roomId, room.id));

      await tx
        .update(rooms)
        .set({
          status: "countdown",
          goAt,
          startedAt: null,
          finishedAt: null,
          dnfAt: null,
          textId: text.id,
          text: text.text,
          round: room.round + 1,
          updatedAt: at(now),
        })
        .where(eq(rooms.id, room.id));
    });

    return freshState(db, code);
  });
}

// ── Solo results ────────────────────────────────────────────────────────────
export async function recordSoloResult(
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
  tag: AccountTag = NO_ACCOUNT,
): Promise<void> {
  if (!isDatabaseConfigured()) {
    memRecordSoloResult(input, tag);
    return;
  }
  const wpm = Math.max(0, Math.min(400, Math.trunc(Number(input.wpm) || 0)));
  const accuracy = Math.max(0, Math.min(100, Math.trunc(Number(input.accuracy) || 0)));
  const place = Math.max(1, Math.min(MAX_PLAYERS, Math.trunc(Number(input.place) || 1)));
  const chars = Math.max(0, Math.trunc(Number(input.chars) || 0));
  const dnf = Boolean(input.dnf);

  await withDb(async (db) => {
    await db.insert(raceResults).values({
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

    if (tag.accountId !== null) {
      await db
        .update(accounts)
        .set({
          races: sql`${accounts.races} + 1`,
          wins: sql`${accounts.wins} + ${place === 1 && !dnf ? 1 : 0}`,
          bestWpm: sql`case when ${accounts.bestWpm} < ${wpm} then ${wpm} else ${accounts.bestWpm} end`,
          bestAccuracy: sql`case when ${accounts.bestAccuracy} < ${accuracy} then ${accuracy} else ${accounts.bestAccuracy} end`,
          metersTyped: sql`${accounts.metersTyped} + ${chars * METERS_PER_CHAR}`,
        })
        .where(eq(accounts.id, tag.accountId));
    }
  });
}

/** Small helper so callers never pass a raw number into a timestamp column. */
function at(ms: number): Date {
  return new Date(ms);
}

/** Exposed for tools. */
export const _internal = { computePhase, toState, wpmFrom };

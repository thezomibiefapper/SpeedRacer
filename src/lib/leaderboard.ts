import { desc, eq, sql } from "drizzle-orm";
import { isDatabaseConfigured, withDb } from "@/db";
import { raceResults } from "@/db/schema";
import { clampColorIndex, isCarId, type CarId } from "@/lib/cars";
import { memLoadBoard } from "./memory-store";

export type LeaderRow = {
  id: number;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  carId: CarId;
  colorIndex: number;
  wpm: number;
  accuracy: number;
  mode: string;
  tier: string;
  difficulty: string | null;
  place: number;
  racers: number;
  dnf: boolean;
  when: string;
};

export type RankRow = {
  handle: string;
  name: string;
  avatarUrl: string | null;
  wins: number;
  races: number;
  bestWpm: number;
  avgAccuracy: number;
};

export type SiteStats = {
  totalRaces: number;
  bestWpm: number;
  avgWpm: number;
  multiplayerRaces: number;
  racers: number;
};

export type PersonalStats = {
  handle: string;
  races: number;
  wins: number;
  bestWpm: number;
  bestAccuracy: number;
  rank: number;
  recent: LeaderRow[];
};

export type BoardData = {
  stats: SiteStats;
  allTime: LeaderRow[];
  weekly: LeaderRow[];
  rankers: RankRow[];
  personal: PersonalStats | null;
};

type RawResult = {
  id: number;
  racerName: string;
  handle: string | null;
  avatarUrl: string | null;
  carId: string;
  colorIndex: number;
  wpm: number;
  accuracy: number;
  mode: string;
  tier: string;
  difficulty: string | null;
  place: number;
  racers: number;
  dnf: boolean;
  createdAt: Date;
};

function toRow(row: RawResult): LeaderRow | null {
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
    dnf: Boolean(row.dnf),
    when: new Date(row.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
  };
}

const selectColumns = {
  id: raceResults.id,
  racerName: raceResults.racerName,
  handle: raceResults.handle,
  avatarUrl: raceResults.avatarUrl,
  carId: raceResults.carId,
  colorIndex: raceResults.colorIndex,
  wpm: raceResults.wpm,
  accuracy: raceResults.accuracy,
  mode: raceResults.mode,
  tier: raceResults.tier,
  difficulty: raceResults.difficulty,
  place: raceResults.place,
  racers: raceResults.racers,
  dnf: raceResults.dnf,
  createdAt: raceResults.createdAt,
};

const EMPTY: BoardData = {
  stats: { totalRaces: 0, bestWpm: 0, avgWpm: 0, multiplayerRaces: 0, racers: 0 },
  allTime: [],
  weekly: [],
  rankers: [],
  personal: null,
};

/** Everything the landing page needs. Never throws: a cold DB renders empty. */
export async function loadBoard(handle?: string | null): Promise<BoardData> {
  if (!isDatabaseConfigured()) return memLoadBoard(handle);
  try {
    return await withDb(async (db) => {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [totals] = await db
      .select({
        totalRaces: sql<number>`count(*)::int`,
        bestWpm: sql<number>`coalesce(max(${raceResults.wpm}), 0)::int`,
        avgWpm: sql<number>`coalesce(round(avg(${raceResults.wpm})), 0)::int`,
        multiplayerRaces: sql<number>`(count(*) filter (where ${raceResults.mode} = 'multiplayer'))::int`,
        racers: sql<number>`count(distinct coalesce(${raceResults.handle}, ${raceResults.racerName}))::int`,
      })
      .from(raceResults);

    const allTimeRaw = (await db
      .select(selectColumns)
      .from(raceResults)
      .where(eq(raceResults.dnf, false))
      .orderBy(desc(raceResults.wpm), desc(raceResults.createdAt))
      .limit(12)) as RawResult[];

    const weeklyRaw = (await db
      .select(selectColumns)
      .from(raceResults)
      .where(sql`${raceResults.dnf} = false and ${raceResults.createdAt} > ${sevenDaysAgo.toISOString()}`)
      .orderBy(desc(raceResults.wpm))
      .limit(6)) as RawResult[];

    const rankersRaw = (await db
      .select({
        handle: sql<string>`coalesce(${raceResults.handle}, ${raceResults.racerName})`.as("handle"),
        name: sql<string>`max(${raceResults.racerName})`.as("name"),
        avatarUrl: sql<string | null>`max(${raceResults.avatarUrl})`.as("avatarUrl"),
        wins: sql<number>`(count(*) filter (where ${raceResults.place} = 1))::int`,
        races: sql<number>`count(*)::int`,
        bestWpm: sql<number>`max(${raceResults.wpm})::int`,
        avgAccuracy: sql<number>`coalesce(round(avg(${raceResults.accuracy})), 0)::int`,
      })
      .from(raceResults)
      .groupBy(sql`coalesce(${raceResults.handle}, ${raceResults.racerName})`)
      .orderBy(
        desc(sql`(count(*) filter (where ${raceResults.place} = 1))`),
        desc(sql`max(${raceResults.wpm})`),
      )
      .limit(8)) as Record<string, unknown>[];

    const rankers: RankRow[] = rankersRaw.map((row) => ({
      handle: String(row.handle ?? ""),
      name: String(row.name ?? "Racer"),
      avatarUrl: (row.avatarUrl as string | null) ?? null,
      wins: Number(row.wins ?? 0),
      races: Number(row.races ?? 0),
      bestWpm: Number(row.bestWpm ?? 0),
      avgAccuracy: Number(row.avgAccuracy ?? 0),
    }));

    let personal: PersonalStats | null = null;
    if (handle) {
      const mine = (await db
        .select(selectColumns)
        .from(raceResults)
        .where(eq(raceResults.handle, handle))
        .orderBy(desc(raceResults.createdAt))
        .limit(6)) as RawResult[];

      const [agg] = await db
        .select({
          races: sql<number>`count(*)::int`,
          wins: sql<number>`(count(*) filter (where ${raceResults.place} = 1))::int`,
          bestWpm: sql<number>`coalesce(max(${raceResults.wpm}), 0)::int`,
          bestAccuracy: sql<number>`coalesce(max(${raceResults.accuracy}), 0)::int`,
        })
        .from(raceResults)
        .where(eq(raceResults.handle, handle));

      const [faster] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(raceResults)
        .where(sql`${raceResults.wpm} > (
            select coalesce(max(${raceResults.wpm}), 0) from ${raceResults} where ${raceResults.handle} = ${handle}
          )`);

      personal = {
        handle,
        races: Number(agg?.races ?? 0),
        wins: Number(agg?.wins ?? 0),
        bestWpm: Number(agg?.bestWpm ?? 0),
        bestAccuracy: Number(agg?.bestAccuracy ?? 0),
        rank: Number(faster?.n ?? 0) + 1,
        recent: mine.map(toRow).filter((r): r is LeaderRow => r !== null),
      };
    }

      return {
        stats: {
          totalRaces: Number(totals?.totalRaces ?? 0),
          bestWpm: Number(totals?.bestWpm ?? 0),
          avgWpm: Number(totals?.avgWpm ?? 0),
          multiplayerRaces: Number(totals?.multiplayerRaces ?? 0),
          racers: Number(totals?.racers ?? 0),
        },
        allTime: allTimeRaw.map(toRow).filter((r): r is LeaderRow => r !== null),
        weekly: weeklyRaw.map(toRow).filter((r): r is LeaderRow => r !== null),
        rankers,
        personal,
      };
    });
  } catch (error) {
    console.error("[leaderboard]", error);
    return EMPTY;
  }
}

/** Used by the API route for a signed-in racer's card. */
export async function loadLeaderboard(input: { handle: string }): Promise<PersonalStats | null> {
  const board = await loadBoard(input.handle);
  return board.personal;
}

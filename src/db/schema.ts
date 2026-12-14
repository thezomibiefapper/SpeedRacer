import {
  bigint,
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * A private race room. The room stores the exact text every racer types so
 * both browsers render the same sentence from the same source of truth.
 *
 * status: lobby -> countdown -> racing -> finished
 */
export const rooms = pgTable("rooms", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 8 }).notNull().unique(),
  status: varchar("status", { length: 16 }).notNull().default("lobby"),
  capacity: integer("capacity").notNull().default(2),
  tier: varchar("tier", { length: 16 }).notNull().default("street"),
  textId: varchar("text_id", { length: 32 }).notNull(),
  text: text("text").notNull(),
  goAt: timestamp("go_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  /** When the stewards fail any still-running racer so results can declare. */
  dnfAt: timestamp("dnf_at", { withTimezone: true }),
  round: integer("round").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One racer on the grid. `token` is a per-tab secret that authorises writes. */
export const roomPlayers = pgTable("room_players", {
  id: uuid("id").primaryKey().defaultRandom(),
  roomId: integer("room_id")
    .notNull()
    .references(() => rooms.id, { onDelete: "cascade" }),
  accountId: integer("account_id"),
  name: varchar("name", { length: 24 }).notNull(),
  carId: varchar("car_id", { length: 24 }).notNull(),
  colorIndex: integer("color_index").notNull().default(0),
  token: uuid("token").notNull().defaultRandom(),
  isHost: boolean("is_host").notNull().default(false),
  progress: integer("progress").notNull().default(0),
  wpm: integer("wpm").notNull().default(0),
  accuracy: integer("accuracy").notNull().default(100),
  dnf: boolean("dnf").notNull().default(false),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  place: integer("place"),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Persistent racer accounts. `sub` is the Google subject identifier when the
 * account came from Google OAuth; local accounts get a generated handle.
 */
export const accounts = pgTable(
  "accounts",
  {
    id: serial("id").primaryKey(),
    handle: varchar("handle", { length: 32 }).notNull().unique(),
    provider: varchar("provider", { length: 16 }).notNull().default("local"),
    sub: varchar("sub", { length: 64 }),
    email: varchar("email", { length: 254 }),
    displayName: varchar("display_name", { length: 64 }).notNull(),
    avatarUrl: text("avatar_url"),
    bestWpm: integer("best_wpm").notNull().default(0),
    bestAccuracy: integer("best_accuracy").notNull().default(0),
    races: integer("races").notNull().default(0),
    wins: integer("wins").notNull().default(0),
    metersTyped: bigint("meters_typed", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  },
  (table) => [uniqueIndex("accounts_provider_sub_idx").on(table.provider, table.sub)],
);

/** Append-only hall of fame used by the landing page leaderboard. */
export const raceResults = pgTable("race_results", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id"),
  handle: varchar("handle", { length: 32 }),
  racerName: varchar("racer_name", { length: 24 }).notNull(),
  avatarUrl: text("avatar_url"),
  carId: varchar("car_id", { length: 24 }).notNull(),
  colorIndex: integer("color_index").notNull().default(0),
  mode: varchar("mode", { length: 16 }).notNull().default("solo"),
  tier: varchar("tier", { length: 16 }).notNull().default("street"),
  difficulty: varchar("difficulty", { length: 16 }),
  wpm: integer("wpm").notNull(),
  accuracy: integer("accuracy").notNull(),
  place: integer("place").notNull(),
  racers: integer("racers").notNull().default(4),
  dnf: boolean("dnf").notNull().default(false),
  roomCode: varchar("room_code", { length: 8 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

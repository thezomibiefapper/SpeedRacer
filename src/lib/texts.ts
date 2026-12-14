/**
 * Every text below is original, ASCII-only and tuned to a race length between
 * roughly 15 and 40 seconds. Keeping them short is deliberate: SPEEDRACER races
 * are sprints, not marathons.
 */
export type Tier = "rookie" | "street" | "pro";

export type RaceText = { id: string; tier: Tier; text: string };

export const TEXTS: RaceText[] = [
  // ── ROOKIE ───────────────────────────────────────────────────────────────
  {
    id: "r01",
    tier: "rookie",
    text: "Keep the wheel straight and your eyes on the road. Every clean word is another metre gained.",
  },
  {
    id: "r02",
    tier: "rookie",
    text: "The night is young and the city is wide open. Type with rhythm and let your car fly.",
  },
  {
    id: "r03",
    tier: "rookie",
    text: "Green means go, so trust your fingers and press down on the gas. Smooth beats fast.",
  },
  {
    id: "r04",
    tier: "rookie",
    text: "A good start puts you ahead of the pack. Stay calm, keep typing, and hit your marks.",
  },
  {
    id: "r05",
    tier: "rookie",
    text: "Neon lights slide past the glass while the engine hums a low, steady song. Hold your line.",
  },
  {
    id: "r06",
    tier: "rookie",
    text: "Rain on the asphalt makes the road shine like a mirror. Your rivals are right behind you.",
  },
  {
    id: "r07",
    tier: "rookie",
    text: "Do not rush the corners. Find your pace, breathe, and let the letters roll out. Easy does it.",
  },
  {
    id: "r08",
    tier: "rookie",
    text: "The finish line is closer than it looks. Keep your head down and finish strong tonight.",
  },

  // ── STREET ───────────────────────────────────────────────────────────────
  {
    id: "s01",
    tier: "street",
    text: "The light turns green and four engines scream at once. Stay loose, keep your eyes ahead, and let your fingers find the rhythm.",
  },
  {
    id: "s02",
    tier: "street",
    text: "Downtown at midnight is a river of neon and rain. The road opens up, so pick your line early and hold it all the way to the line.",
  },
  {
    id: "s03",
    tier: "street",
    text: "Speed is a habit built one clean word at a time. Do not chase the car in front of you; focus on the next letter and the gap will close.",
  },
  {
    id: "s04",
    tier: "street",
    text: "They say the city never sleeps, and on nights like this it feels true. Every billboard hums, every slick street glows, and the race is on.",
  },
  {
    id: "s05",
    tier: "street",
    text: "A sharp start matters, but patience wins long races. Breathe through the straightaways and let your rivals make the first mistake.",
  },
  {
    id: "s06",
    tier: "street",
    text: "You can hear the turbo spool between the buildings as the pack fans out. Keep the wheel steady and trust the work you put in.",
  },
  {
    id: "s07",
    tier: "street",
    text: "Every racer on this grid knows the same secret: the fastest typed line is the one nobody fumbles. Settle in and let it flow.",
  },
  {
    id: "s08",
    tier: "street",
    text: "Three lanes, one road, and a thousand pairs of neon eyes watching. Keep your focus narrow and take each corner as it comes to you.",
  },
  {
    id: "s09",
    tier: "street",
    text: "The wipers beat a slow rhythm against the rain while the city smears into bands of color and light. Keep composure, keep moving.",
  },
  {
    id: "s10",
    tier: "street",
    text: "Do not look at the leaderboard. Speed comes from calm hands and clear eyes. Find your tempo, trust it, and let the engine sing.",
  },

  // ── PRO ──────────────────────────────────────────────────────────────────
  {
    id: "p01",
    tier: "pro",
    text: "The lights count down and the boulevard seems to inhale. Races are not won in the first hundred metres; they are won by whoever settles first and holds the rhythm.",
  },
  {
    id: "p02",
    tier: "pro",
    text: "Under the overpass the sound folds into a single roar. Four cars, one clean line of text, and a stretch of wet asphalt between you and the checkered flag.",
  },
  {
    id: "p03",
    tier: "pro",
    text: "Precision matters more than power on a slick street. Hit every letter, skip every shortcut, and let the engine pull hard while the others chase.",
  },
  {
    id: "p04",
    tier: "pro",
    text: "Midnight rain turns every sign into a smear of color. Tap the throttle of your attention, keep your hands light, and let the gathering speed do the talking.",
  },
  {
    id: "p05",
    tier: "pro",
    text: "A great typist and a great driver share one simple rule: look where you want to go. Keep your eyes a few words ahead and the finish will arrive sooner than you think.",
  },
  {
    id: "p06",
    tier: "pro",
    text: "The turbo builds, the tarmac hisses, and the city blurs into ribbons of violet and gold. There is no clever trick out here, only a steady cadence and a refusal to blink.",
  },
  {
    id: "p07",
    tier: "pro",
    text: "Momentum is a fragile thing. One sloppy keystroke can bleed a full second, and a full second is all the pack needs to turn your lead into a mirror image.",
  },
  {
    id: "p08",
    tier: "pro",
    text: "The redline is not a limit, it is a promise. Keep the revs high, the line tight, and every word clean, and the night will remember your name long after your tail lights fade into the wet dark.",
  },
  {
    id: "p09",
    tier: "pro",
    text: "Between the street lamps the dark feels faster. Do not speed up to chase the moment; let the moment come to you, word after word, gear after gear.",
  },
  {
    id: "p10",
    tier: "pro",
    text: "Every city has a heartbeat, and tonight it is counting keystrokes. Listen closely, match its pulse, and by the time you reach the final gate the crowd will know who owns the road.",
  },
];

export const TEXTS_BY_TIER: Record<Tier, RaceText[]> = {
  rookie: TEXTS.filter((t) => t.tier === "rookie"),
  street: TEXTS.filter((t) => t.tier === "street"),
  pro: TEXTS.filter((t) => t.tier === "pro"),
};

export const TIERS: Tier[] = ["rookie", "street", "pro"];

export function isTier(value: unknown): value is Tier {
  return value === "rookie" || value === "street" || value === "pro";
}

/** Pick a random text from a tier, avoiding the one just raced when possible. */
export function pickText(tier: Tier, excludeId?: string | null): RaceText {
  const pool = TEXTS_BY_TIER[tier] ?? TEXTS_BY_TIER.street;
  const candidates = pool.filter((t) => t.id !== excludeId);
  const list = candidates.length > 0 ? candidates : pool;
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * 7 Distinct Procedural 3D Racing Biome Worlds for SPEEDRACER.
 * Each race draws randomly from a non-repeating shuffled deck so players
 * seamlessly travel across sunlit deserts, frozen glaciers, deep space,
 * the moon, alien worlds, muddy storm badlands, and neon midnight highways.
 */

export type BiomeId =
  | "neon_city"
  | "desert_sun"
  | "frozen_glacier"
  | "deep_space"
  | "lunar_moon"
  | "alien_world"
  | "muddy_storm";

export type BiomeWeather = "rain" | "snow" | "dust" | "spores" | "stardust" | "none";

export type BiomeConfig = {
  id: BiomeId;
  label: string;
  daylight: boolean;
  /** Sky gradient & celestial body colors [r, g, b] in 0..1 */
  skyZenith: [number, number, number];
  skyMid: [number, number, number];
  skyHorizon: [number, number, number];
  skyGlowA: [number, number, number];
  skyGlowB: [number, number, number];
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  sunSize: number; // smaller = sharper disc (0.9994 = moon, 0.996 = blazing sun)
  sunHaloPower: number;
  sunHaloStrength: number;
  cloudDensity: number;
  starStrength: number;
  nebulaStrength: number;
  /** 0 = standard, 1 = ringed gas giant (space), 2 = blue Earth (moon), 3 = twin alien moons */
  planetMode: number;
  fogHex: number;
  fogDensity: number;
  bgHex: number;
  exposure: number;
  bloomStrength: number;
  bloomThreshold: number;
  /** Lighting rig */
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  keyHex: number;
  keyIntensity: number;
  keyOffset: [number, number, number];
  rimHex: number;
  rimIntensity: number;
  headlightIntensity: number;
  overheadLampIntensity: number;
  /** Surface materials */
  groundHex: number;
  groundRoughness: number;
  groundMetalness: number;
  roadTintHex: number;
  roadWetness: number;
  barrierHex: number;
  sidewalkHex: number;
  studAccentHex: number;
  /** Weather & Meteors */
  weather: BiomeWeather;
  meteorMode: "heavy" | "sometimes";
  meteorColorHex: number;
  hasBridge: boolean;
  hasTunnel: boolean;
  hasStreetlights: boolean;
};

export const BIOME_IDS: BiomeId[] = [
  "neon_city",
  "desert_sun",
  "frozen_glacier",
  "deep_space",
  "lunar_moon",
  "alien_world",
  "muddy_storm",
];

export const BIOMES: Record<BiomeId, BiomeConfig> = {
  neon_city: {
    id: "neon_city",
    label: "MIDNIGHT METROPOLIS",
    daylight: false,
    skyZenith: [0.018, 0.032, 0.082],
    skyMid: [0.052, 0.082, 0.175],
    skyHorizon: [0.115, 0.145, 0.245],
    skyGlowA: [0.34, 0.17, 0.24],
    skyGlowB: [0.14, 0.26, 0.38],
    sunDir: [-0.36, 0.44, -0.82],
    sunColor: [0.92, 0.96, 1.0],
    sunSize: 0.9991,
    sunHaloPower: 12,
    sunHaloStrength: 0.34,
    cloudDensity: 0.78,
    starStrength: 0.55,
    nebulaStrength: 0.0,
    planetMode: 0,
    fogHex: 0x0a1122,
    fogDensity: 0.00205,
    bgHex: 0x080d1a,
    exposure: 1.1,
    bloomStrength: 0.42,
    bloomThreshold: 0.88,
    hemiSkyHex: 0x7d9ed4,
    hemiGroundHex: 0x181f2c,
    hemiIntensity: 0.74,
    keyHex: 0xc2d8fa,
    keyIntensity: 1.38,
    keyOffset: [-22, 42, 18],
    rimHex: 0xffc999,
    rimIntensity: 0.42,
    headlightIntensity: 44,
    overheadLampIntensity: 28,
    groundHex: 0x070d1a,
    groundRoughness: 0.22,
    groundMetalness: 0.78,
    roadTintHex: 0xffffff,
    roadWetness: 1.0,
    barrierHex: 0x9aa2b0,
    sidewalkHex: 0x9aa2b0,
    studAccentHex: 0xff9f2e,
    weather: "rain",
    meteorMode: "sometimes",
    meteorColorHex: 0xffb36b,
    hasBridge: true,
    hasTunnel: true,
    hasStreetlights: true,
  },

  desert_sun: {
    id: "desert_sun",
    label: "SCORCHING DESERT",
    daylight: true,
    skyZenith: [0.12, 0.42, 0.82],
    skyMid: [0.38, 0.66, 0.92],
    skyHorizon: [0.98, 0.76, 0.48],
    skyGlowA: [1.0, 0.64, 0.28],
    skyGlowB: [0.98, 0.82, 0.54],
    sunDir: [0.22, 0.42, -0.88],
    sunColor: [1.0, 0.95, 0.82],
    sunSize: 0.9962,
    sunHaloPower: 9,
    sunHaloStrength: 0.92,
    cloudDensity: 0.24,
    starStrength: 0.0,
    nebulaStrength: 0.0,
    planetMode: 0,
    fogHex: 0xdca56c,
    fogDensity: 0.00145,
    bgHex: 0xdca56c,
    exposure: 1.06,
    bloomStrength: 0.26,
    bloomThreshold: 0.96,
    hemiSkyHex: 0xbce0ff,
    hemiGroundHex: 0xc2773e,
    hemiIntensity: 1.25,
    keyHex: 0xfff0cc,
    keyIntensity: 2.95,
    keyOffset: [28, 46, -24],
    rimHex: 0xff9b48,
    rimIntensity: 0.65,
    headlightIntensity: 4,
    overheadLampIntensity: 0,
    groundHex: 0xc87d42,
    groundRoughness: 0.94,
    groundMetalness: 0.04,
    roadTintHex: 0xe6d2be,
    roadWetness: 0.1,
    barrierHex: 0xd8a87c,
    sidewalkHex: 0xc98c58,
    studAccentHex: 0xffc44d,
    weather: "dust",
    meteorMode: "sometimes",
    meteorColorHex: 0xffe49e,
    hasBridge: false,
    hasTunnel: false,
    hasStreetlights: false,
  },

  frozen_glacier: {
    id: "frozen_glacier",
    label: "ARCTIC GLACIER",
    daylight: true,
    skyZenith: [0.16, 0.36, 0.64],
    skyMid: [0.46, 0.72, 0.92],
    skyHorizon: [0.84, 0.94, 1.0],
    skyGlowA: [0.55, 0.92, 1.0],
    skyGlowB: [0.76, 0.86, 1.0],
    sunDir: [-0.28, 0.34, -0.9],
    sunColor: [0.96, 0.99, 1.0],
    sunSize: 0.9968,
    sunHaloPower: 11,
    sunHaloStrength: 0.78,
    cloudDensity: 0.42,
    starStrength: 0.0,
    nebulaStrength: 0.15,
    planetMode: 0,
    fogHex: 0xbdd8ec,
    fogDensity: 0.00175,
    bgHex: 0xbdd8ec,
    exposure: 1.04,
    bloomStrength: 0.28,
    bloomThreshold: 0.94,
    hemiSkyHex: 0xd8f0ff,
    hemiGroundHex: 0x6f94b5,
    hemiIntensity: 1.32,
    keyHex: 0xf4fbff,
    keyIntensity: 2.65,
    keyOffset: [-30, 44, -20],
    rimHex: 0x7ce6ff,
    rimIntensity: 0.58,
    headlightIntensity: 10,
    overheadLampIntensity: 8,
    groundHex: 0xd8eaf6,
    groundRoughness: 0.36,
    groundMetalness: 0.24,
    roadTintHex: 0xc2d8ee,
    roadWetness: 0.68,
    barrierHex: 0xdbe9f6,
    sidewalkHex: 0xd2e4f4,
    studAccentHex: 0x38e8ff,
    weather: "snow",
    meteorMode: "sometimes",
    meteorColorHex: 0x7ef6ff,
    hasBridge: true,
    hasTunnel: false,
    hasStreetlights: false,
  },

  deep_space: {
    id: "deep_space",
    label: "ORBITAL SPACEWAY",
    daylight: false,
    skyZenith: [0.006, 0.008, 0.025],
    skyMid: [0.018, 0.014, 0.055],
    skyHorizon: [0.045, 0.024, 0.095],
    skyGlowA: [0.58, 0.14, 0.52],
    skyGlowB: [0.1, 0.42, 0.72],
    sunDir: [0.34, 0.36, -0.86],
    sunColor: [0.76, 0.92, 1.0],
    sunSize: 0.9985,
    sunHaloPower: 14,
    sunHaloStrength: 0.45,
    cloudDensity: 0.0,
    starStrength: 1.45,
    nebulaStrength: 0.95,
    planetMode: 1,
    fogHex: 0x09071a,
    fogDensity: 0.00135,
    bgHex: 0x05040f,
    exposure: 1.15,
    bloomStrength: 0.52,
    bloomThreshold: 0.82,
    hemiSkyHex: 0x8670ff,
    hemiGroundHex: 0x161233,
    hemiIntensity: 0.85,
    keyHex: 0xc8e4ff,
    keyIntensity: 1.75,
    keyOffset: [26, 40, -18],
    rimHex: 0xff42b8,
    rimIntensity: 0.75,
    headlightIntensity: 48,
    overheadLampIntensity: 26,
    groundHex: 0x04030c,
    groundRoughness: 0.18,
    groundMetalness: 0.88,
    roadTintHex: 0x9eb8ff,
    roadWetness: 0.65,
    barrierHex: 0x5c6f9c,
    sidewalkHex: 0x3b486b,
    studAccentHex: 0x22e5ff,
    weather: "stardust",
    meteorMode: "heavy",
    meteorColorHex: 0xff7e3b,
    hasBridge: false,
    hasTunnel: false,
    hasStreetlights: false,
  },

  lunar_moon: {
    id: "lunar_moon",
    label: "LUNAR CRATER",
    daylight: false,
    skyZenith: [0.004, 0.005, 0.01],
    skyMid: [0.008, 0.01, 0.018],
    skyHorizon: [0.018, 0.022, 0.032],
    skyGlowA: [0.1, 0.18, 0.28],
    skyGlowB: [0.08, 0.12, 0.18],
    sunDir: [-0.32, 0.36, -0.87],
    sunColor: [1.0, 0.99, 0.96],
    sunSize: 0.9986,
    sunHaloPower: 18,
    sunHaloStrength: 0.35,
    cloudDensity: 0.0,
    starStrength: 1.55,
    nebulaStrength: 0.12,
    planetMode: 2,
    fogHex: 0x0e1118,
    fogDensity: 0.00125,
    bgHex: 0x040508,
    exposure: 1.12,
    bloomStrength: 0.34,
    bloomThreshold: 0.9,
    hemiSkyHex: 0xa8bcd6,
    hemiGroundHex: 0x3e424a,
    hemiIntensity: 0.68,
    keyHex: 0xf8fbff,
    keyIntensity: 2.55,
    keyOffset: [-34, 38, -16],
    rimHex: 0x62a8ff,
    rimIntensity: 0.55,
    headlightIntensity: 36,
    overheadLampIntensity: 0,
    groundHex: 0x6a6e77,
    groundRoughness: 0.95,
    groundMetalness: 0.05,
    roadTintHex: 0xb8bec8,
    roadWetness: 0.12,
    barrierHex: 0x8e95a3,
    sidewalkHex: 0x777d88,
    studAccentHex: 0x56d8ff,
    weather: "none",
    meteorMode: "heavy",
    meteorColorHex: 0xd8f0ff,
    hasBridge: false,
    hasTunnel: false,
    hasStreetlights: false,
  },

  alien_world: {
    id: "alien_world",
    label: "XENO PLANET",
    daylight: false,
    skyZenith: [0.025, 0.015, 0.09],
    skyMid: [0.06, 0.15, 0.24],
    skyHorizon: [0.1, 0.44, 0.38],
    skyGlowA: [0.16, 0.92, 0.68],
    skyGlowB: [0.68, 0.18, 0.92],
    sunDir: [0.28, 0.34, -0.89],
    sunColor: [0.64, 1.0, 0.88],
    sunSize: 0.9974,
    sunHaloPower: 10,
    sunHaloStrength: 0.62,
    cloudDensity: 0.52,
    starStrength: 0.95,
    nebulaStrength: 0.88,
    planetMode: 3,
    fogHex: 0x10323a,
    fogDensity: 0.00185,
    bgHex: 0x091e26,
    exposure: 1.14,
    bloomStrength: 0.5,
    bloomThreshold: 0.84,
    hemiSkyHex: 0x55f0c8,
    hemiGroundHex: 0x2b1644,
    hemiIntensity: 0.96,
    keyHex: 0xb8ffe8,
    keyIntensity: 1.9,
    keyOffset: [26, 40, -22],
    rimHex: 0xd946ef,
    rimIntensity: 0.82,
    headlightIntensity: 42,
    overheadLampIntensity: 18,
    groundHex: 0x1a132c,
    groundRoughness: 0.58,
    groundMetalness: 0.34,
    roadTintHex: 0xa6f0dc,
    roadWetness: 0.72,
    barrierHex: 0x45606e,
    sidewalkHex: 0x2d404e,
    studAccentHex: 0x2cffb4,
    weather: "spores",
    meteorMode: "heavy",
    meteorColorHex: 0x4affd4,
    hasBridge: false,
    hasTunnel: false,
    hasStreetlights: false,
  },

  muddy_storm: {
    id: "muddy_storm",
    label: "MUDDY BADLANDS",
    daylight: true,
    skyZenith: [0.16, 0.18, 0.22],
    skyMid: [0.3, 0.28, 0.26],
    skyHorizon: [0.58, 0.44, 0.32],
    skyGlowA: [0.85, 0.54, 0.26],
    skyGlowB: [0.46, 0.42, 0.38],
    sunDir: [-0.2, 0.26, -0.94],
    sunColor: [1.0, 0.84, 0.62],
    sunSize: 0.997,
    sunHaloPower: 7,
    sunHaloStrength: 0.62,
    cloudDensity: 0.92,
    starStrength: 0.0,
    nebulaStrength: 0.0,
    planetMode: 0,
    fogHex: 0x4c4036,
    fogDensity: 0.00225,
    bgHex: 0x3b322a,
    exposure: 1.05,
    bloomStrength: 0.3,
    bloomThreshold: 0.92,
    hemiSkyHex: 0xbca892,
    hemiGroundHex: 0x3d2a1c,
    hemiIntensity: 1.08,
    keyHex: 0xffd7a8,
    keyIntensity: 2.05,
    keyOffset: [-24, 34, -22],
    rimHex: 0xd99b66,
    rimIntensity: 0.48,
    headlightIntensity: 32,
    overheadLampIntensity: 14,
    groundHex: 0x3e2b1d,
    groundRoughness: 0.68,
    groundMetalness: 0.18,
    roadTintHex: 0x8f7259,
    roadWetness: 0.92,
    barrierHex: 0x6b5645,
    sidewalkHex: 0x543c29,
    studAccentHex: 0xff9b38,
    weather: "rain",
    meteorMode: "sometimes",
    meteorColorHex: 0xff9d47,
    hasBridge: false,
    hasTunnel: false,
    hasStreetlights: false,
  },
};

const BIOME_DECK_KEY = "sr:biome-deck:v1";
let memoryBiomeDeck: BiomeId[] = [];

function shuffleBiomes(): BiomeId[] {
  const arr = [...BIOME_IDS];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function pickRandomBiome(exclude?: BiomeId | null): BiomeId {
  let deck = memoryBiomeDeck;
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(BIOME_DECK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          deck = parsed.filter((id): id is BiomeId => typeof id === "string" && id in BIOMES);
        }
      }
    } catch {
      // ignore
    }
  }

  if (deck.length === 0) {
    deck = shuffleBiomes();
    if (exclude && deck.length > 1 && deck[deck.length - 1] === exclude) {
      const tmp = deck[deck.length - 1];
      deck[deck.length - 1] = deck[0];
      deck[0] = tmp;
    }
  }

  let next = deck.pop() ?? "neon_city";
  if (next === exclude && deck.length > 0) {
    const alt = deck.pop() ?? "desert_sun";
    deck.unshift(next);
    next = alt;
  }

  memoryBiomeDeck = deck;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(BIOME_DECK_KEY, JSON.stringify(deck));
    } catch {
      // ignore
    }
  }
  return next;
}

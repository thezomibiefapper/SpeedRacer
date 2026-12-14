/**
 * The garage. Every car is a stylised, procedurally modelled interpretation of
 * a real-world performance icon: proportions, stance and signature details are
 * tuned per car, and the renderer turns the `shape` data below into geometry.
 * No manufacturer badges are used. SPEEDRACER is an independent fan project.
 */

export const CAR_IDS = ["gtr", "m4", "r8", "gt3", "720s", "aventador"] as const;
export type CarId = (typeof CAR_IDS)[number];

export function isCarId(value: unknown): value is CarId {
  return typeof value === "string" && (CAR_IDS as readonly string[]).includes(value);
}

export type CarColor = {
  name: string;
  hex: string;
  /** Neon underglow / accent light. */
  accent: string;
};

export type HeadlightKind = "y" | "bar" | "round" | "square" | "twin" | "slit";
export type TailKind = "y" | "bar" | "round" | "quad" | "twin" | "slit";
export type SpoilerKind = "wing" | "whale" | "ducktail" | "lip";
export type FrontKind = "kidney" | "intake" | "wide";

export type CarShape = {
  /** metres */
  length: number;
  width: number;
  wheelRadius: number;
  tireWidth: number;
  /** axle offsets as a fraction of length from the centre */
  frontAxle: number;
  rearAxle: number;
  /** Side silhouette: [x from -0.5 (rear) to +0.5 (nose), y in metres] */
  body: [number, number][];
  /** Greenhouse silhouette, same coordinate space. */
  cabin: [number, number][];
  headlight: HeadlightKind;
  tail: TailKind;
  headY: number;
  tailY: number;
  front: FrontKind;
  spoiler: SpoilerKind;
  wingY?: number;
  wingChord?: number;
  wingWidth?: number;
  sideBlade?: boolean;
  /** Large carbon hood vents etc. */
  ventedHood?: boolean;
};

export type CarSpec = {
  id: CarId;
  name: string;
  brand: string;
  tagline: string;
  year: number;
  country: string;
  layout: string;
  classLabel: string;
  /** Minimum best WPM required to unlock this car in the garage. */
  unlockWpm: number;
  unlockTierLabel: string;
  colors: CarColor[];
  specs: {
    power: string;
    zeroTo100: string;
    topSpeed: string;
    drivetrain: string;
    weight: string;
  };
  /** 0-100 flavour ratings for the garage cards. */
  rating: { launch: number; topEnd: number; grip: number };
  shape: CarShape;
};

export const CARS: CarSpec[] = [
  {
    id: "gtr",
    name: "Skyline GT-R R34",
    brand: "Nissan",
    tagline: "Godzilla. The twin-turbo street legend that owns the midnight highway.",
    year: 2002,
    country: "Japan",
    layout: "2.6L Twin-Turbo I6 · AWD",
    classLabel: "A+",
    unlockWpm: 0,
    unlockTierLabel: "Starter Machine",
    colors: [
      { name: "Bayside Blue", hex: "#1859c9", accent: "#2ec5ff" },
      { name: "Millennium Jade", hex: "#9db39b", accent: "#7dffb0" },
      { name: "Vibrant Red", hex: "#c41e2a", accent: "#ff5a4d" },
      { name: "Obsidian Black", hex: "#0c0e13", accent: "#b94dff" },
    ],
    specs: { power: "520 hp · tuned", zeroTo100: "3.6 s", topSpeed: "305 km/h", drivetrain: "AWD", weight: "1,560 kg" },
    rating: { launch: 84, topEnd: 82, grip: 86 },
    shape: {
      length: 4.6,
      width: 2.0,
      wheelRadius: 0.36,
      tireWidth: 0.33,
      frontAxle: 0.29,
      rearAxle: 0.3,
      body: [
        [-0.5, 0.32],
        [-0.5, 0.9],
        [-0.46, 1.0],
        [-0.28, 1.0],
        [-0.1, 0.92],
        [0.1, 0.86],
        [0.3, 0.8],
        [0.45, 0.68],
        [0.5, 0.54],
        [0.5, 0.38],
        [0.46, 0.26],
        [0.3, 0.19],
        [-0.32, 0.19],
        [-0.46, 0.25],
      ],
      cabin: [
        [-0.32, 0.94],
        [-0.2, 1.24],
        [-0.02, 1.37],
        [0.1, 1.3],
        [0.2, 0.92],
      ],
      headlight: "square",
      tail: "quad",
      headY: 0.72,
      tailY: 0.82,
      front: "intake",
      spoiler: "wing",
      wingY: 1.22,
      wingChord: 0.32,
      wingWidth: 0.94,
    },
  },
  {
    id: "m4",
    name: "M4 Competition",
    brand: "BMW",
    tagline: "Wide arches, carbon roof and a twin-turbo straight-six built for the night run.",
    year: 2023,
    country: "Germany",
    layout: "3.0L Twin-Turbo I6 · Front-engine",
    classLabel: "S",
    unlockWpm: 0,
    unlockTierLabel: "Starter Machine",
    colors: [
      { name: "Isle of Man Green", hex: "#0e6b4b", accent: "#27ffb0" },
      { name: "Alpine White", hex: "#e8edf4", accent: "#36e4ff" },
      { name: "Sao Paulo Yellow", hex: "#f0d11d", accent: "#ffe64d" },
      { name: "Black Sapphire", hex: "#0b0e14", accent: "#ff2d7a" },
    ],
    specs: { power: "510 hp", zeroTo100: "3.8 s", topSpeed: "290 km/h", drivetrain: "RWD", weight: "1,725 kg" },
    rating: { launch: 85, topEnd: 86, grip: 86 },
    shape: {
      length: 4.79,
      width: 1.98,
      wheelRadius: 0.36,
      tireWidth: 0.32,
      frontAxle: 0.29,
      rearAxle: 0.3,
      body: [
        [-0.5, 0.32],
        [-0.5, 0.86],
        [-0.46, 0.97],
        [-0.3, 0.98],
        [-0.12, 0.9],
        [0.08, 0.84],
        [0.28, 0.78],
        [0.44, 0.64],
        [0.5, 0.48],
        [0.5, 0.34],
        [0.44, 0.22],
        [0.24, 0.18],
        [-0.32, 0.18],
        [-0.46, 0.24],
      ],
      cabin: [
        [-0.34, 0.9],
        [-0.22, 1.2],
        [-0.05, 1.34],
        [0.09, 1.27],
        [0.21, 0.88],
      ],
      headlight: "bar",
      tail: "twin",
      headY: 0.69,
      tailY: 0.85,
      front: "kidney",
      spoiler: "ducktail",
      wingY: 1.0,
      wingChord: 0.2,
      wingWidth: 0.8,
      ventedHood: true,
    },
  },
  {
    id: "r8",
    name: "R8 V10 Performance",
    brand: "Audi",
    tagline: "Naturally aspirated V10 howl, quattro grip and carbon side blades.",
    year: 2023,
    country: "Germany",
    layout: "5.2L V10 · Mid-engine",
    classLabel: "S",
    unlockWpm: 40,
    unlockTierLabel: "40 WPM Unlock",
    colors: [
      { name: "Nardo Grey", hex: "#8f96a0", accent: "#ff2d7a" },
      { name: "Ara Blue", hex: "#1d8fff", accent: "#47d2ff" },
      { name: "Tango Red", hex: "#d01f39", accent: "#ff5d4b" },
      { name: "Mythos Black", hex: "#0c0f14", accent: "#22e5ff" },
    ],
    specs: { power: "620 hp", zeroTo100: "3.1 s", topSpeed: "331 km/h", drivetrain: "AWD", weight: "1,590 kg" },
    rating: { launch: 91, topEnd: 90, grip: 89 },
    shape: {
      length: 4.43,
      width: 1.94,
      wheelRadius: 0.35,
      tireWidth: 0.32,
      frontAxle: 0.29,
      rearAxle: 0.3,
      body: [
        [-0.5, 0.3],
        [-0.5, 0.82],
        [-0.46, 0.94],
        [-0.28, 0.93],
        [-0.1, 0.86],
        [0.1, 0.8],
        [0.3, 0.72],
        [0.46, 0.56],
        [0.5, 0.4],
        [0.47, 0.3],
        [0.4, 0.21],
        [0.22, 0.17],
        [-0.3, 0.17],
        [-0.47, 0.23],
      ],
      cabin: [
        [-0.32, 0.88],
        [-0.2, 1.14],
        [-0.02, 1.28],
        [0.1, 1.2],
        [0.24, 0.84],
      ],
      headlight: "slit",
      tail: "twin",
      headY: 0.68,
      tailY: 0.82,
      front: "wide",
      spoiler: "lip",
      wingY: 0.97,
      wingChord: 0.22,
      wingWidth: 0.8,
      sideBlade: true,
    },
  },
  {
    id: "gt3",
    name: "911 GT3 RS",
    brand: "Porsche",
    tagline: "Rear-engined, swan-neck wing and surgical precision through every chicane.",
    year: 2023,
    country: "Germany",
    layout: "4.0L Flat-6 · Rear-engine",
    classLabel: "S+",
    unlockWpm: 55,
    unlockTierLabel: "55 WPM Unlock",
    colors: [
      { name: "Guards Red", hex: "#d81f2a", accent: "#ff4b3a" },
      { name: "Shark Blue", hex: "#2a7fd4", accent: "#38b6ff" },
      { name: "Racing Yellow", hex: "#f5d21f", accent: "#ffe74d" },
      { name: "Chalk", hex: "#c9c7bd", accent: "#ff2d7a" },
    ],
    specs: { power: "525 hp", zeroTo100: "3.2 s", topSpeed: "296 km/h", drivetrain: "RWD", weight: "1,450 kg" },
    rating: { launch: 90, topEnd: 88, grip: 99 },
    shape: {
      length: 4.57,
      width: 1.9,
      wheelRadius: 0.35,
      tireWidth: 0.31,
      frontAxle: 0.28,
      rearAxle: 0.31,
      body: [
        [-0.5, 0.3],
        [-0.5, 0.78],
        [-0.46, 0.9],
        [-0.34, 0.95],
        [-0.2, 0.9],
        [-0.05, 0.86],
        [0.16, 0.8],
        [0.36, 0.68],
        [0.48, 0.52],
        [0.5, 0.38],
        [0.46, 0.28],
        [0.32, 0.2],
        [0.1, 0.17],
        [-0.3, 0.17],
        [-0.47, 0.22],
      ],
      cabin: [
        [-0.36, 0.9],
        [-0.2, 1.12],
        [0.0, 1.28],
        [0.12, 1.21],
        [0.27, 0.84],
      ],
      headlight: "round",
      tail: "bar",
      headY: 0.72,
      tailY: 0.8,
      front: "intake",
      spoiler: "whale",
      wingY: 1.07,
      wingChord: 0.38,
      wingWidth: 0.86,
    },
  },
  {
    id: "720s",
    name: "720S",
    brand: "McLaren",
    tagline: "A carbon-fibre teardrop canopy wrapped around a twin-turbo V8 rocket.",
    year: 2022,
    country: "United Kingdom",
    layout: "4.0L Twin-Turbo V8 · Mid-engine",
    classLabel: "S+",
    unlockWpm: 70,
    unlockTierLabel: "70 WPM Unlock",
    colors: [
      { name: "Papaya Spark", hex: "#ff7a18", accent: "#ffa142" },
      { name: "Azores Orange", hex: "#ff4d1c", accent: "#ff7a3c" },
      { name: "Saros Grey", hex: "#5b6470", accent: "#22e5ff" },
      { name: "Volcano Red", hex: "#a8172a", accent: "#ff3d5a" },
    ],
    specs: { power: "720 hp", zeroTo100: "2.9 s", topSpeed: "341 km/h", drivetrain: "RWD", weight: "1,419 kg" },
    rating: { launch: 94, topEnd: 95, grip: 93 },
    shape: {
      length: 4.54,
      width: 1.95,
      wheelRadius: 0.36,
      tireWidth: 0.32,
      frontAxle: 0.3,
      rearAxle: 0.3,
      body: [
        [-0.5, 0.3],
        [-0.5, 0.78],
        [-0.44, 0.9],
        [-0.2, 0.84],
        [0.0, 0.78],
        [0.18, 0.72],
        [0.36, 0.62],
        [0.48, 0.48],
        [0.5, 0.36],
        [0.46, 0.27],
        [0.34, 0.2],
        [0.12, 0.17],
        [-0.3, 0.17],
        [-0.47, 0.22],
      ],
      cabin: [
        [-0.34, 0.82],
        [-0.22, 1.08],
        [-0.04, 1.22],
        [0.1, 1.16],
        [0.26, 0.76],
      ],
      headlight: "twin",
      tail: "slit",
      headY: 0.64,
      tailY: 0.8,
      front: "wide",
      spoiler: "lip",
      wingY: 0.9,
      wingChord: 0.22,
      wingWidth: 0.82,
    },
  },
  {
    id: "aventador",
    name: "Aventador SVJ",
    brand: "Lamborghini",
    tagline: "The apex V12 hypercar. Scissor-sharp aero, ALA wing and 351 km/h top end.",
    year: 2021,
    country: "Italy",
    layout: "6.5L V12 · Mid-engine",
    classLabel: "HYPER",
    unlockWpm: 85,
    unlockTierLabel: "85 WPM Unlock",
    colors: [
      { name: "Verde Mantis", hex: "#8ddb1a", accent: "#a6ff2e" },
      { name: "Arancio Atlas", hex: "#ff6414", accent: "#ff8a2a" },
      { name: "Blu Nethuns", hex: "#1a56ff", accent: "#3f8cff" },
      { name: "Nero Nemesis", hex: "#0d0f13", accent: "#ff2d7a" },
    ],
    specs: { power: "770 hp", zeroTo100: "2.8 s", topSpeed: "351 km/h", drivetrain: "AWD", weight: "1,525 kg" },
    rating: { launch: 98, topEnd: 97, grip: 95 },
    shape: {
      length: 4.94,
      width: 2.1,
      wheelRadius: 0.37,
      tireWidth: 0.33,
      frontAxle: 0.3,
      rearAxle: 0.3,
      body: [
        [-0.5, 0.3],
        [-0.5, 0.8],
        [-0.44, 0.93],
        [-0.26, 0.93],
        [-0.08, 0.86],
        [0.14, 0.78],
        [0.32, 0.68],
        [0.46, 0.52],
        [0.5, 0.4],
        [0.48, 0.3],
        [0.4, 0.2],
        [0.2, 0.17],
        [-0.3, 0.17],
        [-0.46, 0.22],
      ],
      cabin: [
        [-0.3, 0.86],
        [-0.16, 1.12],
        [-0.02, 1.2],
        [0.08, 1.13],
        [0.22, 0.82],
      ],
      headlight: "y",
      tail: "y",
      headY: 0.63,
      tailY: 0.78,
      front: "wide",
      spoiler: "wing",
      wingY: 1.07,
      wingChord: 0.36,
      wingWidth: 0.94,
      ventedHood: true,
    },
  },
];

export const CARS_BY_ID: Record<CarId, CarSpec> = Object.fromEntries(
  CARS.map((car) => [car.id, car]),
) as Record<CarId, CarSpec>;

export function getCar(id: CarId): CarSpec {
  return CARS_BY_ID[id];
}

export function getCarColor(id: CarId, colorIndex: number): CarColor {
  const car = CARS_BY_ID[id];
  const safeIndex = ((colorIndex % car.colors.length) + car.colors.length) % car.colors.length;
  return car.colors[safeIndex];
}

export function clampColorIndex(id: CarId, colorIndex: number): number {
  const colors = CARS_BY_ID[id].colors;
  if (!Number.isFinite(colorIndex)) return 0;
  return ((Math.trunc(colorIndex) % colors.length) + colors.length) % colors.length;
}

export function isCarUnlocked(id: CarId, bestWpm: number): boolean {
  const car = CARS_BY_ID[id];
  if (!car) return false;
  return Math.max(0, bestWpm) >= car.unlockWpm;
}

export function getUnlockedCars(bestWpm: number): CarSpec[] {
  return CARS.filter((c) => isCarUnlocked(c.id, bestWpm));
}

export function getNextLockedCar(bestWpm: number): CarSpec | null {
  const safe = Math.max(0, bestWpm);
  return CARS.find((c) => c.unlockWpm > safe) ?? null;
}

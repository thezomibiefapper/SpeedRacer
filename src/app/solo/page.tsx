import type { Metadata } from "next";
import { clampColorIndex, isCarId, type CarId } from "@/lib/cars";
import {
  DIFFICULTIES,
  buildRivals,
  isDifficultyId,
  isRivalCount,
  sanitizeName,
  type DifficultyId,
  type RivalCount,
} from "@/lib/race-core";
import { pickText } from "@/lib/texts";
import { SoloRace, type RaceSeatSeed } from "@/components/RaceClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Solo race",
  description: "Up to four cars, one neon circuit with real corners, and AI rivals tuned to your pace.",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SoloPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;

  const carParam = first(params.car);
  const carId: CarId = carParam && isCarId(carParam) ? carParam : "gtr";
  const colorIndex = clampColorIndex(carId, Number(first(params.color) ?? 0));

  // Start with Easy competition ('rookie') by default, scaling with nearby average speed.
  const difficultyParam = first(params.difficulty);
  const difficulty: DifficultyId = isDifficultyId(difficultyParam) ? difficultyParam : "rookie";

  const adaptiveParam = first(params.adaptive);
  const adaptive = adaptiveParam !== "0";

  const rawTargetWpm = Number(first(params.targetWpm) ?? 0);
  const targetWpm =
    Number.isFinite(rawTargetWpm) && rawTargetWpm > 0 ? Math.max(22, Math.min(140, Math.round(rawTargetWpm))) : null;

  const rivalParam = Number(first(params.rivals) ?? 3);
  const rivalCount: RivalCount = isRivalCount(rivalParam) ? rivalParam : 3;

  const name = sanitizeName(first(params.name), "Midnight");
  const tier = DIFFICULTIES[difficulty].tier;
  const text = pickText(tier);
  const rivals = buildRivals(rivalCount, difficulty, carId, targetWpm);

  const seats: RaceSeatSeed[] = [
    { id: "player", name, carId, colorIndex, isBot: false },
    ...rivals.map((bot) => ({
      id: bot.id,
      name: bot.name,
      carId: bot.carId,
      colorIndex: bot.colorIndex,
      isBot: true,
      botWpm: bot.botWpm,
      botAccuracy: bot.accuracy,
    })),
  ];

  return (
    <SoloRace
      seats={seats}
      tier={tier}
      difficulty={difficulty}
      adaptive={adaptive}
      rivalCount={rivalCount}
      text={text.text}
      textId={text.id}
    />
  );
}

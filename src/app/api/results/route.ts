import { NextResponse } from "next/server";
import { isDifficultyId, isTier, readRacerPayload } from "@/lib/race-core";
import { NO_ACCOUNT, recordSoloResult, RoomError, type AccountTag } from "@/lib/room-store";
import { readSessionAccount } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const racer = readRacerPayload(body);
    if (!racer) {
      return NextResponse.json({ error: "Invalid racer payload." }, { status: 400 });
    }
    const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    if (!isTier(raw.tier) || !isDifficultyId(raw.difficulty)) {
      return NextResponse.json({ error: "Invalid tier or difficulty." }, { status: 400 });
    }
    const wpm = Math.trunc(Number(raw.wpm));
    if (!Number.isFinite(wpm) || wpm < 0 || wpm > 400) {
      return NextResponse.json({ error: "Invalid WPM." }, { status: 400 });
    }
    const chars = Math.trunc(Number(raw.chars));
    const dnf = raw.dnf === true;

    // A signed-in run is attached to the permanent account record.
    const session = await readSessionAccount();
    const tag: AccountTag = session
      ? { accountId: session.id, handle: session.handle, avatarUrl: session.avatarUrl }
      : NO_ACCOUNT;
    const name = session ? session.displayName : racer.name;

    await recordSoloResult(
      {
        name,
        carId: racer.carId,
        colorIndex: racer.colorIndex,
        tier: raw.tier,
        difficulty: raw.difficulty,
        wpm,
        accuracy: Math.trunc(Number(raw.accuracy) || 0),
        place: Math.trunc(Number(raw.place) || 1),
        racers: Math.trunc(Number(raw.racers) || 4),
        chars: Number.isFinite(chars) ? chars : 0,
        dnf,
      },
      tag,
    );
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    if (error instanceof RoomError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[results:create]", error);
    return NextResponse.json({ error: "Could not save that result." }, { status: 500 });
  }
}

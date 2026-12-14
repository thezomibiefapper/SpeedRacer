import { NextResponse } from "next/server";
import { readRacerPayload } from "@/lib/race-core";
import { createRoom, NO_ACCOUNT, RoomError, type AccountTag } from "@/lib/room-store";
import { readSessionAccount } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const racer = readRacerPayload(body);
    if (!racer) {
      return NextResponse.json({ error: "Pick a valid car and racer name." }, { status: 400 });
    }
    const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const capacity = Math.trunc(Number(raw.capacity) || 2);
    const session = await readSessionAccount();
    const tag: AccountTag = session
      ? { accountId: session.id, handle: session.handle, avatarUrl: session.avatarUrl }
      : NO_ACCOUNT;
    const name = session ? session.displayName : racer.name;
    const result = await createRoom({ name, carId: racer.carId, colorIndex: racer.colorIndex, capacity }, tag);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof RoomError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[rooms:create]", error);
    return NextResponse.json({ error: "Could not create the room. Try again." }, { status: 500 });
  }
}

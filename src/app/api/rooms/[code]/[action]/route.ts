import { NextResponse } from "next/server";
import { readRacerPayload } from "@/lib/race-core";
import {
  finishRoom,
  joinRoom,
  NO_ACCOUNT,
  rematchRoom,
  RoomError,
  startRoom,
  writeProgress,
  type AccountTag,
} from "@/lib/room-store";
import { readSessionAccount } from "@/lib/auth";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string; action: string }> };

export async function POST(request: Request, context: Ctx) {
  const { code, action } = await context.params;
  const token = request.headers.get("x-player-token");
  const body: unknown = await request.json().catch(() => null);
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;

  try {
    switch (action) {
      case "join": {
        const racer = readRacerPayload(body);
        if (!racer) return NextResponse.json({ error: "Pick a valid car and racer name." }, { status: 400 });
        const session = await readSessionAccount();
        const tag: AccountTag = session
          ? { accountId: session.id, handle: session.handle, avatarUrl: session.avatarUrl }
          : NO_ACCOUNT;
        const name = session ? session.displayName : racer.name;
        const result = await joinRoom(code, { ...racer, name }, tag);
        return NextResponse.json(result, { status: 201 });
      }

      case "start": {
        const state = await startRoom(code, token);
        return NextResponse.json({ state });
      }

      case "progress": {
        const ok = await writeProgress(code, token, {
          progress: Number(raw.progress),
          wpm: Number(raw.wpm),
          accuracy: Number(raw.accuracy),
        });
        return NextResponse.json(ok);
      }

      case "finish": {
        const state = await finishRoom(code, token, {
          wpm: Number(raw.wpm),
          accuracy: Number(raw.accuracy),
        });
        return NextResponse.json({ state });
      }

      case "rematch": {
        const state = await rematchRoom(code, token);
        return NextResponse.json({ state });
      }

      default:
        return NextResponse.json({ error: "Unknown room action." }, { status: 404 });
    }
  } catch (error) {
    if (error instanceof RoomError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error(`[rooms:${action}]`, error);
    return NextResponse.json({ error: "Something went wrong in the pits. Try again." }, { status: 500 });
  }
}

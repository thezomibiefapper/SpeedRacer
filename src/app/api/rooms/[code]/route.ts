import { NextResponse } from "next/server";
import { loadRoomState } from "@/lib/room-store";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await context.params;
    const state = await loadRoomState(code);
    if (!state) {
      return NextResponse.json({ error: "That room code does not exist." }, { status: 404 });
    }
    return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[rooms:get]", error);
    return NextResponse.json({ error: "Could not load that room." }, { status: 500 });
  }
}

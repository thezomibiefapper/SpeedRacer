import { NextResponse } from "next/server";
import { googleConfig, readSessionAccount } from "@/lib/auth";
import { loadLeaderboard } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";

export async function GET() {
  const account = await readSessionAccount();
  const stats = account ? await loadLeaderboard({ handle: account.handle }) : null;
  return NextResponse.json(
    { account, googleConfigured: Boolean(googleConfig()), stats },
    { headers: { "Cache-Control": "no-store" } },
  );
}

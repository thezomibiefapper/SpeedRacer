import type { Metadata } from "next";
import MultiplayerClient from "@/components/MultiplayerClient";
import { normalizeCode } from "@/lib/room-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Private race",
  description: "You have been invited to a private SPEEDRACER grid. Pick a car and watch the lights.",
};

export default async function RacePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <MultiplayerClient code={normalizeCode(code)} />;
}
